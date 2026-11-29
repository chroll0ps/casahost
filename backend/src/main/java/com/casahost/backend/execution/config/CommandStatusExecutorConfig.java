package com.casahost.backend.execution.config;

import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.scheduling.concurrent.ThreadPoolTaskExecutor;

import java.util.concurrent.ThreadPoolExecutor;

/**
 * Persists the post-publish SENT transition outside the Owner HTTP thread.
 * The queue is deliberately small and bounded: command delivery remains
 * responsive while PostgreSQL remains the source of truth for status.
 */
@Configuration
public class CommandStatusExecutorConfig {

    @Bean(name = "commandStatusExecutor", destroyMethod = "shutdown")
    public ThreadPoolTaskExecutor commandStatusExecutor() {
        ThreadPoolTaskExecutor executor = new ThreadPoolTaskExecutor();
        executor.setCorePoolSize(1);
        executor.setMaxPoolSize(2);
        executor.setQueueCapacity(128);
        executor.setThreadNamePrefix("command-status-");
        executor.setRejectedExecutionHandler(new ThreadPoolExecutor.AbortPolicy());
        executor.setWaitForTasksToCompleteOnShutdown(false);
        executor.initialize();
        return executor;
    }
}
