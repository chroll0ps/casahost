package com.casahost.backend.scenes.repository;

import com.casahost.backend.scenes.entity.SceneAction;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;

public interface SceneActionRepository extends JpaRepository<SceneAction, Long> {
    List<SceneAction> findBySceneIdOrderByExecutionOrderAsc(Long sceneId);
}
