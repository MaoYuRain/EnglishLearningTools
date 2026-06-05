# Contributing Guide — How to Update Docs & CLAUDE.md

## When to Update

| Trigger                                         | File(s) to update                                           |
| ----------------------------------------------- | ----------------------------------------------------------- |
| New architectural decision made                 | `docs/Architecture.md` + CLAUDE.md Architecture section     |
| New API endpoint added or changed               | `docs/API.md`                                               |
| Database schema changed                         | `docs/Database.md`                                          |
| New convention established or mistake corrected | CLAUDE.md `## Code Conventions`                             |
| New build / run / test command                  | CLAUDE.md `## Build & Run`                                  |
| Commit convention changed                       | `docs/COMMIT_CONVENTION.md` + CLAUDE.md Quick Reference     |
| Major workflow rule changed                     | CLAUDE.md `## Development Workflow` (explicit request only) |

## Update Process (ALWAYS follow this order)

1. **Show a summary** of planned changes first — do NOT modify files yet
2. **Wait for confirmation** ("yes" / "确认")
3. **Apply changes** to the relevant file(s)
4. **Report**: "Updated: [list of files changed]"

## Rules

- Never delete existing rules without asking
- Never modify `## Development Workflow` or `## Git Commit Convention` in CLAUDE.md silently
- Never rewrite entire sections unless explicitly asked
- Keep CLAUDE.md under 80 lines — move detail to `docs/` if a section grows too long
- When in doubt about scope of update, ask before modifying

## How to Trigger an Update

You can say any of the following:

\`\`\`
更新 CLAUDE.md，把 [X] 加到代码规范里
update docs/API.md with the new /auth/logout endpoint
以后不要用回调函数，更新 CLAUDE.md
这个功能做完了，帮我把 docs/ 更新到最新状态
\`\`\`

Claude will always show you the proposed diff before making any changes.