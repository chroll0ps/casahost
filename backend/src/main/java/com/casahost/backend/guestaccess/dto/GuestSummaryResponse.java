package com.casahost.backend.guestaccess.dto;

import com.casahost.backend.guestaccess.entity.GuestStatus;
import lombok.Builder;
import lombok.Value;

import java.time.Instant;

@Value
@Builder
public class GuestSummaryResponse {
    Long id;
    Long propertyId;
    String displayName;
    String email;
    String phone;
    GuestStatus status;
    Instant createdAt;
    Instant archivedAt;
}
