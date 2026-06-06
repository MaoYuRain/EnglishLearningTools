# Architecture

## Project Overview

EnglishLearningTools 是一套个人英语学习辅助工具，核心目标是通过 **AI + Anki + 文本标注** 构建高效的英语阅读输入 → 标注分析 → Anki 卡片复习闭环。

当前阶段专注 **Chrome Extension 开发**，扩展直接调用 DeepSeek API（无需后端），实现"在浏览器中阅读 → 标注 → AI 分析 → 自动导入 Anki"的全流程自动化。

---

<div style="color:#888;font-size:13px;margin-top:4px;">
  ⚠️ 此分支 (dev-extension-only) 采用纯扩展架构，无需后端。
  <code>main</code> 分支保留 Spring Boot 后端供服务端代理场景使用。
</div>

## System Architecture

```
┌──────────────────────────────────────────────────────────────┐
│                        Browser                               │
│  ┌──────────────────────────────────────────────────────┐    │
│  │              Chrome Extension                        │    │
│  │                                                      │    │
│  │  ┌──────────┐  ┌──────────┐  ┌──────────────────┐   │    │
│  │  │ Selection│  │Annotation│  │ Anki Reviewer    │   │    │
│  │  │ & Markup │  │  Manager │  │ (Web Anki View)  │   │    │
│  │  └────┬─────┘  └────┬─────┘  └──────────────────┘   │    │
│  │       │              │                               │    │
│  │  ┌────▼──────────────▼─────┐                         │    │
│  │  │    Storage & State      │                         │    │
│  │  │  (chrome.storage.local) │                         │    │
│  │  └────────────────────────┘                         │    │
│  └──────────────────────┬───────────────────────────────┘    │
│                         │ HTTP (localhost:8765)               │
│  ┌──────────────────────┴───────────────────────────────┐    │
│  │              Anki Desktop (AnkiConnect)               │    │
│  └──────────────────────────────────────────────────────┘    │
└──────────────────────────────────────────────────────────────┘
```
```

---

## Module Breakdown

### 1. Chrome Extension (`extension/`)

The front-facing tool that lives in the browser.

| Component | Responsibility | Technology |
|-----------|---------------|------------|
| Content Script | 注入页面，处理文本选择、标注交互 | Vanilla JS, DOM API |
| Popup UI | 扩展图标弹出面板（快速操作入口） | HTML5, CSS3 |
| Settings Page | API Key 配置、用户场景选择、Anki 连接测试 | HTML5, CSS3 |
| Questionnaire | 引导式画像问卷（身份→目标→兴趣→确认），含 AI 分析 | HTML5, CSS3 |
| Onboarding | 首次安装自动弹出问卷，引导用户完成画像配置 | Service Worker |
| Annotation Manager | 管理标注的增删改查，自动同步 | IndexedDB, chrome.storage |
| AI Query | 选中文本 → 直连 DeepSeek API → 展示结果 | Fetch API, DeepSeek API |
| Profile Analyzer | 问卷回答 → AI 分析 → 输出结构化用户画像 | Fetch API, DeepSeek API |
| Prompt Assembler | 根据用户场景动态组装 system prompt | Scene packs + Output specs |
| Anki Reviewer | 网页端浏览/背诵 Anki 卡片 | Vanilla JS |

**Key Files:**
- `extension/manifest.json` — Manifest V3 配置文件
- `extension/content.js` — 页面注入主脚本
- `extension/popup.html/css/js` — 弹出面板
- `extension/options.html/css/js` — 设置页面（场景选择 + API 配置）
- `extension/questionnaire/index.html` — 画像问卷页面（3 步 wizard + 摘要确认）
- `extension/background.js` — Service Worker：右键菜单、消息路由、首次安装 onboarding
- `extension/lib/api.js` — DeepSeek API 客户端、动态 Prompt 组装、画像 AI 分析
- `extension/lib/content-dom.js` — DOM Range 工具函数
- `extension/lib/annotator.js` — 标注数据模型 & 核心工具函数
- `extension/lib/storage.js` — chrome.storage 封装
- `extension/icons/` — 扩展图标（16/48/128 PNG，书本 + EN 设计）
- `extension/tests/` — Jest 单元测试（10 个测试文件，249 个测试用例）

### 1b. Scene Packs (`scenes/`)

JSON 文件定义用户场景的默认画像和输出规范映射：

| File | Scene | Output Spec | 例句字段 |
|------|-------|-------------|---------|
| `base.json` | 基础版（零配置默认） | base | 🖋️ 例句 |
| `student.json` | 学生版 | student | 📚 Study + 🏠 Life |
| `professional.json` | 职场版 | professional | 💼 Work + 🏠 Life |
| `combined.json` | 学生+职场 | combined | 📚 Study + 💼 Work + 🏠 Life |

Scenes 决定输出规范版本和默认用户画像，由 `api.js` 在组装 prompt 时加载。

### 1c. Questionnaire & Onboarding

首次安装时自动打开画像问卷（由 `background.js` 的 `onInstalled` 事件触发）。

```
问卷（Q1-Q6）→ 判断是否需要 AI 分析 →（可选）AI 分析 → 选择 scene + 填充 profile → 组装 prompt
```

- **直接映射**：仅 Q1-Q2 回答 → 无需 AI 调用，直接匹配 scene
- **AI 分析**：Q3-Q6 有任一回答 → 调用 `profile-analyzer.md`（temperature=0，输出 JSON）
- **结果确认**：弹窗展示 AI 生成的画像，用户可编辑后保存

### 1d. Prompts System (`prompts/`)

分层结构，V12 为当前默认版本：

```
prompts/
├── profile-analyzer.md      # 画像分析 prompt（独立于 coach）
├── v12/                     # V12 模块化 prompts（当前默认）
│   ├── 01-identity.md       # 角色 + 用户画像（{placeholders}）
│   ├── 02-core-principles.md# 核心原则（chunk 原则、抽象偏好）
│   ├── 03-decision-framework.md # Anki 决策树
│   ├── 04-output-spec/      # 输出规范（多版本）
│   │   ├── base.md          # 🖋️ 例句
│   │   ├── student.md       # 📚 Study + 🏠 Life
│   │   ├── professional.md  # 💼 Work + 🏠 Life
│   │   └── combined.md      # 📚 Study + 💼 Work + 🏠 Life
│   └── 05-boundaries.md     # 约束 + 角色总结
├── v11/                     # V11 过渡版本
├── anki-v10.txt             # V10 单体 prompt（保留参考）
├── anki-v9.txt              # V9 备用
└── ...

