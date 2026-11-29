package com.casahost.backend.devices.dto;

import lombok.*;

import java.util.List;

@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class HardwareAssetPageResponse {
    private List<HardwareAssetResponse> content;
    private int page;
    private int size;
    private long totalElements;
    private int totalPages;
    private boolean first;
    private boolean last;
    private HardwareAssetCounts counts;

    @Data
    @Builder
    @NoArgsConstructor
    @AllArgsConstructor
    public static class HardwareAssetCounts {
        private long total;
        private long inStock;
        private long installed;
        private long maintenance;
        private long retired;
    }
}
