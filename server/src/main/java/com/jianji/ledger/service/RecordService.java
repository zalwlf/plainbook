package com.jianji.ledger.service;

import com.jianji.ledger.common.ApiException;
import com.jianji.ledger.common.Ids;
import com.jianji.ledger.common.Json;
import com.jianji.ledger.common.RecordType;
import com.jianji.ledger.dto.CommonDtos.PageResponse;
import com.jianji.ledger.dto.Mappers;
import com.jianji.ledger.dto.RecordDtos.CreateRecordRequest;
import com.jianji.ledger.dto.RecordDtos.DateCountResponse;
import com.jianji.ledger.dto.RecordDtos.RecordFilter;
import com.jianji.ledger.dto.RecordDtos.RecordResponse;
import com.jianji.ledger.dto.RecordDtos.TransferRequest;
import com.jianji.ledger.dto.RecordDtos.UpdateRecordRequest;
import com.jianji.ledger.entity.FamilyMemberEntity;
import com.jianji.ledger.entity.LedgerRecordEntity;
import com.jianji.ledger.entity.TagEntity;
import com.jianji.ledger.mapper.FamilyMemberMapper;
import com.jianji.ledger.mapper.LedgerRecordMapper;
import com.jianji.ledger.mapper.TagMapper;
import jakarta.persistence.criteria.Predicate;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Sort;
import org.springframework.data.jpa.domain.Specification;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.Instant;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.function.Function;
import java.util.stream.Collectors;

/**
 * 账目：记账、查看、删除、条件检索。
 */
@Service
public class RecordService {

    private static final int MAX_PAGE_SIZE = 500;
    private static final int DEFAULT_PAGE_SIZE = 20;
    private static final int NOTE_MAX = 200;
    private static final int IMAGES_MAX = 9;

    private final LedgerRecordMapper recordMapper;
    private final FamilyMemberMapper memberMapper;
    private final TagMapper tagMapper;
    private final FamilyGuard guard;

    public RecordService(LedgerRecordMapper recordMapper,
                         FamilyMemberMapper memberMapper,
                         TagMapper tagMapper,
                         FamilyGuard guard) {
        this.recordMapper = recordMapper;
        this.memberMapper = memberMapper;
        this.tagMapper = tagMapper;
        this.guard = guard;
    }

    @Transactional
    public RecordResponse create(String userId, String familyId, CreateRecordRequest request) {
        guard.requireMember(familyId, userId);

        var type = com.jianji.ledger.common.RecordType.fromCode(request.type());
        if (type == null) {
            throw ApiException.badRequest("请选择账目类型");
        }
        FamilyMemberEntity member = guard.requireMemberById(familyId, request.memberId());
        TagEntity tag = tagMapper.findById(request.tagId())
                .filter(candidate -> candidate.familyId.equals(familyId))
                .orElseThrow(() -> ApiException.ofNotFound("标签", request.tagId()));
        if (tag.type != type) {
            throw ApiException.badRequest("标签类型与账目类型不一致");
        }

        BigDecimal amount = request.amount().setScale(2, RoundingMode.HALF_UP);
        if (amount.signum() <= 0) {
            throw ApiException.badRequest("请输入有效金额");
        }
        String note = request.note() == null ? "" : request.note().strip();
        if (note.codePointCount(0, note.length()) > NOTE_MAX) {
            throw ApiException.badRequest("备注最多 " + NOTE_MAX + " 个字");
        }
        List<String> images = request.images() == null ? List.of() : List.copyOf(request.images());
        if (images.size() > IMAGES_MAX) {
            throw ApiException.badRequest("最多上传 " + IMAGES_MAX + " 张图片");
        }
        LocalDate occurredOn = request.date() == null ? LocalDate.now() : request.date();
        Instant now = Instant.now();

        LedgerRecordEntity record = new LedgerRecordEntity();
        record.id = Ids.next("rec");
        record.familyId = familyId;
        record.memberId = member.id;
        record.tagId = tag.id;
        record.type = type;
        record.amount = amount;
        record.occurredOn = occurredOn;
        record.note = note;
        record.images = Json.write(images);
        record.createdAt = now;
        record.updatedAt = now;
        recordMapper.save(record);

        return Mappers.record(record, member.displayName, tag);
    }

