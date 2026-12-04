package com.jianji.ledger.service;

import com.jianji.ledger.common.ApiException;
import com.jianji.ledger.common.Ids;
import com.jianji.ledger.common.PresetTags;
import com.jianji.ledger.common.RecordType;
import com.jianji.ledger.dto.Mappers;
import com.jianji.ledger.dto.TagDtos.CreateTagRequest;
import com.jianji.ledger.dto.TagDtos.TagResponse;
import com.jianji.ledger.dto.TagDtos.UpdateTagRequest;
import com.jianji.ledger.entity.TagEntity;
import com.jianji.ledger.mapper.LedgerRecordMapper;
import com.jianji.ledger.mapper.TagMapper;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Instant;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

/**
 * 标签：按家庭隔离维护收入／支出标签。
 */
@Service
public class TagService {

    private final TagMapper tagMapper;
    private final LedgerRecordMapper recordMapper;
    private final FamilyGuard guard;

    public TagService(TagMapper tagMapper, LedgerRecordMapper recordMapper, FamilyGuard guard) {
        this.tagMapper = tagMapper;
        this.recordMapper = recordMapper;
        this.guard = guard;
    }

    public List<TagResponse> list(String userId, String familyId, RecordType type) {
        guard.requireMember(familyId, userId);
        List<TagEntity> tags = type == null
                ? tagMapper.findByFamilyId(familyId)
                : tagMapper.findByFamilyIdAndType(familyId, type);
        /* 一次分组查出每个标签的引用笔数，避免按标签逐条 count */
        Map<String, Long> usage = new HashMap<>();
        recordMapper.countGroupByTag(familyId)
                .forEach(row -> usage.put(row.getTagId(), row.getCount()));
        return tags.stream()
                .map(tag -> Mappers.tag(tag, usage.getOrDefault(tag.id, 0L)))
                .toList();
    }

    @Transactional
    public TagResponse create(String userId, String familyId, CreateTagRequest request) {
        guard.requireMember(familyId, userId);
        RecordType type = RecordType.fromCode(request.type());
        if (type == null) {
            throw ApiException.badRequest("请选择标签类型");
        }
        if (tagMapper.existsByFamilyIdAndTypeAndName(familyId, type, request.name())) {
            throw ApiException.conflict("TAG_DUPLICATED", "该家庭此类型下已有同名标签");
        }
        TagEntity tag = new TagEntity();
        tag.id = Ids.next("tag");
        tag.familyId = familyId;
        tag.type = type;
        tag.name = request.name().strip();
        tag.icon = request.icon() == null || request.icon().isBlank() ? "📦" : request.icon();
        tag.color = request.color() == null || request.color().isBlank() ? "#8E8E93" : request.color();
        tag.preset = false;
        tag.createdAt = Instant.now();
        return Mappers.tag(tagMapper.save(tag), 0L);
    }

    @Transactional
    public TagResponse update(String userId, String tagId, UpdateTagRequest request) {
        TagEntity tag = requireTag(tagId);
        guard.requireMember(tag.familyId, userId);

        String targetName = request.name() == null || request.name().isBlank()
                ? tag.name
                : request.name().strip();
        if (tagMapper.existsByFamilyIdAndTypeAndNameAndIdNot(
                tag.familyId, tag.type, targetName, tagId)) {
            throw ApiException.conflict("TAG_DUPLICATED", "该类型下已有同名标签");
        }
        tag.name = targetName;
        if (request.icon() != null && !request.icon().isBlank()) {
            tag.icon = request.icon();
        }
        if (request.color() != null && !request.color().isBlank()) {
            tag.color = request.color();
        }
        return Mappers.tag(tagMapper.save(tag), recordMapper.countByTagId(tag.id));
    }

    @Transactional
    public void delete(String userId, String tagId) {
        TagEntity tag = requireTag(tagId);
        guard.requireMember(tag.familyId, userId);
        if (recordMapper.existsByTagId(tagId)) {
            throw ApiException.conflict("TAG_IN_USE", "该标签已被账目使用，无法删除");
        }
        tagMapper.deleteById(tagId);
    }

    @Transactional
    public int restorePreset(String userId, String familyId) {
        guard.requireMember(familyId, userId);
        int added = 0;
        Instant now = Instant.now();
        for (PresetTags.Preset preset : PresetTags.ALL) {
            if (tagMapper.existsByFamilyIdAndTypeAndName(familyId, preset.type(), preset.name())) {
                continue;
            }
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
            added++;
        }
        return added;
    }

    private TagEntity requireTag(String tagId) {
        return tagMapper.findById(tagId)
                .orElseThrow(() -> ApiException.ofNotFound("标签", tagId));
    }
}
