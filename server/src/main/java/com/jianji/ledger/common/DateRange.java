package com.jianji.ledger.common;

import java.time.LocalDate;
import java.time.YearMonth;

/**
 * 闭区间日期范围，两端可为空表示不限。
 *
 * <p>上界一律取自然月末／年末而不是「今天」：用户预记未来日期时，
 * 新账目不会因为落在今天之后而在统计中消失。</p>
 */
public record DateRange(LocalDate from, LocalDate to) {

    public DateRange {
        if (from != null && to != null && from.isAfter(to)) {
            throw ApiException.badRequest("开始日期不能晚于结束日期");
        }
    }

    public static DateRange unbounded() {
        return new DateRange(null, null);
    }

    public static DateRange ofMonth(YearMonth month) {
        return new DateRange(month.atDay(1), month.atEndOfMonth());
    }

    public static DateRange ofYear(int year) {
        return new DateRange(LocalDate.of(year, 1, 1), LocalDate.of(year, 12, 31));
    }

    /**
     * 截止 {@code end} 当月末，向前覆盖 {@code months} 个自然月（含 end 所在月）。
     */
    public static DateRange lastMonths(YearMonth end, int months) {
        if (months < 1) {
            throw ApiException.badRequest("统计月数必须大于 0");
        }
        return new DateRange(end.minusMonths(months - 1L).atDay(1), end.atEndOfMonth());
    }

    public static DateRange custom(LocalDate from, LocalDate to) {
        return new DateRange(from, to);
    }

    public boolean contains(LocalDate date) {
        if (date == null) {
            return false;
        }
        return (from == null || !date.isBefore(from)) && (to == null || !date.isAfter(to));
    }
}
