package com.casahost.backend.common.exception;

import com.casahost.backend.common.response.ApiErrorResponse;
import com.casahost.backend.common.security.CorrelationIdFilter;
import jakarta.servlet.http.HttpServletRequest;
import lombok.extern.slf4j.Slf4j;
import org.slf4j.MDC;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.security.core.AuthenticationException;
import org.springframework.validation.FieldError;
import org.springframework.web.bind.MethodArgumentNotValidException;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;
import org.springframework.http.converter.HttpMessageNotReadableException;

import java.time.LocalDateTime;
import java.util.stream.Collectors;

@Slf4j
@RestControllerAdvice
public class GlobalExceptionHandler {

    private String getCorrelationId() {
        String cid = MDC.get(CorrelationIdFilter.MDC_CORRELATION_ID_KEY);
        return cid != null ? cid : "unknown";
    }

    @ExceptionHandler(CustomException.class)
    public ResponseEntity<ApiErrorResponse> handleCustomException(CustomException ex, HttpServletRequest request) {
        log.warn("CustomException [{}]: {}", ex.getError(), ex.getMessage());
        ApiErrorResponse response = ApiErrorResponse.builder()
                .timestamp(LocalDateTime.now())
                .status(ex.getStatus().value())
                .code(ex.getError())
                .message(ex.getMessage())
                .path(request.getRequestURI())
                .correlationId(getCorrelationId())
                .build();
        return new ResponseEntity<>(response, ex.getStatus());
    }

    @ExceptionHandler(MethodArgumentNotValidException.class)
    public ResponseEntity<ApiErrorResponse> handleValidationException(MethodArgumentNotValidException ex, HttpServletRequest request) {
        String message = ex.getBindingResult().getFieldErrors().stream()
                .map(FieldError::getDefaultMessage)
                .collect(Collectors.joining(", "));
        ApiErrorResponse response = ApiErrorResponse.builder()
                .timestamp(LocalDateTime.now())
                .status(HttpStatus.BAD_REQUEST.value())
                .code("VALIDATION_ERROR")
                .message(message)
                .path(request.getRequestURI())
                .correlationId(getCorrelationId())
                .build();
        return new ResponseEntity<>(response, HttpStatus.BAD_REQUEST);
    }

    /**
     * Keep malformed/unknown request fields on a safe client-error path.  This
     * is particularly important for explicit self-service DTO allow-lists:
     * security fields must be rejected, never silently bound or surfaced as a
     * generic server error.
     */
    @ExceptionHandler(HttpMessageNotReadableException.class)
    public ResponseEntity<ApiErrorResponse> handleUnreadableRequest(HttpMessageNotReadableException ex, HttpServletRequest request) {
        ApiErrorResponse response = ApiErrorResponse.builder()
                .timestamp(LocalDateTime.now())
                .status(HttpStatus.BAD_REQUEST.value())
                .code("INVALID_REQUEST")
                .message("The request could not be understood.")
                .path(request.getRequestURI())
                .correlationId(getCorrelationId())
                .build();
        return new ResponseEntity<>(response, HttpStatus.BAD_REQUEST);
    }

    @ExceptionHandler(AccessDeniedException.class)
    public ResponseEntity<ApiErrorResponse> handleAccessDenied(AccessDeniedException ex, HttpServletRequest request) {
        log.warn("AccessDenied: {}", ex.getMessage());
        ApiErrorResponse response = ApiErrorResponse.builder()
                .timestamp(LocalDateTime.now())
                .status(HttpStatus.FORBIDDEN.value())
                .code("FORBIDDEN")
                .message(ex.getMessage())
                .path(request.getRequestURI())
                .correlationId(getCorrelationId())
                .build();
        return new ResponseEntity<>(response, HttpStatus.FORBIDDEN);
    }

    @ExceptionHandler(AuthenticationException.class)
    public ResponseEntity<ApiErrorResponse> handleAuthenticationException(AuthenticationException ex, HttpServletRequest request) {
        log.warn("AuthenticationException: {}", ex.getMessage());
        ApiErrorResponse response = ApiErrorResponse.builder()
                .timestamp(LocalDateTime.now())
                .status(HttpStatus.UNAUTHORIZED.value())
                .code("UNAUTHORIZED")
                .message(ex.getMessage())
                .path(request.getRequestURI())
                .correlationId(getCorrelationId())
                .build();
        return new ResponseEntity<>(response, HttpStatus.UNAUTHORIZED);
    }

    @ExceptionHandler(org.springframework.dao.DataIntegrityViolationException.class)
    public ResponseEntity<ApiErrorResponse> handleDataIntegrityViolation(org.springframework.dao.DataIntegrityViolationException ex, HttpServletRequest request) {
        log.warn("DataIntegrityViolation at {}: {}", request.getRequestURI(), ex.getMessage());
        boolean isPropertyDelete = request.getRequestURI().contains("/properties");

        String specificCause = ex.getMostSpecificCause() != null ? ex.getMostSpecificCause().getMessage() : "";
        String lowercaseCause = (ex.getMessage() + " " + specificCause).toLowerCase();

        String code = isPropertyDelete ? "PROPERTY_HAS_DEPENDENCIES" : "DATA_INTEGRITY_VIOLATION";
        String message = isPropertyDelete
                ? "This property cannot be deleted because it contains configured equipment or protected history. Archive it instead."
                : "The operation could not be completed due to a database constraint violation.";

        if (!isPropertyDelete) {
            if (lowercaseCause.contains("uk_users_email") || (lowercaseCause.contains("users") && lowercaseCause.contains("email"))) {
                code = "USER_EMAIL_ALREADY_EXISTS";
                message = "A user account with this email address already exists.";
            } else if (lowercaseCause.contains("uk_tenants_code") || (lowercaseCause.contains("tenants") && lowercaseCause.contains("code"))) {
                code = "TENANT_CODE_ALREADY_EXISTS";
                message = "A client account with this code already exists.";
            } else if (lowercaseCause.contains("users_role_check") || (lowercaseCause.contains("users") && lowercaseCause.contains("role"))) {
                code = "INVALID_USER_ROLE";
                message = "The specified user role is not allowed by database policy.";
            } else if (lowercaseCause.contains("uk_user_tenant") || lowercaseCause.contains("tenant_memberships")) {
                code = "MEMBERSHIP_ALREADY_EXISTS";
                message = "User is already a member of this Client Account.";
            } else if (specificCause != null && !specificCause.isBlank()) {
                message = "Database constraint violation: " + specificCause;
            }
        }

        ApiErrorResponse response = ApiErrorResponse.builder()
                .timestamp(LocalDateTime.now())
                .status(HttpStatus.CONFLICT.value())
                .code(code)
                .message(message)
                .path(request.getRequestURI())
                .correlationId(getCorrelationId())
                .build();
        return new ResponseEntity<>(response, HttpStatus.CONFLICT);
    }

    @ExceptionHandler(Exception.class)
    public ResponseEntity<ApiErrorResponse> handleGeneralException(Exception ex, HttpServletRequest request) {
        log.error("Unhandled Exception at {}: {}", request.getRequestURI(), ex.getMessage(), ex);
        ApiErrorResponse response = ApiErrorResponse.builder()
                .timestamp(LocalDateTime.now())
                .status(HttpStatus.INTERNAL_SERVER_ERROR.value())
                .code("INTERNAL_SERVER_ERROR")
                .message("An unexpected internal error occurred.")
                .path(request.getRequestURI())
                .correlationId(getCorrelationId())
                .build();
        return new ResponseEntity<>(response, HttpStatus.INTERNAL_SERVER_ERROR);
    }
}
