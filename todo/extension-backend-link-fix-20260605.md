# Extension ↔ Backend 修复 & 日志完善 TODO

> 日期: 2026-06-05
> 基于 `todo/extension-backend-link-20260605.md` 的实现验证阶段发现的两个问题

---

## 问题 1: 后端缺少全链路请求日志

**现状:** Backend `AiService` / `AiController` 没有任何日志输出，无法追踪：
- 前端提交了什么参数给后端
- 后端组装了什么请求发给 DeepSeek
- DeepSeek 返回了什么原始内容
- 后端返回了什么给前端

**要求:**
- 日志输出到磁盘文件（not only console）
- 日志覆盖 4 个关键节点：前端入参 → AI 请求 → AI 响应 → 前端出参

### TODO 1.1: 配置 Logback 磁盘日志

- [ ] `backend/src/main/resources/logback-spring.xml`
  - 日志目录 `logs/`，按天滚动
  - 保留 30 天
  - 日志格式：`%d{yyyy-MM-dd HH:mm:ss.SSS} [%thread] %-5level %logger{36} - %msg%n`
  - 至少包含 `INFO`+ 级别
  - 业务日志单独文件或通过 Logger 名区分

### TODO 1.2: AiController 添加日志

- [ ] `analyze()` 方法日志：
  - `INFO` 请求入参：`[AI analyze] Request: context={}, toBeExplainedList={}, toBeExplainedSentence={}`
  - `INFO` 出参：`[AI analyze] Response: analysis length={} chars`
  - 统一使用 `log` 字段（Lombok @Slf4j 或手动 Logger）

### TODO 1.3: AiService 添加日志

- [ ] `buildUserMessage()` 日志：
  - `INFO` 打印最终发给 DeepSeek 的 user message（或前 200 字符摘要）

- [ ] `callDeepSeek()` 日志：
  - `INFO` 打印原始 DeepSeek API raw response（choices[0].message.content）
  - `INFO` 打印生成最终 response 长度

---

## 问题 2: 前端 Anki 卡片渲染失败

**现象描述:** AI 分析结果弹窗中 Anki 卡片部分未能正常渲染。

### TODO 2.1: 分析根因

- [ ] 定位 Anki 渲染失败的根因
  - 是 `parseAiAnalysis()` 没有正确分割出 Anki 段落？
  - 是 `renderAiAnkiSection()` 中某个条件导致返回空？
  - 还是 `renderAiSections()` 的类型匹配没覆盖到真实 AI 返回的标题格式？

### TODO 2.2: 修复 Anki 渲染

- [ ] 根据根因修复
- [ ] 添加单元测试覆盖 Anki 解析 + 渲染
  - mock 一个包含 Anki code block 的完整 AI 响应
  - 验证 section 分割正确
  - 验证 rendered HTML 包含 Anki 卡片内容

### TODO 2.3: 端到端验证

- [ ] 启动后端 → 选中一个高价值词汇（如 "stakeholder" 或 "mitigate"） → 点击 AI 分析
- [ ] 确认弹窗正常展示 Chunk / Explanation / Anki 三个部分
- [ ] 确认 Anki 代码块可复制
