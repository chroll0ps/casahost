package com.casahost.backend.activity.dto;

import com.fasterxml.jackson.annotation.JsonInclude;
import lombok.Builder;
import lombok.Value;

import java.util.List;

/** Opaque-cursor page for the cross-table Activity projection. */
@Value
@Builder
@JsonInclude(JsonInclude.Include.NON_NULL)
public class OwnerActivityPageResponse {
    List<OwnerActivitySummaryResponse> items;
    String nextCursor;
    boolean hasMore;
}
