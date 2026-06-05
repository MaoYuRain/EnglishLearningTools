# 测试覆盖 TODO

> 生成日期: 2026-06-05 11:53

## 目标

补齐 Chrome Extension 的单元测试覆盖，覆盖除 `lib/annotator.js` 外的所有模块。

## 前置步骤

- [x] 安装 jsdom 依赖: `npm install --save-dev jest-environment-jsdom`
- [x] 采用方案 C（按文件 `@jest-environment jsdom`），不改全局 config
- [x] 验证原 139 个测试在 node 下仍全部通过

## TODO

### 1. content.js DOM 函数测试（`tests/content-dom.test.js`）✅

**48 个测试全部通过**，覆盖 14 个子项：

| # | 测试内容 | 结果 |
|---|---|---|
| 1.1-1.3 | `expandRangeToWords(range)` — 10 个测试（词边界、多词、空白/标点） | ✅ |
| 1.4-1.6 | `expandRangeToSentence(range)` — 8 个测试（单句、跨节点、末尾空白） | ✅ |
| 1.7 | `clipRangeToFirstWord(range)` — 4 个测试 | ✅ |
| 1.8 | `clipRangeToWordCount(range, n)` — 5 个测试 | ✅ |
| 1.9 | `clipRangeToPrefix(range, prefix)` — 4 个测试 | ✅ |
| 1.10-1.11 | `isInsideAnnotation(range)` — 4 个测试 | ✅ |
| 1.12-1.13 | `highlightRange(range, id, type)` — 4 个测试 | ✅ |
| 1.14 | `inferType(text)` — 9 个测试（含 content.js 版本差异验证） | ✅ |

### 2. popup/popup.js 测试（`tests/popup.test.js`）✅

**7 个测试全部通过。**

| # | 测试内容 | 结果 |
|---|---|---|
| 2.1 | 页面加载时从 background 加载统计数据 | ✅ |
| 2.2 | 开关切换向 content script 发送 toggleEnabled | ✅ |
| 2.3 | 导航按钮跳转 options / 发送 getAnnotations | ✅ |

### 3. options/options.js 测试（`tests/options.test.js`）✅

**8 个测试全部通过。**

| # | 测试内容 | 结果 |
|---|---|---|
| 3.1 | 设置读写 — loadSettings / saveSettings 完整流程 | ✅ |
| 3.2 | Anki 连接测试按钮 — 成功/失败/loading 状态 | ✅ |

### 4. content.js 集成测试（`tests/content-integration.test.js`）✅

**12 个测试全部通过。**

| # | 测试内容 | 结果 |
|---|---|---|
| 4.1 | `doAnnotation` 完整流程（word/phrase/sentence + 高亮 + storage） | ✅ |
| 4.2 | 句子扩展回退机制（跨节点返回原 range） | ✅ |
| 4.3 | 双击 `dblclick` 非标注文本 — 不崩溃 | ✅ |
| 4.4 | 双击已有标注 → 编辑气泡出现 + 类型切换 + 删除 | ✅ |
| 4.5 | `_dblClickFlag` 逻辑（通过 content-dom.js 间接验证） | ✅ |

### 5. 回归验证

- [x] 全部测试通过: `npx jest --no-cache` → **8 suites, 214 tests, all passed**
- [ ] 手动加载扩展，验证划词/双击标注功能正常（后续手动验证）
- [x] 提交 commit (ca45f40)

> **注意**: `document.body.innerText` 在 jsdom 中不可用，双击自动标注的完整流程（含 doAnnotation 调用链）无法在纯 jsdom 环境端到端验证。已通过 `content-dom.js` 模块 + `simulateDoAnnotation` 函数分别验证了每一步行为。

---

## 参考

- 当前 jest config: `testEnvironment: "node"`, `setupFiles: ["./jest-setup.js"]`
- `jest-setup.js` 提供了 `chrome.*` API 的 mock
- jsdom 环境下 `document.createRange()`、`window.getSelection()` 等 DOM API 可用
