package com.casahost.backend.devices.service;

import com.casahost.backend.execution.service.ControllerConfigService;
import com.casahost.backend.execution.service.DeviceExecutionService;
import com.casahost.backend.e2e.E2eLocalMqttPolicy;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.annotation.PostConstruct;
import jakarta.annotation.PreDestroy;
import lombok.extern.slf4j.Slf4j;
import org.eclipse.paho.client.mqttv3.IMqttActionListener;
import org.eclipse.paho.client.mqttv3.IMqttDeliveryToken;
import org.eclipse.paho.client.mqttv3.IMqttToken;
import org.eclipse.paho.client.mqttv3.MqttCallbackExtended;
import org.eclipse.paho.client.mqttv3.MqttAsyncClient;
import org.eclipse.paho.client.mqttv3.MqttConnectOptions;
import org.eclipse.paho.client.mqttv3.MqttException;
import org.eclipse.paho.client.mqttv3.MqttMessage;
import org.eclipse.paho.client.mqttv3.persist.MemoryPersistence;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.context.event.ApplicationReadyEvent;
import org.springframework.context.ApplicationListener;
import org.springframework.core.env.Environment;
import org.springframework.core.task.TaskExecutor;
import org.springframework.stereotype.Service;

import javax.net.ssl.SSLException;
import java.nio.charset.StandardCharsets;
import java.net.ConnectException;
import java.net.SocketTimeoutException;
import java.net.URI;
import java.net.UnknownHostException;
import java.security.cert.CertificateException;
import java.time.Instant;
import java.util.Locale;
import java.util.UUID;
import java.util.concurrent.atomic.AtomicBoolean;

@Slf4j
@Service
public class MqttService implements MqttCallbackExtended, ApplicationListener<ApplicationReadyEvent> {

    private static final String INBOUND_TOPIC_FILTER = "casahost/v1/controllers/#";

    @Value("${casahost.mqtt.broker:tcp://localhost:1883}")
    private String brokerUrl;

    @Value("${casahost.mqtt.client-id:casahost-backend-dev-01}")
    private String clientId;

    @Value("${casahost.mqtt.username:}")
    private String username;

    @Value("${casahost.mqtt.password:}")
    private String password;

    @Value("${casahost.mqtt.instance-id:backend}")
    private String instanceId;

    /** Optional development timing for correlating a command publish with the
     * controller receipt marker.  Disabled by default and never logs payloads
     * or credentials. */
    @Value("${casahost.mqtt.command-trace:false}")
    private boolean commandTraceEnabled;

    /** Production defaults to enabled. E2E defaults to disabled and can only
     * opt into its fixed loopback simulator broker. */
    @Value("${casahost.mqtt.enabled:true}")
    private boolean mqttEnabled;

    @Value("${casahost.e2e.local-mqtt-simulator.enabled:false}")
    private boolean localMqttSimulatorEnabled;

    /**
     * The E2E profile must fail before any MQTT client is constructed.  The
     * datasource safety validator also fails closed, but bean post-construct
     * ordering is not a security boundary: this service can otherwise reach a
     * broker before that validator runs.
     */
    @Value("${spring.profiles.active:}")
    private String activeProfiles;

    private final ObjectProvider<ControllerConfigService> controllerConfigServiceProvider;
    private final ObjectProvider<DeviceExecutionService> deviceExecutionServiceProvider;
    private final TaskExecutor configRepublishExecutor;
    private final TaskExecutor criticalInboundExecutor;
    private final TaskExecutor telemetryInboundExecutor;
    private final TaskExecutor availabilityInboundExecutor;
    private final ObjectMapper objectMapper = new ObjectMapper();
    private volatile Environment springEnvironment;

    private MqttAsyncClient client;
    private volatile boolean clientCreated = false;
    private volatile boolean isConnected = false;
    private volatile boolean ackSubscriptionActive = false;
    private volatile boolean automaticReconnectEnabled = false;
    private volatile boolean applicationReady = false;
    private volatile boolean shuttingDown = false;
    private volatile Instant lastConnectSuccess;
    private volatile Instant lastConnectionLost;
    private volatile Instant lastDeliveryComplete;
    private volatile String lastDeliveryRequestId;
    private volatile Integer lastDeliveryMessageId;
    private final AtomicBoolean initialConfigRepublishScheduled = new AtomicBoolean(false);
    private final AtomicBoolean initialConnectEventLogged = new AtomicBoolean(false);
    private final AtomicBoolean inboundSubscribePending = new AtomicBoolean(false);

