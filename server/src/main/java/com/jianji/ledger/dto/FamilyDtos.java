package com.jianji.ledger.dto;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

import java.time.Instant;

/**
 * 家庭与成员相关的请求与响应。
 */
public final class FamilyDtos {

    private FamilyDtos() {
    }

    public record FamilyNameRequest(
            @NotBlank(message = "请填写家庭名称")
            @Size(max = 24, message = "家庭名称最多 24 个字")
            String name) {
    }

    public record JoinFamilyRequest(@NotBlank(message = "请输入邀请码") String inviteCode) {
    }

    public record FamilyResponse(String id,
                                 String name,
                                 String ownerId,
                                 String ownerName,
                                 String inviteCode,
                                 int memberCount,
                                 long recordCount,
                                 String myRole,
                                 Instant createdAt) {
    }

    public record MemberResponse(String id,
                                 String familyId,
                                 String userId,
                                 String displayName,
                                 String role,
                                 Instant joinedAt) {
    }
}
