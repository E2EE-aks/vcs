'use strict';
/* KS · Flow (Profile > Flow): tasks with a WhatsApp alert at the chosen time. The alert asks "complete hua?"  1 = Haan, 2 = Nahi.
   Until the answer is 1, the alert is sent again every <repeat> minutes. A repeating task starts a fresh round at its next time.
   Only the main admin can use it (messages go out from the admin's linked WhatsApp). Saved in the sheet property FLOW_ADMIN. All times IST. */
module.exports = function ({ warn, withWb, WA, defTo, now = Date.now }) {
  const ACTIONS = new Set(['flowGet', 'flowSave', 'flowDelete', 'flowToggle', 'flowDone', 'flowCfg', 'flowTest']);
  const KEY = 'FLOW_ADMIN', IST = 330, DAY = 1440;
  const P = () => globalThis.PropertiesService.getScriptProperties();
  const fail = m => globalThis.fail_(m, 'FLOW');
  const nowM = () => Math.floor(now() / 60000) + IST;                       // IST wall clock, in minutes
  const hmM = s => { const m = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(s || ''); return m ? +m[1] * 60 + +m[2] : -1; };
  const dateD = s => { const m = /^(\d{4})-(\d\d)-(\d\d)$/.exec(s || ''); return m ? Date.UTC(+m[1], +m[2] - 1, +m[3]) / 86400000 : NaN; };
  const fmt = min => new Date(min * 60000).toLocaleString('en-IN', { timeZone: 'UTC', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
  const digits = s => String(s || '').replace(/\D/g, '');
  const same = (a, b) => { a = digits(a).slice(-10); return a.length === 10 && a === digits(b).slice(-10); };

  let q = Promise.resolve();                                                 // one change at a time (timer, replies, app)
  const lock = fn => { const p = q.then(fn, fn); q = p.catch(() => {}); return p; };
  const parse = () => { let d = null; try { d = JSON.parse(P().getProperty(KEY) || 'null'); } catch (e) {} d = d || {}; d.tasks = Array.isArray(d.tasks) ? d.tasks : []; d.cfg = d.cfg || {}; return d; };
  const load = () => withWb(() => parse());
  const store = d => {
    let txt = JSON.stringify(d);
    while (txt.length > 45000 && d.tasks.some(t => (t.hist || []).length)) { d.tasks.forEach(t => { if (t.hist) t.hist.pop(); }); txt = JSON.stringify(d); }
    if (txt.length > 45000) fail('Flow list bahut badi ho gayi. Kuch purane task delete karo.');
    return withWb(() => { P().setProperty(KEY, txt); return true; });
  };

  const full = s => { const x = digits(s); return x.length === 10 ? '91' + x : x; };
  /* app users for the "kis user ka reminder" list, each with the number we already know (dual login, else WhatsApp helper) */
  const users = () => withWb(() => {
    const json = k => { try { return JSON.parse(P().getProperty(k) || '{}') || {}; } catch (e) { return {}; } };
    const bot = json('WA_BOT_CFG').bind || {};
    const list = [{ id: 'ADMIN', name: 'Main admin (main)' }].concat(globalThis.readUsers_().filter(u => u.active).map(u => ({ id: u.id, name: u.name || u.username })));
    return list.map(u => Object.assign(u, { wa: full(json('DUAL_' + u.id).phone || Object.keys(bot).find(n => bot[n] && bot[n].acc === u.id) || '') }));
  });

  /* the latest scheduled time that is <= n (null = none) */
  function slotOf(t, n) {
    const today = Math.floor(n / DAY), tm = hmM(t.time);
    if (tm < 0) return null;
    if (t.freq === 'once') { const s = dateD(t.date) * DAY + tm; return s <= n ? s : null; }
    if (t.freq === 'monthly') {
      const d = new Date(today * DAY * 60000);
      for (let back = 0; back < 2; back++) {
        const y = d.getUTCFullYear(), m = d.getUTCMonth() - back, last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
        const s = Date.UTC(y, m, Math.min(t.dom || 1, last)) / 60000 + tm; if (s <= n) return s;
      }
      return null;
    }
    for (let back = 0; back <= 7; back++) {
      const day = today - back, wd = (day + 4) % 7;                          // 0 = Sunday (1 Jan 1970 was a Thursday)
      if ((t.freq === 'weekly' || t.freq === 'hourly') && !(t.days || []).includes(wd)) continue;
      if (t.freq === 'hourly') {
        const end = hmM(t.end) >= tm ? hmM(t.end) : DAY - 1;
        for (let k = Math.floor((end - tm) / (t.every * 60)); k >= 0; k--) { const s = day * DAY + tm + k * t.every * 60; if (s <= n) return s; }
      } else { const s = day * DAY + tm; if (s <= n) return s; }
    }
    return null;
  }
  const quiet = (cfg, n) => { const a = hmM(cfg.qFrom), b = hmM(cfg.qTo), x = n % DAY; if (a < 0 || b < 0 || a === b) return false; return a < b ? x >= a && x < b : x >= a || x < b; };
  const log = (t, slot, done, at) => { t.hist = [{ slot, done, at }].concat(t.hist || []).slice(0, 10); };
  const ASK = { att: ['Aaj present ho?', 'Haan (Present)', 'Nahi (Absent)'], exp: ['Kharch ho gaya?', 'Haan (amount puchunga)', 'Nahi'] };
  const askOf = t => ASK[t.link] || ['Kya task complete hua?', 'Haan', 'Nahi'];
  const alertText = (t, c) => (c.n ? '🔁 *Reminder ' + (c.n + 1) + '*' : '🔔 *Flow alert*') + (t.userName ? '\n\n👤 ' + t.userName : '') + '\n\n📌 *' + t.title + '*' + (t.note ? '\n📝 ' + t.note : '') + '\n🕒 ' + fmt(c.slot)
    + '\n\n*' + askOf(t)[0] + '*\n1️⃣ ' + askOf(t)[1] + '\n2️⃣ ' + askOf(t)[2] + '\n3️⃣ Baad me yaad dilao (*3 30* = 30 minute, *3 2 ghante*, *3 kal*)\n\n_1, 2 ya 3 bhejo. Ek se zyada task pending hon to is message ko Reply karke bhejo._';
  const who = t => t.userName ? '👤 ' + t.userName + '\n' : '';
  const optOf = cfg => ({ done: cfg.done !== false, esc: cfg.esc === undefined ? 3 : cfg.esc, sum: cfg.sum === undefined ? '21:00' : cfg.sum });
  const adminNo = async d => { let def = ''; try { def = String((await defTo()) || ''); } catch (e) {} return full(d.cfg.to || def); };
  /* a note for the admin (completed / still not done / reason). Skipped when the admin is the one who got the alert. */
  async function tell(d, t, text) {
    try { const a = await adminNo(d); if (!a || same(a, t.cyc && t.cyc.to)) return; await WA.sendText('ADMIN', a, text); }
    catch (e) { warn('Flow admin note', e && e.message); }
  }
  /* ---------- link with the website: a Haan / Nahi is also written into that feature ---------- */
  const LINKS = { att: 'Attendance', work: 'Work', everyday: 'Everyday Task', exp: 'Expense' };
  const autoLink = title => /attendance|hazri|haziri|\bpresent\b/i.test(title) ? 'att' : /expense|kharch/i.test(title) ? 'exp' : /\bwork\b|\bkaam\b/i.test(title) ? 'work' : '';
  const isoOf = min => new Date(min * 60000).toISOString().slice(0, 10);
  const G = globalThis;
  function accountOfEmp(empId) {                                             // the account whose attendance register holds this employee
    const sh = G.ownedSheet_('EMP', 7), last = sh.getLastRow(); if (last < 2) return '';
    const row = sh.getRange(2, 1, last - 1, 7).getValues().find(r => String(r[0]).trim() === empId); if (!row) return '';
    const owner = G.ownerOf_(row[6]);
    for (const id of ['ADMIN'].concat(G.readUsers_().map(u => u.id))) { try { G.buildCtx_(id); } catch (e) { continue; } if (G.CTX.owner === owner) return id; }
    return '';
  }
  /* yes = true / false. Returns a line for the WhatsApp answer ('' = nothing to record). */
  async function record(t, yes, why) {
    const c = t.cyc, date = isoOf(c.slot), acc = t.user || 'ADMIN';
    try {
      if (t.link === 'att') return await withWb(() => {
        const a = accountOfEmp(t.emp); if (!a) throw new Error('Employee nahi mila.');
        G.buildCtx_(a);
        const yr = G.publicSettings_(G.readSettings_()).year, y = +date.slice(0, 4);
        if (yr && Number(yr) !== y) throw new Error('Attendance register ' + yr + ' ka hai.');
        G.setAttendance_({ emp: t.emp, entries: [{ month: +date.slice(5, 7), day: +date.slice(8), code: yes ? 'P' : 'A' }] });
        return '🗓 Attendance: *' + (yes ? 'Present' : 'Absent') + '* (' + date.split('-').reverse().join('-') + ')';
      });
      if (t.link === 'work') {
        const W = G.WA_TOOLS_; if (!W) throw new Error('Work record band hai.');
        const id = ('fl' + t.id + c.slot.toString(36)).slice(0, 24), list = await W.workGet(acc), old = list.find(x => x.id === id);
        const item = { id, title: t.title, note: (t.note ? t.note + '\n' : '') + (yes ? 'Flow se complete' : 'Flow: nahi hua' + (why ? ' — ' + why : '')), date, done: yes, at: now() };
        if (old) Object.assign(old, item); else list.unshift(item);
        await W.workSave(acc, list);
        return '🛠 Work record: *' + (yes ? 'Done' : 'Pending') + '*';
      }
      if (t.link === 'everyday') return await withWb(() => {
        G.buildCtx_(acc);
        let list = []; try { list = JSON.parse(P().getProperty('EVT_' + acc) || '[]'); } catch (e) {}
        const norm = s => String(s || '').trim().toLowerCase(), ev = list.find(x => norm(x.name || x.title) === norm(t.title));
        if (!ev) throw new Error('Everyday Task me "' + t.title + '" naam ka task nahi mila.');
        G.evMark_({ date, id: ev.id, v: yes ? 'Y' : 'N' });
        return '✔️ Everyday Task: *' + (yes ? 'Yes' : 'No') + '*';
      });
    } catch (e) { warn('Flow record', e && e.message); return '⚠️ ' + LINKS[t.link] + ' me record nahi hua: ' + ((e && e.message) || e); }
    return '';
  }
  /* expense: the amount that follows a "1". Cut from the user's own ledger account, like the WhatsApp helper does. */
  async function spend(t, date, amount, note) {
    const acc = t.user || 'ADMIN', cat = t.cat || 'Other';
    try {
      return await withWb(() => {
        G.buildCtx_(acc);
        const a = G.getAccount_(acc, G.readSettings_().values) || {}, accs = G.readLgAccounts_();
        let bind = {}; try { bind = (JSON.parse(P().getProperty('WA_BOT_CFG') || '{}') || {}).bind || {}; } catch (e) {}
        const led = (Object.values(bind).find(b => b && b.acc === acc && b.led) || {}).led;
        const want = [led, a.name, a.username].map(x => String(x || '').trim().toLowerCase()).filter(Boolean);
        const L = accs.find(x => want.includes(String(x.name).trim().toLowerCase())) || (accs.length === 1 ? accs[0] : null) || accs.find(x => /^bank$/i.test(x.type));
        if (L) G.addLgEntry_({ date, from: L.id, to: 'C:' + cat, amount, note }); else G.addExpense_({ date, category: cat, amount, note });
        return '💸 Expense: *₹' + amount + '* (' + cat + ')' + (L ? ' · ' + L.name + ' se' : '');
      });
    } catch (e) { warn('Flow expense', e && e.message); return '⚠️ Expense record nahi hua: ' + ((e && e.message) || e); }
  }
  /* dropdown values for the app */
  const choices = () => withWb(() => {
    const emps = G.readEmployees_(true).map(e => ({ id: e.id, name: e.name }));
    G.buildCtx_('ADMIN');
    return { emps, cats: G.readCategories_().filter(c => c.type === 'Expense').map(c => c.name) };
  });
  const awaiting = new Map();                                                // number -> task we asked "why not?"

  async function tick() {
    if (!WA.isOpen('ADMIN')) return;
    return lock(async () => {
      const d = await load(); if (!d.tasks.length) return;
      const n = nowM(); let def = '', dirty = false;
      try { def = String((await defTo()) || ''); } catch (e) {}
      for (const t of d.tasks) {
        if (!t.on) continue;
        const slot = slotOf(t, n);
        if (slot !== null && slot >= t.since && (!t.cyc || slot > t.cyc.slot)) {
          if (t.cyc && !t.cyc.done) log(t, t.cyc.slot, 0, n);                // the last round was never completed
          t.cyc = { slot, done: 0, last: 0, n: 0, mids: [] }; dirty = true;
        }
        const c = t.cyc; if (!c || c.done) continue;
        if (t.mute === Math.floor(n / DAY)) continue;                      // said "Nahi" today: nothing more today
        if (c.snz) { if (n < c.snz) continue; }                              // "3" = remind later
        else if (c.n && (n - c.last < t.repeat || quiet(d.cfg, n))) continue;
        const esc = optOf(d.cfg).esc;
        if (esc && c.n > esc && !c.escd) { c.escd = 1; dirty = true; await tell(d, t, '⚠️ *Task abhi tak nahi hua*\n\n' + who(t) + '📌 ' + t.title + '\n🕒 ' + fmt(c.slot) + '\n🔔 ' + c.n + ' alert bhej chuke' + (c.why ? '\n💬 ' + c.why : '')); }
        const to = full(t.to || d.cfg.to || def); if (!to) continue;
        try {
          const mid = await WA.sendText('ADMIN', to, alertText(t, c));
          c.n++; c.last = n; c.to = to; delete c.snz; if (typeof mid === 'string') c.mids = (c.mids || []).concat(mid).slice(-8);
          dirty = true; await store(d);                                      // saved at once, so a restart never sends it twice
          await new Promise(r => setTimeout(r, 1500));
        } catch (e) { warn('Flow WhatsApp alert', e && e.message); break; }  // not sent: tried again next minute
      }
      if (await summary(d, n, def)) dirty = true;
      if (dirty) await store(d);
    });
  }

  async function summary(d, n, def) {
    const at = hmM(optOf(d.cfg).sum), day = Math.floor(n / DAY), to = full(d.cfg.to || def);
    if (at < 0 || n % DAY < at || d.sumDay === day || !to) return false;
    const done = [], pend = [], miss = [], name = t => (t.userName ? t.userName + ' — ' : '') + t.title;
    d.tasks.forEach(t => {
      (t.hist || []).filter(h => Math.floor(h.at / DAY) === day).forEach(h => (h.done ? done : miss).push('• ' + name(t) + ' (' + fmt(h.slot) + ')'));
      if (t.on && t.cyc && !t.cyc.done) pend.push('• ' + name(t) + (t.cyc.why ? ' — ' + t.cyc.why : ''));
    });
    if (done.length + pend.length + miss.length) {
      const part = (h, l) => l.length ? '\n\n' + h + ' (' + l.length + ')\n' + l.join('\n') : '';
      try { await WA.sendText('ADMIN', to, ('📊 *Flow daily report*' + part('✅ *Complete*', done) + part('⏳ *Pending*', pend) + part('❌ *Nahi hua*', miss)).slice(0, 3800)); }
      catch (e) { warn('Flow daily report', e && e.message); return false; }
    }
    d.sumDay = day; return true;
  }

  /* an incoming "1" / "2": returns the answer to send, or null when the message is not about Flow */
  function reply({ from, text, quoted, menuOpen, self }) {
    const raw = String(text || '').trim(), key = digits(from).slice(-10);
    if (/^(flow|फ्लो)\b/i.test(raw)) return command(raw, from, self);
    const m = /^(1|2|yes|no|haan|han|nahi|done)$/i.exec(raw), later = /^3(?:\s+(kal|\d{1,4}\s*(?:m|min|minute|h|hr|ghante|ghanta)?))?$/i.exec(raw);
    if (!m && !later) return reason(raw, key, quoted, menuOpen);
    const word = m ? m[1].toLowerCase() : '3', digit = !!later || word === '1' || word === '2';
    if (!quoted && (menuOpen || !digit)) return Promise.resolve(null);       // a menu chat is open: the number belongs to the menu
    return lock(async () => {
      const d = await load(), n = nowM();
      let t = quoted ? d.tasks.find(x => x.cyc && (x.cyc.mids || []).includes(quoted)) : null;
      if (!t && quoted) return null;                                         // reply to some other message (approval, new-message alert...)
      const open = d.tasks.filter(x => x.on && x.cyc && !x.cyc.done && x.cyc.n && same(x.cyc.to, from));
      if (!t) t = open.sort((a, b) => b.cyc.last - a.cyc.last)[0];
      if (!t) return null;
      if (t.cyc.done) return 'ℹ️ *' + t.title + '* pehle hi complete mark hai.';
      awaiting.delete(key); delete t.mute;
      const left = open.filter(x => x.id !== t.id).length, more = left ? '\n\n📋 Aur ' + left + ' task pending hain.' : '';
      if (later) {
        const a = (later[1] || '60').toLowerCase(), v = parseInt(a, 10);
        const until = a === 'kal' ? (Math.floor(n / DAY) + 1) * DAY + (t.cyc.slot % DAY) : n + Math.min(2880, Math.max(5, /h|ghant/.test(a) ? v * 60 : v));
        t.cyc.snz = until; await store(d);
        return '⏰ Theek hai. *' + t.title + '* ' + fmt(until) + ' par yaad dilaunga.' + more;
      }
      delete t.cyc.snz;
      const yes = ['1', 'yes', 'haan', 'han', 'done'].includes(word);
      if (yes || t.link === 'att') {                                       // attendance: "Nahi" is an answer too (Absent)
        t.cyc.done = 1; log(t, t.cyc.slot, 1, n); if (t.freq === 'once') t.on = false;
        await store(d);
        let line = await record(t, yes);
        if (yes && t.link === 'exp') { awaiting.set(key, { id: t.id, at: n, exp: isoOf(t.cyc.slot) }); line = '💸 *Kitna kharch hua?* Amount likho, jaise *120 chai* (0 = chhodo).'; }
        if (optOf(d.cfg).done) await tell(d, t, (yes ? '✅ *Task complete*' : '❌ *Absent*') + '\n\n' + who(t) + '📌 ' + t.title + '\n🕒 ' + fmt(n) + (line && t.link !== 'exp' ? '\n' + line : ''));
        return (yes ? '✅ *' + t.title + '* complete mark ho gaya.' : '👍 Jawab mil gaya.') + (line ? '\n' + line : '') + (t.freq === 'once' ? '' : '\nAgli baar apne time par alert aayega.') + more;
      }
      t.cyc.last = n; awaiting.set(key, { id: t.id, at: n });
      const stop = t.onNo !== 'repeat';
      if (stop) { t.mute = Math.floor(n / DAY); t.cyc.snz = t.freq === 'once' ? (t.mute + 1) * DAY + (t.cyc.slot % DAY) : 1e12; }   // 1e12 = silent until the next round
      await store(d);
      const line = await record(t, false);
      return '⏳ Theek hai. *' + t.title + '*' + (stop ? ' ka reminder aaj ab nahi aayega.' : ' ka alert ' + t.repeat + ' minute baad dobara aayega.') + (line ? '\n' + line : '') + '\n\n✍️ *Kyun nahi hua?* Wajah likh do (0 = chhodo).' + more;
    });
  }
  /* the text that follows a "2" */
  function reason(raw, key, quoted, menuOpen) {
    const w = awaiting.get(key);
    if (!w || quoted || menuOpen || !raw || /^help$/i.test(raw)) return Promise.resolve(null);
    awaiting.delete(key);
    if (nowM() - w.at > 15) return Promise.resolve(null);
    if (w.exp) {
      const m = /^(?:₹|rs\.?\s*)?(\d+(?:\.\d{1,2})?)(?:\s+(.*))?$/i.exec(raw.replace(/(\d),(?=\d)/g, '$1'));
      if (raw === '0') return Promise.resolve('👍 Theek hai, expense record nahi kiya.');
      if (!m || !(+m[1] > 0)) return Promise.resolve(null);                 // not an amount: an ordinary message
      return lock(async () => { const d = await load(), t = d.tasks.find(x => x.id === w.id); return t ? spend(t, w.exp, +m[1], (m[2] || t.title).slice(0, 200)) : null; });
    }
    if (raw === '0') return Promise.resolve('👍 Theek hai.');
    return lock(async () => {
      const d = await load(), t = d.tasks.find(x => x.id === w.id); if (!t || !t.cyc || t.cyc.done) return null;
      t.cyc.why = raw.slice(0, 200); await store(d);
      if (t.link === 'work') await record(t, false, t.cyc.why);
      await tell(d, t, '❌ *Task nahi hua*\n\n' + who(t) + '📌 ' + t.title + '\n💬 ' + t.cyc.why);
      return '📝 Wajah likh li.';
    });
  }

  /* "flow Niki report roz 10 baje" (typed or voice note), from the admin only */
  const WD = [/\b(sunday|sun|ravivar|itwar)\b/i, /\b(monday|mon|somvar|somwar)\b/i, /\b(tuesday|tue|mangalvar|mangalwar)\b/i, /\b(wednesday|wed|budhvar|budhwar)\b/i, /\b(thursday|thu|guruvar|guruwar|veervar)\b/i, /\b(friday|fri|shukravar|shukrawar)\b/i, /\b(saturday|sat|shanivar|shaniwar)\b/i];
  function parseCmd(line, list) {
    let s = ' ' + line.replace(/^(flow|फ्लो)\b[\s:,-]*/i, '') + ' ';
    const t = { freq: '', time: '', days: [], repeat: 30, note: '', user: '', to: '' };
    const take = re => { const m = re.exec(s); if (m) s = s.slice(0, m.index) + ' ' + s.slice(m.index + m[0].length); return m; };
    let m = take(/\b(?:\+?91[\s-]?)?([6-9]\d{9})\b(?:\s*(?:par|pe|number))?/i); if (m) t.to = m[1];
    for (const u of list.filter(x => x.id !== 'ADMIN')) {
      const nm = u.name.trim().split(/\s+/)[0].replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      if (nm && take(new RegExp('\\b' + nm + '\\b(?:\\s+(?:ko|ka|ke liye)\\b)?', 'i'))) { t.user = u.id; break; }
    }
    if ((m = take(/\bhar\s+(\d{1,2})\s*(?:ghante|ghanta|hours?)(?:\s+me)?\b/i))) { t.freq = 'hourly'; t.every = +m[1]; t.days = [0, 1, 2, 3, 4, 5, 6]; t.end = '18:00'; }
    else if ((m = take(/\bhar\s+mahine\s+(\d{1,2})(?:\s*(?:tarikh|tareekh))?(?:\s+ko)?\b/i))) { t.freq = 'monthly'; t.dom = +m[1]; }
    else if (take(/\b(?:roz|daily|har\s+din|every\s*day)\b/i)) t.freq = 'daily';
    else { WD.forEach((re, i) => { if (take(re)) t.days.push(i); }); if (t.days.length) { t.freq = 'weekly'; take(/\b(?:weekly|har)\b/i); } }
    if (!t.freq) {
      t.freq = 'once'; let day = Math.floor(nowM() / DAY);
      if ((m = take(/\b(\d{1,2})[\/-](\d{1,2})(?:[\/-](\d{4}))?\b/))) { const y = m[3] || new Date(day * DAY * 60000).getUTCFullYear(); t.date = y + '-' + String(m[2]).padStart(2, '0') + '-' + String(m[1]).padStart(2, '0'); }
      else { if (take(/\bparso\b/i)) day += 2; else if (take(/\b(?:kal|tomorrow)\b/i)) day += 1; else take(/\b(?:aaj|today)\b/i); t.date = new Date(day * DAY * 60000).toISOString().slice(0, 10); }
    }
    m = take(/\b(?:(subah|savere|dopahar|shaam|sham|raat)\s+)?(\d{1,2})(?:[:.](\d{2}))?\s*(baje|bje|am|pm)\b/i) || take(/\b(?:(subah|savere|dopahar|shaam|sham|raat)\s+)?(\d{1,2})[:.](\d{2})\b/i);
    if (m) {
      let h = +m[2]; const part = (m[1] || '').toLowerCase(), ap = (m[4] || '').toLowerCase();
      if (ap === 'pm' || /shaam|sham/.test(part)) { if (h < 12) h += 12; }
      else if (ap === 'am' || /subah|savere/.test(part)) { if (h === 12) h = 0; }
      else if (part === 'raat') { if (h === 12) h = 0; else if (h >= 6) h += 12; }
      else if (part === 'dopahar') { if (h < 6) h += 12; }
      else if ((ap === 'baje' || ap === 'bje') && h >= 1 && h <= 6) h += 12;   // "5 baje" with nothing else = evening
      t.time = String(h).padStart(2, '0') + ':' + (m[3] || '00');
    }
    t.title = s.replace(/\s+/g, ' ').trim().replace(/^(?:ko|ka|ke liye)\s+/i, '').replace(/\s+(?:ko|par|pe|at)$/i, '');
    return t;
  }
  function command(raw, from, self) {
    return lock(async () => {
      const d = await load();
      if (!self && !same(from, await adminNo(d))) return null;               // only the admin adds tasks
      const rest = raw.replace(/^(flow|फ्लो)\b[\s:,-]*/i, '').trim();
      if (/^list$/i.test(rest)) return d.tasks.length ? '🔁 *Flow tasks*\n\n' + d.tasks.map((t, i) => (i + 1) + '. ' + (t.userName ? t.userName + ' — ' : '') + t.title + ' · ' + (t.time || '') + (t.cyc && t.cyc.done ? ' ✅' : t.cyc ? ' ⏳' : '')).join('\n') : 'Abhi koi task nahi hai.';
      const help = '🔁 *Flow*\nAise likho:\n• flow Niki report roz 10 baje\n• flow bill bharna kal shaam 5 baje\n• flow stock check monday 11:30\n• flow paani peena har 2 ghante 9 baje\n• flow list';
      if (!rest || /^help$/i.test(rest)) return help;
      try {
        const t = parseCmd(raw, await users());
        if (!t.time) return '❌ Time samajh nahi aaya.\n\n' + help;
        const s = await saveTask(d, t);
        await store(d);
        const kab = { once: s.date.split('-').reverse().join('-'), daily: 'Roz', weekly: s.days.map(i => ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][i]).join(', '), monthly: 'Har mahine ' + s.dom + ' tarikh', hourly: 'Har ' + s.every + ' ghante (18:00 tak)' }[s.freq];
        return '✅ *Flow task ban gaya*\n\n📌 ' + s.title + '\n' + who(s) + '🗓 ' + kab + ' · ' + s.time + (s.to ? '\n📲 ' + s.to : '') + (s.link ? '\n🔗 ' + LINKS[s.link] + ' me record hoga' : '') + '\n\n_Galat ho to app me Profile → Flow se badlo._';
      } catch (e) { return '❌ ' + ((e && e.message) || e); }
    });
  }

  function clean(x) {
    const t = { title: String(x.title || '').trim().slice(0, 100), note: String(x.note || '').trim().slice(0, 300), freq: ['once', 'daily', 'weekly', 'monthly', 'hourly'].includes(x.freq) ? x.freq : 'daily',
      time: String(x.time || ''), onNo: x.onNo === 'repeat' ? 'repeat' : 'stop', date: '', dom: 0, days: [], every: 0, end: '', repeat: Math.min(1440, Math.max(5, Math.round(+x.repeat) || 30)) };
    if (!t.title) fail('Task ka naam likho.');
    if (hmM(t.time) < 0) fail('Time chuno.');
    if (t.freq === 'once') { if (isNaN(dateD(x.date))) fail('Date chuno.'); t.date = x.date; }
    if (t.freq === 'monthly') t.dom = Math.min(31, Math.max(1, Math.round(+x.dom) || 1));
    if (t.freq === 'weekly' || t.freq === 'hourly') { t.days = [...new Set((x.days || []).map(Number))].filter(v => v >= 0 && v <= 6); if (!t.days.length) fail('Kam se kam ek din chuno.'); }
    if (t.freq === 'hourly') { t.every = Math.min(12, Math.max(1, Math.round(+x.every) || 1)); t.end = hmM(x.end) >= 0 ? x.end : '23:59'; if (hmM(t.end) < hmM(t.time)) fail('"Kab tak" wala time shuru ke time ke baad ka hona chahiye.'); }
    return t;
  }
  async function saveTask(d, input) {
    const n = nowM();
    let t = clean(input), old = d.tasks.find(x => x.id === input.id);
    if (t.freq === 'once' && dateD(t.date) * DAY + hmM(t.time) < n) fail('Ye time nikal chuka hai. Aage ka time chuno.');
    const x = input; t.user = ''; t.userName = ''; t.to = full(x.to);
    if (x.user) {
      const u = (await users()).find(v => v.id === x.user); if (!u) fail('Ye user nahi mila.');
      t.user = u.id; t.userName = u.name; t.to = t.to || u.wa;
      if (!t.to) fail(u.name + ' ka number saved nahi hai. "Kis number par" me number likho.');
    }
    t.link = input.link === undefined || input.link === 'auto' ? autoLink(t.title) : (LINKS[input.link] ? input.link : '');
    t.emp = ''; t.cat = String(input.cat || '').slice(0, 60);
    if (t.link === 'att') {
      const emps = (await choices()).emps, first = t.userName.trim().split(/\s+/)[0].toLowerCase();
      const e = emps.find(v => v.id === input.emp) || (t.user ? emps.find(v => first && String(v.name).toLowerCase().split(/\s+/).includes(first)) : null)
        || (!t.user ? await withWb(() => { G.buildCtx_('ADMIN'); return G.readEmployees_()[0]; }) : null);
      if (!e) fail('Attendance ke liye "Employee" chuno (app me Profile → Flow).');
      t.emp = e.id;
    }
    if (t.to && (t.to.length < 11 || t.to.length > 15)) fail('Number galat hai. 10 digit ka mobile number likho.');
    if (old) {
      const newTo = (old.to || '') !== t.to;
      const moved = ['freq', 'time', 'date', 'dom', 'days', 'every', 'end'].some(k => JSON.stringify(old[k]) !== JSON.stringify(t[k]));
      Object.assign(old, t); t = old; if (moved) { old.since = n; old.cyc = null; old.on = true; delete old.mute; }
      else if (newTo && old.cyc && !old.cyc.done) Object.assign(old.cyc, { n: 0, last: 0, mids: [], to: '' });   // pending round goes to the new number
    } else {
      if (d.tasks.length >= 40) fail('Zyada se zyada 40 task.');
      d.tasks.push(t = Object.assign({ id: 'f' + now().toString(36) + Math.random().toString(36).slice(2, 6), on: true, since: n, cyc: null, hist: [] }, t));
    }
    return t;
  }

  const view = async d => { let def = '', list = []; try { def = String((await defTo()) || ''); } catch (e) {} try { list = await users(); } catch (e) { warn('Flow users', e && e.message); } let ch = { emps: [], cats: [] }; try { ch = await choices(); } catch (e) { warn('Flow choices', e && e.message); } return { ok: true, tasks: d.tasks, cfg: d.cfg, def, users: list, emps: ch.emps, cats: ch.cats, wa: !!WA.isOpen('ADMIN') }; };

  async function route(r) {
    const uid = globalThis.checkToken_(r.token); if (!uid) globalThis.fail_('Session expired. Please log in again.', 'AUTH');
    if (uid !== 'ADMIN') globalThis.fail_('Flow sirf main admin use kar sakta hai.', 'PERM');
    if (r.action === 'flowTest') {
      const d = await load(), to = digits(d.cfg.to || (await defTo()));
      if (!to) fail('Pehle WhatsApp number save karo.');
      await WA.sendText('ADMIN', to, '✅ *Flow test*\nAlerts isi number par aayenge.');
      return { ok: true, to };
    }
    return lock(async () => {
      const d = await load(), n = nowM();
      if (r.action === 'flowGet') return view(d);
      if (r.action === 'flowCfg') {
        const c = r.cfg || {}, to = digits(c.to);
        if (to && (to.length < 10 || to.length > 15)) fail('Number galat hai.');
        d.cfg = { to: to.length === 10 ? '91' + to : to, qFrom: hmM(c.qFrom) < 0 ? '' : c.qFrom, qTo: hmM(c.qTo) < 0 ? '' : c.qTo, done: c.done !== false, esc: Math.min(20, Math.max(0, Math.round(+c.esc) || 0)), sum: hmM(c.sum) < 0 ? '' : c.sum };
      } else if (r.action === 'flowSave') {
        await saveTask(d, r.task || {});
      } else {
        const t = d.tasks.find(x => x.id === r.id); if (!t) fail('Task nahi mila.');
        if (r.action === 'flowDelete') d.tasks = d.tasks.filter(x => x !== t);
        if (r.action === 'flowToggle') { t.on = !t.on; if (t.on) { t.since = n; t.cyc = null; delete t.mute; } }
        if (r.action === 'flowDone' && t.cyc && !t.cyc.done) { t.cyc.done = 1; log(t, t.cyc.slot, 1, n); if (t.freq === 'once') t.on = false; await record(t, true); }
      }
      await store(d);
      return view(d);
    });
  }

  const timer = setInterval(() => tick().catch(e => warn('Flow', e && e.message)), 60000); if (timer.unref) timer.unref();
  return { actions: ACTIONS, route, reply, tick, slotOf };
};
