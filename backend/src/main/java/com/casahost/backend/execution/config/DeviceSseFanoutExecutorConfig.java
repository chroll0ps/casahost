package com.casahost.backend.execution.config;

import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.scheduling.concurrent.ThreadPoolTaskExecutor;

import java.util.concurrent.ThreadPoolExecutor;

/**
 * Bounded isolation for individual Owner SSE writes.  A dead browser stream
 * can block one send for a while, but it cannot hold the command/ACK/STATE
 * path or prevent healthy subscribers from receiving events.
 */
@Configuration
public class DeviceSseFanoutExecutorConfig {

    @Bean(name = "deviceSseFanoutExecutor", destroyMethod = "shutdown")
    public ThreadPoolTaskExecutor deviceSseFanoutExecutor() {
        ThreadPoolTaskExecutor executor = new ThreadPoolTaskExecutor();
        executor.setCorePoolSize(4);
        executor.setMaxPoolSize(4);
        executor.setQueueCapacity(512);
        executor.setThreadNamePrefix("device-sse-fanout-");
        executor.setRejectedExecutionHandler(new ThreadPoolExecutor.AbortPolicy());
        executor.setWaitForTasksToCompleteOnShutdown(false);
        executor.initialize();
        return executor;
    }
}
