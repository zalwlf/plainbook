package com.jianji.ledger;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.MediaType;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.MockMvc;

import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * 接口冒烟：上下文装配、鉴权边界与演示账号登录。
 * 全链路用例见 scripts/smoke_test.py。
 */
@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
class ApiSmokeTest {

    @Autowired
    private MockMvc mockMvc;

    @Test
    @DisplayName("健康检查不需要令牌")
    void healthIsPublic() throws Exception {
        mockMvc.perform(get("/api/v1/health"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("UP"));
    }

    @Test
    @DisplayName("未携带令牌访问业务接口返回 401")
    void requiresToken() throws Exception {
        mockMvc.perform(get("/api/v1/families"))
                .andExpect(status().isUnauthorized())
                .andExpect(jsonPath("$.code").value("UNAUTHENTICATED"));
    }

    @Test
    @DisplayName("演示账号可登录并获得令牌")
    void demoLogin() throws Exception {
        mockMvc.perform(post("/api/v1/auth/login")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"username":"demo","password":"123456"}
                                """))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.user.displayName").value("陈先生"))
                .andExpect(jsonPath("$.tokenType").value("Bearer"))
                .andExpect(jsonPath("$.expiresIn").value(7200))
                .andExpect(jsonPath("$.accessToken").isNotEmpty());
    }

    @Test
    @DisplayName("错误密码返回 401")
    void wrongPassword() throws Exception {
        mockMvc.perform(post("/api/v1/auth/login")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"username":"demo","password":"nope"}
                                """))
                .andExpect(status().isUnauthorized());
    }

    /* ---------- 账目编辑全链路 ---------- */

    private String login(String username) throws Exception {
        return mockMvc.perform(post("/api/v1/auth/login")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"username\":\"" + username + "\",\"password\":\"123456\"}"))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString(java.nio.charset.StandardCharsets.UTF_8)
                .replaceFirst("(?s).*\"accessToken\":\"([^\"]+)\".*", "$1");
    }

    private String firstId(String token, String path, String arrayKey) throws Exception {
        String body = mockMvc.perform(get("/api/v1" + path)
                        .header("Authorization", "Bearer " + token))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString(java.nio.charset.StandardCharsets.UTF_8);
        // 从 JSON 数组 / 对象里取第一个 id 字段值
        java.util.regex.Matcher m = java.util.regex.Pattern
                .compile("\"" + arrayKey + "\"\\s*:\\s*\"([^\"]+)\"").matcher(body);
        return m.find() ? m.group(1) : null;
    }

    @Test
    @DisplayName("账目可编辑：改金额/标签/日期/备注后查询生效，校验失败返回 400")
    void recordEditFlow() throws Exception {
        String token = login("demo");
        String familyId = firstId(token, "/families", "id");
        String memberId = firstId(token, "/families/" + familyId + "/members", "id");
        String expenseTagId = firstId(token, "/families/" + familyId + "/tags?type=expense", "id");
        String incomeTagId = firstId(token, "/families/" + familyId + "/tags?type=income", "id");

        // 记一笔支出 88.5
        String createBody = "{\"memberId\":\"" + memberId + "\",\"tagId\":\"" + expenseTagId
                + "\",\"type\":\"expense\",\"amount\":88.50,\"date\":\"2026-12-01\",\"note\":\"原始备注\"}";
        String recordId = com.jayway.jsonpath.JsonPath.read(
                mockMvc.perform(post("/api/v1/families/" + familyId + "/records")
                                .header("Authorization", "Bearer " + token)
                                .contentType(MediaType.APPLICATION_JSON)
                                .content(createBody))
                        .andExpect(status().isCreated())
                        .andReturn().getResponse().getContentAsString(java.nio.charset.StandardCharsets.UTF_8),
                "$.id");

        // PATCH：改金额、备注、日期（部分字段）
        mockMvc.perform(patch("/api/v1/records/" + recordId)
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"amount\":123.45,\"note\":\"改过的备注\",\"date\":\"2026-12-03\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.amount").value(123.45))
                .andExpect(jsonPath("$.note").value("改过的备注"))
                .andExpect(jsonPath("$.date").value("2026-12-03"));

        // GET 验证已生效
        mockMvc.perform(get("/api/v1/records/" + recordId)
                        .header("Authorization", "Bearer " + token))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.amount").value(123.45))
                .andExpect(jsonPath("$.tagId").value(expenseTagId));

        // 改成收入标签但类型仍是支出 → 400
        mockMvc.perform(patch("/api/v1/records/" + recordId)
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"tagId\":\"" + incomeTagId + "\"}"))
                .andExpect(status().isBadRequest());

        // 金额非法 → 400
        mockMvc.perform(patch("/api/v1/records/" + recordId)
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"amount\":0}"))
                .andExpect(status().isBadRequest());

        // 类型与标签一起改成收入 → 200
        mockMvc.perform(patch("/api/v1/records/" + recordId)
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"type\":\"income\",\"tagId\":\"" + incomeTagId + "\",\"amount\":66.00}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.type").value("income"))
                .andExpect(jsonPath("$.tagId").value(incomeTagId));

        // 清理
        mockMvc.perform(org.springframework.test.web.servlet.request.MockMvcRequestBuilders
                        .delete("/api/v1/records/" + recordId)
                        .header("Authorization", "Bearer " + token))
                .andExpect(status().isNoContent());
    }
}
