package com.casahost.backend.users.controller;

import com.casahost.backend.common.controller.BaseController;
import com.casahost.backend.common.security.AuthenticatedPrincipal;
import com.casahost.backend.properties.repository.PropertyRepository;
import com.casahost.backend.users.dto.AdminUserDirectoryResponse;
import com.casahost.backend.users.dto.AdminUserCreateRequest;
import com.casahost.backend.users.dto.UserResponse;
import com.casahost.backend.users.entity.Role;
import com.casahost.backend.users.entity.User;
import com.casahost.backend.users.repository.UserRepository;
import com.casahost.backend.users.service.UserService;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.security.SecurityRequirement;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;

import java.time.LocalDateTime;
import java.util.List;
import java.util.stream.Collectors;

@RestController
@RequestMapping("/api/admin/users")
@RequiredArgsConstructor
@PreAuthorize("hasRole('SUPER_ADMIN') or hasRole('ADMIN')")
@Tag(name = "Admin Users API", description = "Administrative User Directory & User Lifecycle CRUD")
@SecurityRequirement(name = "bearerAuth")
public class AdminUserController extends BaseController {

    private final UserRepository userRepository;
    private final UserService userService;
    private final PropertyRepository propertyRepository;
    private final com.casahost.backend.tenants.repository.TenantMembershipRepository tenantMembershipRepository;
    private final com.casahost.backend.devices.repository.ControllableDeviceRepository controllableDeviceRepository;
    private final com.casahost.backend.auth.service.AuthService authService;
    private final com.casahost.backend.auth.repository.ActivationCredentialRepository activationCredentialRepository;
    private final com.casahost.backend.tenants.repository.TenantRepository tenantRepository;

    @GetMapping("/tenants/lookup")
    @Operation(summary = "Get lightweight Client Accounts (Tenants) lookup list for Admin selectors")
    public ResponseEntity<List<TenantLookupDto>> getTenantLookup() {
        List<com.casahost.backend.tenants.entity.Tenant> tenants = tenantRepository.findAll();
        List<com.casahost.backend.properties.entity.Property> properties = propertyRepository.findAll();
        List<com.casahost.backend.tenants.entity.TenantMembership> memberships = tenantMembershipRepository.findAll();
        List<User> users = userRepository.findAll();

        java.util.Map<String, String> ownerNameByTenant = new java.util.HashMap<>();
        for (com.casahost.backend.tenants.entity.TenantMembership m : memberships) {
            if (m.getUserId() != null && m.getTenantId() != null) {
                users.stream().filter(u -> u.getId().equals(m.getUserId())).findFirst().ifPresent(u -> {
                    ownerNameByTenant.putIfAbsent(m.getTenantId(), (u.getFirstName() + " " + u.getLastName()).trim());
                });
            }
        }

        java.util.Map<String, Long> propCountByTenant = properties.stream()
                .filter(p -> p.getTenantId() != null)
                .collect(Collectors.groupingBy(com.casahost.backend.properties.entity.Property::getTenantId, Collectors.counting()));

        List<TenantLookupDto> dtos = tenants.stream().map(t -> TenantLookupDto.builder()
                .id(t.getId())
                .name(t.getName())
                .code(t.getCode())
                .status(t.getStatus() != null ? t.getStatus().name() : "ACTIVE")
                .ownerName(ownerNameByTenant.getOrDefault(t.getId(), "Primary Owner"))
                .propertyCount(propCountByTenant.getOrDefault(t.getId(), 0L))
                .build()).collect(Collectors.toList());

        return ResponseEntity.ok(dtos);
    }

    @lombok.Data
    @lombok.Builder
    @lombok.AllArgsConstructor
    @lombok.NoArgsConstructor
    public static class TenantLookupDto {
        private String id;
        private String name;
        private String code;
        private String status;
        private String ownerName;
        private Long propertyCount;
    }

