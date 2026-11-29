package com.casahost.backend.common.security;

import com.casahost.backend.auth.entity.SessionStatus;
import com.casahost.backend.auth.entity.WebSession;
import com.casahost.backend.auth.repository.WebSessionRepository;
import com.casahost.backend.tenants.entity.MembershipStatus;
import com.casahost.backend.tenants.entity.TenantMembership;
import com.casahost.backend.tenants.repository.TenantMembershipRepository;
import com.casahost.backend.users.entity.User;
import com.casahost.backend.users.repository.UserRepository;
import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.Cookie;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.web.authentication.WebAuthenticationDetailsSource;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;
import org.springframework.beans.factory.annotation.Value;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.*;
import java.util.stream.Collectors;

@Slf4j
@Component
@RequiredArgsConstructor
public class JwtAuthenticationFilter extends OncePerRequestFilter {

    private final JwtUtils jwtUtils;
    private final UserRepository userRepository;
    private final TenantMembershipRepository tenantMembershipRepository;
    private final WebSessionRepository webSessionRepository;

    @Value("${casahost.auth.session.last-seen-throttle-seconds:60}")
    private long lastSeenThrottleSeconds;

    @Value("${casahost.auth.cookie.name:casahost_owner_session}")
    private String cookieName;

    @Override
    protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response, FilterChain filterChain)
            throws ServletException, IOException {

        // A narrower machine filter may already have authenticated an exact
        // internal endpoint. Do not feed its non-JWT bearer credential to the
        // human JWT parser or emit parser diagnostics for it.
        var existingAuthentication = SecurityContextHolder.getContext().getAuthentication();
        if (existingAuthentication != null
                && existingAuthentication.isAuthenticated()
                && "casahost-prometheus".equals(existingAuthentication.getPrincipal())
                && existingAuthentication.getAuthorities().stream().anyMatch(authority ->
                        SpringMetricsAuthenticationFilter.AUTHORITY.equals(authority.getAuthority()))) {
            filterChain.doFilter(request, response);
            return;
        }

        final String authHeader = request.getHeader("Authorization");
        String jwt = null;
        String userEmail = null;
        Long sessionId = null;

        // 1. Try Bearer token in Authorization header
        if (authHeader != null && authHeader.startsWith("Bearer ")) {
            jwt = authHeader.substring(7);
            try {
                String tokenUse = jwtUtils.extractTokenUse(jwt);
                Long candidateSessionId = jwtUtils.extractSessionId(jwt);
                String candidateEmail = jwtUtils.extractEmail(jwt);
                if (!"access".equals(tokenUse) || candidateSessionId == null || candidateEmail == null) {
                    throw new IllegalArgumentException("Unbound or non-access token");
                }
                Optional<WebSession> sessionOpt = webSessionRepository.findById(candidateSessionId);
                if (sessionOpt.isPresent()) {
                    WebSession session = sessionOpt.get();
                    if (session.getStatus() == SessionStatus.ACTIVE && !session.isExpired()) {
                        Optional<User> owner = userRepository.findById(session.getUserId());
                        if (owner.isPresent() && owner.get().getEmail().equalsIgnoreCase(candidateEmail)) {
                            userEmail = owner.get().getEmail();
                            sessionId = session.getId();
                            touchSession(session);
                        }
                    }
                }
            } catch (Exception e) {
                log.debug("Bearer token parsing failed: {}", e.getMessage());
            }
        }

        // 2. Try session cookie if Authorization header is absent
        if (userEmail == null && request.getCookies() != null) {
            for (Cookie cookie : request.getCookies()) {
                if (cookieName.equals(cookie.getName()) && cookie.getValue() != null) {
                    String rawToken = cookie.getValue();
                    String hash = hashString(rawToken);
                    Optional<WebSession> sessionOpt = webSessionRepository.findBySessionTokenHashAndStatus(hash, SessionStatus.ACTIVE);
                    if (sessionOpt.isPresent()) {
                        WebSession session = sessionOpt.get();
                        if (!session.isExpired()) {
                            Optional<User> userOpt = userRepository.findById(session.getUserId());
                            if (userOpt.isPresent()) {
                                userEmail = userOpt.get().getEmail();
                                sessionId = session.getId();
                                touchSession(session);
                            }
                        }
                    }
                }
            }
        }

        if (userEmail != null && SecurityContextHolder.getContext().getAuthentication() == null) {
            Optional<User> userOpt = userRepository.findByEmail(userEmail);
            if (userOpt.isPresent()) {
                User user = userOpt.get();
                List<TenantMembership> memberships = tenantMembershipRepository.findByUserIdAndStatus(user.getId(), MembershipStatus.ACTIVE);

                List<String> tenantIds = memberships.stream().map(TenantMembership::getTenantId).collect(Collectors.toList());
                Map<String, String> tenantRoles = memberships.stream()
                        .collect(Collectors.toMap(TenantMembership::getTenantId, tm -> tm.getRole().name(), (r1, r2) -> r1));

                AuthenticatedPrincipal principal = AuthenticatedPrincipal.builder()
                        .userId(user.getId())
                        .sessionId(sessionId)
                        .email(user.getEmail())
                        .firstName(user.getFirstName())
                        .lastName(user.getLastName())
                        .platformRole(user.getRole())
                        .tenantIds(tenantIds)
                        .tenantRoles(tenantRoles)
                        .build();

                UsernamePasswordAuthenticationToken authToken = new UsernamePasswordAuthenticationToken(
                        principal, null, principal.getAuthorities()
                );
                authToken.setDetails(new WebAuthenticationDetailsSource().buildDetails(request));
                SecurityContextHolder.getContext().setAuthentication(authToken);
            }
        }

        filterChain.doFilter(request, response);
    }

    private void touchSession(WebSession session) {
        java.time.LocalDateTime now = java.time.LocalDateTime.now();
        java.time.LocalDateTime cutoff = now.minusSeconds(Math.max(1, lastSeenThrottleSeconds));
        webSessionRepository.touchIfStale(session.getId(), now, cutoff);
    }

    private String hashString(String input) {
        try {
            MessageDigest digest = MessageDigest.getInstance("SHA-256");
            byte[] hash = digest.digest(input.getBytes(StandardCharsets.UTF_8));
            return Base64.getEncoder().encodeToString(hash);
        } catch (NoSuchAlgorithmException e) {
            throw new RuntimeException("SHA-256 not available", e);
        }
    }
}
