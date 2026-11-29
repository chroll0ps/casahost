package com.casahost.backend.guestaccess;

import com.casahost.backend.guestaccess.controller.DevG3CredentialController;
import com.casahost.backend.guestaccess.dto.PresentCredentialRequest;
import org.junit.jupiter.api.Test;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.context.annotation.Profile;

import java.util.Arrays;

import static org.junit.jupiter.api.Assertions.assertTrue;

class DevG3CredentialControllerTest {

    @Test
    void harnessIsProfileAndFeatureFlagGuarded() {
        Profile profile = DevG3CredentialController.class.getAnnotation(Profile.class);
        ConditionalOnProperty flag = DevG3CredentialController.class.getAnnotation(ConditionalOnProperty.class);

        assertTrue(Arrays.asList(profile.value()).contains("dev"));
        assertTrue(Arrays.asList(profile.value()).contains("test"));
        assertTrue(Arrays.asList(profile.value()).contains("local"));
        assertTrue("casahost.guest-access.g3-harness".equals(flag.prefix()));
        assertTrue("enabled".equals(flag.name()[0]));
        assertTrue("true".equals(flag.havingValue()));
    }

    @Test
    void presentationRequestDoesNotGenerateASecretBearingToString() {
        PresentCredentialRequest request = new PresentCredentialRequest(1L, "PIN", "public",
                "12345678", null, "request");

        assertTrue(request.toString().contains("PresentCredentialRequest@"));
        assertTrue(!request.toString().contains("12345678"));
    }
}
