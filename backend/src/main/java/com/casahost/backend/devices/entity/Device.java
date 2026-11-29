package com.casahost.backend.devices.entity;

import jakarta.persistence.*;
import lombok.*;
import org.hibernate.annotations.CreationTimestamp;
import org.hibernate.annotations.UpdateTimestamp;
import java.time.LocalDateTime;

@Entity
@Table(name = "devices")
@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class Device {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(nullable = false)
    private String name;

    @Column(nullable = false)
    private String type; // LIGHT, DOOR, AIR_CONDITIONER, SENSOR, ENERGY_METER

    @Column(nullable = false)
    @Builder.Default
    private String status = "OFF"; // ON, OFF, LOCKED, UNLOCKED, or numeric values

    private LocalDateTime lastSignal;

    @Column(nullable = false)
    private Long housingId;

    private Long roomId;

    private String boxId;

    @CreationTimestamp
    @Column(updatable = false)
    private LocalDateTime createdAt;

    @UpdateTimestamp
    private LocalDateTime updatedAt;
}
