package com.casahost.backend.ml.shadow;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import jakarta.persistence.LockModeType;
import java.util.Collection;
import java.util.List;
import java.util.Optional;

public interface MlShadowAssignmentRepository extends JpaRepository<MlShadowAssignment, Long> {
    List<MlShadowAssignment> findByPropertyIdOrderByCreatedAtDesc(Long propertyId);

    List<MlShadowAssignment> findByPropertyIdAndModelComponentAndStatusIn(
            Long propertyId, String modelComponent, Collection<MlShadowAssignmentStatus> statuses);

    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("select assignment from MlShadowAssignment assignment where assignment.id = :id")
    Optional<MlShadowAssignment> findForUpdate(@Param("id") Long id);
}
