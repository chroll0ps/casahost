package com.casahost.backend.common.security;

import com.casahost.backend.users.entity.Role;
import lombok.Builder;
import lombok.Getter;
import org.springframework.security.core.GrantedAuthority;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.security.core.userdetails.UserDetails;

import java.util.*;
import java.util.stream.Collectors;

@Getter
@Builder
public class AuthenticatedPrincipal implements UserDetails {

    private final Long userId;
    /** Canonical server-side session that authenticated this request. */
    private final Long sessionId;
    private final String email;
    private final String firstName;
    private final String lastName;
    private final Role platformRole;
    private final List<String> tenantIds;
    private final Map<String, String> tenantRoles;

    @Override
    public Collection<? extends GrantedAuthority> getAuthorities() {
        Set<SimpleGrantedAuthority> authorities = new HashSet<>();
        if (platformRole != null) {
            authorities.add(new SimpleGrantedAuthority("ROLE_" + platformRole.name()));
        }
        if (tenantRoles != null) {
            tenantRoles.forEach((tenantId, role) ->
                    authorities.add(new SimpleGrantedAuthority("TENANT_" + tenantId + "_" + role)));
        }
        return authorities;
    }

    @Override
    public String getPassword() {
        return "";
    }

    @Override
    public String getUsername() {
        return email;
    }

    @Override
    public boolean isAccountNonExpired() {
        return true;
    }

    @Override
    public boolean isAccountNonLocked() {
        return true;
    }

    @Override
    public boolean isCredentialsNonExpired() {
        return true;
    }

    @Override
    public boolean isEnabled() {
        return true;
    }

    public boolean hasTenantAccess(String targetTenantId) {
        if (platformRole != null && platformRole.isAdministrative()) {
            return true; // Administrative platform staff have cross-tenant management capability
        }
        return tenantIds != null && tenantIds.contains(targetTenantId);
    }
}
