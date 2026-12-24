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
  const alertText = (t, c) => (c.n ? '🔁 *Reminder ' + (c.n + 1) + '*' : '🔔 *Flow alert*') + (t.userName ? '\n\n👤 ' + t.userName : '') + '\n\n📌 *' + t.title + '*' + (t.note ? '\n📝 ' + t.note : '') + '\n🕒 ' + fmt(c.slot)
    + '\n\n*Kya task complete hua?*\n1️⃣ Haan\n2️⃣ Nahi\n\n_1 ya 2 bhejo. Ek se zyada task pending hon to is message ko Reply karke bhejo._';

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
        if (c.n && (n - c.last < t.repeat || quiet(d.cfg, n))) continue;
        const to = full(t.to || d.cfg.to || def); if (!to) continue;
        try {
          const mid = await WA.sendText('ADMIN', to, alertText(t, c));
          c.n++; c.last = n; c.to = to; if (typeof mid === 'string') c.mids = (c.mids || []).concat(mid).slice(-8);
          dirty = true; await store(d);                                      // saved at once, so a restart never sends it twice
          await new Promise(r => setTimeout(r, 1500));
        } catch (e) { warn('Flow WhatsApp alert', e && e.message); break; }  // not sent: tried again next minute
      }
      if (dirty) await store(d);
    });
  }

  /* an incoming "1" / "2": returns the answer to send, or null when the message is not about Flow */
  function reply({ from, text, quoted, menuOpen }) {
    const m = /^(1|2|yes|no|haan|han|nahi|done)$/i.exec(String(text || '').trim()); if (!m) return Promise.resolve(null);
    const word = m[1].toLowerCase(), digit = word === '1' || word === '2';
    if (!quoted && (menuOpen || !digit)) return Promise.resolve(null);       // a menu chat is open: the number belongs to the menu
    return lock(async () => {
      const d = await load(), n = nowM();
      let t = quoted ? d.tasks.find(x => x.cyc && (x.cyc.mids || []).includes(quoted)) : null;
      if (!t && quoted) return null;                                         // reply to some other message (approval, new-message alert...)
      const open = d.tasks.filter(x => x.on && x.cyc && !x.cyc.done && x.cyc.n && same(x.cyc.to, from));
      if (!t) t = open.sort((a, b) => b.cyc.last - a.cyc.last)[0];
      if (!t) return null;
      if (t.cyc.done) return 'ℹ️ *' + t.title + '* pehle hi complete mark hai.';
      const yes = ['1', 'yes', 'haan', 'han', 'done'].includes(word), left = open.filter(x => x.id !== t.id).length;
      if (yes) { t.cyc.done = 1; log(t, t.cyc.slot, 1, n); if (t.freq === 'once') t.on = false; } else t.cyc.last = n;
      await store(d);
      return (yes ? '✅ *' + t.title + '* complete mark ho gaya.' + (t.freq === 'once' ? '' : ' Agli baar apne time par alert aayega.')
        : '⏳ Theek hai. *' + t.title + '* ka alert ' + t.repeat + ' minute baad dobara aayega.') + (left ? '\n\n📋 Aur ' + left + ' task pending hain.' : '');
    });
  }

  function clean(x) {
    const t = { title: String(x.title || '').trim().slice(0, 100), note: String(x.note || '').trim().slice(0, 300), freq: ['once', 'daily', 'weekly', 'monthly', 'hourly'].includes(x.freq) ? x.freq : 'daily',
      time: String(x.time || ''), date: '', dom: 0, days: [], every: 0, end: '', repeat: Math.min(1440, Math.max(5, Math.round(+x.repeat) || 30)) };
    if (!t.title) fail('Task ka naam likho.');
    if (hmM(t.time) < 0) fail('Time chuno.');
    if (t.freq === 'once') { if (isNaN(dateD(x.date))) fail('Date chuno.'); t.date = x.date; }
    if (t.freq === 'monthly') t.dom = Math.min(31, Math.max(1, Math.round(+x.dom) || 1));
    if (t.freq === 'weekly' || t.freq === 'hourly') { t.days = [...new Set((x.days || []).map(Number))].filter(v => v >= 0 && v <= 6); if (!t.days.length) fail('Kam se kam ek din chuno.'); }
    if (t.freq === 'hourly') { t.every = Math.min(12, Math.max(1, Math.round(+x.every) || 1)); t.end = hmM(x.end) >= 0 ? x.end : '23:59'; if (hmM(t.end) < hmM(t.time)) fail('"Kab tak" wala time shuru ke time ke baad ka hona chahiye.'); }
    return t;
  }
  const view = async d => { let def = '', list = []; try { def = String((await defTo()) || ''); } catch (e) {} try { list = await users(); } catch (e) { warn('Flow users', e && e.message); } return { ok: true, tasks: d.tasks, cfg: d.cfg, def, users: list, wa: !!WA.isOpen('ADMIN') }; };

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
        d.cfg = { to: to.length === 10 ? '91' + to : to, qFrom: hmM(c.qFrom) < 0 ? '' : c.qFrom, qTo: hmM(c.qTo) < 0 ? '' : c.qTo };
      } else if (r.action === 'flowSave') {
        const t = clean(r.task || {}), old = d.tasks.find(x => x.id === (r.task || {}).id);
        if (t.freq === 'once' && dateD(t.date) * DAY + hmM(t.time) < n) fail('Ye time nikal chuka hai. Aage ka time chuno.');
        const x = r.task || {}; t.user = ''; t.userName = ''; t.to = full(x.to);
        if (x.user) {
          const u = (await users()).find(v => v.id === x.user); if (!u) fail('Ye user nahi mila.');
          t.user = u.id; t.userName = u.name; t.to = t.to || u.wa;
          if (!t.to) fail(u.name + ' ka number saved nahi hai. "Kis number par" me number likho.');
        }
        if (t.to && (t.to.length < 11 || t.to.length > 15)) fail('Number galat hai. 10 digit ka mobile number likho.');
        if (old) {
          const newTo = (old.to || '') !== t.to;
          const moved = ['freq', 'time', 'date', 'dom', 'days', 'every', 'end'].some(k => JSON.stringify(old[k]) !== JSON.stringify(t[k]));
          Object.assign(old, t); if (moved) { old.since = n; old.cyc = null; old.on = true; }
          else if (newTo && old.cyc && !old.cyc.done) Object.assign(old.cyc, { n: 0, last: 0, mids: [], to: '' });   // pending round goes to the new number
        } else {
          if (d.tasks.length >= 40) fail('Zyada se zyada 40 task.');
          d.tasks.push(Object.assign({ id: 'f' + now().toString(36) + Math.random().toString(36).slice(2, 6), on: true, since: n, cyc: null, hist: [] }, t));
        }
      } else {
        const t = d.tasks.find(x => x.id === r.id); if (!t) fail('Task nahi mila.');
        if (r.action === 'flowDelete') d.tasks = d.tasks.filter(x => x !== t);
        if (r.action === 'flowToggle') { t.on = !t.on; if (t.on) { t.since = n; t.cyc = null; } }
        if (r.action === 'flowDone' && t.cyc && !t.cyc.done) { t.cyc.done = 1; log(t, t.cyc.slot, 1, n); if (t.freq === 'once') t.on = false; }
      }
      await store(d);
      return view(d);
    });
  }

  const timer = setInterval(() => tick().catch(e => warn('Flow', e && e.message)), 60000); if (timer.unref) timer.unref();
  return { actions: ACTIONS, route, reply, tick, slotOf };
};
