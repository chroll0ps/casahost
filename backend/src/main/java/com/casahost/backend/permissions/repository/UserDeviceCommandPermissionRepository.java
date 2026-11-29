package com.casahost.backend.permissions.repository;

import com.casahost.backend.permissions.entity.UserDeviceCommandPermission;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.stereotype.Repository;

import java.util.List;
import java.util.Optional;

@Repository
public interface UserDeviceCommandPermissionRepository extends JpaRepository<UserDeviceCommandPermission, Long> {

    List<UserDeviceCommandPermission> findByUserDevicePermissionId(Long userDevicePermissionId);

    Optional<UserDeviceCommandPermission> findByUserDevicePermissionIdAndCapabilityCode(Long userDevicePermissionId, String capabilityCode);
}
