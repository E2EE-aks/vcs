/* KS · Profile > Metro (Red Line): station chunte hi apne aap shuru; destination se 500 m pehle sirf vibration, bache station aur km.
   Phone par hi chalta hai; app khuli aur screen on rehni chahiye. Station ki location andazan hai:
   "Main abhi is station par hu" se apne phone ki sahi location save kar sakte ho. */
(function(){
  'use strict';
  var S_ = [['Rithala',28.7209,77.1070],['Rohini West (Dr. BSA Hospital)',28.7150,77.1154],['Rohini East',28.7077,77.1259],['Madhuban Chowk (Pitampura)',28.7032,77.1324],['Kohat Enclave',28.6980,77.1408],['Netaji Subhash Place',28.6958,77.1524],['Keshav Puram',28.6890,77.1618],['Kanhaiya Nagar',28.6824,77.1647],['Inderlok',28.6735,77.1703],['Shastri Nagar',28.6701,77.1818],['Pratap Nagar',28.6666,77.1988],['Pul Bangash',28.6663,77.2070],['Tis Hazari',28.6671,77.2166],['Kashmere Gate',28.6675,77.2282],['Shastri Park',28.6682,77.2501],['Seelampur',28.6699,77.2668],['Welcome',28.6718,77.2779],['Shahdara',28.6735,77.2895],['Mansarovar Park',28.6754,77.3016],['Jhilmil',28.6757,77.3126],['Dilshad Garden',28.6759,77.3214],['Shaheed Nagar',28.6765,77.3330],['Raj Bagh',28.6772,77.3448],['Major Mohit Sharma Rajendra Nagar',28.6777,77.3590],['Shyam Park',28.6775,77.3690],['Mohan Nagar',28.6783,77.3860],['Arthala',28.6772,77.3920],['Hindon River',28.6733,77.4051],['Shaheed Sthal (New Bus Adda)',28.6707,77.4155]];
  var get = function(k){ try { return JSON.parse(localStorage.getItem(k) || '{}') || {}; } catch(e){ return {}; } };
  var put = function(k, v){ try { localStorage.setItem(k, JSON.stringify(v)); } catch(e){} };
  var fix = get('ks_metro_pos'), osm = get('ks_metro_osm'), watch = null, lock = null, box = null, poll = null, alarm = null, state = 'Station chuno, alert apne aap chalu ho jayega', run = 0, P = [], frac = 0, rung = {};
  var C = window.Capacitor, N = C && C.isNativePlatform && C.isNativePlatform() && C.isPluginAvailable('KsMetro') ? C.Plugins.KsMetro : null;
  var dist = function(a, b){ var k = Math.PI / 180; return 6371000 * Math.hypot((b[0]-a[0])*k, (b[1]-a[1])*k*Math.cos(a[0]*k)); };
  var key = function(n){ return String(n).toLowerCase().replace(/\(.*?\)/g, '').replace(/metro station/g, '').replace(/[^a-z0-9]/g, ''); };
  var red = {}; S_.forEach(function(x){ red[key(x[0])] = [x[1], x[2]]; });
  var pos = function(n){ var k = key(n); return fix[k] || osm[k] || red[k] || null; };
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
      + ''
      + '@keyframes mtRun{to{left:100%}}@keyframes mtRail{to{background-position:-24px 0}}@keyframes mtSpin{to{transform:rotate(360deg)}}@keyframes mtBob{to{transform:translateY(-2px)}}'
      + '@media (prefers-reduced-motion:reduce){.mt-hero *,.mt-line *{animation:none!important}.mt-run svg{left:30%}}';
    st.textContent += '.mt-c{display:flex;flex-direction:column;gap:6px;padding:10px!important;font-size:13px}.mt-c>*{flex:none}'
      + '.mt-c .input{width:100%;min-width:0;padding:6px 8px!important;font-size:13px!important;margin:0 0 4px!important;min-height:0!important}.mt-c .btn{padding:7px 10px!important;min-height:0!important}'
      + '.mt-top,.mt-sel{display:flex;justify-content:space-between;align-items:center;gap:6px}.mt-sel>div{flex:1;min-width:0}.mt-sel>button{align-self:flex-end;margin-bottom:4px}'
      + '.mt-c .mt-line{height:40px;margin:0 18px}.mt-c .mt-line b{position:absolute;top:29px;height:4px}.mt-c .mt-line i{border-width:2px}.mt-c .mt-line .me{top:4px;width:40px;margin-left:-20px}.mt-c .mt-line .me svg{width:40px}'
      + '.mt-c #mtOut{margin:0;padding:6px 8px}.mt-c #mtOut div{display:inline;font-size:14px!important;margin-right:8px}'
      + '.mt-c #mtList{flex:1 1 0;min-height:60px;overflow-y:auto;list-style:none;margin:0;padding:0;display:grid;grid-template-columns:1fr 1fr 1fr;align-content:start;gap:3px 6px;font-size:11px}'
      + '.mt-c #mtList li{display:flex;align-items:center;gap:4px;line-height:1.2}.mt-c #mtList span{flex:none;width:9px;height:9px;border-radius:50%;border:2px solid;box-sizing:border-box}';
    st.textContent += '.mt-c .mt-ban{position:relative;overflow:hidden;border-radius:16px;padding:8px 10px 0;color:#fff;background:linear-gradient(120deg,#1e1b4b,#7c3aed,#db2777,#1e1b4b);background-size:300% 100%;animation:mtSky 8s linear infinite}'
      + '.mt-c .mt-top b{font-size:16px}.mt-c #mtX{border:0;border-radius:50%;width:28px;height:28px;background:rgba(255,255,255,.22);color:#fff;font-weight:800}'
      + '.mt-c .mt-run{height:34px}.mt-c .mt-run svg{width:90px;bottom:0;left:-95px}.mt-c .mt-rail{height:5px;margin:0 -10px}'
      + '.mt-dash{display:flex;gap:8px;align-items:stretch}.mt-spd{width:100px;text-align:center;border-radius:14px;padding:4px;background:#111827;color:#fff}.mt-spd svg{display:block;width:100%}.mt-spd path{fill:none;stroke-width:9;stroke-linecap:round}.mt-spd .bg{stroke:#374151}.mt-spd .fg{stroke:#22d3ee;stroke-linecap:butt!important;stroke-dasharray:0 100;transition:stroke-dasharray .8s}'
      + '.mt-spd b{display:block;font-size:24px;line-height:1;margin-top:-20px}.mt-spd small{font-size:10px;color:#9ca3af}.mt-c #mtOut{flex:1;min-width:0;display:flex;flex-direction:column;justify-content:center;align-items:center}'
      + '.mt-c #mtGo{background:linear-gradient(90deg,#7c3aed,#db2777);border:0;box-shadow:0 4px 14px rgba(124,58,237,.4)}.mt-c .btn:active{transform:scale(.96)}'
      + '.mt-c .cur{animation:mtPulse 1s ease-out infinite}.mt-c #mtList li{animation:mtIn .35s both}'
      + '@keyframes mtSky{to{background-position:-300% 0}}@keyframes mtPulse{0%{box-shadow:0 0 0 0 currentColor}100%{box-shadow:0 0 0 8px transparent}}@keyframes mtIn{from{opacity:0;transform:translateY(8px)}}'
      + '@media (prefers-reduced-motion:reduce){.mt-c,.mt-c *{animation:none!important}}';
    st.textContent += '.mt-c{background:linear-gradient(180deg,var(--soft2),var(--card) 45%)!important}'
      + '.mt-c .mt-sel{position:relative;z-index:20;background:var(--card);border-radius:16px;padding:8px;box-shadow:0 6px 18px rgba(76,29,149,.14)}.mt-sel small{display:block;font-size:11px;font-weight:700;margin-bottom:2px}.mt-c .mt-sel .input{font-weight:700;margin:0!important;border-radius:10px}.mt-c .mt-sel>button{margin:0;border-radius:50%;width:34px;height:34px;padding:0!important;background:linear-gradient(135deg,#7c3aed,#db2777);color:#fff;border:0}'
      + '.mt-dd{position:absolute;left:0;right:0;top:100%;margin-top:4px;max-height:46vh;overflow-y:auto;background:var(--card);border:1px solid var(--line);border-radius:14px;box-shadow:0 16px 40px rgba(15,23,42,.28);animation:mtIn .18s}.mt-dd[hidden]{display:none}'
      + '.mt-dd button{display:flex;align-items:center;gap:5px;width:100%;padding:11px 14px;border:0;border-bottom:1px solid var(--line);background:none;color:inherit;font:inherit;font-size:14px;text-align:left}.mt-dd button span{flex:1}.mt-dd button:active{background:var(--soft2)}.mt-dd em{width:10px;height:10px;border-radius:50%}.mt-dd p{padding:12px;margin:0}'
      + '.mt-c #mtPlan{display:flex;flex-wrap:wrap;align-items:center;gap:5px}.mt-pill{color:#fff;border-radius:20px;padding:3px 10px;font-weight:700;font-size:12px}.mt-chg{font-weight:800;font-size:12px}'
      + '.mt-c .mt-line{margin:0 18px}'
      + '.mt-c #mtList li{background:var(--card);border-radius:8px;padding:3px 5px;box-shadow:0 1px 4px rgba(15,23,42,.08)}';
    /* app ki style.css saari animation band karti hai; Metro screen par inhe jaan boojh kar chalu rakha hai */
    st.textContent += '.mt-c .mt-run{height:44px}.mt-c .mt-run svg{width:110px;left:-115px;animation:mtRun var(--sp,5s) linear infinite!important}'
      + '.mt-c .mt-run .mt-wh{animation:mtSpin .6s linear infinite!important}.mt-c .mt-rail{animation:mtRail .5s linear infinite!important}'
      + '.mt-c .mt-ban{animation:mtSky 8s linear infinite!important}.mt-c .mt-line .me svg{animation:mtBob .5s ease-in-out infinite alternate!important}.mt-c .cur{animation:mtPulse 1s ease-out infinite!important}';
    st.textContent += '.mt-c .mt-ban .mt-stn{position:absolute;left:0;bottom:0;width:100%;height:100%}.mt-c .mt-top,.mt-c .mt-run,.mt-c .mt-rail{position:relative;z-index:1}'
      + '.mt-c .mt-run{height:76px}.mt-c .mt-run>svg{position:absolute;bottom:0;width:340px;height:55px;left:-345px;animation:mtRun calc(var(--sp,5s) * 1.6) linear infinite!important}';
    st.textContent += '.mt-c .mt-title{font-size:19px!important;font-weight:900;letter-spacing:2px;text-shadow:0 2px 0 #4c1d95,0 0 14px #f0abfc}'
      + '.mt-c .mt-brand{text-align:center;font-size:19px;font-weight:900;font-style:italic;letter-spacing:2px;background:linear-gradient(90deg,#7c3aed,#db2777,#f59e0b,#7c3aed);background-size:200% 100%;-webkit-background-clip:text;background-clip:text;color:transparent;animation:mtSky 4s linear infinite!important}'
      + '.mt-c .mt-brand span{display:block;font-size:12px;letter-spacing:6px}';
    document.head.appendChild(st);
  })();
  /* station ki location OpenStreetMap se (ek baar, phir phone me save) */
  function load(need){
    var missing = function(){ return need.filter(function(n){ return !pos(n); }); };
    var all = Object.keys(osm).length ? Promise.resolve() : fetch('https://overpass-api.de/api/interpreter?data=' + encodeURIComponent('[out:json][timeout:25];node["station"="subway"](28.2,76.8,28.95,77.65);out;'))
      .then(function(r){ return r.json(); }).then(function(j){ (j.elements || []).forEach(function(e){ var t = e.tags || {}; [t['name:en'], t.name].forEach(function(n){ if (n && key(n)) osm[key(n)] = [e.lat, e.lon]; }); }); put('ks_metro_osm', osm); }).catch(function(){});
    return all.then(function(){
      return missing().reduce(function(p, n){ return p.then(function(){
        return fetch('https://nominatim.openstreetmap.org/search?format=json&limit=1&viewbox=76.8,28.95,77.65,28.2&bounded=1&q=' + encodeURIComponent(n + ' metro station'))
          .then(function(r){ return r.json(); }).then(function(j){ if (j[0]){ osm[key(n)] = [+j[0].lat, +j[0].lon]; put('ks_metro_osm', osm); } }).catch(function(){});
      }); }, Promise.resolve());
    });
  }
  /* chuna hua raasta: station naam, interchange par flag */
  function plan(){
    var c = get('ks_metro3'); if (!c.from || !c.to || c.from === c.to) return null;
    var p = window.metroRoute(c.from, c.to); if (!p.length) return null;
    var names = [c.from].concat(p.map(function(e){ return e.b; }));
    return { names: names, edges: p.map(window.metroEdge), change: window.metroChanges(p), from: c.from, to: c.to };
  }
  /* jinki location nahi mili, unhe aas-paas ke stations ke beech maan lo */
  function points(pl){
    var q = pl.names.map(pos);
    for (var i = 1; i < q.length - 1; i++) if (!q[i]){ var j = i; while (!q[j]) j++; var t = 1 / (j - i + 1); q[i] = [q[i-1][0] + (q[j][0]-q[i-1][0])*t, q[i-1][1] + (q[j][1]-q[i-1][1])*t]; }
    return q;
  }
  /* banner: lambi train aur peeche station */
  var LONG = (function(){
    var s = '<svg viewBox="0 0 360 58" aria-label="AKS_VCS Metro Live">';
    [0, 90, 180, 270].forEach(function(x){
      var head = x === 270;
      s += head ? '<path d="M270 4h52c20 2 34 18 36 38v6h-88z" fill="#e5e7eb"/><path d="M322 9c13 3 22 11 26 21h-26z" fill="#1e3a8a"/><circle cx="353" cy="42" r="3" fill="#fde047"/>'
        : '<rect x="' + x + '" y="4" width="87" height="44" rx="4" fill="#e5e7eb"/><rect x="' + (x + 87) + '" y="14" width="3" height="28" fill="#6b7280"/>';
      for (var i = 0; i < (head ? 2 : 4); i++) s += '<rect x="' + (x + 6 + i * 21) + '" y="9" width="16" height="14" rx="2" fill="#1e3a8a"/>';
      [14, 30, 58, 74].forEach(function(w){ s += '<g class="mt-wh" style="transform-box:fill-box;transform-origin:center"><circle cx="' + (x + w) + '" cy="50" r="6" fill="#111827"/><path d="M' + (x + w - 4) + ' 50h8M' + (x + w) + ' 46v8" stroke="#9ca3af" stroke-width="1.5"/></g>'; });
    });
    return s + '<defs><linearGradient id="mtGold" x1="0" x2="1"><stop offset="0" stop-color="#fde047"/><stop offset=".5" stop-color="#fff"/><stop offset="1" stop-color="#fde047"/></linearGradient></defs><rect x="0" y="26" width="352" height="19" fill="#dc2626"/><text x="176" y="40" text-anchor="middle" font-size="14" font-weight="900" font-style="italic" letter-spacing="2" fill="url(#mtGold)" stroke="#450a0a" stroke-width="2.5" paint-order="stroke">✦ AKS_VCS • METRO LIVE ✦</text></svg>';
  })();
  var STATION = (function(){
    var s = '<svg class="mt-stn" viewBox="0 0 360 130" preserveAspectRatio="xMidYMax slice" aria-hidden="true"><path d="M0 46L180 22l180 24v10H0z" fill="#0f172a" opacity=".65"/><rect y="56" width="360" height="4" fill="#22d3ee" opacity=".8"/>';
    for (var x = 14; x < 360; x += 66) s += '<rect x="' + x + '" y="60" width="7" height="58" fill="#0f172a" opacity=".55"/><rect x="' + (x + 17) + '" y="70" width="36" height="26" rx="3" fill="#fde68a" opacity=".28"/><circle cx="' + (x + 35) + '" cy="63" r="2.5" fill="#fef9c3"/>';
    return s + '<rect x="130" y="38" width="100" height="16" rx="3" fill="#1d4ed8"/><text x="180" y="49.5" text-anchor="middle" font-size="9" font-weight="800" fill="#fff">METRO STATION</text><rect y="112" width="360" height="18" fill="#475569"/><rect y="112" width="360" height="3" fill="#facc15"/></svg>';
  })();
  var at = -1, COLS = [], top = 0, stale = null, last = null;
  var ink = function(c){ return 'color-mix(in srgb, ' + c + ' 75%, var(--text, #111827))'; };
  /* GPS se speed (m/s); null = pata nahi */
  function speed(v){
    clearTimeout(stale);
    if (v !== null && v * 3.6 > 140) return;
    var kmh = v === null || v < 0 ? null : Math.round(v * 3.6);
    if (kmh !== null){ top = Math.max(top, kmh); stale = setTimeout(function(){ speed(null); }, 15000); }
    if (!el('mtKm')) return;
    el('mtKm').textContent = kmh === null ? '--' : kmh;
    el('mtTop').textContent = top ? 'km/h · max ' + top : 'km/h';
    el('mtArc').style.strokeDasharray = Math.min(100, (kmh || 0) / 90 * 100) + ' 100';
    var sec = (kmh === null ? 5 : kmh < 3 ? 12 : Math.max(1.4, 6 - kmh / 15)).toFixed(0) + 's', t = box.querySelector('.mt-run svg');
    if (t && t.style.getPropertyValue('--sp') !== sec) t.style.setProperty('--sp', sec);
  }
  function move(){
    var line = el('mtLine'); if (!line || !line.querySelector('.me')) return;
    var n = P.length - 1, t = el('mtOut').textContent, m = /(\d+) station baaki/.exec(t);
    if (/aane wala|aa gaya/i.test(t)) at = n; else if (m) at = Math.max(0, n - Number(m[1]));
    frac = at < 0 ? 0 : at / n;
    line.querySelector('.me').style.left = frac * 100 + '%';
    [].forEach.call(line.querySelectorAll('i'), function(d, i){ d.style.background = i <= at ? COLS[i] : 'var(--card)'; d.className = at >= 0 && i === at + 1 ? 'cur' : ''; d.style.color = COLS[i]; });
    [].forEach.call(el('mtList').children, function(li, i){
      var d = li.firstChild; d.style.background = i <= at ? COLS[i] : 'transparent';
      d.className = at >= 0 && i === at + 1 ? 'cur' : ''; d.style.color = COLS[i];
      li.style.fontWeight = i === at + 1 && at >= 0 || li.dataset.ch ? 800 : 400;
    });
  }
  function sync(){
    ['mtFrom', 'mtTo'].forEach(function(id){ var s = el(id); if (s) box.querySelector('[data-find="' + id + '"]').value = s.value; });
  }
  function route(){
    sync();
    var pl = plan(), line = el('mtLine'); frac = 0; at = -1; P = pl ? pl.names : [];
    if (!pl){ line.innerHTML = el('mtList').innerHTML = el('mtPlan').innerHTML = ''; return; }
    var n = P.length - 1, size = n > 24 ? 8 : 12, E = pl.edges;
    COLS = P.map(function(x, i){ return E[Math.max(0, i - 1)].color; });
    var bars = E.map(function(e, i){ return '<b style="left:' + i * 100 / n + '%;width:' + 100 / n + '%;background:' + e.color + '"></b>'; }).join('');
    var dots = P.map(function(x, i){ return '<i style="left:' + i * 100 / n + '%;width:' + size + 'px;height:' + size + 'px;margin-left:-' + size / 2 + 'px;top:' + (31 - size / 2) + 'px;border-color:' + (pl.change[i] ? E[i].color : COLS[i]) + '"></i>'; }).join('');
    line.innerHTML = bars + dots + '<div class="me">' + TRAIN + '</div>';
    var legs = [];
    E.forEach(function(e){ var g = legs[legs.length - 1]; if (g && g.name === e.name){ g.n++; g.dir = e.dir; } else legs.push({ name: e.name, color: e.color, dir: e.dir, n: 1 }); });
    var changes = Object.keys(pl.change);
    el('mtPlan').innerHTML = '<b>' + n + ' stn · ' + changes.length + ' change</b>' + legs.map(function(g, i){
      return (i ? '<span class="mt-chg">🔁 ' + pl.names[changes[i - 1]] + '</span>' : '') + '<span class="mt-pill" style="background:' + g.color + (g.name === 'Yellow' ? ';color:#1f2937' : '') + '">' + g.name + ' · ' + g.n + (g.dir ? ' · ' + g.dir.replace(/ \(.*\)/, '') + ' side' : '') + '</span>';
    }).join('');
    el('mtList').innerHTML = P.map(function(x, i){ return '<li data-ch="' + (pl.change[i] ? 1 : '') + '" style="color:' + ink(COLS[i]) + '"><span style="border-color:' + COLS[i] + '"></span>' + (pl.change[i] ? '🔁 ' : '') + x + '</li>'; }).join('');
    move();
  }
  function buzz(long){
    try { navigator.vibrate(long ? [900,300,900,300,900] : [400,200,400]); } catch(e){}
  }
  function stop(msg){
    run++; clearInterval(poll); clearInterval(alarm); if (N) N.stop();
    if (watch !== null) navigator.geolocation.clearWatch(watch); watch = null;
    try { navigator.vibrate(0); } catch(e){}
    if (lock){ lock.release().catch(function(){}); lock = null; }
    last = null; speed(null); show(msg || 'Band hai');
  }
  function wake(){ if (navigator.wakeLock && watch !== null) navigator.wakeLock.request('screen').then(function(l){ lock = l; }).catch(function(){}); }
  document.addEventListener('visibilitychange', function(){ if (!document.hidden) wake(); });
  function watchNative(){
    clearInterval(poll); poll = setInterval(function(){ N.status().then(function(s){ speed(s.running && s.speed >= 0 ? s.speed : null); show(String(s.running ? s.text : 'Band hai').replace(/\n/g, '<br>')); if (!s.running) clearInterval(poll); }); }, 2000);
  }
  /* phone notification 500 m before every station */
  async function stationAlert(pl, i, n){
    if (!('Notification' in window) || Notification.permission !== 'granted') return;
    var title = '🚇 ' + pl.names[i] + ' in 500 m';
    var o = { body: (i < n ? '⏭️ Next station: ' + pl.names[i + 1] + '\n📍 ' + (n - i) + ' stop' + (n - i > 1 ? 's' : '') + ' to ' + pl.to : '🎯 This is your destination. Get ready to get off!')
        + (pl.change[i] ? '\n🔁 Change here to the ' + pl.change[i] + ' Line' : ''), tag: 'metro-stop', renotify: true, vibrate: [200, 100, 200] };
    try { var reg = navigator.serviceWorker && await navigator.serviceWorker.getRegistration(); if (reg && reg.showNotification) await reg.showNotification(title, o); else new Notification(title, o); } catch(e){}
  }
  function web(pl, q){
    var n = q.length - 1, begun = false, prog = 0, hits = 0;
    watch = navigator.geolocation.watchPosition(function(g){
      var p = [g.coords.latitude, g.coords.longitude];
      var s = g.coords.speed;
      if ((s === null || isNaN(s)) && last && g.timestamp - last.t >= 2000 && g.coords.accuracy < 60) s = dist(last.p, p) / ((g.timestamp - last.t) / 1000);
      if (!last || g.timestamp - last.t >= 2000) last = { p: p, t: g.timestamp };
      speed(g.coords.accuracy > 300 || s === null || isNaN(s) ? null : s);
      if (g.coords.accuracy > 300) return show('📡 GPS kamzor hai (underground me aisa hota hai)');
      var best = 1e12, next = 1;
      for (var i = 0; i < n; i++){
        var a = q[i], b = q[i+1], k = Math.cos(a[0] * Math.PI / 180), x = (b[1]-a[1])*k, y = b[0]-a[0];
        var t = Math.max(0, Math.min(1, ((p[1]-a[1])*k*x + (p[0]-a[0])*y) / (x*x + y*y || 1))), d = dist(p, [a[0]+t*y, a[1]+t*(b[1]-a[1])]);
        if (d < best){ best = d; next = i + 1; }
      }
      /* tick tabhi: safar start station se shuru ho, aur aage ek-ek station badhe (door ki chhalaang 3 baar pakki ho tab) */
      if (!begun){
        if (dist(p, q[0]) <= 700 || (next === 1 && best <= 500)) begun = true;
        else return show('⏳ GPS aapko ' + pl.from + ' se ' + (dist(p, q[0])/1000).toFixed(1) + ' km door dikha raha hai (±' + Math.round(g.coords.accuracy) + ' m). Wahan pahunchne par tracking shuru hogi, ya "Kahan se" station badlo.');
      }
      if (best <= 2000){
        var cand = next - 1;
        if (cand > prog + 1){ if (++hits >= 3){ prog = cand; hits = 0; } }
        else { hits = 0; if (cand > prog) prog = cand; }
        if (prog + 1 < n && dist(p, q[prog + 1]) < 150) prog++;
      }
      next = prog + 1;
      if (next <= n && !rung['s' + next] && dist(p, q[next]) <= 500){ rung['s' + next] = 1; stationAlert(pl, next, n); }
      var end = dist(p, q[n]);
      if (end <= 500 && prog >= n - 2){ if (!rung.end){ rung.end = 1; put('ks_metro_go', {}); window.metroAuto.arrived(); var c = 0, deep = window.metroAuto.native().sleep; buzz(1);
        /* neend mode: 5 minute tak, har baar pehle se lambi vibration, jab tak tap na karo */
        alarm = setInterval(function(){ if (++c > (deep ? 46 : 16)) return clearInterval(alarm); if (!deep) return buzz(1); var on = Math.min(3000, 500 + c * 150); try { navigator.vibrate([on, 200, on]); } catch(x){} }, deep ? 6500 : 3500); toast('🚇 Arriving at ' + pl.to + '!'); } return show('🔔 You have reached ' + pl.to + '! ' + Math.round(end) + ' m'); }
      Object.keys(pl.change).forEach(function(i){ if (!rung[i] && dist(p, q[i]) <= 500){ rung[i] = 1; buzz(); toast('🔁 ' + pl.names[i] + ' is coming up: change to the ' + pl.change[i] + ' Line'); } });
      if (best > 2000) return show('⚠️ Aap chune hue raaste se door ho (' + (best/1000).toFixed(1) + ' km)');
      var m = dist(p, q[next]); for (var j = next; j < n; j++) m += dist(q[j], q[j+1]);
      show('<div style="font-size:28px;font-weight:800">' + (n - next + 1) + ' station baaki</div><div style="font-size:19px">📏 ~' + (m/1000).toFixed(1) + ' km</div><div class="muted">Agla: <b>' + pl.names[next] + '</b></div>');
    }, function(e){ stop(e.code === 1 ? '❌ Location permission allow karo' : '📡 Location nahi mili, station dobara chuno'); }, { enableHighAccuracy: true, maximumAge: 5000 });
    wake();
  }
  function start(){
    var pl = plan(); if (!pl) return toast('Start aur End station chuno', true);
    if ('Notification' in window && Notification.permission === 'default') Notification.requestPermission();
    stop(); var me = run; put('ks_metro_go', { at: Date.now(), on: 1 }); rung = {}; frac = 0; top = 0; show('📡 Stations ki location la rahe hain…');
    load([pl.from, pl.to].concat(Object.keys(pl.change).map(function(i){ return pl.names[i]; }))).then(function(){
      if (me !== run) return;
      if (!pos(pl.from) || !pos(pl.to)) return show('❌ Station ki location nahi mili. Internet check karo.');
      return here().then(function(p){ if (me === run) begin(p ? fromHere(pl, p) : pl, me); });
    });
  }
  function here(){
    return new Promise(function(ok){ navigator.geolocation.getCurrentPosition(function(g){ ok(g.coords.accuracy > 300 ? null : [g.coords.latitude, g.coords.longitude]); }, function(){ ok(null); }, { enableHighAccuracy: true, timeout: 20000, maximumAge: 10000 }); });
  }
  /* aap chune hue Start se door ho aur kisi station ke paas ho, to wahi Start ban jata hai; wo End hi ho to raasta ulta */
  function fromHere(pl, p){
    if (dist(p, pos(pl.from)) <= 700) return pl;
    var near = null, best = 1500;
    window.metroNames().forEach(function(n){ var q = pos(n); if (q && dist(p, q) < best){ best = dist(p, q); near = n; } });
    if (!near || near === pl.from) return pl;
    var to = near === pl.to ? pl.from : pl.to;
    if (el('mtFrom')){ el('mtFrom').value = near; el('mtTo').value = to; }
    put('ks_metro3', { from: near, to: to }); route();
    toast('📍 Aap ' + near + ' par ho: raasta ' + near + ' → ' + to);
    return plan() || pl;
  }
  function begin(pl, me){
    load([pl.from, pl.to]).then(function(){
      if (me !== run) return;
      var q = points(pl);
      if (!N){ window.metroAuto.started(pl, false); return web(pl, q); }
      navigator.geolocation.getCurrentPosition(function(){
        if (me !== run) return;
        N.start(Object.assign({ path: pl.names.map(function(x, i){ return [x, q[i][0], q[i][1], pl.change[i] ? 1 : 0, pl.change[i] || '']; }) }, window.metroAuto.native())).then(function(){ window.metroAuto.started(pl, true); toast('Alert chalu. Ab screen band kar sakte ho'); watchNative(); }).catch(function(){ show('❌ Alert shuru nahi hua. Location permission allow karo'); });
      }, function(){ show('❌ Location ON karo aur permission allow karo'); }, { enableHighAccuracy: true, timeout: 20000 });
    });
  }
  /* station chunte hi shuru; "Kahan se" khali ho to paas wala station apne aap */
  function auto(){
    var c = get('ks_metro3'); if (!c.to) return;
    if (c.from){ if (c.from !== c.to) start(); else { stop(); show('Dono station alag chuno'); } return; }
    stop(); var me = run; show('📡 Aapka station dhoond rahe hain…');
    load([c.to]).then(here).then(function(p){
      if (me !== run) return;
      var near = null, best = 1500;
      if (p) window.metroNames().forEach(function(n){ var q = pos(n); if (q && n !== c.to && dist(p, q) < best){ best = dist(p, q); near = n; } });
      if (!near) return show('"Kahan se" station bhi chuno');
      el('mtFrom').value = near; put('ks_metro3', { from: near, to: c.to }); route(); start();
    });
  }
  /* screen dobara kholne par adhoora safar apne aap chalu */
  function resume(){
    var go = get('ks_metro_go'), live = go.on && Date.now() - go.at < 3 * 3600000;
    if (!N){ if (live && watch === null) auto(); return; }
    N.status().then(function(s){
      if (s.running) return watchNative();
      if (live && !(s.arrivedAt > go.at) && !(s.stoppedAt > go.at)) auto();
    });
  }
  window.metroPos = pos; window.metroLoad = load;
  window.metroOpen = function(){
    var c = get('ks_metro3'), names = window.metroNames();
    var opts = function(v){ return '<option value="">— Station chuno —</option>' + names.map(function(x){ return '<option' + (x === v ? ' selected' : '') + '>' + x + '</option>'; }).join(''); };
    var side = function(id, v, label){ return '<div><small>' + label + '</small><input class="input" type="search" autocomplete="off" data-find="' + id + '" placeholder="Station likho…"><select id="' + id + '" hidden>' + opts(v) + '</select><div class="mt-dd" data-dd="' + id + '" hidden></div></div>'; };
    box = openModal('<div class="mt-ban">' + STATION + '<div class="mt-top"><b class="mt-title">🚇 DELHI METRO</b><button type="button" id="mtX">✕</button></div><div class="mt-run">' + LONG + '</div><div class="mt-rail"></div></div>' +
      '<div class="mt-sel">' + side('mtFrom', c.from, '🟢 Kahan se') + '<button type="button" class="btn ghost sm" id="mtSwap">⇄</button>' + side('mtTo', c.to, '🔴 Kahan tak') + '</div>' +
      '<details><summary>⚙️ Saved route · WhatsApp · Kiraya</summary><div id="mtAuto"></div></details>' +
      '<div id="mtPlan"></div><div class="mt-line" id="mtLine"></div><div class="mt-dash"><div class="mt-spd"><svg viewBox="0 0 100 62"><path d="M10 54a40 40 0 0 1 80 0" class="bg"/><path d="M10 54a40 40 0 0 1 80 0" class="fg" id="mtArc" pathLength="100"/></svg><b id="mtKm">--</b><small id="mtTop">km/h</small></div><div id="mtOut">' + state + '</div></div>' +
      '<button type="button" class="btn ghost" id="mtTest">📳 Vibration test</button>' +
      '<ul id="mtList"></ul>' +
      '<div class="muted" style="font-size:11px">' + (N ? 'Screen band kar sakte ho.' : 'App khuli, screen on rakho.') + ' Underground me GPS nahi milta.</div><div class="mt-brand">✨ AKS_VCS ✨<span>METRO LIVE</span></div>');
    box.querySelector('.modal').classList.add('mt-c');
    var pick = function(sel){ sel.dispatchEvent(new Event('change', { bubbles: true })); };
    var md = box.querySelector('.modal');
    var dd = function(id){ return md.querySelector('[data-dd="' + id + '"]'); };
    var close = function(){ [].forEach.call(md.querySelectorAll('.mt-dd'), function(x){ x.hidden = true; }); sync(); };
    /* likhe hue se shuru hone wale naam pehle; har naam ke saath uski line ke colour */
    var suggest = function(id, text){
      var q = text.trim().toLowerCase(), found = names.filter(function(n){ return n.toLowerCase().indexOf(q) > -1; });
      found.sort(function(a, b){ return (b.toLowerCase().indexOf(q) === 0) - (a.toLowerCase().indexOf(q) === 0); });
      var x = dd(id);
      x.innerHTML = found.map(function(n){ return '<button type="button" data-for="' + id + '" data-st="' + n + '"><span style="color:' + ink(window.metroColorsOf(n)[0]) + '">' + n + '</span>' + window.metroColorsOf(n).map(function(c){ return '<em style="background:' + c + '"></em>'; }).join('') + '</button>'; }).join('') || '<p class="muted">Station nahi mila</p>';
      x.hidden = false; x.scrollTop = 0;
    };
    md.addEventListener('input', function(e){ var id = e.target.dataset.find; if (id) suggest(id, e.target.value); });
    md.addEventListener('focusin', function(e){ var id = e.target.dataset.find; if (!id) return; close(); e.target.value = ''; suggest(id, ''); });
    md.addEventListener('keydown', function(e){ if (e.key === 'Escape' || e.key === 'Enter'){ if (e.key === 'Enter'){ var b = dd(e.target.dataset.find); if (b && b.querySelector('button') && e.target.value) b.querySelector('button').click(); } e.target.blur(); close(); } });
 md.style.overflowY = 'auto';
    /* full screen */
    box.style.setProperty('padding', '0', 'important');
    [['width','100%'],['max-width','100%'],['height','100%'],['max-height','100%'],['margin','0'],['border-radius','0'],['box-sizing','border-box'],['padding-top','calc(14px + env(safe-area-inset-top, 0px))']].forEach(function(x){ md.style.setProperty(x[0], x[1], 'important'); });
    md.addEventListener('click', function(e){
      var id = e.target.id;
      if (e.target.closest('#mtOut') && (rung.end || el('mtOut').textContent.indexOf('aane wala') > -1)){ clearInterval(alarm); try { navigator.vibrate(0); } catch(x){} if (N) N.stop(); put('ks_metro_go', {}); }
      if (id === 'mtTest') buzz();
      if (e.target.closest('#mtX')) box.remove();
      if (id === 'mtSwap'){ var a = el('mtFrom').value; el('mtFrom').value = el('mtTo').value; el('mtTo').value = a; pick(el('mtFrom')); }
      var st = e.target.closest('[data-st]');
      if (st){ var sel = el(st.dataset.for); sel.value = st.dataset.st; if (document.activeElement) document.activeElement.blur(); close(); pick(sel); }
      else if (!e.target.dataset.find && !e.target.closest('.mt-dd')) close();
    });
    md.addEventListener('change', function(e){ if (e.target.id !== 'mtFrom' && e.target.id !== 'mtTo') return; put('ks_metro3', { from: el('mtFrom').value, to: el('mtTo').value }); if (watch !== null || N) stop(); window.metroAuto.cancel(); route(); auto(); });
    route();
    window.metroAuto.panel(box, function(a, b){ el('mtFrom').value = a; el('mtTo').value = b; put('ks_metro3', { from: a, to: b }); route(); start(); });
    resume();
  };
})();
