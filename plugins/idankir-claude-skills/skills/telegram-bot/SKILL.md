---
name: telegram-bot
description: Install a personal Telegram ↔ Claude bot that runs locally on macOS/Linux. The user messages their own Telegram bot from their phone and Claude responds with full access to their files. Use when user says "Telegram bot", "connect Telegram", "Telegram bridge", "install the Telegram bot", "סוכן טלגרם", "חבר טלגרם".
user-invocable: true
---

# Telegram ↔ Claude Bot — Installation

Install a local Node.js bot that lets the user message Claude Code via Telegram. Simpler than WhatsApp — no QR, no pairing, no web UI. The user creates a Telegram bot with @BotFather, gets their own Telegram user ID, and the bot runs under `launchd`.

**Goal:** get the user from zero to working bot in under 5 minutes.

---

## Pre-flight

Before anything, tell the user what they're about to get, in 2 sentences:
> "I'll install a personal Telegram bot that runs on your Mac. You'll create a bot with @BotFather on Telegram, give me the token and your user ID, and in a few minutes you'll be messaging Claude from your phone."

---

## Step 1 — Platform + prerequisites

Detect platform and check prerequisites. Run:

```bash
echo "Platform: $(uname -sm)"
node --version 2>/dev/null || echo "MISSING:node"
command -v claude >/dev/null && echo "claude:OK ($(command -v claude))" || echo "MISSING:claude"
```

Required:
- **Node.js 18+** — if missing, direct to https://nodejs.org (LTS). On Mac with Homebrew: offer `brew install node`. Don't proceed until installed.
- **Claude Code CLI** — if missing, run `npm install -g @anthropic-ai/claude-code`. Auto-install is OK.

---

## Step 2 — Create the Telegram bot

Walk the user through this in the chat. They do it on their phone or desktop Telegram:

1. Open Telegram, search for **@BotFather**, start a chat.
2. Send `/newbot`.
3. Pick a name (anything, e.g. "My Claude Bot").
4. Pick a username ending in `bot` (e.g. `myclaude_bot`). Must be unique on Telegram.
5. BotFather replies with a token like `1234567890:ABCdefGHIjklMNOpqrSTUvwxYZ`.

Ask the user to paste the token.

---

## Step 3 — Get the user's Telegram user ID

The user needs their numeric Telegram user ID for the whitelist. Tell them:

> Search Telegram for **@userinfobot**, start a chat, send any message. It replies with your ID (an integer like `6214392284`).

Ask the user to paste the ID.

---

## Step 4 — Workdir

Ask one question:

> What folder should the bot work in by default? (This is where Claude will look when you message the bot without specifying a path. You can always `/cd somewhere/else` inside the chat later.)

Default if they say "home" or skip: `$HOME`. Store as `$WORKDIR`.

---

## Step 5 — Install

Default install location: `$HOME/claude-telegram-bot/`.

The template files are at `<SKILL_DIR>/template/` where `<SKILL_DIR>` is the directory containing this SKILL.md. Resolve it first.

```bash
INSTALL="$HOME/claude-telegram-bot"
mkdir -p "$INSTALL/media"
cp -R "<SKILL_DIR>/template/." "$INSTALL/"
```

---

## Step 6 — Write config.json

Write `$INSTALL/config.json` with the token, user ID, and workdir the user gave you:

```json
{
  "agentName": "my agent",
  "workdir": "<WORKDIR>",
  "model": "sonnet",
  "botToken": "<TOKEN>",
  "whitelist": [<USER_ID>],
  "permissionMode": "bypassPermissions",
  "systemPromptAppend": "",
  "openaiApiKey": ""
}
```

The whitelist must be an **array of integers**, not strings.

---

## Step 7 — Install dependencies

```bash
cd "$INSTALL" && npm install --no-fund --no-audit
```

Takes ~15 seconds. First-time only.

---

## Step 8 — Launch

Test-run the bot first to confirm it connects:

```bash
cd "$INSTALL" && node bot.js &
BOTPID=$!
sleep 5
tail -5 "$INSTALL/bot.log"
kill $BOTPID 2>/dev/null
```

