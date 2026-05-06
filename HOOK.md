---
name: pixel-agents-bridge
description: "Bridges OpenClaw events into the Pixel Agents VS Code extension so Brad shows up as an animated character."
metadata:
  {
    "openclaw":
      {
        "emoji": "🟣",
        "events":
          [
            "command:new",
            "command:reset",
            "command:stop",
            "message:received",
            "message:sent",
          ],
        "requires": { "bins": ["node"] },
      },
  }
---

# pixel-agents-bridge

Translates OpenClaw lifecycle/message events into Claude Code hook payloads
and forwards them to the Pixel Agents VS Code extension via its local HTTP
server (`~/.pixel-agents/server.json`).

- New session / received message → spawns/keeps Brad alive
- Assistant reply (message:sent) → marks the agent as idle (Stop)
- /reset, /stop → SessionEnd

Each OpenClaw `sessionKey` is mapped to a stable UUID-shaped session id so the
Pixel Agents extension can track activity per chat.
