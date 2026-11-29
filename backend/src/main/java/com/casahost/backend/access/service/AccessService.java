package com.casahost.backend.access.service;

import com.casahost.backend.access.dto.AccessRequest;
import com.casahost.backend.access.dto.AccessResponse;
import com.casahost.backend.access.entity.Access;
import com.casahost.backend.access.repository.AccessRepository;
import com.casahost.backend.common.exception.CustomException;
import com.casahost.backend.housing.repository.HousingRepository;
import com.casahost.backend.users.repository.UserRepository;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.List;
import java.util.UUID;
import java.util.stream.Collectors;

@Service
@RequiredArgsConstructor
public class AccessService {

    private final AccessRepository accessRepository;
    private final UserRepository userRepository;
    private final HousingRepository housingRepository;

    private AccessResponse toResponse(Access access) {
        if (access == null) return null;
        return AccessResponse.builder()
                .id(access.getId())
                .type(access.getType())
                .tokenOrCode(access.getTokenOrCode())
                .status(access.getStatus())
                .expiresAt(access.getExpiresAt())
                .userId(access.getUserId())
                .housingId(access.getHousingId())
                .createdAt(access.getCreatedAt())
                .build();
    }

    @Transactional(readOnly = true)
    public List<AccessResponse> getAllAccesses() {
        return accessRepository.findAll().stream()
                .map(this::toResponse)
                .collect(Collectors.toList());
    }

    @Transactional(readOnly = true)
    public AccessResponse getAccessById(Long id) {
        Access access = accessRepository.findById(id)
                .orElseThrow(() -> new CustomException("Access not found", HttpStatus.NOT_FOUND, "ACCESS_NOT_FOUND"));
        return toResponse(access);
    }

    @Transactional(readOnly = true)
    public List<AccessResponse> getAccessesByHousingId(Long housingId) {
        return accessRepository.findByHousingId(housingId).stream()
                .map(this::toResponse)
                .collect(Collectors.toList());
    }

    @Transactional(readOnly = true)
    public List<AccessResponse> getAccessesByUserId(Long userId) {
        return accessRepository.findByUserId(userId).stream()
                .map(this::toResponse)
                .collect(Collectors.toList());
    }

    @Transactional
    public AccessResponse createAccess(AccessRequest request) {
        // Validate user and housing exist
        if (!userRepository.existsById(request.getUserId())) {
            throw new CustomException("User not found", HttpStatus.NOT_FOUND, "USER_NOT_FOUND");
        }
        if (!housingRepository.existsById(request.getHousingId())) {
            throw new CustomException("Housing not found", HttpStatus.NOT_FOUND, "HOUSING_NOT_FOUND");
        }

        String token = request.getTokenOrCode();
        if (token == null || token.isBlank()) {
            // Generate simulated QR code/token
            token = "QR_" + UUID.randomUUID().toString().replace("-", "").substring(0, 12).toUpperCase();
        }

        Access access = Access.builder()
                .type(request.getType())
                .tokenOrCode(token)
                .status(request.getStatus() != null ? request.getStatus() : "ACTIVE")
                .expiresAt(request.getExpiresAt())
                .userId(request.getUserId())
                .housingId(request.getHousingId())
                .build();

        Access saved = accessRepository.save(access);
        return toResponse(saved);
    }

    @Transactional
    public AccessResponse updateAccess(Long id, AccessRequest request) {
        Access access = accessRepository.findById(id)
                .orElseThrow(() -> new CustomException("Access not found", HttpStatus.NOT_FOUND, "ACCESS_NOT_FOUND"));

        access.setType(request.getType());
        if (request.getTokenOrCode() != null) access.setTokenOrCode(request.getTokenOrCode());
        if (request.getStatus() != null) access.setStatus(request.getStatus());
        access.setExpiresAt(request.getExpiresAt());
        access.setUserId(request.getUserId());
        access.setHousingId(request.getHousingId());

        Access saved = accessRepository.save(access);
        return toResponse(saved);
    }

    @Transactional
    public AccessResponse activateAccess(Long id) {
        Access access = accessRepository.findById(id)
                .orElseThrow(() -> new CustomException("Access not found", HttpStatus.NOT_FOUND, "ACCESS_NOT_FOUND"));
        access.setStatus("ACTIVE");
        Access saved = accessRepository.save(access);
        return toResponse(saved);
    }

    @Transactional
    public AccessResponse disableAccess(Long id) {
        Access access = accessRepository.findById(id)
                .orElseThrow(() -> new CustomException("Access not found", HttpStatus.NOT_FOUND, "ACCESS_NOT_FOUND"));
        access.setStatus("INACTIVE");
        Access saved = accessRepository.save(access);
        return toResponse(saved);
    }

    @Transactional
    public void deleteAccess(Long id) {
        Access access = accessRepository.findById(id)
                .orElseThrow(() -> new CustomException("Access not found", HttpStatus.NOT_FOUND, "ACCESS_NOT_FOUND"));
        accessRepository.delete(access);
    }
}
