package com.casahost.backend.common.security;

import jakarta.servlet.FilterChain;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.authority.SimpleGrantedAuthority;

import java.util.concurrent.atomic.AtomicBoolean;

import static org.assertj.core.api.Assertions.assertThat;

class SpringMetricsAuthenticationFilterTest {
    private static final String PATH = "/api/internal/ml/metrics";

    @AfterEach
    void clearContext() {
        SecurityContextHolder.clearContext();
    }

    @Test
    void missingConfiguredSecretNeverAuthenticatesMachineBearer() throws Exception {
        assertUnauthenticated(new SpringMetricsAuthenticationFilter(""), "Bearer generated-test-value");
    }

    @Test
    void mismatchedBearerNeverGetsMetricsAuthority() throws Exception {
        assertUnauthenticated(new SpringMetricsAuthenticationFilter("expected-test-value"), "Bearer wrong-test-value");
    }

    @Test
    void validMachineBearerIsAcceptedOnlyForExactMetricsGetPath() throws Exception {
        SecurityContextHolder.clearContext();
        var request = request(PATH, "GET", "Bearer expected-test-value");
        var response = new MockHttpServletResponse();
        AtomicBoolean continued = new AtomicBoolean();
        FilterChain chain = (req, res) -> continued.set(true);

        new SpringMetricsAuthenticationFilter("expected-test-value").doFilter(request, response, chain);

        Authentication authentication = SecurityContextHolder.getContext().getAuthentication();
        assertThat(continued).isTrue();
        assertThat(authentication).isNotNull();
        assertThat(authentication.getAuthorities())
                .extracting("authority")
                .containsExactly(SpringMetricsAuthenticationFilter.AUTHORITY);
        assertThat(authentication.getAuthorities()).noneMatch(authority ->
                authority.getAuthority().equals("ROLE_ADMIN")
                        || authority.getAuthority().equals("ROLE_OWNER")
                        || authority.getAuthority().equals("ROLE_SUPER_ADMIN"));
    }

    @Test
    void validMachineBearerIsIgnoredOutsideMetricsEndpointsAndForOtherMethods() throws Exception {
        assertUnauthenticated(new SpringMetricsAuthenticationFilter("expected-test-value"),
                "Bearer expected-test-value", "/api/admin/properties", "GET");
        assertUnauthenticated(new SpringMetricsAuthenticationFilter("expected-test-value"),
                "Bearer expected-test-value", PATH, "POST");
    }

    @Test
    void jwtFilterPassesThroughAlreadyAuthenticatedNarrowMetricsPrincipal() throws Exception {
        var machinePrincipal = new UsernamePasswordAuthenticationToken(
                "casahost-prometheus", null,
                java.util.List.of(new SimpleGrantedAuthority(SpringMetricsAuthenticationFilter.AUTHORITY)));
        SecurityContextHolder.getContext().setAuthentication(machinePrincipal);
        var request = request(PATH, "GET", "Bearer not-a-human-jwt");
        var response = new MockHttpServletResponse();
        AtomicBoolean continued = new AtomicBoolean();

        new JwtAuthenticationFilter(null, null, null, null).doFilter(request, response,
                (req, res) -> continued.set(true));

        assertThat(continued).isTrue();
        assertThat(SecurityContextHolder.getContext().getAuthentication()).isSameAs(machinePrincipal);
    }

    private static void assertUnauthenticated(SpringMetricsAuthenticationFilter filter, String authorization)
            throws Exception {
        assertUnauthenticated(filter, authorization, PATH, "GET");
    }

    private static void assertUnauthenticated(SpringMetricsAuthenticationFilter filter, String authorization,
                                              String path, String method) throws Exception {
        SecurityContextHolder.clearContext();
        var request = request(path, method, authorization);
        var response = new MockHttpServletResponse();
        AtomicBoolean continued = new AtomicBoolean();

        filter.doFilter(request, response, (req, res) -> continued.set(true));

        assertThat(continued).isTrue();
        assertThat(SecurityContextHolder.getContext().getAuthentication()).isNull();
        assertThat(response.getContentAsString()).doesNotContain("expected-test-value");
    }

    private static MockHttpServletRequest request(String path, String method, String authorization) {
        var request = new MockHttpServletRequest(method, path);
        request.setServletPath(path);
        request.addHeader("Authorization", authorization);
        return request;
    }
}
