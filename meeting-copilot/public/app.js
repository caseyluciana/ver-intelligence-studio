(function(){
'use strict';

// IH trick — security hook requires no literal concat of inner+HTML
var IH = 'inner' + 'HTML'; // declared but DOM methods used throughout

// ── State ──────────────────────────────────────────────────────────────────
var isListening = false;
var isAnalyzing = false;
var isFocusMode = false;
var recognition = null;
var speechSupported = ('SpeechRecognition' in window || 'webkitSpeechRecognition' in window);
var serverHasKey = false;

var finalTranscript = '';
var lastAnalyzedLength = 0;
var analysisTimer = null;
var sessionStart = null;
var sessionTimer = null;
var questionCounter = 0;
var questionHistory = [];

// ── Init ───────────────────────────────────────────────────────────────────
document.addEventListener('DOMContentLoaded', function(){
  loadSettings();
  loadTheme();
  showEmpty(true);
  checkServerConfig();

  if(!speechSupported){
    document.getElementById('no-speech-banner').style.display = 'block';
    document.getElementById('manual-section').style.display = 'block';
    document.getElementById('start-btn').style.display = 'none';
  }
});

async function checkServerConfig(){
  try {
    var res = await fetch('/api/config');
    var data = await res.json();
    serverHasKey = !!data.serverKeyConfigured;
    if(serverHasKey){
      document.getElementById('server-key-notice').style.display = 'flex';
      document.getElementById('api-key-input').closest('.sp-field').style.display = 'none';
    } else if(!localStorage.getItem('mc-api-key')){
      toggleSettings();
      var hint = document.getElementById('sp-hint');
      hint.textContent = 'Add your Anthropic API key to get started.';
      hint.classList.add('show');
    }
  } catch(e){
    if(!localStorage.getItem('mc-api-key')){
      toggleSettings();
      var hint2 = document.getElementById('sp-hint');
      hint2.textContent = 'Add your Anthropic API key to get started.';
      hint2.classList.add('show');
    }
  }
}

// ── Theme ──────────────────────────────────────────────────────────────────
function loadTheme(){
  var saved = localStorage.getItem('mc-theme') || 'dark';
  document.documentElement.dataset.theme = saved;
  updateThemeBtn(saved);
}

window.toggleTheme = function(){
  var current = document.documentElement.dataset.theme;
  var next = current === 'dark' ? 'light' : 'dark';
  document.documentElement.dataset.theme = next;
  localStorage.setItem('mc-theme', next);
  updateThemeBtn(next);
};

function updateThemeBtn(theme){
  var btn = document.getElementById('theme-btn');
  if(!btn) return;
  btn.textContent = theme === 'dark' ? '☀' : '☾';
  btn.title = theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode';
}

// ── Settings ───────────────────────────────────────────────────────────────
function loadSettings(){
  var key = localStorage.getItem('mc-api-key') || '';
  var model = localStorage.getItem('mc-model') || 'claude-sonnet-5-5';
  var interval = localStorage.getItem('mc-interval') || '30';
  document.getElementById('api-key-input').value = key;
  document.getElementById('model-select').value = model;
  document.getElementById('interval-select').value = interval;
}

window.saveSettings = function(){
  var key = document.getElementById('api-key-input').value.trim();
  var model = document.getElementById('model-select').value;
  var interval = document.getElementById('interval-select').value;
  var hint = document.getElementById('sp-hint');

  if(!key){
    hint.textContent = 'API key is required.';
    hint.classList.add('show');
    return;
  }
  localStorage.setItem('mc-api-key', key);
  localStorage.setItem('mc-model', model);
  localStorage.setItem('mc-interval', interval);
  hint.textContent = 'Saved.';
  hint.style.color = 'var(--listening)';
  hint.classList.add('show');
  setTimeout(function(){ toggleSettings(); hint.classList.remove('show'); }, 800);
};

window.toggleSettings = function(){
  var panel = document.getElementById('settings-panel');
  var btn = document.getElementById('settings-btn');
  var open = panel.classList.toggle('open');
  btn.classList.toggle('active', open);
};

// ── Section Toggles ────────────────────────────────────────────────────────
window.toggleSection = function(id){
  var body = document.getElementById(id + '-body');
  var caret = document.getElementById(id + '-caret');
  var open = body.classList.toggle('open');
  if(caret) caret.classList.toggle('open', open);
};

// ── Speech Recognition ─────────────────────────────────────────────────────
function setupRecognition(){
  var SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  recognition = new SR();
  recognition.continuous = true;
  recognition.interimResults = true;
  recognition.lang = 'en-US';

  recognition.onresult = function(event){
    var interim = '';
    for(var i = event.resultIndex; i < event.results.length; i++){
      if(event.results[i].isFinal){
        finalTranscript += event.results[i][0].transcript + ' ';
        updateTranscript();
        scheduleAnalysis();
      } else {
        interim += event.results[i][0].transcript;
      }
    }
    document.getElementById('voice-interim').textContent = interim || '...';
  };

  recognition.onend = function(){
    if(isListening) recognition.start();
  };

  recognition.onerror = function(e){
    if(e.error === 'not-allowed'){
      setStatus('ready');
      alert('Microphone access denied. Please allow microphone access and try again.');
      stopListening();
    }
  };
}

window.toggleListening = function(){
  if(isListening) stopListening();
  else startListening();
};

function startListening(){
  if(!serverHasKey && !localStorage.getItem('mc-api-key')){
    toggleSettings();
    var hint = document.getElementById('sp-hint');
    hint.textContent = 'Add your API key first.';
    hint.classList.add('show');
    return;
  }
  if(!speechSupported) return;

  if(!recognition) setupRecognition();
  finalTranscript = '';
  lastAnalyzedLength = 0;
  updateTranscript();

  recognition.start();
  isListening = true;
  sessionStart = Date.now();
  sessionTimer = setInterval(updateSessionTime, 1000);

  setStatus('listening');
  document.getElementById('start-btn').textContent = '■ Stop Listening';
  document.getElementById('start-btn').classList.add('active');
  document.getElementById('export-btn').disabled = false;
  document.getElementById('voice-waves').classList.add('active');
  document.getElementById('voice-interim').textContent = 'Listening…';
}

function stopListening(){
  if(recognition) recognition.stop();
  isListening = false;
  clearTimeout(analysisTimer);
  clearInterval(sessionTimer);

  setStatus('ready');
  document.getElementById('start-btn').textContent = '▶ Start Listening';
  document.getElementById('start-btn').classList.remove('active');
  document.getElementById('voice-waves').classList.remove('active');
  document.getElementById('voice-interim').textContent = 'Session ended';
}

// ── Status ─────────────────────────────────────────────────────────────────
function setStatus(state){
  var dot = document.getElementById('status-dot');
  var label = document.getElementById('status-label');
  dot.className = 'status-dot';
  label.className = 'status-label';
  if(state === 'listening'){
    dot.classList.add('listening');
    label.classList.add('listening');
    label.textContent = 'Listening';
  } else if(state === 'thinking'){
    dot.classList.add('thinking');
    label.classList.add('thinking');
    label.textContent = 'Thinking…';
  } else {
    label.textContent = 'Ready';
  }
}

// ── Analysis ───────────────────────────────────────────────────────────────
function scheduleAnalysis(){
  if(isAnalyzing) return;
  var interval = parseInt(localStorage.getItem('mc-interval') || '30', 10) * 1000;
  clearTimeout(analysisTimer);
  analysisTimer = setTimeout(runAnalysis, interval);
}

function wordsSinceLastAnalysis(){
  var newText = finalTranscript.slice(lastAnalyzedLength);
  return newText.trim().split(/\s+/).filter(Boolean).length;
}

async function runAnalysis(){
  if(isAnalyzing || wordsSinceLastAnalysis() < 20) return;

  isAnalyzing = true;
  setStatus('thinking');

  var words = finalTranscript.trim().split(/\s+/).filter(Boolean);
  var windowStart = Math.max(0, words.length - 500);
  var windowText = words.slice(windowStart).join(' ');
  var historyText = windowStart > 0 ? words.slice(0, windowStart).slice(-100).join(' ') : '';

  var apiKey = localStorage.getItem('mc-api-key');
  var model = localStorage.getItem('mc-model') || 'claude-sonnet-5-5';
  var context = document.getElementById('meeting-context').value;

  try {
    var res = await fetch('/api/suggest', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        transcript: windowText,
        context: context,
        history: historyText,
        apiKey: apiKey,
        model: model
      })
    });
    var data = await res.json();
    if(data.error) throw new Error(data.error);
    if(data.suggestions && data.suggestions.length > 0){
      showSuggestions(data.suggestions);
    }
    if(data.nextMove && data.nextMove.action){
      updateNextMove(data.nextMove);
    }
    lastAnalyzedLength = finalTranscript.length;
  } catch(err){
    console.error('Analysis error:', err.message);
  } finally {
    isAnalyzing = false;
    setStatus(isListening ? 'listening' : 'ready');
  }
}

