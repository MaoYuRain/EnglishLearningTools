# Architecture

## Project Overview

EnglishLearningTools 是一套个人英语学习辅助工具，核心目标是通过 **AI + Anki + 文本标注** 构建高效的英语阅读输入 → 标注分析 → Anki 卡片复习闭环。

当前阶段专注 **Chrome Extension 开发**，配合 Spring Boot 后端服务，实现"在浏览器中阅读 → 标注 → AI 分析 → 自动导入 Anki"的全流程自动化。

---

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
│  │  │  (chrome.storage.local  │                         │    │
│  │  │   / IndexedDB)         │                         │    │
│  │  └────────────────────────┘                         │    │
│  └──────────────────┬───────────────────────────────────┘    │
│                     │ REST API (JSON)                        │
│                     ▼                                        │
│  ┌──────────────────────────────────────────────────────┐    │
│  │           Spring Boot Backend (localhost)            │    │
│  │                                                      │    │
│  │  ┌──────────┐  ┌──────────┐  ┌──────────────────┐   │    │
│  │  │ AI Proxy │  │   Anki   │  │ Vocabulary       │   │    │
│  │  │ Controller│  │  Service │  │ Manager          │   │    │
│  │  └────┬─────┘  └────┬─────┘  └────────┬─────────┘   │    │
│  │       │              │                 │             │    │
│  │  ┌────▼─────┐  ┌────▼─────┐  ┌────────▼─────────┐   │    │
│  │  │ DeepSeek │  │AnkiConnect│  │  H2 Database     │   │    │
│  │  │ API      │  │ Plugin    │  │  (词汇库/卡片记录) │   │    │
│  │  └──────────┘  └────┬─────┘  └──────────────────┘   │    │
│  └──────────────────────┼──────────────────────────────┘    │
│                         │                                    │
└─────────────────────────┼────────────────────────────────────┘
                          │
              ┌───────────▼───────────┐
              │    Anki Desktop       │
              │   (AnkiConnect)       │
              └───────────────────────┘
```

---

## Module Breakdown

### 1. Chrome Extension (`extension/`)

The front-facing tool that lives in the browser.

| Component | Responsibility | Technology |
|-----------|---------------|------------|
| Content Script | 注入页面，处理文本选择、标注交互 | Vanilla JS, DOM API |
| Popup UI | 扩展图标弹出面板（快速操作入口） | HTML5, CSS3 |
| Annotation Manager | 管理标注的增删改查，自动同步 | IndexedDB, chrome.storage |
| AI Query | 选中文本 → 发送后端 → 展示结果 | Fetch API, REST |
| Anki Reviewer | 网页端浏览/背诵 Anki 卡片 | Vanilla JS |

**Key Files:**
- `extension/manifest.json` — Manifest V3 配置文件
- `extension/content.js` — 页面注入主脚本
- `extension/popup.html/css/js` — 弹出面板
- `extension/options.html/css/js` — 设置页面
- `extension/lib/content-dom.js` — DOM Range 工具函数（从 content.js 提取，供测试引用）
- `extension/lib/annotator.js` — 标注数据模型 & 核心工具函数
- `extension/lib/storage.js` — chrome.storage 封装
- `extension/tests/` — Jest 单元测试（8 个测试文件，214 个测试用例）

### 2. Spring Boot Backend (`backend/`)

Local service layer that proxies AI requests and manages Anki & data.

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

AI 提示词库，驱动 AI 英语教练行为。

| File | Version | Purpose |
|------|---------|---------|
| `anki-v10.txt` | V10 | Anki 卡片生成（结构化输出，当前默认） |
| `anki-v9.txt` | V9 | Anki 卡片生成（保留备用） |
| `dictionary-v4.txt` | V4 | 多目标单词/词组解析 |
| `coach-prompt.md` | - | 两阶段英语教练（解析 + 批改） |
| `subtitle-prompt.txt` | - | YouTube 字幕清洗 |

---

## Data Flow

### Current Flow (As-Is)
```
阅读网页/文档
  → 手动复制文本到 text-annotator-v15.html
  → 手动标注
  → 复制标注内容 + Prompt 发给 AI
  → AI 生成 Anki 卡片
  → 手动保存为 TXT
  → 手动导入 Anki Desktop
  → 在 Anki Desktop 中复习
  → 遇到生词 → 重复以上流程（字典黑洞 ❌）
```

### Target Flow (To-Be)
```
阅读网页/文档
  → 选中文本（划词/双击）
  → inferType 自动检测标注类型（生词/词组/长难句）
  → 静默标注 → 高亮 + 持久化

  [后续流程 — 待实现]
  → 点击"AI 分析" → 后端代理调用 DeepSeek API（复用 V9 Prompt）
  → AI 返回语块分析 + Anki 卡片数据
  → 用户确认 → 自动通过 AnkiConnect 导入 Anki
  → 在扩展的 Anki Reviewer 中复习
  → 遇到生词 → 选中标注 → 自动分析 → 自动导入（字典黑洞 ✅ 消除）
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
| AI API 代理 | 保护 DeepSeek API Key 不暴露在浏览器扩展中 |
| AnkiConnect | 本地 REST 调用，Spring 的 RestTemplate/WebClient 便捷 |
| 数据持久化 | JPA + H2 零配置，适合个人工具 |
| 可扩展性 | 后期可无缝升级到 MySQL/PostgreSQL |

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
│   │   ├── api.js                     # Backend API client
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
