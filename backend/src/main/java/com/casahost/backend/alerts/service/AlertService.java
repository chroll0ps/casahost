package com.casahost.backend.alerts.service;

import com.casahost.backend.alerts.entity.Alert;
import com.casahost.backend.alerts.repository.AlertRepository;
import com.casahost.backend.common.exception.CustomException;
import com.casahost.backend.events.entity.Event;
import com.casahost.backend.events.repository.EventRepository;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.LocalDateTime;
import java.util.List;

@Service
@RequiredArgsConstructor
public class AlertService {

    private final AlertRepository alertRepository;
    private final EventRepository eventRepository;

    @Transactional(readOnly = true)
    public List<Alert> getAllAlerts() {
        return alertRepository.findAll();
    }

    @Transactional(readOnly = true)
    public List<Alert> getAlertsByHousingId(Long housingId) {
        return alertRepository.findByHousingId(housingId);
    }

    @Transactional(readOnly = true)
    public List<Alert> getActiveAlertsByHousingId(Long housingId) {
        return alertRepository.findByHousingIdAndStatus(housingId, "ACTIVE");
    }

    @Transactional
    public Alert createAlert(Alert alert) {
        alert.setStatus("ACTIVE");
        Alert saved = alertRepository.save(alert);

        // Also trigger an event log for the warning
        eventRepository.save(Event.builder()
                .type("ALERT_TRIGGERED")
                .source("SYSTEM")
                .description(String.format("ALERT TRIGGERED [%s]: %s", saved.getLevel(), saved.getMessage()))
                .severity("ERROR")
                .housingId(saved.getHousingId())
                .deviceId(saved.getDeviceId())
                .build());

        return saved;
    }

    @Transactional
    public Alert resolveAlert(Long id) {
        Alert alert = alertRepository.findById(id)
                .orElseThrow(() -> new CustomException("Alert not found", HttpStatus.NOT_FOUND, "ALERT_NOT_FOUND"));

        alert.setStatus("RESOLVED");
        alert.setResolvedAt(LocalDateTime.now());
        Alert saved = alertRepository.save(alert);

        // Also trigger an event log for resolution
        eventRepository.save(Event.builder()
                .type("STATUS_CHANGE")
                .source("SYSTEM")
                .description(String.format("Alert Resolved: %s", saved.getMessage()))
                .severity("INFO")
                .housingId(saved.getHousingId())
                .deviceId(saved.getDeviceId())
                .build());

        return saved;
    }
}
