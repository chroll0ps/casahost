package com.casahost.backend.common.audit;

import com.casahost.backend.common.controller.BaseController;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.security.SecurityRequirement;
import io.swagger.v3.oas.annotations.tags.Tag;
import lombok.RequiredArgsConstructor;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.*;

import java.util.List;

@RestController
@RequestMapping("/api/admin/audit")
@RequiredArgsConstructor
@PreAuthorize("hasRole('SUPER_ADMIN') or hasRole('ADMIN')")
@Tag(name = "Admin Security Audit API", description = "Audit trail and event logging operations")
@SecurityRequirement(name = "bearerAuth")
public class AdminAuditController extends BaseController {

    private final SecurityAuditEventRepository securityAuditEventRepository;

    @GetMapping("/events")
    @Operation(summary = "Get all security audit events")
    public ResponseEntity<List<SecurityAuditEvent>> getAuditEvents() {
        List<SecurityAuditEvent> events = securityAuditEventRepository.findAll();
        return ResponseEntity.ok(events);
    }
}
