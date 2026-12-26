/* Profile → Stock: every NSE share by name (no login), price + time for your watchlist, WhatsApp alerts via the Stocks tab. */
(function(){
  'use strict';
  window.stockListOpen = async function(){
    var w = openModal('<h3>📈 Stock</h3><input class="input" id="slQ" placeholder="Search company or symbol"><p class="muted" id="slN">Loading…</p><div id="slW"></div><div id="slL"></div><div class="foot"><button type="button" class="btn ghost" data-x>Close</button><button type="button" class="btn" data-a>🔔 Alert settings</button></div>', 'wide');
    var q = function(s){ return w.querySelector(s); }, all = [], data = null;
    q('[data-x]').onclick = function(){ w.remove(); };
    q('[data-a]').onclick = function(){ w.remove(); go('stocks'); };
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
      q('#slN').textContent = all.length + ' NSE stocks' + (hit.length > 60 ? ' · showing 60, search to narrow' : '');
      q('#slL').innerHTML = '<h4>All NSE stocks</h4>' + hit.slice(0, 60).map(function(x){ return row('<b>' + esc(x[0]) + '</b><br><small class="muted">' + esc(x[1]) + '</small>', '', '<button type="button" class="btn soft sm" data-add="' + esc(x[0]) + '">＋ Add</button>'); }).join('');
    };
    w.addEventListener('click', async function(e){
      var b = e.target.closest('[data-add],[data-del]'); if (!b || !data) return;
      var s = data.cfg.symbols.slice(), add = b.dataset.add;
      if (add){ if (s.indexOf(add) >= 0) return toast('Already added'); if (s.length >= 40) return toast('Maximum 40 stocks', true); s.push(add); }
      else s = s.filter(function(x){ return x !== b.dataset.del; });
      try { await api('stocksSave', { cfg: Object.assign({}, data.cfg, { symbols:s }) }); data = await api('stocksGet'); mine(); toast('✓ Saved'); } catch(er){ handleErr(er); }
    });
    q('#slQ').oninput = list;
    try { data = await api('stocksGet'); mine(); } catch(e){ handleErr(e); }
    try { all = (await api('stockList')).items; list(); } catch(e){ q('#slN').textContent = e.message; }
    var t = setInterval(async function(){ if (!w.isConnected) return clearInterval(t); try { data = await api('stocksGet'); mine(); } catch(e){} }, 30000);
  };
})();
