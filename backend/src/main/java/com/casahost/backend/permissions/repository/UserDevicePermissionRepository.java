package com.casahost.backend.permissions.repository;

import com.casahost.backend.permissions.entity.UserDevicePermission;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.stereotype.Repository;

import java.util.List;
import java.util.Optional;

@Repository
public interface UserDevicePermissionRepository extends JpaRepository<UserDevicePermission, Long> {

    Optional<UserDevicePermission> findByUserIdAndControllableDeviceId(Long userId, Long controllableDeviceId);

    List<UserDevicePermission> findByUserId(Long userId);

    List<UserDevicePermission> findByControllableDeviceId(Long controllableDeviceId);

    @Query("SELECT udp FROM UserDevicePermission udp LEFT JOIN FETCH udp.commandPermissions WHERE udp.user.id = :userId AND udp.controllableDevice.id IN :deviceIds")
    List<UserDevicePermission> findAllByUserIdAndDeviceIdsWithCommands(@Param("userId") Long userId, @Param("deviceIds") List<Long> deviceIds);

    void deleteByUserId(Long userId);
}
