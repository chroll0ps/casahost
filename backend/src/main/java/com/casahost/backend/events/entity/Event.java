package com.casahost.backend.events.entity;

import jakarta.persistence.*;
import lombok.*;
import org.hibernate.annotations.CreationTimestamp;
import java.time.LocalDateTime;

@Entity
@Table(name = "events")
@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class Event {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(nullable = false)
    private String type; // COMMAND, STATUS_CHANGE, AUTH_LOGIN, ALERT_TRIGGERED

    @Column(nullable = false)
    private String source; // USER, SYSTEM, DEVICE

    @Column(nullable = false, length = 1000)
    private String description;

    @Column(nullable = false)
    private String severity; // INFO, WARNING, ERROR

    @Column(nullable = false)
    private Long housingId;

    private Long deviceId;

    @CreationTimestamp
    @Column(updatable = false)
    private LocalDateTime createdAt;
}
