package com.jianji.ledger.dto;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;

/**
 * 标签相关的请求与响应。
 */
public final class TagDtos {

    private TagDtos() {
    }

    public record CreateTagRequest(
            @NotBlank(message = "请选择标签类型") String type,
            @NotBlank(message = "请填写标签名称")
            @Size(max = 8, message = "标签名称最多 8 个字")
            String name,
            @Size(max = 8, message = "图标最多 8 个字符") String icon,
            @Pattern(regexp = "^#[0-9A-Fa-f]{6}$", message = "颜色需为 #RRGGBB 格式") String color) {
    }

    public record UpdateTagRequest(
            @Size(max = 8, message = "标签名称最多 8 个字") String name,
            @Size(max = 8, message = "图标最多 8 个字符") String icon,
            @Pattern(regexp = "^#[0-9A-Fa-f]{6}$", message = "颜色需为 #RRGGBB 格式") String color) {
    }

    public record TagResponse(String id,
                              String familyId,
                              String type,
                              String name,
                              String icon,
                              String color,
                              boolean preset,
                              long usageCount) {
    }
}
