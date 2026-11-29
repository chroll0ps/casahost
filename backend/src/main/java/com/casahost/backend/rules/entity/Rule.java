package com.casahost.backend.rules.entity;

import com.casahost.backend.devices.entity.ControllableDevice;
import com.casahost.backend.properties.entity.Property;
import com.casahost.backend.scenes.entity.Scene;
import com.casahost.backend.users.entity.User;
import jakarta.persistence.*;
import lombok.*;
import org.hibernate.annotations.CreationTimestamp;
import org.hibernate.annotations.UpdateTimestamp;

import java.time.Instant;

@Entity
@Table(name = "rules")
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class Rule {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "property_id", nullable = false)
    private Property property;

    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "scene_id", nullable = false)
    private Scene scene;

    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "source_device_id", nullable = false)
    private ControllableDevice sourceDevice;

    @Column(nullable = false, length = 120)
    private String name;

    @Column(length = 1000)
    private String description;

    @Column(name = "icon_key", length = 50)
    private String iconKey;

    @Column(nullable = false)
    @Builder.Default
    private boolean enabled = true;

    @Enumerated(EnumType.STRING)
    @Column(name = "trigger_type", nullable = false, length = 30)
    private RuleTriggerType triggerType;

    @Column(name = "source_field", nullable = false, length = 50)
    private String sourceField;

    @Enumerated(EnumType.STRING)
    @Column(name = "comparison_operator", nullable = false, length = 10)
    private RuleComparisonOperator comparisonOperator;

    @Column(name = "comparison_value", nullable = false, length = 100)
    private String comparisonValue;

    @Column(name = "reset_value", length = 100)
    private String resetValue;

    /** Optional canonical C2C condition tree.  Null preserves legacy Rules. */
    @Column(name = "condition_tree", columnDefinition = "TEXT")
    private String conditionTree;

    @Enumerated(EnumType.STRING)
    @Column(name = "value_type", nullable = false, length = 20)
    private RuleValueType valueType;

    @Column(name = "cooldown_seconds", nullable = false)
    @Builder.Default
    private int cooldownSeconds = 0;

    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "created_by_user_id", nullable = false)
    private User createdByUser;

    @Version
    @Column(nullable = false)
    @Builder.Default
    private Long version = 0L;

    @CreationTimestamp
    @Column(name = "created_at", nullable = false, updatable = false)
    private Instant createdAt;

    @UpdateTimestamp
    @Column(name = "updated_at", nullable = false)
    private Instant updatedAt;

    @Column(name = "deleted_at")
    private Instant deletedAt;
}
