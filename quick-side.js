/* KS · Quick sidebar — Settings › Customize › "⚡ Quick sidebar".
   Pick any menu options (Stock Count, Catalog, YT Download, WhatsApp …) and they sit in a small slide-out bar on the
   screen edge: tap the little handle -> the list opens -> tap an option to jump there. Left / right side, handle height,
   order — all in the Settings card. Saved on this phone. Works with the group bar (does not need the old side bars). */
(function(){
  'use strict';
  var $ = function(s, r){ return (r || document).querySelector(s); };
  var esc = function(v){ return String(v == null ? '' : v).replace(/[&<>"']/g, function(c){ return { '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[c]; }); };
  var LS = 'ks_qside_v1', MAX = 12;

  function cfg(){
    var c = {}; try { c = JSON.parse(localStorage.getItem(LS) || '{}') || {}; } catch(e){}
    return { on: c.on === true, side: c.side === 'right' ? 'right' : 'left', top: isFinite(+c.top) ? Math.max(8, Math.min(85, +c.top)) : 45, ids: Array.isArray(c.ids) ? c.ids.filter(function(x){ return typeof x === 'string'; }).slice(0, MAX) : [] };
  }
  function put(c){ try { localStorage.setItem(LS, JSON.stringify(c)); } catch(e){} }

  /* ---------- the options this user can open (same list as the side menu) ---------- */
  function nav(){ return $('#nav'); }
  function btn(id){ var n = nav(); return n ? n.querySelector('button[data-v="' + id + '"]') : null; }
  function usable(b){ return b && !b.classList.contains('hidden') && !b.classList.contains('th-off') && !b.classList.contains('ks-del'); }
  function info(id){
    var b = btn(id); if (!usable(b)) return null;
    var ic = b.querySelector('.ico'), lb = '';
    [].forEach.call(b.childNodes, function(n){ if (n.nodeType === 3) lb += n.nodeValue; });
    lb = lb.trim(); try { if (!lb && TITLES[id]) lb = TITLES[id][0]; } catch(e){}
    return { id: id, ic: ic ? ic.innerHTML : '•', lb: lb || id };
  }
  function all(){
    var n = nav(), out = []; if (!n) return out;
    [].forEach.call(n.querySelectorAll('button[data-v]'), function(b){ var i = info(b.dataset.v); if (i) out.push(i); });
    return out;
  }

  /* ---------- opening an option ---------- */
  function openItem(id){
    var m = null; try { m = S.me; } catch(e){}
    try {
      if (id === 'deploy'){ try { DEP.tab = 'deploy'; } catch(e){} go('deploy'); }
      else if ((id === 'version' || id === 'updates') && m && m.primary){ go('deploy'); if (typeof depTab === 'function') depTab(id); }
      else go(id);
    } catch(e){}
    setTimeout(function(){ try { if (window.grpRedraw) grpRedraw(); } catch(e){} }, 0);
  }

  /* ---------- styles ---------- */
  var css = document.createElement('style');
  css.textContent = [
    '#qsHandle{position:fixed;z-index:85;top:var(--qs-top,45%);width:22px;height:64px;border:0;padding:0;background:var(--brand,#4f46e5);color:#fff;font-size:18px;font-weight:800;cursor:pointer;opacity:.88;box-shadow:0 4px 14px rgba(0,0,0,.25);display:flex;align-items:center;justify-content:center}',
    '#qsHandle[data-side="left"]{left:0;border-radius:0 14px 14px 0}',
    '#qsHandle[data-side="right"]{right:0;border-radius:14px 0 0 14px}',
    '#qsHandle.hidden,#qsScrim.hidden,#qsPanel.hidden{display:none}',
    '#qsScrim{position:fixed;inset:0;z-index:86;background:rgba(15,23,42,.35)}',
    '#qsPanel{position:fixed;z-index:87;top:var(--qs-top,45%);transform:translateY(-30%);width:216px;max-width:78vw;max-height:70vh;overflow-y:auto;background:var(--card,#fff);color:var(--ink,#111);border:1px solid var(--line,#ddd);box-shadow:0 10px 36px rgba(0,0,0,.3);padding:8px;animation:qsIn .18s ease both}',
    '#qsPanel[data-side="left"]{left:0;border-radius:0 18px 18px 0}',
    '#qsPanel[data-side="right"]{right:0;border-radius:18px 0 0 18px}',
    '@keyframes qsIn{from{opacity:0;transform:translateY(-30%) scale(.96)}to{opacity:1;transform:translateY(-30%) scale(1)}}',
    '#qsPanel button{display:flex;align-items:center;gap:10px;width:100%;border:0;background:none;color:inherit;font:inherit;font-weight:700;font-size:14.5px;text-align:left;padding:11px 10px;border-radius:12px;cursor:pointer}',
    '#qsPanel button:active,#qsPanel button.on{background:var(--brand-soft,#eef0ff)}',
    '#qsPanel .qi{flex:none;width:26px;text-align:center;font-size:20px;line-height:1}',
    '#qsPanel .qi svg{width:20px;height:20px}',
    '#qsPanel .ql{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
    '#qsCard .qs-row{display:flex;align-items:center;gap:8px;padding:8px 0;border-top:1px solid var(--line,#eee)}',
    '#qsCard .qs-row .qi{flex:none;width:28px;text-align:center;font-size:19px}',
    '#qsCard .qs-row .qi svg{width:19px;height:19px}',
    '#qsCard .qs-row b{flex:1;min-width:0;font-size:14px}',
    '#qsCard .qs-ib{border:1px solid var(--line,#ddd);background:var(--card,#fff);color:inherit;border-radius:9px;width:34px;height:34px;cursor:pointer;font-size:14px}',
    '#qsCard .qs-sub{margin:14px 0 4px;font-weight:800;font-size:13px;opacity:.75}',
    '#qsCard .qs-set{display:flex;gap:10px;align-items:center;flex-wrap:wrap;margin:8px 0}'
  ].join('\n');
  document.head.appendChild(css);

  /* ---------- the handle + panel ---------- */
  var handle = document.createElement('button'); handle.id = 'qsHandle'; handle.type = 'button'; handle.className = 'hidden'; handle.setAttribute('aria-label', 'Quick sidebar');
  var scrim = document.createElement('div'); scrim.id = 'qsScrim'; scrim.className = 'hidden';
  var panel = document.createElement('div'); panel.id = 'qsPanel'; panel.className = 'hidden';
  document.body.appendChild(handle); document.body.appendChild(scrim); document.body.appendChild(panel);

  function close(){ panel.classList.add('hidden'); scrim.classList.add('hidden'); paintHandle(); }
  function openPanel(){
    var c = cfg(), cur = ''; try { cur = S.view; } catch(e){}
    var list = c.ids.map(info).filter(Boolean);
    panel.dataset.side = c.side; panel.style.setProperty('--qs-top', c.top + '%');
    panel.innerHTML = list.length ? list.map(function(i){ return '<button type="button" data-qs="' + esc(i.id) + '"' + (cur === i.id ? ' class="on"' : '') + '><span class="qi">' + i.ic + '</span><span class="ql">' + esc(i.lb) + '</span></button>'; }).join('') : '<div style="padding:10px;font-size:13px;opacity:.7">Settings › Customize › Quick sidebar me options add karo.</div>';
    panel.classList.remove('hidden'); scrim.classList.remove('hidden'); paintHandle();
  }
  handle.onclick = function(){ if (panel.classList.contains('hidden')) openPanel(); else close(); };
  scrim.onclick = close;
  panel.onclick = function(e){ var b = e.target.closest('[data-qs]'); if (!b) return; var id = b.dataset.qs; close(); openItem(id); };

  function loggedIn(){ try { var a = $('#app'); return !!(S && S.token && S.me && a && !a.classList.contains('hidden')); } catch(e){ return false; } }
  function paintHandle(){
    var c = cfg(), show = c.on && c.ids.length && loggedIn() && !document.querySelector('.overlay');
    handle.classList.toggle('hidden', !show);
    if (!show && !panel.classList.contains('hidden')){ panel.classList.add('hidden'); scrim.classList.add('hidden'); }
    handle.dataset.side = c.side; handle.style.setProperty('--qs-top', c.top + '%');
    var open = !panel.classList.contains('hidden');
    handle.textContent = (c.side === 'left') === open ? '‹' : '›';
  }
  setInterval(paintHandle, 800); paintHandle();

  /* ---------- Settings card ---------- */
  window.qsCard = function(){
    var c = cfg(), opts = all(), by = {}; opts.forEach(function(o){ by[o.id] = o; });
    var sel = c.ids.filter(function(id){ return by[id]; }), rest = opts.filter(function(o){ return sel.indexOf(o.id) < 0; });
    var rows = sel.map(function(id, k){
      var o = by[id];
      return '<div class="qs-row"><span class="qi">' + o.ic + '</span><b>' + esc(o.lb) + '</b>' +
        '<button type="button" class="qs-ib" data-qsup="' + esc(id) + '"' + (k === 0 ? ' disabled' : '') + ' aria-label="Up">▲</button>' +
        '<button type="button" class="qs-ib" data-qsdn="' + esc(id) + '"' + (k === sel.length - 1 ? ' disabled' : '') + ' aria-label="Down">▼</button>' +
        '<button type="button" class="qs-ib" data-qsrm="' + esc(id) + '" aria-label="Remove">✕</button></div>';
    }).join('');
    var adds = rest.map(function(o){
      return '<div class="qs-row"><span class="qi">' + o.ic + '</span><b>' + esc(o.lb) + '</b><button type="button" class="qs-ib" data-qsadd="' + esc(o.id) + '" aria-label="Add" style="width:auto;padding:0 12px;font-weight:800">＋ Add</button></div>';
    }).join('');
    return '<div class="card" id="qsCard"><h3>⚡ Quick sidebar</h3>' +
      '<p class="muted" style="margin-bottom:10px">Apne pasandida options yahan jodo. Screen ke kinare ek chhota handle aayega — usse khol kar seedha option par jao. Max ' + MAX + ' options. Ye isi phone me save hota hai.</p>' +
      '<label class="qs-set"><input type="checkbox" data-qson' + (c.on ? ' checked' : '') + '> <b>Quick sidebar chalu rakho</b></label>' +
      '<div class="qs-set"><span>Side:</span><select class="select" data-qsside style="width:auto"><option value="left"' + (c.side === 'left' ? ' selected' : '') + '>Left</option><option value="right"' + (c.side === 'right' ? ' selected' : '') + '>Right</option></select></div>' +
      '<div class="qs-set" style="flex-wrap:nowrap"><span>Handle ki unchai:</span><input type="range" data-qstop min="8" max="85" value="' + c.top + '" style="flex:1"></div>' +
      '<div class="qs-sub">Sidebar me (' + sel.length + ')</div>' + (rows || '<div class="muted" style="padding:6px 0">Abhi koi option nahi. Neeche se ＋ Add dabao.</div>') +
      '<div class="qs-sub">Options jode ja sakte hain</div>' + (adds || '<div class="muted" style="padding:6px 0">Sab options add ho gaye.</div>') + '</div>';
  };
  function refresh(){ var el = $('#qsCard'); if (!el) return; var d = document.createElement('div'); d.innerHTML = window.qsCard(); el.replaceWith(d.firstChild); paintHandle(); }

  document.addEventListener('click', function(e){
    var t = e.target; if (!t.closest || !t.closest('#qsCard')) return;
    var b, c = cfg(), id;
    if ((b = t.closest('[data-qsadd]'))){
      id = b.dataset.qsadd; if (c.ids.indexOf(id) < 0){ if (c.ids.length >= MAX){ try { toast('Max ' + MAX + ' options.', true); } catch(z){} return; } c.ids.push(id); c.on = true; put(c); refresh(); }
    } else if ((b = t.closest('[data-qsrm]'))){ c.ids = c.ids.filter(function(x){ return x !== b.dataset.qsrm; }); put(c); refresh(); }
    else if ((b = t.closest('[data-qsup],[data-qsdn]'))){
      id = b.dataset.qsup || b.dataset.qsdn; var i = c.ids.indexOf(id), j = b.dataset.qsup ? i - 1 : i + 1;
      if (i >= 0 && j >= 0 && j < c.ids.length){ var x = c.ids[i]; c.ids[i] = c.ids[j]; c.ids[j] = x; put(c); refresh(); }
    }
  });
  document.addEventListener('change', function(e){
    var t = e.target; if (!t.closest || !t.closest('#qsCard')) return;
    var c = cfg();
    if (t.matches('[data-qson]')){ c.on = t.checked; put(c); paintHandle(); }
    else if (t.matches('[data-qsside]')){ c.side = t.value === 'right' ? 'right' : 'left'; put(c); paintHandle(); }
    else if (t.matches('[data-qstop]')){ c.top = +t.value; put(c); paintHandle(); }
  });
  document.addEventListener('input', function(e){
    var t = e.target; if (t && t.matches && t.matches('#qsCard [data-qstop]')){ handle.style.setProperty('--qs-top', t.value + '%'); }
  });
})();
