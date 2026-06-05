# API 文档

> 后端地址：`http://localhost:8080`
> 统一返回格式：`{ code, message, data }`

---

## AI 分析

### POST /api/ai/analyze

代理调用 DeepSeek Chat API，返回英语语块分析 + Anki 卡片文本。

**Request Body:**

```json
{
  "context": "The quick brown fox jumps over the lazy dog.",
  "toBeExplainedList": ["quick", "lazy"],
  "toBeExplainedSentence": "The quick brown fox jumps over the lazy dog."
}
```

| 字段 | 类型 | 必填 | 说明 |
|------|------|------|------|
| `context` | string | 是 | 上下文/原文句子 |
| `toBeExplainedList` | string[] | 否 | 需要解释的词汇列表 |
| `toBeExplainedSentence` | string | 否 | 需要分析的长难句 |

**Response (200):**

```json
{
  "code": 200,
  "message": "success",
  "data": {
    "analysis": "# Step 1 — Chunk Extraction\n..."
  }
}
```

**Response (4xx/5xx):**

```json
{
  "code": 500,
  "message": "Internal server error: DeepSeek API returned empty response",
  "data": null
}
```

**Error Codes:**

| HTTP Status | code | 说明 |
|-------------|------|------|
| 200 | 200 | 成功 |
| 400 | 400 | 参数错误 |
| 500 | 500 | 服务端异常（DeepSeek API 调用失败、prompt 加载失败等） |

---

## Client 调用示例

```javascript
// Chrome Extension content script
const response = await fetch('http://localhost:8080/api/ai/analyze', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({
    context: selectedText,
    toBeExplainedList: ['word1', 'word2'],
    toBeExplainedSentence: ''
  })
});
const { data } = await response.json();
// data.analysis → AI 生成的 Markdown 文本
```
