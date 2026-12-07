# <img src="assets/icon/jianji-icon-1024.png" width="28" align="top"> Plainbook · 家庭记账本

一款面向家庭的多人记账应用：一家人共用一个账本，每笔账记在谁头上清清楚楚，统计由服务端统一计算，全站只有一个数字来源。

一个 jar 同时提供 REST 接口与前端页面，内置 H2 文件库，启动即用，无需安装数据库。

## 功能

- **多家庭 / 多成员**：一人可属多个家庭，凭邀请码加入，支持户主 / 成员角色、移除成员、解散家庭
- **记账**：收入 / 支出，成员、标签、日期、备注、图片（≤9 张）齐全，支持编辑与删除
- **标签**：20 个预置标签 + 自定义，展示引用笔数，可一键补齐预置标签
- **统计**（服务端计算，随筛选条件联动）：收支汇总、环形构成图、排行榜、按成员汇总、月度趋势、家庭净资产、成员 × 标签交叉明细
- **日历**：按月打点，一眼看出哪天有账
- **导出**：CSV / PDF / PNG 三种格式，按当前筛选范围导出
- **安全**：JWT 访问令牌 + 30 天刷新令牌（轮换、登出即吊销），BCrypt 密码散列
- **双端页面**：桌面 Web（`index.html`）与移动端 H5（`h5.html`）共用同一套接口

## 技术栈

Java 27 · Spring Boot 4.2.0（Web MVC / Data JPA / Security / Validation）· Flyway · H2 · 原生 HTML / CSS / JS 前端（无框架、无构建步骤）

## 快速开始

需要 JDK 27 与 Maven 3.9+：

```bash
mvn -DskipTests package
java -jar server/target/jianji-ledger.jar
```

或直接双击 `server/start.bat`。打开 <http://localhost:8080> 即登录页，接口同端口无跨域。

首次启动自动建表并写入测试数据：

| 账号 | 密码 | 说明 |
| --- | --- | --- |
| `demo` | `123456` | 户主，「陈家的账本」4 名成员、133 笔账目 |
| `taitai` / `nainai` / `xiaochen` | `123456` | 同一家庭的成员 |
| 邀请码 | — | `202612`（陈家的账本）、`112233`（周末旅行基金，空账本） |

部署上线前关闭测试数据播种与重置接口，并删除本地 `data/` 目录：

```bash
JIANJI_DEMO_DATA_ENABLED=false java -jar server/target/jianji-ledger.jar
```

生产环境务必通过环境变量覆盖 `JIANJI_JWT_SECRET`（至少 32 字节）。

### 服务器部署

`scripts/deploy.sh` 一条命令完成发布，**每次部署强制先备份数据库**（停止服务 → 备份
`data/jianji.mv.db.bak-时间戳` → 上传新包 → 启动 → 健康检查）：

```bash
mvn -DskipTests package
scripts/deploy.sh            # 默认取 server/target/jianji-ledger.jar
```

SSH 密码经本地 askpass 脚本注入（默认 `/tmp/askpass.sh`，`DEPLOY_ASKPASS` 可覆盖），
密码不入仓库。回滚：停服 → 用备份覆盖 `jianji.mv.db` → 启动。

## 目录结构

```
├── assets/          应用图标（多尺寸，含透明圆角版）
├── scripts/         部署与回归脚本
│   ├── deploy.sh        服务器部署（每次先备份数据库）
│   ├── api_test.py      接口回归 47 项
│   ├── e2e_edit.py      账目编辑端到端 15 项（CDP 驱动真实页面）
│   ├── e2e_transfer.py  内部转账端到端 13 项
│   ├── e2e_swipe.py     底部弹层下滑关闭手势 8 项
│   └── probe_rename.py  家庭改名同步回归 9 项
└── server/          Spring Boot 单模块应用（详细文档见 server/README.md）
    └── src/main
        ├── java/com/jianji/ledger    controller / service / mapper / entity / dto …
        └── resources
            ├── db/migration/         Flyway 建表脚本
            └── static/               前端页面与脚本，打包进 jar
```

## 接口

REST 接口前缀 `/api/v1`，完整接口表、参数与错误格式见 [server/README.md](server/README.md)。核心分组：

- `auth/*` — 注册、登录、令牌刷新（轮换）与登出
- `families/*` — 家庭增删改查、邀请码、成员、标签
- `records` — 账目分页 / 记账 / 详情 / 编辑 / 删除、日历打点
- `families/{id}/statistics/*` — summary / composition / rank / members / trend / net-worth / member-tags 七个统计接口，按页面功能拆分

除注册、登录、刷新、登出、健康检查与静态页面外，均需 `Authorization: Bearer <accessToken>`。

## 测试

```bash
cd server
mvn test                        # 4 项接口冒烟测试（内存库）

# 以下需服务已启动在 8080
python scripts/smoke_test.py    # 72 项端到端（在 server/ 下执行）
python scripts/api_test.py      # 31 项接口回归
python scripts/e2e_edit.py      # 15 项账目编辑端到端
python scripts/probe_rename.py  # 9 项改名同步回归
```

所有脚本可重复执行。
