package com.casahost.backend.schedules.config;

import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.scheduling.annotation.EnableScheduling;
import org.springframework.scheduling.concurrent.ThreadPoolTaskExecutor;

import java.time.Clock;
import java.util.concurrent.ThreadPoolExecutor;

@Configuration
@EnableScheduling
@EnableConfigurationProperties(ScheduleEngineProperties.class)
public class ScheduleEngineConfig {

    @Bean
    public Clock scheduleClock() {
        return Clock.systemUTC();
    }

    @Bean(name = "scheduleEngineExecutor")
    public ThreadPoolTaskExecutor scheduleEngineExecutor(ScheduleEngineProperties properties) {
        ThreadPoolTaskExecutor executor = new ThreadPoolTaskExecutor();
        executor.setCorePoolSize(Math.max(1, properties.getWorkerCorePoolSize()));
        executor.setMaxPoolSize(Math.max(executor.getCorePoolSize(), properties.getWorkerMaxPoolSize()));
        executor.setQueueCapacity(Math.max(1, properties.getWorkerQueueCapacity()));
        executor.setThreadNamePrefix("schedule-worker-");
        executor.setRejectedExecutionHandler(new ThreadPoolExecutor.AbortPolicy());
        executor.setWaitForTasksToCompleteOnShutdown(true);
        executor.setAwaitTerminationSeconds(30);
        executor.initialize();
        return executor;
    }
}
