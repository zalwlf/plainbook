package com.jianji.ledger.service;

import com.jianji.ledger.common.ApiException;
import com.jianji.ledger.entity.FamilyEntity;
import com.jianji.ledger.entity.FamilyMemberEntity;
import com.jianji.ledger.mapper.FamilyMapper;
import com.jianji.ledger.mapper.FamilyMemberMapper;
import org.springframework.stereotype.Component;

/**
 * 家庭访问守卫：集中处理「家庭是否存在」「是否为成员」「是否为创建者」三类判定，
 * 避免各 service 重复拼装权限逻辑。
 */
@Component
public class FamilyGuard {

    private final FamilyMapper familyMapper;
    private final FamilyMemberMapper memberMapper;

    public FamilyGuard(FamilyMapper familyMapper, FamilyMemberMapper memberMapper) {
        this.familyMapper = familyMapper;
        this.memberMapper = memberMapper;
    }

    public FamilyEntity requireFamily(String familyId) {
        return familyMapper.findById(familyId)
                .orElseThrow(() -> ApiException.ofNotFound("家庭", familyId));
    }

    /**
     * 先判家庭存在（404），再判成员身份（403）。
     */
    public FamilyMemberEntity requireMember(String familyId, String userId) {
        requireFamily(familyId);
        return memberMapper.findByFamilyIdAndUserId(familyId, userId)
                .orElseThrow(() -> ApiException.forbidden("你不是该家庭的成员"));
    }

    public FamilyMemberEntity requireMemberById(String familyId, String memberId) {
        FamilyMemberEntity member = memberMapper.findById(memberId)
                .orElseThrow(() -> ApiException.ofNotFound("家庭成员", memberId));
        if (!member.familyId.equals(familyId)) {
            throw ApiException.ofNotFound("家庭成员", memberId);
        }
        return member;
    }

    public FamilyMemberEntity requireOwner(String familyId, String userId) {
        FamilyMemberEntity member = requireMember(familyId, userId);
        if (!member.isOwner()) {
            throw ApiException.forbidden("只有家庭创建者可以执行该操作");
        }
        return member;
    }
}
