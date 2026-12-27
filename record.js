/* KS · Record hub (Dashboard ki jagah front page) + Inbox tabs. Sirf wahi dikhta hai jiski user ko permission hai. */
(function(){
  'use strict';
  var REC = [['expenses','💸','Kharcha / Income','entryForm()'],['attendance','🗓️','Attendance'],['work','🛠️','Work entry','wToday()'],['vcs','📋','Complaint','vcsForm()'],
    ['records','🧾','LIC · Petrol · Recharge'],['lic','🛡️','LIC policy','licForm()'],['expenses','👥','Customer / FD','lgAccForm("", "Customer")'],['expenses','📒','Debit / Credit','lgEntryForm()'],
    ['stockcount','🧮','Stock count'],['catalog','📒','Catalog'],['rack','📦','Rack mapping'],['timetable','⏱️','Time table'],['everyday','✅','Everyday task'],
    ['passwords','🔑','Password','pwForm()'],['links','🔗','Link','linkForm()'],['attendance','🧑','Employee','empForm()']];
  var BOX = [['chat','💬','VCS Chat'],['whatsapp','🟢','WhatsApp'],['telegram','✈️','Telegram'],['mail','📧','Gmail']];
  function ok(v){ var b = document.querySelector('#nav button[data-v="' + v + '"]'); return !!b && !b.classList.contains('hidden'); }
  function tile(v, ic, lb, fn){ return '<button type="button" class="btn soft" data-rv="' + v + '"' + (fn ? " data-rf='" + fn + "'" : '') + ' style="display:block;padding:14px 6px"><span style="display:block;font-size:26px">' + ic + '</span>' + lb + '</button>'; }
  function grid(a){ return '<div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(130px,1fr));gap:10px">' + a.filter(function(x){ return ok(x[0]); }).map(function(x){ return tile(x[0], x[1], x[2], x[3]); }).join('') + '</div>'; }
  window.vDashboard = function(){
    var all = Array.from(document.querySelectorAll('#nav button[data-v]')).filter(function(b){ return !b.classList.contains('hidden') && b.dataset.v !== 'dashboard'; });
    return '<h3>📝 Record</h3>' + grid(REC) + '<h3 style="margin-top:18px">📥 Messages</h3>' + grid(BOX) +
      '<details style="margin-top:18px"><summary>Baaki saare options</summary>' + grid(all.map(function(b){ return [b.dataset.v, '▫️', esc(b.textContent.trim())]; })) + '</details>';
  };
  document.addEventListener('click', function(e){
    var b = e.target.closest('[data-rv]'); if (!b || !ok(b.dataset.rv)) return;
    go(b.dataset.rv);
    if (b.dataset.rf) setTimeout(function(){
      var f = b.dataset.rf;
      try { if (f === 'entryForm()') entryForm(); else if (f === 'wToday()') wToday(); else if (f === 'vcsForm()') vcsForm(); else if (f === 'licForm()') licForm(); else if (f === 'lgEntryForm()') lgEntryForm();
        else if (f === 'pwForm()') pwForm(); else if (f === 'linkForm()') linkForm(); else if (f === 'empForm()') empForm(); else lgAccForm('', 'Customer'); } catch (x) { toast(x.message, true); }
    }, 150);
  });
  var home = document.createElement('button'); home.type = 'button'; home.textContent = '📝 Record'; home.className = 'btn';
  home.style.cssText = 'position:fixed;left:50%;transform:translateX(-50%);bottom:calc(12px + env(safe-area-inset-bottom));z-index:110;display:none';
  home.onclick = function(){ go('dashboard'); };
  document.body.appendChild(home);
  function sync(){
    var on = !!(S.me && S.token), v = S.view, view = document.getElementById('view');
    var d = on && v !== 'dashboard' && !document.body.classList.contains('wa-conv') ? 'block' : 'none';
    if (home.style.display !== d) home.style.display = d;
    if (on && view && BOX.some(function(x){ return x[0] === v; }) && !view.querySelector('#inboxTabs')){
      var t = document.createElement('div'); t.id = 'inboxTabs'; t.style.cssText = 'display:flex;gap:6px;overflow-x:auto;margin-bottom:10px';
      t.innerHTML = BOX.filter(function(x){ return ok(x[0]); }).map(function(x){ return '<button type="button" class="btn sm ' + (x[0] === v ? '' : 'soft') + '" data-rv="' + x[0] + '">' + x[1] + ' ' + x[2] + '</button>'; }).join('');
      view.insertBefore(t, view.firstChild);
    }
  }
  setInterval(sync, 400);
})();
