package com.casahost.backend.schedules.config;

import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.scheduling.concurrent.ThreadPoolTaskExecutor;

@Configuration
public class ScheduleRealtimeEventExecutorConfig {

    @Bean(name = "scheduleRealtimeEventExecutor")
    public ThreadPoolTaskExecutor scheduleRealtimeEventExecutor() {
        ThreadPoolTaskExecutor executor = new ThreadPoolTaskExecutor();
        // Preserve event order for one backend process while keeping scheduler
        // and SSE I/O on separate threads.
        executor.setCorePoolSize(1);
        executor.setMaxPoolSize(1);
        executor.setQueueCapacity(1000);
        executor.setThreadNamePrefix("schedule-sse-");
        executor.setWaitForTasksToCompleteOnShutdown(false);
        executor.initialize();
        return executor;
    }
}
