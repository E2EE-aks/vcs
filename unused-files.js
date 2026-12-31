/* Profile > Unnecessary files: files still on GitHub / server that no code uses any more; delete from here. */
(function(){
  window.unusedCard = function(){ return '<div class="card"><h3>🧹 Unnecessary files</h3><p class="muted">Hataye gaye features ki bachi hui files.</p><button class="btn" type="button" onclick="unusedScan(this)">Scan karo</button><div id="unusedList"></div></div>'; };
  window.unusedScan = function(btn){
    var box = btn.parentNode.querySelector('#unusedList'); box.textContent = 'Check ho raha hai…';
    api('depUnused', {}).then(function(r){
      box.textContent = r.files.length ? '' : 'Koi faltu file nahi mili ✓';
      r.files.forEach(function(f){
        var row = document.createElement('div'); row.style.cssText = 'display:flex;gap:8px;align-items:center;padding:8px 0;border-top:1px solid var(--line)';
        var name = document.createElement('span'); name.style.cssText = 'flex:1;word-break:break-all'; name.textContent = f.path + (f.onServer ? ' (GitHub + server)' : ' (sirf GitHub)');
        var del = document.createElement('button'); del.type = 'button'; del.className = 'btn'; del.textContent = '🗑️ Delete';
        del.onclick = function(){ if (!confirm(f.path + ' GitHub se delete karein?')) return; del.disabled = true;
          api('depRemove', { path:f.path }).then(function(){ row.remove(); }).catch(function(e){ del.disabled = false; alert(e.message); }); };
        row.appendChild(name); row.appendChild(del); box.appendChild(row);
      });
    }).catch(function(e){ box.textContent = e.message; });
  };
})();
