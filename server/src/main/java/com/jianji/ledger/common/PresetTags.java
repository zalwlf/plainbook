package com.jianji.ledger.common;

import java.util.List;

/**
 * 新建家庭时预置的常用标签。每个家庭独立一套，可改名、换色、删除。
 */
public final class PresetTags {

    public record Preset(RecordType type, String name, String icon, String color) {
    }

    public static final List<Preset> ALL = List.of(
            new Preset(RecordType.EXPENSE, "餐饮", "🍚", "#FF9500"),
            new Preset(RecordType.EXPENSE, "交通", "🚌", "#007AFF"),
            new Preset(RecordType.EXPENSE, "购物", "🛍️", "#FF2D55"),
            new Preset(RecordType.EXPENSE, "居住", "🏠", "#5856D6"),
            new Preset(RecordType.EXPENSE, "娱乐", "🎬", "#AF52DE"),
            new Preset(RecordType.EXPENSE, "医疗", "💊", "#30B0C7"),
            new Preset(RecordType.EXPENSE, "教育", "📚", "#34C759"),
            new Preset(RecordType.EXPENSE, "通讯", "📱", "#5AC8FA"),
            new Preset(RecordType.EXPENSE, "人情", "🎁", "#FF3B30"),
            new Preset(RecordType.EXPENSE, "旅行", "✈️", "#00C7BE"),
            new Preset(RecordType.EXPENSE, "日用", "🧺", "#A2845E"),
            new Preset(RecordType.EXPENSE, "其他", "📦", "#8E8E93"),
            new Preset(RecordType.INCOME, "工资", "💼", "#34C759"),
            new Preset(RecordType.INCOME, "奖金", "🏆", "#FF9500"),
            new Preset(RecordType.INCOME, "理财", "📈", "#007AFF"),
            new Preset(RecordType.INCOME, "兼职", "🧰", "#5856D6"),
            new Preset(RecordType.INCOME, "红包", "🧧", "#FF3B30"),
            new Preset(RecordType.INCOME, "报销", "🧾", "#5AC8FA"),
            new Preset(RecordType.INCOME, "退款", "↩️", "#30B0C7"),
            new Preset(RecordType.INCOME, "其他", "✨", "#8E8E93")
    );

    private PresetTags() {
    }
}
