#!/usr/bin/env python3
"""简记后端端到端冒烟测试。

前置：服务已在 http://localhost:8080 运行，且允许演示数据初始化。
用法：python scripts/smoke_test.py
"""

import json
import sys
import urllib.error
import urllib.request

BASE = "http://localhost:8080/api/v1"

passed = 0
failures = []


def call(method, path, token=None, body=None, expect=200, label=""):
    global passed
    url = BASE + path
    data = json.dumps(body).encode("utf-8") if body is not None else None
    request = urllib.request.Request(url, data=data, method=method)
    if data is not None:
        request.add_header("Content-Type", "application/json")
    if token:
        request.add_header("Authorization", "Bearer " + token)
    try:
        with urllib.request.urlopen(request, timeout=15) as response:
            payload = response.read().decode("utf-8")
            status = response.status
    except urllib.error.HTTPError as exc:
        payload = exc.read().decode("utf-8")
        status = exc.code
    except urllib.error.URLError as exc:
        failures.append(f"[连接失败] {method} {path}: {exc}")
        return None
    parsed = json.loads(payload) if payload else None
    if status != expect:
        failures.append(f"[{label or path}] 期望 {expect} 实际 {status}: {payload[:300]}")
    else:
        passed += 1
    return parsed


def check(condition, message):
    global passed
    if condition:
        passed += 1
    else:
        failures.append("[断言] " + message)


