/* Profile → Stock: every NSE share by name (no login), price + time for your watchlist, WhatsApp alerts via the Stocks tab. */
(function(){
  'use strict';
  var goOld = window.go;            // any old link to the removed Stocks tab opens this page
  if (goOld) window.go = function(v){ return v === 'stocks' ? window.stockListOpen() : goOld.apply(this, arguments); };
  var VIEWS = ['Most Active Contracts','Most Active Future Contracts','Most Active Option Contracts','Most Active Index Calls','Most Active Index Puts','Most Active Stocks Calls','Most Active Stocks Puts','Most Active Contracts by OI'];
  /* CSV downloaded from the NSE page by hand. Cells may be quoted and contain commas or line breaks. */
  function parseCsv(t){
    var rows = [], row = [], cell = '', quoted = false;
    t = t.replace(/^\uFEFF/, '');
    for (var i = 0; i < t.length; i++){
      var c = t[i];
      if (quoted){ if (c === '"'){ if (t[i + 1] === '"'){ cell += '"'; i++; } else quoted = false; } else cell += c; }
      else if (c === '"') quoted = true;
      else if (c === ','){ row.push(cell.trim()); cell = ''; }
      else if (c === '\n'){ row.push(cell.trim()); rows.push(row); row = []; cell = ''; }
      else cell += c;
    }
    if (cell || row.length){ row.push(cell.trim()); rows.push(row); }
    var head = (rows.shift() || []).map(function(h){ return h.toUpperCase().replace(/\s+/g, ' '); });
    var col = function(re){ return head.findIndex(function(h){ return re.test(h); }); };
    var k = { sym:col(/SYMBOL/), inst:col(/INSTRUMENT/), exp:col(/EXPIRY/), opt:col(/OPTION/), strike:col(/STRIKE/), ltp:col(/LTP|LAST/), chg:col(/%.*(CH)|CHA?NGE|CHNG/), vol:col(/VOLUME/), val:col(/VALUE|TURNOVER/), oi:col(/INTEREST|^OI/) };
    if (k.sym < 0) return null;
    return rows.filter(function(r){ return r[k.sym]; }).map(function(r){ var o = {}; Object.keys(k).forEach(function(n){ o[n] = k[n] >= 0 ? r[k[n]] || '' : ''; }); return o; });
  }
  /* show big numbers the way the NSE page does: lakh (L) and crore (Cr) */
  function inr(v, unit, suf){ var n = parseFloat(String(v).replace(/,/g, '')); return isNaN(n) ? v : n >= unit ? (n / unit).toFixed(2) + ' ' + suf : n.toLocaleString('en-IN'); }
  /* a filter without its own file is worked out from the main "Most Active Contracts" file */
  function fromMain(view, rows){
    var idx = function(x){ return /index|idx/i.test(x.inst) || /NIFTY|SENSEX|BANKEX/i.test(x.sym); };
    var call = function(x){ return /^(call|ce)$/i.test(x.opt); }, put = function(x){ return /^(put|pe)$/i.test(x.opt); };
    if (/Future/.test(view)) return rows.filter(function(x){ return /fut/i.test(x.inst); });
    if (/Option/.test(view)) return rows.filter(function(x){ return call(x) || put(x); });
    var m = /(Index|Stocks) (Calls|Puts)/.exec(view);
    if (m) return rows.filter(function(x){ return idx(x) === (m[1] === 'Index') && (m[2] === 'Calls' ? call(x) : put(x)); });
    var n = function(v){ return parseFloat(String(v).replace(/,/g, '')) || 0; };
    return rows.slice().sort(function(a, b){ return n(b.oi) - n(a.oi); });      // by OI
  }
  function saved(){ try { return JSON.parse(localStorage.getItem('ks_nse') || '{}'); } catch(e){ return {}; } }
  window.stockListOpen = async function(){
    var w = openModal('<h3>📈 Stock</h3><a class="btn" style="display:block;text-align:center;text-decoration:none;margin-bottom:10px" href="https://www.nseindia.com/market-data/most-active-contracts" target="_blank" rel="noopener">📊 NSE live list kholo</a><select class="select" id="slView">' + VIEWS.map(function(v){ return '<option>' + v + '</option>'; }).join('') + '</select><select class="select" id="slSort"><option value="">NSE order</option><option value="vol">Sort by Volume</option><option value="val">Sort by Value</option></select><p class="muted">Upload the Most Active Contracts CSV and every filter works from it. For NSE’s exact list of one filter, upload that filter’s CSV while it is selected.</p><input class="input" type="file" id="slFile" accept=".csv,text/csv"><select class="select" id="slType"><option value="">All (stocks + index)</option><option value="stock">Only company stocks</option><option value="index">Only NIFTY / index</option></select><input class="input" id="slQ" placeholder="Search symbol"><p class="muted" id="slN"></p><div id="slL"></div><div class="card"><b>🔔 WhatsApp price alert</b><input class="input" id="pxSym" list="slSyms" placeholder="Stock symbol"><datalist id="slSyms"></datalist><select class="select" id="pxDir"><option value="above">Price goes above</option><option value="below">Price goes below</option></select><input class="input" id="pxPrice" type="number" step="0.05" placeholder="Price ₹"><input class="input" id="pxTo" type="tel" list="slCon" placeholder="Send to number (919876543210) or pick a contact"><datalist id="slCon"></datalist><button type="button" class="btn" id="pxAdd">Set alert</button><div id="pxL"></div></div><div id="slW"></div><div class="foot"><button type="button" class="btn ghost" data-x>Close</button></div>', 'wide');
    w.style.zIndex = 99999; w.style.padding = '0'; w.style.alignItems = 'stretch';
    if (w.firstElementChild) w.firstElementChild.style.cssText += ';width:100%;max-width:100%;height:100%;max-height:100%;margin:0;border-radius:0;overflow:auto';
    var q = function(s){ return w.querySelector(s); }, all = [], data = null;
    q('[data-x]').onclick = function(){ w.remove(); };
    var row = function(a, b, btn){ return '<div style="display:flex;justify-content:space-between;gap:8px;align-items:center;padding:7px 0;border-bottom:1px solid var(--line)"><span>' + a + '</span>' + (b || '') + btn + '</div>'; };
    var mine = function(){
      var c = data.cfg;
      q('#slW').innerHTML = '<h4>⭐ My stocks (' + c.symbols.length + '/40)</h4>' + (c.symbols.map(function(s){
        var p = data.px && data.px[s];
        return row('<b>' + esc(s) + '</b><br><small class="muted">' + (p && p.t ? new Date(p.t * 1000).toLocaleString('en-IN', { timeZone:'Asia/Kolkata' }) : 'waiting for price') + '</small>', '<b>' + (p && p.p ? '₹' + Number(p.p).toLocaleString('en-IN') : '–') + '</b>', '<button type="button" class="btn ghost sm" data-del="' + esc(s) + '">✕</button>');
      }).join('') || '<p class="muted">Search and add a stock.</p>');
    };
    var num = function(v){ return parseFloat(String(v).replace(/[^0-9.\-]/g, '')) || 0; };
    var list = function(){
      var v = q('#slView').value, store = saved(), d = store[v], main = store[VIEWS[0]], derived = !d && main, f = q('#slQ').value.trim().toUpperCase(), by = q('#slSort').value;
      if (derived) d = { at:main.at, rows:fromMain(v, main.rows) };
      if (!d){ q('#slN').textContent = 'No file yet for this filter.'; q('#slL').innerHTML = ''; return; }
      var hit = d.rows.filter(function(x){ return !f || x.sym.toUpperCase().indexOf(f) >= 0; });
      var type = q('#slType').value, isIndex = function(x){ return /index|idx/i.test(x.inst) || /NIFTY|SENSEX|BANKEX/i.test(x.sym); };
      if (type) hit = hit.filter(function(x){ return isIndex(x) === (type === 'index'); });
      if (by) hit = hit.slice().sort(function(x, y){ return num(y[by]) - num(x[by]); });
      q('#slN').textContent = hit.length + ' of ' + d.rows.length + ' contracts · file added ' + new Date(d.at).toLocaleString('en-IN') + (derived ? ' · from the Most Active Contracts file, NSE’s own list for this filter can have more' : '');
      q('#slL').innerHTML = hit.map(function(x){
        var share = !/index|idx/i.test(x.inst) && !/NIFTY|SENSEX|BANKEX/i.test(x.sym);
        return row('<b>' + esc(x.sym) + '</b> <small>' + esc([x.opt === '-' ? '' : x.opt, x.strike === '-' || !num(x.strike) ? '' : x.strike].join(' ')) + '</small><br><small class="muted">' + esc([x.inst, x.exp].filter(Boolean).join(' · ')) + '<br>' + esc([x.vol && 'Volume ' + inr(x.vol, 1e5, 'L'), x.val && 'Value ' + inr(x.val, 1e7, 'Cr'), x.oi && 'OI ' + x.oi].filter(Boolean).join(' · ')) + '</small>',
          '<span style="text-align:right"><b>' + esc(x.ltp) + '</b><br><small style="color:' + (num(x.chg) < 0 ? '#dc2626' : '#16a34a') + '">' + esc(x.chg) + '%</small></span>',
          share ? '<span style="white-space:nowrap"><button type="button" class="btn ghost sm" data-px="' + esc(x.sym) + '">🔔</button> <button type="button" class="btn soft sm" data-add="' + esc(x.sym) + '">＋</button></span>' : '<span></span>');
      }).join('');
      q('#slSyms').innerHTML = hit.map(function(x){ return '<option value="' + esc(x.sym) + '">'; }).join('');
    };
    q('#slView').onchange = list; q('#slSort').onchange = list; q('#slType').onchange = list;
    q('#slFile').onchange = async function(){
      var file = this.files[0]; if (!file) return;
      var rows = parseCsv(await file.text()); this.value = '';
      if (!rows || !rows.length) return toast('This is not the NSE CSV file', true);
      var all = saved(); all[q('#slView').value] = { at:Date.now(), rows:rows.slice(0, 500) };
      try { localStorage.setItem('ks_nse', JSON.stringify(all)); } catch(e){ return toast('Could not save on this phone', true); }
      list(); toast('✓ ' + rows.length + ' contracts loaded');
    };
    w.addEventListener('click', async function(e){
      var b = e.target.closest('[data-add],[data-del]'); if (!b || !data) return;
      var s = data.cfg.symbols.slice(), add = b.dataset.add;
      if (add){ if (s.indexOf(add) >= 0) return toast('Already added'); if (s.length >= 40) return toast('Maximum 40 stocks', true); s.push(add); }
      else s = s.filter(function(x){ return x !== b.dataset.del; });
      try { await api('stocksSave', { cfg: Object.assign({}, data.cfg, { symbols:s, wa:false, push:false, on:true }) }); data = await api('stocksGet'); mine(); toast('✓ Saved'); } catch(er){ handleErr(er); }
    });
    var alerts = function(r){ q('#pxL').innerHTML = r.items.map(function(x){ return row('<b>' + esc(x.sym) + '</b> ' + (x.up ? '≥' : '≤') + ' ₹' + x.price + '<br><small class="muted">' + esc(x.to.split('@')[0]) + (x.err ? ' · ⚠️ ' + esc(x.err) : '') + '</small>', '', '<button type="button" class="btn ghost sm" data-pxdel="' + esc(x.id) + '">✕</button>'); }).join(''); };
    q('#pxAdd').onclick = async function(){ try { alerts(await api('pxSave', { sym:q('#pxSym').value, dir:q('#pxDir').value, price:q('#pxPrice').value, to:q('#pxTo').value })); toast('✓ Alert set'); } catch(e){ handleErr(e); } };
    w.addEventListener('click', async function(e){
      var p = e.target.closest('[data-px]'), d = e.target.closest('[data-pxdel]');
      if (p){ q('#pxSym').value = p.dataset.px; q('#pxPrice').focus(); q('#pxSym').scrollIntoView({ block:'center' }); }
      if (d){ try { alerts(await api('pxDel', { id:d.dataset.pxdel })); } catch(er){ handleErr(er); } }
    });
    api('pxGet').then(alerts).catch(handleErr);
    api('waContacts').then(function(r){ q('#slCon').innerHTML = r.items.slice(0, 1000).map(function(c){ return '<option value="' + esc(String(c.number).replace(/\D/g, '')) + '">' + esc(c.name) + '</option>'; }).join(''); }).catch(function(){});
    q('#slQ').oninput = list;
    try {
      data = await api('stocksGet');
      if (data.cfg.wa || data.cfg.push){ await api('stocksSave', { cfg: Object.assign({}, data.cfg, { wa:false, push:false, on:true }) }); data = await api('stocksGet'); }
      mine();
    } catch(e){ handleErr(e); }
    list();
    var t = setInterval(async function(){ if (!w.isConnected) return clearInterval(t); try { data = await api('stocksGet'); mine(); } catch(e){} }, 30000);
  };
})();
