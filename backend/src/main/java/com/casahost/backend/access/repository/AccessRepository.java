package com.casahost.backend.access.repository;

import com.casahost.backend.access.entity.Access;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.stereotype.Repository;
import java.util.List;

@Repository
public interface AccessRepository extends JpaRepository<Access, Long> {
    List<Access> findByHousingId(Long housingId);
    List<Access> findByUserId(Long userId);
}
