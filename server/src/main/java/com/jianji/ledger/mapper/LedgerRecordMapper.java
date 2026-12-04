package com.jianji.ledger.mapper;

import com.jianji.ledger.entity.LedgerRecordEntity;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.JpaSpecificationExecutor;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.time.LocalDate;
import java.util.List;

public interface LedgerRecordMapper extends JpaRepository<LedgerRecordEntity, String>,
        JpaSpecificationExecutor<LedgerRecordEntity> {

    List<LedgerRecordEntity> findByFamilyId(String familyId);

    List<LedgerRecordEntity> findByFamilyIdAndOccurredOnBetween(String familyId, LocalDate from, LocalDate to);

    List<LedgerRecordEntity> findByFamilyIdAndOccurredOnGreaterThanEqual(String familyId, LocalDate from);

    List<LedgerRecordEntity> findByFamilyIdAndOccurredOnLessThanEqual(String familyId, LocalDate to);

    /**
     * 按日期汇总笔数，供日历打点使用。只返回「有账的日期」，一天一行，数据量与账目量无关。
     */
    @Query("""
            select r.occurredOn as date, count(r) as count
            from LedgerRecordEntity r
            where r.familyId = :familyId
              and r.occurredOn between :from and :to
            group by r.occurredOn
            order by r.occurredOn
            """)
    List<DateCount> countGroupByDate(@Param("familyId") String familyId,
                                     @Param("from") LocalDate from,
                                     @Param("to") LocalDate to);

    /** 每个标签被多少笔账目引用，供标签管理显示用量。 */
    @Query("""
            select r.tagId as tagId, count(r) as count
            from LedgerRecordEntity r
            where r.familyId = :familyId
            group by r.tagId
            """)
    List<TagCount> countGroupByTag(@Param("familyId") String familyId);

    long countByTagId(String tagId);

    boolean existsByMemberId(String memberId);

    boolean existsByTagId(String tagId);

    long countByFamilyId(String familyId);

    void deleteByFamilyId(String familyId);

    /** 日期 + 当日笔数。 */
    interface DateCount {
        LocalDate getDate();

        long getCount();
    }

    /** 标签 + 引用笔数。 */
    interface TagCount {
        String getTagId();

        long getCount();
    }
}
