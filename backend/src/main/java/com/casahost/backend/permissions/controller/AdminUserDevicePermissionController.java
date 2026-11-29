package com.casahost.backend.permissions.controller;

import com.casahost.backend.common.exception.CustomException;
import com.casahost.backend.permissions.dto.AdminUserDevicePermissionRequest;
import com.casahost.backend.permissions.dto.AdminUserDevicePermissionResponse;
import com.casahost.backend.permissions.dto.AdminOwnerDevicePermissionBatchRequest;
import com.casahost.backend.permissions.dto.AdminOwnerDevicePermissionResponse;
import com.casahost.backend.permissions.dto.PermissionSimulationRequest;
import com.casahost.backend.permissions.dto.PermissionSimulationResponse;
import com.casahost.backend.permissions.service.AdminUserDevicePermissionService;
import com.casahost.backend.permissions.service.DeviceAuthorizationService;
import com.casahost.backend.users.entity.User;
import com.casahost.backend.users.repository.UserRepository;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.*;
import org.springframework.security.access.prepost.PreAuthorize;

import java.util.List;
import java.util.UUID;

@RestController
@RequestMapping("/api/admin/users")
@RequiredArgsConstructor
@PreAuthorize("hasAnyRole('SUPER_ADMIN','ADMIN','OPERATIONS_ADMIN','TECHNICAL_ADMIN')")
public class AdminUserDevicePermissionController {

    private final AdminUserDevicePermissionService adminUserDevicePermissionService;
    private final DeviceAuthorizationService deviceAuthorizationService;
    private final UserRepository userRepository;

    @GetMapping("/{userId}/properties/{propertyId}/device-permissions")
    public ResponseEntity<AdminOwnerDevicePermissionResponse> getPropertyWorkspace(
            @PathVariable Long userId, @PathVariable Long propertyId) {
        return ResponseEntity.ok(adminUserDevicePermissionService.getPropertyWorkspace(userId, propertyId));
    }

    @PutMapping("/{userId}/properties/{propertyId}/device-permissions")
    public ResponseEntity<AdminOwnerDevicePermissionResponse> savePropertyWorkspace(
            @PathVariable Long userId,
            @PathVariable Long propertyId,
            @Valid @RequestBody AdminOwnerDevicePermissionBatchRequest request,
            @RequestHeader(value = "X-Correlation-ID", required = false) String correlationId,
            Authentication authentication) {
        User adminUser = resolveAuthenticatedUser(authentication);
        String corrId = correlationId != null ? correlationId : "corr-" + UUID.randomUUID();
        return ResponseEntity.ok(adminUserDevicePermissionService.savePropertyWorkspace(userId, propertyId, request,
                adminUser != null ? adminUser.getId() : null, corrId));
    }

    @GetMapping("/{userId}/device-permissions")
    public ResponseEntity<List<AdminUserDevicePermissionResponse>> getUserDevicePermissions(
            @PathVariable("userId") Long userId) {
        List<AdminUserDevicePermissionResponse> list = adminUserDevicePermissionService.getUserDevicePermissions(userId);
        return ResponseEntity.ok(list);
    }

    @GetMapping("/{userId}/device-permissions/{deviceId}")
    public ResponseEntity<AdminUserDevicePermissionResponse> getUserDevicePermissionDetail(
            @PathVariable("userId") Long userId,
            @PathVariable("deviceId") Long deviceId) {
        AdminUserDevicePermissionResponse perm = adminUserDevicePermissionService.getUserDevicePermission(userId, deviceId);
        return ResponseEntity.ok(perm);
    }

    @PutMapping("/{userId}/device-permissions/{deviceId}")
    public ResponseEntity<AdminUserDevicePermissionResponse> upsertUserDevicePermission(
            @PathVariable("userId") Long userId,
            @PathVariable("deviceId") Long deviceId,
            @Valid @RequestBody AdminUserDevicePermissionRequest request,
            @RequestHeader(value = "X-Correlation-ID", required = false) String correlationId,
            Authentication authentication) {

        User adminUser = resolveAuthenticatedUser(authentication);
        String corrId = correlationId != null ? correlationId : "corr-" + UUID.randomUUID();

        AdminUserDevicePermissionResponse perm = adminUserDevicePermissionService.upsertUserDevicePermission(
                userId, deviceId, request, adminUser.getId(), corrId);
        return ResponseEntity.ok(perm);
    }

    @DeleteMapping("/{userId}/device-permissions/{deviceId}")
    public ResponseEntity<AdminUserDevicePermissionResponse> revokeUserDevicePermission(
            @PathVariable("userId") Long userId,
            @PathVariable("deviceId") Long deviceId,
            @RequestHeader(value = "X-Correlation-ID", required = false) String correlationId) {

        String corrId = correlationId != null ? correlationId : "corr-" + UUID.randomUUID();
        AdminUserDevicePermissionResponse perm = adminUserDevicePermissionService.revokeUserDevicePermission(userId, deviceId, corrId);
        return ResponseEntity.ok(perm);
    }

    @PostMapping("/{userId}/device-permissions/simulate")
    public ResponseEntity<PermissionSimulationResponse> simulatePermission(
            @PathVariable("userId") Long userId,
            @Valid @RequestBody PermissionSimulationRequest request) {

        request.setUserId(userId);
        PermissionSimulationResponse response = deviceAuthorizationService.simulatePermission(request);
        return ResponseEntity.ok(response);
    }

    private User resolveAuthenticatedUser(Authentication authentication) {
        if (authentication == null || authentication.getName() == null) {
            return null;
        }
        return userRepository.findByEmail(authentication.getName()).orElse(null);
    }
}