    public MqttService(ObjectProvider<ControllerConfigService> controllerConfigServiceProvider,
                       ObjectProvider<DeviceExecutionService> deviceExecutionServiceProvider,
                       @Qualifier("mqttConfigRepublishExecutor") TaskExecutor configRepublishExecutor) {
        this(controllerConfigServiceProvider, deviceExecutionServiceProvider, configRepublishExecutor,
                command -> command.run(), command -> command.run(), command -> command.run());
    }

    /** Spring runtime constructor.  The three-argument constructor remains a
     * synchronous compatibility path for unit tests that call messageArrived
     * directly. */
    @Autowired
    public MqttService(ObjectProvider<ControllerConfigService> controllerConfigServiceProvider,
                       ObjectProvider<DeviceExecutionService> deviceExecutionServiceProvider,
                       @Qualifier("mqttConfigRepublishExecutor") TaskExecutor configRepublishExecutor,
                       @Qualifier("mqttCriticalInboundExecutor") TaskExecutor criticalInboundExecutor,
                       @Qualifier("mqttTelemetryInboundExecutor") TaskExecutor telemetryInboundExecutor,
                       @Qualifier("mqttAvailabilityInboundExecutor") TaskExecutor availabilityInboundExecutor) {
        this.controllerConfigServiceProvider = controllerConfigServiceProvider;
        this.deviceExecutionServiceProvider = deviceExecutionServiceProvider;
        this.configRepublishExecutor = configRepublishExecutor;
        this.criticalInboundExecutor = criticalInboundExecutor;
        this.telemetryInboundExecutor = telemetryInboundExecutor;
        this.availabilityInboundExecutor = availabilityInboundExecutor;
    }

    @PostConstruct
    public void init() {
        if (isE2eProfile() && !E2eLocalMqttPolicy.permits(mqttEnabled, localMqttSimulatorEnabled, brokerUrl)) {
            throw new IllegalStateException("E2E profile must disable production MQTT before startup");
        }
        BrokerEndpoint endpoint = brokerEndpoint(brokerUrl);
        log.info("[MQTT] event=MQTT_RUNTIME_STATUS timestamp={} profiles={} e2eProfile={} enabled={} localMqttSimulatorEnabled={} brokerHost={} brokerPort={} tls={} usernameEnvPresent={} passwordEnvPresent={} automaticReconnectConfigured=true clientCreated={} connected={} ackSubscriptionActive={}",
                Instant.now(), safeProfiles(activeProfiles), isE2eProfile(), mqttEnabled, localMqttSimulatorEnabled, endpoint.host(), endpoint.port(), endpoint.tls(),
                environmentVariablePresent("CASAHOST_MQTT_USERNAME"), environmentVariablePresent("CASAHOST_MQTT_PASSWORD"),
                clientCreated, isConnected(), ackSubscriptionActive);
        if (!mqttEnabled) {
            isConnected = false;
            ackSubscriptionActive = false;
            log.info("[MQTT] event=MQTT_CLIENT_NOT_CONNECTED timestamp={} reason=MQTT_DISABLED_BY_RUNTIME_CONFIGURATION", Instant.now());
            return;
        }
        try {
            shuttingDown = false;
            // A configured base id is useful for operator diagnostics, but it
            // cannot be the broker identity by itself: a second backend JVM
            // (including one whose web server failed to start) would evict the
            // first connection.  Scope every runtime connection to its role
            // and process instance, with a cryptographically-unique suffix.
            clientId = uniqueClientId(clientId, instanceId);
            log.info("[MQTT] event=MQTT_CONNECT_START timestamp={} brokerHost={} brokerPort={} tls={} clientState=NOT_CREATED",
                    Instant.now(), endpoint.host(), endpoint.port(), endpoint.tls());
            client = new MqttAsyncClient(brokerUrl, clientId, new MemoryPersistence());
            clientCreated = true;
            client.setCallback(this);
            log.info("[MQTT] event=MQTT_CLIENT_CREATED timestamp={} brokerHost={} brokerPort={} tls={} clientState=CREATED",
                    Instant.now(), endpoint.host(), endpoint.port(), endpoint.tls());

            MqttConnectOptions options = new MqttConnectOptions();
            options.setCleanSession(true);
            options.setAutomaticReconnect(true);
            automaticReconnectEnabled = true;
            options.setConnectionTimeout(10);
            options.setKeepAliveInterval(30);
            // Telemetry and retained CONFIG use QoS 1.  Keep enough in-flight
            // capacity that a burst of normal telemetry cannot delay a
            // command/ACK/STATE hand-off behind the Paho default window.
            options.setMaxInflight(50);

            if (username != null && !username.trim().isEmpty()) {
                options.setUserName(username);
                options.setPassword(password.toCharArray());
            }

            if (brokerUrl != null && brokerUrl.startsWith("ssl://")) {
                options.setSocketFactory(javax.net.ssl.SSLSocketFactory.getDefault());
            }

            client.connect(options).waitForCompletion();
            isConnected = client.isConnected();
            if (isConnected) {
                recordConnectSuccess(false, "connect-return");
                subscribeInboundTopics();
            }
        } catch (Exception e) {
            isConnected = false;
            ackSubscriptionActive = false;
            inboundSubscribePending.set(false);
            log.warn("[MQTT] event=MQTT_CONNECT_FAILURE timestamp={} brokerHost={} brokerPort={} tls={} exceptionClass={} safeReason={}",
                    Instant.now(), endpoint.host(), endpoint.port(), endpoint.tls(), safeExceptionClass(e), safeFailureReason(e));
        }
    }