Expected in the log: `connected as @their_bot_name`. If not, stop and debug before continuing.

---

## Step 9 — Set up auto-start (macOS launchd)

Create a plist at `~/Library/LaunchAgents/com.<user>.telegram-bot.plist` so the bot auto-starts on login and restarts on crash.

```xml
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
    <key>Label</key>
    <string>com.<USER>.telegram-bot</string>
    <key>ProgramArguments</key>
    <array>
        <string><NODE_PATH></string>
        <string><INSTALL>/bot.js</string>
    </array>
    <key>WorkingDirectory</key>
    <string><INSTALL></string>
    <key>EnvironmentVariables</key>
    <dict>
        <key>PATH</key>
        <string>/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin</string>
        <key>HOME</key>
        <string><HOME></string>
    </dict>
    <key>RunAtLoad</key><true/>
    <key>KeepAlive</key>
    <dict>
        <key>SuccessfulExit</key><false/>
        <key>Crashed</key><true/>
    </dict>
    <key>ThrottleInterval</key><integer>10</integer>
    <key>StandardOutPath</key>
    <string>/tmp/telegram-bot.stdout.log</string>
    <key>StandardErrorPath</key>
    <string>/tmp/telegram-bot.stderr.log</string>
</dict>
</plist>
```

Replace `<USER>`, `<NODE_PATH>` (output of `command -v node`), `<INSTALL>`, and `<HOME>`.

**Important:** do NOT point launchd's StandardOut/StandardError at `$INSTALL/bot.log` — the bot writes to that file itself and launchd's redirection will collide, causing the process to crash on startup. Use `/tmp/telegram-bot.stdout.log` as shown.

Then load it:
```bash
launchctl bootstrap gui/$(id -u) ~/Library/LaunchAgents/com.<USER>.telegram-bot.plist
sleep 3
launchctl print gui/$(id -u)/com.<USER>.telegram-bot | grep state
```

Should show `state = running`.

---

## Step 10 — Test + verify

Tell the user:

> Open Telegram, search for **@<their_bot_username>**, and send `hi`.

Give it 5–15 seconds (Claude CLI cold-start). They should get a reply.

Also: `tail -f /tmp/telegram-bot.stdout.log` to watch live.

---

## Troubleshooting

| Symptom | Fix |
|---|---|
| Bot replies never arrive | Check whitelist user ID matches sender (integer, not string). `tail /tmp/telegram-bot.stdout.log` — look for `blocked:` lines. |
| `polling_error: 401 Unauthorized` | Bot token is wrong or was revoked. Re-check from BotFather. |
| launchd shows `last exit code = 78` | StandardOut path collides with bot's own log — use `/tmp/...` not `$INSTALL/bot.log`. |
| `claude: command not found` | Run `npm install -g @anthropic-ai/claude-code` and restart terminal. |
| Messages get slow and expensive after weeks | Session file is large. Tell them to send `/reset` in Telegram. |

---

## Configuration reference

| Field | Meaning |
|---|---|
| `agentName` | Display name used in system prompt. |
| `workdir` | Default starting dir. Override per-chat with `/cd`. |
| `model` | `sonnet` / `opus` / `haiku`. |
| `botToken` | Telegram bot token from @BotFather. |
| `whitelist` | Array of Telegram user IDs (integers). |
| `permissionMode` | `bypassPermissions` / `acceptEdits` / `plan`. |
| `openaiApiKey` | Optional — enables voice transcription via Whisper API. |

---

## Security reminder

Tell the user, once, at the end:

> **Security note:** anyone on your whitelist can run code on your Mac via Telegram. Never add anyone you don't fully trust. If you want Claude to ask before editing files, change `permissionMode` in config.json from `bypassPermissions` to `acceptEdits` and restart the bot.

---

## Files in the installation

```
~/claude-telegram-bot/
├── bot.js              # main bot
├── config.json         # settings
├── package.json
├── README.md
├── media/              # downloaded images/voice
├── sessions.json       # per-user Claude session IDs
└── bot.log             # runtime log
```

Done. Don't over-engineer — the user can tweak `config.json` directly for any further customization.
