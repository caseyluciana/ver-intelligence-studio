(function(){
'use strict';

// ── Platform detection ─────────────────────────────────────────────────────
var host = location.hostname;
var platform = host.indexOf('meet.google.com') !== -1 ? 'Google Meet'
  : host.indexOf('zoom.us') !== -1 ? 'Zoom'
  : host.indexOf('teams.microsoft.com') !== -1 ? 'Microsoft Teams'
  : 'Meeting';

// ── Platform-specific CC selectors ────────────────────────────────────────
var SELECTOR_MAP = {
  'Google Meet': ['[jsname="YSxPC"]', '[jsname="tgaKEf"]', '.a4cQT span'],
  'Zoom': ['[data-testid="live-transcription-text"]', '.live-transcription-scroll-area p', '.caption-container p'],
  'Microsoft Teams': ['[data-tid="live-caption-text"]', '[data-tid="live-caption-subtitle"]', '.ts-caption-container']
};
var platformSelectors = SELECTOR_MAP[platform] || [];

// ── State ─────────────────────────────────────────────────────────────────
var seen = new Set();
var buffer = [];
var observed = new WeakSet();
var wordsSent = 0;

// ── Observe a single element for text mutations ───────────────────────────
function observeEl(el){
  if(!(el instanceof Element)) return;
  if(observed.has(el)) return;
  observed.add(el);
  var mo = new MutationObserver(function(mutations){
    mutations.forEach(function(m){
      if(m.type === 'characterData'){
        var t = m.target.textContent;
        if(t) captureText(t);
      } else if(m.type === 'childList'){
        var t2 = el.textContent;
        if(t2) captureText(t2);
      }
    });
  });
  mo.observe(el, { childList: true, subtree: true, characterData: true });
}

// ── Capture text, deduplicate ─────────────────────────────────────────────
function captureText(text){
  text = text.trim();
  if(text.length < 5) return;
  if(seen.has(text)) return;
  seen.add(text);
  if(seen.size > 500){
    var oldest = Array.from(seen).slice(0, 100);
    for(var i = 0; i < oldest.length; i++){
      seen.delete(oldest[i]);
    }
  }
  buffer.push(text);
}

// ── Flush buffer to server ────────────────────────────────────────────────
async function flush(){
  if(buffer.length === 0) return;
  var chunk = buffer.join(' ');
  var words = chunk.trim().split(/\s+/).filter(Boolean).length;
  if(words < 3) return;
  wordsSent += words;
  buffer = [];
  try{
    var res = await fetch('http://localhost:3000/api/ingest', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: chunk, platform: platform })
    });
    if(res.ok){
      chrome.storage.local.set({ connected: true, platform: platform, wordsSent: wordsSent });
    }
  } catch(e){
    chrome.storage.local.set({ connected: false });
  }
}

// ── Ping server to signal extension is alive ──────────────────────────────
async function ping(){
  try{
    await fetch('http://localhost:3000/api/extension-ping', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ platform: platform })
    });
  } catch(e){}
}

// ── Scan document for CC elements and aria-live regions ───────────────────
function flushPlatformScan(){
  platformSelectors.forEach(function(sel){
    try{
      document.querySelectorAll(sel).forEach(observeEl);
    } catch(e){}
  });
  document.querySelectorAll('[aria-live="polite"],[aria-live="assertive"]').forEach(observeEl);
}

// ── Watch document.body for newly added CC elements ───────────────────────
var docObserver = new MutationObserver(function(mutations){
  mutations.forEach(function(m){
    m.addedNodes.forEach(function(node){
      if(node.nodeType !== 1) return;
      platformSelectors.forEach(function(sel){
        try{
          if(node.matches && node.matches(sel)) observeEl(node);
          node.querySelectorAll(sel).forEach(observeEl);
        } catch(e){}
      });
      if(node.getAttribute){
        var al = node.getAttribute('aria-live');
        if(al === 'polite' || al === 'assertive') observeEl(node);
      }
      try{
        node.querySelectorAll('[aria-live="polite"],[aria-live="assertive"]').forEach(observeEl);
      } catch(e){}
    });
  });
});

// ── Bootstrap ─────────────────────────────────────────────────────────────
flushPlatformScan();
docObserver.observe(document.body, { childList: true, subtree: true });

setInterval(flushPlatformScan, 5000);
setInterval(flush, 3000);
ping();
setInterval(ping, 10000);

})();
