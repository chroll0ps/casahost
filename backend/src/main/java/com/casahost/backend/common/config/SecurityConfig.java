package com.casahost.backend.common.config;

import com.casahost.backend.common.security.JwtAuthenticationFilter;
import com.casahost.backend.common.security.SpringMetricsAuthenticationFilter;
import com.casahost.backend.ai.AssistantServiceAuthenticationFilter;
import lombok.RequiredArgsConstructor;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.security.authentication.AuthenticationManager;
import org.springframework.security.config.annotation.authentication.configuration.AuthenticationConfiguration;
import org.springframework.security.config.annotation.method.configuration.EnableMethodSecurity;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.config.annotation.web.configuration.EnableWebSecurity;
import org.springframework.security.config.http.SessionCreationPolicy;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.security.web.SecurityFilterChain;
import org.springframework.security.web.authentication.UsernamePasswordAuthenticationFilter;
import org.springframework.security.web.csrf.CookieCsrfTokenRepository;
import org.springframework.security.web.csrf.CsrfTokenRequestAttributeHandler;
import org.springframework.web.cors.CorsConfiguration;
import org.springframework.web.cors.CorsConfigurationSource;
import org.springframework.web.cors.UrlBasedCorsConfigurationSource;
import jakarta.annotation.PostConstruct;

import java.util.Arrays;

@Configuration
@EnableWebSecurity
@EnableMethodSecurity
@RequiredArgsConstructor
public class SecurityConfig {

    private final JwtAuthenticationFilter jwtAuthFilter;
    private final AssistantServiceAuthenticationFilter assistantServiceAuthenticationFilter;
    private final com.casahost.backend.common.security.CorrelationIdFilter correlationIdFilter;

    @org.springframework.beans.factory.annotation.Value("${casahost.auth.cookie.name:casahost_owner_session}")
    private String ownerCookieName;

    @org.springframework.beans.factory.annotation.Value("${spring.profiles.active:}")
    private String activeProfile;

    @org.springframework.beans.factory.annotation.Value("${casahost.auth.cookie.secure:false}")
    private boolean ownerCookieSecure;

    @org.springframework.beans.factory.annotation.Value("${casahost.auth.test-harness.enabled:false}")
    private boolean authTestHarnessEnabled;

    @org.springframework.beans.factory.annotation.Value("${casahost.auth.qr.approval.enabled:false}")
    private boolean qrApprovalEnabled;

    @org.springframework.beans.factory.annotation.Value("${casahost.auth.web-login-pin.enabled:false}")
    private boolean webLoginPinEnabled;

    @org.springframework.beans.factory.annotation.Value("${casahost.spring.metrics.token:}")
    private String springMetricsToken;

    @org.springframework.beans.factory.annotation.Value("${casahost.web.allowed-origin-patterns:http://localhost:*,http://127.0.0.1:*,https://*.casahost.com}")
    private String allowedOriginPatterns;

    @PostConstruct
    void validateSecurityConfiguration() {
        if (activeProfile.toLowerCase(java.util.Locale.ROOT).contains("prod")) {
            if (!ownerCookieSecure) {
                throw new IllegalStateException("Secure Owner cookies are required in production");
            }
            if (authTestHarnessEnabled) {
                throw new IllegalStateException("Authentication test harness must be disabled in production");
            }
        }
        if (webLoginPinEnabled) {
            throw new IllegalStateException("Web Login PIN cannot be enabled before atomic attempt enforcement is configured");
        }
    }

