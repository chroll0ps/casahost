package com.casahost.backend.dashboard.service;

import com.casahost.backend.alerts.entity.Alert;
import com.casahost.backend.alerts.repository.AlertRepository;
import com.casahost.backend.common.exception.CustomException;
import com.casahost.backend.dashboard.dto.DashboardResponse;
import com.casahost.backend.devices.entity.Device;
import com.casahost.backend.devices.repository.DeviceRepository;
import com.casahost.backend.events.entity.Event;
import com.casahost.backend.events.repository.EventRepository;
import com.casahost.backend.properties.entity.Property;
import com.casahost.backend.properties.repository.PropertyRepository;
import com.casahost.backend.users.entity.Role;
import com.casahost.backend.users.entity.User;
import com.casahost.backend.users.repository.UserRepository;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.Arrays;
import java.util.Collections;
import java.util.List;
import java.util.stream.Collectors;

@Service
@RequiredArgsConstructor
public class DashboardService {

    private final PropertyRepository propertyRepository;
    private final DeviceRepository deviceRepository;
    private final AlertRepository alertRepository;
    private final EventRepository eventRepository;
    private final UserRepository userRepository;
    private final com.casahost.backend.rooms.repository.RoomRepository roomRepository;
    private final com.casahost.backend.devices.repository.ControllableDeviceRepository controllableDeviceRepository;
    private final com.casahost.backend.devices.repository.ControllerNodeRepository controllerNodeRepository;
    private final com.casahost.backend.execution.repository.ControllerOperationalStateRepository controllerOperationalStateRepository;

    private User getCurrentUser() {
        Object principal = SecurityContextHolder.getContext().getAuthentication().getPrincipal();
        String email;
        if (principal instanceof com.casahost.backend.common.security.AuthenticatedPrincipal p) {
            email = p.getEmail();
        } else {
            email = principal.toString();
        }
        return userRepository.findByEmail(email)
                .orElseThrow(() -> new CustomException("User not authenticated", HttpStatus.UNAUTHORIZED, "UNAUTHORIZED"));
    }

    @Transactional(readOnly = true)
    public com.casahost.backend.dashboard.dto.AdminDashboardOverviewResponse getAdminOverview() {
        User currentUser = getCurrentUser();
        if (currentUser.getRole() != Role.ADMIN) {
            throw new CustomException("Administrative access required", HttpStatus.FORBIDDEN, "FORBIDDEN");
        }

        long totalOwners = userRepository.findAll().stream()
                .filter(u -> u.getRole() == Role.OWNER)
                .count();

        long totalProperties = propertyRepository.count();
        long totalRooms = roomRepository.count();
        long totalControllableDevices = controllableDeviceRepository.count();
        long totalControllers = controllerNodeRepository.count();

        long controllersOnline = controllerNodeRepository.findAll().stream()
                .filter(cn -> controllerOperationalStateRepository.findByControllerNodeId(cn.getId())
                        .map(s -> s.getAvailabilityStatus() == com.casahost.backend.execution.entity.ControllerAvailability.ONLINE)
                        .orElse(false))
                .count();

        long controllersOffline = Math.max(0, totalControllers - controllersOnline);

        long activeAlerts = alertRepository.findAll().stream()
                .filter(a -> "ACTIVE".equalsIgnoreCase(a.getStatus()))
                .count();

        List<com.casahost.backend.dashboard.dto.AdminDashboardOverviewResponse.PropertySummaryDto> propertySummaries = propertyRepository.findAll().stream()
                .map(p -> {
                    String ownerName = p.getOwnerId() != null
                            ? userRepository.findById(p.getOwnerId())
                                    .map(u -> (u.getFirstName() + " " + u.getLastName()).trim())
                                    .orElse("Owner")
                            : "Owner";
                    long devCount = controllableDeviceRepository.findByPropertyId(p.getId()).size();
                    long alertCount = alertRepository.countByHousingIdAndStatus(p.getId(), "ACTIVE");
                    return com.casahost.backend.dashboard.dto.AdminDashboardOverviewResponse.PropertySummaryDto.builder()
                            .id(p.getId())
                            .name(p.getName())
                            .ownerName(ownerName)
                            .location(p.getCity() != null ? p.getCity() : "Casablanca")
                            .status(p.getStatus() != null && "ACTIVE".equalsIgnoreCase(p.getStatus().name()) ? "Online" : "Away")
                            .connectedDevices(devCount)
                            .totalDevices(devCount)
                            .alerts(alertCount)
                            .build();
                })
                .collect(Collectors.toList());

        return com.casahost.backend.dashboard.dto.AdminDashboardOverviewResponse.builder()
                .totalOwners(totalOwners)
                .totalProperties(totalProperties)
                .totalRooms(totalRooms)
                .totalControllableDevices(totalControllableDevices)
                .totalControllers(totalControllers)
                .controllersOnline(controllersOnline)
                .controllersOffline(controllersOffline)
                .activeAlerts(activeAlerts)
                .properties(propertySummaries)
                .build();
    }

