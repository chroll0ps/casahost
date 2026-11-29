package com.casahost.backend.users.dto;

import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.util.List;

@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class AdminUserDirectoryResponse {
    private List<UserDirectoryItemDto> users;
    private KpiSummary kpis;
    private int page;
    private int size;
    private long totalElements;
    private int totalPages;
    private boolean first;
    private boolean last;

    @Data
    @Builder
    @NoArgsConstructor
    @AllArgsConstructor
    public static class UserDirectoryItemDto {
        private Long id;
        private String email;
        private String firstName;
        private String lastName;
        private String role;
        private String phone;
        private String status;
        private long propertyCount;
        private long deviceCount;
        private String createdAt;
    }

    @Data
    @Builder
    @NoArgsConstructor
    @AllArgsConstructor
    public static class KpiSummary {
        private long totalUsers;
        private long totalOwners;
        private long totalAdmins;
        private long activeUsers;
    }
}
