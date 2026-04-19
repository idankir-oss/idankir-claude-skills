# Telegram ↔ Claude Bot

A personal Telegram bot that bridges to Claude Code on your machine. Message your bot from anywhere — Claude responds with full access to your local files.

## What you get

- **Text in / text out** — ask Claude anything, it replies in Telegram.
- **Voice messages** — transcribed via OpenAI Whisper API (optional, needs API key).
- **Images** — sent to Claude, analyzed, response back.
- **Video forwarding** — Claude can return `[VIDEO:/path/to/file.mp4]` or `[PHOTO:/path]` in its reply; the bot sends the file to Telegram.
- **Per-user Claude sessions** — each Telegram user has their own conversation memory.
- **Whitelist-only** — messages from other users are silently dropped.
- **Slash commands** — `/help`, `/reset`, `/cd`, `/pwd`, `/session`, `/model`.

## Requirements

- macOS, Linux, or WSL (Windows via WSL)
- Node.js 18+
- Claude Code CLI (`npm install -g @anthropic-ai/claude-code`)
- A Telegram bot token (from @BotFather) and your Telegram user ID

## Setup

The easiest path is to run the `telegram-bot` skill — it walks you through everything automatically.

Manual setup:

1. Copy this folder anywhere on your machine.
2. Edit `config.json` — fill in `botToken`, `whitelist` (your Telegram user ID), and `workdir` (folder Claude sees by default).
3. `npm install`
4. `node bot.js`
5. Message your bot on Telegram.

## Configuration

| Field | Purpose |
|---|---|
| `agentName` | Display name used in the default system prompt. |
| `workdir` | Starting directory Claude runs in. Use `/cd path` per-chat to override. |
| `model` | `sonnet` / `opus` / `haiku`. |
| `botToken` | Telegram bot token from @BotFather. |
| `whitelist` | Array of Telegram user IDs allowed to message the bot. |
| `permissionMode` | `bypassPermissions` (default, no prompts) / `acceptEdits` / `plan` (read-only). |
| `systemPromptAppend` | Extra instructions appended to Claude's system prompt. |
| `openaiApiKey` | Optional. Required only for voice transcription (OpenAI Whisper API). |

## Auto-start on login (macOS)

A `launchd` agent keeps the bot running and restarts it at login. The `telegram-bot` skill sets this up for you, or do it manually with a plist at `~/Library/LaunchAgents/`.

## Security note

`permissionMode: bypassPermissions` + full Claude tool access means **anyone on your whitelist can run code on your machine via Telegram**. Never add anyone you don't trust. If you want tighter scope, switch to `acceptEdits` (asks before writing) or `plan` (read-only).
