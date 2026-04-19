# idankir-claude-skills

Personal Claude Code plugin by [Idan Kirshner](https://github.com/idankir-oss). Skills that bridge Claude Code to messaging platforms and other tools.

## Skills

- **telegram-bot** — installs a personal Telegram ↔ Claude bot that runs locally. You message a Telegram bot from your phone and Claude answers with full access to your files.

## Installing

### Option A — Claude Code CLI (recommended)

```
/plugin marketplace add idankir-oss/idankir-claude-skills
/plugin install idankir-claude-skills@idankir-claude-skills
```

Restart Claude Code, then tell Claude something like "install the Telegram bot" and the skill will take over.

### Option B — Manual install (for VSCode extension users)

1. Clone this repo somewhere.
2. Copy `plugins/idankir-claude-skills/skills/telegram-bot/` into `~/.claude/plugins/cache/idankir-claude-skills/idankir-claude-skills/1.0.0/skills/` (create the path if needed).
3. Restart Claude Code.
4. Ask Claude to "install the Telegram bot".

## License

Personal use.
