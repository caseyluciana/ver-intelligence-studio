---
name: project-meeting-copilot
description: Meeting Copilot — voice-first live meeting intelligence tool; fully working as of Dec 8 2026
metadata:
  node_type: memory
  type: project
  originSessionId: aeb5301a-83a8-4fb0-a536-00e54c88e81e
  modified: 2026-12-10T07:36:31.183Z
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

---

## v4 Roadmap — Shower Thoughts Dec 9 2026 (Casey's ideas, save for next session)

**Mode 3 — Full Audio Capture:**
Add BlackHole (Mac) / VoiceMeeter (Windows) as a third input mode tab. Virtual audio device routes ALL call audio (all participants) through a fake mic → Web Speech API captures everyone. One-time install, then it just works. Third tab: "🔊 Full Audio" alongside CC Paste and Live Voice.

**Speech Prep / Solo Voice Mode:**
Completely different use case — solo practice before a fireside chat, roundtable, or keynote. User records themselves talking through their remarks. System prompt flips: instead of surfacing questions TO ask, it surfaces questions the AUDIENCE is likely to ask. Gap analysis on the speaker's own talking points. Prep intelligence, not meeting intelligence. Marc use case specifically called out.

**Meeting Wrapped — Cinematic End-of-Session Summary:**
Like Spotify Wrapped but for a meeting. End of session → animated full-screen cinematic card sequence:
- Topics covered (count)
- Decisions surfaced
- Top question of the session
- NEXT MOVE prominent
- Key stats (words captured, duration, questions used vs. skipped)
Animated HTML, downloadable, shareable. Same visual language as the cinematic generator. This is the moment the tool becomes legendary — something Marc screenshots and puts in Slack.

**Build order for next session:** Mode 3 (quick, additive) → Speech Prep (new system prompt logic) → Meeting Wrapped (the star, build last)

---

## Dec 10 2026 — What we shipped this session

- **RISFest prompt improvements woven in** (never copy-pasted): addressee opener, Matters quality gate, Timely anti-rule, Decision moment triggers, sensitive topic guard — all merged into `server.js` SYSTEM_PROMPT
- **Live Voice / Speech Prep bug fixed**: root cause was `stopListening()` clearing the analysis timer before it fired; fix = trigger immediate `runAnalysis()` on stop if 20+ unseen words exist
- **Editorial executive export**: `window.exportNotes` rewritten as async; calls `/api/summarize` endpoint; 920px wide, 4-stat grid, AI-generated summary replaces raw transcript wall
- **Wrapped upgraded — both modes**: dynamic type breakdown chips, dominant type slide, decision momentum, readiness % score for Speech Prep, variable closing line, "strengthen this" slide
- **Context-aware tab architecture** (the final boss this session):
  - Meeting mode: 📋 Paste Transcript + 🔊 Full Audio
  - Speech Prep mode: 📋 Paste Transcript + 🎙 Practice Session (Live Voice relabeled)
  - `applyPrepSkin()` hides the irrelevant tab and bounces user to Paste if they were on the wrong one
  - Committed and pushed to origin Dec 10 2026

## Still pending
- VoiceMeeter Full Audio setup (deferred — Casey was mush-brained lol)
- Chrome extension IT permission request (Casey will submit; blocked by corporate policy)
