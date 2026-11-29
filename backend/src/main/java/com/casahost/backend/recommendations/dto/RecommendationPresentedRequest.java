package com.casahost.backend.recommendations.dto;

import jakarta.validation.constraints.Size;

/** Optional client acknowledgement context; presence is never inferred from SSE delivery. */
public record RecommendationPresentedRequest(
        @Size(max = 120) String presentationContextVersion) {
}
