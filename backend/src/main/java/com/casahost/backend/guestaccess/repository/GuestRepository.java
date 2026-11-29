package com.casahost.backend.guestaccess.repository;

import com.casahost.backend.guestaccess.entity.Guest;
import com.casahost.backend.guestaccess.entity.GuestStatus;
import jakarta.persistence.LockModeType;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.stereotype.Repository;

import java.util.List;
import java.util.Optional;
import java.util.Collection;

@Repository
public interface GuestRepository extends JpaRepository<Guest, Long> {
    List<Guest> findByPropertyIdOrderByCreatedAtDesc(Long propertyId, Pageable pageable);
    List<Guest> findByPropertyIdAndStatusOrderByCreatedAtDesc(Long propertyId, GuestStatus status, Pageable pageable);
    Optional<Guest> findByIdAndPropertyId(Long id, Long propertyId);
    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("select g from Guest g where g.id = :id and g.propertyId = :propertyId")
    Optional<Guest> findByIdAndPropertyIdForUpdate(@Param("id") Long id, @Param("propertyId") Long propertyId);
    List<Guest> findByIdInAndPropertyId(Collection<Long> ids, Long propertyId);
    boolean existsByIdAndPropertyId(Long id, Long propertyId);
}
