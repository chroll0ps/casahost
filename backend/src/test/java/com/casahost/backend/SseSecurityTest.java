package com.casahost.backend;

import com.casahost.backend.auth.entity.ChallengeStatus;
import com.casahost.backend.auth.service.ChallengeSseEmitterService;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

public class SseSecurityTest extends BaseIntegrationTest {

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private ChallengeSseEmitterService challengeSseEmitterService;

    @Test
    @DisplayName("Challenge SSE stream delivers ONLY safe status lifecycle events and ZERO secrets, tokens or cookies")
    void testZeroAuthSecretsInSseStream() throws Exception {
        String challengeId = "ch-test-sse-8899";

        MvcResult mvcResult = mockMvc.perform(get("/api/auth/owner/challenges/" + challengeId + "/events"))
                .andExpect(status().isOk())
                .andReturn();

        // Emit approved status
        challengeSseEmitterService.emitChallengeStatus(challengeId, ChallengeStatus.APPROVED);

        String responseBody = mvcResult.getResponse().getContentAsString();

        // Must NOT contain token, jwt, password, or cookie secrets
        assertThat(responseBody).doesNotContain("jwt");
        assertThat(responseBody).doesNotContain("secret");
        assertThat(responseBody).doesNotContain("password");
        assertThat(responseBody).doesNotContain("token");
        assertThat(responseBody).doesNotContain("Set-Cookie");

        // Must contain safe lifecycle name
        assertThat(responseBody).contains("CHALLENGE_STATUS");
    }
}
