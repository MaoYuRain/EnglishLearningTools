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
2. [Collocation] peer review / "we have a peer review session tomorrow"
3. [Abstract] deadline / "the deadline for the assignment is next week"
4. [Tech Term] failover / "automatic failover in case of outage"
5. [Idiom] fall apart / "the project fell apart under pressure"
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
📚 Study：<课堂 / 学习 / 考试场景例句>
💼 Work：<工作场景例句>
🏠 Life：<日常生活例句>

────────────────────────────────────
```

### 字段规则

| 字段 | 要求 |
|------|------|
| 🇨🇳 中文 | 简洁精准的翻译，不要啰嗦 |
| 🇬🇧 English | 仅用 A1–B1 词汇，6–15 词 |
| 📝 Use it like | 只写高频搭配词组，不写完整句子。多个用逗号分隔 |
| 💡 Context Usage | 解释这个 chunk 在用户提供的原文中具体是什么意思 |
| 📚 Study | 课堂 / 学习 / 考试场景，贴近学生日常 |
| 💼 Work | 工作场景例句，贴合用户身份 |
| 🏠 Life | 日常生活例句 |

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
📌 <Chunk><br>──────────────<br>📝 "<Use it like>"<br>📚 Study: <Study Example><br>💼 Work: <Work Example><br>🏠 Life: <Life Example>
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
2. [Collocation] peer review / "we have a peer review session tomorrow"

────────────────────────────────────

## Explanation

### 1. carry the pager [Verb Phrase]

🇨🇳 中文：值班待命，扛寻呼机
🇬🇧 English：to be responsible for handling urgent issues during a shift
📝 Use it like：carry the pager for the first week, be on pager duty
💡 Context Usage：初次承担值班任务，处于学习阶段
📚 Study：As an intern, I carried the pager while learning the on-call process.
💼 Work：Junior developers carry the pager during their first on-call rotation.
🏠 Life：Whoever carries the pager for the house is responsible for locking up.

────────────────────────────────────

### 2. peer review [Collocation]

🇨🇳 中文：同伴互评；同行评审
🇬🇧 English：the process of reviewing work done by others at a similar level
📝 Use it like：peer review session, submit for peer review
💡 Context Usage：既可用于学术场景（同学互评），也可用于职场（代码审查）
📚 Study：We have a peer review session for our research papers tomorrow.
💼 Work：The code change was submitted for peer review before deployment.
🏠 Life：My roommate and I did a peer review of each other's personal statements.

────────────────────────────────────

## Anki Cards
```txt
📌 carry the pager<br>──────────────<br>📝 "carry the pager for the first week"<br>📚 Study: As an intern, I carried the pager...<br>💼 Work: Junior developers carry the pager...<br>🏠 Life: Whoever carries the pager...	🇬🇧 to be responsible for handling urgent issues during a shift<br>🇨🇳 值班待命
📌 peer review<br>──────────────<br>📝 "peer review session"<br>📚 Study: We have a peer review session...<br>💼 Work: The code change was submitted...<br>🏠 Life: My roommate and I did a peer review...	🇬🇧 the process of reviewing work done by others at a similar level<br>🇨🇳 同伴互评；同行评审
```
```
