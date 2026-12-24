/* KS · Flow (Profile > Flow): add a task, choose when; WhatsApp asks "complete hua?" until the answer is Haan. */
(function(){
  'use strict';
  var F = { d:null, edit:null, box:null, busy:false };
  var DAYS = ['Sun','Mon','Tue','Wed','Thu','Fri','Sat'];
  var FREQ = { once:'Ek baar', daily:'Daily (roz)', weekly:'Weekly (chune hue din)', monthly:'Monthly (har mahine)', hourly:'Har kuch ghante me' };
  var REP = [5,10,15,30,60,120,180,360,720,1440];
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
    if (t.cyc && t.cyc.done) return '✅ Complete (' + fmt(t.cyc.slot) + ')';
    if (!t.on) return '⏸ Band';
    if (t.cyc) return '⏳ Pending · ' + t.cyc.n + ' alert bheje';
    return '🕒 Time ka intezaar';
  }
  function card(t){
    var h = (t.hist || []).slice(0, 5).map(function(x){ return (x.done ? '✅ ' : '❌ ') + fmt(x.slot); }).join(' · ');
    var b = function(a, lb){ return '<button type="button" class="btn ghost sm" data-a="' + a + '" data-id="' + t.id + '">' + lb + '</button>'; };
    return '<div class="card" style="margin-top:10px"><b>' + esc(t.title) + '</b>' + (t.note ? '<div class="muted">' + esc(t.note) + '</div>' : '') +
      '<div class="muted">📲 ' + (t.userName ? esc(t.userName) + ' · ' : '') + esc(t.to || (F.d.cfg.to || F.d.def || 'number set nahi')) + '</div>' +
      (t.link ? '<div class="muted">🔗 ' + ({ att:'Attendance', work:'Work', everyday:'Everyday Task', exp:'Expense' })[t.link] + '</div>' : '') +
      '<div class="muted">' + esc(when(t)) + ' · jawab na mile to har ' + repLb(t.repeat) + '</div><div>' + state(t) + '</div>' + (t.cyc && !t.cyc.done && t.cyc.why ? '<div class="muted">💬 ' + esc(t.cyc.why) + '</div>' : '') + (h ? '<div class="muted" style="font-size:12px">' + h + '</div>' : '') +
      '<div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:8px">' + (t.cyc && !t.cyc.done ? b('done', '✅ Ho gaya') : '') + b('edit', '✏️ Edit') + b('toggle', t.on ? '⏸ Band' : '▶️ Chalu') + b('del', '🗑') + '</div></div>';
  }
  function field(lb, html, id){ return '<label' + (id ? ' id="' + id + '"' : '') + ' style="display:block;margin-top:10px"><span class="muted">' + lb + '</span>' + html + '</label>'; }
  function form(){
    var t = F.edit, days = t.days || [];
    return '<div class="card" style="margin-top:10px">' +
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
    var d = F.d, c = d ? d.cfg : {};
    m.innerHTML = '<div style="display:flex;justify-content:space-between;align-items:center"><h3>🔁 Flow</h3><button type="button" class="btn ghost sm" data-a="close">✕</button></div>' +
      (!d ? '<p class="muted">Loading…</p>' :
      (d.wa ? '' : '<p style="color:#dc2626">⚠️ WhatsApp linked nahi hai. WhatsApp tab me QR scan karo, tabhi alert jayega.</p>') +
      (F.edit ? form() : '<button type="button" class="btn" data-a="add">＋ Naya task</button>') +
      (d.tasks.length ? d.tasks.map(card).join('') : '<p class="muted">Abhi koi task nahi hai.</p>') +
      '<details class="card" style="margin-top:12px"><summary>⚙️ Settings</summary>' +
      field('WhatsApp number (khali = ' + esc(d.def || 'set nahi') + ')', '<input class="input" id="flTo" inputmode="tel" value="' + esc(c.to || '') + '">') +
      field('Reminder band: se', '<input type="time" class="input" id="flQf" value="' + esc(c.qFrom || '') + '">') +
      field('tak (khali = hamesha chalu)', '<input type="time" class="input" id="flQt" value="' + esc(c.qTo || '') + '">') +
      '<label style="display:block;margin-top:10px"><input type="checkbox" id="flDoneN"' + (c.done === false ? '' : ' checked') + '> Task complete hone par mujhe batao</label>' +
      field('Kitne reminder ke baad mujhe alert (0 = band)', '<input type="number" class="input" id="flEsc" min="0" max="20" value="' + (c.esc === undefined ? 3 : c.esc) + '">') +
      field('Daily report ka time (khali = band)', '<input type="time" class="input" id="flSum" value="' + esc(c.sum === undefined ? '21:00' : c.sum) + '">') +
      '<p class="muted">WhatsApp se task: <b>flow Niki report roz 10 baje</b></p>' +
      '<div style="display:flex;gap:8px;margin-top:10px"><button type="button" class="btn sm" data-a="cfg">Save</button><button type="button" class="btn ghost sm" data-a="test">Test message</button></div></details>');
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
    var m = F.box.querySelector('.modal'); m.style.maxHeight = '90vh'; m.style.overflowY = 'auto';
    m.addEventListener('click', click);
    m.addEventListener('change', function(e){ if (e.target.id === 'flFreq' || e.target.id === 'flLink') show();
      if (e.target.id === 'flUser'){ var u = F.d.users.filter(function(x){ return x.id === e.target.value; })[0]; el('flNum').value = u ? u.wa : ''; } });
    draw();
    call({ action:'flowGet' }).then(function(j){ if (j) draw(); else F.box.remove(); });
  };
})();
