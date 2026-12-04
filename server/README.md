# 简记 · 家庭账本服务端

单模块 Spring Boot 应用，同时提供 REST 接口与前端页面托管。默认 H2 文件库，启动即用。

## 技术栈

Java 27（OpenJDK）· Spring Boot 4.2.0 · Spring Data JPA · Spring Security（JWT + BCrypt）· Flyway · H2

## 目录

```
src/main
├── java/com/jianji/ledger
│   ├── controller/    REST 接口，只做参数绑定与状态码
│   ├── service/       业务逻辑、事务、权限判定
│   ├── mapper/        Spring Data JPA 数据访问
│   ├── entity/        JPA 实体，与表结构一一对应
│   ├── dto/           请求/响应对象与实体映射
│   ├── common/        枚举、异常、工具（日期区间、邀请码、JSON）
│   ├── security/      JWT 签发与刷新令牌编解码
│   ├── config/        Security、CORS、测试数据初始化
│   └── exception/     全局异常处理
└── resources
    ├── application.yml          主配置
    ├── application-dev.yml      开发配置（静态资源读源码目录）
    ├── db/migration/V1__init.sql
    └── static/                  前端页面与资源，打包进 jar
        ├── index.html           登录 / 注册
        ├── h5.html              主应用
        ├── css/
        └── js/
```

调用方向单向：controller → service → mapper → entity。事务用 `@Transactional` 标在 service 方法上。

## 启动

```bash
mvn -DskipTests package
java -jar target/jianji-ledger.jar
```

或双击 `start.bat`。打开 <http://localhost:8080> 就是登录页，接口同端口，不存在跨域。

### 内置测试数据

首次启动（库为空时）自动建表并写入一批测试数据，方便直接登录试用：

| 账号 | 密码 | 说明 |
| --- | --- | --- |
| `demo` | `123456` | 户主，拥有「陈家的账本」（4 名成员、133 笔账目） |
| `taitai` | `123456` | 同一家庭的成员 |
| `nainai` | `123456` | 同一家庭的成员 |
| `xiaochen` | `123456` | 同一家庭的成员 |

两个家庭的邀请码：`202612`（陈家的账本）、`112233`（周末旅行基金，空账本，适合试加入流程）。
这些账号只存在于后端，前端页面不展示。

**预置正式账号（不造测试账目）**：`jianji.bootstrap.accounts` 配置账号清单，启动时账号不存在则创建，
并为每个账号建一个家庭、补齐预置标签；已存在则跳过。关闭注册的生产环境用它开设账号：

```yaml
jianji:
  registration:
    enabled: false
  bootstrap:
    accounts:
      - username: mengen
        password: '...'
        display-name: 刘先生
```

**交付前关掉播种与重置接口**（库里已有数据不会自动清除，需要一并删掉 `data/` 目录）：

```bash
JIANJI_DEMO_DATA_ENABLED=false java -jar target/jianji-ledger.jar
```

## 前端托管

页面就在 `src/main/resources/static/`，打包进 jar，由 Spring Boot 默认静态资源机制在同一个端口提供，**不需要 nginx**：

- `GET /` 自动映射到 `static/index.html`（欢迎页），`h5.html` 等子页同目录；
- 静态资源命名空间只有 `classpath:/static/`，`pom.xml`、`data/*.db` 根本不在其中，天然没有目录穿越问题，也不需要额外的路径白名单；
- 静态资源只发 `Cache-Control: no-cache` + ETag，改完刷新即生效，命中缓存时是 304；
- 只想要接口时，删掉 `static/` 重新打包即可。

页面里 css/js 全是相对路径引用，挪位置不影响。

### 开发期改页面

默认读的是 `target/classes/static/`（构建时拷过去的），所以改完源码要重新打包。想在开发时改完即刷新：

```bash
mvn spring-boot:run -Dspring-boot.run.profiles=dev
```

`application-dev.yml` 把 `spring.web.resources.static-locations` 指向了 `src/main/resources/static/`，直接读源码目录。生产（打 jar 跑）不会加载这个配置。

