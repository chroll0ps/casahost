package com.casahost.backend.ml.gateway;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;

@Component
public class MlPseudonymizer {
    private final String key;

    public MlPseudonymizer(@Value("${casahost.ml.pseudonym-key:}") String key) { this.key = key; }

    public String property(Long id) { return pseudonym("property", id); }
    public String device(Long id) { return pseudonym("device", id); }
    public String room(Long id) { return pseudonym("room", id); }

    private String pseudonym(String kind, Long value) {
        String message = "casahost-ml-pseudo-v1|" + kind + "|" + value;
        byte[] digest;
        try {
            if (key != null && !key.isBlank()) {
                Mac mac = Mac.getInstance("HmacSHA256");
                mac.init(new SecretKeySpec(key.getBytes(StandardCharsets.UTF_8), "HmacSHA256"));
                digest = mac.doFinal(message.getBytes(StandardCharsets.UTF_8));
            } else digest = MessageDigest.getInstance("SHA-256").digest(message.getBytes(StandardCharsets.UTF_8));
        } catch (Exception ex) { throw new IllegalStateException("Unable to derive ML property scope", ex); }
        StringBuilder hex = new StringBuilder();
        for (byte item : digest) hex.append(String.format("%02x", item));
        return kind.substring(0, 3) + "_" + hex.substring(0, 24);
    }
}
