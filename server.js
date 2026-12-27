'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const crypto = require('crypto');
const { Readable } = require('stream');
const { Workbook, install } = require('./gas-shim');
const live = require('./live-monitor');

function makeApp(store, env) {
  live.patchFetch();                                   // every outgoing call (Calendar, Drive, GitHub ...) shows in VCS Processing
  store = live.wrapStore(store);                       // Google Sheets reads / saves too
  live.setIntegrations([
    { id: 'sheets', name: 'Google Sheets (database)', on: true },
    { id: 'calendar', name: 'Google Calendar', on: !!(env.CAL_CLIENT_ID && env.CAL_CLIENT_SECRET && env.PUBLIC_URL) },
    { id: 'drive', name: 'Google Drive (chat media)', on: !!(env.CAL_CLIENT_ID && env.CAL_CLIENT_SECRET) },
    { id: 'gmail', name: 'Gmail (Mail tab)', on: !!(env.CAL_CLIENT_ID && env.CAL_CLIENT_SECRET && env.PUBLIC_URL) },
    { id: 'github', name: 'GitHub (Deploy / Updates)', on: !!(env.GITHUB_REPO && env.GITHUB_TOKEN) },
    { id: 'mail', name: 'E-mail (Gmail SMTP)', on: !!(env.SMTP_USER && env.SMTP_PASS) },
    { id: 'turn', name: 'Call relay (TURN)', on: !!(env.ICE_SERVERS || (env.METERED_APP && env.METERED_API_KEY)) }
  ]);
  const wb = new Workbook(store);
  const warn = (...a) => { console.warn(...a); live.sys('warn', a.join(' ')); };
  const rt = { delay: 0, mails: [], cal: [] };
  install(wb, env, rt);
  vm.runInThisContext(fs.readFileSync(path.join(__dirname, 'Code.gs'), 'utf8'), { filename: 'Code.gs' });

  // Sessions survive restarts: signed tokens instead of the Apps Script cache.
  const secret = env.TOKEN_SECRET || crypto.createHash('sha256').update('tok:' + (env.GOOGLE_PRIVATE_KEY || env.SHEET_ID || 'dev')).digest('hex');
  const sign = p => crypto.createHmac('sha256', secret).update(p).digest('hex');
  const revoked = new Set();
  // Token = uid | version | hard-expiry (10 years = never) | random | issued-at.  How long it really lasts is the user's own limit
  // (set by an admin, default 6 h) and is checked on every request, so changing the limit works at once on phones already signed in.
  globalThis.newToken_ = function (uid) {
    const now = Date.now();
    const p = uid + '|' + getVersion_(uid) + '|' + (now + 3650 * 86400000) + '|' + crypto.randomBytes(6).toString('hex') + '|' + now;
    return Buffer.from(p).toString('base64url') + '.' + sign(p);
  };
  globalThis.checkToken_ = function (t) {
    if (!t || String(t).indexOf('.') < 0) return '';
    const [b, s] = String(t).split('.');
    const p = Buffer.from(b, 'base64url').toString();
    const good = sign(p);
    if (s.length !== good.length || !crypto.timingSafeEqual(Buffer.from(s), Buffer.from(good))) return '';
    if (revoked.has(t)) return '';
    const [uid, ver, exp, , iss] = p.split('|');
    const issued = Number(iss) || (Number(exp) - TOKEN_TTL * 1000);          // tokens made before this update carried the old 6 h expiry
    // No automatic sign-out: a phone stays signed in until the user taps Log out (or an admin signs them out / blocks the account).
    // Just after the server wakes up the sheet is not loaded yet, so the saved session version cannot be read. Judging it then
    // would sign everybody out after every sleep (Render free sleeps after 15 min). The signature + expiry are already checked.
    if (!wb.loadedAt) return Number(exp) > Date.now() ? uid : '';
    return (Number(exp) > Date.now() && ver === getVersion_(uid)) ? uid : '';
  };

  // ---------- Google Calendar (per-user OAuth; refresh tokens encrypted in the sheet) ----------
  const REFRESH = Number(env.REFRESH_SECONDS || 300) * 1000;   // whole-sheet reload interval (was 20 s: every poll after 20 s idle re-downloaded ALL sheets = slow). All app writes go through this server's memory, so 5 min is safe.
  const calKey = crypto.createHash('sha256').update('cal:' + secret).digest();
  const enc = t => { const iv = crypto.randomBytes(12), c = crypto.createCipheriv('aes-256-gcm', calKey, iv);
    const ct = Buffer.concat([c.update(String(t), 'utf8'), c.final()]); return Buffer.concat([iv, c.getAuthTag(), ct]).toString('base64url'); };
  const dec = t => { try { const b = Buffer.from(String(t), 'base64url'), d = crypto.createDecipheriv('aes-256-gcm', calKey, b.subarray(0, 12));
    d.setAuthTag(b.subarray(12, 28)); return Buffer.concat([d.update(b.subarray(28)), d.final()]).toString('utf8'); } catch (e) { return ''; } };
  globalThis.ksEnc_ = enc; globalThis.ksDec_ = dec;      // Code.gs uses these to keep Links unreadable in the Google Sheet
  const publicUrl = String(env.PUBLIC_URL || '').replace(/\/+$/, '');
  globalThis.CAL_CFG_ = { clientId: env.CAL_CLIENT_ID || '', redirect: publicUrl + '/oauth/google/callback',
    ready: !!(env.CAL_CLIENT_ID && env.CAL_CLIENT_SECRET && publicUrl) };
  globalThis.calState_ = uid => { const p = uid + '|' + (Date.now() + 600000) + '|' + crypto.randomBytes(6).toString('hex');
    return Buffer.from(p).toString('base64url') + '.' + sign('cal:' + p); };
  const calCheck = st => { const [b, g] = String(st || '').split('.'); if (!b || !g) return '';
    const p = Buffer.from(b, 'base64url').toString(), good = sign('cal:' + p);
    if (g.length !== good.length || !crypto.timingSafeEqual(Buffer.from(g), Buffer.from(good))) return '';
    const [uid, exp] = p.split('|'); return Number(exp) > Date.now() ? uid : ''; };
  const TZ = env.TZ || 'Asia/Kolkata', REMIND = Number(env.CAL_REMIND_MIN || 10);
  const accessCache = new Map();
  async function calAccess(uid, refresh) {
    const c = accessCache.get(uid); if (c && c.tok && c.exp > Date.now() + 30000) return c.tok;
    if (c && c.bad && c.bad > Date.now()) return '';
    const r = await fetch('https://oauth2.googleapis.com/token', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ client_id: env.CAL_CLIENT_ID, client_secret: env.CAL_CLIENT_SECRET, refresh_token: refresh, grant_type: 'refresh_token' }) });
    const j = await r.json().catch(() => ({}));
    if (!j.access_token) { warn('Calendar token refresh failed for', uid, j.error); accessCache.set(uid, { bad: Date.now() + 300000 }); return ''; }
    accessCache.set(uid, { tok: j.access_token, exp: Date.now() + (j.expires_in || 3600) * 1000 }); return j.access_token;
  }
  const addMin = (date, slot, m) => { const [h, mi] = slot.split(':').map(Number); let t = h * 60 + mi + m, d = new Date(date + 'T00:00:00Z');
    if (t >= 1440) { t -= 1440; d = new Date(d.getTime() + 86400000); }
    return d.toISOString().slice(0, 10) + 'T' + String(Math.floor(t / 60)).padStart(2, '0') + ':' + String(t % 60).padStart(2, '0') + ':00'; };
  async function calDo(j) {
    const tok = await calAccess(j.uid, j.refresh); if (!tok) return;
    const base = 'https://www.googleapis.com/calendar/v3/calendars/primary/events';
    const id = 'kstt' + j.date.replace(/-/g, '') + j.slot.replace(':', '');
    const H = { Authorization: 'Bearer ' + tok, 'Content-Type': 'application/json' };
    const call = async (url, method, body) => { for (let i = 0; i < 3; i++) {
      const r = await fetch(url, { method, headers: H, body: body ? JSON.stringify(body) : undefined });
      if (r.status === 429 || r.status === 403 || r.status >= 500) { await new Promise(x => setTimeout(x, 700 * (i + 1))); continue; }
      return r; } return { status: 0 }; };
    if (!j.cat) { await call(base + '/' + id, 'DELETE'); return; }
    const body = { summary: j.cat, status: 'confirmed', start: { dateTime: j.date + 'T' + j.slot + ':00', timeZone: TZ },
      end: { dateTime: addMin(j.date, j.slot, 30), timeZone: TZ }, reminders: { useDefault: false, overrides: [{ method: 'popup', minutes: REMIND }] } };
    let r = await call(base + '/' + id, 'PUT', body);
    if (r.status === 404) { r = await call(base, 'POST', Object.assign({ id }, body)); if (r.status === 409) r = await call(base + '/' + id, 'PUT', body); }
  }
  let calChain = Promise.resolve();
  function calRun(jobs) {            // background, one by one - never blocks the app's own requests
    jobs.forEach(j => { calChain = calChain.then(() => calDo(j)).catch(e => warn('Calendar sync:', e.message)); });
  }
  globalThis.drvState_ = uid => { const p = uid + '|' + (Date.now() + 600000) + '|' + crypto.randomBytes(6).toString('hex');
    return Buffer.from(p).toString('base64url') + '.' + sign('drv:' + p); };
  const drvCheck = st => { const [b, g] = String(st || '').split('.'); if (!b || !g) return '';
    const p = Buffer.from(b, 'base64url').toString(), good = sign('drv:' + p);
    if (g.length !== good.length || !crypto.timingSafeEqual(Buffer.from(g), Buffer.from(good))) return '';
    const [uid, exp] = p.split('|'); return Number(exp) > Date.now() ? uid : ''; };
  globalThis.mediaSign_ = (id, uid, exp) => sign('media:' + id + '|' + uid + '|' + exp);
  let drvTok = null;
  const page = (code, msg, what) => ({ code, html: '<!doctype html><meta charset=utf-8><meta name=viewport content="width=device-width,initial-scale=1"><body style="font-family:system-ui;padding:32px;max-width:480px;margin:auto"><h2>' +
    (code === 200 ? '✅ ' + (what || 'Google Calendar') + ' connected' : '⚠️ Could not connect') + '</h2><p>' + String(msg).replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c])) + '</p></body>' });
  async function runOauth(q) {
    if (q.error) return page(400, 'Google said: ' + q.error);
    let uid = calCheck(q.state), drv = false, mail = false;
    if (!uid){ uid = drvCheck(q.state); drv = !!uid; }
    if (!uid){ uid = mailCheck(q.state); mail = !!uid; }
    if (!uid) return page(400, 'This link expired. Go back to the app and click "Connect" again.');
    if (!globalThis.CAL_CFG_.ready) return page(400, 'Calendar sync is not configured on the server.');
    const r = await fetch('https://oauth2.googleapis.com/token', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ code: q.code || '', client_id: env.CAL_CLIENT_ID, client_secret: env.CAL_CLIENT_SECRET, redirect_uri: globalThis.CAL_CFG_.redirect, grant_type: 'authorization_code' }) });
    const j = await r.json().catch(() => ({}));
    if (!j.access_token) return page(400, j.error_description || j.error || 'Google did not return a token.');
    if (!j.refresh_token) return page(400, 'Google did not give offline access. Remove this app from myaccount.google.com/permissions and connect again.');
    let email = '';
    try { email = (await (await fetch('https://www.googleapis.com/oauth2/v2/userinfo', { headers: { Authorization: 'Bearer ' + j.access_token } })).json()).email || ''; } catch (e) {}
    if (!wb.loadedAt || Date.now() - wb.loadedAt > REFRESH) await wb.load();
    const p = globalThis.PropertiesService.getScriptProperties();
    if (drv){
      p.setProperty('DRV_TOK', enc(j.refresh_token)); p.setProperty('DRV_META', JSON.stringify({ email, at: Date.now() })); p.setProperty('DRV_FOLDER', '');
      await wb.flush(); drvTok = null;
      return page(200, (email ? email + ' is' : 'Your Drive is') + ' now linked. Photos and videos sent in Chat will be saved in a folder called \"KS Chat Media\". Close this tab and go back to the app.', 'Google Drive');
    }
    if (mail){
      p.setProperty('MAIL_TOK_' + uid, enc(j.refresh_token)); p.setProperty('MAIL_META_' + uid, JSON.stringify({ email, at: Date.now() }));
      await wb.flush(); mailCache.delete(uid);
      return page(200, (email ? email + ' is' : 'Your Gmail is') + ' now linked. Close this tab and go back to the app — open the Mail tab.', 'Gmail');
    }
    p.setProperty('CAL_TOK_' + uid, enc(j.refresh_token));
    p.setProperty('CAL_META_' + uid, JSON.stringify({ email, at: Date.now() }));
    await wb.flush(); accessCache.delete(uid);
    return page(200, (email ? email + ' is' : 'Your account is') + ' now linked. Close this tab and go back to the app.');
  }

  // ---------- Gmail (per-user OAuth, READ-ONLY: scope gmail.readonly) ----------
  // Every user connects THEIR OWN Gmail; nobody (not even an admin) can read another person's mail. The refresh token is encrypted
  // in the sheet like the Calendar one. Mail text itself is never stored - it is fetched from Google each time it is opened.
  const MAIL_ACTIONS = new Set(['mailStatus', 'mailAuthUrl', 'mailDisconnect', 'mailList', 'mailGet']);
  globalThis.mailState_ = uid => { const p = uid + '|' + (Date.now() + 600000) + '|' + crypto.randomBytes(6).toString('hex');
    return Buffer.from(p).toString('base64url') + '.' + sign('mail:' + p); };
  const mailCheck = st => { const [b, g] = String(st || '').split('.'); if (!b || !g) return '';
    const p = Buffer.from(b, 'base64url').toString(), good = sign('mail:' + p);
    if (g.length !== good.length || !crypto.timingSafeEqual(Buffer.from(g), Buffer.from(good))) return '';
    const [uid, exp] = p.split('|'); return Number(exp) > Date.now() ? uid : ''; };
  const mailCache = new Map();
  const mailFail = (m, code) => globalThis.fail_(m, code || 'MAIL');
  async function mailAccess(uid, refresh) {
    const c = mailCache.get(uid); if (c && c.tok && c.exp > Date.now() + 30000) return c.tok;
    const r = await fetch('https://oauth2.googleapis.com/token', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ client_id: env.CAL_CLIENT_ID, client_secret: env.CAL_CLIENT_SECRET, refresh_token: refresh, grant_type: 'refresh_token' }) });
    const j = await r.json().catch(() => ({}));
    if (!j.access_token) { warn('Gmail token refresh failed for', uid, j.error); mailCache.delete(uid);
      mailFail(j.error === 'invalid_grant' ? 'Your Gmail link has expired or was removed. Tap “Connect Gmail” again.' : 'Could not sign in to Gmail (' + (j.error || r.status) + ').'); }
    mailCache.set(uid, { tok: j.access_token, exp: Date.now() + (j.expires_in || 3600) * 1000 }); return j.access_token;
  }
  const mailRefreshOf = uid => dec(globalThis.PropertiesService.getScriptProperties().getProperty('MAIL_TOK_' + uid) || '');
  async function gmail(uid, path) {
    const refresh = mailRefreshOf(uid); if (!refresh) mailFail('Connect Gmail first.');
    const tok = await mailAccess(uid, refresh);
    const r = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/' + path, { headers: { Authorization: 'Bearer ' + tok } });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) {
      const m = (j.error && j.error.message) || ('Gmail error ' + r.status);
      if (r.status === 401) mailCache.delete(uid);
      if (/has not been used|is disabled|accessNotConfigured/i.test(m + JSON.stringify(j.error || ''))) mailFail('The Gmail API is switched off in your Google Cloud project. Enable “Gmail API” there, then try again.');
      if (r.status === 403 && /insufficient|scope/i.test(m)) mailFail('This Gmail link has no permission to read mail. Tap “Disconnect”, then “Connect Gmail” again and allow reading mail.');
      mailFail(m);
    }
    return j;
  }
  const mailText = s => String(s || '').replace(/&#39;|&apos;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
  const mailHdr = (m, n) => { const h = ((m.payload && m.payload.headers) || []).find(x => String(x.name).toLowerCase() === n.toLowerCase()); return h ? String(h.value) : ''; };
  const mailView = m => { const L = m.labelIds || [];
    return { id: m.id, from: mailHdr(m, 'From'), subject: mailHdr(m, 'Subject'), at: Number(m.internalDate) || 0, snippet: mailText(m.snippet), unread: L.includes('UNREAD'), starred: L.includes('STARRED') }; };
  const MAIL_FOLDERS = { inbox: ['INBOX'], unread: ['INBOX', 'UNREAD'], starred: ['STARRED'], sent: ['SENT'], spam: ['SPAM'], trash: ['TRASH'], all: [] };
  function mailBody(part, out) {
    if (!part) return;
    const t = String(part.mimeType || '').toLowerCase(), d = part.body && part.body.data;
    if (part.filename && part.body && (part.body.attachmentId || part.body.size)) out.files.push({ name: part.filename, size: Number(part.body.size) || 0, type: t });
    else if (d && t === 'text/html' && !out.html) out.html = Buffer.from(d, 'base64url').toString('utf8');
    else if (d && t === 'text/plain' && !out.text) out.text = Buffer.from(d, 'base64url').toString('utf8');
    (part.parts || []).forEach(p => mailBody(p, out));
  }
  async function mailRoute(req) {
    const a = req.action, uid = globalThis.checkToken_(req.token);
    if (!uid) globalThis.fail_('Session expired. Please log in again.', 'AUTH');
    const P = globalThis.PropertiesService.getScriptProperties();
    const metaOf = () => { try { return JSON.parse(P.getProperty('MAIL_META_' + uid) || 'null'); } catch (e) { return null; } };
    if (a === 'mailStatus') { const m = metaOf(), ok = !!mailRefreshOf(uid); return { ok: true, configured: !!globalThis.CAL_CFG_.ready, connected: ok && !!m, email: m ? m.email : '', at: m ? m.at : 0 }; }
    if (a === 'mailAuthUrl') {
      const C = globalThis.CAL_CFG_; if (!C.ready) mailFail('Mail is not set up on the server yet (it needs CAL_CLIENT_ID, CAL_CLIENT_SECRET and PUBLIC_URL, the same as Calendar sync).');
      return { ok: true, url: 'https://accounts.google.com/o/oauth2/v2/auth?client_id=' + encodeURIComponent(C.clientId) + '&redirect_uri=' + encodeURIComponent(C.redirect) +
        '&response_type=code&access_type=offline&prompt=consent&include_granted_scopes=true&scope=' + encodeURIComponent('https://www.googleapis.com/auth/gmail.readonly https://www.googleapis.com/auth/userinfo.email') +
        '&state=' + encodeURIComponent(globalThis.mailState_(uid)) };
    }
    if (a === 'mailDisconnect') return withWb(() => { P.setProperty('MAIL_TOK_' + uid, ''); P.setProperty('MAIL_META_' + uid, ''); mailCache.delete(uid); return { ok: true }; });
    if (a === 'mailList') {
      const lab = MAIL_FOLDERS[String(req.folder || 'inbox')] || MAIL_FOLDERS.inbox, q = String(req.q || '').trim().slice(0, 200);
      let path = 'messages?maxResults=20' + lab.map(l => '&labelIds=' + l).join('') + (q ? '&q=' + encodeURIComponent(q) : '') + (req.pageToken ? '&pageToken=' + encodeURIComponent(String(req.pageToken)) : '');
      if (String(req.folder) === 'trash' || String(req.folder) === 'spam') path += '&includeSpamTrash=true';
      const list = await gmail(uid, path);
      const items = (await Promise.all((list.messages || []).map(m => gmail(uid, 'messages/' + m.id + '?format=metadata&metadataHeaders=From&metadataHeaders=Subject').then(mailView).catch(() => null)))).filter(Boolean);
      return { ok: true, items, next: list.nextPageToken || '' };
    }
    if (a === 'mailGet') {
      const id = String(req.id || ''); if (!/^[\w-]{6,40}$/.test(id)) mailFail('Bad message.');
      const m = await gmail(uid, 'messages/' + id + '?format=full'), out = { html: '', text: '', files: [] };
      mailBody(m.payload, out);
      return { ok: true, mail: { id: m.id, from: mailHdr(m, 'From'), to: mailHdr(m, 'To'), cc: mailHdr(m, 'Cc'), subject: mailHdr(m, 'Subject'), at: Number(m.internalDate) || 0,
        html: out.html.slice(0, 400000), text: out.text.slice(0, 200000) || mailText(m.snippet), files: out.files.slice(0, 20), unread: (m.labelIds || []).includes('UNREAD') } };
    }
  }

  // ---------- Telegram (per-user account; see tg-server.js) ----------
  const TG = require('./tg-server')({ env, enc, dec, sign, warn, withWb: fn => withWb(fn), notify: (uid, m) => PUSH.send(uid, m) });   // notify = phone notification for a new Telegram message

  // ---------- WhatsApp (per-user account linked by QR code; see wa-server.js) ----------
  /* whole website (GitHub branch) as a ZIP: sent on WhatsApp (menu: VCS Source Code) and also served on a signed, expiring download link */
  async function srcZipGet() {
    if (!(GH.repo && GH.token)) throw new Error('GitHub (repo / token) set nahi hai.');
    const r = await fetch('https://api.github.com/repos/' + GH.repo + '/zipball/' + encodeURIComponent(GH.branch), { redirect: 'follow', headers: { Authorization: 'Bearer ' + GH.token, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', 'User-Agent': 'attendance-app-deploy' } });
    if (!r.ok) throw new Error('GitHub ZIP nahi bana (error ' + r.status + ').');
    return { name: (GH.repo.split('/').pop() || 'website') + '-' + GH.branch + '.zip', buf: Buffer.from(await r.arrayBuffer()) };
  }
  const SRC_HOURS = 6;
  function srcLink() {                                                         // signed link, valid SRC_HOURS hours; '' when the public address of the site is not known
    const base = String(env.RENDER_EXTERNAL_URL || env.PUBLIC_URL || '').replace(/\/+$/, ''); if (!base) return '';
    const e = Date.now() + SRC_HOURS * 3600e3; return base + '/vcs-src?e=' + e + '&g=' + sign('vcssrc|' + e);
  }
  async function srcOpen(q) {
    const e = Number(q.e), g = String(q.g || ''), want = sign('vcssrc|' + e);
    const ok = e > Date.now() && g.length === want.length && crypto.timingSafeEqual(Buffer.from(g), Buffer.from(want));
    if (!ok) return { code: 403, headers: { 'Content-Type': 'text/plain; charset=utf-8' }, body: 'Link expire ho gaya ya galat hai. WhatsApp me *help* bhejo aur naya link lo.' };
    const z = await srcZipGet();
    return { code: 200, headers: { 'Content-Type': 'application/zip', 'Content-Disposition': 'attachment; filename="' + z.name + '"', 'Content-Length': z.buf.length, 'Cache-Control': 'no-store' }, body: z.buf };
  }
  const WA = require('./wa-server')({ env, warn, payShot: (id, buf, mime) => payShotCore(id, buf, mime), alertTo: () => vwTo(), flow: async q => (await ADMINWA.reply(q)) || FLOW.reply(q), sign, enc, dec, withWb: fn => withWb(fn), notify: (uid, m) => PUSH.send(uid, m), deploy: (f, m, op) => globalThis.WA_DEPLOY_(f, m, op), zip: () => srcZipGet(), zipLink: () => srcLink(), renderDeploys: async () => (RD.key && RD.svc) ? rdApi('GET', '/services/' + encodeURIComponent(RD.svc) + '/deploys?limit=8') : null });   // notify = phone notification for a new WhatsApp message

  const YT = require('./yt-server')({ env, warn, sign, dl: () => WA.dl() });
  let vcsMirror = null;                                                                     // set below: copies the app's alerts to WhatsApp
  const PUSH = require('./fcm')({ env, warn, withWb: fn => withWb(fn), mirror: (u, m) => { if (vcsMirror) vcsMirror(u, m); } });                 // Android app notifications (see fcm.js)                       // YouTube tab (see yt-server.js)
  // ---------- UPI payment with AUTOMATIC verification (no UTR typing) ----------
  // 1. The user taps "Pay": the server makes a unique Order ID, saves it (PAY_ORDERS) and answers with a upi://pay link whose
  //    pa (UPI ID), am (amount), tr and tn (= Order ID) are already filled in. The page opens that link, so the UPI app opens ready to pay.
  // 2. When the money arrives, the payment provider / bank calls POST /pay/webhook (signed with PAY_WEBHOOK_SECRET). The server
  //    checks the signature, finds the order by its Order ID, checks the amount and marks it paid. Nothing is typed by the user.
  // 3. The page asks payOrderStatus every few seconds and opens the account as soon as the order is paid.
  // Two kinds of order: 'gate' = the ₹ joining payment of a new user (opens sign-in), 'plan' = a plan chosen in "Plans & Payments".
  const PAYGATE_ACTIONS = new Set(['payGateInfo', 'payOrderCreate', 'payOrderStatus']);
  const pgTry = new Map();
  const ORDER_TTL = 30 * 60e3;
  const ordersGet = () => { try { const r = JSON.parse(globalThis.PropertiesService.getScriptProperties().getProperty('PAY_ORDERS') || '[]'); return Array.isArray(r) ? r : []; } catch (e) { return []; } };
  function ordersSave(list) {                                       // keep every paid order, drop the oldest unpaid ones
    if (list.length > 400) { const paid = list.filter(x => x.status === 'paid'), rest = list.filter(x => x.status !== 'paid').slice(-Math.max(0, 400 - paid.length)); list = paid.concat(rest).sort((a, b) => a.t - b.t); }
    globalThis.PropertiesService.getScriptProperties().setProperty('PAY_ORDERS', JSON.stringify(list));
  }
  const newOrderId = () => 'VCS' + Date.now().toString(36).toUpperCase() + crypto.randomBytes(3).toString('hex').toUpperCase();   // letters + digits only, 17 chars (UPI tr allows 35)
  const rupee = n => (Math.round(Number(n) * 100) / 100).toFixed(2);
  function upiUrl(vpa, order) {
    const pn = String(env.PAY_PAYEE_NAME || 'aks-vcs');
    return 'upi://pay?pa=' + encodeURIComponent(vpa) + '&pn=' + encodeURIComponent(pn) + '&am=' + rupee(order.price) + '&cu=INR'
      + '&tr=' + encodeURIComponent(order.id) + '&tn=' + encodeURIComponent('Order ' + order.id);
  }
  function orderWho(req) {                                          // -> the account this call is for (a signed-in token, or the user id + password of a new user)
    const G = globalThis, now = Date.now();
    if (req.token) {
      const uid = G.checkToken_(req.token);
      if (!uid) G.fail_('Session expired. Please sign in again.', 'AUTH');
      const acc = G.getAccount_(uid, G.readSettings_().values);
      if (!acc) G.fail_('This user no longer exists.', 'AUTH');
      return acc;
    }
    const uname = String(req.username || '').trim().toLowerCase(), t = pgTry.get(uname) || { n: 0, at: now };
    if (now - t.at > 600000) { t.n = 0; t.at = now; }
    if (t.n >= 8) G.fail_('Bahut zyada koshish ho gayi. 10 minute baad dobara try karo.', 'LOCKED');
    const acc = G.findByUsername_(uname, G.readSettings_().values);
    if (!(acc && G.passMatch_(acc.password, req.password))) { t.n++; pgTry.set(uname, t); G.fail_('Incorrect username or password.', 'BADLOGIN'); }
    return acc;
  }
  async function payGateRoute(req) {
    const G = globalThis, now = Date.now(), price = Number(G.PAYG_PRICE_) || 1;
    const acc = orderWho(req);
    if (req.action === 'payGateInfo') return { ok: true, pending: G.payGatePending_(acc.id), price, name: acc.name || acc.username };

    if (req.action === 'payOrderStatus') {
      const o = ordersGet().find(x => x.id === String(req.orderId || '').toUpperCase());
      if (!o || o.uid !== acc.id) G.fail_('Order nahi mila.', 'NOORDER');
      const left = o.status === 'created' && now - o.t > ORDER_TTL;
      return { ok: true, orderId: o.id, status: left ? 'expired' : o.status, price: o.price, planName: o.planName, txn: o.txn || '', paidAt: o.paidAt || 0, msg: o.status === 'paid' ? '✅ Payment successfully mil gaya!' : '' };
    }

    // payOrderCreate
    const vpa = String(env.PAY_UPI_ID || G.payCfg_().upi || '').trim();
    if (!/^[A-Za-z0-9._\-]{2,}@[A-Za-z0-9.\-]{2,}$/.test(vpa)) G.fail_('Admin ne abhi UPI ID set nahi kiya (Plans & Payments me UPI ID daalo).', 'NOUPI');
    let kind, plan = null, amount;
    if (req.token) {                                                // a signed-in user choosing a plan
      plan = (G.payCfg_().plans || []).find(p => p.id === String(req.planId || ''));
      if (!plan) G.fail_('Please choose a plan.');
      kind = 'plan'; amount = Number(plan.price);
    } else {                                                        // new user: the joining payment
      if (!G.payGatePending_(acc.id)) return { ok: true, paid: true, msg: 'Joining payment pehle hi ho chuka hai.' };
      kind = 'gate'; amount = price;
    }
    if (!(amount > 0)) G.fail_('Is plan ki price 0 hai, payment ki zaroorat nahi.');
    const list = ordersGet();
    if (list.filter(x => x.uid === acc.id && now - x.t < 3600e3).length >= 12) G.fail_('Bahut zyada orders bane. Thodi der baad try karo.', 'LOCKED');
    list.forEach(x => { if (x.uid === acc.id && x.status === 'created') x.status = 'expired'; });   // only the newest order can be paid
    const o = { id: newOrderId(), uid: acc.id, kind, planId: plan ? plan.id : '', planName: plan ? plan.name : 'Joining payment', days: plan ? Number(plan.days) || 0 : 0, price: amount, status: 'created', t: now };
    list.push(o); ordersSave(list);
    return { ok: true, orderId: o.id, price: o.price, upiUrl: upiUrl(vpa, o), vpa, expiresIn: ORDER_TTL / 1000 };
  }

  // marks an order paid and opens the account. Runs inside withWb (sheet loaded + saved). Safe to call twice for the same order.
  async function orderPaid(ev) {
    const G = globalThis, P = G.PropertiesService.getScriptProperties(), now = Date.now();
    const list = ordersGet(), o = list.find(x => x.id === ev.orderId);
    if (!o) return { ignored: 'unknown order' };
    if (o.status === 'paid') return { duplicate: true };
    const acc = G.getAccount_(o.uid, G.readSettings_().values), who = acc ? (acc.name || acc.username) + ' (' + acc.username + ')' : o.uid;
    if (ev.amount != null && ev.amount + 0.001 < o.price) {
      try { G.sysChatSend_('ADMIN', '⚠️ Order ' + o.id + ' (' + who + '): ₹' + ev.amount + ' aaya par ₹' + o.price + ' chahiye tha. Account nahi khola gaya, haath se dekh lo.'); } catch (e) {}
      return { ignored: 'amount kam' };
    }
    if (ev.txn && list.some(x => x.status === 'paid' && x.txn === ev.txn)) return { ignored: 'txn already used' };
    if (!acc) return { ignored: 'user missing' };
    let until = 0;
    if (o.kind === 'plan') {
      until = G.payActivate_(o.uid, o.days);
      const reqs = G.payReqs_();                                    // also shows in "Earlier payments" of Plans & Payments
      reqs.push({ id: o.id, uid: o.uid, name: acc.name || '', username: acc.username || '', planId: o.planId, planName: o.planName, price: o.price, days: o.days, utr: ev.txn || o.id, note: 'Auto-verified', t: o.t, at: now, status: 'approved', by: 'AUTO' });
      G.paySaveReqs_(reqs);
      G.sysChatSend_(o.uid, '✅ Payment received. Your plan "' + o.planName + '" is active' + (until ? ' until ' + G.Utilities.formatDate(new Date(until), G.Session.getScriptTimeZone(), 'dd MMM yyyy, hh:mm a') : ' (no expiry)') + '.\nOrder ID: ' + o.id + (ev.txn ? '\nTxn: ' + ev.txn : '') + '\nThank you!', 'ADMIN');
    } else {
      P.deleteProperty('PAYG_' + o.uid);
    }
    o.status = 'paid'; o.paidAt = now; o.txn = ev.txn || ''; ordersSave(list);
    try { G.sysChatSend_('ADMIN', '✅ ₹' + o.price + ' payment mil gaya (auto)\n\nUser: ' + who + '\nPlan: ' + o.planName + '\nOrder: ' + o.id + (ev.txn ? '\nTxn: ' + ev.txn : '')); } catch (e) {}
    const ist = new Date(now + 19800000).toISOString().replace('T', ' ').slice(0, 16) + ' IST';
    const till = o.kind === 'gate' ? new Date(now + 24 * 3600000 + 19800000).toISOString().replace('T', ' ').slice(0, 16) + ' IST' : (until ? new Date(until + 19800000).toISOString().replace('T', ' ').slice(0, 16) + ' IST' : 'No expiry');
    if (acc.email) {                                                // invoice with the Order ID, from the admin's Gmail (SMTP_USER) under the name "aks-vcs"
      try {
        await sendMail({ name: 'aks-vcs', to: acc.email, subject: 'aks-vcs | Payment received - Order ' + o.id + ' - \u20B9' + o.price,
          body: 'Hello ' + (acc.name || acc.username) + ',\n\nAapka payment successfully ho gaya hai. \u2705\n\n----- INVOICE -----\nOrder ID  : ' + o.id + '\nUser ID   : ' + acc.username + '\nPlan      : ' + o.planName + '\nAmount    : \u20B9' + o.price + (ev.txn ? '\nTxn ID    : ' + ev.txn : '') + '\nDate      : ' + ist + '\nValid till: ' + till + '\n-------------------\n\nAb aap login kar sakte ho.\n\n- aks-vcs' }, env);
      } catch (e) { warn('invoice mail failed: ' + e.message); }     // a mail problem must never undo a verified payment
    }
    try {                                                           // WhatsApp: "payment received" with the Order ID (only if this user's number is linked to the bot)
      await WA.notifyUser(o.uid, '✅ *Payment mil gaya*\n\n🧾 Order ID: *' + o.id + '*\n📦 ' + o.planName + '\n💰 Amount: ₹' + o.price + (ev.txn ? '\n🔖 Txn: ' + ev.txn : '') + '\n🕒 ' + ist + '\n\n' + (o.kind === 'gate' ? 'Payment verify ho gaya ✅ Aapka account chalu hai — website par login apne aap khul jayega, aur yahin bot bhi chalu hai (*help* bhejo).' : 'Aapka plan active ho gaya hai.'));
    } catch (e) { warn('pay whatsapp failed: ' + (e && e.message)); }
    return { paid: true, order: o.id };
  }

  // what the provider sends -> { orderId, amount (rupees), paid, txn }.  Razorpay-style payloads and a plain JSON are understood:
  //   plain: { "order_id": "VCS...", "amount": 199, "status": "success", "txn_id": "412345678901" }   (tr / orderId / utr / transaction_id also work)
  function payEvent(j) {
    const pl = j && j.payload || {}, pe = pl.payment && pl.payment.entity, lk = pl.payment_link && pl.payment_link.entity, od = pl.order && pl.order.entity;
    let orderId, amount, paid, txn;
    if (pe || lk || od) {                                           // Razorpay: payment.captured / order.paid / payment_link.paid
      const notes = Object.assign({}, od && od.notes, lk && lk.notes, pe && pe.notes);
      orderId = notes.order_id || notes.orderId || (lk && lk.reference_id) || (od && od.receipt);
      const paise = pe ? pe.amount : lk ? lk.amount_paid : od ? od.amount_paid : null;
      amount = paise == null ? null : Number(paise) / 100;
      paid = /^(payment\.captured|order\.paid|payment_link\.paid)$/.test(String(j.event || '')) || (!!pe && pe.status === 'captured');
      txn = pe ? ((pe.acquirer_data && (pe.acquirer_data.rrn || pe.acquirer_data.upi_transaction_id)) || pe.id) : '';
    } else {
      orderId = j.order_id || j.orderId || j.tr || j.reference_id;
      amount = j.amount == null || j.amount === '' ? null : Number(j.amount);
      paid = /^(success|succeeded|paid|captured|completed|credit)$/i.test(String(j.status || j.state || ''));
      txn = j.txn_id || j.transaction_id || j.utr || j.rrn || '';
    }
    orderId = String(orderId || '').trim().toUpperCase();
    return { orderId: /^[A-Z0-9]{6,35}$/.test(orderId) ? orderId : '', amount: amount != null && isFinite(amount) ? amount : null, paid: !!paid, txn: String(txn || '').slice(0, 60) };
  }
  // POST /pay/webhook — public, but only a body signed with PAY_WEBHOOK_SECRET (HMAC-SHA256 of the raw body, hex) is accepted
  async function payWebhook(raw, headers) {
    const out = (code, o) => ({ code, body: Object.assign({ ok: code < 300 }, o) });
    const secret = String(env.PAY_WEBHOOK_SECRET || '');
    if (!secret) return out(503, { error: 'PAY_WEBHOOK_SECRET set nahi hai.' });
    const got = String(headers['x-razorpay-signature'] || headers['x-webhook-signature'] || headers['x-signature'] || '').trim().toLowerCase();
    const want = crypto.createHmac('sha256', secret).update(raw).digest('hex');
    if (got.length !== want.length || !crypto.timingSafeEqual(Buffer.from(got), Buffer.from(want))) return out(401, { error: 'bad signature' });
    let j; try { j = JSON.parse(raw); } catch (e) { return out(400, { error: 'bad json' }); }
    const ev = payEvent(j);
    if (!ev.orderId || !ev.paid) return out(200, { ignored: ev.orderId ? 'not a success event' : 'no order id' });
    try { return out(200, await withWb(() => orderPaid(ev))); }
    catch (e) { warn('pay webhook failed: ' + (e && e.message)); return out(500, { error: 'retry' }); }   // 5xx makes the provider send it again
  }
  // ---------- Gmail: a notification when a new unread mail arrives (the server looks every minute, only for users who have notifications on) ----------
  const mailSeen = new Map();                                  // uid -> Set of mail ids already known
  const mailFrom = f => { const m = /^\s*"?([^"<]*?)"?\s*<[^>]*>\s*$/.exec(String(f || '')); return (m && m[1].trim()) || String(f || '').replace(/[<>"]/g, '').trim() || 'New mail'; };
  async function mailWatch() {
    let props = {}; try { props = globalThis.PropertiesService.getScriptProperties().getProperties(); } catch (e) { return; }
    for (const k of Object.keys(props)) {
      if (k.indexOf('MAIL_TOK_') !== 0 || !props[k]) continue;
      const uid = k.slice(9); if (!PUSH.has(uid)) continue;
      try {
        const list = await gmail(uid, 'messages?maxResults=8&labelIds=INBOX&labelIds=UNREAD'), ids = (list.messages || []).map(m => m.id), seen = mailSeen.get(uid);
        mailSeen.set(uid, new Set(ids)); if (!seen) continue;                      // first look: just remember what is there
        for (const id of ids.filter(x => !seen.has(x)).slice(0, 3)) {
          const m = await gmail(uid, 'messages/' + id + '?format=metadata&metadataHeaders=From&metadataHeaders=Subject').then(mailView).catch(() => null); if (!m) continue;
          await PUSH.send(uid, { title: '📧 ' + mailFrom(m.from), body: m.subject || m.snippet || 'New mail', tag: 'mail-' + id, data: { kind: 'mail', view: 'mail' } });
        }
      } catch (e) { /* Gmail not reachable now: try again next minute */ }
    }
  }
  { const t = setInterval(() => mailWatch().catch(() => {}), 60000); if (t.unref) t.unref(); }

  // ---------- Bank mails (Kotak / Slice): WhatsApp alert for every debit / credit, and a Kotak payment is also written into the expense ledger ----------
  // Uses the Gmail already linked in the Mail tab (read-only). Every minute: new Kotak / Slice mails -> parse (bank-parse.js) -> ledger (Kotak debit only) -> WhatsApp.
  // Optional env: BANK_UID (whose Gmail / ledger, default ADMIN), BANK_TO (WhatsApp number, default = the VCS alert number), BANK_CAT (category, default "Bank Payment"),
  // BANK_CREDIT_LEDGER=1 (also write Kotak credits as income), BANK_WATCH=0 (switch off).
  const bankP = require('./bank-parse');
  const bankWarned = {};
  const BANK = { uid: env.BANK_UID || 'ADMIN', to: env.BANK_TO || '', cat: env.BANK_CAT || 'Bank Payment', cr: env.BANK_CREDIT_LEDGER === '1', on: env.BANK_WATCH !== '0' };
  let bankBusy = false;
  const bankIst = ms => { const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false }).formatToParts(new Date(ms)).map(x => [x.type, x.value]));
    return { date: p.year + '-' + p.month + '-' + p.day, hm: p.hour + ':' + p.minute, dm: p.day + '-' + p.month + '-' + p.year }; };
  const bankMoney = n => Number(n).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const bankSave = seen => withWb(() => { const m = {}; Object.keys(seen.m).slice(-150).forEach(k => { m[k] = seen.m[k]; }); seen.m = m; seen.k = (seen.k || []).slice(-150);
    globalThis.PropertiesService.getScriptProperties().setProperty('BANK_SEEN', JSON.stringify(seen)); });
  function bankLedger(uid, p, when) {        // runs inside withWb: Kotak debit = category plus, Kotak account minus (same as the WhatsApp Expense flow); credit = the other way
    const s = globalThis.readSettings_().values, a = globalThis.getAccount_(uid, s);
    if (!a || a.active === false) throw new Error('account nahi mila ya band hai');
    if (uid !== 'ADMIN' && (a.perms || {}).exp !== 'edit') throw new Error('is account ko expense edit ki permission nahi');
    globalThis.buildCtx_(a.id);
    const isIn = p.type === 'credit', low = x => String(x).toLowerCase();
    const mine = globalThis.readCategories_().filter(c => (c.type === 'Income') === isIn).map(c => c.name);
    const cat = bankP.guess(p.party, p.vpa, mine) || (isIn ? BANK.cat + ' Income' : BANK.cat);             // food / fuel ... from the payee name, else the default category
    if (!globalThis.readCategories_().some(c => low(c.name) === low(cat))) globalThis.addCategory_({ name: cat, type: isIn ? 'Income' : 'Expense' });
    const real = (globalThis.readCategories_().find(c => low(c.name) === low(cat)) || {}).name || cat;
    const acc = globalThis.readLgAccounts_().find(x => /kotak/i.test(x.name));
    const note = ('Kotak ' + (isIn ? 'from ' : 'to ') + (p.party || 'UPI') + (p.ref ? ' · ref ' + p.ref : '') + ' (auto)').slice(0, 300);
    if (acc) globalThis.addLgEntry_({ date: when.date, from: isIn ? 'C:' + real : acc.id, to: isIn ? acc.id : 'C:' + real, amount: p.amount, note });
    else globalThis.addExpense_({ date: when.date, category: real, amount: p.amount, note });
    p.catUsed = real;
    return acc ? acc.name : 'My Account';
  }
  async function bankWatch() {
    if (!BANK.on || bankBusy) return;
    bankBusy = true;
    try {
      let buid = BANK.uid;                                                            // whose Gmail: BANK_UID, else ADMIN, else the first user who linked Gmail
      if (!mailRefreshOf(buid)) {
        const pr = globalThis.PropertiesService.getScriptProperties().getProperties(), k = Object.keys(pr).find(x => x.indexOf('MAIL_TOK_') === 0 && pr[x]);
        if (!k) { if (!bankWarned.nogmail) { bankWarned.nogmail = 1; warn('Bank mails: Gmail is not linked (Mail tab > Connect Gmail)'); } return; }
        buid = k.slice(9);
      }
      const list = await gmail(buid, 'messages?maxResults=25&q=' + encodeURIComponent('(from:kotak OR from:sliceit OR from:slice) newer_than:2d'));
      const ids = (list.messages || []).map(m => m.id).reverse();                     // oldest first
      let seen = null; try { seen = JSON.parse(await withWb(() => globalThis.PropertiesService.getScriptProperties().getProperty('BANK_SEEN') || 'null')); } catch (e) {}
      if (!seen || !seen.m) seen = { m: {}, k: [] };                                   // first run: mails older than 3 hours are skipped silently below, newer ones are handled
      seen.k = seen.k || [];
      for (const id of ids) {
        const st = seen.m[id] || (seen.m[id] = { r: 0, a: 0 }); if (st.r && st.a) continue;
        let p = null, at = 0, subj = '', btxt = '';
        try {
          const m = await gmail(buid, 'messages/' + id + '?format=full'), out = { html: '', text: '', files: [] }; mailBody(m.payload, out);
          at = Number(m.internalDate) || Date.now();
          subj = mailHdr(m, 'Subject'); btxt = out.html ? bankP.toText(out.html) : out.text; p = bankP.parse(mailHdr(m, 'From'), subj, btxt);
        } catch (e) { continue; }                                                    // Gmail hiccup: try this mail again next minute
        if (!seen.m[id].o && at < Date.now() - 3 * 3600000) { seen.m[id] = { r: 1, a: 1, o: 1 }; continue; }   // old mail from before the watcher started
        if (!p) { seen.m[id] = { r: 1, a: 1, o: 1 }; warn('Bank mail ignored (not a debit/credit I understand): ' + String(subj).slice(0, 80)); continue; }                          // not a debit / credit (OTP, offer ...)
        const key = p.bank + ':' + p.ref;
        if (p.ref && !st.r && seen.k.includes(key)) { seen.m[id] = { r: 1, a: 1 }; continue; }   // same transaction already handled (bank sent two mails)
        const when = bankIst(at); let led = '';
        if (!st.r) {
          if (p.type === 'credit') {                                                  // a customer's payment: the UPI note carries "Order VCS..." -> verify it, open the account, log the user in
            try {
              const oid = await withWb(async () => { const hay = (subj + '\n' + btxt).toUpperCase(), o = ordersGet().find(x => x.status !== 'paid' && Date.now() - x.t < 3 * 3600e3 && ((p.ref && x.ref === p.ref) || hay.includes(x.id)));   // by the Order ID in the UPI note, or by the reference number from the user's screenshot
                if (!o) return ''; const r = await orderPaid({ orderId: o.id, amount: p.amount, txn: p.ref }); return r && r.paid ? o.id : ''; });
              if (oid) led = '🧾 Order *' + oid + '* verify ho gaya — user ka account activate ✅';
            } catch (e) { warn('Bank order verify', e && e.message); }
          }
          if (p.bank === 'Kotak' && (p.type === 'debit' || BANK.cr)) {
            try { const nm = await withWb(() => bankLedger(buid, p, when)); led += (led ? '\n' : '') + '✅ Ledger me save: *' + nm + '* · 🏷️ ' + p.catUsed; }
            catch (e) { warn('Bank ledger', e && e.message); led += (led ? '\n' : '') + '⚠️ Ledger me save nahi hua: ' + String((e && e.message) || e).slice(0, 80); }
          }
          st.r = 1; if (p.ref) seen.k.push(key); st.l = led;                         // saved once - never written twice, even if the WhatsApp part has to be retried
        }
        if (!WA.isOpen('ADMIN')) { await bankSave(seen); continue; }                 // WhatsApp closed: alert goes out when it is back
        const to = BANK.to || await vwTo();
        if (to) {
          try {
            await WA.sendText('ADMIN', to, '🏦 *' + p.bank + '* · ' + (p.type === 'debit' ? '➖ *Debit' : '➕ *Credit') + ' ₹' + bankMoney(p.amount) + '*'
              + (p.party ? '\n👤 ' + p.party : '') + (p.acct ? '\n🔢 A/c XX' + p.acct : '') + '\n📅 ' + when.dm + '  🕒 ' + when.hm + ' IST' + (st.l ? '\n' + st.l : ''));
            st.a = 1;
          } catch (e) { warn('Bank WhatsApp alert', e && e.message); }
        } else st.a = 1;
        await bankSave(seen);
      }
      await bankSave(seen);
    } catch (e) { /* Gmail / sheet not reachable now: try again next minute */ }
    finally { bankBusy = false; }
  }
  { const t = setInterval(() => bankWatch().catch(() => {}), 60000); if (t.unref) t.unref(); }

  // ---------- Joining payment by QR + SCREENSHOT: the user pays the QR and sends the screenshot (website or WhatsApp). The reference number (UTR) on it is read
  // by Gemini and matched with the Kotak credit mail in Gmail. Match -> payment done, account opens, "payment mil gaya" message, sign-in opens by itself.
  // Mail not there yet -> the order waits with that reference number and the bank watcher above completes it the moment the mail arrives.
  const bankUid = () => {
    if (mailRefreshOf(BANK.uid)) return BANK.uid;
    const pr = globalThis.PropertiesService.getScriptProperties().getProperties(), k = Object.keys(pr).find(x => x.indexOf('MAIL_TOK_') === 0 && pr[x]);
    return k ? k.slice(9) : '';
  };
  async function bankFindCredit(ref, price) {
    const u = bankUid(); if (!u) return null;
    const list = await gmail(u, 'messages?maxResults=10&q=' + encodeURIComponent('newer_than:2d ' + ref));
    for (const x of (list.messages || [])) {
      const m = await gmail(u, 'messages/' + x.id + '?format=full'), out = { html: '', text: '', files: [] }; mailBody(m.payload, out);
      const tx = out.html ? bankP.toText(out.html) : out.text, p = bankP.parse(mailHdr(m, 'From'), mailHdr(m, 'Subject'), tx);
      if (p && p.bank === 'Kotak' && p.type === 'credit' && (p.ref === ref || tx.includes(ref)) && p.amount + 0.001 >= price && Date.now() - Number(m.internalDate) < 2 * 3600e3) return p;   // a fresh credit only
    }
    return null;
  }
  async function payShotCore(accId, buf, mime) {
    const G = globalThis, price = Number(G.PAYG_PRICE_) || 1, bad = msg => ({ ok: true, bad: true, msg });
    if (!(await withWb(() => G.payGatePending_(accId)))) return { ok: true, paid: true, msg: 'Joining payment pehle hi ho chuka hai.' };
    let shot; try { shot = await WA.readShot(buf, mime); } catch (e) { return bad('Screenshot padh nahi paya: ' + String((e && e.message) || e).slice(0, 120)); }
    if (shot.status === 'failed') return bad('Screenshot me payment *failed* dikh raha hai. Payment poora hone ke baad ka screenshot bhejo.');
    if (!shot.ref) return bad('Screenshot me reference (UTR) number nahi dikha. Poora, saaf screenshot bhejo jisme 12-digit UTR / UPI Ref No. dikhe.');
    const ref = shot.ref, now = Date.now();
    const oid = await withWb(() => {
      const list = ordersGet();
      if (list.some(x => x.status === 'paid' && x.txn === ref)) return 'USED';
      if (list.filter(x => x.uid === accId && now - x.t < 3600e3).length >= 12) return 'MANY';
      list.forEach(x => { if (x.uid === accId && x.status === 'created') x.status = 'expired'; });
      const o = { id: newOrderId(), uid: accId, kind: 'gate', planId: '', planName: 'Joining payment', days: 0, price, status: 'created', t: now, ref };
      list.push(o); ordersSave(list); return o.id;
    });
    if (oid === 'USED') return bad('Ye reference number pehle use ho chuka hai.');
    if (oid === 'MANY') return bad('Bahut zyada koshish ho gayi. Thodi der baad try karo.');
    let hit = null; try { hit = await bankFindCredit(ref, price); } catch (e) { warn('Pay screenshot Gmail', e && e.message); }
    if (!hit) return { ok: true, pending: true, ref, orderId: oid };
    const r = await withWb(() => orderPaid({ orderId: oid, amount: hit.amount, txn: ref }));
    if (r && r.paid) return { ok: true, paid: true, orderId: oid, status: 'paid', price, planName: 'Joining payment', txn: ref, paidAt: Date.now() };
    return { ok: true, pending: true, ref, orderId: oid };
  }
  async function payShotRoute(req) {
    const acc = await withWb(() => orderWho(req));
    const raw = String(req.image || '').replace(/^data:[^,]*,/, ''), buf = Buffer.from(raw, 'base64');
    if (buf.length < 1000 || buf.length > 6 * 1048576) globalThis.fail_('Screenshot sahi nahi hai ya bahut bada hai.');
    return payShotCore(acc.id, buf, String(req.mime || 'image/jpeg'));
  }

  // ---------- Fingerprint / Face / screen-lock unlock (WebAuthn passkeys) ----------
  // The phone's own biometric check happens on the device; the server only stores a PUBLIC key per device
  // and verifies a signature over a one-time challenge. No fingerprint or face data ever leaves the phone.
  const BIO_ACTIONS = new Set(['bioChallenge', 'bioRegister', 'bioLogin', 'bioList', 'bioRemove']);
  const challenges = new Map();                       // one-time challenges (in memory, 2 min)
  const bioFails = new Map();
  const b64u = b => Buffer.from(b).toString('base64url');
  const sha256 = b => crypto.createHash('sha256').update(b).digest();
  const bioKey = uid => 'BIO_' + uid;
  const bioIdx = id => 'BIOIDX_' + sha256(id).toString('hex').slice(0, 40);
  const bioRead = uid => { try { return JSON.parse(globalThis.PropertiesService.getScriptProperties().getProperty(bioKey(uid)) || '[]'); } catch (e) { return []; } };
  const bioWrite = (uid, list) => globalThis.PropertiesService.getScriptProperties().setProperty(bioKey(uid), JSON.stringify(list));
  const bioView = list => list.map(c => ({ id: c.cid.slice(0, 16), label: c.label, at: c.at, last: c.last || '' }));
  function newChallenge(kind, uid) {
    const now = Date.now(); for (const [k, v] of challenges) if (v.exp < now) challenges.delete(k);
    const id = crypto.randomBytes(12).toString('hex'), ch = b64u(crypto.randomBytes(32));
    challenges.set(id, { ch, kind, uid: uid || '', exp: now + 120000 }); return { chId: id, challenge: ch };
  }
  function useChallenge(id, kind, uid) {              // single use
    const c = challenges.get(String(id || '')); challenges.delete(String(id || ''));
    if (!c || c.exp < Date.now() || c.kind !== kind || (uid && c.uid !== uid)) globalThis.fail_('This request expired. Please try again.', 'BIO');
    return c.ch;
  }
  function checkClientData(cdB64, type, challenge, origin) {
    let cd; try { cd = JSON.parse(Buffer.from(String(cdB64), 'base64url').toString('utf8')); } catch (e) { globalThis.fail_('Bad biometric response.', 'BIO'); }
    if (cd.type !== type || cd.challenge !== challenge) globalThis.fail_('Biometric check failed. Please try again.', 'BIO');
    const want = String(env.ALLOWED_ORIGIN || '');
    if (want && want !== '*' && cd.origin !== want.replace(/\/+$/, '')) globalThis.fail_('This website address is not allowed for biometric unlock.', 'BIO');
    if (origin && cd.origin !== origin) globalThis.fail_('Biometric was set up on a different website address.', 'BIO');
    return cd;
  }
  function bioRoute(req) {
    const a = req.action;
    if (a === 'bioChallenge') {                       // public: needed before login
      if (req.purpose === 'register') {
        const uid = globalThis.checkToken_(req.token); if (!uid) globalThis.fail_('Session expired. Please log in again.', 'AUTH');
        return Object.assign({ ok: true }, newChallenge('reg', uid), { userId: b64u(uid) });
      }
      return Object.assign({ ok: true }, newChallenge('get'));
    }
    if (a === 'bioLogin') return bioLogin(req);
    const uid = globalThis.checkToken_(req.token); if (!uid) globalThis.fail_('Session expired. Please log in again.', 'AUTH');
    if (a === 'bioList') return { ok: true, list: bioView(bioRead(uid)) };
    if (a === 'bioRemove') {
      const list = bioRead(uid), keep = list.filter(c => c.cid.slice(0, 16) !== String(req.id));
      list.filter(c => !keep.includes(c)).forEach(c => globalThis.PropertiesService.getScriptProperties().deleteProperty(bioIdx(c.cid)));
      bioWrite(uid, keep); return { ok: true, list: bioView(keep) };
    }
    if (a === 'bioRegister') {
      const ch = useChallenge(req.chId, 'reg', uid);
      const cd = checkClientData(req.clientDataJSON, 'webauthn.create', ch, '');
      let pub; try { pub = crypto.createPublicKey({ key: Buffer.from(String(req.publicKey), 'base64url'), format: 'der', type: 'spki' }); } catch (e) { globalThis.fail_('This device did not return a usable key.', 'BIO'); }
      const cid = String(req.credId || ''); if (cid.length < 16 || cid.length > 1400) globalThis.fail_('Bad credential.', 'BIO');
      const P = globalThis.PropertiesService.getScriptProperties(), owner = P.getProperty(bioIdx(cid));
      if (owner && owner !== uid) globalThis.fail_('This device key is already linked to another account.', 'BIO');
      const list = bioRead(uid).filter(c => c.cid !== cid);
      if (list.length >= 5) globalThis.fail_('You can link up to 5 devices. Remove one first.', 'BIO');
      list.push({ cid, pub: pub.export({ type: 'spki', format: 'der' }).toString('base64url'), origin: cd.origin,
        label: String(req.label || 'This device').replace(/[\r\n\t<>]+/g, ' ').slice(0, 60), at: new Date().toISOString(), counter: 0 });
      bioWrite(uid, list); P.setProperty(bioIdx(cid), uid);
      return { ok: true, list: bioView(list) };
    }
  }
  function bioLogin(req) {
    const info = globalThis.cleanInfo_(req.client), P = globalThis.PropertiesService.getScriptProperties();
    const cid = String(req.credId || ''), uid = cid ? P.getProperty(bioIdx(cid)) : '';
    const ch = useChallenge(req.chId, 'get');
    const bad = why => { globalThis.logLogin_(null, uid || '(biometric)', 'Failed', 'Biometric: ' + why, info); const e = new Error('Biometric unlock failed. Use your password.'); e.code = 'BIO'; throw e; };
    const nf = bioFails.get(uid || cid) || 0; if (nf >= 8) globalThis.fail_('Too many failed attempts. Use your password.', 'LOCKED');
    if (!uid) bad('unknown device');
    const list = bioRead(uid), rec = list.find(c => c.cid === cid); if (!rec) bad('unknown device');
    let ok = false;
    try {
      const cd = checkClientData(req.clientDataJSON, 'webauthn.get', ch, rec.origin);
      const ad = Buffer.from(String(req.authenticatorData), 'base64url'), sig = Buffer.from(String(req.signature), 'base64url');
      const rpId = new URL(cd.origin).hostname;
      if (ad.length < 37 || !ad.subarray(0, 32).equals(sha256(rpId))) bad('wrong site');
      if (!(ad[32] & 1) || !(ad[32] & 4)) bad('no biometric/PIN check');     // user present + user verified
      const key = crypto.createPublicKey({ key: Buffer.from(rec.pub, 'base64url'), format: 'der', type: 'spki' });
      const data = Buffer.concat([ad, sha256(Buffer.from(String(req.clientDataJSON), 'base64url'))]);
      ok = crypto.verify(key.asymmetricKeyType === 'ed25519' ? null : 'sha256', data, key, sig);
      const cnt = ad.readUInt32BE(33); if (cnt && rec.counter && cnt <= rec.counter) ok = false;   // cloned-key guard
      if (ok && cnt) rec.counter = cnt;
    } catch (e) { if (e.code === 'BIO' || e.code === 'LOCKED') throw e; ok = false; }
    if (!ok) { bioFails.set(uid, nf + 1); bad('bad signature'); }
    bioFails.delete(uid);
    // same rules as a password login
    const acc = globalThis.getAccount_(uid, globalThis.readSettings_().values);
    if (!acc) bad('account removed');
    if (!acc.active) { globalThis.logLogin_(acc, acc.username, 'Blocked', 'Account disabled', info); globalThis.fail_('This account is disabled. Please contact the admin.', 'DISABLED'); }
    if (false && acc.needLoc && info.lat === '') { globalThis.logLogin_(acc, acc.username, 'Blocked', 'Location not shared', info); globalThis.fail_('Your admin requires location to sign in. Allow location access for this site and try again.', 'LOCREQ'); }
    if (globalThis.payGatePending_(acc.id)) { globalThis.logLogin_(acc, acc.username, 'Blocked', 'Joining payment pending', info); globalThis.fail_('Pehle ₹' + globalThis.PAYG_PRICE_ + ' payment verify karo — password se Sign in karo, QR dikhega.', 'PAYGATE'); }
    rec.last = new Date().toISOString(); bioWrite(uid, list);
    if (acc.row) { const c = globalThis.getSheet_('USERS').getRange(acc.row, 11); c.setNumberFormat('@'); c.setValue(globalThis.nowStr_()); }
    globalThis.logLogin_(acc, acc.username, 'Success', 'Biometric', info);
    return { ok: true, token: globalThis.newToken_(acc.id), username: acc.username };
  }

  // ---------- Voice / video calls (WebRTC signalling over plain HTTPS polling, kept in memory) ----------
  // Audio and video never pass through this server: it only hands the "offer" / "answer" between the two phones.
  const GUEST_ACTIONS = new Set(['guestCallConfig', 'guestCallStart', 'guestCallPoll', 'guestCallEnd']);   // QR / website visitor calls (no account)
  const CALL_ACTIONS = new Set(['callConfig', 'callStart', 'callPoll', 'callAnswer', 'callEnd', ...GUEST_ACTIONS]);
  const vcalls = new Map(), vbusy = new Map();          // callId -> call ; userId -> callId
  let iceCache = { at: 0, v: null };
  async function iceServers() {
    if (iceCache.v && Date.now() - iceCache.at < 600000) return iceCache.v;   // { servers, turn }
    let v = null;
    if (env.ICE_SERVERS) { try { v = JSON.parse(env.ICE_SERVERS); } catch (e) { v = null; } }
    else if (env.METERED_APP && env.METERED_API_KEY) {
      try { const r = await fetch('https://' + env.METERED_APP + '.metered.live/api/v1/turn/credentials?apiKey=' + encodeURIComponent(env.METERED_API_KEY)); v = await r.json(); } catch (e) { v = null; }
    }
    const hasTurn = Array.isArray(v) && v.length > 0;
    if (!hasTurn) v = [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] }];
    iceCache = { at: Date.now(), v: { servers: v, turn: hasTurn } }; return iceCache.v;
  }
  function vcSweep() {
    const now = Date.now();
    for (const c of vcalls.values()) {
      if (c.state === 'ringing' && now - c.t0 > 45000) vcFinish(c, '', 'missed');
      else if (c.state === 'active' && now - Math.min(c.seen.from, c.seen.to) > 20000) vcFinish(c, '', 'lost');
      else if (c.state === 'ended' && now - c.endAt > 30000) vcalls.delete(c.id);
    }
  }
  function vcFinish(c, by, reason) {
    if (c.state === 'ended') return;
    c.state = 'ended'; c.endedBy = by; c.reason = reason; c.endAt = Date.now();
    if (vbusy.get(c.from) === c.id) vbusy.delete(c.from);
    if (vbusy.get(c.to) === c.id) vbusy.delete(c.to);
  }
  const vcSdp = o => { if (!o || typeof o !== 'object' || typeof o.sdp !== 'string' || o.sdp.length > 60000 || (o.type !== 'offer' && o.type !== 'answer')) globalThis.fail_('Bad call data.', 'CALL'); return { type: o.type, sdp: o.sdp }; };
  // ---------- Visitor calls: someone scans the QR / opens call.html (no account) and rings the main admin inside the app ----------
  // The call shows up in the app as "VCS Management · <visitor name>" and also sends the phone notification (fcm.js) when the app is closed.
  // Set GUEST_CALL_TO on the server to ring another user id instead of the main admin ('ADMIN').
  const gStarts = new Map(); let gHour = [];                  // abuse limits: per visitor address and overall
  const gClean = s => String(s || '').replace(/[\u0000-\u001f<>&"'`\\]/g, '').replace(/\s+/g, ' ').trim().slice(0, 40);
  async function guestRoute(req) {
    vcSweep(); const a = req.action, now = Date.now();
    if (a === 'guestCallConfig') { const r = await iceServers(); return { ok: true, iceServers: r.servers, turn: r.turn }; }
    if (a === 'guestCallStart') {
      const ip = String(req._ip || 'x'), mine = (gStarts.get(ip) || []).filter(t => now - t < 600000);
      gHour = gHour.filter(t => now - t < 3600000);
      if (mine.length >= 5 || gHour.length >= 60) globalThis.fail_('Bahut zyada calls ho gayi. Thodi der baad try karein.', 'CALL');
      if (!wb.loadedAt) await withWb(() => true);              // a freshly woken server loads the sheet first (needed to find the admin and the phone tokens)
      const to = String(env.GUEST_CALL_TO || 'ADMIN'), peer = globalThis.getAccount_(to, globalThis.readSettings_().values);
      if (!peer || !peer.active) globalThis.fail_('Abhi call available nahi hai.', 'CALL');
      if (vbusy.has(to)) globalThis.fail_('Line abhi busy hai. Thodi der baad try karein.', 'BUSY');
      const offer = vcSdp(req.offer);
      mine.push(now); gStarts.set(ip, mine); gHour.push(now);
      if (gStarts.size > 500) for (const [k, v] of gStarts) if (!v.some(t => now - t < 600000)) gStarts.delete(k);
      const id = crypto.randomBytes(9).toString('hex'), gid = 'QR' + id.slice(0, 8), who = gClean(req.name);
      const c = { id, from: gid, to, guest: true, gsec: crypto.randomBytes(12).toString('hex'), fromName: 'VCS Management' + (who ? ' · ' + who : ''),
        kind: req.kind === 'video' ? 'video' : 'audio', offer, answer: null, state: 'ringing', t0: now, seen: { from: now, to: now }, endedBy: '', reason: '', endAt: 0 };
      vcalls.set(id, c); vbusy.set(gid, id); vbusy.set(to, id);
      PUSH.call(to, c).catch(() => {});                       // phone rings even when the app is closed
      return { ok: true, id, secret: c.gsec };
    }
    const c = vcalls.get(String(req.cid || '')), sec = String(req.secret || '');
    if (!c || !c.guest || sec.length !== c.gsec.length || !crypto.timingSafeEqual(Buffer.from(sec), Buffer.from(c.gsec)))
      return a === 'guestCallPoll' ? { ok: true, call: { state: 'ended', reason: 'gone' } } : { ok: true };
    if (a === 'guestCallPoll') { c.seen.from = now; return { ok: true, call: { state: c.state, answer: c.answer, reason: c.reason, byMe: c.endedBy === c.from } }; }
    vcFinish(c, c.from, c.state === 'ringing' ? 'cancelled' : 'hangup');            // guestCallEnd
    return { ok: true };
  }
  async function callRoute(req) {
    if (GUEST_ACTIONS.has(req.action)) return guestRoute(req);
    const uid = globalThis.checkToken_(req.token); if (!uid) globalThis.fail_('Session expired. Please log in again.', 'AUTH');
    vcSweep(); const a = req.action, now = Date.now();
    if (a === 'callConfig') { const r = await iceServers(); return { ok: true, iceServers: r.servers, turn: r.turn }; }
    if (a === 'callStart') {
      const to = String(req.to || ''), kind = req.kind === 'video' ? 'video' : 'audio';
      const S0 = globalThis.readSettings_().values, peer = to && to !== uid ? globalThis.getAccount_(to, S0) : null;
      if (!peer || !peer.active || !peer.username || !globalThis.chatCanSee_(uid, to)) globalThis.fail_('That user was not found.', 'CALL');
      if (vbusy.has(uid)) globalThis.fail_('You are already in a call.', 'BUSY');
      if (vbusy.has(to)) globalThis.fail_((peer.name || peer.username) + ' is busy on another call.', 'BUSY');
      const me = globalThis.getAccount_(uid, S0), id = crypto.randomBytes(9).toString('hex');
      const c = { id, from: uid, to, fromName: (me && (me.name || me.username)) || 'Someone', kind, offer: vcSdp(req.offer), answer: null,
        state: 'ringing', t0: now, seen: { from: now, to: now }, endedBy: '', reason: '', endAt: 0 };
      vcalls.set(id, c); vbusy.set(uid, id); vbusy.set(to, id);
      PUSH.call(to, c).catch(() => {});                       // phone rings even when the app is closed
      return { ok: true, id };
    }
    if (a === 'callPoll') {
      const c = vcalls.get(String(req.cid || ''));
      if (req.cid) {                                       // I am in this call
        if (!c || (c.from !== uid && c.to !== uid)) return { ok: true, call: { state: 'ended', reason: 'gone' } };
        c.seen[c.from === uid ? 'from' : 'to'] = now;
        return { ok: true, call: { state: c.state, answer: c.from === uid ? c.answer : null, reason: c.reason, byMe: c.endedBy === uid } };
      }
      const cur = vcalls.get(vbusy.get(uid) || '');         // idle: is somebody calling me?
      if (cur && cur.to === uid && cur.state === 'ringing')
        return { ok: true, incoming: { id: cur.id, from: cur.from, fromName: cur.fromName, kind: cur.kind, offer: cur.offer, age: now - cur.t0 } };
      return { ok: true, incoming: null };
    }
    const c = vcalls.get(String(req.cid || ''));
    if (!c || (c.from !== uid && c.to !== uid)) globalThis.fail_('This call has ended.', 'CALL');
    if (a === 'callAnswer') {
      if (c.to !== uid || c.state !== 'ringing') globalThis.fail_('This call has ended.', 'CALL');
      c.answer = vcSdp(req.answer); c.state = 'active'; c.seen = { from: now, to: now };
      return { ok: true };
    }
    if (a === 'callEnd') {
      const why = String(req.reason || '');
      vcFinish(c, uid, c.state === 'ringing' ? (c.to === uid ? 'declined' : 'cancelled') : (why === 'failed' ? 'failed' : 'hangup'));
      return { ok: true };
    }
  }


  // ---------- Fast chat ticks: sent / delivered / seen (runs OUTSIDE the sheet queue, like call polling) ----------
  // The open chat asks this every ~1.5 s: new messages + "has the other person got / seen my messages?".
  // "Seen" is kept in memory the moment the other person's screen shows the chat, so the blue tick never waits behind slow sheet saves.
  const rtTyp = new Map();                               // 'typer>peer' -> last time the typer pressed a key
  const rtRead = new Map();                              // 'reader>peer' -> time of the newest message the reader has seen
  function chatLiveRoute(req) {
    const uid = globalThis.checkToken_(req.token); if (!uid) globalThis.fail_('Session expired. Please log in again.', 'AUTH');
    try { globalThis.touchSeen_(uid); } catch (e) {}      // any request = online (this also gives the sender the double tick)
    const to = String(req.with || '').trim();
    if (!to || to === uid || globalThis.isChatGroupId_(to)) return { ok: true, skip: true };
    if (!globalThis.chatCanSee_(uid, to)) globalThis.fail_('That user was not found.', 'ERR');
    const now = Date.now(), after = Number(req.after) || 0;
    const rows = globalThis.chatRows_().filter(r => (r.from === uid && r.to === to) || (r.from === to && r.to === uid));
    let newestIn = 0; rows.forEach(r => { if (r.from === to && r.t > newestIn) newestIn = r.t; });
    if (req.read && newestIn > (rtRead.get(uid + '>' + to) || 0)) rtRead.set(uid + '>' + to, newestIn);   // "I am looking at this chat right now"
    let out = rows.filter(r => r.t > after);
    if (!after && out.length > 300) out = out.slice(-300);
    const peerRead = Math.max(Number(globalThis.readPtr_(to)[uid] || 0), rtRead.get(to + '>' + uid) || 0);
    const ms = globalThis.seenMap_([to])[to] || 0;
    return { ok: true, messages: out.map(r => ({ id: r.id, t: r.t, mine: r.from === uid, text: r.text })), peerRead, peerSeen: ms, now, presence: ms ? globalThis.presence_(ms, now) : null,
      typing: now - (rtTyp.get(to + '>' + uid) || 0) < 5000 };
  }
  function chatTypingRoute(req) {                        // "I am typing" signal from the open chat (kept in memory only)
    const uid = globalThis.checkToken_(req.token); if (!uid) globalThis.fail_('Session expired. Please log in again.', 'AUTH');
    const to = String(req.with || '').trim();
    if (!to || to === uid || globalThis.isChatGroupId_(to) || !globalThis.chatCanSee_(uid, to)) return { ok: true };
    rtTyp.set(uid + '>' + to, Date.now());
    if (rtTyp.size > 2000) { const t = Date.now(); for (const [k, v] of rtTyp) if (t - v > 60000) rtTyp.delete(k); }
    return { ok: true };
  }

  // ---------- Ludo (2 to 4 players, kept in memory, the server is the referee: dice + rules run here) ----------
  // One-to-one: invite a single user. Group chat: the invite goes to EVERY member of the group; whoever accepts joins (max 4).
  // The host can start as soon as 2 people are in; the game also starts by itself when everybody has answered / the lobby is full / 90 s pass.
  const LUDO_ACTIONS = new Set(['ludoInvite', 'ludoPoll', 'ludoAccept', 'ludoStart', 'ludoRoll', 'ludoMove', 'ludoLeave']);
  const lgames = new Map(), lbusy = new Map();          // gameId -> game ; userId -> gameId
  const LU_SAFE = new Set([0, 8, 13, 21, 26, 34, 39, 47]);   // star + start squares (no capture)
  const LU_MAX = 4, LU_LOBBY_MS = 90000;
  const luColorsFor = n => n === 2 ? [0, 2] : [0, 1, 2, 3].slice(0, n);   // 2 players sit in opposite corners
  const luAbs = (ci, pos) => (13 * ci + pos) % 52;
  function luMovable(g, pi) {
    const out = [];
    if (!g.roll) return out;
    g.tokens[pi].forEach((pos, t) => {
      if (pos === 56) return;
      if (pos === -1 ? g.roll === 6 : pos + g.roll <= 56) out.push(t);
    });
    return out;
  }
  const luAlive = g => g.players.map((p, i) => i).filter(i => !g.out[i]);
  function luFinish(g, reason, winner) {
    if (g.state === 'over') return;
    g.state = 'over'; g.reason = reason; g.endAt = Date.now(); if (winner !== undefined) g.winner = winner;
    for (const id of g.all) if (lbusy.get(id) === g.id) lbusy.delete(id);
  }
  function luNote(g, text) { g.ev++; g.msg = text; }
  function luPass(g) {                                   // next player who is still in the game
    const n = g.players.length; let t = g.turn;
    for (let i = 0; i < n; i++) { t = (t + 1) % n; if (!g.out[t]) break; }
    g.turn = t; g.roll = 0; g.sixes = 0;
  }
  function luStartGame(g) {
    for (const p of g.pending) if (lbusy.get(p.id) === g.id) lbusy.delete(p.id);   // late / silent invitees are dropped
    g.pending = [];
    const n = g.players.length, now = Date.now();
    g.colors = luColorsFor(n); g.tokens = g.players.map(() => [-1, -1, -1, -1]); g.out = g.players.map(() => false);
    g.seen = g.players.map(() => now); g.turn = 0; g.roll = 0; g.sixes = 0; g.state = 'playing';
    luNote(g, g.players[0].name + ' starts');
  }
  function luInviteCheck(g) {                            // called after somebody accepted / declined / left the lobby
    if (g.state !== 'invite') return;
    if (g.players.length >= LU_MAX) return luStartGame(g);
    if (!g.pending.length) { if (g.players.length >= 2) luStartGame(g); else luFinish(g, 'declined'); }
  }
  function luDrop(g, pi, reason) {                       // a player leaves (or goes offline) during the game
    if (g.state !== 'playing' || g.out[pi]) return;
    g.out[pi] = true; if (lbusy.get(g.players[pi].id) === g.id) lbusy.delete(g.players[pi].id);
    const alive = luAlive(g);
    if (alive.length <= 1) { luFinish(g, reason, alive.length ? alive[0] : -1); return; }
    luNote(g, g.players[pi].name + ' left the game');
    if (g.turn === pi) luPass(g);
  }
  function luSweep() {
    const now = Date.now();
    for (const g of lgames.values()) {
      if (g.state === 'invite' && now - g.t0 > LU_LOBBY_MS) { if (g.players.length >= 2) luStartGame(g); else luFinish(g, 'noanswer'); }
      else if (g.state === 'playing') {
        g.players.forEach((p, i) => { if (!g.out[i] && now - g.seen[i] > 120000) luDrop(g, i, 'left'); });
      } else if (g.state === 'over' && now - g.endAt > 60000) lgames.delete(g.id);
    }
  }
  function luView(g, uid) {
    const me = g.players.findIndex(p => p.id === uid);
    return { id: g.id, state: g.state, players: g.players.map(p => ({ id: p.id, name: p.name })), pend: g.pending.map(p => p.name), host: me === 0,
      group: g.group ? g.group.name : '', me, colors: g.colors || luColorsFor(Math.max(2, g.players.length)), out: g.out || [],
      tokens: g.tokens || [], turn: g.turn, roll: g.roll, movable: g.state === 'playing' && g.turn === me ? luMovable(g, me) : [],
      winner: g.winner, reason: g.reason, ev: g.ev, msg: g.msg, last: g.last, left: Math.max(0, Math.ceil((LU_LOBBY_MS - (Date.now() - g.t0)) / 1000)) };
  }
  const luGone = { ok: true, game: { state: 'over', reason: 'gone', me: -1, players: [], tokens: [], movable: [], pend: [], out: [] } };
  async function ludoRoute(req) {
    const uid = globalThis.checkToken_(req.token); if (!uid) globalThis.fail_('Session expired. Please log in again.', 'AUTH');
    luSweep(); const a = req.action, now = Date.now();
    if (a === 'ludoInvite') {
      if (lbusy.has(uid)) globalThis.fail_('You are already in a Ludo game.', 'LUDO');
      const S0 = globalThis.readSettings_().values, me = globalThis.getAccount_(uid, S0);
      let invitees = [], group = null;
      if (req.group) {                                   // group chat: everybody in the group
        const gi = globalThis.chatGroupMembers_(String(req.group), uid);
        if (!gi) globalThis.fail_('Group not found.', 'LUDO');
        group = { id: gi.id, name: gi.name }; invitees = gi.members.filter(m => m.id !== uid);
        if (!invitees.length) globalThis.fail_('There is nobody else in this group.', 'LUDO');
      } else {                                           // one-to-one chat
        const to = String(req.to || ''), peer = to && to !== uid ? globalThis.getAccount_(to, S0) : null;
        if (!peer || !peer.active || !peer.username || !globalThis.chatCanSee_(uid, to)) globalThis.fail_('That user was not found.', 'LUDO');
        invitees = [{ id: to, name: peer.name || peer.username }];
      }
      const free = invitees.filter(m => !lbusy.has(m.id));
      if (!free.length) globalThis.fail_(invitees.length === 1 ? invitees[0].name + ' is busy in another Ludo game.' : 'Everybody in this group is busy in another Ludo game.', 'LUDO');
      const id = crypto.randomBytes(8).toString('hex');
      const g = { id, state: 'invite', group, players: [{ id: uid, name: (me && (me.name || me.username)) || 'Someone' }], pending: free.map(m => ({ id: m.id, name: m.name })),
        all: new Set([uid, ...free.map(m => m.id)]), colors: null, tokens: null, out: null, turn: 0, roll: 0, sixes: 0, winner: -1, reason: '', ev: 0, msg: '', last: null,
        t0: now, seen: [now], endAt: 0 };
      lgames.set(id, g); for (const x of g.all) lbusy.set(x, id);
      return { ok: true, id, invited: free.length, skipped: invitees.length - free.length };
    }
    if (a === 'ludoPoll') {
      if (req.gid) {
        const g = lgames.get(String(req.gid)); if (!g) return luGone;
        const pi = g.players.findIndex(p => p.id === uid); if (pi < 0) return luGone;
        if (g.seen) g.seen[pi] = now; return { ok: true, game: luView(g, uid) };
      }
      const cur = lgames.get(lbusy.get(uid) || '');
      if (cur && cur.state === 'invite' && cur.pending.some(p => p.id === uid))
        return { ok: true, incoming: { id: cur.id, fromName: cur.players[0].name, group: cur.group ? cur.group.name : '', total: cur.players.length + cur.pending.length } };
      return { ok: true, incoming: null };
    }
    const g = lgames.get(String(req.gid || ''));
    const pi = g ? g.players.findIndex(p => p.id === uid) : -1, pj = g ? g.pending.findIndex(p => p.id === uid) : -1;
    if (!g || (pi < 0 && pj < 0)) globalThis.fail_('This game has ended.', 'LUDO');
    if (a === 'ludoLeave') {
      if (g.state === 'invite') {
        if (pi === 0) luFinish(g, 'cancelled');
        else {
          if (pj >= 0) g.pending.splice(pj, 1); else g.players.splice(pi, 1);
          if (lbusy.get(uid) === g.id) lbusy.delete(uid);
          luInviteCheck(g);
        }
      } else if (g.state === 'playing' && pi >= 0) luDrop(g, pi, 'resigned');
      return { ok: true };
    }
    if (a === 'ludoAccept') {
      if (g.state !== 'invite' || pj < 0) globalThis.fail_('This invite is no longer open.', 'LUDO');
      const p = g.pending.splice(pj, 1)[0];
      if (g.players.length >= LU_MAX) { if (lbusy.get(uid) === g.id) lbusy.delete(uid); globalThis.fail_('This game is already full (4 players).', 'LUDO'); }
      g.players.push(p); luNote(g, p.name + ' joined'); luInviteCheck(g);
      return { ok: true };
    }
    if (a === 'ludoStart') {
      if (g.state !== 'invite' || pi !== 0) globalThis.fail_('Only the person who invited can start the game.', 'LUDO');
      if (g.players.length < 2) globalThis.fail_('Wait until at least one person joins.', 'LUDO');
      luStartGame(g); return { ok: true };
    }
    if (g.state !== 'playing' || pi < 0 || g.turn !== pi || g.out[pi]) globalThis.fail_('It is not your turn.', 'LUDO');
    if (a === 'ludoRoll') {
      if (g.roll) globalThis.fail_('Move a token first.', 'LUDO');
      const r = 1 + crypto.randomInt(6); g.last = { by: pi, v: r };
      if (r === 6 && g.sixes === 2) { luPass(g); luNote(g, 'Three sixes in a row - turn lost'); return { ok: true }; }
      g.roll = r; g.sixes = r === 6 ? g.sixes + 1 : 0;
      if (!luMovable(g, pi).length) { luPass(g); luNote(g, 'Rolled ' + r + ' - no move'); }
      else luNote(g, 'Rolled ' + r);
      return { ok: true };
    }
    if (a === 'ludoMove') {
      const t = Number(req.token_i), mv = luMovable(g, pi);
      if (!mv.includes(t)) globalThis.fail_('That token cannot move.', 'LUDO');
      const ci = g.colors[pi], roll = g.roll, from = g.tokens[pi][t];
      const to = from === -1 ? 0 : from + roll; g.tokens[pi][t] = to;
      let extra = roll === 6, text = 'Moved';
      if (to <= 50) {
        const ab = luAbs(ci, to);
        if (!LU_SAFE.has(ab)) {
          g.players.forEach((_, opp) => {
            if (opp === pi || g.out[opp]) return;
            const oc = g.colors[opp];
            g.tokens[opp].forEach((op, k) => { if (op >= 0 && op <= 50 && luAbs(oc, op) === ab) { g.tokens[opp][k] = -1; extra = true; text = 'Captured a token!'; } });
          });
        }
      } else if (to === 56) { extra = true; text = 'Token reached home!'; }
      g.roll = 0;
      if (g.tokens[pi].every(x => x === 56)) { luFinish(g, 'won', pi); luNote(g, g.players[pi].name + ' wins!'); return { ok: true }; }
      if (!extra) luPass(g);
      luNote(g, text); return { ok: true };
    }
  }

  // ---------- Deploy tab (main admin only): publish updated files to GitHub; Render auto-deploys from the branch ----------
  // Needs env vars on Render:  GITHUB_TOKEN (fine-grained token, Contents: read & write on ONE repo), GITHUB_REPO ("owner/name"), optional GITHUB_BRANCH (default main).
  const DEPLOY_ACTIONS = new Set(['deployStatus', 'deployRepos', 'deployFiles', 'deployUpload', 'deployHistory', 'deployRestore', 'deployProgress', 'deployDownload', 'deployZip', 'renderStatus', 'renderDeploy', 'deployDone', 'verFiles', 'verBuild', 'verClone', 'verList', 'verTicket', 'verDelete']);
  const GH = { repo: String(env.GITHUB_REPO || '').trim(), branch: String(env.GITHUB_BRANCH || 'main').trim(), token: String(env.GITHUB_TOKEN || '').trim() };
  const DEP_BACKEND = /^(server\.js|code\.gs|package\.json|google-store\.js|gas-shim\.js)$/i;   // changing these changes the server itself (only a warning in the app, never blocks)
  const DEP_MAX = 25 * 1024 * 1024, DEP_TOTAL = 60 * 1024 * 1024, DEP_FILES = 300, CLONE_MAX = 95 * 1024 * 1024;   // CLONE_MAX: apk/zip in clone-src/ (GitHub itself refuses files over 100 MB)   // generous limits: any file type (text or binary), many files
  const depBase = p => String(p).split('/').pop();
  function depPathOk(p) {
    p = String(p || '');
    return p.length > 0 && p.length < 240 && !/[\\:*?"<>|\x00-\x1f]/.test(p) && !p.startsWith('/') && !p.includes('..') && !p.includes('//')
      && p.split('/').every(s => s && s !== '.git' && s !== 'node_modules');
  }
  async function gh(method, url, body, repo) {          // repo: optional "owner/name" (default = GITHUB_REPO)
    let r, j;
    for (let tries = 0; ; tries++) {
      r = await fetch('https://api.github.com/repos/' + (repo || GH.repo) + url, { method,
        headers: { Authorization: 'Bearer ' + GH.token, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', 'User-Agent': 'attendance-app-deploy', 'Content-Type': 'application/json' },
        body: body ? JSON.stringify(body) : undefined });
      j = await r.json().catch(() => ({}));
      const limited = (r.status === 403 || r.status === 429) && /rate limit|abuse|retry/i.test(String(j.message || ''));
      if (!limited || tries >= 4) break;                // many files at once can hit GitHub's "secondary rate limit": wait a little and try again
      const ra = Number(r.headers.get('retry-after')) || 0;
      await new Promise(res => setTimeout(res, Math.min(60000, ra ? ra * 1000 : 8000 * (tries + 1))));
    }
    if (!r.ok) {
      const why = r.status === 401 ? 'GitHub rejected the token (expired or wrong). Make a new token and update GITHUB_TOKEN on Render.'
        : r.status === 404 ? 'GitHub could not find the repository, branch or file. Check GITHUB_REPO / GITHUB_BRANCH and that the token has access to that repository.'
        : r.status === 403 ? 'GitHub refused: ' + (j.message || 'no reason given') + ' — failed step: ' + method + ' ' + url.split('?')[0].slice(0, 60) + ' on ' + (repo || GH.repo) + (r.headers.get('x-accepted-github-permissions') ? ' (needs: ' + r.headers.get('x-accepted-github-permissions') + ')' : '') + '. Token in use starts with: ' + GH.token.slice(0, 14) + '…' + GH.token.slice(-4)
        : r.status === 422 ? 'GitHub could not save this change (' + (j.message || 'conflict') + '). Refresh the list and try again.'
        : 'GitHub error ' + r.status + ': ' + (j.message || '');
      globalThis.fail_(why, 'GITHUB');
    }
    return j;
  }
  const ghPath = p => p.split('/').map(encodeURIComponent).join('/');
  const gitBlobSha = buf => crypto.createHash('sha1').update(Buffer.concat([Buffer.from('blob ' + buf.length + '\0'), buf])).digest('hex');
  function depCheckSyntax(path, buf) {          // returns a warning text (never blocks the upload)
    try {
      const text = buf.toString('utf8');
      if (/\.(js|gs)$/i.test(path)) new vm.Script(text.replace(/^#!.*/, ''), { filename: path });
      else if (/\.json$/i.test(path)) JSON.parse(text);
    } catch (e) { return path + ': ' + e.message; }
    return '';
  }
  const depCommits = list => (Array.isArray(list) ? list : []).map(c => ({ sha: c.sha, short: String(c.sha).slice(0, 7), msg: String((c.commit && c.commit.message) || '').split('\n')[0],
    by: c.commit && c.commit.author ? c.commit.author.name : '', at: c.commit && c.commit.author ? c.commit.author.date : '' }));
  // ONE commit for all the files (so Render redeploys once, with a consistent set of files)
  const depRepoOk = r => /^[A-Za-z0-9_.\-]{1,100}\/[A-Za-z0-9_.\-]{1,100}$/.test(String(r || '')) && !String(r).split('/').some(x => /^\.+$/.test(x));
  const depBranchOk = b => /^[\w.\-\/]{1,100}$/.test(String(b || '')) && !String(b).includes('..');
  function depTarget(req) {                        // which repository + branch an action works on (default: the one in the env vars)
    const repo = String(req.repo || '').trim() || GH.repo, branch = String(req.branch || '').trim() || (repo === GH.repo ? GH.branch : '');
    if (!depRepoOk(repo)) globalThis.fail_('Invalid repository name.', 'DEPLOY');
    if (branch && !depBranchOk(branch)) globalThis.fail_('Invalid branch name.', 'DEPLOY');
    return { repo, branch };
  }
  async function depDefaultBranch(repo) { const j = await gh('GET', '', null, repo); return j.default_branch || 'main'; }
  async function depCommit(files, message, repo, branch) {          // files: [{ path, buf: Buffer }]
    repo = repo || GH.repo; branch = branch || GH.branch;
    const br = encodeURIComponent(branch);
    let ref;
    try { ref = await gh('GET', '/git/ref/heads/' + br, null, repo); }
    catch (e) {                                     // a brand-new EMPTY repository has no branch yet: the first file creates it, then the rest is one normal commit
      if (e.code !== 'GITHUB') throw e;
      let empty = false;
      try { await gh('GET', '/commits?per_page=1', null, repo); } catch (e2) { empty = e2.code === 'GITHUB' && /409|empty/i.test(e2.message); }
      if (!empty) throw e;
      const f0 = files[0];
      await gh('PUT', '/contents/' + ghPath(f0.path), { message, content: f0.buf.toString('base64') }, repo);
      if (files.length === 1) return { sha: '', url: 'https://github.com/' + repo, changed: [{ path: f0.path, isNew: true }], skipped: [], repo, branch };
      files = files.slice(1);
      ref = await gh('GET', '/git/ref/heads/' + br, null, repo);
    }
    const head = ref.object.sha;
    const hc = await gh('GET', '/git/commits/' + head, null, repo);
    const tree = await gh('GET', '/git/trees/' + hc.tree.sha + '?recursive=1', null, repo);
    const cur = new Map((tree.tree || []).filter(x => x.type === 'blob').map(x => [x.path, x.sha]));
    const changed = files.filter(f => cur.get(f.path) !== gitBlobSha(f.buf));
    const skipped = files.filter(f => !changed.includes(f)).map(f => f.path);
    if (!changed.length) return { unchanged: true, skipped, repo, branch };
    const entries = [];
    for (const f of changed) {                      // every file goes up as a blob, so text and binary (images, zip, fonts …) work the same
      const bl = await gh('POST', '/git/blobs', { content: f.buf.toString('base64'), encoding: 'base64' }, repo);
      if (changed.length > 10) await new Promise(res => setTimeout(res, 120));
      entries.push({ path: f.path, mode: '100644', type: 'blob', sha: bl.sha });
    }
    const nt = await gh('POST', '/git/trees', { base_tree: hc.tree.sha, tree: entries }, repo);
    const nc = await gh('POST', '/git/commits', { message, tree: nt.sha, parents: [head] }, repo);
    await gh('PATCH', '/git/refs/heads/' + br, { sha: nc.sha }, repo);
    return { sha: String(nc.sha).slice(0, 7), url: nc.html_url, changed: changed.map(f => ({ path: f.path, isNew: !cur.has(f.path) })), skipped, repo, branch };
  }
  // used by the WhatsApp helper (menu 4 = VCS): the main admin's number sends files, they go to GitHub in ONE commit, Render redeploys.  The browser cache stamp is refreshed when the new version starts (see start-up below).
  globalThis.WA_DEPLOY_ = async (files, message, opts) => {
    if (!(GH.repo && GH.token)) throw new Error('GitHub connect nahi hai (Render me GITHUB_TOKEN aur GITHUB_REPO daalo).');
    if (!Array.isArray(files) || !files.length || files.length > ((opts && opts.many) ? DEP_FILES : 20)) throw new Error((opts && opts.many) ? '1 se ' + DEP_FILES + ' file bhejo.' : '1 se 20 file bhejo.');
    let total = 0; const seen = new Set(), bufs = [];
    for (const f of files) {
      if (!f || !depPathOk(f.path)) throw new Error('"' + (f && f.path) + '" sahi file path nahi hai.');
      if (seen.has(f.path)) throw new Error('"' + f.path + '" do baar aayi.'); seen.add(f.path);
      total += f.buf.length; if (f.buf.length > DEP_MAX || total > DEP_TOTAL) throw new Error('Files bahut badi hain (max ' + (DEP_MAX / 1048576) + ' MB har file).');
      bufs.push({ path: f.path, buf: f.buf });
    }
    const r = await depCommit(bufs, String(message || 'Update (from WhatsApp)').slice(0, 120), GH.repo, GH.branch);
    if (!r.unchanged) await withWb(() => { globalThis.PropertiesService.getScriptProperties().setProperty('DEPLOY_PENDING', '1'); });
    return r;
  };

  // ---------- Version tab: build an Android APK from chosen repository files (GitHub Actions workflow .github/workflows/build-apk.yml) ----------
  const VER_WF = 'build-apk.yml';
  function verPathOk(p) {
    p = String(p || '');
    return p.length > 0 && p.length < 200 && /^[\w.\-\/]+$/.test(p) && !p.startsWith('/') && !p.includes('..') && !p.includes('//')
      && p.split('/').every(s => s && !s.startsWith('.') && s !== 'node_modules');
  }
  async function verGh(method, url, body) {
    try { return await gh(method, url, body); }
    catch (e) {
      if (e.code === 'GITHUB' && /could not find/i.test(e.message)) globalThis.fail_('The file .github/workflows/' + VER_WF + ' was not found on branch "' + GH.branch + '". Upload it to the repository first.', 'VERWF');
      if (e.code === 'GITHUB' && /refused/i.test(e.message)) globalThis.fail_('GitHub refused. Give the token “Actions: Read and write” and “Contents: Read and write” permission (Fine-grained token → Repository permissions).', 'GITHUB');
      throw e;
    }
  }
  async function verRoute(a, req) {
    if (a === 'verFiles') {
      const t = await gh('GET', '/git/trees/' + encodeURIComponent(GH.branch) + '?recursive=1');
      return { ok: true, truncated: !!t.truncated, files: (t.tree || []).filter(x => x.type === 'blob' && verPathOk(x.path)).map(x => ({ path: x.path, size: x.size || 0 })) };
    }
    if (a === 'verList') {
      const [rr, rl] = await Promise.all([verGh('GET', '/actions/workflows/' + VER_WF + '/runs?per_page=25'), gh('GET', '/releases?per_page=30')]);
      const rel = new Map((Array.isArray(rl) ? rl : []).filter(r => /^apk-\d+$/.test(r.tag_name)).map(r => [r.tag_name, r]));
      return { ok: true, builds: (rr.workflow_runs || []).map(r => {
        const x = rel.get('apk-' + r.run_number), as = x && (x.assets || []).find(q => /\.apk$/i.test(q.name));
        return { id: r.id, no: r.run_number, status: r.status, conclusion: r.conclusion, at: r.created_at, url: r.html_url, title: r.display_title || '',
          asset: as ? { id: as.id, name: as.name, size: as.size } : null };
      }) };
    }
    if (a === 'verBuild') {
      const files = Array.isArray(req.files) ? [...new Set(req.files.map(String))] : [];
      if (!files.length || files.length > 400) globalThis.fail_('Choose the files for the app first.', 'VER');
      if (!files.includes('index.html')) globalThis.fail_('index.html must be selected — it is the first screen of the app.', 'VER');
      const t = await gh('GET', '/git/trees/' + encodeURIComponent(GH.branch) + '?recursive=1');
      const have = new Set((t.tree || []).filter(x => x.type === 'blob' && verPathOk(x.path)).map(x => x.path));
      const gone = files.find(f => !have.has(f)); if (gone) globalThis.fail_('"' + gone + '" is not in the repository.', 'VER');
      const name = String(req.appName || '').trim(), id = String(req.appId || '').trim(), ver = String(req.version || '').trim();
      if (!/^[\w][\w .\-]{0,29}$/.test(name)) globalThis.fail_('App name: 1–30 letters, numbers, space, dot or dash.', 'VER');
      if (!/^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)+$/i.test(id) || id.length > 60) globalThis.fail_('Package id must look like com.yourname.app', 'VER');
      if (!/^\d+(\.\d+){0,3}$/.test(ver)) globalThis.fail_('Version must look like 1.0 or 2.3.1', 'VER');
      const csv = files.join(',');
      if (csv.length > 30000) globalThis.fail_('Too many files selected.', 'VER');
      await verGh('POST', '/actions/workflows/' + VER_WF + '/dispatches', { ref: GH.branch, inputs: { files: csv, app_name: name, app_id: id, version: ver } });
      return { ok: true };
    }
    if (a === 'verClone') {                         // Cloner: one APK per name, each with its own package id so all can be installed side by side
      const zip = String(req.zip || '').trim(), apk = String(req.apk || '').trim();      // optional: an uploaded .zip or .apk in the repo is the app (no file list needed)
      if (zip && apk) globalThis.fail_('Choose either a zip or an apk, not both.', 'VER');
      const files = (zip || apk) ? ['index.html'] : (Array.isArray(req.files) ? [...new Set(req.files.map(String))] : []);
      if (!files.length || files.length > 400) globalThis.fail_('Choose the files for the app first.', 'VER');
      if (!files.includes('index.html')) globalThis.fail_('index.html must be selected — it is the first screen of the app.', 'VER');
      const t = await gh('GET', '/git/trees/' + encodeURIComponent(GH.branch) + '?recursive=1');
      const have = new Set((t.tree || []).filter(x => x.type === 'blob' && verPathOk(x.path)).map(x => x.path));
      if (apk) { if (!verPathOk(apk) || !/\.apk$/i.test(apk) || !have.has(apk)) globalThis.fail_('The uploaded apk was not found in the repository.', 'VER'); }
      else if (zip) { if (!verPathOk(zip) || !/\.zip$/i.test(zip) || !have.has(zip)) globalThis.fail_('The uploaded zip was not found in the repository.', 'VER'); }
      else { const gone = files.find(f => !have.has(f)); if (gone) globalThis.fail_('"' + gone + '" is not in the repository.', 'VER'); }
      const ver = String(req.version || '').trim();
      if (!/^\d+(\.\d+){0,3}$/.test(ver)) globalThis.fail_('Version must look like 1.0 or 2.3.1', 'VER');
      const base = String(req.baseId || '').trim().toLowerCase();                      // e.g. com.ks.clone
      if (!/^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)+$/.test(base) || base.length > 45) globalThis.fail_('Package prefix must look like com.ks.clone', 'VER');
      const items = (Array.isArray(req.items) ? req.items : []).slice(0, 20);
      if (!items.length) globalThis.fail_('Add at least one clone name.', 'VER');
      const names = items.map(x => String(x || '').trim());
      if (names.some(n => !/^[\w][\w .\-]{0,29}$/.test(n))) globalThis.fail_('Each name: 1–30 letters, numbers, space, dot or dash.', 'VER');
      const csv = files.join(',');
      if (csv.length > 30000) globalThis.fail_('Too many files selected.', 'VER');
      const start = Math.max(1, Math.min(999, parseInt(req.startNo, 10) || 1));
      let started = 0;
      for (let i = 0; i < names.length; i++) {
        const id = base + String(start + i).padStart(2, '0');                           // com.ks.clone + 01 → com.ks.clone01 (unique per clone)
        await verGh('POST', '/actions/workflows/' + VER_WF + '/dispatches', { ref: GH.branch, inputs: { files: csv, app_name: names[i], app_id: id, version: ver, zip, apk } });
        started++;
        await new Promise(r => setTimeout(r, 1500));                                      // be gentle with the GitHub API
      }
      return { ok: true, started };
    }
    if (a === 'verDelete') {                                        // remove old APK builds: the release (the .apk file), its tag and the build log
      const items = (Array.isArray(req.items) ? req.items : []).slice(0, 30);
      let done = 0;
      for (const it of items) {
        const rid = String(it && it.id || ''), no = String(it && it.no || '');
        if (!/^\d+$/.test(rid) || !/^\d+$/.test(no)) continue;
        try { const rl = await gh('GET', '/releases/tags/apk-' + no); await gh('DELETE', '/releases/' + rl.id); } catch (e) { if (e.code !== 'GITHUB') throw e; }
        try { await gh('DELETE', '/git/refs/tags/apk-' + no); } catch (e) { if (e.code !== 'GITHUB') throw e; }
        try { await gh('DELETE', '/actions/runs/' + rid); } catch (e) { if (e.code !== 'GITHUB') throw e; }
        done++;
      }
      return { ok: true, deleted: done };
    }
    if (a === 'verTicket') {
      const aid = String(req.asset || ''); if (!/^\d+$/.test(aid)) globalThis.fail_('Invalid file.', 'VER');
      const exp = Date.now() + 120000;
      return { ok: true, id: 'apk:' + aid, ticket: exp + '.' + updTicketSig('apk:' + aid, exp) };
    }
  }
  // used by the WhatsApp helper (help menu > APK): same actions as the Version tab - build, list, download link / file
  const VER_SKIP_SRV = /^(server\.js|code\.gs|gas-shim\.js|google-store\.js|package(-lock)?\.json|readme\.md)$/i;
  const verWebFileSrv = p => /\.(html|js|css|json|png|jpe?g|gif|webp|svg|ico|woff2?|ttf|webmanifest|mp3|wav|mp4)$/i.test(p) && !VER_SKIP_SRV.test(p) && !/^(test|docs|\.github)\//i.test(p);
  globalThis.WA_APK_ = {
    list: async () => (await verRoute('verList', {})).builds,
    build: async (name, id, ver) => {
      const f = await verRoute('verFiles', {}), files = f.files.map(x => x.path).filter(verWebFileSrv);
      if (!files.includes('index.html')) globalThis.fail_('index.html GitHub repo me nahi mila.', 'VER');
      return verRoute('verBuild', { files, appName: name, appId: id, version: ver });
    },
    link: assetId => {                                                            // signed download link, valid 6 hours ('' when the public address is unknown)
      const base = String(env.RENDER_EXTERNAL_URL || env.PUBLIC_URL || '').replace(/\/+$/, ''); if (!base || !/^\d+$/.test(String(assetId))) return '';
      const exp = Date.now() + 6 * 3600e3, id = 'apk:' + assetId;
      return base + '/updates/download?id=' + encodeURIComponent(id) + '&k=' + exp + '.' + updTicketSig(id, exp);
    },
    file: async assetId => {
      if (!/^\d+$/.test(String(assetId))) throw new Error('Galat file.');
      const r = await fetch('https://api.github.com/repos/' + GH.repo + '/releases/assets/' + assetId, { headers: { Authorization: 'Bearer ' + GH.token, Accept: 'application/octet-stream', 'X-GitHub-Api-Version': '2022-11-28', 'User-Agent': 'attendance-app-deploy' } });
      if (!r.ok) throw new Error('GitHub se APK nahi mili (error ' + r.status + ').');
      return Buffer.from(await r.arrayBuffer());
    },
    cfgGet: () => withWb(() => { try { return JSON.parse(globalThis.PropertiesService.getScriptProperties().getProperty('WA_APK_CFG') || 'null'); } catch (e) { return null; } }),
    cfgSet: c => withWb(() => { globalThis.PropertiesService.getScriptProperties().setProperty('WA_APK_CFG', JSON.stringify(c)); return true; })
  };
  // ---------- Render: manual deploy + status. Env on Render: RENDER_API_KEY + RENDER_SERVICE_ID (status and deploy), or only RENDER_DEPLOY_HOOK (deploy button only) ----------
  const RD = { key: String(env.RENDER_API_KEY || '').trim(), svc: String(env.RENDER_SERVICE_ID || '').trim(), hook: String(env.RENDER_DEPLOY_HOOK || '').trim() };
  async function rdApi(method, url, body) {
    const r = await fetch('https://api.render.com/v1' + url, { method, headers: { Authorization: 'Bearer ' + RD.key, Accept: 'application/json', 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) globalThis.fail_(r.status === 401 ? 'Render rejected the API key. Check RENDER_API_KEY.' : r.status === 404 ? 'Render could not find the service. Check RENDER_SERVICE_ID (looks like srv-xxxxxxxx).' : 'Render error ' + r.status + ': ' + (j.message || ''), 'RENDER');
    return j;
  }
  async function renderRoute(a, req, ghReady) {
    const canStatus = !!(RD.key && RD.svc), canDeploy = canStatus || !!RD.hook;
    if (a === 'renderStatus') {
      const out = { ok: true, canStatus, canDeploy, deploys: [], head: null };
      const headP = ghReady ? gh('GET', '/commits/' + encodeURIComponent(GH.branch)).then(c => { out.head = { sha: c.sha, short: String(c.sha).slice(0, 7), msg: String((c.commit && c.commit.message) || '').split('\n')[0], at: c.commit && c.commit.author ? c.commit.author.date : '' }; }).catch(e => { out.headErr = e.message; }) : Promise.resolve();
      const depP = canStatus ? rdApi('GET', '/services/' + encodeURIComponent(RD.svc) + '/deploys?limit=6') : Promise.resolve(null);   // GitHub + Render at the same time
      const [, l] = await Promise.all([headP, depP]);
      if (canStatus) out.deploys = (Array.isArray(l) ? l : []).map(x => x.deploy || x).map(d => ({ id: d.id, status: d.status, trigger: d.trigger || '', at: d.createdAt, done: d.finishedAt || '',
          sha: d.commit ? String(d.commit.id || '') : '', msg: d.commit ? String(d.commit.message || '').split('\n')[0] : '' }));
      return out;
    }
    if (!canDeploy) globalThis.fail_('Render is not connected. Add RENDER_API_KEY + RENDER_SERVICE_ID (or RENDER_DEPLOY_HOOK) on Render first.', 'NORENDER');
    if (canStatus) { const d = await rdApi('POST', '/services/' + encodeURIComponent(RD.svc) + '/deploys', { clearCache: req.clearCache === true ? 'clear' : 'do_not_clear' }); return { ok: true, id: (d.deploy || d).id || '' }; }
    const r = await fetch(RD.hook, { method: 'POST' });
    if (!r.ok) globalThis.fail_('The Render deploy hook was refused (error ' + r.status + ').', 'RENDER');
    return { ok: true, id: '' };
  }
  async function deployRoute(req) {
    const uid = globalThis.checkToken_(req.token);
    if (!uid) globalThis.fail_('Session expired. Please log in again.', 'AUTH');
    if (uid !== 'ADMIN') globalThis.fail_('Only the main admin can use Deploy.', 'PERM');
    const a = req.action, ready = !!(GH.repo && GH.token);
    if (a === 'deployStatus') return { ok: true, configured: ready, repo: GH.repo, branch: GH.branch };
    if (a === 'renderStatus' || a === 'renderDeploy') return renderRoute(a, req, ready);
    if (a === 'deployDone') {                      // the LAST deploy of an upload is live: save a new stamp - browsers clear their saved copy once when they see it change
      const stamp = String(Date.now());
      globalThis.PropertiesService.getScriptProperties().setProperty('DEPLOY_STAMP', stamp);
      return { ok: true, stamp };
    }
    if (!ready) globalThis.fail_('GitHub is not connected yet. Add GITHUB_TOKEN and GITHUB_REPO on Render first.', 'NOGH');
    const S0 = globalThis.readSettings_().values, acc = globalThis.getAccount_('ADMIN', S0) || {};
    const ctx = { uid: 'ADMIN', username: acc.username || 'admin', name: acc.name || '' };
    if (a === 'deployRepos') {                     // every repository this token can write to (for the "which repository?" choice)
      const out = [];
      for (let pg = 1; pg <= 3; pg++) {
        const r = await fetch('https://api.github.com/user/repos?per_page=100&sort=pushed&page=' + pg, { headers: { Authorization: 'Bearer ' + GH.token, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', 'User-Agent': 'attendance-app-deploy' } });
        const j = await r.json().catch(() => []);
        if (!r.ok) { if (pg === 1) globalThis.fail_(r.status === 401 ? 'GitHub rejected the token (expired or wrong). Make a new token and update GITHUB_TOKEN on Render.' : 'GitHub could not list the repositories (error ' + r.status + ').', 'GITHUB'); break; }
        (Array.isArray(j) ? j : []).forEach(x => { if (!x.archived && !(x.permissions && x.permissions.push === false)) out.push({ repo: x.full_name, private: !!x.private, branch: x.default_branch || 'main', empty: x.size === 0, at: x.pushed_at || '' }); });
        if (!Array.isArray(j) || j.length < 100) break;
      }
      if (GH.repo && !out.some(x => x.repo === GH.repo)) out.unshift({ repo: GH.repo, private: true, branch: GH.branch, empty: false, at: '' });
      return { ok: true, repos: out, current: GH.repo };
    }
    if (a === 'deployFiles') {
      const T = depTarget(req); if (!T.branch) T.branch = await depDefaultBranch(T.repo);
      const [t, cm] = await Promise.all([gh('GET', '/git/trees/' + encodeURIComponent(T.branch) + '?recursive=1', null, T.repo), gh('GET', '/commits?sha=' + encodeURIComponent(T.branch) + '&per_page=15', null, T.repo)])
        .catch(e => { if (T.repo !== GH.repo && e.code === 'GITHUB') return [{ tree: [] }, []]; throw e; });   // another repository that is still empty: just no files yet
      const files = (t.tree || []).filter(x => x.type === 'blob' && depPathOk(x.path)).slice(0, 3000).map(x => ({ path: x.path, size: x.size || 0 }));
      return { ok: true, files, commits: depCommits(cm) };
    }
    if (a === 'deployProgress') {                 // the same "x/3" checks GitHub shows next to a commit (Render's deploy is one of them)
      const c = await gh('GET', '/commits/' + encodeURIComponent(GH.branch));
      const items = []; let limited = false;
      const [st, ck] = await Promise.all([                                    // the two GitHub calls run at the same time
        gh('GET', '/commits/' + c.sha + '/status').catch(e => { if (e.code === 'GITHUB') { limited = true; return null; } throw e; }),
        gh('GET', '/commits/' + c.sha + '/check-runs?per_page=50').catch(e => { if (e.code === 'GITHUB') { limited = true; return null; } throw e; })]);
      if (st) (st.statuses || []).forEach(x => items.push({ name: String(x.context || 'Status'), state: x.state === 'success' ? 'ok' : x.state === 'pending' ? 'wait' : 'bad' }));
      if (ck) (ck.check_runs || []).forEach(x => items.push({ name: String(x.name || 'Check'),
        state: x.status !== 'completed' ? 'wait' : (['success', 'neutral', 'skipped'].includes(x.conclusion) ? 'ok' : 'bad') }));
      const done = items.filter(x => x.state === 'ok').length, bad = items.some(x => x.state === 'bad');
      return { ok: true, sha: c.sha, short: String(c.sha).slice(0, 7), msg: String((c.commit && c.commit.message) || '').split('\n')[0],
        at: c.commit && c.commit.author ? c.commit.author.date : '', total: items.length, done, items, limited,
        state: bad ? 'failure' : (items.length && done === items.length ? 'success' : 'pending') };
    }
    if (a.startsWith('ver')) return verRoute(a, req);
    if (a === 'deployHistory') {
      const path = String(req.path || ''); if (!depPathOk(path)) globalThis.fail_('Invalid file.', 'DEPLOY');
      return { ok: true, commits: depCommits(await gh('GET', '/commits?sha=' + encodeURIComponent(GH.branch) + '&path=' + encodeURIComponent(path) + '&per_page=15')) };
    }
    if (a === 'deployUpload') {
      const files = Array.isArray(req.files) ? req.files : [];
      if (!files.length || files.length > DEP_FILES) globalThis.fail_('Choose between 1 and ' + DEP_FILES + ' files.', 'DEPLOY');
      let total = 0; const seen = new Set(), bufs = [], warn = [];
      for (const f of files) {
        if (!f || !depPathOk(f.path)) globalThis.fail_('"' + (f && f.path) + '" is not a valid file path.', 'DEPLOY');
        if (seen.has(f.path)) globalThis.fail_('"' + f.path + '" was chosen twice.', 'DEPLOY'); seen.add(f.path);
        const buf = typeof f.b64 === 'string' ? Buffer.from(f.b64, 'base64') : Buffer.from(String(f.content || ''), 'utf8');
        total += buf.length;
        const big = /^clone-src\/[\w.\-]+\.(apk|zip)$/i.test(f.path) && files.length === 1;   // Cloner source: one file, up to CLONE_MAX
        if (big ? buf.length > CLONE_MAX : (buf.length > DEP_MAX || total > DEP_TOTAL)) globalThis.fail_('The files are too big for one upload (max ' + ((big ? CLONE_MAX : DEP_MAX) / 1048576) + ' MB' + (big ? '' : ' each, ' + (DEP_TOTAL / 1048576) + ' MB together') + ').', 'DEPLOY');
        const w = depCheckSyntax(f.path, buf); if (w) warn.push(w);
        bufs.push({ path: f.path, buf });
      }
      const msg = String(req.message || '').trim().slice(0, 120) || ('Update ' + bufs.map(f => depBase(f.path)).slice(0, 6).join(', ') + ' (from the app)');
      const T = depTarget(req); if (!T.branch) T.branch = await depDefaultBranch(T.repo);
      const r = await depCommit(bufs, msg, T.repo, T.branch);
      if (!r.unchanged) globalThis.logActivity_('deployUpload', ctx, { path: (T.repo === GH.repo ? '' : T.repo + ': ') + r.changed.map(x => x.path).join(', ').slice(0, 400) });
      return Object.assign({ ok: true, warnings: warn }, r);
    }
    if (a === 'deployRestore') {
      const path = String(req.path || ''), sha = String(req.sha || '');
      if (!depPathOk(path) || !/^[0-9a-f]{7,40}$/.test(sha)) globalThis.fail_('Invalid request.', 'DEPLOY');
      const old = await gh('GET', '/contents/' + ghPath(path) + '?ref=' + sha);
      if (!old || !old.content) globalThis.fail_('Could not read that version.', 'DEPLOY');
      const r = await depCommit([{ path, buf: Buffer.from(old.content, 'base64') }], 'Restore ' + depBase(path) + ' to ' + sha.slice(0, 7) + ' (from the app)');
      if (!r.unchanged) globalThis.logActivity_('deployRestore', ctx, { path });
      return Object.assign({ ok: true }, r);
    }
    if (a === 'deployDownload') {                  // one file of the website, sent back as base64 so the app can save it
      const path = String(req.path || ''); if (!depPathOk(path)) globalThis.fail_('Invalid file.', 'DEPLOY');
      const t = await gh('GET', '/git/trees/' + encodeURIComponent(GH.branch) + '?recursive=1');
      const hit = (t.tree || []).find(x => x.type === 'blob' && x.path === path);
      if (!hit) globalThis.fail_('"' + path + '" is not in the repository.', 'DEPLOY');
      const bl = await gh('GET', '/git/blobs/' + hit.sha);
      return { ok: true, name: depBase(path), path, b64: String(bl.content || '').replace(/\s/g, '') };
    }
    if (a === 'deployZip') {                       // the whole website (current branch) as a ZIP
      const r = await fetch('https://api.github.com/repos/' + GH.repo + '/zipball/' + encodeURIComponent(GH.branch), { redirect: 'follow',
        headers: { Authorization: 'Bearer ' + GH.token, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', 'User-Agent': 'attendance-app-deploy' } });
      if (!r.ok) globalThis.fail_('GitHub could not make the ZIP (error ' + r.status + '). Check the token has Contents access.', 'GITHUB');
      const buf = Buffer.from(await r.arrayBuffer());
      return { ok: true, name: (GH.repo.split('/').pop() || 'website') + '-' + GH.branch + '.zip', b64: buf.toString('base64') };
    }
  }

  // ---------- "X is online": a phone notification to the main admin when a user opens the app again after being away ----------
  const ONLINE_AWAY = 10 * 60 * 1000, bootAt = Date.now();             // away for 10+ minutes = a new visit; the first 3 minutes after a restart are ignored (no flood after a deploy)
  const onlineSeen = new Map();                                         // uid -> last time we told the admin
  function onlineNote(uid) {
    uid = String(uid || ''); if (!uid || uid === 'ADMIN' || Date.now() - bootAt < 3 * 60 * 1000) return;
    const cache = globalThis.CacheService.getScriptCache(), P = globalThis.PropertiesService.getScriptProperties();
    const prev = Number(cache.get('seen_' + uid) || P.getProperty('LS_' + uid) || 0), now = Date.now();
    if (prev && now - prev < ONLINE_AWAY) return;                       // still the same visit
    if (now - (onlineSeen.get(uid) || 0) < ONLINE_AWAY) return;
    onlineSeen.set(uid, now);
    setImmediate(() => { try {
      if (!PUSH.has('ADMIN')) return;
      const acc = globalThis.getAccount_(uid, globalThis.readSettings_().values);
      if (!acc || !acc.active) return;
      PUSH.send('ADMIN', { title: '🟢 ' + (acc.name || acc.username || 'A user') + ' is online', body: 'Just opened the app', channel: 'messages', tag: 'online-' + uid, ttl: 600, data: { kind: 'msg', with: uid } }).catch(e => warn('online push', e && e.message));
    } catch (e) {} });
  }
  { const orig = globalThis.touchSeen_; if (typeof orig === 'function') globalThis.touchSeen_ = uid => { try { onlineNote(uid); } catch (e) {} return orig(uid); }; }

  // ---------- Daily reminder (default 11:00, Mon–Sat): "mark today's attendance" -> only to people who have not marked today yet ----------
  // Env (optional): ATT_REMIND_AT = "11:00" (24 h, server time zone TZ, default Asia/Kolkata). If the server was asleep at 11:00 it sends as soon as it wakes (until 18:00).
  const ATT_AT = /^\d\d:\d\d$/.test(String(env.ATT_REMIND_AT || '')) ? String(env.ATT_REMIND_AT) : '11:00', ATT_TZ = env.TZ || 'Asia/Kolkata';
  function attNow() {
    const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: ATT_TZ, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23', weekday: 'short' }).formatToParts(new Date()).map(x => [x.type, x.value]));
    return { date: p.year + '-' + p.month + '-' + p.day, hm: p.hour + ':' + p.minute, wd: p.weekday, m: Number(p.month), d: Number(p.day) };
  }
  let attBusy = false;
  async function attWatch() {
    const n = attNow();
    if (attBusy || n.wd === 'Sun' || n.hm < ATT_AT || n.hm >= '18:00') return;
    attBusy = true;
    try {
      const ids = await withWb(() => {
        const P = globalThis.PropertiesService.getScriptProperties();
        if (P.getProperty('ATT_REMIND_DAY') === n.date) return [];
        P.setProperty('ATT_REMIND_DAY', n.date);                                      // claim today first, so it is never sent twice
        const s = globalThis.readSettings_().values, out = [];
        for (const a of [globalThis.getAccount_('ADMIN', s)].concat(globalThis.readUsers_())) {
          try {
            if (!a || !a.active || !PUSH.has(a.id) || (a.perms && a.perms.att === 'none')) continue;
            globalThis.buildCtx_(a.id);
            let marked = false;
            for (const e of globalThis.readEmployees_()) { const m = globalThis.readAttendance_(globalThis.empSheet_(e)); if (m[n.m] && m[n.m][n.d]) marked = true; }
            if (!marked) out.push(a.id);
          } catch (e) {}
        }
        return out;
      });
      await Promise.all(ids.map(id => PUSH.send(id, { title: '🗓️ Attendance', body: 'Aaj ki attendance Present mark kar lo', channel: 'messages', tag: 'att-' + n.date, ttl: 6 * 3600, data: { kind: 'att', view: 'attendance' } }).catch(e => warn('attendance push', e && e.message))));
    } finally { attBusy = false; }
  }
  { const t = setInterval(() => attWatch().catch(() => {}), 60000); if (t.unref) t.unref(); }

  // ---------- Failure alert: a phone notification to the main admin when a Render deploy or an APK build fails (the server looks every minute) ----------
  const failSeen = { rd: null, ver: null };                                  // ids already known; the first look only remembers what is there (no old alarms after a restart)
  const RD_FAILED = new Set(['build_failed', 'update_failed', 'pre_deploy_failed']);
  async function failWatch() {
    if (!(GH.repo && GH.token) || !(PUSH.has('ADMIN') || WA.isOpen('ADMIN'))) return;
    try {
      const rr = await gh('GET', '/actions/workflows/' + VER_WF + '/runs?per_page=8');
      const runs = rr.workflow_runs || [], first = !failSeen.ver;
      failSeen.ver = failSeen.ver || new Set();
      for (const r of runs) {
        if (r.status !== 'completed' || failSeen.ver.has(r.id)) continue;
        failSeen.ver.add(r.id);
        if (!first && r.conclusion === 'failure') await PUSH.send('ADMIN', { title: '❌ APK build failed', body: (r.display_title || 'Build #' + r.run_number) + ' — open Deploy → Version → Log', channel: 'messages', tag: 'fail-apk-' + r.id, data: { kind: 'fail', view: 'deploy' } });
      }
    } catch (e) { /* GitHub not reachable now: try again next minute */ }
    if (!(RD.key && RD.svc)) return;
    try {
      const l = await rdApi('GET', '/services/' + encodeURIComponent(RD.svc) + '/deploys?limit=6');
      const ds = (Array.isArray(l) ? l : []).map(x => x.deploy || x), first = !failSeen.rd;
      failSeen.rd = failSeen.rd || new Set();
      for (const d of ds) {
        if (!RD_FAILED.has(d.status) || failSeen.rd.has(d.id)) continue;
        failSeen.rd.add(d.id);
        if (!first) await PUSH.send('ADMIN', { title: '❌ Render deploy failed', body: String((d.commit && d.commit.message) || 'Deploy').split('\n')[0].slice(0, 100) + ' — open Deploy → Render', channel: 'messages', tag: 'fail-rd-' + d.id, data: { kind: 'fail', view: 'deploy' } });
      }
    } catch (e) {}
  }
  { const t = setInterval(() => failWatch().catch(() => {}), 60000); if (t.unref) t.unref(); }

  // ---------- LIC alert on WhatsApp: when a premium falls due (or a policy matures) a WhatsApp message goes to the agent's number ----------
  // Only the number is edited in the app (LIC tab > WhatsApp alert, main admin only). There is no time / "when" setting any more: premium alerts go 7, 3, 1 day before and on the due date,
  // and a policy that expires / completes / is deactivated (or becomes active again) is alerted the moment the server sees it (checked every minute).
  // The message is sent from the main admin's linked WhatsApp (WhatsApp tab > Connect). If WhatsApp is not linked/connected the server simply tries again every minute, so nothing is lost.
  const LICW_STEP = { monthly: 1, quarterly: 3, halfyearly: 6, yearly: 12 };
  const licIso_ = d => d.getUTCFullYear() + '-' + String(d.getUTCMonth() + 1).padStart(2, '0') + '-' + String(d.getUTCDate()).padStart(2, '0');
  function licAdd_(iso, n) { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso || ''); if (!m) return ''; const mo = +m[2] - 1 + n, last = new Date(Date.UTC(+m[1], mo + 1, 0)).getUTCDate(); return licIso_(new Date(Date.UTC(+m[1], mo, Math.min(+m[3], last)))); }
  function licDiff_(a, b) { const A = a.split('-').map(Number), B = b.split('-').map(Number); return Math.round((Date.UTC(B[0], B[1] - 1, B[2]) - Date.UTC(A[0], A[1] - 1, A[2])) / 86400000); }
  function licNext_(x, today) {                                          // same rule as the LIC tab: next premium date, today or later
    const anchor = x.dueDate || x.startDate, step = LICW_STEP[x.freq]; if (!anchor || (!step && !x.dueDate)) return '';
    const paid = x.paid || [], done = d => paid.indexOf(d.slice(0, 7)) >= 0;      // a month marked Paid gets no reminder
    let due = anchor;
    if (step) { for (let k = 1; (due < today || done(due)) && k < 2400; k++) due = licAdd_(anchor, k * step); } else if (due < today || done(due)) return '';
    if (x.endDate && due > x.endDate) return '';
    return due;
  }
  const licRs_ = n => '₹' + Number(n || 0).toLocaleString('en-IN');
  const licD_ = iso => { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso || ''); return m ? (+m[3]) + '-' + m[2] + '-' + m[1] : iso; };
  const LICW_LEADS = [7, 3, 1, 0];                                              // premium alerts: 7, 3, 1 day before and on the due date
  let licwBusy = false;
  async function licWatch() {
    if (licwBusy) return;
    licwBusy = true;
    try {
      const n = attNow(), C = await WA.licCfg();
      if (!C.on || !WA.isOpen('ADMIN')) return;                                        // no time setting any more: alerts go out as soon as they are due (WhatsApp must be connected)
      const todo = await withWb(() => {
        const P = globalThis.PropertiesService.getScriptProperties(), s = globalThis.readSettings_().values, a = globalThis.getAccount_('ADMIN', s);
        if (!a) return [];
        // LINKED USERS: the admin's own LIC list plus the LIC list of every user linked in the LIC tab (e.g. Ashu). Nothing is copied: the data is read live from that user's own rows.
        const lics = [];
        const owners = [{ id: 'ADMIN', by: '' }].concat((C.link || []).map(id => ({ id: String(id), by: '' })));
        for (const o of owners) {
          try {
            globalThis.buildCtx_(o.id);
            if (o.id !== 'ADMIN') { const u = globalThis.getAccount_(o.id, s); o.by = u ? String(u.name || u.username || o.id) : o.id; }
            for (const x of globalThis.readLic_()) lics.push(o.id === 'ADMIN' ? x : Object.assign({}, x, { id: o.id + ':' + x.id, _by: o.by }));
          } catch (e) { warn('LIC linked user ' + o.id, e && e.message); }
        }
        globalThis.buildCtx_(a.id);
        const byTag = x => x._by ? '\n👥 User: ' + x._by : '';
        let sent = {}; try { sent = JSON.parse(P.getProperty('LIC_WA_SENT') || '{}') || {}; } catch (e) {}
        const out = [];
        for (const x of lics) {
          const who = (x.name || 'Policy') + (x.policyNo ? ' (' + x.policyNo + ')' : '');
          const due = licNext_(x, n.date);
          if (due) for (const b of LICW_LEADS) {
            if (licDiff_(n.date, due) !== b) continue;
            const key = 'p|' + x.id + '|' + due + '|' + b; if (sent[key]) continue;
            out.push({ key, text: (b === 0 ? '⚠️ *LIC Premium aaj due hai*' : '🔔 *LIC Premium ' + b + ' din me due*') + '\n\n👤 ' + who + (x.policyName ? '\n📄 ' + x.policyName : '') + '\n💰 Premium: ' + licRs_(x.amount) + (x.freq ? ' (' + x.freq + ')' : '') + '\n📅 Due date: ' + licD_(due) + (x.phone ? '\n📞 ' + x.phone : '') + byTag(x) });
          }
          if (x.endDate && x.endDate === n.date) {                         // policy end / maturity date reached
            const key = 'm|' + x.id + '|' + x.endDate; if (!sent[key]) out.push({ key, text: '✅ *LIC Policy aaj mature / expire ho rahi hai*\n\n👤 ' + who + (x.policyName ? '\n📄 ' + x.policyName : '') + '\n📅 End date: ' + licD_(x.endDate) + (x.totalAmount ? '\n💰 Amount: ' + licRs_(x.totalAmount) : '') + (x.phone ? '\n📞 ' + x.phone : '') + byTag(x) });
          }
        }
        // policy STATUS alerts, same rule as the LIC tab: no (valid) end date = Deactivated, end date over = Completed (expired), else Active.
        // Every change of status is alerted once; policies that are already expired / deactivated are alerted once the first time.
        let st = {}; try { st = JSON.parse(P.getProperty('LIC_WA_STATE') || '{}') || {}; } catch (e) {}
        const grp = { Completed: [], Deactivated: [], Active: [] }; let silent = false;
        for (const x of lics) {
          const status = !x.endDate ? 'Deactivated' : x.endDate < n.date ? 'Completed' : 'Active', prev = st[x.id];
          if (prev === status) continue;
          if (prev === undefined && status === 'Active') { st[x.id] = status; silent = true; continue; }   // first sight of a normal active policy: just remember it
          grp[status].push({ x, status, prev });
        }
        const HEAD = { Completed: '✅ *LIC Policy expire / complete ho chuki hai*', Deactivated: '🔴 *LIC Policy deactivate hai*', Active: '🟢 *LIC Policy phir se active ho gayi*' };
        for (const k of ['Completed', 'Deactivated', 'Active']) {
          const g = grp[k]; if (!g.length) continue;
          const lines = g.slice(0, 15).map(o => '• ' + (o.x.name || 'Policy') + (o.x.policyNo ? ' (' + o.x.policyNo + ')' : '') + (o.x.policyName ? ' – ' + o.x.policyName : '') + (o.x.endDate ? ' · end ' + licD_(o.x.endDate) : ' · end date nahi hai') + (o.x.amount ? ' · ' + licRs_(o.x.amount) : '') + (o.x._by ? ' · 👥 ' + o.x._by : ''));
          out.push({ states: g.map(o => [o.x.id, o.status]), text: HEAD[k] + (g.length > 1 ? ' (' + g.length + ')' : '') + '\n\n' + lines.join('\n') + (g.length > 15 ? '\n… aur ' + (g.length - 15) + ' policies' : '') });
        }
        if (silent) P.setProperty('LIC_WA_STATE', JSON.stringify(st));
        return out;
      });
      for (const t of todo) {
        try { await WA.sendText('ADMIN', C.to, t.text); }
        catch (e) { warn('LIC WhatsApp alert', e && e.message); break; }              // not sent -> not marked -> tried again next minute
        await withWb(() => {                                                         // mark as sent only after it really went out (never twice)
          const P = globalThis.PropertiesService.getScriptProperties(); let sent = {}; try { sent = JSON.parse(P.getProperty('LIC_WA_SENT') || '{}') || {}; } catch (e) {}
          if (t.states) {                                                            // status alert: remember the new status of each policy so it is not sent again
            let st = {}; try { st = JSON.parse(P.getProperty('LIC_WA_STATE') || '{}') || {}; } catch (e) {}
            t.states.forEach(a => { st[a[0]] = a[1]; }); P.setProperty('LIC_WA_STATE', JSON.stringify(st)); return;
          }
          sent[t.key] = n.date; const keep = {}; Object.keys(sent).filter(k => licDiff_(sent[k], n.date) <= 60).forEach(k => { keep[k] = sent[k]; });
          P.setProperty('LIC_WA_SENT', JSON.stringify(keep));
        });
        await new Promise(r => setTimeout(r, 2500));
      }
    } catch (e) { warn('LIC watcher', e && e.message); } finally { licwBusy = false; }
  }
  { const t = setInterval(() => licWatch().catch(() => {}), 60000); if (t.unref) t.unref(); }

  // ---------- Records tab: WhatsApp alerts for expiry (Recharge etc.) and for petrol running out ----------
  // Data is read live from each user's own REC_<uid> property (written by the Records tab). Alert goes to the number saved in that user's Records > settings
  // (the main admin falls back to the LIC alert number). Sent from the main admin's linked WhatsApp, once per alert per day, at the user's alert time (default 09:00 IST).
  const recN_ = s => { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s || ''); return m ? Math.round(Date.UTC(+m[1], +m[2] - 1, +m[3]) / 86400000) : NaN; };
  const recIso_ = n => new Date(n * 86400000).toISOString().slice(0, 10);
  function recPetrol_(d, today) {                                          // same maths as the Records tab: litres = amount / rate; use = km difference / mileage (meter km) or daily km / mileage; RED SIGN = only "reserve" litres (default 1) left
    const F = d.fuel || {}, mil = +F.mileage || 45, res = (F.reserve !== undefined && F.reserve !== '' && +F.reserve >= 0) ? +F.reserve : 1;
    const fl = (d.items || []).filter(x => x && x.cat === 'petrol' && +x.ltr > 0 && !isNaN(recN_(x.date))).sort((a, b) => a.date < b.date ? -1 : a.date > b.date ? 1 : (a.c || 0) - (b.c || 0));
    if (!fl.length) return null;
    const o = F.odo && +F.odo.km > 0 && !isNaN(recN_(F.odo.date)) ? F.odo : null, odo = o ? +o.km : 0;
    const pts = []; fl.forEach(f => { if (+f.km > 0) pts.push({ n: recN_(f.date), km: +f.km }); }); if (o) pts.push({ n: recN_(o.date), km: odo });
    pts.sort((a, b) => a.n - b.n || a.km - b.km);
    let auto = 0; if (pts.length > 1) { const a = pts[0], b = pts[pts.length - 1]; if (b.n - a.n >= 3 && b.km - a.km > 0) auto = (b.km - a.km) / (b.n - a.n); }
    const daily = auto || +F.daily || 30, lpd = daily / mil; let tank = 0, prev = null, pf = null;
    fl.forEach(f => { const n = recN_(f.date); if (pf) { const used = (+f.km > 0 && +pf.km > 0 && +f.km >= +pf.km) ? (+f.km - +pf.km) / mil : (n - prev) * lpd; tank = Math.max(0, tank - used); } tank += +f.ltr; prev = n; pf = f; });
    const t = recN_(today), useKm = +pf.km > 0 && odo >= +pf.km;
    const used2 = useKm ? (odo - +pf.km) / mil + Math.max(0, t - recN_(o.date)) * lpd : Math.max(0, t - prev) * lpd;
    const rem = Math.max(0, tank - used2), toRed = Math.max(0, rem - res);
    const redN = useKm ? t + Math.floor(toRed / lpd) : prev + Math.floor(Math.max(0, tank - res) / lpd);
    return { id: fl[fl.length - 1].id, last: fl[fl.length - 1], rem, res, kmLeft: rem * mil, kmToRed: toRed * mil, over: rem <= res + 1e-9, dl: redN - t, emptyIso: recIso_(redN) };
  }
  function recAlerts_(d, today) {
    const out = [];
    (d.items || []).forEach(x => {
      if (!x || x.cat === 'petrol' || isNaN(recN_(x.exp))) return;
      const dl = recN_(x.exp) - recN_(today); if ([3, 1, 0].indexOf(dl) < 0) return;
      const nm = { recharge: '📱 Recharge', insurance: '🛡️ Insurance', subs: '🔁 Subscription' }[x.cat] || '📌 Record';
      out.push({ key: 'x|' + x.id + '|' + x.exp + '|' + dl, text: (dl === 0 ? '⚠️ *' + nm + ' aaj expire ho raha hai*' : '⏰ *' + nm + ' ' + dl + ' din me expire hoga*') + '\n\n📌 ' + (x.title || 'Record') + '\n📅 Expiry: ' + licD_(x.exp) + (x.note ? '\n📝 ' + x.note : '') + '\n' + (dl === 0 ? '👉 Aaj hi renew kar lo.' : '👉 Time par renew kar lena.') });
    });
    const P = recPetrol_(d, today);
    if (P && (P.over || (P.dl <= 1 && P.dl >= -2))) {
      const km = Math.round(P.kmToRed), head = P.over ? '🔴 *Petrol ka RED SIGN aa gaya hoga*' : P.dl === 0 ? '🔴 *Aaj petrol ka red sign aa sakta hai*' : '🔴 *Kal tak petrol ka red sign aa sakta hai*';
      out.push({ key: 'p|' + P.id + '|' + (P.over ? 'red' : P.dl < 0 ? 'late' : P.dl), text: head + '\n\n🛵 Pichhla petrol: ' + licD_(P.last.date) + ' · ' + licRs_(P.last.amt) + ' (' + (Math.round(P.last.ltr * 10) / 10) + ' L)\n🛢️ ~' + (Math.round(P.rem * 10) / 10) + ' L bacha (red sign par ' + (Math.round(P.res * 10) / 10) + ' L)' + (!P.over ? '\n📅 Estimate red sign: ' + licD_(P.emptyIso) + (km > 0 ? '\n📏 ~' + km + ' km baad' : '') : '') + '\n👉 Petrol dalwa lo, phir Records me naya petrol record (aur meter km) kar dena.' });
    }
    return out;
  }
  let recBusy = false;
  async function recWatch() {
    if (recBusy) return;
    recBusy = true;
    try {
      if (!WA.isOpen('ADMIN')) return;
      const n = attNow(); let def = ''; try { def = String(((await WA.licCfg()) || {}).to || ''); } catch (e) {}
      const todo = await withWb(() => {
        const P = globalThis.PropertiesService.getScriptProperties(), all = P.getProperties(), out = [];
        let sent = {}; try { sent = JSON.parse(all.REC_SENT || '{}') || {}; } catch (e) {}
        Object.keys(all).forEach(k => {
          if (k.slice(0, 4) !== 'REC_' || k === 'REC_SENT') return;
          let d; try { d = JSON.parse(all[k] || '{}'); } catch (e) { return; }
          if (!d || typeof d !== 'object' || d.alerts === false) return;
          if (n.hm < (/^\d\d:\d\d$/.test(d.alertAt || '') ? d.alertAt : '09:00')) return;
          const to = String(d.wa || '').replace(/[^\d+]/g, '') || (k === 'REC_ADMIN' ? def : ''); if (!to) return;
          recAlerts_(d, n.date).forEach(a => { const key = k.slice(4) + '|' + a.key; if (!sent[key]) out.push({ key, to, text: a.text }); });
        });
        return out;
      });
      for (const t of todo) {
        try { await WA.sendText('ADMIN', t.to, t.text); }
        catch (e) { warn('Records WhatsApp alert', e && e.message); break; }              // not sent -> not marked -> tried again next minute
        await withWb(() => {
          const P = globalThis.PropertiesService.getScriptProperties(); let sent = {}; try { sent = JSON.parse(P.getProperty('REC_SENT') || '{}') || {}; } catch (e) {}
          sent[t.key] = n.date; const keep = {}; Object.keys(sent).filter(k => licDiff_(sent[k], n.date) <= 60).forEach(k => { keep[k] = sent[k]; });
          P.setProperty('REC_SENT', JSON.stringify(keep));
        });
        await new Promise(r => setTimeout(r, 1500));
      }
    } catch (e) { warn('Records WhatsApp alert', e && e.message); }
    finally { recBusy = false; }
  }
  { const t = setInterval(() => recWatch().catch(() => {}), 60000); if (t.unref) t.unref(); }


  // ---------- VCS alerts on WhatsApp ----------
  // 1) "Website update": every new commit on the deploy branch is sent to WhatsApp with WHAT is new (commit message, who, when, which files, +/- lines),
  //    and when Render finishes the deploy a second "update live" message follows.  2) Every alert the app shows the main admin (new mail, chat message,
  //    attendance, failed deploy / APK build, the "VCS Management" alerts) is copied to WhatsApp too.  Number + switches: Deploy tab > WhatsApp alerts (main admin).
  const VW_KEY = 'VCS_WA_CFG', VW_SHA = 'VCS_LAST_SHA', VW_LIVE = 'VCS_LAST_LIVE';
  const vwNorm = j => { j = j || {}; const b = (x, d) => x === undefined ? d : (x !== false && x !== 'false' && x !== 0); return { on: b(j.on, true), up: b(j.up, true), mirror: b(j.mirror, true), to: String(j.to || '').replace(/[^\d+]/g, '') }; };
  let vwC = null;
  async function vwCfg() { if (!vwC) { let j = {}; try { j = JSON.parse(await withWb(() => globalThis.PropertiesService.getScriptProperties().getProperty(VW_KEY) || '') || '{}'); } catch (e) {} vwC = vwNorm(j); } return vwC; }
  async function vwTo() { const c = await vwCfg(); return c.to || (await WA.licCfg()).to; }     // empty = same number as the LIC alerts
  const vwWhen = iso => new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(iso)) + ' IST';
  const VW_KINDS = new Set(['mail', 'att', 'fail', 'msg']);                    // WhatsApp / Telegram incoming messages, calls and stock alerts are NOT copied (no loops, no double alerts)
  const vwSeen = new Map(); let vwq = Promise.resolve(), vwDay = { d: '', n: 0 };
  vcsMirror = (uid, m) => {
    if (uid !== 'ADMIN' || !m || m.call || !VW_KINDS.has(String((m.data || {}).kind))) return;
    const key = String(m.tag || '') + '|' + String(m.body || ''), t = Date.now();
    if ((vwSeen.get(key) || 0) > t - 20000) return; vwSeen.set(key, t); if (vwSeen.size > 300) vwSeen.clear();
    vwq = vwq.then(async () => {
      try {
        const c = await vwCfg(); if (!c.on || !c.mirror || !WA.isOpen('ADMIN')) return;
        const to = await vwTo(); if (!to) return;
        const n = attNow(); if (vwDay.d !== n.date) vwDay = { d: n.date, n: 0 }; if (vwDay.n >= 300) return; vwDay.n++;
        await WA.sendText('ADMIN', to, '🔔 *' + String(m.title || 'VCS').replace(/\s*\n\s*/g, ' · ') + '*\n' + String(m.body || '') + '\n🕒 ' + n.hm + ' IST');
        await new Promise(r => setTimeout(r, 2500));
      } catch (e) { warn('VCS WhatsApp copy', e && e.message); }
    });
  };
  let vwBusy = false;
  async function commitWatch() {
    if (vwBusy || !(GH.repo && GH.token) || !WA.isOpen('ADMIN')) return;
    vwBusy = true;
    try {
      const c = await vwCfg(); if (!c.on || !c.up) return;
      const to = await vwTo(); if (!to) return;
      const list = await gh('GET', '/commits?sha=' + encodeURIComponent(GH.branch) + '&per_page=10');
      if (!Array.isArray(list) || !list.length) return;
      const P = () => globalThis.PropertiesService.getScriptProperties();
      const last = await withWb(() => P().getProperty(VW_SHA) || '');
      if (!last) { await withWb(() => { P().setProperty(VW_SHA, list[0].sha); return true; }); return; }   // first look: only remember where we are (no old alarm)
      const idx = list.findIndex(x => x.sha === last); if (idx === 0) return;
      const fresh = (idx < 0 ? list : list.slice(0, idx)).filter(x => !/\(from WhatsApp\)/.test(String((x.commit || {}).message || ''))).reverse();   // oldest first; uploads made from WhatsApp already get their own progress message
      if (!fresh.length) { await withWb(() => { P().setProperty(VW_SHA, list[0].sha); return true; }); return; }
      let text = '🚀 *Website update' + (fresh.length > 1 ? ' (' + fresh.length + ' changes)' : '') + '*\n📦 ' + GH.repo + ' · ' + GH.branch;
      for (const x of fresh.slice(-5)) {
        let det = null; try { det = await gh('GET', '/commits/' + x.sha); } catch (e) {}
        const cm = x.commit || {}, lines = String(cm.message || '').trim().split('\n'), more = lines.slice(1).join('\n').trim(), files = (det && det.files) || [], st = (det && det.stats) || {};
        text += '\n\n🆕 *' + (lines[0] || 'Update').slice(0, 150) + '*' + (more ? '\n' + more.slice(0, 300) : '') +
          '\n👤 ' + ((cm.author && cm.author.name) || '—') + ' · ' + (cm.author && cm.author.date ? vwWhen(cm.author.date) : '') + ' · ' + String(x.sha).slice(0, 7) +
          (files.length ? '\n📝 ' + files.length + (files.length > 1 ? ' files' : ' file') + ' (+' + (st.additions || 0) + ' −' + (st.deletions || 0) + '): ' + files.slice(0, 8).map(f => String(f.filename).split('/').pop()).join(', ') + (files.length > 8 ? ' …' : '') : '');
      }
      if (fresh.length > 5) text += '\n\n… aur ' + (fresh.length - 5) + ' purane changes';
      await WA.sendText('ADMIN', to, text.slice(0, 3800));
      await withWb(() => { P().setProperty(VW_SHA, list[0].sha); return true; });                          // marked only after it really went out
    } catch (e) { warn('VCS update watcher', e && e.message); } finally { vwBusy = false; }
  }
  { const t = setInterval(() => commitWatch().catch(() => {}), 60000); if (t.unref) t.unref(); }
  let vwLiveBusy = false;
  async function liveWatch() {
    if (vwLiveBusy || !(RD.key && RD.svc) || !WA.isOpen('ADMIN')) return;
    vwLiveBusy = true;
    try {
      const c = await vwCfg(); if (!c.on || !c.up) return;
      const to = await vwTo(); if (!to) return;
      const l = await rdApi('GET', '/services/' + encodeURIComponent(RD.svc) + '/deploys?limit=6');
      const cur = (Array.isArray(l) ? l : []).map(x => x.deploy || x).find(d => d.status === 'live'); if (!cur) return;
      const P = () => globalThis.PropertiesService.getScriptProperties();
      const last = await withWb(() => P().getProperty(VW_LIVE) || '');
      if (last === cur.id) return;
      if (last && !/\(from WhatsApp\)/.test(String((cur.commit && cur.commit.message) || ''))) await WA.sendText('ADMIN', to, '✅ *Update live ho gaya (Render deploy)*\n📝 ' + String((cur.commit && cur.commit.message) || 'Deploy').split('\n')[0].slice(0, 150) + '\n🕒 ' + attNow().hm + ' IST');
      await withWb(() => { P().setProperty(VW_LIVE, cur.id); return true; });
    } catch (e) {} finally { vwLiveBusy = false; }
  }
  { const t = setInterval(() => liveWatch().catch(() => {}), 60000); if (t.unref) t.unref(); }
  const VW_ACTIONS = new Set(['vcsWaGet', 'vcsWaSet', 'vcsWaTest']);
  async function vwRoute(r) {
    const uid = globalThis.checkToken_(r.token); if (!uid) globalThis.fail_('Session expired. Please log in again.', 'AUTH');
    if (uid !== 'ADMIN') globalThis.fail_('Only the main admin can use this.', 'PERM');
    if (r.action === 'vcsWaSet') {
      const to = String(r.to || '').replace(/[^\d+]/g, '');
      if (to && to.replace(/\D/g, '').length < 8) globalThis.fail_('WhatsApp number sahi daalo (country code ke saath, jaise 919876543210).', 'VCSWA');
      const c = vwNorm({ on: r.on, up: r.up, mirror: r.mirror, to });
      await withWb(() => { globalThis.PropertiesService.getScriptProperties().setProperty(VW_KEY, JSON.stringify(c)); return true; });
      vwC = c;
    }
    if (r.action === 'vcsWaTest') {
      if (!WA.isOpen('ADMIN')) globalThis.fail_('WhatsApp connected nahi hai. WhatsApp tab me QR scan karke connect karo.', 'VCSWA');
      const to = await vwTo();
      try { await WA.sendText('ADMIN', to, '✅ *VCS alerts ON*\n\nAb website me koi bhi update hoga to yahin batayenge ki kya naya hua, aur VCS Management ke alerts bhi yahin aayenge.'); }
      catch (e) { globalThis.fail_('Message nahi gaya: ' + String((e && e.message) || e).slice(0, 120), 'VCSWA'); }
      return { ok: true, to };
    }
    return { ok: true, cfg: await vwCfg(), to: await vwTo(), connected: WA.isOpen('ADMIN') };
  }
  // ---------- location alert: the phone reached Shastri Nagar metro -> WhatsApp message to the alert number ----------
  const METRO = { name: 'Shastri Nagar Metro Station', lat: 28.6701, lng: 77.1818, radius: 400 };
  let metroAt = 0;
  const tripSent = new Map();   // ek safar ka arrive message sirf ek baar
  async function metroRoute(r) {
    const uid = globalThis.checkToken_(r.token); if (!uid) globalThis.fail_('Session expired. Please log in again.', 'AUTH');
    if (uid !== 'ADMIN') globalThis.fail_('Only the main admin can use this.', 'PERM');
    const lat = Number(r.lat), lng = Number(r.lng), k = Math.PI / 180;
    const dist = Math.round(6371000 * Math.hypot((lat - METRO.lat) * k, (lng - METRO.lng) * k * Math.cos(METRO.lat * k)));
    if (!(dist <= METRO.radius + 50)) globalThis.fail_('Location alert area se bahar hai.', 'GEO');
    if (Date.now() - metroAt < 30 * 60000) return { ok: true, repeat: true };
    if (!WA.isOpen('ADMIN')) globalThis.fail_('WhatsApp connected nahi hai.', 'VCSWA');
    const to = await vwTo(); if (!to) globalThis.fail_('Alert number set nahi hai.', 'VCSWA');
    const n = attNow();
    await WA.sendText('ADMIN', to, '📍 *' + METRO.name + ' pahunch gaye*\n📏 ~' + dist + ' m\n📅 ' + n.date + '  🕒 ' + n.hm + ' IST\nhttps://maps.google.com/?q=' + lat + ',' + lng);
    metroAt = Date.now();
    return { ok: true, sent: true };
  }
  // ---------- battery alert: charger connected / battery full -> WhatsApp message to the alert number ----------
  const battLast = { plug: 0, full: 0, test: 0 };
  async function battRoute(r) {
    const uid = globalThis.checkToken_(r.token); if (!uid) globalThis.fail_('Session expired. Please log in again.', 'AUTH');
    if (uid !== 'ADMIN') globalThis.fail_('Only the main admin can use this.', 'PERM');
    const kind = ['plug', 'full', 'test'].includes(r.kind) ? r.kind : '';
    if (!kind) globalThis.fail_('Unknown battery alert.', 'BATT');
    if (Date.now() - battLast[kind] < (kind === 'full' ? 10 * 60000 : 30000)) return { ok: true, repeat: true };   // the phone retries: never send the same alert twice in a row
    if (!WA.isOpen('ADMIN')) globalThis.fail_('WhatsApp connected nahi hai.', 'VCSWA');
    const to = await vwTo(); if (!to) globalThis.fail_('Alert number set nahi hai.', 'VCSWA');
    const lv = Number(r.level), pct = lv >= 0 && lv <= 100 ? Math.round(lv) + '%' : '';
    const dev = String(r.device || '').replace(/[^\w .\-]/g, '').slice(0, 40).trim();
    const n = attNow();
    const head = kind === 'plug' ? '🔌 *Charger connect ho gaya*' : kind === 'full' ? '🔋 *Battery full ho gayi (100%)* ✅\nCharger nikaal do' : '🔋 *Battery alert test* ✅';
    await WA.sendText('ADMIN', to, head + (pct && kind !== 'full' ? '\n🔋 Battery: ' + pct : '') + (dev ? '\n📱 ' + dev : '') + '\n📅 ' + n.date + '  🕒 ' + n.hm + ' IST');
    battLast[kind] = Date.now();
    return { ok: true, sent: true };
  }
  const fastBatt = body => {
    let r; try { r = JSON.parse(body); } catch (e) { return null; }
    if (!r || r.action !== 'battAlert') return null;
    return Promise.resolve().then(() => battRoute(r)).catch(errOut);
  };
  async function metroTripRoute(r) {
    if (r.kind === 'start') return { ok: true, sent: true, skipped: true };   // sirf 500 m wala message
    const uid = globalThis.checkToken_(r.token); if (!uid) globalThis.fail_('Session expired. Please log in again.', 'AUTH');
    if (uid !== 'ADMIN') globalThis.fail_('Only the main admin can use this.', 'PERM');
    if (!WA.isOpen('ADMIN')) globalThis.fail_('WhatsApp connected nahi hai.', 'VCSWA');
    let num = String(r.num || '').replace(/\D/g, '');
    if (num.length === 10) num = '91' + num;
    if (num && (num.length < 11 || num.length > 15)) globalThis.fail_('WhatsApp number sahi nahi hai.', 'VCSWA');
    const to = num || await vwTo(); if (!to) globalThis.fail_('WhatsApp number daalo.', 'VCSWA');
    const clean = s => String(s || '').replace(/[^\w .()\-]/g, '').slice(0, 60);
    const n = attNow(), mins = Math.min(300, Math.max(0, Number(r.mins) || 0));
    if (r.kind === 'report') {
      const count = Math.max(0, Math.round(Number(r.count)) || 0), total = Math.max(0, Math.round(Number(r.total)) || 0);
      await WA.sendText('ADMIN', to, '📊 *Metro report · ' + clean(r.month) + '*\n🚇 Safar: ' + count + '\n💰 Kiraya: ₹' + total + '\n⭐ Sabse zyada: ' + clean(r.top));
      return { ok: true, sent: true, self: WA.isSelf('ADMIN', to) };
    }
    const head = r.kind === 'test' ? '✅ *Metro WhatsApp test*' : r.kind === 'start' ? '🚇 *Metro safar shuru*' : '🔔 *Metro: pahunchne wale hain*';
    const once = r.kind === 'arrive' ? to + '|' + clean(r.from) + '|' + clean(r.to) : '';
    if (once) {
      if (Date.now() - (tripSent.get(once) || 0) < 30 * 60000) return { ok: true, sent: true, repeat: true };
      tripSent.set(once, Date.now());
    }
    const text = head + (r.kind === 'test' ? '' : '\n' + clean(r.from) + ' → ' + clean(r.to)) + '\n🕒 ' + n.hm + ' IST';
    try { await WA.sendText('ADMIN', to, text); }
    catch (e) { if (once) tripSent.delete(once); throw e; }
    // Shastri Nagar wala location alert isi safar par dobara message na bheje
    if (once && /shastri nagar/i.test(clean(r.to))) metroAt = Date.now();
    let fam = String(r.num2 || '').replace(/\D/g, '');
    if (fam.length === 10) fam = '91' + fam;
    if (once && fam.length >= 11 && fam.length <= 15 && fam !== to) await WA.sendText('ADMIN', fam, text).catch(() => {});
    return { ok: true, sent: true, self: WA.isSelf('ADMIN', to) };
  }
  const fastMetro = body => {
    let r; try { r = JSON.parse(body); } catch (e) { return null; }
    if (r && r.action === 'metroTrip') return Promise.resolve().then(() => metroTripRoute(r)).catch(errOut);
    if (!r || r.action !== 'geoAlert') return null;
    return Promise.resolve().then(() => metroRoute(r)).catch(errOut);
  };
  const fastVw = body => {
    let r; try { r = JSON.parse(body); } catch (e) { return null; }
    if (!r || !VW_ACTIONS.has(r.action)) return null;
    return Promise.resolve().then(() => vwRoute(r)).catch(errOut);
  };

  // ---------- Updates tab: the main admin uploads app-update files, every signed-in user can download them ----------
  // The files are stored in the GitHub repository on a SEPARATE branch (default "app-updates"), so uploading never makes Render redeploy.
  // The list (title, version, notes, file name ...) is kept in the sheet's "_App Properties" tab. Uses the same GITHUB_TOKEN / GITHUB_REPO as Deploy.
  const UPD_ACTIONS = new Set(['updList', 'updEdit', 'updDelete', 'updTicket']);
  const UPD_MAX = 40 * 1024 * 1024;                                  // biggest file (40 MB)
  const UPD_BRANCH = String(env.UPDATES_BRANCH || 'app-updates').trim();
  const UPD_KEY = 'APP_UPDATES';
  const updReady = () => !!(GH.repo && GH.token);
  const updRead = () => { try { const a = JSON.parse(globalThis.PropertiesService.getScriptProperties().getProperty(UPD_KEY) || '[]'); return Array.isArray(a) ? a : []; } catch (e) { return []; } };
  const updFits = list => JSON.stringify(list).length <= 45000;       // one sheet cell holds 50,000 characters
  const updWrite = list => { if (!updFits(list)) globalThis.fail_('Too many updates are saved. Delete some old ones first.', 'UPD'); globalThis.PropertiesService.getScriptProperties().setProperty(UPD_KEY, JSON.stringify(list)); };
  const updClean = (v, n) => String(v == null ? '' : v).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').trim().slice(0, n);
  const updName = n => String(n || 'update').split(/[\\\/]/).pop().replace(/[^\w.\- ()]/g, '_').replace(/^\.+/, '').trim().slice(-100) || 'update';
  const updView = u => ({ id: u.id, title: u.title, version: u.version || '', notes: u.notes || '', name: u.name, size: u.size || 0, at: u.at });
  function updWho(token) {                                            // any valid, active user
    const uid = globalThis.checkToken_(token); if (!uid) globalThis.fail_('Session expired. Please log in again.', 'AUTH');
    const acc = globalThis.getAccount_(uid, globalThis.readSettings_().values);
    if (!acc || !acc.active) globalThis.fail_('This account is disabled. Please contact the admin.', 'DISABLED');
    return uid;
  }
  const updAdmin = token => { const uid = updWho(token); if (uid !== 'ADMIN') globalThis.fail_('Only the main admin can change updates.', 'PERM'); return uid; };
  const updTicketSig = (id, exp) => sign('upd:' + id + '|' + exp);
  let updBranchOk = false;
  async function updEnsureBranch() {                                   // create the storage branch from the main branch the first time
    if (updBranchOk) return;
    try { await gh('GET', '/git/ref/heads/' + encodeURIComponent(UPD_BRANCH)); }
    catch (e) {
      if (e.code !== 'GITHUB') throw e;
      const base = await gh('GET', '/git/ref/heads/' + encodeURIComponent(GH.branch));
      await gh('POST', '/git/refs', { ref: 'refs/heads/' + UPD_BRANCH, sha: base.object.sha });
    }
    updBranchOk = true;
  }
  async function updRoute(req) {                                       // runs inside the normal request queue
    const a = req.action;
    if (a === 'updList') { updWho(req.token); return { ok: true, items: updRead().map(updView), canManage: globalThis.checkToken_(req.token) === 'ADMIN', ready: updReady(), max: UPD_MAX }; }
    if (a === 'updTicket') {                                           // short-lived download pass (2 minutes), so the session token never goes in a link
      updWho(req.token);
      const u = updRead().find(x => x.id === String(req.id || '')); if (!u) globalThis.fail_('This update was removed.', 'UPD');
      const exp = Date.now() + 120000;
      return { ok: true, ticket: exp + '.' + updTicketSig(u.id, exp) };
    }
    updAdmin(req.token);
    const list = updRead(), i = list.findIndex(x => x.id === String(req.id || '')), u = list[i];
    if (!u) globalThis.fail_('This update was not found. Refresh the list.', 'UPD');
    if (a === 'updEdit') {
      const title = updClean(req.title, 120); if (!title) globalThis.fail_('Please enter a title.', 'UPD');
      u.title = title; u.version = updClean(req.version, 40); u.notes = updClean(req.notes, 600);
      updWrite(list); return { ok: true, items: list.map(updView) };
    }
    if (a === 'updDelete') {
      if (updReady()) {
        try { await gh('DELETE', '/contents/' + ghPath(u.path), { message: 'Remove update: ' + u.name, sha: u.sha, branch: UPD_BRANCH }); }
        catch (e) { if (!(e.code === 'GITHUB' && /could not find/i.test(e.message))) throw e; }      // already gone on GitHub = fine
      }
      list.splice(i, 1); updWrite(list); return { ok: true, items: list.map(updView) };
    }
  }
  // Upload: the big GitHub transfer runs OUTSIDE the request queue, so chat / attendance never wait for it.
  async function updUpload(token, q, buf) {
    await withWb(() => {
      updAdmin(token);
      if (!updReady()) globalThis.fail_('GitHub is not connected yet. Add GITHUB_TOKEN and GITHUB_REPO on Render first.', 'NOGH');
      if (!buf.length) globalThis.fail_('The file is empty.', 'UPD');
      if (buf.length > UPD_MAX) globalThis.fail_('The file is too big (max ' + (UPD_MAX / 1048576) + ' MB).', 'UPD');
      const probe = updRead(); probe.unshift({ id: '0'.repeat(10), title: updClean(q.title, 120), version: updClean(q.version, 40), notes: updClean(q.notes, 600), name: updName(q.name), size: buf.length, at: new Date().toISOString(), path: 'updates/' + '0'.repeat(10) + '/' + updName(q.name), sha: '0'.repeat(40) });
      if (!updFits(probe)) globalThis.fail_('Too many updates are saved. Delete some old ones first.', 'UPD');
    });
    const name = updName(q.name), title = updClean(q.title, 120) || name, id = crypto.randomBytes(5).toString('hex'), path = 'updates/' + id + '/' + name;
    await updEnsureBranch();
    const put = await gh('PUT', '/contents/' + ghPath(path), { message: 'Add update: ' + title.slice(0, 80), content: buf.toString('base64'), branch: UPD_BRANCH });
    const item = { id, title, version: updClean(q.version, 40), notes: updClean(q.notes, 600), name, size: buf.length, at: new Date().toISOString(), path, sha: put.content.sha };
    let out;
    try { out = await withWb(() => { const list = updRead(); list.unshift(item); updWrite(list); return { ok: true, items: list.map(updView) }; }); }
    catch (e) { try { await gh('DELETE', '/contents/' + ghPath(path), { message: 'Undo failed upload', sha: item.sha, branch: UPD_BRANCH }); } catch (x) {} throw e; }
    PUSH.broadcast({ title: '⬇️ New update available', body: title + (item.version ? ' · ' + item.version : ''), channel: 'messages', tag: 'upd-' + id, ttl: 86400, data: { kind: 'upd', view: 'updates' } }).catch(e => warn('update push', e && e.message));
    if (/^Auto-built APK/.test(item.notes)) updPruneAuto().catch(e => warn('update cleanup', e && e.message));      // keep only the newest few auto-built APKs
    return out;
  }
  const UPD_KEEP_AUTO = 3;
  async function updPruneAuto() {
    const old = await withWb(() => updRead().filter(x => /^Auto-built APK/.test(x.notes || '')).slice(UPD_KEEP_AUTO));    // list is newest first
    for (const u of old) {
      try { await gh('DELETE', '/contents/' + ghPath(u.path), { message: 'Remove old auto-built update: ' + u.name, sha: u.sha, branch: UPD_BRANCH }); }
      catch (e) { if (!(e.code === 'GITHUB' && /could not find/i.test(e.message))) throw e; }
    }
    if (old.length) await withWb(() => { const ids = new Set(old.map(x => x.id)); updWrite(updRead().filter(x => !ids.has(x.id))); return true; });
  }
  // APK built by the Version tab -> copy it straight into Updates (server side, so the browser never has to download + re-upload it).
  async function updFromApk(token, q) {
    await withWb(() => updAdmin(token));
    if (!updReady()) globalThis.fail_('GitHub is not connected yet. Add GITHUB_TOKEN and GITHUB_REPO on Render first.', 'NOGH');
    const aid = String(q.asset || ''); if (!/^\d+$/.test(aid)) globalThis.fail_('Invalid APK file.', 'UPD');
    const m = await gh('GET', '/releases/assets/' + aid);
    const name = updName(m.name || 'app.apk'), notes = updClean(q.notes, 600);
    const dup = await withWb(() => { const list = updRead(); return list.some(x => x.name === name && notes && x.notes === notes) ? list.map(updView) : null; });
    if (dup) return { ok: true, items: dup };                                   // this build is already in Updates (e.g. the page was reloaded half way)
    const r = await fetch('https://api.github.com/repos/' + GH.repo + '/releases/assets/' + aid,
      { headers: { Authorization: 'Bearer ' + GH.token, Accept: 'application/octet-stream', 'X-GitHub-Api-Version': '2022-11-28', 'User-Agent': 'attendance-app-deploy' } });
    if (!r.ok) globalThis.fail_('GitHub could not give this APK (error ' + r.status + ').', 'GITHUB');
    const buf = Buffer.from(await r.arrayBuffer());
    return updUpload(token, { name, title: q.title, version: q.version, notes }, buf);
  }
  // Download: check the pass, then stream the file from GitHub straight to the user (never kept in memory).
  async function updOpen(q) {
    const id = String(q.id || ''), [exp, sig] = String(q.k || '').split('.'), good = updTicketSig(id, exp);
    if (!sig || sig.length !== good.length || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(good)) || !(Number(exp) > Date.now()))
      return { code: 403, error: 'This download link expired. Go back to the app and tap Download again.' };
    if (/^apk:\d+$/.test(id)) {                                    // an APK built by the Version tab (GitHub release asset)
      if (!updReady()) return { code: 503, error: 'GitHub is not connected on the server.' };
      const m = await gh('GET', '/releases/assets/' + id.slice(4));
      const r = await fetch('https://api.github.com/repos/' + GH.repo + '/releases/assets/' + id.slice(4),
        { headers: { Authorization: 'Bearer ' + GH.token, Accept: 'application/octet-stream', 'X-GitHub-Api-Version': '2022-11-28', 'User-Agent': 'attendance-app-deploy' } });
      if (!r.ok || !r.body) return { code: 502, error: 'GitHub could not give this APK (error ' + r.status + ').' };
      return { code: 200, u: { name: String(m.name || 'app.apk').replace(/[^\w.\-]/g, '_'), size: m.size || 0 }, body: r.body };
    }
    const u = await withWb(() => updRead().find(x => x.id === id));
    if (!u) return { code: 404, error: 'This update was removed.' };
    if (!updReady()) return { code: 503, error: 'GitHub is not connected on the server.' };
    const r = await fetch('https://api.github.com/repos/' + GH.repo + '/contents/' + ghPath(u.path) + '?ref=' + encodeURIComponent(UPD_BRANCH),
      { headers: { Authorization: 'Bearer ' + GH.token, Accept: 'application/vnd.github.raw+json', 'X-GitHub-Api-Version': '2022-11-28', 'User-Agent': 'attendance-app-deploy' } });
    if (!r.ok || !r.body) return { code: 502, error: 'GitHub could not give this file (error ' + r.status + ').' };
    return { code: 200, u, body: r.body };
  }

  // ---------- Chat translate (English / Hindi / Indonesian / Bengali) ----------
  // Apps Script's LanguageApp does not exist on this Node server, so translate by calling Google Translate directly.
  // Runs outside the sheet queue (like call polling), so chat never waits for it. Results are cached 6 hours.
  const TR_OK = { en: 1, hi: 1, id: 1, bn: 1 }, trCache = new Map();
  // Google blocks bursts (HTTP 429). So: at most 3 requests at a time, a short gap between them, a retry with back-off,
  // a second Google address as back-up, and a quiet period when Google says "slow down" (instead of hammering it).
  let trActive = 0; const trWait = [];
  const trSleep = ms => new Promise(r => setTimeout(r, ms));
  const trSlot = () => new Promise(res => { const go = () => { trActive++; res(); }; if (trActive < 3) go(); else trWait.push(go); });
  const trFree = () => { trActive--; const n = trWait.shift(); if (n) n(); };
  const trErr = r => { const e = new Error('translate HTTP ' + r.status); e.status = r.status; e.retryAfter = Number(r.headers.get('retry-after')) || 0; return e; };
  async function trGoogle(text, to) {
    const r = await fetch('https://translate.googleapis.com/translate_a/single?client=gtx&dt=t&sl=auto&tl=' + to + '&q=' + encodeURIComponent(text),
      { headers: { 'User-Agent': 'Mozilla/5.0' }, signal: AbortSignal.timeout(8000) });
    if (!r.ok) throw trErr(r);
    const j = await r.json();
    return (Array.isArray(j[0]) ? j[0] : []).map(x => (x && x[0]) || '').join('');
  }
  async function trAlt(text, to) {          // back-up address, used only when the main one refuses
    const r = await fetch('https://clients5.google.com/translate_a/t?client=dict-chrome-ex&sl=auto&tl=' + to + '&q=' + encodeURIComponent(text),
      { headers: { 'User-Agent': 'Mozilla/5.0' }, signal: AbortSignal.timeout(8000) });
    if (!r.ok) throw trErr(r);
    const j = await r.json();
    if (j && Array.isArray(j.sentences)) return j.sentences.map(x => (x && x.trans) || '').join('');
    if (Array.isArray(j)) { const f = Array.isArray(j[0]) ? j[0][0] : j[0]; if (typeof f === 'string') return f; }
    throw new Error('unknown back-up format');
  }
  async function trMyMem(text, to) {      // free, no key; 3rd address (different company, so not blocked with Google)
    const r = await fetch('https://api.mymemory.translated.net/get?q=' + encodeURIComponent(text.slice(0, 480)) + '&langpair=Autodetect|' + to,
      { signal: AbortSignal.timeout(8000) });
    if (!r.ok) throw trErr(r);
    const j = await r.json(), v = j && j.responseData && j.responseData.translatedText;
    if (!v || Number(j.responseStatus) !== 200 || /MYMEMORY WARNING|INVALID/i.test(v)) { const e = new Error('mymemory refused'); e.status = 429; throw e; }
    return String(v);
  }
  async function trLingva(text, to) {     // 4th address (open Google-Translate front-end)
    const r = await fetch('https://lingva.ml/api/v1/auto/' + to + '/' + encodeURIComponent(text.slice(0, 1000)), { signal: AbortSignal.timeout(8000) });
    if (!r.ok) throw trErr(r);
    const j = await r.json();
    if (!j || typeof j.translation !== 'string') throw new Error('lingva bad reply');
    return j.translation;
  }
  async function trCloud(text, to) {      // official Google Cloud Translation API: no rate-limit problem. Used first when GOOGLE_TRANSLATE_KEY is set.
    const r = await fetch('https://translation.googleapis.com/language/translate/v2?key=' + encodeURIComponent(env.GOOGLE_TRANSLATE_KEY),
      { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ q: text, target: to, format: 'text' }), signal: AbortSignal.timeout(8000) });
    if (!r.ok) throw trErr(r);
    const j = await r.json(), v = j && j.data && j.data.translations && j.data.translations[0] && j.data.translations[0].translatedText;
    if (typeof v !== 'string') throw new Error('cloud bad reply');
    return v;
  }
  // Each address gets its own "cool-off": when one says 429 it is skipped for 20 s while the others are tried straight away.
  const trDead = {};
  async function trChain(text, to) {
    const list = [];
    if (env.GOOGLE_TRANSLATE_KEY) list.push(['cloud', trCloud]);
    list.push(['gtx', trGoogle], ['alt', trAlt], ['mymemory', trMyMem], ['lingva', trLingva]);
    let last = null, tried = 0;
    for (const [name, fn] of list) {
      if (Date.now() < (trDead[name] || 0)) continue;
      tried++;
      try { const v = await fn(text, to); if (v && v.trim()) return v; last = new Error(name + ' empty'); }
      catch (e) {
        last = e;
        if (e.status === 429 || e.status >= 500 || e.name === 'TimeoutError' || e.status === 403) trDead[name] = Date.now() + (Math.min(e.retryAfter || 0, 60) * 1000 || 20000);
      }
    }
    if (!tried) throw new Error('translate paused (every translate address is rate-limited)');
    throw last || new Error('translate failed');
  }
  async function trOne(text, to) {
    const key = to + '|' + crypto.createHash('md5').update(text).digest('base64');
    const hit = trCache.get(key); if (hit && hit.t > Date.now()) return hit.v;
    let v = '';
    await trSlot();
    try {
      try { v = await trChain(text, to); }
      catch (e) {                           // everything failed once: wait a moment and try one more time
        if (/paused/.test(e.message)) throw e;
        await trSleep(700 + Math.random() * 300);
        v = await trChain(text, to);
      }
      await trSleep(150);                   // small gap so the next request is not a burst
    } finally { trFree(); }
    if (!v) throw new Error('empty translation');
    if (trCache.size > 3000) trCache.clear();
    trCache.set(key, { v, t: Date.now() + 6 * 3600 * 1000 });
    return v;
  }
  async function trRoute(req) {
    if (!globalThis.checkToken_(req.token)) globalThis.fail_('Session expired. Please log in again.', 'AUTH');
    const to = String(req.to || '').toLowerCase();
    if (!TR_OK[to]) globalThis.fail_('Choose English, Hindi, Indonesian or Bengali.');
    const texts = (Array.isArray(req.texts) ? req.texts : []).slice(0, 30).map(t => String(t == null ? '' : t).slice(0, 1800));
    let bad = 0, why = '';
    const out = await Promise.all(texts.map(async t => {
      if (!t.trim()) return '';
      try { return await trOne(t, to); } catch (e) { bad++; why = e.message; return null; }
    }));
    if (bad) warn('Translate failed for ' + bad + ' of ' + texts.length + ' messages: ' + why);   // one line, not one per message
    return { ok: true, translations: out };
  }
  const fastTr = body => {
    let r; try { r = JSON.parse(body); } catch (e) { return null; }
    if (!r || r.action !== 'chatTranslate') return null;
    return Promise.resolve().then(() => trRoute(r)).catch(err => ({ ok: false, error: err.message || String(err), code: err.code || 'ERR' }));
  };

  // ---------- Chat photos & videos -> the main admin's Google Drive ----------
  // The main admin connects Drive once (Settings). Files go to a folder "KS Chat Media" (scope drive.file: this app only sees files it made itself).
  // A photo / video message is created ONLY through this route, so nobody can fake one. Viewing uses short-lived signed links (see chatMediaTicket_).
  const MEDIA_MAX = 45 * 1048576, MEDIA_RE = /^(image\/(jpeg|png|webp|gif)|video\/(mp4|webm|quicktime|3gpp|x-m4v)|audio\/(webm|ogg|mp4|mpeg|aac|x-m4a|m4a|wav|x-wav|3gpp))$/;
  const gp = () => globalThis.PropertiesService.getScriptProperties();
  async function drvAccess() {
    if (drvTok && drvTok.exp > Date.now() + 60000) return drvTok.v;
    const refresh = await withWb(() => dec(gp().getProperty('DRV_TOK') || ''));
    if (!refresh) throw new Error('Google Drive is not connected. Ask the main admin to connect it in Settings.');
    const r = await fetch('https://oauth2.googleapis.com/token', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ client_id: env.CAL_CLIENT_ID || '', client_secret: env.CAL_CLIENT_SECRET || '', refresh_token: refresh, grant_type: 'refresh_token' }) });
    const j = await r.json().catch(() => ({}));
    if (!j.access_token) throw new Error('Google Drive login failed (' + (j.error_description || j.error || r.status) + '). Ask the main admin to reconnect Drive in Settings.');
    drvTok = { v: j.access_token, exp: Date.now() + (j.expires_in || 3600) * 1000 };
    return drvTok.v;
  }
  async function drvFolder(tok) {
    const id = await withWb(() => gp().getProperty('DRV_FOLDER') || '');
    if (id) {
      const c = await fetch('https://www.googleapis.com/drive/v3/files/' + encodeURIComponent(id) + '?fields=id,trashed', { headers: { Authorization: 'Bearer ' + tok } });
      const o = c.ok ? await c.json().catch(() => ({})) : {};
      if (o.id && !o.trashed) return id;
    }
    const r = await fetch('https://www.googleapis.com/drive/v3/files?fields=id', { method: 'POST', headers: { Authorization: 'Bearer ' + tok, 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'KS Chat Media', mimeType: 'application/vnd.google-apps.folder' }) });
    const j = await r.json().catch(() => ({}));
    if (!j.id) throw new Error('Could not create the Drive folder: ' + ((j.error && j.error.message) || r.status));
    await withWb(() => gp().setProperty('DRV_FOLDER', j.id));
    return j.id;
  }
  async function mediaUpload(token, q, buf) {
    const uid = globalThis.checkToken_(token);
    if (!uid) { const e = new Error('Session expired. Please log in again.'); e.code = 'AUTH'; throw e; }
    const mime = String(q.mime || '').toLowerCase().split(';')[0], vid = mime.indexOf('video/') === 0, aud = mime.indexOf('audio/') === 0, to = String(q.to || ''), cid = String(q.cid || '');
    if (!MEDIA_RE.test(mime)) throw new Error('Only photos, videos and voice notes can be sent.');
    if (!buf.length) throw new Error('The file is empty.');
    if (!vid && !aud && buf.length > 15 * 1048576) throw new Error('This photo is too big (max 15 MB).');
    await withWb(() => globalThis.route_({ action: 'chatMediaCheck', token, to }));          // is this person allowed to write to this chat?
    let tok = await drvAccess(), folder = await drvFolder(tok);
    const nm = String(q.name || (vid ? 'video' : aud ? 'voice' : 'photo')).replace(/[^\w.\- ]+/g, '_').slice(0, 80);
    const meta = { name: new Date().toISOString().slice(0, 10) + '_' + uid + '_' + nm, parents: [folder], mimeType: mime, description: 'KS chat media sent by ' + uid };
    const bnd = 'ksb' + crypto.randomBytes(8).toString('hex');
    const body = Buffer.concat([Buffer.from('--' + bnd + '\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n' + JSON.stringify(meta) + '\r\n--' + bnd + '\r\nContent-Type: ' + mime + '\r\n\r\n'), buf, Buffer.from('\r\n--' + bnd + '--')]);
    const r = await fetch('https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id', { method: 'POST',
      headers: { Authorization: 'Bearer ' + tok, 'Content-Type': 'multipart/related; boundary=' + bnd }, body });
    const j = await r.json().catch(() => ({}));
    if (!j.id) { if (r.status === 401) drvTok = null; throw new Error('Google Drive did not accept the file: ' + ((j.error && j.error.message) || r.status)); }
    const text = 'ksmedia:' + JSON.stringify({ i: j.id, k: vid ? 'vid' : aud ? 'aud' : 'img', n: nm, s: buf.length, d: aud ? Math.max(0, Math.min(3600, Math.round(Number(q.d) || 0))) : undefined, c: String(q.c || '').replace(/\s+/g, ' ').trim().slice(0, 300), o: (q.o === '1' && !aud && !globalThis.isChatGroupId_(to)) ? 1 : undefined });
    return withWb(() => { globalThis.MEDIA_OK_ = true; try { return globalThis.route_({ action: 'chatSend', token, to, cid, text }); } finally { globalThis.MEDIA_OK_ = false; } });
  }
  async function drvDelete(id) {                                       // a snap that was opened is removed from Drive
    const tok = await drvAccess();
    await fetch('https://www.googleapis.com/drive/v3/files/' + encodeURIComponent(id), { method: 'DELETE', headers: { Authorization: 'Bearer ' + tok } });
  }
  async function mediaOpen(q, range) {
    const id = String(q.id || ''), uid = String(q.u || ''), exp = String(q.e || ''), k = String(q.k || '');
    if (!/^[A-Za-z0-9_-]{10,100}$/.test(id)) return { code: 400, error: 'Bad link.' };
    const good = globalThis.mediaSign_(id, uid, exp);
    if (k.length !== good.length || !crypto.timingSafeEqual(Buffer.from(k), Buffer.from(good)) || !(Number(exp) > Date.now())) return { code: 403, error: 'This link expired. Reload the chat.' };
    const tok = await drvAccess(), h = { Authorization: 'Bearer ' + tok, 'Accept-Encoding': 'identity' };
    if (range && /^bytes=\d*-\d*$/.test(range)) h.Range = range;
    const r = await fetch('https://www.googleapis.com/drive/v3/files/' + encodeURIComponent(id) + '?alt=media', { headers: h });
    if (!r.ok || !r.body) { if (r.status === 401) drvTok = null; return { code: r.status === 404 ? 404 : 502, error: 'Google Drive could not give this file (error ' + r.status + ').' }; }
    return { code: r.status, r };
  }

  // ---------- Custom call / message tones: saved per user on the main admin's Drive, so they follow the user to any phone ----------
  // Upload goes through POST /ringtone/upload, playing through GET /ringtone/file (signed link). The user's choice (file name, "use it") is kept in a script property.
  const RT_MAX = 8 * 1048576, RT_MIME = /^audio\/(mpeg|mp3|ogg|opus|wav|x-wav|wave|mp4|x-m4a|m4a|aac|x-aac|webm|3gpp|amr|flac|x-flac)$/;
  const RT_ACTIONS = new Set(['ringtoneGet', 'ringtoneUse', 'ringtoneDel']);
  const rtKey = uid => 'RT_' + String(uid).replace(/[^\w-]/g, '_').slice(0, 60);
  const rtLoad = uid => withWb(() => { try { return JSON.parse(gp().getProperty(rtKey(uid)) || '{}') || {}; } catch (e) { return {}; } });
  const rtSave = (uid, o) => withWb(() => { gp().setProperty(rtKey(uid), JSON.stringify(o)); });
  const rtKind = k => (k === 'msg' || k === 'call') ? k : '';
  const rtUid = token => { const uid = globalThis.checkToken_(token); if (!uid) { const e = new Error('Session expired. Please log in again.'); e.code = 'AUTH'; throw e; } return uid; };
  function rtView(uid, o) {
    const exp = (Math.floor(Date.now() / 21600000) + 2) * 21600000, items = {};
    ['call', 'msg'].forEach(k => { const f = o[k]; if (f && f.i) items[k] = { id: f.i, n: f.n, m: f.m, s: f.s, use: f.use ? 1 : 0, t: { u: uid, e: exp, k: globalThis.mediaSign_(f.i, uid, exp) } }; });
    return items;
  }
  async function rtRoute(req) {
    const uid = rtUid(req.token), a = req.action, kind = rtKind(String(req.kind || ''));
    if (a === 'ringtoneGet') return { ok: true, items: rtView(uid, await rtLoad(uid)), max: RT_MAX };
    if (!kind) throw new Error('Choose call or message tone.');
    const o = await rtLoad(uid);
    if (a === 'ringtoneUse') {
      if (!o[kind]) throw new Error('No tone is uploaded yet.');
      o[kind].use = req.use ? 1 : 0; await rtSave(uid, o);
      return { ok: true, items: rtView(uid, o) };
    }
    if (a === 'ringtoneDel') {
      const old = o[kind]; delete o[kind]; await rtSave(uid, o);
      if (old && old.i) drvDelete(old.i).catch(e => warn('ringtone delete', e && e.message));
      return { ok: true, items: rtView(uid, o) };
    }
    throw new Error('Unknown action.');
  }
  async function rtUpload(token, q, buf) {
    const uid = rtUid(token), kind = rtKind(String(q.kind || '')), mime = String(q.mime || '').toLowerCase().split(';')[0];
    if (!kind) throw new Error('Choose call or message tone.');
    if (!RT_MIME.test(mime)) throw new Error('Please choose an audio file (mp3, wav, ogg, m4a, aac ...).');
    if (!buf.length) throw new Error('The file is empty.');
    const tok = await drvAccess(), folder = await drvFolder(tok);
    const nm = String(q.name || 'tone').replace(/[^\w.\- ]+/g, '_').slice(0, 80);
    const meta = { name: 'tone_' + kind + '_' + uid + '_' + nm, parents: [folder], mimeType: mime, description: 'KS custom ' + kind + ' tone of ' + uid };
    const bnd = 'ksr' + crypto.randomBytes(8).toString('hex');
    const body = Buffer.concat([Buffer.from('--' + bnd + '\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n' + JSON.stringify(meta) + '\r\n--' + bnd + '\r\nContent-Type: ' + mime + '\r\n\r\n'), buf, Buffer.from('\r\n--' + bnd + '--')]);
    const r = await fetch('https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id', { method: 'POST', headers: { Authorization: 'Bearer ' + tok, 'Content-Type': 'multipart/related; boundary=' + bnd }, body });
    const j = await r.json().catch(() => ({}));
    if (!j.id) { if (r.status === 401) drvTok = null; throw new Error('Google Drive did not accept the file: ' + ((j.error && j.error.message) || r.status)); }
    const o = await rtLoad(uid), old = o[kind];
    o[kind] = { i: j.id, n: nm, m: mime, s: buf.length, use: 1, at: Date.now() };
    await rtSave(uid, o);
    if (old && old.i) drvDelete(old.i).catch(e => warn('ringtone replace', e && e.message));   // the previous file of this user is removed from Drive
    return { ok: true, items: rtView(uid, o) };
  }

  let chain = Promise.resolve();
  function withWb(fn) {                                                // run fn in the request queue with fresh sheet data, save its changes
    const job = async () => {
      if (!wb.loadedAt || Date.now() - wb.loadedAt > REFRESH) await wb.load();
      else live.step('cache', 'Sheet data from server memory', 200, 0, 'loaded ' + Math.round((Date.now() - wb.loadedAt) / 1000) + 's ago');
      let out, err;
      try { out = await fn(); } catch (e) { err = e; }
      try { await wb.flush(); } catch (e) { if (!err) err = e; }
      if (err) throw err;
      return out;
    };
    const p = chain.then(job, job); chain = p.catch(() => {}); return p;
  }
  async function run(body) {
    if (!wb.loadedAt || Date.now() - wb.loadedAt > REFRESH) await wb.load();
    else live.step('cache', 'Sheet data from server memory', 200, 0, 'loaded ' + Math.round((Date.now() - wb.loadedAt) / 1000) + 's ago');
    rt.delay = 0; rt.mails = []; rt.cal = [];
    let req, res;
    try { req = JSON.parse(body); res = PAYGATE_ACTIONS.has(req.action) ? await payGateRoute(req) : DEPLOY_ACTIONS.has(req.action) ? await deployRoute(req) : UPD_ACTIONS.has(req.action) ? await updRoute(req) : BIO_ACTIONS.has(req.action) ? bioRoute(req) : globalThis.route_(req); }
    catch (err) { res = { ok: false, error: err.message || String(err), code: err.code || 'ERR' }; }
    if (req && req.action === 'logout') revoked.add(req.token);
    try { await wb.flush(); } catch (e) { res = { ok: false, error: 'Could not save to the sheet: ' + e.message, code: 'ERR' }; }
    if (rt.cal.length && !(res && res.ok === false)) {          // attach each user's (decrypted) refresh token, then sync in the background
      const P = globalThis.PropertiesService.getScriptProperties(), tk = {};
      const jobs = rt.cal.map(j => { if (!(j.uid in tk)) tk[j.uid] = dec(P.getProperty('CAL_TOK_' + j.uid) || ''); return Object.assign({}, j, { refresh: tk[j.uid] }); }).filter(j => j.refresh);
      if (jobs.length) calRun(jobs);
    }
    for (const m of rt.mails) {
      try { await sendMail(m, env); }
      catch (e) { res = { ok: false, error: 'Could not send the e-mail: ' + e.message }; }
    }
    if (rt.delay) await new Promise(r => setTimeout(r, Math.min(rt.delay, 1500)));
    return res;
  }
  const fastCall = body => {                           // call polling never waits behind slow sheet saves
    let r; try { r = JSON.parse(body); } catch (e) { return null; }
    if (!r || !(CALL_ACTIONS.has(r.action) || LUDO_ACTIONS.has(r.action))) return null;
    return Promise.resolve().then(() => LUDO_ACTIONS.has(r.action) ? ludoRoute(r) : callRoute(r)).catch(err => ({ ok: false, error: err.message || String(err), code: err.code || 'ERR' }));
  };
  const errOut = err => ({ ok: false, error: err.message || String(err), code: err.code || 'ERR' });
  const fastLive = body => {                           // chat ticks never wait behind slow sheet saves
    let r; try { r = JSON.parse(body); } catch (e) { return null; }
    if (!r || (r.action !== 'chatLive' && r.action !== 'chatTyping')) return null;
    return Promise.resolve().then(() => r.action === 'chatTyping' ? chatTypingRoute(r) : chatLiveRoute(r)).catch(errOut);
  };
  const fastPayShot = body => {                        // reads a payment screenshot (Gemini) and looks in Gmail: slow calls, so they run outside the sheet queue
    let r; try { r = JSON.parse(body); } catch (e) { return null; }
    if (!r || r.action !== 'payShot') return null;
    return Promise.resolve().then(() => payShotRoute(r)).catch(errOut);
  };
  const fastMail = body => {                           // Gmail calls go to Google, so they never wait behind (or hold up) sheet saves
    let r; try { r = JSON.parse(body); } catch (e) { return null; }
    if (!r || !MAIL_ACTIONS.has(r.action)) return null;
    return Promise.resolve().then(() => mailRoute(r)).catch(errOut);
  };
  const fastTg = body => {                             // Telegram calls go to Telegram, so they never wait behind (or hold up) sheet saves
    let r; try { r = JSON.parse(body); } catch (e) { return null; }
    if (!r || !TG.actions.has(r.action)) return null;
    return Promise.resolve().then(() => TG.route(r)).catch(errOut);
  };
  const fastWa = body => {                             // WhatsApp calls go to WhatsApp, so they never wait behind (or hold up) sheet saves
    let r; try { r = JSON.parse(body); } catch (e) { return null; }
    if (!r || !WA.actions.has(r.action)) return null;
    return Promise.resolve().then(() => WA.route(r)).catch(errOut);
  };
  const fastYt = body => {
    let r; try { r = JSON.parse(body); } catch (e) { return null; }
    if (!r || !YT.actions.has(r.action)) return null;
    return Promise.resolve().then(() => YT.route(r)).catch(errOut);
  };
  const SITES = require('./sites-server')({ warn, withWb: fn => withWb(fn) });        // Websites tab list, saved per user in the Google Sheet
  const fastSites = body => {
    let r; try { r = JSON.parse(body); } catch (e) { return null; }
    if (!r || !SITES.actions.has(r.action)) return null;
    return Promise.resolve().then(() => SITES.route(r)).catch(errOut);
  };
  const TOOLS = require('./tools-server')({ env, warn, withWb: fn => withWb(fn), WA, TG, drvAccess, sheetInfo: () => ({ loadedAt: wb.loadedAt }) });   // WhatsApp menu: services status + Work record (see tools-server.js)
  const fastTools = body => {
    let r; try { r = JSON.parse(body); } catch (e) { return null; }
    if (!r || !TOOLS.actions.has(r.action)) return null;
    return Promise.resolve().then(() => TOOLS.route(r)).catch(errOut);
  };
  const FLOW = require('./flow-server')({ warn, withWb: fn => withWb(fn), WA, defTo: () => vwTo() });   // Profile > Flow: task alerts on WhatsApp until done (see flow-server.js)
  const fastFlow = body => {
    let r; try { r = JSON.parse(body); } catch (e) { return null; }
    if (!r || !FLOW.actions.has(r.action)) return null;
    return Promise.resolve().then(() => FLOW.route(r)).catch(errOut);
  };
  const AUTO = require('./auto-server')({ warn, withWb: fn => withWb(fn), WA, defTo: () => vwTo() });   // Profile > Automation: fix kharche + website down alert
  const ADMINWA = require('./admin-wa')({ env, warn, withWb: fn => withWb(fn), WA: () => WA, defTo: () => vwTo() });   // admin-only daily report + WhatsApp commands
  const fastAuto = body => {
    let r; try { r = JSON.parse(body); } catch (e) { return null; }
    if (!r || !AUTO.actions.has(r.action)) return null;
    return Promise.resolve().then(() => AUTO.route(r)).catch(errOut);
  };
  const STOCK = require('./stock-server')({ warn, withWb: fn => withWb(fn), WA, PUSH });   // Stocks tab: watchlist + WhatsApp up/down alerts (see stock-server.js)
  const fastStock = body => {
    let r; try { r = JSON.parse(body); } catch (e) { return null; }
    if (!r || !STOCK.actions.has(r.action)) return null;
    return Promise.resolve().then(() => STOCK.route(r)).catch(errOut);
  };
  const RTC = require('./rtc-server')({ warn });                                     // FTP tab: phone-to-phone handshake (see rtc-server.js)
  const fastRtc = body => {
    let r; try { r = JSON.parse(body); } catch (e) { return null; }
    if (!r || !RTC.actions.has(r.action)) return null;
    return Promise.resolve().then(() => RTC.route(r)).catch(errOut);
  };
  const fastPush = body => {
    let r; try { r = JSON.parse(body); } catch (e) { return null; }
    if (!r || !PUSH.actions.has(r.action)) return null;
    return Promise.resolve().then(() => PUSH.route(r)).catch(errOut);
  };
  const fastRingtone = body => {
    let r; try { r = JSON.parse(body); } catch (e) { return null; }
    if (!r || !RT_ACTIONS.has(r.action)) return null;
    return Promise.resolve().then(() => rtRoute(r)).catch(err => ({ ok: false, error: err.message || String(err), code: err.code || 'ERR' }));
  };
  const fastExp = body => {                         // a user whose 24 h trial is over: every action except reading / chat to an admin answers "choose a plan"
    let r; try { r = JSON.parse(body); } catch (e) { return null; }
    if (!r || !r.token || typeof globalThis.expiredGate_ !== 'function') return null;
    try { const uid = globalThis.checkToken_(r.token); if (uid) globalThis.expiredGate_(uid, r.action, r, wb.loadedAt ? 'sheet' : true); }
    catch (err) { return Promise.resolve({ ok: false, error: err.message || String(err), code: err.code || 'ERR' }); }
    return null;
  };
  const handle0 = body => {
    const tr = live.begin(body), fin = r => { live.end(tr, r); return r; }, crash = e => { live.end(tr, { ok: false, code: 'CRASH', error: e && e.message }, true); throw e; };
    const fast = live.within(tr, () => fastExp(body) || fastCall(body) || fastLive(body) || fastMail(body) || fastPayShot(body) || fastTg(body) || fastWa(body) || fastYt(body) || fastPush(body) || fastSites(body) || fastFlow(body) || fastAuto(body) || fastTools(body) || fastStock(body) || fastVw(body) || fastMetro(body) || fastBatt(body) || fastRtc(body) || fastTr(body) || fastRingtone(body));
    if (fast) { live.started(tr); return fast.then(fin, crash); }                         // fast lane: never waits behind sheet saves
    const job = () => live.within(tr, () => { live.started(tr); return run(body); });
    return (chain = chain.then(job, job)).then(fin, crash);
  };
  const handle = body => {                           // a new chat message also goes out as a phone notification
    const p = handle0(body);
    let r0 = null; try { r0 = JSON.parse(body); } catch (e) {}
    if (r0 && r0.action === 'chatSnapOpen') p.then(res => { if (res && res.ok && res.fileId) setTimeout(() => drvDelete(res.fileId).catch(e => warn('snap delete', e && e.message)), 200000); }, () => {});
    if (r0 && r0.action === 'geoMark') p.then(async res => {                 // Present marked by geo-fence -> WhatsApp alert to the alert number
      try {
        if (!(res && res.ok && res.marked) || !WA.isOpen('ADMIN')) return;
        const to = await vwTo(); if (!to) return;
        const n = attNow();
        await WA.sendText('ADMIN', to, '✅ *Present marked by geo fencing* 🎉\n' + (res.who ? '👤 ' + res.who + '\n' : '') + '📍 ' + (res.place || 'Office') + ' (~' + (res.dist || 0) + ' m)\n📅 ' + n.date + '  🕒 ' + n.hm + ' IST');
      } catch (e) { warn('Geo-fence WhatsApp alert', e && e.message); }
    }, () => {});
    if (r0 && r0.action === 'chatSend') p.then(res => { if (res && res.ok) PUSH.chat(r0, res).catch(e => warn('push', e && e.message)); }, () => {});
    return p;
  };
  return { handle, warm: () => withWb(async () => { try { const P = globalThis.PropertiesService.getScriptProperties(); if (String(P.getProperty('DEPLOY_PENDING') || '')) { P.setProperty('DEPLOY_STAMP', String(Date.now())); P.setProperty('DEPLOY_PENDING', ''); } } catch (e) {} }),   // a WhatsApp upload was waiting for this restart: the new version is live now -> new browser-cache stamp
      // load the sheet right at start-up so the first visitor does not wait for it
           ytFile: q => YT.file(q),
           waMax: WA.max, waUp: (t, q, b) => WA.upload(t, q, b).catch(errOut), waOpen: (q, r) => WA.media(q, r), srcOpen: q => srcOpen(q), payWebhook: (raw, h) => payWebhook(raw, h),
           tgMax: TG.max, tgUp: (t, q, b) => TG.upload(t, q, b).catch(errOut), tgOpen: (q, r) => TG.media(q, r),
           rtMax: RT_MAX, rtRe: RT_MIME, rtUp: (t, q, b) => rtUpload(t, q, b).catch(errOut),
           mediaMax: MEDIA_MAX, mediaRe: MEDIA_RE, mediaUp: (t, q, b) => mediaUpload(t, q, b).catch(errOut), mediaOpen: (q, r) => mediaOpen(q, r).catch(e => ({ code: 500, error: e.message || 'Error' })),
           updMax: UPD_MAX, upload: (token, q, buf) => updUpload(token, q, buf).catch(errOut), fromApk: (token, q) => updFromApk(token, q).catch(errOut), updOpen: q => updOpen(q).catch(e => ({ code: 500, error: e.message || 'Error' })),
           oauth: q => (chain = chain.then(() => runOauth(q), () => runOauth(q)).catch(e => page(500, e.message))) };
}

