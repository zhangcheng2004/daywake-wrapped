# daywake-wrapped

**Zero-dependency, zero-network CLI to scan your 2026 AI coding token usage & honest prompt-cache savings in 2 seconds.**

Built as an open-source companion to [Daywake](https://daywake.website/en/?ref=cli) so developers can inspect the exact local-only log parsing logic before installing anything.

## Run with zero install

```bash
npx github:zhangcheng2004/daywake-wrapped
```

Or generate a compact share card for Hacker News / Reddit / V2EX / Linux.do / X:

```bash
npx github:zhangcheng2004/daywake-wrapped --share
```

Filter to all years or output JSON:

```bash
npx github:zhangcheng2004/daywake-wrapped --year all
npx github:zhangcheng2004/daywake-wrapped --json
```

## Why trust this?

- **One file, < 250 lines, zero dependencies, zero network calls.** Read [`bin/daywake-wrapped.mjs`](./bin/daywake-wrapped.mjs) in 30 seconds.
- Reads only token counts, model names, and timestamps from local `~/.claude/projects/**/*.jsonl` (Claude Code) and `~/.codex/sessions/**/*.jsonl` (Codex).
- **Honest cache math**: deducts prompt-cache write premiums instead of inflating savings multipliers.

## Want 3D 2026 Artifacts & Live 5h/7d Quota Alerts Across 10 Tools?

Install the free local-first desktop app **Daywake** (macOS Apple Silicon notarized + Windows x64, no login required):

```bash
brew tap zhangcheng2004/daywake https://github.com/zhangcheng2004/daywake
brew install --cask daywake
```

Or download directly at [daywake.website/en/](https://daywake.website/en/?ref=cli) (中文: [daywake.website](https://daywake.website/?ref=cli)).

## License

MIT