## 接口

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| POST | `/api/v1/auth/register` | 注册，返回令牌（`jianji.registration.enabled=false` 时 403 拒绝） |
| POST | `/api/v1/auth/login` | 登录 |
| POST | `/api/v1/auth/refresh` | 刷新令牌（轮换） |
| POST | `/api/v1/auth/logout` | 登出，吊销刷新令牌 |
| POST | `/api/v1/auth/change-password` | 修改密码：验证原密码，成功后吊销全部刷新令牌，需重新登录 |
| GET | `/api/v1/auth/me` | 当前账号 |
| GET/POST | `/api/v1/families` | 我的家庭 / 新建 |
| GET/PATCH/DELETE | `/api/v1/families/{id}` | 详情 / 改名 / 解散 |
| POST | `/api/v1/families/join` | 凭邀请码加入 |
| POST | `/api/v1/families/{id}/invite/rotate` | 轮换邀请码 |
| GET | `/api/v1/families/{id}/members` | 成员列表 |
| DELETE | `/api/v1/families/{id}/members/{memberId}` | 移除成员 |
| GET/POST | `/api/v1/families/{id}/tags` | 标签列表 / 新建 |
| PATCH/DELETE | `/api/v1/tags/{id}` | 修改 / 删除标签 |
| POST | `/api/v1/families/{id}/tags/restore-preset` | 补齐预置标签 |
| GET/POST | `/api/v1/families/{id}/records` | 账目分页 / 记账（`type` `memberId` `tagId` `range` `month` `year` `from` `to` `keyword` + `page` `size`） |
| GET | `/api/v1/families/{id}/records/calendar` | 日历打点：`[{date, count}]`，一天一行 |
| GET/PATCH/DELETE | `/api/v1/records/{id}` | 账目详情 / 编辑（部分字段，`memberId` `tagId` `type` `amount` `date` `note` `images` 可选）/ 删除 |
| GET | `/api/v1/families/{id}/statistics/summary` | 收支汇总（KPI 四项：收入/支出/结余/笔数） |
| GET | `/api/v1/families/{id}/statistics/composition` | 收支构成：支出侧与收入侧各一份按标签聚合列表（环形图） |
| GET | `/api/v1/families/{id}/statistics/rank` | 支出/收入排行榜：`type` 必填（expense\|income），`limit` 可选截断，按金额降序 |
| GET | `/api/v1/families/{id}/statistics/members` | 按家庭成员汇总：每位成员的收入/支出/净额/笔数 |
| GET | `/api/v1/families/{id}/statistics/trend` | 月度趋势：按筛选区间的自然月分桶（本月=1 桶、近3月=3 桶、本年=12 桶） |
| GET | `/api/v1/families/{id}/statistics/net-worth` | 家庭净资产：全部时间口径，不接受筛选参数 |
| GET | `/api/v1/families/{id}/statistics/member-tags` | 成员 × 标签明细，按 `(memberId, tagId)` 一行 |
| POST | `/api/v1/dev/reset` | 清空并重建测试数据（需登录，仅内置数据开关打开时注册） |
| GET | `/api/v1/health` | 健康检查 |

除注册、登录、刷新、登出、健康检查与静态页面外，均需 `Authorization: Bearer <accessToken>`。

家庭响应里的 `memberCount`、`recordCount` 供列表直接展示；标签响应里的 `usageCount` 是引用笔数，标签管理直接用，不再由前端数。

账目列表单页默认 20、上限 500，按 `totalPages` 翻页。统计（除 `net-worth` 固定全量口径外）与账目列表共用同一套筛选参数，所以页面上的筛选条件改一次，两类请求的统计口径必然一致。

错误响应统一为 `{code, message, details, timestamp, path}`：400 参数错误、401 未认证、403 非成员或权限不足、404 资源不存在、409 冲突（重名标签、重复加入、账号已存在）。

## 前端数据层

页面不存业务数据，每个视图自己向接口要：

- `js/api.js`：只负责 HTTP。解析接口地址（同源 `/api/v1`）、注入 Bearer、401 自动续期（单飞，并发请求只换一次令牌）、把失败统一成 `ApiError`。
- `js/store.js`：`Store.summary / composition / rank / members / trend / netWorth / memberTags / page / allRecords / calendar` 与接口一一对应，只做字段改名（`displayName → name` 等），不做聚合。

页面与接口的对应关系：

| 区块 | 数据来源 |
| --- | --- |
| 首页 KPI | `statistics/summary` |
| 首页 环形图（收支构成） | `statistics/composition` |
| 首页 排行榜 | `statistics/rank?type=…&limit=6` |
| 首页 成员汇总 | `statistics/members` |
| 首页 最新 5 笔 | `records?page=1&size=5` |
| 统计详情 KPI / 构成 / 成员净额 | `statistics/summary` + `composition` + `members`（独立筛选参数） |
| 成员统计 KPI / 成员卡片 / 标签明细 | `statistics/summary` + `members` + `member-tags` |
| 全部明细、成员明细 | `records` 分页，滚动加载 |
| 账户 净资产 / 笔数 | `statistics/net-worth` |
| 账目详情弹层 | `records/{id}`（列表捎带的数据命中缓存时直接用，未命中问服务端） |
| 标签管理 用量 | `tags` 的 `usageCount` |
| 日历圆点 | `records/calendar` |
| 导出 CSV / PDF / PNG | 笔数用 `statistics/summary`；点格式时 `summary + composition + members` 与 `records` 逐页拉全量一起取 |
| 编辑账目 | `PATCH /records/{id}`，保存后刷新统计、明细与日历圆点 |

统计全部由服务端算（`StatisticsService`），前端 store.js 里没有任何聚合代码——同一套筛选条件下全站只有一个数字来源。写操作（记账、编辑、删除）成功后重新请求受影响视图，避免「有的刷新了、有的还是旧值」；连续切换筛选时用请求序号丢弃过期响应。

本地只保留令牌（`jianji.tokens.v2`）与当前家庭（`jianji.family.v2.<userId>`，界面偏好）。

## 测试

```bash
mvn test                        # 4 项接口冒烟测试（内存库）
python scripts/smoke_test.py    # 72 项端到端，需服务已启动
```

`smoke_test.py` 覆盖鉴权边界、标签与账目增删改查、分页、统计口径、邀请码加入、令牌轮换与登出，可重复执行。

## 配置

`src/main/resources/application.yml`。生产环境务必通过环境变量覆盖 `JIANJI_JWT_SECRET`（至少 32 字节）；`JIANJI_DEMO_DATA_ENABLED=false` 可关掉测试数据播种与重置接口；跨域默认放行 `http://localhost:*` 与 `http://127.0.0.1:*`。
