package com.casahost.backend;

import com.casahost.backend.ml.gateway.MlGatewayPrometheusController;
import com.casahost.backend.ml.shadow.MlShadowPrometheusController;
import com.casahost.backend.recommendations.controller.RecommendationPrometheusController;
import com.casahost.backend.ml.gateway.MlGatewayMetrics;
import com.casahost.backend.ml.shadow.MlShadowMetrics;
import com.casahost.backend.recommendations.service.RecommendationMetrics;
import com.casahost.backend.common.security.SpringMetricsAuthenticationFilter;
import com.casahost.backend.ai.AssistantServiceAuthenticationFilter;
import com.casahost.backend.common.security.JwtAuthenticationFilter;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.test.autoconfigure.web.servlet.WebMvcTest;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Import;
import org.springframework.context.annotation.ComponentScan;
import org.springframework.context.annotation.FilterType;
import org.springframework.http.HttpHeaders;
import org.springframework.security.config.annotation.method.configuration.EnableMethodSecurity;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.config.annotation.web.configurers.AbstractHttpConfigurer;
import org.springframework.security.test.context.support.WithMockUser;
import org.springframework.security.web.SecurityFilterChain;
import org.springframework.security.web.authentication.UsernamePasswordAuthenticationFilter;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.web.servlet.MockMvc;

import java.security.SecureRandom;
import java.util.Base64;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@WebMvcTest(controllers = {
        MlGatewayPrometheusController.class,
        MlShadowPrometheusController.class,
        RecommendationPrometheusController.class
}, excludeFilters = @ComponentScan.Filter(type = FilterType.ASSIGNABLE_TYPE, classes = {
        JwtAuthenticationFilter.class,
        AssistantServiceAuthenticationFilter.class
}))
@Import({
        SpringMetricsSecurityIntegrationTest.TestMetricsSecurityConfiguration.class,
        MlGatewayMetrics.class,
        MlShadowMetrics.class,
        RecommendationMetrics.class
})
class SpringMetricsSecurityIntegrationTest {
    private static final String METRICS_TOKEN = randomToken();
    private static final String WRONG_TOKEN = "not-the-configured-metrics-token";
    private static final String BEARER = "Bearer ";

    private static final String GATEWAY_PATH = "/api/internal/ml/metrics";
    private static final String SHADOW_PATH = "/api/internal/ml/shadow/metrics";
    private static final String RECOMMENDATIONS_PATH = "/api/internal/ml/recommendations/metrics";

    @Autowired MockMvc mockMvc;

    @DynamicPropertySource
    static void metricsProperties(DynamicPropertyRegistry registry) {
        registry.add("casahost.spring.metrics.token", () -> METRICS_TOKEN);
    }

    @Test
    void noTokenAndWrongTokenRemainUnauthorizedOnAllMetricsEndpoints() throws Exception {
        for (String path : metricPaths()) {
            var absent = mockMvc.perform(get(path)).andReturn().getResponse();
            assertThat(absent.getStatus()).isEqualTo(401);

            var wrongToken = mockMvc.perform(get(path)
                            .header(HttpHeaders.AUTHORIZATION, BEARER + WRONG_TOKEN))
                    .andReturn().getResponse();
            assertThat(wrongToken.getStatus()).isEqualTo(401);
            assertSecretAbsent(wrongToken.getContentAsString(), METRICS_TOKEN);
        }
    }

    @Test
    void machineTokenReadsAllThreePrometheusEndpointsWithoutExposingIt() throws Exception {
        assertPrometheusEndpoint(GATEWAY_PATH, "casahost_ml_gateway_requests_total");
        assertPrometheusEndpoint(SHADOW_PATH, "ml_shadow_predictions_total");
        assertPrometheusEndpoint(RECOMMENDATIONS_PATH, "recommendations_generated_total");
    }

    @Test
    void machineTokenDoesNotAuthenticateAdminOrOwnerApis() throws Exception {
        var adminResponse = mockMvc.perform(get("/api/admin/properties")
                        .header(HttpHeaders.AUTHORIZATION, BEARER + METRICS_TOKEN))
                .andReturn().getResponse();
        assertThat(adminResponse.getStatus()).isIn(401, 403);

        var ownerResponse = mockMvc.perform(get("/api/owner/properties/42/assistant/conversations/00000000-0000-0000-0000-000000000001")
                        .header(HttpHeaders.AUTHORIZATION, BEARER + METRICS_TOKEN))
                .andReturn().getResponse();
        assertThat(ownerResponse.getStatus()).isIn(401, 403);
    }

    @Test
    @WithMockUser(roles = "ADMIN")
    void existingAdminAuthorityStillReadsMetrics() throws Exception {
        var response = mockMvc.perform(get(GATEWAY_PATH))
                .andReturn().getResponse();
        assertThat(response.getStatus()).isEqualTo(200);

        assertThat(response.getContentAsString()).contains("casahost_ml_gateway_requests_total");
        assertSecretAbsent(response.getContentAsString(), METRICS_TOKEN);
    }

    private void assertPrometheusEndpoint(String path, String expectedMetric) throws Exception {
        var response = mockMvc.perform(get(path)
                        .header(HttpHeaders.AUTHORIZATION, BEARER + METRICS_TOKEN))
                .andReturn().getResponse();

        assertThat(response.getStatus()).isEqualTo(200);
        assertThat(response.getContentType()).contains("text/plain", "version=0.0.4");
        assertThat(response.getContentAsString()).contains(expectedMetric);
        assertSecretAbsent(response.getContentAsString(), METRICS_TOKEN);
    }

    private static void assertSecretAbsent(String response, String... sensitiveValues) {
        for (String sensitiveValue : sensitiveValues) {
            assertThat(response.contains(sensitiveValue)).isFalse();
        }
    }

    private static String[] metricPaths() {
        return new String[] { GATEWAY_PATH, SHADOW_PATH, RECOMMENDATIONS_PATH };
    }

    private static String randomToken() {
        byte[] bytes = new byte[32];
        new SecureRandom().nextBytes(bytes);
        return Base64.getUrlEncoder().withoutPadding().encodeToString(bytes);
    }

    @TestConfiguration(proxyBeanMethods = false)
    @EnableMethodSecurity
    static class TestMetricsSecurityConfiguration {
        @Bean
        SecurityFilterChain metricsTestSecurityChain(HttpSecurity http,
                                                      @Value("${casahost.spring.metrics.token:}") String token)
                throws Exception {
            http.csrf(AbstractHttpConfigurer::disable)
                    .authorizeHttpRequests(authorize -> authorize.anyRequest().authenticated())
                    .exceptionHandling(exceptions -> exceptions
                            .authenticationEntryPoint((request, response, exception) -> response.sendError(401)))
                    .addFilterBefore(new SpringMetricsAuthenticationFilter(token), UsernamePasswordAuthenticationFilter.class);
            return http.build();
        }
    }

}
