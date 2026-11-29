package com.casahost.backend.ai;

import com.casahost.backend.common.exception.CustomException;
import org.junit.jupiter.api.Test;
import org.springframework.transaction.annotation.Transactional;

import java.lang.reflect.Method;

import static org.junit.jupiter.api.Assertions.assertArrayEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

class OwnerAssistantTransactionPolicyTest {
    @Test
    void ownerTurnKeepsRollbackOnPostMutationFailures() throws Exception {
        Method turn = OwnerAssistantController.class.getDeclaredMethod(
                "turn", Long.class, java.util.UUID.class,
                com.casahost.backend.common.security.AuthenticatedPrincipal.class,
                OwnerAssistantController.TurnRequest.class, String.class);
        Transactional transactional = turn.getAnnotation(Transactional.class);
        assertTrue(transactional.noRollbackFor().length == 0,
                "The outer turn must not exempt post-mutation CustomException paths from rollback");
    }

    @Test
    void deviceProposalValidationDoesNotPoisonTheOwnerTurnTransaction() throws Exception {
        Method propose = AssistantDeviceActionService.class.getDeclaredMethod(
                "propose", AssistantToolContextService.ContextRecord.class,
                AssistantToolDtos.DeviceActionProposalInput.class);
        Transactional transactional = propose.getAnnotation(Transactional.class);
        assertArrayEquals(new Class<?>[]{CustomException.class}, transactional.noRollbackFor());
    }

    @Test
    void deviceConfirmationRollsBackOnAnyRuntimeFailure() throws Exception {
        Method confirm = AssistantDeviceActionService.class.getDeclaredMethod(
                "confirm", AssistantToolContextService.ContextRecord.class, java.util.UUID.class);
        Transactional transactional = confirm.getAnnotation(Transactional.class);
        assertTrue(transactional.noRollbackFor().length == 0,
                "Canonical confirmation must retain rollback-on-failure semantics");
    }
}
