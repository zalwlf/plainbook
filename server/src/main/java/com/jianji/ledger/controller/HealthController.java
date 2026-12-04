package com.jianji.ledger.controller;

import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.time.Instant;

/**
 * 健康检查，供部署探活与前端连通性自检使用。
 */
@RestController
@RequestMapping("/api/v1/health")
public class HealthController {

    @GetMapping
    public HealthStatus status() {
        return new HealthStatus("UP", "jianji-ledger", Instant.now());
    }

    public record HealthStatus(String status, String service, Instant time) {
    }
}
