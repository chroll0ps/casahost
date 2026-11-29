package com.casahost.backend.alerts.repository;

import com.casahost.backend.alerts.entity.Alert;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.stereotype.Repository;
import java.util.List;

@Repository
public interface AlertRepository extends JpaRepository<Alert, Long> {
    List<Alert> findByHousingId(Long housingId);
    List<Alert> findByHousingIdAndStatus(Long housingId, String status);
    long countByHousingIdAndStatus(Long housingId, String status);
}
