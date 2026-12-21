/* KS · Stock Count tab — stock lete waqt har product ka count.
   Jaise product number 1 se 36: har number ke aage  −  [number box]  +  — box me number likho aur + dabao to wo total me judta hai
   (box khali ho to +1 / −1). Har product ka apna Total dikhta hai, sabse neeche Grand Total (sabka total).
   "Range / list badlo" se 1–36 ko apni zarurat ke hisaab se badal sakte ho (jaise 1–50, ya A1–A20), naam bhi rename / naya item add / delete.
   📒 "Catalogue se INS lo": catalogue ka INS chuno -> uske Box (ya Inner / Carton / Pic) me jitne shades likhe hain utne number (17-1 … 17-7) apne aap ban jate hain, har INS ka apna subtotal.
   Data: Code.gs ke actions stkGet / stkSave — har user ka apna data (phone aur laptop dono pe same). */
(function(){
  'use strict';
  var $ = function(s, r){ return (r || document).querySelector(s); };
  var esc = function(v){ return String(v == null ? '' : v).replace(/[&<>"']/g, function(c){ return { '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[c]; }); };
  var say = function(m, bad){ try { toast(m, bad); } catch(e){} };
  var LS = 'ks_stkcount_v1';
  var D = { items:[], title:'', loaded:false, loading:false, err:'', user:'', edit:false, q:'', timer:null, busy:false, again:false };

  try { TITLES.stockcount = ['Stock Count', 'Product ka count — plus / minus, manual number, total aur grand total']; } catch(e){}
  try { NAV_GRP.stockcount = 'Overview'; } catch(e){}

  function ready(){ try { return typeof S !== 'undefined' && !!S.token && !!S.d; } catch(e){ return false; } }
  function userKey(){ try { return String((S.me && (S.me.username || S.me.id || S.me.name)) || '') + '|' + String(S.as || ''); } catch(e){ return ''; } }
  function onView(){ try { return S.view === 'stockcount'; } catch(e){ return false; } }
  function num(v){ var n = parseFloat(String(v == null ? '' : v).replace(/,/g, '')); return isFinite(n) ? n : 0; }
  function fmt(n){ return Number(n).toLocaleString('en-IN', { maximumFractionDigits:3 }); }
  function defItems(){ return []; }
  function clean(a){ return (Array.isArray(a) ? a : []).map(function(x){ return Array.isArray(x) ? { n:String(x[0]), q:num(x[1]), p:String(x[2] || ''), g:String(x[3] || '') } : null; }).filter(function(x){ return x && x.n !== ''; }); }
  function grand(){ var t = 0; D.items.forEach(function(x){ t += x.q; }); return t; }

  /* ---------- server (+ a copy on this phone so it opens instantly) ---------- */
  function pack(){ return JSON.stringify({ v:2, title:D.title, items:D.items.map(function(x){ return x.g ? [x.n, x.q, x.p || '', x.g] : x.p ? [x.n, x.q, x.p] : [x.n, x.q]; }) }); }
  function cache(){ try { localStorage.setItem(LS + '|' + userKey(), pack()); } catch(e){} }
  function apply(j){
    var o = {}; try { o = JSON.parse(j || '{}') || {}; } catch(e){ o = {}; }
    var it = clean(o.items);
    if (!(o.v >= 2)) it = it.filter(function(x){ return x.g || x.q || x.p || !/^\d+$/.test(x.n) || +x.n < 1 || +x.n > 36; });   /* purani default 1–36 list (jinme kuch nahi likha) hata do, ek baar */
    D.items = it; D.title = String(o.title || '');
  }
  function flush(){
    if (!ready() || D.busy){ if (D.busy) D.again = true; return; }
    D.busy = true; D.again = false;
    api('stkSave', { data:pack() }).then(function(){ D.err = ''; }).catch(function(e){ D.err = (e && e.message) || 'Save nahi hua'; })
      .then(function(){ D.busy = false; if (D.again) flush(); else paintStatus(); });
  }
  function save(){ cache(); paintStatus('Saving…'); clearTimeout(D.timer); D.timer = setTimeout(flush, 500); }
  function load(){
    if (D.loading || !ready()) return;
    D.loading = true; D.err = ''; var uk = userKey();
    try { var c = localStorage.getItem(LS + '|' + uk); if (c && !D.loaded){ apply(c); D.loaded = true; D.user = uk; draw(); } } catch(e){}
    api('stkGet', {}).then(function(r){
      if (r && r.data){ apply(r.data); cache(); } else if (!D.loaded){ D.items = defItems(); }
      D.loaded = true; D.user = uk;
    }).catch(function(e){ if (!D.loaded){ D.items = defItems(); D.loaded = true; D.user = uk; } D.err = (e && e.message) || 'Load nahi ho paya'; })
      .then(function(){ D.loading = false; draw(); });
  }
  function reset(){ D.items = []; D.loaded = false; D.edit = false; D.q = ''; }

  /* ---------- styles ---------- */
  var css = document.createElement('style');
  css.textContent = [
    '#stkRoot{max-width:760px;margin:0 auto}',
    '#stkRoot .sc-card{background:var(--card,#fff);border:1px solid var(--line,#e3e3ea);border-radius:16px;padding:14px;margin-bottom:12px;box-shadow:0 1px 3px rgba(0,0,0,.05)}',
    '#stkRoot .sc-top{display:flex;gap:8px;flex-wrap:wrap;align-items:center}',
    '#stkRoot .sc-top .grow{flex:1;min-width:140px}',
    '#stkRoot input.sc-in{border:1px solid var(--line,#d8d8de);background:var(--card,#fff);color:inherit;border-radius:12px;padding:10px 12px;font-size:15px;min-width:0;box-sizing:border-box;width:100%}',
    '#stkRoot .sc-btn{border:0;border-radius:12px;padding:0 14px;min-height:42px;font-weight:800;font-size:14px;cursor:pointer;background:var(--brand,#5b3df5);color:#fff;white-space:nowrap}',
    '#stkRoot .sc-btn.gr{background:rgba(120,120,150,.15);color:inherit}',
    '#stkRoot .sc-btn.rd{background:#fbe8e6;color:#c8372d}',
    '#stkRoot .sc-row{display:flex;align-items:center;gap:8px;padding:9px 0;border-top:1px solid var(--line,#eee)}',
    '#stkRoot .sc-row:first-child{border-top:0}',
    '#stkRoot .sc-nm{flex:0 0 auto;min-width:46px;max-width:34%;font-weight:800;font-size:16px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
    '#stkRoot .sc-nm small{display:block;font-weight:600;font-size:11px;opacity:.6;overflow:hidden;text-overflow:ellipsis}',
    '#stkRoot .sc-ctl{flex:1;display:flex;align-items:center;gap:6px;justify-content:flex-end;min-width:0}',
    '#stkRoot .sc-pm{flex:none;width:42px;height:42px;border:0;border-radius:12px;font-size:22px;font-weight:800;cursor:pointer;line-height:1}',
    '#stkRoot .sc-pm.m{background:#fbe8e6;color:#c8372d}#stkRoot .sc-pm.p{background:#e3f4ec;color:#0e8a5f}',
    '#stkRoot input.sc-amt{width:64px;flex:none;text-align:center;padding:10px 4px !important}',
    '#stkRoot .sc-tot{flex:none;min-width:58px;text-align:right;font-weight:900;font-size:20px;cursor:pointer;padding:2px 4px;border-radius:8px}',
    '#stkRoot .sc-tot small{display:block;font-size:10px;font-weight:700;opacity:.55;letter-spacing:.4px}',
    '#stkRoot .sc-grand{position:sticky;bottom:calc(var(--ks-bar,72px) + 8px);z-index:5;background:var(--brand,#5b3df5);color:#fff;border-radius:16px;padding:14px 18px;display:flex;justify-content:space-between;align-items:center;box-shadow:0 6px 20px rgba(0,0,0,.25);margin-top:4px}',
    '#stkRoot .sc-grand b{font-size:26px}',
    '#stkRoot .sc-note{font-size:12.5px;opacity:.65;line-height:1.5;margin:6px 2px}',
    '#stkRoot .sc-st{font-size:12px;opacity:.65;margin-left:auto}',
    '#stkRoot .sc-edit{display:flex;gap:8px;align-items:center;flex:1}',
    '#stkRoot .sc-x{flex:none;width:38px;height:38px;border:0;border-radius:10px;background:#fbe8e6;color:#c8372d;font-size:15px;cursor:pointer}',
    '#stkRoot .sc-gh{display:flex;align-items:center;gap:8px;padding:10px 12px;margin:10px 0 2px;border-radius:12px;background:rgba(91,61,245,.12)}',
    '#stkRoot .sc-gh:first-child{margin-top:0}',
    '#stkRoot .sc-gh .t{flex:1;min-width:0;font-weight:800;font-size:15px}',
    '#stkRoot .sc-gh .t small{display:block;font-weight:600;font-size:11.5px;opacity:.65;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
    '#stkRoot .sc-gh .s{flex:none;font-weight:900;font-size:18px}',
    '#stkRoot .sc-gh .sc-x{width:34px;height:34px}',
    '#cpList .cp-r{display:flex;align-items:center;gap:10px;padding:10px 12px;border-top:1px solid var(--line,#eee);cursor:pointer}',
    '#cpList .cp-r.on{background:rgba(91,61,245,.16)}',
    '#cpList .cp-r:first-child{border-top:0}',
    '@media(max-width:420px){#stkRoot .sc-pm{width:38px}#stkRoot input.sc-amt{width:54px}#stkRoot .sc-tot{font-size:18px;min-width:50px}}'
  ].join('\n');
  document.head.appendChild(css);

  /* ---------- drawing ---------- */
  function paintStatus(txt){ var e = $('#scSt'); if (e) e.textContent = D.err ? '⚠ ' + D.err : (txt || (D.busy ? 'Saving…' : 'Saved ✓')); }
  function shown(){
    var q = D.q.trim().toLowerCase(), out = [];
    D.items.forEach(function(x, i){ if (!q || x.n.toLowerCase().indexOf(q) >= 0 || String(x.p || '').toLowerCase().indexOf(q) >= 0 || String(x.g || '').toLowerCase() === q) out.push(i); });
    return out;
  }
  function gTotal(g){ var t = 0; D.items.forEach(function(x){ if (x.g === g) t += x.q; }); return t; }
  function gCount(g){ var c = 0; D.items.forEach(function(x){ if (x.g === g) c++; }); return c; }
  function gHead(g){
    var pn = ''; D.items.some(function(x){ if (x.g === g && x.p){ pn = x.p; return true; } return false; });
    return '<div class="sc-gh"><div class="t">📒 INS ' + esc(g) + '<small>' + (pn ? esc(pn) + ' · ' : '') + gCount(g) + ' shades</small></div>' +
      '<span class="s" data-gt="' + esc(g) + '">' + fmt(gTotal(g)) + '</span>' +
      '<button class="sc-x" style="background:rgba(120,120,150,.15);color:inherit" data-gre="' + esc(g) + '" aria-label="Catalogue se dobara lo" title="Catalogue se shades dobara lo">🔄</button>' +
      '<button class="sc-x" data-gdel="' + esc(g) + '" aria-label="INS hatao" title="Is INS ke sab shades hatao">🗑</button></div>';
  }
  function listHtml(ids){
    var prev = '', out = '';
    ids.forEach(function(i){ var g = D.items[i].g || ''; if (g && g !== prev) out += gHead(g); prev = g; out += rowHtml(i); });
    return out;
  }
  function rowHtml(i){
    var x = D.items[i];
    if (D.edit) return '<div class="sc-row"><div class="sc-edit"><input class="sc-in" style="max-width:34%" data-ren="' + i + '" value="' + esc(x.n) + '" aria-label="Item number"><input class="sc-in" data-pn="' + i + '" value="' + esc(x.p || '') + '" placeholder="Product name" aria-label="Product name"><span class="sc-tot" style="cursor:default">' + fmt(x.q) + '</span></div><button class="sc-x" data-del="' + i + '" aria-label="Delete">🗑</button></div>';
    return '<div class="sc-row"><div class="sc-nm" data-nm="' + i + '" title="Tap: product name edit karo" style="cursor:pointer">' + esc(x.n) + '<small>' + (x.p ? esc(x.p) + ' ✏️' : '＋ naam likho ✏️') + '</small></div>' +
      '<div class="sc-ctl"><button class="sc-pm m" data-m="' + i + '" aria-label="Minus">−</button>' +
      '<input class="sc-in sc-amt" data-a="' + i + '" type="number" inputmode="decimal" placeholder="1" aria-label="Number to add">' +
      '<button class="sc-pm p" data-p="' + i + '" aria-label="Plus">+</button></div>' +
      '<div class="sc-tot" data-set="' + i + '" title="Tap to set exact total"><small>TOTAL</small><span id="scT' + i + '">' + fmt(x.q) + '</span></div></div>';
  }
  function draw(){
    var root = $('#stkRoot'); if (!root) return;
    if (!D.loaded){ root.innerHTML = '<div class="sc-card"><p class="sc-note">' + (D.err ? '⚠ ' + esc(D.err) : 'Loading…') + '</p></div>'; return; }
    var ids = shown(), act = document.activeElement, keep = act && act.id === 'scQ';
    root.innerHTML =
      '<div class="sc-card"><div class="sc-top"><input class="sc-in grow" id="scTitle" placeholder="Stock ka naam (optional) — jaise Godown A" value="' + esc(D.title) + '">' +
      '<input class="sc-in grow" id="scQ" placeholder="🔍 Number / naam dhundo" value="' + esc(D.q) + '"></div>' +
      '<div class="sc-top" style="margin-top:10px"><button class="sc-btn" id="scCat">📒 Catalogue se INS lo</button><button class="sc-btn gr" id="scRange">🔢 Range / list badlo</button>' +
      '<button class="sc-btn gr" id="scPdf">⬇ PDF</button><button class="sc-btn gr" id="scXl">⬇ Excel</button><button class="sc-btn gr" id="scWa">💬 WhatsApp</button>' +
      '<button class="sc-btn gr" id="scEdit">' + (D.edit ? '✔ Done' : '✏️ Edit items') + '</button>' +
      (D.edit ? '<button class="sc-btn gr" id="scAdd">＋ Item</button>' : '<button class="sc-btn rd" id="scZero">⟲ Sab 0 karo</button>') +
      '<span class="sc-st" id="scSt"></span></div></div>' +
      '<div class="sc-card" id="scList">' + (ids.length ? listHtml(ids) : (D.items.length ? '<p class="sc-note">Koi item nahi mila.</p>' : '<p class="sc-note">Abhi koi item nahi hai. <b>📒 Catalogue se INS lo</b> dabao — INS chuno to uske shades ke number apne aap ban jayenge. (Apni list ke liye ✏️ Edit items → ＋ Item, ya 🔢 Range.)</p>')) + '</div>' +
      '<p class="sc-note">Box me number likho aur <b>+</b> dabao (khali ho to 1 judega). <b>−</b> se kam hota hai. Total par tap karke seedha exact total bhi daal sakte ho.</p>' +
      '<div class="sc-grand"><span>GRAND TOTAL · ' + D.items.length + ' items</span><b id="scGrand">' + fmt(grand()) + '</b></div>';
    bind(); paintStatus();
    if (keep){ var q = $('#scQ'); if (q){ q.focus(); try { q.setSelectionRange(q.value.length, q.value.length); } catch(e){} } }
  }
  function refreshRow(i){
    var t = $('#scT' + i); if (t) t.textContent = fmt(D.items[i].q);
    var g = $('#scGrand'); if (g) g.textContent = fmt(grand());
    var gk = D.items[i] && D.items[i].g;
    if (gk) document.querySelectorAll('#stkRoot [data-gt]').forEach(function(e){ if (e.dataset.gt === gk) e.textContent = fmt(gTotal(gk)); });
  }

  /* ---------- actions ---------- */
  function bump(i, sign){
    var inp = $('[data-a="' + i + '"]'), v = inp && inp.value !== '' ? num(inp.value) : 1;
    if (!v) v = 1; if (v < 0) v = -v;
    D.items[i].q = Math.round((D.items[i].q + sign * v) * 1000) / 1000;
    if (inp) inp.value = '';
    refreshRow(i); save();
  }
  function setExact(i){
    var x = D.items[i];
    var w = openModal('<h3>Product ' + esc(x.n) + '</h3><p class="sub">Exact total daalo (abhi: ' + fmt(x.q) + ')</p><div class="field"><input class="input" id="scEx" type="number" inputmode="decimal" value="' + esc(x.q) + '"></div>' +
      '<div class="foot"><button class="btn ghost" data-x>Cancel</button><button class="btn" data-ok>Save</button></div>');
    var inp = w.querySelector('#scEx'); setTimeout(function(){ try { inp.focus(); inp.select(); } catch(e){} }, 50);
    w.querySelector('[data-x]').onclick = function(){ w.remove(); };
    var go = function(){ x.q = num(inp.value); w.remove(); refreshRow(i); save(); };
    w.querySelector('[data-ok]').onclick = go; inp.onkeydown = function(e){ if (e.key === 'Enter') go(); };
  }
  function editName(i){
    var x = D.items[i]; if (!x) return;
    var w = openModal('<h3>Product ' + esc(x.n) + '</h3><p class="sub">Product ka number aur naam badlo</p>' +
      '<div class="field"><label>Product number</label><input class="input" id="scEn" maxlength="40" value="' + esc(x.n) + '"></div>' +
      '<div class="field"><label>Product name</label><input class="input" id="scEp" maxlength="120" placeholder="Product ka naam" value="' + esc(x.p || '') + '"></div>' +
      '<div class="foot"><button class="btn ghost" data-x>Cancel</button><button class="btn" data-ok>Save</button></div>');
    var inp = w.querySelector('#scEp'); setTimeout(function(){ try { inp.focus(); inp.select(); } catch(e){} }, 50);
    w.querySelector('[data-x]').onclick = function(){ w.remove(); };
    var go = function(){
      var n = w.querySelector('#scEn').value.trim(), p = inp.value.trim();
      if (!n) return say('Product number khali nahi ho sakta.', true);
      if (D.items.some(function(y, k){ return k !== i && y.n === n; })) return say('Ye product number pehle se hai.', true);
      x.n = n; x.p = p; w.remove(); draw(); save();
    };
    w.querySelector('[data-ok]').onclick = go; inp.onkeydown = function(e){ if (e.key === 'Enter') go(); };
  }

  /* ---------- WhatsApp: sirf wahi products bhejo jinka stock hai (count > 0) ---------- */
  function waText(){
    var rows = D.items.filter(function(x){ return x.q > 0; }), t = 0;
    var lines = ['*' + ttl() + '*', 'Date: ' + new Date().toLocaleDateString('en-IN'), ''];
    rows.forEach(function(x){ t += x.q; lines.push(x.n + (x.p ? ' - ' + x.p : '') + ' : *' + fmt(x.q) + '*'); });
    lines.push('', '*Total: ' + fmt(t) + '* (' + rows.length + ' products)');
    return { text: lines.join('\n'), n: rows.length };
  }
  function waDialog(){
    var r = waText();
    if (!r.n) return say('Kisi product ka stock nahi hai (sab 0 hai), bhejne ko kuch nahi.', true);
    var list = [], pick = '';
    var w = openModal('<h3>💬 WhatsApp pe bhejo</h3><p class="sub">Sirf jin products ka stock hai wahi jayenge: <b>' + r.n + '</b> product (stock 0 wale nahi). Neeche se contact chuno — message app ke apne WhatsApp se jayega.</p>' +
      '<div class="field"><label>Message</label><textarea class="input" id="scWt" rows="5" style="font-size:13px"></textarea></div>' +
      '<div class="field"><label>Contact / group chuno</label><input class="input" id="scWq" placeholder="🔍 Naam ya number dhundo" autocomplete="off"></div>' +
      '<div id="scWl" style="max-height:240px;overflow:auto;border:1px solid var(--line,#ddd);border-radius:12px"><div class="muted" style="padding:12px">Contacts load ho rahe hain…</div></div>' +
      '<div class="foot"><button class="btn ghost" data-x>Cancel</button><button class="btn" data-ok disabled>💬 Bhejo</button></div>');
    var ta = w.querySelector('#scWt'), box = w.querySelector('#scWl'), ok = w.querySelector('[data-ok]'), q = w.querySelector('#scWq');
    ta.value = r.text;
    function paint(){
      var f = q.value.trim().toLowerCase(), rows = list.filter(function(c){ return !f || (c.name || '').toLowerCase().indexOf(f) >= 0 || (c.number || '').replace(/\D/g, '').indexOf(f.replace(/\D/g, '') || '\u0000') >= 0; }).slice(0, 150);
      box.innerHTML = rows.length ? rows.map(function(c){
        return '<div data-c="' + esc(c.id) + '" style="display:flex;align-items:center;gap:10px;padding:10px 12px;border-top:1px solid var(--line,#eee);cursor:pointer;' + (c.id === pick ? 'background:rgba(91,61,245,.16);' : '') + '">' +
          '<span style="font-size:20px">' + (c.group ? '👥' : '👤') + '</span><span style="flex:1;min-width:0"><b style="display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">' + esc(c.name || c.number) + '</b>' + (c.number && c.name ? '<small style="opacity:.6">' + esc(c.number) + '</small>' : '') + '</span>' + (c.id === pick ? '<span>✅</span>' : '') + '</div>';
      }).join('') : '<div class="muted" style="padding:12px">Koi contact nahi mila.</div>';
    }
    box.onclick = function(e){ var d = e.target.closest('[data-c]'); if (!d) return; pick = d.dataset.c; ok.disabled = false; paint(); };
    q.oninput = paint;
    w.querySelector('[data-x]').onclick = function(){ w.remove(); };
    api('waChats', {}).then(function(c){ return api('waContacts', {}).then(function(k){ return [c.items || [], k.items || []]; }, function(){ return [c.items || [], []]; }); }).then(function(a){
      var seen = {}; list = [];
      a[0].concat(a[1]).forEach(function(c){ if (c && c.id && !seen[c.id]){ seen[c.id] = 1; list.push(c); } });
      paint();
    }).catch(function(e){
      box.innerHTML = '<div style="padding:12px">⚠ ' + esc((e && e.message) || 'WhatsApp load nahi hua') + '<br><br><button class="btn sm" id="scWgo">WhatsApp tab kholo (link karne ke liye)</button></div>';
      var g = box.querySelector('#scWgo'); if (g) g.onclick = function(){ w.remove(); try { go('whatsapp'); } catch(z){} };
    });
    ok.onclick = function(){
      if (!pick) return say('Pehle contact chuno.', true);
      var msg = ta.value.trim(); if (!msg) return say('Message khali hai.', true);
      ok.disabled = true; ok.textContent = 'Bhej rahe hain…';
      var it = list.filter(function(c){ return c.id === pick; })[0] || { id:pick }, cands = [];
      var nd = String(it.number || '').replace(/\D/g, '');
      if (!it.group && nd.length >= 8) cands.push(nd + '@s.whatsapp.net');            // the phone-number address works even when the chat id is a hidden (@lid) one
      if (cands.indexOf(it.id) < 0) cands.push(it.id);
      function trySend(k){
        return api('waSend', { chat:cands[k], text:msg }).then(function(){ return cands[k]; }).catch(function(e){
          if (k + 1 < cands.length && /bad-request|not-acceptable|invalid|jid/i.test((e && e.message) || '')) return new Promise(function(r){ setTimeout(r, 1300); }).then(function(){ return trySend(k + 1); });
          throw e;
        });
      }
      trySend(0).then(function(used){
        w.remove(); say('WhatsApp pe bhej diya ✓');
        try { go('whatsapp'); setTimeout(function(){ try { if (window.waOpen) window.waOpen(pick); } catch(z){} }, 1500); } catch(z){}
      }).catch(function(e){ ok.disabled = false; ok.textContent = '💬 Bhejo'; say((e && e.message) || 'Bhej nahi paye', true); });
    };
  }
  /* ---------- Catalogue se INS: Box / Inner / Carton / Pic ki quantity = shades ki ginti -> utne number ---------- */
  var CP = 'ks_stkcat_pref';
  function catLoad(){
    return api('catGet', {}).then(function(r){
      var o = {}; try { o = JSON.parse((r && r.data) || '{}') || {}; } catch(e){ o = {}; }
      var fl = (Array.isArray(o.fields) && o.fields.length ? o.fields : [{ id:'pic', name:'Pic', t:'num' }, { id:'inner', name:'Inner', t:'num' }, { id:'box', name:'Box', t:'num' }, { id:'carton', name:'Carton', t:'num' }])
        .filter(function(f){ return f && f.id && f.name && f.t !== 'pic'; });
      var its = (Array.isArray(o.items) ? o.items : []).filter(function(x){ return x && x.ins !== undefined && x.ins !== ''; });
      its.sort(function(a, b){ var A = String(a.ins), B = String(b.ins), na = parseFloat(A), nb = parseFloat(B); if (isFinite(na) && isFinite(nb) && na !== nb) return na - nb; return A.toLowerCase() < B.toLowerCase() ? -1 : 1; });
      return { fields:fl, items:its };
    });
  }
  function catQty(x, fid, sch){ var o = (sch === 'without' ? x.qn : x.qw) || {}; return o[fid] === undefined ? 0 : Math.floor(num(o[fid])); }
  function buildGroup(ins, pn, n){
    var old = {}; D.items.forEach(function(x){ if (x.g === ins) old[x.n] = x.q; });
    var rows = []; for (var k = 1; k <= n; k++){ var nm = ins + '-' + k; rows.push({ n:nm, q:old[nm] || 0, p:pn || '', g:ins }); }
    var at = -1; D.items.forEach(function(x, i){ if (x.g === ins) at = i; });
    var first = D.items.map(function(x){ return x.g === ins; }).indexOf(true);
    var rest = D.items.filter(function(x){ return x.g !== ins; });
    if (first >= 0){ var pos = D.items.slice(0, first).filter(function(x){ return x.g !== ins; }).length; rest.splice.apply(rest, [pos, 0].concat(rows)); D.items = rest; }
    else D.items = rest.concat(rows);
  }
  function catDialog(preIns){
    var pref = {}; try { pref = JSON.parse(localStorage.getItem(CP) || '{}') || {}; } catch(e){}
    var w = openModal('<h3>📒 Catalogue se INS lo</h3><p class="sub">INS chuno — catalogue me jitni Box (ya jo option chuno) quantity likhi hai, utne shade-number apne aap ban jayenge (jaise Box 7 = 17-1 se 17-7).</p>' +
      '<div class="field"><input class="input" id="cpQ" placeholder="🔍 INS number ya product naam dhundo" autocomplete="off"></div>' +
      '<div id="cpList" style="max-height:220px;overflow:auto;border:1px solid var(--line,#ddd);border-radius:12px"><div class="muted" style="padding:12px">Catalogue load ho raha hai…</div></div>' +
      '<div class="row2" style="margin-top:10px"><div class="field"><label>Kya ginna hai?</label><select class="input" id="cpF"></select></div>' +
      '<div class="field"><label>Scheme</label><select class="input" id="cpS"><option value="with">🎁 With Scheme</option><option value="without">Without Scheme</option></select></div></div>' +
      '<p class="sub" id="cpPrev" style="font-weight:700"></p>' +
      '<div class="foot"><button class="btn ghost" data-x>Cancel</button><button class="btn" data-ok disabled>＋ Stock count me lao</button></div>');
    var box = w.querySelector('#cpList'), selF = w.querySelector('#cpF'), selS = w.querySelector('#cpS'), prev = w.querySelector('#cpPrev'), ok = w.querySelector('[data-ok]'), q = w.querySelector('#cpQ');
    var cat = null, pick = null;
    w.querySelector('[data-x]').onclick = function(){ w.remove(); };
    function cur(){ return pick ? { x:pick, n:catQty(pick, selF.value, selS.value) } : null; }
    function showPrev(){
      var c = cur();
      if (!c){ prev.textContent = ''; ok.disabled = true; return; }
      var fn = (cat.fields.filter(function(f){ return f.id === selF.value; })[0] || {}).name || '';
      if (c.n < 1){ prev.textContent = 'INS ' + c.x.ins + ' me ' + fn + ' (' + (selS.value === 'with' ? 'With' : 'Without') + ' Scheme) ki quantity catalogue me nahi hai — dusra option / scheme chuno ya catalogue me bharo.'; ok.disabled = true; return; }
      if (c.n > 200){ prev.textContent = fn + ' = ' + c.n + ' — bahut zyada (max 200).'; ok.disabled = true; return; }
      prev.textContent = 'INS ' + c.x.ins + ' · ' + fn + ' = ' + c.n + ' → ' + c.n + ' number banenge (' + c.x.ins + '-1 … ' + c.x.ins + '-' + c.n + ')'; ok.disabled = false;
    }
    function paint(){
      var f = q.value.trim().toLowerCase(), fid = selF.value, sch = selS.value;
      var rows = cat.items.filter(function(x){ return !f || String(x.ins).toLowerCase().indexOf(f) >= 0 || String(x.pn || '').toLowerCase().indexOf(f) >= 0; }).slice(0, 80);
      box.innerHTML = rows.length ? rows.map(function(x){
        var n = catQty(x, fid, sch);
        return '<div class="cp-r' + (pick && pick.id === x.id ? ' on' : '') + '" data-i="' + esc(x.id) + '"><span style="flex:1;min-width:0"><b>' + esc(x.ins) + '</b>' + (x.pn ? '<small style="display:block;opacity:.6;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">' + esc(x.pn) + '</small>' : '') + '</span><span style="font-weight:800">' + (n > 0 ? n : '–') + '</span></div>';
      }).join('') : '<div class="muted" style="padding:12px">' + (cat.items.length ? 'Koi INS nahi mila.' : 'Catalogue khali hai — pehle Catalog tab me INS add karo.') + '</div>';
    }
    box.onclick = function(e){ var d = e.target.closest('[data-i]'); if (!d || !cat) return; pick = cat.items.filter(function(x){ return x.id === d.dataset.i; })[0] || null; paint(); showPrev(); };
    q.oninput = paint;
    selF.onchange = selS.onchange = function(){ try { localStorage.setItem(CP, JSON.stringify({ f:selF.value, s:selS.value })); } catch(e){} paint(); showPrev(); };
    catLoad().then(function(c){
      cat = c;
      selF.innerHTML = c.fields.map(function(f){ return '<option value="' + esc(f.id) + '">' + esc(f.name) + '</option>'; }).join('');
      var dflt = c.fields.filter(function(f){ return f.id === pref.f; })[0] || c.fields.filter(function(f){ return /box/i.test(f.name) || f.id === 'box'; })[0] || c.fields[0];
      if (dflt) selF.value = dflt.id; if (pref.s) selS.value = pref.s;
      if (preIns && typeof preIns === 'string'){ pick = c.items.filter(function(x){ return String(x.ins) === preIns; })[0] || null; if (pick){ q.value = preIns;
        if (catQty(pick, selF.value, selS.value) < 1){ var o = selS.value === 'with' ? 'without' : 'with'; if (catQty(pick, selF.value, o) > 0) selS.value = o; } } }
      paint(); showPrev();
    }).catch(function(e){ box.innerHTML = '<div style="padding:12px">⚠ ' + esc((e && e.message) || 'Catalogue load nahi hua') + '</div>'; });
    ok.onclick = function(){
      var c = cur(); if (!c || c.n < 1 || c.n > 200) return;
      var ins = String(c.x.ins), had = D.items.some(function(x){ return x.g === ins; });
      var lost = D.items.filter(function(x){ return x.g === ins && x.q && parseInt(x.n.slice(ins.length + 1), 10) > c.n; });
      if (lost.length && !confirm(lost.length + ' shade(s) ka count ' + c.n + ' se bahar hai aur hat jayega. Phir bhi karein?')) return;
      if (!had && D.items.some(function(x){ return !x.g && x.n.indexOf(ins + '-') === 0; })) return say('Is naam ke items pehle se hain.', true);
      buildGroup(ins, c.x.pn || '', c.n);
      w.remove(); D.q = ''; draw(); save();
      say('INS ' + ins + ': ' + c.n + ' number ban gaye ✓');
      setTimeout(function(){ try { var g = document.querySelector('#stkRoot [data-gt="' + ins.replace(/"/g, '') + '"]'); if (g) g.scrollIntoView({ block:'start', behavior:'smooth' }); } catch(e){} }, 80);
    };
  }
  function rangeDialog(){
    var nums = D.items.map(function(x){ return /^\d+$/.test(x.n) ? +x.n : null; }).filter(function(n){ return n != null; });
    var a = nums.length ? Math.min.apply(null, nums) : 1, b = nums.length ? Math.max.apply(null, nums) : 36;
    var w = openModal('<h3>List / range badlo</h3><p class="sub">Product number kahan se kahan tak? Jin numbers ka count already hai wo bana rahega.</p>' +
      '<div class="field"><label>Se (from)</label><input class="input" id="scA" type="number" inputmode="numeric" value="' + a + '"></div>' +
      '<div class="field"><label>Tak (to)</label><input class="input" id="scB" type="number" inputmode="numeric" value="' + b + '"></div>' +
      '<div class="field"><label>Naam ke aage prefix (optional, jaise A)</label><input class="input" id="scP" placeholder="khali = sirf number"></div>' +
      '<div class="foot"><button class="btn ghost" data-x>Cancel</button><button class="btn" data-ok>Apply</button></div>');
    w.querySelector('[data-x]').onclick = function(){ w.remove(); };
    w.querySelector('[data-ok]').onclick = function(){
      var f = Math.floor(num(w.querySelector('#scA').value)), t = Math.floor(num(w.querySelector('#scB').value)), p = w.querySelector('#scP').value.trim();
      if (t < f || t - f > 999) return say('Range sahi daalo (max 1000 items)', true);
      var old = {}, oldP = {}; D.items.forEach(function(x){ if (x.g) return; old[x.n] = x.q; oldP[x.n] = x.p || ''; });
      var next = []; for (var i = f; i <= t; i++){ var n = p + i; if (D.items.some(function(x){ return x.g && x.n === n; })) continue; next.push({ n:n, q:old[n] || 0, p:oldP[n] || '' }); }
      D.items.forEach(function(x){ if (x.g) next.push(x); });
      var lost = D.items.filter(function(x){ return x.q && !next.some(function(y){ return y.n === x.n; }); });
      var done = function(){ D.items = next; w.remove(); draw(); save(); say('List ban gayi: ' + (p + f) + ' se ' + (p + t)); };
      if (lost.length){ if (!confirm(lost.length + ' item(s) ka count is range me nahi hai (' + lost.map(function(x){ return x.n; }).slice(0, 8).join(', ') + '…). Phir bhi hata dein?')) return; }
      done();
    };
  }
  function bind(){
    var r = $('#stkRoot'); if (!r) return;
    var t = $('#scTitle'); if (t) t.oninput = function(){ D.title = t.value; save(); };
    var q = $('#scQ'); if (q) q.oninput = function(){ D.q = q.value; var l = $('#scList'); if (l){ var ids = shown(); l.innerHTML = ids.length ? listHtml(ids) : '<p class="sc-note">Koi item nahi mila.</p>'; bindRows(); } };
    $('#scRange').onclick = rangeDialog; $('#scCat').onclick = catDialog; $('#scPdf').onclick = exportPdf; $('#scXl').onclick = exportXl; $('#scWa').onclick = waDialog;
    $('#scEdit').onclick = function(){ D.edit = !D.edit; draw(); };
    var z = $('#scZero'); if (z) z.onclick = function(){ if (!confirm('Sab items ka count 0 kar dein? (naam bane rahenge)')) return; D.items.forEach(function(x){ x.q = 0; }); draw(); save(); };
    var ad = $('#scAdd'); if (ad) ad.onclick = function(){ D.items.push({ n:'New item', q:0 }); D.q = ''; draw(); save(); var e = r.querySelectorAll('[data-ren]'); if (e.length){ var l = e[e.length - 1]; l.focus(); l.select(); l.scrollIntoView({ block:'center' }); } };
    bindRows();
  }
  function bindRows(){
    var r = $('#stkRoot'); if (!r) return;
    r.querySelectorAll('[data-p]').forEach(function(b){ b.onclick = function(){ bump(+b.dataset.p, 1); }; });
    r.querySelectorAll('[data-m]').forEach(function(b){ b.onclick = function(){ bump(+b.dataset.m, -1); }; });
    r.querySelectorAll('[data-a]').forEach(function(inp){ inp.onkeydown = function(e){ if (e.key === 'Enter'){ e.preventDefault(); bump(+inp.dataset.a, 1); } }; });
    r.querySelectorAll('[data-set]').forEach(function(b){ b.onclick = function(){ setExact(+b.dataset.set); }; });
    r.querySelectorAll('[data-nm]').forEach(function(b){ b.onclick = function(){ editName(+b.dataset.nm); }; });
    r.querySelectorAll('[data-ren]').forEach(function(inp){ inp.onchange = function(){ var v = inp.value.trim(); if (v) D.items[+inp.dataset.ren].n = v; else inp.value = D.items[+inp.dataset.ren].n; save(); }; });
    r.querySelectorAll('[data-pn]').forEach(function(inp){ inp.onchange = function(){ D.items[+inp.dataset.pn].p = inp.value.trim(); save(); }; });
    r.querySelectorAll('[data-gre]').forEach(function(b){ b.onclick = function(){ catDialog(b.dataset.gre); }; });
    r.querySelectorAll('[data-gdel]').forEach(function(b){ b.onclick = function(){
      var g = b.dataset.gdel, tot = gTotal(g);
      if (tot && !confirm('INS ' + g + ' ke shades ka total ' + fmt(tot) + ' hai. Sab hata dein?')) return;
      D.items = D.items.filter(function(x){ return x.g !== g; }); draw(); save();
    }; });
    r.querySelectorAll('[data-del]').forEach(function(b){ b.onclick = function(){ var i = +b.dataset.del, x = D.items[i]; if (x.q && !confirm('"' + x.n + '" ka count ' + fmt(x.q) + ' hai. Delete karein?')) return; D.items.splice(i, 1); draw(); save(); }; });
  }


  /* ---------- export: PDF + Excel (product number, product name, total, grand total) ---------- */
  function stamp(){ return new Date().toISOString().slice(0, 10); }
  function ttl(){ return D.title.trim() || 'Stock Count'; }
  function exportPdf(){
    if (!D.items.length) return say('Export karne ke liye koi item nahi.', true);
    say('PDF ban raha hai…');
    needPdf().then(function(){
      var P = { doc:new window.jspdf.jsPDF({ orientation:'p', unit:'mm', format:'a4' }) };
      var y = pdfStart(P, ttl(), D.items.length + ' items   |   Generated ' + STAMP(), 'p', true);
      y = pdfBoxes(P, y, [{ label:'Items', value:String(D.items.length) }, { label:'Grand total', value:fmt(grand()), color:[79, 70, 229] }]);
      pdfTable(P, { startY:y,
        head:[['#', 'Product No.', 'Product Name', 'Total']],
        body:D.items.map(function(x, i){ return [i + 1, PT(x.n), PT(x.p || ''), fmt(x.q)]; }),
        foot:[['', 'GRAND TOTAL', '', fmt(grand())]],
        columnStyles:{ 0:{ halign:'center', cellWidth:12 }, 1:{ halign:'left', fontStyle:'bold', cellWidth:38 }, 2:{ halign:'left' }, 3:{ halign:'right', fontStyle:'bold', cellWidth:34 } } });
      pdfFooter(P.doc);
      var doc = P.doc, n = doc.getNumberOfPages();
      for (var i = 1; i <= n; i++){ doc.setPage(i); var w = doc.internal.pageSize.getWidth(), h = doc.internal.pageSize.getHeight();
        doc.setFont('helvetica', 'italic'); doc.setFontSize(8); doc.setTextColor(120, 130, 145);
        doc.text('This auto generated PDF by aks_vcs', w / 2, h - 6, { align:'center' }); }
      saveBlob('Stock-Count-' + stamp() + '.pdf', doc.output('blob')); say('PDF ready ✔');
    }).catch(function(e){ say((e && e.message) || 'PDF export fail', true); });
  }
  function exportXl(){
    if (!D.items.length) return say('Export karne ke liye koi item nahi.', true);
    say('Excel ban rahi hai…');
    needExcel().then(function(){
      var wb = new window.ExcelJS.Workbook(); wb.creator = 'aks_vcs'; wb.created = new Date();
      var ws = xSheet(wb, 'Stock Count', 4, [7, 18, 34, 16], ttl(), D.items.length + ' items  |  Generated ' + STAMP(), 4);
      xHead(ws, 4, ['#', 'Product No.', 'Product Name', 'Total']);
      D.items.forEach(function(x, i){
        var r = ws.getRow(5 + i), z = i % 2 ? X.zebra : null;
        xCell(r.getCell(1), i + 1, { h:'center', fill:z });
        xCell(r.getCell(2), x.n, { h:'left', bold:true, fill:z, fmt:'@' });
        xCell(r.getCell(3), x.p || '', { h:'left', fill:z });
        xCell(r.getCell(4), x.q, { h:'right', bold:true, fill:z, fmt:'#,##0.###' });
      });
      var t = 5 + D.items.length, tr = ws.getRow(t);
      xCell(tr.getCell(1), '', { fill:X.soft }); xCell(tr.getCell(2), 'GRAND TOTAL', { h:'left', bold:true, fill:X.soft }); xCell(tr.getCell(3), '', { fill:X.soft });
      xCell(tr.getCell(4), { formula:'SUM(D5:D' + (t - 1) + ')', result:grand() }, { h:'right', bold:true, fill:X.soft, fmt:'#,##0.###' });
      ws.mergeCells(t + 2, 1, t + 2, 4); var f = ws.getCell(t + 2, 1); f.value = 'This auto generated file by aks_vcs'; f.font = { italic:true, size:9, color:{ argb:X.mute } };
      return wb.xlsx.writeBuffer();
    }).then(function(buf){
      saveBlob('Stock-Count-' + stamp() + '.xlsx', new Blob([buf], { type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' })); say('Excel ready ✔');
    }).catch(function(e){ say((e && e.message) || 'Excel export fail', true); });
  }

  /* ---------- hook into the app (no change needed in app.js) ---------- */
  window.vStockcount = function(){ return '<div id="stkRoot"></div>'; };
  window.stockcountAfter = function(){
    if (D.loaded && D.user !== userKey()) reset();
    draw(); if (!D.loaded && !D.loading) load();
  };
  var _render = window.render;
  if (typeof _render === 'function' && !_render.__stk){
    window.render = function(){
      if (!onView() || !ready()) return _render.apply(this, arguments);
      try { updateEmpSel(); updateAsSel(); } catch(e){}
      var v = $('#view'); if (!v) return;
      v.innerHTML = (typeof banner === 'function' ? banner() : '') + window.vStockcount();
      try { applyRO(v); } catch(e){}
      window.stockcountAfter();
    };
    window.render.__stk = 1;
  }
  setInterval(function(){ if (!ready() && D.loaded) reset(); }, 5000);

  (function addTab(){
    var nav = $('#nav'), src = nav && nav.querySelector('[data-v="dashboard"]'); if (!src || nav.querySelector('[data-v="stockcount"]')) return;
    var b = src.cloneNode(true); b.dataset.v = 'stockcount'; b.classList.remove('active', 'hidden', 'th-off');
    var tw = document.createTreeWalker(b, NodeFilter.SHOW_TEXT), tn = [];
    while (tw.nextNode()) if (tw.currentNode.nodeValue.trim()) tn.push(tw.currentNode);
    tn.forEach(function(n){ n.nodeValue = n.nodeValue.replace('📊', '🧮').replace('Dashboard', 'Stock Count'); });
    src.after(b);
  })();
})();
