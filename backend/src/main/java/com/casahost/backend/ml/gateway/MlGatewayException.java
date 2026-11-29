package com.casahost.backend.ml.gateway;

import lombok.Getter;

@Getter
public class MlGatewayException extends RuntimeException {
    public enum Kind { NOT_CONFIGURED, TIMEOUT, UNAVAILABLE, AUTHENTICATION, INVALID_RESPONSE, REMOTE_FAILURE }

    private final Kind kind;
    private final String remoteCode;

    public MlGatewayException(Kind kind, String message) {
        this(kind, message, null, null);
    }

    public MlGatewayException(Kind kind, String message, String remoteCode, Throwable cause) {
        super(message, cause);
        this.kind = kind;
        this.remoteCode = remoteCode;
    }
}