    /**
     * 内部转账：本人记一笔支出（钱转出去），对方记一笔收入（钱转进来），两笔共用同一
     * transferGroupId 便于成对展示。转账标签（支出「转账」/ 收入「收款」）按家庭惰性创建。
     */
    @Transactional
    public List<RecordResponse> createTransfer(String userId, String familyId, TransferRequest request) {
        FamilyMemberEntity self = guard.requireMember(familyId, userId);
        FamilyMemberEntity counterpart = guard.requireMemberById(familyId, request.toMemberId());
        if (counterpart.id.equals(self.id)) {
            throw ApiException.badRequest("转账人不能选择自己");
        }

        BigDecimal amount = request.amount().setScale(2, RoundingMode.HALF_UP);
        if (amount.signum() <= 0) {
            throw ApiException.badRequest("请输入有效金额");
        }
        String note = request.note() == null ? "" : request.note().strip();
        if (note.codePointCount(0, note.length()) > NOTE_MAX) {
            throw ApiException.badRequest("备注最多 " + NOTE_MAX + " 个字");
        }
        List<String> images = request.images() == null ? List.of() : List.copyOf(request.images());
        if (images.size() > IMAGES_MAX) {
            throw ApiException.badRequest("最多上传 " + IMAGES_MAX + " 张图片");
        }
        LocalDate occurredOn = request.date() == null ? LocalDate.now() : request.date();
        Instant now = Instant.now();

        TagEntity outTag = requireTransferTag(familyId, RecordType.EXPENSE, "转账", "💸", "#FF9500");
        TagEntity inTag = requireTransferTag(familyId, RecordType.INCOME, "收款", "💰", "#34C759");

        String groupId = Ids.next("trf");

        LedgerRecordEntity out = new LedgerRecordEntity();
        out.id = Ids.next("rec");
        out.familyId = familyId;
        out.memberId = self.id;
        out.tagId = outTag.id;
        out.type = RecordType.EXPENSE;
        out.amount = amount;
        out.occurredOn = occurredOn;
        out.note = transferNote("转账给 " + counterpart.displayName, note);
        out.transferGroupId = groupId;
        out.images = Json.write(images);
        out.createdAt = now;
        out.updatedAt = now;
        recordMapper.save(out);

        LedgerRecordEntity in = new LedgerRecordEntity();
        in.id = Ids.next("rec");
        in.familyId = familyId;
        in.memberId = counterpart.id;
        in.tagId = inTag.id;
        in.type = RecordType.INCOME;
        in.amount = amount;
        in.occurredOn = occurredOn;
        in.note = transferNote("收到 " + self.displayName + " 的转账", note);
        in.transferGroupId = groupId;
        in.images = Json.write(images);
        in.createdAt = now;
        in.updatedAt = now;
        recordMapper.save(in);

        return List.of(
                Mappers.record(out, self.displayName, outTag),
                Mappers.record(in, counterpart.displayName, inTag));
    }

    private static String transferNote(String prefix, String note) {
        return note.isEmpty() ? prefix : prefix + "：" + note;
    }

    /**
     * 取家庭的转账专用标签，不存在则创建（家庭 + 类型 + 名称 唯一，惰性创建并发安全依赖唯一约束）。
     */
    private TagEntity requireTransferTag(String familyId, RecordType type, String name, String icon, String color) {
        return tagMapper.findByFamilyId(familyId).stream()
                .filter(tag -> tag.type == type && tag.name.equals(name))
                .findFirst()
                .orElseGet(() -> {
                    TagEntity tag = new TagEntity();
                    tag.id = Ids.next("tag");
                    tag.familyId = familyId;
                    tag.type = type;
                    tag.name = name;
                    tag.icon = icon;
                    tag.color = color;
                    tag.preset = false;
                    tag.createdAt = Instant.now();
                    return tagMapper.save(tag);
                });
    }

    public RecordResponse get(String userId, String recordId) {
        LedgerRecordEntity record = requireRecord(recordId);
        guard.requireMember(record.familyId, userId);
        String memberName = memberMapper.findById(record.memberId)
                .map(member -> member.displayName)
                .orElse("已移除成员");
        TagEntity tag = tagMapper.findById(record.tagId).orElse(null);
        return Mappers.record(record, memberName, tag);
    }

    /**
     * 编辑账目：只更新传入的字段。仅记账人本人可编辑（含归属），类型与标签必须一致，标签必须属于该家庭。
     */
    @Transactional
    public RecordResponse update(String userId, String recordId, UpdateRecordRequest request) {
        LedgerRecordEntity record = requireRecord(recordId);
        FamilyMemberEntity self = guard.requireMember(record.familyId, userId);
        if (!record.memberId.equals(self.id)) {
            throw ApiException.forbidden("只能修改自己记的账目");
        }

        RecordType type = request.type() == null ? record.type
                : com.jianji.ledger.common.RecordType.fromCode(request.type());
        if (type == null) {
            throw ApiException.badRequest("请选择账目类型");
        }
        String memberId = request.memberId() == null ? record.memberId : request.memberId();
        FamilyMemberEntity member = guard.requireMemberById(record.familyId, memberId);
        if (!member.id.equals(self.id)) {
            throw ApiException.badRequest("账目归属不能改到其他成员名下");
        }
        String tagId = request.tagId() == null ? record.tagId : request.tagId();
        TagEntity tag = tagMapper.findById(tagId)
                .filter(candidate -> candidate.familyId.equals(record.familyId))
                .orElseThrow(() -> ApiException.ofNotFound("标签", tagId));
        if (tag.type != type) {
            throw ApiException.badRequest("标签类型与账目类型不一致");
        }

        BigDecimal amount = request.amount() == null ? record.amount
                : request.amount().setScale(2, RoundingMode.HALF_UP);
        if (amount.signum() <= 0) {
            throw ApiException.badRequest("请输入有效金额");
        }

        if (request.note() != null) {
            String note = request.note().strip();
            if (note.codePointCount(0, note.length()) > NOTE_MAX) {
                throw ApiException.badRequest("备注最多 " + NOTE_MAX + " 个字");
            }
            record.note = note;
        }
        if (request.images() != null) {
            List<String> images = List.copyOf(request.images());
            if (images.size() > IMAGES_MAX) {
                throw ApiException.badRequest("最多上传 " + IMAGES_MAX + " 张图片");
            }
            record.images = Json.write(images);
        }

        record.memberId = member.id;
        record.tagId = tag.id;
        record.type = type;
        record.amount = amount;
        if (request.date() != null) {
            record.occurredOn = request.date();
        }
        record.updatedAt = Instant.now();
        recordMapper.save(record);

        return Mappers.record(record, member.displayName, tag);
    }

