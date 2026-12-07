package com.jianji.ledger.dto;

import com.jianji.ledger.common.RecordType;
import jakarta.validation.constraints.DecimalMin;
import jakarta.validation.constraints.Digits;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import org.springframework.format.annotation.DateTimeFormat;

import java.math.BigDecimal;
import java.time.Instant;
import java.time.LocalDate;
import java.util.List;

/**
 * 账目相关的请求与响应。
 */
public final class RecordDtos {

    private RecordDtos() {
    }

    public record CreateRecordRequest(
            @NotBlank(message = "请选择记账成员") String memberId,
            @NotBlank(message = "请选择标签") String tagId,
            @NotBlank(message = "请选择账目类型") String type,
            @NotNull(message = "请输入金额")
            @DecimalMin(value = "0.01", message = "金额需大于 0")
            @Digits(integer = 12, fraction = 2, message = "金额最多两位小数")
            BigDecimal amount,
            @NotNull(message = "请选择记账日期") LocalDate date,
            @Size(max = 200, message = "备注最多 200 个字") String note,
            @Size(max = 9, message = "最多上传 9 张图片") List<String> images) {
    }

    /**
     * 编辑账目：全部字段可选，只更新传入的字段（PATCH 语义）。
     */
    public record UpdateRecordRequest(
            String memberId,
            String tagId,
            String type,
            @DecimalMin(value = "0.01", message = "金额需大于 0")
            @Digits(integer = 12, fraction = 2, message = "金额最多两位小数")
            BigDecimal amount,
            LocalDate date,
            @Size(max = 200, message = "备注最多 200 个字") String note,
            @Size(max = 9, message = "最多上传 9 张图片") List<String> images) {
    }

    /**
     * 内部转账请求：把一笔钱转给同家庭的另一位成员，保存后生成两条账目（本人出账、对方入账）。
     */
    public record TransferRequest(
            @NotBlank(message = "请选择转账人") String toMemberId,
            @NotNull(message = "请输入金额")
            @DecimalMin(value = "0.01", message = "金额需大于 0")
            @Digits(integer = 12, fraction = 2, message = "金额最多两位小数")
            BigDecimal amount,
            @NotNull(message = "请选择转账日期") LocalDate date,
            @Size(max = 200, message = "备注最多 200 个字") String note,
            @Size(max = 9, message = "最多上传 9 张图片") List<String> images) {
    }

    /**
     * 账目筛选条件，同时用于列表查询与统计。空字段表示不限制。
     */
    public record RecordFilter(String type,
                               String memberId,
                               String tagId,
                               String range,
                               String month,
                               String year,
                               @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate from,
                               @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate to,
                               String keyword) {

        public static RecordFilter empty() {
            return new RecordFilter(null, null, null, null, null, null, null, null, null);
        }

        public RecordType typeOrNull() {
            return RecordType.fromCode(type);
        }
    }

    public record RecordResponse(String id,
                                 String familyId,
                                 String memberId,
                                 String memberName,
                                 String tagId,
                                 String tagName,
                                 String tagIcon,
                                 String tagColor,
                                 String type,
                                 BigDecimal amount,
                                 LocalDate date,
                                 String note,
                                 List<String> images,
                                 String transferGroupId,
                                 Instant createdAt) {
    }

    /**
     * 日历打点：某一天有几笔账。
     */
    public record DateCountResponse(LocalDate date, long count) {
    }
}
