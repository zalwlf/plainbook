# -*- coding: utf-8 -*-
"""简记 API 全链路回归：登录 → 记账 → 编辑(PATCH) → 统计联动 → 标签/成员/日历 → 删除。"""
import json
import time
import urllib.request
import urllib.error

BASE = "http://localhost:8080/api/v1"
PASS = 0
FAIL = []


def req(method, path, body=None, token=None, expect=None):
    url = BASE + path
    data = json.dumps(body).encode() if body is not None else None
    r = urllib.request.Request(url, data=data, method=method)
    r.add_header("Content-Type", "application/json")
    if token:
        r.add_header("Authorization", "Bearer " + token)
    try:
        with urllib.request.urlopen(r) as resp:
            status = resp.status
            raw = resp.read().decode()
    except urllib.error.HTTPError as e:
        status = e.code
        raw = e.read().decode()
    try:
        payload = json.loads(raw) if raw else None
    except Exception:
        payload = raw
    if expect is not None and status != expect:
        raise AssertionError("%s %s -> %s (expect %s): %s" % (method, path, status, expect, raw[:300]))
    return status, payload


def check(name, cond, detail=""):
    global PASS
    if cond:
        PASS += 1
        print("  ok  %s" % name)
    else:
        FAIL.append(name)
        print("FAIL  %s  %s" % (name, detail))


