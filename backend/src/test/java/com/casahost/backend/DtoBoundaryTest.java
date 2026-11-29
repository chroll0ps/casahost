package com.casahost.backend;

import com.casahost.backend.auth.controller.AdminAuthController;
import com.casahost.backend.auth.controller.OwnerAuthController;
import jakarta.persistence.Entity;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.http.ResponseEntity;

import java.lang.reflect.Method;
import java.lang.reflect.ParameterizedType;
import java.lang.reflect.Type;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;

public class DtoBoundaryTest {

    @Test
    @DisplayName("Target auth controllers return only DTO types and never expose JPA @Entity classes directly")
    void testControllersDoNotExposeJpaEntities() {
        List<Class<?>> controllers = List.of(AdminAuthController.class, OwnerAuthController.class);

        for (Class<?> controller : controllers) {
            for (Method method : controller.getDeclaredMethods()) {
                Class<?> returnType = method.getReturnType();

                // If ResponseEntity<T>, check T
                if (ResponseEntity.class.isAssignableFrom(returnType)) {
                    Type genericReturnType = method.getGenericReturnType();
                    if (genericReturnType instanceof ParameterizedType) {
                        Type typeArg = ((ParameterizedType) genericReturnType).getActualTypeArguments()[0];
                        if (typeArg instanceof Class) {
                            Class<?> bodyClass = (Class<?>) typeArg;
                            assertThat(bodyClass.isAnnotationPresent(Entity.class))
                                    .withFailMessage("Method " + method.getName() + " in " + controller.getSimpleName() + " directly exposes JPA Entity " + bodyClass.getSimpleName())
                                    .isFalse();
                        }
                    }
                } else {
                    assertThat(returnType.isAnnotationPresent(Entity.class))
                            .withFailMessage("Method " + method.getName() + " in " + controller.getSimpleName() + " directly returns JPA Entity " + returnType.getSimpleName())
                            .isFalse();
                }
            }
        }
    }
}
