# Extension ↔ Backend 对接 TODO

> 生成日期: 2026-06-05
> 前置条件: Backend MVP 已完成（`POST /api/ai/analyze`）、Extension 标注/AI 按钮 UI 已完成
> 目标: 打通「选中文本 → 点击 AI 分析 → 后端代理 DeepSeek → 展示结果」全链路

## 目标流程

```
用户选中文本 → auto-annotation（高亮）
  → 点击"Ai分析"hover button
  → content.js 发送消息给 background.js
  → background.js 调 api.js → POST /api/ai/analyze
  → 返回 AI 分析 JSON
  → content.js 渲染结果弹窗（Chunk / Explanation / Anki）
```

## TODO

### 1. 创建 API 客户端

- [ ] `extension/lib/api.js`
  - `callAiAnalyze(context, toBeExplainedList, toBeExplainedSentence)` → fetch POST `http://localhost:8080/api/ai/analyze`
  - 统一错误处理（网络错误、非 200 响应）
  - 后端地址可配置（默认 `http://localhost:8080`）

### 2. 改造 content.js — AI 按钮事件绑定

- [ ] AI 分析 hover button 点击事件 → 收集选中文本 + 已标注词汇列表
- [ ] 显示 loading 状态（按钮禁用 + 转圈）
- [ ] 调 `api.callAiAnalyze()` → 拿到 `data.analysis`
- [ ] 渲染 AI 分析结果弹窗
- [ ] 错误处理：弹窗提示错误信息，恢复按钮状态

### 3. AI 分析结果弹窗

- [ ] 弹窗 UI 组件（content.js 内或独立 HTML）
  - 解析 AI 返回的 Markdown 结构（Step 1 Chunk / Step 2 Explanation / Step 3 Anki）
  - Chunk 表格展示（词汇 ↔ chunk）
  - Explanation 详细展示（中文/英文定义、用法、Work/Life 例句）
  - Anki 预览区域（可复制）
- [ ] 关闭弹窗（点击遮罩 / 关闭按钮）

### 4. 端到端验证

- [ ] 启动后端：`mvn spring-boot:run -Dspring-boot.run.profiles=local`
- [ ] 加载 Extension → 打开任意网页 → 选词 → 点击 AI 分析
- [ ] 验证：loading → 正确展示 AI 分析结果 → 可关闭弹窗
- [ ] 验证：后端未启动时 → 显示友好的网络错误提示
- [ ] 验证：空选中文本 → 按钮禁用或提示
