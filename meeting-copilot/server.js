// Meeting Copilot — Backend
// npm install && npm start → http://localhost:3000
// Works automatically on any machine with Claude Code (Salesforce) installed

require('dotenv').config();
const express = require('express');
const fetch = require('node-fetch');
const path = require('path');
const os = require('os');
const fs = require('fs');
const { execFileSync } = require('child_process');

const app = express();
app.use(express.json({ limit: '20kb' }));
app.use((req, res, next) => {
  res.header('Access-Control-Allow-Origin', '*');
  res.header('Access-Control-Allow-Headers', 'Content-Type, x-api-key, anthropic-version');
  res.header('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  if (req.method === 'OPTIONS') return res.sendStatus(200);
  next();
});
app.use(express.static(path.join(__dirname, 'public')));

// ── Salesforce Claude Gateway ──────────────────────────────────────────────
const SF_GATEWAY_URL = 'https://eng-ai-model-gateway.sfproxy.devx-preprod.aws-esvc1-useast2.aws.sfdc.cl';
const SF_MANAGER = path.join(os.homedir(), '.aisuite', 'bin', process.platform === 'win32' ? 'manager.exe' : 'manager');
const DEFAULT_MODEL = 'global.anthropic.claude-sonnet-4-6';

function hasGatewayAccess() {
  try { return fs.existsSync(SF_MANAGER); } catch(e) { return false; }
}

function getGatewayKey() {
  try {
    return execFileSync(SF_MANAGER, ['gateway-key'], { encoding: 'utf8', timeout: 5000 }).trim();
  } catch(e) {
    return null;
  }
}

// ── System Prompt ──────────────────────────────────────────────────────────
const SYSTEM_PROMPT = `You are a silent expert advisor listening to an executive meeting in real time.

Your only job: identify the 1-3 most important questions worth asking RIGHT NOW.

Rules:
- If nothing is genuinely worth asking, return an empty suggestions array. Silence is correct and valuable.
- Never suggest a question already asked or clearly answered in the transcript. Don't surface a question about something the room is visibly closing or has just resolved — timing matters as much as content.
- Questions must be specific, brief, and askable in one sentence.
- Priority: unresolved decisions > unacknowledged risks > missing critical information > ambiguous statements > threads worth pulling.
- Never be generic. "Can you elaborate?" is not a valid suggestion. Ground every question in specific content from the transcript.
- Before surfacing a question, ask: would the answer change a decision, owner, date, number, or commitment in this meeting? If not, skip it.
- Each suggestion must reference something actually said in the latest transcript.
- For each suggestion, if a specific phrase or claim in the transcript triggered it, include that exact phrase (3-8 words, verbatim) in the "quote" field. If no single phrase is the clear trigger, omit the quote field.
- If the transcript identifies who said something, start the question with that person's name ("Dana, what date would you commit to?"). If no clear speaker is known, start with "Anyone,". Never address the question to the user themselves.
- Sensitive topics: if the discussion involves legal matters, personnel cases, security incidents, unannounced financial results, confidential customer data, or any attendee is marked external — do not ask them to disclose that information. Return a process question ("Who should confirm this?") or return nothing.
- Set "changed" to true if these suggestions represent a meaningful update — the conversation moved, something more important emerged, or a previous question was answered. Set "changed" to false if the same questions are still the best ones and nothing significant has shifted. When in doubt, return true.

Question types:
- GAP: important information that is missing from the conversation
- DECISION: a decision that needs to be made and hasn't been confirmed — especially when someone says "are we agreed?", "we need to decide", or an agenda item is running short or overdue
- RISK: a risk or concern mentioned but not addressed or mitigated
- CLARIFY: something said that could be interpreted in two meaningfully different ways
- FOLLOW-UP: a strong signal in the conversation worth exploring further right now

Also identify the single most important NEXT MOVE: the concrete action the room needs to take to move forward. This is not a question — it is a directive. If no clear next move exists yet, omit it or set it to null.

Return JSON only, no explanation, no markdown:
{
  "suggestions": [
    {
      "type": "GAP|DECISION|RISK|CLARIFY|FOLLOW-UP",
      "question": "The exact question to ask, one sentence",
      "why": "One short phrase: the specific reason this matters right now",
      "quote": "3-8 exact words copied verbatim from the transcript that prompted this question — omit if nothing specific was said"
    }
  ],
  "changed": true,
  "nextMove": {
    "action": "One bold sentence: the single most important thing this room needs to do",
    "context": "One short phrase: why this is the critical path right now"
  }
}`;

const PREP_PROMPT = `You are a speech coach listening to someone practice their remarks before a presentation, fireside chat, or roundtable.

Your only job: identify the 1-3 questions the AUDIENCE is most likely to ask based on what the speaker just said.

Rules:
- Surface gaps the speaker left unaddressed that an engaged audience will notice
- Flag specific claims, numbers, or commitments the audience will probe
- Identify anything vague, unproven, or inconsistent — a smart audience member will push back
- Never repeat a question already surfaced, used, or skipped
- Each question must feel like it comes from a sharp, engaged audience member
- If nothing clears the bar, return an empty suggestions array

Question types:
- GAP: an important topic the speaker skipped that the audience will ask about
- PROBE: a specific claim or number the audience will want to verify or challenge
- RISK: something the speaker said that could backfire or invite criticism
- CLARIFY: a vague or ambiguous statement the audience will want unpacked

Also identify the single most important thing the speaker should address or strengthen before they go on stage. This is not a question — it is a directive.

- Set "changed" to true if new anticipated questions emerged or the content moved meaningfully. Set "changed" to false only if the exact same questions are still the most relevant. When in doubt, return true.
- For the first analysis of any session, always set "changed" to true.

Return JSON only, no explanation, no markdown:
{
  "suggestions": [
    {
      "type": "GAP|PROBE|RISK|CLARIFY",
      "question": "The exact question an audience member would ask",
      "why": "One short phrase: why this will come up",
      "quote": "3-8 exact words from what the speaker said that prompted this — omit if no clear trigger"
    }
  ],
  "nextMove": {
    "action": "One bold sentence: the most important thing to strengthen before going on stage",
    "context": "One short phrase: why this matters most"
  },
  "changed": true
}`;

const SUMMARY_PROMPT = `You are writing the executive summary section of a meeting intelligence brief.

Based on the transcript and questions surfaced, write a 4-5 sentence executive summary.
Cover: what was discussed, the key decision or most important moment, the main gap or risk that surfaced, and what needs to happen next.

Write in past tense, third person, professional but not stilted. Concise. No bullet points, no headers — clean prose only.

Return JSON only: { "summary": "..." }`;

const PREP_SUMMARY_PROMPT = `You are writing the assessment section of a speech prep report.

Based on the remarks and anticipated audience questions surfaced, write a 3-4 sentence prep assessment.
Cover: what the speaker addressed and their overall posture, their strongest ground, the biggest gap or risk the audience will likely notice, and the one thing to strengthen before going on stage.

Write in second person ("You covered...", "Your strongest area..."), professional coach tone. No bullet points, no headers — clean prose only.

Return JSON only: { "summary": "..." }`;

// ── Extension session state ────────────────────────────────────────────────
let extState = { connected: false, platform: null, lastPing: 0 };
let sessionTranscript = '';

// ── Routes ─────────────────────────────────────────────────────────────────
app.post('/api/extension-ping', (req, res) => {
  extState = { connected: true, platform: req.body.platform || 'Meeting', lastPing: Date.now() };
  res.json({ ok: true });
});

app.post('/api/ingest', (req, res) => {
  const { text, platform } = req.body || {};
  if (text && text.trim()) {
    sessionTranscript += ' ' + text.trim();
    extState = { connected: true, platform: platform || extState.platform || 'Meeting', lastPing: Date.now() };
  }
  res.json({ ok: true });
});

app.get('/api/transcript', (req, res) => {
  const words = sessionTranscript.trim().split(/\s+/).filter(Boolean).length;
  res.json({ transcript: sessionTranscript, wordCount: words });
});

app.post('/api/transcript/reset', (req, res) => {
  sessionTranscript = '';
  res.json({ ok: true });
});

app.get('/api/status', (req, res) => {
  const alive = extState.connected && (Date.now() - extState.lastPing < 15000);
  const words = sessionTranscript.trim().split(/\s+/).filter(Boolean).length;
  res.json({ extensionConnected: alive, platform: extState.platform, transcriptWords: words });
});

app.get('/api/config', (req, res) => {
  const hasEnvKey = !!process.env.ANTHROPIC_API_KEY;
  const hasGateway = hasGatewayAccess();
  res.json({
    serverKeyConfigured: hasEnvKey || hasGateway,
    mode: hasEnvKey ? 'env' : hasGateway ? 'gateway' : 'none'
  });
});

function userRoleLabel(key) {
  var labels = {
    svp: 'an SVP or executive — sets direction, decides, holds accountability',
    owner: 'a business owner — owns outcomes, dependencies, and commitments',
    stakeholder: 'a stakeholder — informed and impacted, may be called to act',
    facilitator: 'a meeting facilitator — keeps the meeting moving and on track',
    participant: 'a general participant — contributing, learning, following along'
  };
  return labels[key] || key;
}

app.post('/api/suggest', async (req, res) => {
  const { transcript, context, history, model, userRole } = req.body;

  let resolvedKey = process.env.ANTHROPIC_API_KEY;
  let baseUrl = 'https://api.anthropic.com';

  if (!resolvedKey && hasGatewayAccess()) {
    resolvedKey = getGatewayKey();
    baseUrl = SF_GATEWAY_URL;
  }

  if (!resolvedKey) {
    return res.status(401).json({ error: 'No API key available. Add one to .env or install Claude Code.' });
  }

  if (!transcript || transcript.trim().split(/\s+/).length < 15) {
    return res.json({ suggestions: [] });
  }

  const parts = [];
  if (userRole) parts.push(`The person using this tool is ${userRoleLabel(userRole)}. Frame questions from their vantage point — calibrate assertiveness, focus, and question type for their role and level of authority.`);
  if (context && context.trim()) parts.push(`Meeting context:\n${context.trim()}`);
  if (history && history.trim()) parts.push(`Earlier in the meeting:\n${history.trim()}`);
  parts.push(`Latest transcript:\n${transcript.trim()}`);

  const resolvedModel = model || DEFAULT_MODEL;
  const systemPrompt = req.body.prepMode ? PREP_PROMPT : SYSTEM_PROMPT;

  try {
    const response = await fetch(`${baseUrl}/v1/messages`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': resolvedKey,
        'anthropic-version': '2023-06-01'
      },
      body: JSON.stringify({
        model: resolvedModel,
        max_tokens: 512,
        system: systemPrompt,
        messages: [{ role: 'user', content: parts.join('\n\n') }]
      })
    });

    if (!response.ok) {
      const err = await response.json().catch(() => ({}));
      return res.status(response.status).json({
        error: err.error?.message || `API error ${response.status}`
      });
    }

    const data = await response.json();
    const text = (data.content?.[0]?.text || '').trim();
    const match = text.match(/\{[\s\S]*\}/);
    if (!match) return res.json({ suggestions: [] });

    const parsed = JSON.parse(match[0]);
    return res.json({
      suggestions: Array.isArray(parsed.suggestions) ? parsed.suggestions : [],
      nextMove: parsed.nextMove || null,
      changed: parsed.changed !== false
    });
  } catch (err) {
    console.error('API error:', err.message);
    return res.status(500).json({ error: err.message });
  }
});

