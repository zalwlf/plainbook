package com.jianji.ledger.config;

import org.springframework.boot.context.properties.ConfigurationProperties;

import java.util.List;

/**
 * 启动时预置的账号清单。应用启动时逐个检查：账号不存在则创建，
 * 并为其建一个家庭、补齐预置标签；不生成任何账目。已存在的账号原样跳过。
 */
@ConfigurationProperties(prefix = "jianji.bootstrap")
public record BootstrapProperties(List<Account> accounts) {

    public BootstrapProperties {
        accounts = accounts == null ? List.of() : accounts;
    }

    public record Account(String username, String password, String displayName, String familyName) {
    }
}
