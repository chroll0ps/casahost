package com.casahost.backend.properties.service;

import com.casahost.backend.auth.entity.EntitlementStatus;
import com.casahost.backend.auth.entity.OwnerPortalEntitlement;
import com.casahost.backend.auth.repository.OwnerPortalEntitlementRepository;
import com.casahost.backend.common.exception.CustomException;
import com.casahost.backend.properties.entity.Property;
import com.casahost.backend.properties.entity.PropertyMembership;
import com.casahost.backend.properties.entity.PropertyRole;
import com.casahost.backend.properties.entity.PropertyStatus;
import com.casahost.backend.properties.repository.PropertyMembershipRepository;
import com.casahost.backend.properties.repository.PropertyRepository;
import com.casahost.backend.rooms.entity.Room;
import com.casahost.backend.rooms.repository.RoomRepository;
import com.casahost.backend.tenants.entity.MembershipStatus;
import com.casahost.backend.tenants.entity.TenantMembership;
import com.casahost.backend.tenants.repository.TenantMembershipRepository;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.Collections;
import java.util.List;
import java.util.Set;
import java.util.stream.Collectors;

@Service
@RequiredArgsConstructor
@Transactional(readOnly = true)
public class OwnerPropertyAccessService {

    private final TenantMembershipRepository tenantMembershipRepository;
    private final PropertyMembershipRepository propertyMembershipRepository;
    private final OwnerPortalEntitlementRepository ownerPortalEntitlementRepository;
    private final PropertyRepository propertyRepository;
    private final RoomRepository roomRepository;

    public void validateOwnerEntitlement(Long userId) {
        OwnerPortalEntitlement entitlement = ownerPortalEntitlementRepository.findByUserId(userId)
                .orElseThrow(() -> new CustomException("Owner Portal entitlement not provisioned", HttpStatus.FORBIDDEN, "ENTITLEMENT_NOT_PROVISIONED"));

        if (!entitlement.isActive()) {
            throw new CustomException("Owner Portal entitlement is " + entitlement.getStatus(), HttpStatus.FORBIDDEN, "ENTITLEMENT_" + entitlement.getStatus());
        }
    }

    public List<Property> getAuthorizedPropertiesForOwner(Long userId) {
        validateOwnerEntitlement(userId);

        // Get user's active tenant IDs
        List<TenantMembership> tenantMemberships = tenantMembershipRepository.findByUserIdAndStatus(userId, MembershipStatus.ACTIVE);
        if (tenantMemberships.isEmpty()) {
            return Collections.emptyList();
        }
        Set<String> activeTenantIds = tenantMemberships.stream()
                .map(TenantMembership::getTenantId)
                .collect(Collectors.toSet());

        // Get user's active property memberships with eligible roles (OWNER, OWNER_PRIMARY, OWNER_FAMILY)
        List<PropertyMembership> propMemberships = propertyMembershipRepository.findByUserIdAndStatus(userId, MembershipStatus.ACTIVE);
        Set<Long> eligiblePropertyIds = propMemberships.stream()
                .filter(pm -> pm.getRole() != null && pm.getRole().isEligibleForOwnerWeb())
                .map(pm -> {
                    try {
                        return Long.parseLong(pm.getPropertyId());
                    } catch (NumberFormatException e) {
                        return null;
                    }
                })
                .filter(id -> id != null)
                .collect(Collectors.toSet());

        if (eligiblePropertyIds.isEmpty()) {
            return Collections.emptyList();
        }

        // Fetch properties matching IDs, active status, and belonging to user's active tenant
        return propertyRepository.findByIdInAndStatus(List.copyOf(eligiblePropertyIds), PropertyStatus.ACTIVE).stream()
                .filter(p -> activeTenantIds.contains(p.getTenantId()))
                .collect(Collectors.toList());
    }

    public Property getAuthorizedPropertyForOwner(Long userId, Long propertyId) {
        return getAuthorizedPropertiesForOwner(userId).stream()
                .filter(p -> p.getId().equals(propertyId))
                .findFirst()
                .orElseThrow(() -> new CustomException("Property not found", HttpStatus.NOT_FOUND, "PROPERTY_NOT_FOUND"));
    }

    public List<Room> getAuthorizedRoomsForOwner(Long userId) {
        List<Property> properties = getAuthorizedPropertiesForOwner(userId);
        if (properties.isEmpty()) {
            return Collections.emptyList();
        }

        List<Long> propertyIds = properties.stream().map(Property::getId).collect(Collectors.toList());
        return roomRepository.findByPropertyIdIn(propertyIds);
    }

    public List<Room> getAuthorizedRoomsForProperty(Long userId, Long propertyId) {
        Property property = getAuthorizedPropertyForOwner(userId, propertyId);
        return roomRepository.findByPropertyId(property.getId());
    }

    public Room getAuthorizedRoomForOwner(Long userId, Long roomId) {
        Room room = roomRepository.findById(roomId)
                .orElseThrow(() -> new CustomException("Room not found", HttpStatus.NOT_FOUND, "ROOM_NOT_FOUND"));

        try {
            getAuthorizedPropertyForOwner(userId, room.getPropertyId());
        } catch (CustomException e) {
            throw new CustomException("Room not found", HttpStatus.NOT_FOUND, "ROOM_NOT_FOUND");
        }
        return room;
    }
}
