package com.casahost.backend.guestaccess.service;

import com.casahost.backend.common.exception.CustomException;
import com.casahost.backend.properties.entity.Property;
import com.casahost.backend.properties.entity.PropertyMembership;
import com.casahost.backend.properties.entity.PropertyRole;
import com.casahost.backend.properties.service.OwnerPropertyAccessService;
import com.casahost.backend.properties.repository.PropertyMembershipRepository;
import com.casahost.backend.tenants.entity.MembershipStatus;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;

@Service
@RequiredArgsConstructor
public class GuestAccessOwnerAuthorizationService {

    private final OwnerPropertyAccessService ownerPropertyAccessService;
    private final PropertyMembershipRepository propertyMembershipRepository;

    public Property requireManagerProperty(Long userId, Long propertyId) {
        Property property = ownerPropertyAccessService.getAuthorizedPropertyForOwner(userId, propertyId);
        PropertyMembership membership = propertyMembershipRepository
                .findByUserIdAndPropertyIdAndStatus(userId, String.valueOf(propertyId), MembershipStatus.ACTIVE)
                .orElseThrow(() -> forbidden());
        if (membership.getRole() != PropertyRole.OWNER && membership.getRole() != PropertyRole.OWNER_PRIMARY) {
            throw forbidden();
        }
        return property;
    }

    private CustomException forbidden() {
        return new CustomException("Guest and access management is not permitted for this property",
                HttpStatus.FORBIDDEN, "GUEST_ACCESS_MANAGEMENT_FORBIDDEN");
    }
}
