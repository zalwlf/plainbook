package com.jianji.ledger.entity;

import com.jianji.ledger.common.MemberRole;
import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.Id;
import jakarta.persistence.Table;

import java.time.Instant;

/**
 * 家庭成员。displayName 为加入时的昵称快照。
 */
@Entity
@Table(name = "family_members")
public class FamilyMemberEntity {

    @Id
    @Column(length = 36)
    public String id;

    @Column(name = "family_id", nullable = false, length = 36)
    public String familyId;

    @Column(name = "user_id", nullable = false, length = 36)
    public String userId;

    @Column(name = "display_name", nullable = false, length = 24)
    public String displayName;

    @Enumerated(EnumType.STRING)
    @Column(name = "member_role", nullable = false, length = 16)
    public MemberRole role;

    @Column(name = "joined_at", nullable = false)
    public Instant joinedAt;

    public boolean isOwner() {
        return role == MemberRole.OWNER;
    }
}
