# EnglishLearningTools — 系统架构与功能愿景

> 版本：v1.0
> 最后更新：2026-06-06
> 本文档描述 EnglishLearningTools 从个人工具演变为商业化英语学习 SaaS 平台的完整愿景。

---

## 一、产品愿景

**一句话：** 让英语学习者通过日常阅读，无痛积累个性化词汇库，并自动生成与个人背景相关的学习卡片。

### 核心理念

```
阅读 → 标注 → AI 分析（个性化）→ Anki 卡片 → 复习
                                              ↕
                             云端同步 → 网页备份 → 知识图谱
```

与传统背词软件的区别：

| | 传统软件（墨墨/百词斩） | EnglishLearningTools |
|---|---|---|
| 内容来源 | 预制词库 | **从你阅读的真实文本中来** |
| 例句 | 通用例句 | **贴合你的专业和兴趣** |
| 学习方式 | 独立 App | **融在浏览器里，不打断阅读** |
| 数据归属 | 在 App 内 | **可导出、可同步、可分享** |

---

## 二、用户画像

### 目标用户

| 角色 | 特征 | 核心需求 |
|------|------|----------|
| **大学生** | 备考四六级/考研/雅思，大量阅读英文教材 | 阅读中自动摘录生词，生成备考导向的卡片 |
| **职场人士** | 需要阅读英文文档/论文/技术博客 | 能记住专业术语，例句贴合自己的领域 |
| **英语爱好者** | 喜欢读英文原版书和新闻 | 积累地道表达，形成长期学习历史 |

### 典型使用场景

```
早 9:00  在 Hacker News 读一篇技术文章
         → 选中 "resilience" → 自动标注 + AI 分析
         → 生成 Anki 卡片，例句贴合编程领域
         → 卡片自动同步到云端

晚 22:00 打开 Anki Desktop / AnkiDroid
         → 今天积累的卡片自动同步到手机
         → 复习，遇到上周的 "resilience"
         → 标注颜色变淡了，说明已掌握

周末     登录网页端
         → 查看本周阅读过的所有文章
         → 浏览本周积累的词汇云图
         → 发现有人分享了一副 "金融英语" 卡片
         → 一键导入自己的牌组
```

---

## 三、商业模式

### 分层定价

```
                 免费（Free）                付费（Pro）
                ──────────────────────────────────────────────
AI 分析          每月 100 次              按需订阅，更高额度
Prompt 个性化     ✅                        ✅
卡片复制          ✅（TSV 格式）              ✅（TSV 格式）
AnkiConnect       ❌                        ✅ 一键导入
网页标注备份      ❌                        ✅ 云端永久保存
卡片跨设备同步    ❌                        ✅ 云端同步
历史数据导出      ❌                        ✅ 导出为 .apkg / JSON
社区卡片          ❌                        ✅ 浏览/导入社区卡片（规划中）
优先支持          ❌                        ✅
```

### 计费模型

| 维度 | 方案 |
|------|------|
| 计费粒度 | **按 AI 调用次数**（每次调 DeepSeek 算 1 次） |
| 免费额度 | 每月 100 次 |
| 付费模式 | 月订阅 / 年订阅（折扣） |
| 超额处理 | 升级套餐 或 购买附加包 |
| 支付渠道 | Lemon Squeezy（支持中国开发者，自动处理税务） |

### 收费墙设计

**收费不卡"体验"，卡"效率"：**

```
免费用户可以：
  - 做 AI 分析
  - 看到完整的个性化分析结果
  - 复制卡片文本手动导入 Anki

免费用户不能：
  - 一键导入 Anki（需要手动复制粘贴）
  - 云端保存数据（清缓存/换设备 → 数据丢失）
  - 跨设备同步（数据留在本机）

付费体验：
  - 每次分析结果自动备份到云端
  - 一键推送至 Anki Desktop
  - 任何设备登录即恢复全部历史
```

---

## 四、四阶段演进路线

### Phase 1：Prompt 个性化（当前 → 2 周）

**目标：** 验证用户画像→Prompt 注入的技术可行性

```
扩展 options 页 → 填画像（年龄/学历/兴趣等）
                → 扩展发送请求时带 profile 信息
                → 后端注入 system prompt
                → AI 返回个性化分析结果
```

**交付物：**

