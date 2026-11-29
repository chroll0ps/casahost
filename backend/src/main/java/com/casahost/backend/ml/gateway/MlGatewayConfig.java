package com.casahost.backend.ml.gateway;

import com.casahost.backend.ml.shadow.MlShadowProperties;
import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.http.client.SimpleClientHttpRequestFactory;
import org.springframework.web.client.RestClient;

@Configuration
@EnableConfigurationProperties({MlGatewayProperties.class, MlShadowProperties.class})
public class MlGatewayConfig {
    @Bean
    RestClient mlRestClient(RestClient.Builder builder, MlGatewayProperties properties) {
        SimpleClientHttpRequestFactory factory = new SimpleClientHttpRequestFactory();
        factory.setConnectTimeout(properties.getConnectTimeout());
        factory.setReadTimeout(properties.getReadTimeout());
        String baseUrl = properties.getBaseUrl() == null || properties.getBaseUrl().isBlank()
                ? "http://127.0.0.1:9" : properties.getBaseUrl();
        return builder.baseUrl(baseUrl).requestFactory(factory).build();
    }
}
