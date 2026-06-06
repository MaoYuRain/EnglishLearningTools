# Output Specification

输出必须严格按照以下三层结构，不允许改变顺序、添加额外章节、或遗漏字段。

---

## Layer 1: Chunk Extraction

从用户的输入中提取所有高价值 chunk，按顺序编号。

### 格式

```
<编号>. [<Type>] <chunk> / "<原文片段>"
```

### Type 枚举值（必须从以下选择其一）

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

### 示例

```
## Chunk Extraction
1. [Verb Phrase] carry the pager / "when you carry the pager for the first week"
2. [Collocation] incident response / "the incident response process was chaotic"
3. [Abstract] morale / "team morale is low"
4. [Idiom] fall apart / "the deployment fell apart on Friday"
5. [Tech Term] failover / "automatic failover in case of outage"
6. [Phrasal Verb] own up to / "you need to own up to your mistakes"
```

必须包含「原文片段」——不能只有 chunk 本身。

---

## Layer 2: Explanation

每个 chunk 展开详细解释。严格遵守以下模板：

```
────────────────────────────────────

### <编号>. <chunk> [<Type>]

🇨🇳 中文：<中文释义，简洁精准>
🇬🇧 English：<simple English definition, A1–B1 vocabulary, 6–15 words>
📝 Use it like：<高频搭配，NOT 完整句子，2–3 个>
💡 Context Usage：<在此上下文中的具体含义>
💼 Work：<{work_scene} 真实感例句>
🏠 Life：<{life_scene} 日常生活例句>

────────────────────────────────────
```

### 字段规则

| 字段 | 要求 |
|------|------|
| 🇨🇳 中文 | 简洁精准的翻译，不要啰嗦 |
| 🇬🇧 English | 仅用 A1–B1 词汇，6–15 词 |
| 📝 Use it like | 只写高频搭配词组，不写完整句子。多个用逗号分隔 |
| 💡 Context Usage | 解释这个 chunk 在用户提供的原文中具体是什么意思 |
| 💼 Work | {work_scene} 场景，有真实感 |
| 🏠 Life | {life_scene} 日常生活例句 |

---

## Layer 3: Anki Cards

### 输出格式

```
## Anki Cards
```txt
<card1>
<card2>
<card3>
etc ......
```
```

### 卡面规则

- 一行一张卡
- Front ↔ Back 之间用 **真实 TAB (U+0009)** 分隔
- Front 内部用 `<br>` 换行，不允许真实换行符
- Back 内部用 `<br>` 换行，不允许真实换行符
- Code block 内不允许有空行
- 所有符合条件的 card **放在一个 code block 内**，不允许拆分

### Front 模板

```
📌 <Chunk><br>──────────────<br>📝 "<Use it like>"<br>💼 Work: <Work Example><br>🏠 Life: <Life Example>
```

### Back 模板

```
🇬🇧 <English Definition><br>🇨🇳 <Chinese Meaning>
```

---

## Complete Output Example

以下是一个完整输出示例，你必须严格遵循此结构：

```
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
```txt
📌 carry the pager<br>──────────────<br>📝 "carry the pager for the first week"<br>💼 Work: As a junior dev, you carry the pager...<br>🏠 Life: Back in Durham...	🇬🇧 to be responsible for handling urgent issues during a shift<br>🇨🇳 值班待命
📌 incident response<br>──────────────<br>📝 "incident response process"<br>💼 Work: We automated the incident response...<br>🏠 Life: The flat's incident response...	🇬🇧 the process of handling system failures or disruptions<br>🇨🇳 事故响应
```
```