### 2. Spring Boot Backend (`backend/`) — Optional

Local service layer that proxies AI requests and manages Anki & data.
> 此分支 (`dev-extension-only`) 不依赖后端，扩展直连 DeepSeek。
> 后端模块在 `main` 分支维护，用于需要服务端代理/持久化的场景。

| Layer | Responsibility | Status |
|-------|---------------|--------|
| Controller | REST API 端点暴露 | ✅ `AiController` 已实现 |
| Service | 业务逻辑：AI 调用、Anki 同步、词汇管理 | ✅ `AiService` 已实现 |
| Client | DeepSeek API 客户端（独立 Bean，AOP 可拦截） | ✅ `DeepSeekClient` 已实现 |
| AOP Aspect | 全链路日志切面（4 节点：入参→AI 请求→AI 响应→出参） | ✅ `AiLoggingAspect` 已实现 |
| Repository | H2 数据库持久化（Spring Data JPA） | 🔲 待实现 |
| DTO | API 请求/响应模型 | ✅ 已实现 |
| Config | RestTemplate、CORS、Logback | ✅ 已实现 |
| Exception | 全局异常处理 | ✅ 已实现 |

**Key APIs:**

| Endpoint | Method | Description | Status |
|----------|--------|-------------|--------|
| `/api/ai/analyze` | POST | 发送文本 + Prompt 到 DeepSeek AI，返回分析结果 | ✅ |
| `/api/anki/import` | POST | 通过 AnkiConnect 导入卡片到指定牌组 | 🔲 |
| `/api/anki/decks` | GET | 获取用户 Anki 牌组列表 | 🔲 |
| `/api/vocabulary` | GET/POST | 词汇库查询/新增 | 🔲 |
| `/api/prompts` | GET | Prompt 版本列表/内容 | 🔲 |

### 3. Prompts (`prompts/`)

