package com.jianji.ledger.common;

import java.security.SecureRandom;
import java.util.Locale;
import java.util.regex.Pattern;

/**
 * 邀请码：8 位大写字母与数字，剔除易混淆的 0 / O / 1 / I，随机空间 32^8。
 * 兼容旧的 6 位纯数字码，输入时统一转大写并忽略分隔符。
 */
public final class InviteCodes {

    private static final String ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
    private static final int LENGTH = 8;
    private static final Pattern FORMAT = Pattern.compile("[A-Z0-9]{6,9}");
    private static final Pattern NOISE = Pattern.compile("[^A-Za-z0-9]");
    private static final SecureRandom RANDOM = new SecureRandom();

    private InviteCodes() {
    }

    /**
     * 规整并校验用户输入的邀请码。
     */
    public static String normalize(String raw) {
        String value = raw == null ? "" : NOISE.matcher(raw).replaceAll("").toUpperCase(Locale.ROOT);
        if (!FORMAT.matcher(value).matches()) {
            throw ApiException.badRequest("邀请码格式不正确（6–9 位字母或数字）");
        }
        return value;
    }

    public static String generate() {
        StringBuilder builder = new StringBuilder(LENGTH);
        for (int i = 0; i < LENGTH; i++) {
            builder.append(ALPHABET.charAt(RANDOM.nextInt(ALPHABET.length())));
        }
        return builder.toString();
    }
}
