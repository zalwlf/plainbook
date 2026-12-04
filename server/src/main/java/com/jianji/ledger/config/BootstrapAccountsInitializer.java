package com.jianji.ledger.config;

import com.jianji.ledger.common.Ids;
import com.jianji.ledger.entity.UserEntity;
import com.jianji.ledger.mapper.UserMapper;
import com.jianji.ledger.service.FamilyService;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.ApplicationArguments;
import org.springframework.boot.ApplicationRunner;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

import java.time.Instant;

/**
 * 启动时按配置预置账号：账号 + 一个空家庭 + 预置标签，不生成账目。
 * 幂等——账号已存在即跳过，重复启动不产生副作用。
 */
@Component
public class BootstrapAccountsInitializer implements ApplicationRunner {

    private static final Logger log = LoggerFactory.getLogger(BootstrapAccountsInitializer.class);

    private final BootstrapProperties properties;
    private final UserMapper userMapper;
    private final FamilyService familyService;
    private final PasswordEncoder passwordEncoder;

    public BootstrapAccountsInitializer(BootstrapProperties properties,
                                        UserMapper userMapper,
                                        FamilyService familyService,
                                        PasswordEncoder passwordEncoder) {
        this.properties = properties;
        this.userMapper = userMapper;
        this.familyService = familyService;
        this.passwordEncoder = passwordEncoder;
    }

    @Override
    @Transactional
    public void run(ApplicationArguments args) {
        for (BootstrapProperties.Account account : properties.accounts()) {
            String username = account.username() == null ? "" : account.username().strip();
            String displayName = account.displayName() == null ? "" : account.displayName().strip();
            String password = account.password() == null ? "" : account.password();
            if (username.isBlank() || password.isBlank()) {
                log.warn("bootstrap-accounts 配置项缺少 username 或 password，已跳过");
                continue;
            }
            if (userMapper.existsByUsername(username)) {
                log.info("预置账号 {} 已存在，跳过", username);
                continue;
            }
            Instant now = Instant.now();
            UserEntity user = new UserEntity();
            user.id = Ids.next("usr");
            user.username = username;
            user.passwordHash = passwordEncoder.encode(password);
            user.displayName = displayName.isBlank() ? username : displayName;
            user.createdAt = now;
            user.updatedAt = now;
            userMapper.save(user);

            String familyName = account.familyName() == null || account.familyName().isBlank()
                    ? user.displayName + "的家"
                    : account.familyName().strip();
            familyService.create(user.id, familyName);
            log.info("预置账号创建完成：{}（家庭「{}」，含预置标签）", username, familyName);
        }
    }
}
