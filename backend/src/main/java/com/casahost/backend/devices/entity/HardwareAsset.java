package com.casahost.backend.devices.entity;

import jakarta.persistence.*;
import lombok.*;
import org.hibernate.annotations.CreationTimestamp;
import org.hibernate.annotations.UpdateTimestamp;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.LocalDateTime;

@Entity
@Table(name = "hardware_assets")
@Getter
@Setter
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class HardwareAsset {
    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(name = "asset_name", nullable = false, length = 255)
    private String assetName;

    @Enumerated(EnumType.STRING)
    @Column(name = "hardware_type", nullable = false, length = 50)
    private HardwareAssetType hardwareType;

    @Column(length = 150)
    private String model;

    @Column(length = 150)
    private String manufacturer;

    @Column(name = "hardware_uid", nullable = false, unique = true, length = 150)
    private String hardwareUid;

    @Column(name = "mac_address", unique = true, length = 17)
    private String macAddress;

    @Column(name = "firmware_version", length = 100)
    private String firmwareVersion;

    @Column(name = "hardware_revision", length = 100)
    private String hardwareRevision;

    @Enumerated(EnumType.STRING)
    @Column(nullable = false, length = 30)
    @Builder.Default
    private HardwareAssetStatus status = HardwareAssetStatus.IN_STOCK;

    @Column(length = 2000)
    private String notes;

    @Column(name = "purchase_date")
    private LocalDate purchaseDate;

    @Column(length = 150)
    private String vendor;

    @Column(name = "purchase_reference", length = 150)
    private String purchaseReference;

    @Column(precision = 14, scale = 2)
    private BigDecimal cost;

    @CreationTimestamp
    @Column(name = "created_at", updatable = false)
    private LocalDateTime createdAt;

    @UpdateTimestamp
    @Column(name = "updated_at")
    private LocalDateTime updatedAt;
}
