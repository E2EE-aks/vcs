/* Profile (main admin): User access (dikhe / add / edit / delete) + WhatsApp bot reply text. */
(function(){
  var SEC = [['att','🗓️ Attendance'],['exp','💸 Expenses'],['work','🛠️ Work'],['pw','🔑 Passwords'],['link','🔗 Links'],['lic','🛡️ LIC'],['vcs','📣 VCS'],['rack','📦 Rack'],['tt','📚 Timetable']];
  var OPS = [['v','Dikhe'],['a','Add'],['e','Edit'],['d','Delete']];
  var h = function(s){ var d = document.createElement('div'); d.textContent = s == null ? '' : s; return d.innerHTML.replace(/"/g, '&quot;'); };
  var fail = function(e){ alert((e && e.message) || e); };
  window.accessCards = function(){ setTimeout(load, 0); return '<div class="card"><h3>👥 User access</h3><select class="input" id="uaUser"></select><div id="uaBox"></div></div><div class="card"><h3>💬 WhatsApp reply badlo</h3><div id="waTxtBox">Load ho raha hai…</div></div>'; };
  function load(){
    api('uaGet', {}).then(function(r){
      var sel = document.getElementById('uaUser'), box = document.getElementById('uaBox'); if (!sel) return;
      sel.innerHTML = '<option value="">User chuno</option>' + r.users.map(function(u){ return '<option value="' + h(u.id) + '">' + h(u.name) + '</option>'; }).join('');
      sel.onchange = function(){
        var id = sel.value; box.textContent = ''; if (!id) return;
        api('fnGet', { id:id }).then(function(fn){
          if (sel.value !== id) return;
          var cur = r.access[id] || {}, extra = window.FN_EXTRA || [];
          box.innerHTML = SEC.map(function(s){ return '<div style="padding:8px 0;border-top:1px solid var(--line)"><b>' + s[1] + '</b><div style="display:flex;gap:12px;flex-wrap:wrap">' + OPS.map(function(o){ return '<label><input type="checkbox" data-s="' + s[0] + '" data-o="' + o[0] + '"' + ((cur[s[0]] || {})[o[0]] === false ? '' : ' checked') + '> ' + o[1] + '</label>'; }).join('') + '</div></div>'; }).join('') +
            '<p><b>Baaki functions (sirf dikhana / chhupana)</b></p>' + extra.map(function(x){ return '<label style="display:block"><input type="checkbox" data-x="' + x[0] + '"' + (fn.off.indexOf(x[0]) < 0 ? ' checked' : '') + '> ' + x[1] + '</label>'; }).join('') + '<button type="button" class="btn">💾 Save</button>';
          box.querySelector('button').onclick = function(){
            var a = {}; box.querySelectorAll('[data-s]').forEach(function(i){ (a[i.dataset.s] = a[i.dataset.s] || {})[i.dataset.o] = i.checked; });
            var off = [].filter.call(box.querySelectorAll('[data-x]'), function(i){ return !i.checked; }).map(function(i){ return i.dataset.x; });
            api('uaSave', { id:id, data:JSON.stringify(a) }).then(function(){ r.access[id] = a; return api('fnSet', { id:id, off:off }); }).then(function(){ alert('Save ho gaya'); }).catch(fail);
          };
        }).catch(fail);
      };
    }).catch(fail);
    api('waTxtGet', {}).then(function(r){
      var box = document.getElementById('waTxtBox'); if (!box) return; var rules = r.rules;
      function draw(){
        box.innerHTML = '<p class="muted">Bot ka jo text badalna hai wo "Purana" me likho (ya neeche se chuno), naya text "Naya" me. Naam, amount jaise badalne wale hisse chhod do.</p>' +
          '<select class="input" data-r><option value="">Haal ke bot reply</option>' + r.recent.map(function(t, i){ return '<option value="' + i + '">' + h(t.slice(0, 60)) + '</option>'; }).join('') + '</select>' +
          '<textarea class="input" data-f rows="4" placeholder="Purana"></textarea><textarea class="input" data-t rows="4" placeholder="Naya"></textarea><button type="button" class="btn" data-add>Save</button>' +
          rules.map(function(x, i){ return '<div style="border-top:1px solid var(--line);padding:8px 0;white-space:pre-wrap">' + h(x.from) + '\n➡️ ' + h(x.to) + '\n<button type="button" class="btn" data-del="' + i + '">Hatao</button></div>'; }).join('');
        var q = function(s){ return box.querySelector(s); };
        q('[data-r]').onchange = function(e){ var t = r.recent[e.target.value] || ''; q('[data-f]').value = t; q('[data-t]').value = t; };
        var save = function(n){ api('waTxtSave', { data:JSON.stringify(n) }).then(function(){ rules = n; draw(); }).catch(fail); };
        q('[data-add]').onclick = function(){ var f = q('[data-f]').value, t = q('[data-t]').value; if (!f.trim() || !t.trim()) return alert('Dono box bharo'); save(rules.filter(function(x){ return x.from !== f; }).concat({ from:f, to:t })); };
        box.querySelectorAll('[data-del]').forEach(function(b){ b.onclick = function(){ save(rules.filter(function(x, i){ return i !== +b.dataset.del; })); }; });
      }
      draw();
    }).catch(fail);
  }
})();
