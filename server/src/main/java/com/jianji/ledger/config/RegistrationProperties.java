package com.jianji.ledger.config;

import org.springframework.boot.context.properties.ConfigurationProperties;

/**
 * 注册开关。生产环境关闭注册后，账号只能通过 bootstrap-accounts 预置或运维手段创建。
 */
@ConfigurationProperties(prefix = "jianji.registration")
public record RegistrationProperties(Boolean enabled) {

    public RegistrationProperties {
        /* 未配置时默认开放（本地开发便利），生产通过配置显式关闭 */
        enabled = enabled == null || enabled;
    }
}
