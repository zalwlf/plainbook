package com.jianji.ledger.service;

import com.jianji.ledger.common.ApiException;
import com.jianji.ledger.common.Ids;
import com.jianji.ledger.common.InviteCodes;
import com.jianji.ledger.common.MemberRole;
import com.jianji.ledger.common.PresetTags;
import com.jianji.ledger.dto.FamilyDtos.FamilyResponse;
import com.jianji.ledger.dto.FamilyDtos.MemberResponse;
import com.jianji.ledger.dto.Mappers;
import com.jianji.ledger.entity.FamilyEntity;
import com.jianji.ledger.entity.FamilyMemberEntity;
import com.jianji.ledger.entity.TagEntity;
import com.jianji.ledger.entity.UserEntity;
import com.jianji.ledger.mapper.FamilyMapper;
import com.jianji.ledger.mapper.FamilyMemberMapper;
import com.jianji.ledger.mapper.LedgerRecordMapper;
import com.jianji.ledger.mapper.TagMapper;
import com.jianji.ledger.mapper.UserMapper;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Instant;
import java.util.List;

/**
 * 家庭：创建、加入、改名、解散、邀请码轮换、成员管理。
 */
@Service
public class FamilyService {

    private static final int MAX_FAMILIES_PER_USER = 5;
    private static final int INVITE_CODE_RETRY = 24;

    private final FamilyMapper familyMapper;
    private final FamilyMemberMapper memberMapper;
    private final TagMapper tagMapper;
    private final LedgerRecordMapper recordMapper;
    private final UserMapper userMapper;
    private final FamilyGuard guard;

    public FamilyService(FamilyMapper familyMapper,
                         FamilyMemberMapper memberMapper,
                         TagMapper tagMapper,
                         LedgerRecordMapper recordMapper,
                         UserMapper userMapper,
                         FamilyGuard guard) {
        this.familyMapper = familyMapper;
        this.memberMapper = memberMapper;
        this.tagMapper = tagMapper;
        this.recordMapper = recordMapper;
        this.userMapper = userMapper;
        this.guard = guard;
    }

    public List<FamilyResponse> listMine(String userId) {
        return familyMapper.findAllByMemberUserId(userId).stream()
                .map(family -> toResponse(family, userId))
                .toList();
    }

    @Transactional
    public FamilyResponse create(String userId, String name) {
        UserEntity user = requireUser(userId);
        if (familyMapper.countByOwnerId(userId) >= MAX_FAMILIES_PER_USER) {
            throw ApiException.conflict("FAMILY_LIMIT",
                    "每个账号最多创建 " + MAX_FAMILIES_PER_USER + " 个家庭");
        }
        Instant now = Instant.now();

        FamilyEntity family = new FamilyEntity();
        family.id = Ids.next("fam");
        family.ownerId = userId;
        family.name = name.strip();
        family.inviteCode = nextUniqueInviteCode();
        family.createdAt = now;
        family.updatedAt = now;
        familyMapper.save(family);

        FamilyMemberEntity owner = newMember(family.id, userId, user.displayName, MemberRole.OWNER, now);
        memberMapper.save(owner);
        seedPresetTags(family.id, now);

        return Mappers.family(family, user.displayName, 1, 0L, MemberRole.OWNER.code());
    }

    public FamilyResponse get(String userId, String familyId) {
        guard.requireMember(familyId, userId);
        return toResponse(guard.requireFamily(familyId), userId);
    }

    @Transactional
    public FamilyResponse join(String userId, String inviteCode) {
        String code = InviteCodes.normalize(inviteCode);
        FamilyEntity family = familyMapper.findByInviteCode(code)
                .orElseThrow(() -> ApiException.notFound("邀请码无效，请向家庭创建者确认"));
        if (memberMapper.existsByFamilyIdAndUserId(family.id, userId)) {
            throw ApiException.conflict("ALREADY_MEMBER", "你已经在这个家庭中了");
        }
        UserEntity user = requireUser(userId);
        memberMapper.save(newMember(family.id, userId, user.displayName, MemberRole.MEMBER, Instant.now()));
        return toResponse(family, userId);
    }