    @Autowired(required = false)
    void setSpringEnvironment(Environment springEnvironment) {
        this.springEnvironment = springEnvironment;
    }

    private boolean isE2eProfile() {
        Environment environment = springEnvironment;
        String[] profiles = environment != null && environment.getActiveProfiles().length > 0
                ? environment.getActiveProfiles()
                : (activeProfiles == null ? new String[0] : activeProfiles.split(","));
        return java.util.Arrays.stream(profiles)
                .map(String::trim)
                .anyMatch("e2e"::equalsIgnoreCase);
    }

    private boolean isProductionBroker(String broker) {
        String normalized = broker == null ? "" : broker.toLowerCase(Locale.ROOT);
        return normalized.contains("hivemq") || normalized.contains("mqtt.casahost")
                || normalized.contains("mosquitto") || normalized.contains("production");
    }

    public boolean isConnected() {
        return isConnected && client != null && client.isConnected();
    }

    public boolean isReadyForCommands() {
        return mqttEnabled && clientCreated && isConnected() && ackSubscriptionActive;
    }

    /** Safe internal status for diagnostics/tests; no unauthenticated HTTP endpoint exposes it. */
    public MqttRuntimeStatus getRuntimeStatus() {
        BrokerEndpoint endpoint = brokerEndpoint(brokerUrl);
        return new MqttRuntimeStatus(
                safeProfiles(activeProfiles), isE2eProfile(), mqttEnabled, localMqttSimulatorEnabled,
                clientCreated, isConnected(), endpoint.host(), endpoint.port(),
                endpoint.tls(), automaticReconnectEnabled, ackSubscriptionActive,
                environmentVariablePresent("CASAHOST_MQTT_USERNAME"),
                environmentVariablePresent("CASAHOST_MQTT_PASSWORD"),
                lastConnectSuccess, lastConnectionLost, lastDeliveryComplete, lastDeliveryRequestId,
                lastDeliveryMessageId);
    }

    public record MqttRuntimeStatus(
            String activeProfiles,
            boolean e2eProfile,
            boolean enabled,
            boolean localMqttSimulatorEnabled,
            boolean clientCreated,
            boolean connected,
            String brokerHost,
            int brokerPort,
            boolean tls,
            boolean automaticReconnect,
            boolean ackSubscriptionActive,
            boolean mqttUsernameEnvironmentPresent,
            boolean mqttPasswordEnvironmentPresent,
            Instant lastConnectSuccess,
            Instant lastConnectionLost,
            Instant lastDeliveryComplete,
            String lastDeliveryRequestId,
            Integer lastDeliveryMessageId) {}

    public enum PublishResult {
        MQTT_PUBLISH_ACCEPTED,
        MQTT_CLIENT_NOT_CONNECTED,
        MQTT_ACK_SUBSCRIPTION_INACTIVE,
        MQTT_PUBLISH_EXCEPTION
    }

    private record BrokerEndpoint(String host, int port, boolean tls) {}

    private static final class PublishTrace {
        private final String requestId;
        private final String topic;
        private final long startedNanos;
        private volatile long acceptedNanos;

        private PublishTrace(String requestId, String topic, long startedNanos) {
            this.requestId = requestId;
            this.topic = topic;
            this.startedNanos = startedNanos;
        }
    }

    public void publishDeviceStatus(Long housingId, Long deviceId, String status) {
        String topic = String.format("casahost/%d/devices/%d/status", housingId, deviceId);
        publishMessage(topic, status);
    }

    public boolean publishMessage(String topic, String payload) {
        return publishInternal(topic, payload, 1, false, false) == PublishResult.MQTT_PUBLISH_ACCEPTED;
    }

    /** A device command is not sent until the persistent client and ACK/state subscription are ready. */
    public PublishResult publishCommand(String topic, String payload) {
        return publishInternal(topic, payload, 1, false, true);
    }

