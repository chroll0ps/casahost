package com.casahost.backend.execution.controller;

import com.casahost.backend.common.response.ApiResponse;
import com.casahost.backend.execution.dto.ControllerConfigRepublishResponse;
import com.casahost.backend.execution.service.ControllerConfigService;
import lombok.RequiredArgsConstructor;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/admin/controllers")
@RequiredArgsConstructor
@PreAuthorize("hasAnyRole('SUPER_ADMIN','ADMIN','OPERATIONS_ADMIN','TECHNICAL_ADMIN')")
public class AdminControllerConfigController {

    private final ControllerConfigService controllerConfigService;

    @PostMapping("/{controllerNodeId}/config/republish")
    public ResponseEntity<ApiResponse<ControllerConfigRepublishResponse>> republish(
            @PathVariable Long controllerNodeId
    ) {
        ControllerConfigRepublishResponse response = controllerConfigService.republishCurrentConfig(controllerNodeId);
        return ResponseEntity.ok(ApiResponse.success(response, "Controller configuration republished successfully"));
    }
}
