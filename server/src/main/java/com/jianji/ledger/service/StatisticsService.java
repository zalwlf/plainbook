package com.jianji.ledger.service;

import com.jianji.ledger.common.ApiException;
import com.jianji.ledger.common.DateRange;
import com.jianji.ledger.common.RecordType;
import com.jianji.ledger.dto.RecordDtos.RecordFilter;
import com.jianji.ledger.dto.StatisticsDtos.CompositionResponse;
import com.jianji.ledger.dto.StatisticsDtos.MemberStatResponse;
import com.jianji.ledger.dto.StatisticsDtos.MemberTagStatResponse;
import com.jianji.ledger.dto.StatisticsDtos.MonthlyStatResponse;
import com.jianji.ledger.dto.StatisticsDtos.SummaryResponse;
import com.jianji.ledger.dto.StatisticsDtos.TagStatResponse;
import com.jianji.ledger.entity.FamilyMemberEntity;
import com.jianji.ledger.entity.LedgerRecordEntity;
import com.jianji.ledger.entity.TagEntity;
import com.jianji.ledger.mapper.FamilyMemberMapper;
import com.jianji.ledger.mapper.LedgerRecordMapper;
import com.jianji.ledger.mapper.TagMapper;
import org.springframework.stereotype.Service;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.YearMonth;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.function.Function;
import java.util.stream.Collectors;

/**
 * 统计：总览、收支构成、成员排行、月度趋势、成员 × 标签交叉。
 *
 * <p>口径与前端一致：标签按金额降序，成员按笔数降序，比率保留四位小数。
 * 家庭账目量级很小，直接全量取出在内存聚合，避免复杂的 SQL 分组。</p>
 */
@Service
public class StatisticsService {

    private static final BigDecimal ZERO = BigDecimal.ZERO.setScale(2);
    private static final int RATIO_SCALE = 4;
    private static final int MAX_TREND_MONTHS = 36;
    private static final DateTimeFormatter MONTH_FORMAT = DateTimeFormatter.ofPattern("yyyy-MM");

    private static final String UNKNOWN_TAG_NAME = "已删除标签";
    private static final String UNKNOWN_TAG_ICON = "📦";
    private static final String UNKNOWN_TAG_COLOR = "#8E8E93";

    private final LedgerRecordMapper recordMapper;
    private final FamilyMemberMapper memberMapper;
    private final TagMapper tagMapper;
    private final FamilyGuard guard;

    public StatisticsService(LedgerRecordMapper recordMapper,
                             FamilyMemberMapper memberMapper,
                             TagMapper tagMapper,
                             FamilyGuard guard) {
        this.recordMapper = recordMapper;
        this.memberMapper = memberMapper;
        this.tagMapper = tagMapper;
        this.guard = guard;
    }

    /**
     * 统计接口按页面功能拆分，每个接口一个口径，全部跟随筛选条件：
     * <ul>
     *   <li>{@link #summary} 收支汇总（KPI 四项）</li>
     *   <li>{@link #composition} 收支构成（环形图，支出/收入两侧）</li>
     *   <li>{@link #rank} 支出/收入排行榜（单侧、可截断）</li>
     *   <li>{@link #members} 按家庭成员汇总</li>
     *   <li>{@link #trend} 月度趋势（按筛选区间自然月分桶）</li>
     *   <li>{@link #netWorth} 家庭净资产（全部时间，不受筛选影响）</li>
     * </ul>
     * 趋势图按筛选区间的自然月分桶，选「本年」就是 12 个月，选「近3个月」就是 3 个月。
     */
    public SummaryResponse summary(String userId, String familyId, RecordFilter filter) {
        return summarize(loadFiltered(userId, familyId, filter).records());
    }

    public CompositionResponse composition(String userId, String familyId, RecordFilter filter) {
        Ctx ctx = loadFiltered(userId, familyId, filter);
        return new CompositionResponse(
                byTag(ctx.records(), RecordType.EXPENSE, ctx.tags()),
                byTag(ctx.records(), RecordType.INCOME, ctx.tags()));
    }

    /**
     * 支出/收入排行榜：单一类型按金额降序，{@code limit} 为空或非正时返回全部。
     */
    public List<TagStatResponse> rank(String userId, String familyId,
                                      RecordFilter filter, RecordType type, Integer limit) {
        if (type == null) {
            throw ApiException.badRequest("排行榜类型不能为空（expense 或 income）");
        }
        List<TagStatResponse> list = byTag(loadFiltered(userId, familyId, filter).records(), type,
                loadTags(familyId));
        if (limit == null || limit <= 0) {
            return list;
        }
        return list.stream().limit(Math.min(limit, 100)).toList();
    }

