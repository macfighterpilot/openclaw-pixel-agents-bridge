# openclaw-pixel-agents-bridge

A small [OpenClaw](https://openclaw.ai) hook that makes your OpenClaw agents
appear as animated characters inside the
[Pixel Agents](https://marketplace.visualstudio.com/items?itemName=pablodelucca.pixel-agents)
VS Code extension — the same way Claude Code does.

![demo](docs/demo.png)

## How it works

Pixel Agents listens for hook events from Claude Code (`SessionStart`,
`UserPromptSubmit`, `Stop`, `SessionEnd`, …) on a local HTTP server
(`~/.pixel-agents/server.json`).

This hook subscribes to the equivalent OpenClaw events
(`command:new`, `command:reset`, `command:stop`, `message:received`,
`message:sent`) and forwards them as Claude-shaped payloads to that local
server, so each OpenClaw `sessionKey` shows up as its own pixel character.

- Stable per-session UUID → persisted to `~/.pixel-agents/bridge-sessions.json`
- Synthetic transcript at `~/.pixel-agents/bridge-transcripts/<key>.jsonl`
  (only what the extension needs to be happy — no real chat content is
  written there)
- Fails silently if the Pixel Agents server is not running

## Install

```bash
mkdir -p ~/.openclaw/hooks
git clone https://github.com/macfighterpilot/openclaw-pixel-agents-bridge.git \
  ~/.openclaw/hooks/pixel-agents-bridge
openclaw hooks enable pixel-agents-bridge
openclaw gateway restart
```

Then in VS Code, open the **Pixel Agents** panel (Command Palette →
`Pixel Agents: Show Panel`) and enable **Watch all sessions** in its
Settings tab. Send a message in OpenClaw — your agent appears.

## Files

| Path                 | Purpose                                       |
| -------------------- | --------------------------------------------- |
| `HOOK.md`            | Hook metadata consumed by `openclaw hooks`    |
| `handler.ts`         | Event handler — translates events → HTTP POST |

## License

MIT
