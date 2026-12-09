(function(){
'use strict';

function refresh(){
  var dot = document.getElementById('dot');
  var statusLabel = document.getElementById('status-label');
  var subLabel = document.getElementById('sub-label');
  var wordCount = document.getElementById('word-count');
  var serverRow = document.getElementById('server-row');

  fetch('http://localhost:3000/api/status')
    .then(function(r){ return r.json(); })
    .then(function(data){
      serverRow.textContent = '✓ Meeting Copilot running';
      serverRow.className = 'server-row ok';
      if(data.extensionConnected){
        dot.className = 'dot on';
        statusLabel.textContent = 'Capturing live';
        subLabel.textContent = (data.platform || 'Meeting') + ' · captions active';
        wordCount.textContent = data.transcriptWords || 0;
      } else {
        dot.className = 'dot waiting';
        statusLabel.textContent = 'Waiting for captions';
        subLabel.textContent = 'Open a meeting and enable captions';
        wordCount.textContent = '0';
      }
    })
    .catch(function(){
      dot.className = 'dot';
      statusLabel.textContent = 'Start Meeting Copilot first';
      subLabel.textContent = 'Run start.bat (Windows) or start.command (Mac)';
      serverRow.textContent = '✗ Not running — start the app first';
      serverRow.className = 'server-row err';
    });
}

refresh();
setInterval(refresh, 3000);

})();
