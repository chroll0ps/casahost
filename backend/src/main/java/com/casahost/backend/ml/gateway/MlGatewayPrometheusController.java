package com.casahost.backend.ml.gateway;

import lombok.RequiredArgsConstructor;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/** Protected, low-cardinality Prometheus exposition for the Spring ML gateway. */
@RestController
@RequestMapping("/api/internal/ml/metrics")
@PreAuthorize("hasAnyRole('SUPER_ADMIN','ADMIN','OPERATIONS_ADMIN','TECHNICAL_ADMIN','METRICS_SERVICE')")
@RequiredArgsConstructor
public class MlGatewayPrometheusController {
    private static final MediaType PROMETHEUS = MediaType.parseMediaType("text/plain; version=0.0.4");
    private final MlGatewayMetrics metrics;

    @GetMapping(produces = "text/plain; version=0.0.4")
    public ResponseEntity<String> metrics() {
        long requests = metrics.getRequests().get();
        long errors = metrics.getErrors().get();
        long normal = metrics.getNormalStates().get();
        long latency = metrics.getLatencyNanos().get();
        String payload = "# HELP casahost_ml_gateway_requests_total Spring ML gateway requests\n"
                + "# TYPE casahost_ml_gateway_requests_total counter\n"
                + "casahost_ml_gateway_requests_total " + requests + "\n"
                + "# HELP casahost_ml_gateway_errors_total Spring ML gateway errors\n"
                + "# TYPE casahost_ml_gateway_errors_total counter\n"
                + "casahost_ml_gateway_errors_total " + errors + "\n"
                + "# HELP casahost_ml_gateway_timeouts_total Spring ML gateway timeouts\n"
                + "# TYPE casahost_ml_gateway_timeouts_total counter\n"
                + "casahost_ml_gateway_timeouts_total " + metrics.timeouts() + "\n"
                + "# HELP casahost_ml_gateway_circuit_open_total Spring ML gateway circuit-open calls\n"
                + "# TYPE casahost_ml_gateway_circuit_open_total counter\n"
                + "casahost_ml_gateway_circuit_open_total " + metrics.circuitOpenCount() + "\n"
                + "# HELP casahost_ml_gateway_retries_total Spring ML gateway retries\n"
                + "# TYPE casahost_ml_gateway_retries_total counter\n"
                + "casahost_ml_gateway_retries_total " + metrics.retries() + "\n"
                + "# TYPE casahost_ml_gateway_outcomes_total counter\n"
                + "casahost_ml_gateway_outcomes_total{outcome=\"SUCCESS\"} " + metrics.outcomeCount(MlGatewayMetrics.Outcome.SUCCESS) + "\n"
                + "casahost_ml_gateway_outcomes_total{outcome=\"ABSTAIN\"} " + metrics.outcomeCount(MlGatewayMetrics.Outcome.ABSTAIN) + "\n"
                + "casahost_ml_gateway_outcomes_total{outcome=\"DATA_NOT_READY\"} " + metrics.outcomeCount(MlGatewayMetrics.Outcome.DATA_NOT_READY) + "\n"
                + "casahost_ml_gateway_outcomes_total{outcome=\"TIMEOUT\"} " + metrics.outcomeCount(MlGatewayMetrics.Outcome.TIMEOUT) + "\n"
                + "casahost_ml_gateway_outcomes_total{outcome=\"5XX\"} " + metrics.outcomeCount(MlGatewayMetrics.Outcome.FIVE_XX) + "\n"
                + "casahost_ml_gateway_outcomes_total{outcome=\"CIRCUIT_OPEN\"} " + metrics.outcomeCount(MlGatewayMetrics.Outcome.CIRCUIT_OPEN) + "\n"
                + "# HELP casahost_ml_gateway_latency_seconds_sum Spring ML gateway latency sum\n"
                + "# TYPE casahost_ml_gateway_latency_seconds summary\n"
                + "casahost_ml_gateway_latency_seconds_sum " + (latency / 1_000_000_000.0) + "\n"
                + "casahost_ml_gateway_latency_seconds_count " + (normal + errors) + "\n";
        return ResponseEntity.ok().contentType(PROMETHEUS).body(payload);
    }
}
