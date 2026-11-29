package com.casahost.backend.common.controller;

import com.casahost.backend.common.exception.CustomException;
import com.casahost.backend.users.entity.User;
import com.casahost.backend.users.repository.UserRepository;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.core.userdetails.UserDetails;
import org.springframework.web.context.request.RequestContextHolder;
import org.springframework.web.context.request.ServletRequestAttributes;

import jakarta.servlet.http.HttpServletRequest;
import java.util.UUID;

public abstract class BaseController {

    @Autowired
    protected UserRepository userRepository;

    protected String getCorrelationId() {
        ServletRequestAttributes attrs = (ServletRequestAttributes) RequestContextHolder.getRequestAttributes();
        if (attrs != null) {
            HttpServletRequest request = attrs.getRequest();
            String correlationId = request.getHeader("X-Correlation-Id");
            if (correlationId != null && !correlationId.isBlank()) {
                return correlationId;
            }
        }
        return "req-" + UUID.randomUUID().toString().substring(0, 8);
    }

    protected Long getCurrentUserId() {
        Authentication auth = SecurityContextHolder.getContext().getAuthentication();
        if (auth == null || !auth.isAuthenticated()) {
            throw new CustomException("User not authenticated", HttpStatus.UNAUTHORIZED, "UNAUTHORIZED");
        }

        String email;
        Object principal = auth.getPrincipal();
        if (principal instanceof UserDetails userDetails) {
            email = userDetails.getUsername();
        } else {
            email = principal.toString();
        }

        User user = userRepository.findByEmail(email)
                .orElseThrow(() -> new CustomException("User not found: " + email, HttpStatus.UNAUTHORIZED, "USER_NOT_FOUND"));

        return user.getId();
    }
}
