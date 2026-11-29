package com.casahost.backend.devices.config;

import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.scheduling.concurrent.ThreadPoolTaskExecutor;

import java.util.concurrent.ThreadPoolExecutor;

/**
 * Keeps Paho's callback thread free to receive broker traffic. Commands,
 * acknowledgements and state use a bounded critical lane, availability uses
 * its own serialized lane so retained/LWT replay cannot race semantic
 * transitions, and high-frequency telemetry has a separate bounded lane.
 * None of these workloads can queue in front of a device-control message.
 */
@Configuration
public class MqttInboundExecutorConfig {

    @Bean(name = "mqttCriticalInboundExecutor", destroyMethod = "shutdown")
    public ThreadPoolTaskExecutor mqttCriticalInboundExecutor() {
        ThreadPoolTaskExecutor executor = new ThreadPoolTaskExecutor();
        executor.setCorePoolSize(4);
        executor.setMaxPoolSize(4);
        executor.setQueueCapacity(128);
        executor.setThreadNamePrefix("mqtt-critical-");
        executor.setRejectedExecutionHandler(new ThreadPoolExecutor.AbortPolicy());
        executor.setWaitForTasksToCompleteOnShutdown(false);
        executor.initialize();
        return executor;
    }

    @Bean(name = "mqttTelemetryInboundExecutor", destroyMethod = "shutdown")
    public ThreadPoolTaskExecutor mqttTelemetryInboundExecutor() {
        ThreadPoolTaskExecutor executor = new ThreadPoolTaskExecutor();
        executor.setCorePoolSize(2);
        executor.setMaxPoolSize(2);
        executor.setQueueCapacity(512);
        executor.setThreadNamePrefix("mqtt-telemetry-");
        executor.setRejectedExecutionHandler(new ThreadPoolExecutor.AbortPolicy());
        executor.setWaitForTasksToCompleteOnShutdown(false);
        executor.initialize();
        return executor;
    }

    /** Availability is retained and may arrive as an OFFLINE/ONLINE pair
     * during reconnect.  A single bounded lane preserves broker order for
     * those transitions while leaving command/ACK/STATE processing on the
     * higher-throughput critical lane. */
    @Bean(name = "mqttAvailabilityInboundExecutor", destroyMethod = "shutdown")
    public ThreadPoolTaskExecutor mqttAvailabilityInboundExecutor() {
        ThreadPoolTaskExecutor executor = new ThreadPoolTaskExecutor();
        executor.setCorePoolSize(1);
        executor.setMaxPoolSize(1);
        executor.setQueueCapacity(64);
        executor.setThreadNamePrefix("mqtt-availability-");
        executor.setRejectedExecutionHandler(new ThreadPoolExecutor.AbortPolicy());
        executor.setWaitForTasksToCompleteOnShutdown(false);
        executor.initialize();
        return executor;
    }
}
