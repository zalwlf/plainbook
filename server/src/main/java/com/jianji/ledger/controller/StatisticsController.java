package com.jianji.ledger.controller;

import com.jianji.ledger.common.RecordType;
import com.jianji.ledger.dto.RecordDtos.RecordFilter;
import com.jianji.ledger.dto.StatisticsDtos.CompositionResponse;
import com.jianji.ledger.dto.StatisticsDtos.MemberStatResponse;
import com.jianji.ledger.dto.StatisticsDtos.MemberTagStatResponse;
import com.jianji.ledger.dto.StatisticsDtos.MonthlyStatResponse;
import com.jianji.ledger.dto.StatisticsDtos.SummaryResponse;
import com.jianji.ledger.dto.StatisticsDtos.TagStatResponse;
import com.jianji.ledger.service.StatisticsService;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.ModelAttribute;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;

/**
 * 统计接口：按页面功能细分，一个接口对应一个区块的口径。
 *
 * <p>除 {@code net-worth} 外都接受与账目列表相同的筛选参数
 * （{@code type memberId tagId range month year from to keyword}）。</p>
 */
@RestController
@RequestMapping("/api/v1/families/{familyId}/statistics")
public class StatisticsController {

    private final StatisticsService statisticsService;

    public StatisticsController(StatisticsService statisticsService) {
        this.statisticsService = statisticsService;
    }

    /** 收支汇总：总收入 / 总支出 / 净结余 / 笔数（首页与统计详情页的 KPI）。 */
    @GetMapping("/summary")
    public SummaryResponse summary(@AuthenticationPrincipal Jwt jwt,
                                   @PathVariable String familyId,
                                   @ModelAttribute RecordFilter filter) {
        return statisticsService.summary(jwt.getSubject(), familyId, filter);
    }

    /** 收支构成：支出侧与收入侧各一份按标签聚合列表（环形图数据源）。 */
    @GetMapping("/composition")
    public CompositionResponse composition(@AuthenticationPrincipal Jwt jwt,
                                           @PathVariable String familyId,
                                           @ModelAttribute RecordFilter filter) {
        return statisticsService.composition(jwt.getSubject(), familyId, filter);
    }

    /** 支出/收入排行榜：{@code type} 必填（expense|income），{@code limit} 可选截断。 */
    @GetMapping("/rank")
    public List<TagStatResponse> rank(@AuthenticationPrincipal Jwt jwt,
                                      @PathVariable String familyId,
                                      @ModelAttribute RecordFilter filter,
                                      @RequestParam(required = false) String type,
                                      @RequestParam(required = false) Integer limit) {
        return statisticsService.rank(jwt.getSubject(), familyId, filter, RecordType.fromCode(type), limit);
    }

    /** 按家庭成员汇总：每位成员的收入、支出、净额与笔数。 */
    @GetMapping("/members")
    public List<MemberStatResponse> members(@AuthenticationPrincipal Jwt jwt,
                                            @PathVariable String familyId,
                                            @ModelAttribute RecordFilter filter) {
        return statisticsService.members(jwt.getSubject(), familyId, filter);
    }

    /** 月度趋势：按筛选区间的自然月分桶，与汇总同口径。 */
    @GetMapping("/trend")
    public List<MonthlyStatResponse> trend(@AuthenticationPrincipal Jwt jwt,
                                           @PathVariable String familyId,
                                           @ModelAttribute RecordFilter filter) {
        return statisticsService.trend(jwt.getSubject(), familyId, filter);
    }

    /** 家庭净资产：全部时间的收支结余，不接受筛选参数。 */
    @GetMapping("/net-worth")
    public SummaryResponse netWorth(@AuthenticationPrincipal Jwt jwt,
                                    @PathVariable String familyId) {
        return statisticsService.netWorth(jwt.getSubject(), familyId);
    }

    /** 成员 × 标签交叉明细（成员统计页）。 */
    @GetMapping("/member-tags")
    public List<MemberTagStatResponse> memberTags(@AuthenticationPrincipal Jwt jwt,
                                                  @PathVariable String familyId,
                                                  @ModelAttribute RecordFilter filter) {
        return statisticsService.memberTags(jwt.getSubject(), familyId, filter);
    }
}
