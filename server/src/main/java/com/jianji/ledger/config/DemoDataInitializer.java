package com.jianji.ledger.config;

import com.jianji.ledger.common.Ids;
import com.jianji.ledger.common.MemberRole;
import com.jianji.ledger.common.PresetTags;
import com.jianji.ledger.common.RecordType;
import com.jianji.ledger.entity.FamilyEntity;
import com.jianji.ledger.entity.FamilyMemberEntity;
import com.jianji.ledger.entity.LedgerRecordEntity;
import com.jianji.ledger.entity.TagEntity;
import com.jianji.ledger.entity.UserEntity;
import com.jianji.ledger.mapper.FamilyMapper;
import com.jianji.ledger.mapper.FamilyMemberMapper;
import com.jianji.ledger.mapper.LedgerRecordMapper;
import com.jianji.ledger.mapper.RefreshTokenMapper;
import com.jianji.ledger.mapper.TagMapper;
import com.jianji.ledger.mapper.UserMapper;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.ApplicationArguments;
import org.springframework.boot.ApplicationRunner;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.util.ArrayList;
import java.util.List;
import java.util.Random;

/**
 * 空库时播种内置测试数据，保证首次启动即可用固定账号登录。
 *
 * <p>内置账号：demo / taitai / nainai / xiaochen，密码均为 123456。
 * 账目按固定随机种子生成，多次重建结果一致。</p>
 */
@Component
@ConditionalOnProperty(prefix = "jianji.demo-data", name = "enabled", havingValue = "true")
public class DemoDataInitializer implements ApplicationRunner {

    private static final Logger log = LoggerFactory.getLogger(DemoDataInitializer.class);

    private static final String DEMO_PASSWORD = "123456";
    private static final long SEED = 20261201L;
    private static final int HISTORY_DAYS = 92;

    private static final String[] EXPENSE_NOTES = {
            "午餐 · 楼下小馆", "超市采买", "地铁通勤", "给家里添点东西", "和朋友小聚",
            "周末采购", "水电物业", "网约车", "咖啡", ""
    };

    private final UserMapper userMapper;
    private final FamilyMapper familyMapper;
    private final FamilyMemberMapper memberMapper;
    private final TagMapper tagMapper;
    private final LedgerRecordMapper recordMapper;
    private final RefreshTokenMapper refreshTokenMapper;
    private final PasswordEncoder passwordEncoder;

    public DemoDataInitializer(UserMapper userMapper,
                               FamilyMapper familyMapper,
                               FamilyMemberMapper memberMapper,
                               TagMapper tagMapper,
                               LedgerRecordMapper recordMapper,
                               RefreshTokenMapper refreshTokenMapper,
                               PasswordEncoder passwordEncoder) {
        this.userMapper = userMapper;
        this.familyMapper = familyMapper;
        this.memberMapper = memberMapper;
        this.tagMapper = tagMapper;
        this.recordMapper = recordMapper;
        this.refreshTokenMapper = refreshTokenMapper;
        this.passwordEncoder = passwordEncoder;
    }

    @Override
    @Transactional
    public void run(ApplicationArguments args) {
        if (userMapper.existsByUsername("demo")) {
            log.info("内置测试数据已存在，跳过初始化");
            return;
        }
        seed();
        log.info("内置测试数据初始化完成：账号 demo / taitai / nainai / xiaochen，密码 {}", DEMO_PASSWORD);
    }

    /**
     * 清空全部数据后重新播种，供开发与测试时把数据恢复成初始状态。
     * 删除顺序按外键依赖从子到父：账目 → 标签 / 成员 → 家庭 → 刷新令牌 → 账号。
     */
    @Transactional
    public void reset() {
        recordMapper.deleteAllInBatch();
        tagMapper.deleteAllInBatch();
        memberMapper.deleteAllInBatch();
        familyMapper.deleteAllInBatch();
        refreshTokenMapper.deleteAllInBatch();
        userMapper.deleteAllInBatch();
        seed();
        log.info("内置测试数据已重置");
    }

    private void seed() {
        Instant now = Instant.now();
        String passwordHash = passwordEncoder.encode(DEMO_PASSWORD);

        List<UserEntity> users = new ArrayList<>();
        users.add(newUser("demo", passwordHash, "陈先生", now));
        users.add(newUser("taitai", passwordHash, "陈太太", now));
        users.add(newUser("nainai", passwordHash, "奶奶", now));
        users.add(newUser("xiaochen", passwordHash, "小陈", now));
        users.forEach(userMapper::save);

        UserEntity owner = users.getFirst();
        FamilyEntity home = newFamily(owner.id, "陈家的账本", "202612", now);
        /* 两个家庭错开 1 秒：列表按创建时间升序，主家庭必须排在第一位，否则客户端默认选到空账本 */
        FamilyEntity trip = newFamily(owner.id, "周末旅行基金", "112233", now.plusSeconds(1));
        familyMapper.save(home);
        familyMapper.save(trip);

        List<FamilyMemberEntity> homeMembers = new ArrayList<>();
        for (UserEntity user : users) {
            MemberRole role = user.id.equals(owner.id) ? MemberRole.OWNER : MemberRole.MEMBER;
            FamilyMemberEntity member = newMember(home.id, user.id, user.displayName, role, now);
            memberMapper.save(member);
            homeMembers.add(member);
        }
        memberMapper.save(newMember(trip.id, owner.id, owner.displayName, MemberRole.OWNER, now));

        List<TagEntity> homeTags = seedTags(home.id, now);
        seedTags(trip.id, now);

        seedRecords(home, homeMembers, homeTags, now);
    }

