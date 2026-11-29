package com.casahost.backend.rules.service;

import com.casahost.backend.properties.entity.Property;
import com.casahost.backend.properties.service.OwnerPropertyAccessService;
import com.casahost.backend.rules.entity.Rule;
import com.casahost.backend.rules.entity.RuleExecution;
import com.casahost.backend.rules.entity.RuleExecutionStatus;
import com.casahost.backend.rules.entity.RuleTriggerType;
import com.casahost.backend.rules.repository.RuleExecutionRepository;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.data.domain.PageImpl;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.domain.Specification;
import org.springframework.http.HttpStatus;

import java.time.Instant;
import java.util.List;
import java.util.Optional;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
class OwnerRuleExecutionServiceTest {

    @Mock private RuleExecutionRepository repository;
    @Mock private OwnerPropertyAccessService accessService;

    private OwnerRuleExecutionService service;
    private Property property;
    private RuleExecution execution;

    @BeforeEach
    void setUp() {
        service = new OwnerRuleExecutionService(repository, accessService, new ObjectMapper());
        property = Property.builder().id(4L).name("Villa").build();
        Rule rule = Rule.builder().id(7L).property(property).name("Warm home")
                .triggerType(RuleTriggerType.TELEMETRY_THRESHOLD).iconKey("thermometer").build();
        execution = RuleExecution.builder().id(12L).rule(rule).property(property)
                .status(RuleExecutionStatus.SUCCESS).triggeredAt(Instant.parse("2026-01-01T10:00:00Z"))
                .safeTriggerSnapshot("{\"field\":\"temperature\",\"value\":31.8,\"actorId\":21}")
                .triggerSequence(1L).build();
    }

    @Test
    void listMapsSafeHistoryAndUsesAuthorizedScope() {
        when(accessService.getAuthorizedPropertiesForOwner(21L)).thenReturn(List.of(property));
        when(repository.findAll(any(Specification.class), any(Pageable.class)))
                .thenReturn(new PageImpl<>(List.of(execution)));

        var page = service.list(21L, null, null, "SUCCESS", null, null, 0, 20);

        assertEquals(1, page.getTotalElements());
        var response = page.getContent().get(0);
        assertEquals("Warm home", response.getRuleName());
        assertEquals("31.8", response.getTriggerSnapshot().get("value").asText());
        assertTrue(response.getTriggerSnapshot().get("actorId") == null);
    }

    @Test
    void inaccessiblePropertyReturnsEmptyList() {
        when(accessService.getAuthorizedPropertiesForOwner(21L)).thenReturn(List.of(property));

        var page = service.list(21L, 99L, null, null, null, null, 0, 20);

        assertTrue(page.isEmpty());
        verify(repository, never()).findAll(any(Specification.class), any(Pageable.class));
    }

    @Test
    void detailUsesPropertyAuthorizationAndHidesUnknownExecution() {
        when(repository.findWithRelationsById(12L)).thenReturn(Optional.of(execution));
        when(accessService.getAuthorizedPropertiesForOwner(21L)).thenReturn(List.of(property));
        assertEquals(12L, service.get(21L, 12L).getId());

        when(accessService.getAuthorizedPropertiesForOwner(30L)).thenReturn(List.of());
        var error = assertThrows(com.casahost.backend.common.exception.CustomException.class,
                () -> service.get(30L, 12L));
        assertEquals(HttpStatus.NOT_FOUND, error.getStatus());
    }
}
