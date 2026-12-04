package com.jianji.ledger.service;

import com.jianji.ledger.common.ApiException;
import com.jianji.ledger.common.Ids;
import com.jianji.ledger.dto.AuthDtos.AuthResponse;
import com.jianji.ledger.dto.AuthDtos.LoginRequest;
import com.jianji.ledger.dto.AuthDtos.RegisterRequest;
import com.jianji.ledger.dto.AuthDtos.UserResponse;
import com.jianji.ledger.dto.Mappers;
import com.jianji.ledger.entity.RefreshTokenEntity;
import com.jianji.ledger.entity.UserEntity;
import com.jianji.ledger.mapper.RefreshTokenMapper;
import com.jianji.ledger.mapper.UserMapper;
import com.jianji.ledger.security.JwtService;
import com.jianji.ledger.security.Tokens;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Duration;
import java.time.Instant;

/**
 * 认证：注册、登录、刷新、登出、当前账号。
 *
 * <p>访问令牌是短期 JWT，刷新令牌是随机串并只存摘要，刷新时整枚轮换，
 * 降低令牌泄露后的可用窗口。</p>
 */
@Service
public class AuthService {

    private static final Duration REFRESH_TOKEN_TTL = Duration.ofDays(365);
    private static final String TOKEN_TYPE = "Bearer";

    private final UserMapper userMapper;
    private final RefreshTokenMapper refreshTokenMapper;
    private final PasswordEncoder passwordEncoder;
    private final JwtService jwtService;
    private final Tokens tokens;

    public AuthService(UserMapper userMapper,
                       RefreshTokenMapper refreshTokenMapper,
                       PasswordEncoder passwordEncoder,
                       JwtService jwtService,
                       Tokens tokens) {
        this.userMapper = userMapper;
        this.refreshTokenMapper = refreshTokenMapper;
        this.passwordEncoder = passwordEncoder;
        this.jwtService = jwtService;
        this.tokens = tokens;
    }

    @Transactional
    public AuthResponse register(RegisterRequest request) {
        String username = normalizeUsername(request.username());
        if (userMapper.existsByUsername(username)) {
            throw ApiException.conflict("USERNAME_TAKEN", "该账号已存在");
        }
        Instant now = Instant.now();
        UserEntity user = new UserEntity();
        user.id = Ids.next("usr");
        user.username = username;
        user.passwordHash = passwordEncoder.encode(request.password());
        user.displayName = request.displayName().strip();
        user.createdAt = now;
        user.updatedAt = now;
        userMapper.save(user);
        return issueTokens(user, now);
    }

    @Transactional
    public AuthResponse login(LoginRequest request) {
        String username = normalizeUsername(request.username());
        UserEntity user = userMapper.findByUsername(username).orElse(null);
        if (user == null) {
            // 账号不存在时同样执行一次摘要计算，避免通过响应耗时枚举账号。
            passwordEncoder.encode(request.password() == null ? "" : request.password());
            throw ApiException.unauthorized("账号或密码不正确");
        }
        if (!passwordEncoder.matches(request.password(), user.passwordHash)) {
            throw ApiException.unauthorized("账号或密码不正确");
        }
        return issueTokens(user, Instant.now());
    }

    @Transactional
    public AuthResponse refresh(String rawRefreshToken) {
        if (rawRefreshToken == null || rawRefreshToken.isBlank()) {
            throw ApiException.unauthorized("缺少刷新令牌");
        }
        Instant now = Instant.now();
        RefreshTokenEntity token = refreshTokenMapper.findByTokenHash(tokens.sha256(rawRefreshToken))
                .filter(candidate -> !candidate.revoked && candidate.expiresAt.isAfter(now))
                .orElseThrow(() -> ApiException.unauthorized("登录状态已失效，请重新登录"));
        UserEntity user = userMapper.findById(token.userId)
                .orElseThrow(() -> ApiException.unauthorized("账号不存在，请重新登录"));
        token.revoked = true;
        refreshTokenMapper.save(token);
        return issueTokens(user, now);
    }

    @Transactional
    public void logout(String rawRefreshToken) {
        if (rawRefreshToken == null || rawRefreshToken.isBlank()) {
            return;
        }
        refreshTokenMapper.findByTokenHash(tokens.sha256(rawRefreshToken))
                .filter(token -> !token.revoked)
                .ifPresent(token -> {
                    token.revoked = true;
                    refreshTokenMapper.save(token);
                });
    }

    public UserResponse me(String userId) {
        return Mappers.user(userMapper.findById(userId)
                .orElseThrow(() -> ApiException.ofNotFound("账号", userId)));
    }

    /**
     * 修改密码：验证原密码后更新散列，并吊销该账号的全部刷新令牌——
     * 包括当前设备，改完所有已登录会话都需要重新登录。
     */
    @Transactional
    public void changePassword(String userId, String currentPassword, String newPassword) {
        UserEntity user = userMapper.findById(userId)
                .orElseThrow(() -> ApiException.ofNotFound("账号", userId));
        if (!passwordEncoder.matches(currentPassword == null ? "" : currentPassword, user.passwordHash)) {
            throw ApiException.badRequest("WRONG_PASSWORD", "原密码不正确");
        }
        user.passwordHash = passwordEncoder.encode(newPassword.strip());
        user.updatedAt = Instant.now();
        userMapper.save(user);
        refreshTokenMapper.findByUserId(userId).forEach(token -> {
            token.revoked = true;
            refreshTokenMapper.save(token);
        });
    }

    private AuthResponse issueTokens(UserEntity user, Instant now) {
        JwtService.IssuedToken accessToken = jwtService.issue(user, now);
        String rawRefreshToken = tokens.random();

        RefreshTokenEntity refreshToken = new RefreshTokenEntity();
        refreshToken.id = Ids.next("rt");
        refreshToken.userId = user.id;
        refreshToken.tokenHash = tokens.sha256(rawRefreshToken);
        refreshToken.issuedAt = now;
        refreshToken.expiresAt = now.plus(REFRESH_TOKEN_TTL);
        refreshToken.revoked = false;
        refreshTokenMapper.save(refreshToken);

        return new AuthResponse(Mappers.user(user), accessToken.token(), rawRefreshToken,
                TOKEN_TYPE, accessToken.expiresIn());
    }

    private static String normalizeUsername(String username) {
        return username == null ? "" : username.strip();
    }
}