    /** 按家庭成员汇总：无账目的成员也返回零值，保证成员卡片不至于凭空消失。 */
    public List<MemberStatResponse> members(String userId, String familyId, RecordFilter filter) {
        guard.requireMember(familyId, userId);
        Map<String, TagEntity> tags = loadTags(familyId);
        List<LedgerRecordEntity> filtered = filteredRecords(familyId, filter, tags);
        return byMember(filtered, memberMapper.findByFamilyId(familyId));
    }

    public List<MonthlyStatResponse> trend(String userId, String familyId, RecordFilter filter) {
        guard.requireMember(familyId, userId);
        RecordQuery query = RecordQuery.from(filter);
        Map<String, TagEntity> tags = loadTags(familyId);
        boolean includeTransfers = query.tagId() != null;
        List<LedgerRecordEntity> filtered = recordMapper.findByFamilyId(familyId).stream()
                .filter(record -> includeTransfers || isStatistical(record))
                .filter(record -> matches(record, query, tagName(tags, record.tagId)))
                .toList();
        return byMonth(filtered, query.range());
    }

    /**
     * 家庭净资产：全部时间的收入、支出、结余与笔数。
     * 故意不接受筛选参数——净资产是家庭的全量事实，任何筛选视图都不应改变它。
     */
    public SummaryResponse netWorth(String userId, String familyId) {
        guard.requireMember(familyId, userId);
        return summarize(recordMapper.findByFamilyId(familyId).stream()
                .filter(StatisticsService::isStatistical)
                .toList());
    }

    /**
     * 成员 × 标签交叉统计。
     *
     * <p>按 (成员, 标签) 分组，一行代表某位成员在某个标签上的收支。
     * {@code memberId} 为空表示全员，{@code tagId} 为空表示不限标签。</p>
     *
     * <p>这是「按标签单独统计」的视图：内部转账账目虽然不计入总收支，
     * 但在这里必须能看到（否则转账/收款标签查不到数），行的 {@code transfer}
     * 标记提示前端该行含转账、不计入成员卡片与总览合计。</p>
     */
    public List<MemberTagStatResponse> memberTags(String userId,
                                                  String familyId,
                                                  RecordFilter filter) {
        guard.requireMember(familyId, userId);
        Map<String, TagEntity> tags = loadTags(familyId);
        return byMemberAndTag(filteredRecords(familyId, filter, tags, true), tags);
    }

    /** 一次筛选的上下文：过滤后的账目 + 标签字典，供同屏多个区块共用。 */
    private record Ctx(List<LedgerRecordEntity> records, Map<String, TagEntity> tags) {
    }

    private Ctx loadFiltered(String userId, String familyId, RecordFilter filter) {
        guard.requireMember(familyId, userId);
        Map<String, TagEntity> tags = loadTags(familyId);
        return new Ctx(filteredRecords(familyId, filter, tags), tags);
    }

    private List<LedgerRecordEntity> filteredRecords(String familyId,
                                                     RecordFilter filter,
                                                     Map<String, TagEntity> tags) {
        return filteredRecords(familyId, filter, tags, false);
    }

    /**
     * {@code includeTransfers} 为 true 时保留转账账目——仅供「按标签单独统计」
     * 的视图（成员×标签交叉）使用；总收支口径一律排除转账。
     * 另外，筛选器明确指定了标签（tagId 非空）时也保留转账——此时用户就是在
     * 按标签单独统计，转账/收款标签必须能查到数。
     */
    private List<LedgerRecordEntity> filteredRecords(String familyId,
                                                     RecordFilter filter,
                                                     Map<String, TagEntity> tags,
                                                     boolean includeTransfers) {
        RecordQuery query = RecordQuery.from(filter);
        boolean explicitTag = query.tagId() != null;
        return recordMapper.findByFamilyId(familyId).stream()
                .filter(record -> includeTransfers || explicitTag || isStatistical(record))
                .filter(record -> matches(record, query, tagName(tags, record.tagId)))
                .toList();
    }

    /**
     * 统计口径：内部转账生成的成对账目（transferGroupId 非空）是家庭内部的资金挪动，
     * 不代表真实的收入或支出，所有统计（总览、构成、排行、成员、趋势、净资产）一律不计入。
     * 明细列表不受影响——转账账目照常展示，由前端标记「不计入」。
     */
    private static boolean isStatistical(LedgerRecordEntity record) {
        return record.transferGroupId == null;
    }

    private Map<String, TagEntity> loadTags(String familyId) {
        return tagMapper.findByFamilyId(familyId).stream()
                .collect(Collectors.toMap(tag -> tag.id, Function.identity()));
    }

