package com.casahost.backend.housing.service;

import com.casahost.backend.common.exception.CustomException;
import com.casahost.backend.housing.dto.HousingRequest;
import com.casahost.backend.housing.dto.HousingResponse;
import com.casahost.backend.housing.mapper.HousingMapper;
import com.casahost.backend.properties.entity.Property;
import com.casahost.backend.properties.entity.PropertyStatus;
import com.casahost.backend.properties.entity.PropertyType;
import com.casahost.backend.properties.repository.PropertyRepository;
import com.casahost.backend.users.entity.Role;
import com.casahost.backend.users.entity.User;
import com.casahost.backend.users.repository.UserRepository;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.List;
import java.util.stream.Collectors;

/**
 * @deprecated Legacy Housing compatibility service delegating to PropertyRepository.
 */
@Deprecated
@Service
@RequiredArgsConstructor
public class HousingService {

    private final PropertyRepository propertyRepository;
    private final UserRepository userRepository;
    private final HousingMapper housingMapper;

    private User getCurrentUser() {
        String email = (String) SecurityContextHolder.getContext().getAuthentication().getPrincipal();
        return userRepository.findByEmail(email)
                .orElseThrow(() -> new CustomException("User not authenticated", HttpStatus.UNAUTHORIZED, "UNAUTHORIZED"));
    }

    @Transactional(readOnly = true)
    public List<HousingResponse> getAllHousings() {
        User currentUser = getCurrentUser();
        List<Property> properties;

        if (currentUser.getRole() == Role.ADMIN) {
            properties = propertyRepository.findAll();
        } else {
            properties = propertyRepository.findAll().stream()
                    .filter(p -> currentUser.getId().equals(p.getOwnerId()))
                    .collect(Collectors.toList());
        }

        return properties.stream()
                .map(housingMapper::toResponse)
                .collect(Collectors.toList());
    }

    @Transactional(readOnly = true)
    public HousingResponse getHousingById(Long id) {
        Property property = propertyRepository.findById(id)
                .orElseThrow(() -> new CustomException("Housing not found", HttpStatus.NOT_FOUND, "HOUSING_NOT_FOUND"));

        User currentUser = getCurrentUser();
        if (currentUser.getRole() != Role.ADMIN && !property.getOwnerId().equals(currentUser.getId())) {
            throw new CustomException("Access denied to this housing", HttpStatus.FORBIDDEN, "FORBIDDEN");
        }

        return housingMapper.toResponse(property);
    }

    @Transactional
    public HousingResponse createHousing(HousingRequest request) {
        User currentUser = getCurrentUser();
        
        Long ownerId = request.getOwnerId();
        if (currentUser.getRole() != Role.ADMIN) {
            ownerId = currentUser.getId();
        }

        Property property = Property.builder()
                .tenantId("tenant-casahost-global-01")
                .name(request.getName())
                .type(request.getType() != null ? PropertyType.valueOf(request.getType()) : PropertyType.VILLA)
                .address(request.getAddress())
                .city(request.getCity())
                .country(request.getCountry())
                .photoUrl(request.getPhotoUrl())
                .status(request.getStatus() != null ? PropertyStatus.valueOf(request.getStatus()) : PropertyStatus.ACTIVE)
                .ownerId(ownerId != null ? ownerId : 0L)
                .build();

        Property saved = propertyRepository.save(property);
        return housingMapper.toResponse(saved);
    }

    @Transactional
    public HousingResponse updateHousing(Long id, HousingRequest request) {
        Property property = propertyRepository.findById(id)
                .orElseThrow(() -> new CustomException("Housing not found", HttpStatus.NOT_FOUND, "HOUSING_NOT_FOUND"));

        User currentUser = getCurrentUser();
        if (currentUser.getRole() != Role.ADMIN && !property.getOwnerId().equals(currentUser.getId())) {
            throw new CustomException("Access denied to this housing", HttpStatus.FORBIDDEN, "FORBIDDEN");
        }

        property.setName(request.getName());
        if (request.getType() != null) property.setType(PropertyType.valueOf(request.getType()));
        property.setAddress(request.getAddress());
        property.setCity(request.getCity());
        property.setCountry(request.getCountry());
        property.setPhotoUrl(request.getPhotoUrl());
        if (request.getStatus() != null) {
            property.setStatus(PropertyStatus.valueOf(request.getStatus()));
        }

        if (currentUser.getRole() == Role.ADMIN && request.getOwnerId() != null) {
            property.setOwnerId(request.getOwnerId());
        }

        Property saved = propertyRepository.save(property);
        return housingMapper.toResponse(saved);
    }

    @Transactional
    public void deleteHousing(Long id) {
        Property property = propertyRepository.findById(id)
                .orElseThrow(() -> new CustomException("Housing not found", HttpStatus.NOT_FOUND, "HOUSING_NOT_FOUND"));

        User currentUser = getCurrentUser();
        if (currentUser.getRole() != Role.ADMIN && !property.getOwnerId().equals(currentUser.getId())) {
            throw new CustomException("Access denied to this housing", HttpStatus.FORBIDDEN, "FORBIDDEN");
        }

        propertyRepository.delete(property);
    }
}