| 模块 | 改动 |
|------|------|
| 后端 `AiService.java` | 支持 profile 占位符替换 |
| 后端 `prompts/anki-v10.txt` | 改为模板格式（含 `{{profile.*}}`） |
| 后端 `AiRequest.java` | 增加 profile 字段 |
| 扩展 `options/` | 增加用户画像编辑面板 |
| 扩展 `lib/api.js` | 传递 profile 到后端 |

**不做的：**
- ❌ 多用户认证
- ❌ 云端存储
- ❌ AnkiConnect 集成
- ❌ 计费

---

### Phase 2：商业化启动（1-2 月）

**目标：** 跑通注册→付费→导入全流程，获取第一批付费用户

```
用户注册 → 设画像 → 阅读标注 → AI 分析
  ├─ 免费 → 仅能复制卡片
  └─ 付费 → 云端备份 + AnkiConnect 一键导入
```

**交付物：**

| 模块 | 改动 |
|------|------|
| **后端新增** | |
| `SecurityConfig + JWT` | 认证框架 |
| `AuthController` | 注册/登录/刷新 token |
| `ProfileController` | 用户画像 CRUD（入 DB） |
| `AnnotationController` | 标注 + AI 分析的云端备份 |
| `CardController` | 云端卡片保存和查询 |
| `User` entity | 用户账号（含 tier, quota, payment） |
| `UserProfile` entity | 用户画像 |
| `Annotation` entity | 标注 + AI 结果 |
| `Card` entity | 云端卡片 |
| `UsageService` | 月度额度追踪 |
| **后端修改** | |
| `AiService.java` | 加额度校验，从 DB 读 profile |
| `AiRequest.java` | 加 userId（从 JWT 提取） |
| `pom.xml` | 加 Spring Security / JWT / BCrypt |
| **扩展新增** | |
| `login/login.html + login.js` | 登录/注册页面 |
| `lib/auth.js` | token 管理（存/取/刷新/过期） |
| `lib/sync.js` | 标注数据同步到云端 |
| **扩展修改** | |
| `lib/api.js` | 请求带 JWT token |
| `options/` | 移到认证之后，加 Pro 管理面板 |
| `background.js` | AnkiConnect 调用增加付费校验 |
| **接入** | |
| Lemon Squeezy | 支付接入 |

**不做的：**
- ❌ 社区功能
- ❌ .apkg 导出
- ❌ 发音嵌入

---

### Phase 3：生态扩展（3-6 月）

**目标：** 建立竞争壁垒，从"工具"变成"平台"

**功能清单：**

| 功能 | 说明 | 优先级 |
|------|------|--------|
| 卡片社区 | 用户分享卡片、发现热门卡片 | P0 |
| AI 去重 | 生成卡片时检测是否与已有卡片重复 | P0 |
| TTS 发音 | 卡片自动嵌入发音（Amazon Polly / Edge TTS） | P1 |
| .apkg 导出 | 生成 Anki 兼容包，用户可下载直接导入 | P1 |
| Anki 插件 | 熟练度可视化 + 词汇图谱（Anki add-on） | P2 |
| 阅读历史追溯 | 网页端查看所有标注过的文章 + 卡片 | P1 |

---

### Phase 4：自有复习平台（6-12 月）

**目标：** 摆脱对 Anki Desktop 的依赖，拥有完整的用户体验闭环

| 阶段 | 依赖 | 用户体验 |
|------|------|----------|
| Phase 1-3 | 用户必须装 Anki Desktop | ❌ 移动端受限 |
| Phase 4 | 自建 Anki 兼容同步服务器 | ✅ 手机端用 AnkiDroid 连接你的服务 |
| Phase 4+ | 自研 Web/移动复习端 | ✅ 完全掌控体验 |