    public boolean publishRetainedMessage(String topic, String payload) {
        return publishInternal(topic, payload, 1, true, false) == PublishResult.MQTT_PUBLISH_ACCEPTED;
    }

    private PublishResult publishInternal(String topic, String payload, int qos, boolean retain, boolean requireAckSubscription) {
        // requestId is already part of the command envelope and is safe to
        // include in development transport logs. Extract it for every
        // publication so a command never appears as requestId=null merely
        // because the verbose timing flag is disabled. Detailed timing
        // markers remain gated by commandTraceEnabled.
        String requestId = extractRequestId(payload);
        String safeRequestId = safeLogValue(requestId, 80, "none");
        String safeTopic = safeTopic(topic);
        long publishStarted = System.nanoTime();
        Instant publishStartedAt = Instant.now();
        boolean connected = isConnected();
        boolean traceEnabled = requestId != null || commandTraceEnabled;
        if (traceEnabled) {
            log.info("[MQTT COMMAND TRACE] event=MQTT_PUBLISH_START timestamp={} requestId={} topic={} clientCreated={} connected={} ackSubscriptionActive={} retain={} qos={}",
                    publishStartedAt, safeRequestId, safeTopic, clientCreated, connected, ackSubscriptionActive, retain, qos);
        }
        if (!mqttEnabled || !clientCreated || !connected) {
            log.warn("[MQTT COMMAND TRACE] event=MQTT_CLIENT_NOT_CONNECTED timestamp={} requestId={} topic={} enabled={} clientCreated={} connected={} safeReason={}",
                    Instant.now(), safeRequestId, safeTopic, mqttEnabled, clientCreated, connected,
                    !mqttEnabled ? "MQTT_DISABLED_BY_RUNTIME_CONFIGURATION" : !clientCreated ? "PAHO_CLIENT_NOT_CREATED" : "PAHO_CLIENT_DISCONNECTED");
            return PublishResult.MQTT_CLIENT_NOT_CONNECTED;
        }
        if (requireAckSubscription && !ackSubscriptionActive) {
            log.warn("[MQTT COMMAND TRACE] event=MQTT_ACK_SUBSCRIPTION_INACTIVE timestamp={} requestId={} topic={} connected={}",
                    Instant.now(), safeRequestId, safeTopic, connected);
            return PublishResult.MQTT_ACK_SUBSCRIPTION_INACTIVE;
        }

        try {
            MqttMessage message = new MqttMessage(payload != null ? payload.getBytes(StandardCharsets.UTF_8) : new byte[0]);
            message.setQos(qos);
            message.setRetained(retain);
            PublishTrace trace = traceEnabled ? new PublishTrace(safeRequestId, safeTopic, publishStarted) : null;
            IMqttDeliveryToken token = client.publish(topic, message, trace, null);
            if (trace != null) {
                trace.acceptedNanos = System.nanoTime();
                log.info("[MQTT COMMAND TRACE] event=MQTT_PUBLISH_ACCEPTED timestamp={} requestId={} topic={} messageId={} elapsedMs={}",
                        Instant.now(), trace.requestId, trace.topic, token.getMessageId(), elapsedMillis(publishStarted));
            }
            // Keep the established synchronous hand-off semantics while the async token carries
            // requestId through Paho's actual deliveryComplete callback.
            token.waitForCompletion();
            return PublishResult.MQTT_PUBLISH_ACCEPTED;
        } catch (Exception e) {
            log.warn("[MQTT COMMAND TRACE] event=MQTT_PUBLISH_EXCEPTION timestamp={} requestId={} topic={} exceptionClass={} safeReason={}",
                    Instant.now(), safeRequestId, safeTopic, safeExceptionClass(e), safeFailureReason(e));
            return PublishResult.MQTT_PUBLISH_EXCEPTION;
        }
    }

    private String extractRequestId(String payload) {
        if (payload == null || payload.isBlank()) return null;
        try {
            JsonNode node = objectMapper.readTree(payload).get("requestId");
            return node != null && node.isTextual() ? node.asText() : null;
        } catch (Exception ignored) {
            return null;
        }
    }

    @Override
    public void connectionLost(Throwable cause) {
        isConnected = false;
        ackSubscriptionActive = false;
        inboundSubscribePending.set(false);
        lastConnectionLost = Instant.now();
        if (shuttingDown) return;
        BrokerEndpoint endpoint = brokerEndpoint(brokerUrl);
        log.warn("[MQTT] event=MQTT_CONNECTION_LOST timestamp={} brokerHost={} brokerPort={} tls={} clientCreated={} connected=false exceptionClass={} safeReason={}",
                lastConnectionLost, endpoint.host(), endpoint.port(), endpoint.tls(), clientCreated,
                safeExceptionClass(cause), safeFailureReason(cause));
    }