    @GetMapping("/lookup")
    @Operation(summary = "Get lightweight User lookup list for Admin selectors")
    public ResponseEntity<List<UserLookupDto>> getUserLookup(
            @RequestParam(required = false) String role,
            @RequestParam(required = false) String search
    ) {
        List<User> users = userRepository.findAll();
        List<UserLookupDto> list = users.stream()
                .filter(u -> {
                    if (role != null && !role.isBlank()) {
                        if ("OWNER".equalsIgnoreCase(role)) {
                            return u.getRole() == Role.OWNER || u.getRole() == Role.VIP_OWNER;
                        }
                        return u.getRole() != null && u.getRole().name().equalsIgnoreCase(role);
                    }
                    return true;
                })
                .filter(u -> {
                    if (search != null && !search.isBlank()) {
                        String s = search.toLowerCase();
                        String fullName = (u.getFirstName() + " " + u.getLastName()).toLowerCase();
                        return fullName.contains(s) || (u.getEmail() != null && u.getEmail().toLowerCase().contains(s));
                    }
                    return true;
                })
                .map(u -> new UserLookupDto(u.getId(), (u.getFirstName() + " " + u.getLastName()).trim(), u.getEmail(), u.getRole() != null ? u.getRole().name() : "USER"))
                .collect(Collectors.toList());
        return ResponseEntity.ok(list);
    }

    @GetMapping("/directory")
    @Operation(summary = "Get paginated VIP User Directory snapshot for Admin")
    public ResponseEntity<AdminUserDirectoryResponse> getUserDirectorySnapshot(
            @RequestParam(defaultValue = "0") int page,
            @RequestParam(defaultValue = "20") int size,
            @RequestParam(required = false) String search,
            @RequestParam(required = false) String role,
            @RequestParam(required = false) String status
    ) {
        int boundedPage = Math.max(0, page);
        int boundedSize = Math.max(1, Math.min(size, 100));

        org.springframework.data.domain.Pageable pageable = org.springframework.data.domain.PageRequest.of(
                boundedPage,
                boundedSize,
                org.springframework.data.domain.Sort.by(org.springframework.data.domain.Sort.Direction.DESC, "createdAt")
                        .and(org.springframework.data.domain.Sort.by(org.springframework.data.domain.Sort.Direction.DESC, "id"))
        );

        org.springframework.data.domain.Page<User> userPage = userService.searchUsers(search, role, status, pageable);

        List<com.casahost.backend.properties.entity.Property> allProperties = propertyRepository.findAll();
        List<com.casahost.backend.devices.entity.ControllableDevice> allDevices = controllableDeviceRepository.findAll();

        java.util.Map<Long, Long> propertyCountByOwner = allProperties.stream()
                .filter(p -> p.getOwnerId() != null)
                .collect(Collectors.groupingBy(com.casahost.backend.properties.entity.Property::getOwnerId, Collectors.counting()));

        java.util.Map<Long, Long> deviceCountByProperty = allDevices.stream()
                .filter(d -> d.getPropertyId() != null)
                .collect(Collectors.groupingBy(com.casahost.backend.devices.entity.ControllableDevice::getPropertyId, Collectors.counting()));

        java.util.Map<Long, Long> deviceCountByOwner = new java.util.HashMap<>();
        for (com.casahost.backend.properties.entity.Property p : allProperties) {
            if (p.getOwnerId() != null && p.getId() != null) {
                long devCount = deviceCountByProperty.getOrDefault(p.getId(), 0L);
                deviceCountByOwner.put(p.getOwnerId(), deviceCountByOwner.getOrDefault(p.getOwnerId(), 0L) + devCount);
            }
        }

        List<AdminUserDirectoryResponse.UserDirectoryItemDto> userDtos = userPage.getContent().stream().map(u -> {
            long propCount = propertyCountByOwner.getOrDefault(u.getId(), 0L);
            long devCount = deviceCountByOwner.getOrDefault(u.getId(), 0L);

            return AdminUserDirectoryResponse.UserDirectoryItemDto.builder()
                    .id(u.getId())
                    .email(u.getEmail())
                    .firstName(u.getFirstName())
                    .lastName(u.getLastName())
                    .role(u.getRole() != null ? u.getRole().name() : "USER")
                    .phone(u.getPhone())
                    .status("ACTIVE")
                    .propertyCount(propCount)
                    .deviceCount(devCount)
                    .createdAt(u.getCreatedAt() != null ? u.getCreatedAt().toString() : LocalDateTime.now().toString())
                    .build();
        }).collect(Collectors.toList());

        long totalUsers = userRepository.count();
        long totalOwners = userRepository.countByRole(Role.OWNER);
        long totalAdmins = userRepository.countByRole(Role.ADMIN) + userRepository.countByRole(Role.SUPER_ADMIN);

        AdminUserDirectoryResponse.KpiSummary kpis = AdminUserDirectoryResponse.KpiSummary.builder()
                .totalUsers(totalUsers)
                .totalOwners(totalOwners)
                .totalAdmins(totalAdmins)
                .activeUsers(totalUsers)
                .build();

        return ResponseEntity.ok(AdminUserDirectoryResponse.builder()
                .users(userDtos)
                .kpis(kpis)
                .page(userPage.getNumber())
                .size(userPage.getSize())
                .totalElements(userPage.getTotalElements())
                .totalPages(userPage.getTotalPages())
                .first(userPage.isFirst())
                .last(userPage.isLast())
                .build());
    }

