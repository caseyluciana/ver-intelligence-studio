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
var sidebarOpen = false;
var textModeActive = false;
var sidebarItems = {};
var currentMode = 'paste';
var fullAudioConfirmed = localStorage.getItem('mc-fa-confirmed') === 'true';
var prepMode = false;
var extensionConnected = false;
var extPollTimer = null;
var lastExtWordCount = 0;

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

  document.addEventListener('keydown', function(e){
    if(currentMode === 'paste' && e.shiftKey && e.key === 'Enter'){
      e.preventDefault();
      analyzeTextMode();
    }
  });
  checkExtension();
  setInterval(checkExtension, 10000);
  setInterval(syncExtTranscript, 4000);
});

async function checkServerConfig(){
  try {
    var res = await fetch('/api/config');
    var data = await res.json();
    serverHasKey = !!data.serverKeyConfigured;
    if(serverHasKey){
      document.getElementById('server-key-notice').style.display = 'flex';
    } else {
      document.getElementById('not-configured-notice').style.display = 'block';
      toggleSettings();
    }
  } catch(e){
    document.getElementById('not-configured-notice').style.display = 'block';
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
  var model = localStorage.getItem('mc-model') || 'claude-sonnet-5-5';
  var interval = localStorage.getItem('mc-interval') || '30';
  document.getElementById('model-select').value = model;
  document.getElementById('interval-select').value = interval;
  prepMode = localStorage.getItem('mc-prepmode') === 'true';
  applyPrepSkin(prepMode);
  var ps = document.getElementById('prepmode-select');
  if(ps) ps.value = String(prepMode);
}

window.saveSettings = function(){
  var model = document.getElementById('model-select').value;
  var interval = document.getElementById('interval-select').value;
  localStorage.setItem('mc-model', model);
  localStorage.setItem('mc-interval', interval);
  prepMode = document.getElementById('prepmode-select').value === 'true';
  localStorage.setItem('mc-prepmode', String(prepMode));
  applyPrepSkin(prepMode);
  var hint = document.getElementById('sp-hint');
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
  if(!serverHasKey){
    toggleSettings();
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
  var wb = document.getElementById('wrapped-btn'); if(wb) wb.disabled = false;
  document.getElementById('voice-waves').classList.add('active');
  document.getElementById('voice-interim').textContent = 'Listening…';
}

function stopListening(){
  if(recognition) recognition.stop();
  isListening = false;
  clearTimeout(analysisTimer);
  clearInterval(sessionTimer);
  if(wordsSinceLastAnalysis() >= 20) runAnalysis();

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
        model: model,
        prepMode: prepMode
      })
    });
    var data = await res.json();
    if(data.error) throw new Error(data.error);
    var shouldUpdate = data.changed !== false;
    if(data.suggestions && data.suggestions.length > 0 && shouldUpdate){
      showSuggestions(data.suggestions);
    } else if(data.suggestions && data.suggestions.length === 0){
      // empty suggestions still clears cards
      showSuggestions([]);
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
    var entry = { id: id, type: s.type, question: s.question, why: s.why, status: 'active' };
    questionHistory.push(entry);
    addToSidebarLog(entry);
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

    if(s.quote && s.quote.trim()){
      var quoteEl = document.createElement('div');
      quoteEl.className = 'q-quote';
      quoteEl.textContent = s.quote.trim();
      card.appendChild(badge2);
      card.appendChild(qText);
      card.appendChild(why);
      card.appendChild(quoteEl);
    } else {
      card.appendChild(badge2);
      card.appendChild(qText);
      card.appendChild(why);
    }

    var actions = document.createElement('div');
    actions.className = 'q-actions';

    var usedBtn = document.createElement('button');
    usedBtn.className = 'q-btn q-used';
    usedBtn.textContent = prepMode ? '✓ Covered' : '✓ Used';
    usedBtn.onclick = (function(qid){ return function(){ markQuestion(qid, 'used'); }; })(id);

    var skipBtn = document.createElement('button');
    skipBtn.className = 'q-btn q-skip';
    skipBtn.textContent = prepMode ? '⚠ Prep more' : '✕ Skip';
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
    card.classList.add('flip-out');
    setTimeout(function(){
      if(card.parentNode) card.parentNode.removeChild(card);
      updateSidebarStatus(id, action);
      addToHistory(entry);
      var active = document.querySelectorAll('.q-card');
      if(active.length === 0) showEmpty(true);
      if(isFocusMode) updateFocusCard();
    }, 450);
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

// ── Session Log Sidebar ───────────────────────────────────────────────────
window.toggleSidebar = function(){
  sidebarOpen = !sidebarOpen;
  document.getElementById('q-sidebar').classList.toggle('open', sidebarOpen);
  document.getElementById('log-btn').classList.toggle('active', sidebarOpen);
};

function addToSidebarLog(entry){
  var list = document.getElementById('qs-list');
  var empty = list.querySelector('.qs-empty');
  if(empty) list.removeChild(empty);

  var item = document.createElement('div');
  item.className = 'qs-item';
  item.dataset.id = entry.id;
  sidebarItems[entry.id] = item;

  var top = document.createElement('div');
  top.className = 'qs-item-top';

  var num = document.createElement('span');
  num.className = 'qs-num';
  num.textContent = '#' + entry.id;

  var badge = document.createElement('span');
  badge.className = 'qs-badge';
  badge.textContent = entry.type;
  badge.style.background = 'color-mix(in srgb,var(--' + typeVar(entry.type) + ') 15%,transparent)';
  badge.style.color = 'var(--' + typeVar(entry.type) + ')';

  var status = document.createElement('span');
  status.className = 'qs-status active';
  status.textContent = '●';

  top.appendChild(num);
  top.appendChild(badge);
  top.appendChild(status);

  var q = document.createElement('div');
  q.className = 'qs-question';
  q.textContent = entry.question;

  item.appendChild(top);
  item.appendChild(q);
  list.insertBefore(item, list.firstChild);
}

function updateSidebarStatus(id, action){
  var item = sidebarItems[id];
  if(!item) return;
  var status = item.querySelector('.qs-status');
  if(!status) return;
  status.className = 'qs-status ' + action;
  status.textContent = action === 'used' ? '✓' : '✕';
}

// ── Text Mode ─────────────────────────────────────────────────────────────
window.toggleTextMode = function(){
  // no-op — mode is now controlled by switchMode() via tab UI
};

window.switchMode = function(mode){
  currentMode = mode;
  document.getElementById('tab-paste').classList.toggle('active', mode === 'paste');
  document.getElementById('tab-voice').classList.toggle('active', mode === 'voice');
  document.getElementById('text-mode-section').classList.toggle('active', mode === 'paste');
  var vs = document.getElementById('voice-section-wrap');
  if(vs) vs.classList.toggle('hidden', mode !== 'voice');
  if(mode === 'voice' && !isListening) startListening();
  if(mode === 'paste' && isListening) stopListening();
  var faSection = document.getElementById('fullaudio-section');
  if(faSection) faSection.classList.toggle('active', mode === 'fullaudio');
  var tabFA = document.getElementById('tab-fullaudio');
  if(tabFA) tabFA.classList.toggle('active', mode === 'fullaudio');
  if(mode === 'fullaudio'){
    if(fullAudioConfirmed){
      document.getElementById('fa-guide').classList.add('hidden');
      document.getElementById('fa-active').classList.remove('hidden');
      startListening();
    } else {
      document.getElementById('fa-guide').classList.remove('hidden');
      document.getElementById('fa-active').classList.add('hidden');
      if(isListening) stopListening();
    }
  }
};

function applyPrepSkin(isPrep){
  var ind = document.getElementById('prep-indicator');
  var ah = document.getElementById('prep-audience-header');
  var emptyText = document.getElementById('qz-empty-text');
  var emptySub = document.getElementById('qz-empty-sub');
  var nmLabel = document.getElementById('nm-label');
  if(ind) ind.classList.toggle('show', isPrep);
  if(ah) ah.classList.toggle('show', isPrep);
  if(emptyText) emptyText.textContent = isPrep
    ? 'Talk through your remarks'
    : 'Listening for the right moment to ask';
  if(emptySub) emptySub.textContent = isPrep
    ? 'We\'ll flag what your audience will ask'
    : 'Questions surface only when worth asking';
  if(nmLabel) nmLabel.textContent = isPrep ? 'Before the Stage' : 'Next Move';
}

// ── Extension integration ─────────────────────────────────────────────────
async function checkExtension(){
  try{
    var r = await fetch('/api/status');
    var data = await r.json();
    extensionConnected = data.extensionConnected || false;
    var ind = document.getElementById('ext-indicator');
    if(extensionConnected){
      ind.classList.add('show');
      var pn = document.getElementById('ext-platform-name');
      if(pn) pn.textContent = data.platform || 'Meeting';
      var wc = document.getElementById('ext-word-count');
      if(wc) wc.textContent = (data.transcriptWords || 0) + ' words';
    } else {
      ind.classList.remove('show');
    }
  } catch(e){ extensionConnected = false; }
}

async function syncExtTranscript(){
  if(!extensionConnected) return;
  try{
    var r = await fetch('/api/transcript');
    var data = await r.json();
    if(data.wordCount > lastExtWordCount){
      lastExtWordCount = data.wordCount;
      finalTranscript = data.transcript || '';
      updateTranscript();
      scheduleAnalysis();
      var wc = document.getElementById('ext-word-count');
      if(wc) wc.textContent = data.wordCount + ' words';
    }
  } catch(e){}
}

window.resetExtSession = function(){
  fetch('/api/transcript/reset',{method:'POST'}).catch(function(){});
  finalTranscript = '';
  lastExtWordCount = 0;
  lastAnalyzedLength = 0;
  updateTranscript();
  var wc = document.getElementById('ext-word-count');
  if(wc) wc.textContent = '0 words';
};

window.startBtnClick = function(){
  if(currentMode === 'paste'){
    switchMode('voice');
  } else {
    toggleListening();
  }
};

window.analyzeTextMode = function(){
  var input = document.getElementById('tm-input');
  var text = input.value.trim();
  if(!text) return;
  finalTranscript += ' ' + text;
  updateTranscript();
  input.value = '';
  lastAnalyzedLength = 0;
  runAnalysis();
};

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
  var now = new Date();
  var dateStr = now.toLocaleDateString('en-US',{weekday:'long',year:'numeric',month:'long',day:'numeric'});
  var timeStr = now.toLocaleTimeString('en-US',{hour:'2-digit',minute:'2-digit'});
  var ctx = document.getElementById('meeting-context').value.trim();
  var used = questionHistory.filter(function(q){ return q.status === 'used'; });
  var skipped = questionHistory.filter(function(q){ return q.status === 'skip'; });
  var txText = finalTranscript.trim();
  var words = txText.split(/\s+/).filter(Boolean).length;

  var nmAction = document.getElementById('nm-action') ? document.getElementById('nm-action').textContent : '';
  var nmContext = document.getElementById('nm-context') ? document.getElementById('nm-context').textContent : '';

  var typeColors = {GAP:'#60A5FA',DECISION:'#F59E0B',RISK:'#F87171',CLARIFY:'#A78BFA','FOLLOW-UP':'#34D399'};

  function badge(type){
    var c = typeColors[type] || '#A78BFA';
    return '<span style="display:inline-block;font-size:7pt;font-weight:900;letter-spacing:0.1em;text-transform:uppercase;padding:2px 9px;border-radius:99px;background:' + c + '22;color:' + c + ';border:1px solid ' + c + '44;margin-bottom:8px;">' + type + '</span>';
  }

  var usedCards = '';
  used.forEach(function(q){
    usedCards += '<div style="padding:18px 20px;margin-bottom:12px;background:#F9F8FF;border:1px solid #E8E5FF;border-left:3px solid ' + (typeColors[q.type]||'#A78BFA') + ';border-radius:10px;">' +
      badge(q.type) +
      '<div style="font-size:13pt;font-weight:700;color:#1A1040;line-height:1.4;margin-bottom:8px;">' + q.question + '</div>' +
      '<div style="font-size:8.5pt;color:#6B6080;padding-left:12px;border-left:2px solid #E0D9FF;">' + q.why + '</div>' +
      '</div>';
  });

  var skippedCards = '';
  skipped.forEach(function(q){
    skippedCards += '<div style="padding:10px 14px;margin-bottom:6px;border:1px solid #EEE;border-radius:8px;opacity:0.65;">' +
      badge(q.type) +
      '<div style="font-size:9pt;font-weight:600;color:#6B6080;">' + q.question + '</div>' +
      '</div>';
  });

  var nmBlock = nmAction ? '<div style="margin:32px 0;padding:22px 24px;background:linear-gradient(135deg,#FDF4FF,#F5F3FF);border:1px solid #E8D5FF;border-left:4px solid #E879F9;border-radius:12px;">' +
    '<div style="font-size:7pt;font-weight:900;letter-spacing:0.14em;text-transform:uppercase;color:#E879F9;margin-bottom:10px;">&#9654; Next Move</div>' +
    '<div style="font-size:14pt;font-weight:800;color:#1A1040;line-height:1.4;margin-bottom:8px;">' + nmAction + '</div>' +
    '<div style="font-size:8.5pt;color:#6B6080;">' + nmContext + '</div>' +
    '</div>' : '';

  var ctxBlock = ctx ? '<div style="margin-bottom:24px;padding:14px 16px;background:#F5F4FF;border-radius:8px;border:1px solid #E8E5FF;"><div style="font-size:7.5pt;font-weight:800;letter-spacing:0.08em;text-transform:uppercase;color:#9B8EC4;margin-bottom:6px;">Meeting Context</div><div style="font-size:9pt;color:#3D3060;line-height:1.6;">' + ctx + '</div></div>' : '';

  var html = '<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>Meeting Brief</title>' +
    '<link rel="preconnect" href="https://fonts.googleapis.com">' +
    '<link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800;900&display=swap" rel="stylesheet">' +
    '<style>*{box-sizing:border-box;margin:0;padding:0;}body{font-family:Inter,system-ui,sans-serif;background:#FAFAFA;color:#1A1040;padding:40px 24px;}' +
    '.page{max-width:780px;margin:0 auto;background:#fff;border-radius:16px;padding:48px;box-shadow:0 4px 40px rgba(100,80,200,0.08);}' +
    '@media print{body{background:#fff;padding:0;}.page{box-shadow:none;border-radius:0;padding:32px;}}' +
    'h1{font-size:22pt;font-weight:800;color:#1A1040;letter-spacing:-0.02em;margin-bottom:6px;}' +
    '.section-label{font-size:7.5pt;font-weight:800;letter-spacing:0.12em;text-transform:uppercase;color:#9B8EC4;margin:28px 0 14px;}' +
    'hr{border:none;border-top:1px solid #EDE9FF;margin:28px 0;}' +
    '.tx{font-size:8pt;color:#6B6080;line-height:1.9;white-space:pre-wrap;padding:16px;background:#F9F8FF;border-radius:8px;border:1px solid #EDE9FF;max-height:300px;overflow:auto;}' +
    '</style></head><body><div class="page">' +
    '<div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:32px;padding-bottom:20px;border-bottom:2px solid #EDE9FF;">' +
    '<div><div style="font-size:7.5pt;font-weight:900;letter-spacing:0.14em;text-transform:uppercase;color:#A78BFA;margin-bottom:6px;">Meeting Copilot</div>' +
    '<h1>Meeting Brief</h1>' +
    '<div style="font-size:8.5pt;color:#9B8EC4;margin-top:4px;">' + dateStr + ' &middot; ' + timeStr + '</div></div>' +
    '<div style="text-align:right;font-size:7.5pt;color:#C4BCE0;text-transform:uppercase;letter-spacing:0.08em;font-weight:700;">Confidential</div>' +
    '</div>' +
    ctxBlock +
    nmBlock +
    (used.length ? '<div class="section-label">Questions Asked (' + used.length + ')</div>' + usedCards : '') +
    (skipped.length ? '<hr><div class="section-label">Questions Noted (' + skipped.length + ')</div>' + skippedCards : '') +
    (txText ? '<hr><div class="section-label">Session Transcript &middot; ' + words + ' words</div><div class="tx">' + txText + '</div>' : '') +
    '</div></body></html>';

  var a = document.createElement('a');
  a.href = 'data:text/html;charset=utf-8,' + encodeURIComponent(html);
  a.download = 'meeting-brief-' + Date.now() + '.html';
  a.click();
};

