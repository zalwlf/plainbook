package com.jianji.ledger.entity;

import com.jianji.ledger.common.RecordType;
import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.Id;
import jakarta.persistence.Table;

import java.time.Instant;

/**
 * 收支标签，按家庭隔离。
 */
@Entity
@Table(name = "tags")
public class TagEntity {

    @Id
    @Column(length = 36)
    public String id;

    @Column(name = "family_id", nullable = false, length = 36)
    public String familyId;

    @Enumerated(EnumType.STRING)
    @Column(name = "record_type", nullable = false, length = 16)
    public RecordType type;

    @Column(nullable = false, length = 24)
    public String name;

    @Column(nullable = false, length = 16)
    public String icon;

    @Column(nullable = false, length = 7)
    public String color;

    @Column(nullable = false)
    public boolean preset;

    @Column(name = "created_at", nullable = false)
    public Instant createdAt;
}