    @lombok.Data
    @lombok.AllArgsConstructor
    @lombok.NoArgsConstructor
    public static class UserLookupDto {
        private Long id;
        private String displayName;
        private String email;
        private String role;
    }

    @GetMapping("/{id}")
    @Operation(summary = "Get User Details for Admin")
    public ResponseEntity<com.casahost.backend.users.dto.AdminUserDetailsResponse> getUserById(@PathVariable Long id) {
        User user = userRepository.findById(id)
                .orElseThrow(() -> new com.casahost.backend.common.exception.CustomException("User not found", HttpStatus.NOT_FOUND, "USER_NOT_FOUND"));

        List<com.casahost.backend.properties.entity.Property> properties = propertyRepository.findByOwnerId(id);
        boolean pinConfigured = activationCredentialRepository.findFirstByUserIdOrderByCreatedAtDesc(id).isPresent();
        List<com.casahost.backend.tenants.entity.TenantMembership> memberships = tenantMembershipRepository.findByUserId(id);

        List<com.casahost.backend.users.dto.AdminUserDetailsResponse.AdminUserTenantMembershipDto> membershipDtos = memberships.stream()
                .map(m -> com.casahost.backend.users.dto.AdminUserDetailsResponse.AdminUserTenantMembershipDto.builder()
                        .tenantId(m.getTenantId())
                        .role(m.getRole() != null ? m.getRole().name() : "MEMBER")
                        .status(m.getStatus() != null ? m.getStatus().name() : "ACTIVE")
                        .build())
                .collect(Collectors.toList());

        List<com.casahost.backend.users.dto.AdminUserDetailsResponse.AdminUserPropertyDto> propDtos = properties.stream()
                .map(p -> com.casahost.backend.users.dto.AdminUserDetailsResponse.AdminUserPropertyDto.builder()
                        .id(p.getId())
                        .name(p.getName())
                        .city(p.getCity())
                        .build())
                .collect(Collectors.toList());

        return ResponseEntity.ok(com.casahost.backend.users.dto.AdminUserDetailsResponse.builder()
                .id(user.getId())
                .firstName(user.getFirstName())
                .lastName(user.getLastName())
                .email(user.getEmail())
                .phone(user.getPhone())
                .address(user.getAddress())
                .role(user.getRole())
                .isPinConfigured(pinConfigured)
                .properties(propDtos)
                .tenantMemberships(membershipDtos)
                .createdAt(user.getCreatedAt())
                .updatedAt(user.getUpdatedAt())
                .build());
    }

    @PostMapping("/{userId}/owner-pin/reset")
    @Operation(summary = "Reset / Provision Owner Activation PIN via Admin")
    public ResponseEntity<com.casahost.backend.auth.dto.ActivationPinResponse> resetOwnerPin(@PathVariable Long userId) {
        String correlationId = "admin-pin-" + java.util.UUID.randomUUID().toString().substring(0, 8);
        com.casahost.backend.auth.dto.ActivationPinResponse response = authService.provisionActivationPin(userId, correlationId);
        return ResponseEntity.ok(response);
    }

    @PostMapping
    @Operation(summary = "Create user via Admin")
    public ResponseEntity<UserResponse> createUser(@Valid @RequestBody AdminUserCreateRequest request) {
        UserResponse response = userService.createAdminUser(request);
        return ResponseEntity.status(HttpStatus.CREATED).body(response);
    }

    @PutMapping("/{id}")
    @Operation(summary = "Update user profile via Admin")
    public ResponseEntity<UserResponse> updateUser(
            @PathVariable Long id,
            @Valid @RequestBody UserResponse request,
            @AuthenticationPrincipal AuthenticatedPrincipal principal
    ) {
        UserResponse response = userService.updateUser(id, request, principal);
        return ResponseEntity.ok(response);
    }

    @DeleteMapping("/{id}")
    @Operation(summary = "Delete user via Admin")
    public ResponseEntity<Void> deleteUser(@PathVariable Long id) {
        userService.deleteUser(id);
        return ResponseEntity.noContent().build();
    }
}
