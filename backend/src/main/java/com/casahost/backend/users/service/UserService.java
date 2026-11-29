package com.casahost.backend.users.service;

import com.casahost.backend.auth.dto.RegisterRequest;
import com.casahost.backend.common.exception.CustomException;
import com.casahost.backend.common.security.AuthenticatedPrincipal;
import com.casahost.backend.execution.service.DeviceSseEmitterService;
import com.casahost.backend.users.dto.UserResponse;
import com.casahost.backend.users.dto.AdminUserCreateRequest;
import com.casahost.backend.users.entity.Role;
import com.casahost.backend.users.entity.User;
import com.casahost.backend.users.mapper.UserMapper;
import com.casahost.backend.users.repository.UserRepository;
import lombok.RequiredArgsConstructor;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.http.HttpStatus;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import org.springframework.data.jpa.domain.Specification;
import jakarta.persistence.criteria.Predicate;
import java.util.ArrayList;
import java.util.List;

@Service
@RequiredArgsConstructor
public class UserService {

    private final UserRepository userRepository;
    private final com.casahost.backend.tenants.service.ClientProvisioningService clientProvisioningService;
    private final PasswordEncoder passwordEncoder;
    private final UserMapper userMapper;
    private final com.casahost.backend.tenants.repository.TenantMembershipRepository tenantMembershipRepository;
    private final com.casahost.backend.properties.repository.PropertyMembershipRepository propertyMembershipRepository;
    private final com.casahost.backend.auth.repository.ActivationCredentialRepository activationCredentialRepository;
    private final com.casahost.backend.auth.repository.OwnerWebLoginPinRepository ownerWebLoginPinRepository;
    private final com.casahost.backend.auth.repository.OwnerPortalEntitlementRepository ownerPortalEntitlementRepository;
    private final com.casahost.backend.permissions.repository.UserDevicePermissionRepository userDevicePermissionRepository;
    private final com.casahost.backend.devices.repository.ControllableDeviceRepository controllableDeviceRepository;
    private final com.casahost.backend.devices.repository.ControllerNodeRepository controllerNodeRepository;
    private final com.casahost.backend.rooms.repository.RoomRepository roomRepository;
    private final com.casahost.backend.properties.repository.PropertyRepository propertyRepository;
    private final DeviceSseEmitterService deviceSseEmitterService;

    @Transactional(readOnly = true)
    public Page<User> searchUsers(String search, String role, String status, Pageable pageable) {
        Specification<User> spec = (root, query, cb) -> {
            List<Predicate> predicates = new ArrayList<>();
            if (search != null && !search.isBlank()) {
                String searchLike = "%" + search.trim().toLowerCase() + "%";
                predicates.add(cb.or(
                        cb.like(cb.lower(root.get("firstName")), searchLike),
                        cb.like(cb.lower(root.get("lastName")), searchLike),
                        cb.like(cb.lower(root.get("email")), searchLike)
                ));
            }
            if (role != null && !role.isBlank() && !"ALL".equalsIgnoreCase(role)) {
                try {
                    Role roleEnum = Role.valueOf(role.toUpperCase());
                    predicates.add(cb.equal(root.get("role"), roleEnum));
                } catch (Exception ignored) {}
            }
            return cb.and(predicates.toArray(new Predicate[0]));
        };
        return userRepository.findAll(spec, pageable);
    }

    @Transactional(readOnly = true)
    public Page<UserResponse> getAllUsers(Pageable pageable) {
        return userRepository.findAll(pageable).map(userMapper::toResponse);
    }

    @Transactional(readOnly = true)
    public UserResponse getUserById(Long id, AuthenticatedPrincipal principal) {
        assertUserAccess(id, principal);
        User user = userRepository.findById(id)
                .orElseThrow(() -> new CustomException("User not found", HttpStatus.NOT_FOUND, "USER_NOT_FOUND"));
        return userMapper.toResponse(user);
    }

    @Transactional
    public UserResponse createUser(RegisterRequest request) {
        return clientProvisioningService.provisionOwnerClient(request);
    }

