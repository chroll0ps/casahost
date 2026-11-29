package com.casahost.backend.common.config;

import com.casahost.backend.alerts.entity.Alert;
import com.casahost.backend.alerts.repository.AlertRepository;
import com.casahost.backend.devices.entity.Device;
import com.casahost.backend.devices.repository.DeviceRepository;
import com.casahost.backend.events.entity.Event;
import com.casahost.backend.events.repository.EventRepository;
import com.casahost.backend.properties.entity.Property;
import com.casahost.backend.properties.entity.PropertyStatus;
import com.casahost.backend.properties.entity.PropertyType;
import com.casahost.backend.properties.repository.PropertyRepository;
import com.casahost.backend.users.entity.Role;
import com.casahost.backend.users.entity.User;
import com.casahost.backend.users.repository.UserRepository;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.boot.CommandLineRunner;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Component;

import java.time.LocalDateTime;
import java.util.Arrays;
import java.util.List;
import java.util.stream.Collectors;

import com.casahost.backend.rooms.entity.Room;
import com.casahost.backend.rooms.repository.RoomRepository;

@Component
@RequiredArgsConstructor
@Slf4j
public class DatabaseSeeder implements CommandLineRunner {

    private final UserRepository userRepository;
    private final com.casahost.backend.tenants.repository.TenantRepository tenantRepository;
    private final com.casahost.backend.tenants.repository.TenantMembershipRepository tenantMembershipRepository;
    private final PropertyRepository propertyRepository;
    private final RoomRepository roomRepository;
    private final DeviceRepository deviceRepository;
    private final AlertRepository alertRepository;
    private final EventRepository eventRepository;
    private final PasswordEncoder passwordEncoder;
    private final com.casahost.backend.auth.repository.OwnerPortalEntitlementRepository ownerPortalEntitlementRepository;

