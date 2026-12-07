package com.jianji.ledger.entity;

import com.jianji.ledger.common.RecordType;
import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.Id;
import jakarta.persistence.Lob;
import jakarta.persistence.Table;

import java.math.BigDecimal;
import java.time.Instant;
import java.time.LocalDate;

/**
 * 一条账目。images 以 JSON 数组字符串保存（前端传的是 data URL）。
 */
@Entity
@Table(name = "ledger_records")
public class LedgerRecordEntity {

    @Id
    @Column(length = 36)
    public String id;

    @Column(name = "family_id", nullable = false, length = 36)
    public String familyId;

    @Column(name = "member_id", nullable = false, length = 36)
    public String memberId;

    @Column(name = "tag_id", nullable = false, length = 36)
    public String tagId;

    @Enumerated(EnumType.STRING)
    @Column(name = "record_type", nullable = false, length = 16)
    public RecordType type;

    @Column(nullable = false, precision = 14, scale = 2)
    public BigDecimal amount;

    @Column(name = "record_date", nullable = false)
    public LocalDate occurredOn;

    @Column(nullable = false, length = 200)
    public String note;

    /**
     * 内部转账成对关联标识：同一笔转账的出账与入账共用一个 id，普通账目为 null。
     */
    @Column(name = "transfer_group_id", length = 40)
    public String transferGroupId;

    @Lob
    @Column(name = "images")
    public String images;

    @Column(name = "created_at", nullable = false)
    public Instant createdAt;

    @Column(name = "updated_at", nullable = false)
    public Instant updatedAt;
}
