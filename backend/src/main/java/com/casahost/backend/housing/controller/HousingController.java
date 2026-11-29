package com.casahost.backend.housing.controller;

import com.casahost.backend.common.response.ApiResponse;
import com.casahost.backend.housing.dto.HousingRequest;
import com.casahost.backend.housing.dto.HousingResponse;
import com.casahost.backend.housing.service.HousingService;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

import java.util.List;

/**
 * @deprecated Legacy Housing compatibility controller. Use /api/admin/properties or /api/owner/properties instead.
 */
@Deprecated
@RestController
@RequestMapping("/api/housings")
@RequiredArgsConstructor
@Tag(name = "Legacy Housings Management", description = "Deprecated endpoints for legacy housing compatibility")
public class HousingController {

    private final HousingService housingService;

    @GetMapping
    @Operation(summary = "List all housings (Deprecated)", description = "Use /api/admin/properties or /api/owner/properties instead")
    public ResponseEntity<ApiResponse<List<HousingResponse>>> getAllHousings() {
        List<HousingResponse> housings = housingService.getAllHousings();
        return ResponseEntity.ok(ApiResponse.success(housings, "Housings retrieved successfully"));
    }

    @GetMapping("/{id}")
    @Operation(summary = "Get details of a housing by ID (Deprecated)")
    public ResponseEntity<ApiResponse<HousingResponse>> getHousingById(@PathVariable Long id) {
        HousingResponse housing = housingService.getHousingById(id);
        return ResponseEntity.ok(ApiResponse.success(housing, "Housing retrieved successfully"));
    }

    @PostMapping
    @Operation(summary = "Create a new housing profile (Deprecated)")
    public ResponseEntity<ApiResponse<HousingResponse>> createHousing(@Valid @RequestBody HousingRequest request) {
        HousingResponse housing = housingService.createHousing(request);
        return ResponseEntity.ok(ApiResponse.success(housing, "Housing created successfully"));
    }

    @PutMapping("/{id}")
    @Operation(summary = "Update details of a housing (Deprecated)")
    public ResponseEntity<ApiResponse<HousingResponse>> updateHousing(@PathVariable Long id, @Valid @RequestBody HousingRequest request) {
        HousingResponse housing = housingService.updateHousing(id, request);
        return ResponseEntity.ok(ApiResponse.success(housing, "Housing updated successfully"));
    }

    @DeleteMapping("/{id}")
    @Operation(summary = "Delete a housing profile (Deprecated)")
    public ResponseEntity<ApiResponse<Void>> deleteHousing(@PathVariable Long id) {
        housingService.deleteHousing(id);
        return ResponseEntity.ok(ApiResponse.success(null, "Housing deleted successfully"));
    }
}
