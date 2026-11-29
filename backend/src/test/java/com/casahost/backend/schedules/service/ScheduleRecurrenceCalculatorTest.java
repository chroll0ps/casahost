package com.casahost.backend.schedules.service;

import com.casahost.backend.schedules.entity.ScheduleRecurrenceType;
import org.junit.jupiter.api.Test;

import java.time.DayOfWeek;
import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalTime;
import java.time.ZoneId;
import java.util.EnumSet;
import java.util.List;
import java.util.Set;

import static org.junit.jupiter.api.Assertions.*;

class ScheduleRecurrenceCalculatorTest {

    private final ScheduleRecurrenceCalculator calculator = new ScheduleRecurrenceCalculator();

    @Test
    void calculatesOnceDailyWeekdaysWeekendsAndCustomDays() {
        ZoneId zone = ZoneId.of("UTC");
        Instant reference = Instant.parse("2026-09-01T06:00:00Z"); // Tuesday

        assertEquals(Instant.parse("2026-09-01T07:00:00Z"), calculator.nextOccurrence(
                ScheduleRecurrenceType.ONCE, LocalTime.of(7, 0), LocalDate.of(2026, 9, 1), null,
                Set.of(), zone, reference));
        assertEquals(Instant.parse("2026-09-01T07:00:00Z"), calculator.nextOccurrence(
                ScheduleRecurrenceType.DAILY, LocalTime.of(7, 0), LocalDate.of(2026, 8, 1), null,
                Set.of(), zone, reference));
        assertEquals(Instant.parse("2026-09-01T07:00:00Z"), calculator.nextOccurrence(
                ScheduleRecurrenceType.WEEKDAYS, LocalTime.of(7, 0), LocalDate.of(2026, 8, 1), null,
                Set.of(), zone, reference));
        assertEquals(Instant.parse("2026-09-05T07:00:00Z"), calculator.nextOccurrence(
                ScheduleRecurrenceType.WEEKENDS, LocalTime.of(7, 0), LocalDate.of(2026, 8, 1), null,
                Set.of(), zone, reference));
        assertEquals(Instant.parse("2026-09-03T07:00:00Z"), calculator.nextOccurrence(
                ScheduleRecurrenceType.CUSTOM_DAYS, LocalTime.of(7, 0), LocalDate.of(2026, 8, 1), null,
                EnumSet.of(DayOfWeek.THURSDAY), zone, reference));
    }

    @Test
    void honorsInclusiveStartAndEndBoundariesAndExhaustion() {
        ZoneId zone = ZoneId.of("UTC");
        Instant beforeStart = Instant.parse("2026-09-01T06:00:00Z");
        Instant atStart = Instant.parse("2026-09-01T07:00:00Z");

        assertEquals(Instant.parse("2026-09-01T07:00:00Z"), calculator.nextOccurrence(
                ScheduleRecurrenceType.DAILY, LocalTime.of(7, 0), LocalDate.of(2026, 9, 1),
                LocalDate.of(2026, 9, 1), Set.of(), zone, beforeStart));
        assertNull(calculator.nextOccurrence(ScheduleRecurrenceType.DAILY, LocalTime.of(7, 0),
                LocalDate.of(2026, 9, 1), LocalDate.of(2026, 9, 1), Set.of(), zone, atStart));
        assertEquals(List.of(Instant.parse("2026-09-01T07:00:00Z"), Instant.parse("2026-09-02T07:00:00Z")), calculator.nextOccurrences(
                ScheduleRecurrenceType.DAILY, LocalTime.of(7, 0), LocalDate.of(2026, 9, 1),
                LocalDate.of(2026, 9, 2), Set.of(), zone, beforeStart, 5));
    }

    @Test
    void resolvesDstGapForwardAndOverlapToEarlierOffset() {
        ZoneId paris = ZoneId.of("Europe/Paris");
        Instant gapReference = Instant.parse("2026-03-28T12:00:00Z");
        Instant gap = calculator.nextOccurrence(ScheduleRecurrenceType.ONCE, LocalTime.of(2, 30),
                LocalDate.of(2026, 3, 29), null, Set.of(), paris, gapReference);
        assertEquals(Instant.parse("2026-03-29T01:30:00Z"), gap); // 03:30 CEST

        Instant overlapReference = Instant.parse("2026-10-24T12:00:00Z");
        Instant overlap = calculator.nextOccurrence(ScheduleRecurrenceType.ONCE, LocalTime.of(2, 30),
                LocalDate.of(2026, 10, 25), null, Set.of(), paris, overlapReference);
        assertEquals(Instant.parse("2026-10-25T00:30:00Z"), overlap); // earlier +02:00 offset
    }

    @Test
    void supportsCasablancaAndRejectsInvalidConfigurations() {
        Instant reference = Instant.parse("2026-09-01T00:00:00Z");
        assertNotNull(calculator.nextOccurrence(ScheduleRecurrenceType.DAILY, LocalTime.NOON,
                LocalDate.of(2026, 9, 1), null, Set.of(), ZoneId.of("Africa/Casablanca"), reference));
        assertThrows(IllegalArgumentException.class, () -> calculator.validate(
                ScheduleRecurrenceType.CUSTOM_DAYS, LocalTime.NOON, LocalDate.of(2026, 9, 1), null,
                Set.of(), ZoneId.of("UTC"), reference));
        assertThrows(IllegalArgumentException.class, () -> calculator.validate(
                ScheduleRecurrenceType.DAILY, LocalTime.NOON, LocalDate.of(2026, 9, 2), LocalDate.of(2026, 9, 1),
                Set.of(), ZoneId.of("UTC"), reference));
        assertThrows(IllegalArgumentException.class, () -> calculator.validate(
                ScheduleRecurrenceType.DAILY, LocalTime.NOON, LocalDate.of(2026, 9, 1), null,
                Set.of(DayOfWeek.MONDAY), ZoneId.of("UTC"), reference));
    }
}
