package com.casahost.backend.scenes.repository;

import com.casahost.backend.scenes.entity.SceneExecutionAction;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;
import java.util.Collection;

public interface SceneExecutionActionRepository extends JpaRepository<SceneExecutionAction, Long> {
    boolean existsByDeviceCommandId(Long deviceCommandId);

    List<SceneExecutionAction> findBySceneExecutionIdOrderByExecutionOrderAsc(Long sceneExecutionId);

    @org.springframework.data.jpa.repository.Query("""
            select a.sceneExecution.id,
                   count(a),
                   sum(case when a.status in ('SUCCESS', 'FAILED', 'REJECTED', 'TIMEOUT') then 1 else 0 end),
                   sum(case when a.status in ('FAILED', 'REJECTED', 'TIMEOUT') then 1 else 0 end)
            from SceneExecutionAction a
            where a.sceneExecution.id in :executionIds
            group by a.sceneExecution.id
            """)
    List<Object[]> countBySceneExecutionIdIn(@org.springframework.data.repository.query.Param("executionIds") Collection<Long> executionIds);
}