async function sendMail(m, env) {
  if (env.MAIL_URL && env.MAIL_KEY) {                              // HTTPS relay (Google Apps Script): works where SMTP ports are blocked
    const t1 = Date.now();
    try {
      const r = await fetch(env.MAIL_URL, { method: 'POST', body: JSON.stringify({ key: env.MAIL_KEY, to: m.to, subject: m.subject, body: m.body, name: m.name || 'Attendance App' }), signal: AbortSignal.timeout(20000) });
      const out = await r.text(); if (out.trim() !== 'OK') throw new Error('Mail relay: ' + out.slice(0, 100));
      live.step('mail', 'Send e-mail (relay)', 200, Date.now() - t1, 'subject: ' + String(m.subject || '').slice(0, 60)); return;
    } catch (e) { live.step('mail', 'Send e-mail (relay)', 0, Date.now() - t1, e.message, true); throw e; }
  }
  if (!env.SMTP_USER || !env.SMTP_PASS) throw new Error('SMTP_USER / SMTP_PASS are not set on the server.');
  const nodemailer = require('nodemailer'), t0 = Date.now();
  const t = nodemailer.createTransport({ service: 'gmail', auth: { user: env.SMTP_USER, pass: env.SMTP_PASS }, connectionTimeout: 10000, greetingTimeout: 10000, socketTimeout: 20000 });   // never hang
  try { await t.sendMail({ from: '"' + (m.name || 'Attendance App') + '" <' + env.SMTP_USER + '>', to: m.to, subject: m.subject, text: m.body }); live.step('mail', 'Send e-mail (Gmail SMTP)', 250, Date.now() - t0, 'subject: ' + String(m.subject || '').slice(0, 60)); }
  catch (e) { live.step('mail', 'Send e-mail (Gmail SMTP)', 0, Date.now() - t0, e.message, true); throw e; }
}

