# EnglishLearningTools

一套个人英语学习辅助工具集。通过 **Chrome 扩展 + AI 分析 + Anki 自动同步**，构建高效的英语阅读 → 标注 → 卡片复习闭环。消除"查词黑洞"，让 Anki 卡片生成从手动操作变成自动流程。

---

## ✨ 功能

### 🎯 Chrome 扩展 (开发中)
- **网页文本标注** —— 在任意网页选中文本，标注生词、词组、长难句
- **AI 智能分析** —— 选中内容一键发送给 AI（DeepSeek），基于成熟 Prompt 策略生成 Anki 卡片
- **Anki 自动导入** —— 通过 AnkiConnect 将卡片自动导入到指定牌组
- **网页端 Anki 复习** —— 在浏览器中直接背诵和复习 Anki 卡片

### 🤖 AI Prompt 库
- `anki_prompt_V9.txt` — 基于语块的 Anki 卡片生成系统（最成熟的版本）
- `dictionary_promt.txt` — 多目标单词/词组解析
- `prompt.md` — 两阶段英语教练（内容解析 + 批改补丁）
- `prompt_srt_format.txt` — YouTube 字幕清洗
- `listen_speak_prompt.txt` — 听力口语逐句分析

### ⚙️ 现有 HTML 工具
- `text_annotation_tool_v15.html` — 桌面端文本标注工具（v15，功能完善）
- `text-annotation_tool_mobile_CET4.html` — 移动端 CET-4 适配版
- `subtitle_cleaner.html` — 字幕清洗格式化工具

---

## 🏗 技术栈

| 层级 | 技术 |
|------|------|
| Chrome 扩展 | Vanilla JS, HTML5, CSS3 (Manifest V3) |
| 后端服务 | Spring Boot 3.x (Java 17+), Maven |
| 数据库 | H2 Database (嵌入式，零安装) |
| AI 集成 | DeepSeek V4 Flash API |
| Anki 集成 | AnkiConnect (Desktop Plugin REST API) |

---

## 🚀 快速开始

### 前置条件
- Chrome 浏览器
- Java 17+
- Anki Desktop + AnkiConnect 插件
- DeepSeek API Key

### 启动后端
```bash
cd backend
mvn spring-boot:run
```

### 加载 Chrome 扩展
1. 打开 `chrome://extensions`
2. 开启"开发者模式"
3. 点击"加载已解压的扩展程序"
4. 选择 `extension/` 目录

### 配置
1. 在扩展设置页面填入 DeepSeek API Key
2. 确保 Anki Desktop 已运行
3. 配置默认导入牌组

---

## 📂 项目结构

```
EnglishLearningTools/
├── extension/          # Chrome 扩展 (Manifest V3)
├── backend/            # Spring Boot 后端服务
├── prompts/            # AI 提示词库
├── docs/               # 项目文档
├── *.html              # 遗留的 HTML 工具
└── CLAUDE.md           # Claude Code 项目配置
```

---

## 🧠 核心理念

- **语块学习** —— 不以单词为单位，学习可复用语块 (Reusable Chunks)
- **Anki 投资回报率** —— 只记录未来一年可能使用 20 次以上的表达
- **Work / Life 双场景** —— 覆盖英国职场和日常生活两个语境
- **零工具切换** —— 在浏览器阅读页面上完成一切操作

---

## 📖 文档

- [架构设计](docs/Architecture.md)
- [Git 提交规范](docs/COMMIT_CONVENTION.md)
- [文档更新流程](docs/CONTRIBUTING.md)

---

## 📌 项目状态

当前阶段：**Chrome 扩展开发**（专注网页端，暂不考虑 macOS/Windows/Android/iOS 原生 App）

> ⭐ *一个人的英语学习工程，用 AI 和工具链把输入效率提到极致。*
