package com.casahost.backend.rooms.repository;

import com.casahost.backend.rooms.entity.Room;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.stereotype.Repository;

import java.util.List;
import java.util.Optional;

@Repository
public interface RoomRepository extends JpaRepository<Room, Long> {
    List<Room> findByPropertyId(Long propertyId);
    Optional<Room> findByIdAndPropertyId(Long id, Long propertyId);
    List<Room> findByPropertyIdIn(List<Long> propertyIds);
    List<Room> findByBoxId(String boxId);
    
    // Legacy support alias
    default List<Room> findByHousingId(Long housingId) {
        return findByPropertyId(housingId);
    }
}
