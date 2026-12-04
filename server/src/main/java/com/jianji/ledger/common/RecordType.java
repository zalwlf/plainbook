package com.jianji.ledger.common;

/**
 * 账目类型。对外编码与前端保持一致（income / expense）。
 */
public enum RecordType {

    INCOME("income", "收入"),
    EXPENSE("expense", "支出");

    private final String code;
    private final String label;

    RecordType(String code, String label) {
        this.code = code;
        this.label = label;
    }

    public String code() {
        return code;
    }

    public String label() {
        return label;
    }

    /**
     * 解析编码，空值与 "all" 表示不限制。
     */
    public static RecordType fromCode(String code) {
        if (code == null || code.isBlank() || "all".equalsIgnoreCase(code)) {
            return null;
        }
        for (RecordType type : values()) {
            if (type.code.equalsIgnoreCase(code)) {
                return type;
            }
        }
        throw ApiException.badRequest("未知的账目类型：" + code);
    }
}
