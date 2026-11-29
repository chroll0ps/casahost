package com.casahost.backend.schedules.repository;

import com.casahost.backend.schedules.entity.Schedule;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.util.Collection;
import java.util.List;
import java.util.Optional;
import java.time.Instant;

public interface ScheduleRepository extends JpaRepository<Schedule, Long> {

    @Query("""
            select s from Schedule s
            join fetch s.property p
            join fetch s.scene sc
            join fetch s.createdByUser actor
            where s.enabled = true
              and s.deletedAt is null
              and s.nextRunAt is not null
              and s.nextRunAt <= :now
            order by s.nextRunAt asc, s.id asc
            """)
    List<Schedule> findDue(@Param("now") Instant now);

    @Query("""
            select distinct s from Schedule s
            join fetch s.property p
            join fetch s.scene sc
            left join fetch s.days d
            where s.deletedAt is null
              and p.id in :propertyIds
              and (:propertyId is null or p.id = :propertyId)
              and (:enabled is null or s.enabled = :enabled)
            order by s.id desc
            """)
    List<Schedule> findVisible(@Param("propertyIds") Collection<Long> propertyIds,
                               @Param("propertyId") Long propertyId,
                               @Param("enabled") Boolean enabled);

    @Query("""
            select distinct s from Schedule s
            join fetch s.property p
            join fetch s.scene sc
            left join fetch s.days d
            where s.id = :id and s.deletedAt is null
            """)
    Optional<Schedule> findVisibleById(@Param("id") Long id);
}
