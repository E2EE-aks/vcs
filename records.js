/* KS · Records tab  (Attendance ke bagal me)
   + dabao -> category chuno:
     📱 Recharge / 🛡️ Insurance / 🔁 Subscription / 📌 Other : naam, date, validity (din) ya expiry date  ->  "kitne din me expire hoga" turant dikhta hai.
     ⛽ Petrol : date, kitne ₹ ka dalwaya, rate/L  ->  mileage (km/L) aur roz ke km ke hisab se batata hai kitne din chalega.
   WhatsApp alert (server se): expiry se 3 din, 1 din pehle aur expiry wale din; petrol khatam hone se 1 din pehle aur khatam hone wale din.
   Data: Code.gs ke 2 naye actions (recGet, recSave). Alerts: server.js ka recWatch. */
(function(){
  'use strict';
  var WD = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'], MN = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  var CATS = [['recharge', '📱 Recharge'], ['petrol', '⛽ Petrol'], ['insurance', '🛡️ Insurance'], ['subs', '🔁 Subscription'], ['other', '📌 Other']];
  var CN = {}; CATS.forEach(function(c){ CN[c[0]] = c[1]; });
  var $ = function(s, r){ return (r || document).querySelector(s); };
  var esc = function(v){ return String(v == null ? '' : v).replace(/[&<>"']/g, function(c){ return { '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[c]; }); };
  var say = function(m, bad){ try { toast(m, bad); } catch(e){} };
  var D = { items:[], fuel:{ mileage:45, rate:0, daily:30 }, wa:'', alerts:true, alertAt:'09:00', loaded:false, loading:false, err:'', user:'', msg:'' };
  var lastDay = '';

  try { TITLES.records = ['Records', 'Recharge, petrol aur expiry ka record']; } catch(e){}
  try { NAV_GRP.records = 'Overview'; } catch(e){}

  /* ---------- dates ---------- */
  function p2(n){ return (n < 10 ? '0' : '') + n; }
  function ymd(d){ return d.getFullYear() + '-' + p2(d.getMonth() + 1) + '-' + p2(d.getDate()); }
  function todayS(){ return ymd(new Date()); }
  function dayN(s){ var a = String(s || '').split('-'); return a.length === 3 ? Math.round(Date.UTC(+a[0], +a[1] - 1, +a[2]) / 86400000) : NaN; }
  function isoOf(n){ return new Date(n * 86400000).toISOString().slice(0, 10); }
  function okDate(s){ return /^\d{4}-\d{2}-\d{2}$/.test(String(s || '')) && !isNaN(dayN(s)); }
  function pretty(s){ if (!okDate(s)) return '-'; var a = s.split('-'), d = new Date(Date.UTC(+a[0], +a[1] - 1, +a[2])); return WD[d.getUTCDay()] + ', ' + (+a[2]) + ' ' + MN[+a[1] - 1] + (+a[0] !== new Date().getFullYear() ? ' ' + a[0] : ''); }
  function dleft(s){ return dayN(s) - dayN(todayS()); }
  function r1(n){ return Math.round(n * 10) / 10; }
  function inr(n){ return '₹' + Number(n || 0).toLocaleString('en-IN'); }
  function dinTxt(n){ return n === 0 ? 'aaj' : n === 1 ? 'kal' : n + ' din'; }

  /* ---------- petrol model (same maths as server.js recPetrol_) ----------
     Har fill ka litre = ₹ / rate.  Roz ka use = (roz km) / mileage litre.  Pichhla bacha petrol naye fill me judta jata hai. */
  function petrol(items, today){
    var F = D.fuel, mil = +F.mileage, daily = +F.daily;
    var fl = (items || []).filter(function(x){ return x.cat === 'petrol' && +x.ltr > 0 && okDate(x.date); })
      .sort(function(a, b){ return a.date < b.date ? -1 : a.date > b.date ? 1 : (a.c || 0) - (b.c || 0); });
    if (!fl.length || !(mil > 0) || !(daily > 0)) return null;
    var lpd = daily / mil, tank = 0, prev = null;
    fl.forEach(function(f){ var n = dayN(f.date); if (prev !== null) tank = Math.max(0, tank - (n - prev) * lpd); tank += +f.ltr; prev = n; });
    var t = dayN(today || todayS()), rem = Math.max(0, tank - Math.max(0, t - prev) * lpd), emptyN = prev + Math.floor(tank / lpd);
    return { lastId:fl[fl.length - 1].id, tank:tank, rem:rem, kmLeft:rem * mil, daysLeft:Math.max(0, emptyN - t), emptyN:emptyN, emptyIso:isoOf(emptyN), over:emptyN < t };
  }

  /* ---------- server ---------- */
  function ready(){ try { return typeof S !== 'undefined' && !!S.token && !!S.d; } catch(e){ return false; } }
  function userKey(){ try { return String((S.me && (S.me.username || S.me.id || S.me.name)) || '') + '|' + String(S.as || ''); } catch(e){ return ''; } }
  function onView(){ try { return S.view === 'records'; } catch(e){ return false; } }
  function reset(){ D.items = []; D.fuel = { mileage:45, rate:0, daily:30 }; D.wa = ''; D.alerts = true; D.alertAt = '09:00'; D.loaded = false; D.msg = ''; }
  function load(){
    if (D.loading || !ready()) return Promise.resolve();
    D.loading = true; D.err = ''; var uk = userKey();
    return api('recGet', {}).then(function(r){
      var o = {}; try { o = JSON.parse(r.data || '{}') || {}; } catch(e){ o = {}; }
      D.items = Array.isArray(o.items) ? o.items : [];
      var f = o.fuel || {}; D.fuel = { mileage:+f.mileage > 0 ? +f.mileage : 45, rate:+f.rate > 0 ? +f.rate : 0, daily:+f.daily > 0 ? +f.daily : 30 };
      D.wa = String(o.wa || ''); D.alerts = o.alerts !== false; D.alertAt = /^\d\d:\d\d$/.test(o.alertAt || '') ? o.alertAt : '09:00';
      D.loaded = true; D.user = uk;
    }).catch(function(e){ D.err = (e && e.message) || 'Load nahi ho paya'; }).then(function(){ D.loading = false; draw(); });
  }
  function save(){ return api('recSave', { data:JSON.stringify({ items:D.items, fuel:D.fuel, wa:D.wa, alerts:D.alerts, alertAt:D.alertAt }) }); }
  function find(id){ for (var i = 0; i < D.items.length; i++) if (D.items[i].id === id) return D.items[i]; return null; }

  /* ---------- styles ---------- */
  var css = document.createElement('style');
  css.textContent = [
    '#recRoot .rc-head{display:flex;align-items:center;justify-content:space-between;gap:10px}',
    '#recRoot .rc-head h3{margin:0}',
    '.rc-btns{display:flex;gap:8px;align-items:center}',
    '.rc-plus{width:48px;height:48px;border-radius:50%;border:0;background:var(--brand);color:var(--on-brand);font-size:30px;line-height:1;cursor:pointer;box-shadow:var(--shadow);flex:none}',
    '.rc-gear{width:42px;height:42px;border-radius:50%;border:1px solid var(--line);background:var(--card);color:var(--ink);font-size:19px;cursor:pointer;flex:none}',
    '.rc-msg{margin-top:12px;padding:10px 12px;border-radius:10px;background:var(--good-soft);color:var(--good);font-weight:700}',
    '.rc-pet{display:flex;flex-direction:column;gap:6px}',
    '.rc-big{font-size:calc(30px*var(--fs));font-weight:800;line-height:1.15}',
    '.rc-chips{display:flex;gap:8px;flex-wrap:wrap;margin-top:4px}',
    '.rc-low{background:var(--warn-soft);border-radius:12px;padding:12px;margin:-4px}',
    '.rc-row{display:flex;align-items:center;gap:12px;padding:11px 0;border-top:1px solid var(--line)}',
    '.rc-badge{min-width:64px;text-align:center;border-radius:10px;padding:7px 6px;font-weight:800;font-size:calc(13px*var(--fs));background:var(--soft2);color:var(--muted);flex:none;line-height:1.2}',
    '.rc-badge b{display:block;font-size:calc(20px*var(--fs))}',
    '.rc-badge.g{background:var(--good-soft);color:var(--good)}.rc-badge.w{background:var(--warn-soft);color:var(--warn,#d97706)}.rc-badge.r{background:var(--bad-soft);color:var(--bad)}',
    '.rc-m{flex:1;min-width:0;display:flex;flex-direction:column;gap:2px}',
    '.rc-m small{color:var(--muted)}',
    '.rc-t{display:flex;gap:6px;flex:none}',
    '.rc-ib{border:1px solid var(--line);background:var(--card);color:var(--ink);border-radius:9px;width:34px;height:34px;cursor:pointer;font-size:15px}',
    '.rc-prev{margin:2px 0 10px;padding:9px 11px;border-radius:10px;background:var(--soft2);font-weight:600;line-height:1.45}'
  ].join('\n');
  document.head.appendChild(css);

  /* ---------- the tab ---------- */
  function badge(n){
    var c = n < 0 ? 'r' : n <= 2 ? 'r' : n <= 7 ? 'w' : 'g';
    return n < 0 ? '<div class="rc-badge r">Expired<b>' + (-n) + 'd</b></div>' : '<div class="rc-badge ' + c + '">' + (n === 0 ? 'Aaj' : 'Baaki') + '<b>' + (n === 0 ? '!' : n) + '</b>' + (n === 0 ? 'expire' : 'din') + '</div>';
  }
  function draw(){
    var root = $('#recRoot'); if (!root) return;
    var head = '<div class="card" style="margin-bottom:16px"><div class="rc-head"><div><h3>🧾 Records</h3><div class="muted" style="font-size:calc(13px*var(--fs))">Recharge, petrol, insurance… + dabake record karo</div></div>' +
      '<div class="rc-btns"><button type="button" class="rc-gear" id="recSet" aria-label="Settings" title="Mileage, roz ke km, WhatsApp alert">⚙️</button><button type="button" class="rc-plus" id="recAdd" aria-label="Add record">+</button></div></div>' +
      (D.msg ? '<div class="rc-msg">' + esc(D.msg) + '</div>' : '') + '</div>';
    if (!D.loaded){ root.innerHTML = head + '<div class="card muted" style="text-align:center">' + (D.err ? '⚠️ ' + esc(D.err) + ' <button class="btn sm soft" id="recRetry">Retry</button>' : 'Loading…') + '</div>'; return; }

    /* petrol */
    var P = petrol(D.items), fills = D.items.filter(function(x){ return x.cat === 'petrol'; }).sort(function(a, b){ return a.date < b.date ? 1 : a.date > b.date ? -1 : (b.c || 0) - (a.c || 0); });
    var pc;
    if (P){
      var low = P.over || P.daysLeft <= 1;
      pc = '<div class="card" style="margin-bottom:16px"><div class="rc-pet' + (low ? ' rc-low' : '') + '"><h3 style="margin:0">⛽ Petrol</h3>' +
        (P.over || P.rem <= 0 ? '<div class="rc-big">Khatam hone ka time ho gaya ⚠️</div><div class="muted">Estimate ke hisab se tank khali hai (' + esc(pretty(P.emptyIso)) + ' ko). Petrol dalwa lo.</div>'
          : '<div class="rc-big">~' + P.daysLeft + ' din aur chalegi</div><div class="muted">Khatam hoga: <b>' + esc(pretty(P.emptyIso)) + '</b>' + (P.daysLeft === 0 ? ' (aaj)' : P.daysLeft === 1 ? ' (kal)' : '') + '</div>') +
        '<div class="rc-chips"><span class="chip">🛵 ~' + Math.round(P.kmLeft) + ' km baaki</span><span class="chip">🛢️ ~' + r1(P.rem) + ' L bacha</span></div>' +
        '<div class="muted" style="font-size:calc(12.5px*var(--fs));margin-top:4px">Mileage ' + r1(D.fuel.mileage) + ' km/L · roz ' + r1(D.fuel.daily) + ' km ke hisab se (⚙️ me badal sakte ho). Yeh andaza hai, meter nahi.</div></div></div>';
    } else {
      pc = '<div class="card" style="margin-bottom:16px"><h3 style="margin-bottom:4px">⛽ Petrol</h3><div class="muted">' + (fills.length ? '⚠️ ⚙️ me mileage aur roz ke km sahi daalo.' : 'Abhi koi petrol record nahi. + dabake ⛽ Petrol chuno aur batao kitne ₹ ka dalwaya — main bataunga kitne din chalega.') + '</div></div>';
    }

    /* expiry items */
    var ex = D.items.filter(function(x){ return x.cat !== 'petrol'; });
    var act = ex.filter(function(x){ return dleft(x.exp) >= 0; }).sort(function(a, b){ return a.exp < b.exp ? -1 : 1; });
    var old = ex.filter(function(x){ return dleft(x.exp) < 0; }).sort(function(a, b){ return a.exp < b.exp ? 1 : -1; });
    function row(x){
      var n = dleft(x.exp);
      return '<div class="rc-row">' + badge(n) + '<div class="rc-m"><b>' + esc(x.title) + '</b><small>' + esc(CN[x.cat] || x.cat) + ' · ' + esc(pretty(x.date)) + ' → <b>' + esc(pretty(x.exp)) + '</b>' + (x.days ? ' (' + x.days + ' din)' : '') + '</small>' + (x.note ? '<small>' + esc(x.note) + '</small>' : '') + '</div>' +
        '<div class="rc-t"><button type="button" class="rc-ib" data-e="' + esc(x.id) + '" aria-label="Edit">✏️</button><button type="button" class="rc-ib" data-x="' + esc(x.id) + '" aria-label="Delete">🗑️</button></div></div>';
    }
    var ec = '<div class="card" style="margin-bottom:16px"><h3 style="margin-bottom:4px">⏳ Expiry (' + ex.length + ')</h3>' +
      (act.length ? act.map(row).join('') : '<div class="muted" style="padding:10px 0">' + (ex.length ? 'Koi active record nahi.' : 'Abhi koi record nahi. Recharge ki date aur expiry daalke dekho kitne din me expire hoga.') + '</div>') +
      (old.length ? '<div class="muted" style="margin:12px 0 0;font-weight:700">Expire ho chuke</div>' + old.map(row).join('') : '') + '</div>';

    /* petrol history */
    var hc = fills.length ? '<div class="card" style="margin-bottom:16px"><h3 style="margin-bottom:4px">🧾 Petrol history (' + fills.length + ')</h3>' + fills.slice(0, 12).map(function(x){
      return '<div class="rc-row"><div class="rc-m"><b>' + inr(x.amt) + ' <span class="muted" style="font-weight:600">· ' + r1(x.ltr) + ' L</span></b><small>' + esc(pretty(x.date)) + ' · ₹' + r1(x.rate) + '/L' + (x.note ? ' · ' + esc(x.note) : '') + '</small></div>' +
        '<div class="rc-t"><button type="button" class="rc-ib" data-e="' + esc(x.id) + '" aria-label="Edit">✏️</button><button type="button" class="rc-ib" data-x="' + esc(x.id) + '" aria-label="Delete">🗑️</button></div></div>';
    }).join('') + (fills.length > 12 ? '<div class="muted" style="padding-top:8px">Pichhle 12 dikh rahe hain.</div>' : '') + '</div>' : '';

    var wa = '<div class="muted" style="font-size:12.5px;margin:12px 4px">' + (D.alerts ? (D.wa ? '💬 WhatsApp alert ' + esc(D.alertAt) + ' baje, number: ' + esc(D.wa) : '💬 WhatsApp alert: number set nahi — ⚙️ me apna WhatsApp number daalo.') : '💬 WhatsApp alert band hai (⚙️ me chalu karo).') + '</div>';
    root.innerHTML = head + pc + ec + hc + wa;
  }
  function bind(){
    var root = $('#recRoot'); if (!root || root.__b) return; root.__b = 1;
    root.addEventListener('click', function(e){
      var t = e.target, b;
      if (t.closest('#recAdd')) return form('');
      if (t.closest('#recSet')) return settings();
      if (t.closest('#recRetry')){ D.err = ''; return load(); }
      if ((b = t.closest('[data-e]'))) return form(b.dataset.e);
      if ((b = t.closest('[data-x]'))) return del(b.dataset.x);
    });
  }

  /* ---------- add / edit ---------- */
  function form(id){
    var x = id ? find(id) : null; if (id && !x) return;
    if (!x && D.items.length >= 300) return say('Bahut zyada records ho gaye (max 300).', true);
    D.msg = '';
    var cat = x ? x.cat : 'recharge', today = todayS();
    var w = openModal('<h3>' + (x ? 'Record edit karo' : '➕ Naya record') + '</h3>' +
      '<form id="recF" autocomplete="off">' +
        '<div class="field"><label>Category</label><select class="select" name="cat"' + (x ? ' disabled' : '') + '>' + CATS.map(function(c){ return '<option value="' + c[0] + '"' + (c[0] === cat ? ' selected' : '') + '>' + c[1] + '</option>'; }).join('') + '</select></div>' +
        '<div id="recX">' +
          '<div class="field"><label>Naam / detail</label><input class="input" name="title" maxlength="80" placeholder="e.g. Jio ₹299 recharge" value="' + esc(x && x.cat !== 'petrol' ? x.title : '') + '"></div>' +
          '<div class="row2"><div class="field"><label>Date (kab kiya)</label><input class="input" type="date" name="date" value="' + esc(x && x.cat !== 'petrol' ? x.date : today) + '"></div>' +
            '<div class="field"><label>Validity (din)</label><input class="input" type="number" inputmode="numeric" min="1" max="3650" name="days" placeholder="28" value="' + esc(x && x.days ? x.days : '') + '"></div></div>' +
          '<div class="field"><label>Expiry date</label><input class="input" type="date" name="exp" value="' + esc(x && x.cat !== 'petrol' ? x.exp : '') + '"></div>' +
        '</div>' +
        '<div id="recP">' +
          '<div class="row2"><div class="field"><label>Date</label><input class="input" type="date" name="pdate" value="' + esc(x && x.cat === 'petrol' ? x.date : today) + '"></div>' +
            '<div class="field"><label>Kitne ₹ ka dalwaya</label><input class="input" type="number" inputmode="decimal" min="1" step="any" name="amt" placeholder="400" value="' + esc(x && x.cat === 'petrol' ? x.amt : '') + '"></div></div>' +
          '<div class="field"><label>Petrol rate (₹ / litre)</label><input class="input" type="number" inputmode="decimal" min="1" step="any" name="rate" placeholder="e.g. 105" value="' + esc(x && x.cat === 'petrol' ? x.rate : (D.fuel.rate || '')) + '"></div>' +
        '</div>' +
        '<div class="field"><label>Note (optional)</label><input class="input" name="note" maxlength="120" value="' + esc(x ? x.note || '' : '') + '"></div>' +
        '<div class="rc-prev" id="recPrev"></div>' +
        '<div class="foot"><button type="button" class="btn ghost" data-no>Cancel</button><button type="submit" class="btn">Save</button></div>' +
      '</form>');
    var f = $('#recF', w), E = f.elements, prev = $('#recPrev', w);
    function curCat(){ return x ? x.cat : E['cat'].value; }
    function tempFill(){
      var amt = +E['amt'].value, rate = +E['rate'].value, d = E['pdate'].value;
      if (!(amt > 0) || !(rate > 0) || !okDate(d)) return null;
      return { id:x ? x.id : '_new', cat:'petrol', date:d, amt:amt, rate:rate, ltr:amt / rate, c:x ? x.c : Date.now() };
    }
    function sync(src){
      var c = curCat(), isP = c === 'petrol';
      $('#recX', w).style.display = isP ? 'none' : ''; $('#recP', w).style.display = isP ? '' : 'none';
      if (isP){
        var tf = tempFill();
        if (!tf){ prev.textContent = 'Amount aur rate daalo — yahin dikhega kitna petrol aaya aur kitne din chalega.'; return; }
        var items = D.items.filter(function(q){ return !x || q.id !== x.id; }).concat([tf]), P = petrol(items);
        prev.textContent = '⛽ ' + inr(tf.amt) + ' → ' + r1(tf.ltr) + ' L → ~' + Math.round(tf.ltr * D.fuel.mileage) + ' km' + (P ? '\n≈ ' + (P.over ? 'pehle hi khatam' : '~' + P.daysLeft + ' din chalega (khatam: ' + pretty(P.emptyIso) + ')') : '');
        prev.style.whiteSpace = 'pre-line'; return;
      }
      var d = E['date'].value, days = +E['days'].value, exp = E['exp'].value;
      if (src === 'exp' && okDate(d) && okDate(exp)){ var k = dayN(exp) - dayN(d); E['days'].value = k > 0 ? k : ''; }
      else if ((src === 'days' || src === 'date') && okDate(d) && days > 0){ E['exp'].value = isoOf(dayN(d) + days); }
      exp = E['exp'].value;
      prev.textContent = okDate(exp) ? (function(){ var n = dleft(exp); return '⏳ ' + (n < 0 ? 'Yeh ' + (-n) + ' din pehle expire ho chuka' : n === 0 ? 'Aaj expire ho raha hai' : n + ' din me expire hoga') + ' (' + pretty(exp) + ')'; })() : 'Validity (din) daalo ya expiry date chuno — yahin dikhega kitne din me expire hoga.';
    }
    f.addEventListener('input', function(e){ sync(e.target && e.target.name); });
    E['cat'].onchange = function(){ sync(''); };
    sync('');
    $('[data-no]', w).onclick = function(){ w.remove(); };
    f.onsubmit = function(e){
      e.preventDefault();
      var c = curCat(), note = E['note'].value.trim(), it;
      if (c === 'petrol'){
        var tf = tempFill(); if (!tf) return say('Date, amount aur petrol rate daalo.', true);
        it = x || { id:'r' + Date.now().toString(36) + Math.floor(Math.random() * 46656).toString(36), c:Date.now() };
        it.cat = 'petrol'; it.date = tf.date; it.amt = tf.amt; it.rate = tf.rate; it.ltr = Math.round(tf.ltr * 1000) / 1000; it.note = note;
        delete it.title; delete it.exp; delete it.days;
        D.fuel.rate = tf.rate;
      } else {
        var title = E['title'].value.trim(), d = E['date'].value, exp = E['exp'].value, days = +E['days'].value;
        if (!title) return say('Naam likho (e.g. Jio recharge).', true);
        if (!okDate(d)) return say('Date chuno.', true);
        if (!okDate(exp)){ if (days > 0) exp = isoOf(dayN(d) + days); else return say('Validity (din) ya expiry date daalo.', true); }
        it = x || { id:'r' + Date.now().toString(36) + Math.floor(Math.random() * 46656).toString(36), c:Date.now() };
        it.cat = c; it.title = title; it.date = d; it.exp = exp; it.days = dayN(exp) - dayN(d) > 0 ? dayN(exp) - dayN(d) : 0; it.note = note;
        delete it.amt; delete it.rate; delete it.ltr;
      }
      if (!x) D.items.push(it);
      var btn = $('button[type=submit]', f); btn.disabled = true;
      save().then(function(){
        w.remove();
        if (it.cat === 'petrol'){
          var P = petrol(D.items);
          D.msg = '⛽ ' + inr(it.amt) + ' = ' + r1(it.ltr) + ' L (~' + Math.round(it.ltr * D.fuel.mileage) + ' km). ' + (P ? (P.over ? 'Estimate ke hisab se tank pehle hi khali.' : 'Roz ' + r1(D.fuel.daily) + ' km ke hisab se ~' + P.daysLeft + ' din chalegi, khatam ~' + pretty(P.emptyIso) + '.') + ' Khatam hone par WhatsApp alert aayega.' : '');
        } else {
          var n = dleft(it.exp);
          D.msg = (CN[it.cat] || '').split(' ')[0] + ' ' + it.title + ': ' + (n < 0 ? (-n) + ' din pehle expire ho chuka' : n === 0 ? 'aaj expire ho raha hai' : n + ' din me expire hoga') + ' (' + pretty(it.exp) + ')';
        }
        say(D.msg.length > 90 ? 'Record save ho gaya ✓' : D.msg); draw();
      }).catch(function(er){ btn.disabled = false; try { handleErr(er); } catch(z){} load(); });
    };
    setTimeout(function(){ try { (curCat() === 'petrol' ? E['amt'] : E['title']).focus(); } catch(e){} }, 60);
  }
  function del(id){
    var x = find(id); if (!x) return;
    confirmBox('Record delete karo?', '“' + (x.title || (inr(x.amt) + ' petrol')) + '” hata diya jayega.', 'Delete', true).then(function(ok){
      if (!ok) return;
      D.items = D.items.filter(function(q){ return q.id !== id; }); D.msg = ''; draw();
      save().then(function(){ say('Record delete ho gaya'); }).catch(function(e){ try { handleErr(e); } catch(z){} load(); });
    });
  }

  /* ---------- settings ---------- */
  function settings(){
    var w = openModal('<h3>⚙️ Records settings</h3><p class="sub">Petrol ka hisab aur WhatsApp alert yahan se set hota hai.</p>' +
      '<form id="recS" autocomplete="off">' +
        '<div class="row2"><div class="field"><label>Scooty mileage (km / L)</label><input class="input" type="number" inputmode="decimal" min="1" step="any" name="mil" value="' + esc(D.fuel.mileage) + '"></div>' +
          '<div class="field"><label>Roz ke km (andaza)</label><input class="input" type="number" inputmode="decimal" min="1" step="any" name="daily" value="' + esc(D.fuel.daily) + '"></div></div>' +
        '<div class="field"><label>Petrol rate (₹ / L) — default</label><input class="input" type="number" inputmode="decimal" min="0" step="any" name="rate" value="' + esc(D.fuel.rate || '') + '"></div>' +
        '<div class="field"><label>WhatsApp number (alert yahin aayega)</label><input class="input" type="tel" name="wa" placeholder="e.g. 9876543210" value="' + esc(D.wa) + '"></div>' +
        '<div class="row2"><div class="field"><label>Alert time</label><input class="input" type="time" name="at" value="' + esc(D.alertAt) + '"></div>' +
          '<div class="field"><label>WhatsApp alert</label><select class="select" name="on"><option value="1"' + (D.alerts ? ' selected' : '') + '>Chalu</option><option value="0"' + (D.alerts ? '' : ' selected') + '>Band</option></select></div></div>' +
        '<div class="muted" style="font-size:12.5px;margin-bottom:8px">Alert: expiry se 3 din, 1 din pehle aur expiry wale din · petrol khatam hone se 1 din pehle aur khatam wale din. Message server ke WhatsApp se jata hai (WhatsApp tab me connected hona chahiye).</div>' +
        '<div class="foot"><button type="button" class="btn ghost" data-no>Cancel</button><button type="submit" class="btn">Save</button></div>' +
      '</form>');
    var f = $('#recS', w), E = f.elements;
    $('[data-no]', w).onclick = function(){ w.remove(); };
    f.onsubmit = function(e){
      e.preventDefault();
      var mil = +E['mil'].value, daily = +E['daily'].value, rate = +E['rate'].value || 0, at = E['at'].value, wa = E['wa'].value.replace(/[^\d+]/g, '');
      if (!(mil > 0) || !(daily > 0)) return say('Mileage aur roz ke km daalo.', true);
      if (wa && wa.replace(/\D/g, '').length < 10) return say('WhatsApp number poora daalo (10 digit).', true);
      D.fuel = { mileage:mil, daily:daily, rate:rate }; D.wa = wa; D.alertAt = /^\d\d:\d\d$/.test(at) ? at : '09:00'; D.alerts = E['on'].value === '1';
      var btn = $('button[type=submit]', f); btn.disabled = true;
      save().then(function(){ w.remove(); say('Settings save ho gayi ✓'); draw(); })
        .catch(function(er){ btn.disabled = false; try { handleErr(er); } catch(z){} load(); });
    };
  }

  /* ---------- hook into the app (no change needed in app.js) ---------- */
  window.vRecords = function(){ return '<div id="recRoot"></div>'; };
  window.recordsAfter = function(){
    if (D.loaded && D.user !== userKey()) reset();
    bind(); draw(); if (!D.loaded && !D.loading){ D.err = ''; load(); }
  };
  var _render = window.render;
  if (typeof _render === 'function' && !_render.__rec){
    window.render = function(){
      if (!onView() || !ready()) return _render.apply(this, arguments);
      try { updateEmpSel(); updateAsSel(); } catch(e){}
      var v = $('#view'); if (!v) return;
      v.innerHTML = (typeof banner === 'function' ? banner() : '') + window.vRecords();
      try { applyRO(v); } catch(e){}
      window.recordsAfter();
    };
    window.render.__rec = 1;
  }
  setInterval(function(){
    if (!ready()){ if (D.loaded) reset(); return; }
    var d = todayS(); if (d !== lastDay){ lastDay = d; if (D.loaded && onView()) draw(); }
  }, 5000);

  (function addTab(){
    var nav = $('#nav'), src = nav && nav.querySelector('[data-v="attendance"]'); if (!src || nav.querySelector('[data-v="records"]')) return;
    var b = src.cloneNode(true); b.dataset.v = 'records'; b.classList.remove('active', 'hidden', 'th-off');
    var tw = document.createTreeWalker(b, NodeFilter.SHOW_TEXT), tn = [];
    while (tw.nextNode()) if (tw.currentNode.nodeValue.trim()) tn.push(tw.currentNode);
    tn.forEach(function(n){ n.nodeValue = n.nodeValue.replace('🗓️', '🧾').replace('Attendance', 'Records'); });
    src.after(b);
  })();
})();
