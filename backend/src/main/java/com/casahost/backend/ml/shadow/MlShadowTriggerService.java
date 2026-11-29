package com.casahost.backend.ml.shadow;

import com.casahost.backend.execution.entity.CommandStatus;
import com.casahost.backend.execution.service.DeviceCommandCompletionService;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.core.task.TaskExecutor;
import org.springframework.stereotype.Service;

import java.time.Duration;

/** Bridges committed command completion to shadow evaluation without blocking command control. */
@Service
public class MlShadowTriggerService {
    private final DeviceCommandCompletionService completionService;
    private final MlShadowService shadowService;
    private final MlShadowProperties shadowProperties;
    @Qualifier("commandStatusExecutor")
    private final TaskExecutor shadowExecutor;

    public MlShadowTriggerService(
            DeviceCommandCompletionService completionService,
            MlShadowService shadowService,
            MlShadowProperties shadowProperties,
            @Qualifier("commandStatusExecutor") TaskExecutor shadowExecutor) {
        this.completionService = completionService;
        this.shadowService = shadowService;
        this.shadowProperties = shadowProperties;
        this.shadowExecutor = shadowExecutor;
    }

    public void watchCommand(String requestId, String correlationId) {
        if (!shadowProperties.isEnabled()) return;
        completionService.awaitTerminalStatus(requestId, Duration.ofSeconds(30))
                .thenAcceptAsync(status -> {
                    if (status == CommandStatus.SUCCESS) {
                        shadowService.observeSuccessfulManualCommand(requestId, correlationId);
                    }
                }, shadowExecutor)
                .exceptionally(ignored -> null);
    }
}