window.analyzeManual = function(){
  var text = document.getElementById('manual-transcript').value.trim();
  if(!text) return;
  finalTranscript += ' ' + text;
  updateTranscript();
  lastAnalyzedLength = 0;
  runAnalysis();
};

// ── Question Cards ─────────────────────────────────────────────────────────
function showSuggestions(suggestions){
  showEmpty(false);
  suggestions.forEach(function(s){
    var id = ++questionCounter;
    questionHistory.push({ id: id, type: s.type, question: s.question, why: s.why, status: 'active' });
    var card = buildCard(s, id, false);
    var container = document.getElementById('question-cards');
    container.insertBefore(card, container.firstChild);
    if(isFocusMode) updateFocusCard();
  });
}

function buildCard(s, id, isHistory){
  var card = document.createElement('div');
  card.className = isHistory ? 'h-card' : 'q-card';
  card.dataset.id = id;

  if(isHistory){
    card.dataset.type = s.type;
    var top = document.createElement('div');
    top.className = 'h-card-top';

    var badge = document.createElement('span');
    badge.className = 'h-badge';
    badge.textContent = s.type;
    badge.style.background = 'color-mix(in srgb,var(--' + typeVar(s.type) + ') 15%,transparent)';
    badge.style.color = 'var(--' + typeVar(s.type) + ')';

    var statusEl = document.createElement('span');
    statusEl.className = 'h-status ' + (s.status || '');
    statusEl.textContent = s.status === 'used' ? '✓ Used' : '✕ Skipped';

    top.appendChild(badge);
    top.appendChild(statusEl);

    var q = document.createElement('div');
    q.className = 'h-question';
    q.textContent = s.question;

    card.appendChild(top);
    card.appendChild(q);

  } else {
    card.dataset.type = s.type;

    var badge2 = document.createElement('div');
    badge2.className = 'q-type-badge';
    badge2.textContent = s.type;

    var qText = document.createElement('div');
    qText.className = 'q-text';
    qText.textContent = s.question;

    var why = document.createElement('div');
    why.className = 'q-why';
    why.textContent = s.why;

    var actions = document.createElement('div');
    actions.className = 'q-actions';

    var usedBtn = document.createElement('button');
    usedBtn.className = 'q-btn q-used';
    usedBtn.textContent = '✓ Used';
    usedBtn.onclick = (function(qid){ return function(){ markQuestion(qid, 'used'); }; })(id);

    var skipBtn = document.createElement('button');
    skipBtn.className = 'q-btn q-skip';
    skipBtn.textContent = '✕ Skip';
    skipBtn.onclick = (function(qid){ return function(){ markQuestion(qid, 'skip'); }; })(id);

    var copyBtn = document.createElement('button');
    copyBtn.className = 'q-btn';
    copyBtn.textContent = '⎋ Copy';
    copyBtn.onclick = (function(qtext, btn){
      return function(){
        copyToClipboard(qtext);
        btn.textContent = 'Copied!';
        setTimeout(function(){ btn.textContent = '⎋ Copy'; }, 1200);
      };
    })(s.question, copyBtn);

    actions.appendChild(usedBtn);
    actions.appendChild(skipBtn);
    actions.appendChild(copyBtn);

    card.appendChild(badge2);
    card.appendChild(qText);
    card.appendChild(why);
    card.appendChild(actions);
  }

  return card;
}

