package com.jianji.ledger.entity;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;

import java.time.Instant;

/**
 * 家庭。
 */
@Entity
@Table(name = "families")
public class FamilyEntity {

    @Id
    @Column(length = 36)
    public String id;

    @Column(name = "owner_id", nullable = false, length = 36)
    public String ownerId;

    @Column(nullable = false, length = 24)
    public String name;

    @Column(name = "invite_code", nullable = false, length = 9)
    public String inviteCode;

    @Column(name = "created_at", nullable = false)
    public Instant createdAt;

    @Column(name = "updated_at", nullable = false)
    public Instant updatedAt;
}
