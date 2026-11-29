package com.casahost.backend.guestaccess.service;

import com.casahost.backend.common.exception.CustomException;
import org.springframework.http.HttpStatus;

/** Generic externally safe rejection for a well-formed credential presentation. */
public final class AccessCredentialPresentationException extends CustomException {

    public AccessCredentialPresentationException() {
        super("The presented access credential was rejected", HttpStatus.UNPROCESSABLE_ENTITY,
                "ACCESS_CREDENTIAL_REJECTED");
    }
}
