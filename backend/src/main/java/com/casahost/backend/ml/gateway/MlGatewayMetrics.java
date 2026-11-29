package com.casahost.backend.ml.gateway;

import lombok.Getter;
import org.springframework.stereotype.Component;

import java.util.concurrent.atomic.AtomicLong;
import java.util.EnumMap;
import java.util.Map;

@Component
@Getter
public class MlGatewayMetrics {
    public enum Outcome { SUCCESS, ABSTAIN, DATA_NOT_READY, TIMEOUT, FIVE_XX, CIRCUIT_OPEN }

    private final AtomicLong requests = new AtomicLong();
    private final AtomicLong errors = new AtomicLong();
    private final AtomicLong normalStates = new AtomicLong();
    private final AtomicLong latencyNanos = new AtomicLong();
    private final AtomicLong timeouts = new AtomicLong();
    private final AtomicLong circuitOpen = new AtomicLong();
    private final AtomicLong retries = new AtomicLong();
    private final Map<Outcome, AtomicLong> outcomes = new EnumMap<>(Outcome.class);

    public MlGatewayMetrics() {
        for (Outcome outcome : Outcome.values()) outcomes.put(outcome, new AtomicLong());
    }

    public void timeout() { timeouts.incrementAndGet(); }
    public void circuitOpen() { circuitOpen.incrementAndGet(); }
    public void retry() { retries.incrementAndGet(); }
    public void outcome(Outcome outcome) { if (outcome != null) outcomes.get(outcome).incrementAndGet(); }

    public long timeouts() { return timeouts.get(); }
    public long circuitOpenCount() { return circuitOpen.get(); }
    public long retries() { return retries.get(); }
    public long outcomeCount(Outcome outcome) { return outcomes.get(outcome).get(); }
}