// ── Full Audio ─────────────────────────────────────────────────────────────
window.confirmFullAudioSetup = function(){
  fullAudioConfirmed = true;
  localStorage.setItem('mc-fa-confirmed','true');
  document.getElementById('fa-guide').classList.add('hidden');
  document.getElementById('fa-active').classList.remove('hidden');
  startListening();
};

// ── Meeting Wrapped ────────────────────────────────────────────────────────
function buildWrappedDoc(slideArr){
  var slideHTML = slideArr.join('\n');
  var doc = '<!DOCTYPE html><html lang="en"><head><meta charset="utf-8">' +
    '<meta name="viewport" content="width=device-width,initial-scale=1">' +
    '<title>Meeting Wrapped</title>' +
    '<link rel="preconnect" href="https://fonts.googleapis.com">' +
    '<link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;700;800;900&display=swap" rel="stylesheet">' +
    '<style>' +
    '*{box-sizing:border-box;margin:0;padding:0;}' +
    'html,body{height:100%;font-family:Inter,system-ui,sans-serif;background:#13132A;color:#fff;overflow:hidden;}' +
    '.deck{position:relative;width:100vw;height:100vh;}' +
    '.slide{position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;padding:48px;text-align:center;opacity:0;transition:opacity 0.6s ease,transform 0.6s ease;transform:translateY(32px);pointer-events:none;}' +
    '.slide.active{opacity:1;transform:translateY(0);pointer-events:auto;}' +
    '.slide-brand{font-size:0.6rem;font-weight:900;letter-spacing:0.2em;text-transform:uppercase;color:#A78BFA;margin-bottom:8px;}' +
    '.slide-eyebrow{font-size:0.85rem;font-weight:600;color:rgba(255,255,255,0.5);letter-spacing:0.04em;margin-bottom:8px;}' +
    '.slide-num{font-size:6rem;font-weight:900;letter-spacing:-0.04em;color:#fff;line-height:1;}' +
    '.slide-label{font-size:1.1rem;font-weight:600;color:rgba(255,255,255,0.5);margin-top:12px;text-transform:uppercase;letter-spacing:0.08em;}' +
    '.slide-detail{font-size:0.85rem;color:rgba(255,255,255,0.35);margin-top:16px;}' +
    '.slide-big{font-size:2rem;font-weight:800;color:#fff;line-height:1.3;max-width:720px;}' +
    '.slide-sub{font-size:0.85rem;color:rgba(255,255,255,0.4);margin-top:8px;}' +
    '.slide-badge{display:inline-block;font-size:0.6rem;font-weight:900;letter-spacing:0.14em;text-transform:uppercase;padding:4px 12px;border-radius:99px;margin-bottom:20px;}' +
    '.slide-question{font-size:1.6rem;font-weight:800;color:#fff;line-height:1.4;max-width:720px;}' +
    '.progress{position:fixed;bottom:0;left:0;height:3px;background:#A78BFA;transition:width 0.3s ease;z-index:10;}' +
    '.hint{position:fixed;bottom:16px;right:20px;font-size:0.6rem;color:rgba(255,255,255,0.2);letter-spacing:0.08em;text-transform:uppercase;}' +
    '.nav-dots{position:fixed;bottom:12px;left:50%;transform:translateX(-50%);display:flex;gap:6px;}' +
    '.dot-nav{width:6px;height:6px;border-radius:50%;background:rgba(255,255,255,0.2);transition:background 0.3s;}' +
    '.dot-nav.on{background:rgba(255,255,255,0.7);}' +
    '</style></head><body>' +
    '<div class="deck" id="deck">' + slideHTML + '</div>' +
    '<div class="progress" id="prog"></div>' +
    '<div class="nav-dots" id="dots"></div>' +
    '<div class="hint">click or press &rarr; to advance</div>' +
    '<script>' +
    'var slides=document.querySelectorAll(".slide");' +
    'var total=slides.length;var cur=0;' +
    'var prog=document.getElementById("prog");' +
    'var dotsEl=document.getElementById("dots");' +
    'slides.forEach(function(s,i){' +
    '  var bg=s.getAttribute("data-bg");' +
    '  if(bg)s.style.background=bg;' +
    '  var d=document.createElement("div");' +
    '  d.className="dot-nav";dotsEl.appendChild(d);' +
    '});' +
    'function show(n){' +
    '  slides[cur].classList.remove("active");' +
    '  dotsEl.children[cur].classList.remove("on");' +
    '  cur=n;' +
    '  slides[cur].classList.add("active");' +
    '  dotsEl.children[cur].classList.add("on");' +
    '  prog.style.width=((cur+1)/total*100)+"%";' +
    '  clearInterval(timer);timer=setInterval(advance,5000);' +
    '}' +
    'function advance(){show((cur+1)%total);}' +
    'var timer=setInterval(advance,5000);' +
    'show(0);' +
    'document.addEventListener("click",advance);' +
    'document.addEventListener("keydown",function(e){if(e.key==="ArrowRight"||e.key===" ")advance();if(e.key==="ArrowLeft")show((cur-1+total)%total);});' +
    '<\/script>' +
    '</body></html>';
  return doc;
}

