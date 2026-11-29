package com.casahost.backend.tenants.service;

import com.casahost.backend.auth.dto.RegisterRequest;
import com.casahost.backend.auth.service.AuthService;
import com.casahost.backend.common.exception.CustomException;
import com.casahost.backend.execution.service.DeviceSseEmitterService;
import com.casahost.backend.tenants.entity.MembershipStatus;
import com.casahost.backend.tenants.entity.Tenant;
import com.casahost.backend.tenants.entity.TenantMembership;
import com.casahost.backend.tenants.entity.TenantRole;
import com.casahost.backend.tenants.entity.TenantStatus;
import com.casahost.backend.tenants.entity.TenantTier;
import com.casahost.backend.tenants.repository.TenantMembershipRepository;
import com.casahost.backend.tenants.repository.TenantRepository;
import com.casahost.backend.users.dto.UserResponse;
import com.casahost.backend.users.entity.Role;
import com.casahost.backend.users.entity.User;
import com.casahost.backend.users.mapper.UserMapper;
import com.casahost.backend.users.dto.AdminUserCreateRequest;
import com.casahost.backend.users.repository.UserRepository;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.http.HttpStatus;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.UUID;

@Service
@RequiredArgsConstructor
@Slf4j
public class ClientProvisioningService {

    private final UserRepository userRepository;
    private final TenantRepository tenantRepository;
    private final TenantMembershipRepository tenantMembershipRepository;
    private final PasswordEncoder passwordEncoder;
    private final UserMapper userMapper;
    private final AuthService authService;
    private final DeviceSseEmitterService deviceSseEmitterService;

    /** Admin provisioning never receives or returns a human-visible password. */
    @Transactional
    public UserResponse provisionAdminUser(AdminUserCreateRequest request) {
        String normalizedEmail = request.getEmail() != null ? request.getEmail().trim().toLowerCase() : null;
        if (normalizedEmail == null || normalizedEmail.isBlank()) {
            throw new CustomException("Email address is required", HttpStatus.BAD_REQUEST, "EMAIL_REQUIRED");
        }
        if (userRepository.existsByEmail(normalizedEmail)) {
            throw new CustomException("Email address is already in use by another user account", HttpStatus.CONFLICT, "USER_EMAIL_ALREADY_EXISTS");
        }

        // User.password is non-null for legacy admin login compatibility.  It
        // is an internal random credential; owner authentication is activated
        // with the PIN below and this value is never returned to the client.
        String internalCredential = UUID.randomUUID().toString() + UUID.randomUUID();
        User user = User.builder()
                .firstName(request.getFirstName().trim())
                .lastName(request.getLastName().trim())
                .email(normalizedEmail)
                .password(passwordEncoder.encode(internalCredential))
                .phone(request.getPhone())
                .address(request.getAddress())
                .role(request.getRole())
                .build();
        User savedUser = userRepository.save(user);

        if (savedUser.getRole() == Role.OWNER || savedUser.getRole() == Role.VIP_OWNER) {
            String mode = request.getClientAccountMode() == null ? "NEW_CLIENT" : request.getClientAccountMode().trim().toUpperCase();
            String tenantId;
            if ("EXISTING_CLIENT".equals(mode)) {
                if (request.getTargetTenantId() == null || request.getTargetTenantId().isBlank()) {
                    throw new CustomException("Select an existing Client Account", HttpStatus.BAD_REQUEST, "TENANT_REQUIRED");
                }
                tenantId = request.getTargetTenantId().trim();
                Tenant tenant = tenantRepository.findById(tenantId)
                        .orElseThrow(() -> new CustomException("Selected Client Account was not found", HttpStatus.NOT_FOUND, "TENANT_NOT_FOUND"));
                if (tenant.getStatus() != null && tenant.getStatus() != TenantStatus.ACTIVE) {
                    throw new CustomException("Selected Client Account is not active", HttpStatus.CONFLICT, "TENANT_NOT_ACTIVE");
                }
            } else if ("NEW_CLIENT".equals(mode)) {
                String accountName = request.getClientAccountName() == null ? "" : request.getClientAccountName().trim();
                if (accountName.isBlank()) {
                    accountName = (savedUser.getFirstName() + " " + savedUser.getLastName() + " Account").trim();
                }
                Tenant newTenant = Tenant.builder()
                        .id("tenant-client-" + UUID.randomUUID().toString().replace("-", "").substring(0, 16))
                        .name(accountName)
                        .code("CLI-" + UUID.randomUUID().toString().replace("-", "").substring(0, 12).toUpperCase())
                        .tier(TenantTier.ENTERPRISE)
                        .status(TenantStatus.ACTIVE)
                        .build();
                tenantId = tenantRepository.save(newTenant).getId();
            } else {
                throw new CustomException("Unsupported Client Account mode", HttpStatus.BAD_REQUEST, "INVALID_CLIENT_ACCOUNT_MODE");
            }

            TenantMembership membership = TenantMembership.builder()
                    .userId(savedUser.getId())
                    .tenantId(tenantId)
                    .role(TenantRole.MEMBER)
                    .status(MembershipStatus.ACTIVE)
                    .build();
            tenantMembershipRepository.save(membership);
            deviceSseEmitterService.invalidateUser(savedUser.getId());

            // Generate the existing short-lived activation credential.  The
            // PIN is intentionally not included in the admin create response.
            authService.provisionActivationPin(savedUser.getId(), "admin-user-provisioning");
        }

        return userMapper.toResponse(savedUser);
    }

