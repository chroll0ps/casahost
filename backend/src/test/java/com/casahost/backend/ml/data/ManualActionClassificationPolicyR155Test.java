package com.casahost.backend.ml.data;

import com.casahost.backend.execution.entity.DeviceCommand;
import com.casahost.backend.execution.entity.DeviceCommandOrigin;
import com.casahost.backend.execution.entity.CommandStatus;
import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;

class ManualActionClassificationPolicyR155Test {
    @Test
    void assistantOriginIsNotDirectManualOwnerEvidence() {
        DeviceCommand command = DeviceCommand.builder()
                .requestedByUserId(7L)
                .status(CommandStatus.SENT)
                .origin(DeviceCommandOrigin.ASSISTANT)
                .build();

        assertEquals(ManualActionClassificationPolicy.Classification.ASSISTANT,
                ManualActionClassificationPolicy.classify(command));
        assertFalse(ManualActionClassificationPolicy.isDirectManualOwner(command));
    }

    @Test
    void legacyOwnerOriginRemainsManualOwnerEvidence() {
        DeviceCommand command = DeviceCommand.builder()
                .requestedByUserId(7L)
                .status(CommandStatus.SENT)
                .origin(DeviceCommandOrigin.OWNER)
                .build();

        assertEquals(ManualActionClassificationPolicy.Classification.DIRECT_MANUAL_OWNER,
                ManualActionClassificationPolicy.classify(command));
    }
}
