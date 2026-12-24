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
  var show = function(h){ state = h; var x = el('mtOut'); if (x) x.innerHTML = h; };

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
    var c = get('ks_metro'), from = c.from, to = c.to;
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
    var c = get('ks_metro'); if (c.from === undefined) c = { from: 13, to: 0 }; put('ks_metro', c);
    var opts = function(v){ return S_.map(function(s, i){ return '<option value="' + i + '"' + (i === v ? ' selected' : '') + '>' + s[0] + '</option>'; }).join(''); };
    box = openModal('<h3>🚇 Metro · Red Line</h3><p class="muted">Start station</p><select class="input" id="mtFrom">' + opts(c.from) + '</select><p class="muted" style="margin-top:8px">End station (jahan utarna hai)</p><select class="input" id="mtTo">' + opts(c.to) + '</select>' +
      '<div id="mtOut" style="text-align:center;margin:16px 0">' + state + '</div><div style="display:flex;gap:8px;flex-wrap:wrap"><button type="button" class="btn" id="mtGo">▶ Start</button><button type="button" class="btn ghost" id="mtStop">■ Stop</button><button type="button" class="btn ghost" id="mtTest">📳 Test</button></div>' +
      '<button type="button" class="btn soft sm" id="mtFix" style="margin-top:10px">📍 Main abhi End station par hu, location save karo</button><p class="muted" style="margin-top:8px;font-size:12px">' + (N ? 'Start dabane ke baad screen band kar sakte ho.' : 'Website/purani app me: app khuli aur screen on rakho.') + '</p>');
    if (N){ watchNative(); }
    box.querySelector('.modal').addEventListener('click', function(e){
      var id = e.target.id;
      if (id === 'mtGo') start();
      if (id === 'mtStop') stop();
      if (id === 'mtTest'){ try { navigator.vibrate([800, 300, 800]); } catch(x){} toast('Vibration test'); }
      if (id === 'mtFix') navigator.geolocation.getCurrentPosition(function(g){
        var i = +el('mtTo').value, p = [g.coords.latitude, g.coords.longitude];
        if (g.coords.accuracy > 100 || dist(p, [S_[i][1], S_[i][2]]) > 1000) return toast('Location sahi nahi lag rahi, station par dobara try karo', true);
        fix[i] = p; put('ks_metro_fix', fix); toast(S_[i][0] + ' ki location save ho gayi');
      }, function(){ toast('Location nahi mili', true); }, { enableHighAccuracy: true });
    });
    box.querySelector('.modal').addEventListener('change', function(){ put('ks_metro', { from: +el('mtFrom').value, to: +el('mtTo').value }); if (watch !== null) start(); });
  };
})();