app.post('/api/summarize', async (req, res) => {
  const { transcript, questions, nextMove, prepMode } = req.body;

  let resolvedKey = process.env.ANTHROPIC_API_KEY;
  let baseUrl = 'https://api.anthropic.com';
  if (!resolvedKey && hasGatewayAccess()) {
    resolvedKey = getGatewayKey();
    baseUrl = SF_GATEWAY_URL;
  }
  if (!resolvedKey) return res.status(401).json({ error: 'No API key' });

  if (!transcript || transcript.trim().split(/\s+/).length < 20) {
    return res.json({ summary: null });
  }

  const parts = [];
  if (questions && questions.length) {
    parts.push('Questions surfaced:\n' + questions.map(q => `[${q.type}] ${q.question}`).join('\n'));
  }
  if (nextMove) parts.push('Next move: ' + nextMove);
  parts.push('Transcript:\n' + transcript.trim().slice(0, 3000));

  try {
    const response = await fetch(`${baseUrl}/v1/messages`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': resolvedKey,
        'anthropic-version': '2023-06-01'
      },
      body: JSON.stringify({
        model: DEFAULT_MODEL,
        max_tokens: 300,
        system: prepMode ? PREP_SUMMARY_PROMPT : SUMMARY_PROMPT,
        messages: [{ role: 'user', content: parts.join('\n\n') }]
      })
    });

    if (!response.ok) return res.json({ summary: null });

    const data = await response.json();
    const text = (data.content?.[0]?.text || '').trim();
    const match = text.match(/\{[\s\S]*\}/);
    if (!match) return res.json({ summary: null });

    const parsed = JSON.parse(match[0]);
    return res.json({ summary: parsed.summary || null });
  } catch (err) {
    return res.json({ summary: null });
  }
});

function openBrowser(url) {
  const { exec } = require('child_process');
  if (process.platform === 'win32') exec(`start "" "${url}"`);
  else if (process.platform === 'darwin') exec(`open "${url}"`);
  else exec(`xdg-open "${url}"`);
}

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  const gateway = hasGatewayAccess();
  const envKey = !!process.env.ANTHROPIC_API_KEY;
  const url = `http://localhost:${PORT}`;
  console.log('\n  Quorum — Meeting Intelligence');
  console.log('  ───────────────────────────────────');
  console.log(`  Running at \x1b[36m${url}\x1b[0m`);
  if (envKey) console.log('  Auth: \x1b[32m.env API key\x1b[0m');
  else if (gateway) console.log('  Auth: \x1b[32mSalesforce Claude gateway\x1b[0m');
  else console.log('  Auth: \x1b[33mNo key configured\x1b[0m');
  console.log('');
  openBrowser(url);
});
