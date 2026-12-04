package com.jianji.ledger.mapper;

import com.jianji.ledger.entity.FamilyMemberEntity;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;
import java.util.Optional;

public interface FamilyMemberMapper extends JpaRepository<FamilyMemberEntity, String> {

    List<FamilyMemberEntity> findByFamilyId(String familyId);

    Optional<FamilyMemberEntity> findByFamilyIdAndUserId(String familyId, String userId);

    boolean existsByFamilyIdAndUserId(String familyId, String userId);

    void deleteByFamilyId(String familyId);
}
