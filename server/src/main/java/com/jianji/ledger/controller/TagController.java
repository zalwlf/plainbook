package com.jianji.ledger.controller;

import com.jianji.ledger.common.RecordType;
import com.jianji.ledger.dto.TagDtos.CreateTagRequest;
import com.jianji.ledger.dto.TagDtos.TagResponse;
import com.jianji.ledger.dto.TagDtos.UpdateTagRequest;
import com.jianji.ledger.service.TagService;
import jakarta.validation.Valid;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.servlet.support.ServletUriComponentsBuilder;

import java.net.URI;
import java.util.List;
import java.util.Map;

/**
 * 标签接口。
 */
@RestController
@RequestMapping("/api/v1")
public class TagController {

    private final TagService tagService;

    public TagController(TagService tagService) {
        this.tagService = tagService;
    }

    @GetMapping("/families/{familyId}/tags")
    public List<TagResponse> list(@AuthenticationPrincipal Jwt jwt,
                                  @PathVariable String familyId,
                                  @RequestParam(required = false) String type) {
        return tagService.list(jwt.getSubject(), familyId, RecordType.fromCode(type));
    }

    @PostMapping("/families/{familyId}/tags")
    public ResponseEntity<TagResponse> create(@AuthenticationPrincipal Jwt jwt,
                                              @PathVariable String familyId,
                                              @Valid @RequestBody CreateTagRequest request) {
        TagResponse created = tagService.create(jwt.getSubject(), familyId, request);
        URI location = ServletUriComponentsBuilder.fromCurrentRequest()
                .path("/{id}").buildAndExpand(created.id()).toUri();
        return ResponseEntity.created(location).body(created);
    }

    @PatchMapping("/tags/{tagId}")
    public TagResponse update(@AuthenticationPrincipal Jwt jwt,
                              @PathVariable String tagId,
                              @Valid @RequestBody UpdateTagRequest request) {
        return tagService.update(jwt.getSubject(), tagId, request);
    }

    @DeleteMapping("/tags/{tagId}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void delete(@AuthenticationPrincipal Jwt jwt, @PathVariable String tagId) {
        tagService.delete(jwt.getSubject(), tagId);
    }

    @PostMapping("/families/{familyId}/tags/restore-preset")
    public Map<String, Integer> restorePreset(@AuthenticationPrincipal Jwt jwt,
                                              @PathVariable String familyId) {
        return Map.of("added", tagService.restorePreset(jwt.getSubject(), familyId));
    }
}