    @Transactional
    public FamilyResponse rename(String userId, String familyId, String name) {
        guard.requireOwner(familyId, userId);
        FamilyEntity family = guard.requireFamily(familyId);
        family.name = name.strip();
        family.updatedAt = Instant.now();
        familyMapper.save(family);
        return toResponse(family, userId);
    }

    @Transactional
    public FamilyResponse rotateInviteCode(String userId, String familyId) {
        guard.requireOwner(familyId, userId);
        FamilyEntity family = guard.requireFamily(familyId);
        family.inviteCode = nextUniqueInviteCode();
        family.updatedAt = Instant.now();
        familyMapper.save(family);
        return toResponse(family, userId);
    }

    @Transactional
    public void dissolve(String userId, String familyId) {
        guard.requireOwner(familyId, userId);
        recordMapper.deleteByFamilyId(familyId);
        tagMapper.deleteByFamilyId(familyId);
        memberMapper.deleteByFamilyId(familyId);
        familyMapper.deleteById(familyId);
    }

    public List<MemberResponse> members(String userId, String familyId) {
        guard.requireMember(familyId, userId);
        return memberMapper.findByFamilyId(familyId).stream()
                .map(Mappers::member)
                .toList();
    }

    @Transactional
    public void removeMember(String userId, String familyId, String memberId) {
        guard.requireOwner(familyId, userId);
        FamilyMemberEntity target = guard.requireMemberById(familyId, memberId);
        if (target.isOwner()) {
            throw ApiException.badRequest("家庭创建者不能被移除");
        }
        if (recordMapper.existsByMemberId(memberId)) {
            throw ApiException.conflict("MEMBER_HAS_RECORDS", "该成员已有账目，请先处理相关记录");
        }
        memberMapper.deleteById(memberId);
    }

    private FamilyResponse toResponse(FamilyEntity family, String userId) {
        String ownerName = userMapper.findById(family.ownerId)
                .map(user -> user.displayName)
                .orElse("已注销账号");
        List<FamilyMemberEntity> members = memberMapper.findByFamilyId(family.id);
        String myRole = members.stream()
                .filter(member -> member.userId.equals(userId))
                .map(member -> member.role.code())
                .findFirst()
                .orElse(null);
        long recordCount = recordMapper.countByFamilyId(family.id);
        return Mappers.family(family, ownerName, members.size(), recordCount, myRole);
    }

    private UserEntity requireUser(String userId) {
        return userMapper.findById(userId)
                .orElseThrow(() -> ApiException.ofNotFound("账号", userId));
    }

    private FamilyMemberEntity newMember(String familyId, String userId, String displayName,
                                         MemberRole role, Instant now) {
        FamilyMemberEntity member = new FamilyMemberEntity();
        member.id = Ids.next("mem");
        member.familyId = familyId;
        member.userId = userId;
        member.displayName = displayName;
        member.role = role;
        member.joinedAt = now;
        return member;
    }

    private String nextUniqueInviteCode() {
        for (int attempt = 0; attempt < INVITE_CODE_RETRY; attempt++) {
            String code = InviteCodes.generate();
            if (!familyMapper.existsByInviteCode(code)) {
                return code;
            }
        }
        throw new IllegalStateException("邀请码生成失败，请重试");
    }

    private void seedPresetTags(String familyId, Instant now) {
        for (PresetTags.Preset preset : PresetTags.ALL) {
            TagEntity tag = new TagEntity();
            tag.id = Ids.next("tag");
            tag.familyId = familyId;
            tag.type = preset.type();
            tag.name = preset.name();
            tag.icon = preset.icon();
            tag.color = preset.color();
            tag.preset = true;
            tag.createdAt = now;
            tagMapper.save(tag);
        }
    }
}
