package com.casahost.backend.recommendations.controller;

import com.casahost.backend.common.controller.BaseController;
import com.casahost.backend.recommendations.dto.AcceptRecommendationRequest;
import com.casahost.backend.recommendations.dto.RecommendationFeedbackResponse;
import com.casahost.backend.recommendations.dto.RecommendationPresentedRequest;
import com.casahost.backend.recommendations.dto.RecommendationResponse;
import com.casahost.backend.recommendations.entity.RecommendationStatus;
import com.casahost.backend.recommendations.entity.RecommendationType;
import com.casahost.backend.recommendations.service.RecommendationService;
import com.casahost.backend.recommendations.service.RecommendationFeedbackService;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.security.SecurityRequirement;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.validation.Valid;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;

@RestController
@RequestMapping("/api/owner/properties/{propertyId}/recommendations")
@SecurityRequirement(name = "bearerAuth")
@PreAuthorize("hasAnyRole('OWNER', 'VIP_OWNER')")
@Tag(name = "Owner Recommendations API", description = "Property-scoped advisory recommendations")
public class OwnerRecommendationController extends BaseController {
    private final RecommendationService recommendationService;
    private final RecommendationFeedbackService feedbackService;

    public OwnerRecommendationController(RecommendationService recommendationService,
                                         RecommendationFeedbackService feedbackService) {
        this.recommendationService = recommendationService;
        this.feedbackService = feedbackService;
    }

    @GetMapping
    @Operation(summary = "List advisory recommendations for an authorized property")
    public ResponseEntity<List<RecommendationResponse>> list(@PathVariable Long propertyId,
                                                               @RequestParam(required = false) RecommendationStatus status,
                                                               @RequestParam(required = false) RecommendationType type,
                                                               @RequestParam(defaultValue = "50") int limit) {
        return ResponseEntity.ok(recommendationService.list(getCurrentUserId(), propertyId, type, status, limit));
    }

    @GetMapping("/{recommendationId}")
    @Operation(summary = "Read one property-scoped recommendation")
    public ResponseEntity<RecommendationResponse> get(@PathVariable Long propertyId,
                                                       @PathVariable Long recommendationId) {
        return ResponseEntity.ok(recommendationService.get(getCurrentUserId(), propertyId, recommendationId));
    }

    @PostMapping("/{recommendationId}/dismiss")
    @Operation(summary = "Dismiss one recommendation")
    public ResponseEntity<RecommendationResponse> dismiss(@PathVariable Long propertyId,
                                                           @PathVariable Long recommendationId) {
        return ResponseEntity.ok(recommendationService.dismiss(getCurrentUserId(), propertyId, recommendationId));
    }

    @PostMapping("/{recommendationId}/accept")
    @Operation(summary = "Accept a recommendation through the existing Schedule domain")
    public ResponseEntity<RecommendationResponse> accept(@PathVariable Long propertyId,
                                                          @PathVariable Long recommendationId,
                                                          @Valid @RequestBody AcceptRecommendationRequest request) {
        return ResponseEntity.ok(recommendationService.accept(getCurrentUserId(), propertyId, recommendationId, request));
    }

    @PostMapping("/{recommendationId}/presented")
    @Operation(summary = "Acknowledge that an Owner actually saw a recommendation")
    public ResponseEntity<RecommendationFeedbackResponse> presented(
            @PathVariable Long propertyId,
            @PathVariable Long recommendationId,
            @Valid @RequestBody(required = false) RecommendationPresentedRequest request) {
        String contextVersion = request == null ? null : request.presentationContextVersion();
        return ResponseEntity.ok(feedbackService.presented(
                getCurrentUserId(), propertyId, recommendationId, contextVersion, getCorrelationId()));
    }

    @GetMapping("/{recommendationId}/feedback")
    @Operation(summary = "Read immutable feedback facts for an authorized recommendation")
    public ResponseEntity<List<RecommendationFeedbackResponse>> feedback(@PathVariable Long propertyId,
                                                                          @PathVariable Long recommendationId) {
        return ResponseEntity.ok(feedbackService.list(getCurrentUserId(), propertyId, recommendationId));
    }
}
