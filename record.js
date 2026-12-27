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
  /* VCS Chat me sab messages: WhatsApp + Telegram + Gmail ek list me */
  var SRC = { whatsapp: ['🟢', 'waChats', 'waHistory', 'waSend'], telegram: ['✈️', 'tgChats', 'tgHistory', 'tgSend'], mail: ['📧', 'mailList'] };
  var box = { data: {}, err: {}, open: '', msgs: [], at: 0, busy: false, sig: '' };
  async function call(action, p){ var j = await callServer(Object.assign({ action: action, token: S.token, asUser: S.as || undefined }, p || {})); if (!j.ok) throw new Error(j.error || 'Error'); return j; }
  function when(v){ var n = Number(v); if (n) return n < 1e12 ? n * 1000 : n; return Date.parse(v) || 0; }
  function words(x){ return typeof x === 'string' ? x : (x && (x.text || x.kind)) || ''; }
  function rows(){
    var out = [];
    Object.keys(box.data).forEach(function(src){
      box.data[src].forEach(function(c){
        var mail = src === 'mail';
        out.push({ key: src + ':' + c.id, src: src, id: c.id, name: mail ? words(c.from) || 'Mail' : c.name || c.number || 'Chat', last: mail ? c.subject || '' : words(c.last), unread: mail ? (c.unread ? 1 : 0) : c.unread || 0, at: when(c.at || c.date), from: c.from, subject: c.subject });
      });
    });
    return out.sort(function(a, b){ return b.at - a.at; }).slice(0, 30);
  }
  async function load(){
    if (box.busy) return; box.busy = true; box.at = Date.now();
    await Promise.all(Object.keys(SRC).filter(ok).map(async function(src){
      try { box.data[src] = (await call(SRC[src][1])).items || []; delete box.err[src]; } catch (e) { box.err[src] = e.message; }
      draw();
    }));
    var i = box.open.indexOf(':'), src = box.open.slice(0, i), id = box.open.slice(i + 1), key = box.open;
    if (src && src !== 'mail') { try { var m = (await call(SRC[src][2], { chat: id })).items || []; if (box.open === key) box.msgs = m; } catch (e) { box.err[src] = e.message; } }
    box.busy = false; draw();
  }
  function reply(r){
    if (r.src === 'mail') {
      var to = (String(words(r.from)).match(/[^\s<>"]+@[^\s<>"]+/) || [''])[0];
      return '<div style="padding:6px 0"><a class="btn" href="mailto:' + esc(to) + '?subject=' + encodeURIComponent('Re: ' + (r.subject || '')) + '">Gmail app me reply</a> <button type="button" class="btn soft" data-rv="mail">Mail tab</button></div>';
    }
    return box.msgs.slice(-8).map(function(m){ return '<div style="text-align:' + (m.out ? 'right' : 'left') + ';padding:3px 0">' + esc(m.text || m.kind || '') + '</div>'; }).join('') +
      '<div style="display:flex;gap:6px;padding:8px 0"><input class="input" data-c="' + esc(r.key) + '" placeholder="Reply likhein" style="flex:1;min-width:0"><button type="button" class="btn" data-send>Bhejein</button></div>';
  }
  function draw(){
    var el = document.getElementById('vcsAll'); if (!el) return;
    var list = rows(), sig = JSON.stringify([box.open, box.err, box.msgs.length, list.map(function(r){ return [r.key, r.at, r.unread]; })]);
    if (el.dataset.sig === sig) return;                       // kuch naya nahi: type kiya hua text bana rahe
    var old = el.querySelector('input'), draft = old && old.dataset.c === box.open ? old.value : '';
    el.dataset.sig = sig;
    el.innerHTML = '<b>📥 Saare messages</b>' + Object.keys(box.err).map(function(s){ return '<p><small>' + SRC[s][0] + ' ' + esc(box.err[s]) + '</small></p>'; }).join('') +
      (list.length ? '' : '<p>Abhi koi message nahi.</p>') + list.map(function(r){
        return '<div style="border-top:1px solid #8883"><button type="button" data-w="' + esc(r.key) + '" style="display:block;width:100%;text-align:left;border:0;background:none;color:inherit;padding:10px 0">' + SRC[r.src][0] + ' <b>' + esc(r.name) + '</b>' + (r.unread ? ' <span style="color:#16a34a">● naya</span>' : '') + '<br><small>' + esc(r.last.slice(0, 60)) + '</small></button>' + (r.key === box.open ? reply(r) : '') + '</div>';
      }).join('');
    if (draft) { var n = el.querySelector('input'); if (n) n.value = draft; }
  }
  document.addEventListener('click', async function(e){
    var el = e.target.closest('#vcsAll'); if (!el) return;
    var row = e.target.closest('[data-w]');
    if (row) { box.open = box.open === row.dataset.w ? '' : row.dataset.w; box.msgs = []; draw(); return load(); }
    if (e.target.closest('[data-send]')) {
      var inp = el.querySelector('input'), t = inp.value.trim(), btn = e.target, k = inp.dataset.c, i = k.indexOf(':'); if (!t) return;
      btn.disabled = true;
      try { await call(SRC[k.slice(0, i)][3], { chat: k.slice(i + 1), text: t }); inp.value = ''; await load(); } catch (x) { toast(x.message, true); }
      btn.disabled = false;
    }
  });
  setInterval(function(){
    var view = document.getElementById('view');
    if (!S.token || S.view !== 'chat' || !view || !Object.keys(SRC).some(ok) || document.body.classList.contains('wa-conv')) return;
    if (!document.getElementById('vcsAll')) { var d = document.createElement('div'); d.id = 'vcsAll'; d.className = 'card'; d.style.marginBottom = '12px'; var t = view.querySelector('#inboxTabs'); view.insertBefore(d, t ? t.nextSibling : view.firstChild); box.at = 0; draw(); }
    if (!document.hidden && Date.now() - box.at > 15000) load();
  }, 500);
  setInterval(sync, 400);
})();
