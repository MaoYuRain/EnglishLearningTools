# Backend MVP — 后端搭建 TODO

> 生成日期: 2026-06-05
> 方案: 方案 A（仅后端，`/api/ai/analyze` 端点）
> API Key: 环境变量 `DEEPSEEK_API_KEY`
> Prompt: 仅复用 `prompts/anki-v9.txt`（不引入 V4、不做 prompt 改造）

## 目标

搭建 Spring Boot 3.x 后端项目，暴露 `POST /api/ai/analyze` 端点，代理调用 DeepSeek API。

```
extension → POST /api/ai/analyze { context, toBeExplainedList[], toBeExplainedSentence }
  → AiService 加载 prompts/anki-v9.txt 作为 system prompt
  → 调 DeepSeek Chat API
  → 返回 { code, message, data: { analysis } }
```

## TODO

### 1. Maven 项目脚手架

- [ ] 创建 `backend/pom.xml`（Spring Boot 3.x, Java 17, spring-boot-starter-web, spring-boot-starter-data-jpa, h2, lombok）
- [ ] 创建 `backend/src/main/resources/application.yml`（H2 嵌入式配置、server.port、环境变量 `DEEPSEEK_API_KEY` 读取）
- [ ] 创建 `backend/src/main/java/com/englishlearning/EnglishLearningApplication.java`

### 2. 统一响应格式

- [ ] `backend/src/main/java/com/englishlearning/dto/ApiResponse.java`
  ```java
  { "code": 200, "message": "success", "data": T }
  ```

### 3. AI 分析 DTO

- [ ] `backend/src/main/java/com/englishlearning/dto/AiRequest.java`
  ```java
  { "context": String, "toBeExplainedList": List<String>, "toBeExplainedSentence": String }
  ```
- [ ] `backend/src/main/java/com/englishlearning/dto/AiResponse.java`
  ```java
  { "analysis": String }
  ```

### 4. Controller

- [ ] `backend/src/main/java/com/englishlearning/controller/AiController.java`
  - `POST /api/ai/analyze` ← 接收 AiRequest → 调 AiService → 返回 ApiResponse\<AiResponse\>

### 5. Service

- [ ] `backend/src/main/java/com/englishlearning/service/AiService.java`
  - 从 classpath 加载 `prompts/anki-v9.txt` 作为 system prompt
  - 组装 user message：`context + "\n\n需要解释的词汇：" + toBeExplainedList + "\n长难句：" + toBeExplainedSentence`
  - 调 DeepSeek Chat API (`https://api.deepseek.com/v1/chat/completions`)
  - 返回 AI 原始输出文本

### 6. 配置类

- [ ] `backend/src/main/java/com/englishlearning/config/RestTemplateConfig.java`
- [ ] `backend/src/main/java/com/englishlearning/config/CorsConfig.java`（放行 extension 源）

### 7. 异常处理

- [ ] `backend/src/main/java/com/englishlearning/exception/GlobalExceptionHandler.java`
- [ ] `backend/src/main/java/com/englishlearning/exception/BusinessException.java`

### 8. 验证

- [ ] `cd backend && mvn install` → 编译成功
- [ ] `cd backend && mvn spring-boot:run` → 启动成功（无报错）
- [ ] `curl -X POST http://localhost:8080/api/ai/analyze -H "Content-Type: application/json" -d '{"context":"test","toBeExplainedList":["hello"],"toBeExplainedSentence":""}'` → 返回 200 + AI 分析文本
