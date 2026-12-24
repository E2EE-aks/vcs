/* KS · Profile > Automation: fix kharche aur website down alert (server: auto-server.js) */
(function(){
  'use strict';
  var esc = function(v){ return String(v == null ? '' : v).replace(/[&<>"']/g, function(c){ return { '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[c]; }); };
  function row(f, cats){
    return '<div class="au-row" data-id="' + esc(f.id || '') + '" style="border:1px solid var(--line);border-radius:14px;padding:10px;margin-top:8px;display:grid;grid-template-columns:1fr 1fr;gap:8px">' +
      '<input class="input au-n" placeholder="Naam (Rent)" value="' + esc(f.name) + '"><input class="input au-a" type="number" inputmode="decimal" placeholder="Amount ₹" value="' + esc(f.amount) + '">' +
      '<input class="input au-d" type="number" inputmode="numeric" min="1" max="31" placeholder="Tareekh 1-31" value="' + esc(f.day) + '">' +
      '<select class="input au-c">' + cats.map(function(c){ return '<option' + (c === f.category ? ' selected' : '') + '>' + esc(c) + '</option>'; }).join('') + '</select>' +
      '<button type="button" class="btn ghost sm au-del" style="grid-column:1/-1">Hatao</button></div>';
  }
  window.autoOpen = async function(){
    var box = openModal('<h3>⚡ Automation</h3><p class="muted">Loading…</p>'), m = box.querySelector('.modal'), d;
    m.style.maxHeight = '90vh'; m.style.overflowY = 'auto';
    try { d = await api('autoGet'); } catch (e) { box.remove(); return handleErr(e); }
    m.innerHTML = '<h3>⚡ Automation</h3><h4 style="margin-top:12px">💸 Fix kharche (har mahine)</h4><div id="auList">' + d.fix.map(function(f){ return row(f, d.cats); }).join('') + '</div>' +
      '<button type="button" class="btn soft sm" id="auAdd" style="margin-top:8px">＋ Kharcha jodo</button>' +
      '<h4 style="margin-top:18px">🔴 Website down alert</h4><p class="muted">Har line me ek link</p><textarea class="input" id="auSites" rows="3" placeholder="https://aks13.vercel.app" style="width:100%">' + esc(d.sites.join('\n')) + '</textarea>' +
      (d.down.length ? '<p style="color:#dc2626">Abhi down: ' + esc(d.down.join(', ')) + '</p>' : '') +
      '<p class="muted" style="margin-top:10px">WhatsApp number (khali = alert wala number)</p><input class="input" id="auTo" inputmode="tel" value="' + esc(d.to) + '">' +
      '<div style="display:flex;gap:8px;margin-top:14px;flex-wrap:wrap"><button type="button" class="btn" id="auSave">Save</button><button type="button" class="btn ghost" id="auTest">Test message</button><button type="button" class="btn ghost" id="auX">Band karo</button></div>';
    m.addEventListener('click', async function(e){
      var t = e.target;
      if (t.classList.contains('au-del')) return t.closest('.au-row').remove();
      if (t.id === 'auAdd') return m.querySelector('#auList').insertAdjacentHTML('beforeend', row({}, d.cats));
      if (t.id === 'auX') return box.remove();
      if (t.id !== 'auSave' && t.id !== 'auTest') return;
      t.disabled = true;
      try {
        if (t.id === 'auTest'){ await api('autoTest'); toast('Test message bhej diya'); }
        else {
          var val = function(r, c){ return r.querySelector(c).value; };
          await api('autoSave', { to: m.querySelector('#auTo').value, sites: m.querySelector('#auSites').value.split('\n'),
            fix: [].map.call(m.querySelectorAll('.au-row'), function(r){ return { id: r.dataset.id, name: val(r, '.au-n'), amount: val(r, '.au-a'), day: val(r, '.au-d'), category: val(r, '.au-c') }; }) });
          toast('Save ho gaya'); box.remove();
        }
      } catch (err) { handleErr(err); }
      t.disabled = false;
    });
  };
})();