    private SummaryResponse summarize(List<LedgerRecordEntity> records) {
        BigDecimal income = ZERO;
        BigDecimal expense = ZERO;
        for (LedgerRecordEntity record : records) {
            if (record.type == RecordType.INCOME) {
                income = income.add(record.amount);
            } else {
                expense = expense.add(record.amount);
            }
        }
        return new SummaryResponse(income, expense, income.subtract(expense), records.size());
    }

    private List<TagStatResponse> byTag(List<LedgerRecordEntity> records,
                                        RecordType type,
                                        Map<String, TagEntity> tags) {
        Map<String, BigDecimal> values = new LinkedHashMap<>();
        Map<String, Long> counts = new LinkedHashMap<>();
        for (LedgerRecordEntity record : records) {
            if (record.type != type) {
                continue;
            }
            values.merge(record.tagId, record.amount, BigDecimal::add);
            counts.merge(record.tagId, 1L, Long::sum);
        }
        BigDecimal total = values.values().stream().reduce(ZERO, BigDecimal::add);

        List<TagStatResponse> result = new ArrayList<>(values.size());
        values.forEach((tagId, value) -> {
            TagEntity tag = tags.get(tagId);
            result.add(new TagStatResponse(
                    tagId,
                    tag == null ? UNKNOWN_TAG_NAME : tag.name,
                    tag == null ? UNKNOWN_TAG_ICON : tag.icon,
                    tag == null ? UNKNOWN_TAG_COLOR : tag.color,
                    value,
                    ratio(value, total),
                    counts.getOrDefault(tagId, 0L)));
        });
        result.sort(Comparator.comparing(TagStatResponse::value).reversed()
                .thenComparing(TagStatResponse::name));
        return List.copyOf(result);
    }

    /**
     * 无账目的成员也返回零值，保证成员卡片不至于凭空消失。
     */
    private List<MemberStatResponse> byMember(List<LedgerRecordEntity> records,
                                              List<FamilyMemberEntity> members) {
        Map<String, BigDecimal[]> buckets = new LinkedHashMap<>();
        Map<String, Long> counts = new LinkedHashMap<>();
        for (LedgerRecordEntity record : records) {
            BigDecimal[] bucket = buckets.computeIfAbsent(record.memberId,
                    key -> new BigDecimal[]{ZERO, ZERO});
            if (record.type == RecordType.INCOME) {
                bucket[0] = bucket[0].add(record.amount);
            } else {
                bucket[1] = bucket[1].add(record.amount);
            }
            counts.merge(record.memberId, 1L, Long::sum);
        }

        List<MemberStatResponse> result = new ArrayList<>(members.size());
        Set<String> known = new LinkedHashSet<>();
        for (FamilyMemberEntity member : members) {
            known.add(member.id);
            BigDecimal[] bucket = buckets.getOrDefault(member.id, new BigDecimal[]{ZERO, ZERO});
            result.add(new MemberStatResponse(member.id, member.displayName, member.role.code(),
                    bucket[0], bucket[1], bucket[0].subtract(bucket[1]),
                    counts.getOrDefault(member.id, 0L)));
        }
        buckets.forEach((memberId, bucket) -> {
            if (!known.contains(memberId)) {
                result.add(new MemberStatResponse(memberId, "已移除成员", null,
                        bucket[0], bucket[1], bucket[0].subtract(bucket[1]),
                        counts.getOrDefault(memberId, 0L)));
            }
        });
        result.sort(Comparator.comparingLong(MemberStatResponse::count).reversed());
        return List.copyOf(result);
    }

    private List<MemberTagStatResponse> byMemberAndTag(List<LedgerRecordEntity> records,
                                                       Map<String, TagEntity> tags) {
        /* 键为 成员ID + 分隔符 + 标签ID，保证同一位成员的每个标签各占一行 */
        Map<String, BigDecimal[]> buckets = new LinkedHashMap<>();
        Map<String, Long> counts = new LinkedHashMap<>();
        Map<String, Boolean> hasTransfer = new LinkedHashMap<>();
        for (LedgerRecordEntity record : records) {
            String key = record.memberId + '\u0000' + record.tagId;
            BigDecimal[] bucket = buckets.computeIfAbsent(key,
                    k -> new BigDecimal[]{ZERO, ZERO});
            if (record.type == RecordType.INCOME) {
                bucket[0] = bucket[0].add(record.amount);
            } else {
                bucket[1] = bucket[1].add(record.amount);
            }
            counts.merge(key, 1L, Long::sum);
            if (record.transferGroupId != null) {
                hasTransfer.put(key, Boolean.TRUE);
            }
        }

        List<MemberTagStatResponse> result = new ArrayList<>(buckets.size());
        buckets.forEach((key, bucket) -> {
            int split = key.indexOf('\u0000');
            String memberId = key.substring(0, split);
            String tagId = key.substring(split + 1);
            TagEntity tag = tags.get(tagId);
            result.add(new MemberTagStatResponse(
                    memberId,
                    tagId,
                    tag == null ? UNKNOWN_TAG_NAME : tag.name,
                    tag == null ? UNKNOWN_TAG_ICON : tag.icon,
                    tag == null ? UNKNOWN_TAG_COLOR : tag.color,
                    bucket[0],
                    bucket[1],
                    bucket[0].subtract(bucket[1]),
                    bucket[0].add(bucket[1]),
                    counts.getOrDefault(key, 0L),
                    hasTransfer.getOrDefault(key, Boolean.FALSE)));
        });
        result.sort(Comparator.comparing(MemberTagStatResponse::memberId)
                .thenComparing(Comparator.comparing(MemberTagStatResponse::value).reversed()));
        return List.copyOf(result);
    }