    private UserEntity newUser(String username, String passwordHash, String displayName, Instant now) {
        UserEntity user = new UserEntity();
        user.id = Ids.next("usr");
        user.username = username;
        user.passwordHash = passwordHash;
        user.displayName = displayName;
        user.createdAt = now;
        user.updatedAt = now;
        return user;
    }

    private FamilyEntity newFamily(String ownerId, String name, String inviteCode, Instant now) {
        FamilyEntity family = new FamilyEntity();
        family.id = Ids.next("fam");
        family.ownerId = ownerId;
        family.name = name;
        family.inviteCode = inviteCode;
        family.createdAt = now;
        family.updatedAt = now;
        return family;
    }

    private FamilyMemberEntity newMember(String familyId, String userId, String displayName,
                                         MemberRole role, Instant now) {
        FamilyMemberEntity member = new FamilyMemberEntity();
        member.id = Ids.next("mem");
        member.familyId = familyId;
        member.userId = userId;
        member.displayName = displayName;
        member.role = role;
        member.joinedAt = now;
        return member;
    }

    private List<TagEntity> seedTags(String familyId, Instant now) {
        List<TagEntity> tags = new ArrayList<>();
        for (PresetTags.Preset preset : PresetTags.ALL) {
            TagEntity tag = new TagEntity();
            tag.id = Ids.next("tag");
            tag.familyId = familyId;
            tag.type = preset.type();
            tag.name = preset.name();
            tag.icon = preset.icon();
            tag.color = preset.color();
            tag.preset = true;
            tag.createdAt = now;
            tagMapper.save(tag);
            tags.add(tag);
        }
        return tags;
    }

    private void seedRecords(FamilyEntity home,
                             List<FamilyMemberEntity> members,
                             List<TagEntity> tags,
                             Instant now) {
        List<TagEntity> expenseTags = tags.stream().filter(tag -> tag.type == RecordType.EXPENSE).toList();
        List<TagEntity> incomeTags = tags.stream().filter(tag -> tag.type == RecordType.INCOME).toList();

        Random random = new Random(SEED);
        ZoneId zone = ZoneId.systemDefault();
        LocalDate today = LocalDate.now(zone);

        for (int offset = HISTORY_DAYS; offset >= 0; offset--) {
            LocalDate day = today.minusDays(offset);
            int count = offset == 0 ? 7 : 1 + random.nextInt(2);
            for (int index = 0; index < count; index++) {
                boolean salaryDay = day.getDayOfMonth() == 1 && index == 0;
                boolean bonusDay = day.getDayOfMonth() == 25 && index == 0;
                boolean income = salaryDay || bonusDay || random.nextInt(100) < 7;

                RecordType type = income ? RecordType.INCOME : RecordType.EXPENSE;
                List<TagEntity> pool = income ? incomeTags : expenseTags;
                TagEntity tag = pool.get(random.nextInt(pool.size()));

                BigDecimal amount;
                if (salaryDay) {
                    amount = BigDecimal.valueOf(16800);
                    tag = incomeTags.getFirst();
                } else if (bonusDay) {
                    amount = BigDecimal.valueOf(1200 + random.nextInt(1600));
                    tag = incomeTags.get(1);
                } else if (income) {
                    amount = BigDecimal.valueOf(200 + random.nextDouble() * 1500);
                } else {
                    amount = BigDecimal.valueOf(8 + random.nextDouble() * 340);
                }

                FamilyMemberEntity member = members.get(random.nextInt(members.size()));
                String note = income
                        ? (salaryDay ? "本月工资" : bonusDay ? "季度奖金" : "")
                        : EXPENSE_NOTES[random.nextInt(EXPENSE_NOTES.length)];

                LedgerRecordEntity record = new LedgerRecordEntity();
                record.id = Ids.next("rec");
                record.familyId = home.id;
                record.memberId = member.id;
                record.tagId = tag.id;
                record.type = type;
                record.amount = amount.setScale(2, RoundingMode.HALF_UP);
                record.occurredOn = day;
                record.note = note;
                record.images = "[]";
                record.createdAt = day.atStartOfDay(zone).toInstant().plusSeconds(index);
                record.updatedAt = record.createdAt;
                recordMapper.save(record);
            }
        }
    }
}
