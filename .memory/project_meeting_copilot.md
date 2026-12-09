---
name: project-meeting-copilot
description: Meeting Copilot — voice-first live meeting intelligence tool; fully working as of Dec 8 2026
metadata:
  node_type: memory
  type: project
  originSessionId: aeb5301a-83a8-4fb0-a536-00e54c88e81e
  modified: 2026-12-09T00:42:51.796Z
---

Meeting Copilot is a fully working voice-first meeting intelligence tool built Dec 8, 2026.

**Location:** `C:\Users\ccandelaria\Projects\CW Rate Benchmarks\meeting-copilot\`
**Zip:** `meeting-copilot-v1.zip` in the project root
**GitHub:** pushed to `github.com/caseyluciana/ver-intelligence-studio` on main

## Architecture
- Node.js Express backend (`server.js`) + static frontend (`public/`)
- Web Speech API for live voice capture (Chrome/Edge only)
- Calls Claude via Salesforce internal gateway — zero API key needed for SF employees
- Auth priority: `.env` ANTHROPIC_API_KEY → Salesforce gateway (`~/.aisuite/bin/manager.exe gateway-key`) → error

## Key Files
- `server.js` — Express backend, gateway auth, system prompt, `/api/suggest` + `/api/config`
- `public/index.html` — UI shell
- `public/styles.css` — VER design language (indigo dark + warm light mode)
- `public/app.js` — Web Speech API, analysis scheduling, DOM card rendering, focus mode, export
- `start.bat` — Windows one-click launcher
- `start.command` — Mac one-click launcher
- `.env.example` — template; real `.env` never committed

## Features
- Live voice capture → transcript accumulation
- Analysis fires 30s after last word (20-word minimum threshold)
- Question cards: GAP / DECISION / RISK / CLARIFY / FOLLOW-UP with color glow
- NEXT MOVE strip — synthesized action directive, fuchsia accent
- Focus Mode — full-screen overlay for secondary display
- Light/dark mode toggle (persisted to localStorage)
- Session export (.txt download)
- Enterprise UX: no API key field shown; "Connected" indicator when gateway active

## Salesforce Gateway Discovery
Casey's Claude Code uses `~/.aisuite/bin/manager.exe gateway-key` to generate short-lived auth tokens.
Gateway URL: `https://eng-ai-model-gateway.sfproxy.devx-preprod.aws-esvc1-useast2.aws.sfdc.cl`
Default model: `global.anthropic.claude-sonnet-4-6`
This is how the RISFest team also avoids the enterprise key problem.

**Why:** Salesforce enterprise accounts can't self-serve Anthropic API keys through console.anthropic.com. The gateway is the enterprise path.
**How to apply:** Any Salesforce tool calling Claude should use this gateway pattern. The `.env` fallback exists for non-SF personal deployments.

## Proof of Concept
Confirmed working Dec 8, 2026 — read test script aloud, got DECISION + GAP cards + NEXT MOVE strip on first successful run.