    @Transactional
    public UserResponse createAdminUser(AdminUserCreateRequest request) {
        return clientProvisioningService.provisionAdminUser(request);
    }

    @Transactional
    public UserResponse updateUser(Long id, UserResponse request, AuthenticatedPrincipal principal) {
        assertUserAccess(id, principal);
        User user = userRepository.findById(id)
                .orElseThrow(() -> new CustomException("User not found", HttpStatus.NOT_FOUND, "USER_NOT_FOUND"));

        user.setFirstName(request.getFirstName());
        user.setLastName(request.getLastName());
        user.setPhone(request.getPhone());
        user.setAddress(request.getAddress());
        user.setPhotoUrl(request.getPhotoUrl());
        if (request.getLanguage() != null) user.setLanguage(request.getLanguage());
        if (request.getTheme() != null) user.setTheme(request.getTheme());
        user.setNotificationsEnabled(request.isNotificationsEnabled());

        User updatedUser = userRepository.save(user);
        return userMapper.toResponse(updatedUser);
    }

    private void assertUserAccess(Long targetUserId, AuthenticatedPrincipal principal) {
        if (principal == null || principal.getUserId() == null) {
            throw new CustomException("Authentication required", HttpStatus.UNAUTHORIZED, "UNAUTHORIZED");
        }
        Role role = principal.getPlatformRole();
        if (role != null && role.isAdministrative()) {
            return;
        }
        if ((role == Role.OWNER || role == Role.VIP_OWNER) && principal.getUserId().equals(targetUserId)) {
            return;
        }
        // Do not reveal whether a different user's identifier exists.
        throw new CustomException("User not found", HttpStatus.NOT_FOUND, "USER_NOT_FOUND");
    }

    @Transactional
    public UserResponse updateUserRole(Long id, Role role) {
        User user = userRepository.findById(id)
                .orElseThrow(() -> new CustomException("User not found", HttpStatus.NOT_FOUND, "USER_NOT_FOUND"));

        user.setRole(role);
        User updatedUser = userRepository.save(user);
        deviceSseEmitterService.invalidateUser(id);
        return userMapper.toResponse(updatedUser);
    }

    @Transactional
    public void deleteUser(Long id) {
        User user = userRepository.findById(id)
                .orElseThrow(() -> new CustomException("User not found", HttpStatus.NOT_FOUND, "USER_NOT_FOUND"));

        deviceSseEmitterService.invalidateUser(id);

        try { tenantMembershipRepository.deleteByUserId(id); } catch (Exception ignored) {}
        try { propertyMembershipRepository.deleteByUserId(id); } catch (Exception ignored) {}
        try { activationCredentialRepository.deleteByUserId(id); } catch (Exception ignored) {}
        try { ownerWebLoginPinRepository.deleteByUserId(id); } catch (Exception ignored) {}
        try { ownerPortalEntitlementRepository.deleteByUserId(id); } catch (Exception ignored) {}
        try { userDevicePermissionRepository.deleteByUserId(id); } catch (Exception ignored) {}

        List<com.casahost.backend.properties.entity.Property> ownedProperties = propertyRepository.findByOwnerId(id);
        for (var p : ownedProperties) {
            // Delete property memberships
            List<com.casahost.backend.properties.entity.PropertyMembership> pms = propertyMembershipRepository.findByPropertyId(String.valueOf(p.getId()));
            if (!pms.isEmpty()) propertyMembershipRepository.deleteAll(pms);

            // Delete devices & controllers
            var devList = controllableDeviceRepository.findByPropertyId(p.getId());
            if (!devList.isEmpty()) controllableDeviceRepository.deleteAll(devList);

            var ctrlList = controllerNodeRepository.findByPropertyId(p.getId());
            if (!ctrlList.isEmpty()) controllerNodeRepository.deleteAll(ctrlList);

            // Delete rooms
            var rooms = roomRepository.findByPropertyId(p.getId());
            if (!rooms.isEmpty()) roomRepository.deleteAll(rooms);

            // Delete property entity
            propertyRepository.delete(p);
        }

        userRepository.delete(user);
    }
}
