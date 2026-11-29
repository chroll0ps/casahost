package com.casahost.backend.auth.repository;

import com.casahost.backend.auth.entity.ActivationCredential;
import com.casahost.backend.auth.entity.ActivationStatus;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.stereotype.Repository;

import java.util.List;
import java.util.Optional;

@Repository
public interface ActivationCredentialRepository extends JpaRepository<ActivationCredential, Long> {
    Optional<ActivationCredential> findFirstByUserIdAndStatusOrderByCreatedAtDesc(Long userId, ActivationStatus status);
    Optional<ActivationCredential> findFirstByUserIdOrderByCreatedAtDesc(Long userId);
    List<ActivationCredential> findByUserId(Long userId);
    void deleteByUserId(Long userId);
}
