package com.casahost.backend.access.entity;

import jakarta.persistence.*;
import lombok.*;
import org.hibernate.annotations.CreationTimestamp;
import java.time.LocalDateTime;

@Entity
@Table(name = "accesses")
@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class Access {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(nullable = false)
    private String type; // PERMANENT, TEMPORARY, GUEST, PROVIDER

    @Column(nullable = false)
    private String tokenOrCode; // QR Code simulation value or numeric code

    @Column(nullable = false)
    @Builder.Default
    private String status = "ACTIVE"; // ACTIVE, INACTIVE, EXPIRED

    private LocalDateTime expiresAt;

    @Column(nullable = false)
    private Long userId;

    @Column(nullable = false)
    private Long housingId;

    @CreationTimestamp
    @Column(updatable = false)
    private LocalDateTime createdAt;
}
