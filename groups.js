/* KS · Group menu: bottom bar = 6 groups (+ Admin for admins). Tap a group -> small sub-tabs on top, the old tabs run inside.
   Pure add-on: reads the existing side menu (#nav) and S / go / DEP from app.js. The old floating bar (bottom-bar.js) stays loaded
   but hidden (groups.css) — its colours / sizes / "My layout" still drive this bar through the same CSS variables. */
(function(){
  'use strict';
  var $ = function(s, r){ return (r || document).querySelector(s); };
  var app = $('#app'), nav = $('#nav'), main = $('main'); if (!app || !nav || !main) return;

  /* ---------- the groups (edit here to change the menu) ---------- */
  var GROUPS = [
    { id: 'home', lb: 'Home', ic: 'sun', em: '🏠', items: [['dashboard', 'Dashboard'], ['panel', 'Panel']] },
    { id: 'day', lb: 'Mera Din', ic: 'sun', em: '🗓️', items: [['attendance', 'Attendance'], ['timetable', 'Time Table'], ['everyday', 'Everyday Task'], ['records', 'Records']] },
    { id: 'work', lb: 'Business', ic: 'case', em: '💼', items: [['work', 'Work'], ['vcs', 'VCS Complaint'], ['rack', 'Rack Mapping'], ['catalog', 'Catalog'], ['stockcount', 'Stock Count']] },
    { id: 'money', lb: 'Paisa', ic: 'wallet', em: '💰', items: [['expenses', 'Expenses'], ['lic', 'LIC'], ['pay', 'Plans & Payments']] },
    { id: 'talk', lb: 'Communication', ic: 'chat', em: '💬', items: [['chat', 'Chat'], ['whatsapp', 'WhatsApp'], ['telegram', 'Telegram'], ['mail', 'Mail']] },
    { id: 'vault', lb: 'Saved', ic: 'lock', em: '🔐', items: [['passwords', 'Passwords'], ['links', 'Links'], ['websites', 'Websites']] },
    { id: 'tools', lb: 'Tools', ic: 'grid', em: '🧰', items: [['aitab', 'AI'], ['pic2pdf', 'Pic2PDF'], ['pdf2pics', 'PDF2Pics'], ['ftp', 'FTP'], ['statuses', 'Status Saver'], ['youtube', 'YouTube'], ['ytdl', 'YT Download']] },
    { id: 'admin', lb: 'Admin', ic: 'shield', em: '⚙️', admin: true, items: [['logins', 'Logins'], ['deploy', 'Deploy'], ['updates', 'Updates'], ['version', 'Version'], ['config', 'Config']] }
  ];
  var SV = function(p){ return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + p + '</svg>'; };
  var ICON = {
    star: SV('<path d="m12 3.5 2.6 5.3 5.9.9-4.3 4.1 1 5.800L12 16.9l-5.2 2.7 1-5.800-4.3-4.1 5.9-.9z"/>'),
    user: SV('<circle cx="12" cy="8" r="4"/><path d="M4.500 20a7.500 6 0 0 1 15 0"/>'),
    sun: SV('<circle cx="12" cy="12" r="4"/><path d="M12 2.5v2.2M12 19.3v2.2M2.5 12h2.2M19.3 12h2.2M5.3 5.3l1.6 1.6M17.1 17.1l1.6 1.6M18.7 5.3l-1.6 1.6M6.9 17.1l-1.6 1.6"/>'),
    case: SV('<rect x="3" y="7.5" width="18" height="12" rx="2.5"/><path d="M9 7.5V6a2 2 0 0 1 2-2h2a2 2 0 0 1 2 2v1.5M3 13h18"/>'),
    wallet: SV('<rect x="3" y="6.5" width="18" height="13" rx="2.5"/><path d="M3 10.5h18M16 15h2"/>'),
    chat: SV('<path d="M20.5 11.5a7.5 7.5 0 0 1-10.9 6.7L4 19.5l1.4-4.3A7.5 7.5 0 1 1 20.5 11.5z"/><path d="M9 10.5h6M9 13.5h4"/>'),
    lock: SV('<rect x="4.5" y="10.5" width="15" height="10" rx="2.5"/><path d="M8 10.5V8a4 4 0 0 1 8 0v2.5M12 14.5v2.5"/>'),
    grid: SV('<rect x="4" y="4" width="7" height="7" rx="2"/><rect x="13" y="4" width="7" height="7" rx="2"/><rect x="4" y="13" width="7" height="7" rx="2"/><rect x="13" y="13" width="7" height="7" rx="2"/>'),
    shield: SV('<path d="M12 3 4.5 6v5.5c0 4.6 3.1 8 7.5 9.5 4.4-1.5 7.5-4.9 7.5-9.5V6z"/><path d="m9 12 2.2 2.2L15.5 10"/>')
  };
  function esc(t){ return String(t).replace(/[&<>"]/g, function(c){ return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }

  /* ---------- what can this user open? ---------- */
  function me(){ try { return S.me || null; } catch (e) { return null; } }
  function navBtn(id){ return nav.querySelector('button[data-v="' + id + '"]'); }
  function avail(id){
    var m = me(); if (!m) return false;
    var b = navBtn(id); if (!b) return false;
    if (m.role !== 'admin' && DEF.some(function(g){ return g.admin && g.items.some(function(it){ return it[0] === id; }); })) return false;
    if (b.classList.contains('th-off')) return false;                      // hidden by the user in Appearance › menu
    if (m.primary && (id === 'version' || id === 'updates')) return true;   // for the main admin these two live inside Deploy (nav buttons are hidden)
    return !b.classList.contains('hidden');
  }
  /* ---------- meri categories (har user ki apni, is phone par) ---------- */
  var DEF = JSON.parse(JSON.stringify(GROUPS));
  function catKey(){ var m = me() || {}; return 'ks_cats_' + (m.username || m.id || ''); }
  function layout(cfg){                       // saved layout -> groups; naye function apni purani category me aa jate hain
    var all = {}, used = {}, out;
    DEF.forEach(function(g){ g.items.forEach(function(it){ all[it[0]] = it; }); });
    out = cfg.cats.map(function(c){ return { id: c.id, lb: c.lb, em: c.em || '📁', items: c.ids.filter(function(i){ return all[i] && !used[i] && (used[i] = 1); }).map(function(i){ return all[i]; }) }; });
    (cfg.hide || []).forEach(function(i){ used[i] = 1; });
    DEF.forEach(function(g){ g.items.forEach(function(it){
      if (used[it[0]]) return;
      var t = out.filter(function(c){ return c.id === g.id; })[0];
      if (!t){ t = { id: g.id, lb: g.lb, em: g.em, items: [] }; out.push(t); }
      t.items.push(it);
    }); });
    return out;
  }
  function readCfg(){ try { var c = JSON.parse(localStorage.getItem(catKey())); return c && Array.isArray(c.cats) ? c : null; } catch (e) { return null; } }
  function applyCats(){ var c = readCfg(); GROUPS = c ? layout(c) : DEF; }

  var ed = document.createElement('div'), E = null;
  ed.style.cssText = 'display:none;position:fixed;inset:0;z-index:300;overflow:auto;background:var(--bg,#fff);color:var(--ink,#111);padding:calc(14px + env(safe-area-inset-top)) 14px calc(30px + env(safe-area-inset-bottom))';
  document.body.appendChild(ed);
  var B = 'style="padding:8px 12px;margin:2px;border-radius:10px;border:1px solid #8886;background:none;color:inherit"';
  function btn(a, t, i){ return '<button type="button" ' + B + ' data-a="' + a + '" data-i="' + i + '">' + t + '</button>'; }
  function drawEd(){
    var list = []; DEF.forEach(function(g){ g.items.forEach(function(it){ if (avail(it[0])) list.push(it); }); });
    function where(id){ var c = E.cats.filter(function(x){ return x.ids.indexOf(id) > -1; })[0]; return c ? c.lb : 'chhupa hua'; }
    var box = 'border:1px solid #8884;border-radius:14px;padding:10px;margin-top:10px';
    ed.innerHTML = '<h3>Meri Categories</h3><p>Har badlav apne aap save hota hai.</p>' + btn('close', '✅ Ho gaya', 0) + btn('reset', 'Default', 0) +
      barBox(list, box) +
      '<div style="' + box + '"><input id="catNew" maxlength="24" placeholder="Nayi category ka naam" ' + B + '>' + btn('add', '＋ Banao', 0) + '</div>' +
      E.cats.map(function(c, i){
        var mine = list.filter(function(it){ return c.ids.indexOf(it[0]) > -1; }).map(function(it){ return it[1]; });
        return '<div style="' + box + '"><input data-n="' + i + '" maxlength="24" aria-label="Category ka naam" value="' + esc(c.lb) + '" ' + B + '>' +
          '<div style="padding:6px 0">' + (mine.length ? esc(mine.join(', ')) : 'Khali hai — neeche se option chunein') + '</div>' +
          btn('pick', E.open === c.id ? '▲ Band karein' : '☑ Option chunein', i) + btn('up', '↑', i) + btn('down', '↓', i) + btn('del', 'Delete', i) +
          (E.open === c.id ? list.map(function(it){ var on = c.ids.indexOf(it[0]) > -1;
            return '<label style="display:flex;gap:10px;align-items:center;padding:9px 0"><input type="checkbox" style="width:22px;height:22px" data-i="' + i + '" data-c="' + it[0] + '"' + (on ? ' checked' : '') + '><span>' + esc(it[1]) + (on ? '' : ' <small>(' + esc(where(it[0])) + ')</small>') + '</span></label>'; }).join('') : '') + '</div>';
      }).join('');
  }
  function barBox(list, box){
    var all = E.cats.map(function(c){ return ['c:' + c.id, '📁 ' + c.lb + ' (category)']; }).concat(list.map(function(it){ return [it[0], it[1]]; }));
    ['chat', 'profile'].forEach(function(k){ if (!all.some(function(x){ return x[0] === k; })) all.push([k, k === 'chat' ? 'Chat' : 'Profile']); });
    function name(id){ var x = all.filter(function(y){ return y[0] === id; })[0]; return x ? x[1] : ''; }
    return '<div style="' + box + '"><b>Neeche ka bar (' + E.bar.length + '/5)</b>' + E.bar.map(function(id, i){
      if (!name(id)) return '';
      var sub = E.sub[id] || [], cat = id.indexOf('c:') === 0;
      var names = sub.map(name).filter(Boolean);
      return '<div style="border-top:1px solid #8883;padding:6px 0"><b>' + esc(name(id)) + '</b><div>' + (cat ? '<small>Is category ke options upar tabs me dikhenge</small><br>' : (names.length ? '<small>Andar: ' + esc(names.join(', ')) + '</small><br>' : '') + btn('sub', E.subOpen === id ? '▲ Band karein' : '☑ Andar ke options', i)) + btn('bup', '↑', i) + btn('bdel', '✕ Hatao', i) + '</div>' +
        (!cat && E.subOpen === id ? all.filter(function(x){ return x[0] !== id && x[0].indexOf('c:') !== 0; }).map(function(x){ return '<label style="display:flex;gap:10px;align-items:center;padding:9px 0"><input type="checkbox" style="width:22px;height:22px" data-s="' + esc(id) + '" data-o="' + esc(x[0]) + '"' + (sub.indexOf(x[0]) > -1 ? ' checked' : '') + '><span>' + esc(x[1]) + '</span></label>'; }).join('') : '') + '</div>'; }).join('') +
      (E.bar.length < 5 ? '<select id="barAdd" ' + B + '><option value="">＋ Bar me jodein…</option>' + all.filter(function(x){ return E.bar.indexOf(x[0]) < 0; }).map(function(x){ return '<option value="' + esc(x[0]) + '">' + esc(x[1]) + '</option>'; }).join('') + '</select>' : '') + '</div>';
  }
  function keep(){ E.bar = E.bar.filter(function(id){ return id.indexOf('c:') !== 0 || E.cats.some(function(c){ return 'c:' + c.id === id; }); }); save(catKey(), { cats: E.cats, hide: E.hide, bar: E.bar, sub: E.sub }); lastBar = lastTabs = lastSide = ''; draw(); drawEd(); }
  function openEd(){
    document.body.classList.add('cat-edit'); applyCats();
    var c = readCfg() || { hide: [] };
    E = { open: '', subOpen: '', sub: JSON.parse(JSON.stringify(c.sub || {})), bar: (c.bar || ['chat', 'profile']).slice(), cats: GROUPS.map(function(g){ return { id: g.id, lb: g.lb, em: g.em, ids: g.items.map(function(it){ return it[0]; }) }; }), hide: (c.hide || []).slice() };
    drawEd(); ed.style.display = 'block'; ed.scrollTop = 0;
  }
  function closeEd(){ document.body.classList.remove('cat-edit'); ed.style.display = 'none'; lastBar = lastTabs = lastSide = ''; draw(); }
  ed.addEventListener('change', function(e){
    var t = e.target, id = t.dataset.c;
    if (t.dataset.s){ var k = t.dataset.s, l = (E.sub[k] || []).filter(function(x){ return x !== t.dataset.o; }); if (t.checked) l.push(t.dataset.o); E.sub[k] = l; var sy = ed.scrollTop; keep(); ed.scrollTop = sy; return; }
    if (t.id === 'barAdd'){ if (t.value) E.bar.push(t.value); return keep(); }
    if (t.dataset.n !== undefined){ var v = t.value.trim(); if (v) E.cats[+t.dataset.n].lb = v; return keep(); }
    if (!id) return;
    E.cats.forEach(function(c){ c.ids = c.ids.filter(function(x){ return x !== id; }); });
    E.hide = E.hide.filter(function(x){ return x !== id; });
    if (t.checked) E.cats[+t.dataset.i].ids.push(id); else E.hide.push(id);
    var y = ed.scrollTop; keep(); ed.scrollTop = y;
  });
  ed.addEventListener('click', function(e){
    var b = e.target.closest('[data-a]'); if (!b) return;
    var a = b.dataset.a, i = +b.dataset.i, c = E.cats[i], y = ed.scrollTop;
    if (a === 'close') return closeEd();
    if (a === 'reset'){ try { localStorage.removeItem(catKey()); } catch (x) {} return closeEd(); }
    if (a === 'add'){
      var n = $('#catNew').value.trim(); if (!n){ $('#catNew').focus(); return; }
      var id = 'c' + Date.now(); E.cats.unshift({ id: id, lb: n, ids: [] }); E.open = id; y = 0;
    }
    if (a === 'sub') E.subOpen = E.subOpen === E.bar[i] ? '' : E.bar[i];
    if (a === 'bdel') E.bar.splice(i, 1);
    if (a === 'bup' && i) E.bar.splice(i - 1, 0, E.bar.splice(i, 1)[0]);
    if (a === 'pick') E.open = E.open === c.id ? '' : c.id;
    if (a === 'up' && i) E.cats.splice(i - 1, 0, E.cats.splice(i, 1)[0]);
    if (a === 'down' && i < E.cats.length - 1) E.cats.splice(i + 1, 0, E.cats.splice(i, 1)[0]);
    if (a === 'del'){ E.hide = E.hide.concat(c.ids); E.cats.splice(i, 1); }
    keep(); ed.scrollTop = y;
  });
  window.grpEditCats = openEd;

  /* ---------- left / right side bar (har user ke apne option) ---------- */
  var edge = {}, edgeOpen = '', pick = '';
  var SIDES = [['l', 'left', 'Left'], ['r', 'right', 'Right']];
  function sideKey(){ var m = me() || {}; return 'ks_edge_' + (m.username || m.id || ''); }
  function sideCfg(){ try { return JSON.parse(localStorage.getItem(sideKey())) || {}; } catch (e) { return {}; } }
  SIDES.forEach(function(d){
    var el = document.createElement('div'); el.id = 'edge_' + d[0];
    el.style.cssText = 'position:fixed;top:50%;transform:translateY(-50%);z-index:120;display:flex;align-items:center;' + (d[0] === 'l' ? 'left:0' : 'right:0;flex-direction:row-reverse');
    document.body.appendChild(el); edge[d[0]] = el;
    el.addEventListener('click', function(e){
      var b = e.target.closest('button'); if (!b) return;
      if (b.dataset.h){ edgeOpen = edgeOpen === d[0] ? '' : d[0]; return drawEdges(); }
      edgeOpen = ''; drawEdges();
      if (b.dataset.t === 'profile') go('profile'); else openItem(b.dataset.t);
    });
  });
  function noBarKey(){ var m = me() || {}; return 'ks_nobar_' + (m.username || m.id || ''); }
  function drawEdges(){
    var cfg = me() ? sideCfg() : {};
    SIDES.forEach(function(d){
      var list = (cfg[d[1]] || []).map(tabOf).filter(Boolean), el = edge[d[0]], round = d[0] === 'l' ? '0 12px 12px 0' : '12px 0 0 12px';
      var h = !list.length ? '' : (edgeOpen === d[0] ? '<div style="max-height:70vh;overflow:auto;background:var(--card,#fff);color:var(--ink,#111);border:1px solid #8884;border-radius:' + round + ';box-shadow:0 6px 24px #0004;padding:6px">' +
        list.map(function(it){ return '<button type="button" data-t="' + it[0] + '" style="display:block;width:78px;padding:8px 2px;border:0;background:none;color:inherit;font-size:11px"><span style="display:block;font-size:22px">' + (it[0] === 'profile' ? '👤' : iconHtml(it[0])) + '</span>' + esc(it[1]) + '</button>'; }).join('') + '</div>' : '') +
        '<button type="button" data-h="1" aria-label="' + d[2] + ' side bar" style="width:16px;height:64px;padding:0;border:0;border-radius:' + round + ';background:var(--brand,#7c3aed);color:#fff;opacity:.85">' + ((d[0] === 'l') === (edgeOpen === d[0]) ? '‹' : '›') + '</button>';
      if (el._h !== h){ el.innerHTML = h; el._h = h; }
    });
  }
  function openSide(k, label){                // Profile se: is side bar me kaunse option
    pick = k; var cfg = sideCfg(), on = cfg[k] || [], list = [['profile', 'Profile']];
    DEF.forEach(function(g){ g.items.forEach(function(it){ if (avail(it[0])) list.push(it); }); });
    var box = document.createElement('div');
    box.style.cssText = 'position:fixed;inset:0;z-index:300;overflow:auto;background:var(--bg,#fff);color:var(--ink,#111);padding:calc(14px + env(safe-area-inset-top)) 16px calc(30px + env(safe-area-inset-bottom))';
    box.innerHTML = '<h3>' + label + ' side bar</h3><p>Jo option chahiye us par tick karein.</p><button type="button" class="btn" style="width:100%">✅ Ho gaya</button>' +
      list.map(function(it){ return '<label style="display:flex;gap:12px;align-items:center;padding:11px 0"><input type="checkbox" style="width:22px;height:22px" value="' + it[0] + '"' + (on.indexOf(it[0]) > -1 ? ' checked' : '') + '><span>' + esc(it[1]) + '</span></label>'; }).join('');
    document.body.classList.add('cat-edit'); document.body.appendChild(box);
    box.addEventListener('change', function(e){
      var c = sideCfg(), v = e.target.value, l = (c[pick] || []).filter(function(x){ return x !== v; });
      if (e.target.checked) l.push(v); c[pick] = l; save(sideKey(), c); drawEdges();
    });
    box.querySelector('button').onclick = function(){ box.remove(); document.body.classList.remove('cat-edit'); drawEdges(); };
  }

  function itemsOf(g){ return g.items.filter(function(it){ return avail(it[0]); }); }
  function visibleGroups(){
    var m = me(); if (!m) return [];
    return GROUPS.filter(function(g){ return (!g.admin || m.role === 'admin') && itemsOf(g).length; });
  }
  function curItem(){
    var v = ''; try { v = S.view || ''; if (v === 'deploy') v = DEP.tab || 'deploy'; } catch (e) {}
    return v;
  }
  function groupOf(id){ for (var i = 0; i < GROUPS.length; i++) for (var j = 0; j < GROUPS[i].items.length; j++) if (GROUPS[i].items[j][0] === id) return GROUPS[i]; return null; }

  /* ---------- go ---------- */
  function openItem(id){
    var m = me(); if (!m) return;
    if (id === 'deploy'){ try { DEP.tab = 'deploy'; } catch (e) {} go('deploy'); }
    else if ((id === 'version' || id === 'updates') && m.primary){ go('deploy'); if (typeof depTab === 'function') depTab(id); }
    else go(id);
    setTimeout(function(){ if (window.grpRedraw) grpRedraw(); }, 0);
  }
    /* ---------- the bars ---------- */
  var bar = document.createElement('nav'); bar.id = 'grpBar'; bar.setAttribute('aria-label', 'Main');
  var tabs = document.createElement('div'); tabs.id = 'grpTabs'; tabs.className = 'hidden'; tabs.setAttribute('role', 'tablist');
  var top = document.createElement('div'); top.id = 'grpTop';          // sticky header: global search + sub-tabs
  top.appendChild(tabs);
  document.body.appendChild(bar);
  main.insertBefore(top, main.firstChild);

  function load(k){ try { var a = JSON.parse(localStorage.getItem(k) || '[]'); return Array.isArray(a) ? a : []; } catch (e) { return []; } }
  function save(k, a){ try { localStorage.setItem(k, JSON.stringify(a)); } catch (e) {} }
  function uk(k){ var m = me() || {}; return k + '_' + (m.username || m.id || ''); }

  var sheet = document.createElement('div'); sheet.id = 'grpAll'; sheet.className = 'hidden';
  sheet.innerHTML = '<div class="ga-top"><input id="gaQ" type="search" placeholder="🔍 Option dhundo…" autocomplete="off"><button type="button" class="ga-x" aria-label="Close">✕</button></div><div class="ga-body"></div>';
  document.body.appendChild(sheet);
  var side = document.createElement('div'); side.id = 'grpSide'; nav.parentNode.insertBefore(side, nav);
  var mode = 'all';

  function byId(id){ var g = groupOf(id); if (!g || !avail(id) || (g.admin && (me() || {}).role !== 'admin')) return null; return g.items.filter(function(it){ return it[0] === id; })[0]; }
  function listOf(k){ return load(uk(k)).map(byId).filter(Boolean); }
  function drawSheet(){
    var g = visibleGroups().filter(function(x){ return 'c:' + x.id === mode; })[0];
    $('.ga-body', sheet).innerHTML = '<button type="button" class="btn" style="width:100%" data-cats>✏️ Badlein</button>' + (g ? '<h4>' + g.em + ' ' + esc(g.lb) + '</h4><div class="ga-grid">' +
      itemsOf(g).map(function(it){ return '<div class="ga-tile"><button type="button" class="ga-go" data-t="' + it[0] + '"><span class="ga-ic">' + iconHtml(it[0]) + '</span><span>' + esc(it[1]) + '</span></button></div>'; }).join('') + '</div>' : '');
  }
  function showSheet(m){ mode = m; $('#gaQ').value = ''; $('.ga-top input', sheet).style.visibility = 'hidden'; drawSheet(); sheet.classList.remove('hidden'); sheet.scrollTop = 0; lastBar = ''; draw(); }
  function hideSheet(){ if (sheet.classList.contains('hidden')) return false; sheet.classList.add('hidden'); lastBar = ''; draw(); return true; }
  sheet.addEventListener('input', function(){ sheet.classList.add('typing'); drawSheet(); });
  sheet.addEventListener('click', function(e){
    if (e.target.closest('[data-cats]')){ hideSheet(); openEd(); return; }
    if (e.target.closest('.ga-x')){ hideSheet(); return; }
    var b = e.target.closest('[data-t]'); if (b){ hideSheet(); openItem(b.dataset.t); }
  });
  sheet.addEventListener('animationend', function(e){ if (e.target === sheet) sheet.classList.remove('typing'); });
  var prevClose = window.bbCloseTop;
  window.bbCloseTop = function(){ return hideSheet() || (prevClose ? prevClose() : false); };
  document.addEventListener('keydown', function(e){ if (e.key === 'Escape') hideSheet(); });

  /* computer: left sidebar with collapsible categories */
  var lastSide = '';
  function drawSide(cur){
    var shut = load('ks_side_shut');
    var h = visibleGroups().map(function(g){
      var open = shut.indexOf(g.id) < 0;
      return '<button type="button" class="gs-cat" data-c="' + g.id + '" aria-expanded="' + open + '">' + esc(g.lb) + '<i>›</i></button>' +
        (open ? itemsOf(g).map(function(it){ return '<button type="button" class="gs-item' + (it[0] === cur ? ' on' : '') + '" data-t="' + it[0] + '"><span>' + iconHtml(it[0]) + '</span>' + esc(it[1]) + (it[0] === 'chat' ? chatBadge() : '') + '</button>'; }).join('') : '');
    }).join('');
    if (h !== lastSide){ side.innerHTML = h; lastSide = h; }
  }
  side.addEventListener('click', function(e){
    var c = e.target.closest('[data-c]');
    if (c){ var a = load('ks_side_shut'), i = a.indexOf(c.dataset.c); if (i > -1) a.splice(i, 1); else a.push(c.dataset.c); save('ks_side_shut', a); draw(); return; }
    var b = e.target.closest('[data-t]'); if (b) openItem(b.dataset.t);
  });

  function chatBadge(){
    var cb = $('#chatBadge'); if (!cb || cb.classList.contains('hidden')) return '';
    var t = cb.textContent.trim(); return t && t !== '0' ? '<em>' + esc(t) + '</em>' : '';
  }
  function iconHtml(id){
    var b = navBtn(id), i = b && b.querySelector('.ico'); if (!i) return '•';
    return i.querySelector('img') ? i.innerHTML : esc(i.textContent || '•');
  }
  var lastBar = '', lastTabs = '', ctx = '';
  function anyItem(id){ var f = null; DEF.forEach(function(g){ g.items.forEach(function(it){ if (it[0] === id) f = it; }); }); return f && avail(id) ? f : null; }
  function tabOf(id){ return id === 'profile' ? ['profile', 'Profile'] : anyItem(id); }
  function inside(barId){                      // is bar button ke andar kaunse options (upar tabs)
    var cfg = readCfg() || {}, ids;
    if (barId.indexOf('c:') === 0){ var g = visibleGroups().filter(function(x){ return 'c:' + x.id === barId; })[0]; ids = g ? itemsOf(g).map(function(it){ return it[0]; }) : []; }
    else ids = [barId].concat((cfg.sub || {})[barId] || []);
    return ids.filter(tabOf);
  }
  function barItem(id){                        // [naam, icon] ya null (jo is user ko allowed nahi)
    if (id === 'profile') return ['Profile', ICON.user];
    if (id === 'chat') return avail('chat') ? ['Chat', ICON.chat] : null;
    if (id.indexOf('c:') === 0){ var g = visibleGroups().filter(function(x){ return 'c:' + x.id === id; })[0]; return g ? [g.lb, g.em] : null; }
    var it = anyItem(id); return it ? [it[1], iconHtml(id)] : null;
  }
  function draw(){
    applyCats(); drawEdges();
    document.body.classList.toggle('nobar', !!me() && localStorage.getItem(noBarKey()) === '1');
    var gs = visibleGroups(), cur = curItem(), cg = groupOf(cur), h = '', badge = chatBadge();
    var open = sheet.classList.contains('hidden') ? '' : mode;
    var cfg = readCfg(), n = 0;
    if (ctx && inside(ctx).indexOf(cur) < 0) ctx = '';
    if (!ctx) ctx = ((cfg && cfg.bar) || []).filter(function(id){ return inside(id).length > 1 && inside(id).indexOf(cur) > -1; })[0] || '';
    ((cfg && cfg.bar) || ['chat', 'profile']).forEach(function(id){
      var x = barItem(id); if (!x) return;
      var on = ctx ? ctx === id : cur === id;
      h += '<button type="button" style="--k:' + (n++) + '" data-g="' + esc(id) + '" class="' + (on ? 'on' : '') + '"><span class="bi">' + x[1] + (id === 'chat' ? badge : '') + '</span><small>' + esc(x[0]) + '</small></button>';
    });
    if (me() && (!cfg || !cfg.bar || !n)) h = '<button type="button" data-g="add"><span class="bi">＋</span><small>Jodo</small></button>' + h;
    if (me() && !n) h += '<button type="button" data-g="profile"><span class="bi">' + ICON.user + '</span><small>Profile</small></button>';   // bar kabhi khali nahi
    if (h !== lastBar){ bar.innerHTML = h; lastBar = h; }
    bar.dataset.n = bar.children.length;
    drawSide(cur);
    var pv = $('#view');
    if (cur === 'profile' && pv && !pv.querySelector('#catBtn')){
      var cb2 = document.createElement('button'); cb2.id = 'catBtn'; cb2.type = 'button'; cb2.className = 'btn'; cb2.textContent = '🗂️ Meri Categories'; cb2.style.cssText = 'width:100%;margin-bottom:12px';
      cb2.onclick = openEd; pv.insertBefore(cb2, pv.firstChild);
      var nb = document.createElement('button'); nb.type = 'button'; nb.className = 'btn'; nb.id = 'noBarBtn'; nb.style.cssText = 'width:100%;margin-bottom:12px';
      var label = function(){ nb.textContent = localStorage.getItem(noBarKey()) === '1' ? '⬆ Neeche ka bar wapas lao' : '✕ Neeche ka bar hatao'; };
      nb.onclick = function(){ localStorage.setItem(noBarKey(), localStorage.getItem(noBarKey()) === '1' ? '0' : '1'); label(); draw(); }; label(); pv.insertBefore(nb, cb2.nextSibling);
      SIDES.slice().reverse().forEach(function(d){
        var sb = document.createElement('button'); sb.type = 'button'; sb.className = 'btn'; sb.id = 'sideBtn_' + d[0]; sb.textContent = (d[0] === 'l' ? '◀ ' : '▶ ') + d[2] + ' side bar'; sb.style.cssText = 'width:100%;margin-bottom:12px';
        sb.onclick = function(){ openSide(d[1], d[2]); }; pv.insertBefore(sb, cb2.nextSibling);
      });
    }
    var vw = $('#view'); if (vw && vw.dataset.ga !== cur){ vw.dataset.ga = cur; vw.classList.remove('ga-enter'); void vw.offsetWidth; vw.classList.add('ga-enter'); setTimeout(function(){ vw.classList.remove('ga-enter'); }, 260); }
    if (cur && byId(cur)){ var rc = load(uk('ks_recent')); if (rc[0] !== cur) save(uk('ks_recent'), [cur].concat(rc.filter(function(x){ return x !== cur; })).slice(0, 6)); }

    var th = '', list = ctx ? inside(ctx).map(tabOf) : (cg && gs.indexOf(cg) > -1) ? itemsOf(cg) : [];
    if (list.length > 1) list.forEach(function(it){
      th += '<button type="button" role="tab" data-t="' + it[0] + '" class="' + (it[0] === cur ? 'on' : '') + '" aria-selected="' + (it[0] === cur) + '"><span class="ti">' + iconHtml(it[0]) + '</span>' + esc(it[1]) + (it[0] === 'chat' ? chatBadge() : '') + '</button>';
    });
    if (th !== lastTabs){
      var keep = tabs.scrollLeft; tabs.innerHTML = th; lastTabs = th; tabs.scrollLeft = keep;
    }
    tabs.classList.toggle('hidden', !th);
    var on = tabs.querySelector('button.on');
    if (on && tabs.dataset.seen !== cur){ tabs.dataset.seen = cur; try { on.scrollIntoView({ inline: 'center', block: 'nearest' }); } catch (e) {} }
    document.body.classList.toggle('has-grptabs', !!th);
    syncVars(); drawMe();
  }

  /* the old bar's design (size / font / colours, "My layout") keeps working: copy its CSS variables */
  function syncVars(){
    var old = $('#btmBar'); if (!old) return;
    ['--bb-s', '--bb-fs', '--bb-ic', '--bb-r', '--bb-bg', '--bb-tx', '--bb-on'].forEach(function(k){
      var v = old.style.getPropertyValue(k); if (v) bar.style.setProperty(k, v); else bar.style.removeProperty(k);
    });
    bar.classList.toggle('nolab', old.classList.contains('nolab'));
    var on = old.style.getPropertyValue('--bb-on');
    if (on) tabs.style.setProperty('--bb-on', on); else tabs.style.removeProperty('--bb-on');
  }

  /* ---------- Profile: round picture button in the top bar (long-press = switch user) ---------- */
  var meBtn = document.createElement('button'); meBtn.type = 'button'; meBtn.id = 'grpMe'; meBtn.setAttribute('aria-label', 'Profile');
  var meHtml = '';
  function placeMe(){
    var act = $('.topbar .actions'); if (act && meBtn.parentNode !== act) act.insertBefore(meBtn, act.firstChild);
  }
  function drawMe(){
    placeMe();
    var m = me() || {}, src = '', nm = (m.name || m.username || 'U').trim().charAt(0).toUpperCase() || 'U';
    try { if (m.id && typeof avSrc === 'function') src = avSrc(m.id) || ''; } catch (e) {}
    var h = src ? '<span style="background-image:url(&quot;' + esc(src) + '&quot;)"></span>' : '<span>' + esc(nm) + '</span>';
    if (h !== meHtml){ meBtn.innerHTML = h; meHtml = h; }
    var v = ''; try { v = S.view; } catch (e) {}
    meBtn.classList.toggle('on', v === 'profile');
  }
  var lp = null, lpFired = false;
  meBtn.addEventListener('pointerdown', function(){
    lpFired = false; clearTimeout(lp);
    lp = setTimeout(function(){ lpFired = true; try { if (navigator.vibrate) navigator.vibrate(25); } catch (e) {} if (window.bbSwitch) bbSwitch(); }, 520);
  });
  ['pointerup', 'pointercancel', 'pointerleave'].forEach(function(n){ meBtn.addEventListener(n, function(){ clearTimeout(lp); }); });
  meBtn.addEventListener('contextmenu', function(e){ e.preventDefault(); });
  meBtn.addEventListener('click', function(){ if (lpFired){ lpFired = false; return; } if (typeof go === 'function') go('profile'); });

  bar.addEventListener('click', function(e){
    var b = e.target.closest('[data-g]'); if (!b) return; var id = b.dataset.g;
    if (id === 'add') return openEd();
    hideSheet(); var list = inside(id); if (!list.length) return;
    ctx = list.length > 1 ? id : '';
    if (list[0] === 'profile') go('profile'); else openItem(list[0]);
    run();
  });
  tabs.addEventListener('click', function(e){ var b = e.target.closest('[data-t]'); if (!b) return; if (b.dataset.t === 'profile') go('profile'); else openItem(b.dataset.t); });

  /* redraw when the menu, the page or the chat badge changes */
  var t = 0, run = function(){ cancelAnimationFrame(t); t = requestAnimationFrame(draw); };
  new MutationObserver(run).observe(nav, { attributes: true, subtree: true, attributeFilter: ['class'], childList: true });
  var cb = $('#chatBadge'); if (cb) new MutationObserver(run).observe(cb, { attributes: true, childList: true, characterData: true, subtree: true });
  var v = $('#view'); if (v) new MutationObserver(run).observe(v, { childList: true });
  var old = $('#btmBar'); if (old) new MutationObserver(run).observe(old, { attributes: true, attributeFilter: ['style', 'class'] });
  new MutationObserver(run).observe(app, { attributes: true, attributeFilter: ['class'] });
  window.grpRedraw = run;
  window.grpOpen = openItem;                                              // used by the global search
  window.grpPages = function(){ var o = []; visibleGroups().forEach(function(g){ itemsOf(g).forEach(function(it){ o.push({ id: it[0], lb: it[1], g: g.lb }); }); }); return o; };
  draw();
})();
