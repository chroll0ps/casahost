package com.casahost.backend.common.exception;

import lombok.Getter;
import org.springframework.http.HttpStatus;

@Getter
public class CustomException extends RuntimeException {
    private final HttpStatus status;
    private final String error;

    public CustomException(String message, HttpStatus status, String error) {
        super(message);
        this.status = status;
        this.error = error;
    }
    
    public CustomException(String message, HttpStatus status) {
        this(message, status, status.name());
    }
}