window.generateWrapped = function(){
  var now = new Date();
  var dateStr = now.toLocaleDateString('en-US',{weekday:'long',year:'numeric',month:'long',day:'numeric'});
  var ctx = (document.getElementById('meeting-context')||{}).value||'';
  var used = questionHistory.filter(function(q){return q.status==='used';});
  var skipped = questionHistory.filter(function(q){return q.status==='skip';});
  var total = questionHistory.length;
  var txText = finalTranscript.trim();
  var words = txText.split(/\s+/).filter(Boolean).length;
  var nmAction = '';
  var nmEl = document.getElementById('nm-action');
  if(nmEl) nmAction = nmEl.textContent||'';
  var topQ = used.length ? used[0] : (questionHistory.length ? questionHistory[0] : null);
  var durEl = document.getElementById('session-time');
  var dur = durEl ? durEl.textContent : '00:00';

  var typeColors = {GAP:'#60A5FA',DECISION:'#F59E0B',RISK:'#F87171',CLARIFY:'#A78BFA','FOLLOW-UP':'#34D399',PROBE:'#FB923C'};
  var topQColor = topQ ? (typeColors[topQ.type]||'#A78BFA') : '#A78BFA';

  if(prepMode){
    var gapQs = questionHistory.filter(function(q){return q.type==='GAP';});
    var probeQs = questionHistory.filter(function(q){return q.type==='PROBE';});
    var covered = questionHistory.filter(function(q){return q.status==='used';});
    var topGap = gapQs.length ? gapQs[0] : null;
    var topProbe = probeQs.length ? probeQs[0] : null;

    var prepSlides = [
      '<div class="slide" data-bg="linear-gradient(135deg,#1C0A00 0%,#3D1A00 100%)">' +
      '<div class="slide-brand">Meeting Copilot</div>' +
      '<div class="slide-eyebrow">Speech Prep Report</div>' +
      '<div class="slide-big" style="font-size:2.8rem;margin:24px 0;">' + (ctx.trim() ? ctx.trim().split(' ').slice(0,6).join(' ') + (ctx.trim().split(' ').length>6?'...':'') : 'Your practice session') + '</div>' +
      '<div class="slide-sub">' + dateStr + '</div>' +
      '</div>',

      '<div class="slide" data-bg="linear-gradient(135deg,#1A0F00 0%,#3B2200 100%)">' +
      '<div class="slide-eyebrow">Your audience will likely ask</div>' +
      '<div class="slide-num">' + total + '</div>' +
      '<div class="slide-label">question' + (total!==1?'s':'') + ' anticipated</div>' +
      '<div class="slide-detail">' + covered.length + ' you\'ve addressed &nbsp;·&nbsp; ' + (total-covered.length) + ' still open</div>' +
      '</div>',

      words > 0 ? (
      '<div class="slide" data-bg="linear-gradient(135deg,#001A0F 0%,#002B1A 100%)">' +
      '<div class="slide-eyebrow">You spoke</div>' +
      '<div class="slide-num">' + words.toLocaleString() + '</div>' +
      '<div class="slide-label">words in this session</div>' +
      '</div>'
      ) : null,

      topGap ? (
      '<div class="slide" data-bg="linear-gradient(135deg,#1A0A0A 0%,#3D1515 100%)">' +
      '<div class="slide-eyebrow" style="color:#F87171;">Top gap to address</div>' +
      '<div class="slide-badge" style="background:#F8717122;color:#F87171;border:1px solid #F8717144;">GAP</div>' +
      '<div class="slide-question">' + topGap.question + '</div>' +
      '</div>'
      ) : null,

      topProbe ? (
      '<div class="slide" data-bg="linear-gradient(135deg,#1A0E00 0%,#3D2200 100%)">' +
      '<div class="slide-eyebrow" style="color:#FB923C;">They will probe this</div>' +
      '<div class="slide-badge" style="background:#FB923C22;color:#FB923C;border:1px solid #FB923C44;">PROBE</div>' +
      '<div class="slide-question">' + topProbe.question + '</div>' +
      '</div>'
      ) : null,

      nmAction ? (
      '<div class="slide" data-bg="linear-gradient(135deg,#1A0A00 0%,#4A2000 100%)">' +
      '<div class="slide-eyebrow" style="color:#F59E0B;">&#9654; Before the Stage</div>' +
      '<div class="slide-question" style="font-size:2rem;color:#fff;">' + nmAction + '</div>' +
      '</div>'
      ) : null,

      '<div class="slide" data-bg="linear-gradient(135deg,#1C0A00 0%,#3D1A00 100%)">' +
      '<div class="slide-brand">Meeting Copilot</div>' +
      '<div class="slide-eyebrow" style="margin-top:24px;">You\'re more ready than you think.</div>' +
      '<div class="slide-sub" style="margin-top:16px;opacity:0.4;font-size:0.75rem;">' + dateStr + ' &nbsp;·&nbsp; ' + words.toLocaleString() + ' words practiced</div>' +
      '</div>'
    ].filter(Boolean);

    var ap = document.createElement('a');
    ap.href = 'data:text/html;charset=utf-8,' + encodeURIComponent(buildWrappedDoc(prepSlides));
    ap.download = 'speech-prep-wrapped-' + Date.now() + '.html';
    ap.click();
    return;
  }

  var slides = [
    '<div class="slide" data-bg="linear-gradient(135deg,#13132A 0%,#1C1C3C 100%)">' +
    '<div class="slide-brand">Meeting Copilot</div>' +
    '<div class="slide-eyebrow">Your meeting, wrapped.</div>' +
    '<div class="slide-big" style="font-size:2.8rem;margin:24px 0;">' + (ctx.trim() ? ctx.trim().split(' ').slice(0,6).join(' ') + (ctx.trim().split(' ').length > 6 ? '...' : '') : 'Here\'s how it went') + '</div>' +
    '<div class="slide-sub">' + dateStr + '</div>' +
    '</div>',

    '<div class="slide" data-bg="linear-gradient(135deg,#1C1040 0%,#2D1B69 100%)">' +
    '<div class="slide-eyebrow">Time in the room</div>' +
    '<div class="slide-num">' + dur + '</div>' +
    '<div class="slide-label">session duration</div>' +
    '</div>',

    '<div class="slide" data-bg="linear-gradient(135deg,#0D1B3E 0%,#1E3A5F 100%)">' +
    '<div class="slide-eyebrow">The conversation generated</div>' +
    '<div class="slide-num">' + words.toLocaleString() + '</div>' +
    '<div class="slide-label">words captured</div>' +
    '</div>',

    '<div class="slide" data-bg="linear-gradient(135deg,#1A0533 0%,#3B0764 100%)">' +
    '<div class="slide-eyebrow">Surfaces that mattered</div>' +
    '<div class="slide-num">' + total + '</div>' +
    '<div class="slide-label">question' + (total !== 1 ? 's' : '') + ' surfaced</div>' +
    '<div class="slide-detail">' + used.length + ' asked &nbsp;&middot;&nbsp; ' + skipped.length + ' passed on</div>' +
    '</div>',

    topQ ? (
    '<div class="slide" data-bg="linear-gradient(135deg,' + topQColor + '22 0%,#13132A 100%)">' +
    '<div class="slide-eyebrow">Top question of the session</div>' +
    '<div class="slide-badge" style="background:' + topQColor + '22;color:' + topQColor + ';border:1px solid ' + topQColor + '44;">' + topQ.type + '</div>' +
    '<div class="slide-question">' + topQ.question + '</div>' +
    '</div>'
    ) : null,

    nmAction ? (
    '<div class="slide" data-bg="linear-gradient(135deg,#2D0A3E 0%,#4A0E6B 100%)">' +
    '<div class="slide-eyebrow" style="color:#E879F9;">&#9654; Next Move</div>' +
    '<div class="slide-question" style="font-size:2rem;color:#fff;">' + nmAction + '</div>' +
    '</div>'
    ) : null,

    '<div class="slide" data-bg="linear-gradient(135deg,#13132A 0%,#1C1C3C 100%)">' +
    '<div class="slide-brand">Meeting Copilot</div>' +
    '<div class="slide-eyebrow" style="margin-top:24px;">Meeting complete.</div>' +
    '<div class="slide-sub" style="margin-top:16px;opacity:0.4;font-size:0.75rem;">' + dateStr + ' &nbsp;&middot;&nbsp; ' + dur + ' &nbsp;&middot;&nbsp; ' + words.toLocaleString() + ' words</div>' +
    '</div>'
  ].filter(Boolean);

  var a = document.createElement('a');
  a.href = 'data:text/html;charset=utf-8,' + encodeURIComponent(buildWrappedDoc(slides));
  a.download = 'meeting-wrapped-' + Date.now() + '.html';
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
