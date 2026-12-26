/* VCS Server Room (main admin): real file sizes from the server, pie chart, recent use and how features connect. */
(function(){
  'use strict';
  var EXTRA = [['🚇 Metro',['metro-view.js','metro-auto.js','metro-lines.js','KsMetroPlugin.java'],'metro'],['🔋 Battery',['battery.js','KsBattPlugin.java'],'batt'],['🤖 Auto',['auto-view.js','auto-server.js'],'^auto'],['🏢 Server Room',['server-room.js'],'^serverRoom']];
  function feats(){ return (typeof DEP_FN !== 'undefined' ? DEP_FN : []).concat(EXTRA); }
  function featOfFile(f){ var n = f.split('/').pop(), x = feats().find(function(g){ return g[1].indexOf(f) >= 0 || g[1].indexOf(n) >= 0; }); return x ? x[0] : /^(app\.js|server\.js|Code\.gs|style\.css|index\.html|sw\.js|gas-shim\.js|package\.json)$/.test(f) ? '🧠 Core app' : '📄 Other'; }
  /* recently used: noted on this phone, only for things done right after a tap (background refresh does not count) */
  var tapped = 0; document.addEventListener('pointerdown', function(){ tapped = Date.now(); }, true);
  function used(){ try { return JSON.parse(localStorage.getItem('ks_used') || '{}'); } catch(e){ return {}; } }
  function note(name){
    if (Date.now() - tapped > 2000 || !name) return;
    var g = feats().find(function(x){ try { return new RegExp(x[2]).test(name); } catch(e){ return false; } }); if (!g) return;
    var u = used(); u[g[0]] = Date.now(); try { localStorage.setItem('ks_used', JSON.stringify(u)); } catch(e){}
  }
  ['api','go'].forEach(function(k){ var f = window[k]; if (typeof f === 'function') window[k] = function(a){ note(String(a)); return f.apply(this, arguments); }; });

  var kb = function(n){ return n > 1048576 ? (n / 1048576).toFixed(2) + ' MB' : (n / 1024).toFixed(1) + ' KB'; };
  var ago = function(t){ if (!t) return '⚪ Not used yet'; var m = Math.round((Date.now() - t) / 60000); return (m < 1440 ? '🟢 ' : '🟡 ') + (m < 1 ? 'just now' : m < 60 ? m + ' min ago' : m < 1440 ? Math.round(m / 60) + ' h ago' : Math.round(m / 1440) + ' days ago'); };

  window.srvRoomOpen = async function(){
    var w = openModal('<h3>🏢 VCS Server Room</h3><div id="srB"><div class="empty-state">Scanning files…</div></div><div class="foot"><button type="button" class="btn ghost" data-r>↻ Refresh</button><button type="button" class="btn" data-x>Close</button></div>', 'wide');
    w.querySelector('[data-x]').onclick = function(){ w.remove(); };
    w.querySelector('[data-r]').onclick = function(){ w.remove(); window.srvRoomOpen(); };
    var body = w.querySelector('#srB'), d;
    try { d = await api('serverRoom'); } catch(e){ body.innerHTML = '<p class="muted">' + esc(e.message) + '</p>'; return; }
    var M = {}, total = 0, of = {};
    d.files.forEach(function(x){ var k = of[x.f] = featOfFile(x.f), m = M[k] || (M[k] = { name:k, size:0, files:[], acts:[], link:{} }); m.size += x.size; m.files.push(x); total += x.size; });
    d.links.forEach(function(l){ var a = of[l[0]], b = of[l[1]]; if (!a || !b || a === b) return; M[a].link[b] = 1; M[b].link[a] = 1; if (l[2] && M[a].acts.indexOf(l[2]) < 0) M[a].acts.push(l[2]); });
    var list = Object.keys(M).map(function(k){ return M[k]; }).sort(function(a, b){ return b.size - a.size; }), use = used();
    list.forEach(function(m, i){ m.color = 'hsl(' + Math.round(i * 137.5 % 360) + ',70%,52%)'; });

    var at = 0, stops = list.map(function(m){ var p = 100 * m.size / total, s = m.color + ' ' + at + '% ' + (at + p) + '%'; at += p; return s; });
    var pie = '<div style="width:220px;height:220px;margin:8px auto;border-radius:50%;background:conic-gradient(' + stops.join(',') + ');display:flex;align-items:center;justify-content:center"><div style="width:118px;height:118px;border-radius:50%;background:#111827;color:#fff;display:flex;flex-direction:column;align-items:center;justify-content:center"><b>' + kb(total) + '</b><small>' + d.files.length + ' files</small></div></div>';

    /* flow chart: every feature sits around the server; tap one to see its connections */
    var core = '🧠 Core app', ring = list.filter(function(m){ return m.name !== core; }), pos = {}; pos[core] = [180, 180];
    ring.forEach(function(m, i){ var a = 2 * Math.PI * i / ring.length - Math.PI / 2; pos[m.name] = [180 + 148 * Math.cos(a), 180 + 148 * Math.sin(a)]; });
    var lines = '', seen = {};
    list.forEach(function(m){ Object.keys(m.link).concat(m.name === core ? [] : [core]).forEach(function(o){ var key = [m.name, o].sort().join('|'); if (seen[key] || !pos[o]) return; seen[key] = 1; lines += '<line data-a="' + esc(m.name) + '" data-b="' + esc(o) + '" x1="' + pos[m.name][0] + '" y1="' + pos[m.name][1] + '" x2="' + pos[o][0] + '" y2="' + pos[o][1] + '" stroke="#94a3b8" stroke-opacity=".35"/>'; }); });
    var dots = list.map(function(m){ var p = pos[m.name], r = m.name === core ? 34 : 15; return '<g data-n="' + esc(m.name) + '" style="cursor:pointer"><circle cx="' + p[0] + '" cy="' + p[1] + '" r="' + r + '" fill="' + m.color + '"/><text x="' + p[0] + '" y="' + (p[1] + 6) + '" text-anchor="middle" font-size="' + (m.name === core ? 24 : 16) + '">' + esc(m.name.split(' ')[0]) + '</text></g>'; }).join('');

    body.innerHTML = pie + '<h4>🔗 Connections (tap a circle)</h4><svg viewBox="0 0 360 360" style="width:100%;height:auto">' + lines + dots + '</svg><div id="srI"></div><h4>📦 Features</h4>'
      + list.map(function(m){ return '<div data-n="' + esc(m.name) + '" style="display:flex;gap:8px;align-items:center;padding:8px 0;border-bottom:1px solid var(--line);cursor:pointer"><span style="width:12px;height:12px;border-radius:4px;background:' + m.color + '"></span><span style="flex:1"><b>' + esc(m.name) + '</b><br><small class="muted">' + m.files.length + ' files · ' + (m.name === core || m.name === '📄 Other' ? 'shared' : ago(use[m.name])) + '</small></span><span style="text-align:right"><b>' + kb(m.size) + '</b><br><small class="muted">' + (100 * m.size / total).toFixed(1) + '%</small></span></div>'; }).join('');

    var pick = function(n){
      var m = M[n], con = Object.keys(m.link); if (n !== core && con.indexOf(core) < 0) con.unshift(core);
      body.querySelectorAll('line').forEach(function(l){ var on = l.dataset.a === n || l.dataset.b === n; l.setAttribute('stroke', on ? m.color : '#94a3b8'); l.setAttribute('stroke-opacity', on ? '1' : '.1'); l.setAttribute('stroke-width', on ? '2.5' : '1'); });
      body.querySelector('#srI').innerHTML = '<div class="card"><b>' + esc(n) + '</b> · ' + kb(m.size) + '<p>➡️ Connected to: ' + esc(con.join(', ') || 'none') + '</p>'
        + (m.acts.length ? '<p class="muted">⚙️ Server actions: ' + esc(m.acts.join(', ')) + '</p>' : '')
        + m.files.sort(function(a, b){ return b.size - a.size; }).map(function(x){ return '<div style="display:flex;justify-content:space-between;gap:8px"><small>' + esc(x.f) + '</small><small>' + kb(x.size) + '</small></div>'; }).join('') + '</div>';
    };
    body.onclick = function(e){ var t = e.target.closest('[data-n]'); if (!t) return; pick(t.dataset.n); body.querySelector('svg').scrollIntoView({ block:'start' }); };
  };
})();
