package com.casahost.backend.auth.repository;

import com.casahost.backend.auth.entity.DeviceEnrollmentStatus;
import com.casahost.backend.auth.entity.TrustedDevice;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.stereotype.Repository;

import java.util.List;
import java.util.Optional;

@Repository
public interface TrustedDeviceRepository extends JpaRepository<TrustedDevice, Long> {
    List<TrustedDevice> findByUserIdAndStatus(Long userId, DeviceEnrollmentStatus status);
    List<TrustedDevice> findByUserId(Long userId);
    Optional<TrustedDevice> findByIdAndUserId(Long id, Long userId);
    Optional<TrustedDevice> findByUserIdAndCredentialFingerprintAndStatus(Long userId, String credentialFingerprint, DeviceEnrollmentStatus status);
}
