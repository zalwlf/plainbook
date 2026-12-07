package com.jianji.ledger.dto;

import com.jianji.ledger.common.Json;
import com.jianji.ledger.entity.FamilyEntity;
import com.jianji.ledger.entity.FamilyMemberEntity;
import com.jianji.ledger.entity.LedgerRecordEntity;
import com.jianji.ledger.entity.TagEntity;
import com.jianji.ledger.entity.UserEntity;

/**
 * 实体到响应对象的映射。集中一处，避免各 service 各自拼装导致字段口径漂移。
 */
public final class Mappers {

    private static final String UNKNOWN_TAG_NAME = "已删除标签";
    private static final String UNKNOWN_TAG_ICON = "📦";
    private static final String UNKNOWN_TAG_COLOR = "#8E8E93";

    private Mappers() {
    }

    public static AuthDtos.UserResponse user(UserEntity user) {
        return new AuthDtos.UserResponse(user.id, user.username, user.displayName, user.createdAt);
    }

    public static FamilyDtos.FamilyResponse family(FamilyEntity family, String ownerName,
                                                   int memberCount, long recordCount, String myRole) {
        return new FamilyDtos.FamilyResponse(family.id, family.name, family.ownerId, ownerName,
                family.inviteCode, memberCount, recordCount, myRole, family.createdAt);
    }

    public static FamilyDtos.MemberResponse member(FamilyMemberEntity member) {
        return new FamilyDtos.MemberResponse(member.id, member.familyId, member.userId,
                member.displayName, member.role.code(), member.joinedAt);
    }

    public static TagDtos.TagResponse tag(TagEntity tag) {
        return tag(tag, 0L);
    }

    public static TagDtos.TagResponse tag(TagEntity tag, long usageCount) {
        return new TagDtos.TagResponse(tag.id, tag.familyId, tag.type.code(), tag.name,
                tag.icon, tag.color, tag.preset, usageCount);
    }

    public static RecordDtos.RecordResponse record(LedgerRecordEntity record,
                                                   String memberName,
                                                   TagEntity tag) {
        return new RecordDtos.RecordResponse(
                record.id,
                record.familyId,
                record.memberId,
                memberName,
                record.tagId,
                tag == null ? UNKNOWN_TAG_NAME : tag.name,
                tag == null ? UNKNOWN_TAG_ICON : tag.icon,
                tag == null ? UNKNOWN_TAG_COLOR : tag.color,
                record.type.code(),
                record.amount,
                record.occurredOn,
                record.note,
                Json.readList(record.images),
                record.transferGroupId,
                record.createdAt);
    }
}
