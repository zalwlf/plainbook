package com.jianji.ledger.common;

/**
 * 家庭成员角色。创建者拥有解散家庭、管理成员与更换邀请码的权限。
 */
public enum MemberRole {

    OWNER("owner", "创建者"),
    MEMBER("member", "成员");

    private final String code;
    private final String label;

    MemberRole(String code, String label) {
        this.code = code;
        this.label = label;
    }

    public String code() {
        return code;
    }

    public String label() {
        return label;
    }

    public static MemberRole fromCode(String code) {
        for (MemberRole role : values()) {
            if (role.code.equalsIgnoreCase(code)) {
                return role;
            }
        }
        return MEMBER;
    }
}