    @Override
    public void connectComplete(boolean reconnect, String serverURI) {
        if (shuttingDown) return;
        recordConnectSuccess(reconnect, reconnect ? "paho-reconnect-callback" : "paho-connect-callback");
        subscribeInboundTopics();
        if (applicationReady && !reconnect) {
            scheduleInitialConfigRepublish();
        } else if (reconnect) {
            // CONFIG is retained.  Replaying every unchanged configuration on
            // each short reconnect creates unnecessary broker and controller
            // work and can amplify an already unstable connection.  Explicit
            // config changes, provisioning, and controller version mismatch
            // still publish through ControllerConfigService.
            log.info("MQTT reconnect established; unchanged retained CONFIG republish skipped.");
        } else {
            log.info("MQTT CONFIG republish deferred until application startup completes.");
        }
    }

    @Override
    public void onApplicationEvent(ApplicationReadyEvent event) {
        if (shuttingDown) return;
        applicationReady = true;
        if (isConnected()) {
            scheduleInitialConfigRepublish();
        }
    }

    private void scheduleInitialConfigRepublish() {
        if (initialConfigRepublishScheduled.compareAndSet(false, true)) {
            scheduleConfigRepublish("initial-connect");
        }
    }

    private void scheduleConfigRepublish(String reason) {
        try {
            configRepublishExecutor.execute(() -> {
                try {
                    controllerConfigServiceProvider.getObject().republishCurrentConfigurations();
                } catch (Exception e) {
                    log.warn("[MQTT] event=MQTT_CONFIG_REPUBLISH_FAILURE reason={} exceptionClass={} safeReason={}",
                            safeLogValue(reason, 48, "unknown"), safeExceptionClass(e), safeFailureReason(e));
                }
            });
        } catch (RuntimeException e) {
            log.warn("[MQTT] event=MQTT_CONFIG_REPUBLISH_SCHEDULE_FAILURE reason={} exceptionClass={} safeReason={}",
                    safeLogValue(reason, 48, "unknown"), safeExceptionClass(e), safeFailureReason(e));
        }
    }

    private void subscribeInboundTopics() {
        if (client == null || !client.isConnected()) {
            ackSubscriptionActive = false;
            log.warn("[MQTT] event=MQTT_SUBSCRIBE_FAILURE timestamp={} topicFilter={} safeReason=PAHO_CLIENT_DISCONNECTED",
                    Instant.now(), INBOUND_TOPIC_FILTER);
            return;
        }
        if (ackSubscriptionActive || !inboundSubscribePending.compareAndSet(false, true)) return;

        try {
            client.subscribe(INBOUND_TOPIC_FILTER, 1, null, new IMqttActionListener() {
                @Override
                public void onSuccess(IMqttToken token) {
                    inboundSubscribePending.set(false);
                    boolean connected = client != null && client.isConnected();
                    ackSubscriptionActive = connected;
                    if (connected) {
                        log.info("[MQTT] event=MQTT_SUBSCRIBE_SUCCESS timestamp={} topicFilter={} qos=1 connected=true",
                                Instant.now(), INBOUND_TOPIC_FILTER);
                    } else {
                        log.warn("[MQTT] event=MQTT_SUBSCRIBE_FAILURE timestamp={} topicFilter={} safeReason=CONNECTION_LOST_DURING_SUBSCRIBE",
                                Instant.now(), INBOUND_TOPIC_FILTER);
                    }
                }

                @Override
                public void onFailure(IMqttToken token, Throwable exception) {
                    inboundSubscribePending.set(false);
                    ackSubscriptionActive = false;
                    log.warn("[MQTT] event=MQTT_SUBSCRIBE_FAILURE timestamp={} topicFilter={} exceptionClass={} safeReason={}",
                            Instant.now(), INBOUND_TOPIC_FILTER, safeExceptionClass(exception), safeFailureReason(exception));
                }
            });
        } catch (Exception e) {
            inboundSubscribePending.set(false);
            ackSubscriptionActive = false;
            log.warn("[MQTT] event=MQTT_SUBSCRIBE_FAILURE timestamp={} topicFilter={} exceptionClass={} safeReason={}",
                    Instant.now(), INBOUND_TOPIC_FILTER, safeExceptionClass(e), safeFailureReason(e));
        }
    }

