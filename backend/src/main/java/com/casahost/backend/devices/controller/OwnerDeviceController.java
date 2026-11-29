package com.casahost.backend.devices.controller;

import com.casahost.backend.devices.dto.OwnerDeviceResponse;
import com.casahost.backend.permissions.service.DeviceAuthorizationService;
import com.casahost.backend.users.entity.User;
import com.casahost.backend.users.repository.UserRepository;
import com.casahost.backend.common.exception.CustomException;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.*;

import java.util.List;

@RestController
@RequestMapping("/api/owner")
@RequiredArgsConstructor
public class OwnerDeviceController {

    private final DeviceAuthorizationService deviceAuthorizationService;
    private final UserRepository userRepository;

    @GetMapping("/devices")
    public ResponseEntity<List<OwnerDeviceResponse>> getOwnerDevices(Authentication authentication) {
        User user = resolveAuthenticatedUser(authentication);
        List<OwnerDeviceResponse> devices = deviceAuthorizationService.resolveOwnerDevicesBatch(user.getId());
        return ResponseEntity.ok(devices);
    }

    @GetMapping("/devices/{deviceId}")
    public ResponseEntity<OwnerDeviceResponse> getOwnerDeviceDetail(
            @PathVariable("deviceId") Long deviceId,
            Authentication authentication) {
        User user = resolveAuthenticatedUser(authentication);
        OwnerDeviceResponse device = deviceAuthorizationService.resolveOwnerDeviceDetail(user.getId(), deviceId);
        return ResponseEntity.ok(device);
    }

    @GetMapping("/properties/{propertyId}/devices")
    public ResponseEntity<List<OwnerDeviceResponse>> getOwnerPropertyDevices(
            @PathVariable("propertyId") Long propertyId,
            Authentication authentication) {
        User user = resolveAuthenticatedUser(authentication);
        List<OwnerDeviceResponse> devices = deviceAuthorizationService.resolveOwnerPropertyDevices(user.getId(), propertyId);
        return ResponseEntity.ok(devices);
    }

    @GetMapping("/rooms/{roomId}/devices")
    public ResponseEntity<List<OwnerDeviceResponse>> getOwnerRoomDevices(
            @PathVariable("roomId") Long roomId,
            Authentication authentication) {
        User user = resolveAuthenticatedUser(authentication);
        List<OwnerDeviceResponse> devices = deviceAuthorizationService.resolveOwnerRoomDevices(user.getId(), roomId);
        return ResponseEntity.ok(devices);
    }

    private User resolveAuthenticatedUser(Authentication authentication) {
        if (authentication == null || authentication.getName() == null) {
            throw new CustomException("Unauthenticated request", HttpStatus.UNAUTHORIZED);
        }
        return userRepository.findByEmail(authentication.getName())
                .orElseThrow(() -> new CustomException("Authenticated user not found", HttpStatus.UNAUTHORIZED));
    }
}
