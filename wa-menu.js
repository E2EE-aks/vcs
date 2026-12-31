/* WhatsApp "help" menu: 1 Record  2 PDF  3 Edit  4 Delete  5 New Entry  6 Aur tools  ->  category  ->  action. */
'use strict';
module.exports = ({ botRun, botToday, botErr }) => {
  const G = globalThis;
  const uid = () => 'r' + Date.now().toString(36) + Math.floor(Math.random() * 46656).toString(36);
  const F = (k, l, t, o) => ({ k, l, t: t || 'text', o });           // t: text | req | num | date | pick
  const nice = d => String(d || '').split('-').reverse().join('-');
  const rec = () => { let o = {}; try { o = JSON.parse(G.recGet_({}).data || '{}') || {}; } catch (e) {} o.items = o.items || []; return o; };
  const recPut = o => G.recSave_({ data: JSON.stringify(o) });
  const stk = () => { let o = {}; try { o = JSON.parse(G.stkGet_({}).data || '{}') || {}; } catch (e) {} o.v = 2; o.items = o.items || []; return o; };
  const stkPut = o => G.stkSave_({ data: JSON.stringify(o) });
  const tasks = () => { try { return JSON.parse(G.evGet_({}).tasks || '[]') || []; } catch (e) { return []; } };
  const tasksPut = l => G.evSaveTasks_({ tasks: JSON.stringify(l) });
  const row = (label, raw) => ({ id: String(raw.id), label, raw });
  const table = (sec, read, label, fields, add, upd, del) => ({ sec, list: () => read().map(x => row(label(x), x)), fields, add, upd: (x, v) => upd(Object.assign({}, x, v)), del: x => del(x) });

  /* records tab: recharge / insurance / subscription / other / petrol */
  const recKind = (name, cat) => {
    const petrol = cat === 'petrol';
    const make = (v, x) => {
      const o = rec(), it = x ? o.items.find(i => i.id === x.id) : { id: uid(), c: Date.now(), cat };
      if (!it) throw new Error('Entry nahi mili.');
      Object.assign(it, v);
      it.date = it.date || botToday().date;
      if (petrol && !(it.amt > 0)) throw new Error('Amount daalna zaroori hai.');
      if (!petrol && !(it.title && it.exp)) throw new Error('Naam aur expiry date zaroori hai.');
      if (petrol) { const rate = it.rate || (o.fuel && +o.fuel.rate) || 0; if (!(rate > 0)) throw new Error('Petrol rate daalo.'); it.rate = rate; it.ltr = Math.round(it.amt / rate * 1000) / 1000; o.fuel = Object.assign({}, o.fuel, { rate }); }
      else { it.days = Math.max(0, Math.round((Date.parse(it.exp) - Date.parse(it.date)) / 86400000)); }
      if (!x) o.items.push(it); recPut(o);
    };
    return { name, list: () => rec().items.filter(i => i.cat === cat).map(i => row(petrol ? nice(i.date) + ' ₹' + i.amt : i.title + ' (expiry ' + nice(i.exp) + ')', i)),
      fields: petrol ? [F('date', 'Date', 'date'), F('amt', 'Amount ₹', 'num'), F('rate', 'Petrol rate ₹/L', 'num'), F('note', 'Note')] : [F('title', 'Naam', 'req'), F('date', 'Start date', 'date'), F('exp', 'Expiry date', 'date'), F('note', 'Note')],
      add: v => make(v), upd: (x, v) => make(v, x), del: x => { const o = rec(); o.items = o.items.filter(i => i.id !== x.id); recPut(o); } };
  };

  const E = {
    exp: { name: '💸 Expense / Income', sec: 'exp', old: { rec: 'exp', new: 'exp', pdf: 'bill', edit: 'edt', del: 'edt' } },
    att: { name: '🗓️ Attendance', sec: 'att', old: { rec: 'att' },
      list: () => G.readEmployees_().flatMap(e => Object.entries(G.readAttendance_(G.empSheet_(e))).flatMap(([m, ds]) => Object.entries(ds).map(([d, c]) => ({ id: e.id + '|' + m + '|' + d, label: e.name + ' · ' + d + '-' + m + ' : ' + c, raw: { emp: e.id, month: +m, day: +d, code: c } })))).reverse(),
      fields: [F('code', 'Status code (P / A / H)', 'req')],
      upd: (x, v) => G.setAttendance_({ emp: x.emp, entries: [Object.assign({}, x, { code: v.code })] }),
      del: x => G.setAttendance_({ emp: x.emp, entries: [Object.assign({}, x, { code: '' })] }) },
    work: Object.assign({ name: '🛠️ Work' }, table('work', () => G.readWork_().reverse(), x => nice(x.date) + ' ' + (x.name || x.product || x.desc),
      [F('date', 'Date', 'date'), F('name', 'Naam'), F('product', 'Product'), F('number', 'Number'), F('sticker', 'Sticker'), F('desc', 'Detail')],
      v => G.addWork_(v), v => G.updateWork_(v), x => G.deleteWork_(x))),
    pet: recKind('⛽ Petrol', 'petrol'), rch: recKind('📱 Recharge', 'recharge'), ins: recKind('☂️ Insurance', 'insurance'), sub: recKind('🔁 Subscription', 'subs'), oth: recKind('📌 Other record', 'other'),
    lic: Object.assign({ name: '🛡️ LIC' }, table('lic', () => G.readLic_(), x => (x.name || '-') + ' · ' + (x.policyNo || ''),
      [F('name', 'Customer name', 'req'), F('policyNo', 'Policy number'), F('policyName', 'Policy name'), F('amount', 'Premium ₹', 'num'), F('freq', 'Mode (monthly / quarterly / half-yearly / yearly)'), F('dueDate', 'Due date', 'date'), F('nominee', 'Nominee'), F('phone', 'Phone')],
      v => G.addLic_(v), v => G.updateLic_(v), x => { if (G.CTX.role !== 'admin') throw new Error('LIC delete ke liye app me "Request delete" use karo.'); G.deleteLic_(x); })),
    vcs: { name: '📣 VCS Complaint', sec: 'vcs', list: () => G.readVcs_().reverse().map(x => row('[' + x.status + '] ' + x.title, x)),
      fields: [F('title', 'Complaint', 'req'), F('details', 'Detail')], editFields: [F('status', 'Status', 'pick', ['Open', 'Pending', 'Closed']), F('note', 'Update note')],
      add: v => G.addVcs_(v), upd: (x, v) => G.updateVcs_(Object.assign({ id: x.id, status: x.status, toId: x.toId }, v)) },
    task: { name: '✅ Everyday task', list: () => tasks().map(t => row(t.name + ' · ' + t.time, t)),
      fields: [F('name', 'Task ka naam', 'req'), F('rep', 'Repeat', 'pick', ['daily', 'weekly', 'yearly']), F('date', 'Start date', 'date'), F('time', 'Time (HH:MM)', 'req')],
      add: v => { if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(v.time)) throw new Error('Time HH:MM me likho, jaise 09:30.'); const l = tasks(); l.push(Object.assign({ id: uid().replace('r', 't'), n: l.length + 1, c: Date.now(), date: botToday().date }, v)); tasksPut(l); },
      upd: (x, v) => tasksPut(tasks().map(t => t.id === x.id ? Object.assign(t, v) : t)), del: x => tasksPut(tasks().filter(t => t.id !== x.id)),
      recFields: [F('v', 'Aaj kiya? (Y = haan, N = nahi)', 'pick', ['Y', 'N'])], mark: (x, v) => G.evMark_({ id: x.id, v: v.v, date: botToday().date }) },
    link: Object.assign({ name: '🔗 Links' }, table('link', () => G.readLink_(), x => x.name || x.link, [F('name', 'Naam', 'req'), F('type', 'Type'), F('link', 'Link')], v => G.addLink_(v), v => G.updateLink_(v), x => G.deleteLink_(x))),
    dev: Object.assign({ name: '🖥️ Devices' }, table(null, () => G.readDev_(), x => x.name, [F('name', 'Device naam', 'req')], v => G.addDevice_(v), v => G.updateDevice_(v), x => G.deleteDevice_(x))),
    lga: Object.assign({ name: '🏦 Ledger account' }, table('exp', () => G.readLgAccounts_(), x => x.name + ' (' + x.type + ')', [F('name', 'Account naam', 'req'), F('type', 'Type (Bank / Person / FD / Other)'), F('opening', 'Opening balance', 'num')], v => G.saveLgAccount_(v), v => G.saveLgAccount_(v), x => G.deleteLgAccount_(x))),
    stk: { name: '📦 Stock', list: () => stk().items.map((a, i) => ({ id: String(i), label: a[0] + (a[2] ? ' ' + a[2] : '') + ' : ' + a[1], raw: { i, name: a[0], qty: a[1], product: a[2] || '' } })),
      fields: [F('name', 'Item naam / INS', 'req'), F('qty', 'Quantity', 'num'), F('product', 'Product naam')],
      add: v => { const o = stk(); o.items.push([v.name, v.qty || 0, v.product || '']); stkPut(o); },
      upd: (x, v) => { const o = stk(), n = Object.assign({}, x, v), a = o.items[x.i]; o.items[x.i] = a[3] ? [n.name, n.qty, n.product, a[3]] : [n.name, n.qty, n.product]; stkPut(o); },
      del: x => { const o = stk(); o.items.splice(x.i, 1); stkPut(o); } }
  };
  const OPS = [['rec', '📝 Record'], ['pdf', '📄 PDF'], ['edit', '✏️ Edit'], ['del', '🗑️ Delete'], ['new', '➕ New Entry'], ['more', '🧰 Aur tools (APK, YouTube, Train, AI…)']];
  const CATS = { rec: ['exp', 'att', 'work', 'pet', 'rch', 'ins', 'sub', 'oth', 'task', 'lic', 'vcs'], new: ['exp', 'work', 'pet', 'rch', 'ins', 'sub', 'oth', 'task', 'lic', 'vcs', 'link', 'dev', 'lga', 'stk'],
    pdf: Object.keys(E), edit: Object.keys(E), del: Object.keys(E) };
  const can = (op, e) => e.old && e.old[op] ? true : op === 'pdf' ? !!e.list : op === 'edit' ? !!e.upd : op === 'del' ? !!e.del : !!(e.add || e.mark);
  const writes = op => op !== 'pdf';

  function pdf(title, lines) {                                          // simple text PDF, 55 lines per page
    const esc = x => String(x).replace(/₹/g, 'Rs.').replace(/[^\x20-\x7E]/g, '?').replace(/([\\()])/g, '\\$1').slice(0, 95);
    const pages = []; for (let i = 0; i < lines.length || !i; i += 55) pages.push(lines.slice(i, i + 55));
    const obj = ['<</Type/Catalog/Pages 2 0 R>>', '<</Type/Pages/Count ' + pages.length + '/Kids[' + pages.map((p, i) => (4 + i * 2) + ' 0 R').join(' ') + ']>>', '<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>'];
    pages.forEach((p, i) => { const c = 'BT /F1 15 Tf 40 800 Td (' + esc(title) + ') Tj /F1 10 Tf 0 -14 TD ' + p.map(l => '0 -12 TD (' + esc(l) + ') Tj').join(' ') + ' ET';
      obj.push('<</Type/Page/Parent 2 0 R/MediaBox[0 0 595 842]/Resources<</Font<</F1 3 0 R>>>>/Contents ' + (5 + i * 2) + ' 0 R>>', '<</Length ' + c.length + '>>stream\n' + c + '\nendstream'); });
    let out = '%PDF-1.4\n'; const at = obj.map((o, i) => { const n = out.length; out += (i + 1) + ' 0 obj' + o + 'endobj\n'; return n; });
    const x = out.length; out += 'xref\n0 ' + (obj.length + 1) + '\n0000000000 65535 f \n' + at.map(n => String(n).padStart(10, '0') + ' 00000 n \n').join('');
    return Buffer.from(out + 'trailer<</Size ' + (obj.length + 1) + '/Root 1 0 R>>\nstartxref\n' + x + '\n%%EOF', 'latin1');
  }

  const numbered = l => l.map((x, i) => (i + 1) + '. ' + x).join('\n');
  const prompt = f => '✍️ *' + f.l + '*' + (f.t === 'pick' ? '\n' + numbered(f.o) : f.t === 'date' ? '\n(aaj, ya DD-MM-YYYY)' : '') + (f.t === 'req' || f.t === 'pick' ? '' : '\n_- = chhodo_') + '\n_0 = cancel_';
  function parse(f, t) {                                                // -> value, undefined = skip, null = wrong
    if (f.t === 'pick') return f.o[Number(t) - 1] || f.o.find(x => x.toLowerCase() === t.toLowerCase()) || null;
    if (t === '-') return f.t === 'req' ? null : undefined;
    if (f.t === 'num') { const n = Number(t.replace(/[,₹\s]/g, '')); return n >= 0 ? n : null; }
    if (f.t === 'date') { if (/^(aaj|today)$/i.test(t)) return botToday().date; const m = /^(\d{1,2})[-\/.](\d{1,2})[-\/.](\d{4})$/.exec(t); if (!m) return null;
      const d = m[3] + '-' + m[2].padStart(2, '0') + '-' + m[1].padStart(2, '0'), x = new Date(d + 'T00:00:00Z'); return !isNaN(x) && x.toISOString().slice(0, 10) === d ? d : null; }
    return t;
  }

  /* c = chat state; returns after sending. h = { say, ask, end, old(key), more() } */
  async function step(c, low, t, acc, h) {
    const run = (fn, e, write) => botRun(fn, acc, e.sec, write);
    const list = (title, items) => h.ask(c, title + '\n\n' + numbered(items) + '\n\n_Number bhejo · 0 = cancel_');
    const done = m => { h.end(); return h.say(m + '\n\n_Menu ke liye *help* bhejo._'); };
    const n = /^\d+$/.test(low) ? Number(low) : 0;
    const fieldStep = () => h.ask(c, prompt(c.fields[c.i]));
    try {
      if (c.at5 === 'op') {
        const op = OPS[n - 1] && OPS[n - 1][0]; if (!op) return;
        if (op === 'more') return h.more();
        const me = await botRun(a => a, acc), perms = me.perms || {}, flag = { rec: 'a', new: 'a', edit: 'e', del: 'd', pdf: 'v' }[op];
        c.op = op; c.cats = CATS[op].filter(k => can(op, E[k]) && ((me.ua || {})[E[k].sec] || {})[flag] !== false && (!E[k].sec || perms[E[k].sec] === 'edit' || (!writes(op) && perms[E[k].sec] === 'view')));
        if (!c.cats.length) return done('Is account me iske liye permission nahi hai.');
        c.at5 = 'cat'; return list('*' + OPS[n - 1][1] + '* — kis ka?', c.cats.map(k => E[k].name));
      }
      if (c.at5 === 'cat') {
        const e = E[c.cats[n - 1]]; if (!e) return;
        c.k = c.cats[n - 1];
        if (e.old && e.old[c.op]) return h.old(e.old[c.op]);
        if (c.op === 'new' || (c.op === 'rec' && !e.mark)) { c.at5 = 'form'; c.fields = e.fields; c.i = 0; c.v = {}; return fieldStep(); }
        const items = await run(() => e.list(), e, false);
        if (!items.length) return done('Abhi ' + e.name + ' me koi entry nahi hai.');
        if (c.op === 'pdf') { const buf = pdf(e.name.replace(/^\S+\s/, '') + ' - ' + nice(botToday().date), items.map((x, i) => (i + 1) + '. ' + x.label)); h.end(); return h.file(buf, c.k + '-' + botToday().date + '.pdf', '📄 ' + e.name + ' — ' + items.length + ' entries'); }
        c.items = items; c.off = 0; c.at5 = 'item';
      }
      const e = E[c.k];
      if (c.at5 === 'item') {
        const pick = c.shown && c.items[c.off + n - 1];
        if (c.shown && low === '99' && c.off + 20 < c.items.length) c.off += 20;
        else if (c.shown) {
          if (!pick || n > 20) return;
          c.pick = pick;
          if (c.op === 'del') { c.at5 = 'sure'; return h.ask(c, '🗑️ Delete karein?\n*' + pick.label + '*\n\n1. Haan\n2. Nahi'); }
          if (c.op === 'rec') { c.at5 = 'form'; c.fields = e.recFields; c.i = 0; c.v = {}; return fieldStep(); }
          c.at5 = 'field'; c.ef = e.editFields || e.fields; return list('✏️ *' + pick.label + '*\nKya badalna hai?', c.ef.map(f => f.l));
        }
        c.shown = true;
        return list(e.name + ' — chuno' + (c.off + 20 < c.items.length ? ' (99 = aur dikhao)' : ''), c.items.slice(c.off, c.off + 20).map(x => x.label));
      }
      if (c.at5 === 'field') { const f = c.ef[n - 1]; if (!f) return; c.at5 = 'form'; c.fields = [f]; c.i = 0; c.v = {}; return fieldStep(); }
      const fresh = () => { const x = e.list().find(y => y.id === c.pick.id && y.label === c.pick.label); if (!x) throw new Error('Entry badal gayi hai, dobara chuno.'); return x.raw; };
      if (c.at5 === 'sure') {
        if (low === '2') return done('👍 Delete nahi kiya.');
        if (low !== '1') return;
        await run(() => e.del(fresh()), e, true); return done('🗑️ *Delete ho gaya*\n' + c.pick.label);
      }
      if (c.at5 === 'form') {
        const f = c.fields[c.i], val = parse(f, t); if (val === null || !t) return h.say(prompt(f));
        if (val !== undefined) c.v[f.k] = val;
        if (++c.i < c.fields.length) return fieldStep();
        await run(() => c.op === 'edit' ? e.upd(fresh(), c.v) : c.op === 'rec' && e.mark ? e.mark(fresh(), c.v) : e.add(Object.assign({}, c.v)), e, true);
        return done('✅ *Save ho gaya* — ' + e.name);
      }
    } catch (err) { return done('❌ ' + botErr(err)); }
  }
  const start = () => ({ step: 'm5', at5: 'op', at: Date.now() });
  const text = name => '👋 *Welcome' + (name ? ', ' + name : '') + '!*\n\n' + numbered(OPS.map(o => o[1])) + '\n\n_Number bhejo · 0 = cancel_';
  return { start, step, text };
};