    @Transactional
    public UserResponse provisionOwnerClient(RegisterRequest request) {
        String normalizedEmail = request.getEmail() != null ? request.getEmail().trim().toLowerCase() : null;
        if (normalizedEmail == null || normalizedEmail.isBlank()) {
            throw new CustomException("Email address is required", HttpStatus.BAD_REQUEST, "EMAIL_REQUIRED");
        }

        if (userRepository.existsByEmail(normalizedEmail)) {
            throw new CustomException("Email address is already in use by another user account", HttpStatus.CONFLICT, "USER_EMAIL_ALREADY_EXISTS");
        }

        String rawPassword = request.getPassword() != null && !request.getPassword().isBlank()
                ? request.getPassword()
                : UUID.randomUUID().toString();

        User user = User.builder()
                .firstName(request.getFirstName() != null ? request.getFirstName().trim() : "")
                .lastName(request.getLastName() != null ? request.getLastName().trim() : "")
                .email(normalizedEmail)
                .password(passwordEncoder.encode(rawPassword))
                .phone(request.getPhone())
                .address(request.getAddress())
                .role(request.getRole() != null ? request.getRole() : Role.OWNER)
                .build();

        User savedUser = userRepository.save(user);

        // Only provision Tenant / TenantMembership for OWNER or VIP_OWNER
        if (savedUser.getRole() == Role.OWNER || savedUser.getRole() == Role.VIP_OWNER) {
            String targetTenantId;

            if ("EXISTING_CLIENT".equalsIgnoreCase(request.getClientAccountMode()) && request.getTargetTenantId() != null && !request.getTargetTenantId().isBlank()) {
                targetTenantId = request.getTargetTenantId();
                if (!tenantRepository.existsById(targetTenantId)) {
                    throw new CustomException("Selected target tenant not found: " + targetTenantId, HttpStatus.BAD_REQUEST, "TENANT_NOT_FOUND");
                }
            } else {
                // NEW_CLIENT Mode (Default for new independent owners)
                String generatedTenantId = "tenant-client-" + UUID.randomUUID().toString().substring(0, 8);
                String accountName = (request.getClientAccountName() != null && !request.getClientAccountName().isBlank())
                        ? request.getClientAccountName().trim()
                        : (savedUser.getFirstName() + " " + savedUser.getLastName() + " Account").trim();
                String uniqueCode = "CLI-" + UUID.randomUUID().toString().replace("-", "").substring(0, 8).toUpperCase();

                Tenant newTenant = Tenant.builder()
                        .id(generatedTenantId)
                        .name(accountName)
                        .code(uniqueCode)
                        .tier(TenantTier.ENTERPRISE)
                        .status(TenantStatus.ACTIVE)
                        .build();

                Tenant savedTenant = tenantRepository.save(newTenant);
                targetTenantId = savedTenant.getId();
                log.info("Provisioned new Tenant [{}] '{}' for Owner user [{}]", savedTenant.getId(), savedTenant.getName(), savedUser.getId());
            }

            TenantMembership membership = TenantMembership.builder()
                    .userId(savedUser.getId())
                    .tenantId(targetTenantId)
                    .role(TenantRole.MEMBER)
                    .status(MembershipStatus.ACTIVE)
                    .build();

            tenantMembershipRepository.save(membership);
            deviceSseEmitterService.invalidateUser(savedUser.getId());
            log.info("Provisioned active TenantMembership for Owner user [{}] in Tenant [{}]", savedUser.getId(), targetTenantId);
        }

        return userMapper.toResponse(savedUser);
    }
}