def main():
    # ---- 登录 ----
    st, auth = req("POST", "/auth/login", {"username": "demo", "password": "123456"}, expect=200)
    token = auth["accessToken"]
    check("登录成功", st == 200 and token)

    # ---- 登录限速：同一 IP+用户名连错 5 次后第 6 次应 429 ----
    probe = "rl_probe_%d" % int(time.time() * 1000)
    for i in range(5):
        req("POST", "/auth/login", {"username": probe, "password": "wrong%d" % i}, expect=401)
    st, _ = req("POST", "/auth/login", {"username": probe, "password": "wrong5"}, expect=429)
    check("登录失败5次后限速 429", st == 429)

    st, fams = req("GET", "/families", token=token, expect=200)
    fam = fams[0]
    fid = fam["id"]
    check("家庭列表", st == 200 and len(fams) > 0)

    st, members = req("GET", "/families/%s/members" % fid, token=token, expect=200)
    mid = members[0]["id"]
    check("成员列表", st == 200 and len(members) > 0)

    st, etags = req("GET", "/families/%s/tags?type=expense" % fid, token=token, expect=200)
    st, itags = req("GET", "/families/%s/tags?type=income" % fid, token=token, expect=200)
    check("标签带用量", "usageCount" in etags[0])
    etag, itag = etags[0]["id"], itags[0]["id"]

    # ---- 记账 ----
    st, rec = req("POST", "/families/%s/records" % fid, {
        "memberId": mid, "tagId": etag, "type": "expense",
        "amount": 88.5, "date": "2026-12-01", "note": "编辑前备注"
    }, token=token, expect=201)
    rid = rec["id"]
    check("记一笔", st == 201 and rec["amount"] == 88.5)

    # ---- 编辑（部分字段 PATCH）----
    st, upd = req("PATCH", "/records/%s" % rid, {
        "amount": 123.45, "note": "编辑后备注", "date": "2026-12-03"
    }, token=token, expect=200)
    check("PATCH 部分字段", st == 200 and upd["amount"] == 123.45
          and upd["note"] == "编辑后备注" and upd["date"] == "2026-12-03")

    st, got = req("GET", "/records/%s" % rid, token=token, expect=200)
    check("GET 详情生效", got["amount"] == 123.45 and got["tagId"] == etag
          and got["memberId"] == mid)

    # ---- 编辑校验 ----
    st, _ = req("PATCH", "/records/%s" % rid, {"tagId": itag}, token=token)  # 类型仍为支出
    check("标签类型不一致 400", st == 400)
    st, _ = req("PATCH", "/records/%s" % rid, {"amount": 0}, token=token)
    check("非法金额 400", st == 400)
    st, _ = req("PATCH", "/records/%s" % rid, {"type": "income", "tagId": etag}, token=token)
    check("标签类型不一致(改类型) 400", st == 400)

    # ---- 类型+标签一起改 ----
    st, upd2 = req("PATCH", "/records/%s" % rid, {
        "type": "income", "tagId": itag, "amount": 66.0
    }, token=token, expect=200)
    check("类型+标签一起改", upd2["type"] == "income" and upd2["tagId"] == itag)

    # ---- 归属权限：账目只能改/删自己的 ----
    other = members[1]["id"] if len(members) > 1 else mid
    st, _ = req("PATCH", "/records/%s" % rid, {"memberId": other}, token=token)
    check("改归属到他人名下 400", st == 400)

    st, auth2 = req("POST", "/auth/login", {"username": "taitai", "password": "123456"}, expect=200)
    token2 = auth2["accessToken"]
    my_mid2 = next(m["id"] for m in members if m["userId"] == auth2["user"]["id"])
    st, rec2 = req("POST", "/families/%s/records" % fid, {
        "memberId": my_mid2, "tagId": etag, "type": "expense",
        "amount": 10.0, "date": "2026-12-02", "note": "ta记的"
    }, token=token2, expect=201)
    check("另一成员记一笔", st == 201)
    st, _ = req("PATCH", "/records/%s" % rec2["id"], {"amount": 99}, token=token)
    check("改他人账目 403", st == 403)
    st, _ = req("DELETE", "/records/%s" % rec2["id"], token=token)
    check("删他人账目 403", st == 403)
    st, upd4 = req("PATCH", "/records/%s" % rec2["id"], {"amount": 99}, token=token2, expect=200)
    check("改自己账目 200", st == 200 and upd4["amount"] == 99)
    req("DELETE", "/records/%s" % rec2["id"], token=token2, expect=204)

    # ---- 内部转账 ----
    st, tr = req("POST", "/families/%s/transfers" % fid, {
        "toMemberId": other, "amount": 50.0, "date": "2026-12-04", "note": "内部转账回归"
    }, token=token, expect=201)
    check("转账生成两条账目", st == 201 and isinstance(tr, list) and len(tr) == 2, str(tr))
    out_r, in_r = (tr or [None, None])[:2] if tr else (None, None)
    check("转账出账(本人支出)", out_r and out_r["type"] == "expense" and out_r["amount"] == 50.0
          and out_r["memberId"] == mid, str(out_r))
    check("转账入账(对方收入)", in_r and in_r["type"] == "income" and in_r["amount"] == 50.0
          and in_r["memberId"] == other, str(in_r))
    check("两条账目成对关联", out_r and in_r and out_r["transferGroupId"]
          and out_r["transferGroupId"] == in_r["transferGroupId"])
    check("转账备注含双方昵称", out_r and in_r and "转账给" in out_r["note"] and "收到" in in_r["note"])
    st, _ = req("POST", "/families/%s/transfers" % fid, {
        "toMemberId": mid, "amount": 10.0, "date": "2026-12-04"
    }, token=token)
    check("转账给自己 400", st == 400)
    st, _ = req("POST", "/families/%s/transfers" % fid, {
        "toMemberId": other, "amount": 0, "date": "2026-12-04"
    }, token=token)
    check("转账金额0 400", st == 400)
    # ---- 统计口径：转账账目不计入收支统计 ----
    if out_r and in_r:
        st, sm_before = req("GET", "/families/%s/statistics/summary?range=all" % fid, token=token, expect=200)
        # 明细列表仍能看到转账账目
        st, rl = req("GET", "/families/%s/records?range=all&size=200" % fid, token=token, expect=200)
        pair_in_list = [x for x in rl["items"] if x.get("transferGroupId") == out_r["transferGroupId"]]
        check("明细列表含转账账目(带标记字段)", len(pair_in_list) == 2, str(len(pair_in_list)))
        # summary 的收入/支出/结余/笔数都不含转账对：用明细自算（剔除转账）逐项对照
        inc = round(sum(x["amount"] for x in rl["items"]
                        if x["type"] == "income" and not x.get("transferGroupId")), 2)
        exp = round(sum(x["amount"] for x in rl["items"]
                        if x["type"] == "expense" and not x.get("transferGroupId")), 2)
        check("summary 收入不含转账", abs(sm_before["income"] - inc) < 0.01,
              "api=%s calc=%s" % (sm_before["income"], inc))
        check("summary 支出不含转账", abs(sm_before["expense"] - exp) < 0.01,
              "api=%s calc=%s" % (sm_before["expense"], exp))
        st, comp_e = req("GET", "/families/%s/statistics/composition?range=all" % fid, token=token, expect=200)
        transfer_tag_ids = {out_r["tagId"], in_r["tagId"]}
        leak = [t for t in comp_e["expense"] + comp_e["income"] if t["tagId"] in transfer_tag_ids]
        check("收支构成不含转账标签", not leak, str(leak))
        st, nw_x = req("GET", "/families/%s/statistics/net-worth" % fid, token=token, expect=200)
        st, rl_all = req("GET", "/families/%s/records?range=all&size=500" % fid, token=token, expect=200)
        n_stat = len([x for x in rl_all["items"] if not x.get("transferGroupId")])
        check("净资产笔数不含转账", nw_x["count"] == n_stat,
              "net=%s stat=%s" % (nw_x["count"], n_stat))
        # 成员×标签交叉统计是「按标签单独统计」视图：必须包含转账账目并带标记
        st, mt = req("GET", "/families/%s/statistics/member-tags?range=all" % fid, token=token, expect=200)
        mt_out = [r for r in mt if r["memberId"] == mid and r["tagId"] == out_r["tagId"]]
        mt_in = [r for r in mt if r["memberId"] == other and r["tagId"] == in_r["tagId"]]
        check("交叉统计可见转账支出行", bool(mt_out) and mt_out[0]["expense"] >= 50.0
              and mt_out[0]["transfer"] is True, str(mt_out))
        check("交叉统计可见转账收入行", bool(mt_in) and mt_in[0]["income"] >= 50.0, str(mt_in))
        # 明确按转账标签筛选时，summary/members 也必须能查到数（按标签单独统计语义）
        st, sm_tag = req("GET", "/families/%s/statistics/summary?range=all&tagId=%s" % (fid, out_r["tagId"]),
                         token=token, expect=200)
        check("按转账标签筛选 summary 有数", abs(sm_tag["expense"] - 50.0) < 0.01 and sm_tag["count"] == 1,
              str(sm_tag))
        st, mem_tag = req("GET", "/families/%s/statistics/members?range=all&tagId=%s" % (fid, out_r["tagId"]),
                          token=token, expect=200)
        mem_out = [m for m in mem_tag if m["memberId"] == mid and m["expense"] >= 50.0]
        check("按转账标签筛选 members 有数", bool(mem_out), str(mem_tag))

    if out_r and in_r:
        req("DELETE", "/records/%s" % out_r["id"], token=token, expect=204)
        # 入账记录归属对方成员，本人删不掉（权限规则生效），需用对方令牌删除
        st, _ = req("DELETE", "/records/%s" % in_r["id"], token=token)
        check("删他人入账 403（权限生效）", st == 403, str(st))
        req("DELETE", "/records/%s" % in_r["id"], token=token2, expect=204)

    # ---- 标签删除保护：已被账目使用的标签不允许删除 ----
    st, tmp_tag = req("POST", "/families/%s/tags" % fid, {
        "type": "expense", "name": "删保%d" % (int(time.time()) % 10000), "icon": "🧪", "color": "#FF0000"
    }, token=token, expect=201)
    check("新建临时标签", st == 201 and tmp_tag["id"], str(tmp_tag))
    st, rec_t = req("POST", "/families/%s/records" % fid, {
        "memberId": mid, "tagId": tmp_tag["id"], "type": "expense",
        "amount": 5.0, "date": "2026-12-05", "note": "标签保护"
    }, token=token, expect=201)
    st, _ = req("DELETE", "/tags/%s" % tmp_tag["id"], token=token)
    check("使用中标签删除 409", st == 409, str(st))
    req("DELETE", "/records/%s" % rec_t["id"], token=token, expect=204)
    st, _ = req("DELETE", "/tags/%s" % tmp_tag["id"], token=token, expect=204)
    check("无引用标签删除 204", st == 204)

    # ---- 统计接口按功能拆分：每个接口独立断言 ----
    st, sm = req("GET", "/families/%s/statistics/summary?range=all" % fid, token=token, expect=200)
    check("summary 接口（KPI 四项）", st == 200 and all(k in sm for k in ("income", "expense", "net", "count")), str(sm))
    check("summary 笔数含新账", sm["count"] >= 1, str(sm["count"]))

    st, comp = req("GET", "/families/%s/statistics/composition?range=all" % fid, token=token, expect=200)
    check("composition 接口（支出/收入两侧）", st == 200
          and isinstance(comp.get("expense"), list) and isinstance(comp.get("income"), list))
    check("构成含新账标签", any(t["tagId"] == itag for t in comp["income"]), str(len(comp["income"])))
    if comp["income"]:
        vals = [t["value"] for t in comp["income"]]
        check("构成按金额降序", vals == sorted(vals, reverse=True), str(vals))
        check("构成含占比与笔数", all("ratio" in t and "count" in t for t in comp["income"]))

    st, rk = req("GET", "/families/%s/statistics/rank?type=income&limit=1&range=all" % fid, token=token, expect=200)
    check("rank 接口（单侧+截断）", st == 200 and isinstance(rk, list) and len(rk) <= 1, str(len(rk)))
    st, _ = req("GET", "/families/%s/statistics/rank?range=all" % fid, token=token)
    check("rank 缺 type 返回 400", st == 400, str(st))

    st, mems = req("GET", "/families/%s/statistics/members?range=all" % fid, token=token, expect=200)
    check("members 接口（按成员汇总）", st == 200 and isinstance(mems, list) and len(mems) >= 1
          and all(k in mems[0] for k in ("memberId", "income", "expense", "net", "count")), str(len(mems)))

    st, nw = req("GET", "/families/%s/statistics/net-worth" % fid, token=token, expect=200)
    check("net-worth 接口（净资产）", st == 200 and all(k in nw for k in ("income", "expense", "net", "count")), str(nw))
    st, nw_f = req("GET", "/families/%s/statistics/net-worth" % fid, token=token, expect=200)
    check("净资产不受筛选影响（无筛选参数位）", nw == nw_f)
    check("净资产=全部时间口径", nw["count"] == sm["count"], "%s vs %s" % (nw["count"], sm["count"]))

    st, tr_y = req("GET", "/families/%s/statistics/trend?range=year" % fid, token=token, expect=200)
    check("trend=本年12个月", len(tr_y) == 12
          and tr_y[0]["month"].endswith("-01") and tr_y[-1]["month"].endswith("-12"),
          str([m["month"] for m in tr_y]))
    st, tr_q = req("GET", "/families/%s/statistics/trend?range=quarter" % fid, token=token, expect=200)
    check("trend=近3月3个桶", len(tr_q) == 3, str(len(tr_q)))
    st, tr_m = req("GET", "/families/%s/statistics/trend?range=month" % fid, token=token, expect=200)
    check("trend=本月1个桶", len(tr_m) == 1, str(len(tr_m)))

    st, mt = req("GET", "/families/%s/statistics/member-tags?range=all" % fid, token=token, expect=200)
    check("member-tags 接口（成员×标签）", st == 200 and isinstance(mt, list))

    # ---- 日历 ----
    st, cal = req("GET", "/families/%s/records/calendar" % fid, token=token, expect=200)
    check("日历接口", st == 200 and isinstance(cal, list))

    # ---- 删除 ----
    req("DELETE", "/records/%s" % rid, token=token, expect=204)
    st, _ = req("GET", "/records/%s" % rid, token=token)
    check("删除后 404", st == 404)

    # ---- 无鉴权 ----
    st, _ = req("GET", "/records/%s" % rid)
    check("未携带令牌 401", st == 401)

    print("\n%d passed, %d failed" % (PASS, len(FAIL)))
    if FAIL:
        for f in FAIL:
            print("  FAILED:", f)
        raise SystemExit(1)


if __name__ == "__main__":
    main()
