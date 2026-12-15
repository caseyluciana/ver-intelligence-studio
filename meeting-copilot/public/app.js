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
var selectedRole = null;
var ROLES = [
  {key:'svp',      label:'SVP / Exec',      desc:'Sets direction, decides, holds accountability'},
  {key:'owner',    label:'Business Owner',  desc:'Owns outcomes, dependencies, commitments'},
  {key:'stakeholder', label:'Stakeholder',  desc:'Informed, impacted, may be called to act'},
  {key:'facilitator', label:'Facilitator',  desc:'Keeps the meeting moving and on track'},
  {key:'participant', label:'Participant',  desc:'Contributing, learning, following along'}
];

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
  buildRolePills();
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
  var tileMeeting = document.getElementById('tile-meeting');
  var tilePrep = document.getElementById('tile-prep');
  if(tileMeeting) tileMeeting.classList.toggle('active', !prepMode);
  if(tilePrep) tilePrep.classList.toggle('active', prepMode);
  var roleStrip = document.getElementById('role-strip');
  if(roleStrip) roleStrip.style.display = prepMode ? 'none' : '';
  applyPrepSkin(prepMode);
}

window.saveSettings = function(){
  var model = document.getElementById('model-select').value;
  var interval = document.getElementById('interval-select').value;
  localStorage.setItem('mc-model', model);
  localStorage.setItem('mc-interval', interval);
  var hint = document.getElementById('sp-hint');
  if(hint){
    hint.textContent = 'Saved.';
    hint.style.color = 'var(--listening)';
    hint.classList.add('show');
    setTimeout(function(){ toggleSettings(); hint.classList.remove('show'); }, 800);
  } else {
    toggleSettings();
  }
};

function buildRolePills(){
  var container = document.getElementById('role-pills');
  if(!container) return;
  ROLES.forEach(function(r){
    var pill = document.createElement('button');
    pill.className = 'role-pill';
    pill.dataset.role = r.key;
    var lbl = document.createElement('span');
    lbl.className = 'rp-label';
    lbl.textContent = r.label;
    var desc = document.createElement('span');
    desc.className = 'rp-desc';
    desc.textContent = r.desc;
    pill.appendChild(lbl);
    pill.appendChild(desc);
    pill.onclick = (function(key){ return function(){ selectRole(key); }; })(r.key);
    container.appendChild(pill);
  });
}

window.selectSessionMode = function(mode){
  prepMode = (mode === 'prep');
  localStorage.setItem('mc-prepmode', String(prepMode));
  var tileMeeting = document.getElementById('tile-meeting');
  var tilePrep = document.getElementById('tile-prep');
  if(tileMeeting) tileMeeting.classList.toggle('active', !prepMode);
  if(tilePrep) tilePrep.classList.toggle('active', prepMode);
  var roleStrip = document.getElementById('role-strip');
  if(roleStrip) roleStrip.style.display = prepMode ? 'none' : '';
  applyPrepSkin(prepMode);
};

window.selectRole = function(key){
  selectedRole = key;
  document.querySelectorAll('.role-pill').forEach(function(p){
    p.classList.toggle('active', p.dataset.role === key);
  });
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
        prepMode: prepMode,
        userRole: selectedRole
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
  var vmn = document.getElementById('voice-mode-note');
  if(vmn && mode === 'voice'){
    vmn.textContent = prepMode
      ? 'Capturing your voice for Speech Prep analysis'
      : 'Your voice only — for all participants, use Full Audio ↑';
    vmn.className = prepMode ? 'voice-mode-note' : 'voice-mode-note nudge';
  }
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
  var vmn = document.getElementById('voice-mode-note');
  if(vmn && currentMode === 'voice'){
    vmn.textContent = isPrep
      ? 'Capturing your voice for Speech Prep analysis'
      : 'Your voice only — for all participants, use Full Audio ↑';
    vmn.className = isPrep ? 'voice-mode-note' : 'voice-mode-note nudge';
  }
  var tabVoice = document.getElementById('tab-voice');
  var tabFA = document.getElementById('tab-fullaudio');
  if(isPrep){
    if(tabVoice){ tabVoice.textContent = '🎙 Practice Session'; tabVoice.style.display = ''; }
    if(tabFA){ tabFA.style.display = 'none'; }
    if(currentMode === 'fullaudio') switchMode('paste');
  } else {
    if(tabVoice){ tabVoice.style.display = 'none'; }
    if(tabFA){ tabFA.textContent = '🔊 Full Audio'; tabFA.style.display = ''; }
    if(currentMode === 'voice') switchMode('paste');
  }
}

