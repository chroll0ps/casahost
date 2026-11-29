package com.casahost.backend.recommendations;

import com.casahost.backend.common.audit.SecurityAuditService;
import com.casahost.backend.devices.repository.ControllableDeviceRepository;
import com.casahost.backend.execution.service.DeviceSseEmitterService;
import com.casahost.backend.ml.gateway.MlContracts;
import com.casahost.backend.ml.gateway.MlGateway;
import com.casahost.backend.ml.gateway.MlPseudonymizer;
import com.casahost.backend.properties.entity.Property;
import com.casahost.backend.properties.service.OwnerPropertyAccessService;
import com.casahost.backend.recommendations.repository.RecommendationRepository;
import com.casahost.backend.recommendations.service.RecommendationMetrics;
import com.casahost.backend.recommendations.service.RecommendationService;
import com.casahost.backend.rooms.repository.RoomRepository;
import com.casahost.backend.schedules.repository.ScheduleRepository;
import com.casahost.backend.schedules.service.ScheduleService;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.Test;

import java.time.LocalDate;
import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyCollection;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.*;

class RecommendationServiceTest {
    @Test
    void dataNotReadyNeverCreatesOperationalRecommendation() {
        RecommendationRepository recommendations = mock(RecommendationRepository.class);
        OwnerPropertyAccessService access = mock(OwnerPropertyAccessService.class);
        MlGateway gateway = mock(MlGateway.class);
        Property property = new Property();
        property.setId(42L);
        when(access.getAuthorizedPropertyForOwner(7L, 42L)).thenReturn(property);
        when(recommendations.findFirstByPropertyIdAndRecommendationTypeAndRecommendationKeyAndStatusIn(
                anyLong(), any(), anyString(), anyCollection())).thenReturn(java.util.Optional.empty());
        when(gateway.getScheduleOpportunity(anyString(), any(), anyString()))
                .thenReturn(new MlContracts.ScheduleOpportunityResponse("pro_scope", "DATA_NOT_READY", List.of(), "NO_VALIDATED_MODEL"));

        RecommendationService service = new RecommendationService(
                recommendations, access, mock(ControllableDeviceRepository.class), mock(RoomRepository.class),
                mock(ScheduleRepository.class), mock(ScheduleService.class), gateway,
                new MlPseudonymizer(""), new ObjectMapper(), mock(DeviceSseEmitterService.class),
                new RecommendationMetrics(), mock(SecurityAuditService.class));
        MlContracts.ScheduleCandidate candidate = new MlContracts.ScheduleCandidate(
                "candidate-1", new MlPseudonymizer("").property(42L), null, null,
                "LIGHT", "ON", null, "Africa/Casablanca", 3, 3, "19:00",
                4.0, 1.0, 1, 3, 1.0, 0.0, 1.0, 0.8, 30,
                "ELIGIBLE", LocalDate.now().minusDays(10), LocalDate.now());

        RecommendationService.GenerationResult result = service.generateScheduleOpportunity(7L, 42L, null, null, candidate, "test-correlation");

        assertEquals("DATA_NOT_READY", result.status());
        assertNull(result.recommendation());
        verify(recommendations, never()).saveAndFlush(any());
    }
}
