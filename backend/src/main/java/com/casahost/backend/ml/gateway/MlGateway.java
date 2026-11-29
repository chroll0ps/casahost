package com.casahost.backend.ml.gateway;

import com.casahost.backend.ml.gateway.MlContracts.*;

public interface MlGateway {
    NextActionPredictionResponse predictNextAction(String propertyIdPseudo, NextActionRequest request, String correlationId);
    ScheduleOpportunityResponse getScheduleOpportunity(String propertyIdPseudo, ScheduleOpportunityRequest request, String correlationId);
    PersonalizedDecisionResponse evaluatePersonalizedDecision(String propertyIdPseudo, PersonalizedDecisionRequest request, String correlationId);
    ModelStatusResponse getModelStatus(String propertyIdPseudo, String correlationId);
    SemanticPlanResponse planAssistant(String propertyIdPseudo, SemanticPlanRequest request, String correlationId);
}