AI 提示词库，分层管理。V12 为当前默认版本，采用 5 模块 + 4 场景输出规范结构。
详见 [1d. Prompts System](#1d-prompts-system-prompts)。

---

## Data Flow

### Onboarding Flow
```
首次安装
  → 自动打开画像问卷
  → Q1 身份（学生/职场/其他，可多选）+ Q2 阶段/行业
  → Q3 学习目标 + Q4 兴趣爱好 + Q5 英文内容 + Q6 自由补充
  → 判断：有 Q3-Q6 回答？ → AI 分析（temperature=0 → JSON profile）
                    无 → 直接映射场景
  → 弹窗展示画像结果 → 用户确认/编辑 → 保存到 storage
  → 后续使用场景化 prompt 进行 AI 分析
```

### AI Analysis Flow
```
阅读网页 → 选中文本
  → 右键菜单"AI 分析选中文本"
  → api.js 读取 userScene + userProfile
  → 组装场景化 prompt（v12 identity + 对应的 output-spec）
  → 调用 DeepSeek API
  → 返回语块分析 + Anki 卡片文本
  → 用户手动导入 Anki（AnkiConnect 集成待实现）
```

---

## Technology Decisions

### Why Vanilla JS (not React/Vue)
| Factor | Decision |
|--------|----------|
| 复杂度 | 个人小工具，SPA 框架过度设计 |
| 体积 | 无依赖 → 扩展更小、更快 |
| 维护 | 不需要构建工具链 |
| 兼容 | 可以直接复用 v15 标注工具的代码经验 |
| Manifest V3 | 原生支持 ES Modules，现代 API 足够用 |

### Why Spring Boot (not Node.js/Python)
| Factor | Decision |
|--------|----------|
| 熟悉度 | 用户专精 Java/Spring，开发效率最高 |
| API Key 保护 | 扩展直连 DeepSeek（`dev-extension-only`）；后端代理（`main`）两种方案并存 |
| AnkiConnect | 扩展通过 background.js 代理请求 AnkiConnect，不依赖后端 |
| 数据持久化 | JPA + H2 零配置，适合需要服务端持久化的场景 |
| 可扩展性 | 后期可无缝升级到 MySQL/PostgreSQL |

> 当前分支 (`dev-extension-only`) 扩展直连 DeepSeek，API Key 存储在 chrome.storage.sync。
> `main` 分支仍保留后端代理方案，API Key 存储在后端配置中。

### Why H2 (not MySQL/PostgreSQL)
| Factor | Decision |
|--------|----------|
| 零安装 | 嵌入式数据库，个人工具不用管理数据库服务 |
| 文件存储 | 单文件 `data.mv.db`，备份迁移方便 |
| JPA 兼容 | 标准的 SQL 语法，后期可切换到其他数据库 |
| 场景匹配 | 个人单用户使用，不需要并发连接池 |

### Why AnkiConnect (not other methods)
| Factor | Decision |
|--------|----------|
| 功能完整 | 支持导入/查询/牌组管理/笔记类型管理 |
| 本地通信 | HTTP 本地接口，延迟低 |
| 官方插件 | 成熟稳定，社区维护 |
| 局限 | 需要 Anki Desktop 运行，但个人使用场景 OK |

---

## Directory Structure (Planned)

```
EnglishLearningTools/
├── .gitignore
├── CLAUDE.md                          # Project instructions for Claude Code
├── README.md
├── 英语学习流程.md                     # Project background (Chinese)
│
├── extension/                         # Chrome Extension (Manifest V3)
│   ├── manifest.json
│   ├── content.js                     # Content script
│   ├── background.js                  # Service worker
│   ├── popup/                         # Popup UI
│   │   ├── popup.html
│   │   ├── popup.css
│   │   └── popup.js
│   ├── options/                       # Settings page
│   │   ├── options.html
│   │   ├── options.css
│   │   └── options.js
│   ├── lib/                           # Shared utilities
│   │   ├── annotator.js               # Annotation logic / data model
│   │   ├── content-dom.js             # DOM Range / highlight utilities (extracted for testing)
│   │   ├── storage.js                 # IndexedDB wrapper
│   │   ├── api.js                     # DeepSeek API 客户端（直连）
│   │   └── anki-reviewer.js           # Anki card reviewer
│   ├── icons/                         # Extension icons
│   └── styles/                        # Shared styles
│
├── backend/                           # Spring Boot Backend
│   ├── pom.xml
│   ├── src/
│   │   ├── main/
│   │   │   ├── java/com/englishlearning/
│   │   │   │   ├── EnglishLearningApplication.java
│   │   │   │   ├── controller/
│   │   │   │   │   ├── AiController.java           # ✅ 已实现
│   │   │   │   │   ├── AnkiController.java         # 🔲 待实现
│   │   │   │   │   └── VocabularyController.java   # 🔲 待实现
│   │   │   │   ├── service/
│   │   │   │   │   ├── AiService.java              # ✅ 已实现
│   │   │   │   │   ├── AnkiService.java            # 🔲 待实现
│   │   │   │   │   └── VocabularyService.java      # 🔲 待实现
│   │   │   │   ├── model/
│   │   │   │   │   ├── Vocabulary.java             # 🔲 待实现
│   │   │   │   │   └── Annotation.java             # 🔲 待实现
│   │   │   │   ├── repository/
│   │   │   │   │   ├── VocabularyRepository.java   # 🔲 待实现
│   │   │   │   │   └── AnnotationRepository.java   # 🔲 待实现
│   │   │   │   ├── dto/
│   │   │   │   │   ├── AiRequest.java
│   │   │   │   │   ├── AiResponse.java
│   │   │   │   │   ├── AnkiImportRequest.java      # 🔲 待实现
│   │   │   │   │   └── ApiResponse.java
│   │   │   │   ├── config/
│   │   │   │   │   ├── RestTemplateConfig.java
│   │   │   │   │   ├── CorsConfig.java
│   │   │   │   │   ├── DeepSeekClient.java
│   │   │   │   │   └── AiLoggingAspect.java
│   │   │   │   └── exception/
│   │   │   │       ├── GlobalExceptionHandler.java
│   │   │   │       └── BusinessException.java
│   │   │   └── resources/
│   │   │       ├── application.yml
│   │   │       ├── application-local.yml            # 本地配置（Git ignored）
│   │   │       ├── prompts/
│   │   │       │   ├── anki-v10.txt                 # 从项目根目录 prompts/ 复制（当前默认）
│   │   │       │   └── anki-v9.txt                  # 从项目根目录 prompts/ 复制（保留）
│   │   │       ├── logback-spring.xml               # ✅ 日志配置
│   │   │       └── schema.sql                       # 🔲 待实现
│   │   └── test/
│   │       └── java/com/englishlearning/
│   │           ├── controller/
│   │           │   └── AiControllerTest.java        # ✅ MockMvc 集成测试
│   │           ├── dto/
│   │           │   └── ApiResponseTest.java         # ✅ 单元测试
│   │           └── service/
│   │           ├── config/
│   │           │   └── AiLoggingAspectTest.java        # ✅ AOP Bean 加载测试
│   │               └── AiServiceTest.java           # ✅ Mock RestTemplate 单元测试
│   └── data/                          # H2 database files (gitignored)
│
├── prompts/                           # AI Prompt library
│   ├── anki-v10.txt                   # Core: Anki card generation (V10, current default)
│   ├── anki-v9.txt                    # Core: Anki card generation (V9, retained for rollback)
│   ├── dictionary-v4.txt              # Word/phrase analysis (V4)
│   ├── coach-prompt.md                # Two-stage coach
│   └── subtitle-prompt.txt            # Subtitle cleaning
│
├── tools/                             # HTML tools
│   ├── text-annotator-v15.html        # Desktop annotation tool (v15)
│   ├── text-annotator-mobile.html     # Mobile CET-4 tool
│   └── subtitle-cleaner.html          # Subtitle cleaner
│
└── docs/                              # Documentation
    ├── Architecture.md
    ├── COMMIT_CONVENTION.md
    ├── CONTRIBUTING.md
    └── API.md                         # (future)
```

---

## Key Design Principles

1. **渐进增强** — MVP 优先扩展核心标注 + AI 分析 + Anki 导入，后续加上网页端复习
2. **本地优先** — 数据先存本地，后端只做代理和加速，不依赖云服务
3. **Prompt 即配置** — AI 行为由 Prompt 驱动，代码中不硬编码 AI 逻辑
4. **零构建** — 前端无构建工具链，后端标准 Maven 构建
5. **个人工具** — 不追求高并发、分布式、用户体系，保持简单

---

## Future Considerations

- **云端同步**: 后续如果需要多设备同步，后端可部署到云服务器（Railway / Fly.io 等轻量平台）
- **多人使用**: 如需共享词汇库，Spring Boot 可无缝集成 Spring Security + JWT
- **移动端**: 现阶段专注桌面 Chrome 扩展，后续考虑移动端浏览器扩展
- **数据库升级**: H2 → PostgreSQL 只需改 application.yml 配置
