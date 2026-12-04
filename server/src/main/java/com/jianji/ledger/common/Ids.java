package com.jianji.ledger.common;

import java.util.UUID;

/**
 * 主键生成。格式为「前缀 + 下划线 + 32 位十六进制」，长度 36，与表结构一致。
 */
public final class Ids {

    private Ids() {
    }

    public static String next(String prefix) {
        return prefix + "_" + UUID.randomUUID().toString().replace("-", "");
    }
}