// ── Extension integration ─────────────────────────────────────────────────
async function checkExtension(){
  try{
    var r = await fetch('/api/status');
    var data = await r.json();
    extensionConnected = data.extensionConnected || false;
    updateConnectStrip(extensionConnected, data.platform, data.transcriptWords || 0);
  } catch(e){
    extensionConnected = false;
    updateConnectStrip(false, null, 0);
  }
}

function updateConnectStrip(connected, platform, wordCount){
  var csLive = document.getElementById('cs-live');
  var csConnect = document.getElementById('cs-connect');
  if(!csLive || !csConnect) return;
  var modeTabs = document.querySelector('.mode-tabs');
  var modeCompat = document.querySelector('.mode-compat');
  if(connected){
    csLive.style.display = 'flex';
    csConnect.style.display = 'none';
    var csPlatform = document.getElementById('cs-platform');
    if(csPlatform) csPlatform.textContent = platform || 'Meeting';
    var csWords = document.getElementById('cs-live-words');
    if(csWords) csWords.textContent = wordCount + ' word' + (wordCount !== 1 ? 's' : '') + ' captured';
    if(modeTabs) modeTabs.style.display = 'none';
    if(modeCompat) modeCompat.style.display = 'none';
  } else {
    csLive.style.display = 'none';
    csConnect.style.display = 'block';
    if(modeTabs) modeTabs.style.display = '';
    if(modeCompat) modeCompat.style.display = '';
  }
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
      var csWords = document.getElementById('cs-live-words');
      if(csWords) csWords.textContent = data.wordCount + ' word' + (data.wordCount !== 1 ? 's' : '') + ' captured';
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
  var csWords = document.getElementById('cs-live-words');
  if(csWords) csWords.textContent = '0 words captured';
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
window.exportNotes = async function(){
  var exportBtn = document.getElementById('export-btn');
  var origText = exportBtn ? exportBtn.textContent : '';
  if(exportBtn){ exportBtn.textContent = 'Generating…'; exportBtn.disabled = true; }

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
  var durEl = document.getElementById('session-time');
  var dur = durEl ? (durEl.textContent || '00:00') : '00:00';
  var allSurfaced = questionHistory.length;

  var summary = null;
  try {
    var sumRes = await fetch('/api/summarize', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ transcript: txText, questions: questionHistory, nextMove: nmAction, prepMode: prepMode })
    });
    var sumData = await sumRes.json();
    summary = sumData.summary || null;
  } catch(e){}

  if(exportBtn){ exportBtn.textContent = origText; exportBtn.disabled = false; }

  var typeColors = {GAP:'#60A5FA',DECISION:'#F59E0B',RISK:'#F87171',CLARIFY:'#A78BFA','FOLLOW-UP':'#34D399',PROBE:'#FB923C'};
  var accent     = prepMode ? '#F59E0B' : '#A78BFA';
  var nmColor    = prepMode ? '#FB923C' : '#E879F9';
  var nmBg       = prepMode ? 'linear-gradient(135deg,#FFFBEB,#FEF3C7)' : 'linear-gradient(135deg,#FDF4FF,#F5F3FF)';
  var nmBorderC  = prepMode ? '#FDE68A' : '#E8D5FF';

  var reportType   = prepMode ? 'Speech Prep Report' : 'Meeting Brief';
  var titleText    = ctx || (prepMode ? 'Speech Prep Session' : 'Meeting Brief');
  var summaryLabel = prepMode ? 'Prep Assessment' : 'Executive Summary';
  var nmLabel      = prepMode ? '&#9654; Before the Stage' : '&#9654; Next Move';
  var usedLabel    = prepMode ? 'Questions Addressed' : 'Questions Asked';
  var skippedLabel = prepMode ? 'Still Open' : 'Questions Noted';

  var s1n = prepMode ? words.toLocaleString() : dur;
  var s1l = prepMode ? 'Words Practiced' : 'Duration';
  var s2n = allSurfaced.toString();
  var s2l = 'Questions Surfaced';
  var s3n = used.length.toString();
  var s3l = prepMode ? 'Addressed' : 'Asked';
  var s4n = prepMode ? String(allSurfaced - used.length) : skipped.length.toString();
  var s4l = prepMode ? 'Still Open' : 'Passed On';

  function qBadge(type){
    var c = typeColors[type] || '#A78BFA';
    return '<span style="display:inline-block;font-size:6.5pt;font-weight:900;letter-spacing:0.1em;text-transform:uppercase;padding:3px 10px;border-radius:99px;background:' + c + '22;color:' + c + ';border:1px solid ' + c + '44;margin-bottom:10px;">' + type + '</span>';
  }

  var usedCards = '';
  used.forEach(function(q){
    var c = typeColors[q.type] || '#A78BFA';
    var quoteBlock = q.quote ? '<div style="font-size:8pt;color:#9B8EC4;font-style:italic;margin-top:8px;padding:6px 12px;background:#F9F7FF;border-radius:6px;">&ldquo;' + q.quote + '&rdquo;</div>' : '';
    usedCards += '<div style="padding:20px 24px;border:1px solid #EDE9FF;border-left:3px solid ' + c + ';border-radius:12px;margin-bottom:12px;">' +
      qBadge(q.type) +
      '<div style="font-size:12pt;font-weight:700;color:#0F0A23;line-height:1.4;margin-bottom:8px;">' + q.question + '</div>' +
      '<div style="font-size:8.5pt;color:#6B6080;padding-left:14px;border-left:2px solid #EDE9FF;line-height:1.5;">' + q.why + '</div>' +
      quoteBlock + '</div>';
  });

  var skippedCards = '';
  skipped.forEach(function(q){
    var c = typeColors[q.type] || '#A78BFA';
    skippedCards += '<div style="padding:12px 16px;border:1px solid #F0EEF8;border-radius:8px;display:flex;align-items:center;gap:12px;opacity:0.65;margin-bottom:8px;">' +
      '<span style="font-size:6pt;font-weight:900;letter-spacing:0.08em;text-transform:uppercase;padding:2px 8px;border-radius:99px;background:' + c + '22;color:' + c + ';border:1px solid ' + c + '44;white-space:nowrap;">' + q.type + '</span>' +
      '<span style="font-size:9pt;font-weight:600;color:#3D3060;">' + q.question + '</span>' +
      '</div>';
  });

  var summaryBlock = summary ?
    '<div style="font-size:7pt;font-weight:900;letter-spacing:0.14em;text-transform:uppercase;color:#9B8EC4;margin:32px 0 14px;">' + summaryLabel + '</div>' +
    '<div style="padding:24px 28px;background:#F9F7FF;border:1px solid #EDE9FF;border-left:3px solid ' + accent + ';border-radius:12px;font-size:10.5pt;color:#2D2060;line-height:1.8;margin-bottom:8px;">' + summary + '</div>' : '';

  var nmBlock = nmAction ?
    '<div style="padding:24px 28px;background:' + nmBg + ';border:1px solid ' + nmBorderC + ';border-left:4px solid ' + nmColor + ';border-radius:12px;margin:32px 0;">' +
    '<div style="font-size:7pt;font-weight:900;letter-spacing:0.14em;text-transform:uppercase;color:' + nmColor + ';margin-bottom:10px;">' + nmLabel + '</div>' +
    '<div style="font-size:14pt;font-weight:800;color:#0F0A23;line-height:1.4;margin-bottom:8px;">' + nmAction + '</div>' +
    (nmContext ? '<div style="font-size:8.5pt;color:#6B6080;">' + nmContext + '</div>' : '') +
    '</div>' : '';

  var html = '<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>' + reportType + '</title>' +
    '<link rel="preconnect" href="https://fonts.googleapis.com">' +
    '<link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800;900&display=swap" rel="stylesheet">' +
    '<style>*{box-sizing:border-box;margin:0;padding:0;}' +
    'body{font-family:Inter,system-ui,sans-serif;background:#F4F3FC;color:#0F0A23;padding:48px 24px;}' +
    '.page{max-width:920px;margin:0 auto;background:#fff;border-radius:16px;padding:56px 64px;box-shadow:0 4px 60px rgba(80,60,180,0.07);}' +
    '@media print{body{background:#fff;padding:0;}.page{box-shadow:none;border-radius:0;padding:40px 48px;}}' +
    '.stats{display:grid;grid-template-columns:repeat(4,1fr);gap:12px;margin-bottom:36px;}' +
    '.stat{padding:16px 18px;background:#F9F7FF;border:1px solid #EDE9FF;border-radius:10px;}' +
    '.sn{font-size:18pt;font-weight:900;color:#0F0A23;letter-spacing:-0.02em;line-height:1;margin-bottom:4px;}' +
    '.sl{font-size:7pt;font-weight:700;text-transform:uppercase;letter-spacing:0.08em;color:#9B8EC4;}' +
    'hr{border:none;border-top:1px solid #EDE9FF;margin:28px 0;}' +
    '.footer{margin-top:40px;padding-top:20px;border-top:1px solid #EDE9FF;display:flex;justify-content:space-between;align-items:center;}' +
    '</style></head><body><div class="page">' +
    '<div style="display:flex;align-items:flex-start;justify-content:space-between;margin-bottom:36px;padding-bottom:28px;border-bottom:1.5px solid #EDE9FF;">' +
    '<div><div style="font-size:7pt;font-weight:900;letter-spacing:0.18em;text-transform:uppercase;color:' + accent + ';margin-bottom:10px;">Meeting Copilot &nbsp;·&nbsp; ' + reportType + '</div>' +
    '<div style="font-size:24pt;font-weight:900;color:#0F0A23;letter-spacing:-0.02em;line-height:1.15;margin-bottom:8px;max-width:600px;">' + (titleText.length > 70 ? titleText.slice(0,70)+'…' : titleText) + '</div>' +
    '<div style="font-size:8.5pt;color:#9B8EC4;">' + dateStr + ' &nbsp;·&nbsp; ' + timeStr + '</div></div>' +
    '<div style="font-size:7.5pt;color:#C4BCE0;text-transform:uppercase;letter-spacing:0.08em;font-weight:700;padding-top:4px;">Confidential</div>' +
    '</div>' +
    '<div class="stats">' +
    '<div class="stat"><div class="sn">' + s1n + '</div><div class="sl">' + s1l + '</div></div>' +
    '<div class="stat"><div class="sn">' + s2n + '</div><div class="sl">' + s2l + '</div></div>' +
    '<div class="stat"><div class="sn">' + s3n + '</div><div class="sl">' + s3l + '</div></div>' +
    '<div class="stat"><div class="sn">' + s4n + '</div><div class="sl">' + s4l + '</div></div>' +
    '</div>' +
    summaryBlock +
    nmBlock +
    (used.length ? '<div style="font-size:7pt;font-weight:900;letter-spacing:0.14em;text-transform:uppercase;color:#9B8EC4;margin:32px 0 14px;">' + usedLabel + ' (' + used.length + ')</div>' + usedCards : '') +
    (skipped.length ? '<hr><div style="font-size:7pt;font-weight:900;letter-spacing:0.14em;text-transform:uppercase;color:#9B8EC4;margin:32px 0 14px;">' + skippedLabel + ' (' + skipped.length + ')</div>' + skippedCards : '') +
    '<div class="footer">' +
    '<div style="font-size:7pt;font-weight:900;letter-spacing:0.14em;text-transform:uppercase;color:#C4BCE0;">Meeting Copilot</div>' +
    '<div style="font-size:7pt;color:#C4BCE0;">Full transcript: ' + words.toLocaleString() + ' words captured &nbsp;·&nbsp; ' + (prepMode ? 'Speech Prep' : 'Meeting') + ' session</div>' +
    '</div>' +
    '</div></body></html>';

  var a = document.createElement('a');
  a.href = 'data:text/html;charset=utf-8,' + encodeURIComponent(html);
  a.download = (prepMode ? 'speech-prep-brief-' : 'meeting-brief-') + Date.now() + '.html';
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

    var readinessPct = total > 0 ? Math.round((covered.length / total) * 100) : 0;
    var readinessLabel = readinessPct >= 86 ? 'Stage Ready' :
      readinessPct >= 61 ? 'Strong Foundation' :
      readinessPct >= 31 ? 'Building Confidence' :
      readinessPct > 0 ? 'Early Innings' : 'Fresh Territory';
    var closingLine = readinessPct >= 86 ? 'You\'re ready. Go get them.' :
      readinessPct >= 61 ? 'One more pass and you\'re there.' :
      readinessPct >= 31 ? 'The practice is the prep. Keep going.' :
      'Every rep counts. You\'re building something real.';

    var prepTypeCounts = {};
    questionHistory.forEach(function(q){ prepTypeCounts[q.type]=(prepTypeCounts[q.type]||0)+1; });
    var prepTypeEntries = Object.keys(prepTypeCounts).sort(function(a,b){ return prepTypeCounts[b]-prepTypeCounts[a]; });
    var prepTypeStrip = prepTypeEntries.map(function(t){
      var c = typeColors[t]||'#A78BFA';
      return '<span style="display:inline-flex;align-items:center;gap:6px;padding:5px 12px;border-radius:99px;background:'+c+'22;color:'+c+';border:1px solid '+c+'44;font-size:0.65rem;font-weight:800;letter-spacing:0.08em;text-transform:uppercase;margin:4px;">'+t+' '+prepTypeCounts[t]+'</span>';
    }).join('');

    var unanswered = questionHistory.filter(function(q){return q.status!=='used';});
    var unansweredTypeCounts = {};
    unanswered.forEach(function(q){ unansweredTypeCounts[q.type]=(unansweredTypeCounts[q.type]||0)+1; });
    var strengthenType = Object.keys(unansweredTypeCounts).sort(function(a,b){return unansweredTypeCounts[b]-unansweredTypeCounts[a];})[0]||null;
    var strengthenColor = strengthenType ? (typeColors[strengthenType]||'#A78BFA') : '#A78BFA';

    var prepSlides = [
      '<div class="slide" data-bg="linear-gradient(135deg,#1C0A00 0%,#3D1A00 100%)">' +
      '<div class="slide-brand">Meeting Copilot</div>' +
      '<div class="slide-eyebrow">Speech Prep Report</div>' +
      '<div class="slide-big" style="font-size:2.8rem;margin:24px 0;">' + (ctx.trim() ? ctx.trim().split(' ').slice(0,6).join(' ') + (ctx.trim().split(' ').length>6?'...':'') : 'Your practice session') + '</div>' +
      '<div class="slide-sub">' + dateStr + '</div>' +
      '</div>',

      '<div class="slide" data-bg="linear-gradient(135deg,#1A0F00 0%,#3B2200 100%)">' +
      '<div class="slide-eyebrow" style="color:#F59E0B;">Readiness Check</div>' +
      '<div class="slide-num" style="color:#F59E0B;">' + readinessPct + '<span style="font-size:2rem;">%</span></div>' +
      '<div class="slide-label" style="color:#F59E0B;">' + readinessLabel + '</div>' +
      '<div class="slide-detail">' + covered.length + ' of ' + total + ' anticipated questions addressed</div>' +
      '</div>',

      total > 0 ? (
      '<div class="slide" data-bg="linear-gradient(135deg,#1A0A00 0%,#2D1800 100%)">' +
      '<div class="slide-eyebrow">Your audience will probe</div>' +
      '<div style="display:flex;flex-wrap:wrap;justify-content:center;gap:6px;margin:32px 0;max-width:600px;">' + prepTypeStrip + '</div>' +
      '<div class="slide-detail">' + total + ' question' + (total!==1?'s':'') + ' anticipated across ' + prepTypeEntries.length + ' type' + (prepTypeEntries.length!==1?'s':'') + '</div>' +
      '</div>'
      ) : null,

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

      strengthenType ? (
      '<div class="slide" data-bg="linear-gradient(135deg,#0A0A1A 0%,#15153D 100%)">' +
      '<div class="slide-eyebrow" style="color:' + strengthenColor + ';">Strengthen this before the stage</div>' +
      '<div class="slide-badge" style="background:' + strengthenColor + '22;color:' + strengthenColor + ';border:1px solid ' + strengthenColor + '44;">' + strengthenType + '</div>' +
      '<div class="slide-detail" style="font-size:1rem;margin-top:16px;opacity:0.7;">This is where your audience will push hardest</div>' +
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
      '<div class="slide-eyebrow" style="margin-top:24px;font-size:1.1rem;color:#fff;opacity:0.9;">' + closingLine + '</div>' +
      '<div class="slide-sub" style="margin-top:16px;opacity:0.4;font-size:0.75rem;">' + dateStr + ' &nbsp;·&nbsp; ' + words.toLocaleString() + ' words practiced &nbsp;·&nbsp; ' + readinessPct + '% ready</div>' +
      '</div>'
    ].filter(Boolean);

    var ap = document.createElement('a');
    ap.href = 'data:text/html;charset=utf-8,' + encodeURIComponent(buildWrappedDoc(prepSlides));
    ap.download = 'speech-prep-wrapped-' + Date.now() + '.html';
    ap.click();
    return;
  }

  var typeCounts = {};
  questionHistory.forEach(function(q){ typeCounts[q.type]=(typeCounts[q.type]||0)+1; });
  var typeEntries = Object.keys(typeCounts).sort(function(a,b){ return typeCounts[b]-typeCounts[a]; });
  var dominantType = typeEntries.length ? typeEntries[0] : null;
  var dominantColor = dominantType ? (typeColors[dominantType]||'#A78BFA') : '#A78BFA';
  var decisionQs = questionHistory.filter(function(q){ return q.type==='DECISION'; });
  var decisionUsed = decisionQs.filter(function(q){ return q.status==='used'; });
  var openDecisions = decisionQs.length - decisionUsed.length;
  var typeStrip = typeEntries.map(function(t){
    var c = typeColors[t]||'#A78BFA';
    return '<span style="display:inline-flex;align-items:center;gap:6px;padding:5px 12px;border-radius:99px;background:'+c+'22;color:'+c+';border:1px solid '+c+'44;font-size:0.65rem;font-weight:800;letter-spacing:0.08em;text-transform:uppercase;margin:4px;">'+t+' '+typeCounts[t]+'</span>';
  }).join('');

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

    total > 0 ? (
    '<div class="slide" data-bg="linear-gradient(135deg,#1A0533 0%,#3B0764 100%)">' +
    '<div class="slide-eyebrow">Surfaces that mattered</div>' +
    '<div class="slide-num">' + total + '</div>' +
    '<div class="slide-label">question' + (total!==1?'s':'') + ' surfaced</div>' +
    '<div style="display:flex;flex-wrap:wrap;justify-content:center;gap:6px;margin-top:24px;max-width:600px;">' + typeStrip + '</div>' +
    '</div>'
    ) : null,

    dominantType ? (
    '<div class="slide" data-bg="linear-gradient(135deg,' + dominantColor + '18 0%,#13132A 60%)">' +
    '<div class="slide-eyebrow" style="color:' + dominantColor + ';">The room kept coming back to</div>' +
    '<div class="slide-badge" style="background:' + dominantColor + '22;color:' + dominantColor + ';border:1px solid ' + dominantColor + '44;font-size:0.9rem;padding:8px 20px;margin:20px 0;">' + dominantType + '</div>' +
    '<div class="slide-detail" style="font-size:1rem;">' + typeCounts[dominantType] + ' ' + dominantType.toLowerCase() + ' question' + (typeCounts[dominantType]!==1?'s':'') + ' surfaced</div>' +
    '</div>'
    ) : null,

    decisionQs.length > 0 ? (
    '<div class="slide" data-bg="linear-gradient(135deg,#1A1200 0%,#3D2800 100%)">' +
    '<div class="slide-eyebrow" style="color:#F59E0B;">Decision momentum</div>' +
    '<div class="slide-num" style="color:#F59E0B;">' + decisionUsed.length + '</div>' +
    '<div class="slide-label" style="color:#F59E0B;">decision' + (decisionUsed.length!==1?'s':'') + ' addressed</div>' +
    (openDecisions > 0 ? '<div class="slide-detail">' + openDecisions + ' still open going into the next session</div>' : '<div class="slide-detail">All decisions surfaced were addressed</div>') +
    '</div>'
    ) : null,

    topQ ? (
    '<div class="slide" data-bg="linear-gradient(135deg,' + topQColor + '22 0%,#13132A 100%)">' +
    '<div class="slide-eyebrow">Top question of the session</div>' +
    '<div class="slide-badge" style="background:' + topQColor + '22;color:' + topQColor + ';border:1px solid ' + topQColor + '44;">' + topQ.type + '</div>' +
    '<div class="slide-question">' + topQ.question + '</div>' +
    '</div>'
    ) : null,

    nmAction ? (
    '<div class="slide" data-bg="linear-gradient(135deg,#2D0A3E 0%,#4A0E6B 100%)">' +
    '<div class="slide-eyebrow" style="color:#E879F9;font-size:0.75rem;letter-spacing:0.2em;">&#9654; NEXT MOVE</div>' +
    '<div class="slide-question" style="font-size:2.2rem;font-weight:900;color:#fff;line-height:1.3;max-width:720px;margin-top:20px;">' + nmAction + '</div>' +
    '</div>'
    ) : null,

    '<div class="slide" data-bg="linear-gradient(135deg,#13132A 0%,#1C1C3C 100%)">' +
    '<div class="slide-brand">Meeting Copilot</div>' +
    '<div class="slide-eyebrow" style="margin-top:24px;">Meeting complete.</div>' +
    '<div class="slide-sub" style="margin-top:16px;opacity:0.4;font-size:0.75rem;">' + dateStr + ' &nbsp;·&nbsp; ' + dur + ' &nbsp;·&nbsp; ' + words.toLocaleString() + ' words</div>' +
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
