'use strict';
/* KS · Automation (Profile > Automation), sirf main admin:
   1) Fix kharche: har mahine chuni hui tareekh ko expense apne aap add.
   2) Website down alert: har 5 minute check; lagatar 2 baar fail = WhatsApp alert, wapas chalu hone par bhi.
   Data sheet property AUTO_ADMIN me. Time IST. */
module.exports = function ({ warn, withWb, WA, defTo, now = Date.now, get = fetch }) {
  const ACTIONS = new Set(['autoGet', 'autoSave', 'autoTest']), KEY = 'AUTO_ADMIN';
  const P = () => globalThis.PropertiesService.getScriptProperties();
  const fail = m => globalThis.fail_(m, 'AUTO');
  const parse = () => { let d = null; try { d = JSON.parse(P().getProperty(KEY) || 'null'); } catch (e) {} d = d || {}; d.fix = d.fix || []; d.sites = d.sites || []; d.down = d.down || {}; d.to = d.to || ''; return d; };
  const save = d => P().setProperty(KEY, JSON.stringify(d));
  const ist = () => new Date(now() + 330 * 60000).toISOString().slice(0, 10);
  const dueDay = (day, date) => Math.min(day, new Date(Date.UTC(+date.slice(0, 4), +date.slice(5, 7), 0)).getUTCDate());   // 31 wali entry chhote mahine me aakhri din
  const asAdmin = () => { const a = globalThis.getAccount_('ADMIN', globalThis.readSettings_().values); globalThis.buildCtx_(a.id); };
  const send = async (d, text) => {
    let to = d.to || String((await defTo()) || ''); to = to.replace(/\D/g, ''); if (to.length === 10) to = '91' + to;
    if (!to) throw new Error('WhatsApp number set nahi hai');
    await WA.sendText('ADMIN', to, text);
  };

  async function fixed() {
    const added = await withWb(() => {
      const d = parse(), date = ist(), month = date.slice(0, 7), out = [];
      const due = d.fix.filter(f => f.last !== month && +date.slice(8) >= dueDay(f.day, date));
      if (!due.length) return { d, out };
      asAdmin();
      due.forEach(f => {
        try { globalThis.addExpense_({ date, category: f.category, amount: f.amount, note: (f.name + ' (auto)').slice(0, 300) }); f.last = month; out.push('• ' + f.name + ' — ₹' + f.amount); }
        catch (e) { warn('Auto expense ' + f.name, e && e.message); }
      });
      save(d); return { d, out };
    });
    if (added.out.length) await send(added.d, '💸 *Fix kharche add ho gaye*\n' + added.out.join('\n')).catch(e => warn('Auto expense msg', e.message));
  }

  const fails = {};
  const up = async url => { try { const r = await get(url, { signal: AbortSignal.timeout(20000), redirect: 'follow' }); return r.status < 500 && r.status !== 404; } catch (e) { return false; } };
  async function sites() {
    const d = await withWb(() => parse());
    for (const url of d.sites) {
      const ok = await up(url); fails[url] = ok ? 0 : (fails[url] || 0) + 1;
      const was = !!d.down[url];
      if ((!ok && (was || fails[url] < 2)) || (ok && !was)) continue;
      try {
        await send(d, (ok ? '✅ *Website wapas chalu*' : '🔴 *Website down hai*') + '\n' + url);
        await withWb(() => { const x = parse(); if (ok) delete x.down[url]; else x.down[url] = now(); save(x); });   // message gaya tabhi yaad rakho, warna agli baar dobara
      } catch (e) { warn('Site alert', e && e.message); }
    }
  }

  let busy = false;
  async function tick() {
    if (busy) return; busy = true;
    try { await fixed().catch(e => warn('Auto expense', e.message)); await sites().catch(e => warn('Site check', e.message)); }
    finally { busy = false; }
  }

  async function route(r) {
    const uid = globalThis.checkToken_(r.token);
    if (!uid) globalThis.fail_('Session expired. Please log in again.', 'AUTH');
    if (uid !== 'ADMIN') globalThis.fail_('Sirf main admin use kar sakta hai.', 'PERM');
    if (r.action === 'autoTest') { const d = await withWb(() => parse()); await send(d, '✅ Automation test message'); return { ok: true }; }
    return withWb(() => {
      asAdmin();
      const d = parse(), cats = globalThis.readCategories_().filter(c => c.type !== 'Income').map(c => c.name);
      if (r.action === 'autoSave') {
        const date = ist(), old = new Map(d.fix.map(f => [f.id, f]));
        d.fix = (Array.isArray(r.fix) ? r.fix : []).slice(0, 50).map(f => {
          const day = Math.round(+f.day), amount = +f.amount, name = String(f.name || '').trim().slice(0, 80);
          if (!name || !(amount > 0) || !(day >= 1 && day <= 31) || !cats.includes(f.category)) fail('Fix kharcha adhura hai: naam, amount, tareekh (1-31) aur category bharo.');
          const o = old.get(f.id);
          // nayi entry jiski tareekh nikal chuki hai, agle mahine se shuru hogi
          const last = o ? o.last : (dueDay(day, date) < +date.slice(8) ? date.slice(0, 7) : '');
          return { id: o ? o.id : Math.random().toString(36).slice(2, 10), name, amount, day, category: f.category, last };
        });
        d.sites = (Array.isArray(r.sites) ? r.sites : []).map(s => String(s).trim()).filter(s => /^https?:\/\/\S+$/i.test(s)).slice(0, 10);
        Object.keys(d.down).forEach(u => { if (!d.sites.includes(u)) delete d.down[u]; });
        d.to = String(r.to || '').replace(/\D/g, '').slice(0, 15);
        save(d);
      }
      return { ok: true, fix: d.fix, sites: d.sites, down: Object.keys(d.down), to: d.to, cats };
    });
  }

  const timer = setInterval(() => tick().catch(e => warn('Auto', e && e.message)), 5 * 60000); if (timer.unref) timer.unref();
  return { actions: ACTIONS, route, tick };
};
