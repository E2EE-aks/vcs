/* KS · Panel tab  (Dashboard ke bagal me) — saare tabs ka chhota (compact) dashboard ek jagah.
   Niche chips me option: Sab / Attendance / Expenses / Work / LIC / VCS / Records / Everyday / Passwords / Links / Rack / Time Table.
   Jis ka dashboard dekhna hai uska chip dabao -> upar uska compact summary; "Open →" se pura tab khulta hai.
   Pure add-on: S.d (app.js ka data) padhta hai; Records / Everyday ka data apne server actions (recGet / evGet) se. Kuch bhi save nahi karta. */
(function(){
  'use strict';
  var $ = function(s, r){ return (r || document).querySelector(s); };
  var esc = function(v){ return String(v == null ? '' : v).replace(/[&<>"']/g, function(c){ return { '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[c]; }); };
  var D = { f:'all', rec:null, ev:null, loadingRec:false, loadingEv:false, user:'' };
  var FK = 'ks_panel_f';
  try { var sv = localStorage.getItem(FK); if (sv) D.f = sv; } catch(e){}

  try { TITLES.panel = ['Panel', 'Sab tabs ka dashboard ek jagah']; } catch(e){}
  try { NAV_GRP.panel = 'Overview'; } catch(e){}
  try { SECT.panel = null; delete SECT.panel; } catch(e){}

  function ready(){ try { return typeof S !== 'undefined' && !!S.token && !!S.d; } catch(e){ return false; } }
  function onView(){ try { return S.view === 'panel'; } catch(e){ return false; } }
  function userKey(){ try { return String((S.me && (S.me.username || S.me.id || S.me.name)) || '') + '|' + String(S.as || ''); } catch(e){ return ''; } }
  function p2(n){ return (n < 10 ? '0' : '') + n; }
  function today(){ var n = new Date(); return n.getFullYear() + '-' + p2(n.getMonth() + 1) + '-' + p2(n.getDate()); }
  function dayN(s){ var a = String(s || '').split('-'); return a.length === 3 ? Math.round(Date.UTC(+a[0], +a[1] - 1, +a[2]) / 86400000) : NaN; }
  function inr(n){ return '₹' + Number(n || 0).toLocaleString('en-IN', { maximumFractionDigits: 0 }); }
  function perm(k){ try { return (perms()[k] || 'none') !== 'none'; } catch(e){ return true; } }
  function navOn(id){ var b = document.querySelector('#nav [data-v="' + id + '"]'); return !!b && !b.classList.contains('hidden') && !b.classList.contains('th-off'); }

  /* ---------- tiny building blocks ---------- */
  function tile(l, v, cls, h){ return '<div class="pn-t ' + (cls || '') + '"><div class="pn-l">' + esc(l) + '</div><div class="pn-v">' + v + '</div>' + (h ? '<div class="pn-h">' + esc(h) + '</div>' : '') + '</div>'; }
  function head(ic, name, id){ return '<div class="pn-hd"><b>' + ic + ' ' + esc(name) + '</b>' + (id ? '<button type="button" class="pn-open" data-go="' + id + '">Open →</button>' : '') + '</div>'; }
  function rows(list){ return list.length ? '<div class="pn-rows">' + list.join('') + '</div>' : ''; }
  function row(a, b){ return '<div class="pn-r"><span>' + a + '</span><b>' + (b || '') + '</b></div>'; }
  function empty(t){ return '<div class="pn-e">' + esc(t) + '</div>'; }
  function loadingBox(t){ return '<div class="pn-e">' + esc(t || 'Load ho raha hai…') + '</div>'; }

  function retry(k){ return '<div class="pn-e">Load nahi ho paya. <button type="button" class="pn-open" data-retry="' + k + '">Dobara try karein</button></div>'; }

  /* ---------- the sections ---------- */
  var SEC = [
    { id:'attendance', ic:'🗓️', lb:'Attendance', ok:function(){ return perm('att') && navOn('attendance'); }, html:function(){
      var s = cfg(), now = new Date(), m = now.getMonth() + 1, d = now.getDate(), inY = now.getFullYear() === +s.year;
      var cur = inY ? ((S.d.attendance[m] || {})[d] || '') : '', sm = smap();
      var ms = monthStats(inY ? m : 1), ys = yearStats();
      return head('🗓️', 'Attendance', 'attendance') + '<div class="pn-g">' +
        tile('Aaj', cur ? esc((sm[cur] || {}).label ? (sm[cur].label + '').replace(/\s*\(.*\)/, '') : cur) : 'Not marked', cur === 'P' ? 'good' : cur === 'A' ? 'bad' : 'warn') +
        tile('Present (month)', ms.P, 'good') + tile('Absent (month)', ms.A, 'bad') + tile('Week-off', ms.W) +
        tile('Paid days', ms.paid, '', 'is mahine') + tile('Kamayi (month)', esc(fm(ms.earned))) +
        tile('Present (saal)', ys.P, 'good') + tile('Absent (saal)', ys.A, 'bad') + '</div>';
    } },
    { id:'expenses', ic:'💸', lb:'Expenses', ok:function(){ return perm('exp') && navOn('expenses'); }, html:function(){
      var t = today(), ym = t.slice(0, 7), inc = 0, out = 0, ti = 0, to = 0, cnt = 0, by = {};
      (S.d.expenses || []).forEach(function(x){
        var isI = catType(x.category) === 'Income', a = +x.amount || 0;
        if (x.date === t){ cnt++; if (isI) ti += a; else to += a; }
        if (String(x.date || '').slice(0, 7) === ym){ if (isI) inc += a; else { out += a; by[x.category] = (by[x.category] || 0) + a; } }
      });
      var top = Object.keys(by).sort(function(a, b){ return by[b] - by[a]; }).slice(0, 4).map(function(k){ return row(esc(k), esc(fm(by[k]))); });
      return head('💸', 'Expenses', 'expenses') + '<div class="pn-g">' +
        tile('Aaj kharch', esc(fm(to)), 'bad', cnt + ' entries') + tile('Aaj income', esc(fm(ti)), 'good') +
        tile('Month kharch', esc(fm(out)), 'bad') + tile('Month income', esc(fm(inc)), 'good') +
        tile('Month bacha', esc(fm(inc - out)), inc - out >= 0 ? 'good' : 'bad') + '</div>' +
        (top.length ? '<div class="pn-sub">Top kharch (is mahine)</div>' + rows(top) : '');
    } },
    { id:'work', ic:'🛠️', lb:'Work', ok:function(){ return perm('work') && navOn('work'); }, html:function(){
      var t = today(), ym = t.slice(0, 7), w = S.d.work || [], td = w.filter(function(x){ return x.date === t; }),
          mo = w.filter(function(x){ return String(x.date || '').slice(0, 7) === ym; });
      var last = w.slice().sort(function(a, b){ return a.date < b.date ? 1 : a.date > b.date ? -1 : 0; }).slice(0, 4).map(function(x){ return row(esc(x.name || '—'), esc(x.date || '')); });
      return head('🛠️', 'Work', 'work') + '<div class="pn-g">' + tile('Aaj', td.length, 'good', 'entries') + tile('Is mahine', mo.length) + tile('Total', w.length) + '</div>' +
        (last.length ? '<div class="pn-sub">Latest</div>' + rows(last) : empty('Abhi koi work entry nahi'));
    } },
    { id:'lic', ic:'🛡️', lb:'LIC', ok:function(){ return perm('lic') && navOn('lic'); }, html:function(){
      var all = S.d.lic || [], now = Date.now(), r7 = 0, r30 = 0, mat = 0, done = 0, tot = 0, soon = [];
      all.forEach(function(x){
        if (!x.endDate || new Date(x.endDate + 'T23:59:59').getTime() > now) tot += licYearly(x);
        if (x.endDate){ var e = new Date(x.endDate + 'T23:59:59').getTime(); if (e <= now) done++; else if (e - now <= 30 * 86400000) mat++; }
        var rn = licRenewInfo(x); if (rn.due){ if (rn.days <= 7) r7++; if (rn.days <= 30){ r30++; soon.push({ x:x, rn:rn }); } }
      });
      soon.sort(function(a, b){ return a.rn.days - b.rn.days; });
      return head('🛡️', 'LIC', 'lic') + '<div class="pn-g">' + tile('Policies', all.length) + tile('Renewal ≤7 din', r7, r7 ? 'bad' : '') + tile('Renewal ≤30 din', r30, r30 ? 'warn' : '') +
        tile('Maturing ≤30 din', mat, mat ? 'warn' : '') + tile('Matured', done) + tile('Saalana premium', inr(tot), '', 'chalu policies') + '</div>' +
        (soon.length ? '<div class="pn-sub">Jaldi due</div>' + rows(soon.slice(0, 5).map(function(o){ return row(esc(o.x.name || o.x.policyNo || 'Policy') + (o.x.amount ? ' · ' + inr(o.x.amount) : ''), esc(o.rn.text)); })) : '');
    } },
    { id:'vcs', ic:'📋', lb:'VCS', ok:function(){ return perm('vcs') && navOn('vcs'); }, html:function(){
      var a = S.d.vcs || [], c = function(s){ return a.filter(function(x){ return x.status === s; }).length; };
      var op = a.filter(function(x){ return x.status !== 'Closed'; }).slice(0, 4).map(function(x){ return row(esc(x.customer || x.name || x.title || 'Complaint'), esc(x.status || '')); });
      return head('📋', 'VCS Complaint', 'vcs') + '<div class="pn-g">' + tile('Open', c('Open'), c('Open') ? 'bad' : '') + tile('Pending', c('Pending'), c('Pending') ? 'warn' : '') + tile('Closed', c('Closed'), 'good') + tile('Total', a.length) + '</div>' +
        (op.length ? '<div class="pn-sub">Abhi chal rahe</div>' + rows(op) : '');
    } },
    { id:'records', ic:'🧾', lb:'Records', ok:function(){ return navOn('records'); }, html:function(){
      loadRec(); var R = D.rec; if (!R) return head('🧾', 'Records', 'records') + loadingBox();
      if (R.err) return head('🧾', 'Records', 'records') + retry('rec');
      var t = today(), n = dayN(t), items = R.items || [], exp = items.filter(function(x){ return x.cat !== 'petrol' && x.exp; }).map(function(x){ return { x:x, d:dayN(x.exp) - n }; }).filter(function(o){ return !isNaN(o.d); }).sort(function(a, b){ return a.d - b.d; });
      var live = exp.filter(function(o){ return o.d >= 0; }), gone = exp.filter(function(o){ return o.d < 0; }), soon = live.filter(function(o){ return o.d <= 7; });
      var fills = items.filter(function(x){ return x.cat === 'petrol'; });
      return head('🧾', 'Records', 'records') + '<div class="pn-g">' + tile('Chal rahe', live.length, 'good') + tile('≤7 din me expire', soon.length, soon.length ? 'warn' : '') + tile('Expire ho gaye', gone.length, gone.length ? 'bad' : '') + tile('Petrol fills', fills.length) + '</div>' +
        (live.length ? '<div class="pn-sub">Pehle expire hone wale</div>' + rows(live.slice(0, 4).map(function(o){ return row(esc(o.x.title || 'Record'), o.d === 0 ? 'aaj' : o.d === 1 ? 'kal' : o.d + ' din'); })) : '');
    } },
    { id:'everyday', ic:'✅', lb:'Everyday', ok:function(){ return navOn('everyday'); }, html:function(){
      loadEv(); var E = D.ev; if (!E) return head('✅', 'Everyday Task', 'everyday') + loadingBox();
      if (E.err) return head('✅', 'Everyday Task', 'everyday') + retry('ev');
      var t = today(), h = E.hist[t] || {}, ans = Object.keys(h).length, yes = Object.keys(h).filter(function(k){ return h[k] === 'y' || h[k] === 'yes' || h[k] === 1 || h[k] === true; }).length;
      return head('✅', 'Everyday Task', 'everyday') + '<div class="pn-g">' + tile('Total tasks', E.tasks.length) + tile('Aaj jawab diya', ans, ans ? 'good' : '') + tile('Aaj Yes', yes, 'good') + tile('Aaj No', Math.max(0, ans - yes), ans - yes > 0 ? 'bad' : '') + '</div>';
    } },
    { id:'timetable', ic:'⏱️', lb:'Time Table', ok:function(){ return perm('tt') && navOn('timetable'); }, html:function(){
      var tt = S.d.timetable || {}, k = Object.keys(tt), td = tt[today()] || {}, n = Object.keys(td).length;
      return head('⏱️', 'Time Table', 'timetable') + '<div class="pn-g">' + tile('Aaj ke slots', n, n ? 'good' : '') + tile('Din bhare', k.length) + tile('Categories', (S.d.ttCats || []).length) + '</div>';
    } },
    { id:'passwords', ic:'🔑', lb:'Passwords', ok:function(){ return perm('pw') && navOn('passwords'); }, html:function(){
      return head('🔑', 'Passwords', 'passwords') + '<div class="pn-g">' + tile('Saved logins', (S.d.passwords || []).length) + '</div>';
    } },
    { id:'links', ic:'🔗', lb:'Links', ok:function(){ return perm('link') && navOn('links'); }, html:function(){
      return head('🔗', 'Links', 'links') + '<div class="pn-g">' + tile('Saved links', (S.d.links || []).length) + '</div>';
    } },
    { id:'rack', ic:'📦', lb:'Rack', ok:function(){ return perm('rack') && navOn('rack'); }, html:function(){
      var d = (S.d.rackCfg && S.d.rackCfg.data) || {};
      return head('📦', 'Rack Mapping', 'rack') + '<div class="pn-g">' + tile('Racks filled', Object.keys(d).length) + '</div>';
    } }
  ];
  function avail(){ return SEC.filter(function(s){ try { return s.ok(); } catch(e){ return false; } }); }

  /* ---------- extra data (Records / Everyday) ---------- */
  function loadRec(){
    if (D.rec || D.loadingRec || !ready()) return; D.loadingRec = true;
    api('recGet', {}).then(function(r){ var o = {}; try { o = JSON.parse(r.data || '{}') || {}; } catch(e){} D.rec = { items:Array.isArray(o.items) ? o.items : [] }; })
      .catch(function(){ D.rec = { err:true }; }).then(function(){ D.loadingRec = false; draw(); });
  }
  function loadEv(){
    if (D.ev || D.loadingEv || !ready()) return; D.loadingEv = true;
    var d = new Date(), mo = [d.getFullYear() + '-' + p2(d.getMonth() + 1)];
    api('evGet', { months:mo }).then(function(r){
      var t = []; try { t = JSON.parse(r.tasks || '[]'); if (!Array.isArray(t)) t = []; } catch(e){ t = []; }
      var h = {}; Object.keys(r.hist || {}).forEach(function(k){ try { var o = JSON.parse(r.hist[k] || '{}'); Object.keys(o).forEach(function(x){ h[x] = o[x]; }); } catch(e){} });
      D.ev = { tasks:t, hist:h };
    }).catch(function(){ D.ev = { err:true }; }).then(function(){ D.loadingEv = false; draw(); });
  }

  /* ---------- styles ---------- */
  var css = document.createElement('style');
  css.textContent = [
    '#pnRoot{padding-bottom:6px}',
    '.pn-body{display:flex;flex-direction:column;gap:10px}',
    '.pn-card{background:var(--card);border:1px solid var(--line);border-radius:14px;padding:10px 12px}',
    '.pn-hd{display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:8px;font-size:calc(14px*var(--fs))}',
    '.pn-open{border:0;background:var(--brand-soft,rgba(99,102,241,.12));color:var(--brand);font-weight:700;font-size:calc(12px*var(--fs));padding:5px 10px;border-radius:999px;cursor:pointer}',
    '.pn-g{display:grid;grid-template-columns:repeat(auto-fill,minmax(98px,1fr));gap:6px}',
    '.pn-t{background:var(--bg,rgba(127,127,127,.07));border:1px solid var(--line);border-radius:10px;padding:7px 9px;min-width:0}',
    '.pn-l{font-size:calc(10.5px*var(--fs));color:var(--muted);font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}',
    '.pn-v{font-size:calc(17px*var(--fs));font-weight:800;line-height:1.25;overflow-wrap:anywhere}',
    '.pn-h{font-size:calc(10px*var(--fs));color:var(--muted)}',
    '.pn-t.good .pn-v{color:var(--good,#16a34a)}.pn-t.bad .pn-v{color:var(--bad,#dc2626)}.pn-t.warn .pn-v{color:#d97706}',
    '.pn-sub{font-size:calc(11px*var(--fs));font-weight:700;color:var(--muted);margin:9px 2px 3px;text-transform:uppercase;letter-spacing:.4px}',
    '.pn-rows{display:flex;flex-direction:column}',
    '.pn-r{display:flex;justify-content:space-between;gap:10px;padding:5px 2px;border-top:1px solid var(--line);font-size:calc(12.5px*var(--fs))}',
    '.pn-r:first-child{border-top:0}.pn-r span{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.pn-r b{flex:none}',
    '.pn-e{padding:10px 2px;color:var(--muted);font-size:calc(12.5px*var(--fs))}',
    '.pn-bar{position:sticky;bottom:calc(84px + env(safe-area-inset-bottom));z-index:20;margin-top:12px;padding:8px;background:var(--card);border:1px solid var(--line);border-radius:16px;box-shadow:var(--shadow);display:flex;flex-wrap:wrap;gap:6px;justify-content:center}',
    '.pn-c{border:1px solid var(--line);background:transparent;color:var(--ink);border-radius:999px;padding:6px 11px;font-size:calc(12.5px*var(--fs));font-weight:700;cursor:pointer;white-space:nowrap}',
    '.pn-c.on{background:var(--brand);color:var(--on-brand);border-color:var(--brand)}'
  ].join('');
  document.head.appendChild(css);

  /* ---------- draw ---------- */
  function draw(){
    var root = $('#pnRoot'); if (!root || !onView() || !ready()) return;
    var av = avail(), f = D.f;
    if (f !== 'all' && !av.some(function(s){ return s.id === f; })) f = D.f = 'all';
    var body = '';
    if (!av.length) body = '<div class="pn-card">' + empty('Aapke account me koi section enabled nahi hai.') + '</div>';
    else (f === 'all' ? av : av.filter(function(s){ return s.id === f; })).forEach(function(s){
      var h = ''; try { h = s.html(); } catch(e){ h = head(s.ic, s.lb, s.id) + empty('Dikh nahi paya'); }
      body += '<div class="pn-card">' + h + '</div>';
    });
    var chips = '<button type="button" class="pn-c' + (f === 'all' ? ' on' : '') + '" data-f="all">📋 Sab</button>' +
      av.map(function(s){ return '<button type="button" class="pn-c' + (f === s.id ? ' on' : '') + '" data-f="' + s.id + '">' + s.ic + ' ' + esc(s.lb) + '</button>'; }).join('');
    var html = '<div class="pn-body">' + body + '</div><div class="pn-bar" role="tablist" aria-label="Panel">' + chips + '</div>';
    if (root.__h === html) return; root.__h = html;
    var keep = window.pageYOffset;
    root.innerHTML = html;
    try { window.scrollTo(0, keep); } catch(e){}
  }
  function bind(){
    var root = $('#pnRoot'); if (!root || root.__b) return; root.__b = 1;
    root.addEventListener('click', function(e){
      var b = e.target.closest('[data-retry]');
      if (b){ D[b.dataset.retry] = null; draw(); return; }
      b = e.target.closest('[data-f]');
      if (b){ D.f = b.dataset.f; try { localStorage.setItem(FK, D.f); } catch(x){} draw(); window.scrollTo(0, 0); return; }
      b = e.target.closest('[data-go]'); if (b){ try { go(b.dataset.go); } catch(x){} }
    });
  }

  /* ---------- hook into the app (no change needed in app.js) ---------- */
  window.vPanel = function(){ return '<div id="pnRoot"></div>'; };
  window.panelAfter = function(){
    var uk = userKey(); if (D.user !== uk){ D.rec = null; D.ev = null; D.user = uk; }
    bind(); draw();
  };
  var _render = window.render;
  if (typeof _render === 'function' && !_render.__pn){
    window.render = function(){
      if (!onView() || !ready()) return _render.apply(this, arguments);
      try { updateEmpSel(); updateAsSel(); } catch(e){}
      var v = $('#view'); if (!v) return;
      v.innerHTML = (typeof banner === 'function' ? banner() : '') + window.vPanel();
      window.panelAfter();
    };
    window.render.__pn = 1;
  }
  /* data can change underneath (attendance marked, entry added): refresh while the Panel is open */
  setInterval(function(){ if (onView() && ready()) draw(); }, 15000);

  (function addTab(){
    var nav = $('#nav'), src = nav && nav.querySelector('[data-v="dashboard"]'); if (!src || nav.querySelector('[data-v="panel"]')) return;
    var b = src.cloneNode(true); b.dataset.v = 'panel'; b.classList.remove('active', 'hidden', 'th-off');
    var tw = document.createTreeWalker(b, NodeFilter.SHOW_TEXT), tn = [];
    while (tw.nextNode()) if (tw.currentNode.nodeValue.trim()) tn.push(tw.currentNode);
    tn.forEach(function(n){ n.nodeValue = n.nodeValue.replace('📊', '🧩').replace('Dashboard', 'Panel'); });
    src.after(b);
  })();
})();
