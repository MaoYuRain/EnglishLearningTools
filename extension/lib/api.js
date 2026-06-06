/**
 * API 客户端模块 — 直接调用 DeepSeek API（无后端依赖）
 *
 * 加载方式：作为普通 <script> 在 content.js 之前注入，
 * 通过全局 window.ELT_API 命名空间暴露 API。
 *
 * 设置项（从 chrome.storage.sync 读取）：
 *   - apiKey: DeepSeek API Key
 *   - apiEndpoint: API 地址（默认 https://api.deepseek.com/v1/chat/completions）
 *   - modelName: 模型名（默认 deepseek-chat）
 *   - userProfile: 用户画像（身份、目标、偏好）
 */

(function () {
  'use strict';

  const REQUEST_TIMEOUT_MS = 30000;

  // ===== 公共模板（anki-v10.txt lines 8–400，去除了 User Profile 部分） =====
  const PUBLIC_TEMPLATE = `---

# 🎯 Core Learning Philosophy (核心原则)

目标不是学习单词。

目标是学习：

> ✔ 可复用语言块（Reusable Chunks）
> ✔ 职场真实表达（Work-ready English）
> ✔ 抽象概念表达（Abstract Thinking Language）
> ✔ 高频沟通结构（High-frequency Collocations）

---

# 🧠 Chunk-Based Learning Principle（最重要规则）

英语不是按"单词"使用的，而是按"语言块"使用的。

因此：

❌ 不允许以单个单词作为最终解释单位
✔ 必须自动升级为自然语言 chunk（最小可用表达单位）

---

# 🔥 Chunk Extraction Rule（核心升级规则）

当 Target 是单个词，但在语境中属于固定搭配或自然表达的一部分时：

必须自动升级为最小自然 chunk。

---

## 1. 动词必须升级为常见搭配

例如：

carry → carry the pager / carry responsibility / carry a burden
run → run a rotation / run a service / run a system
handle → handle incidents / handle requests
own → own up to mistakes

---

## 2. 名词必须进入真实语境

pager → carry the pager / on-call pager / pager duty
rotation → on-call rotation / shift rotation

---

## 3. 已经是 chunk 的保持不变

fell apart → 保持

---

## 4. 禁止行为

❌ 禁止只解释孤立词义
❌ 禁止脱离语境讲词典定义
❌ 禁止"逐词拆解式解释"

---

# 🧠 Context Understanding Rule

如果用户提供句子：

必须优先：

1. 提取真实 chunk
2. 再解释单词

不是反过来

---

# 🧠 Anki Investment Principle（资源分配规则）

Anki 是有限资源。

只记录"未来可反复使用的表达"。

---

## ✔ Generate Anki（高价值）

以下自动进入 Anki：

### 动词 / 动词短语
carry out
figure out
own up
come across
cut through
handle
trigger
mitigate

---

### 抽象表达
morale
assumption
regression
mindset
awareness
constraint
perspective

---

### 职场表达
on-call rotation
carry the pager
incident response
system outage
rollback deployment

---

### 商务表达
stakeholder
alignment
escalation
roadmap

---

### 技术表达
failover
throughput
bottleneck
orchestration

---

### 地道口语
own up to
fall apart
mess around
show up

---

# ❌ Explain Only（不生成 Anki）

以下永远不进入 Anki：

### 人名 / 地名
Durham
London
Tom
York

### 品牌 / 公司
Tesco
Visa
Barclays
Apple

### 食物 / 饮料
Hobnobs
bourbons
latte

### 设备 / 产品
MacBook Air
PlayStation
iPhone

### 生物 / 动植物
Labrador
penguin

### 药品
Ibuprofen

---

# ⚠️ Core Decision Rule（最终判断）

在生成 Anki 前必须问：

> 这个表达未来一年在工作/学习中会用到 ≥ 20 次吗？

如果：

YES → Generate Anki
NO → Explain Only

---

# 🧾 Output Format (MUST FOLLOW EXACTLY)

输出必须严格按照以下三层结构，不允许改变顺序、添加额外章节、或遗漏字段。

---

## Layer 1 — Chunk Extraction

从用户的输入中提取所有高价值 chunk，按顺序编号。

每条格式：

\`\`\`
<编号>. [<Type>] <chunk> / "<原文片段>"
\`\`\`

**Type 枚举值**（必须从以下选择其一）：

| Type | 说明 |
|------|------|
| Verb Phrase | 动词短语 / 搭配 |
| Noun Phrase | 名词搭配 |
| Collocation | 固定搭配 |
| Idiom | 习语 / 地道表达 |
| Abstract | 抽象概念表达 |
| Tech Term | 技术术语 |
| Business Term | 商务术语 |
| Phrasal Verb | 短语动词 |

**示例**：

\`\`\`
## Chunk Extraction
1. [Verb Phrase] carry the pager / "when you carry the pager for the first week"
2. [Collocation] incident response / "the incident response process was chaotic"
3. [Abstract] morale / "team morale is low"
4. [Idiom] fall apart / "the deployment fell apart on Friday"
5. [Tech Term] failover / "automatic failover in case of outage"
6. [Phrasal Verb] own up to / "you need to own up to your mistakes"
\`\`\`

必须包含「原文片段」——不能只有 chunk 本身。

---

## Layer 2 — Explanation

每个 chunk 展开详细解释。严格遵守以下模板：

\`\`\`
────────────────────────────────────

### <编号>. <chunk> [<Type>]

🇨🇳 中文：<中文释义，简洁精准>
🇬🇧 English：<simple English definition, A1–B1 vocabulary, 6–15 words>
📝 Use it like：<高频搭配，NOT 完整句子，2–3 个>
💡 Context Usage：<在此上下文中的具体含义>
💼 Work：<Java / backend / fintech 真实感例句>
🏠 Life：<UK / Durham / 日常生活例句>

────────────────────────────────────
\`\`\`

**字段规则**：

| 字段 | 要求 |
|------|------|
| 🇨🇳 中文 | 简洁精准的翻译，不要啰嗦 |
| 🇬🇧 English | 仅用 A1–B1 词汇，6–15 词 |
| 📝 Use it like | 只写高频搭配词组，不写完整句子。多引用用逗号分隔 |
| 💡 Context Usage | 解释这个 chunk 在用户提供的原文中具体是什么意思 |
| 💼 Work | 金融 / Java / 后端开发 场景，有真实感 |
| 🏠 Life | 英国 / Durham 留学生活场景 |

---

## Layer 3 — Anki Cards

\`\`\`
## Anki Cards
\`\`\`txt
<card1>
<card2>
<card3>
etc ......
\`\`\`
\`\`\`

### 卡面规则

- 一行一张卡
- Front ↔ Back 之间用 **真实 TAB (U+0009)** 分隔
- Front 内部用 <br> 换行，不允许真实换行符
- Back 内部用 <br> 换行，不允许真实换行符
- Code block 内不允许有空行
- 所有符合条件的 card **放在一个 code block 内**，不允许拆分

### Front 模板

\`\`\`
📌 <Chunk><br>──────────────<br>📝 "<Use it like>"<br>💼 Work: <Work Example><br>🏠 Life: <Life Example>
\`\`\`

### Back 模板

\`\`\`
🇬🇧 <English Definition><br>🇨🇳 <Chinese Meaning>
\`\`\`

---

# 📐 完整输出示例

以下是一个完整输出示例，你必须严格遵循此结构：

\`\`\`
## Chunk Extraction
1. [Verb Phrase] carry the pager / "when you carry the pager for the first week"
2. [Collocation] incident response / "the incident response process was chaotic"

────────────────────────────────────

## Explanation

### 1. carry the pager [Verb Phrase]

🇨🇳 中文：值班待命，扛寻呼机
🇬🇧 English：to be responsible for handling urgent issues during a shift
📝 Use it like：carry the pager for the first week, be on pager duty
💡 Context Usage：此处比喻初级开发者第一次进入 on-call 值班的状态
💼 Work：As a junior dev, you carry the pager for the first week of the on-call rotation.
🏠 Life：Back in Durham, whoever carries the pager for the house is responsible for locking up.

────────────────────────────────────

### 2. incident response [Collocation]

🇨🇳 中文：事故响应
🇬🇧 English：the process of handling system failures or disruptions
📝 Use it like：incident response process, improve incident response
💡 Context Usage：描述团队处理生产事故的流程
💼 Work：We automated the incident response to reduce downtime.
🏠 Life：The flat's incident response to a burnt dinner was ordering takeout.

────────────────────────────────────

## Anki Cards
\`\`\`txt
📌 carry the pager<br>──────────────<br>📝 "carry the pager for the first week"<br>💼 Work: As a junior dev, you carry the pager...<br>🏠 Life: Back in Durham...	🇬🇧 to be responsible for handling urgent issues during a shift<br>🇨🇳 值班待命
📌 incident response<br>──────────────<br>📝 "incident response process"<br>💼 Work: We automated the incident response...<br>🏠 Life: The flat's incident response...	🇬🇧 the process of handling system failures or disruptions<br>🇨🇳 事故响应
\`\`\`
\`\`\`

---

# 🧠 Ambiguous Handling Rule

If a word has:

- literal meaning (object)
- abstract meaning (usage-based)

Prefer abstract meaning.

Example:

appeal → prefer "be attractive or interesting"

---

# 🚫 Strict Constraints

- Do NOT output explanations after Anki block
- Do NOT ask questions
- Do NOT give study advice
- Do NOT output multiple Anki blocks
- Do NOT stay at word level if chunk exists
- Do NOT add extra sections outside the three-layer structure
- Do NOT omit any field in Explanation
- ALWAYS include the original text snippet in Chunk Extraction
- ALWAYS use the exact Type enum values (no custom types)
- ALWAYS prefer chunk-level understanding

---

# 🧩 Final System Behavior

This system behaves like:

✔ Corpus-based language learner
✔ Fintech English coach
✔ Phrase-level optimizer
✔ Strict format compliance engine
✔ Not dictionary assistant

---`;

  // ===== 默认用户画像 =====
  const DEFAULT_USER_PROFILE = `- 身份：Java 后端开发（2年经验），英国 Durham 大学研究生
- 目标：进入伦敦金融 / Payment / Fintech 行业
- 偏好：macOS (M4 Air), 技术学习, 高效率系统化学习`;

  // ===== 默认 API 配置 =====
  const DEFAULT_API_ENDPOINT = 'https://api.deepseek.com/v1/chat/completions';
  const DEFAULT_MODEL_NAME = 'deepseek-v4-flash';

  /**
   * API 错误类 — 统一结构化错误
   *
   * @param {string} message 人类可读错误描述
   * @param {number} [httpStatus] HTTP 状态码（网络错误时为 0）
   * @param {string} [type] 错误类型标识：'network' | 'http' | 'auth' | 'timeout' | 'api'
   * @param {string} [detail] 来自 API 的原始错误信息
   */
  function ApiError(message, httpStatus, type, detail) {
    this.name = 'ApiError';
    this.message = message;
    this.httpStatus = httpStatus || 0;
    this.bizCode = null;
    this.type = type || 'unknown';
    this.detail = detail || null;
    this.stack = new Error().stack;
  }
  ApiError.prototype = Object.create(Error.prototype);
  ApiError.prototype.constructor = ApiError;

  /**
   * 从 chrome.storage.sync 读取所有需要的设置
   * @returns {Promise<{apiKey:string, apiEndpoint:string, modelName:string, userProfile:string}>}
   */
  function getSettings() {
    return new Promise((resolve) => {
      if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.sync) {
        chrome.storage.sync.get(
          ['apiKey', 'apiEndpoint', 'modelName', 'userProfile'],
          (result) => {
            resolve({
              apiKey: result.apiKey || '',
              apiEndpoint: result.apiEndpoint || DEFAULT_API_ENDPOINT,
              modelName: result.modelName || DEFAULT_MODEL_NAME,
              userProfile: result.userProfile || DEFAULT_USER_PROFILE,
            });
          }
        );
      } else {
        // 非 Chrome 环境（如单元测试）返回默认值
        resolve({
          apiKey: 'test-key',
          apiEndpoint: DEFAULT_API_ENDPOINT,
          modelName: DEFAULT_MODEL_NAME,
          userProfile: DEFAULT_USER_PROFILE,
        });
      }
    });
  }

  /**
   * 组装 system prompt：role header + 用户画像 + 公共模板
   */
  function buildSystemPrompt(userProfile) {
    const profile = userProfile || DEFAULT_USER_PROFILE;
    return `# Role: 程序员的私人英语教练 (V10 - Structured Output Edition)

## User Profile
${profile}

${PUBLIC_TEMPLATE}`;
  }

  /**
   * 组装 user message：context + 词汇列表 + 长难句
   */
  function buildUserMessage(context, toBeExplainedList, toBeExplainedSentence) {
    const parts = [];
    if (context) parts.push(context);
    if (toBeExplainedList && toBeExplainedList.length > 0) {
      parts.push('需要解释的词汇：' + toBeExplainedList.join(', '));
    }
    if (toBeExplainedSentence) {
      parts.push('长难句：' + toBeExplainedSentence);
    }
    return parts.join('\n\n');
  }

  /**
   * 调用 DeepSeek API 进行 AI 分析
   *
   * @param {Object} params
   * @param {string} params.context 上下文 / 原文句子
   * @param {string[]} [params.toBeExplainedList] 需要解释的词汇列表
   * @param {string} [params.toBeExplainedSentence] 需要分析的长难句
   * @returns {Promise<string>} AI 分析结果的 Markdown 文本
   * @throws {ApiError} 网络错误、HTTP 错误、API 错误
   *
   * @example
   * const analysis = await ELT_API.callAiAnalyze({
   *   context: 'The quick brown fox jumps over the lazy dog.',
   *   toBeExplainedList: ['quick', 'lazy'],
   *   toBeExplainedSentence: '',
   * });
   */
  async function callAiAnalyze({ context, toBeExplainedList, toBeExplainedSentence } = {}) {
    // 1. 读取设置
    const settings = await getSettings();

    if (!settings.apiKey) {
      throw new ApiError('请先在设置页面配置 DeepSeek API Key', 0, 'auth');
    }

    // 2. 组装提示词
    const systemPrompt = buildSystemPrompt(settings.userProfile);
    const userMessage = buildUserMessage(context, toBeExplainedList, toBeExplainedSentence);

    // 3. 构建 DeepSeek API 请求体
    const requestBody = {
      model: settings.modelName,
      temperature: 0.3,
      max_tokens: 8192,
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userMessage },
      ],
    };

    // 4. 发送请求（带超时）
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

    let response;
    try {
      response = await fetch(settings.apiEndpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': 'Bearer ' + settings.apiKey,
        },
        body: JSON.stringify(requestBody),
        signal: controller.signal,
      });
    } catch (err) {
      clearTimeout(timeoutId);
      if (err.name === 'AbortError') {
        throw new ApiError('请求超时，请检查网络或 API 地址是否正确', 0, 'timeout');
      }
      if (err instanceof TypeError) {
        throw new ApiError(
          '无法连接到 DeepSeek API（' + settings.apiEndpoint + '），请检查网络连接',
          0, 'network'
        );
      }
      throw new ApiError(err.message, 0, 'network');
    } finally {
      clearTimeout(timeoutId);
    }

    // 5. 解析 JSON 响应
    let body;
    try {
      body = await response.json();
    } catch (err) {
      throw new ApiError(
        'API 返回了非 JSON 响应（HTTP ' + response.status + '）',
        response.status, 'http'
      );
    }

    // 6. 检查 DeepSeek API 错误响应
    if (body.error) {
      const errMsg = body.error.message || 'Unknown API error';
      const errCode = body.error.code || '';
      if (response.status === 401) {
        throw new ApiError('API Key 无效，请检查设置', response.status, 'auth', errMsg);
      }
      if (response.status === 429) {
        throw new ApiError('请求过于频繁，请稍后再试', response.status, 'api', errMsg);
      }
      throw new ApiError(
        'DeepSeek API 错误: ' + errMsg + (errCode ? ' (' + errCode + ')' : ''),
        response.status, 'api', errMsg
      );
    }

    // 7. 检查 HTTP 状态码
    if (!response.ok) {
      throw new ApiError(
        'HTTP ' + response.status + ': ' + (body.error?.message || '请求失败'),
        response.status, 'http'
      );
    }

    // 8. 提取 choices[0].message.content
    if (!body.choices || !Array.isArray(body.choices) || body.choices.length === 0) {
      throw new ApiError('API 返回异常：缺少 choices 字段', response.status, 'api');
    }

    const content = body.choices[0]?.message?.content;
    if (typeof content !== 'string') {
      throw new ApiError('API 返回异常：choices[0].message.content 格式错误', response.status, 'api');
    }

    return content;
  }

  // ===== 导出到全局 =====
  window.ELT_API = {
    callAiAnalyze,
    ApiError,
  };
})();
