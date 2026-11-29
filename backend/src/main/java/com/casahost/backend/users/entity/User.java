package com.casahost.backend.users.entity;

import jakarta.persistence.*;
import lombok.*;
import org.hibernate.annotations.CreationTimestamp;
import org.hibernate.annotations.UpdateTimestamp;
import java.time.LocalDateTime;

@Entity
@Table(name = "users")
@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class User {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(nullable = false)
    private String firstName;

    @Column(nullable = false)
    private String lastName;

    @Column(nullable = false, unique = true)
    private String email;

    @Column(nullable = false)
    private String password;

    private String phone;
    private String address;
    private String photoUrl;

    @Enumerated(EnumType.STRING)
    @Column(nullable = false)
    private Role role;

    @Column(nullable = false)
    @Builder.Default
    private String language = "fr";

    @Column(nullable = false)
    @Builder.Default
    private String theme = "light";

    @Column(nullable = false)
    @Builder.Default
    private boolean notificationsEnabled = true;

    /**
     * Dedicated Owner Mobile credential.  This is intentionally separate from
     * activation_credentials and owner_web_login_pins: the former is a
     * one-time bootstrap secret and the latter remains disabled.  Only the
    * BCrypt hash is persisted; the six-digit value is never stored.
     */
    @Column(name = "mobile_pin_hash", length = 255)
    @ToString.Exclude
    private String mobilePinHash;

    @Column(name = "mobile_pin_set_at")
    private LocalDateTime mobilePinSetAt;

    @CreationTimestamp
    @Column(updatable = false)
    private LocalDateTime createdAt;

    @UpdateTimestamp
    private LocalDateTime updatedAt;
}
