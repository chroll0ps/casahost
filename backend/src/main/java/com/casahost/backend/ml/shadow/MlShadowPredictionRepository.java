package com.casahost.backend.ml.shadow;

import jakarta.persistence.LockModeType;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.time.Instant;
import java.util.Collection;
import java.util.List;
import java.util.Optional;

public interface MlShadowPredictionRepository extends JpaRepository<MlShadowPrediction, Long> {
    Optional<MlShadowPrediction> findByPredictionRequestId(String predictionRequestId);

    List<MlShadowPrediction> findByPropertyIdAndAssignmentIdOrderByGeneratedAtDesc(
            Long propertyId, Long assignmentId, Pageable pageable);

    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("""
            select prediction from MlShadowPrediction prediction
             where prediction.propertyId = :propertyId
               and prediction.assignmentId = :assignmentId
               and prediction.predictionDecision = :decision
               and prediction.reconciliationStatus = :status
               and prediction.observationCutoffUtc < :actualAt
             order by prediction.observationCutoffUtc desc
            """)
    List<MlShadowPrediction> findPreviousUnresolvedForUpdate(@Param("propertyId") Long propertyId,
                                                              @Param("assignmentId") Long assignmentId,
                                                              @Param("actualAt") Instant actualAt,
                                                              @Param("decision") MlShadowPredictionDecision decision,
                                                              @Param("status") MlShadowReconciliationStatus status,
                                                              Pageable pageable);

    @Query("select count(prediction) from MlShadowPrediction prediction where prediction.assignmentId = :assignmentId")
    long countForAssignment(@Param("assignmentId") Long assignmentId);

    @Query("select count(prediction) from MlShadowPrediction prediction where prediction.assignmentId = :assignmentId and prediction.predictionDecision = :decision")
    long countByDecision(@Param("assignmentId") Long assignmentId,
                         @Param("decision") MlShadowPredictionDecision decision);

    @Query("select count(prediction) from MlShadowPrediction prediction where prediction.assignmentId = :assignmentId and prediction.reconciliationStatus = :status")
    long countByReconciliationStatus(@Param("assignmentId") Long assignmentId,
                                     @Param("status") MlShadowReconciliationStatus status);

    @Query("select prediction from MlShadowPrediction prediction where prediction.assignmentId = :assignmentId and prediction.reconciliationStatus in :statuses")
    List<MlShadowPrediction> findByAssignmentIdAndReconciliationStatusIn(
            @Param("assignmentId") Long assignmentId,
            @Param("statuses") Collection<MlShadowReconciliationStatus> statuses);
}