    @Transactional
    public void delete(String userId, String recordId) {
        LedgerRecordEntity record = requireRecord(recordId);
        FamilyMemberEntity self = guard.requireMember(record.familyId, userId);
        if (!record.memberId.equals(self.id)) {
            throw ApiException.forbidden("只能删除自己记的账目");
        }
        recordMapper.deleteById(recordId);
    }

    public PageResponse<RecordResponse> search(String userId,
                                               String familyId,
                                               RecordFilter filter,
                                               int page,
                                               int size) {
        guard.requireMember(familyId, userId);
        int safePage = Math.max(page, 1);
        int safeSize = size < 1 ? DEFAULT_PAGE_SIZE : Math.min(size, MAX_PAGE_SIZE);

        RecordQuery query = RecordQuery.from(filter);
        PageRequest pageable = PageRequest.of(safePage - 1, safeSize,
                Sort.by(Sort.Direction.DESC, "occurredOn").and(Sort.by(Sort.Direction.DESC, "createdAt")));
        Page<LedgerRecordEntity> result = recordMapper.findAll(buildSpec(familyId, query), pageable);

        Map<String, FamilyMemberEntity> members = memberMapper.findByFamilyId(familyId).stream()
                .collect(Collectors.toMap(member -> member.id, Function.identity()));
        Map<String, TagEntity> tags = tagMapper.findByFamilyId(familyId).stream()
                .collect(Collectors.toMap(tag -> tag.id, Function.identity()));

        List<RecordResponse> items = result.getContent().stream()
                .map(record -> Mappers.record(record,
                        memberName(members, record.memberId),
                        tags.get(record.tagId)))
                .toList();
        return PageResponse.of(items, safePage, safeSize, result.getTotalElements());
    }

    /**
     * 日历打点：按日汇总笔数。只回有账的日期，一天一行。
     */
    @Transactional(readOnly = true)
    public List<DateCountResponse> countsByDate(String userId,
                                                String familyId,
                                                LocalDate from,
                                                LocalDate to) {
        guard.requireMember(familyId, userId);
        return recordMapper.countGroupByDate(familyId, from, to).stream()
                .map(row -> new DateCountResponse(row.getDate(), row.getCount()))
                .toList();
    }

    private Specification<LedgerRecordEntity> buildSpec(String familyId, RecordQuery query) {        return (root, criteriaQuery, cb) -> {
            List<Predicate> predicates = new ArrayList<>();
            predicates.add(cb.equal(root.get("familyId"), familyId));
            if (query.type() != null) {
                predicates.add(cb.equal(root.get("type"), query.type()));
            }
            if (query.memberId() != null) {
                predicates.add(cb.equal(root.get("memberId"), query.memberId()));
            }
            if (query.tagId() != null) {
                predicates.add(cb.equal(root.get("tagId"), query.tagId()));
            }
            if (query.range().from() != null) {
                predicates.add(cb.greaterThanOrEqualTo(root.get("occurredOn"), query.range().from()));
            }
            if (query.range().to() != null) {
                predicates.add(cb.lessThanOrEqualTo(root.get("occurredOn"), query.range().to()));
            }
            if (query.keyword() != null) {
                Predicate noteLike = cb.like(cb.lower(root.get("note")), query.keywordLike());
                List<String> keywordTagIds = tagMapper.findByFamilyId(familyId).stream()
                        .filter(tag -> tag.name.toLowerCase(Locale.ROOT).contains(
                                query.keyword().toLowerCase(Locale.ROOT)))
                        .map(tag -> tag.id)
                        .toList();
                predicates.add(keywordTagIds.isEmpty()
                        ? noteLike
                        : cb.or(noteLike, root.get("tagId").in(keywordTagIds)));
            }
            return cb.and(predicates.toArray(new Predicate[0]));
        };
    }

    private LedgerRecordEntity requireRecord(String recordId) {
        return recordMapper.findById(recordId)
                .orElseThrow(() -> ApiException.ofNotFound("账目", recordId));
    }

    private static String memberName(Map<String, FamilyMemberEntity> members, String memberId) {
        FamilyMemberEntity member = members.get(memberId);
        return member == null ? "已移除成员" : member.displayName;
    }
}
