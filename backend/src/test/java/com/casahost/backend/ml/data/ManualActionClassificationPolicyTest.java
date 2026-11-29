package com.casahost.backend.ml.data;

import com.casahost.backend.execution.entity.CommandStatus;
import com.casahost.backend.execution.entity.DeviceCommand;
import com.casahost.backend.scenes.entity.SceneExecution;
import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.*;

class ManualActionClassificationPolicyTest {
    @Test
    void directCommandRequiresAbsenceOfSceneLineage() {
        DeviceCommand direct = DeviceCommand.builder()
                .requestedByUserId(7L).status(CommandStatus.SUCCESS).build();
        assertTrue(ManualActionClassificationPolicy.isDirectManualOwner(direct));

        DeviceCommand child = DeviceCommand.builder()
                .requestedByUserId(7L)
                .status(CommandStatus.SUCCESS)
                .sceneExecution(SceneExecution.builder().originType(com.casahost.backend.automation.AutomationOriginType.MANUAL).build())
                .build();
        assertFalse(ManualActionClassificationPolicy.isDirectManualOwner(child));
    }

    @Test
    void unknownSceneOriginIsNotManual() {
        SceneExecution legacy = SceneExecution.builder().requestedBy(null).build();
        assertEquals(ManualActionClassificationPolicy.Classification.UNKNOWN,
                ManualActionClassificationPolicy.classify(legacy));
    }

    @Test
    void missingActorIsUnknown() {
        DeviceCommand unowned = DeviceCommand.builder().status(CommandStatus.SUCCESS).build();
        assertEquals(ManualActionClassificationPolicy.Classification.UNKNOWN,
                ManualActionClassificationPolicy.classify(unowned));
    }
}
