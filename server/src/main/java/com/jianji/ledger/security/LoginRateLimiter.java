package com.jianji.ledger.security;

import com.jianji.ledger.common.ApiException;
import org.springframework.stereotype.Component;

import java.time.Duration;
import java.time.Instant;
import java.util.ArrayDeque;
import java.util.Deque;
import java.util.Iterator;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;

/**
 * 登录限速：按「IP + 用户名」与「IP 总量」两级滑动窗口统计失败次数，
 * 超过阈值后在窗口内直接拒绝登录尝试，防止在线爆破。
 * 只记内存，重启即清零；记录惰性过期，不设后台任务。
 */
@Component
public class LoginRateLimiter {

    /** 同一 IP 对同一用户名：窗口内最多失败次数 */
    private static final int MAX_FAILS_PER_KEY = 5;
    /** 同一 IP 对全部用户名：窗口内最多失败总次数（防换用户名扫描） */
    private static final int MAX_FAILS_PER_IP = 30;
    /** 统计窗口 */
    private static final Duration WINDOW = Duration.ofMinutes(10);
    /** 触发全表清扫的记录数阈值 */
    private static final int SWEEP_THRESHOLD = 10_000;

    private final Map<String, Deque<Instant>> failures = new ConcurrentHashMap<>();

    /** 登录尝试前调用：窗口内失败过多则直接拒绝。 */
    public void checkAllowed(String ip, String username) {
        if (count(keyOf(ip, username)) >= MAX_FAILS_PER_KEY
                || count(ip) >= MAX_FAILS_PER_IP) {
            throw ApiException.tooManyRequests("失败次数过多，请 10 分钟后再试");
        }
    }

    /** 登录失败时记账。 */
    public void recordFailure(String ip, String username) {
        record(keyOf(ip, username));
        record(ip);
    }

    /** 登录成功时清除该「IP + 用户名」的失败记录。 */
    public void clearOnSuccess(String ip, String username) {
        failures.remove(keyOf(ip, username));
    }

    private void record(String key) {
        Instant now = Instant.now();
        if (failures.size() > SWEEP_THRESHOLD) {
            sweep(now.minus(WINDOW));
        }
        failures.computeIfAbsent(key, k -> new ArrayDeque<>()).addLast(now);
    }

    private int count(String key) {
        Deque<Instant> stamps = failures.get(key);
        if (stamps == null) {
            return 0;
        }
        Instant cutoff = Instant.now().minus(WINDOW);
        synchronized (stamps) {
            while (!stamps.isEmpty() && stamps.peekFirst().isBefore(cutoff)) {
                stamps.pollFirst();
            }
            return stamps.size();
        }
    }

    private void sweep(Instant cutoff) {
        Iterator<Map.Entry<String, Deque<Instant>>> it = failures.entrySet().iterator();
        while (it.hasNext()) {
            Map.Entry<String, Deque<Instant>> entry = it.next();
            Deque<Instant> stamps = entry.getValue();
            synchronized (stamps) {
                stamps.removeIf(stamp -> stamp.isBefore(cutoff));
                if (stamps.isEmpty()) {
                    it.remove();
                }
            }
        }
    }

    private static String keyOf(String ip, String username) {
        return ip + "|" + (username == null ? "" : username.strip().toLowerCase());
    }
}
