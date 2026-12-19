/* KS · Records tab  (Attendance ke bagal me) — ek universal entry: category chuno (LIC / Work / Expenses / Petrol / Recharge …) aur wahi ki entry record ho.
   LIC, Work, Expenses ki entry unke apne tab me save hoti hai (wahan bhi dikhti hai); Petrol / Recharge / Insurance / Subscription / Other yahin save hote hain.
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
  var D = { items:[], fuel:{ mileage:45, rate:0, daily:30, reserve:1, odo:null }, wa:'', alerts:true, alertAt:'09:00', loaded:false, loading:false, err:'', user:'', msg:'', f:'all' };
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
     Har fill ka litre = ₹ / rate.  Petrol ka use: dono fill me meter km ho to (km farak) / mileage, warna (roz km) / mileage.
     Abhi ka meter km (ya last fill ka km) ho to bacha petrol km se nikalta hai.  RED SIGN = jab tank me sirf "reserve" litre (default 1 L) bachta hai. */
  function kmPts(items){
    var p = [];
    (items || []).forEach(function(f){ if (f.cat === 'petrol' && okDate(f.date) && +f.km > 0) p.push({ n:dayN(f.date), km:+f.km }); });
    var o = D.fuel.odo; if (o && +o.km > 0 && okDate(o.date)) p.push({ n:dayN(o.date), km:+o.km });
    return p.sort(function(a, b){ return a.n - b.n || a.km - b.km; });
  }
  function dailyKm(items){                                  // meter readings se asli roz ke km (kam se kam 3 din ka gap)
    var p = kmPts(items); if (p.length < 2) return 0;
    var a = p[0], b = p[p.length - 1], d = b.n - a.n, k = b.km - a.km;
    return d >= 3 && k > 0 ? k / d : 0;
  }
  function petrol(items, today){
    var F = D.fuel, mil = +F.mileage, res = +F.reserve >= 0 ? +F.reserve : 1, auto = dailyKm(items), daily = auto || +F.daily;
    var fl = (items || []).filter(function(x){ return x.cat === 'petrol' && +x.ltr > 0 && okDate(x.date); })
      .sort(function(a, b){ return a.date < b.date ? -1 : a.date > b.date ? 1 : (a.c || 0) - (b.c || 0); });
    if (!fl.length || !(mil > 0) || !(daily > 0)) return null;
    var lpd = daily / mil, tank = 0, prev = null, pf = null;
    fl.forEach(function(f){
      var n = dayN(f.date);
      if (pf){ var used = (+f.km > 0 && +pf.km > 0 && +f.km >= +pf.km) ? (+f.km - +pf.km) / mil : (n - prev) * lpd; tank = Math.max(0, tank - used); }
      tank += +f.ltr; prev = n; pf = f;
    });
    var t = dayN(today || todayS()), o = F.odo && +F.odo.km > 0 && okDate(F.odo.date) ? F.odo : null, odo = o ? +o.km : 0;
    var useKm = +pf.km > 0 && odo >= +pf.km;
    var used2 = useKm ? (odo - +pf.km) / mil + Math.max(0, t - dayN(o.date)) * lpd : Math.max(0, t - prev) * lpd;
    var rem = Math.max(0, tank - used2), toRed = Math.max(0, rem - res);
    var redN = useKm ? t + Math.floor(toRed / lpd) : prev + Math.floor(Math.max(0, tank - res) / lpd);
    var redOdo = +pf.km > 0 ? +pf.km + Math.max(0, tank - res) * mil : (odo ? odo + toRed * mil : 0);
    return { lastId:pf.id, tank:tank, rem:rem, res:res, toRed:toRed, kmToRed:toRed * mil, kmLeft:rem * mil, daysLeft:Math.max(0, redN - t), emptyN:redN, emptyIso:isoOf(redN),
      over:rem <= res + 1e-9, useKm:useKm, daily:daily, auto:!!auto, redOdo:redOdo, odo:odo };
  }

  /* ---------- server ---------- */
  function ready(){ try { return typeof S !== 'undefined' && !!S.token && !!S.d; } catch(e){ return false; } }
  function userKey(){ try { return String((S.me && (S.me.username || S.me.id || S.me.name)) || '') + '|' + String(S.as || ''); } catch(e){ return ''; } }
  function onView(){ try { return S.view === 'records'; } catch(e){ return false; } }
  function reset(){ D.items = []; D.fuel = { mileage:45, rate:0, daily:30, reserve:1, odo:null }; D.wa = ''; D.alerts = true; D.alertAt = '09:00'; D.loaded = false; D.msg = ''; D.f = 'all'; }
  function load(){
    if (D.loading || !ready()) return Promise.resolve();
    D.loading = true; D.err = ''; var uk = userKey();
    return api('recGet', {}).then(function(r){
      var o = {}; try { o = JSON.parse(r.data || '{}') || {}; } catch(e){ o = {}; }
      D.items = Array.isArray(o.items) ? o.items : [];
      var f = o.fuel || {}; D.fuel = { mileage:+f.mileage > 0 ? +f.mileage : 45, rate:+f.rate > 0 ? +f.rate : 0, daily:+f.daily > 0 ? +f.daily : 30, reserve:(f.reserve !== undefined && f.reserve !== '' && +f.reserve >= 0) ? +f.reserve : 1, odo:(f.odo && +f.odo.km > 0 && okDate(f.odo.date)) ? { km:+f.odo.km, date:f.odo.date } : null };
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
    '.rc-red{background:var(--bad-soft,#fde8e6);border-radius:12px;padding:12px;margin:-4px;border:2px solid var(--bad,#dc2626)}',
    '.rc-odo{display:flex;gap:8px;align-items:center;margin-top:8px}.rc-odo input{flex:1;min-width:0}',
    '.rc-row{display:flex;align-items:center;gap:12px;padding:11px 0;border-top:1px solid var(--line)}',
    '.rc-badge{min-width:64px;text-align:center;border-radius:10px;padding:7px 6px;font-weight:800;font-size:calc(13px*var(--fs));background:var(--soft2);color:var(--muted);flex:none;line-height:1.2}',
    '.rc-badge b{display:block;font-size:calc(20px*var(--fs))}',
    '.rc-badge.g{background:var(--good-soft);color:var(--good)}.rc-badge.w{background:var(--warn-soft);color:var(--warn,#d97706)}.rc-badge.r{background:var(--bad-soft);color:var(--bad)}',
    '.rc-m{flex:1;min-width:0;display:flex;flex-direction:column;gap:2px}',
    '.rc-m small{color:var(--muted)}',
    '.rc-t{display:flex;gap:6px;flex:none}',
    '.rc-ib{border:1px solid var(--line);background:var(--card);color:var(--ink);border-radius:9px;width:34px;height:34px;cursor:pointer;font-size:15px}',
    '.rc-chipbar{display:flex;gap:6px;overflow-x:auto;margin-top:12px;padding-bottom:2px;-webkit-overflow-scrolling:touch}',
    '.rc-chip{flex:none;border:1px solid var(--line);background:var(--card);color:var(--ink);border-radius:999px;padding:6px 12px;font-weight:700;cursor:pointer;font-size:calc(13px*var(--fs));white-space:nowrap}',
    '.rc-chip.on{background:var(--brand);color:var(--on-brand);border-color:var(--brand)}',
    '.rc-prev{margin:2px 0 10px;padding:9px 11px;border-radius:10px;background:var(--soft2);font-weight:600;line-height:1.45}'
  ].join('\n');
  document.head.appendChild(css);

  /* ---------- the tab ---------- */
  function badge(n){
    var c = n < 0 ? 'r' : n <= 2 ? 'r' : n <= 7 ? 'w' : 'g';
    return n < 0 ? '<div class="rc-badge r">Expired<b>' + (-n) + 'd</b></div>' : '<div class="rc-badge ' + c + '">' + (n === 0 ? 'Aaj' : 'Baaki') + '<b>' + (n === 0 ? '!' : n) + '</b>' + (n === 0 ? 'expire' : 'din') + '</div>';
  }
  var CHIPS = [['all', 'Sab'], ['lic', '🛡️ LIC'], ['work', '🛠️ Work'], ['expense', '💸 Expenses'], ['petrol', '⛽ Petrol'], ['recharge', '📱 Recharge'], ['insurance', 'Insurance'], ['subs', 'Subscription'], ['other', 'Other']];
  var OPEN = { lic:'lic', work:'work', expense:'expenses' };
  function secCard(k){
    var d = {}; try { d = S.d || {}; } catch(e){}
    var title, rows = [], total = 0;
    if (k === 'expense'){
      title = '💸 Expenses'; var a = (d.expenses || []).slice().sort(function(x, y){ return x.date < y.date ? 1 : x.date > y.date ? -1 : 0; }); total = a.length;
      rows = a.slice(0, 25).map(function(x){
        var inc = false; try { inc = catType(x.category) === 'Income'; } catch(e){}
        return '<div class="rc-row"><div class="rc-m"><b>' + esc(x.category) + '</b><small>' + esc(pretty(x.date)) + (x.note ? ' · ' + esc(x.note) : '') + '</small></div><b style="color:var(--' + (inc ? 'good' : 'bad') + ')">' + (inc ? '+' : '−') + inr(x.amount) + '</b></div>';
      });
    } else if (k === 'work'){
      title = '🛠️ Work'; var w = (d.work || []).slice().sort(function(x, y){ return x.date < y.date ? 1 : x.date > y.date ? -1 : 0; }); total = w.length;
      rows = w.slice(0, 25).map(function(x){
        var bits = [x.product, x.number, x.sticker].filter(Boolean).map(esc).join(' · ');
        return '<div class="rc-row"><div class="rc-m"><b>' + esc(x.name || x.product || 'Work') + '</b><small>' + esc(pretty(x.date)) + (bits ? ' · ' + bits : '') + '</small>' + (x.desc ? '<small>' + esc(x.desc) + '</small>' : '') + '</div></div>';
      });
    } else {
      title = '🛡️ LIC policies'; var l = (d.lic || []).slice().reverse(); total = l.length;
      rows = l.slice(0, 25).map(function(x){
        var fq = ''; try { fq = LIC_FREQ[x.freq || ''] || ''; } catch(e){}
        return '<div class="rc-row"><div class="rc-m"><b>' + esc(x.name || x.policyNo) + '</b><small>' + esc([x.policyNo, x.policyName].filter(Boolean).join(' · ')) + '</small>' + (x.dueDate ? '<small>Due: ' + esc(pretty(x.dueDate)) + '</small>' : '') + '</div>' + (+x.amount ? '<b>' + inr(x.amount) + (fq ? '<small class="muted" style="display:block;font-weight:600">' + esc(fq) + '</small>' : '') + '</b>' : '') + '</div>';
      });
    }
    return '<div class="card" style="margin-bottom:16px"><div class="rc-head"><h3 style="margin:0">' + title + ' (' + total + ')</h3><button type="button" class="btn sm soft" data-go="' + OPEN[k] + '">Poora tab</button></div>' +
      (rows.length ? rows.join('') + (total > 25 ? '<div class="muted" style="padding-top:8px">Latest 25 dikh rahe hain.</div>' : '') : '<div class="muted" style="padding:10px 0">Abhi koi entry nahi. + dabake pehli entry karo.</div>') + '</div>';
  }
  function draw(){
    var root = $('#recRoot'); if (!root) return;
    var head = '<div class="card" style="margin-bottom:16px"><div class="rc-head"><div><h3>🧾 Records</h3><div class="muted" style="font-size:calc(13px*var(--fs))">LIC, Work, Expenses, Petrol, Recharge — sab yahin se record karo</div></div>' +
      '<div class="rc-btns"><button type="button" class="rc-gear" id="recSet" aria-label="Settings" title="Mileage, roz ke km, WhatsApp alert">⚙️</button><button type="button" class="rc-plus" id="recAdd" aria-label="Add record">+</button></div></div>' +
      (D.msg ? '<div class="rc-msg">' + esc(D.msg) + '</div>' : '') +
      '<div class="rc-chipbar">' + CHIPS.map(function(c){ return '<button type="button" class="rc-chip' + (D.f === c[0] ? ' on' : '') + '" data-f="' + c[0] + '">' + c[1] + '</button>'; }).join('') + '</div></div>';
    if (!D.loaded){ root.innerHTML = head + '<div class="card muted" style="text-align:center">' + (D.err ? '⚠️ ' + esc(D.err) + ' <button class="btn sm soft" id="recRetry">Retry</button>' : 'Loading…') + '</div>'; return; }
    var f = D.f;
    if (f === 'lic' || f === 'work' || f === 'expense'){ root.innerHTML = head + secCard(f); return; }

    /* petrol */
    var P = petrol(D.items), fills = D.items.filter(function(x){ return x.cat === 'petrol'; }).sort(function(a, b){ return a.date < b.date ? 1 : a.date > b.date ? -1 : (b.c || 0) - (a.c || 0); });
    var pc;
    if (P){
      var low = P.over || P.daysLeft <= 1 || P.kmToRed <= 15, odoRow = '<div class="rc-odo"><input class="input" id="recOdo" type="number" inputmode="decimal" min="0" step="any" placeholder="Abhi meter me kitne km?" value="' + esc(P.odo || '') + '"><button type="button" class="btn sm" id="recOdoSave">📍 Update km</button></div>';
      pc = '<div class="card" style="margin-bottom:16px"><div class="rc-pet' + (P.over ? ' rc-red' : low ? ' rc-low' : '') + '"><h3 style="margin:0">⛽ Petrol ' + (P.over ? '🔴' : '🟢') + '</h3>' +
        (P.over ? '<div class="rc-big">🔴 Red sign aa gaya hoga</div><div class="muted">Tank me ~' + r1(P.rem) + ' L (reserve ' + r1(P.res) + ' L) bacha hai. <b>Abhi petrol dalwa lo.</b></div>'
          : '<div class="rc-big">🔴 Red sign ~' + Math.round(P.kmToRed) + ' km baad</div><div class="muted">' + (P.daysLeft === 0 ? 'Aaj hi' : P.daysLeft === 1 ? 'Kal tak' : '~' + P.daysLeft + ' din me') + ' (<b>' + esc(pretty(P.emptyIso)) + '</b>)' + (P.redOdo ? ' · meter <b>' + Math.round(P.redOdo) + ' km</b> par' : '') + ' — tab petrol dalwana.</div>') +
        '<div class="rc-chips"><span class="chip">🛢️ ~' + r1(P.rem) + ' L bacha</span><span class="chip">🛵 ~' + Math.round(P.kmLeft) + ' km total baaki</span>' + (P.odo ? '<span class="chip">📍 meter ' + Math.round(P.odo) + ' km</span>' : '') + '</div>' + odoRow +
        '<div class="muted" style="font-size:calc(12.5px*var(--fs));margin-top:6px">Mileage ' + r1(D.fuel.mileage) + ' km/L · red sign par ' + r1(P.res) + ' L bacha · ' + (P.useKm ? 'meter km se hisab' : 'meter km daalo to sahi hisab milega (abhi roz ke km se andaza)') + ' · roz ~' + r1(P.daily) + ' km' + (P.auto ? ' (meter se)' : ' (⚙️ me badal sakte ho)') + '.</div></div></div>';
    } else {
      pc = '<div class="card" style="margin-bottom:16px"><h3 style="margin-bottom:4px">⛽ Petrol</h3><div class="muted">' + (fills.length ? '⚠️ ⚙️ me mileage aur roz ke km sahi daalo.' : 'Abhi koi petrol record nahi. + dabake ⛽ Petrol chuno aur batao kitne ₹ ka dalwaya — main bataunga kitne din chalega.') + '</div></div>';
    }

    /* expiry items */
    var ex = D.items.filter(function(x){ return x.cat !== 'petrol' && (f === 'all' || x.cat === f); });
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
      return '<div class="rc-row"><div class="rc-m"><b>' + inr(x.amt) + ' <span class="muted" style="font-weight:600">· ' + r1(x.ltr) + ' L</span></b><small>' + esc(pretty(x.date)) + ' · ₹' + r1(x.rate) + '/L' + (+x.km > 0 ? ' · 📍' + Math.round(x.km) + ' km' : '') + (x.note ? ' · ' + esc(x.note) : '') + '</small></div>' +
        '<div class="rc-t"><button type="button" class="rc-ib" data-e="' + esc(x.id) + '" aria-label="Edit">✏️</button><button type="button" class="rc-ib" data-x="' + esc(x.id) + '" aria-label="Delete">🗑️</button></div></div>';
    }).join('') + (fills.length > 12 ? '<div class="muted" style="padding-top:8px">Pichhle 12 dikh rahe hain.</div>' : '') + '</div>' : '';

    var wa = '<div class="muted" style="font-size:12.5px;margin:12px 4px">' + (D.alerts ? (D.wa ? '💬 WhatsApp alert ' + esc(D.alertAt) + ' baje, number: ' + esc(D.wa) : '💬 WhatsApp alert: number set nahi — ⚙️ me apna WhatsApp number daalo.') : '💬 WhatsApp alert band hai (⚙️ me chalu karo).') + '</div>';
    root.innerHTML = head + (f === 'all' || f === 'petrol' ? pc : '') + (f === 'petrol' ? '' : ec) + (f === 'all' || f === 'petrol' ? hc : '') + wa;
  }
  function bind(){
    var root = $('#recRoot'); if (!root || root.__b) return; root.__b = 1;
    root.addEventListener('click', function(e){
      var t = e.target, b;
      if (t.closest('#recAdd')) return form('');
      if (t.closest('#recSet')) return settings();
      if (t.closest('#recOdoSave')) return saveOdo();
      if (t.closest('#recRetry')){ D.err = ''; return load(); }
      if ((b = t.closest('[data-f]'))){ D.f = b.dataset.f; return draw(); }
      if ((b = t.closest('[data-go]'))){ try { go(b.dataset.go); } catch(x){} return; }
      if ((b = t.closest('[data-e]'))) return form(b.dataset.e);
      if ((b = t.closest('[data-x]'))) return del(b.dataset.x);
    });
  }

  function saveOdo(){
    var inp = $('#recOdo'), km = inp ? +inp.value : 0; if (!(km > 0)) return say('Meter ke km daalo.', true);
    var maxFill = 0; D.items.forEach(function(x){ if (x.cat === 'petrol' && +x.km > maxFill) maxFill = +x.km; });
    if (km < maxFill) return say('Ye km pichhle petrol record (' + Math.round(maxFill) + ' km) se kam hai.', true);
    D.fuel.odo = { km:km, date:todayS() };
    save().then(function(){ var P = petrol(D.items); D.msg = '📍 Meter ' + Math.round(km) + ' km save.' + (P ? (P.over ? ' 🔴 Red sign aa gaya hoga — petrol dalwa lo.' : ' Red sign ~' + Math.round(P.kmToRed) + ' km baad.') : ''); say('Km update ho gaya ✓'); draw(); })
      .catch(function(e){ try { handleErr(e); } catch(z){} load(); });
  }

  /* ---------- add / edit ---------- */
  function sections(){ var d = {}; try { d = S.d || {}; } catch(e){} return d; }
  function form(id){
    var x = id ? find(id) : null; if (id && !x) return;
    if (!x && D.items.length >= 300) return say('Bahut zyada records ho gaye (max 300).', true);
    D.msg = '';
    var SD = sections(), today = todayS();
    var cat = x ? x.cat : (D.f !== 'all' ? D.f : 'recharge');
    var catOpts = '<optgroup label="Records (yahin save hote hain)">' + CATS.map(function(c){ return '<option value="' + c[0] + '"' + (c[0] === cat ? ' selected' : '') + '>' + c[1] + '</option>'; }).join('') + '</optgroup>' +
      '<optgroup label="Apne tab me save honge">' + [['lic', '🛡️ LIC'], ['work', '🛠️ Work'], ['expense', '💸 Expenses']].map(function(c){ return '<option value="' + c[0] + '"' + (c[0] === cat ? ' selected' : '') + '>' + c[1] + '</option>'; }).join('') + '</optgroup>';
    var cats = (SD.categories || []).map(function(c){ return '<option value="' + esc(c.name) + '">' + esc(c.name) + ' (' + esc(c.type || 'Expense') + ')</option>'; }).join('');
    var freqs = ''; try { freqs = Object.keys(LIC_FREQ).map(function(k){ return '<option value="' + k + '">' + LIC_FREQ[k] + '</option>'; }).join(''); } catch(e){ freqs = '<option value="">One-time</option><option value="monthly">Monthly</option><option value="quarterly">Quarterly</option><option value="halfyearly">Half-Yearly</option><option value="yearly">Yearly</option>'; }
    var grp = (SD.licGroups || []).length ? '<div class="field"><label>👪 Group</label><select class="select" name="l_group"><option value="">No group</option>' + SD.licGroups.map(function(g){ return '<option value="' + esc(g.id) + '">' + esc(g.name || g.id) + '</option>'; }).join('') + '</select></div>' : '';
    var extra = (SD.licFields || []).length ? '<div class="row2">' + SD.licFields.map(function(n){ return '<div class="field"><label>' + esc(n) + '</label><input class="input" data-ex="' + esc(n) + '" maxlength="200"></div>'; }).join('') + '</div>' : '';
    var IN = function(n, l, o){ o = o || {}; return '<div class="field"><label>' + l + '</label><input class="input" name="' + n + '"' + (o.t ? ' type="' + o.t + '"' : '') + (o.m ? ' inputmode="' + o.m + '"' : '') + (o.ph ? ' placeholder="' + o.ph + '"' : '') + (o.v != null ? ' value="' + esc(o.v) + '"' : '') + ' maxlength="200"></div>'; };
    var w = openModal('<h3>' + (x ? 'Record edit karo' : '➕ Naya record') + '</h3>' +
      '<form id="recF" autocomplete="off">' +
        '<div class="field"><label>Kis cheez ka record karna hai?</label><select class="select" name="cat"' + (x ? ' disabled' : '') + '>' + catOpts + '</select></div>' +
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
          '<div class="field"><label>Meter me abhi kitne km (kilometre)</label><input class="input" type="number" inputmode="decimal" min="0" step="any" name="km" placeholder="e.g. 12450 (optional, par km se sahi hisab banta hai)" value="' + esc(x && x.cat === 'petrol' && +x.km > 0 ? x.km : (!x && D.fuel.odo ? '' : '')) + '"></div>' +
        '</div>' +
        '<div id="recE">' +
          '<div class="field"><label>Expense / Income category</label><select class="select" name="e_cat">' + (cats || '<option value="">— pehle Expenses me category banao —</option>') + '</select></div>' +
          '<div class="row2"><div class="field"><label>Amount (₹)</label><input class="input" type="number" inputmode="decimal" min="0" step="any" name="e_amt" placeholder="0"></div>' +
            '<div class="field"><label>Date</label><input class="input" type="date" name="e_date" value="' + today + '"></div></div>' +
        '</div>' +
        '<div id="recW">' +
          '<div class="field"><label>Date</label><input class="input" type="date" name="w_date" value="' + today + '"></div>' +
          '<div class="row2">' + IN('w_name', 'Name') + IN('w_product', 'Product name') + '</div>' +
          '<div class="row2">' + IN('w_number', 'Product no.') + IN('w_sticker', 'Sticker') + '</div>' +
          '<div class="field"><label>Description</label><input class="input" name="w_desc" maxlength="500"></div>' +
        '</div>' +
        '<div id="recL">' +
          '<div class="row2">' + IN('l_name', 'Customer Name') + IN('l_policyNo', 'Policy Number') + '</div>' +
          '<div class="row2">' + IN('l_policyName', 'Policy Name', { ph:'e.g. Jeevan Anand' }) + IN('l_totalAmount', 'Sum Assured', { t:'number', m:'decimal' }) + '</div>' +
          '<div class="row2">' + IN('l_nominee', 'Nominee') + IN('l_phone', 'Customer Mobile No.', { t:'tel', m:'tel' }) + '</div>' +
          '<div class="row2">' + IN('l_amount', 'Premium Amount', { t:'number', m:'decimal' }) + '<div class="field"><label>Premium paid</label><select class="select" name="l_freq">' + freqs + '</select></div></div>' +
          '<div class="row2">' + IN('l_startDate', 'Starting Date', { t:'date' }) + IN('l_endDate', 'Ending Date', { t:'date' }) + '</div>' +
          IN('l_dueDate', 'Renewal / Premium Due Date', { t:'date' }) + grp + extra +
        '</div>' +
        '<div class="field" id="recN"><label>Note (optional)</label><input class="input" name="note" maxlength="120" value="' + esc(x ? x.note || '' : '') + '"></div>' +
        '<div class="rc-prev" id="recPrev"></div>' +
        '<div class="foot"><button type="button" class="btn ghost" data-no>Cancel</button><button type="submit" class="btn">Save</button></div>' +
      '</form>');
    var f = $('#recF', w), E = f.elements, prev = $('#recPrev', w);
    function curCat(){ return x ? x.cat : E['cat'].value; }
    function tempFill(){
      var amt = +E['amt'].value, rate = +E['rate'].value, d = E['pdate'].value;
      if (!(amt > 0) || !(rate > 0) || !okDate(d)) return null;
      return { id:x ? x.id : '_new', cat:'petrol', date:d, amt:amt, rate:rate, ltr:amt / rate, km:+E['km'].value > 0 ? +E['km'].value : 0, c:x ? x.c : Date.now() };
    }
    function sync(src){
      var c = curCat(), isP = c === 'petrol', isS = c === 'lic' || c === 'work' || c === 'expense';
      $('#recX', w).style.display = (isP || isS) ? 'none' : ''; $('#recP', w).style.display = isP ? '' : 'none';
      $('#recE', w).style.display = c === 'expense' ? '' : 'none'; $('#recW', w).style.display = c === 'work' ? '' : 'none'; $('#recL', w).style.display = c === 'lic' ? '' : 'none';
      $('#recN', w).style.display = (c === 'lic' || c === 'work') ? 'none' : '';
      prev.style.whiteSpace = 'pre-line';
      if (isS){
        prev.textContent = c === 'expense' && !(SD.categories || []).length ? '⚠️ Pehle Expenses tab me category banao.' : { lic:'🛡️ Yeh LIC tab me save hoga (wahan bhi dikhega).', work:'🛠️ Yeh Work tab me save hoga (wahan bhi dikhega).', expense:'💸 Yeh Expenses tab me save hoga (wahan bhi dikhega).' }[c];
        return;
      }
      if (isP){
        var tf = tempFill();
        if (!tf){ prev.textContent = 'Amount aur rate daalo — yahin dikhega kitna petrol aaya aur kitne din chalega.'; return; }
        var items = D.items.filter(function(q){ return !x || q.id !== x.id; }).concat([tf]), P = petrol(items);
        prev.textContent = '⛽ ' + inr(tf.amt) + ' → ' + r1(tf.ltr) + ' L → ~' + Math.round(tf.ltr * D.fuel.mileage) + ' km' + (P ? '\n🔴 ' + (P.over ? 'red sign pehle hi aa chuka' : 'red sign ~' + Math.round(P.kmToRed) + ' km / ~' + P.daysLeft + ' din baad (' + pretty(P.emptyIso) + ')') : '');
        return;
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

    function secSave(c){
      var need = { lic:'lic', work:'work', expense:'exp' }[c];
      try { if (typeof can === 'function' && !can(need)){ if (typeof deny === 'function') deny(); return; } } catch(e){}
      var call;
      if (c === 'expense'){
        var cat2 = E['e_cat'].value, amt = +E['e_amt'].value, d = E['e_date'].value;
        if (!cat2) return say('Pehle Expenses tab me category banao.', true);
        if (!(amt > 0)) return say('Amount daalo.', true);
        if (!okDate(d)) return say('Date chuno.', true);
        call = api('addExpense', { date:d, amount:amt, category:cat2, note:E['note'].value.trim() }).then(function(r){ S.d.expenses = S.d.expenses || []; S.d.expenses.push(r.expense); return '💸 Expenses me save: ' + cat2 + ' ' + inr(amt); });
      } else if (c === 'work'){
        var v = { date:E['w_date'].value, name:E['w_name'].value, product:E['w_product'].value, number:E['w_number'].value, sticker:E['w_sticker'].value, desc:E['w_desc'].value };
        if (!okDate(v.date)) return say('Date chuno.', true);
        if (!(v.name.trim() || v.product.trim() || v.number.trim() || v.sticker.trim() || v.desc.trim())) return say('Kam se kam ek field bharo.', true);
        call = api('addWork', v).then(function(r){ S.d.work = S.d.work || []; S.d.work.push(r.work); return '🛠️ Work me save ho gaya: ' + (v.name || v.product || v.desc).slice(0, 40); });
      } else {
        var q = { name:E['l_name'].value, policyNo:E['l_policyNo'].value, policyName:E['l_policyName'].value, totalAmount:E['l_totalAmount'].value, nominee:E['l_nominee'].value, phone:E['l_phone'].value, amount:E['l_amount'].value, freq:E['l_freq'].value, startDate:E['l_startDate'].value, endDate:E['l_endDate'].value, dueDate:E['l_dueDate'].value, group:E['l_group'] ? E['l_group'].value : '', extra:{} };
        f.querySelectorAll('[data-ex]').forEach(function(i){ if (i.value.trim()) q.extra[i.dataset.ex] = i.value.trim(); });
        if (!(q.name.trim() || q.policyNo.trim())) return say('Customer name ya policy number daalo.', true);
        if (q.startDate && q.endDate && q.endDate < q.startDate) return say('Ending date starting date se pehle nahi ho sakti.', true);
        call = api('addLic', q).then(function(r){ S.d.lic = S.d.lic || []; S.d.lic.push(r.lic); return '🛡️ LIC me save ho gaya: ' + (q.name || q.policyNo); });
      }
      var btn = $('button[type=submit]', f); btn.disabled = true;
      call.then(function(m){ w.remove(); D.f = c; D.msg = m + ' ✓'; say('Save ho gaya ✓'); draw(); })
        .catch(function(er){ btn.disabled = false; try { handleErr(er); } catch(z){} });
    }

    f.onsubmit = function(e){
      e.preventDefault();
      var c = curCat(), note = E['note'].value.trim(), it;
      if (c === 'lic' || c === 'work' || c === 'expense') return secSave(c);
      if (c === 'petrol'){
        var tf = tempFill(); if (!tf) return say('Date, amount aur petrol rate daalo.', true);
        it = x || { id:'r' + Date.now().toString(36) + Math.floor(Math.random() * 46656).toString(36), c:Date.now() };
        it.cat = 'petrol'; it.date = tf.date; it.amt = tf.amt; it.rate = tf.rate; it.ltr = Math.round(tf.ltr * 1000) / 1000; it.note = note;
        if (tf.km > 0){ it.km = tf.km; var od = D.fuel.odo; if (!od || tf.km >= +od.km || tf.date > od.date) D.fuel.odo = { km:tf.km, date:tf.date }; } else delete it.km;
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
        w.remove(); D.f = it.cat;
        if (it.cat === 'petrol'){
          var P = petrol(D.items);
          D.msg = '⛽ ' + inr(it.amt) + ' = ' + r1(it.ltr) + ' L (~' + Math.round(it.ltr * D.fuel.mileage) + ' km). ' + (P ? (P.over ? '🔴 Red sign pehle hi aa chuka hoga.' : '🔴 Red sign ~' + Math.round(P.kmToRed) + ' km (~' + P.daysLeft + ' din) baad, ' + pretty(P.emptyIso) + '.') + ' Red ke paas WhatsApp alert aayega.' : '');
        } else {
          var n = dleft(it.exp);
          D.msg = (CN[it.cat] || '').split(' ')[0] + ' ' + it.title + ': ' + (n < 0 ? (-n) + ' din pehle expire ho chuka' : n === 0 ? 'aaj expire ho raha hai' : n + ' din me expire hoga') + ' (' + pretty(it.exp) + ')';
        }
        say(D.msg.length > 90 ? 'Record save ho gaya ✓' : D.msg); draw();
      }).catch(function(er){ btn.disabled = false; try { handleErr(er); } catch(z){} load(); });
    };
    setTimeout(function(){ try { var c = curCat(); (c === 'petrol' ? E['amt'] : c === 'expense' ? E['e_amt'] : c === 'lic' ? E['l_name'] : c === 'work' ? E['w_name'] : E['title']).focus(); } catch(e){} }, 60);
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
        '<div class="field"><label>Red sign par kitna petrol bacha rehta hai (L)</label><input class="input" type="number" inputmode="decimal" min="0" step="any" name="res" value="' + esc(D.fuel.reserve) + '"></div>' +
        '<div class="field"><label>Petrol rate (₹ / L) — default</label><input class="input" type="number" inputmode="decimal" min="0" step="any" name="rate" value="' + esc(D.fuel.rate || '') + '"></div>' +
        '<div class="field"><label>WhatsApp number (alert yahin aayega)</label><input class="input" type="tel" name="wa" placeholder="e.g. 9876543210" value="' + esc(D.wa) + '"></div>' +
        '<div class="row2"><div class="field"><label>Alert time</label><input class="input" type="time" name="at" value="' + esc(D.alertAt) + '"></div>' +
          '<div class="field"><label>WhatsApp alert</label><select class="select" name="on"><option value="1"' + (D.alerts ? ' selected' : '') + '>Chalu</option><option value="0"' + (D.alerts ? '' : ' selected') + '>Band</option></select></div></div>' +
        '<div class="muted" style="font-size:12.5px;margin-bottom:8px">Alert: expiry se 3 din, 1 din pehle aur expiry wale din · red sign aane se 1 din pehle aur red sign wale din. Message server ke WhatsApp se jata hai (WhatsApp tab me connected hona chahiye).</div>' +
        '<div class="foot"><button type="button" class="btn ghost" data-no>Cancel</button><button type="submit" class="btn">Save</button></div>' +
      '</form>');
    var f = $('#recS', w), E = f.elements;
    $('[data-no]', w).onclick = function(){ w.remove(); };
    f.onsubmit = function(e){
      e.preventDefault();
      var mil = +E['mil'].value, daily = +E['daily'].value, rate = +E['rate'].value || 0, at = E['at'].value, wa = E['wa'].value.replace(/[^\d+]/g, '');
      if (!(mil > 0) || !(daily > 0)) return say('Mileage aur roz ke km daalo.', true);
      if (wa && wa.replace(/\D/g, '').length < 10) return say('WhatsApp number poora daalo (10 digit).', true);
      var res = E['res'].value === '' ? 1 : +E['res'].value; if (!(res >= 0)) return say('Red sign wala petrol (L) sahi daalo.', true);
      D.fuel = { mileage:mil, daily:daily, rate:rate, reserve:res, odo:D.fuel.odo }; D.wa = wa; D.alertAt = /^\d\d:\d\d$/.test(at) ? at : '09:00'; D.alerts = E['on'].value === '1';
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
