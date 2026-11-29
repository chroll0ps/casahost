package com.casahost.backend;

import com.casahost.backend.devices.service.MqttService;
import com.casahost.backend.execution.service.ControllerConfigService;
import com.casahost.backend.execution.service.DeviceExecutionService;
import org.eclipse.paho.client.mqttv3.IMqttActionListener;
import org.eclipse.paho.client.mqttv3.IMqttDeliveryToken;
import org.eclipse.paho.client.mqttv3.IMqttToken;
import org.eclipse.paho.client.mqttv3.MqttAsyncClient;
import org.eclipse.paho.client.mqttv3.MqttException;
import org.eclipse.paho.client.mqttv3.MqttMessage;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.boot.context.event.ApplicationReadyEvent;
import org.springframework.core.task.TaskExecutor;
import org.mockito.ArgumentCaptor;

import java.lang.reflect.Field;
import java.util.ArrayList;
import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.ArgumentMatchers.isNull;
import static org.mockito.Mockito.clearInvocations;
import static org.mockito.Mockito.doAnswer;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class MqttServiceTest {

    @Test
    void subscribesAfterConnectAndReconnectAndTracksSubscriptionReadiness() throws Exception {
        MqttService service = service();
        MqttAsyncClient client = connectedClient();
        setClient(service, client);
        List<IMqttActionListener> subscriptionCallbacks = new ArrayList<>();
        when(client.subscribe(eq("casahost/v1/controllers/#"), eq(1), isNull(), any(IMqttActionListener.class)))
                .thenAnswer(invocation -> {
                    subscriptionCallbacks.add(invocation.getArgument(3));
                    return mock(IMqttToken.class);
                });

        service.connectComplete(false, "ssl://broker");
        assertFalse(service.getRuntimeStatus().ackSubscriptionActive());
        subscriptionCallbacks.get(0).onSuccess(mock(IMqttToken.class));
        assertTrue(service.getRuntimeStatus().ackSubscriptionActive());

        service.connectionLost(new MqttException(MqttException.REASON_CODE_CONNECTION_LOST));
        assertFalse(service.getRuntimeStatus().ackSubscriptionActive());
        service.connectComplete(true, "ssl://broker");
        subscriptionCallbacks.get(1).onSuccess(mock(IMqttToken.class));

        assertTrue(service.getRuntimeStatus().connected());
        assertTrue(service.getRuntimeStatus().ackSubscriptionActive());
        assertNotNull(service.getRuntimeStatus().lastConnectionLost());
        verify(client, times(2)).subscribe(eq("casahost/v1/controllers/#"), eq(1), isNull(), any(IMqttActionListener.class));
    }

    @Test
    void subscriptionFailureKeepsCommandReadinessFalse() throws Exception {
        MqttService service = service();
        MqttAsyncClient client = connectedClient();
        setClient(service, client);
        List<IMqttActionListener> callbacks = new ArrayList<>();
        when(client.subscribe(eq("casahost/v1/controllers/#"), eq(1), isNull(), any(IMqttActionListener.class)))
                .thenAnswer(invocation -> {
                    callbacks.add(invocation.getArgument(3));
                    return mock(IMqttToken.class);
                });

        service.connectComplete(false, "ssl://broker");
        callbacks.get(0).onFailure(mock(IMqttToken.class), new MqttException(MqttException.REASON_CODE_SUBSCRIBE_FAILED));

        assertFalse(service.getRuntimeStatus().ackSubscriptionActive());
        assertFalse(service.isReadyForCommands());
    }

    @Test
    void disconnectedClientReturnsTypedNotConnectedResultWithoutCallingPahoPublish() throws Exception {
        MqttService service = service();
        MqttAsyncClient client = mock(MqttAsyncClient.class);
        when(client.isConnected()).thenReturn(false);
        setClient(service, client);
        setBoolean(service, "clientCreated", true);
        setBoolean(service, "mqttEnabled", true);

        assertEquals(MqttService.PublishResult.MQTT_CLIENT_NOT_CONNECTED,
                service.publishCommand("casahost/v1/controllers/ctrl/commands", "{\"requestId\":\"cmd-test\"}"));
        verify(client, never()).publish(anyString(), any(MqttMessage.class), any(), any());
    }

    @Test
    void commandPublishRequiresActiveAckSubscription() throws Exception {
        MqttService service = service();
        MqttAsyncClient client = connectedClient();
        setClient(service, client);
        setBoolean(service, "clientCreated", true);
        setBoolean(service, "mqttEnabled", true);
        setConnected(service, true);

        assertEquals(MqttService.PublishResult.MQTT_ACK_SUBSCRIPTION_INACTIVE,
                service.publishCommand("casahost/v1/controllers/ctrl/commands", "{\"requestId\":\"cmd-test\"}"));
        verify(client, never()).publish(anyString(), any(MqttMessage.class), any(), any());
    }

    @Test
    void connectedCommandPublishCorrelatesDeliveryCompleteWithRequestId() throws Exception {
        MqttService service = service();
        MqttAsyncClient client = connectedClient();
        setClient(service, client);
        setBoolean(service, "clientCreated", true);
        setBoolean(service, "mqttEnabled", true);
        setBoolean(service, "ackSubscriptionActive", true);
        setConnected(service, true);

        IMqttDeliveryToken deliveryToken = mock(IMqttDeliveryToken.class);
        when(deliveryToken.getMessageId()).thenReturn(41);
        when(client.publish(eq("casahost/v1/controllers/ctrl/commands"), any(MqttMessage.class), any(), isNull()))
                .thenReturn(deliveryToken);

        String payload = "{\"requestId\":\"cmd-correlation-1\"}";
        assertEquals(MqttService.PublishResult.MQTT_PUBLISH_ACCEPTED,
                service.publishCommand("casahost/v1/controllers/ctrl/commands", payload));

        ArgumentCaptor<Object> contextCaptor = ArgumentCaptor.forClass(Object.class);
        verify(client).publish(eq("casahost/v1/controllers/ctrl/commands"), any(MqttMessage.class),
                contextCaptor.capture(), isNull());
        when(deliveryToken.getUserContext()).thenReturn(contextCaptor.getValue());
        service.deliveryComplete(deliveryToken);

        assertEquals("cmd-correlation-1", service.getRuntimeStatus().lastDeliveryRequestId());
        assertEquals(41, service.getRuntimeStatus().lastDeliveryMessageId());
        assertNotNull(service.getRuntimeStatus().lastDeliveryComplete());
        verify(deliveryToken).waitForCompletion();
    }

    @Test
    void publishExceptionReturnsTypedFailure() throws Exception {
        MqttService service = service();
        MqttAsyncClient client = connectedClient();
        doThrow(new MqttException(MqttException.REASON_CODE_CLIENT_EXCEPTION))
                .when(client).publish(anyString(), any(MqttMessage.class), any(), isNull());
        setClient(service, client);
        setBoolean(service, "clientCreated", true);
        setBoolean(service, "mqttEnabled", true);
        setBoolean(service, "ackSubscriptionActive", true);
        setConnected(service, true);

        assertEquals(MqttService.PublishResult.MQTT_PUBLISH_EXCEPTION,
                service.publishCommand("casahost/v1/controllers/ctrl/commands", "{\"requestId\":\"cmd-fail\"}"));
    }

    @Test
    void initialConnectRepublishesConfigAfterApplicationReady() throws Exception {
        ObjectProvider<ControllerConfigService> configProvider = mock(ObjectProvider.class);
        ObjectProvider<DeviceExecutionService> executionProvider = mock(ObjectProvider.class);
        ControllerConfigService configService = mock(ControllerConfigService.class);
        TaskExecutor executor = mock(TaskExecutor.class);
        doAnswer(invocation -> {
            ((Runnable) invocation.getArgument(0)).run();
            return null;
        }).when(executor).execute(any(Runnable.class));
        when(configProvider.getObject()).thenReturn(configService);

        MqttService service = new MqttService(configProvider, executionProvider, executor);
        MqttAsyncClient client = connectedClient();
        setClient(service, client);
        when(client.subscribe(anyString(), eq(1), isNull(), any(IMqttActionListener.class)))
                .thenReturn(mock(IMqttToken.class));

        service.connectComplete(false, "ssl://broker");
        service.onApplicationEvent(mock(ApplicationReadyEvent.class));

        verify(configService).republishCurrentConfigurations();
    }

    @Test
    void reconnectDoesNotRepublishUnchangedConfigWhenApplicationIsReady() throws Exception {
        ObjectProvider<ControllerConfigService> configProvider = mock(ObjectProvider.class);
        ObjectProvider<DeviceExecutionService> executionProvider = mock(ObjectProvider.class);
        ControllerConfigService configService = mock(ControllerConfigService.class);
        TaskExecutor executor = mock(TaskExecutor.class);
        doAnswer(invocation -> {
            ((Runnable) invocation.getArgument(0)).run();
            return null;
        }).when(executor).execute(any(Runnable.class));
        when(configProvider.getObject()).thenReturn(configService);

        MqttService service = new MqttService(configProvider, executionProvider, executor);
        MqttAsyncClient client = connectedClient();
        setClient(service, client);
        when(client.subscribe(anyString(), eq(1), isNull(), any(IMqttActionListener.class)))
                .thenReturn(mock(IMqttToken.class));

        service.connectComplete(false, "ssl://broker");
        service.onApplicationEvent(mock(ApplicationReadyEvent.class));
        clearInvocations(configService, executor);

        service.connectComplete(true, "ssl://broker");

        verify(configService, never()).republishCurrentConfigurations();
        verify(executor, never()).execute(any(Runnable.class));
    }

    @Test
    void runtimeStatusContainsOnlySanitizedEffectiveBrokerMetadata() throws Exception {
        MqttService service = service();
        setField(service, "brokerUrl", "ssl://broker.example.test:8883");
        setField(service, "activeProfiles", "dev");
        setBoolean(service, "mqttEnabled", true);

        MqttService.MqttRuntimeStatus status = service.getRuntimeStatus();

        assertEquals("dev", status.activeProfiles());
        assertEquals("broker.example.test", status.brokerHost());
        assertEquals(8883, status.brokerPort());
        assertTrue(status.tls());
        assertTrue(status.enabled());
    }

    @Test
    void runtimeClientIdIsUniquePerBackendInstance() {
        String first = MqttService.uniqueClientId("casahost-backend", "backend");
        String second = MqttService.uniqueClientId("casahost-backend", "backend");

        assertTrue(first.startsWith("casahost-backend-backend-"));
        assertTrue(second.startsWith("casahost-backend-backend-"));
        assertFalse(first.equals(second));
    }

    @Test
    void retainedConfigPublicationUsesQosOneAndRetainFlag() throws Exception {
        MqttService service = service();
        MqttAsyncClient client = connectedClient();
        setClient(service, client);
        setBoolean(service, "clientCreated", true);
        setBoolean(service, "mqttEnabled", true);
        setConnected(service, true);

        IMqttDeliveryToken token = mock(IMqttDeliveryToken.class);
        when(client.publish(eq("casahost/v1/controllers/ctrl/config"), any(MqttMessage.class), isNull(), isNull()))
                .thenReturn(token);
        assertTrue(service.publishRetainedMessage("casahost/v1/controllers/ctrl/config", "{}"));

        ArgumentCaptor<MqttMessage> messageCaptor = ArgumentCaptor.forClass(MqttMessage.class);
        verify(client).publish(eq("casahost/v1/controllers/ctrl/config"), messageCaptor.capture(), isNull(), isNull());
        assertEquals(1, messageCaptor.getValue().getQos());
        assertTrue(messageCaptor.getValue().isRetained());
    }

    private static MqttService service() {
        return new MqttService(mock(ObjectProvider.class), mock(ObjectProvider.class), mock(TaskExecutor.class));
    }

    private static MqttAsyncClient connectedClient() throws Exception {
        MqttAsyncClient client = mock(MqttAsyncClient.class);
        when(client.isConnected()).thenReturn(true);
        return client;
    }

    private static void setClient(MqttService service, MqttAsyncClient client) throws Exception {
        setField(service, "client", client);
    }

    private static void setConnected(MqttService service, boolean connected) throws Exception {
        setBoolean(service, "isConnected", connected);
    }

    private static void setBoolean(MqttService service, String fieldName, boolean value) throws Exception {
        Field field = MqttService.class.getDeclaredField(fieldName);
        field.setAccessible(true);
        field.setBoolean(service, value);
    }

    private static void setField(MqttService service, String fieldName, Object value) throws Exception {
        Field field = MqttService.class.getDeclaredField(fieldName);
        field.setAccessible(true);
        field.set(service, value);
    }
}