    /**
     * 月度趋势：按筛选区间的自然月分桶（区间两端的月份都含），与汇总同口径。
     * 区间不限（「全部时间」）时，取有账目的最早到最晚月份；跨度超过 36 个月截取最近 36 个。
     */
    private List<MonthlyStatResponse> byMonth(List<LedgerRecordEntity> records, DateRange range) {
        YearMonth end;
        YearMonth start;
        if (range.from() != null && range.to() != null) {
            start = YearMonth.from(range.from());
            end = YearMonth.from(range.to());
        } else if (range.from() != null) {
            start = YearMonth.from(range.from());
            end = records.stream().map(record -> YearMonth.from(record.occurredOn))
                    .max(Comparator.naturalOrder())
                    .orElse(start);
        } else if (range.to() != null) {
            end = YearMonth.from(range.to());
            start = records.stream().map(record -> YearMonth.from(record.occurredOn))
                    .min(Comparator.naturalOrder())
                    .orElse(end);
        } else {
            List<YearMonth> months = records.stream().map(record -> YearMonth.from(record.occurredOn)).toList();
            start = months.stream().min(Comparator.naturalOrder()).orElse(YearMonth.now());
            end = months.stream().max(Comparator.naturalOrder()).orElse(start);
        }
        /* 跨度保护：最多 36 个月，超出时只保留最近 36 个完整月份 */
        long span = java.time.temporal.ChronoUnit.MONTHS.between(start, end) + 1;
        if (span > MAX_TREND_MONTHS) {
            start = end.minusMonths(MAX_TREND_MONTHS - 1L);
        }

        Map<String, BigDecimal[]> buckets = new LinkedHashMap<>();
        for (YearMonth month = start; !month.isAfter(end); month = month.plusMonths(1)) {
            buckets.put(month.format(MONTH_FORMAT), new BigDecimal[]{ZERO, ZERO});
        }
        for (LedgerRecordEntity record : records) {
            String key = record.occurredOn.format(MONTH_FORMAT);
            BigDecimal[] bucket = buckets.get(key);
            if (bucket == null) {
                continue;
            }
            if (record.type == RecordType.INCOME) {
                bucket[0] = bucket[0].add(record.amount);
            } else {
                bucket[1] = bucket[1].add(record.amount);
            }
        }
        return buckets.entrySet().stream()
                .sorted(Map.Entry.comparingByKey())
                .map(entry -> new MonthlyStatResponse(entry.getKey(), entry.getValue()[0],
                        entry.getValue()[1], entry.getValue()[0].subtract(entry.getValue()[1])))
                .toList();
    }

    private static boolean matches(LedgerRecordEntity record, RecordQuery query, String tagName) {
        if (query.type() != null && record.type != query.type()) {
            return false;
        }
        if (query.memberId() != null && !query.memberId().equals(record.memberId)) {
            return false;
        }
        if (query.tagId() != null && !query.tagId().equals(record.tagId)) {
            return false;
        }
        if (!query.range().contains(record.occurredOn)) {
            return false;
        }
        if (query.keyword() != null) {
            return haystack(record, tagName).contains(query.keyword().toLowerCase(Locale.ROOT));
        }
        return true;
    }

    private static String haystack(LedgerRecordEntity record, String tagName) {
        return (record.note + " " + tagName).toLowerCase(Locale.ROOT);
    }

    private static String tagName(Map<String, TagEntity> tags, String tagId) {
        TagEntity tag = tags.get(tagId);
        return tag == null ? "" : tag.name;
    }

    private static BigDecimal ratio(BigDecimal value, BigDecimal total) {
        if (total.signum() == 0) {
            return BigDecimal.ZERO.setScale(RATIO_SCALE);
        }
        return value.divide(total, RATIO_SCALE, RoundingMode.HALF_UP);
    }
}
