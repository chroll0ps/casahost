package com.casahost.backend.guestaccess.repository;

import com.casahost.backend.guestaccess.entity.AccessPoint;
import jakarta.persistence.LockModeType;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.stereotype.Repository;

import java.util.Collection;
import java.util.List;
import java.util.Optional;

@Repository
public interface AccessPointRepository extends JpaRepository<AccessPoint, Long> {
    List<AccessPoint> findByPropertyIdOrderByDisplayNameAsc(Long propertyId, Pageable pageable);
    List<AccessPoint> findByPropertyIdAndActiveOrderByDisplayNameAsc(Long propertyId, boolean active, Pageable pageable);
    Optional<AccessPoint> findByIdAndPropertyId(Long id, Long propertyId);
    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("select point from AccessPoint point where point.id = :id and point.propertyId = :propertyId")
    Optional<AccessPoint> findByIdAndPropertyIdForUpdate(@Param("id") Long id, @Param("propertyId") Long propertyId);
    List<AccessPoint> findByIdInAndPropertyId(Collection<Long> ids, Long propertyId);
    boolean existsByDeviceId(Long deviceId);
    boolean existsByDeviceIdAndIdNot(Long deviceId, Long id);
}
