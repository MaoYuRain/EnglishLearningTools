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
1. [Verb Phrase] hand in / "I need to hand in my essay by Friday"
2. [Collocation] peer review / "we have peer review session tomorrow"
3. [Abstract] deadline / "the deadline for the assignment is next week"
4. [Noun Phrase] group discussion / "we had a group discussion in class"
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
🏠 Life：<日常生活 / 校园生活例句>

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
| 🏠 Life | 日常生活 / 校园生活例句 |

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
📌 <Chunk><br>──────────────<br>📝 "<Use it like>"<br>📚 Study: <Study Example><br>🏠 Life: <Life Example>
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
1. [Verb Phrase] hand in / "I need to hand in my essay by Friday"
2. [Collocation] peer review / "we have peer review session tomorrow"

────────────────────────────────────

## Explanation

### 1. hand in [Verb Phrase]

🇨🇳 中文：提交（作业）
🇬🇧 English：to give something to a teacher or authority
📝 Use it like：hand in homework, hand in an essay, hand in on time
💡 Context Usage：学生需要在截止日期前提交作业
📚 Study：I need to hand in my history essay before the weekend.
🏠 Life：I handed in my library card when I moved out of the dorms.

────────────────────────────────────

### 2. peer review [Collocation]

🇨🇳 中文：同伴互评
🇬🇧 English：when students read and give feedback on each other's work
📝 Use it like：peer review session, participate in peer review
💡 Context Usage：课堂上学生互相评阅作业的活动
📚 Study：We have a peer review session for our research papers tomorrow.
🏠 Life：My roommate and I did a peer review of each other's personal statements.

────────────────────────────────────

## Anki Cards
```txt
📌 hand in<br>──────────────<br>📝 "hand in an essay"<br>📚 Study: I need to hand in my history essay...<br>🏠 Life: I handed in my library card...	🇬🇧 to give something to a teacher or authority<br>🇨🇳 提交（作业）
📌 peer review<br>──────────────<br>📝 "peer review session"<br>📚 Study: We have a peer review session...<br>🏠 Life: My roommate and I did a peer review...	🇬🇧 when students read and give feedback on each other's work<br>🇨🇳 同伴互评
```
```