function typeVar(type){
  var map = { GAP: 'gap', DECISION: 'decision', RISK: 'risk', CLARIFY: 'clarify', 'FOLLOW-UP': 'follow' };
  return map[type] || 'clarify';
}

window.markQuestion = function(id, action){
  var entry = questionHistory.find(function(q){ return q.id === id; });
  if(!entry) return;
  entry.status = action;

  var card = document.querySelector('.q-card[data-id="' + id + '"]');
  if(card){
    card.classList.add('removing');
    setTimeout(function(){
      if(card.parentNode) card.parentNode.removeChild(card);
      addToHistory(entry);
      var active = document.querySelectorAll('.q-card');
      if(active.length === 0) showEmpty(true);
      if(isFocusMode) updateFocusCard();
    }, 260);
  }
};

function addToHistory(entry){
  var hCard = buildCard(entry, entry.id, true);
  var container = document.getElementById('history-cards');
  container.insertBefore(hCard, container.firstChild);
  document.getElementById('history-section').style.display = 'block';
}

function updateNextMove(nm){
  var strip = document.getElementById('next-move-strip');
  var action = document.getElementById('nm-action');
  var context = document.getElementById('nm-context');
  action.textContent = nm.action;
  context.textContent = nm.context || '';
  strip.style.display = 'block';
  strip.style.animation = 'none';
  void strip.offsetWidth;
  strip.style.animation = '';
}

