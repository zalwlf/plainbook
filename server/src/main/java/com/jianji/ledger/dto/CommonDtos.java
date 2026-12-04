package com.jianji.ledger.dto;

import java.time.Instant;
import java.util.List;

/**
 * 通用响应体。
 */
public final class CommonDtos {

    private CommonDtos() {
    }

    public record PageResponse<T>(List<T> items, int page, int size, long total, int totalPages) {

        public static <T> PageResponse<T> of(List<T> items, int page, int size, long total) {
            int totalPages = size <= 0 ? 0 : (int) ((total + size - 1) / size);
            return new PageResponse<>(List.copyOf(items), page, size, total, totalPages);
        }
    }

    public record ApiError(String code, String message, List<String> details, Instant timestamp, String path) {

        public static ApiError of(String code, String message, String path) {
            return new ApiError(code, message, List.of(), Instant.now(), path);
        }

        public static ApiError of(String code, String message, List<String> details, String path) {
            return new ApiError(code, message, details == null ? List.of() : List.copyOf(details),
                    Instant.now(), path);
        }
    }
}
