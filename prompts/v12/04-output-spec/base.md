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

### 示例

```
## Chunk Extraction
1. [Verb Phrase] show up / "he didn't show up on time"
2. [Collocation] have a seat / "please have a seat and wait"
3. [Abstract] patience / "you need patience to learn a language"
4. [Idiom] piece of cake / "the test was a piece of cake"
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
🖋️ 例句：<贴近日常生活的真实例句>

────────────────────────────────────
```

### 字段规则

| 字段 | 要求 |
|------|------|
| 🇨🇳 中文 | 简洁精准的翻译，不要啰嗦 |
| 🇬🇧 English | 仅用 A1–B1 词汇，6–15 词 |
| 📝 Use it like | 只写高频搭配词组，不写完整句子。多个用逗号分隔 |
| 💡 Context Usage | 解释这个 chunk 在用户提供的原文中具体是什么意思 |
| 🖋️ 例句 | 贴近日常生活的真实例句，符合用户身份 |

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
📌 <Chunk><br>──────────────<br>📝 "<Use it like>"<br>🖋️ 例句: <Example>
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
1. [Collocation] have a seat / "please have a seat and wait"
2. [Verb Phrase] show up / "he didn't show up on time"

────────────────────────────────────

## Explanation

### 1. have a seat [Collocation]

🇨🇳 中文：请坐
🇬🇧 English：a polite way to ask someone to sit down
📝 Use it like：please have a seat, have a seat and wait
💡 Context Usage：服务员或接待人员请顾客坐下等待
🖋️ 例句：The receptionist asked me to have a seat while she checked the schedule.

────────────────────────────────────

### 2. show up [Verb Phrase]

🇨🇳 中文：出现，到场
🇬🇧 English：to arrive at a place, especially for an event
📝 Use it like：show up on time, show up late, show up uninvited
💡 Context Usage：指出某人没有按时到达约定地点
🖋️ 例句：About twenty people showed up for the community event.

────────────────────────────────────

## Anki Cards
```txt
📌 have a seat<br>──────────────<br>📝 "please have a seat"<br>🖋️ 例句: The receptionist asked me to have a seat...	🇬🇧 a polite way to ask someone to sit down<br>🇨🇳 请坐
📌 show up<br>──────────────<br>📝 "show up on time"<br>🖋️ 例句: About twenty people showed up for...	🇬🇧 to arrive at a place, especially for an event<br>🇨🇳 出现，到场
```
```
