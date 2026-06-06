# Project: EnglishLearningTools

## Tech Stack
- Chrome Extension: Vanilla JavaScript, HTML5, CSS3 (Manifest V3, no framework/build tools)
- Backend: Spring Boot 3.x (Java 17+), Maven
- Database: H2 Database (Embedded mode, zero-install)
- AI Integration: DeepSeek V4 Flash API
- Anki Integration: AnkiConnect (Anki Desktop Plugin REST API)
- Test Framework: JUnit 5 (Backend), Jest (Extension)
- Logging: Logback (disk rolling, AOP-driven full-chain logging)

## Build & Run
### Backend (Spring Boot)
> ⚠️ System default Java is 1.8 — always set `JAVA_HOME` to JDK 17.

- Install: `cd backend && mvn install`
- Run (dev): `cd backend && JAVA_HOME=/opt/homebrew/opt/openjdk@17 mvn spring-boot:run -Dspring-boot.run.profiles=local`
- Run (prod): `cd backend && JAVA_HOME=/opt/homebrew/opt/openjdk@17 mvn spring-boot:run`
- Test: `cd backend && JAVA_HOME=/opt/homebrew/opt/openjdk@17 mvn test`
- Logs: `backend/logs/ai-business.log` (AI full-chain), `backend/logs/application.log` (all logs)

### Chrome Extension
- Load as unpacked extension in Chrome: `chrome://extensions` → Load unpacked → select `extension/` directory
- No build step required

## Architecture
Three modules: (1) Chrome Extension — 网页文本标注、AI 查询（直连 DeepSeek API）、网页端 Anki 背诵; (2) Spring Boot Backend — AI API 代理（可选，main 分支维护）、AnkiConnect 同步、词汇库管理; (3) Prompts — AI 提示词库 (V4-V10)，驱动 AI 英语教练行为。
Full details: `docs/Architecture.md`

---

## ⚠️ Development Workflow (MUST FOLLOW EVERY TIME)

### When I give you a feature task:
1. DO NOT write any code immediately
2. First analyze: current implementation, impacted files, risks
3. Propose an implementation plan with multiple approaches
4. Wait for my confirmation on the approach
5. Then generate a numbered TODO list
6. Wait for my confirmation on the TODO list
7. Execute ONE TODO at a time, report completion after each step
8. After ALL TODOs are done → automatically move to Testing Phase

### Testing Phase (automatic after implementation):
After all TODOs are complete, ALWAYS do the following without waiting to be asked:
1. Say: "Implementation complete. Now proposing tests:"
2. List proposed tests:
   - Unit tests (core logic, isolated functions)
   - Integration tests (module interactions, API calls)
   - Edge case tests (boundary values, error handling)
3. Wait for my confirmation
4. Generate test code and run tests
5. Fix any failures automatically
6. Report: "All tests passed." then move to Commit Phase

### Commit Phase (automatic after tests pass):
After tests pass, ALWAYS do the following without waiting to be asked:
1. Run `git status` to review changed files
2. Analyze all diffs to understand the full scope of changes
3. Determine if changes should be ONE commit or MULTIPLE atomic commits
4. Generate commit message(s) — full spec: `docs/COMMIT_CONVENTION.md`
5. Show me the proposed commit message(s) FIRST
6. Wait for my confirmation
7. Execute: `git add . && git commit -m "..." && git push origin [current-branch]`

---

## Git Commit Convention
Full spec: `docs/COMMIT_CONVENTION.md`

### Quick reference:
- Format: `<type>(<scope>): <description>`
- Types: `feat` `fix` `docs` `refactor` `test` `chore` `perf` `style`
- Subject line ≤ 72 chars, imperative mood ("Add" not "Added")
- Split unrelated changes into separate atomic commits

---

## Updating Docs & CLAUDE.md
Full process: `docs/CONTRIBUTING.md`

### After every Commit Phase:
Check if any of the following need updating:
- New API endpoint was added → `docs/API.md`
- Schema or model changed → `docs/Database.md`
- New module or major refactor → `docs/Architecture.md`

If yes → propose updates before closing the task.
If no → say "Docs are up to date."

### Quick reference:
| Trigger | File to update |
|---|---|
| New architectural decision | `docs/Architecture.md` + Architecture section above |
| New API endpoint added/changed | `docs/API.md` |
| Database schema changed | `docs/Database.md` |
| New code convention / corrected mistake | `## Code Conventions` below |
| New build/run/test command | `## Build & Run` above |
| Commit convention change | `docs/COMMIT_CONVENTION.md` |

**Never modify `## Development Workflow` or `## Git Commit Convention` silently.**

---

## Code Conventions
- 注释语言：中文（面向开发者内部分析），代码标识符：英文（camelCase）
- 前端: Vanilla JS，无框架依赖，保持单文件 HTML 风格
- 后端: Spring Boot 标准分层 (Controller → Service → Repository)
- API 设计: RESTful JSON，统一返回格式 `{code, message, data}`
- 错误处理: 后端全局异常 + 统一错误码，前端弹窗提示
