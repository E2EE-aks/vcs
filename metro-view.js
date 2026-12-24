/* KS · Profile > Metro (Red Line): destination se 500 m pehle vibration, bache station aur km.
   Phone par hi chalta hai; app khuli aur screen on rehni chahiye. Station ki location andazan hai:
   "Main abhi is station par hu" se apne phone ki sahi location save kar sakte ho. */
(function(){
  'use strict';
  var S_ = [['Rithala',28.7209,77.1070],['Rohini West (Dr. BSA Hospital)',28.7150,77.1154],['Rohini East',28.7077,77.1259],['Madhuban Chowk (Pitampura)',28.7032,77.1324],['Kohat Enclave',28.6980,77.1408],['Netaji Subhash Place',28.6958,77.1524],['Keshav Puram',28.6890,77.1618],['Kanhaiya Nagar',28.6824,77.1647],['Inderlok',28.6735,77.1703],['Shastri Nagar',28.6701,77.1818],['Pratap Nagar',28.6666,77.1988],['Pul Bangash',28.6663,77.2070],['Tis Hazari',28.6671,77.2166],['Kashmere Gate',28.6675,77.2282],['Shastri Park',28.6682,77.2501],['Seelampur',28.6699,77.2668],['Welcome',28.6718,77.2779],['Shahdara',28.6735,77.2895],['Mansarovar Park',28.6754,77.3016],['Jhilmil',28.6757,77.3126],['Dilshad Garden',28.6759,77.3214],['Shaheed Nagar',28.6765,77.3330],['Raj Bagh',28.6772,77.3448],['Major Mohit Sharma Rajendra Nagar',28.6777,77.3590],['Shyam Park',28.6775,77.3690],['Mohan Nagar',28.6783,77.3860],['Arthala',28.6772,77.3920],['Hindon River',28.6733,77.4051],['Shaheed Sthal (New Bus Adda)',28.6707,77.4155]];
  var get = function(k){ try { return JSON.parse(localStorage.getItem(k) || '{}') || {}; } catch(e){ return {}; } };
  var put = function(k, v){ try { localStorage.setItem(k, JSON.stringify(v)); } catch(e){} };
  var fix = get('ks_metro_fix'), watch = null, lock = null, rang = false, last = null, box = null, state = 'Start dabao', alarm = null;
  var at = function(i){ return fix[i] || [S_[i][1], S_[i][2]]; };
  var dist = function(a, b){ var k = Math.PI / 180; return 6371000 * Math.hypot((b[0]-a[0])*k, (b[1]-a[1])*k*Math.cos(a[0]*k)); };
  var el = function(id){ return box && box.querySelector('#' + id); };
  var show = function(h){ state = h; var x = el('mtOut'); if (x) x.innerHTML = h; move(); };

  /* chalti hui train: SVG + route line par position */
  var TRAIN = '<svg viewBox="0 0 120 48" aria-hidden="true"><path d="M4 8h82c16 0 30 14 30 26v4H4z" fill="#e5e7eb"/><path d="M4 28h108c2 2 4 4 4 6H4z" fill="#dc2626"/><g fill="#1e3a8a"><rect x="12" y="13" width="18" height="12" rx="3"/><rect x="36" y="13" width="18" height="12" rx="3"/><rect x="60" y="13" width="18" height="12" rx="3"/><path d="M84 13h6c7 1 13 6 16 12H84z"/></g><circle cx="113" cy="35" r="2.5" fill="#fde047"/>' +
    [20,40,80,100].map(function(x){ return '<g class="mt-wh" style="transform-origin:' + x + 'px 40px"><circle cx="' + x + '" cy="40" r="6" fill="#111827"/><path d="M' + (x-4) + ' 40h8M' + x + ' 36v8" stroke="#9ca3af" stroke-width="1.5"/></g>'; }).join('') + '</svg>';
  (function(){
    var st = document.createElement('style');
    st.textContent = '.mt-hero{position:relative;overflow:hidden;border-radius:18px;padding:12px 14px 0;color:#fff;background:linear-gradient(160deg,#7f1d1d,#dc2626)}.mt-hero h3{margin:0;color:#fff}'
      + '.mt-run{height:56px;position:relative}.mt-run svg{position:absolute;bottom:4px;width:128px;left:-130px;animation:mtRun 4s linear infinite}'
      + '.mt-rail{height:8px;margin:0 -14px;background:repeating-linear-gradient(90deg,#fecaca 0 14px,transparent 14px 24px);border-top:3px solid #fff;animation:mtRail .5s linear infinite}'
      + '.mt-wh{animation:mtSpin .6s linear infinite}'
      + '.mt-line{position:relative;height:56px;margin:12px 20px 4px}.mt-line .bg,.mt-line .done{position:absolute;left:0;top:38px;height:8px;border-radius:8px;background:var(--line)}.mt-line .bg{width:100%}.mt-line .done{width:0;background:#dc2626;transition:width 1.5s}'
      + '.mt-line i{position:absolute;top:36px;width:12px;height:12px;margin-left:-6px;border-radius:50%;background:var(--card);border:3px solid #dc2626;box-sizing:border-box}'
      + '.mt-line .me{position:absolute;top:8px;left:0;width:60px;margin-left:-30px;transition:left 1.5s}.mt-line .me svg{display:block;width:60px;animation:mtBob .5s ease-in-out infinite alternate}'
      + '.mt-ends{display:flex;justify-content:space-between;gap:10px;font-size:12px;font-weight:700}.mt-ends span:last-child{text-align:right}'
      + '#mtOut{margin:10px 0;padding:12px;border-radius:16px;text-align:center;background:var(--soft2)}'
      + '.mt-btns{display:grid;grid-template-columns:2fr 1fr 1fr;gap:8px}'
      + '@keyframes mtRun{to{left:100%}}@keyframes mtRail{to{background-position:-24px 0}}@keyframes mtSpin{to{transform:rotate(360deg)}}@keyframes mtBob{to{transform:translateY(-2px)}}'
      + '@media (prefers-reduced-motion:reduce){.mt-hero *,.mt-line *{animation:none!important}.mt-run svg{left:30%}}';
    document.head.appendChild(st);
  })();
  function move(){
    var line = el('mtLine'); if (!line || !line.querySelector('.me')) return;
    var c = get('ks_metro2'), step = c.to > c.from ? 1 : -1, total = 0;
    for (var i = c.from; i !== c.to; i += step) total += dist(at(i), at(i + step));
    var t = el('mtOut').textContent, km = /~([\d.]+) km/.exec(t), m = /~(\d+) m(?!\w)/.exec(t);
    if (t.indexOf('aane wala') > -1 || t.indexOf('Aa gaya') > -1) line._p = 1;
    else if (km || m) line._p = Math.max(0, Math.min(1, 1 - (km ? km[1] * 1000 : +m[1]) / total));
    var pc = (line._p || 0) * 100 + '%';
    line.querySelector('.done').style.width = pc; line.querySelector('.me').style.left = pc;
    var done = (line._p || 0) * total, cum = 0, next = false;
    [].forEach.call(el('mtList').children, function(li, k){
      var idx = c.from + k * step; if (k) cum += dist(at(idx - step), at(idx));
      var passed = line._p > 0 && cum <= done + 150, cur = line._p > 0 && !passed && !next; if (cur) next = true;
      li.firstChild.textContent = passed ? '✅' : cur ? '🚆' : k === Math.abs(c.to - c.from) ? '🔴' : '⚪';
      li.style.opacity = passed ? .55 : 1; li.style.fontWeight = cur ? 800 : 400;
    });
  }
  function route(){
    var line = el('mtLine'), c = get('ks_metro2');
    if (!S_[c.from] || !S_[c.to]){ line.innerHTML = el('mtEnds').innerHTML = el('mtList').innerHTML = el('mtCount').textContent = ''; return; }
    var n = Math.abs(c.to - c.from), dots = '', names = '', step = c.to > c.from ? 1 : -1;
    for (var k = 0; k <= n; k++) names += '<li style="padding:6px 0;border-bottom:1px solid var(--line)"><span>⚪</span> ' + S_[c.from + k * step][0] + '</li>';
    el('mtList').innerHTML = names; el('mtCount').textContent = 'Raaste ke station (' + (n + 1) + ')';
    for (var i = 0; i <= n; i++) dots += '<i style="left:' + (n ? i * 100 / n : 0) + '%"></i>';     // dots barabar doori par
    line._p = 0; line.innerHTML = '<div class="bg"></div><div class="done"></div>' + dots + '<div class="me">' + TRAIN + '</div>';
    el('mtEnds').innerHTML = '<span>' + S_[c.from][0] + '</span><span>' + S_[c.to][0] + '</span>';
    move();
  }

  /* phone kis do station ke beech hai -> agla station, bache station aur km */
  function progress(p, from, to){
    var step = to > from ? 1 : -1, best = null;
    for (var i = from; i !== to; i += step){
      var a = at(i), b = at(i + step), k = Math.cos(a[0] * Math.PI / 180);
      var x = (b[1]-a[1])*k, y = b[0]-a[0], t = Math.max(0, Math.min(1, (((p[1]-a[1])*k)*x + (p[0]-a[0])*y) / (x*x + y*y)));
      var d = dist(p, [a[0] + t*y, a[1] + t*(b[1]-a[1])]);
      if (!best || d < best.d) best = { d: d, next: i + step };
    }
    var n = best.next;
    if (n !== to && dist(p, at(n)) < 150) n += step;                        // station par khade ho to agla station gino
    var m = dist(p, at(n)); for (var j = n; j !== to; j += step) m += dist(at(j), at(j + step));
    return { next: n, left: Math.abs(to - n) + 1, m: m, off: best.d };
  }
  function ring(name){
    var beep = function(){
      try { navigator.vibrate([800, 300, 800, 300, 800]); } catch(e){}
      try { var c = new (window.AudioContext || window.webkitAudioContext)(), o = c.createOscillator(); o.connect(c.destination); o.frequency.value = 880; o.start(); o.stop(c.currentTime + .7); setTimeout(function(){ c.close(); }, 900); } catch(e){}
    };
    beep(); var n = 0; alarm = setInterval(function(){ if (++n > 20) return clearInterval(alarm); beep(); }, 3500);
    toast('🚇 ' + name + ' aane wala hai! Utarne ke liye taiyar ho jao');
  }
  var C = window.Capacitor, N = C && C.isNativePlatform && C.isNativePlatform() && C.isPluginAvailable('KsMetro') ? C.Plugins.KsMetro : null, poll = null;
  function watchNative(){
    clearInterval(poll); poll = setInterval(function(){ N.status().then(function(s){ show(String(s.running ? s.text : 'Band hai').replace(/\n/g, '<br>')); if (!s.running) clearInterval(poll); }); }, 2000);
  }
  function stop(msg){
    if (N){ clearInterval(poll); N.stop(); }
    if (watch !== null) navigator.geolocation.clearWatch(watch); watch = null; clearInterval(alarm);
    try { navigator.vibrate(0); } catch(e){}
    if (lock){ lock.release().catch(function(){}); lock = null; }
    show(msg || 'Band hai');
  }
  function wake(){ if (navigator.wakeLock && watch !== null) navigator.wakeLock.request('screen').then(function(l){ lock = l; }).catch(function(){}); }
  document.addEventListener('visibilitychange', function(){ if (!document.hidden) wake(); });
  function start(){
    var c = get('ks_metro2'), from = c.from, to = c.to;
    if (!S_[from] || !S_[to]) return toast('Pehle Start aur End station chuno', true);
    if (from === to) return toast('Start aur End alag chuno', true);
    if (!navigator.geolocation) return toast('Is phone me location nahi mil rahi', true);
    if (N){
      var path = [], step = to > from ? 1 : -1;
      for (var i = from; i !== to + step; i += step) path.push([S_[i][0], at(i)[0], at(i)[1]]);
      return navigator.geolocation.getCurrentPosition(function(){ N.start({ path: path }).then(function(){ toast('Alert chalu. Ab screen band kar sakte ho'); watchNative(); }).catch(function(){ toast('Alert shuru nahi hua. Location permission allow karo', true); }); },
        function(){ toast('Location ON karo aur permission allow karo', true); }, { enableHighAccuracy: true, timeout: 20000 });
    }
    stop(); rang = false; show('📡 Location dhoond rahe hain…');
    watch = navigator.geolocation.watchPosition(function(g){
      last = [g.coords.latitude, g.coords.longitude];
      if (g.coords.accuracy > 300) return show('📡 GPS kamzor hai (±' + Math.round(g.coords.accuracy) + ' m). Window ke paas raho.');
      var end = dist(last, at(to)), r = progress(last, from, to);
      if (r.off > 2000) return show('⚠️ Aap chune hue raaste se door ho (' + (r.off/1000).toFixed(1) + ' km). Start station check karo.');
      if (end <= 500 && !rang){ rang = true; ring(S_[to][0]); }
      show('<div style="font-size:30px;font-weight:800">' + (end <= 500 ? '🔔 Aa gaya!' : r.left + ' station baaki') + '</div><div style="font-size:20px;margin:6px 0">📏 ~' + (end <= 500 ? Math.round(end) + ' m' : (r.m/1000).toFixed(1) + ' km') + '</div>' +
        '<div class="muted">Agla: <b>' + S_[r.next][0] + '</b><br>Utarna: <b>' + S_[to][0] + '</b></div>');
    }, function(e){ stop(e.code === 1 ? '❌ Location permission allow karo' : '📡 Location nahi mili, dobara Start dabao'); }, { enableHighAccuracy: true, maximumAge: 5000 });
    wake();
  }
  window.metroOpen = function(){
    var c = get('ks_metro2');
    var opts = function(v){ return '<option value="-1">— Station chuno —</option>' + S_.map(function(s, i){ return '<option value="' + i + '"' + (i === v ? ' selected' : '') + '>' + s[0] + '</option>'; }).join(''); };
    box = openModal('<div class="mt-hero"><h3>🚇 Metro · Red Line</h3><div class="mt-run">' + TRAIN + '</div><div class="mt-rail"></div></div>' +
      '<p class="muted" style="margin-top:10px">🟢 Start station</p><select class="input" id="mtFrom">' + opts(c.from) + '</select><p class="muted" style="margin-top:8px">🔴 End station (jahan utarna hai)</p><select class="input" id="mtTo">' + opts(c.to) + '</select>' +
      '<button type="button" class="btn soft" onclick="metroLines()" style="width:100%;margin-top:10px">🗺️ Sabhi lines: route aur interchange</button>' +
      '<div class="mt-line" id="mtLine"></div><div class="mt-ends" id="mtEnds"></div><div id="mtOut">' + state + '</div><p class="muted" id="mtCount"></p><ul id="mtList" style="list-style:none;margin:0 0 10px;padding:0;max-height:220px;overflow-y:auto"></ul>' +
      '<div class="mt-btns"><button type="button" class="btn" id="mtGo">▶ Start</button><button type="button" class="btn ghost" id="mtStop">■ Stop</button><button type="button" class="btn ghost" id="mtTest">📳 Test</button></div>' +
      '<details style="margin-top:10px;font-size:13px"><summary>Station ki location galat lag rahi hai?</summary><p class="muted">Sirf jab End station par khade ho tab dabao.</p><button type="button" class="btn soft sm" id="mtFix">📍 End station ki location save karo</button></details><p class="muted" style="margin-top:8px;font-size:12px">' + (N ? 'Start dabane ke baad screen band kar sakte ho.' : 'Website/purani app me: app khuli aur screen on rakho.') + '</p>');
    var md = box.querySelector('.modal'); md.style.maxHeight = '90vh'; md.style.overflowY = 'auto';
    route();
    if (watch === null && navigator.geolocation) navigator.geolocation.getCurrentPosition(function(g){    // Start station: jo sabse paas hai
      var p = [g.coords.latitude, g.coords.longitude], best = -1, bd = 1500;
      S_.forEach(function(x, i){ var d = dist(p, at(i)); if (d < bd){ bd = d; best = i; } });
      var f = el('mtFrom'); if (best < 0 || !f || (N && state !== 'Start dabao' && state !== 'Band hai')) return;
      f.value = best; put('ks_metro2', { from: best, to: +el('mtTo').value }); route();
    }, function(){}, { enableHighAccuracy: true, timeout: 15000 });
    if (N){ watchNative(); }
    box.querySelector('.modal').addEventListener('click', function(e){
      var id = e.target.id;
      if (id === 'mtGo') start();
      if (id === 'mtStop') stop();
      if (id === 'mtTest'){ try { navigator.vibrate([800, 300, 800]); } catch(x){} toast('Vibration test'); }
      if (id === 'mtFix') navigator.geolocation.getCurrentPosition(function(g){
        var i = +el('mtTo').value; if (!S_[i]) return toast('Pehle End station chuno', true); var p = [g.coords.latitude, g.coords.longitude];
        if (g.coords.accuracy > 100 || dist(p, [S_[i][1], S_[i][2]]) > 1000) return toast('Location sahi nahi lag rahi, station par dobara try karo', true);
        fix[i] = p; put('ks_metro_fix', fix); toast(S_[i][0] + ' ki location save ho gayi');
      }, function(){ toast('Location nahi mili', true); }, { enableHighAccuracy: true });
    });
    box.querySelector('.modal').addEventListener('change', function(){ put('ks_metro2', { from: +el('mtFrom').value, to: +el('mtTo').value }); route(); if (watch !== null) start(); });
  };
})();
