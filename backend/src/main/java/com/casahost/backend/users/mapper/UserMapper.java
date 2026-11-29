package com.casahost.backend.users.mapper;

import com.casahost.backend.users.dto.UserResponse;
import com.casahost.backend.users.entity.User;
import org.springframework.stereotype.Component;

@Component
public class UserMapper {

    public UserResponse toResponse(User user) {
        if (user == null) {
            return null;
        }
        return UserResponse.builder()
                .id(user.getId())
                .firstName(user.getFirstName())
                .lastName(user.getLastName())
                .email(user.getEmail())
                .phone(user.getPhone())
                .address(user.getAddress())
                .photoUrl(user.getPhotoUrl())
                .role(user.getRole())
                .language(user.getLanguage())
                .theme(user.getTheme())
                .notificationsEnabled(user.isNotificationsEnabled())
                .createdAt(user.getCreatedAt())
                .updatedAt(user.getUpdatedAt())
                .build();
    }
}
