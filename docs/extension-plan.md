# Chrome Extension 骨架搭建计划

## Context

当前项目已完成基础设施搭建（CLAUDE.md、.gitignore、目录整理），现进入开发阶段。`extension/` 目录尚不存在，需要从零搭建 Chrome 扩展（Manifest V3）的骨架。

## Scoping

**本次只搭骨架** — 不包含 AI 集成、不包含 Anki 同步、不包含完整的标注交互。目标是得到一个可加载、可验证的扩展基础结构。

## 文件结构

```
extension/
├── manifest.json           # Manifest V3 声明
├── content.js              # Content script 入口
├── background.js           # Service worker
├── lib/
│   ├── annotator.js        # 标注数据模型 + 工具函数
│   └── storage.js          # chrome.storage 封装
├── popup/
│   ├── popup.html
│   ├── popup.css
│   └── popup.js
├── options/
│   ├── options.html
│   ├── options.css
│   └── options.js
└── icons/
    ├── icon16.png
    ├── icon48.png
    └── icon128.png
```

## Implementation Plan

### Step 1: manifest.json
- Manifest V3
- Permissions: `storage`, `activeTab`, `contextMenus`, `scripting`
- Host permissions: 暂不限制（后续加后端域名）
- Content script: `content.js` 注入所有页面（`<all_urls>` 或 `http://*/* https://*/*`）
- Background: `background.js` as service worker
- Action: popup 指向 `popup/popup.html`
- Options page: `options/options.html`

### Step 2: Icons
- 用 Python/PIL 或 base64 生成 3 个尺寸的简单图标（一个 "E" 字母图标即可）
- 或使用 canvas 生成 PNG

### Step 3: lib/storage.js
- 封装 `chrome.storage.sync`（API Key 等设置）和 `chrome.storage.local`（标注数据）
- 提供 `get()`, `set()`, `remove()` 统一接口

### Step 4: lib/annotator.js
- 从 v15 提取核心数据模型
- `createAnnotation(text, type, start, end)` 工厂函数
- `Annotation` 对象结构：`{ id, text, normalizedText, type, note, start, end, createdAt, updatedAt }`
- 标注类型：`word`（黄）、`phrase`（蓝）、`sentence`（绿）
- 工具函数：`hasOverlap()`, `dedupeAnnotations()`, `findSentenceContext()`

### Step 5: content.js
- 注入标注工具栏 UI（浮动 toolbar）
- 监听 `mouseup` 获取选区，显示标注按钮
- 单击标注按钮 → 创建标注对象 → 发送到 background
- CSS 注入：标注高亮样式（与 v15 一致的黄/蓝/绿）

### Step 6: background.js
- 接收 content script 消息
- `chrome.runtime.onMessage` 处理标注 CRUD
- 管理存储读写
- 右键菜单：`contextMenus.create` 预留

### Step 7: popup
- popup.html: 简洁面板，显示：
  - 当前页面标注数统计
  - 快速开关（标注模式开关）
  - 跳转到选项页
- popup.js: 查询当前页面的标注状态

### Step 8: options
- options.html: 设置页面
  - DeepSeek API Key 输入
  - AnkiConnect URL 配置（默认 `http://localhost:8765`）
  - 默认牌组名称
  - 保存/测试连接按钮
- options.js: 绑定存储 + 表单操作

### Step 9: git commit
- 在 `dev-claude` 分支提交

## 验证方式

1. 打开 `chrome://extensions`
2. 加载 `extension/` 目录
3. 确认扩展图标出现在工具栏
4. 点击图标 → popup 弹出
5. 右键 → 选项页打开
6. 在任意网页选中文本 → 出现浮动标注按钮
7. 打开控制台，确认 `chrome.storage` 读写正常