    @Transactional(readOnly = true)
    public DashboardResponse getDashboardMetrics(Long housingId) {
        User currentUser = getCurrentUser();
        
        long totalHousings;
        long totalDevices = 0;
        long activeAlertsCount = 0;
        String securityStatus = "SECURED";
        List<Event> recentEvents = Collections.emptyList();

        if (currentUser.getRole() == Role.ADMIN) {
            totalHousings = propertyRepository.count();
            totalDevices = deviceRepository.count();
            activeAlertsCount = alertRepository.findAll().stream()
                    .filter(a -> "ACTIVE".equals(a.getStatus()))
                    .count();
            
            if (activeAlertsCount > 0) {
                boolean hasCritical = alertRepository.findAll().stream()
                        .anyMatch(a -> "ACTIVE".equals(a.getStatus()) && "CRITICAL".equals(a.getLevel()));
                securityStatus = hasCritical ? "DANGER" : "WARNING";
            }
        } else {
            List<Property> myHousings = propertyRepository.findAll().stream()
                    .filter(p -> currentUser.getId().equals(p.getOwnerId()))
                    .toList();
            totalHousings = myHousings.size();

            List<Long> housingIds = myHousings.stream().map(Property::getId).collect(Collectors.toList());

            if (!housingIds.isEmpty()) {
                if (housingId != null) {
                    if (!housingIds.contains(housingId)) {
                        throw new CustomException("Access denied to this housing dashboard", HttpStatus.FORBIDDEN, "FORBIDDEN");
                    }
                    totalDevices = deviceRepository.findByHousingId(housingId).size();
                    activeAlertsCount = alertRepository.countByHousingIdAndStatus(housingId, "ACTIVE");
                    recentEvents = eventRepository.findTop10ByHousingIdOrderByCreatedAtDesc(housingId);
                } else {
                    for (Long hId : housingIds) {
                        totalDevices += deviceRepository.findByHousingId(hId).size();
                        activeAlertsCount += alertRepository.countByHousingIdAndStatus(hId, "ACTIVE");
                    }
                    if (!housingIds.isEmpty()) {
                        recentEvents = eventRepository.findTop10ByHousingIdOrderByCreatedAtDesc(housingIds.get(0));
                    }
                }

                if (activeAlertsCount > 0) {
                    boolean hasCritical = false;
                    for (Long hId : housingIds) {
                        if (alertRepository.findByHousingIdAndStatus(hId, "ACTIVE").stream().anyMatch(a -> "CRITICAL".equals(a.getLevel()))) {
                            hasCritical = true;
                            break;
                        }
                    }
                    securityStatus = hasCritical ? "DANGER" : "WARNING";
                }
            }
        }

        double currentEnergyConsumptionKwh = 12.4 + (Math.random() * 8.0);
        List<Double> weeklyEnergyUsage = Arrays.asList(45.2, 48.1, 42.6, 51.0, 49.3, 44.8, currentEnergyConsumptionKwh * 3.5);

        return DashboardResponse.builder()
                .totalHousings(totalHousings)
                .totalDevices(totalDevices)
                .activeAlertsCount(activeAlertsCount)
                .currentEnergyConsumptionKwh(currentEnergyConsumptionKwh)
                .securityStatus(securityStatus)
                .recentEvents(recentEvents.stream().limit(5).collect(Collectors.toList()))
                .weeklyEnergyUsage(weeklyEnergyUsage)
                .build();
    }
}
