package com.jianji.ledger.controller;

import com.jianji.ledger.dto.FamilyDtos.FamilyNameRequest;
import com.jianji.ledger.dto.FamilyDtos.FamilyResponse;
import com.jianji.ledger.dto.FamilyDtos.JoinFamilyRequest;
import com.jianji.ledger.dto.FamilyDtos.MemberResponse;
import com.jianji.ledger.service.FamilyService;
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
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.servlet.support.ServletUriComponentsBuilder;

import java.net.URI;
import java.util.List;

/**
 * 家庭与成员接口。
 */
@RestController
@RequestMapping("/api/v1")
public class FamilyController {

    private final FamilyService familyService;

    public FamilyController(FamilyService familyService) {
        this.familyService = familyService;
    }

    @GetMapping("/families")
    public List<FamilyResponse> list(@AuthenticationPrincipal Jwt jwt) {
        return familyService.listMine(jwt.getSubject());
    }

    @PostMapping("/families")
    public ResponseEntity<FamilyResponse> create(@AuthenticationPrincipal Jwt jwt,
                                                 @Valid @RequestBody FamilyNameRequest request) {
        FamilyResponse created = familyService.create(jwt.getSubject(), request.name());
        URI location = ServletUriComponentsBuilder.fromCurrentRequest()
                .path("/{id}").buildAndExpand(created.id()).toUri();
        return ResponseEntity.created(location).body(created);
    }

    @GetMapping("/families/{familyId}")
    public FamilyResponse get(@AuthenticationPrincipal Jwt jwt, @PathVariable String familyId) {
        return familyService.get(jwt.getSubject(), familyId);
    }

    @PatchMapping("/families/{familyId}")
    public FamilyResponse rename(@AuthenticationPrincipal Jwt jwt,
                                 @PathVariable String familyId,
                                 @Valid @RequestBody FamilyNameRequest request) {
        return familyService.rename(jwt.getSubject(), familyId, request.name());
    }

    @DeleteMapping("/families/{familyId}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void dissolve(@AuthenticationPrincipal Jwt jwt, @PathVariable String familyId) {
        familyService.dissolve(jwt.getSubject(), familyId);
    }

    @PostMapping("/families/{familyId}/invite/rotate")
    public FamilyResponse rotateInvite(@AuthenticationPrincipal Jwt jwt, @PathVariable String familyId) {
        return familyService.rotateInviteCode(jwt.getSubject(), familyId);
    }

    @GetMapping("/families/{familyId}/members")
    public List<MemberResponse> members(@AuthenticationPrincipal Jwt jwt, @PathVariable String familyId) {
        return familyService.members(jwt.getSubject(), familyId);
    }

    @DeleteMapping("/families/{familyId}/members/{memberId}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void removeMember(@AuthenticationPrincipal Jwt jwt,
                             @PathVariable String familyId,
                             @PathVariable String memberId) {
        familyService.removeMember(jwt.getSubject(), familyId, memberId);
    }

    @PostMapping("/families/join")
    public FamilyResponse join(@AuthenticationPrincipal Jwt jwt,
                               @Valid @RequestBody JoinFamilyRequest request) {
        return familyService.join(jwt.getSubject(), request.inviteCode());
    }
}
