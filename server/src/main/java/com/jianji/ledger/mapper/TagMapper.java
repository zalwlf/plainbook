package com.jianji.ledger.mapper;

import com.jianji.ledger.common.RecordType;
import com.jianji.ledger.entity.TagEntity;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;

public interface TagMapper extends JpaRepository<TagEntity, String> {

    List<TagEntity> findByFamilyId(String familyId);

    List<TagEntity> findByFamilyIdAndType(String familyId, RecordType type);

    boolean existsByFamilyIdAndTypeAndName(String familyId, RecordType type, String name);

    boolean existsByFamilyIdAndTypeAndNameAndIdNot(String familyId, RecordType type, String name, String id);

    void deleteByFamilyId(String familyId);
}
