/* KS · Catalog tab — product catalog: INS number + options (Pic / Inner / Box / Carton … aur Photo). Ek hi entry me With Scheme aur Without Scheme dono ki quantity (photo dono ki same).
   ⚙️ Settings me naya option add karo: 🔢 Number (quantity box) ya 📷 Photo (photo lagane ka option). Rename / delete / order bhi wahin se.
   Filter: Sab / With Scheme / Without Scheme + INS number search.  Export: PDF aur Excel (jo filter laga ho wahi export hota hai).
   Data: Code.gs ke actions catGet / catSave / catPicSave / catPicThumbs / catPicGet — har user ka apna data.  app.js me koi badlav nahi. */
(function(){
  'use strict';
  var $ = function(s, r){ return (r || document).querySelector(s); };
  var esc = function(v){ return String(v == null ? '' : v).replace(/[&<>"']/g, function(c){ return { '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[c]; }); };
  var say = function(m, bad){ try { toast(m, bad); } catch(e){} };
  var DEF = function(){ return [{ id:'photo', name:'Product Photo', t:'pic' }, { id:'pic', name:'Pic', t:'num' }, { id:'inner', name:'Inner', t:'num' }, { id:'box', name:'Box', t:'num' }, { id:'carton', name:'Carton', t:'num' }]; };
  var D = { items:[], fields:DEF(), thumbs:{}, full:{}, loaded:false, loading:false, err:'', user:'', msg:'', f:'all', q:'' };
  var SC = { with:'With Scheme', without:'Without Scheme' };

  try { TITLES.catalog = ['Catalog', 'INS number, photo, Pic / Inner / Box / Carton — with & without scheme']; } catch(e){}
  try { NAV_GRP.catalog = 'Workspace'; } catch(e){}

  function num(v){ var n = parseFloat(String(v == null ? '' : v).replace(/,/g, '')); return isFinite(n) ? n : 0; }
  function fmt(n){ return n === '' || n == null ? '–' : Number(n).toLocaleString('en-IN', { maximumFractionDigits:3 }); }
  function uid(p){ return p + Date.now().toString(36) + Math.floor(Math.random() * 46656).toString(36); }
  function isPic(f){ return f && f.t === 'pic'; }
  function picFields(){ return D.fields.filter(isPic); }
  function pk(x, f){ return f.id === 'photo' ? x.id : x.id + 'x' + f.id; }                   // server key of one photo ('photo' = the first, default option)
  function hasQ(o){ return !!o && Object.keys(o).length > 0; }
  function mergeOld(a){                                   // older entries were one per scheme -> one entry per INS number with both quantity sets
    var by = {}, out = [];
    a.forEach(function(x){
      if (!x.scheme){ x.qw = x.qw || {}; x.qn = x.qn || {}; delete x.q; out.push(x); return; }
      var k = String(x.ins).trim().toLowerCase(), g = by[k];
      if (!g){ g = by[k] = { id:x.id, c:x.c, u:x.u, ins:x.ins, qw:{}, qn:{}, pics:x.pics || {}, note:'' }; out.push(g); }
      else if (!hasPics(g) && hasPics(x)){ g.id = x.id; g.pics = x.pics; }
      var o = x.scheme === 'with' ? g.qw : g.qn; Object.keys(x.q || {}).forEach(function(f){ o[f] = x.q[f]; });
      if (x.note && g.note.indexOf(x.note) < 0) g.note += (g.note ? ' / ' : '') + x.note;
    });
    return out;
  }
  function hasPics(x){ return !!(x.pics && Object.keys(x.pics).some(function(k){ return x.pics[k]; })); }

  /* ---------- server ---------- */
  function ready(){ try { return typeof S !== 'undefined' && !!S.token && !!S.d; } catch(e){ return false; } }
  function userKey(){ try { return String((S.me && (S.me.username || S.me.id || S.me.name)) || '') + '|' + String(S.as || ''); } catch(e){ return ''; } }
  function onView(){ try { return S.view === 'catalog'; } catch(e){ return false; } }
  function reset(){ D.items = []; D.fields = DEF(); D.thumbs = {}; D.full = {}; D.loaded = false; D.msg = ''; D.f = 'all'; D.q = ''; }
  function load(){
    if (D.loading || !ready()) return Promise.resolve();
    D.loading = true; D.err = ''; var uk = userKey();
    return api('catGet', {}).then(function(r){
      var o = {}; try { o = JSON.parse(r.data || '{}') || {}; } catch(e){ o = {}; }
      D.items = Array.isArray(o.items) ? o.items : [];
      D.fields = Array.isArray(o.fields) && o.fields.length ? o.fields.filter(function(x){ return x && x.id && x.name; }).map(function(f){ return { id:f.id, name:f.name, t:f.t === 'pic' ? 'pic' : 'num' }; }) : DEF();
      if (!(o.v >= 2) && !D.fields.some(isPic) && o.photo !== false) D.fields.unshift({ id:'photo', name:'Product Photo', t:'pic' });   // saved by the first version: add the default photo option once
      D.items.forEach(function(x){ if (x.pic && !x.pics){ x.pics = { photo:1 }; } delete x.pic; });   // older entries: one photo -> the default photo option
      D.items = mergeOld(D.items);
      D.loaded = true; D.user = uk;
    }).catch(function(e){ D.err = (e && e.message) || 'Load nahi ho paya'; }).then(function(){ D.loading = false; draw(); }).then(loadThumbs);
  }
  function loadThumbs(){
    if (!D.loaded || !D.items.some(hasPics)) return Promise.resolve();
    return api('catPicThumbs', {}).then(function(r){ D.thumbs = r.thumbs || {}; draw(); }).catch(function(){});
  }
  function openPic(key){
    if (D.full[key]) return picShow(D.full[key]);
    api('catPicGet', { id:key }).then(function(r){ if (r.pic){ D.full[key] = r.pic; picShow(r.pic); } else say('Photo nahi mili.', true); }).catch(function(e){ try { handleErr(e); } catch(z){} });
  }
  function save(){
    var j = JSON.stringify({ v:3, items:D.items, fields:D.fields });
    if (j.length > 220000) return Promise.reject(new Error('Catalog bahut bada ho gaya (limit ~1500 entries). Purani entries delete karo.'));
    return api('catSave', { data:j });
  }
  function clearPhotos(keys){ keys.forEach(function(k){ delete D.thumbs[k]; delete D.full[k]; api('catPicSave', { id:k, picClear:true }).catch(function(){}); }); }
  function find(id){ for (var i = 0; i < D.items.length; i++) if (D.items[i].id === id) return D.items[i]; return null; }

  /* ---------- styles ---------- */
  var css = document.createElement('style');
  css.textContent = [
    '#catRoot .ct-head{display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap}',
    '#catRoot .ct-head h3{margin:0}',
    '.ct-btns{display:flex;gap:8px;align-items:center;flex-wrap:wrap}',
    '.ct-plus{width:48px;height:48px;border-radius:50%;border:0;background:var(--brand);color:var(--on-brand);font-size:30px;line-height:1;cursor:pointer;box-shadow:var(--shadow);flex:none}',
    '.ct-gear{width:42px;height:42px;border-radius:50%;border:1px solid var(--line);background:var(--card);color:var(--ink);font-size:19px;cursor:pointer;flex:none}',
    '.ct-msg{margin-top:12px;padding:10px 12px;border-radius:10px;background:var(--good-soft);color:var(--good);font-weight:700}',
    '.ct-tiles{display:grid;grid-template-columns:repeat(3,1fr);gap:10px;margin-top:14px}',
    '.ct-tile{background:var(--soft2);border-radius:12px;padding:10px 12px}',
    '.ct-tile small{display:block;color:var(--muted);font-weight:700;font-size:calc(11.5px*var(--fs));text-transform:uppercase;letter-spacing:.3px}',
    '.ct-tile b{font-size:calc(22px*var(--fs));line-height:1.2}',
    '.ct-chipbar{display:flex;gap:6px;overflow-x:auto;margin-top:12px;padding-bottom:2px;-webkit-overflow-scrolling:touch}',
    '.ct-chip{flex:none;border:1px solid var(--line);background:var(--card);color:var(--ink);border-radius:999px;padding:7px 14px;font-weight:700;cursor:pointer;font-size:calc(13px*var(--fs));white-space:nowrap}',
    '.ct-chip.on{background:var(--brand);color:var(--on-brand);border-color:var(--brand)}',
    '.ct-search{margin-top:12px}',
    '.ct-row{padding:12px 0;border-top:1px solid var(--line)}',
    '.ct-top{display:flex;align-items:center;gap:10px;justify-content:space-between}',
    '.ct-pn{font-weight:600;font-size:calc(13.5px*var(--fs));color:var(--muted);margin-top:2px}',
    '.ct-ins{font-weight:800;font-size:calc(16px*var(--fs));word-break:break-word}',
    '.ct-badge{display:inline-block;border-radius:999px;padding:3px 10px;font-weight:800;font-size:calc(11.5px*var(--fs));margin-left:8px;vertical-align:middle}',
    '.ct-badge.w{background:var(--good-soft);color:var(--good)}.ct-badge.o{background:var(--warn-soft);color:var(--warn,#d97706)}',
    '.ct-qty{display:grid;grid-template-columns:repeat(auto-fill,minmax(88px,1fr));gap:8px;margin-top:10px}',
    '.ct-q{background:var(--soft2);border-radius:10px;padding:7px 10px;text-align:center}',
    '.ct-q small{display:block;color:var(--muted);font-weight:700;font-size:calc(11.5px*var(--fs))}',
    '.ct-q b{font-size:calc(17px*var(--fs))}',
    '.ct-pics{display:flex;gap:10px;flex-wrap:wrap;margin-top:10px}',
    '.ct-pic{text-align:center;font-size:calc(11.5px*var(--fs));color:var(--muted);font-weight:700}',
    '.ct-th{width:64px;height:64px;object-fit:cover;border-radius:10px;border:1px solid var(--line);cursor:pointer;background:#fff;display:block;margin:0 auto 3px}',
    '.ct-th.none{display:flex;align-items:center;justify-content:center;background:var(--soft2);color:var(--muted);font-size:22px;cursor:default}',
    '.ct-set{margin-top:10px}',
    '.ct-sh{font-weight:800;font-size:calc(12.5px*var(--fs));color:var(--muted)}',
    '.ct-set.with .ct-sh{color:var(--good)}.ct-set.without .ct-sh{color:var(--warn,#d97706)}',
    '.ct-set .ct-qty{margin-top:6px}',
    '.ct-note{margin-top:6px;color:var(--muted);font-size:calc(13px*var(--fs))}',
    '.ct-t{display:flex;gap:6px;flex:none}',
    '.ct-ib{border:1px solid var(--line);background:var(--card);color:var(--ink);border-radius:9px;width:34px;height:34px;cursor:pointer;font-size:15px}',
    '.ct-fld{display:flex;align-items:center;gap:8px;margin-bottom:8px}',
    '.ct-fld input{flex:1;min-width:0}',
    '.ct-ty{flex:none;font-size:18px;width:26px;text-align:center}',
    '.ct-sec{margin:14px 0 6px;font-weight:800}',
    '.ct-ph{display:flex;align-items:center;gap:12px}',
    '.ct-ph .ct-th{margin:0;cursor:default}',
    '.ct-phb{display:flex;gap:8px;flex-wrap:wrap}'
  ].join('\n');
  document.head.appendChild(css);

  /* ---------- filtered list ---------- */
  function list(){
    var q = D.q.trim().toLowerCase();
    return D.items.filter(function(x){
      return (D.f === 'all' || (D.f === 'with' ? hasQ(x.qw) : hasQ(x.qn))) && (!q || String(x.ins).toLowerCase().indexOf(q) >= 0 || String(x.pn || '').toLowerCase().indexOf(q) >= 0 || String(x.note || '').toLowerCase().indexOf(q) >= 0);
    }).sort(function(a, b){
      var A = String(a.ins).toLowerCase(), B = String(b.ins).toLowerCase(); if (A === B) return 0;
      var na = parseFloat(A), nb = parseFloat(B); if (isFinite(na) && isFinite(nb) && na !== nb) return na - nb; return A < B ? -1 : 1;
    });
  }
  function fLabel(){ return D.f === 'all' ? 'All entries' : SC[D.f]; }

  /* ---------- the tab ---------- */
  function qblock(x, set){
    var o = (set === 'with' ? x.qw : x.qn) || {};
    return '<div class="ct-set ' + set + '"><div class="ct-sh">' + (set === 'with' ? '🎁 With Scheme' : 'Without Scheme') + '</div><div class="ct-qty">' +
      D.fields.filter(function(f){ return !isPic(f); }).map(function(f){ return '<div class="ct-q"><small>' + esc(f.name) + '</small><b>' + fmt(o[f.id] === undefined ? '' : o[f.id]) + '</b></div>'; }).join('') + '</div></div>';
  }
  function row(x){
    var hasNum = D.fields.some(function(f){ return !isPic(f); });
    var pics = picFields().filter(function(f){ return x.pics && x.pics[f.id]; }).map(function(f){
      var k = pk(x, f), t = D.thumbs[k];
      return '<div class="ct-pic">' + (t ? '<img class="ct-th" data-p="' + esc(k) + '" src="' + esc(t) + '" alt="">' : '<div class="ct-th none">📷</div>') + esc(f.name) + '</div>';
    }).join('');
    var sets = !hasNum ? '' : (D.f === 'with' ? qblock(x, 'with') : D.f === 'without' ? qblock(x, 'without') : qblock(x, 'with') + qblock(x, 'without'));
    return '<div class="ct-row"><div class="ct-top"><div class="ct-ins">' + esc(x.ins) + (x.pn ? '<div class="ct-pn">' + esc(x.pn) + '</div>' : '') + '</div>' +
      '<div class="ct-t"><button type="button" class="ct-ib" data-e="' + esc(x.id) + '" aria-label="Edit" title="Edit">✏️</button><button type="button" class="ct-ib" data-x="' + esc(x.id) + '" aria-label="Delete" title="Delete">🗑️</button></div></div>' +
      (pics ? '<div class="ct-pics">' + pics + '</div>' : '') + sets + (x.note ? '<div class="ct-note">📝 ' + esc(x.note) + '</div>' : '') + '</div>';
  }
  function draw(){
    var root = $('#catRoot'); if (!root) return;
    var L = list(), nw = D.items.filter(function(x){ return hasQ(x.qw); }).length, no = D.items.filter(function(x){ return hasQ(x.qn); }).length;
    var keepQ = $('#catQ', root), hadFocus = keepQ && document.activeElement === keepQ, pos = hadFocus ? keepQ.selectionStart : 0;
    var head = '<div class="card" style="margin-bottom:16px"><div class="ct-head"><div><h3>📒 Catalog</h3><div class="muted" style="font-size:calc(13px*var(--fs))">INS number, photo, Pic / Inner / Box / Carton — with & without scheme</div></div>' +
      '<div class="ct-btns"><button type="button" class="btn soft sm" id="catNm">⬆ Names upload</button><button type="button" class="btn soft sm" id="catXl">⬇ Excel</button><button type="button" class="btn soft sm" id="catPdf">⬇ PDF</button>' +
      '<button type="button" class="ct-gear" id="catSet" aria-label="Settings" title="Options add / edit / delete">⚙️</button><button type="button" class="ct-plus" id="catAdd" aria-label="Add entry">+</button></div></div>' +
      (D.msg ? '<div class="ct-msg">' + esc(D.msg) + '</div>' : '') +
      '<div class="ct-tiles"><div class="ct-tile"><small>Total</small><b>' + D.items.length + '</b></div><div class="ct-tile"><small>With scheme</small><b>' + nw + '</b></div><div class="ct-tile"><small>Without scheme</small><b>' + no + '</b></div></div>' +
      '<div class="ct-chipbar">' + [['all', 'Sab'], ['with', '🎁 With Scheme'], ['without', 'Without Scheme']].map(function(c){ return '<button type="button" class="ct-chip' + (D.f === c[0] ? ' on' : '') + '" data-f="' + c[0] + '">' + c[1] + '</button>'; }).join('') + '</div>' +
      '<input class="input ct-search" id="catQ" type="search" placeholder="INS number, product name ya note search karo…" value="' + esc(D.q) + '" autocomplete="off"></div>';
    if (!D.loaded){ root.innerHTML = head + '<div class="card muted" style="text-align:center">' + (D.err ? '⚠️ ' + esc(D.err) + ' <button class="btn sm soft" id="catRetry">Retry</button>' : 'Loading…') + '</div>'; return; }
    root.innerHTML = head + '<div class="card" style="margin-bottom:16px"><h3 style="margin-bottom:2px">' + esc(fLabel()) + ' (' + L.length + ')</h3>' +
      (L.length ? L.map(row).join('') : '<div class="muted" style="padding:12px 0">' + (D.items.length ? 'Is filter / search me koi entry nahi.' : 'Abhi koi entry nahi. + dabake pehli entry karo.') + '</div>') + '</div>';
    if (hadFocus){ var nq = $('#catQ', root); if (nq){ nq.focus(); try { nq.setSelectionRange(pos, pos); } catch(e){} } }
  }
  function bind(){
    var root = $('#catRoot'); if (!root || root.__b) return; root.__b = 1;
    root.addEventListener('click', function(e){
      var t = e.target, b;
      if (t.closest('#catAdd')) return form('');
      if (t.closest('#catSet')) return settings();
      if (t.closest('#catNm')) return namesUpload();
      if (t.closest('#catXl')) return exportXl();
      if (t.closest('#catPdf')) return exportPdf();
      if (t.closest('#catRetry')){ D.err = ''; return load(); }
      if ((b = t.closest('[data-f]'))){ D.f = b.dataset.f; return draw(); }
      if ((b = t.closest('[data-p]'))) return openPic(b.dataset.p);
      if ((b = t.closest('[data-e]'))) return form(b.dataset.e);
      if ((b = t.closest('[data-x]'))) return del(b.dataset.x);
    });
    root.addEventListener('input', function(e){ if (e.target && e.target.id === 'catQ'){ D.q = e.target.value; draw(); } });
  }

  /* ---------- add / edit entry ---------- */
  function form(id){
    var x = id ? find(id) : null; if (id && !x) return;
    if (!x && D.items.length >= 1500) return say('Bahut zyada entries ho gayi (max 1500).', true);
    D.msg = '';
    var PH = {};            // PH[fieldId] = undefined (no change) | 'clear' | { full, thumb }
    var photos = picFields().map(function(f){
      return '<div class="field"><label>📷 ' + esc(f.name) + '</label><div class="ct-ph"><img class="ct-th" data-pv="' + esc(f.id) + '" style="display:none" alt=""><div class="ct-phb"><button type="button" class="btn soft sm" data-pick="' + esc(f.id) + '">📷 Photo lo / chuno</button><button type="button" class="btn ghost sm" data-rm="' + esc(f.id) + '" style="display:none">Hatao</button></div></div></div>';
    }).join('') + (picFields().length ? '<input type="file" id="catFile" accept="image/*" style="display:none">' : '');
    var numF = D.fields.filter(function(f){ return !isPic(f); });
    function grid(set){
      var o = x ? (set === 'with' ? x.qw : x.qn) || {} : {}, at = set === 'with' ? 'qw' : 'qn';
      return numF.map(function(f){ return '<div class="field"><label>' + esc(f.name) + '</label><input class="input" type="number" inputmode="decimal" min="0" step="any" data-' + at + '="' + esc(f.id) + '" placeholder="0" value="' + esc(o[f.id] !== undefined ? o[f.id] : '') + '"></div>'; }).join('');
    }
    var inputs = numF.length ? '<div class="ct-sec" style="color:var(--good)">🎁 With Scheme</div><div class="row2">' + grid('with') + '</div><div class="ct-sec" style="color:var(--warn,#d97706)">Without Scheme</div><div class="row2">' + grid('without') + '</div>' : '';
    var w = openModal('<h3>' + (x ? '✏️ Entry edit karo' : '➕ Nayi catalog entry') + '</h3>' +
      '<form id="catF" autocomplete="off">' +
        '<div class="field"><label>INS number</label><input class="input" name="ins" maxlength="60" placeholder="e.g. 1024" value="' + esc(x ? x.ins : '') + '"></div>' +
        '<div class="field"><label>Product name (optional)</label><input class="input" name="pn" maxlength="120" placeholder="e.g. Blue Cotton Shirt" value="' + esc(x ? x.pn || '' : '') + '"></div>' +
        photos + inputs +
        '<div class="field"><label>Note (optional)</label><input class="input" name="note" maxlength="200" placeholder="e.g. 10 pe 1 free" value="' + esc(x ? x.note || '' : '') + '"></div>' +
        '<div class="foot"><button type="button" class="btn ghost" data-no>Cancel</button><button type="submit" class="btn">Save</button></div>' +
      '</form>');
    var f = $('#catF', w), E = f.elements, cur = '';
    $('[data-no]', w).onclick = function(){ w.remove(); };
    function pvSync(fid){
      var im = $('[data-pv="' + fid + '"]', w), rm = $('[data-rm="' + fid + '"]', w), pk2 = $('[data-pick="' + fid + '"]', w), p = PH[fid], fl = D.fields.filter(function(q){ return q.id === fid; })[0];
      var old = !!(x && x.pics && x.pics[fid]), src = p && p !== 'clear' ? p.thumb : (p === 'clear' ? '' : (old && fl ? (D.thumbs[pk(x, fl)] || '') : '')), has = (p && p !== 'clear') || (old && p !== 'clear');
      im.style.display = src ? '' : 'none'; if (src) im.src = src; rm.style.display = has ? '' : 'none'; pk2.textContent = has ? '📷 Photo badlo' : '📷 Photo lo / chuno';
    }
    picFields().forEach(function(fl){ pvSync(fl.id); });
    f.addEventListener('click', function(e){
      var b = e.target.closest('[data-pick]'), r = e.target.closest('[data-rm]');
      if (b){ cur = b.dataset.pick; $('#catFile', w).click(); }
      else if (r){ PH[r.dataset.rm] = 'clear'; pvSync(r.dataset.rm); }
    });
    if ($('#catFile', w)) $('#catFile', w).onchange = function(){
      var file = this.files && this.files[0], fid = cur; this.value = ''; if (!file || !fid) return;
      say('Photo taiyar ho rahi hai…');
      picMake(file).then(function(r){ PH[fid] = r; pvSync(fid); }).catch(function(er){ say((er && er.message) || 'Yeh photo use nahi ho sakti', true); });
    };
    f.onsubmit = function(e){
      e.preventDefault();
      var ins = E['ins'].value.trim();
      if (!ins) return say('INS number daalo.', true);
      var dup = D.items.filter(function(q){ return (!x || q.id !== x.id) && String(q.ins).toLowerCase() === ins.toLowerCase(); })[0];
      if (dup) return say('Yeh INS number pehle se hai — usse edit karo.', true);
      var qw = {}, qn = {};
      f.querySelectorAll('[data-qw]').forEach(function(i){ if (i.value.trim() !== '') qw[i.dataset.qw] = num(i.value); });
      f.querySelectorAll('[data-qn]').forEach(function(i){ if (i.value.trim() !== '') qn[i.dataset.qn] = num(i.value); });
      var it = x || { id:uid('c'), c:Date.now() }, oldPics = x ? JSON.stringify(x.pics || {}) : '{}';
      it.ins = ins; delete it.scheme; delete it.q; it.qw = qw; it.qn = qn; it.note = E['note'].value.trim(); it.pn = E['pn'].value.trim(); it.u = Date.now();
      it.pics = it.pics || {};
      Object.keys(PH).forEach(function(fid){ if (PH[fid] === 'clear') delete it.pics[fid]; else if (PH[fid]) it.pics[fid] = 1; });
      if (!x) D.items.push(it);
      var btn = $('button[type=submit]', f); btn.disabled = true;
      save().then(function(){
        var jobs = Object.keys(PH).filter(function(fid){ return PH[fid]; }).map(function(fid){
          var fl = D.fields.filter(function(z){ return z.id === fid; })[0]; if (!fl) return Promise.resolve();
          var key = pk(it, fl), p = PH[fid];
          var call = p === 'clear' ? api('catPicSave', { id:key, picClear:true }) : api('catPicSave', { id:key, picFull:p.full, picThumb:p.thumb });
          return call.then(function(){ delete D.full[key]; if (p === 'clear') delete D.thumbs[key]; else D.thumbs[key] = p.thumb; });
        });
        return Promise.all(jobs).catch(function(er){ say('Entry save ho gayi, par photo save nahi hui. Edit karke dobara try karo.', true); try { handleErr(er); } catch(z){} });
      }).then(function(){ w.remove(); D.msg = '📒 ' + ins + ' — With & Without scheme save ho gaya'; say('Save ho gaya ✓'); draw(); })
        .catch(function(er){ btn.disabled = false; if (!x) D.items = D.items.filter(function(z){ return z !== it; }); else it.pics = JSON.parse(oldPics); try { handleErr(er); } catch(z){} load(); });
    };
    setTimeout(function(){ try { E['ins'].focus(); } catch(e){} }, 60);
  }
  function del(id){
    var x = find(id); if (!x) return;
    confirmBox('Entry delete karo?', 'INS ' + x.ins + ' (With & Without dono) hata diya jayega.', 'Delete', true).then(function(ok){
      if (!ok) return;
      var keys = picFields().filter(function(f){ return x.pics && x.pics[f.id]; }).map(function(f){ return pk(x, f); });
      D.items = D.items.filter(function(q){ return q.id !== id; }); D.msg = ''; draw();
      save().then(function(){ say('Entry delete ho gayi'); clearPhotos(keys); }).catch(function(e){ try { handleErr(e); } catch(z){} load(); });
    });
  }

  /* ---------- Names upload: INS number + product name (Excel / CSV file ya paste) ---------- */
  function cellText(c){
    if (c == null) return '';
    if (typeof c === 'object'){
      if (c.richText) return c.richText.map(function(r){ return r.text; }).join('');
      if (c.text != null) return String(c.text);
      if (c.result != null) return String(c.result);
      if (c instanceof Date) return '';
    }
    return String(c);
  }
  function cleanIns(v){ v = String(v == null ? '' : v).trim(); return /^\d+\.0+$/.test(v) ? v.replace(/\.0+$/, '') : v; }
  function csvRows(text){                                  // simple CSV / TSV / "ins - name" lines -> array of [a, b]
    var rows = [];
    String(text || '').replace(/\r\n?/g, '\n').split('\n').forEach(function(line){
      if (!line.trim()) return;
      var cols = [], cur = '', q = false, sep = line.indexOf('\t') >= 0 ? '\t' : ',';
      for (var i = 0; i < line.length; i++){
        var ch = line[i];
        if (q){ if (ch === '"'){ if (line[i + 1] === '"'){ cur += '"'; i++; } else q = false; } else cur += ch; }
        else if (ch === '"') q = true;
        else if (ch === sep){ cols.push(cur); cur = ''; }
        else cur += ch;
      }
      cols.push(cur);
      if (cols.length < 2 && sep === ','){ var m = /^\s*(\S+)\s*[-:=]\s*(.+)$/.exec(line) || /^\s*(\S+)\s+(.+)$/.exec(line); if (m) cols = [m[1], m[2]]; }
      rows.push(cols.map(function(c){ return c.trim(); }));
    });
    return rows;
  }
  function pairsFrom(rows){                                // rows -> [{ ins, pn }]; a header row (INS / Name) is detected, else column 1 = INS, column 2 = name
    var ci = 0, cn = 1, start = 0;
    if (rows.length){
      var h = rows[0].map(function(c){ return String(c).toLowerCase(); }), a = -1, b = -1;
      h.forEach(function(c, k){
        if (a < 0 && /\bins\b|item\s*(no|code)|code|sku/.test(c)) a = k;
        if (b < 0 && /name|product|description|naam/.test(c) && !/\bins\b/.test(c)) b = k;
      });
      if (a >= 0 && b >= 0 && a !== b){ ci = a; cn = b; start = 1; }
      else if ((a >= 0 || b >= 0) && isNaN(parseFloat(rows[0][0]))) start = 1;
    }
    var out = [];
    for (var i = start; i < rows.length; i++){
      var ins = cleanIns(rows[i][ci]), pn = String(rows[i][cn] == null ? '' : rows[i][cn]).trim();
      if (ins && pn) out.push({ ins:ins, pn:pn.slice(0, 120) });
    }
    return out;
  }
  function readSheet(file){
    if (/\.(xlsx|xlsm)$/i.test(file.name)){
      return needExcel().then(function(){ return file.arrayBuffer(); }).then(function(buf){
        var wb = new window.ExcelJS.Workbook(); return wb.xlsx.load(buf);
      }).then(function(wb){
        var ws = wb.worksheets[0], rows = [];
        if (!ws) return rows;
        ws.eachRow({ includeEmpty:false }, function(r){ var a = []; for (var c = 1; c <= Math.max(2, r.cellCount); c++) a.push(cellText(r.getCell(c).value).trim()); rows.push(a); });
        return rows;
      });
    }
    if (/\.pdf$/i.test(file.name) || file.type === 'application/pdf') return readPdf(file);
    if (/\.xls$/i.test(file.name)) return Promise.reject(new Error('Purani .xls file nahi chalegi. Excel me "Save as .xlsx" ya CSV karke upload karo.'));
    return new Promise(function(res, rej){ var fr = new FileReader(); fr.onload = function(){ res(csvRows(fr.result)); }; fr.onerror = function(){ rej(new Error('File padh nahi paye.')); }; fr.readAsText(file); });
  }
  var PDFJS = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/', pdfWorker = null;
  function readPdf(file){                                   // text PDF -> rows of columns (a gap between words = next column)
    return loadScript(PDFJS + 'pdf.min.js').then(function(){
      var L = window.pdfjsLib; if (!L) throw new Error('PDF library load nahi hui (internet check karo).');
      var wp = pdfWorker ? Promise.resolve() : fetch(PDFJS + 'pdf.worker.min.js').then(function(r){ return r.text(); }).then(function(t){ pdfWorker = URL.createObjectURL(new Blob([t], { type:'text/javascript' })); }).catch(function(){ pdfWorker = PDFJS + 'pdf.worker.min.js'; });
      return wp.then(function(){ L.GlobalWorkerOptions.workerSrc = pdfWorker; return file.arrayBuffer(); }).then(function(buf){ return L.getDocument({ data:buf }).promise; });
    }).then(function(doc){
      var rows = [], chain = Promise.resolve();
      for (var n = 1; n <= doc.numPages; n++) (function(n){
        chain = chain.then(function(){ return doc.getPage(n); }).then(function(pg){ return pg.getTextContent(); }).then(function(tc){
          var its = tc.items.filter(function(t){ return String(t.str).trim() !== ''; }).map(function(t){ return { s:String(t.str).trim(), x:t.transform[4], y:t.transform[5], w:t.width || 0 }; });
          its.sort(function(a, b){ return Math.abs(a.y - b.y) > 3 ? b.y - a.y : a.x - b.x; });
          var lines = [], cur = null;
          its.forEach(function(t){ if (!cur || Math.abs(cur.y - t.y) > 3){ cur = { y:t.y, a:[] }; lines.push(cur); } cur.a.push(t); });
          lines.forEach(function(l){
            l.a.sort(function(a, b){ return a.x - b.x; });
            var cols = [], c = '', end = null;
            l.a.forEach(function(t){ if (end !== null && t.x - end > 12){ cols.push(c.trim()); c = ''; } c += (c ? ' ' : '') + t.s; end = t.x + t.w; });
            cols.push(c.trim());
            if (cols.length < 2){ var m = /^(\S+)\s*[-:=]?\s+(.+)$/.exec(cols[0]); if (m) cols = [m[1], m[2]]; }
            rows.push(cols);
          });
        });
      })(n);
      return chain.then(function(){ return rows; });
    });
  }
  function namesUpload(){
    var pairs = [];
    var w = openModal('<h3>⬆ Product names upload</h3><p class="sub">INS number ke saath product ka naam upload karo. <b>Excel (.xlsx), CSV ya PDF</b> file: pehla column = INS number, doosra column = product name (header row ho to bhi chalega). Ya neeche paste karo, ek line me ek: <i>1024, Blue Shirt</i></p>' +
      '<div class="field"><button type="button" class="btn soft sm" id="cnPick">📁 File chuno</button><input type="file" id="cnFile" accept="*/*" style="display:none"></div>' +
      '<div class="field"><label>Ya yahan paste karo</label><textarea class="input" id="cnTxt" rows="5" placeholder="1024, Blue Cotton Shirt&#10;1025, Red Kurti"></textarea></div>' +
      '<label style="display:flex;gap:8px;align-items:center;margin:6px 0"><input type="checkbox" id="cnNew"> Jo INS number catalog me nahi hain unki nayi entry bhi banao</label>' +
      '<div class="muted" id="cnInfo" style="margin:6px 0"></div>' +
      '<div class="foot"><button type="button" class="btn ghost" data-no>Cancel</button><button type="button" class="btn" id="cnGo" disabled>Apply</button></div>');
    var info = $('#cnInfo', w), go = $('#cnGo', w), ta = $('#cnTxt', w), chk = $('#cnNew', w);
    function stat(){
      var by = {}; D.items.forEach(function(x){ by[String(x.ins).trim().toLowerCase()] = x; });
      var seen = {}, m = 0, nw = 0; pairs.forEach(function(p){ var k = p.ins.toLowerCase(); if (seen[k]) return; seen[k] = 1; if (by[k]) m++; else nw++; });
      info.innerHTML = pairs.length ? '✅ ' + pairs.length + ' naam mile — <b>' + m + '</b> catalog entry se match, <b>' + nw + '</b> naye INS number' + (nw && !chk.checked ? ' (tick karoge tabhi jodenge)' : '') : '';
      go.disabled = !(m || (nw && chk.checked));
    }
    $('#cnPick', w).onclick = function(){ $('#cnFile', w).click(); };
    $('#cnFile', w).onchange = function(){
      var f = this.files && this.files[0]; this.value = ''; if (!f) return;
      info.textContent = 'File padh rahe hain…';
      readSheet(f).then(function(rows){ pairs = pairsFrom(rows); if (!pairs.length) { go.disabled = true; info.textContent = '⚠ File me INS number + naam wali koi row nahi mili. (Scanned / photo wali PDF nahi padhi jaati, sirf text wali PDF.)'; } else stat(); })
        .catch(function(e){ pairs = []; go.disabled = true; info.textContent = '⚠ ' + ((e && e.message) || 'File nahi padh payi'); });
    };
    ta.oninput = function(){ pairs = pairsFrom(csvRows(ta.value)); stat(); };
    chk.onchange = stat;
    $('[data-no]', w).onclick = function(){ w.remove(); };
    go.onclick = function(){
      var by = {}, upd = 0, add = 0, oldI = JSON.stringify(D.items); D.items.forEach(function(x){ by[String(x.ins).trim().toLowerCase()] = x; });
      pairs.forEach(function(p){
        var k = p.ins.toLowerCase(), x = by[k];
        if (x){ if (x.pn !== p.pn){ x.pn = p.pn; x.u = Date.now(); upd++; } }
        else if (chk.checked && D.items.length < 1500){ x = { id:uid('c'), c:Date.now(), u:Date.now(), ins:p.ins, pn:p.pn, qw:{}, qn:{}, pics:{}, note:'' }; D.items.push(x); by[k] = x; add++; }
      });
      go.disabled = true;
      save().then(function(){ w.remove(); D.msg = '⬆ Names upload: ' + upd + ' naam update, ' + add + ' nayi entry'; say('Names save ho gaye ✓'); draw(); })
        .catch(function(er){ go.disabled = false; D.items = JSON.parse(oldI); try { handleErr(er); } catch(z){} });
    };
  }

  /* ---------- settings: add / rename / delete / reorder options (Number ya Photo) ---------- */
  function settings(){
    var W = D.fields.map(function(f){ return { id:f.id, name:f.name, t:f.t }; });
    var w = openModal('<h3>⚙️ Catalog options</h3><p class="sub">Yahan se option add, rename ya delete karo. <b>🔢 Number</b> option = entry me quantity ka box (Pic, Inner, Box, Carton…). <b>📷 Photo</b> option = entry me photo lagane ka button.</p>' +
      '<div id="catFl"></div>' +
      '<div class="ct-sec">➕ Naya option</div>' +
      '<div class="ct-fld"><input class="input" id="catNew" maxlength="30" placeholder="e.g. Dozen, Set / Box Photo"></div>' +
      '<div class="ct-fld"><select class="select" id="catNewT" style="flex:1"><option value="num">🔢 Number (quantity box)</option><option value="pic">📷 Photo (picture lagane ka option)</option></select><button type="button" class="btn sm" id="catNewB">Add</button></div>' +
      '<div class="foot"><button type="button" class="btn ghost" data-no>Cancel</button><button type="button" class="btn" id="catSv">Save</button></div>');
    var box = $('#catFl', w);
    function rd(){
      box.innerHTML = W.length ? W.map(function(f, i){
        return '<div class="ct-fld" data-i="' + i + '"><span class="ct-ty" title="' + (f.t === 'pic' ? 'Photo' : 'Number') + '">' + (f.t === 'pic' ? '📷' : '🔢') + '</span><input class="input" data-n maxlength="30" value="' + esc(f.name) + '">' +
          '<button type="button" class="ct-ib" data-up aria-label="Up"' + (i === 0 ? ' disabled' : '') + '>▲</button><button type="button" class="ct-ib" data-dn aria-label="Down"' + (i === W.length - 1 ? ' disabled' : '') + '>▼</button>' +
          '<button type="button" class="ct-ib" data-rm aria-label="Delete">🗑️</button></div>';
      }).join('') : '<div class="muted">Koi option nahi. Neeche se add karo.</div>';
    }
    function pull(){ box.querySelectorAll('[data-i]').forEach(function(r){ W[+r.dataset.i].name = $('[data-n]', r).value; }); }
    rd();
    box.addEventListener('click', function(e){
      var r = e.target.closest('[data-i]'); if (!r) return; var i = +r.dataset.i; pull();
      if (e.target.closest('[data-up]') && i > 0){ var t = W[i]; W[i] = W[i - 1]; W[i - 1] = t; rd(); }
      else if (e.target.closest('[data-dn]') && i < W.length - 1){ var t2 = W[i]; W[i] = W[i + 1]; W[i + 1] = t2; rd(); }
      else if (e.target.closest('[data-rm]')){
        var fl = W[i], used = D.items.filter(function(x){ return fl.t === 'pic' ? (x.pics && x.pics[fl.id]) : ((x.qw && x.qw[fl.id] !== undefined) || (x.qn && x.qn[fl.id] !== undefined)); }).length;
        confirmBox('Option delete karo?', '“' + fl.name + '” hata diya jayega' + (used ? ' aur ' + used + ' entry me iski ' + (fl.t === 'pic' ? 'photo' : 'quantity') + ' bhi delete ho jayegi.' : '.'), 'Delete', true).then(function(ok){ if (ok){ pull(); W.splice(i, 1); rd(); } });
      }
    });
    function addNew(){
      var inp = $('#catNew', w), n = inp.value.trim(); if (!n) return say('Option ka naam likho.', true);
      pull(); if (W.some(function(f){ return f.name.trim().toLowerCase() === n.toLowerCase(); })) return say('Yeh option pehle se hai.', true);
      if (W.length >= 25) return say('Max 25 options.', true);
      W.push({ id:uid('f'), name:n, t:$('#catNewT', w).value === 'pic' ? 'pic' : 'num' }); inp.value = ''; rd();
    }
    $('#catNewB', w).onclick = addNew;
    $('#catNew', w).onkeydown = function(e){ if (e.key === 'Enter'){ e.preventDefault(); addNew(); } };
    $('[data-no]', w).onclick = function(){ w.remove(); };
    $('#catSv', w).onclick = function(){
      pull(); var names = {};
      for (var i = 0; i < W.length; i++){
        var n = W[i].name.trim(); if (!n) return say('Option ka naam khali nahi ho sakta.', true);
        if (names[n.toLowerCase()]) return say('“' + n + '” do baar hai.', true);
        names[n.toLowerCase()] = 1; W[i].name = n;
      }
      var keep = {}; W.forEach(function(f){ keep[f.id] = 1; });
      var oldF = D.fields, oldI = JSON.stringify(D.items), gone = [];
      D.fields.forEach(function(f){ if (!keep[f.id] && isPic(f)) D.items.forEach(function(x){ if (x.pics && x.pics[f.id]) gone.push(pk(x, f)); }); });
      D.fields = W;
      D.items.forEach(function(x){
        ['qw', 'qn'].forEach(function(t){ if (x[t]) Object.keys(x[t]).forEach(function(k){ if (!keep[k]) delete x[t][k]; }); });
        if (x.pics) Object.keys(x.pics).forEach(function(k){ if (!keep[k]) delete x.pics[k]; });
      });
      var btn = $('#catSv', w); btn.disabled = true;
      save().then(function(){ clearPhotos(gone); w.remove(); D.msg = '⚙️ Options save ho gaye'; say('Options save ho gaye ✓'); draw(); })
        .catch(function(er){ btn.disabled = false; D.fields = oldF; D.items = JSON.parse(oldI); try { handleErr(er); } catch(z){} });
    };
  }

  /* ---------- export (current filter) ---------- */
  function fileStamp(){ return new Date().toISOString().slice(0, 10); }
  function colLetter(n){ var t = ''; while (n > 0){ var m = (n - 1) % 26; t = String.fromCharCode(65 + m) + t; n = Math.floor((n - 1) / 26); } return t; }
  function needThumbs(L){ return L.some(function(x){ return hasPics(x) && picFields().some(function(f){ return x.pics[f.id] && !D.thumbs[pk(x, f)]; }); }) ? loadThumbs() : Promise.resolve(); }
  function thumbOf(x, f){ return x.pics && x.pics[f.id] ? D.thumbs[pk(x, f)] || '' : ''; }
  function exCols(){                                      // columns of the export: photos, then With Scheme set, then Without Scheme set (only the chosen one when a filter is on)
    var cols = [], sets = D.f === 'with' ? ['w'] : D.f === 'without' ? ['n'] : ['w', 'n'];
    picFields().forEach(function(f){ cols.push({ pic:true, f:f, name:f.name }); });
    sets.forEach(function(st){ D.fields.filter(function(f){ return !isPic(f); }).forEach(function(f){ cols.push({ f:f, st:st, name:f.name + (sets.length > 1 ? (st === 'w' ? ' (With)' : ' (Without)') : '') }); }); });
    return cols;
  }
  function cellVal(x, c){ var o = c.st === 'w' ? x.qw : x.qn, v = o && o[c.f.id]; return v === undefined ? '' : v; }
  function exportPdf(){
    var L = list(); if (!L.length) return say('Export karne ke liye koi entry nahi.', true);
    say('PDF ban raha hai…');
    needThumbs(L).then(needPdf).then(function(){
      var C = exCols(), land = C.length > 5, anyPic = picFields().length > 0 && L.some(hasPics);
      var P = { doc:new window.jspdf.jsPDF({ orientation:land ? 'l' : 'p', unit:'mm', format:'a4' }) };
      var nw = L.filter(function(x){ return hasQ(x.qw); }).length, no = L.filter(function(x){ return hasQ(x.qn); }).length;
      var y = pdfStart(P, 'Catalog', fLabel() + '   |   ' + L.length + ' entries   |   Generated ' + STAMP(), land ? 'l' : 'p', true);
      y = pdfBoxes(P, y, [{ label:'Entries', value:String(L.length) }, { label:'With scheme', value:String(nw), color:[22, 163, 74] }, { label:'Without scheme', value:String(no), color:[217, 119, 6] }]);
      var cs = { 0:{ halign:'center', cellWidth:10 }, 1:{ halign:'left', fontStyle:'bold' }, 2:{ halign:'left' } };
      C.forEach(function(c, k){ cs[3 + k] = c.pic ? { cellWidth:17, halign:'center' } : { halign:'right' }; });
      pdfTable(P, { startY:y,
        head:[['#', 'INS number', 'Product Name'].concat(C.map(function(c){ return PT(c.name); }), ['Note'])],
        body:L.map(function(x, i){ return [i + 1, PT(x.ins), PT(x.pn || '')].concat(C.map(function(c){ if (c.pic) return ''; var v = cellVal(x, c); return v === '' ? '-' : fmt(v); }), [PT(x.note || '')]); }),
        columnStyles:cs, bodyStyles:anyPic ? { minCellHeight:15 } : {},
        didDrawCell:function(h){
          if (h.section !== 'body' || h.column.index < 3 || h.column.index >= 3 + C.length) return;
          var c = C[h.column.index - 3]; if (!c.pic) return;
          var t = thumbOf(L[h.row.index], c.f); if (t){ try { P.doc.addImage(t, 'JPEG', h.cell.x + 2.5, h.cell.y + 1.5, 12, 12); } catch(e){} }
        } });
      pdfFooter(P.doc); saveBlob('KS-catalog-' + (D.f === 'all' ? 'all' : D.f + '-scheme') + '-' + fileStamp() + '.pdf', P.doc.output('blob')); say('PDF ready ✔');
    }).catch(function(e){ say((e && e.message) || 'PDF export fail', true); });
  }
  function exportXl(){
    var L = list(); if (!L.length) return say('Export karne ke liye koi entry nahi.', true);
    say('Excel ban rahi hai…');
    needThumbs(L).then(needExcel).then(function(){
      var wb = new window.ExcelJS.Workbook(); wb.creator = 'KS'; wb.created = new Date();
      var C = exCols(), n = C.length, cols = 4 + n;
      var ws = xSheet(wb, 'Catalog', cols, [6, 22, 30].concat(C.map(function(c){ return c.pic ? 12 : 15; }), [34]), 'KS — Catalog', fLabel() + '  |  ' + L.length + ' entries  |  Generated ' + STAMP(), 4);
      xHead(ws, 4, ['#', 'INS number', 'Product Name'].concat(C.map(function(c){ return c.name; }), ['Note']));
      L.forEach(function(x, i){
        var r = ws.getRow(5 + i), z = i % 2 ? X.zebra : null, tall = false;
        xCell(r.getCell(1), i + 1, { h:'center', fill:z });
        xCell(r.getCell(2), x.ins, { h:'left', bold:true, fill:z, fmt:'@' });
        xCell(r.getCell(3), x.pn || '', { h:'left', fill:z, wrap:true });
        C.forEach(function(c, k){
          if (c.pic){
            xCell(r.getCell(4 + k), '', { fill:z }); var t = thumbOf(x, c.f);
            if (t){ tall = true; try { var im = wb.addImage({ base64:t, extension:'jpeg' }); ws.addImage(im, { tl:{ col:3 + k + 0.12, row:4 + i + 0.1 }, ext:{ width:52, height:52 } }); } catch(e){} }
          } else xCell(r.getCell(4 + k), cellVal(x, c), { h:'right', fill:z, fmt:'#,##0.###', color:c.st === 'w' ? X.good : 'FFD97706' });
        });
        xCell(r.getCell(4 + n), x.note || '', { h:'left', fill:z, wrap:true });
        if (tall) r.height = 44;
      });
      ws.autoFilter = { from:'A4', to:colLetter(cols) + (4 + L.length) };
      return wb.xlsx.writeBuffer();
    }).then(function(buf){
      saveBlob('KS-catalog-' + (D.f === 'all' ? 'all' : D.f + '-scheme') + '-' + fileStamp() + '.xlsx', new Blob([buf], { type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' })); say('Excel ready ✔');
    }).catch(function(e){ say((e && e.message) || 'Excel export fail', true); });
  }

  /* ---------- hook into the app (no change needed in app.js) ---------- */
  window.vCatalog = function(){ return '<div id="catRoot"></div>'; };
  window.catalogAfter = function(){
    if (D.loaded && D.user !== userKey()) reset();
    bind(); draw(); if (!D.loaded && !D.loading){ D.err = ''; load(); }
  };
  var _render = window.render;
  if (typeof _render === 'function' && !_render.__cat){
    window.render = function(){
      if (!onView() || !ready()) return _render.apply(this, arguments);
      try { updateEmpSel(); updateAsSel(); } catch(e){}
      var v = $('#view'); if (!v) return;
      v.innerHTML = (typeof banner === 'function' ? banner() : '') + window.vCatalog();
      try { applyRO(v); } catch(e){}
      window.catalogAfter();
    };
    window.render.__cat = 1;
  }
  setInterval(function(){ if (!ready() && D.loaded) reset(); }, 5000);

  (function addTab(){
    var nav = $('#nav'), src = nav && nav.querySelector('[data-v="work"]'); if (!src || nav.querySelector('[data-v="catalog"]')) return;
    var b = src.cloneNode(true); b.dataset.v = 'catalog'; b.classList.remove('active', 'hidden', 'th-off');
    var tw = document.createTreeWalker(b, NodeFilter.SHOW_TEXT), tn = [];
    while (tw.nextNode()) if (tw.currentNode.nodeValue.trim()) tn.push(tw.currentNode);
    tn.forEach(function(n){ n.nodeValue = n.nodeValue.replace('🛠️', '📒').replace('Work', 'Catalog'); });
    src.after(b);
  })();
})();