    @Override
    public void messageArrived(String topic, MqttMessage message) {
        if (shuttingDown) return;
        String payload = new String(message.getPayload(), StandardCharsets.UTF_8);
        InboundLane lane = classifyInboundTopic(topic);
        if (lane == InboundLane.IGNORED) {
            return;
        }

        // Paho invokes this callback on its network thread.  Queue all
        // database work and SSE-producing work before returning so telemetry
        // cannot starve command/ACK/STATE delivery and a slow database write
        // cannot stall broker traffic.
        TaskExecutor executor = switch (lane) {
            case TELEMETRY -> telemetryInboundExecutor;
            case AVAILABILITY -> availabilityInboundExecutor;
            default -> criticalInboundExecutor;
        };
        try {
            executor.execute(() -> processInboundMessage(topic, payload));
        } catch (RuntimeException rejected) {
            log.warn("MQTT {} inbound queue rejected topic={} errorType={}", lane.name().toLowerCase(),
                    topic, rejected.getClass().getSimpleName());
        }
    }

    private enum InboundLane { CRITICAL, TELEMETRY, AVAILABILITY, IGNORED }

    private InboundLane classifyInboundTopic(String topic) {
        if (topic == null) return InboundLane.IGNORED;
        String[] parts = topic.split("/");
        if (parts.length < 4 || !"casahost".equals(parts[0]) || !"v1".equals(parts[1])
                || !"controllers".equals(parts[2])) {
            return InboundLane.IGNORED;
        }
        if (parts.length == 5 && "commands".equals(parts[4])) return InboundLane.IGNORED;
        if (parts.length == 7 && "devices".equals(parts[4]) && "telemetry".equals(parts[6])) {
            return InboundLane.TELEMETRY;
        }
        if (parts.length == 5 && "availability".equals(parts[4])) {
            return InboundLane.AVAILABILITY;
        }
        if ((parts.length == 6 && "config".equals(parts[4]) && "ack".equals(parts[5]))
                || (parts.length == 5 && "ack".equals(parts[4]))
                || (parts.length == 7 && "devices".equals(parts[4]) && "state".equals(parts[6]))) {
            return InboundLane.CRITICAL;
        }
        return InboundLane.IGNORED;
    }

    private void processInboundMessage(String topic, String payload) {
        log.debug("MQTT Incoming on topic {} ({} bytes)", topic, payload != null ? payload.length() : 0);
        try {
            String[] parts = topic.split("/");
            String controllerKey = parts[3];

            if (parts.length == 6 && "config".equals(parts[4]) && "ack".equals(parts[5])) { // .../config/ack
                JsonNode node = objectMapper.readTree(payload);
                long version = node.has("configurationVersion") ? node.get("configurationVersion").asLong() : 0L;
                String status = node.has("status") ? node.get("status").asText() : "FAILED";
                String err = node.has("errorCode") ? node.get("errorCode").asText() : null;
                controllerConfigServiceProvider.getObject().handleConfigAck(controllerKey, version, status, err);
            } else if (parts.length == 5 && "ack".equals(parts[4])) { // .../ack
                JsonNode node = objectMapper.readTree(payload);
                String reqId = node.has("requestId") ? node.get("requestId").asText() : "";
                String status = node.has("status") ? node.get("status").asText() : "FAILED";
                String err = node.has("errorCode") ? node.get("errorCode").asText() : null;
                deviceExecutionServiceProvider.getObject().handleCommandAck(controllerKey, reqId, status, err);
            } else if (parts.length == 7 && "devices".equals(parts[4]) && "state".equals(parts[6])) { // .../devices/{deviceKey}/state
                String deviceKey = parts[5];
                deviceExecutionServiceProvider.getObject().handleDeviceState(controllerKey, deviceKey, payload);
            } else if (parts.length == 7 && "devices".equals(parts[4]) && "telemetry".equals(parts[6])) { // .../devices/{deviceKey}/telemetry
                String deviceKey = parts[5];
                deviceExecutionServiceProvider.getObject().handleDeviceTelemetry(controllerKey, deviceKey, payload);
            } else if (parts.length == 5 && "availability".equals(parts[4])) { // .../availability
                JsonNode node = objectMapper.readTree(payload);
                String status = node.has("status") ? node.get("status").asText() : "OFFLINE";
                deviceExecutionServiceProvider.getObject().handleControllerAvailability(controllerKey, status);
            }
        } catch (Exception e) {
            log.warn("[MQTT] event=MQTT_INBOUND_PROCESSING_FAILURE topic={} exceptionClass={} safeReason={}",
                    safeTopic(topic), safeExceptionClass(e), safeFailureReason(e));
        }
    }

