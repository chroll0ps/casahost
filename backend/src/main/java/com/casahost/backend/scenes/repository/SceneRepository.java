package com.casahost.backend.scenes.repository;

import com.casahost.backend.scenes.entity.Scene;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.util.List;
import java.util.Optional;

public interface SceneRepository extends JpaRepository<Scene, Long> {

    @Query("""
            select s from Scene s join fetch s.property p
            where s.deletedAt is null and p.id in :propertyIds
              and (:propertyId is null or p.id = :propertyId)
              and (:active is null or s.active = :active)
            order by s.updatedAt desc, s.id desc
            """)
    List<Scene> findVisibleScenesWithoutSearch(@Param("propertyIds") List<Long> propertyIds,
                                               @Param("propertyId") Long propertyId,
                                               @Param("active") Boolean active);

    @Query("""
            select s from Scene s join fetch s.property p
            where s.deletedAt is null and p.id in :propertyIds
              and (:propertyId is null or p.id = :propertyId)
              and (:active is null or s.active = :active)
              and (lower(s.name) like lower(concat('%', :query, '%'))
                   or lower(coalesce(s.description, '')) like lower(concat('%', :query, '%')))
            order by s.updatedAt desc, s.id desc
            """)
    List<Scene> findVisibleScenesWithSearch(@Param("propertyIds") List<Long> propertyIds,
                                            @Param("propertyId") Long propertyId,
                                            @Param("query") String query,
                                            @Param("active") Boolean active);

    @Query("select s from Scene s join fetch s.property where s.id = :id and s.deletedAt is null")
    Optional<Scene> findActiveById(@Param("id") Long id);
}
