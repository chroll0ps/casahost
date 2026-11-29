package com.casahost.backend.rules.config;

import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.scheduling.concurrent.ThreadPoolTaskExecutor;

@Configuration
public class RuleRealtimeEventExecutorConfig {

    @Bean(name = "ruleRealtimeEventExecutor")
    public ThreadPoolTaskExecutor ruleRealtimeEventExecutor() {
        ThreadPoolTaskExecutor executor = new ThreadPoolTaskExecutor();
        // One ordered dispatcher keeps lifecycle events for a process ordered
        // without allowing browser I/O to block Rule transactions.
        executor.setCorePoolSize(1);
        executor.setMaxPoolSize(1);
        executor.setQueueCapacity(1000);
        executor.setThreadNamePrefix("rule-sse-");
        executor.setWaitForTasksToCompleteOnShutdown(false);
        executor.initialize();
        return executor;
    }
}