/* ---------- the app's own files, served at /app/  (the Android app loads them from here, so a normal update needs NO new APK) ----------
   Only front-end files are served. Server files (server.js, Code.gs, *-server.js, fcm.js, package.json, google-services.json …) never are. */
const APP_TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'application/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.png': 'image/png', '.ogg': 'audio/ogg', '.json': 'application/json; charset=utf-8' };
const APP_DENY = /^(server\.js|Code\.gs|gas-shim\.js|google-store\.js|live-monitor\.js|fcm\.js|package(-lock)?\.json|google-services\.json)$|-server\.js$/i;
function serveApp(rq, rs, url, env) {
  if (url.pathname === '/app') { rs.writeHead(301, { Location: '/app/' }); return rs.end(); }
  let rel = ''; try { rel = decodeURIComponent(url.pathname.slice(5)); } catch (e) {}
  if (!rel || rel.endsWith('/')) rel += 'index.html';
  const miss = () => { rs.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' }); rs.end('Not found'); };
  if (!/^[A-Za-z0-9_][A-Za-z0-9_.-]*$/.test(rel) || APP_DENY.test(rel)) return miss();                // one flat file name, no folders, no dot-files, no ..
  const type = APP_TYPES[require('path').extname(rel).toLowerCase()]; if (!type) return miss();
  const send = (body, tag) => {
    const h = { 'Content-Type': type, 'Cache-Control': 'no-cache', 'Vary': 'Accept-Encoding', 'X-Content-Type-Options': 'nosniff' };
    if (tag) h.ETag = tag;
    if (tag && String(rq.headers['if-none-match'] || '') === tag) { rs.writeHead(304, h); return rs.end(); }
    if (rq.method === 'HEAD') { rs.writeHead(200, h); return rs.end(); }
    if (body.length > 1024 && /^(text|application)\//.test(type) && /\bgzip\b/.test(String(rq.headers['accept-encoding'] || ''))) {
      try { const z = require('zlib').gzipSync(body, { level: 6 }); h['Content-Encoding'] = 'gzip'; h['Content-Length'] = z.length; rs.writeHead(200, h); return rs.end(z); } catch (e) {}
    }
    h['Content-Length'] = body.length; rs.writeHead(200, h); rs.end(body);
  };
  if (rel === 'ks-native.js') return send(Buffer.from('window.KS_FCM = ' + (String(env.FCM_SERVICE_ACCOUNT || '').trim() ? 'true' : 'false') + ';\n'), '');   // push on/off for the Android app
  const file = require('path').join(__dirname, rel);
  require('fs').stat(file, (e, st) => {
    if (e || !st.isFile()) return miss();
    require('fs').readFile(file, (e2, buf) => e2 ? miss() : send(buf, '"' + st.size.toString(36) + '-' + Math.floor(st.mtimeMs).toString(36) + '"'));
  });
}

function start(app, env) {
  const origins = String(env.ALLOWED_ORIGIN || '*').split(',').map(x => x.trim().replace(/\/+$/, '')).filter(Boolean);
  const anyOrigin = !origins.length || origins.includes('*');
  const corsFor = rq => {                                      // the website address(es) in ALLOWED_ORIGIN, plus the Android app (it runs on https://localhost)
    const ro = String((rq.headers && rq.headers.origin) || '');
    const o = anyOrigin ? '*' : (ro && (origins.includes(ro) || /^(https?|capacitor|ionic):\/\/localhost(:\d+)?$/.test(ro))) ? ro : origins[0];
    return { 'Access-Control-Allow-Origin': o, 'Access-Control-Allow-Methods': 'POST, GET, OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type, Authorization' };
  };
  return http.createServer((rq, rs) => live.http(rq, rs, () => {
    const cors = corsFor(rq);
    const send = (code, obj) => {
      const body = Buffer.from(JSON.stringify(obj)), h = Object.assign({ 'Content-Type': 'application/json', 'Vary': 'Accept-Encoding' }, cors);
      if (body.length > 1024 && /\bgzip\b/.test(String(rq.headers['accept-encoding'] || ''))){    // smaller replies = faster on mobile data
        try { const z = require('zlib').gzipSync(body, { level: 5 }); h['Content-Encoding'] = 'gzip'; h['Content-Length'] = z.length; rs.writeHead(code, h); return rs.end(z); } catch (e) {}
      }
      rs.writeHead(code, h); rs.end(body);
    };
    if (rq.method === 'OPTIONS') { rs.writeHead(204, cors); return rs.end(); }
    const url = new URL(rq.url, 'http://x');
    if (rq.method === 'GET' && url.pathname === '/deploy-stamp') {                         // public, tiny: changes only after the last deploy of an upload
      let st = ''; try { st = String(globalThis.PropertiesService.getScriptProperties().getProperty('DEPLOY_STAMP') || ''); } catch (e) {}
      const h = Object.assign({ 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }, cors); rs.writeHead(200, h); return rs.end(JSON.stringify({ ok: true, stamp: st }));
    }
    if ((rq.method === 'GET' || rq.method === 'HEAD') && (url.pathname === '/app' || url.pathname.startsWith('/app/'))) return serveApp(rq, rs, url, env);
    if (rq.method === 'GET' && url.pathname === '/live/stream') return live.stream(rq, rs, cors, String(rq.headers.authorization || '').replace(/^Bearer\s+/i, ''));
    if (rq.method === 'GET' && url.pathname === '/updates/download' && app.updOpen) {      // stream an update file to the user
      return app.updOpen(Object.fromEntries(url.searchParams)).then(o => {
        if (o.code !== 200) { rs.writeHead(o.code, { 'Content-Type': 'text/html; charset=utf-8' }); return rs.end('<!doctype html><meta charset=utf-8><meta name=viewport content="width=device-width,initial-scale=1"><body style="font-family:system-ui;padding:32px;max-width:480px;margin:auto"><h2>⚠️ Download failed</h2><p>' + String(o.error).replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c])) + '</p></body>'); }
        const h = { 'Content-Type': 'application/octet-stream', 'Content-Disposition': 'attachment; filename="' + o.u.name + '"; filename*=UTF-8\'\'' + encodeURIComponent(o.u.name), 'Cache-Control': 'private, no-store' };
        if (o.u.size) h['Content-Length'] = String(o.u.size);
        rs.writeHead(200, h);
        const src = Readable.fromWeb(o.body); src.on('error', () => rs.destroy()); rs.on('close', () => src.destroy()); src.pipe(rs);
      });
    }
    if (rq.method === 'POST' && url.pathname === '/updates/upload' && app.upload) {        // raw file body, session token in the Authorization header
      const token = String(rq.headers.authorization || '').replace(/^Bearer\s+/i, ''), chunks = []; let n = 0, big = false;
      rq.on('data', c => { n += c.length; if (n > app.updMax) { big = true; chunks.length = 0; } else if (!big) chunks.push(c); });
      rq.on('end', async () => send(200, big ? { ok: false, error: 'The file is too big (max ' + (app.updMax / 1048576) + ' MB).', code: 'UPD' } : await app.upload(token, Object.fromEntries(url.searchParams), Buffer.concat(chunks))));
      return;
    }
    if (rq.method === 'POST' && url.pathname === '/updates/from-apk' && app.fromApk) {       // copy a finished Version-tab APK into Updates (token in the Authorization header)
      const token = String(rq.headers.authorization || '').replace(/^Bearer\s+/i, '');
      rq.resume(); rq.on('end', async () => send(200, await app.fromApk(token, Object.fromEntries(url.searchParams))));
      return;
    }
    if (rq.method === 'GET' && url.pathname === '/chat/media' && app.mediaOpen) {           // stream a chat photo / video from Drive (signed link, Range for video seeking)
      const sp = url.searchParams;
      return app.mediaOpen(Object.fromEntries(sp), rq.headers.range).then(o => {
        if (!o.r) { rs.writeHead(o.code, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' }); return rs.end(String(o.error)); }
        const ct = String(o.r.headers.get('content-type') || '').toLowerCase().split(';')[0], okType = app.mediaRe.test(ct);
        const h = { 'Content-Type': okType ? ct : 'application/octet-stream', 'Cache-Control': 'private, max-age=21600', 'X-Content-Type-Options': 'nosniff', 'Accept-Ranges': 'bytes', 'Cross-Origin-Resource-Policy': 'cross-origin' };
        ['content-length', 'content-range'].forEach(n => { const v = o.r.headers.get(n); if (v) h[n] = v; });
        if (sp.get('dl') || !okType) h['Content-Disposition'] = 'attachment; filename="' + String(sp.get('n') || 'file').replace(/[^\w.\- ]/g, '_') + '"';
        rs.writeHead(o.code, h);
        const src = Readable.fromWeb(o.r.body); src.on('error', () => rs.destroy()); rs.on('close', () => src.destroy()); src.pipe(rs);
      }).catch(() => { rs.writeHead(500); rs.end('Error'); });
    }
    if (rq.method === 'POST' && url.pathname === '/chat/media/upload' && app.mediaUp) {     // raw photo / video body, session token in the Authorization header
      const token = String(rq.headers.authorization || '').replace(/^Bearer\s+/i, ''), chunks = []; let n = 0, big = false;
      rq.on('data', c => { n += c.length; if (n > app.mediaMax) { big = true; chunks.length = 0; } else if (!big) chunks.push(c); });
      rq.on('end', async () => send(200, big ? { ok: false, error: 'The file is too big (max ' + (app.mediaMax / 1048576) + ' MB).', code: 'MEDIA' } : await app.mediaUp(token, Object.fromEntries(url.searchParams), Buffer.concat(chunks))));
      return;
    }
    if (rq.method === 'GET' && url.pathname === '/ringtone/file' && app.mediaOpen) {        // a user's own custom tone (signed link; CORS on so the app can save a copy on this phone)
      return app.mediaOpen(Object.fromEntries(url.searchParams), rq.headers.range).then(o => {
        if (!o.r) { rs.writeHead(o.code, Object.assign({ 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' }, cors)); return rs.end(String(o.error)); }
        const ct = String(o.r.headers.get('content-type') || '').toLowerCase().split(';')[0];
        const h = Object.assign({ 'Content-Type': app.rtRe.test(ct) ? ct : 'application/octet-stream', 'Cache-Control': 'private, max-age=3600', 'X-Content-Type-Options': 'nosniff', 'Accept-Ranges': 'bytes' }, cors);
        ['content-length', 'content-range'].forEach(n => { const v = o.r.headers.get(n); if (v) h[n] = v; });
        rs.writeHead(o.code, h);
        const src = Readable.fromWeb(o.r.body); src.on('error', () => rs.destroy()); rs.on('close', () => src.destroy()); src.pipe(rs);
      }).catch(() => { rs.writeHead(500, cors); rs.end('Error'); });
    }
    if (rq.method === 'POST' && url.pathname === '/ringtone/upload' && app.rtUp) {           // raw audio body, session token in the Authorization header
      const token = String(rq.headers.authorization || '').replace(/^Bearer\s+/i, ''), chunks = []; let n = 0, big = false;
      rq.on('data', c => { n += c.length; if (n > app.rtMax) { big = true; chunks.length = 0; } else if (!big) chunks.push(c); });
      rq.on('end', async () => send(200, big ? { ok: false, error: 'The file is too big (max ' + (app.rtMax / 1048576) + ' MB).', code: 'RT' } : await app.rtUp(token, Object.fromEntries(url.searchParams), Buffer.concat(chunks))));
      return;
    }
    if (rq.method === 'POST' && url.pathname === '/pay/webhook' && app.payWebhook) {            // payment provider / bank: "this order is paid" (signed)
      let raw = ''; rq.on('data', c => { raw += c; if (raw.length > 1e5) rq.destroy(); });
      rq.on('end', () => app.payWebhook(raw, rq.headers).then(o => send(o.code, o.body)).catch(() => send(500, { ok: false })));
      return;
    }
    if (rq.method === 'GET' && url.pathname === '/vcs-src' && app.srcOpen) {                   // source-code ZIP download link (signed, expires)
      return app.srcOpen(Object.fromEntries(url.searchParams)).then(o => { rs.writeHead(o.code, o.headers); rs.end(o.body); }).catch(() => { rs.writeHead(500); rs.end('Error'); });
    }
    if (rq.method === 'GET' && url.pathname === '/yt/file' && app.ytFile) {                  // YT Download: stream the finished file (one-time 2-minute ticket)
      const o = app.ytFile(Object.fromEntries(url.searchParams));
      if (o.code !== 200) { rs.writeHead(404, { 'Content-Type': 'text/html; charset=utf-8' }); return rs.end('<!doctype html><meta charset=utf-8><meta name=viewport content="width=device-width,initial-scale=1"><body style="font-family:system-ui;padding:32px"><h2>Download expire ho gaya</h2><p>App me wapas jaakar dobara download karo.</p>'); }
      rs.writeHead(200, { 'Content-Type': /\.mp3$/i.test(o.name) ? 'audio/mpeg' : /\.m4a$/i.test(o.name) ? 'audio/mp4' : 'video/mp4', 'Content-Length': String(o.size), 'Content-Disposition': 'attachment; filename="' + o.name.replace(/[^\w.\- ]/g, '_') + '"; filename*=UTF-8\'\'' + encodeURIComponent(o.name), 'Cache-Control': 'private, no-store' });
      const st = fs.createReadStream(o.path); st.on('error', () => rs.destroy()); rs.on('close', () => st.destroy()); st.pipe(rs); return;
    }
    if (rq.method === 'GET' && url.pathname === '/wa/media' && app.waOpen) {                // WhatsApp profile photo / photo / video / voice / file (signed link, Range for seeking)
      return app.waOpen(Object.fromEntries(url.searchParams), rq.headers.range).then(o => {
        rs.writeHead(o.code, Object.assign({ 'Cross-Origin-Resource-Policy': 'cross-origin' }, o.headers)); rs.end(o.body);
      }).catch(() => { rs.writeHead(500); rs.end('Error'); });
    }
    if (rq.method === 'POST' && url.pathname === '/wa/upload' && app.waUp) {                // send a photo / video / voice / file on WhatsApp (raw body, session token in the Authorization header)
      const token = String(rq.headers.authorization || '').replace(/^Bearer\s+/i, ''), chunks = []; let n = 0, big = false;
      rq.on('data', c => { n += c.length; if (n > app.waMax) { big = true; chunks.length = 0; } else if (!big) chunks.push(c); });
      rq.on('end', async () => send(200, big ? { ok: false, error: 'The file is too big (max ' + (app.waMax / 1048576) + ' MB).', code: 'WA' } : await app.waUp(token, Object.fromEntries(url.searchParams), Buffer.concat(chunks))));
      return;
    }
    if (rq.method === 'GET' && url.pathname === '/tg/media' && app.tgOpen) {                // Telegram photo / video / file (signed link, Range for video seeking)
      return app.tgOpen(Object.fromEntries(url.searchParams), rq.headers.range).then(o => {
        rs.writeHead(o.code, Object.assign({ 'Cross-Origin-Resource-Policy': 'cross-origin' }, o.headers)); rs.end(o.body);
      }).catch(() => { rs.writeHead(500); rs.end('Error'); });
    }
    if (rq.method === 'POST' && url.pathname === '/tg/upload' && app.tgUp) {                // send a photo / video / file to Telegram (raw body, session token in the Authorization header)
      const token = String(rq.headers.authorization || '').replace(/^Bearer\s+/i, ''), chunks = []; let n = 0, big = false;
      rq.on('data', c => { n += c.length; if (n > app.tgMax) { big = true; chunks.length = 0; } else if (!big) chunks.push(c); });
      rq.on('end', async () => send(200, big ? { ok: false, error: 'The file is too big (max ' + (app.tgMax / 1048576) + ' MB).', code: 'TG' } : await app.tgUp(token, Object.fromEntries(url.searchParams), Buffer.concat(chunks))));
      return;
    }
    if (rq.method === 'GET' && rq.url.startsWith('/oauth/google/callback') && app.oauth) {
      const q = Object.fromEntries(new URL(rq.url, 'http://x').searchParams);
      return app.oauth(q).then(o => { rs.writeHead(o.code, { 'Content-Type': 'text/html; charset=utf-8' }); rs.end(o.html); });
    }
    if (rq.method === 'GET') return send(200, { ok: true, app: 'Attendance & Expense Tracker API', time: new Date().toISOString() });
    let body = '';
    let lim = 2e6;
    rq.on('data', c => { body += c; if (lim === 2e6 && /"action"\s*:\s*"deployUpload"/.test(body.slice(0, 800))) lim = 135e6; if (body.length > lim) rq.destroy(); });   // look only at the START of the body: the first network chunk is usually bigger than 800 bytes, so the old check never matched and every upload over 2 MB was cut off
    rq.on('end', async () => {
      if (/"action"\s*:\s*"guestCall/.test(body.slice(0, 400))) {       // visitor calls: tell the handler who is calling (always overwritten here, never trusted from the page)
        try { const j = JSON.parse(body); j._ip = String(rq.headers['x-forwarded-for'] || '').split(',')[0].trim() || (rq.socket && rq.socket.remoteAddress) || ''; body = JSON.stringify(j); } catch (e) {}
      }
      let out; try { out = await app.handle(body); } catch (e) { out = { ok: false, error: 'Server error: ' + (e && e.message || e), code: 'CRASH' }; } send(200, out); });
  }));
}
module.exports = { makeApp, start };

if (require.main === module) {
  const env = process.env;
  let email = env.GOOGLE_CLIENT_EMAIL, key = env.GOOGLE_PRIVATE_KEY;
  if (env.GOOGLE_SERVICE_ACCOUNT_JSON) { const j = JSON.parse(env.GOOGLE_SERVICE_ACCOUNT_JSON); email = j.client_email; key = j.private_key; }
  if (!email || !key || !env.SHEET_ID) { console.error('Set GOOGLE_SERVICE_ACCOUNT_JSON and SHEET_ID.'); process.exit(1); }
  const { GoogleStore } = require('./google-store');
  const app = makeApp(new GoogleStore({ email, key, sheetId: env.SHEET_ID }), Object.assign({}, env, { GOOGLE_PRIVATE_KEY: key }));
  start(app, env).listen(env.PORT || 3000, () => {
    console.log('API running on port ' + (env.PORT || 3000));
    app.warm().then(() => console.log('Sheet pre-loaded'), e => console.warn('pre-load failed', e && e.message));
    // Render free sleeps after 15 min without visitors (cold start = ~1 min). Calling our own public address keeps it awake.
    const self = env.RENDER_EXTERNAL_URL || env.PUBLIC_URL;
    if (self && env.KEEP_AWAKE !== '0') setInterval(() => { fetch(String(self).replace(/\/+$/, '') + '/?ka=1').catch(() => {}); }, 10 * 60 * 1000);
  });
}
