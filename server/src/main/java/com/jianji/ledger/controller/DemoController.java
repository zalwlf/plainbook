package com.jianji.ledger.controller;

import com.jianji.ledger.config.DemoDataInitializer;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

/**
 * 开发与测试用的数据维护接口。仅在开启内置测试数据时注册，
 * 生产环境配置 {@code jianji.demo-data.enabled=false}（或环境变量
 * {@code JIANJI_DEMO_DATA_ENABLED=false}）即可整体下线。
 */
@RestController
@RequestMapping("/api/v1/dev")
@ConditionalOnProperty(prefix = "jianji.demo-data", name = "enabled", havingValue = "true")
public class DemoController {

    private final DemoDataInitializer demoData;

    public DemoController(DemoDataInitializer demoData) {
        this.demoData = demoData;
    }

    /**
     * 清空并重建内置测试数据。调用后当前账号也会被删除，客户端应随即清除本地会话。
     */
    @PostMapping("/reset")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void reset() {
        demoData.reset();
    }
}