**做法：**
- 部署开源 [anki-sync-server-rs](https://github.com/ankitects/anki-sync-server-rs) 或自实现同步协议
- 用户从你的 SaaS 同步卡片到 AnkiDroid
- 后续自研复习界面，最终替代 Anki

---

## 五、系统架构

### Phase 1 架构（当前形态）

```
┌─ Chrome Extension ────────────────────────────────────┐
│                                                        │
│  content.js（标注引擎）                                 │
│    ├── 鼠标事件 → 文本选择 → inferType → 高亮           │
│    └── ELT_API.callAiAnalyze()                         │
│                                                        │
│  lib/api.js（API 客户端）                               │
│    └── fetch POST /api/ai/analyze                      │
│                                                        │
│  lib/annotator.js（标注数据模型）                        │
│    └── chrome.storage.local 持久化                      │
│                                                        │
│  options/（设置页）                                     │
│    └── aiPrompt、ankiUrl 等设置（画像编辑将来加）         │
│                                                        │
│  background.js（Service Worker）                        │
│    └── AnkiConnect 代理（预留，当前未打通）               │
└──────────────────────────┬────────────────────────────┘
                           │ POST /api/ai/analyze
                           │ { context, toBeExplainedList, sentence }
                           │ （无认证）
┌─ Spring Boot Backend ────▼────────────────────────────┐
│                                                        │
│  AiController                                         │
│    └─ @PostMapping("/api/ai/analyze")                  │
│                                                        │
│  AiService                                             │
│    ├─ loadSystemPrompt() → 从 classpath 加载 .txt       │
│    ├─ renderTemplate() → 替换 {{profile.*}} 占位符      │
│    └─ buildUserMessage() → 组装 user message            │
│                                                        │
│  DeepSeekClient                                        │
│    ├─ POST {model, messages[system + user], temp}      │
│    └─ 返回 choices[0].message.content                   │
│                                                        │
│  AiLoggingAspect（AOP 全链路日志）                       │
│                                                        │
│  Resources: prompts/anki-v10.txt（模板版）               │
│                                                        │
└────────────────────────────────────────────────────────┘
```

### Phase 2 架构（目标形态）

```
┌─ Chrome Extension ────────────────────────────────────┐
│                                                        │
│  login.html（登录/注册）                                │
│                                                        │
│  lib/auth.js                                           │
│    ├── token 存取（chrome.storage.local）                │
│    ├── 自动刷新 token                                   │
│    └── 过期 → 跳转登录                                 │
│                                                        │
│  lib/sync.js                                           │
│    ├── 标注完成 → 自动同步到云端（付费用户）               │
│    └── 启动时拉取云端数据恢复标注                        │
│                                                        │
│  content.js                                             │
│    └── ELT_API.callAiAnalyze() → 带 JWT                 │
│                                                        │
│  options/                                              │
│    ├── 用户画像编辑                                    │
│    ├── 订阅管理（查看用量、升级 Pro）                     │
│    └── Anki 设置                                      │
│                                                        │
│  background.js                                         │
│    ├── → localhost:8765（AnkiConnect）                  │
│    └── → SaaS API（卡片同步）                            │
│                                                        │
└──────────────────────┬───────────────────────────────┘
                       │ HTTPS + JWT
                       │
┌─ Spring Boot Backend ┴────────────────────────────────┐
│                                                        │
│  ┌── Auth ──────────────────────────────────┐          │
│  │  POST /api/auth/register                 │          │
│  │  POST /api/auth/login         → JWT      │          │
│  │  POST /api/auth/refresh                  │          │
│  └──────────────────────────────────────────┘          │
│                                                        │
│  ┌── Business ───────────────────────────────┐          │
│  │  ProfileController                        │          │
│  │    PUT  /api/profile      → 更新画像       │          │
│  │    GET  /api/profile      → 获取画像       │          │
│  │                                            │          │
│  │  AiController                              │          │
│  │    POST /api/ai/analyze                    │          │
│  │      ├── JWT 校验 → userId                │          │
│  │      ├── 额度检查（callsThisMonth）        │          │
│  │      ├── profile 注入 prompt              │          │
│  │      ├── 调 DeepSeek                     │          │
│  │      └── 额度扣减                        │          │
│  │                                            │          │
│  │  AnnotationController                     │          │
│  │    POST   /api/annotations → 备份标注     │          │
│  │    GET    /api/annotations → 查询历史      │          │
│  │    DELETE /api/annotations/{id}           │          │
│  │                                            │          │
│  │  CardController                           │          │
│  │    POST   /api/cards → 保存卡片           │          │
│  │    GET    /api/cards → 查询卡片库          │          │
│  │    POST   /api/cards/{id}/import-anki     │          │
│  │           → 调 AnkiConnect 推送至桌面      │          │
│  └──────────────────────────────────────────┘          │
│                                                        │
│  ┌── Payment ────────────────────────────────┐          │
│  │  Lemon Squeezy Webhook                    │          │
│  │    → 订阅创建 → tier → pro               │          │
│  │    → 订阅取消 → tier → free              │          │
│  └──────────────────────────────────────────┘          │
│                                                        │
│  ┌── DB ─────────────────────────────────────┐          │
│  │  H2 → 未来 PostgreSQL                     │          │
│  │                                            │          │
│  │  users(id, username, password_hash,        │          │
│  │        email, tier, monthly_quota,         │          │
│  │        calls_this_month, quota_reset_date, │          │
│  │        customer_id, subscription_id)      │          │
│  │                                            │          │
│  │  user_profiles(user_id, age, education,    │          │
│  │                major, interests,           │          │
│  │                reading_history,            │          │
│  │                custom_tags)               │          │
│  │                                            │          │
│  │  annotations(id, user_id, url, page_title, │          │
│  │              text, type, selector,         │          │
│  │              start_offset, end_offset,     │          │
│  │              ai_analysis, card_data,       │          │
│  │              created_at, updated_at)      │          │
│  │                                            │          │
│  │  cards(id, user_id, source_url,            │          │
│  │        source_text, word_or_phrase,        │          │
│  │        definition, example_sentence,       │          │
│  │        deck_name, anki_card_id,            │          │
│  │        imported_to_anki,                   │          │
│  │        created_at, updated_at)            │          │
│  │                                            │          │
│  │  usage_logs(id, user_id, action,           │          │
│  │            timestamp, metadata)           │          │
│  └──────────────────────────────────────────┘          │
│                                                        │
└──────────────────────────┬───────────────────────────┘
                           │
          ┌────────────────┼────────────────┐
          ▼                ▼                ▼
    DeepSeek API    Lemon Squeezy    AnkiConnect
                                       ↑  用户本机
```

---

## 六、核心数据模型（完整）

### User — 用户账号

```java
@Entity
@Table(name = "users")
public class User {
    @Id @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(unique = true, nullable = false)
    private String username;

    @Column(nullable = false)
    private String passwordHash;  // BCrypt

    @Column(unique = true)
    private String email;

    // 计费
    private String tier;               // "free" | "pro"
    private int monthlyQuota;          // 每月额度（免费=100）
    private int callsThisMonth;        // 当月已用
    private LocalDate quotaResetDate;  // 下次重置日期

    // 支付
    private String paymentProvider;    // "lemon_squeezy"
    private String customerId;         // 支付平台 customer ID
    private String subscriptionId;     // 订阅 ID
    private String subscriptionStatus; // "active" | "expired" | "canceled"

    private LocalDateTime createdAt;
    private LocalDateTime updatedAt;
}
```

### UserProfile — 用户画像

```java
@Entity
@Table(name = "user_profiles")
public class UserProfile {
    @Id
    private Long userId;  // 与 User 一对一

    private Integer age;          // 年龄
    private String education;     // 学历（高中/本科/硕士/博士）
    private String major;         // 专业领域

    @Column(columnDefinition = "TEXT")
    private String interests;     // JSON array: ["编程", "金融", "艺术"]

    @Column(columnDefinition = "TEXT")
    private String readingHistory; // 读过什么书 / 常看的内容

    @Column(columnDefinition = "TEXT")
    private String customTags;    // 自定义标签（自由文本）

    // 预留扩展
    private String englishLevel;  // "cet4" | "cet6" | "ielts" | "advanced"
    private String learningGoal;  // "reading" | "writing" | "speaking"

    private LocalDateTime createdAt;
    private LocalDateTime updatedAt;
}
```

### Annotation — 网页标注 + AI 分析备份

```java
@Entity
@Table(name = "annotations")
public class Annotation {
    @Id @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(nullable = false)
    private Long userId;

    @Column(nullable = false)
    private String url;         // 来源网页 URL

    private String pageTitle;   // 网页标题

    @Column(nullable = false)
    private String text;        // 标注的原文

    private String type;        // "word" | "phrase" | "sentence"

    // 位置信息（用于恢复高亮）
    private String selector;    // CSS selector
    private Integer startOffset;
    private Integer endOffset;

    // AI 分析结果
    @Column(columnDefinition = "TEXT")
    private String aiAnalysis;  // AI 返回的完整 Markdown

    // 生成的卡片数据
    @Column(columnDefinition = "TEXT")
    private String cardData;    // JSON

    private LocalDateTime createdAt;
    private LocalDateTime updatedAt;

    @Column(name = "is_deleted")
    private boolean deleted;    // 软删除
}
```

### Card — 云端卡片

```java
@Entity
@Table(name = "cards")
public class Card {
    @Id @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(nullable = false)
    private Long userId;

    private String sourceUrl;   // 来源网页
    private String sourceText;  // 原文句子

    @Column(nullable = false)
    private String wordOrPhrase; // 生词/词组

    @Column(columnDefinition = "TEXT")
    private String definition;  // 释义

    @Column(columnDefinition = "TEXT")
    private String exampleSentence; // AI 生成的个性化例句

    private String deckName;    // 所属牌组

    // Anki 关联
    private String ankiCardId;  // Anki Desktop 中的卡片 ID
    private boolean importedToAnki; // 是否已推送到 Anki

    // 同步
    private String syncStatus;  // "local_only" | "synced" | "modified"

    @Column(columnDefinition = "TEXT")
    private String notes;       // 用户备注

    private LocalDateTime lastReviewedAt; // 最后复习时间
    private LocalDateTime createdAt;
    private LocalDateTime updatedAt;

    @Column(name = "is_deleted")
    private boolean deleted;    // 软删除
}
```

### PromptTemplate — Prompt 模板（Phase 2 入 DB）

```java
@Entity
@Table(name = "prompt_templates")
public class PromptTemplate {
    @Id
    private String id;          // "anki-v10", "dictionary-v4"

    @Column(nullable = false)
    private String name;        // 展示名称

    @Column(columnDefinition = "TEXT", nullable = false)
    private String template;    // 含 {{profile.*}} 占位符

    private String version;
    private boolean isDefault;

    private LocalDateTime createdAt;
    private LocalDateTime updatedAt;
}
```

---

## 七、API 设计（Phase 2 完整版）

### 认证

| 方法 | 路径 | 说明 | 认证 |
|------|------|------|------|
| POST | `/api/auth/register` | 注册 | ❌ |
| POST | `/api/auth/login` | 登录 → 返回 JWT | ❌ |
| POST | `/api/auth/refresh` | 刷新 token | ✅ |
| GET | `/api/auth/me` | 获取当前用户信息 | ✅ |

### 用户画像

| 方法 | 路径 | 说明 | 认证 |
|------|------|------|------|
| GET | `/api/profile` | 获取当前用户画像 | ✅ |
| PUT | `/api/profile` | 全量更新画像 | ✅ |
| PATCH | `/api/profile` | 部分更新画像 | ✅ |

### AI 分析

| 方法 | 路径 | 说明 | 认证 | 额度 |
|------|------|------|------|------|
| POST | `/api/ai/analyze` | AI 分析（含 profile 注入） | ✅ | 扣减 |
| GET | `/api/ai/quota` | 查询剩余额度 | ✅ | - |

请求体：
```json
{
  "context": "The quick brown fox jumps over the lazy dog.",
  "toBeExplainedList": ["quick", "lazy"],
  "toBeExplainedSentence": "",
  "promptId": "anki-v10"
}
```

响应体：
```json
{
  "code": 200,
  "message": "success",
  "data": {
    "analysis": "# 词汇分析\n\n## quick\n- 释义：..."
  }
}
```

额度用尽时：
```json
{
  "code": 429,
  "message": "月度额度已用完，升级 Pro 后可继续使用",
  "data": {
    "upgradeUrl": "https://your-domain.com/pricing"
  }
}
```

### 标注备份

| 方法 | 路径 | 说明 | 认证 |
|------|------|------|------|
| POST | `/api/annotations` | 创建标注备份 | ✅ |
| GET | `/api/annotations` | 查询标注列表（分页） | ✅ |
| GET | `/api/annotations/{id}` | 获取标注详情（含 AI 结果） | ✅ |
| DELETE | `/api/annotations/{id}` | 删除标注（软删除） | ✅ |
| GET | `/api/annotations/sync` | 获取增量更新（用于跨设备同步） | ✅ |

### 云端卡片

| 方法 | 路径 | 说明 | 认证 |
|------|------|------|------|
| POST | `/api/cards` | 保存卡片到云端 | ✅ |
| GET | `/api/cards` | 查询卡片库（分页、搜索、按牌组筛选） | ✅ |
| GET | `/api/cards/{id}` | 获取卡片详情 | ✅ |
| PUT | `/api/cards/{id}` | 编辑卡片 | ✅ |
| DELETE | `/api/cards/{id}` | 删除卡片 | ✅ |
| POST | `/api/cards/{id}/import-anki` | 推送指定卡片到 AnkiConnect | ✅ |
| POST | `/api/cards/batch-import-anki` | 批量推送多张卡片到 AnkiConnect | ✅ |
| GET | `/api/cards/sync` | 增量同步卡片变更 | ✅ |

### 支付

| 方法 | 路径 | 说明 | 认证 |
|------|------|------|------|
| POST | `/api/payment/create-checkout` | 创建结账会话 | ✅ |
| POST | `/api/payment/webhook` | Lemon Squeezy Webhook | ❌（签名验证） |
| GET | `/api/payment/portal` | 订阅管理入口 | ✅ |

---

## 八、Prompt 模板设计

### 模板文件（`anki-v10.txt`，Phase 1 改造版）

```markdown
You are an English learning assistant specialized in helping Chinese learners
master English through personalized content.

## User Profile（用户个性化画像）
- Age: {{profile.age}}
- Education Level: {{profile.education}}
- Major / Field of Study: {{profile.major}}
- Interests: {{profile.interests}}
- Reading Experience: {{profile.readingHistory}}
- Custom Context: {{profile.customTags}}

## Role
You are a personalized English tutor. Tailor ALL examples, explanations, and
learning materials to the user's background, interests, and reading experience
specified above.

## Rules
1. Generate examples that are RELEVANT to the user's field.
   - If the user is in finance: use financial/business contexts
   - If the user is in tech/programming: use software/engineering contexts
   - If the user is in medicine: use clinical/biological contexts
2. Maintain natural, idiomatic English in all examples.
3. Output strictly in the specified format below.

[anki-v10 原有剩余内容...]
```

### 模板引擎逻辑

```java
public String renderTemplate(String templateContent, UserProfile profile) {
    if (profile == null) {
        // 无 profile 时保持原样，或有默认值
        return templateContent
            .replace("{{profile.age}}", "")
            .replace("{{profile.education}}", "")
            .replace("{{profile.major}}", "")
            .replace("{{profile.interests}}", "")
            .replace("{{profile.readingHistory}}", "")
            .replace("{{profile.customTags}}", "");
    }

    return templateContent
        .replace("{{profile.age}}", nullToEmpty(profile.getAge()))
        .replace("{{profile.education}}", nullToEmpty(profile.getEducation()))
        .replace("{{profile.major}}", nullToEmpty(profile.getMajor()))
        .replace("{{profile.interests}}", nullToEmpty(profile.getInterests()))
        .replace("{{profile.readingHistory}}", nullToEmpty(profile.getReadingHistory()))
        .replace("{{profile.customTags}}", nullToEmpty(profile.getCustomTags()));
}

private String nullToEmpty(Object obj) {
    return obj == null ? "" : obj.toString();
}
```

---

## 九、同步与备份设计

### 网页标注同步流程

```
用户完成标注 + AI 分析
       │
       ▼
  chrome.storage.local 保存（所有用户）
       │
       ▼
  用户是否是付费 Pro？
  ├── 否 → 结束（数据仅存本地浏览器）
  └── 是 →
        └── POST /api/annotations  →  云端 DB
              ├── 成功 → 标记 synced = true
              └── 失败 → 队列重试（下次启动时补传）
```

### 跨设备恢复流程

```
用户在新设备登录
       │
       ▼
  扩展启动 → GET /api/auth/me（校验 token）
       │
       ▼
  GET /api/annotations?since={lastSyncTime}
       │
       ▼
  恢复标注到 chrome.storage.local
       │
       ▼
  在高亮模式下恢复所有标注的 DOM 高亮
```

### 卡片同步流程

```
AI 分析完成 → 卡片生成
       │
       ▼
  POST /api/cards（保存到云端，所有付费用户）
       │
       ▼
  用户点击 "导入 Anki"
       │
       ▼
  background.js → POST localhost:8765（AnkiConnect）
       │
       ▼
  成功 → 更新云端 card.importedToAnki = true
  失败 → 显示错误（Anki Desktop 未打开？）
```

---

## 十、关键技术决策理由

| 决策 | 选择 | 理由 |
|------|------|------|
| 前端框架 | Vanilla JS | 无构建工具链，扩展体积小，当前已用且没有迁移必要 |
| 后端框架 | Spring Boot 3.x + Java 17 | 用户专精 Java/Spring，生态成熟 |
| 数据库 | H2 → PostgreSQL | 本地开发零配置，上云切 PostgreSQL 只需改配置 |
| 认证 | JWT（无状态） | 扩展不需要服务端 session，JWT 自包含，适合 REST API |
| 支付 | Lemon Squeezy | 支持中国开发者，自动处理税务，比 Stripe 门槛低 |
| AI 模型 | DeepSeek V4 Flash | 性价比高，支持长上下文（适合大一 prompt + 分析输出） |
| Anki 集成 | AnkiConnect REST API | 官方插件，本地 HTTP 调用，简单可靠 |
| Prompt 存储 | 文件 → DB | 初期文件简单，后期 DB 支持热更新和版本管理 |
| 部署 | 本地 → 云 VPS | 开发阶段不要云成本，验证 PMF 后再上云 |

---

## 十一、风险与应对

| 风险 | 影响 | 应对 |
|------|------|------|
| DeepSeek API 不稳定或涨价 | 成本不可控，用户体验下降 | 抽象 AI Provider 层，可切换模型（Claude / GPT） |
| AnkiConnect 兼容性问题 | 部分用户导入失败 | 同时提供 .apkg 导出作为 fallback |
| 用户数据隐私顾虑 | 用户不愿把标注/卡片上传云端 | ① 明确告知数据用途 ② 提供导出和完全删除功能 ③ 加密存储 |
| GPL 合规模糊地带 | 法律风险 | 不 fork 不修改 Anki，插件用 REST API 通信，确保不构成衍生作品 |
| 付费转化率低 | 收入不达预期 | 先验证免费用户的留存率，转化率 >= 3% 算健康 |
| 扩展在 Manifest V3 的限制 | 某些 API 在 MV3 下受限 | 当前已适配 MV3，后续关注 chrome.storage.session 等新 API |

---

## 十二、附录：文件清单影响范围

### 后端文件（Phase 2 完整版）

**已有（当前）：**
```
src/main/java/com/englishlearning/
├── EnglishLearningApplication.java
├── controller/AiController.java
├── service/AiService.java
├── dto/AiRequest.java, AiResponse.java, ApiResponse.java
├── config/DeepSeekClient.java, RestTemplateConfig.java,
│         CorsConfig.java, AiLoggingAspect.java
├── exception/BusinessException.java, GlobalExceptionHandler.java
```

**新增（Phase 2）：**
```
src/main/java/com/englishlearning/
├── config/SecurityConfig.java
├── config/JwtUtil.java
├── config/JwtAuthFilter.java
├── controller/AuthController.java
├── controller/ProfileController.java
├── controller/AnnotationController.java
├── controller/CardController.java
├── controller/PaymentController.java
├── service/AuthService.java
├── service/ProfileService.java
├── service/AnnotationService.java
├── service/CardService.java
├── service/UsageService.java
├── service/PaymentService.java
├── model/User.java, UserProfile.java, Annotation.java,
│         Card.java, PromptTemplate.java
├── repository/UserRepository.java, UserProfileRepository.java,
│         AnnotationRepository.java, CardRepository.java
├── dto/LoginRequest.java, RegisterRequest.java,
│         TokenResponse.java, AnnotationRequest.java,
│         CardRequest.java
├── interceptor/UsageInterceptor.java
```

### 扩展文件

**已有：**
```
extension/
├── manifest.json, content.js, background.js
├── lib/api.js, storage.js, annotator.js, content-dom.js
├── options/options.html, options.css, options.js
├── popup/popup.html, popup.css, popup.js
```

**新增（Phase 2 单个页）：**
```
extension/
├── lib/auth.js          # 认证 & token 管理
├── lib/sync.js          # 数据云端同步
├── login/login.html     # 登录/注册页
├── login/login.js
├── login/login.css
```

**修改（Phase 2）：**
```
extension/
├── lib/api.js           # 加 JWT header，加 profile/promptId 参数
├── background.js        # AnkiConnect 带付费校验
├── options/options.html # 加画像编辑面板 + Pro 管理
├── options/options.js   # 画像 save/load
├── manifest.json        # 可能加 permissions
```
