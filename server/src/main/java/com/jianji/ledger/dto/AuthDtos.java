package com.jianji.ledger.dto;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

import java.time.Instant;

/**
 * 认证相关的请求与响应。
 */
public final class AuthDtos {

    private AuthDtos() {
    }

    public record RegisterRequest(
            @NotBlank(message = "请填写账号")
            @Size(min = 2, max = 32, message = "账号需为 2–32 位字母、数字、下划线或中文")
            String username,
            @NotBlank(message = "请填写密码")
            @Size(min = 6, max = 64, message = "密码需为 6–64 位")
            String password,
            @NotBlank(message = "请填写昵称")
            @Size(max = 24, message = "昵称最多 24 个字")
            String displayName) {
    }

    public record LoginRequest(
            @NotBlank(message = "请填写账号") String username,
            @NotBlank(message = "请填写密码") String password) {
    }

    public record RefreshRequest(@NotBlank(message = "缺少刷新令牌") String refreshToken) {
    }

    public record ChangePasswordRequest(
            @NotBlank(message = "请填写原密码") String currentPassword,
            @NotBlank(message = "请填写新密码")
            @Size(min = 6, max = 64, message = "新密码需为 6–64 位")
            String newPassword) {
    }

    public record UserResponse(String id, String username, String displayName, Instant createdAt) {
    }

    public record AuthResponse(UserResponse user,
                               String accessToken,
                               String refreshToken,
                               String tokenType,
                               long expiresIn) {
    }
}
