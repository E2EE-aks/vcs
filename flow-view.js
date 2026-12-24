/* KS · Flow (Profile > Flow): add a task, choose when; WhatsApp asks "complete hua?" until the answer is Haan. */
(function(){
  'use strict';
  var F = { d:null, edit:null, box:null, busy:false };
  var DAYS = ['Sun','Mon','Tue','Wed','Thu','Fri','Sat'];
  var FREQ = { once:'Ek baar', daily:'Daily (roz)', weekly:'Weekly (chune hue din)', monthly:'Monthly (har mahine)', hourly:'Har kuch ghante me' };
  var REP = [5,10,15,30,60,120,180,360,720,1440];
  var ICON = { att:'🗓', work:'🛠', everyday:'✔️', exp:'💸', '':'📌' };
  var CSS = [
    '.fl-modal{padding:0!important;max-width:480px;overflow-x:hidden;border-radius:24px!important}',
    '.fl-hero{position:relative;padding:18px 18px 16px;color:#fff;background:linear-gradient(135deg,#4f46e5,#7c3aed 55%,#db2777)}',
    '.fl-hero h3{margin:0!important;font-size:22px!important;color:#fff}.fl-hero p{margin:2px 0 0;opacity:.85;font-size:13px}',
    '.fl-x{position:absolute;right:14px;top:14px;width:36px;height:36px;border-radius:50%;border:0;background:rgba(255,255,255,.2);color:#fff;font-size:16px;cursor:pointer}',
    '.fl-stats{display:grid;grid-template-columns:repeat(3,1fr);gap:8px;margin-top:14px}',
    '.fl-stat{background:rgba(255,255,255,.16);border-radius:14px;padding:8px;text-align:center;font-size:12px}.fl-stat b{display:block;font-size:22px;line-height:1.2}',
    '.fl-body{padding:14px}',
    '.fl-warn{display:flex;gap:10px;background:rgba(245,158,11,.14);border:1px solid rgba(245,158,11,.5);border-radius:14px;padding:11px 12px;margin-bottom:12px;font-size:13px}',
    '.fl-add{width:100%;border:0;border-radius:16px;padding:14px;font-weight:700;font-size:15px;color:#fff;cursor:pointer;background:linear-gradient(135deg,#4f46e5,#7c3aed);box-shadow:0 8px 20px rgba(79,70,229,.35)}',
    '.fl-card{--c:#6366f1;background:var(--card);border:1px solid var(--line);border-left:5px solid var(--c);border-radius:18px;padding:13px;margin-top:12px;box-shadow:0 4px 14px rgba(15,23,42,.07)}',
    '.fl-card.off{opacity:.6}',
    '.fl-top{display:flex;gap:11px;align-items:center}',
    '.fl-ic{flex:none;width:44px;height:44px;border-radius:14px;display:flex;align-items:center;justify-content:center;font-size:21px;background:var(--brand-soft)}',
    '.fl-name{flex:1;min-width:0;overflow-wrap:anywhere}.fl-name b{font-size:16px}.fl-name small{display:block;color:var(--muted);font-size:12.5px}',
    '.fl-time{flex:none;font-weight:800;font-size:19px;font-variant-numeric:tabular-nums;color:var(--brand)}',
    '.fl-chips{display:flex;flex-wrap:wrap;gap:6px;margin-top:10px}',
    '.fl-chip{font-size:12px;padding:4px 10px;border-radius:99px;background:var(--brand-soft);overflow-wrap:anywhere}',
    '.fl-state{display:inline-block;margin-top:10px;font-size:12.5px;font-weight:700;padding:5px 11px;border-radius:99px;color:var(--c);border:1.5px solid var(--c)}',
    '.fl-hist{display:flex;gap:5px;margin-top:9px;flex-wrap:wrap}.fl-hist span{font-size:11.5px;color:var(--muted)}',
    '.fl-acts{display:flex;gap:7px;margin-top:11px;padding-top:11px;border-top:1px dashed var(--line)}',
    '.fl-acts button{flex:1;border:0;border-radius:11px;padding:9px 4px;font-size:13px;font-weight:600;cursor:pointer;background:var(--brand-soft);color:var(--ink)}',
    '.fl-acts button.ok{background:#16a34a;color:#fff}.fl-acts button.del{flex:0 0 44px;background:rgba(220,38,38,.12)}',
    '.fl-empty{text-align:center;padding:30px 10px;color:var(--muted)}.fl-empty i{display:block;font-size:46px;font-style:normal}',
    '.fl-box{background:var(--card);border:1px solid var(--line);border-radius:18px;padding:14px;margin-top:12px}',
    '.fl-box summary{cursor:pointer;font-weight:700}'
  ].join('');
  (function(){ var st = document.createElement('style'); st.textContent = CSS; document.head.appendChild(st); })();
  var el = function(id){ return document.getElementById(id); };
  var repLb = function(m){ return m < 60 ? m + ' minute' : (m / 60) + ' ghante'; };
  var opt = function(v, lb, cur){ return '<option value="' + v + '"' + (String(v) === String(cur) ? ' selected' : '') + '>' + esc(lb) + '</option>'; };
  var fmt = function(min){ return new Date(min * 60000).toLocaleString('en-IN', { timeZone:'UTC', day:'2-digit', month:'short', hour:'2-digit', minute:'2-digit' }); };

  function call(body){
    if (F.busy) return Promise.resolve(false);
    F.busy = true; body.token = S.token;
    return callServer(body).then(function(j){
      if (!j || !j.ok) throw new Error((j && j.error) || 'Server error');
      if (j.tasks) F.d = j;
      return j;
    }).catch(function(e){ toast((e && e.message) || 'Server error', true); return false; })
      .then(function(j){ F.busy = false; return j; });
  }
  function when(t){
    if (t.freq === 'once') return t.date.split('-').reverse().join('-') + ' · ' + t.time;
    if (t.freq === 'daily') return 'Roz ' + t.time;
    if (t.freq === 'monthly') return 'Har mahine ' + t.dom + ' tarikh · ' + t.time;
    var d = t.days.length === 7 ? 'Roz' : t.days.map(function(i){ return DAYS[i]; }).join(', ');
    return t.freq === 'weekly' ? d + ' · ' + t.time : d + ' · har ' + t.every + ' ghante, ' + t.time + ' se ' + t.end;
  }
  function state(t){
    if (t.cyc && t.cyc.done) return ['✅ Complete · ' + fmt(t.cyc.slot), '#16a34a'];
    if (!t.on) return ['⏸ Band', '#94a3b8'];
    if (t.cyc && t.cyc.n) return ['⏳ Pending · ' + t.cyc.n + ' alert bheje', '#f59e0b'];
    return ['🕒 Time ka intezaar', '#6366f1'];
  }
  function card(t){
    var s = state(t), num = t.to || F.d.cfg.to || F.d.def || 'number set nahi';
    var kab = when(t).replace(t.freq === 'hourly' ? '' : ' · ' + t.time, '').replace('Roz ' + t.time, 'Roz');
    var h = (t.hist || []).slice(0, 5).map(function(x){ return '<span>' + (x.done ? '✅ ' : '❌ ') + fmt(x.slot) + '</span>'; }).join('');
    var b = function(a, lb, cls){ return '<button type="button" class="' + (cls || '') + '" data-a="' + a + '" data-id="' + t.id + '">' + lb + '</button>'; };
    var chip = function(x){ return '<span class="fl-chip">' + x + '</span>'; };
    return '<div class="fl-card' + (t.on || (t.cyc && t.cyc.done) ? '' : ' off') + '" style="--c:' + s[1] + '">' +
      '<div class="fl-top"><div class="fl-ic">' + ICON[t.link || ''] + '</div><div class="fl-name"><b>' + esc(t.title) + '</b>' + (t.note ? '<small>' + esc(t.note) + '</small>' : '') + '</div><div class="fl-time">' + esc(t.time) + '</div></div>' +
      '<div class="fl-chips">' + chip('🔁 ' + esc(kab)) + chip('📲 ' + (t.userName ? esc(t.userName) + ' · ' : '') + esc(num)) + chip('🔔 har ' + repLb(t.repeat)) +
      (t.link ? chip('🔗 ' + ({ att:'Attendance', work:'Work', everyday:'Everyday Task', exp:'Expense' })[t.link]) : '') + '</div>' +
      '<div class="fl-state">' + s[0] + '</div>' + (t.cyc && !t.cyc.done && t.cyc.why ? '<div style="margin-top:8px;font-size:13px">💬 ' + esc(t.cyc.why) + '</div>' : '') + (h ? '<div class="fl-hist">' + h + '</div>' : '') +
      '<div class="fl-acts">' + (t.cyc && !t.cyc.done ? b('done', '✅ Ho gaya', 'ok') : '') + b('edit', '✏️ Edit') + b('toggle', t.on ? '⏸ Band' : '▶️ Chalu') + b('del', '🗑', 'del') + '</div></div>';
  }
  function field(lb, html, id){ return '<label' + (id ? ' id="' + id + '"' : '') + ' style="display:block;margin-top:10px"><span class="muted">' + lb + '</span>' + html + '</label>'; }
  function form(){
    var t = F.edit, days = t.days || [];
    return '<div class="fl-box"><b>' + (t.id ? '✏️ Task badlo' : '✨ Naya task') + '</b>' +
      field('Task', '<input class="input" id="flTitle" maxlength="100" placeholder="Jaise: Report bhejna" value="' + esc(t.title || '') + '">') +
      field('Note (optional)', '<input class="input" id="flNote" maxlength="300" value="' + esc(t.note || '') + '">') +
      field('Kis user ka reminder', '<select class="input" id="flUser">' + opt('', 'Koi nahi (mera apna)', t.user || '') + F.d.users.map(function(u){ return opt(u.id, u.name + (u.wa ? ' · ' + u.wa : ''), t.user); }).join('') + '</select>') +
      field('Kis number par bhejna hai', '<input class="input" id="flNum" inputmode="tel" placeholder="Khali = user ka / aapka alert number" value="' + esc(t.to || '') + '">') +
      field('Jawab website me kahan record ho', '<select class="input" id="flLink">' + [['auto','Apne aap (naam dekhkar)'],['','Kahin nahi'],['att','Attendance'],['work','Work record'],['everyday','Everyday Task (same naam)'],['exp','Expense']].map(function(a){ return opt(a[0], a[1], t.link === undefined ? 'auto' : t.link); }).join('') + '</select>') +
      field('Employee', '<select class="input" id="flEmp">' + opt('', 'Apne aap', t.emp || '') + (F.d.emps || []).map(function(x){ return opt(x.id, x.name, t.emp); }).join('') + '</select>', 'flWEmp') +
      field('Expense category', '<select class="input" id="flCat">' + (F.d.cats || []).map(function(x){ return opt(x, x, t.cat || 'Other'); }).join('') + '</select>', 'flWCat') +
      field('Kab', '<select class="input" id="flFreq">' + Object.keys(FREQ).map(function(k){ return opt(k, FREQ[k], t.freq); }).join('') + '</select>') +
      field('Date', '<input type="date" class="input" id="flDate" value="' + esc(t.date || todayISO()) + '">', 'flWDate') +
      field('Tarikh (1-31)', '<input type="number" class="input" id="flDom" min="1" max="31" value="' + (t.dom || 1) + '">', 'flWDom') +
      '<div id="flWDays" style="margin-top:10px"><span class="muted">Din</span><div style="display:flex;gap:8px;flex-wrap:wrap">' + DAYS.map(function(d, i){ return '<label><input type="checkbox" class="flDay" value="' + i + '"' + (days.indexOf(i) >= 0 ? ' checked' : '') + '> ' + d + '</label>'; }).join('') + '</div></div>' +
      field('Kitne ghante me', '<select class="input" id="flEvery">' + [1,2,3,4,6,8,12].map(function(n){ return opt(n, n + ' ghante', t.every || 2); }).join('') + '</select>', 'flWEvery') +
      field('Time (ghanta : minute)', '<input type="time" class="input" id="flTime" value="' + esc(t.time || '09:00') + '">') +
      field('Kab tak', '<input type="time" class="input" id="flEnd" value="' + esc(t.end || '18:00') + '">', 'flWEnd') +
      field('"Nahi" bolne par', '<select class="input" id="flNo">' + opt('stop', 'Aaj reminder band', t.onNo || 'stop') + opt('repeat', 'Dobara puchte raho', t.onNo || 'stop') + '</select>') +
      field('Jawab na mile to dobara alert', '<select class="input" id="flRep">' + REP.map(function(m){ return opt(m, 'har ' + repLb(m), t.repeat || 30); }).join('') + '</select>') +
      '<div style="display:flex;gap:8px;margin-top:12px"><button type="button" class="btn" data-a="save">Save</button><button type="button" class="btn ghost" data-a="cancel">Cancel</button></div></div>';
  }
  function show(){
    var f = el('flFreq'); if (!f) return; var v = f.value;
    var lk = el('flLink').value;
    var on = { flWEmp: lk === 'att' || lk === 'auto', flWCat: lk === 'exp' || lk === 'auto', flWDate: v === 'once', flWDom: v === 'monthly', flWDays: v === 'weekly' || v === 'hourly', flWEvery: v === 'hourly', flWEnd: v === 'hourly' };
    Object.keys(on).forEach(function(id){ el(id).style.display = on[id] ? 'block' : 'none'; });
    if (v === 'hourly' && !F.box.querySelector('.flDay:checked')) F.box.querySelectorAll('.flDay').forEach(function(c){ c.checked = true; });
  }
  function draw(){
    var m = F.box && F.box.querySelector('.modal'); if (!m) return;
    var d = F.d, c = d ? d.cfg : {}, ts = d ? d.tasks : [];
    var cnt = function(f){ return ts.filter(f).length; };
    var stat = function(n, lb){ return '<div class="fl-stat"><b>' + n + '</b>' + lb + '</div>'; };
    m.innerHTML = '<div class="fl-hero"><h3>🔁 Flow</h3><p>WhatsApp reminder, jab tak kaam na ho</p><button type="button" class="fl-x" data-a="close" aria-label="Close">✕</button>' +
      (d ? '<div class="fl-stats">' + stat(cnt(function(t){ return t.on; }), 'Chalu') + stat(cnt(function(t){ return t.on && t.cyc && !t.cyc.done && t.cyc.n; }), 'Pending') + stat(cnt(function(t){ return t.cyc && t.cyc.done; }), 'Complete') + '</div>' : '') + '</div><div class="fl-body">' +
      (!d ? '<div class="fl-empty"><i>⏳</i>Loading…</div>' :
      (d.wa ? '' : '<div class="fl-warn"><span>⚠️</span><div><b>WhatsApp linked nahi hai</b><br>WhatsApp tab me QR scan karo, tabhi alert jayega.</div></div>') +
      (F.edit ? form() : '<button type="button" class="fl-add" data-a="add">＋ Naya task</button>') +
      (ts.length ? ts.map(card).join('') : '<div class="fl-empty"><i>🗒️</i>Abhi koi task nahi hai.<br>Upar se pehla task banao.</div>') +
      '<details class="fl-box"><summary>⚙️ Settings</summary>' +
      field('WhatsApp number (khali = ' + esc(d.def || 'set nahi') + ')', '<input class="input" id="flTo" inputmode="tel" value="' + esc(c.to || '') + '">') +
      field('Reminder band: se', '<input type="time" class="input" id="flQf" value="' + esc(c.qFrom || '') + '">') +
      field('tak (khali = hamesha chalu)', '<input type="time" class="input" id="flQt" value="' + esc(c.qTo || '') + '">') +
      '<label style="display:block;margin-top:10px"><input type="checkbox" id="flDoneN"' + (c.done === false ? '' : ' checked') + '> Task complete hone par mujhe batao</label>' +
      field('Kitne reminder ke baad mujhe alert (0 = band)', '<input type="number" class="input" id="flEsc" min="0" max="20" value="' + (c.esc === undefined ? 3 : c.esc) + '">') +
      field('Daily report ka time (khali = band)', '<input type="time" class="input" id="flSum" value="' + esc(c.sum === undefined ? '21:00' : c.sum) + '">') +
      '<p class="muted">WhatsApp se task: <b>flow Niki report roz 10 baje</b></p>' +
      '<div style="display:flex;gap:8px;margin-top:10px"><button type="button" class="btn sm" data-a="cfg">Save</button><button type="button" class="btn ghost sm" data-a="test">Test message</button></div></details>') + '</div>';
    show();
  }
  function read(){
    return { id: F.edit.id, onNo: el('flNo').value, link: el('flLink').value, emp: el('flEmp').value, cat: el('flCat').value, user: el('flUser').value, to: el('flNum').value, title: el('flTitle').value, note: el('flNote').value, freq: el('flFreq').value, date: el('flDate').value, dom: el('flDom').value,
      days: [].map.call(F.box.querySelectorAll('.flDay:checked'), function(c){ return +c.value; }), every: el('flEvery').value, time: el('flTime').value, end: el('flEnd').value, repeat: el('flRep').value };
  }
  function click(e){
    var b = e.target.closest('[data-a]'); if (!b) return;
    var a = b.dataset.a, id = b.dataset.id, t = id && F.d.tasks.filter(function(x){ return x.id === id; })[0];
    if (a === 'close') return F.box.remove();
    if (a === 'add'){ F.edit = { freq:'daily' }; return draw(); }
    if (a === 'cancel'){ F.edit = null; return draw(); }
    if (a === 'edit'){ F.edit = JSON.parse(JSON.stringify(t)); draw(); F.box.querySelector('.modal').scrollTop = 0; return; }
    if (a === 'save'){ F.edit = read(); return call({ action:'flowSave', task:F.edit }).then(function(j){ if (j){ F.edit = null; draw(); toast('Task save ho gaya'); } }); }
    if (a === 'toggle' || a === 'done') return call({ action: a === 'done' ? 'flowDone' : 'flowToggle', id:id }).then(draw);
    if (a === 'del') return confirmBox('Task delete karein?', t.title, 'Delete', true).then(function(y){ if (y) call({ action:'flowDelete', id:id }).then(draw); });
    if (a === 'cfg') return call({ action:'flowCfg', cfg:{ to: el('flTo').value, qFrom: el('flQf').value, qTo: el('flQt').value, done: el('flDoneN').checked, esc: el('flEsc').value, sum: el('flSum').value } }).then(function(j){ if (j){ draw(); toast('Save ho gaya'); } });
    if (a === 'test') return call({ action:'flowTest' }).then(function(j){ if (j) toast('Test message bhej diya: ' + j.to); });
  }
  window.flowOpen = function(){
    F.edit = null; F.d = null; F.busy = false;
    F.box = openModal('');
    var m = F.box.querySelector('.modal'); m.classList.add('fl-modal'); m.style.maxHeight = '90vh'; m.style.overflowY = 'auto';
    m.addEventListener('click', click);
    m.addEventListener('change', function(e){ if (e.target.id === 'flFreq' || e.target.id === 'flLink') show();
      if (e.target.id === 'flUser'){ var u = F.d.users.filter(function(x){ return x.id === e.target.value; })[0]; el('flNum').value = u ? u.wa : ''; } });
    draw();
    call({ action:'flowGet' }).then(function(j){ if (j) draw(); else F.box.remove(); });
  };
})();
