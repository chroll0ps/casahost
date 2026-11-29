package com.casahost.backend.ml.data;

import com.casahost.backend.common.exception.CustomException;
import com.casahost.backend.properties.service.PropertyTimezoneValidator;
import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.*;

class PropertyTimezoneValidatorTest {
    @Test
    void acceptsIanaZoneAndRejectsArbitraryText() {
        assertEquals("Africa/Casablanca", PropertyTimezoneValidator.normalize(" Africa/Casablanca "));
        assertNull(PropertyTimezoneValidator.normalize(null));
        assertThrows(CustomException.class, () -> PropertyTimezoneValidator.normalize("UTC+1"));
    }
}
