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
    { id: 'money', lb: 'Paisa', ic: 'wallet', em: '💰', items: [['expenses', 'Expenses'], ['lic', 'LIC'], ['stocks', 'Stocks'], ['pay', 'Plans & Payments']] },
    { id: 'talk', lb: 'Communication', ic: 'chat', em: '💬', items: [['chat', 'Chat'], ['whatsapp', 'WhatsApp'], ['telegram', 'Telegram'], ['mail', 'Mail']] },
    { id: 'vault', lb: 'Saved', ic: 'lock', em: '🔐', items: [['passwords', 'Passwords'], ['links', 'Links'], ['websites', 'Websites']] },
    { id: 'tools', lb: 'Tools', ic: 'grid', em: '🧰', items: [['aitab', 'AI'], ['pic2pdf', 'Pic2PDF'], ['pdf2pics', 'PDF2Pics'], ['ftp', 'FTP'], ['statuses', 'Status Saver'], ['youtube', 'YouTube'], ['ytdl', 'YT Download']] },
    { id: 'admin', lb: 'Admin', ic: 'shield', em: '⚙️', admin: true, items: [['logins', 'Logins'], ['deploy', 'Deploy'], ['updates', 'Updates'], ['version', 'Version'], ['config', 'Config'], ['settings', 'Settings']] }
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
    if (b.classList.contains('th-off')) return false;                      // hidden by the user in Appearance › menu
    if (m.primary && (id === 'version' || id === 'updates')) return true;   // for the main admin these two live inside Deploy (nav buttons are hidden)
    return !b.classList.contains('hidden');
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
  function tiles(list, fav){
    return '<div class="ga-grid">' + list.map(function(it, i){
      var on = fav.indexOf(it[0]) > -1;
      return '<div class="ga-tile" style="--i:' + Math.min(i, 8) + '"><button type="button" class="ga-go" data-t="' + it[0] + '"><span class="ga-ic">' + iconHtml(it[0]) + '</span><span>' + esc(it[1]) + '</span></button>' +
        '<button type="button" class="ga-star' + (on ? ' on' : '') + '" data-star="' + it[0] + '" aria-label="Favourite" aria-pressed="' + on + '">' + (on ? '★' : '☆') + '</button></div>';
    }).join('') + '</div>';
  }
  function section(title, list, fav){ return list.length ? '<h4>' + title + '</h4>' + tiles(list, fav) : ''; }
  function drawSheet(){
    var q = $('#gaQ').value.trim().toLowerCase(), fav = load(uk('ks_fav')), h = '';
    if (!q) h += section('⭐ Favourites', listOf('ks_fav'), fav);
    if (mode === 'fav'){ if (!h) h = '<p class="ga-empty">Abhi koi favourite nahi. “Sab Options” me ☆ dabao.</p>'; }
    else {
      if (!q) h += section('🕘 Recent', listOf('ks_recent').slice(0, 4), fav);
      visibleGroups().forEach(function(g){
        h += section(g.em + ' ' + esc(g.lb), itemsOf(g).filter(function(it){ return !q || (it[1] + ' ' + g.lb).toLowerCase().indexOf(q) > -1; }), fav);
      });
    }
    $('.ga-body', sheet).innerHTML = h || '<p class="ga-empty">Kuch nahi mila</p>';
  }
  function showSheet(m){ mode = m; $('#gaQ').value = ''; $('.ga-top input', sheet).style.visibility = m === 'fav' ? 'hidden' : ''; drawSheet(); sheet.classList.remove('hidden'); sheet.scrollTop = 0; lastBar = ''; draw(); }
  function hideSheet(){ if (sheet.classList.contains('hidden')) return false; sheet.classList.add('hidden'); lastBar = ''; draw(); return true; }
  sheet.addEventListener('input', function(){ sheet.classList.add('typing'); drawSheet(); });
  sheet.addEventListener('click', function(e){
    var st = e.target.closest('[data-star]');
    if (st){
      var id = st.dataset.star, f = load(uk('ks_fav')), i = f.indexOf(id);
      if (i > -1) f.splice(i, 1); else if (f.length >= 6){ try { toast('Sirf 6 favourites rakh sakte ho', true); } catch (x) {} return; } else f.push(id);
      var y = sheet.scrollTop; sheet.classList.add('typing'); save(uk('ks_fav'), f); drawSheet(); sheet.scrollTop = y; return;
    }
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
  var lastBar = '', lastTabs = '';
  function draw(){
    var gs = visibleGroups(), cur = curItem(), cg = groupOf(cur), h = '', badge = chatBadge();
    var open = sheet.classList.contains('hidden') ? '' : mode;
    [['dashboard', 'Home', ICON.sun], ['fav', 'Favourites', ICON.star], ['all', 'Sab Options', ICON.grid], ['chat', 'Chat', ICON.chat], ['profile', 'Profile', ICON.user]].forEach(function(x, k){
      var id = x[0];
      if (!gs.length || (id === 'chat' && !avail('chat')) || (id === 'dashboard' && !avail('dashboard'))) return;
      var on = open ? open === id : cur === id;
      h += '<button type="button" style="--k:' + k + '" data-g="' + id + '" class="' + (on ? 'on' : '') + '"><span class="bi">' + x[2] + (id === 'chat' ? badge : '') + '</span><small>' + x[1] + '</small></button>';
    });
    if (h !== lastBar){ bar.innerHTML = h; lastBar = h; }
    bar.dataset.n = bar.children.length;
    drawSide(cur);
    var vw = $('#view'); if (vw && vw.dataset.ga !== cur){ vw.dataset.ga = cur; vw.classList.remove('ga-enter'); void vw.offsetWidth; vw.classList.add('ga-enter'); setTimeout(function(){ vw.classList.remove('ga-enter'); }, 260); }
    if (cur && byId(cur)){ var rc = load(uk('ks_recent')); if (rc[0] !== cur) save(uk('ks_recent'), [cur].concat(rc.filter(function(x){ return x !== cur; })).slice(0, 6)); }

    var th = '', list = (cg && gs.indexOf(cg) > -1) ? itemsOf(cg) : [];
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
    if (id === 'fav' || id === 'all'){ if (!sheet.classList.contains('hidden') && mode === id) hideSheet(); else showSheet(id); return; }
    hideSheet(); if (id === 'profile') go('profile'); else openItem(id);
  });
  tabs.addEventListener('click', function(e){ var b = e.target.closest('[data-t]'); if (b) openItem(b.dataset.t); });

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
