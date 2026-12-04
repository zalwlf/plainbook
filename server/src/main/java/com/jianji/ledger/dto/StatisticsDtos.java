package com.jianji.ledger.dto;

import java.math.BigDecimal;
import java.util.List;

/**
 * 统计相关的响应。口径：标签按金额降序，成员按笔数降序，比率保留四位小数。
 */
public final class StatisticsDtos {

    private StatisticsDtos() {
    }

    public record SummaryResponse(BigDecimal income, BigDecimal expense, BigDecimal net, long count) {
    }

    public record TagStatResponse(String tagId,
                                  String name,
                                  String icon,
                                  String color,
                                  BigDecimal value,
                                  BigDecimal ratio,
                                  long count) {
    }

    public record MemberStatResponse(String memberId,
                                     String displayName,
                                     String role,
                                     BigDecimal income,
                                     BigDecimal expense,
                                     BigDecimal net,
                                     long count) {
    }

    public record MonthlyStatResponse(String month,
                                      BigDecimal income,
                                      BigDecimal expense,
                                      BigDecimal net) {
    }

    public record MemberTagStatResponse(String memberId,
                                        String tagId,
                                        String name,
                                        String icon,
                                        String color,
                                        BigDecimal income,
                                        BigDecimal expense,
                                        BigDecimal net,
                                        BigDecimal value,
                                        long count) {
    }

    /** 收支构成：支出侧与收入侧各一份按标签聚合的列表（环形图数据源）。 */
    public record CompositionResponse(List<TagStatResponse> expense,
                                      List<TagStatResponse> income) {
    }
}