    @Bean
    public SecurityFilterChain securityFilterChain(HttpSecurity http) throws Exception {
        http
            .csrf(csrf -> csrf
                .csrfTokenRepository(CookieCsrfTokenRepository.withHttpOnlyFalse())
                // The SPA uses the standard double-submit contract: it reads
                // the XSRF-TOKEN cookie and echoes that exact value in the
                // X-XSRF-TOKEN header. Disable the default XOR masking layer
                // so the documented cookie/header pair is accepted directly.
                .csrfTokenRequestHandler(new CsrfTokenRequestAttributeHandler())
                // Bearer-authenticated mobile/API calls are not cookie-authenticated.
                // Require CSRF only when a browser session cookie is present.
                .requireCsrfProtectionMatcher(request -> {
                    // The profile-gated E2E control plane authenticates each
                    // request with its separate access key.  It must remain
                    // usable after a browser Owner session is established,
                    // without weakening CSRF for any non-E2E profile.
                    if (activeProfile.toLowerCase(java.util.Locale.ROOT).contains("e2e")
                            && request.getRequestURI().startsWith("/api/dev/e2e/")) {
                        return false;
                    }
                    String method = request.getMethod();
                    if (!("POST".equals(method) || "PUT".equals(method) || "PATCH".equals(method) || "DELETE".equals(method))) {
                        return false;
                    }
                    String authorization = request.getHeader("Authorization");
                    if (authorization != null && authorization.startsWith("Bearer ")) {
                        return false;
                    }
                    if (request.getCookies() == null) return false;
                    return java.util.Arrays.stream(request.getCookies())
                            .anyMatch(cookie -> ownerCookieName.equals(cookie.getName()) && cookie.getValue() != null && !cookie.getValue().isBlank());
                }))
            .cors(cors -> cors.configurationSource(corsConfigurationSource()))
            .sessionManagement(session -> session.sessionCreationPolicy(SessionCreationPolicy.STATELESS))
            .authorizeHttpRequests(auth -> auth
                // The controller behind this path is only loaded by the
                // guarded e2e profile and requires its own process access key.
                // No production application context exposes these endpoints.
                .requestMatchers("/api/dev/e2e/**").permitAll()
                .requestMatchers("/internal/ai/v1/**").hasRole("AI_SERVICE")
                .requestMatchers(
                    "/api/auth/owner/challenges/*/scanned",
                    "/api/auth/owner/challenges/*/approve",
                    "/api/auth/owner/challenges/*/reject"
                ).hasAnyRole("OWNER", "VIP_OWNER")
                .requestMatchers(
                    "/api/auth/admin/login",
                    "/api/auth/owner/**",
                    "/api/auth/login",
                    "/api/auth/register",
                    "/api/auth/refresh-token",
                    "/swagger-ui/**",
                    "/v3/api-docs/**",
                    "/h2-console/**"
                ).permitAll()
                .anyRequest().authenticated()
            )
            .exceptionHandling(ex -> ex
                .authenticationEntryPoint((request, response, authException) -> {
                    response.setStatus(jakarta.servlet.http.HttpServletResponse.SC_UNAUTHORIZED);
                    response.setContentType("application/json");
                    String correlationId = response.getHeader(com.casahost.backend.common.security.CorrelationIdFilter.CORRELATION_ID_HEADER);
                    if (correlationId == null) {
                        correlationId = request.getHeader(com.casahost.backend.common.security.CorrelationIdFilter.CORRELATION_ID_HEADER);
                    }
                    response.getWriter().write(String.format(
                        "{\"timestamp\":\"%s\",\"status\":401,\"code\":\"UNAUTHORIZED\",\"message\":\"Authentication required\",\"path\":\"%s\",\"correlationId\":\"%s\"}",
                        java.time.LocalDateTime.now(), request.getRequestURI(), correlationId != null ? correlationId : "unknown"
                    ));
                })
                .accessDeniedHandler((request, response, accessDeniedException) -> {
                    response.setStatus(jakarta.servlet.http.HttpServletResponse.SC_FORBIDDEN);
                    response.setContentType("application/json");
                    String correlationId = response.getHeader(com.casahost.backend.common.security.CorrelationIdFilter.CORRELATION_ID_HEADER);
                    if (correlationId == null) {
                        correlationId = request.getHeader(com.casahost.backend.common.security.CorrelationIdFilter.CORRELATION_ID_HEADER);
                    }
                    response.getWriter().write(String.format(
                        "{\"timestamp\":\"%s\",\"status\":403,\"code\":\"FORBIDDEN\",\"message\":\"Access denied: insufficient permissions\",\"path\":\"%s\",\"correlationId\":\"%s\"}",
                        java.time.LocalDateTime.now(), request.getRequestURI(), correlationId != null ? correlationId : "unknown"
                    ));
                })
            )
            .headers(headers -> headers.frameOptions(frame -> frame.disable())) // For H2 console
            .addFilterBefore(correlationIdFilter, UsernamePasswordAuthenticationFilter.class)
            .addFilterBefore(jwtAuthFilter, UsernamePasswordAuthenticationFilter.class)
            .addFilterBefore(assistantServiceAuthenticationFilter, JwtAuthenticationFilter.class)
            // Register the target filter first, then insert the narrowly scoped metrics auth ahead of it.
            .addFilterBefore(new SpringMetricsAuthenticationFilter(springMetricsToken), AssistantServiceAuthenticationFilter.class);

        return http.build();
    }

    @Bean
    public PasswordEncoder passwordEncoder() {
        return new BCryptPasswordEncoder();
    }

    @Bean
    public AuthenticationManager authenticationManager(AuthenticationConfiguration config) throws Exception {
        return config.getAuthenticationManager();
    }

    @Bean
    public CorsConfigurationSource corsConfigurationSource() {
        CorsConfiguration configuration = new CorsConfiguration();
        configuration.setAllowedOriginPatterns(Arrays.stream(allowedOriginPatterns.split(","))
                .map(String::trim).filter(value -> !value.isBlank()).toList());
        configuration.setAllowedMethods(Arrays.asList("GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"));
        // Owner Web QR verification is browser-bound. Its custom authority
        // header must be part of the credentialed preflight allowlist or the
        // browser will reject the POST before Spring can verify the challenge.
        configuration.setAllowedHeaders(Arrays.asList(
                "Authorization", "Content-Type", "Cache-Control", "X-Correlation-ID",
                "Accept", "Idempotency-Key", "X-XSRF-TOKEN", "X-Casahost-Browser-Token"));
        configuration.setExposedHeaders(Arrays.asList("Authorization", "X-Correlation-ID", "Set-Cookie"));
        configuration.setAllowCredentials(true);
        UrlBasedCorsConfigurationSource source = new UrlBasedCorsConfigurationSource();
        source.registerCorsConfiguration("/**", configuration);
        return source;
    }
}
