package com.casahost.backend.execution.controller;

import com.casahost.backend.common.exception.CustomException;
import com.casahost.backend.common.security.AuthenticatedPrincipal;
import com.casahost.backend.execution.service.DeviceExecutionService;
import com.casahost.backend.execution.repository.DeviceCommandRepository;
import com.casahost.backend.permissions.service.DeviceAuthorizationService;
import com.casahost.backend.users.entity.User;
import com.casahost.backend.users.repository.UserRepository;
import lombok.Data;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.*;

import java.util.Map;
import java.time.Instant;

@RestController
@RequestMapping("/api/owner/devices")
@RequiredArgsConstructor
@Slf4j
public class OwnerDeviceCommandController {

    private final DeviceExecutionService deviceExecutionService;
    private final UserRepository userRepository;
    private final DeviceCommandRepository deviceCommandRepository;
    private final DeviceAuthorizationService deviceAuthorizationService;

    /** A submission response is not execution evidence. Only this scoped,
     * persisted command status can establish terminal success for a client. */
    public record CommandStatusView(Long commandId, String requestId, String status,
                                    String failureCode, Instant completedAt) { }

    @Value("${casahost.devices.command-trace:false}")
    private boolean commandTraceEnabled;

    @Data
    public static class CommandRequest {
        private String command;
        private String parameters;
    }

    @PostMapping("/{deviceId}/commands")
    public ResponseEntity<?> executeCommand(
            Authentication authentication,
            @PathVariable Long deviceId,
            @RequestBody CommandRequest request,
            @RequestHeader(value = "X-Correlation-Id", required = false) String correlationId) {

        if (commandTraceEnabled) {
            log.info("[DEVICE COMMAND TRACE] phase=SPRING_RECEIVED deviceId={} command={} correlationId={}",
                    deviceId, request != null ? request.getCommand() : null,
                    correlationId);
        }
        Long userId = resolveAuthenticatedUserId(authentication);
        try {
            Map<String, Object> result = deviceExecutionService.executeOwnerCommand(
                    userId,
                    deviceId,
                    request.getCommand(),
                    request.getParameters()
            );
            return ResponseEntity.status(HttpStatus.ACCEPTED).body(result);
        } catch (SecurityException e) {
            return ResponseEntity.status(HttpStatus.FORBIDDEN).body(Map.of("error", e.getMessage()));
        } catch (IllegalArgumentException | IllegalStateException e) {
            return ResponseEntity.status(HttpStatus.UNPROCESSABLE_ENTITY).body(Map.of("error", e.getMessage()));
        }
    }

    @GetMapping("/{deviceId}/commands/{requestId}")
    public ResponseEntity<CommandStatusView> commandStatus(Authentication authentication,
                                                            @PathVariable Long deviceId,
                                                            @PathVariable String requestId) {
        Long userId = resolveAuthenticatedUserId(authentication);
        // Re-check current property/device access; never reveal a command
        // belonging to another owner or a device outside this scope.
        deviceAuthorizationService.resolveOwnerDeviceDetail(userId, deviceId);
        var command = deviceCommandRepository.findByRequestId(requestId).orElse(null);
        if (command == null || !deviceId.equals(command.getControllableDeviceId())
                || !userId.equals(command.getRequestedByUserId())) {
            return ResponseEntity.notFound().build();
        }
        return ResponseEntity.ok(new CommandStatusView(command.getId(), command.getRequestId(),
                command.getStatus().name(), command.getFailureCode(), command.getCompletedAt()));
    }


    private Long resolveAuthenticatedUserId(Authentication authentication) {
        if (authentication == null || authentication.getName() == null) {
            throw new CustomException("Unauthenticated request", HttpStatus.UNAUTHORIZED);
        }
        if (authentication.getPrincipal() instanceof AuthenticatedPrincipal principal
                && principal.getUserId() != null) {
            return principal.getUserId();
        }
        return userRepository.findByEmail(authentication.getName())
                .map(User::getId)
                .orElseThrow(() -> new CustomException("Authenticated user not found", HttpStatus.UNAUTHORIZED));
    }
}