    @Override
    public void deliveryComplete(IMqttDeliveryToken token) {
        Instant completedAt = Instant.now();
        Object userContext = token == null ? null : token.getUserContext();
        PublishTrace trace = userContext instanceof PublishTrace value ? value : null;
        Integer messageId = token == null ? null : token.getMessageId();
        if (trace != null) {
            lastDeliveryComplete = completedAt;
            lastDeliveryRequestId = trace.requestId;
            lastDeliveryMessageId = messageId;
            long completedNanos = System.nanoTime();
            long afterAccepted = trace.acceptedNanos > 0
                    ? elapsedDurationMillis(completedNanos - trace.acceptedNanos)
                    : -1L;
            log.info("[MQTT COMMAND TRACE] event=MQTT_DELIVERY_COMPLETE timestamp={} requestId={} topic={} messageId={} p0ToP2Ms={} p1ToP2Ms={}",
                    completedAt, trace.requestId, trace.topic, messageId,
                    elapsedDurationMillis(completedNanos - trace.startedNanos), afterAccepted);
        } else if (commandTraceEnabled) {
            log.info("[MQTT COMMAND TRACE] event=MQTT_DELIVERY_COMPLETE timestamp={} requestId=none topic=unavailable messageId={}",
                    completedAt, messageId);
        }
    }

    @PreDestroy
    public void cleanup() {
        shuttingDown = true;
        applicationReady = false;
        isConnected = false;
        ackSubscriptionActive = false;
        inboundSubscribePending.set(false);
        if (client != null) {
            try {
                // Always stop Paho's automatic reconnect, even when the
                // Spring context is already partially torn down.  The former
                // isConnected guard left failed-startup clients reconnecting
                // forever with dead executor/JPA dependencies.
                if (client.isConnected()) {
                    client.disconnectForcibly(1_000, 1_000, false);
                } else {
                    client.disconnectForcibly();
                }
            } catch (Exception e) {
                log.error("[MQTT] event=MQTT_DISCONNECT_FAILURE exceptionClass={} safeReason={}",
                        safeExceptionClass(e), safeFailureReason(e));
            } finally {
                try { client.close(); } catch (Exception e) {
                    log.debug("[MQTT] event=MQTT_CLIENT_CLOSE_FAILURE exceptionClass={} safeReason={}",
                            safeExceptionClass(e), safeFailureReason(e));
                }
                client = null;
            }
        }
    }

    /**
     * Builds a broker-safe, per-process client id from the configured role.
     * Kept package-visible for focused tests without exposing credentials or
     * broker state.
     */
    public static String uniqueClientId(String configuredId, String configuredInstance) {
        String base = sanitizeClientId(configuredId, "casahost-backend");
        String instance = sanitizeClientId(configuredInstance, "backend");
        String suffix = UUID.randomUUID().toString().replace("-", "").toLowerCase(Locale.ROOT).substring(0, 16);
        String prefix = base + "-" + instance + "-";
        // MQTT brokers commonly cap client IDs at 128 characters. Preserve
        // the random suffix when an operator supplies an unusually long
        // deployment label; truncating the tail would silently reintroduce
        // collisions between processes sharing that label.
        if (prefix.length() > 128 - suffix.length()) {
            prefix = prefix.substring(0, Math.max(1, 128 - suffix.length()));
        }
        return prefix + suffix;
    }

    private void recordConnectSuccess(boolean reconnect, String source) {
        boolean connected = client != null && client.isConnected();
        isConnected = connected;
        if (!connected) return;

        Instant connectedAt = Instant.now();
        lastConnectSuccess = connectedAt;
        if (reconnect || initialConnectEventLogged.compareAndSet(false, true)) {
            BrokerEndpoint endpoint = brokerEndpoint(brokerUrl);
            log.info("[MQTT] event={} timestamp={} brokerHost={} brokerPort={} tls={} clientCreated=true connected=true automaticReconnect={} source={}",
                    reconnect ? "MQTT_RECONNECT_SUCCESS" : "MQTT_CONNECT_SUCCESS", connectedAt,
                    endpoint.host(), endpoint.port(), endpoint.tls(), automaticReconnectEnabled,
                    safeLogValue(source, 48, "unknown"));
        }
    }

    private String safeProfiles(String configuredProfiles) {
        Environment environment = springEnvironment;
        if (environment != null) {
            String[] profiles = environment.getActiveProfiles();
            if (profiles != null && profiles.length > 0) {
                return java.util.Arrays.stream(profiles)
                        .map(profile -> safeLogValue(profile, 32, "unknown"))
                        .collect(java.util.stream.Collectors.joining(","));
            }
        }
        String normalized = safeLogValue(configuredProfiles, 96, "default");
        return normalized.isBlank() ? "default" : normalized;
    }

