package com.casahost.backend.guestaccess.service;

/** Trusted internal command; caller authorization is performed by the adapter/controller. */
public record AuthorizeAccessCommand(
        Long propertyId,
        Long accessPointId,
        Long accessPassId,
        String accessRequestId,
        String correlationId,
        Long requesterUserId
) {
}
