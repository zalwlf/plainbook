package com.jianji.ledger.mapper;

import com.jianji.ledger.entity.FamilyEntity;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.util.List;
import java.util.Optional;

public interface FamilyMapper extends JpaRepository<FamilyEntity, String> {

    Optional<FamilyEntity> findByInviteCode(String inviteCode);

    boolean existsByInviteCode(String inviteCode);

    long countByOwnerId(String ownerId);

    @Query("""
            select f from FamilyEntity f
            where f.id in (select m.familyId from FamilyMemberEntity m where m.userId = :userId)
            order by f.createdAt asc, f.id asc
            """)
    List<FamilyEntity> findAllByMemberUserId(@Param("userId") String userId);
}
