package com.casahost.backend.execution.service;

import com.casahost.backend.execution.entity.CommandStatus;
import com.casahost.backend.execution.entity.DeviceCommand;
import com.casahost.backend.execution.repository.DeviceCommandRepository;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

import java.time.Instant;

@Service
@RequiredArgsConstructor
public class DeviceCommandTransactionService {

    private final DeviceCommandRepository deviceCommandRepository;
    private final DeviceCommandCompletionService deviceCommandCompletionService;

    @Transactional(propagation = Propagation.REQUIRES_NEW)
    public DeviceCommand createPending(DeviceCommand command) {
        return deviceCommandRepository.save(command);
    }

    @Transactional(propagation = Propagation.REQUIRES_NEW)
    public boolean markSentIfPending(String requestId, Instant sentAt) {
        boolean transitioned = deviceCommandRepository.markSentIfPending(
                requestId,
                CommandStatus.PENDING,
                CommandStatus.SENT,
                sentAt) == 1;
        return transitioned;
    }

    @Transactional(propagation = Propagation.REQUIRES_NEW)
    public boolean markPublishFailedIfPending(String requestId, Instant completedAt) {
        boolean transitioned = deviceCommandRepository.markPublishFailedIfPending(
                requestId,
                CommandStatus.PENDING,
                CommandStatus.FAILED,
                "MQTT_PUBLISH_FAILED",
                completedAt) == 1;
        if (transitioned) {
            deviceCommandCompletionService.notifyTerminalAfterCommit(requestId, CommandStatus.FAILED);
        }
        return transitioned;
    }
}
