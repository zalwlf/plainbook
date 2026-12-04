package com.jianji.ledger.service;

import com.jianji.ledger.common.ApiException;
import com.jianji.ledger.common.DateRange;
import com.jianji.ledger.common.RecordType;
import com.jianji.ledger.dto.RecordDtos.RecordFilter;

import java.time.LocalDate;
import java.time.YearMonth;
import java.time.format.DateTimeParseException;
import java.util.Locale;

/**
 * 账目检索条件。空字段表示不限制。
 *
 * <p>区间口径与前端一致：默认近三个月；上界取自然月末，允许预记未来日期。</p>
 */
public record RecordQuery(RecordType type,
                          String memberId,
                          String tagId,
                          DateRange range,
                          String keyword) {

    private static final String DEFAULT_RANGE = "quarter";

    public static RecordQuery from(RecordFilter filter) {
        RecordFilter source = filter == null ? RecordFilter.empty() : filter;
        return new RecordQuery(
                RecordType.fromCode(source.type()),
                blankToNull(source.memberId()),
                blankToNull(source.tagId()),
                resolveRange(source, LocalDate.now()),
                blankToNull(source.keyword()));
    }

    public static RecordQuery all() {
        return new RecordQuery(null, null, null, DateRange.unbounded(), null);
    }

    private static DateRange resolveRange(RecordFilter filter, LocalDate today) {
        String range = filter.range() == null || filter.range().isBlank()
                ? DEFAULT_RANGE
                : filter.range().strip();
        YearMonth current = YearMonth.from(today);
        return switch (range) {
            case "all" -> DateRange.unbounded();
            case "month" -> DateRange.ofMonth(current);
            case "quarter" -> DateRange.lastMonths(current, 3);
            case "year" -> DateRange.ofYear(today.getYear());
            case "monthpick" -> DateRange.ofMonth(parseMonth(filter.month(), current));
            case "yearpick" -> DateRange.ofYear(parseYear(filter.year(), today.getYear()));
            case "custom" -> DateRange.custom(filter.from(), filter.to());
            default -> DateRange.ofMonth(current);
        };
    }

    private static YearMonth parseMonth(String value, YearMonth fallback) {
        if (value == null || value.isBlank()) {
            return fallback;
        }
        try {
            return YearMonth.parse(value.strip());
        } catch (DateTimeParseException e) {
            throw ApiException.badRequest("月份格式应为 yyyy-MM：" + value);
        }
    }

    private static int parseYear(String value, int fallback) {
        if (value == null || value.isBlank()) {
            return fallback;
        }
        try {
            return Integer.parseInt(value.strip());
        } catch (NumberFormatException e) {
            throw ApiException.badRequest("年份格式不正确：" + value);
        }
    }

    private static String blankToNull(String value) {
        return value == null || value.isBlank() || "all".equalsIgnoreCase(value) ? null : value.strip();
    }

    public String keywordLike() {
        return "%" + keyword.toLowerCase(Locale.ROOT) + "%";
    }
}
