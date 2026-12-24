/* KS · Metro automation: saved routes (one tap), WhatsApp update, trip log aur kharcha */
(function(){
  'use strict';
  var get = function(k, d){ try { return JSON.parse(localStorage.getItem(k)) || d; } catch(e){ return d; } };
  var put = function(k, v){ try { localStorage.setItem(k, JSON.stringify(v)); } catch(e){} };
  var cfg = function(){ return get('ks_metro_auto', { wa: true, fare: '', saved: [] }); };
  /* 500 m wala message ek baar ke liye ON; baad me Settings se band kar sakte ho */
  if (!get('ks_metro_wa_on', 0)){ var c0 = cfg(); c0.wa = true; put('ks_metro_auto', c0); put('ks_metro_wa_on', 1); }
  var C = window.Capacitor, N = C && C.isNativePlatform && C.isNativePlatform() && C.isPluginAvailable('KsMetro') ? C.Plugins.KsMetro : null;
  var esc = function(s){ return String(s).replace(/[&<>"]/g, function(c){ return '&#' + c.charCodeAt(0) + ';'; }); };
  var two = function(n){ return (n < 10 ? '0' : '') + n; };
  var hm = function(d){ return two(d.getHours()) + ':' + two(d.getMinutes()); };
  var send = function(kind, t){
    var msg = kind === 'report' ? t.text : kind === 'test' ? 'Metro WhatsApp test' : (kind === 'start' ? 'Metro safar shuru: ' : 'Metro: pahunchne wala hu: ') + t.from + ' → ' + t.to;
    note(true, 'Bhej rahe hain…', msg);
    return api('metroTrip', { kind: kind, from: t.from, to: t.to, mins: t.mins, num: cfg().num || '', num2: cfg().num2 || '', month: t.month, count: t.count, total: t.total, top: t.top })
      .then(function(r){ if (!r.sent) throw new Error('Server ne message nahi bheja'); note(true, r.self ? 'Ye aapka hi linked WhatsApp number hai: message "Message yourself" chat me hai, notification nahi aayega. Notification ke liye doosra number daalo.' : 'Server ne message WhatsApp ko de diya', msg); })
      .catch(function(e){ var why = (e && e.message) || String(e); note(false, 'Nahi gaya: ' + why, msg); toast('WhatsApp nahi gaya: ' + why, true); });
  };
  var busy = false;
  /* aakhri WhatsApp ka jawab panel me tika rehta hai, taaki wajah padh sako */
  function status(){
    var x = document.getElementById('mtWa'), s = get('ks_metro_wa', null); if (!x || !s) return;
    var num = String(cfg().num || '').replace(/\D/g, ''); if (num.length === 10) num = '91' + num;
    x.innerHTML = '<div class="muted">' + esc(s.text) + '</div>' + (!s.ok && num ? '<a class="btn ghost sm" target="_blank" rel="noopener" href="https://wa.me/' + num + '?text=' + encodeURIComponent(s.msg) + '">WhatsApp khol kar khud bhejo</a>' : '');
  }
  var note = function(ok, text, msg){ put('ks_metro_wa', { ok: ok, text: hm(new Date()) + ' · ' + text, msg: msg }); status(); };
  function arrived(){
    var t = get('ks_metro_trip', null); if (!t || busy) return;
    if (Date.now() - t.at > 4 * 3600000) return put('ks_metro_trip', null);
    var a = new Date(t.at), end = new Date(t.arrivedAt || Date.now()), note = 'Metro: ' + t.from + ' → ' + t.to + ' (' + hm(a) + '–' + hm(end) + ')';
    if (!t.native && t.wa && !t.sent){ t.sent = 1; put('ks_metro_trip', t); send('arrive', t); }
    var done = function(){ put('ks_metro_trips', [{ at: t.at, from: t.from, to: t.to, fare: t.fare || 0 }].concat(get('ks_metro_trips', [])).slice(0, 300)); put('ks_metro_log', [note].concat(get('ks_metro_log', [])).slice(0, 20)); put('ks_metro_trip', null); busy = false; };
    if (!(t.fare > 0)) return done();
    if (!S.token || !S.d) return;
    busy = true;
    api('addExpense', { date: a.getFullYear() + '-' + two(a.getMonth() + 1) + '-' + two(a.getDate()), amount: t.fare, category: 'Travel', note: note })
      .then(function(r){ S.d.expenses.push(r.expense); done(); toast('Metro kharcha jud gaya: ₹' + t.fare); })
      .catch(function(){ busy = false; });
  }
  /* screen band thi to app khulne par pata chalta hai ki pahunch gaye */
  setInterval(function(){
    var t = get('ks_metro_trip', null); if (!t || document.hidden) return;
    if (t.arrivedAt) return arrived();
    if (N) N.status().then(function(s){ if (s.arrivedAt > t.at){ t.arrivedAt = s.arrivedAt; put('ks_metro_trip', t); arrived(); } });
  }, 5000);
  /* mahine ki report: back = 0 ye mahina, 1 pichhla */
  function report(back){
    var d = new Date(), m = new Date(d.getFullYear(), d.getMonth() - back, 1), next = new Date(m.getFullYear(), m.getMonth() + 1, 1);
    var list = get('ks_metro_trips', []).filter(function(x){ return x.at >= +m && x.at < +next; });
    if (!list.length) return null;
    var by = {}; list.forEach(function(x){ var k = x.from + ' - ' + x.to; by[k] = (by[k] || 0) + 1; });
    var top = Object.keys(by).sort(function(a, b){ return by[b] - by[a]; })[0];
    var month = m.toLocaleString('en-IN', { month: 'long', year: 'numeric' }), total = list.reduce(function(s, x){ return s + (Number(x.fare) || 0); }, 0);
    return { month: month, count: list.length, total: total, top: top, from: '', to: '', mins: 0, text: 'Metro report ' + month + ': ' + list.length + ' safar, kiraya Rs ' + total };
  }
  /* naye mahine me app khulte hi pichhle mahine ki report ek baar */
  function monthly(){
    if (!cfg().report || !S.token) return;
    var d = new Date(), k = d.getFullYear() + '-' + d.getMonth(); if (get('ks_metro_rep', '') === k || busy) return;
    var r = report(1); if (!r) return;
    put('ks_metro_rep', k);
    send('report', r).then(function(){ if (!(get('ks_metro_wa', {}).ok)) put('ks_metro_rep', ''); });
  }
  /* saved route ke station par ho to alert apne aap (app khulte hi / wapas aate hi) */
  var looking = false;
  function near(){
    var c = cfg(); if (!c.autoGo || !c.saved.length || !S.token || document.hidden || looking || !window.metroPos) return;
    var go = get('ks_metro_go', {}); if (Date.now() - (get('ks_metro_trip', {}).at || 0) < 4 * 3600000 || Date.now() - (go.at || 0) < 90 * 60000) return;
    if (!navigator.permissions) return;
    looking = true;
    navigator.permissions.query({ name: 'geolocation' }).then(function(p){
      if (p.state !== 'granted'){ looking = false; return; }
      var names = []; c.saved.forEach(function(r){ names.push(r[0], r[1]); });
      return window.metroLoad(names).then(function(){
        navigator.geolocation.getCurrentPosition(function(g){
          looking = false;
          if (g.coords.accuracy > 300) return;
          var best = 500, pick = null, k = Math.PI / 180, lat = g.coords.latitude, lng = g.coords.longitude;
          c.saved.forEach(function(r){ [[r[0], r[1]], [r[1], r[0]]].forEach(function(x){
            var q = window.metroPos(x[0]); if (!q) return;
            var m = 6371000 * Math.hypot((q[0] - lat) * k, (q[1] - lng) * k * Math.cos(lat * k));
            if (m < best){ best = m; pick = x; }
          }); });
          if (!pick) return;
          put('ks_metro3', { from: pick[0], to: pick[1] }); put('ks_metro_go', { at: Date.now(), on: 1 });
          window.metroOpen(); toast('📍 ' + pick[0] + ' → ' + pick[1] + ' alert apne aap chalu');
        }, function(){ looking = false; }, { enableHighAccuracy: true, timeout: 20000, maximumAge: 30000 });
      });
    }).catch(function(){ looking = false; });
  }
  setTimeout(function(){ near(); monthly(); }, 6000);
  document.addEventListener('visibilitychange', function(){ if (!document.hidden){ near(); monthly(); } });
  window.metroAuto = {
    native: function(){ return { wa: !!cfg().wa, num: cfg().num || '', num2: cfg().num2 || '', sleep: !!cfg().sleep, api: API_URL, token: String(S.token || '') }; },
    started: function(pl, isNative){
      var c = cfg(), t = { from: pl.from, to: pl.to, mins: (pl.names.length - 1) * 2 + Object.keys(pl.change).length * 5, at: Date.now(), fare: Number(c.fare) || 0, wa: !!c.wa, native: isNative };
      put('ks_metro_trip', t);
    },
    arrived: function(){ var t = get('ks_metro_trip', null); if (t){ t.arrivedAt = Date.now(); put('ks_metro_trip', t); arrived(); } },
    cancel: function(){ put('ks_metro_trip', null); },
    panel: function(box, go){
      var host = box.querySelector('#mtAuto');
      function draw(){
        var c = cfg(), log = get('ks_metro_log', []);
        host.innerHTML = c.saved.map(function(r, i){ return '<div style="display:flex;gap:6px;margin-top:8px"><button type="button" class="btn" style="flex:1" data-go="' + i + '">⚡ ' + esc(r[0]) + ' → ' + esc(r[1]) + '</button><button type="button" class="btn ghost sm" data-del="' + i + '">✕</button></div>'; }).join('')
          + '<button type="button" class="btn ghost sm" data-save="1" style="margin-top:8px">⭐ Ye route save karo</button>'
          + '<label style="display:block;margin-top:8px"><input type="checkbox" data-wa="1"' + (c.wa ? ' checked' : '') + '> Station se 500 m pehle WhatsApp message bhejo</label>'
          + '<input class="input" type="tel" data-num="1" placeholder="WhatsApp number (khali = purana alert number)" value="' + esc(c.num || '') + '" style="margin-top:6px">'
          + '<input class="input" type="tel" data-num2="1" placeholder="Family ka number (500 m wala message inhe bhi)" value="' + esc(c.num2 || '') + '" style="margin-top:6px">'
          + [['autoGo', 'Saved route ke station par app kholte hi alert apne aap'], ['sleep', '😴 Neend mode: tap karne tak tez vibration'], ['report', 'Har mahine ki report WhatsApp par']].map(function(o){ return '<label style="display:block;margin-top:8px"><input type="checkbox" data-opt="' + o[0] + '"' + (c[o[0]] ? ' checked' : '') + '> ' + o[1] + '</label>'; }).join('')
          + '<button type="button" class="btn ghost sm" data-rep="1" style="margin-top:6px">📊 Is mahine ki report bhejo</button>'
          + '<button type="button" class="btn ghost sm" data-test="1" style="margin-top:6px">WhatsApp test bhejo</button><div id="mtWa"></div>'
          + '<input class="input" type="number" min="0" data-fare="1" placeholder="Kiraya ₹ (kharche me apne aap judega)" value="' + esc(c.fare) + '" style="margin-top:6px">'
          + (log.length ? '<details style="margin-top:6px"><summary>Pichhle safar</summary>' + log.map(function(x){ return '<div class="muted">' + esc(x) + '</div>'; }).join('') + '</details>' : '');
        status();
      }
      host.addEventListener('click', function(e){
        var b = e.target.closest('button'); if (!b) return;
        var c = cfg();
        if (b.dataset.rep){ var rp = report(0); return rp ? send('report', rp) : toast('Is mahine abhi koi safar nahi', true); }
        if (b.dataset.test) return send('test', { from: '', to: '', mins: 0 });
        if (b.dataset.go) return go(c.saved[b.dataset.go][0], c.saved[b.dataset.go][1]);
        if (b.dataset.del) c.saved.splice(Number(b.dataset.del), 1);
        if (b.dataset.save){
          var a = box.querySelector('#mtFrom').value, z = box.querySelector('#mtTo').value;
          if (!a || !z || a === z) return toast('Pehle Start aur End chuno', true);
          c.saved = c.saved.filter(function(r){ return r[0] !== a || r[1] !== z; }).concat([[a, z]]).slice(-4);
        }
        put('ks_metro_auto', c); draw();
      });
      host.addEventListener('input', function(e){
        var c = cfg();
        if (e.target.dataset.wa) c.wa = e.target.checked;
        if (e.target.dataset.num) c.num = e.target.value.trim();
        if (e.target.dataset.num2) c.num2 = e.target.value.trim();
        if (e.target.dataset.opt) c[e.target.dataset.opt] = e.target.checked;
        if (e.target.dataset.fare) c.fare = e.target.value;
        put('ks_metro_auto', c);
      });
      draw();
    }
  };
})();
