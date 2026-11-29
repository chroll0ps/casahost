package com.casahost.backend.properties.entity;

import com.casahost.backend.tenants.entity.MembershipStatus;
import jakarta.persistence.*;
import lombok.*;
import org.hibernate.annotations.CreationTimestamp;
import org.hibernate.annotations.UpdateTimestamp;

import java.time.LocalDateTime;

@Entity
@Table(
    name = "property_memberships",
    uniqueConstraints = @UniqueConstraint(columnNames = {"user_id", "property_id"})
)
@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class PropertyMembership {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(name = "user_id", nullable = false)
    private Long userId;

    @Column(name = "property_id", nullable = false, length = 100)
    private String propertyId;

    @Enumerated(EnumType.STRING)
    @Column(nullable = false, length = 50)
    @Builder.Default
    private PropertyRole role = PropertyRole.OWNER;

    @Enumerated(EnumType.STRING)
    @Column(nullable = false, length = 50)
    @Builder.Default
    private MembershipStatus status = MembershipStatus.ACTIVE;

    private LocalDateTime validFrom;
    private LocalDateTime validUntil;

    @CreationTimestamp
    @Column(updatable = false)
    private LocalDateTime createdAt;

    @UpdateTimestamp
    private LocalDateTime updatedAt;
}
