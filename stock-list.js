/* Profile → Stock: every NSE share by name (no login), price + time for your watchlist, WhatsApp alerts via the Stocks tab. */
(function(){
  'use strict';
  var goOld = window.go;            // any old link to the removed Stocks tab opens this page
  if (goOld) window.go = function(v){ return v === 'stocks' ? window.stockListOpen() : goOld.apply(this, arguments); };
  window.stockListOpen = async function(){
    var w = openModal('<h3>📈 Stock</h3><input class="input" id="slQ" placeholder="Search company or symbol"><p class="muted" id="slN">Loading…</p><div class="card"><b>🔔 WhatsApp price alert</b><input class="input" id="pxSym" list="slSyms" placeholder="Stock symbol"><datalist id="slSyms"></datalist><select class="select" id="pxDir"><option value="above">Price goes above</option><option value="below">Price goes below</option></select><input class="input" id="pxPrice" type="number" step="0.05" placeholder="Price ₹"><input class="input" id="pxTo" type="tel" list="slCon" placeholder="Send to number (919876543210) or pick a contact"><datalist id="slCon"></datalist><button type="button" class="btn" id="pxAdd">Set alert</button><div id="pxL"></div></div><div id="slW"></div><div id="slL"></div><div class="foot"><button type="button" class="btn ghost" data-x>Close</button></div>', 'wide');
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
    var list = function(){
      var f = q('#slQ').value.trim().toUpperCase(), hit = all.filter(function(x){ return !f || x[0].indexOf(f) >= 0 || x[1].toUpperCase().indexOf(f) >= 0; });
      q('#slN').textContent = all.length + ' NSE stocks · showing ' + hit.length;
      q('#slL').innerHTML = '<h4>All NSE stocks</h4>' + hit.map(function(x){ return row('<b>' + esc(x[0]) + '</b><br><small class="muted">' + esc(x[1]) + '</small>', '', '<span style="white-space:nowrap"><button type="button" class="btn ghost sm" data-px="' + esc(x[0]) + '">🔔</button> <button type="button" class="btn soft sm" data-add="' + esc(x[0]) + '">＋</button></span>'); }).join('');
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
    try { all = (await api('stockList')).items; q('#slSyms').innerHTML = all.map(function(x){ return '<option value="' + esc(x[0]) + '">'; }).join(''); list(); } catch(e){ q('#slN').textContent = e.message; }
    var t = setInterval(async function(){ if (!w.isConnected) return clearInterval(t); try { data = await api('stocksGet'); mine(); } catch(e){} }, 30000);
  };
})();
