package com.jianji.ledger.controller;

import com.jianji.ledger.common.ApiException;
import com.jianji.ledger.config.RegistrationProperties;
import com.jianji.ledger.dto.AuthDtos.AuthResponse;
import com.jianji.ledger.dto.AuthDtos.ChangePasswordRequest;
import com.jianji.ledger.dto.AuthDtos.LoginRequest;
import com.jianji.ledger.dto.AuthDtos.RefreshRequest;
import com.jianji.ledger.dto.AuthDtos.RegisterRequest;
import com.jianji.ledger.dto.AuthDtos.UserResponse;
import com.jianji.ledger.service.AuthService;
import com.jianji.ledger.security.LoginRateLimiter;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.Valid;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

/**
 * 认证接口。
 */
@RestController
@RequestMapping("/api/v1/auth")
public class AuthController {

    private final AuthService authService;
    private final RegistrationProperties registration;
    private final LoginRateLimiter loginRateLimiter;

    public AuthController(AuthService authService,
                          RegistrationProperties registration,
                          LoginRateLimiter loginRateLimiter) {
        this.authService = authService;
        this.registration = registration;
        this.loginRateLimiter = loginRateLimiter;
    }

    @PostMapping("/register")
    @ResponseStatus(HttpStatus.CREATED)
    public AuthResponse register(@Valid @RequestBody RegisterRequest request) {
        if (!registration.enabled()) {
            throw ApiException.forbidden("注册未开放");
        }
        return authService.register(request);
    }

    @PostMapping("/login")
    public AuthResponse login(@Valid @RequestBody LoginRequest request, HttpServletRequest http) {
        String ip = clientIp(http);
        loginRateLimiter.checkAllowed(ip, request.username());
        try {
            AuthResponse response = authService.login(request);
            loginRateLimiter.clearOnSuccess(ip, request.username());
            return response;
        } catch (ApiException e) {
            loginRateLimiter.recordFailure(ip, request.username());
            throw e;
        }
    }

    @PostMapping("/refresh")
    public AuthResponse refresh(@Valid @RequestBody RefreshRequest request) {
        return authService.refresh(request.refreshToken());
    }

    @PostMapping("/logout")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void logout(@Valid @RequestBody RefreshRequest request) {
        authService.logout(request.refreshToken());
    }

    @GetMapping("/me")
    public UserResponse me(@AuthenticationPrincipal Jwt jwt) {
        return authService.me(jwt.getSubject());
    }

    @PostMapping("/change-password")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void changePassword(@AuthenticationPrincipal Jwt jwt,
                               @Valid @RequestBody ChangePasswordRequest request) {
        authService.changePassword(jwt.getSubject(), request.currentPassword(), request.newPassword());
    }

    /** 经 nginx 反代时取转发链里第一个 IP；直连时取 TCP 对端。 */
    private static String clientIp(HttpServletRequest request) {
        String forwarded = request.getHeader("X-Forwarded-For");
        if (forwarded != null && !forwarded.isBlank()) {
            return forwarded.split(",")[0].strip();
        }
        String realIp = request.getHeader("X-Real-IP");
        if (realIp != null && !realIp.isBlank()) {
            return realIp.strip();
        }
        return request.getRemoteAddr();
    }
}
