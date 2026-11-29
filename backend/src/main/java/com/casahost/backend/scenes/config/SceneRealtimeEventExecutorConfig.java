package com.casahost.backend.scenes.config;

import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.scheduling.concurrent.ThreadPoolTaskExecutor;

@Configuration
public class SceneRealtimeEventExecutorConfig {

    @Bean(name = "sceneRealtimeEventExecutor")
    public ThreadPoolTaskExecutor sceneRealtimeEventExecutor() {
        ThreadPoolTaskExecutor executor = new ThreadPoolTaskExecutor();
        // A single ordered dispatcher preserves per-process scene event order
        // while keeping the scene execution worker independent of SSE I/O.
        executor.setCorePoolSize(1);
        executor.setMaxPoolSize(1);
        executor.setQueueCapacity(1000);
        executor.setThreadNamePrefix("scene-sse-");
        executor.setWaitForTasksToCompleteOnShutdown(false);
        executor.initialize();
        return executor;
    }
}
