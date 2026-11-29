package com.casahost.backend.events.service;

import com.casahost.backend.common.exception.CustomException;
import com.casahost.backend.events.entity.Event;
import com.casahost.backend.events.repository.EventRepository;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.List;

@Service
@RequiredArgsConstructor
public class EventService {

    private final EventRepository eventRepository;

    @Transactional(readOnly = true)
    public List<Event> getAllEvents() {
        return eventRepository.findAll();
    }

    @Transactional(readOnly = true)
    public List<Event> getEventsByHousingId(Long housingId) {
        return eventRepository.findByHousingId(housingId);
    }

    @Transactional(readOnly = true)
    public List<Event> getRecentEventsByHousingId(Long housingId) {
        return eventRepository.findTop10ByHousingIdOrderByCreatedAtDesc(housingId);
    }

    @Transactional
    public Event createEvent(Event event) {
        return eventRepository.save(event);
    }
}
