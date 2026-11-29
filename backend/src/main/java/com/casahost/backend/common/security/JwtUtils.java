package com.casahost.backend.common.security;

import io.jsonwebtoken.*;
import io.jsonwebtoken.io.Decoders;
import io.jsonwebtoken.security.Keys;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;
import jakarta.annotation.PostConstruct;

import javax.crypto.SecretKey;
import java.util.Date;
import java.util.HashMap;
import java.util.Map;
import java.util.function.Function;

@Component
public class JwtUtils {

    @Value("${casahost.jwt.secret:}")
    private String jwtSecret;

    @Value("${casahost.jwt.expiration-ms:86400000}") // 24 hours
    private long jwtExpirationMs;

    @PostConstruct
    void validateConfiguration() {
        if (jwtSecret == null || jwtSecret.isBlank()) {
            throw new IllegalStateException("casahost.jwt.secret must be supplied via external configuration");
        }
        try {
            byte[] keyBytes = Decoders.BASE64.decode(jwtSecret);
            if (keyBytes.length < 32) {
                throw new IllegalStateException("casahost.jwt.secret must decode to at least 256 bits");
            }
        } catch (IllegalArgumentException ex) {
            throw new IllegalStateException("casahost.jwt.secret must be valid Base64", ex);
        }
    }

    private SecretKey getSigningKey() {
        byte[] keyBytes = Decoders.BASE64.decode(jwtSecret);
        return Keys.hmacShaKeyFor(keyBytes);
    }

    public String generateToken(String email) {
        return generateToken(email, "USER");
    }

    public String generateToken(String email, String role) {
        return generateToken(email, role, null);
    }

    public String generateToken(String email, String role, Long trustedDeviceId) {
        return generateToken(email, role, trustedDeviceId, null);
    }

    /** Issues an access token bound to the canonical server session. */
    public String generateToken(String email, String role, Long trustedDeviceId, Long sessionId) {
        Map<String, Object> claims = new HashMap<>();
        claims.put("role", role);
        claims.put("token_use", "access");
        if (trustedDeviceId != null) {
            claims.put("trustedDeviceId", trustedDeviceId);
        }
        if (sessionId != null) {
            claims.put("sid", sessionId);
        }
        return createToken(claims, email, jwtExpirationMs);
    }


    @Value("${casahost.jwt.refresh-expiration-ms:604800000}")
    private long jwtRefreshExpirationMs;

    public String generateRefreshToken(String email) {
        Map<String, Object> claims = new HashMap<>();
        claims.put("token_use", "refresh");
        return createToken(claims, email, jwtRefreshExpirationMs);
    }

    public String generateOwnerMobileRefreshToken(String email, Long trustedDeviceId) {
        Map<String, Object> claims = new HashMap<>();
        claims.put("token_use", "refresh");
        if (trustedDeviceId != null) {
            claims.put("trustedDeviceId", trustedDeviceId);
        }
        return createToken(claims, email, jwtRefreshExpirationMs);
    }

    public Long extractSessionId(String token) {
        return extractClaim(token, claims -> {
            Object value = claims.get("sid");
            if (value instanceof Number number) return number.longValue();
            if (value instanceof String string) {
                try { return Long.parseLong(string); } catch (NumberFormatException ignored) { return null; }
            }
            return null;
        });
    }

    public String extractTokenUse(String token) {
        return extractClaim(token, claims -> claims.get("token_use", String.class));
    }

    public Long extractTrustedDeviceId(String token) {
        return extractClaim(token, claims -> {
            Object val = claims.get("trustedDeviceId");
            if (val instanceof Number) {
                return ((Number) val).longValue();
            } else if (val instanceof String) {
                try {
                    return Long.parseLong((String) val);
                } catch (NumberFormatException e) {
                    return null;
                }
            }
            return null;
        });
    }

    private String createToken(Map<String, Object> claims, String subject, long expirationMs) {
        return Jwts.builder()
                .claims(claims)
                .subject(subject)
                .issuedAt(new Date(System.currentTimeMillis()))
                .expiration(new Date(System.currentTimeMillis() + expirationMs))
                .signWith(getSigningKey(), Jwts.SIG.HS256)
                .compact();
    }

    public String extractEmail(String token) {
        return extractClaim(token, Claims::getSubject);
    }

    public String extractRole(String token) {
        return extractClaim(token, claims -> claims.get("role", String.class));
    }

    public <T> T extractClaim(String token, Function<Claims, T> claimsResolver) {
        final Claims claims = extractAllClaims(token);
        return claimsResolver.apply(claims);
    }

    private Claims extractAllClaims(String token) {
        return Jwts.parser()
                .verifyWith(getSigningKey())
                .build()
                .parseSignedClaims(token)
                .getPayload();
    }

    public boolean validateToken(String token, String email) {
        final String extractedEmail = extractEmail(token);
        return (extractedEmail.equals(email) && !isTokenExpired(token));
    }

    private boolean isTokenExpired(String token) {
        return extractExpiration(token).before(new Date());
    }

    private Date extractExpiration(String token) {
        return extractClaim(token, Claims::getExpiration);
    }
}