def main():
    # 1. 健康检查与鉴权边界
    health = call("GET", "/health", label="健康检查")
    check(health and health.get("status") == "UP", "健康检查应返回 UP")
    call("GET", "/families", expect=401, label="未登录访问应 401")
    call("GET", "/families", token="not-a-token", expect=401, label="非法令牌应 401")

    # 2. 登录演示账号
    auth = call("POST", "/auth/login", body={"username": "demo", "password": "123456"}, label="演示账号登录")
    token = auth["accessToken"]
    refresh = auth["refreshToken"]
    check(auth["user"]["displayName"] == "陈先生", "登录应返回账号昵称")
    check(auth["expiresIn"] == 7200, "访问令牌有效期应为 7200 秒")

    call("POST", "/auth/login", body={"username": "demo", "password": "wrong"}, expect=401, label="错误密码应 401")
    call("GET", "/auth/me", token=token, label="读取当前账号")

    # 3. 家庭
    families = call("GET", "/families", token=token, label="家庭列表")
    check(len(families) == 2, f"演示账号应有 2 个家庭，实际 {len(families)}")
    home = next((f for f in families if f["name"] == "陈家的账本"), None)
    check(home is not None, "应存在演示家庭「陈家的账本」")
    check(home["memberCount"] >= 4, f"演示家庭应至少有 4 位成员，实际 {home['memberCount']}")
    check(home["myRole"] == "owner", "demo 应为家庭创建者")
    family_id = home["id"]

    members = call("GET", f"/families/{family_id}/members", token=token, label="成员列表")
    baseline_members = len(members)
    check(baseline_members >= 4, f"演示家庭至少应有 4 位成员，实际 {baseline_members}")

    # 4. 标签
    tags = call("GET", f"/families/{family_id}/tags", token=token, label="标签列表")
    check(len(tags) == 20, f"预置标签应为 20 个，实际 {len(tags)}")
    expense_tags = [t for t in tags if t["type"] == "expense"]
    income_tags = [t for t in tags if t["type"] == "income"]
    check(len(expense_tags) == 12 and len(income_tags) == 8, "收入/支出标签数量应按预置目录分布")

    new_tag = call("POST", f"/families/{family_id}/tags", token=token,
                   body={"type": "expense", "name": "宠物", "icon": "🐱", "color": "#FF9500"},
                   expect=201, label="新建标签")
    call("POST", f"/families/{family_id}/tags", token=token,
         body={"type": "expense", "name": "宠物", "icon": "🐱", "color": "#FF9500"},
         expect=409, label="重名标签应 409")
    call("PATCH", f"/tags/{new_tag['id']}", token=token,
         body={"name": "毛孩子"}, label="修改标签")
    call("DELETE", f"/tags/{new_tag['id']}", token=token, expect=204, label="删除未使用标签")

    # 5. 账目
    page = call("GET", f"/families/{family_id}/records?range=all&page=1&size=5", token=token, label="账目分页")
    check(len(page["items"]) == 5, "分页应返回 5 条")
    check(page["total"] > 100, f"演示账目应超过 100 条，实际 {page['total']}")
    check(page["totalPages"] == (page["total"] + 4) // 5, "总页数应与总数一致")
    check(page["items"][0]["date"] >= page["items"][-1]["date"], "账目应按日期倒序")

    created = call("POST", f"/families/{family_id}/records", token=token,
                   body={"memberId": members[0]["id"], "tagId": expense_tags[0]["id"],
                         "type": "expense", "amount": 66.66, "date": "2026-12-04",
                         "note": "冒烟测试", "images": []},
                   expect=201, label="新增账目")
    check(str(created["amount"]) == "66.66", "金额应保留两位小数")
    call("GET", f"/records/{created['id']}", token=token, label="账目详情")
    call("POST", f"/families/{family_id}/records", token=token,
         body={"memberId": members[0]["id"], "tagId": expense_tags[0]["id"],
               "type": "expense", "amount": -1, "date": "2026-12-04"},
         expect=400, label="负数金额应 400")
    call("POST", f"/families/{family_id}/records", token=token,
         body={"memberId": members[0]["id"], "tagId": income_tags[0]["id"],
               "type": "expense", "amount": 10, "date": "2026-12-04"},
         expect=400, label="标签类型与账目类型不符应 400")
    call("DELETE", f"/records/{created['id']}", token=token, expect=204, label="删除账目")
    call("GET", f"/records/{created['id']}", token=token, expect=404, label="删除后应 404")

    # 6. 统计
    overview = call("GET", f"/families/{family_id}/statistics/overview?range=all&months=6",
                    token=token, label="统计总览")
    summary = overview["summary"]
    check(summary["count"] > 100, "统计笔数应与账目总数一致")
    check(abs(summary["net"] - (summary["income"] - summary["expense"])) < 0.01, "结余应等于收入减支出")
    check(len(overview["members"]) == baseline_members, "成员统计应覆盖全部成员")
    check(len(overview["monthly"]) >= 6, "月度趋势应至少 6 个点")
    check(abs(sum(t["value"] for t in overview["expenseByTag"]) - summary["expense"]) < 0.01,
          "支出构成合计应等于支出总额")

    member_tags = call("GET", f"/families/{family_id}/statistics/member-tags?range=all", token=token,
                       label="成员标签交叉统计")
    check(len(member_tags) > 0, "成员标签统计不应为空")
    single = call("GET", f"/families/{family_id}/statistics/member-tags?range=all&memberId={members[0]['id']}",
                  token=token, label="单成员标签统计")
    check(all(item["memberId"] == members[0]["id"] for item in single), "单成员统计应只含该成员")

    # 7. 新账号注册、加入家庭与权限
    suffix = str(int(__import__("time").time()))
    newcomer = call("POST", "/auth/register",
                    body={"username": "smoke" + suffix, "password": "abc123", "displayName": "冒烟访客"},
                    expect=201, label="注册新账号")
    new_token = newcomer["accessToken"]
    call("POST", "/auth/register",
         body={"username": "smoke" + suffix, "password": "abc123", "displayName": "重复"},
         expect=409, label="重复账号应 409")
    call("POST", "/auth/register",
         body={"username": "x" + suffix, "password": "123", "displayName": "弱密码"},
         expect=400, label="短密码应 400")

    call("GET", f"/families/{family_id}", token=new_token, expect=403, label="非成员访问家庭应 403")
    call("GET", f"/families/{family_id}/records", token=new_token, expect=403, label="非成员查账目应 403")
    joined = call("POST", "/families/join", token=new_token,
                  body={"inviteCode": home["inviteCode"]}, label="凭邀请码加入")
    check(joined["myRole"] == "member", "加入后角色应为 member")
    call("POST", "/families/join", token=new_token,
         body={"inviteCode": home["inviteCode"]}, expect=409, label="重复加入应 409")
    call("PATCH", f"/families/{family_id}", token=new_token, body={"name": "改名"},
         expect=403, label="非创建者改名应 403")
    call("GET", f"/families/{family_id}", token=new_token, label="加入后可访问家庭")

    # 8. 邀请码轮换与成员移除限制
    rotated = call("POST", f"/families/{family_id}/invite/rotate", token=token, label="轮换邀请码")
    check(rotated["inviteCode"] != home["inviteCode"], "轮换后邀请码应变化")
    owner_member = next(m for m in members if m["role"] == "owner")
    call("DELETE", f"/families/{family_id}/members/{owner_member['id']}", token=token,
         expect=400, label="移除创建者应 400")
    call("DELETE", f"/families/{family_id}", token=new_token, expect=403, label="非创建者解散应 403")

    # 9. 令牌刷新与登出
    refreshed = call("POST", "/auth/refresh", body={"refreshToken": refresh}, label="刷新令牌")
    check(refreshed["refreshToken"] != refresh, "刷新后应轮换刷新令牌")
    call("POST", "/auth/refresh", body={"refreshToken": refresh}, expect=401, label="旧刷新令牌应失效")
    call("GET", "/auth/me", token=refreshed["accessToken"], label="新访问令牌可用")
    call("POST", "/auth/logout", body={"refreshToken": refreshed["refreshToken"]}, expect=204, label="登出")
    call("POST", "/auth/refresh", body={"refreshToken": refreshed["refreshToken"]}, expect=401,
         label="登出后刷新应 401")

    # 10. 清理：移除本次加入的访客，保证脚本可重复执行
    current_members = call("GET", f"/families/{family_id}/members", token=token, label="测试后成员列表")
    visitor = next((m for m in current_members if m["userId"] == newcomer["user"]["id"]), None)
    check(visitor is not None, "新访客应出现在成员列表中")
    if visitor:
        call("DELETE", f"/families/{family_id}/members/{visitor['id']}", token=token, expect=204,
             label="移除测试访客")
        after_cleanup = call("GET", f"/families/{family_id}/members", token=token, label="清理后成员列表")
        check(len(after_cleanup) == baseline_members, "清理后成员数应回到基线")

    # 11. 资源不存在
    call("GET", "/families/fam_not_exist", token=token, expect=404, label="不存在家庭应 404")
    call("GET", "/records/rec_not_exist", token=token, expect=404, label="不存在账目应 404")

    print(f"通过 {passed} 项，失败 {len(failures)} 项")
    for failure in failures:
        print(" - " + failure)
    return 1 if failures else 0


if __name__ == "__main__":
    sys.exit(main())
