package com.casahost.backend.guestaccess.service;

import com.casahost.backend.guestaccess.entity.AccessAttempt;

public record AccessAuthorizationResult(AccessAttempt attempt, boolean replayed) {
}
