package com.casahost.backend.events.repository;

import com.casahost.backend.events.entity.Event;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.stereotype.Repository;
import java.util.List;

@Repository
public interface EventRepository extends JpaRepository<Event, Long> {
    List<Event> findByHousingId(Long housingId);
    List<Event> findTop10ByHousingIdOrderByCreatedAtDesc(Long housingId);
}