    private static BrokerEndpoint brokerEndpoint(String broker) {
        if (broker == null || broker.isBlank()) return new BrokerEndpoint("unavailable", -1, false);
        try {
            URI uri = URI.create(broker.trim());
            String scheme = uri.getScheme() == null ? "" : uri.getScheme().toLowerCase(Locale.ROOT);
            String rawHost = uri.getHost();
            String host = rawHost == null ? "unavailable" : rawHost.replaceAll("[^A-Za-z0-9.:%_-]", "");
            int port = uri.getPort();
            if (port < 0) {
                port = switch (scheme) {
                    case "ssl", "mqtts" -> 8883;
                    case "tcp", "mqtt" -> 1883;
                    case "ws" -> 80;
                    case "wss" -> 443;
                    default -> -1;
                };
            }
            return new BrokerEndpoint(host.isBlank() ? "unavailable" : host, port,
                    "ssl".equals(scheme) || "mqtts".equals(scheme) || "wss".equals(scheme));
        } catch (IllegalArgumentException ignored) {
            return new BrokerEndpoint("unavailable", -1, false);
        }
    }

    private static boolean environmentVariablePresent(String name) {
        try {
            String value = System.getenv(name);
            return value != null && !value.isBlank();
        } catch (SecurityException ignored) {
            return false;
        }
    }

    private static String safeTopic(String topic) {
        return safeLogValue(topic, 160, "unavailable").replaceAll("[^A-Za-z0-9_./#-]", "_");
    }

    private static String safeLogValue(String value, int maxLength, String fallback) {
        if (value == null) return fallback;
        String sanitized = value.replaceAll("[\\r\\n\\t\\p{Cntrl}]", "_").trim();
        if (sanitized.isEmpty()) return fallback;
        if (sanitized.length() > maxLength) sanitized = sanitized.substring(0, maxLength);
        return sanitized;
    }

    private static long elapsedMillis(long startedNanos) {
        return elapsedDurationMillis(System.nanoTime() - startedNanos);
    }

    private static long elapsedDurationMillis(long durationNanos) {
        return Math.max(0L, durationNanos / 1_000_000L);
    }

    private static String safeExceptionClass(Throwable failure) {
        return failure == null ? "unknown" : failure.getClass().getSimpleName();
    }

    private static String safeFailureReason(Throwable failure) {
        Throwable current = failure;
        for (int depth = 0; current != null && depth < 8; depth++, current = current.getCause()) {
            if (current instanceof UnknownHostException) return "DNS_LOOKUP_FAILED";
            if (current instanceof SSLException || current instanceof CertificateException) return "TLS_HANDSHAKE_FAILED";
            if (current instanceof SocketTimeoutException) return "CONNECTION_TIMEOUT";
            if (current instanceof ConnectException) return "CONNECTION_REFUSED_OR_UNREACHABLE";
            if (current instanceof MqttException mqttException) {
                int reasonCode = mqttException.getReasonCode();
                if (reasonCode == MqttException.REASON_CODE_CLIENT_EXCEPTION) return "PAHO_CLIENT_EXCEPTION";
                if (reasonCode == MqttException.REASON_CODE_FAILED_AUTHENTICATION
                        || reasonCode == MqttException.REASON_CODE_NOT_AUTHORIZED) return "BROKER_AUTHENTICATION_OR_AUTHORIZATION_FAILED";
                if (reasonCode == MqttException.REASON_CODE_INVALID_CLIENT_ID) return "BROKER_REJECTED_CLIENT_ID";
                if (reasonCode == MqttException.REASON_CODE_BROKER_UNAVAILABLE
                        || reasonCode == MqttException.REASON_CODE_SERVER_CONNECT_ERROR) return "BROKER_UNAVAILABLE";
                if (reasonCode == MqttException.REASON_CODE_CLIENT_NOT_CONNECTED
                        || reasonCode == MqttException.REASON_CODE_CONNECTION_LOST) return "PAHO_CLIENT_DISCONNECTED";
                if (reasonCode == MqttException.REASON_CODE_SSL_CONFIG_ERROR
                        || reasonCode == MqttException.REASON_CODE_SOCKET_FACTORY_MISMATCH) return "TLS_CONFIGURATION_FAILURE";
                if (reasonCode == MqttException.REASON_CODE_CLIENT_TIMEOUT
                        || reasonCode == MqttException.REASON_CODE_WRITE_TIMEOUT) return "PAHO_TIMEOUT";
                if (reasonCode == MqttException.REASON_CODE_SUBSCRIBE_FAILED) return "SUBSCRIBE_FAILED";
                return "PAHO_REASON_CODE_" + reasonCode;
            }
        }
        return failure == null ? "UNKNOWN" : "UNCLASSIFIED_EXCEPTION";
    }

    private static String sanitizeClientId(String value, String fallback) {
        String normalized = value == null ? "" : value.trim().replaceAll("[^A-Za-z0-9._-]", "-");
        return normalized.isBlank() ? fallback : normalized;
    }
}
