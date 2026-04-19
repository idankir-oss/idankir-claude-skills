#!/usr/bin/env node
// Telegram <-> Claude Bot — text, voice, images, per-user sessions, whitelist
import TelegramBot from 'node-telegram-bot-api';
import { spawn } from 'child_process';
import path from 'path';
import os from 'os';
import fs from 'fs';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CONFIG_PATH = path.join(__dirname, 'config.json');
const SESSIONS_PATH = path.join(__dirname, 'sessions.json');
const MEDIA_DIR = path.join(__dirname, 'media');
const LOG_FILE = path.join(__dirname, 'bot.log');

fs.mkdirSync(MEDIA_DIR, { recursive: true });

function loadConfig() {
  try { return JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf8')); }
  catch (e) { console.error('config.json:', e.message); process.exit(1); }
}
const config = loadConfig();
const CLAUDE_BIN = config.claudeBin || 'claude';
const WORKDIR = config.workdir || os.homedir();
const WHITELIST = (config.whitelist || []).map(Number);

if (!config.botToken) { console.error('missing botToken in config.json'); process.exit(1); }
if (WHITELIST.length === 0) { console.error('whitelist is empty — add your Telegram user ID to config.json'); process.exit(1); }

const DEFAULT_SYSTEM_APPEND = `You are "${config.agentName || 'the agent'}" — the full Claude Code running on the user's Mac, connected via Telegram.
You have full tool access: Read, Write, Edit, Bash, Glob, Grep, WebFetch, WebSearch, and more.

Response style:
- Keep replies short — this is a messaging app, not a report.
- If you performed an action, describe what you did briefly.
- If a message starts with "[voice transcript]:" treat it as a regular text message.
- If a message contains "[attached image: /path]" use Read to open and analyze it.`;

const SYSTEM_APPEND = config.systemPromptAppend || DEFAULT_SYSTEM_APPEND;

// ---------- state ----------
let userSessions = {};
let userCwd = {};
try {
  const s = JSON.parse(fs.readFileSync(SESSIONS_PATH, 'utf8'));
  userSessions = s.sessions || {};
  userCwd = s.cwd || {};
} catch (_) {}

function log(...args) {
  const line = `[${new Date().toISOString().slice(11, 19)}] ${args.join(' ')}`;
  console.log(line);
  try { fs.appendFileSync(LOG_FILE, line + '\n'); } catch (_) {}
}
function saveSessions() {
  try { fs.writeFileSync(SESSIONS_PATH, JSON.stringify({ sessions: userSessions, cwd: userCwd })); } catch (_) {}
}

// ---------- whitelist ----------
function isAllowed(userId) {
  return WHITELIST.includes(Number(userId));
}

// ---------- claude ----------
function askClaude(prompt, userId) {
  return new Promise((resolve, reject) => {
    const resumeId = userSessions[userId];
    const args = [
      '-p', prompt,
      '--append-system-prompt', SYSTEM_APPEND,
      '--output-format', 'json',
      '--model', config.model || 'sonnet',
      '--permission-mode', config.permissionMode || 'bypassPermissions',
    ];
    if (resumeId) args.push('--resume', resumeId);

    const cwd = userCwd[userId] || WORKDIR;
    const cp = spawn(CLAUDE_BIN, args, { cwd, env: process.env });
    let out = '', err = '';
    const timer = setTimeout(() => { cp.kill('SIGTERM'); reject(new Error('timeout (3m)')); }, 180_000);
    cp.stdout.on('data', d => out += d.toString());
    cp.stderr.on('data', d => err += d.toString());
    cp.on('error', e => { clearTimeout(timer); reject(e); });
    cp.on('exit', code => {
      clearTimeout(timer);
      if (code !== 0) return reject(new Error((err.slice(-200) || `exit ${code}`).trim()));
      try {
        const json = JSON.parse(out);
        const reply = (json.result || json.response || '').trim() || '(empty)';
        if (json.session_id) { userSessions[userId] = json.session_id; saveSessions(); }
        resolve(reply);
      } catch (_) {
        resolve(out.trim() || '(empty)');
      }
    });
  });
}

// ---------- voice transcription (OpenAI Whisper API, optional) ----------
async function transcribeVoice(audioPath) {
  const apiKey = config.openaiApiKey || process.env.OPENAI_API_KEY;
  if (!apiKey) throw new Error('no_api_key');

  const buf = fs.readFileSync(audioPath);
  const boundary = '----formboundary' + Math.random().toString(36).slice(2);
  const filename = path.basename(audioPath);
  const mime = filename.endsWith('.ogg') ? 'audio/ogg' : 'audio/mpeg';
  const header = Buffer.from(
    `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${filename}"\r\nContent-Type: ${mime}\r\n\r\n`
  );
  const middle = Buffer.from(`\r\n--${boundary}\r\nContent-Disposition: form-data; name="model"\r\n\r\nwhisper-1\r\n--${boundary}--\r\n`);
  const body = Buffer.concat([header, buf, middle]);

  const res = await fetch('https://api.openai.com/v1/audio/transcriptions', {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${apiKey}`,
      'Content-Type': `multipart/form-data; boundary=${boundary}`,
    },
    body,
  });
  if (!res.ok) throw new Error(`whisper ${res.status}: ${(await res.text()).slice(0, 200)}`);
  const data = await res.json();
  return (data.text || '').trim();
}

// ---------- commands ----------
async function handleCommand(text, userId) {
  const [cmd, ...rest] = text.trim().split(/\s+/);
  const arg = rest.join(' ');
  if (cmd === '/help' || cmd === '/start') {
    return `Claude bot connected. Send text, image, or voice message.\n\nCommands:\n/reset — clear conversation memory\n/cd <path> — change working directory\n/pwd — current directory\n/session — session info\n/model <sonnet|opus|haiku> — switch model`;
  }
  if (cmd === '/reset') {
    delete userSessions[userId]; saveSessions();
    return 'Memory cleared.';
  }
  if (cmd === '/session') {
    const cwd = userCwd[userId] || WORKDIR;
    return (userSessions[userId] ? `session: ${userSessions[userId]}\n` : '') + `cwd: ${cwd}`;
  }
  if (cmd === '/cd') {
    const target = arg.startsWith('~') ? path.join(os.homedir(), arg.slice(1)) : path.resolve(arg);
    if (!fs.existsSync(target) || !fs.statSync(target).isDirectory()) return `Directory not found: ${target}`;
    userCwd[userId] = target;
    delete userSessions[userId];
    saveSessions();
    return `Switched to: ${target}\nMemory cleared.`;
  }
  if (cmd === '/pwd') return userCwd[userId] || WORKDIR;
  if (cmd === '/model') {
    if (!['sonnet', 'opus', 'haiku'].includes(arg)) return 'Pick: sonnet / opus / haiku';
    config.model = arg;
    fs.writeFileSync(CONFIG_PATH, JSON.stringify(config, null, 2));
    return `Model switched to ${arg}`;
  }
  return null;
}

// ---------- bot ----------
const bot = new TelegramBot(config.botToken, { polling: true });

bot.on('polling_error', (e) => log('polling_error:', e.message));

bot.getMe().then(me => {
  log(`connected as @${me.username} (id ${me.id})`);
}).catch(e => log('getMe failed:', e.message));

bot.on('message', async (msg) => {
  const userId = msg.from?.id;
  const chatId = msg.chat.id;

  if (!isAllowed(userId)) {
    log('blocked:', userId, msg.from?.username || '-');
    return;
  }

  let prompt = null, kind = 'text';

  if (msg.text) prompt = msg.text;

  // voice
  if (msg.voice || msg.audio) {
    const fileId = (msg.voice || msg.audio).file_id;
    try {
      const filePath = await bot.downloadFile(fileId, MEDIA_DIR);
      log('voice ->', path.basename(filePath));
      kind = 'voice';
      try {
        const transcript = await transcribeVoice(filePath);
        prompt = `[voice transcript]: ${transcript}`;
      } catch (e) {
        if (e.message === 'no_api_key') {
          await bot.sendMessage(chatId, 'Received a voice message but no OpenAI API key is configured. Add "openaiApiKey" to config.json or set OPENAI_API_KEY env var.');
          return;
        }
        throw e;
      }
    } catch (e) {
      log('voice err:', e.message);
      await bot.sendMessage(chatId, `Voice error: ${e.message}`);
      return;
    }
  }

  // image
  if (msg.photo && msg.photo.length > 0) {
    const largest = msg.photo[msg.photo.length - 1];
    try {
      const filePath = await bot.downloadFile(largest.file_id, MEDIA_DIR);
      log('image ->', path.basename(filePath));
      const caption = msg.caption || 'Please analyze this image.';
      prompt = `${caption}\n\n[attached image: ${filePath}] — open it with Read and analyze.`;
      kind = 'image';
    } catch (e) {
      log('img err:', e.message);
      await bot.sendMessage(chatId, `Image error: ${e.message}`);
      return;
    }
  }

  // document as image
  if (msg.document && /^image\//.test(msg.document.mime_type || '')) {
    try {
      const filePath = await bot.downloadFile(msg.document.file_id, MEDIA_DIR);
      const caption = msg.caption || 'Please analyze this image.';
      prompt = `${caption}\n\n[attached image: ${filePath}] — open it with Read and analyze.`;
      kind = 'doc-image';
    } catch (e) { log('doc err:', e.message); }
  }

  // video
  if (msg.video || (msg.document && /^video\//.test(msg.document.mime_type || ''))) {
    const fileId = (msg.video || msg.document).file_id;
    try {
      const filePath = await bot.downloadFile(fileId, MEDIA_DIR);
      log('video ->', path.basename(filePath));
      const caption = msg.caption || '';
      prompt = `[attached video: ${filePath}]${caption ? ' ' + caption : ''}`;
      kind = 'video';
    } catch (e) {
      log('video err:', e.message);
      await bot.sendMessage(chatId, `Video error: ${e.message}`);
      return;
    }
  }

  if (!prompt || !prompt.trim()) return;

  if (prompt.startsWith('/')) {
    const r = await handleCommand(prompt, userId);
    if (r !== null) { await bot.sendMessage(chatId, r); return; }
  }

  log('<-', userId, '|', kind, '|', prompt.slice(0, 60).replace(/\n/g, ' '));

  bot.sendChatAction(chatId, 'typing').catch(() => {});
  const typingInterval = setInterval(() => {
    bot.sendChatAction(chatId, 'typing').catch(() => {});
  }, 4000);

  try {
    const reply = await askClaude(prompt, userId);

    // extract [PHOTO:/path] and [VIDEO:/path] markers for media-back support
    const photos = []; const videos = [];
    let rPhoto, rVideo;
    const rePhoto = /\[PHOTO:([^\]]+)\]/g;
    const reVideo = /\[VIDEO:([^\]]+)\]/g;
    while ((rPhoto = rePhoto.exec(reply)) !== null) photos.push(rPhoto[1].trim());
    while ((rVideo = reVideo.exec(reply)) !== null) videos.push(rVideo[1].trim());
    const textReply = reply.replace(/\[PHOTO:[^\]]+\]/g, '').replace(/\[VIDEO:[^\]]+\]/g, '').trim();

    if (textReply) await bot.sendMessage(chatId, textReply);
    for (const p of photos) {
      if (fs.existsSync(p)) { await bot.sendPhoto(chatId, p); log('photo ->', path.basename(p)); }
      else await bot.sendMessage(chatId, `(photo not found: ${p})`);
    }
    for (const v of videos) {
      if (fs.existsSync(v)) { await bot.sendVideo(chatId, v); log('video ->', path.basename(v)); }
      else await bot.sendMessage(chatId, `(video not found: ${v})`);
    }
    if (!textReply && photos.length === 0 && videos.length === 0) await bot.sendMessage(chatId, '(empty)');
    log('->', userId, '|', reply.slice(0, 60).replace(/\n/g, ' '));
  } catch (e) {
    log('error:', e.message);
    try { await bot.sendMessage(chatId, `Error: ${e.message.slice(0, 200)}`); } catch (_) {}
  } finally {
    clearInterval(typingInterval);
  }
});

process.on('SIGTERM', () => process.exit(0));
process.on('SIGINT', () => process.exit(0));
process.on('uncaughtException', e => log('uncaught:', e.message, e.stack?.split('\n')[1] || ''));
process.on('unhandledRejection', (reason) => log('unhandledRejection:', (reason && reason.message) || String(reason)));
