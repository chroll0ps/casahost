package com.casahost.backend.schedules.service;

import com.casahost.backend.schedules.entity.ScheduleRecurrenceType;
import org.springframework.stereotype.Component;

import java.time.*;
import java.util.ArrayList;
import java.util.EnumSet;
import java.util.List;
import java.util.Set;

/** Pure recurrence math. It does not persist or execute anything. */
@Component
public class ScheduleRecurrenceCalculator {

    private static final Set<DayOfWeek> WEEKDAYS = EnumSet.range(DayOfWeek.MONDAY, DayOfWeek.FRIDAY);
    private static final Set<DayOfWeek> WEEKENDS = EnumSet.of(DayOfWeek.SATURDAY, DayOfWeek.SUNDAY);

    public Instant nextOccurrence(ScheduleRecurrenceType type,
                                  LocalTime localTime,
                                  LocalDate startDate,
                                  LocalDate endDate,
                                  Set<DayOfWeek> customDays,
                                  ZoneId zone,
                                  Instant reference) {
        validate(type, localTime, startDate, endDate, customDays, zone, reference);
        if (type == ScheduleRecurrenceType.ONCE) {
            ZonedDateTime occurrence = resolve(startDate.atTime(localTime), zone);
            return occurrence.toInstant().isAfter(reference) ? occurrence.toInstant() : null;
        }

        LocalDate referenceDate = reference.atZone(zone).toLocalDate();
        LocalDate candidateDate = startDate.isAfter(referenceDate) ? startDate : referenceDate;
        for (int i = 0; i < 370; i++) {
            if (endDate != null && candidateDate.isAfter(endDate)) return null;
            if (matches(type, customDays, candidateDate.getDayOfWeek())) {
                ZonedDateTime candidate = resolve(candidateDate.atTime(localTime), zone);
                if (candidate.toInstant().isAfter(reference)
                        && (endDate == null || !candidate.toLocalDate().isAfter(endDate))) {
                    return candidate.toInstant();
                }
            }
            candidateDate = candidateDate.plusDays(1);
        }
        return null;
    }

    public List<Instant> nextOccurrences(ScheduleRecurrenceType type,
                                         LocalTime localTime,
                                         LocalDate startDate,
                                         LocalDate endDate,
                                         Set<DayOfWeek> customDays,
                                         ZoneId zone,
                                         Instant reference,
                                         int count) {
        if (count < 0) throw new IllegalArgumentException("Occurrence count cannot be negative");
        List<Instant> occurrences = new ArrayList<>();
        Instant cursor = reference;
        for (int i = 0; i < count; i++) {
            Instant next = nextOccurrence(type, localTime, startDate, endDate, customDays, zone, cursor);
            if (next == null) break;
            occurrences.add(next);
            cursor = next;
        }
        return occurrences;
    }

    public void validate(ScheduleRecurrenceType type,
                         LocalTime localTime,
                         LocalDate startDate,
                         LocalDate endDate,
                         Set<DayOfWeek> customDays,
                         ZoneId zone,
                         Instant reference) {
        if (type == null) throw new IllegalArgumentException("Recurrence type is required");
        if (localTime == null) throw new IllegalArgumentException("Local time is required");
        if (startDate == null) throw new IllegalArgumentException("Start date is required");
        if (endDate != null && endDate.isBefore(startDate)) {
            throw new IllegalArgumentException("End date cannot be before start date");
        }
        if (zone == null) throw new IllegalArgumentException("Timezone is invalid");
        Set<DayOfWeek> days = customDays == null ? Set.of() : customDays;
        if (type == ScheduleRecurrenceType.CUSTOM_DAYS && days.isEmpty()) {
            throw new IllegalArgumentException("Custom days must contain at least one day");
        }
        if (type != ScheduleRecurrenceType.CUSTOM_DAYS && !days.isEmpty()) {
            throw new IllegalArgumentException("Custom days are only valid for CUSTOM_DAYS recurrence");
        }
    }

    private boolean matches(ScheduleRecurrenceType type, Set<DayOfWeek> customDays, DayOfWeek day) {
        return switch (type) {
            case DAILY -> true;
            case WEEKDAYS -> WEEKDAYS.contains(day);
            case WEEKENDS -> WEEKENDS.contains(day);
            case CUSTOM_DAYS -> customDays.contains(day);
            case ONCE -> false;
        };
    }

    /** atZone resolves gaps forward and chooses the earlier offset on overlaps. */
    private ZonedDateTime resolve(LocalDateTime localDateTime, ZoneId zone) {
        return localDateTime.atZone(zone);
    }
}
