package com.casahost.backend.rules.config;

import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.scheduling.concurrent.ThreadPoolTaskExecutor;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;

import java.util.concurrent.ThreadPoolExecutor;

/** Bounded, graceful worker infrastructure for post-commit Rule evaluation. */
@Configuration
public class RuleEvaluationExecutorConfig {

    @Bean(name = "ruleEvaluationExecutor", destroyMethod = "shutdown")
    public ThreadPoolTaskExecutor ruleEvaluationExecutor() {
        ThreadPoolTaskExecutor executor = new ThreadPoolTaskExecutor();
        // A single ordered worker keeps observations for one MQTT stream in
        // arrival order while keeping the Paho callback completely free.
        executor.setCorePoolSize(1);
        executor.setMaxPoolSize(1);
        executor.setQueueCapacity(256);
        executor.setThreadNamePrefix("casahost-rule-");
        executor.setRejectedExecutionHandler(new ThreadPoolExecutor.AbortPolicy());
        executor.setWaitForTasksToCompleteOnShutdown(true);
        executor.setAwaitTerminationSeconds(30);
        executor.initialize();
        return executor;
    }

    @Bean(name = "ruleTransactionTemplate")
    public TransactionTemplate ruleTransactionTemplate(PlatformTransactionManager transactionManager) {
        TransactionTemplate template = new TransactionTemplate(transactionManager);
        template.setName("casahost-rule-short-transaction");
        return template;
    }
}
