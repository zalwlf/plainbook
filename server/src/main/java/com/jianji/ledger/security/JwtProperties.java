package com.jianji.ledger.security;

import org.springframework.boot.context.properties.ConfigurationProperties;

import java.nio.charset.StandardCharsets;
import java.time.Duration;

/**
 * 访问令牌配置。
 *
 * @param secret         HS256 密钥，至少 32 字节，生产环境应由环境变量注入
 * @param issuer         签发者标识
 * @param accessTokenTtl 访问令牌有效期
 */
@ConfigurationProperties(prefix = "jianji.jwt")
public record JwtProperties(String secret, String issuer, Duration accessTokenTtl) {

    private static final int MIN_SECRET_BYTES = 32;

    public JwtProperties {
        if (secret == null || secret.getBytes(StandardCharsets.UTF_8).length < MIN_SECRET_BYTES) {
            throw new IllegalStateException("jianji.jwt.secret 至少需要 " + MIN_SECRET_BYTES + " 字节");
        }
        issuer = issuer == null || issuer.isBlank() ? "jianji-ledger" : issuer.strip();
        accessTokenTtl = accessTokenTtl == null ? Duration.ofHours(2) : accessTokenTtl;
    }
}
