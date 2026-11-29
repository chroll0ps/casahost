package com.casahost.backend.housing.repository;

import com.casahost.backend.properties.entity.Property;
import com.casahost.backend.properties.repository.PropertyRepository;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Repository;

import java.util.List;
import java.util.Optional;

/**
 * @deprecated Legacy repository wrapper delegating to PropertyRepository.
 */
@Deprecated
@Repository
@RequiredArgsConstructor
public class HousingRepository {

    private final PropertyRepository propertyRepository;

    public List<Property> findAll() {
        return propertyRepository.findAll();
    }

    public Optional<Property> findById(Long id) {
        return propertyRepository.findById(id);
    }

    public boolean existsById(Long id) {
        return propertyRepository.existsById(id);
    }

    public List<Property> findByOwnerId(Long ownerId) {
        return propertyRepository.findAll().stream()
                .filter(p -> ownerId.equals(p.getOwnerId()))
                .toList();
    }

    public Property save(Property property) {
        return propertyRepository.save(property);
    }

    public void delete(Property property) {
        propertyRepository.delete(property);
    }
}
