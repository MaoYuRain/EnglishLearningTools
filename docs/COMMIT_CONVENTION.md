# Git Commit Convention

## Format

\`\`\`
<type>(<scope>): <short description>

[optional body: explain WHY, not what]

[optional footer: closes #issue]
\`\`\`

## Commit Types

| Type       | Use for                              |
| ---------- | ------------------------------------ |
| `feat`     | New feature                          |
| `fix`      | Bug fix                              |
| `docs`     | Documentation changes only           |
| `refactor` | Code restructure, no behavior change |
| `test`     | Adding or fixing tests               |
| `chore`    | Build, config, tooling               |
| `perf`     | Performance improvement              |
| `style`    | Formatting, missing semicolons       |

## Rules

- Use imperative mood: "Add feature" NOT "Added feature"
- Keep subject line under 72 characters
- If multiple unrelated changes exist → split into separate atomic commits
- Body explains WHY the change was made, not what was changed
- Reference issues when relevant: `closes #42`

## Examples

\`\`\`
feat(auth): add JWT refresh token rotation
\`\`\`

\`\`\`
fix(api): handle null response from payment gateway

Previously the service crashed when the payment provider returned
an empty body on timeout. Added null check with fallback error state.

closes #87
\`\`\`

\`\`\`
docs(readme): update local dev setup instructions
\`\`\`

\`\`\`
test(user): add edge cases for email validation
\`\`\`

## Atomic Commits

When a single session contains unrelated changes, split into multiple commits:

\`\`\`
# ✅ Good — two atomic commits
git commit -m "feat(user): add profile picture upload"
git commit -m "fix(auth): resolve token expiry edge case"

# ❌ Bad — one mixed commit
git commit -m "add profile picture and fix auth bug"
\`\`\`