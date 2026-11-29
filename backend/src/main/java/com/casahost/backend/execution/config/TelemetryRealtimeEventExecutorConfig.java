package com.casahost.backend.execution.config;

import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.scheduling.concurrent.ThreadPoolTaskExecutor;

import java.util.concurrent.ThreadPoolExecutor;

/** Bounded, normal-priority fanout for committed telemetry Owner events. */
@Configuration
public class TelemetryRealtimeEventExecutorConfig {

    @Bean(name = "telemetryRealtimeEventExecutor", destroyMethod = "shutdown")
    public ThreadPoolTaskExecutor telemetryRealtimeEventExecutor() {
        ThreadPoolTaskExecutor executor = new ThreadPoolTaskExecutor();
        executor.setCorePoolSize(2);
        executor.setMaxPoolSize(2);
        executor.setQueueCapacity(512);
        executor.setThreadNamePrefix("telemetry-sse-");
        executor.setRejectedExecutionHandler(new ThreadPoolExecutor.AbortPolicy());
        executor.setWaitForTasksToCompleteOnShutdown(false);
        executor.initialize();
        return executor;
    }
}
