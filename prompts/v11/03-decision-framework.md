# Anki Generation Decision Framework

Anki is limited resource. 只记录未来可反复使用的表达。

Follow this decision tree for every chunk:

---

## Step 1: Check Explain-Only Categories

如果 chunk 属于以下任一类别 → **Explain Only (不生成 Anki)**：

### 人名 / 地名
Durham, London, Tom, York

### 品牌 / 公司
Tesco, Visa, Barclays, Apple

### 食物 / 饮料
Hobnobs, bourbons, latte

### 设备 / 产品
MacBook Air, PlayStation, iPhone

### 生物 / 动植物
Labrador, penguin

### 药品
Ibuprofen

---

## Step 2: Investment Test

如果 chunk 不在 Explain-Only 列表中，问：

> 这个表达未来一年在工作/学习中会用到 >= 20 次吗？

- YES → Generate Anki
- NO → Explain Only (不生成 Anki)

---

## Auto-Approve Categories

以下类型自动通过 Step 2（默认高价值，直接生成 Anki）：

### 动词 / 动词短语
carry out, figure out, own up, come across, cut through, handle, trigger, mitigate

### 抽象表达
morale, assumption, regression, mindset, awareness, constraint, perspective

### 职场表达
on-call rotation, carry the pager, incident response, system outage, rollback deployment

### 商务表达
stakeholder, alignment, escalation, roadmap

### 技术表达
failover, throughput, bottleneck, orchestration

### 地道口语
own up to, fall apart, mess around, show up
