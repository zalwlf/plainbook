package com.jianji.ledger.controller;

import com.jianji.ledger.dto.CommonDtos.PageResponse;
import com.jianji.ledger.dto.RecordDtos.CreateRecordRequest;
import com.jianji.ledger.dto.RecordDtos.DateCountResponse;
import com.jianji.ledger.dto.RecordDtos.RecordFilter;
import com.jianji.ledger.dto.RecordDtos.RecordResponse;
import com.jianji.ledger.dto.RecordDtos.TransferRequest;
import com.jianji.ledger.dto.RecordDtos.UpdateRecordRequest;
import com.jianji.ledger.service.RecordService;
import jakarta.validation.Valid;
import org.springframework.format.annotation.DateTimeFormat;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.ModelAttribute;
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
import java.time.LocalDate;
import java.util.List;

/**
 * 账目接口。
 */
@RestController
@RequestMapping("/api/v1")
public class RecordController {

    private final RecordService recordService;

    public RecordController(RecordService recordService) {
        this.recordService = recordService;
    }

    @GetMapping("/families/{familyId}/records")
    public PageResponse<RecordResponse> search(@AuthenticationPrincipal Jwt jwt,
                                               @PathVariable String familyId,
                                               @ModelAttribute RecordFilter filter,
                                               @RequestParam(defaultValue = "1") int page,
                                               @RequestParam(defaultValue = "20") int size) {
        return recordService.search(jwt.getSubject(), familyId, filter, page, size);
    }

    /**
     * 日历打点：返回区间内「有账的日期 + 当日笔数」，不返回明细，一天一行。
     */
    @GetMapping("/families/{familyId}/records/calendar")
    public List<DateCountResponse> calendar(@AuthenticationPrincipal Jwt jwt,
                                            @PathVariable String familyId,
                                            @RequestParam(required = false)
                                            @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate from,
                                            @RequestParam(required = false)
                                            @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate to) {
        return recordService.countsByDate(jwt.getSubject(), familyId,
                from == null ? LocalDate.of(1970, 1, 1) : from,
                to == null ? LocalDate.of(2999, 12, 31) : to);
    }

    @PostMapping("/families/{familyId}/records")
    public ResponseEntity<RecordResponse> create(@AuthenticationPrincipal Jwt jwt,
                                                 @PathVariable String familyId,
                                                 @Valid @RequestBody CreateRecordRequest request) {
        RecordResponse created = recordService.create(jwt.getSubject(), familyId, request);
        URI location = ServletUriComponentsBuilder.fromCurrentRequest()
                .path("/{id}").buildAndExpand(created.id()).toUri();
        return ResponseEntity.created(location).body(created);
    }

    /**
     * 内部转账：一次提交生成两条账目（本人出账、对方入账），返回成对结果。
     */
    @PostMapping("/families/{familyId}/transfers")
    public ResponseEntity<List<RecordResponse>> transfer(@AuthenticationPrincipal Jwt jwt,
                                                         @PathVariable String familyId,
                                                         @Valid @RequestBody TransferRequest request) {
        List<RecordResponse> created = recordService.createTransfer(jwt.getSubject(), familyId, request);
        URI location = ServletUriComponentsBuilder.fromCurrentContextPath()
                .path("/api/v1/records/{id}").buildAndExpand(created.get(0).id()).toUri();
        return ResponseEntity.created(location).body(created);
    }

    @GetMapping("/records/{recordId}")
    public RecordResponse get(@AuthenticationPrincipal Jwt jwt, @PathVariable String recordId) {
        return recordService.get(jwt.getSubject(), recordId);
    }

    @PatchMapping("/records/{recordId}")
    public RecordResponse update(@AuthenticationPrincipal Jwt jwt,
                                 @PathVariable String recordId,
                                 @Valid @RequestBody UpdateRecordRequest request) {
        return recordService.update(jwt.getSubject(), recordId, request);
    }

    @DeleteMapping("/records/{recordId}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void delete(@AuthenticationPrincipal Jwt jwt, @PathVariable String recordId) {
        recordService.delete(jwt.getSubject(), recordId);
    }
}
