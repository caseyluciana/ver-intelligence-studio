// Meeting Copilot — Backend
// npm install && npm start → http://localhost:3000
// Optional: add ANTHROPIC_API_KEY to a .env file to skip the in-app key prompt

require('dotenv').config();
const express = require('express');
const fetch = require('node-fetch');
const path = require('path');

const app = express();
app.use(express.json({ limit: '20kb' }));
app.use(express.static(path.join(__dirname, 'public')));

const SYSTEM_PROMPT = `You are a silent expert advisor listening to an executive meeting in real time.

Your only job: identify the 1-2 most important questions worth asking RIGHT NOW.

Rules:
- If nothing is genuinely worth asking, return an empty suggestions array. Silence is correct and valuable.
- Never suggest a question already asked or clearly answered in the transcript.
- Questions must be specific, brief, and askable in one sentence.
- Priority: unresolved decisions > unacknowledged risks > missing critical information > ambiguous statements > threads worth pulling.
- Never be generic. "Can you elaborate?" is not a valid suggestion. Ground every question in specific content from the transcript.
- Each suggestion must reference something actually said in the latest transcript.

Question types:
- GAP: important information that is missing from the conversation
- DECISION: a decision that needs to be made and hasn't been assigned or resolved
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
      "why": "One short phrase: the specific reason this matters right now"
    }
  ],
  "nextMove": {
    "action": "One bold sentence: the single most important thing this room needs to do",
    "context": "One short phrase: why this is the critical path right now"
  }
}`;

app.get('/api/config', (req, res) => {
  res.json({ serverKeyConfigured: !!process.env.ANTHROPIC_API_KEY });
});

app.post('/api/suggest', async (req, res) => {
  const { transcript, context, history, apiKey, model } = req.body;
  const resolvedKey = process.env.ANTHROPIC_API_KEY || apiKey;

  if (!resolvedKey || !resolvedKey.startsWith('sk-ant')) {
    return res.status(400).json({ error: 'Valid Anthropic API key required (starts with sk-ant-)' });
  }
  if (!transcript || transcript.trim().split(/\s+/).length < 15) {
    return res.json({ suggestions: [] });
  }

  const parts = [];
  if (context && context.trim()) parts.push(`Meeting context:\n${context.trim()}`);
  if (history && history.trim()) parts.push(`Earlier in the meeting:\n${history.trim()}`);
  parts.push(`Latest transcript:\n${transcript.trim()}`);

  try {
    const response = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': resolvedKey,
        'anthropic-version': '2023-06-01'
      },
      body: JSON.stringify({
        model: model || 'claude-sonnet-5-5',
        max_tokens: 512,
        system: SYSTEM_PROMPT,
        messages: [{ role: 'user', content: parts.join('\n\n') }]
      })
    });

    if (!response.ok) {
      const err = await response.json().catch(() => ({}));
      return res.status(response.status).json({
        error: err.error?.message || `Anthropic API error ${response.status}`
      });
    }

    const data = await response.json();
    const text = (data.content?.[0]?.text || '').trim();
    const match = text.match(/\{[\s\S]*\}/);
    if (!match) return res.json({ suggestions: [] });

    const parsed = JSON.parse(match[0]);
    return res.json({ suggestions: Array.isArray(parsed.suggestions) ? parsed.suggestions : [] });
  } catch (err) {
    console.error('API error:', err.message);
    return res.status(500).json({ error: err.message });
  }
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  console.log('\n  Meeting Copilot');
  console.log('  ───────────────────────────────────');
  console.log(`  Running at \x1b[36mhttp://localhost:${PORT}\x1b[0m`);
  console.log('  Add your Anthropic API key in app settings\n');
});