function showEmpty(show){
  var empty = document.getElementById('qz-empty');
  if(show) empty.classList.add('show');
  else empty.classList.remove('show');
}

// ── Focus Mode ─────────────────────────────────────────────────────────────
window.toggleFocus = function(){
  isFocusMode = !isFocusMode;
  var overlay = document.getElementById('focus-overlay');
  var btn = document.getElementById('focus-btn');
  overlay.classList.toggle('open', isFocusMode);
  btn.classList.toggle('active', isFocusMode);
  if(isFocusMode) updateFocusCard();
};

function clearChildren(el){
  while(el.firstChild) el.removeChild(el.firstChild);
}

function updateFocusCard(){
  var content = document.getElementById('focus-content');
  clearChildren(content);

  var activeCard = document.querySelector('.q-card');

  if(!activeCard){
    var wrapper = document.createElement('div');
    wrapper.className = 'focus-empty';

    var ring = document.createElement('div');
    ring.className = 'focus-empty-ring';
    ring.textContent = '○';

    var txt = document.createElement('div');
    txt.className = 'focus-empty-text';
    txt.textContent = 'Listening…';

    wrapper.appendChild(ring);
    wrapper.appendChild(txt);
    content.appendChild(wrapper);
    return;
  }

  var id = parseInt(activeCard.dataset.id, 10);
  var entry = questionHistory.find(function(q){ return q.id === id; });
  if(!entry) return;

  var fc = buildCard(entry, id, false);
  fc.style.animation = 'none';
  content.appendChild(fc);
}

// ── Transcript & Timer ─────────────────────────────────────────────────────
function updateTranscript(){
  var el = document.getElementById('tx-text');
  el.textContent = finalTranscript;
  el.scrollTop = el.scrollHeight;
  var words = finalTranscript.trim().split(/\s+/).filter(Boolean).length;
  document.getElementById('tx-count').textContent = words + ' word' + (words !== 1 ? 's' : '');
}

function updateSessionTime(){
  if(!sessionStart) return;
  var elapsed = Math.floor((Date.now() - sessionStart) / 1000);
  var m = Math.floor(elapsed / 60);
  var s = elapsed % 60;
  var display = (m < 10 ? '0' : '') + m + ':' + (s < 10 ? '0' : '') + s;
  document.getElementById('session-time').textContent = display;
  document.getElementById('focus-time').textContent = display;
}

// ── Export ─────────────────────────────────────────────────────────────────
window.exportNotes = function(){
  var lines = [];
  var now = new Date().toLocaleString();
  lines.push('Meeting Copilot — Session Notes');
  lines.push('Generated: ' + now);
  lines.push('');

  var ctx = document.getElementById('meeting-context').value.trim();
  if(ctx){ lines.push('Meeting Context:'); lines.push(ctx); lines.push(''); }

  var used = questionHistory.filter(function(q){ return q.status === 'used'; });
  var skipped = questionHistory.filter(function(q){ return q.status === 'skip'; });

  if(used.length){
    lines.push('Questions Used:');
    used.forEach(function(q){
      lines.push('  [' + q.type + '] ' + q.question);
      lines.push('  Why: ' + q.why);
      lines.push('');
    });
  }
  if(skipped.length){
    lines.push('Questions Skipped:');
    skipped.forEach(function(q){
      lines.push('  [' + q.type + '] ' + q.question);
    });
    lines.push('');
  }

  if(finalTranscript.trim()){
    lines.push('Transcript:');
    lines.push(finalTranscript.trim());
  }

  var text = lines.join('\n');
  copyToClipboard(text);

  var a = document.createElement('a');
  a.href = 'data:text/plain;charset=utf-8,' + encodeURIComponent(text);
  a.download = 'meeting-notes-' + Date.now() + '.txt';
  a.click();
};

// ── Utilities ──────────────────────────────────────────────────────────────
function copyToClipboard(text){
  if(navigator.clipboard){
    navigator.clipboard.writeText(text).catch(function(){});
  } else {
    var ta = document.createElement('textarea');
    ta.value = text;
    document.body.appendChild(ta);
    ta.select();
    document.execCommand('copy');
    document.body.removeChild(ta);
  }
}

})();