    @Override
    public void run(String... args) throws Exception {
        // Safe Orphan TenantMembership Repair for Development Environment
        List<User> ownersWithoutTenant = userRepository.findAll().stream()
                .filter(u -> u.getRole() == Role.OWNER || u.getRole() == Role.VIP_OWNER)
                .filter(u -> tenantMembershipRepository.findByUserIdAndStatus(u.getId(), com.casahost.backend.tenants.entity.MembershipStatus.ACTIVE).isEmpty())
                .collect(Collectors.toList());

        if (!ownersWithoutTenant.isEmpty()) {
            log.info("Repairing {} orphan owners with missing active tenant membership...", ownersWithoutTenant.size());
            com.casahost.backend.tenants.entity.Tenant defaultTenant = tenantRepository.findById("tenant-casahost-global-01").orElseGet(() ->
                    tenantRepository.save(com.casahost.backend.tenants.entity.Tenant.builder()
                            .id("tenant-casahost-global-01")
                            .name("Casahost Global Portfolio")
                            .code("GLOBAL")
                            .tier(com.casahost.backend.tenants.entity.TenantTier.ENTERPRISE)
                            .status(com.casahost.backend.tenants.entity.TenantStatus.ACTIVE)
                            .build())
            );

            for (User orphan : ownersWithoutTenant) {
                tenantMembershipRepository.save(com.casahost.backend.tenants.entity.TenantMembership.builder()
                        .userId(orphan.getId())
                        .tenantId(defaultTenant.getId())
                        .role(com.casahost.backend.tenants.entity.TenantRole.MEMBER)
                        .status(com.casahost.backend.tenants.entity.MembershipStatus.ACTIVE)
                        .build());
            }
        }

        // Auto-provision entitlements for existing owners. Authentication
        // credentials are never seeded with a shared/default value.
        List<User> existingOwners = userRepository.findAll().stream()
                .filter(u -> u.getRole() == Role.OWNER || u.getRole() == Role.VIP_OWNER)
                .collect(Collectors.toList());

        for (User ownerUser : existingOwners) {
            if (ownerPortalEntitlementRepository.findByUserId(ownerUser.getId()).isEmpty()) {
                ownerPortalEntitlementRepository.save(com.casahost.backend.auth.entity.OwnerPortalEntitlement.builder()
                        .userId(ownerUser.getId())
                        .tenantId("tenant-casahost-global-01")
                        .status(com.casahost.backend.auth.entity.EntitlementStatus.ACTIVE)
                        .invitationReference("invite_" + ownerUser.getId())
                        .invitationStatus("CONSUMED")
                        .build());
            }

        }

        if (userRepository.count() > 0) {
            log.info("Database is already seeded.");
            return;
        }

        log.info("Seeding database with default mock data...");

        // 0. Seed Default Tenant
        com.casahost.backend.tenants.entity.Tenant globalTenant = com.casahost.backend.tenants.entity.Tenant.builder()
                .id("tenant-casahost-global-01")
                .name("Casahost Global Portfolio")
                .code("GLOBAL")
                .tier(com.casahost.backend.tenants.entity.TenantTier.ENTERPRISE)
                .status(com.casahost.backend.tenants.entity.TenantStatus.ACTIVE)
                .build();
        tenantRepository.save(globalTenant);

        // 1. Seed Users
        User admin = User.builder()
                .firstName("Ismail")
                .lastName("Isbah")
                .email("admin@casahost.com")
                .password(passwordEncoder.encode("admin123"))
                .phone("+212612345678")
                .address("Boulevard d'Anfa, Casablanca")
                .role(Role.ADMIN)
                .build();

        User owner = User.builder()
                .firstName("Hamza")
                .lastName("Elghandour")
                .email("owner@casahost.com")
                .password(passwordEncoder.encode("owner123"))
                .phone("+212687654321")
                .address("Gauthier, Casablanca")
                .role(Role.OWNER)
                .build();

        User user = User.builder()
                .firstName("Anas")
                .lastName("Ennadif")
                .email("user@casahost.com")
                .password(passwordEncoder.encode("user123"))
                .phone("+212699887766")
                .address("Maârif, Casablanca")
                .role(Role.USER)
                .build();

        User provider = User.builder()
                .firstName("Service")
                .lastName("Provider")
                .email("provider@casahost.com")
                .password(passwordEncoder.encode("provider123"))
                .phone("+212611223344")
                .address("Technopark, Casablanca")
                .role(Role.PROVIDER)
                .build();

        userRepository.saveAll(Arrays.asList(admin, owner, user, provider));

        tenantMembershipRepository.saveAll(Arrays.asList(
                com.casahost.backend.tenants.entity.TenantMembership.builder()
                        .userId(admin.getId())
                        .tenantId(globalTenant.getId())
                        .role(com.casahost.backend.tenants.entity.TenantRole.TENANT_ADMIN)
                        .status(com.casahost.backend.tenants.entity.MembershipStatus.ACTIVE)
                        .build(),
                com.casahost.backend.tenants.entity.TenantMembership.builder()
                        .userId(owner.getId())
                        .tenantId(globalTenant.getId())
                        .role(com.casahost.backend.tenants.entity.TenantRole.TENANT_ADMIN)
                        .status(com.casahost.backend.tenants.entity.MembershipStatus.ACTIVE)
                        .build()
        ));

        // 2. Seed Properties
        Property villa = Property.builder()
                .tenantId("tenant-casahost-global-01")
                .name("Villa d'Anfa")
                .type(PropertyType.VILLA)
                .address("12 Rue des Almohades")
                .city("Casablanca")
                .country("Morocco")
                .status(PropertyStatus.ACTIVE)
                .ownerId(owner.getId())
                .photoUrl("https://images.unsplash.com/photo-1512917774080-9991f1c4c750?auto=format&fit=crop&w=600&q=80")
                .build();

        Property apartment = Property.builder()
                .tenantId("tenant-casahost-global-01")
                .name("Appartement Marina")
                .type(PropertyType.APARTMENT)
                .address("Résidence Ocean View, Marina")
                .city("Agadir")
                .country("Morocco")
                .status(PropertyStatus.ACTIVE)
                .ownerId(owner.getId())
                .photoUrl("https://images.unsplash.com/photo-1545324418-cc1a3fa10c00?auto=format&fit=crop&w=600&q=80")
                .build();

        propertyRepository.saveAll(Arrays.asList(villa, apartment));

        // 2b. Seed Rooms for Villa d'Anfa
        Room roomSalon = Room.builder()
                .name("Salon")
                .type(com.casahost.backend.rooms.entity.RoomType.LIVING_ROOM)
                .propertyId(villa.getId())
                .boxId("BOX_RPI_ROOM_01")
                .build();

        Room roomEntree = Room.builder()
                .name("Entrée Principale")
                .type(com.casahost.backend.rooms.entity.RoomType.ENTRANCE)
                .propertyId(villa.getId())
                .boxId("BOX_ESP32_CENTRAL")
                .build();

        Room roomChambre = Room.builder()
                .name("Chambre Principale")
                .type(com.casahost.backend.rooms.entity.RoomType.BEDROOM)
                .propertyId(apartment.getId())
                .boxId("BOX_RPI_ROOM_02")
                .build();

        roomRepository.saveAll(Arrays.asList(roomSalon, roomEntree, roomChambre));

        // 3. Seed Devices for Villa
        Device light1 = Device.builder()
                .name("Lumière Salon")
                .type("LIGHT")
                .status("OFF")
                .lastSignal(LocalDateTime.now())
                .housingId(villa.getId())
                .roomId(roomSalon.getId())
                .boxId("BOX_RPI_ROOM_01")
                .build();

        Device door1 = Device.builder()
                .name("Porte Principale")
                .type("DOOR")
                .status("LOCKED")
                .lastSignal(LocalDateTime.now())
                .housingId(villa.getId())
                .roomId(roomEntree.getId())
                .boxId("BOX_ESP32_CENTRAL")
                .build();

        Device ac = Device.builder()
                .name("Climatisation Salon")
                .type("AIR_CONDITIONER")
                .status("22")
                .lastSignal(LocalDateTime.now())
                .housingId(villa.getId())
                .roomId(roomSalon.getId())
                .boxId("BOX_RPI_ROOM_01")
                .build();

        Device power = Device.builder()
                .name("Compteur Énergie")
                .type("ENERGY_METER")
                .status("12.4")
                .lastSignal(LocalDateTime.now())
                .housingId(villa.getId())
                .roomId(roomEntree.getId())
                .boxId("BOX_ESP32_CENTRAL")
                .build();

        Device smoke = Device.builder()
                .name("Détecteur de Fumée")
                .type("SENSOR")
                .status("NORMAL")
                .lastSignal(LocalDateTime.now())
                .housingId(villa.getId())
                .roomId(roomSalon.getId())
                .boxId("BOX_RPI_ROOM_01")
                .build();

        deviceRepository.saveAll(Arrays.asList(light1, door1, ac, power, smoke));

        // 4. Seed Devices for Apartment
        Device light2 = Device.builder()
                .name("Lumière Chambre")
                .type("LIGHT")
                .status("ON")
                .lastSignal(LocalDateTime.now())
                .housingId(apartment.getId())
                .roomId(roomChambre.getId())
                .boxId("BOX_RPI_ROOM_02")
                .build();

        Device door2 = Device.builder()
                .name("Porte Entrée")
                .type("DOOR")
                .status("UNLOCKED")
                .lastSignal(LocalDateTime.now())
                .housingId(apartment.getId())
                .roomId(roomChambre.getId())
                .boxId("BOX_RPI_ROOM_02")
                .build();

        deviceRepository.saveAll(Arrays.asList(light2, door2));

        // 5. Seed Events
        eventRepository.save(Event.builder()
                .type("AUTH_LOGIN")
                .source("USER")
                .description("User owner@casahost.com logged in successfully")
                .severity("INFO")
                .housingId(villa.getId())
                .build());

        eventRepository.save(Event.builder()
                .type("COMMAND")
                .source("USER")
                .description("Command UNLOCK executed successfully on Porte Principale")
                .severity("INFO")
                .housingId(villa.getId())
                .deviceId(door1.getId())
                .build());

        // 6. Seed Alerts
        alertRepository.save(Alert.builder()
                .level("LOW")
                .category("TEMPERATURE")
                .message("High temperature warning: Climatisation Salon detected 32°C")
                .status("RESOLVED")
                .housingId(villa.getId())
                .deviceId(ac.getId())
                .resolvedAt(LocalDateTime.now().minusHours(1))
                .build());

        log.info("Database seeding completed successfully!");
    }
}
