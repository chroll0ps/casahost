package com.casahost.backend.common.security;

import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.web.filter.OncePerRequestFilter;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.List;
import java.util.Set;

/**
 * Authenticates the Prometheus machine credential only on the three Spring
 * metrics GET endpoints. A missing token is intentionally a no-op so normal
 * session-bound administrative JWT authentication remains available.
 */
public final class SpringMetricsAuthenticationFilter extends OncePerRequestFilter {
    public static final String AUTHORITY = "ROLE_METRICS_SERVICE";

    private static final Set<String> METRICS_PATHS = Set.of(
            "/api/internal/ml/metrics",
            "/api/internal/ml/shadow/metrics",
            "/api/internal/ml/recommendations/metrics"
    );

    private final String configuredToken;

    public SpringMetricsAuthenticationFilter(String configuredToken) {
        this.configuredToken = configuredToken == null ? "" : configuredToken;
    }

    @Override
    protected boolean shouldNotFilter(HttpServletRequest request) {
        return !"GET".equalsIgnoreCase(request.getMethod())
                || !METRICS_PATHS.contains(applicationPath(request));
    }

    @Override
    protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response, FilterChain chain)
            throws ServletException, IOException {
        if (!configuredToken.isBlank() && SecurityContextHolder.getContext().getAuthentication() == null) {
            String authorization = request.getHeader("Authorization");
            String suppliedToken = authorization != null && authorization.startsWith("Bearer ")
                    ? authorization.substring("Bearer ".length())
                    : "";

            if (constantTimeEquals(configuredToken, suppliedToken)) {
                var authentication = new UsernamePasswordAuthenticationToken(
                        "casahost-prometheus", null,
                        List.of(new SimpleGrantedAuthority(AUTHORITY))
                );
                SecurityContextHolder.getContext().setAuthentication(authentication);
            }
        }

        chain.doFilter(request, response);
    }

    private static String applicationPath(HttpServletRequest request) {
        String servletPath = request.getServletPath();
        if (servletPath != null && !servletPath.isBlank()) return servletPath;
        String requestUri = request.getRequestURI();
        String contextPath = request.getContextPath();
        return contextPath != null && !contextPath.isEmpty() && requestUri.startsWith(contextPath)
                ? requestUri.substring(contextPath.length())
                : requestUri;
    }

    private static boolean constantTimeEquals(String expected, String supplied) {
        if (supplied == null || supplied.isEmpty()) return false;
        return MessageDigest.isEqual(
                expected.getBytes(StandardCharsets.UTF_8),
                supplied.getBytes(StandardCharsets.UTF_8)
        );
    }
}
