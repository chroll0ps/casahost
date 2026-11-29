package com.casahost.backend.guestaccess.entity;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import org.hibernate.annotations.CreationTimestamp;

import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;

import java.time.Instant;

/** Durable, append-oriented authorization history. */
@Entity
@Table(name = "access_attempts")
@Getter
@Setter
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class AccessAttempt {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(name = "property_id", nullable = false)
    private Long propertyId;

    @Column(name = "access_point_id", nullable = false)
    private Long accessPointId;

    @Column(name = "guest_id")
    private Long guestId;

    @Column(name = "access_pass_id")
    private Long accessPassId;

    @Column(name = "access_request_id", nullable = false, length = 128)
    private String accessRequestId;

    @Column(name = "request_fingerprint", nullable = false, length = 64, updatable = false)
    private String requestFingerprint;

    @Column(name = "attempted_at", nullable = false, updatable = false)
    private Instant attemptedAt;

    @Enumerated(EnumType.STRING)
    @Column(nullable = false, length = 20, updatable = false)
    private AccessDecision decision;

    @Enumerated(EnumType.STRING)
    @Column(name = "denial_reason", length = 50, updatable = false)
    private AccessDenialReason denialReason;

    @Enumerated(EnumType.STRING)
    @Column(name = "physical_outcome", nullable = false, length = 24)
    @Builder.Default
    private PhysicalOutcome physicalOutcome = PhysicalOutcome.NOT_ATTEMPTED;

    @Column(name = "correlation_id", length = 100, updatable = false)
    private String correlationId;

    @Column(name = "completed_at")
    private Instant completedAt;

    @CreationTimestamp
    @Column(name = "created_at", nullable = false, updatable = false)
    private Instant createdAt;
}
