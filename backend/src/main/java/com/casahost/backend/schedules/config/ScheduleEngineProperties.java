package com.casahost.backend.schedules.config;

import lombok.Getter;
import lombok.Setter;
import org.springframework.boot.context.properties.ConfigurationProperties;

import java.time.Duration;

/** Runtime controls for the single central schedule dispatcher. */
@Getter
@Setter
@ConfigurationProperties(prefix = "casahost.scheduler")
public class ScheduleEngineProperties {

    private long scanIntervalMs = 10_000L;
    private long initialDelayMs = 1_000L;
    private Duration claimLease = Duration.ofMinutes(2);
    private Duration misfireGrace = Duration.ofMinutes(5);
    private int workerCorePoolSize = 2;
    private int workerMaxPoolSize = 4;
    private int workerQueueCapacity = 100;
    private String claimOwner = "casahost-scheduler";
}
