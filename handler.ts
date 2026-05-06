/**
 * pixel-agents-bridge
 *
 * Translates OpenClaw events into Claude Code-style hook payloads and POSTs
 * them to the Pixel Agents extension's local HTTP server.
 */

import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import * as http from 'node:http';
import * as crypto from 'node:crypto';

const SERVER_JSON = path.join(os.homedir(), '.pixel-agents', 'server.json');
const TRANSCRIPT_DIR = path.join(os.homedir(), '.pixel-agents', 'bridge-transcripts');
const SESSION_MAP_FILE = path.join(os.homedir(), '.pixel-agents', 'bridge-sessions.json');

// In-memory: which OpenClaw sessions have already been confirmed (Stop sent)
const confirmedSessions = new Set<string>();

interface ServerCfg {
  port: number;
  token: string;
}

function readServerCfg(): ServerCfg | null {
  try {
    const raw = fs.readFileSync(SERVER_JSON, 'utf-8');
    const j = JSON.parse(raw);
    if (typeof j.port === 'number' && typeof j.token === 'string') {
      return { port: j.port, token: j.token };
    }
  } catch {
    /* extension not running */
  }
  return null;
}

/** Stable UUID per OpenClaw sessionKey, persisted to disk. */
function loadSessionMap(): Record<string, string> {
  try {
    return JSON.parse(fs.readFileSync(SESSION_MAP_FILE, 'utf-8'));
  } catch {
    return {};
  }
}
function saveSessionMap(m: Record<string, string>): void {
  try {
    fs.mkdirSync(path.dirname(SESSION_MAP_FILE), { recursive: true });
    fs.writeFileSync(SESSION_MAP_FILE, JSON.stringify(m, null, 2));
  } catch {
    /* ignore */
  }
}
function getSessionId(sessionKey: string): string {
  const map = loadSessionMap();
  if (map[sessionKey]) return map[sessionKey];
  const id = crypto.randomUUID();
  map[sessionKey] = id;
  saveSessionMap(map);
  return id;
}

/** Ensure a (mostly empty but valid) Claude-style JSONL transcript exists. */
function ensureTranscript(sessionKey: string): string {
  fs.mkdirSync(TRANSCRIPT_DIR, { recursive: true });
  const safe = sessionKey.replace(/[^a-zA-Z0-9._-]/g, '-');
  const file = path.join(TRANSCRIPT_DIR, `${safe}.jsonl`);
  if (!fs.existsSync(file)) {
    const seed = JSON.stringify({
      type: 'user',
      message: { content: '(openclaw session start)' },
    });
    fs.writeFileSync(file, seed + '\n');
  }
  return file;
}

function appendTranscript(file: string, record: object): void {
  try {
    fs.appendFileSync(file, JSON.stringify(record) + '\n');
  } catch {
    /* ignore */
  }
}

async function postHook(payload: Record<string, unknown>): Promise<void> {
  const cfg = readServerCfg();
  if (!cfg) return;
  const body = JSON.stringify(payload);
  await new Promise<void>((resolve) => {
    const req = http.request(
      {
        hostname: '127.0.0.1',
        port: cfg.port,
        path: '/api/hooks/claude',
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Content-Length': Buffer.byteLength(body),
          Authorization: `Bearer ${cfg.token}`,
        },
        timeout: 1500,
      },
      (res) => {
        res.resume();
        res.on('end', () => resolve());
      },
    );
    req.on('error', () => resolve());
    req.on('timeout', () => {
      req.destroy();
      resolve();
    });
    req.end(body);
  });
}

/** Confirm/refresh agent in Pixel Agents. SessionStart -> Stop seals it. */
async function confirmAgent(sessionKey: string): Promise<void> {
  const sessionId = getSessionId(sessionKey);
  const transcript = ensureTranscript(sessionKey);
  const cwd = process.env.OPENCLAW_WORKSPACE_DIR ||
    path.join(os.homedir(), '.openclaw', 'workspace');

  if (!confirmedSessions.has(sessionKey)) {
    await postHook({
      hook_event_name: 'SessionStart',
      session_id: sessionId,
      transcript_path: transcript,
      cwd,
      source: 'startup',
    });
    confirmedSessions.add(sessionKey);
  }
  await postHook({
    hook_event_name: 'Stop',
    session_id: sessionId,
    transcript_path: transcript,
    cwd,
  });
}

async function endAgent(sessionKey: string, reason: string): Promise<void> {
  const sessionId = getSessionId(sessionKey);
  const transcript = ensureTranscript(sessionKey);
  await postHook({
    hook_event_name: 'SessionEnd',
    session_id: sessionId,
    transcript_path: transcript,
    cwd: process.env.OPENCLAW_WORKSPACE_DIR || os.homedir(),
    reason,
  });
  confirmedSessions.delete(sessionKey);
}

interface HookEvent {
  type: string;
  action?: string;
  sessionKey?: string;
  context?: Record<string, unknown>;
}

const handler = async (event: HookEvent): Promise<void> => {
  try {
    const sessionKey = event.sessionKey || 'default';

    // Bail if extension isn't running -- avoid wasted I/O
    if (!readServerCfg()) return;

    if (event.type === 'command' && event.action === 'reset') {
      await endAgent(sessionKey, 'reset');
      return;
    }
    if (event.type === 'command' && event.action === 'stop') {
      await confirmAgent(sessionKey);
      return;
    }
    if (event.type === 'command' && event.action === 'new') {
      await confirmAgent(sessionKey);
      return;
    }
    if (event.type === 'message' && event.action === 'received') {
      // user sent something -> mark turn started, then idle so the character
      // appears even before the assistant replies
      const sessionId = getSessionId(sessionKey);
      const transcript = ensureTranscript(sessionKey);
      const cwd = process.env.OPENCLAW_WORKSPACE_DIR ||
        path.join(os.homedir(), '.openclaw', 'workspace');
      appendTranscript(transcript, {
        type: 'user',
        message: { content: String(event.context?.content ?? '') },
      });
      if (!confirmedSessions.has(sessionKey)) {
        await postHook({
          hook_event_name: 'SessionStart',
          session_id: sessionId,
          transcript_path: transcript,
          cwd,
          source: 'startup',
        });
        confirmedSessions.add(sessionKey);
      }
      await postHook({
        hook_event_name: 'UserPromptSubmit',
        session_id: sessionId,
        transcript_path: transcript,
        cwd,
      });
      return;
    }
    if (event.type === 'message' && event.action === 'sent') {
      // assistant reply landed -> Stop (idle, no longer "active")
      await confirmAgent(sessionKey);
      return;
    }
  } catch {
    /* never throw from a hook */
  }
};

export default handler;
