/* KS · Admin WhatsApp automation: roz ki report + commands. SIRF MAIN ADMIN.
   Data sirf admin ke number (Deploy > WhatsApp alerts) par jata hai; kisi aur ko koi jawab nahi.
   Env: REPORT_AT (default "20:00" IST), LOW_STOCK (default 5). */
'use strict';
module.exports = function ({ env = {}, warn, withWb, WA, defTo, now = Date.now }) {
  const AT = env.REPORT_AT || '20:00', LOW = Number(env.LOW_STOCK || 5);
  const P = () => globalThis.PropertiesService.getScriptProperties();
  const ten = n => String(n || '').replace(/\D/g, '').slice(-10);
  const ist = () => new Date(now() + 330 * 60000).toISOString();
  const asAdmin = () => globalThis.buildCtx_('ADMIN');
  const stock = () => { try { return JSON.parse(P().getProperty('STK_ADMIN') || 'null'); } catch (e) { return null; } };
  const line = x => '• ' + x[0] + (x[2] ? ' (' + x[2] + ')' : '') + ': *' + x[1] + '*';
  const cut = (a, n = 25) => a.slice(0, n).join('\n') + (a.length > n ? '\n…aur ' + (a.length - n) : '');
  const low = () => ((stock() || {}).items || []).filter(x => Number(x[1]) <= LOW);
  const lowText = () => { const l = low(); return l.length ? '⚠️ *Kam stock (' + l.length + ')*\n' + cut(l.map(line)) : '✅ Koi stock kam nahi'; };
  const openVcs = () => globalThis.readVcs_().filter(v => v.status !== 'Closed');
  const vcsText = () => { const l = openVcs(); return '🛠️ *Open complaints: ' + l.length + '*' + (l.length ? '\n' + cut(l.map(v => '• [' + v.id + '] ' + v.title + (v.toName ? ' → ' + v.toName : '')), 10) : ''); };

  function report() {
    asAdmin();
    const day = ist().slice(0, 10), m = +day.slice(5, 7), d = +day.slice(8, 10);
    const att = globalThis.readEmployees_().map(e => '• ' + e.name + ': ' + (((globalThis.readAttendance_(globalThis.empSheet_(e)) || {})[m] || {})[d] || 'mark nahi'));
    const exp = globalThis.readExpenses_().filter(x => x.date === day);
    const work = globalThis.readWork_().filter(x => x.date === day);
    return ['📋 *Daily report ' + day + '*', '*Attendance*\n' + (cut(att) || '—'),
      '💸 Aaj ki entries: ' + exp.length + '\n' + cut(exp.map(x => '• ' + x.category + ' ₹' + x.amount), 10),
      '🧾 Aaj ka work: ' + work.length, vcsText(), lowText()].join('\n\n');
  }

  function command(t) {
    let m;
    if (/^report$/i.test(t)) return report();
    if (/^low( stock)?$/i.test(t)) return lowText();
    if ((m = /^stock\s+(.+?)(?:\s*=\s*(\d+))?$/i.exec(t))) {
      const D = stock(); if (!D || !D.items) return '❌ Pehle website par Stock Count ek baar save karein.';
      const q = m[1].trim().toLowerCase(), all = D.items.filter(x => (x[0] + ' ' + (x[2] || '')).toLowerCase().includes(q));
      const exact = all.filter(x => String(x[0]).toLowerCase() === q), hit = exact.length ? exact : all;
      if (!hit.length) return '❌ "' + m[1] + '" nahi mila.';
      if (m[2] === undefined) return '📦 Stock\n' + cut(hit.map(line));
      if (hit.length > 1) return '❓ Ek se zyada item mile, poora naam likhein:\n' + cut(hit.map(line), 10);
      const old = hit[0][1]; hit[0][1] = Number(m[2]); P().setProperty('STK_ADMIN', JSON.stringify(D));
      return '✅ ' + hit[0][0] + ': ' + old + ' → *' + m[2] + '*' + (Number(m[2]) <= LOW ? '\n⚠️ Stock kam hai!' : '');
    }
    if (/^vcs( list)?$/i.test(t)) { asAdmin(); return vcsText(); }
    if ((m = /^vcs\s+add\s+(.+)$/i.exec(t))) { asAdmin(); return '✅ Complaint add ho gayi: ' + globalThis.addVcs_({ title: m[1] }).vcs.id; }
    if ((m = /^vcs\s+done\s+(\S+)$/i.exec(t))) { asAdmin(); const v = globalThis.readVcs_().find(x => x.id === m[1]); if (!v) return '❌ Complaint nahi mili.'; globalThis.updateVcs_({ id: v.id, toId: v.toId, status: 'Closed' }); return '✅ Complaint ' + m[1] + ' band ho gayi.'; }
    if ((m = /^lic\s+(.{2,})$/i.exec(t))) {
      asAdmin(); const q = m[1].toLowerCase(), l = globalThis.readLic_().filter(x => (x.name + ' ' + x.policyNo).toLowerCase().includes(q));
      return l.length ? '🛡️ *LIC*\n' + cut(l.map(x => '• ' + x.name + ' · ' + x.policyNo + ' · ₹' + x.amount + ' · due ' + (x.dueDate || '—')), 10) : '❌ Policy nahi mili.';
    }
    if ((m = /^ins\s+(\S+)$/i.exec(t))) {
      let raw = P().getProperty('CAT_ADMIN') || '';
      for (let i = 2; i <= 5 && raw; i++) raw += P().getProperty('CAT_ADMIN_' + i) || '';
      let it; try { it = JSON.parse(raw).items.find(x => String(x.ins).toLowerCase() === m[1].toLowerCase()); } catch (e) {}
      if (!it) return '❌ INS ' + m[1] + ' catalog me nahi mila.';
      const q = o => Object.entries(o || {}).map(([k, v]) => k + ' ' + v).join(', ') || '—';
      return '📒 *INS ' + it.ins + '* ' + (it.pn || '') + '\nWith scheme: ' + q(it.qw) + '\nWithout: ' + q(it.qn);
    }
    return null;
  }

  async function reply({ from, text, self, menuOpen }) {
    const t = String(text || '').trim();
    if (menuOpen || !/^(report|low|stock|vcs|lic|ins)\b/i.test(t)) return null;
    if (!self) { const a = ten(await defTo()); if (!a || ten(from) !== a) return null; }
    try { return await withWb(() => command(t)); }
    catch (e) { warn('Admin WA', e && e.message); return '❌ ' + String((e && e.message) || e).slice(0, 150); }
  }

  let busy = false;
  async function tick() {
    const day = ist().slice(0, 10);
    if (busy || ist().slice(11, 16) < AT || !WA().isOpen('ADMIN')) return;
    busy = true;
    try {
      const text = await withWb(() => P().getProperty('WA_REPORT_DAY') === day ? '' : report());
      let to = String((await defTo()) || '').replace(/\D/g, ''); if (to.length === 10) to = '91' + to;
      if (!text || !to) return;
      await WA().sendText('ADMIN', to, text);
      await withWb(() => P().setProperty('WA_REPORT_DAY', day));
    } finally { busy = false; }
  }
  const timer = setInterval(() => tick().catch(e => warn('Daily report', e && e.message)), 60000); if (timer.unref) timer.unref();
  return { reply, tick };
};
