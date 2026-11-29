package com.casahost.backend.ai;

import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;

import java.io.IOException;
import java.util.List;

/**
 * Exact-match service authentication for /internal/ai/v1 only.  Owner cookies
 * are intentionally not accepted on this boundary and a missing configured
 * token fails closed.
 */
@Component
public class AssistantServiceAuthenticationFilter extends OncePerRequestFilter {
    private final AssistantToolSecurityProperties properties;

    public AssistantServiceAuthenticationFilter(AssistantToolSecurityProperties properties) {
        this.properties = properties;
    }

    @Override
    protected boolean shouldNotFilter(HttpServletRequest request) {
        return !request.getRequestURI().startsWith("/internal/ai/v1/");
    }

    @Override
    protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response, FilterChain chain)
            throws ServletException, IOException {
        String configured = properties.serviceToken();
        String header = request.getHeader("Authorization");
        String supplied = header != null && header.startsWith("Bearer ") ? header.substring(7) : "";
        if (configured == null || configured.isBlank() || supplied.isBlank() || !java.security.MessageDigest.isEqual(
                configured.getBytes(java.nio.charset.StandardCharsets.UTF_8),
                supplied.getBytes(java.nio.charset.StandardCharsets.UTF_8))) {
            response.setStatus(HttpServletResponse.SC_UNAUTHORIZED);
            response.setContentType("application/json");
            response.getWriter().write("{\"code\":\"AI_SERVICE_UNAUTHORIZED\",\"message\":\"Assistant service authentication required\"}");
            return;
        }
        var authentication = new UsernamePasswordAuthenticationToken(
                "casahost-generative-service", null,
                List.of(new SimpleGrantedAuthority("ROLE_AI_SERVICE")));
        SecurityContextHolder.getContext().setAuthentication(authentication);
        chain.doFilter(request, response);
    }
}
