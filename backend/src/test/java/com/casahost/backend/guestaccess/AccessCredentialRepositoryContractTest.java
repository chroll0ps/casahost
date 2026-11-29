package com.casahost.backend.guestaccess;

import com.casahost.backend.guestaccess.repository.AccessCredentialRepository;
import org.junit.jupiter.api.Test;

import java.lang.reflect.Method;
import java.util.Arrays;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;

class AccessCredentialRepositoryContractTest {

    @Test
    void customCredentialQueriesArePropertyScoped() {
        Method[] methods = AccessCredentialRepository.class.getDeclaredMethods();

        assertThat(methods).isNotEmpty();
        List<String> unscopedMethods = Arrays.stream(methods)
                .map(Method::getName)
                .filter(name -> !name.startsWith("findByPropertyId"))
                .filter(name -> !name.startsWith("findActiveByPropertyId"))
                .toList();
        assertThat(unscopedMethods).isEmpty();
    }
}
