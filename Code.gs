/**
 * ATTENDANCE & EXPENSE TRACKER — Backend (Google Apps Script)  —  MULTI-USER version
 * ------------------------------------------------------------
 * Paste this whole file into: Google Sheet > Extensions > Apps Script > Code.gs
 * Then: Deploy > Manage deployments > (pencil) > Version: New version > Deploy
 *       Execute as: Me   |   Who has access: Anyone
 *
 * Sheets used (matched by name, created automatically if missing):
 *   Settings            -> profile, salary, username, hashed password, status codes
 *   Attendance Register -> Month rows x day columns (P / A / W)
 *   Expenses            -> Date | Category | Amount | Note | ID
 *   Categories          -> Category Name | Type (Expense / Income)
 *   Work                -> Date | Name | Product Name | Product Number | Sticker | Description | ID
 *   Password Manager    -> Website URL | User ID | Password | ID | Owner   (each user sees only their own rows)
 *   Employees           -> ID | Name | Designation | Monthly Salary | Salary Basis | Attendance Sheet
 *   Att-xxxx            -> one attendance register per extra employee (same layout as Attendance Register)
 *   Users               -> ID | Username | Password | Role | Name | E-mail | Active | Permissions | Location required | Created | Last login
 *   Login Log           -> every login attempt: time, user, result, latitude / longitude, device, browser, OS, IP
 *   Groups              -> ID | Group name | Member user IDs (comma separated) | Created   (members of one group share ONE set of data)
 *   Chat                -> ID | Time (ms) | From (user ID) | To (user ID) | Message | Sent at   (one-to-one messages between users)
 *   Timetable           -> Type (Category / Day) | Key | Value | Owner   (the dropdown categories + the half-hour time-table of each date)
 *
 * LOGINS: the Username / Password in the Settings sheet is the MAIN ADMIN (id ADMIN). Extra users are added from the website:
 *   Settings > Users & access. Expenses / Work / Categories / Employees / Attendance each carry an Owner column, so every user sees only their own data.
 *
 * PASSWORD RESET BY E-MAIL OTP needs mail permission: in the Apps Script editor choose the function
 * 'authorizeMail' > Run > Allow. Then Deploy > Manage deployments > New version > Deploy.
 */

// ---------- CONFIG ----------
// Optional: if you set a value here, the very first "Create login" screen will ask for it.
// This stops a stranger from creating the login before you do. Leave '' to skip.
const SETUP_CODE = '';

const SHEET_KEYS = {
  ATT: ['attendance register', 'register'],
  SET: ['settings'],
  EXP: ['expenses', 'expense', 'transactions'],
  CAT: ['categories', 'category'],
  WORK: ['work'],
  EMP: ['employees'],
  USERS: ['users'],
  LOG: ['login log'],
  PW: ['password manager'],
  LINK: ['links', 'link manager'],
  DEV: ['device notes'],
  GROUPS: ['groups'],
  TT: ['timetable', 'time table'],
  CHAT: ['chat'],
  CGRP: ['group conversations'],
  TRASH: ['trash bin'],
  ARCH: ['daily archive'],
  HIST: ['change history'],
  ACT: ['activity log', 'activity'],
  LPH: ['login security photos', 'security photos', 'login photos'],
  LIC: ['lic', 'lic policies', 'policies'],
  VCS: ['vcs complaints', 'vcs complaint'],
  RACK: ['rack mapping'],
  RACKCFG: ['rack config'],
  LGA: ['ledger accounts'],
  LGE: ['ledger entries']
};
const SHEET_NAMES = { ATT: 'Attendance Register', SET: 'Settings', EXP: 'Expenses', CAT: 'Categories', WORK: 'Work', EMP: 'Employees', USERS: 'Users', LOG: 'Login Log', PW: 'Password Manager', LINK: 'Links', DEV: 'Device Notes', GROUPS: 'Groups', TT: 'Timetable', CHAT: 'Chat', CGRP: 'Group Conversations', TRASH: 'Trash Bin', ARCH: 'Daily Archive', ACT: 'Activity Log', HIST: 'Change History', LPH: 'Login Security Photos', LIC: 'LIC Policies', VCS: 'VCS Complaints', RACK: 'Rack Mapping', RACKCFG: 'Rack Config', LGA: 'Ledger Accounts', LGE: 'Ledger Entries' };
const DEFAULT_CATS = [['Food & Dining', 'Expense'], ['Transport', 'Expense'], ['Bills & Utilities', 'Expense'], ['Shopping', 'Expense'], ['Health', 'Expense'], ['Other', 'Expense'], ['Salary', 'Income']];
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const TOKEN_TTL = 6 * 60 * 60;   // 6 hours (max allowed by CacheService)
const MAX_FAILS = 5;             // wrong logins before temporary lock
const LOCK_SECS = 300;           // lock duration (5 minutes)
const OTP_TTL = 600;             // password-reset OTP valid for 10 minutes
const OTP_MAX_TRIES = 5;         // wrong OTP guesses allowed
const OTP_COOLDOWN = 60;         // seconds between OTP e-mails

const SETTING_FIELDS = [
  { key: 'name',        label: 'Employee Name',                              re: /^employee name/i },
  { key: 'designation', label: 'Designation',                                re: /^designation/i },
  { key: 'salary',      label: 'Monthly Salary',                             re: /^monthly salary/i },
  { key: 'year',        label: 'Year',                                       re: /^year$/i },
  { key: 'currency',    label: 'Currency Symbol',                            re: /^currency/i },
  { key: 'basis',       label: 'Salary Days Basis (0 = actual days in month)', re: /^salary days basis/i },
  { key: 'appName',     label: 'App Name',                                   re: /^app name/i },
  { key: 'email',       label: 'Recovery Email',                             re: /^(recovery )?e-?mail/i },
  { key: 'username',    label: 'Username',                                   re: /^username/i },
  { key: 'password',    label: 'Password',            re: /^password/i }
];
const DEFAULT_STATUSES = [
  { code: 'P', label: 'Present',       factor: 1, color: '#c6efce' },
  { code: 'A', label: 'Absent',        factor: 0, color: '#ffc7ce' },
  { code: 'W', label: 'Week Off (Paid)', factor: 1, color: '#ffeb9c' }
];

// ---------- SHEET MENU ----------
function onOpen() {
  SpreadsheetApp.getUi().createMenu('Attendance App')
    .addItem('Check / create sheets', 'setupSheets')
    .addItem('Reset login (forgot password)', 'resetLogin')
    .addItem('Authorize e-mail (run once)', 'authorizeMail')
    .addToUi();
}
function setupSheets() {
  ['SET', 'ATT', 'EMP', 'EXP', 'CAT', 'WORK', 'PW', 'LINK', 'DEV', 'RACK', 'USERS', 'GROUPS', 'TT', 'CHAT', 'CGRP', 'TRASH', 'LOG', 'ACT'].forEach(function (k) { getSheet_(k); });
  SpreadsheetApp.getUi().alert('All sheets are ready.');
}
// Run this ONCE from the editor so Google asks permission to send the OTP e-mails.
function authorizeMail() {
  var q = MailApp.getRemainingDailyQuota();
  try { SpreadsheetApp.getUi().alert('E-mail is authorized. Remaining mails today: ' + q); } catch (e) {}
}
function resetLogin() {
  var ui = SpreadsheetApp.getUi();
  var r = ui.alert('Reset login?', 'This clears the MAIN ADMIN username and password. The website will ask you to create a new login.', ui.ButtonSet.YES_NO);
  if (r !== ui.Button.YES) return;
  writeSetting_('username', '');
  writeSetting_('password', '');
  bumpVersion_('ADMIN');
  ui.alert('Done. Open the website to create a new login.');
}

// ---------- HTTP ENTRY POINTS ----------
// Opening the web-app link shows the website (the HTML file named "Index").
// Add ?api=1 to the link to get the plain API status instead.
function doGet(e) {
  if (e && e.parameter && e.parameter.api) {
    return json_({ ok: true, app: 'Attendance & Expense Tracker API', time: new Date().toISOString() });
  }
  return HtmlService.createHtmlOutputFromFile('index.html')
    .setTitle('Attendance & Expense Tracker')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1')
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
}

// Called by the website through google.script.run (no CORS problems).
function apiCall(jsonStr) {
  var res;
  try {
    res = route_(JSON.parse(jsonStr));
  } catch (err) {
    res = { ok: false, error: err.message || String(err), code: err.code || 'ERR' };
  }
  return JSON.stringify(res);
}

function doPost(e) {
  var res;
  try {
    var req = JSON.parse(e.postData.contents);
    res = route_(req);
  } catch (err) {
    res = { ok: false, error: err.message || String(err), code: err.code || 'ERR' };
  }
  return json_(res);
}

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}
function fail_(msg, code) {
  var e = new Error(msg);
  e.code = code || 'ERR';
  throw e;
}

var WRITE_ACTIONS = { licRestore: 1,
  historyRestore: 1, saveLoginCfg: 1, saveDnsGate: 1, evSaveTasks: 1, evMark: 1, recSave: 1, catSave: 1, catPicSave: 1, stkSave: 1,
  setup: 1, setAttendance: 1, geoMark: 1, geoPlaceSave: 1, geoPlaceDel: 1, saveSettings: 1, saveStatuses: 1, changeCredentials: 1,
  addExpense: 1, updateExpense: 1, deleteExpense: 1,
  saveLgAccount: 1, deleteLgAccount: 1, addLgEntry: 1, updateLgEntry: 1, deleteLgEntry: 1,
  addCategory: 1, updateCategory: 1, deleteCategory: 1,
  addWork: 1, updateWork: 1, deleteWork: 1,
  addPw: 1, updatePw: 1, deletePw: 1,
  addLink: 1, updateLink: 1, deleteLink: 1,
  addDevice: 1, updateDevice: 1, deleteDevice: 1, addDevNote: 1, updateDevNote: 1, deleteDevNote: 1,
  addVcs: 1, updateVcs: 1,
  addRack: 1, updateRack: 1, deleteRack: 1, saveRackRows: 1, saveRackCats: 1, saveRackFields: 1, saveRackData: 1, saveRackPresets: 1,
  addEmployee: 1, updateEmployee: 1, deleteEmployee: 1, addStatus: 1, deleteStatus: 1,
  saveUser: 1, deleteUser: 1, kickUser: 1, setAvatar: 1, saveGroup: 1, deleteGroup: 1, setMyPhoto: 1, setPhotoPrivacy: 1, setMyLocation: 1, setMyBirthday: 1, driveDisconnect: 1,
  setTimetable: 1, addTtCat: 1, updateTtCat: 1, deleteTtCat: 1, chatSend: 1, chatSnapOpen: 1, locUpdate: 1, chatKeyUse: 1, payRequest: 1, paySave: 1, payDecide: 1, setLicPaid: 1, archiveList: 1, chatGroupSave: 1, chatGroupLeave: 1, chatGroupDelete: 1, chatDelete: 1, chatEdit: 1, chatReact: 1, setActivityAccess: 1, kwSave: 1, calDisconnect: 1, requestDelete: 1, decideDelete: 1
};

// What each action needs. 'att' / 'exp' / 'work' need EDIT access to that section; 'emp' / 'creds' need that right.
var NEED = {
  setAttendance: 'att', geoMark: 'att', geoPlaceSave: 'att', geoPlaceDel: 'att',
  addExpense: 'exp', updateExpense: 'exp', deleteExpense: 'exp', saveLgAccount: 'exp', deleteLgAccount: 'exp', addLgEntry: 'exp', updateLgEntry: 'exp', deleteLgEntry: 'exp', addCategory: 'exp', updateCategory: 'exp', deleteCategory: 'exp',

  addWork: 'work', updateWork: 'work', deleteWork: 'work',
  addPw: 'pw', updatePw: 'pw', deletePw: 'pw',
  addLink: 'link', updateLink: 'link', deleteLink: 'link',
  licBackup: 'lic', licRestore: 'lic', addLic: 'lic', updateLic: 'lic', deleteLic: 'lic', saveLicFields: 'lic', saveLicGroup: 'lic', deleteLicGroup: 'lic', setLicGroup: 'lic', setLicPaid: 'lic',
  addVcs: 'vcs', updateVcs: 'vcs',
  addRack: 'rack', updateRack: 'rack', deleteRack: 'rack', saveRackRows: 'rack', saveRackCats: 'rack', saveRackFields: 'rack', saveRackData: 'rack', saveRackPresets: 'rack',
  addEmployee: 'emp', updateEmployee: 'emp', deleteEmployee: 'emp',
  changeCredentials: 'creds',
  setTimetable: 'tt', addTtCat: 'tt', updateTtCat: 'tt', deleteTtCat: 'tt'
};
// Only admins may do these
var ADMIN_ONLY = { birthdayList: 1, saveLoginCfg: 1, saveDnsGate: 1, setMySession: 1, saveSettings: 1, saveStatuses: 1, addStatus: 1, deleteStatus: 1, loginLog: 1, loginPhotos: 1, listGroups: 1, saveGroup: 1, deleteGroup: 1, ttCalStatus: 1, driveStatus: 1, driveAuthUrl: 1, driveDisconnect: 1 };
// Admins, and any user the admin ticked "Can add new users" for. Such a user only ever manages the users HE added.
var USER_MGR = { listUsers: 1, saveUser: 1, deleteUser: 1, kickUser: 1, setAvatar: 1 };

// Who is making the current request (filled by buildCtx_ on every call; Apps Script runs each call fresh)
//   uid   = the logged-in account         owner = whose DATA is being read / written
//   (owner differs from uid only when an admin uses "View as user")
var CTX = { uid: 'ADMIN', owner: 'ADMIN', role: 'admin', primary: true, perms: null, name: '', username: '', viewing: false, viewName: '', payDue: '', group: null };

function fullPerms_() { return { att: 'edit', exp: 'edit', work: 'edit', pw: 'edit', link: 'edit', lic: 'edit', vcs: 'edit', rack: 'edit', tt: 'edit', emp: true, creds: true, addUser: true, theme: true }; }
function normPerms_(p, role) {
  if (role === 'admin') return fullPerms_();
  p = p || {};
  function lvl(v) { v = String(v || '').toLowerCase(); return (v === 'none' || v === 'view' || v === 'edit') ? v : 'edit'; }
  function bool(v, d) { return (v === undefined || v === null || v === '') ? d : (v === true || v === 'true' || v === 'yes' || v === 1 || v === '1'); }
  return { att: lvl(p.att), exp: lvl(p.exp), work: lvl(p.work), pw: lvl(p.pw), link: lvl(p.link), lic: lvl(p.lic), vcs: lvl(p.vcs), rack: lvl(p.rack), tt: lvl(p.tt), emp: bool(p.emp, false), creds: bool(p.creds, true), addUser: bool(p.addUser, false), theme: bool(p.theme, false) };
}
function need_(sec) {
  var p = CTX.perms || {};
  if (sec === 'emp' || sec === 'creds') { if (!p[sec]) fail_('You do not have permission to do this.', 'PERM'); return; }
  if (p[sec] !== 'edit') fail_('You have view-only access to this section.', 'PERM');
}
function needAdmin_() { if (CTX.role !== 'admin') fail_('Only an admin can do this.', 'PERM'); }
function needUserMgr_() { if (CTX.role !== 'admin' && !(CTX.perms && CTX.perms.addUser)) fail_('You do not have permission to add users. Ask the admin.', 'PERM'); }
function ownerOf_(v) { var s = String(v === undefined || v === null ? '' : v).trim(); return s || 'ADMIN'; }   // old rows with no owner belong to the main admin

function buildCtx_(uid, asUser) {
  LEADS_ = null;
  var acc = getAccount_(uid);
  if (!acc || !acc.active) fail_('Session expired. Please log in again.', 'AUTH');
  // temporary-account expiry and "payment due" no longer sign anybody out: expiredGate_ blocks only the actions (login + messaging an admin keep working)
  // Members of a group all read / write the group's rows (owner = group id), so they always see the same data.
  var g = groupOf_(acc.id);
  CTX = { uid: acc.id, owner: g ? g.id : acc.id, role: acc.role, primary: acc.id === 'ADMIN', perms: acc.perms,
          name: acc.name, username: acc.username, viewing: false, viewName: '', payDue: acc.payDue || '', group: g };
  asUser = String(asUser || '').trim();
  if (asUser && asUser !== acc.id) {
    if (acc.role !== 'admin') fail_('Not allowed.', 'PERM');
    var t = getAccount_(asUser);
    if (!t) fail_('That user was not found.');
    if (acc.id !== 'ADMIN' && t.createdBy !== acc.id) fail_('Not allowed.', 'PERM');      // a sub-admin can only open the users he created
    var tg = groupOf_(t.id);
    CTX.owner = tg ? tg.id : t.id; CTX.group = tg; CTX.perms = fullPerms_(); CTX.viewing = true;
    CTX.viewName = (t.name || t.username || 'User') + (tg ? ' (group “' + tg.name + '”)' : '');
  }
}

function isAdminCtx_() { return CTX.role === 'admin'; }
function route_(req) {
  var a = req.action;

  // ---- public ----
  if (a === 'status') {
    var s = readSettings_().values;
    var LP = PropertiesService.getScriptProperties();
    return { ok: true, needsSetup: !(has_(s.username) && has_(s.password)), needsSetupCode: !!SETUP_CODE,
             loginCfg: LP.getProperty('LOGIN_CFG') || '', loginImgv: LP.getProperty('LOGIN_IMGV') || '' };
  }
  if (a === 'loginImgs') {            // the login-page pictures (public: the sign-in screen needs them before anyone is signed in)
    var LI = PropertiesService.getScriptProperties();
    return { ok: true, hero: LI.getProperty('LOGIN_IMG_HERO') || '', logo: LI.getProperty('LOGIN_IMG_LOGO') || '' };
  }
  if (a === 'login') return login_(req);
  if (a === 'requestAccess') return requestAccess_(req);
  if (a === 'requestReset') return requestReset_(req);
  if (a === 'resetPassword') return resetPassword_(req);
  if (a === 'dualSend') return dualSend_(req);
  if (a === 'dualVerify') return dualVerify_(req);
  // Called by the login screen right after a WRONG username/password, once the person has seen the
  // on-screen "taking a verification photo" notice and the browser's own camera permission prompt.
  // Public (no token) because, by definition, this happens before anyone is signed in.
  if (a === 'reportLoginPhoto') return savePhotoReport_(req);

  // ---- everything else needs a valid token (except the very first setup) ----
  if (a !== 'setup') {
    var uid = checkToken_(req.token);
    if (!uid) fail_('Session expired. Please log in again.', 'AUTH');
    if (payGatePending_(uid)) fail_('Pehle ₹' + PAYG_PRICE_ + ' payment verify karo.', 'PAYGATE');
    buildCtx_(uid, req.asUser);
    if (a === 'dualGet' || a === 'dualSave') return dualSettings_(req, uid);   // always the signed-in person's own
    touchSeen_(CTX.uid);                       // every request counts as "online" (chat presence)
    if (!CTX.viewing) expiredGate_(CTX.uid, a, req);   // 24 h trial over -> only login / reading / messaging an admin still work
    if (NEED[a]) need_(NEED[a]);
    uaGate_(a, req);
    if (ADMIN_ONLY[a]) needAdmin_();
    if (USER_MGR[a]) needUserMgr_();
    // Only an admin deletes ledger / expense entries directly. Everybody else asks (requestDelete) and the main admin approves in the VCS Management chat.
    if ((a === 'deleteLic' || a === 'deleteLicGroup') && CTX.role !== 'admin') fail_('Deleting needs the admin\'s approval. Use "Request delete" - the admin gets a message from VCS Management and can approve it.', 'PERM');
    if ((a === 'deleteExpense' || a === 'deleteLgEntry') && CTX.role !== 'admin') fail_('Deleting needs the admin\'s approval. Use "Request delete" - the admin gets a message and can approve it.', 'PERM');
  }

  var lock = null;
  if (WRITE_ACTIONS[a]) {
    lock = LockService.getScriptLock();
    lock.waitLock(20000);
  }
  try {
    var out;
    var jr = (ACTIVITY_LABEL_[a] && typeof JR_begin_ === 'function') ? JR_begin_() : false;   // start noting which rows this action changes
    switch (a) {
      case 'setup':             return setup_(req);
      case 'uaGet': case 'uaSave': case 'waTxtGet': case 'waTxtSave': return uaRoute_(a, req);
      case 'logout':            CacheService.getScriptCache().remove('tok_' + req.token); markOffline_(CTX.uid); return { ok: true };
      case 'getAll':            return { ok: true, data: getAll_() };
      case 'setAttendance':     out = setAttendance_(req); break;
      case 'geoMark':           out = geoMark_(req); break;
      case 'geoPlaces':         return { ok: true, places: geoAll_() };
      case 'geoPlaceSave':      out = geoPlaceSave_(req); break;
      case 'geoPlaceDel':       out = geoPlaceDel_(req); break;
      case 'saveSettings':      out = saveSettings_(req); break;
      case 'saveLoginCfg':      out = saveLoginCfg_(req); break;
      case 'saveDnsGate':       out = saveDnsGate_(req); break;
      case 'saveTheme':         out = saveTheme_(req); break;
      case 'saveMyMenu':        out = saveMyMenu_(req); break;
      case 'getMyMenu':         out = { ok: true, menu: String(PropertiesService.getScriptProperties().getProperty('MYMENU_' + CTX.uid) || '') }; break;
      case 'evGet':             out = evGet_(req); break;
      case 'evSaveTasks':       out = evSaveTasks_(req); break;
      case 'evMark':            out = evMark_(req); break;
      case 'recGet':            out = recGet_(req); break;
      case 'recSave':           out = recSave_(req); break;
      case 'catGet':            out = catGet_(req); break;
      case 'catSave':           out = catSave_(req); break;
      case 'stkGet':            out = stkGet_(req); break;
      case 'stkSave':           out = stkSave_(req); break;
      case 'catPicSave':        out = catPicSave_(req); break;
      case 'catPicThumbs':      out = catPicThumbs_(req); break;
      case 'catPicGet':         out = catPicGet_(req); break;
      case 'getTheme':          out = { ok: true, theme: String(PropertiesService.getScriptProperties().getProperty('GLOBAL_THEME') || '') }; break;
      case 'saveStatuses':      out = saveStatuses_(req); break;
      case 'addStatus':         out = addStatus_(req); break;
      case 'deleteStatus':      out = deleteStatus_(req); break;
      case 'addEmployee':       out = addEmployee_(req); break;
      case 'updateEmployee':    out = updateEmployee_(req); break;
      case 'deleteEmployee':    out = deleteEmployee_(req); break;
      case 'changeCredentials': out = changeCredentials_(req); break;
      case 'addExpense':        out = addExpense_(req); break;
      case 'updateExpense':     out = updateExpense_(req); break;
      case 'deleteExpense':     out = deleteExpense_(req); break;
      case 'saveLgAccount':     out = saveLgAccount_(req); break;
      case 'deleteLgAccount':   out = deleteLgAccount_(req); break;
      case 'addLgEntry':        out = addLgEntry_(req); break;
      case 'updateLgEntry':     out = updateLgEntry_(req); break;
      case 'deleteLgEntry':     out = deleteLgEntry_(req); break;
      case 'addCategory':       out = addCategory_(req); break;
      case 'updateCategory':    out = updateCategory_(req); break;
      case 'deleteCategory':    out = deleteCategory_(req); break;
      case 'picGet':            return picGet_(req);
      case 'payInfo':           return payInfo_();
      case 'payList':           return payList_();
      case 'payRequest':        out = payRequest_(req); break;
      case 'paySave':           out = paySave_(req); break;
      case 'payDecide':         out = payDecide_(req); break;
      case 'requestDelete':     out = requestDelete_(req); break;
      case 'decideDelete':      out = decideDelete_(req); break;
      case 'addWork':           out = addWork_(req); break;
      case 'updateWork':        out = updateWork_(req); break;
      case 'deleteWork':        out = deleteWork_(req); break;
      case 'addPw':             out = addPw_(req); break;
      case 'updatePw':          out = updatePw_(req); break;
      case 'deletePw':          out = deletePw_(req); break;
      case 'addLink':           out = addLink_(req); break;
      case 'updateLink':        out = updateLink_(req); break;
      case 'deleteLink':        out = deleteLink_(req); break;
      case 'addDevice':         out = addDevice_(req); break;
      case 'updateDevice':      out = updateDevice_(req); break;
      case 'deleteDevice':      out = deleteDevice_(req); break;
      case 'addDevNote':        out = addDevNote_(req); break;
      case 'updateDevNote':     out = updateDevNote_(req); break;
      case 'deleteDevNote':     out = deleteDevNote_(req); break;
      case 'saveLicFields':     out = saveLicFields_(req); break;
      case 'saveLicGroup':      out = saveLicGroup_(req); break;
      case 'deleteLicGroup':    out = deleteLicGroup_(req); break;
      case 'setLicGroup':       out = setLicGroup_(req); break;
      case 'setLicPaid':        out = setLicPaid_(req); break;
      case 'licBackup':         return licBackup_(req);
      case 'licRestore':        out = licRestore_(req); break;
      case 'addLic':            out = addLic_(req); break;
      case 'updateLic':         out = updateLic_(req); break;
      case 'deleteLic':         out = deleteLic_(req); break;
      case 'addVcs':            out = addVcs_(req); break;
      case 'updateVcs':         out = updateVcs_(req); break;
      case 'addRack':           out = addRack_(req); break;
      case 'updateRack':        out = updateRack_(req); break;
      case 'deleteRack':        out = deleteRack_(req); break;
      case 'saveRackRows':      out = saveRackRows_(req); break;
      case 'saveRackCats':      out = saveRackCats_(req); break;
      case 'saveRackFields':    out = saveRackFields_(req); break;
      case 'saveRackData':      out = saveRackData_(req); break;
      case 'saveRackPresets':   out = saveRackPresets_(req); break;
      case 'setTimetable':      out = setTimetable_(req); break;
      case 'calAuthUrl':        return calAuthUrl_();
      case 'calStatus':         return calStatus_();
      case 'calDisconnect':     out = calDisconnect_(); break;
      case 'calSyncAll':        return calSyncAll_();
      case 'ttCalStatus':       return ttCalStatus_();
      case 'addTtCat':          out = addTtCat_(req); break;
      case 'updateTtCat':       out = updateTtCat_(req); break;
      case 'deleteTtCat':       out = deleteTtCat_(req); break;
      case 'listUsers':         return listUsers_();
      case 'saveUser':          out = saveUser_(req); break;
      case 'setMySession':      out = setMySession_(req); break;
      case 'setAvatar':         out = setAvatar_(req); break;
      case 'deleteUser':        out = deleteUser_(req); break;
      case 'kickUser':          out = kickUser_(req); break;
      case 'listGroups':        return listGroups_();
      case 'saveGroup':         out = saveGroup_(req); break;
      case 'deleteGroup':       out = deleteGroup_(req); break;
      case 'setActivityAccess': out = setActivityAccess_(req); break;
      case 'kwGet':             return kwGet_();
      case 'kwSave':            out = kwSave_(req); break;
      case 'chatDelete':        out = chatDelete_(req); break;
      case 'chatEdit':          out = chatEdit_(req); break;
      case 'chatReact':         out = chatReact_(req); break;
      case 'chatUsers':         return chatUsers_();
      case 'chatKeyGet':        return chatKeyGet_(req);
      case 'chatKeyUse':        out = chatKeyUse_(req); break;
      case 'chatPhotos':        return chatPhotos_(req);
      case 'chatPhotoFull':     return chatPhotoFull_(req);
      case 'setMyPhoto':        out = setMyPhoto_(req); break;
      case 'getMyLocation':     return getMyLocation_();
      case 'setMyLocation':     out = setMyLocation_(req); break;
      case 'setMyBirthday':     out = setMyBirthday_(req); break;
      case 'birthdayList':      return birthdayList_();
      case 'getPhotoPrivacy':   return getPhotoPrivacy_();
      case 'setPhotoPrivacy':   out = setPhotoPrivacy_(req); break;
      case 'driveStatus':       return driveStatus_();
      case 'driveAuthUrl':      return driveAuthUrl_();
      case 'driveDisconnect':   out = driveDisconnect_(); break;
      case 'chatMediaCheck':    return chatMediaCheck_(req);
      case 'chatMediaTicket':   return chatMediaTicket_(req);
      case 'locUpdate':         return locUpdate_(req);
      case 'chatSnapOpen':      return chatSnapOpen_(req);
      case 'chatPing':          return chatPing_();
      case 'chatFetch':         return chatFetch_(req);
      case 'chatLive':          return chatLive_(req);
      case 'historyList':       return historyList_();
      case 'historyRestore':    out = historyRestore_(req); break;
      case 'trashList':         return trashList_();
      case 'archiveList':       return archiveList_();
      case 'archiveDay':        return archiveDay_(req);
      case 'chatLiveAll':       return chatLiveAll_();
      case 'trashMediaTicket':  return trashMediaTicket_(req);
      case 'chatTranslate':     return chatTranslate_(req);
      case 'chatSend':          return chatSend_(req);
      case 'chatGroupSave':     return chatGroupSave_(req);
      case 'chatGroupLeave':    return chatGroupLeave_(req);
      case 'chatGroupDelete':   return chatGroupDelete_(req);
      case 'loginLog':          return { ok: true, logs: teamRows_(readLog_(Math.min(Number(req.limit) || 200, 500), String(req.uid || ''))) };
      case 'loginPhotos':       return { ok: true, photos: readLoginPhotos_(Math.min(Number(req.limit) || 60, 200), String(req.username || '').trim().toLowerCase()) };
      case 'activityLog':       if (!isAdminCtx_()) fail_('The activity log is only for admins.', 'PERM'); return { ok: true, logs: teamRows_(readActivity_(Math.min(Number(req.limit) || 200, 500), isAdminCtx_() ? String(req.uid || '') : CTX.uid)) };
      default: fail_('Unknown action: ' + a);
    }
    if (jr) { var jch = JR_end_(); if (out && out.ok !== false) recordHistory_(a, req, jch); }
    if (out && out.ok !== false) logActivity_(a, CTX, req);     // only log actions that actually succeeded
    return out;
  } finally {
    if (typeof JR_abort_ === 'function') JR_abort_();
    if (lock) lock.releaseLock();
  }
}

// ---------- AUTH ----------
function getSalt_() {
  var p = PropertiesService.getScriptProperties();
  var s = p.getProperty('SALT');
  if (!s) { s = Utilities.getUuid() + Utilities.getUuid(); p.setProperty('SALT', s); }
  return s;
}
// Session version is kept PER USER, so changing one person's password / disabling them logs out only that person.
function verKey_(uid) { return (!uid || uid === 'ADMIN') ? 'SESSION_VER' : 'SV_' + uid; }
function getVersion_(uid) { return PropertiesService.getScriptProperties().getProperty(verKey_(uid)) || '1'; }
function bumpVersion_(uid) {
  var v = String(Number(getVersion_(uid)) + 1);
  PropertiesService.getScriptProperties().setProperty(verKey_(uid), v);
  return v;
}
function newToken_(uid) {
  var t = Utilities.getUuid().replace(/-/g, '') + Utilities.getUuid().replace(/-/g, '');
  CacheService.getScriptCache().put('tok_' + t, getVersion_(uid) + '|' + uid, TOKEN_TTL);
  return t;
}
// returns the user id the token belongs to, or '' if the token is not valid
function checkToken_(t) {
  if (!t) return '';
  var v = CacheService.getScriptCache().get('tok_' + t);
  if (!v) return '';
  var p = String(v).split('|');
  var uid = p.length > 1 ? p[1] : 'ADMIN';            // tokens from the old single-user version belong to the admin
  return p[0] === getVersion_(uid) ? uid : '';
}

// Passwords are stored as PLAIN TEXT in the sheet (Settings sheet for the main admin, Users sheet for everyone else),
// so you can read / change them straight from the sheet.
function has_(v) { return v !== '' && v !== null && v !== undefined && String(v).trim() !== ''; }
function passMatch_(stored, given) {
  given = String(given === undefined || given === null ? '' : given);
  if (typeof stored === 'number') {
    // Sheet turned the password into a number (e.g. 00000000 -> 0): accept digits that equal that number
    return /^\d+$/.test(given) && Number(given) === stored;
  }
  return String(stored).trim() === given;
}
// "Payment due until" -> milliseconds (script time zone). Accepts what the website writes ("2026-11-17T10:30"),
// what a sheet Date becomes ("2026-11-17 10:30:00") and a typed "17/11/2026 10:30". Returns NaN if unreadable.
function parseDue_(v) {
  var s = String(v === undefined || v === null ? '' : v).trim();
  if (!s) return NaN;
  var m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})(?:[T\s]+(\d{1,2}):(\d{2})(?::(\d{2}))?)?/);
  if (m) return new Date(+m[1], +m[2] - 1, +m[3], +(m[4] || 0), +(m[5] || 0), +(m[6] || 0)).getTime();
  m = s.match(/^(\d{1,2})[\/.\-](\d{1,2})[\/.\-](\d{4})(?:[T\s]+(\d{1,2}):(\d{2})(?::(\d{2}))?)?/);
  if (m) return new Date(+m[3], +m[2] - 1, +m[1], +(m[4] || 0), +(m[5] || 0), +(m[6] || 0)).getTime();
  return new Date(s).getTime();
}
function payPast_(v) {                // the "payment due until" date has passed
  var t = parseDue_(v);
  return !isNaN(t) && t < Date.now();
}
// Kept only because older copies of server.js call it at sign-in: a passed payment date must NEVER stop anybody from signing in.
// It only blocks actions, through expiredGate_.
function payExpired_(v) { return false; }
function nowStr_() { return Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd HH:mm:ss'); }
function tsStr_(v) {
  if (v instanceof Date) return Utilities.formatDate(v, Session.getScriptTimeZone(), 'yyyy-MM-dd HH:mm:ss');
  return String(v === undefined || v === null ? '' : v);
}

// ---------- ACCOUNTS ----------
// Main admin  = the Username / Password in the Settings sheet (id 'ADMIN')  -> your existing login keeps working.
// Everyone else = rows of the Users sheet.
function uaAll_() { try { return JSON.parse(PropertiesService.getScriptProperties().getProperty('UACC') || '{}') || {}; } catch (e) { return {}; } }
function uaApply_(u) {   // per-user Dikhe / Add / Edit / Delete ticks
  if (u.role === 'admin') return u;
  var x = uaAll_()[u.id] || {}; u.ua = x;
  Object.keys(x).forEach(function (s) { var f = x[s]; if (f.v === false) u.perms[s] = 'none'; else if (u.perms[s] === 'edit' && f.a === false && f.e === false && f.d === false) u.perms[s] = 'view'; });
  return u;
}
function uaGate_(a, req) {
  if (CTX.role === 'admin' || CTX.viewing) return;
  var sec = a === 'requestDelete' ? (String(req.kind).indexOf('lic') === 0 ? 'lic' : 'exp') : NEED[a]; if (!sec) return;
  var op = /^(delete|requestDelete)|Del$/.test(a) ? 'd' : /^add/.test(a) ? 'a' : 'e';
  if (((uaAll_()[CTX.uid] || {})[sec] || {})[op] === false) fail_('Admin ne is kaam ki permission band ki hai.', 'PERM');
}
function uaRoute_(a, req) {
  if (CTX.uid !== 'ADMIN') fail_('Only the main admin can do this.', 'PERM');
  var P = PropertiesService.getScriptProperties();
  if (a === 'uaGet') return { ok: true, access: uaAll_(), users: readUsers_().filter(function (u) { return u.role !== 'admin'; }).map(function (u) { return { id: u.id, name: u.name || u.username }; }) };
  if (a === 'uaSave') { var all = uaAll_(); all[String(req.id)] = JSON.parse(req.data); P.setProperty('UACC', JSON.stringify(all)); return { ok: true }; }
  if (a === 'waTxtSave') { var j = String(req.data || '[]'); if (j.length > 8000) fail_('Bahut zyada reply rules.'); JSON.parse(j); P.setProperty('WA_TXT', j); return { ok: true }; }
  return { ok: true, rules: JSON.parse(P.getProperty('WA_TXT') || '[]'), recent: globalThis.WA_RECENT || [] };
}
function getAccount_(id, s) {
  if (id === SYS_ID) return sysAccount_();
  if (id === 'ADMIN') {
    var v = s || {};
    return { id: 'ADMIN', username: String(v.username || ''), password: v.password, name: String(v.name || v.username || ''),
             email: String(v.email || ''), role: 'admin', active: true, perms: fullPerms_(), needLoc: false, payDue: '', row: 0, created: '', lastLogin: '', createdBy: '', see: [],
             avatar: String(PropertiesService.getScriptProperties().getProperty('AVATAR_ADMIN') || '') };
  }
  var u = readUsers_().filter(function (x) { return x.id === id; })[0];
  return u ? uaApply_(u) : null;
}
function readUsers_() {
  var sh = getSheet_('USERS'), last = sh.getLastRow(), out = [];
  if (last < 2) return out;
  if (sh.getMaxColumns() < 20) sh.insertColumnsAfter(sh.getMaxColumns(), 20 - sh.getMaxColumns());
  sh.getRange(2, 1, last - 1, 15).getValues().forEach(function (r, i) {
    var id = String(r[0]).trim(), un = String(r[1]).trim();
    if (!id || !un) return;
    var role = /^admin/i.test(String(r[3])) ? 'admin' : 'user';
    var pj = {};
    try { pj = JSON.parse(String(r[7] || '{}')); } catch (e) {}
    out.push({ id: id, username: un, password: r[2], role: role, name: String(r[4] || ''), email: String(r[5] || '').trim(),
      active: !/^(no|false|0)$/i.test(String(r[6]).trim()), perms: normPerms_(pj, role),
      needLoc: /^(yes|true|1)$/i.test(String(r[8]).trim()), created: tsStr_(r[9]), lastLogin: tsStr_(r[10]),
      payDue: tsStr_(r[11]), avatar: String(r[12] || '').trim(), createdBy: String(r[13] || '').trim(),
      see: String(r[14] || '').split(',').map(function (x) { return x.trim(); }).filter(Boolean), row: i + 2 });
  });
  return out;
}

// ---------- SELF-SERVICE TEMPORARY ACCESS ("Ask your admin" on the sign-in screen) ----------
// Anybody can fill the form: they choose a username + password and which sections they need. The account is created at once,
// but only lives for 24 hours (TMPX_<id> = expiry time). The main admin gets a chat message from "VCS Management" with the
// id, password and access. A temporary user can never be an admin, can never add users and can never manage employees.
var SYS_ID = 'VCSMGMT', SYS_NAME = 'VCS Management', TEMP_HOURS = 24;
function sysAccount_() {
  return { id: SYS_ID, username: 'vcs_management', password: '', name: SYS_NAME, email: '', role: 'user', active: true, perms: chatOnlyPerms_(),
           needLoc: false, payDue: '', row: 0, created: '', lastLogin: '', createdBy: '', see: [], avatar: '' };
}
function tempExpiry_(uid) { return Number(PropertiesService.getScriptProperties().getProperty('TMPX_' + uid) || 0); }
function tempExpired_(uid) { var t = tempExpiry_(uid); return t > 0 && t < Date.now(); }

// ---------- 24-HOUR TRIAL FOR USERS CREATED FROM THE SIGN-IN SCREEN ("Ask your admin"): actions are blocked after expiry, login still works ----------
// ACCX_<id> = expiry time (ms). After it passes the person can still sign in, look around and message an admin,
// but every other action answers code 'EXPIRED' and the app shows the "choose a plan" payment reminder.
// An admin lifts it from Edit user > "Temporary account" (extend / make permanent).
var ACC_HOURS = 24, ACC_MSG = 'Please choose any plan to continue this account';
function accExpiry_(uid) { return Number(PropertiesService.getScriptProperties().getProperty('ACCX_' + uid) || 0); }
function accExpired_(uid) { var t = accExpiry_(uid); return t > 0 && t < Date.now(); }
// Actions that still work on an expired account: opening the app, reading, and chatting (chatSend only to an admin).
var EXPIRED_OK = { locUpdate: 1, payInfo: 1, payRequest: 1, getAll: 1, getTheme: 1, status: 1, logout: 1, loginImgs: 1,
  chatUsers: 1, chatPhotos: 1, chatPhotoFull: 1, chatMediaTicket: 1, chatPing: 1, chatFetch: 1, chatLive: 1, chatTyping: 1, chatTranslate: 1,
  chatSend: 1, chatSnapOpen: 1, chatEdit: 1, chatDelete: 1, chatReact: 1, archiveList: 1, archiveDay: 1,
  getMyLocation: 1, getPhotoPrivacy: 1, pushRegister: 1, pushUnregister: 1, pushStatus: 1,
  callConfig: 1, callPoll: 1, callAnswer: 1, callEnd: 1, ludoPoll: 1, updList: 1,
  bioChallenge: 1, bioLogin: 1, bioList: 1, bioRegister: 1, bioRemove: 1 };
// light = only the cheap check (used by server.js before the sheet is loaded); the chat recipient is then checked inside route_.
// A "payment due" date that has passed counts the same way as an expired trial.
function payDueExpired_(uid) { try { var acc = getAccount_(uid, readSettings_().values); return !!acc && payPast_(acc.payDue); } catch (e) { return false; } }
// light: true = no sheet loaded yet (only the cheap property checks); 'sheet' = sheet available but the chat recipient is checked later inside route_.
function expiredGate_(uid, a, req, light) {
  if (!uid || uid === 'ADMIN') return;
  if (!(accExpired_(uid) || tempExpired_(uid) || (light !== true && payDueExpired_(uid)))) return;
  if (!EXPIRED_OK[a]) fail_(ACC_MSG, 'EXPIRED');
  if (a === 'chatSend' && !light) {
    var to = String((req && req.to) || '').trim(), acc = (to && !isChatGroupId_(to)) ? getAccount_(to, readSettings_().values) : null;
    if (!acc || acc.role !== 'admin') fail_(ACC_MSG, 'EXPIRED');      // an expired account may only write to an admin
  }
}
function sysChatSend_(toId, text, fromId) {                // fromId: who the message shows as coming from (default: VCS Management)
  var sh = getSheet_('CHAT'), row = sh.getLastRow() + 1, t = Date.now();
  chatEnsureCols_(sh);
  var tail = chatRows_().slice(-1), last = tail.length ? tail[0].t : 0;
  if (t <= last) t = last + 1;
  var rng = sh.getRange(row, 1, 1, 6);
  rng.setNumberFormat('@'); sh.getRange(row, 2).setNumberFormat('0');
  rng.setValues([[Utilities.getUuid().replace(/-/g, '').slice(0, 12), t, fromId || SYS_ID, toId, text, nowStr_()]]);
}
// ---------- ₹1 joining payment for accounts made from the sign-in screen / WhatsApp ----------
// PAYG_<id> = still to pay.  Such a user cannot sign in until the server finds the payment in the admin's Gmail (see payGateRoute in server.js).
var PAYG_PRICE_ = 1;
function payGatePending_(uid) { return !!uid && String(uid) !== 'ADMIN' && !!PropertiesService.getScriptProperties().getProperty('PAYG_' + uid); }

function requestAccess_(req) {
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try { return requestAccessRun_(req); } finally { try { lock.releaseLock(); } catch (e) {} }
}
function requestAccessRun_(req) {
  var s = readSettings_().values;
  if (!has_(s.username) || !has_(s.password)) fail_('No login has been created yet.', 'NOSETUP');
  var cache = CacheService.getScriptCache();
  var n = Number(cache.get('reqacc_n') || 0);
  if (n >= 10) fail_('Too many requests right now. Please try again in an hour or ask your admin directly.', 'LOCKED');
  var username = String(req.username || '').trim();
  if (!/^\S{3,40}$/.test(username)) fail_('User ID must be 3 to 40 characters, without spaces.');
  var pw = String(req.password || '');
  if (pw.length < 6) fail_('Password must be at least 6 characters.');
  if (findByUsername_(username, s)) fail_('That User ID is already taken. Choose another one.');
  var email = String(req.email || '').trim().toLowerCase();
  if (!req.skipEmail && !/^[a-z0-9._%+\-]+@gmail\.com$/.test(email)) fail_('Sahi Gmail ID likho (jaise name@gmail.com).');   // WhatsApp sign-ups skip it
  var src = (req && req.access) || {}, perms = chatOnlyPerms_(), names = [];
  var SECS = [['att', 'Attendance'], ['exp', 'Expenses'], ['work', 'Work'], ['tt', 'Time Table'], ['vcs', 'VCS Complaint'], ['rack', 'Rack Mapping'], ['pw', 'Passwords'], ['link', 'Links'], ['lic', 'LIC']];
  SECS.forEach(function (x) {
    var v = String(src[x[0]] || 'none').toLowerCase();
    if (v === 'edit' || v === 'view') { perms[x[0]] = v; names.push(x[1] + ' (' + (v === 'edit' ? 'edit' : 'view only') + ')'); }
  });
  var name = String(req.name || '').trim().slice(0, 60) || username;
  var users = readUsers_();
  if (users.length >= 100) fail_('User limit reached. Please ask your admin.');
  var sh = getSheet_('USERS');
  ensureAvatarCol_(sh);
  var nid = 'U' + Utilities.getUuid().replace(/-/g, '').slice(0, 6);
  var r2 = sh.getRange(sh.getLastRow() + 1, 1, 1, 15);
  r2.setNumberFormat('@');
  r2.setValues([[nid, username, pw, 'user', name, email, 'Yes', JSON.stringify(normPerms_(perms, 'user')), 'No', nowStr_(), '', '', '', '', '']]);
  var until = Date.now() + TEMP_HOURS * 3600 * 1000;
  PropertiesService.getScriptProperties().setProperty('PAYG_' + nid, String(Date.now()));        // ₹1 joining payment still to be verified
  PropertiesService.getScriptProperties().setProperty('ACCX_' + nid, String(until));   // 24 h, then only actions are blocked (login + messaging admin still work)
  cache.put('reqacc_n', String(n + 1), 3600);
  var untilTxt = Utilities.formatDate(new Date(until), Session.getScriptTimeZone(), 'yyyy-MM-dd HH:mm');
  sysChatSend_('ADMIN', '🆕 New user added\n\nName: ' + name + '\nUser ID: ' + username + (email ? '\nGmail: ' + email : '') + '\nPassword: ' + pw +
    '\nAccess: Chat' + (names.length ? ', ' + names.join(', ') : '') +
    '\nValid for: ' + TEMP_HOURS + ' hours (till ' + untilTxt + '). After that actions are blocked until a plan is chosen; the user can still message you here.\n\n💳 Sign-in will open after the ₹' + PAYG_PRICE_ + ' joining payment is verified in your Gmail.\n\nCreated from the sign-in screen (Ask your admin).');
  return { ok: true, username: username, hours: TEMP_HOURS, until: untilTxt, needsPay: true, price: PAYG_PRICE_ };
}

// ---------- TEAMS (who created whom) ----------
// Users made by a sub-admin carry that sub-admin's id in "Created By". Users made by the main admin, and every user that
// existed before this feature, have it empty (they keep the old behaviour).
//   * a sub-admin only sees / manages the users HE created
//   * a user made by a sub-admin sees only that sub-admin in Chat / calls / games (nobody else)
var LEADS_ = null;                                // ids of everybody who has added at least one user (cached per request)
function leadSet_() {
  if (!LEADS_) { LEADS_ = {}; readUsers_().forEach(function (u) { if (u.createdBy) LEADS_[u.createdBy] = 1; }); }
  return LEADS_;
}
// A "lead" = somebody who adds users (has the permission, or has already added someone). Never the main admin.
function isLead_(a) { return !!a && a.id !== 'ADMIN' && !!((a.perms && a.perms.addUser) || leadSet_()[a.id]); }
// Chat / call / game visibility (always two-way). NOBODY sees anybody unless one of these is true:
//   * one of them added the other (you always see who added you, and everybody you added)
//   * the MAIN ADMIN allowed it: Settings > Users & access > edit user > "Who can this user see in Chat?"
//     (a permission in either user's list works for both, so chat / calls / Ludo always work both ways)
function chatSee_(a, b) {
  if (!a || !b || a.id === b.id) return false;
  var pa = a.createdBy || 'ADMIN', pb = b.createdBy || 'ADMIN';
  if (pa === b.id || pb === a.id) return true;
  return (a.see || []).indexOf(b.id) >= 0 || (b.see || []).indexOf(a.id) >= 0;
}
function chatCanSee_(aId, bId) {
  LEADS_ = null;                                   // may run outside route_ (calls / games), so never trust an old cache
  var s = readSettings_().values;
  return chatSee_(getAccount_(aId, s), getAccount_(bId, s));
}
function teamMap_() {
  var m = {};
  readUsers_().forEach(function (u) { if (u.createdBy === CTX.uid) m[u.id] = 1; });
  return m;
}
function needTeam_(u) { if (!CTX.primary && (!u || u.createdBy !== CTX.uid)) fail_('You can only manage the users you created.', 'PERM'); }
function teamRows_(rows) {                       // keep only my own rows + my team's (main admin keeps all)
  if (CTX.primary) return rows;
  var m = teamMap_(); m[CTX.uid] = 1;
  return rows.filter(function (r) { return m[r.uid]; });
}
function chatOnlyPerms_() { return { att: 'none', exp: 'none', work: 'none', pw: 'none', link: 'none', lic: 'none', vcs: 'none', rack: 'none', tt: 'none', emp: false, creds: true, addUser: false }; }

function findByUsername_(uname, s) {
  uname = String(uname || '').trim().toLowerCase();
  if (!uname) return null;
  if (has_(s.username) && String(s.username).trim().toLowerCase() === uname) return getAccount_('ADMIN', s);
  return readUsers_().filter(function (u) { return u.username.toLowerCase() === uname; })[0] || null;
}
function setPassword_(acc, pw) {
  if (acc.id === 'ADMIN') { writeSetting_('password', pw); return; }
  var c = getSheet_('USERS').getRange(acc.row, 3); c.setNumberFormat('@'); c.setValue(pw);
}
function setUsername_(acc, nu) {
  if (acc.id === 'ADMIN') { writeSetting_('username', nu); return; }
  var c = getSheet_('USERS').getRange(acc.row, 2); c.setNumberFormat('@'); c.setValue(nu);
}
function meOf_(values) {
  var main = CTX.primary;
  return { id: CTX.uid, role: CTX.role, primary: main,
    username: main ? String(values.username || '') : CTX.username,
    name: main ? String(values.name || values.username || '') : (CTX.name || CTX.username),
    perms: CTX.viewing ? fullPerms_() : CTX.perms,
    actLog: CTX.role === 'admin', actUsers: false,
    viewing: CTX.viewing, viewId: CTX.owner, viewName: CTX.viewName, group: CTX.group ? groupInfo_(CTX.group) : null,
    sessHours: sessHours_(CTX.uid), birthday: String(PropertiesService.getScriptProperties().getProperty('BD_' + (CTX.uid || 'ADMIN')) || ''),
    payDueMs: (function () { var t = parseDue_(CTX.payDue); return isNaN(t) ? 0 : t; })(), tempUntilMs: tempExpiry_(CTX.uid) || 0, accUntilMs: accExpiry_(CTX.uid) || 0, accMsg: ACC_MSG, theme: String(PropertiesService.getScriptProperties().getProperty('GLOBAL_THEME') || ''), dnsGate: String(PropertiesService.getScriptProperties().getProperty('DNS_GATE') || ''), serverNow: Date.now() };
}

// ---------- LOGIN ----------
function login_(req) {
  var cache = CacheService.getScriptCache();
  var uname = String(req.username || '').trim().toLowerCase();
  var fkey = 'fails_' + Utilities.base64EncodeWebSafe(uname).slice(0, 60);
  var info = cleanInfo_(req.client);
  var s = readSettings_().values;
  if (!has_(s.username) || !has_(s.password)) fail_('No login has been created yet.', 'NOSETUP');
  var fails = Number(cache.get(fkey) || 0);
  if (fails >= MAX_FAILS) {
    logLogin_(null, uname, 'Blocked', 'Too many wrong attempts', info);
    fail_('Too many wrong attempts. Please try again in 5 minutes.', 'LOCKED');
  }
  var acc = findByUsername_(uname, s);
  if (!(acc && passMatch_(acc.password, req.password))) {
    cache.put(fkey, String(fails + 1), LOCK_SECS);
    logLogin_(acc, uname, 'Failed', acc ? 'Wrong password' : 'Unknown username', info);
    Utilities.sleep(700);
    fail_('Incorrect username or password.', 'BADLOGIN');
  }
  if (!acc.active) {
    logLogin_(acc, uname, 'Blocked', 'Account disabled', info);
    fail_('This account is disabled. Please contact the admin.', 'DISABLED');
  }
  if (payGatePending_(acc.id)) {
    logLogin_(acc, uname, 'Blocked', 'Joining payment pending', info);
    fail_('Pehle ₹' + PAYG_PRICE_ + ' payment karo — QR scan karke pay karo aur payment ka screenshot upload karo. Reference number se payment apne aap verify hoga.', 'PAYGATE');
  }
  if (false && acc.needLoc) {
    // Only the DEVICE's own location counts (GPS / network). A guess from the IP address is never accepted - it can be hundreds of km off.
    var devLoc = info.lat !== '' && (info.src === 'GPS' || info.src === 'Network');
    if (!devLoc) {
      if (req.client && req.client.noLoc) fail_('Your admin requires your exact location to sign in.', 'LOCREQ');   // fast first try: the app now asks for the location and tries again (no log entry)
      logLogin_(acc, uname, 'Blocked', 'Location not shared', info);
      fail_('Your admin requires your exact location to sign in. Turn on Location / GPS, allow location access for this site (choose "Precise") and try again.', 'LOCREQ');
    }
    if (info.acc !== '' && info.acc > 500) {
      logLogin_(acc, uname, 'Blocked', 'Location not accurate (' + info.acc + ' m)', info);
      fail_('Your location is not accurate enough (about ' + info.acc + ' m). Turn on GPS / precise location, go near a window or outside, and try again.', 'LOCREQ');
    }
  }
  cache.remove(fkey);
  if (acc.row) { var c = getSheet_('USERS').getRange(acc.row, 11); c.setNumberFormat('@'); c.setValue(nowStr_()); }
  logLogin_(acc, uname, 'Success', '', info);
  return { ok: true, token: newToken_(acc.id) };
}

// Client details are only trusted as information to display; they never grant anything.
function cleanInfo_(c) {
  c = c || {};
  function str(v, n) { return String(v === undefined || v === null ? '' : v).replace(/[\r\n\t]+/g, ' ').slice(0, n); }
  function num(v, lo, hi, dp) {
    if (v === '' || v === null || v === undefined) return '';
    var n = Number(v);
    if (isNaN(n) || n < lo || n > hi) return '';
    var m = Math.pow(10, dp); return Math.round(n * m) / m;
  }
  return { lat: num(c.lat, -90, 90, 6), lng: num(c.lng, -180, 180, 6), acc: num(c.acc, 0, 10000000, 0), src: (['GPS', 'Network', 'IP (approx.)'].indexOf(String(c.src)) >= 0 ? String(c.src) : ''),
    device: str(c.device, 90), browser: str(c.browser, 60), os: str(c.os, 60), screen: str(c.screen, 30), tz: str(c.tz, 50),
    ip: str(c.ip, 45), city: str(c.city, 90), deviceId: str(c.deviceId, 40) };
}
// The app signs in first and sends the device location a moment later: add it to this person's newest successful login row.
function locUpdate_(req) {
  var i = cleanInfo_(req.client);
  if (i.lat === '' || i.lng === '') return { ok: true };
  var sh = getSheet_('LOG'), last = sh.getLastRow();
  if (last < 2) return { ok: true };
  var n = Math.min(last - 1, 60), top = last - n + 1, vals = sh.getRange(top, 1, n, 19).getValues();
  for (var k = vals.length - 1; k >= 0; k--) {
    var r = vals[k];
    if (String(r[1]) !== String(CTX.uid) || String(r[4]) !== 'Success') continue;
    if (i.deviceId && String(r[18]) !== i.deviceId) continue;
    if (String(r[6]) !== '') return { ok: true };                    // this login already has a location
    var link = 'https://www.google.com/maps?q=' + i.lat + ',' + i.lng, row = top + k;
    sh.getRange(row, 7, 1, 5).setValues([[i.lat, i.lng, i.acc, i.src, link]]);
    if (i.city) sh.getRange(row, 18).setValue(i.city);
    if (i.ip && String(r[16]) === '') sh.getRange(row, 17).setValue(i.ip);
    return { ok: true };
  }
  return { ok: true };
}
function logLogin_(acc, uname, result, reason, i) {
  try {
    var sh = getSheet_('LOG');
    var link = (i.lat !== '' && i.lng !== '') ? 'https://www.google.com/maps?q=' + i.lat + ',' + i.lng : '';
    sh.appendRow([nowStr_(), acc ? acc.id : '', acc ? acc.username : uname, acc ? acc.name : '', result, reason,
      i.lat, i.lng, i.acc, i.src, link, i.device, i.browser, i.os, i.screen, i.tz, i.ip, i.city, i.deviceId]);
    if (sh.getLastRow() > 5000) sh.deleteRows(2, 1000);       // keep the log from growing forever
  } catch (e) {}
}
// ---------- Login security photos ----------
// Front + back camera snapshots taken ONLY after a wrong username/password on the login screen, with a
// visible on-screen notice shown first (the browser's own camera-permission prompt shows regardless).
// Never linked to the account's normal data; only an admin (ADMIN_ONLY) can read them back, via loginPhotos.
function savePhotoReport_(req) {
  var cache = CacheService.getScriptCache();
  var uname = String(req.username || '').trim().toLowerCase().slice(0, 100);
  if (!uname) fail_('Missing username.', 'BADREQ');
  var rkey = 'lph_' + Utilities.base64EncodeWebSafe(uname).slice(0, 60);
  var n = Number(cache.get(rkey) || 0);
  if (n >= 12) fail_('Too many requests. Please try again later.', 'RATE');     // simple abuse guard
  cache.put(rkey, String(n + 1), 600);

  var isImg = function (v) { return /^data:image\/(jpeg|jpg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(String(v || '')); };
  var MAXLEN = 70000;      // stays well inside a Sheets cell (50k chars) once header overhead is counted
  var front = String(req.front || ''); if (!isImg(front) || front.length > MAXLEN) front = '';
  var back = String(req.back || ''); if (!isImg(back) || back.length > MAXLEN) back = '';
  if (!front && !back) fail_('No usable photo received.', 'BADREQ');

  var sh = getSheet_('LPH');
  sh.appendRow([nowStr_(), uname, String(req.reason || 'Wrong username/password').slice(0, 80), front, back]);
  if (sh.getLastRow() > 1000) sh.deleteRows(2, 200);     // keep the sheet from growing forever
  return { ok: true };
}
function readLoginPhotos_(limit, uname) {
  var sh = getSheet_('LPH'), last = sh.getLastRow(), out = [];
  if (last < 2) return out;
  var n = Math.min(last - 1, 400);
  var vals = sh.getRange(last - n + 1, 1, n, 5).getValues();
  for (var i = vals.length - 1; i >= 0 && out.length < limit; i--) {
    var r = vals[i];
    if (uname && String(r[1]).toLowerCase() !== uname) continue;
    out.push({ time: tsStr_(r[0]), username: String(r[1]), reason: String(r[2] || ''), front: String(r[3] || ''), back: String(r[4] || '') });
  }
  return out;
}
function readLog_(limit, uid) {
  var sh = getSheet_('LOG'), last = sh.getLastRow(), out = [];
  if (last < 2) return out;
  var n = Math.min(last - 1, 1500);
  var vals = sh.getRange(last - n + 1, 1, n, 19).getValues();
  function nn(v) { return (v === '' || v === null) ? null : Number(v); }
  for (var i = vals.length - 1; i >= 0 && out.length < limit; i--) {
    var r = vals[i];
    if (uid && String(r[1]) !== uid) continue;
    out.push({ time: tsStr_(r[0]), uid: String(r[1]), username: String(r[2]), name: String(r[3]), result: String(r[4]), reason: String(r[5]),
      lat: nn(r[6]), lng: nn(r[7]), acc: nn(r[8]), src: String(r[9]), device: String(r[11]), browser: String(r[12]), os: String(r[13]),
      screen: String(r[14]), tz: String(r[15]), ip: String(r[16]), city: String(r[17]), deviceId: String(r[18]) });
  }
  return out;
}

// ---------- CHANGE HISTORY (main admin): every edit / delete is remembered row by row and can be put back ----------
var HIST_KEEP = 1200;
function histNorm_(r) {
  var a = [];
  for (var i = 0; i < r.length; i++) { var x = r[i]; a.push(x === null || x === undefined ? '' : (x && typeof x.getTime === 'function' ? new Date(x.getTime()).toISOString() : x)); }
  while (a.length && a[a.length - 1] === '') a.pop();
  return a;
}
function recordHistory_(a, req, ch) {
  try {
    if (!ch || !ch.length) return;
    var total = 0; ch.forEach(function (c) { total += c.before.length + c.after.length; });
    var json = JSON.stringify(ch), detail = activityDetail_(a, req || {});
    if (total > 400 || json.length > 45000) { json = '[]'; detail = (detail ? detail + ' · ' : '') + 'too large to restore automatically'; }
    var sh = getSheet_('HIST');
    sh.appendRow(['H' + Utilities.getUuid().replace(/-/g, '').slice(0, 9), Date.now(), nowStr_(), CTX.uid, CTX.name || CTX.username || '', ACTIVITY_LABEL_[a] || a, detail, json, '']);
    if (sh.getLastRow() > HIST_KEEP) sh.deleteRows(2, 400);
  } catch (e) {}
}
function histPreview_(rows, hide) {
  if (hide) return rows.length ? ['(hidden: ' + rows.length + ' row' + (rows.length === 1 ? '' : 's') + ')'] : [];
  return rows.slice(0, 3).map(function (r) { return r.filter(function (x) { return x !== ''; }).slice(0, 6).join(' · ').slice(0, 140); });
}
function historyList_() {
  if (!CTX.primary) fail_('Only the main admin can open the change history.', 'PERM');
  var sh = getSheet_('HIST'), last = sh.getLastRow(), items = [];
  if (last < 2) return { ok: true, items: items };
  var n = Math.min(last - 1, 300);
  var vals = sh.getRange(last - n + 1, 1, n, 9).getValues();
  for (var i = vals.length - 1; i >= 0; i--) {
    var r = vals[i], ch = [];
    try { ch = JSON.parse(String(r[7] || '[]')); } catch (e) { ch = []; }
    items.push({
      id: String(r[0]), time: tsStr_(r[2]), uid: String(r[3]), name: String(r[4]), action: String(r[5]), detail: String(r[6]), restored: String(r[8] || ''), can: ch.length > 0,
      changes: ch.map(function (c) {
        var hide = /password|users|settings|login/i.test(c.sheet);
        return { sheet: c.sheet, kind: !c.before.length ? 'Added' : (!c.after.length ? 'Deleted' : 'Edited'), n: Math.max(c.before.length, c.after.length), before: histPreview_(c.before, hide), after: histPreview_(c.after, hide) };
      })
    });
  }
  return { ok: true, items: items };
}
// where does this change sit in the sheet NOW? (-1 = the data was changed again since, so it cannot be put back safely)
function histLocate_(cur, c) {
  var J = JSON.stringify, n = c.after.length, i, d;
  if (n > 0) {
    var A = c.after.map(J);
    var match = function (p) { if (p < 0) return false; for (var k = 0; k < n; k++) if (!cur[p + k] || J(cur[p + k]) !== A[k]) return false; return true; };
    if (match(c.start)) return c.start;
    for (d = 1; d <= cur.length; d++) { if (match(c.start - d)) return c.start - d; if (match(c.start + d)) return c.start + d; }
    return -1;
  }
  var P = c.prev ? J(c.prev) : null, N = c.next ? J(c.next) : null;     // a pure delete: put the rows back between the same neighbours
  var fits = function (p) { return p >= 0 && p <= cur.length && (p === 0 ? P === null : (cur[p - 1] && J(cur[p - 1]) === P)) && (p >= cur.length ? N === null : (cur[p] && J(cur[p]) === N)); };
  if (fits(c.start)) return c.start;
  for (d = 1; d <= cur.length; d++) { if (fits(c.start - d)) return c.start - d; if (fits(c.start + d)) return c.start + d; }
  return Math.min(c.start, cur.length);                                   // neighbours changed too: still bring the rows back, close to where they were
}
function historyRestore_(req) {
  if (!CTX.primary) fail_('Only the main admin can restore changes.', 'PERM');
  var id = String(req.id || '').trim();
  var hs = getSheet_('HIST'), last = hs.getLastRow();
  if (last < 2) fail_('Nothing to restore.');
  var vals = hs.getRange(2, 1, last - 1, 9).getValues(), row = -1, i;
  for (i = vals.length - 1; i >= 0; i--) if (String(vals[i][0]) === id) { row = i + 2; break; }
  if (row < 0) fail_('This entry is no longer in the history.');
  var rec = vals[row - 2];
  if (String(rec[8] || '')) fail_('This change was already restored.');
  var ch = []; try { ch = JSON.parse(String(rec[7] || '[]')); } catch (e) { ch = []; }
  if (!ch.length) fail_('This change is too large to restore automatically.');
  var plan = [];
  for (i = 0; i < ch.length; i++) {
    var c = ch[i], sh = null, all = SpreadsheetApp.getActiveSpreadsheet().getSheets();
    for (var j = 0; j < all.length; j++) if (all[j].getName() === c.sheet) { sh = all[j]; break; }
    if (!sh) fail_('The sheet “' + c.sheet + '” no longer exists.');
    var lr = sh.getLastRow(), cur = lr ? sh.getRange(1, 1, lr, Math.max(1, sh.getLastColumn())).getValues().map(histNorm_) : [];
    var pos = histLocate_(cur, c);
    if (pos < 0) fail_('Cannot restore this one: the same rows in “' + c.sheet + '” were changed again afterwards. Restore the newer change first.');
    plan.push({ sh: sh, c: c, pos: pos });
  }
  plan.forEach(function (p) {
    var n = p.c.after.length, m = p.c.before.length, k;
    if (m > n) { for (k = 0; k < m - n; k++) p.sh.insertRowAfter(p.pos + n); }
    else if (m < n) p.sh.deleteRows(p.pos + m + 1, n - m);
    if (m > 0) {
      var w = 1; p.c.before.forEach(function (r) { if (r.length > w) w = r.length; });
      var rows = p.c.before.map(function (r) { var o = r.slice(); while (o.length < w) o.push(''); return o; });
      var rg = p.sh.getRange(p.pos + 1, 1, m, w); rg.setValues(rows);
    }
  });
  hs.getRange(row, 9).setValue(nowStr_() + ' by ' + (CTX.name || CTX.username || ''));
  return { ok: true, restored: ch.length };
}

// ---------- ACTIVITY LOG (what each user did: every save / add / delete, not just sign-ins) ----------
// Human-readable label + a short detail builder for each action the app can log.
var ACTIVITY_LABEL_ = {
  setAttendance: 'Updated attendance', geoMark: 'Geo-fence attendance', geoPlaceSave: 'Added a geo-fence place', geoPlaceDel: 'Removed a geo-fence place', saveSettings: 'Changed settings', saveStatuses: 'Changed status codes',
  addStatus: 'Added a status code', deleteStatus: 'Deleted a status code', historyRestore: 'Restored an earlier change',
  addEmployee: 'Added an employee', updateEmployee: 'Updated an employee', deleteEmployee: 'Deleted an employee',
  changeCredentials: 'Changed login password', addExpense: 'Added an expense', updateExpense: 'Updated an expense', deleteExpense: 'Deleted an expense', requestDelete: 'Asked the admin to delete an entry', decideDelete: 'Decided a delete request',
  saveLgAccount: 'Saved a ledger account', deleteLgAccount: 'Deleted a ledger account', addLgEntry: 'Added a ledger transfer', updateLgEntry: 'Updated a ledger transfer', deleteLgEntry: 'Deleted a ledger transfer',
  addCategory: 'Added a category', updateCategory: 'Updated a category', deleteCategory: 'Deleted a category',
  addWork: 'Added a work entry', updateWork: 'Updated a work entry', deleteWork: 'Deleted a work entry',
  addPw: 'Added a saved password', updatePw: 'Updated a saved password', deletePw: 'Deleted a saved password',
  addLink: 'Added a link', updateLink: 'Updated a link', deleteLink: 'Deleted a link', addDevice: 'Added a device', updateDevice: 'Renamed a device', deleteDevice: 'Removed a device', addDevNote: 'Added a device note', updateDevNote: 'Updated a device note', deleteDevNote: 'Deleted a device note', saveLicFields: 'Changed LIC extra fields', saveLicGroup: 'Saved a LIC policy group', deleteLicGroup: 'Deleted a LIC policy group', setLicGroup: 'Moved LIC policies to a group', setLicPaid: 'Marked an LIC premium paid / unpaid',
  addVcs: 'Logged a VCS complaint', updateVcs: 'Updated a VCS complaint',
  addRack: 'Added a rack item', updateRack: 'Updated a rack item', deleteRack: 'Deleted a rack item',
  saveRackRows: 'Customised rack rows', saveRackCats: 'Changed rack categories', saveRackFields: 'Changed rack fields', saveRackData: 'Saved rack details', saveRackPresets: 'Changed INS packing list',
  setTimetable: 'Edited Time Table', addTtCat: 'Added a Time Table category', updateTtCat: 'Renamed a Time Table category', deleteTtCat: 'Deleted a Time Table category',
  saveUser: 'Added/edited a user', deleteUser: 'Deleted a user', kickUser: 'Signed a user out everywhere',
  saveGroup: 'Added/edited a group', deleteGroup: 'Deleted a group', setActivityAccess: 'Changed who can see the Activity log', kwSave: 'Changed chat keyword alerts',
  deployUpload: 'Published files to GitHub', deployRestore: 'Restored a file on GitHub',
  calConnect: 'Connected Google Calendar', calDisconnect: 'Disconnected Google Calendar'
};
function activityDetail_(a, req) {
  try {
    if (a === 'setAttendance') return (req.entries || []).length + ' day(s)';
    if (a === 'setTimetable') return req.date ? req.date : '';
    if (a === 'addExpense' || a === 'updateExpense') return [req.category, req.amount].filter(has_).join(' · ');
    if (a === 'addWork' || a === 'updateWork') return req.productName || req.product || '';
    if (a === 'addEmployee' || a === 'updateEmployee') return req.name || '';
    if (a === 'saveUser') return req.username || req.name || '';
    if (a === 'deleteUser' || a === 'deleteEmployee' || a === 'kickUser') return String(req.id || req.uid || '');
    if (a === 'addPw' || a === 'updatePw') return req.site || req.url || '';
    if (a === 'addLink' || a === 'updateLink') return '';   // link names are private: never written in the activity log
    if (a === 'addDevice' || a === 'updateDevice') return req.name || '';
    if (a === 'addDevNote' || a === 'updateDevNote') return req.title || '';
    if (a === 'addVcs') return String(req.title || '').slice(0, 60);
    if (a === 'updateVcs') return [req.status, req.toId].filter(has_).join(' · ');
    if (a === 'addRack' || a === 'updateRack') return [String(req.rack || '') + String(req.row || ''), req.name].filter(has_).join(' · ');
    if (a === 'saveGroup') return req.name || '';
    if (a === 'deployUpload' || a === 'deployRestore') return req.path || '';
  } catch (e) {}
  return '';
}
// Call this AFTER a write action succeeds. ctx is the CTX object (who's doing it); req is the raw request.
function logActivity_(a, ctx, req) {
  try {
    var label = ACTIVITY_LABEL_[a]; if (!label) return;        // only actions we recognise get logged
    var sh = getSheet_('ACT');
    sh.appendRow([nowStr_(), ctx.uid, ctx.username || '', ctx.name || '', label, activityDetail_(a, req || {})]);
    if (sh.getLastRow() > 8000) sh.deleteRows(2, 2000);          // keep the log from growing forever
  } catch (e) {}
}
// The Activity log is for admins only. The MAIN admin can optionally let regular users see THEIR OWN entries (default: off).
function actUsersOn_() { return String(PropertiesService.getScriptProperties().getProperty('ACT_USERS') || '') === '1'; }
function setActivityAccess_(req) {
  if (!CTX.primary) fail_('Only the main admin can change this.', 'PERM');
  var on = req.on === true || req.on === 'true';
  PropertiesService.getScriptProperties().setProperty('ACT_USERS', on ? '1' : '0');
  return { ok: true, on: on };
}
// ---------- KEYWORD ALERTS: when a user sends one of these words in chat, VCS Management tells the main admin ----------
function kwCfg_() {
  try {
    var j = JSON.parse(PropertiesService.getScriptProperties().getProperty('KW_ALERTS') || '{}') || {};
    return { on: j.on !== false, words: Array.isArray(j.words) ? j.words.map(String) : [] };
  } catch (e) { return { on: true, words: [] }; }
}
function kwGet_() {
  if (!CTX.primary) fail_('Only the main admin can change this.', 'PERM');
  var c = kwCfg_(); return { ok: true, on: c.on, words: c.words };
}
function kwSave_(req) {
  if (!CTX.primary) fail_('Only the main admin can change this.', 'PERM');
  var seen = {}, words = [];
  (Array.isArray(req.words) ? req.words : String(req.words || '').split(/[,\n]/)).forEach(function (w) {
    w = String(w).replace(/\s+/g, ' ').trim().slice(0, 40);
    var k = w.toLowerCase();
    if (w && !seen[k] && words.length < 100) { seen[k] = 1; words.push(w); }
  });
  var on = req.on === true || req.on === 'true';
  PropertiesService.getScriptProperties().setProperty('KW_ALERTS', JSON.stringify({ on: on, words: words }));
  return { ok: true, on: on, words: words };
}
// Which alert words appear in this text (case-insensitive, also inside longer words). Used by chatSend_ and the push sender.
function kwMatch_(text) {
  var c = kwCfg_(); if (!c.on || !c.words.length) return [];
  var t = String(text || '').toLowerCase();
  return c.words.filter(function (w) { return t.indexOf(w.toLowerCase()) >= 0; });
}
function readActivity_(limit, uid) {
  var sh = getSheet_('ACT'), last = sh.getLastRow(), out = [];
  if (last < 2) return out;
  var n = Math.min(last - 1, 3000);
  var vals = sh.getRange(last - n + 1, 1, n, 6).getValues();
  for (var i = vals.length - 1; i >= 0 && out.length < limit; i--) {
    var r = vals[i];
    if (uid && String(r[1]) !== uid) continue;
    out.push({ time: tsStr_(r[0]), uid: String(r[1]), username: String(r[2]), name: String(r[3]), action: String(r[4]), detail: String(r[5]) });
  }
  return out;
}

// ---------- PASSWORD RESET (OTP sent to e-mail) ----------
function recoveryEmail_() {
  var e = String(readSettings_().values.email || '').trim();
  if (/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e)) return e;
  try { return Session.getEffectiveUser().getEmail() || ''; } catch (x) { return ''; }   // falls back to the sheet owner's mail
}
function maskEmail_(e) {
  var p = String(e).split('@'), n = p[0];
  return (n.length <= 2 ? n.charAt(0) + '*' : n.charAt(0) + new Array(Math.min(n.length - 2, 6) + 1).join('*') + n.charAt(n.length - 1)) + '@' + p[1];
}
function hashOtp_(otp) {
  return Utilities.base64Encode(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, getSalt_() + ':otp:' + otp, Utilities.Charset.UTF_8));
}
// username is optional: empty = the main admin (same as before)
function resetTarget_(req, s) {
  var uname = String(req.username || '').trim();
  var acc = uname ? findByUsername_(uname, s) : getAccount_('ADMIN', s);
  if (!acc) fail_('User not found.');
  if (!acc.active) fail_('This account is disabled. Please contact the admin.');
  return acc;
}
function requestReset_(req) {
  var s = readSettings_().values;
  if (!has_(s.username) || !has_(s.password)) fail_('No login has been created yet.', 'NOSETUP');
  var acc = resetTarget_(req, s), k = acc.id;
  var cache = CacheService.getScriptCache();
  if (cache.get('otp_cd_' + k)) fail_('OTP was just sent. Please wait a minute before asking again.', 'COOLDOWN');
  var to = acc.id === 'ADMIN' ? recoveryEmail_() : (/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(acc.email) ? acc.email : '');
  if (!to) fail_(acc.id === 'ADMIN' ? 'No recovery e-mail found. Type your e-mail in Settings sheet, row "Recovery Email".'
                                    : 'No e-mail is saved for this user. Please ask the admin to reset your password.');
  var d = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, Utilities.getUuid() + ':' + Date.now(), Utilities.Charset.UTF_8);
  var otp = String(((d[0] & 255) * 65536 + (d[1] & 255) * 256 + (d[2] & 255)) % 900000 + 100000);
  try {
    MailApp.sendEmail({
      to: to,
      subject: 'Your password reset OTP: ' + otp,
      name: String(s.appName || 'Attendance App'),
      body: 'Your one-time password (OTP) to reset your login is:\n\n    ' + otp + '\n\nIt is valid for 10 minutes. If you did not ask for this, ignore this e-mail.'
    });
  } catch (err) {
    fail_('Could not send the e-mail. Open Apps Script, run "authorizeMail" once, then redeploy. (' + (err.message || err) + ')');
  }
  cache.put('otp_' + k, hashOtp_(otp), OTP_TTL);
  cache.remove('otp_tries_' + k);
  cache.put('otp_cd_' + k, '1', OTP_COOLDOWN);
  return { ok: true, sentTo: maskEmail_(to) };
}
function resetPassword_(req) {
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    var s = readSettings_().values;
    var acc = resetTarget_(req, s), k = acc.id;
    var cache = CacheService.getScriptCache();
    var np = String(req.newPassword || '');
    if (np.length < 6) fail_('Password must be at least 6 characters.');
    var stored = cache.get('otp_' + k);
    if (!stored) fail_('OTP expired or not requested. Please request a new OTP.', 'OTPEXP');
    var tries = Number(cache.get('otp_tries_' + k) || 0);
    if (tries >= OTP_MAX_TRIES) { cache.remove('otp_' + k); fail_('Too many wrong OTP attempts. Request a new OTP.', 'OTPEXP'); }
    if (hashOtp_(String(req.otp || '').trim()) !== stored) {
      cache.put('otp_tries_' + k, String(tries + 1), OTP_TTL);
      Utilities.sleep(500);
      fail_('Incorrect OTP.', 'BADOTP');
    }
    setPassword_(acc, np);
    cache.remove('otp_' + k); cache.remove('otp_tries_' + k);
    cache.remove('fails_' + Utilities.base64EncodeWebSafe(String(acc.username).toLowerCase()).slice(0, 60));
    bumpVersion_(k);                 // logs this user out of every other device
    logLogin_(acc, acc.username, 'Success', 'Password reset by OTP', cleanInfo_(req.client));
    return { ok: true, token: newToken_(k) };
  } finally { lock.releaseLock(); }
}

function setup_(req) {
  var s = readSettings_().values;
  if (has_(s.username) && has_(s.password)) fail_('Login already exists.');
  if (SETUP_CODE && String(req.setupCode || '') !== SETUP_CODE) fail_('Wrong setup code.');
  var u = String(req.username || '').trim();
  var p = String(req.password || '');
  if (u.length < 3) fail_('Username must be at least 3 characters.');
  if (p.length < 6) fail_('Password must be at least 6 characters.');
  writeSetting_('username', u);
  writeSetting_('password', p);
  logLogin_({ id: 'ADMIN', username: u, name: u }, u, 'Success', 'First-time setup', cleanInfo_(req.client));
  return { ok: true, token: newToken_('ADMIN') };
}

// Changes the login of the person who is signed in (never of the user an admin is "viewing")
function changeCredentials_(req) {
  var s = readSettings_().values;
  var acc = getAccount_(CTX.uid, s);
  if (!acc) fail_('Account not found.');
  if (!passMatch_(acc.password, req.currentPassword)) fail_('Current password is incorrect.');
  var out = { ok: true };
  var nu = String(req.newUsername || '').trim();
  var np = String(req.newPassword || '');
  if (nu) {
    if (!/^\S{3,40}$/.test(nu)) fail_('Username must be 3 to 40 characters, without spaces.');
    var clash = findByUsername_(nu, s);
    if (clash && clash.id !== acc.id) fail_('That username is already taken.');
    setUsername_(acc, nu);
  }
  if (np) {
    if (np.length < 6) fail_('Password must be at least 6 characters.');
    setPassword_(acc, np);
    bumpVersion_(acc.id);            // logs out every other device of this user
    out.token = newToken_(acc.id);
  }
  out.username = nu || acc.username;
  return out;
}

// ---------- USER MANAGEMENT (admins) ----------
// How long this user stays signed in (hours). Only an admin can change it (Edit user > "Stay signed in for").
// 0 / empty = the normal 6 hours. It applies to every phone this user is signed in on, at once.
function sessHours_(uid) {
  var v = Number(PropertiesService.getScriptProperties().getProperty('SH_' + (uid || 'ADMIN')) || 0);
  return v > 0 ? v : 0;
}
function sessLimitMs_(uid) { var h = sessHours_(uid); return (h > 0 ? h * 3600 : TOKEN_TTL) * 1000; }
// an admin sets how long HE stays signed in (every phone he is logged in on)
function setMySession_(req) { setSessHours_(CTX.uid || 'ADMIN', req.hours); return { ok: true, hours: sessHours_(CTX.uid || 'ADMIN') }; }
function setSessHours_(uid, h) {
  h = Number(h) || 0; if (h < 0 || h > 720) h = 0;           // 720 h = 30 days is the most
  var p = PropertiesService.getScriptProperties();
  if (h > 0) p.setProperty('SH_' + uid, String(h)); else p.deleteProperty('SH_' + uid);
}
function pubUser_(u, last) {
  return { id: u.id, username: u.username, name: u.name, email: u.email, role: u.role, active: u.active, perms: u.perms,
    needLoc: u.needLoc, primary: u.id === 'ADMIN', created: u.created || '', lastLogin: last[u.id] || u.lastLogin || '', payDue: u.payDue || '', avatar: u.avatar || '', createdBy: u.createdBy || '', see: u.see || [], sessHours: sessHours_(u.id), tempUntil: tempExpiry_(u.id) || accExpiry_(u.id) || 0 };
}
function listUsers_() {
  var s = readSettings_().values, last = {};
  readLog_(1500, '').forEach(function (l) { if (l.result === 'Success' && !last[l.uid]) last[l.uid] = l.time; });   // newest first
  var list;
  if (CTX.primary) list = [pubUser_(getAccount_('ADMIN', s), last)].concat(readUsers_().map(function (u) { return pubUser_(u, last); }));
  else list = readUsers_().filter(function (u) { return u.createdBy === CTX.uid; }).map(function (u) { return pubUser_(u, last); });
  return { ok: true, users: list };
}
function saveUser_(req) {
  var s = readSettings_().values;
  var users = readUsers_();
  var id = String(req.id || '').trim(), cur = null;
  if (id) {
    if (id === 'ADMIN') fail_('The main admin is managed from "Login & security".');
    cur = users.filter(function (u) { return u.id === id; })[0];
    if (!cur) fail_('User not found. Please refresh.');
    if (cur.role === 'admin' && !CTX.primary) fail_('Only the main admin can change another admin.', 'PERM');
    needTeam_(cur);
  }
  var username = String(req.username || '').trim();
  if (!/^\S{3,40}$/.test(username)) fail_('Username must be 3 to 40 characters, without spaces.');
  var clash = findByUsername_(username, s);
  if (clash && (!cur || clash.id !== cur.id)) fail_('That username is already taken.');
  var role = String(req.role || (cur ? cur.role : 'user')).toLowerCase() === 'admin' ? 'admin' : 'user';
  if (role === 'admin' && !CTX.primary) fail_('Only the main admin can make someone an admin.', 'PERM');
  var pw = String(req.password || '');
  if (!cur && pw.length < 6) fail_('Set a password of at least 6 characters.');
  if (pw && pw.length < 6) fail_('Password must be at least 6 characters.');
  var name = String(req.name || '').trim().slice(0, 60) || username;
  var email = String(req.email || '').trim();
  if (email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) fail_('Enter a valid e-mail address (or leave it empty).');
  var active = !(req.active === false || req.active === 'false');
  var isAdm = CTX.role === 'admin';
  // Only admins decide location rule, payment date and the "can add users" right. A user who adds users can never give more access than he has himself.
  var needLoc = isAdm ? (req.needLoc === true || req.needLoc === 'true') : (cur ? cur.needLoc : false);
  var payDue = isAdm ? String(req.payDue || '').trim() : (cur ? cur.payDue : '');   // e.g. "2026-11-17T10:30" from a datetime-local input, or '' to clear
  var permSrc = req.perms || (cur ? cur.perms : chatOnlyPerms_());      // new user = Chat only unless more is ticked
  var permStr = JSON.stringify(isAdm ? normPerms_(permSrc, role) : capPerms_(permSrc, CTX.perms, cur ? cur.perms.addUser : false, cur ? cur.perms.theme : false));
  // Who this user may see in Chat / calls / Ludo: only the MAIN admin decides (an array of user ids)
  var seeNew = null;
  if (CTX.primary && Object.prototype.toString.call(req.see) === '[object Array]') {
    var okIds = {}; okIds.ADMIN = 1; users.forEach(function (u) { okIds[u.id] = 1; });
    seeNew = []; req.see.forEach(function (x) { x = String(x || '').trim(); if (okIds[x] && (!cur || x !== cur.id) && seeNew.indexOf(x) < 0) seeNew.push(x); });
  }
  var avatar = String(req.avatar === undefined || req.avatar === null ? (cur ? cur.avatar : '') : req.avatar).trim();
  if (avatar && !/^[a-z]{2,12}$/.test(avatar)) avatar = '';
  var sh = getSheet_('USERS');
  ensureAvatarCol_(sh);
  if (cur) {
    // columns 2..9 = Username .. Location required.  (Created = col 10 and Last Login = col 11 are left untouched)
    var rng = sh.getRange(cur.row, 2, 1, 8);
    rng.setNumberFormat('@');
    rng.setValues([[username, pw || cur.password, role, name, email, active ? 'Yes' : 'No', permStr, needLoc ? 'Yes' : 'No']]);
    // "Payment due until" lives in column 12 (L)
    var pc = sh.getRange(cur.row, 12);
    pc.setNumberFormat('@');
    pc.setValue(payDue);
    if (isAdm && payDue) PropertiesService.getScriptProperties().deleteProperty('PAYG_' + cur.id);   // admin gave a date by hand = joining payment accepted
    var ac = sh.getRange(cur.row, 13); ac.setNumberFormat('@'); ac.setValue(avatar);
    if (pw || !active) bumpVersion_(cur.id);          // new password / disabled -> signs that user out everywhere
    if (seeNew) setSee_(cur, seeNew, users);
  } else {
    if (users.length >= 100) fail_('User limit (100) reached.');
    var nid = 'U' + Utilities.getUuid().replace(/-/g, '').slice(0, 6);
    var r2 = sh.getRange(sh.getLastRow() + 1, 1, 1, 15);
    r2.setNumberFormat('@');
    r2.setValues([[nid, username, pw, role, name, email, active ? 'Yes' : 'No', permStr, needLoc ? 'Yes' : 'No', nowStr_(), '', payDue, avatar, CTX.primary ? '' : CTX.uid, seeNew ? seeNew.join(',') : '']]);
    if (!CTX.primary) joinAdderGroup_(nid);      // the new user lands in the group of the person who added him
  }
  if (isAdm && req.sessHours !== undefined) setSessHours_(cur ? cur.id : nid, req.sessHours);   // admin only
  if (isAdm && cur && req.tempHours !== undefined) {            // admin: extend a temporary / trial account, or 0 = make it permanent
    var th = Number(req.tempHours) || 0, TP = PropertiesService.getScriptProperties();
    if (th > 0) {
      var until = String(Date.now() + Math.min(th, 8760) * 3600 * 1000);
      if (TP.getProperty('TMPX_' + cur.id) && !TP.getProperty('ACCX_' + cur.id)) TP.setProperty('TMPX_' + cur.id, until); else TP.setProperty('ACCX_' + cur.id, until);
    } else { TP.deleteProperty('TMPX_' + cur.id); TP.deleteProperty('ACCX_' + cur.id); }
  }

  return listUsers_();
}
// Saves "who can this user see" for one user. The permission is two-way, so when an id is taken OFF this user's list
// it is also taken off that other user's own list (otherwise the old permission would keep working from the other side).
function setSee_(cur, ids, users) {
  var sh = getSheet_('USERS');
  var c = sh.getRange(cur.row, 15); c.setNumberFormat('@'); c.setValue(ids.join(','));
  users.forEach(function (o) {
    if (o.id !== cur.id && o.see.indexOf(cur.id) >= 0 && ids.indexOf(o.id) < 0) {
      var oc = sh.getRange(o.row, 15); oc.setNumberFormat('@');
      oc.setValue(o.see.filter(function (x) { return x !== cur.id; }).join(','));
    }
  });
}
// Caps a new/edited user's permissions to what the person adding him has (a user can't hand out more than he owns).
function capPerms_(p, mine, keepAdd, keepTheme) {
  p = normPerms_(p, 'user'); mine = mine || {};
  var rank = { none: 0, view: 1, edit: 2 }, out = {};
  ['att', 'exp', 'work', 'pw', 'link', 'lic', 'vcs', 'rack', 'tt'].forEach(function (k) {
    var m = mine[k] || 'none';
    out[k] = rank[p[k]] <= rank[m] ? p[k] : m;
  });
  out.emp = !!(p.emp && mine.emp); out.creds = p.creds; out.addUser = !!keepAdd; out.theme = !!keepTheme;
  return out;
}
// Puts a freshly added user into the adder's group. If the adder has no group yet, one is created for them
// and the adder's current data becomes the group's data (so nothing disappears from his screen).
function joinAdderGroup_(newId) {
  var g = groupOf_(CTX.uid), sh = getSheet_('GROUPS');
  if (g) {
    var c = sh.getRange(g.row, 3); c.setNumberFormat('@'); c.setValue(g.members.concat([newId]).join(','));
    return;
  }
  var taken = readGroups_().map(function (x) { return x.name.toLowerCase(); });
  var base = ((CTX.name || CTX.username || 'My') + ' group').slice(0, 36), name = base, n = 2;
  while (taken.indexOf(name.toLowerCase()) >= 0) name = base + ' ' + (n++);
  var gid = 'GR' + Utilities.getUuid().replace(/-/g, '').slice(0, 6);
  var r2 = sh.getRange(sh.getLastRow() + 1, 1, 1, 4);
  r2.setNumberFormat('@');
  r2.setValues([[gid, name, CTX.uid + ',' + newId, nowStr_()]]);
  adoptData_(CTX.uid, gid);
}
// Column 13 (M) of the Users sheet holds each user's dashboard icon (a short key such as "boy" or "girl").
function ensureAvatarCol_(sh) {
  if (sh.getMaxColumns() < 15) sh.insertColumnsAfter(sh.getMaxColumns(), 15 - sh.getMaxColumns());
  if (!String(sh.getRange(1, 13).getValue() || '').trim()) sh.getRange(1, 13).setValue('Avatar (icon)');
  if (!String(sh.getRange(1, 14).getValue() || '').trim()) sh.getRange(1, 14).setValue('Created By (user ID)');
  if (!String(sh.getRange(1, 15).getValue() || '').trim()) sh.getRange(1, 15).setValue('Can see in Chat (user IDs)');
}
function setAvatar_(req) {
  var id = String(req.id || '').trim(), av = String(req.avatar || '').trim();
  if (av && !/^[a-z]{2,12}$/.test(av)) fail_('Invalid icon.');
  if (id === 'ADMIN') {
    if (!CTX.primary) fail_('Only the main admin can change the main admin\'s icon.', 'PERM');
    PropertiesService.getScriptProperties().setProperty('AVATAR_ADMIN', av);
    return listUsers_();
  }
  var u = readUsers_().filter(function (x) { return x.id === id; })[0];
  if (!u) fail_('User not found. Please refresh.');
  if (u.role === 'admin' && !CTX.primary && u.id !== CTX.uid) fail_('Only the main admin can change another admin.', 'PERM');
  if (u.id !== CTX.uid) needTeam_(u);
  var sh = getSheet_('USERS');
  ensureAvatarCol_(sh);
  var c = sh.getRange(u.row, 13); c.setNumberFormat('@'); c.setValue(av);
  return listUsers_();
}
function deleteUser_(req) {
  var id = String(req.id || '').trim();
  if (id === 'ADMIN') fail_('The main admin cannot be deleted.');
  if (id === CTX.uid) fail_('You cannot delete your own account.');
  var u = readUsers_().filter(function (x) { return x.id === id; })[0];
  if (!u) fail_('User not found. Please refresh.');
  if (u.role === 'admin' && !CTX.primary) fail_('Only the main admin can delete another admin.', 'PERM');
  needTeam_(u);
  var othersSee = readUsers_().filter(function (o) { return o.id !== id && o.see.indexOf(id) >= 0; });
  getSheet_('USERS').deleteRow(u.row);          // their data rows stay in the sheets (tagged with the old id)
  othersSee.forEach(function (o) {              // rows below the deleted one moved up by one
    var row = o.row > u.row ? o.row - 1 : o.row, c = getSheet_('USERS').getRange(row, 15);
    c.setNumberFormat('@'); c.setValue(o.see.filter(function (x) { return x !== id; }).join(','));
  });
  chatGroupDropUser_(id);
  readGroups_().forEach(function (g) {          // take the deleted user out of any group
    if (g.members.indexOf(id) >= 0) getSheet_('GROUPS').getRange(g.row, 3).setValue(g.members.filter(function (m) { return m !== id; }).join(','));
  });
  return listUsers_();
}
function kickUser_(req) {
  var id = String(req.id || '').trim();
  if (id === 'ADMIN') fail_('Use "Update login" to sign out the main admin everywhere.');
  var u = readUsers_().filter(function (x) { return x.id === id; })[0];
  if (!u) fail_('User not found. Please refresh.');
  if (u.role === 'admin' && !CTX.primary) fail_('Only the main admin can sign out another admin.', 'PERM');
  needTeam_(u);
  bumpVersion_(id);
  return { ok: true };
}

// ---------- GROUPS (admins) ----------
// A group = 2 or more users who share ONE set of data (attendance, expenses, work, passwords, links, categories, employees).
// Their rows are tagged with the GROUP id instead of the user id, so whatever one member changes the others see too.
function readGroups_() {
  var sh = getSheet_('GROUPS'), last = sh.getLastRow(), out = [];
  if (last < 2) return out;
  sh.getRange(2, 1, last - 1, 4).getValues().forEach(function (r, i) {
    var id = String(r[0]).trim();
    if (!id) return;
    out.push({ id: id, name: String(r[1] || ''), created: tsStr_(r[3]), row: i + 2,
      members: String(r[2] || '').split(',').map(function (x) { return x.trim(); }).filter(Boolean) });
  });
  return out;
}
function groupOf_(uid) {
  if (!uid || uid === 'ADMIN') return null;
  return readGroups_().filter(function (g) { return g.members.indexOf(uid) >= 0; })[0] || null;
}
function memberNames_(g, users) {
  return g.members.map(function (id) {
    var u = users.filter(function (x) { return x.id === id; })[0];
    return u ? (u.name || u.username) : '';
  }).filter(Boolean);
}
function groupInfo_(g) { return { id: g.id, name: g.name, members: memberNames_(g, readUsers_()) }; }
function groupInTeam_(g) {
  if (CTX.primary) return true;
  var m = teamMap_(); return g.members.every(function (x) { return m[x]; });
}
function listGroups_() {
  var users = readUsers_();
  return { ok: true, groups: readGroups_().filter(groupInTeam_).map(function (g) {
    return { id: g.id, name: g.name, members: g.members, memberNames: memberNames_(g, users), created: g.created };
  }) };
}
// moves every row owned by `fromId` to the group, so the group starts with that person's existing data
function adoptData_(fromId, toOwner) {
  [['EMP', 7], ['EXP', 6], ['WORK', 8], ['PW', 5], ['LINK', 5], ['DEV', 5], ['LIC', 8], ['RACK', 10], ['RACKCFG', 4], ['LGA', 6], ['LGE', 7], ['CAT', 3], ['TT', 4]].forEach(function (p) {
    var sh = ownedSheet_(p[0], p[1]), last = sh.getLastRow();
    if (last < 2) return;
    var rng = sh.getRange(2, p[1], last - 1, 1), changed = false;
    var vals = rng.getValues().map(function (r) {
      if (String(r[0]).trim() === fromId) { changed = true; return [toOwner]; }
      return r;
    });
    if (changed) rng.setValues(vals);
  });
}
function saveGroup_(req) {
  var groups = readGroups_(), users = readUsers_();
  var id = String(req.id || '').trim(), cur = null;
  if (id) {
    cur = groups.filter(function (g) { return g.id === id; })[0];
    if (!cur) fail_('Group not found. Please refresh.');
    if (!groupInTeam_(cur)) fail_('You can only manage groups of the users you created.', 'PERM');
  }
  var name = String(req.name || '').trim().slice(0, 40);
  if (!name) fail_('Group name is required.');
  if (groups.some(function (g) { return (!cur || g.id !== cur.id) && g.name.toLowerCase() === name.toLowerCase(); })) fail_('A group with that name already exists.');
  var ids = [];
  (Array.isArray(req.members) ? req.members : []).forEach(function (m) { m = String(m).trim(); if (m && ids.indexOf(m) < 0) ids.push(m); });
  if (ids.length < 2) fail_('Select at least 2 users for a group.');
  if (!CTX.primary) { var tm = teamMap_(); ids.forEach(function (m) { if (!tm[m]) fail_('You can only group the users you created.', 'PERM'); }); }
  ids.forEach(function (m) {
    var u = users.filter(function (x) { return x.id === m; })[0];
    if (!u) fail_('One of the selected users was not found. Please refresh.');
    groups.forEach(function (g) {
      if ((!cur || g.id !== cur.id) && g.members.indexOf(m) >= 0) fail_((u.name || u.username) + ' is already in the group “' + g.name + '”.');
    });
  });
  var sh = getSheet_('GROUPS');
  if (cur) {
    var rng = sh.getRange(cur.row, 2, 1, 2);
    rng.setNumberFormat('@');
    rng.setValues([[name, ids.join(',')]]);
  } else {
    var adopt = String(req.adoptFrom || '').trim();
    if (adopt && ids.indexOf(adopt) < 0) fail_('Choose the data owner from the selected members.');
    var gid = 'GR' + Utilities.getUuid().replace(/-/g, '').slice(0, 6);
    var r2 = sh.getRange(sh.getLastRow() + 1, 1, 1, 4);
    r2.setNumberFormat('@');
    r2.setValues([[gid, name, ids.join(','), nowStr_()]]);
    if (adopt) adoptData_(adopt, gid);
  }
  return listGroups_();
}
function deleteGroup_(req) {
  var id = String(req.id || '').trim();
  var g = readGroups_().filter(function (x) { return x.id === id; })[0];
  if (!g) fail_('Group not found. Please refresh.');
  if (!groupInTeam_(g)) fail_('You can only manage groups of the users you created.', 'PERM');
  getSheet_('GROUPS').deleteRow(g.row);          // the group's data rows stay in the sheets (tagged with the group id)
  return listGroups_();
}

// ---------- SHEETS ----------
function getSheet_(k) {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sheets = ss.getSheets();
  var keys = SHEET_KEYS[k];
  for (var i = 0; i < keys.length; i++) {
    for (var j = 0; j < sheets.length; j++) {
      if (sheets[j].getName().toLowerCase().indexOf(keys[i]) !== -1) return sheets[j];
    }
  }
  return createSheet_(k);
}

// Makes sure the sheet has its "Owner" column (older sheets get it added automatically)
function ownedSheet_(k, col) {
  var sh = getSheet_(k);
  if (sh.getMaxColumns() < col) sh.insertColumnsAfter(sh.getMaxColumns(), col - sh.getMaxColumns());
  if (sh.getLastColumn() < col) { var c = sh.getRange(1, col); c.setValue('Owner'); c.setFontWeight('bold'); }
  return sh;
}

function createSheet_(k) {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sh = ss.insertSheet(SHEET_NAMES[k]);
  var r;
  if (k === 'SET') {
    r = [['Setting', 'Value'],
      ['Employee Name', ''], ['Designation', ''], ['Monthly Salary', 0],
      ['Year', new Date().getFullYear()], ['Currency Symbol', '₹'],
      ['Salary Days Basis (0 = actual days in month)', 0],
      ['Username', ''], ['Password', ''], ['', ''],
      ['Status Codes (dropdown options)', '']];
    sh.getRange(1, 1, r.length, 2).setValues(r);
    var t = [['Code', 'Label', 'Paid Factor (1 = full, 0.5 = half, 0 = unpaid)', 'Color']];
    DEFAULT_STATUSES.forEach(function (x) { t.push([x.code, x.label, x.factor, x.color]); });
    sh.getRange(r.length + 1, 1, t.length, 4).setValues(t);
  } else if (k === 'ATT') {
    fillAttSheet_(sh);
  } else if (k === 'EMP') {
    sh.getRange(1, 1, 1, 7).setValues([['ID', 'Name', 'Designation', 'Monthly Salary', 'Salary Days Basis (0 = actual days)', 'Attendance Sheet', 'Owner']]);
    sh.getRange('A:C').setNumberFormat('@');
    sh.getRange('F:F').setNumberFormat('@');
  } else if (k === 'EXP') {
    sh.getRange(1, 1, 1, 6).setValues([['Date', 'Category', 'Amount', 'Note', 'ID', 'Owner']]);
    sh.getRange('A:A').setNumberFormat('@');
  } else if (k === 'WORK') {
    sh.getRange(1, 1, 1, 8).setValues([['Date', 'Name', 'Product Name', 'Product Number', 'Sticker', 'Description', 'ID', 'Owner']]);
    sh.getRange('A:H').setNumberFormat('@');
    sh.setFrozenRows(1);
  } else if (k === 'PW') {
    sh.getRange(1, 1, 1, 5).setValues([['Website URL', 'User ID', 'Password', 'ID', 'Owner']]);
    sh.getRange('A:E').setNumberFormat('@');
    sh.setFrozenRows(1);
  } else if (k === 'DEV') {
    sh.getRange(1, 1, 1, 7).setValues([['Kind (D = device, N = note)', 'Device name / Note title', 'Note text', 'ID', 'Owner', 'Device ID (notes only)', 'Updated (ms)']]);
    sh.getRange('A:G').setNumberFormat('@');
    sh.setFrozenRows(1);
  } else if (k === 'LINK') {
    sh.getRange(1, 1, 1, 5).setValues([['Name', 'Type', 'Link', 'ID', 'Owner']]);
    sh.getRange('A:E').setNumberFormat('@');
    sh.setFrozenRows(1);
  } else if (k === 'CAT') {
    var c = [['Category Name', 'Type', 'Owner']].concat(DEFAULT_CATS.map(function (x) { return [x[0], x[1], 'ADMIN']; }));
    sh.getRange(1, 1, c.length, 3).setValues(c);
  } else if (k === 'TT') {
    sh.getRange(1, 1, 1, 4).setValues([['Type (Category / Day)', 'Key (category name / date)', 'Value (time slots as JSON)', 'Owner']]);
    sh.getRange('A:D').setNumberFormat('@');
    sh.setFrozenRows(1);
  } else if (k === 'CHAT') {
    sh.getRange(1, 1, 1, 10).setValues([['ID', 'Time (ms)', 'From (user ID)', 'To (user ID)', 'Message', 'Sent at', 'Reply to (JSON)', 'Edited at (ms)', 'Reactions (JSON)', 'Reacted at (ms)']]);
    sh.getRange('A:A').setNumberFormat('@'); sh.getRange('C:G').setNumberFormat('@'); sh.getRange('B:B').setNumberFormat('0');
    sh.setFrozenRows(1);
  } else if (k === 'HIST') {
    sh.getRange(1, 1, 1, 9).setValues([['Change ID', 'Time (ms)', 'Time', 'User ID', 'User name', 'Action', 'Detail', 'Changes (JSON)', 'Restored']]);
    sh.getRange('A:I').setNumberFormat('@'); sh.setFrozenRows(1);
  } else if (k === 'TRASH') {
    sh.getRange(1, 1, 1, 12).setValues([['Trash ID', 'Deleted at (ms)', 'Deleted by (user ID)', 'Deleted by (name)', 'From (user ID)', 'From (name)', 'To (user ID / group)', 'To (name)', 'Message', 'Sent at (ms)', 'Sent at', 'Original message ID']]);
    sh.getRange('A:L').setNumberFormat('@'); sh.getRange('B:B').setNumberFormat('0'); sh.getRange('J:J').setNumberFormat('0');
    sh.setFrozenRows(1);
  } else if (k === 'ARCH') {
    sh.getRange(1, 1, 1, 4).setValues([['Day (yyyy-MM-dd)', 'Messages (JSON: [time ms, from, to, text])', 'Count', 'Saved at (ms)']]);
    sh.getRange('A:D').setNumberFormat('@');
    sh.setFrozenRows(1);
  } else if (k === 'CGRP') {
    sh.getRange(1, 1, 1, 5).setValues([['ID', 'Group name', 'Member user IDs (comma separated)', 'Created by (user ID)', 'Created']]);
    sh.getRange('A:E').setNumberFormat('@');
    sh.setFrozenRows(1);
  } else if (k === 'USERS') {
    sh.getRange(1, 1, 1, 15).setValues([['ID', 'Username', 'Password', 'Role (admin / user)', 'Display Name', 'Recovery E-mail', 'Active (Yes / No)',
      'Permissions (JSON)', 'Location required (Yes / No)', 'Created', 'Last Login', 'Payment due until', 'Avatar (icon)', 'Created By (user ID)', 'Can see in Chat (user IDs)']]);
    sh.getRange('A:O').setNumberFormat('@');
    sh.setFrozenRows(1);
  } else if (k === 'GROUPS') {
    sh.getRange(1, 1, 1, 4).setValues([['ID', 'Group name', 'Member user IDs (comma separated)', 'Created']]);
    sh.getRange('A:D').setNumberFormat('@');
    sh.setFrozenRows(1);
  } else if (k === 'LOG') {
    sh.getRange(1, 1, 1, 19).setValues([['Time', 'User ID', 'Username', 'Name', 'Result', 'Reason', 'Latitude', 'Longitude', 'Accuracy (m)',
      'Location source', 'Map link', 'Device', 'Browser', 'OS', 'Screen', 'Timezone', 'IP address', 'Place (from IP)', 'Device ID']]);
    sh.getRange('A:S').setNumberFormat('@');
    sh.setFrozenRows(1);
  } else if (k === 'ACT') {
    sh.getRange(1, 1, 1, 6).setValues([['Time', 'User ID', 'Username', 'Name', 'Action', 'Details']]);
    sh.getRange('A:F').setNumberFormat('@');
    sh.setFrozenRows(1);
  } else if (k === 'LPH') {
    // Taken only after a WRONG username/password is typed on the login screen (both front + back camera),
    // with the person's on-screen consent notice shown first. Never taken on a successful sign-in.
    sh.getRange(1, 1, 1, 5).setValues([['Time', 'Username tried', 'Reason', 'Front camera (base64 image)', 'Back camera (base64 image)']]);
    sh.getRange('A:C').setNumberFormat('@');
    sh.setFrozenRows(1);
  } else if (k === 'VCS') {
    sh.getRange(1, 1, 1, 12).setValues([['ID', 'Complaint', 'Details', 'Logged By ID', 'Logged By', 'Logged At', 'Assigned To ID', 'Assigned To', 'Status', 'Updated At', 'Updated By', 'Updates']]);
    sh.getRange('A:L').setNumberFormat('@');
    sh.setFrozenRows(1);
  } else if (k === 'RACK') {
    sh.getRange(1, 1, 1, 11).setValues([['Rack (1-100)', 'Row (a, b, c...)', 'Item Name', 'INS Number', 'Qty (old)', 'Unit (old)', 'Note', 'Updated', 'ID', 'Owner', 'Category']]);
    sh.getRange('A:K').setNumberFormat('@');
    sh.setFrozenRows(1);
    sh.hideColumns(5, 2);                       // the number now lives in one column per category (from column L on)
  } else if (k === 'LGA') {
    sh.getRange(1, 1, 1, 6).setValues([['ID', 'Account name', 'Type (FD / Person / Bank / Other)', 'Note', 'Opening balance (+ = Dr, - = Cr)', 'Owner']]);
    sh.getRange('A:D').setNumberFormat('@');
    sh.setFrozenRows(1);
  } else if (k === 'LGE') {
    sh.getRange(1, 1, 1, 7).setValues([['Date', 'From (ME or account ID)', 'To (ME or account ID)', 'Amount', 'Note', 'ID', 'Owner']]);
    sh.getRange('A:C').setNumberFormat('@');
    sh.getRange('E:G').setNumberFormat('@');
    sh.setFrozenRows(1);
  } else if (k === 'RACKCFG') {
    sh.getRange(1, 1, 1, 4).setValues([['Type (Rows / Cats)', 'Key (rack number or *)', 'Value (JSON list)', 'Owner']]);
    sh.getRange('A:D').setNumberFormat('@');
    sh.setFrozenRows(1);
  } else if (k === 'LIC') {
    sh.getRange(1, 1, 1, 9).setValues([['Customer Name', 'Policy Number', 'Amount', 'Start Date', 'End Date', 'Premium Frequency', 'ID', 'Owner', 'Renewal Due Date']]);
    sh.getRange('A:I').setNumberFormat('@');
    sh.setFrozenRows(1);
  }
  sh.getRange(1, 1, 1, sh.getLastColumn()).setFontWeight('bold');
  return sh;
}

function fillAttSheet_(sh) {
  var hdr = ['Month'];
  for (var d = 1; d <= 31; d++) hdr.push(d);
  hdr = hdr.concat(['Days', 'Present', 'Absent', 'Week Off']);
  sh.getRange(1, 1, 1, hdr.length).setValues([hdr]);
  var y = new Date().getFullYear();
  try { var yy = Number(readSettings_().values.year); if (yy > 1900) y = yy; } catch (e) {}
  for (var m = 0; m < 12; m++) {
    var row = m + 2;
    sh.getRange(row, 1).setValue(MONTHS[m]);
    sh.getRange(row, 33).setValue(new Date(y, m + 1, 0).getDate());
    sh.getRange(row, 34).setFormula('=COUNTIF(B' + row + ':AF' + row + ',"P")');
    sh.getRange(row, 35).setFormula('=COUNTIF(B' + row + ':AF' + row + ',"A")');
    sh.getRange(row, 36).setFormula('=COUNTIF(B' + row + ':AF' + row + ',"W")');
  }
  sh.getRange(1, 1, 1, hdr.length).setFontWeight('bold');
}

// ---------- SETTINGS ----------
function readSettings_() {
  var sh = getSheet_('SET');
  var data = sh.getDataRange().getValues();
  var values = {}, rows = {}, statusHeader = -1, i, f;
  for (i = 0; i < data.length; i++) {
    var label = String(data[i][0]).trim();
    if (label.toLowerCase() === 'code') { statusHeader = i; break; }
    if (!label) continue;
    for (var j = 0; j < SETTING_FIELDS.length; j++) {
      f = SETTING_FIELDS[j];
      if (!(f.key in rows) && f.re.test(label)) { rows[f.key] = i + 1; values[f.key] = data[i][1]; }
    }
  }
  var statuses = [];
  if (statusHeader >= 0) {
    for (i = statusHeader + 1; i < data.length; i++) {
      var code = String(data[i][0]).trim();
      if (!code) break;
      var fac = Number(data[i][2]);
      statuses.push({ code: code.toUpperCase(), label: String(data[i][1]), factor: isNaN(fac) ? 0 : fac,
        color: String(data[i][3] || '#e2e8f0'), row: i + 1 });
    }
  }
  if (!statuses.length) statuses = DEFAULT_STATUSES.map(function (x) { return { code: x.code, label: x.label, factor: x.factor, color: x.color }; });
  return { sh: sh, values: values, rows: rows, statuses: statuses };
}

function writeSetting_(key, value) {
  var s = readSettings_();
  var sh = s.sh;
  var f = SETTING_FIELDS.filter(function (x) { return x.key === key; })[0];
  var isText = (key === 'name' || key === 'designation' || key === 'username' || key === 'password' || key === 'currency' || key === 'appName' || key === 'email');
  if (s.rows[key]) {
    var cell = sh.getRange(s.rows[key], 2);
    if (isText) cell.setNumberFormat('@');
    cell.setValue(value);
    return;
  }
  var data = sh.getDataRange().getValues();
  var at = -1;
  for (var i = 0; i < data.length; i++) {
    var l = String(data[i][0]).trim();
    if (/^status codes/i.test(l) || l.toLowerCase() === 'code') { at = i + 1; break; }
  }
  if (at === -1) { sh.appendRow([f.label, value]); return; }
  sh.insertRowBefore(at);
  var c2 = sh.getRange(at, 2);
  if (isText) c2.setNumberFormat('@');
  sh.getRange(at, 1, 1, 2).setValues([[f.label, value]]);
}

function publicSettings_(s) {
  var v = s.values;
  var y = Number(v.year);
  return {
    name: String(v.name || ''),
    designation: String(v.designation || ''),
    salary: Number(v.salary) || 0,
    year: y > 1900 ? y : new Date().getFullYear(),
    currency: String(v.currency || '₹'),
    basis: Number(v.basis) || 0,
    appName: String(v.appName || '').trim(),
    email: String(v.email || '').trim(),
    username: String(v.username || '')
  };
}

// What the signed-in person is allowed to see of the global settings
function settingsView_(s) {
  var out = publicSettings_(s || readSettings_());
  if (!CTX.primary) { out.username = CTX.username; out.name = CTX.name; }
  if (CTX.role !== 'admin') { out.email = ''; out.designation = ''; out.salary = 0; out.basis = 0; }
  return out;
}

// ---------- LOGIN PAGE DESIGN (Settings > Login page; admin only) ----------
// cfg = JSON text of every text / colour / size choice; hero + logo = small data-URL pictures ('' = back to the default picture).
function saveLoginCfg_(req) {
  var P = PropertiesService.getScriptProperties();
  var cfg = String(req.cfg || '{}');
  if (cfg.length > 20000) fail_('The design is too large. Shorten some texts.');
  try { JSON.parse(cfg); } catch (e) { fail_('The design data is not valid.'); }
  P.setProperty('LOGIN_CFG', cfg);
  var changed = false;
  ['hero', 'logo'].forEach(function (k) {
    if (req[k] === undefined || req[k] === null) return;          // not sent = keep the current picture
    var v = String(req[k]);
    if (v && !/^data:image\/(png|jpe?g|webp|gif);base64,[A-Za-z0-9+\/=]+$/.test(v)) fail_('That picture is not valid.');
    if (v.length > 60000) fail_('That picture is too big.');
    P.setProperty('LOGIN_IMG_' + k.toUpperCase(), v);
    changed = true;
  });
  var ver = P.getProperty('LOGIN_IMGV') || '';
  if (changed) { ver = String(new Date().getTime()); P.setProperty('LOGIN_IMGV', ver); }
  return { ok: true, loginImgv: ver };
}

// ---------- DNS LOCK (Settings > DNS lock; admin only): which menu options need AdGuard / the owner's DNS. One setting for every phone. ----------
function saveDnsGate_(req) {
  var j = String(req.cfg || '');
  if (j.length > 4000) fail_('The DNS lock data is too large.');
  var o; try { o = JSON.parse(j); if (!o || typeof o !== 'object' || Array.isArray(o)) throw 0; } catch (e) { fail_('The DNS lock data is not valid.'); }
  PropertiesService.getScriptProperties().setProperty('DNS_GATE', j);
  return { ok: true };
}

// The design (colours, layout, menu, bottom bar) is ONE for everybody. Only an admin, or a user the admin ticked "Can change theme & customisation", may change it.
function saveTheme_(req) {
  if (CTX.role !== 'admin' && !(CTX.perms && CTX.perms.theme)) fail_('You do not have permission to change the theme. Ask your admin.', 'PERM');
  var j = String(req.theme || '');
  if (j.length > 30000) fail_('The design is too large.');
  try { var o = JSON.parse(j); if (!o || typeof o !== 'object') throw 0; } catch (e) { fail_('The design data is not valid.'); }
  PropertiesService.getScriptProperties().setProperty('GLOBAL_THEME', j);
  return { ok: true };
}

// ---- Records tab (Recharge / Petrol / expiry): each user's own records in one property REC_<uid> (JSON: items, fuel, wa, alerts, alertAt) ----
function recGet_(req) {
  return { ok: true, data: String(PropertiesService.getScriptProperties().getProperty('REC_' + CTX.uid) || '') };
}
function recSave_(req) {
  if (CTX.viewing) fail_('Not allowed.', 'PERM');
  var j = String(req.data || '');
  if (j.length > 40000) fail_('Too many records.');
  try { var o = JSON.parse(j); if (!o || typeof o !== 'object' || Array.isArray(o)) throw 0; } catch (e) { fail_('The records data is not valid.'); }
  PropertiesService.getScriptProperties().setProperty('REC_' + CTX.uid, j);
  return { ok: true };
}

// ---- Stock Count tab: each user's own counters (JSON: {v, items:[[name, qty], ...]}), saved in STK_<uid>. ----
function stkGet_(req) {
  return { ok: true, data: String(PropertiesService.getScriptProperties().getProperty('STK_' + CTX.uid) || '') };
}
function stkSave_(req) {
  if (CTX.viewing) fail_('Not allowed.', 'PERM');
  var j = String(req.data || '');
  if (j.length > 45000) fail_('Too many stock items.');
  try { var o = JSON.parse(j); if (!o || typeof o !== 'object' || Array.isArray(o)) throw 0; } catch (e) { fail_('The stock data is not valid.'); }
  PropertiesService.getScriptProperties().setProperty('STK_' + CTX.uid, j);
  return { ok: true };
}

// ---- Catalog tab (INS number, Pic / Inner / Box / Carton, with & without scheme): each user's own catalog (JSON: items, fields).
// Saved in CAT_<uid> and, when big, CAT_<uid>_2 ... _5 (one Sheet cell holds at most 50,000 characters, so it is split in 45,000-character parts). ----
function catGet_(req) {
  var P = PropertiesService.getScriptProperties(), out = String(P.getProperty('CAT_' + CTX.uid) || '');
  for (var i = 2; i <= 5 && out; i++) { var part = String(P.getProperty('CAT_' + CTX.uid + '_' + i) || ''); if (!part) break; out += part; }
  return { ok: true, data: out };
}
function catSave_(req) {
  if (CTX.viewing) fail_('Not allowed.', 'PERM');
  var j = String(req.data || ''), SZ = 45000;
  if (j.length > SZ * 5) fail_('Too many catalog entries.');
  try { var o = JSON.parse(j); if (!o || typeof o !== 'object' || Array.isArray(o)) throw 0; } catch (e) { fail_('The catalog data is not valid.'); }
  var P = PropertiesService.getScriptProperties();
  for (var i = 1; i <= 5; i++) P.setProperty('CAT_' + CTX.uid + (i === 1 ? '' : '_' + i), j.slice((i - 1) * SZ, i * SZ));
  return { ok: true };
}

// Catalog product photos: thumbnail in CATT_<uid>_<entryId>, the bigger picture in CATF_<uid>_<entryId>_1..4 (same sizes as the Work / LIC pictures).
function catPid_(req) { var id = String(req.id || ''); if (!/^[A-Za-z0-9]{1,60}$/.test(id)) fail_('Invalid entry.'); return id; }
function catPicSave_(req) {
  if (CTX.viewing) fail_('Not allowed.', 'PERM');
  var id = catPid_(req), P = PropertiesService.getScriptProperties(), base = CTX.uid + '_' + id, i;
  if (req.picClear === true || req.picClear === 'true') {
    P.setProperty('CATT_' + base, '');
    for (i = 1; i <= PIC_CHUNKS; i++) P.setProperty('CATF_' + base + '_' + i, '');
    return { ok: true };
  }
  var pin = picIn_(req); if (!pin) fail_('No picture received.');
  P.setProperty('CATT_' + base, pin.thumb);
  for (i = 0; i < PIC_CHUNKS; i++) P.setProperty('CATF_' + base + '_' + (i + 1), pin.full.slice(i * PIC_FULL_MAX, (i + 1) * PIC_FULL_MAX));
  return { ok: true };
}
function catPicThumbs_(req) {
  var all = PropertiesService.getScriptProperties().getProperties(), pre = 'CATT_' + CTX.uid + '_', out = {};
  for (var k in all) if (k.indexOf(pre) === 0 && all[k]) out[k.slice(pre.length)] = all[k];
  return { ok: true, thumbs: out };
}
function catPicGet_(req) {
  var id = catPid_(req), P = PropertiesService.getScriptProperties(), full = '';
  for (var i = 1; i <= PIC_CHUNKS; i++) full += String(P.getProperty('CATF_' + CTX.uid + '_' + id + '_' + i) || '');
  return { ok: true, pic: full };
}

// Each user's own placement of menu options (Bar / More / Profile / Left / Right) - private to that user, same after every login.
// ---- Everyday Task tab: each user's own tasks (EVT_<uid>) and day-by-day Yes/No record (EVH_<uid>_<YYYYMM>) ----
function evGet_(req) {
  var P = PropertiesService.getScriptProperties(), out = { ok: true, tasks: String(P.getProperty('EVT_' + CTX.uid) || ''), hist: {} };
  var ms = (req.months || []).slice(0, 14);
  for (var i = 0; i < ms.length; i++) {
    var m = String(ms[i]);
    if (/^\d{6}$/.test(m)) out.hist[m] = String(P.getProperty('EVH_' + CTX.uid + '_' + m) || '');
  }
  return out;
}
function evSaveTasks_(req) {
  if (CTX.viewing) fail_('Not allowed.', 'PERM');
  var j = String(req.tasks || '');
  if (j.length > 40000) fail_('Too many tasks.');
  try { var o = JSON.parse(j); if (!Array.isArray(o)) throw 0; } catch (e) { fail_('The task data is not valid.'); }
  PropertiesService.getScriptProperties().setProperty('EVT_' + CTX.uid, j);
  return { ok: true };
}
function evMark_(req) {
  if (CTX.viewing) fail_('Not allowed.', 'PERM');
  var date = String(req.date || ''), id = String(req.id || ''), v = String(req.v || '');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^[A-Za-z0-9_-]{1,24}$/.test(id) || (v !== 'Y' && v !== 'N' && v !== '')) fail_('Invalid entry.');
  var P = PropertiesService.getScriptProperties(), key = 'EVH_' + CTX.uid + '_' + date.slice(0, 4) + date.slice(5, 7), o = {};
  try { o = JSON.parse(P.getProperty(key) || '{}') || {}; } catch (e) { o = {}; }
  if (!o[date]) o[date] = {};
  if (v) o[date][id] = v; else delete o[date][id];
  if (!Object.keys(o[date]).length) delete o[date];
  var s = JSON.stringify(o);
  if (s.length > 45000) fail_('This month has too many entries.');
  P.setProperty(key, s);
  return { ok: true };
}

function saveMyMenu_(req) {
  if (CTX.viewing) fail_('Not allowed.', 'PERM');
  var j = String(req.menu || '');
  if (j.length > 6000) fail_('The menu data is too large.');
  try { var o = JSON.parse(j); if (!o || typeof o !== 'object') throw 0; } catch (e) { fail_('The menu data is not valid.'); }
  PropertiesService.getScriptProperties().setProperty('MYMENU_' + CTX.uid, j);
  return { ok: true };
}

function saveSettings_(req) {
  var yr = Number(req.year);
  if (!(yr >= 2000 && yr <= 2100)) fail_('Enter a valid year.');
  var email = String(req.email || '').trim();
  if (email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) fail_('Enter a valid e-mail address.');
  writeSetting_('year', yr);
  writeSetting_('currency', String(req.currency || '₹').trim() || '₹');
  writeSetting_('appName', String(req.appName || '').trim().slice(0, 30));
  writeSetting_('email', email);
  return { ok: true, settings: settingsView_() };
}

// ---------- EMPLOYEES ----------
function seedEmployee_(sh) {
  if (CTX.owner === 'ADMIN') {
    var v = readSettings_().values;
    var sal = Number(v.salary), b = Number(v.basis);
    sh.appendRow(['E1', String(v.name || ''), String(v.designation || ''), isNaN(sal) ? 0 : sal, isNaN(b) ? 0 : b, getSheet_('ATT').getName(), 'ADMIN']);
    return;
  }
  // a new user gets one employee (themselves) with its own attendance register
  var u = getAccount_(CTX.owner) || (CTX.group ? { name: CTX.group.name, username: '' } : { name: '', username: '' });
  var id = 'E' + Utilities.getUuid().replace(/-/g, '').slice(0, 5), nm = 'Att-' + id;
  fillAttSheet_(SpreadsheetApp.getActiveSpreadsheet().insertSheet(nm));
  sh.appendRow([id, u.name || u.username, '', 0, 0, nm, CTX.owner]);
}
function readEmployees_(all) {
  var sh = ownedSheet_('EMP', 7);
  var last = sh.getLastRow();
  var out = [];
  if (last >= 2) {
    sh.getRange(2, 1, last - 1, 7).getValues().forEach(function (r, i) {
      var id = String(r[0]).trim();
      if (!id) return;
      if (!all && ownerOf_(r[6]) !== CTX.owner) return;          // only this person's employees (all = every user's, used internally)
      var sal = Number(r[3]), b = Number(r[4]);
      out.push({ id: id, name: String(r[1]), designation: String(r[2]), salary: isNaN(sal) ? 0 : sal,
        basis: isNaN(b) ? 0 : b, sheet: String(r[5]).trim(), row: i + 2 });
    });
  }
  if (!out.length && !all) { seedEmployee_(sh); return readEmployees_(); }   // first run for this person
  return out;
}
function cleanEmps_(list) {
  return list.map(function (e) { return { id: e.id, name: e.name, designation: e.designation, salary: e.salary, basis: e.basis }; });
}
function validEmp_(req) {
  var name = String(req.name || '').trim().slice(0, 60);
  if (!name) fail_('Employee name is required.');
  var sal = Number(req.salary), b = Number(req.basis || 0);
  if (isNaN(sal) || sal < 0) fail_('Monthly salary must be 0 or more.');
  if (isNaN(b) || b < 0 || b > 31) fail_('Salary days basis must be between 0 and 31.');
  return { name: name, designation: String(req.designation || '').trim().slice(0, 60), salary: sal, basis: b };
}
function empSheet_(emp) {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sh = emp.sheet ? ss.getSheetByName(emp.sheet) : null;
  if (sh) return sh;
  var name = emp.sheet || ('Att-' + emp.id);
  sh = ss.insertSheet(name);
  fillAttSheet_(sh);
  return sh;
}
function findEmp_(id) {
  var e = readEmployees_().filter(function (x) { return x.id === String(id || ''); })[0];
  if (!e) fail_('Employee not found. Please refresh.');
  return e;
}
// Settings sheet always mirrors the FIRST employee (keeps the sheet and old data consistent)
function syncPrimary_() {
  if (CTX.owner !== 'ADMIN') return;               // only the main admin's first employee mirrors into Settings
  var p = readEmployees_()[0];
  if (!p) return;
  writeSetting_('name', p.name); writeSetting_('designation', p.designation);
  writeSetting_('salary', p.salary); writeSetting_('basis', p.basis);
}
function empReply_() {
  return { ok: true, employees: cleanEmps_(readEmployees_()), settings: settingsView_() };
}
function addEmployee_(req) {
  var x = validEmp_(req);
  var list = readEmployees_();
  if (list.length >= 50) fail_('Employee limit (50) reached.');
  var id = 'E' + Utilities.getUuid().replace(/-/g, '').slice(0, 5);
  var sheetName = 'Att-' + id;
  var sh = SpreadsheetApp.getActiveSpreadsheet().insertSheet(sheetName);
  fillAttSheet_(sh);
  ownedSheet_('EMP', 7).appendRow([id, x.name, x.designation, x.salary, x.basis, sheetName, CTX.owner]);
  var r = empReply_(); r.id = id;
  return r;
}
function updateEmployee_(req) {
  var x = validEmp_(req), e = findEmp_(req.id);
  ownedSheet_('EMP', 7).getRange(e.row, 2, 1, 4).setValues([[x.name, x.designation, x.salary, x.basis]]);
  syncPrimary_();
  return empReply_();
}
function deleteEmployee_(req) {
  var list = readEmployees_();
  if (list.length < 2) fail_('At least one employee must remain.');
  var e = findEmp_(req.id);
  var sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(e.sheet);
  if (sh) {
    if (/^Att-/.test(e.sheet)) SpreadsheetApp.getActiveSpreadsheet().deleteSheet(sh);
    else {                                           // the original register: just clear the day cells
      var a = attendanceMap_(sh), cols = Object.keys(a.dayCol).map(function (k) { return a.dayCol[k]; });
      var c1 = Math.min.apply(null, cols), c2 = Math.max.apply(null, cols);
      Object.keys(a.rows).forEach(function (m) { sh.getRange(a.rows[m], c1, 1, c2 - c1 + 1).clearContent(); });
    }
  }
  ownedSheet_('EMP', 7).deleteRow(e.row);
  syncPrimary_();
  return empReply_();
}

function saveStatuses_(req) {
  var s = readSettings_();
  var list = req.statuses || [];
  list.forEach(function (n) {
    var cur = s.statuses.filter(function (x) { return x.code === String(n.code).toUpperCase(); })[0];
    if (!cur || !cur.row) return;
    var fac = Number(n.factor);
    if (isNaN(fac) || fac < 0 || fac > 1) fail_('Paid factor must be between 0 and 1.');
    var color = /^#[0-9a-fA-F]{6}$/.test(String(n.color)) ? String(n.color) : cur.color;
    s.sh.getRange(cur.row, 2, 1, 3).setValues([[String(n.label || cur.label), fac, color]]);
  });
  return { ok: true, statuses: readSettings_().statuses.map(stripRow_) };
}
function addStatus_(req) {
  var s = readSettings_();
  var code = String(req.code || '').trim().toUpperCase();
  if (!/^[A-Z0-9]{1,3}$/.test(code)) fail_('Code must be 1 to 3 letters or digits (for example H, HD, 1).');
  if (s.statuses.some(function (x) { return x.code === code; })) fail_('That code already exists.');
  var label = String(req.label || '').trim();
  if (!label) fail_('Label is required.');
  var fac = Number(req.factor);
  if (isNaN(fac) || fac < 0 || fac > 1) fail_('Paid factor must be between 0 and 1.');
  var color = /^#[0-9a-fA-F]{6}$/.test(String(req.color)) ? String(req.color) : '#e2e8f0';
  var withRow = s.statuses.filter(function (x) { return x.row; });
  if (withRow.length) {
    var at = withRow[withRow.length - 1].row;
    s.sh.insertRowAfter(at);
    s.sh.getRange(at + 1, 1).setNumberFormat('@');
    s.sh.getRange(at + 1, 1, 1, 4).setValues([[code, label, fac, color]]);
  } else {                                           // table missing: rebuild it with the defaults + the new one
    var t = [['Code', 'Label', 'Paid Factor (1 = full, 0.5 = half, 0 = unpaid)', 'Color']];
    DEFAULT_STATUSES.forEach(function (x) { t.push([x.code, x.label, x.factor, x.color]); });
    t.push([code, label, fac, color]);
    s.sh.getRange(s.sh.getLastRow() + 2, 1, t.length, 4).setValues(t);
  }
  return { ok: true, statuses: readSettings_().statuses.map(stripRow_) };
}
function deleteStatus_(req) {
  var s = readSettings_();
  var code = String(req.code || '').trim().toUpperCase();
  if (code === 'P' || code === 'A' || code === 'W' || code === 'H') fail_('P, A, W and H are core codes and cannot be deleted. You can rename them or change their colour.');
  var cur = s.statuses.filter(function (x) { return x.code === code; })[0];
  if (!cur || !cur.row) fail_('Status code not found.');
  var used = 0;
  readEmployees_(true).forEach(function (e) {
    var att = readAttendance_(empSheet_(e));
    Object.keys(att).forEach(function (m) { Object.keys(att[m]).forEach(function (d) { if (att[m][d] === code) used++; }); });
  });
  if (used) fail_(used + ' day(s) are marked "' + code + '". Clear or change those days first.');
  s.sh.deleteRow(cur.row);
  return { ok: true, statuses: readSettings_().statuses.map(stripRow_) };
}
function stripRow_(x) { return { code: x.code, label: x.label, factor: x.factor, color: x.color }; }

// ---------- ATTENDANCE ----------
function attendanceMap_(sh) {
  sh = sh || getSheet_('ATT');
  var data = sh.getDataRange().getValues();
  var hdr = -1, i;
  for (i = 0; i < data.length; i++) {
    if (String(data[i][0]).trim().toLowerCase() === 'month') { hdr = i; break; }
  }
  if (hdr < 0) fail_('Attendance Register: header row with "Month" in column A was not found.');
  var dayCol = {};
  for (var c = 1; c < data[hdr].length; c++) {
    var n = Number(data[hdr][c]);
    if (data[hdr][c] !== '' && n >= 1 && n <= 31 && !dayCol[n]) dayCol[n] = c + 1;
  }
  var rows = {};
  for (i = hdr + 1; i < data.length; i++) {
    var nm = String(data[i][0]).trim().toLowerCase();
    for (var m = 0; m < 12; m++) if (MONTHS[m].toLowerCase() === nm && !rows[m + 1]) rows[m + 1] = i + 1;
  }
  return { sh: sh, data: data, dayCol: dayCol, rows: rows };
}

function readAttendance_(sh) {
  var a = attendanceMap_(sh);
  var out = {};
  for (var m = 1; m <= 12; m++) {
    if (!a.rows[m]) continue;
    var rowArr = a.data[a.rows[m] - 1];
    for (var d = 1; d <= 31; d++) {
      if (!a.dayCol[d]) continue;
      var v = String(rowArr[a.dayCol[d] - 1]).trim().toUpperCase();
      if (v) { if (!out[m]) out[m] = {}; out[m][d] = v; }
    }
  }
  return out;
}

function setAttendance_(req) {
  var emps = readEmployees_();
  var emp = emps.filter(function (x) { return x.id === String(req.emp || ''); })[0] || emps[0];
  var a = attendanceMap_(empSheet_(emp));
  var s = readSettings_();
  var year = publicSettings_(s).year;
  var valid = {};
  s.statuses.forEach(function (x) { valid[x.code] = 1; });
  var entries = req.entries || [];
  if (entries.length > 400) fail_('Too many changes in one request.');
  var ht = halfTimes_(emp.id), htDirty = false;
  entries.forEach(function (e) {
    var m = Number(e.month), d = Number(e.day), code = String(e.code || '').toUpperCase();
    if (!(m >= 1 && m <= 12)) fail_('Invalid month.');
    var dim = new Date(year, m, 0).getDate();
    if (!(d >= 1 && d <= dim)) fail_('Invalid day for ' + MONTHS[m - 1] + '.');
    if (code && !valid[code]) fail_('Unknown status code: ' + code);
    if (!a.rows[m] || !a.dayCol[d]) fail_('Cell not found in Attendance Register.');
    a.sh.getRange(a.rows[m], a.dayCol[d]).setValue(code);
    var hk = m + '-' + d;                                  // Half Day: the arrival time is kept beside the register (ATTH_<employee>)
    if (code && halfCode_(s.statuses, code)) {
      var tm = String(e.time || '').trim();
      if (/^([01]\d|2[0-3]):[0-5]\d$/.test(tm)) ht[hk] = tm;
    } else delete ht[hk];
    htDirty = true;
  });
  if (htDirty) PropertiesService.getScriptProperties().setProperty('ATTH_' + emp.id, JSON.stringify(ht));
  return { ok: true };
}
function halfCode_(statuses, code) {
  return statuses.some(function (x) { return x.code === code && (x.code === 'H' || /half/i.test(x.label)); });
}
function halfTimes_(empId) {
  try { var o = JSON.parse(PropertiesService.getScriptProperties().getProperty('ATTH_' + empId) || '{}'); return o && typeof o === 'object' && !Array.isArray(o) ? o : {}; } catch (e) { return {}; }
}
function halfAll_() {
  var out = {};
  readEmployees_().forEach(function (e) { out[e.id] = halfTimes_(e.id); });
  return out;
}
// the "H - Half Day" status (paid 0.5) is added to Settings once, if there is no half-day status yet
function ensureHalfStatus_() {
  try {
    var s = readSettings_();
    if (!s.statuses.some(function (x) { return x.code === 'H' || /half/i.test(x.label); }))
      addStatus_({ code: 'H', label: 'Half Day', factor: 0.5, color: '#ffd9a8' });
  } catch (e) {}
}

// ---------- GEO-FENCING ATTENDANCE ----------
// Office: Goel Sinks India Pvt. Ltd., Rohini, New Delhi. Phone inside GEO_RADIUS_M of this point -> today is marked P (only if today is still empty).
var GEO_LAT = 28.7216228, GEO_LNG = 77.0984359, GEO_RADIUS_M = 1000;
function geoDist_(la1, lo1, la2, lo2) {
  var R = 6371000, r = Math.PI / 180;
  var dLa = (la2 - la1) * r, dLo = (lo2 - lo1) * r;
  var h = Math.sin(dLa / 2) * Math.sin(dLa / 2) + Math.cos(la1 * r) * Math.cos(la2 * r) * Math.sin(dLo / 2) * Math.sin(dLo / 2);
  return 2 * R * Math.asin(Math.sqrt(h));
}
// Extra places (saved from the app: "Add my current location"): script property GEO_PLACES = [{id,name,lat,lng,radius}]
function geoCustom_() { var r = []; try { r = JSON.parse(String(PropertiesService.getScriptProperties().getProperty('GEO_PLACES') || '[]')); } catch (e) { r = []; } return Array.isArray(r) ? r : []; }
function geoAll_() { return [{ id: 'office', name: 'Goel Sinks India Pvt. Ltd., Rohini', lat: GEO_LAT, lng: GEO_LNG, radius: GEO_RADIUS_M }].concat(geoCustom_()); }
function geoPlaceSave_(req) {
  var lat = Number(req.lat), lng = Number(req.lng), rad = Math.min(Math.max(Number(req.radius) || 1000, 100), 5000);
  if (!isFinite(lat) || !isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) fail_('Location missing.');
  var name = String(req.name || '').trim().slice(0, 40) || 'My place';
  var list = geoCustom_();
  if (list.length >= 8) fail_('Maximum 8 places. Remove one first.');
  list.push({ id: Utilities.getUuid().replace(/-/g, '').slice(0, 8), name: name, lat: lat, lng: lng, radius: rad });
  PropertiesService.getScriptProperties().setProperty('GEO_PLACES', JSON.stringify(list));
  return { ok: true, places: geoAll_() };
}
function geoPlaceDel_(req) {
  var list = geoCustom_().filter(function (x) { return x.id !== String(req.id || ''); });
  PropertiesService.getScriptProperties().setProperty('GEO_PLACES', JSON.stringify(list));
  return { ok: true, places: geoAll_() };
}
function geoMark_(req) {
  var lat = Number(req.lat), lng = Number(req.lng), acc = Math.min(Math.max(Number(req.acc) || 0, 0), 150);
  if (!isFinite(lat) || !isFinite(lng)) fail_('Location missing.');
  var hit = null, near = 1e12;
  geoAll_().forEach(function (p) { var d = geoDist_(lat, lng, p.lat, p.lng); if (d < near) near = d; if (!hit && d - acc <= p.radius) hit = { p: p, d: d }; });
  if (!hit) return { ok: true, marked: false, outside: true, dist: Math.round(near) };
  var dist = hit.d;
  var emps = readEmployees_();
  var emp = emps.filter(function (x) { return x.id === String(req.emp || ''); })[0] || emps[0];
  var s = readSettings_();
  var year = Number(publicSettings_(s).year);
  var tz = 'Asia/Kolkata';
  var y = Number(Utilities.formatDate(new Date(), tz, 'yyyy')), m = Number(Utilities.formatDate(new Date(), tz, 'MM')), d = Number(Utilities.formatDate(new Date(), tz, 'dd'));
  if (year !== y) return { ok: true, marked: false, yearMismatch: true, year: year };
  var valid = false;
  s.statuses.forEach(function (x) { if (x.code === 'P') valid = true; });
  if (!valid) fail_('Status code P does not exist in Settings.');
  var a = attendanceMap_(empSheet_(emp));
  if (!a.rows[m] || !a.dayCol[d]) fail_('Cell not found in Attendance Register.');
  var cur = String(a.sh.getRange(a.rows[m], a.dayCol[d]).getValue() || '').trim().toUpperCase();
  if (cur) return { ok: true, marked: false, already: true, code: cur, d: d, m: m };
  a.sh.getRange(a.rows[m], a.dayCol[d]).setValue('P');
  return { ok: true, marked: true, d: d, m: m, dist: Math.round(dist), place: hit.p.name, who: String(CTX.name || CTX.username || '') };
}

// ---------- CATEGORIES ----------
function readCategories_() {
  var sh = ownedSheet_('CAT', 3);
  var last = sh.getLastRow();
  var out = [];
  if (last >= 2) {
    sh.getRange(2, 1, last - 1, 3).getValues().forEach(function (r, i) {
      var name = String(r[0]).trim();
      if (!name || ownerOf_(r[2]) !== CTX.owner) return;
      out.push({ name: name, type: /^inc/i.test(String(r[1])) ? 'Income' : 'Expense', row: i + 2 });
    });
  }
  if (!out.length && CTX.owner !== 'ADMIN') {                    // new user: start with the standard categories (once)
    var props = PropertiesService.getScriptProperties(), k = 'CATSEED_' + CTX.owner;
    if (!props.getProperty(k)) {
      props.setProperty(k, '1');
      var rows = DEFAULT_CATS.map(function (c) { return [c[0], c[1], CTX.owner]; });
      sh.getRange(sh.getLastRow() + 1, 1, rows.length, 3).setValues(rows);
      return readCategories_();
    }
  }
  return out;
}
function cleanCats_(list) { return list.map(function (c) { return { name: c.name, type: c.type }; }); }
function normType_(t) { return /^inc/i.test(String(t || '')) ? 'Income' : 'Expense'; }

function addCategory_(req) {
  var name = String(req.name || '').trim();
  if (!name) fail_('Category name is required.');
  var cats = readCategories_();
  if (cats.some(function (c) { return c.name.toLowerCase() === name.toLowerCase(); })) fail_('That category already exists.');
  ownedSheet_('CAT', 3).appendRow([name, normType_(req.type), CTX.owner]);
  return { ok: true, categories: cleanCats_(readCategories_()) };
}

function updateCategory_(req) {
  var cats = readCategories_();
  var old = String(req.oldName || '');
  var cur = cats.filter(function (c) { return c.name === old; })[0];
  if (!cur) fail_('Category not found.');
  var name = String(req.name || '').trim();
  if (!name) fail_('Category name is required.');
  if (cats.some(function (c) { return c !== cur && c.name.toLowerCase() === name.toLowerCase(); })) fail_('Another category already has that name.');
  ownedSheet_('CAT', 3).getRange(cur.row, 1, 1, 2).setValues([[name, normType_(req.type)]]);
  if (name !== old) { renameInExpenses_(old, name); renameInLedger_(old, name); }
  return { ok: true, categories: cleanCats_(readCategories_()) };
}

function deleteCategory_(req) {
  var cats = readCategories_();
  var old = String(req.name || '');
  var cur = cats.filter(function (c) { return c.name === old; })[0];
  if (!cur) fail_('Category not found.');
  var hasRe = req.reassignTo !== undefined && req.reassignTo !== null && String(req.reassignTo) !== '';
  if (!hasRe && readLgEntries_().some(function (e) { return e.from === 'C:' + old || e.to === 'C:' + old; })) fail_('This category has ledger transfers. Delete them first (Expenses > Ledgers).');
  ownedSheet_('CAT', 3).deleteRow(cur.row);
  if (req.reassignTo !== undefined && req.reassignTo !== null) renameInExpenses_(old, String(req.reassignTo));
  if (hasRe) renameInLedger_(old, String(req.reassignTo));
  return { ok: true, categories: cleanCats_(readCategories_()) };
}

function renameInLedger_(from, to) {          // ledger transfers that name a category ('C:Name') follow its rename
  var sh = ownedSheet_('LGE', 7), last = sh.getLastRow();
  if (last < 2) return;
  var rng = sh.getRange(2, 2, last - 1, 6), v = rng.getValues(), changed = false;            // B..G  (G = owner)
  v.forEach(function (r) {
    if (ownerOf_(r[5]) !== CTX.owner) return;
    if (String(r[0]) === 'C:' + from) { r[0] = 'C:' + to; changed = true; }
    if (String(r[1]) === 'C:' + from) { r[1] = 'C:' + to; changed = true; }
  });
  if (changed) rng.setValues(v);
}
function renameInExpenses_(from, to) {
  var sh = ownedSheet_('EXP', 6);
  var last = sh.getLastRow();
  if (last < 2) return;
  var all = sh.getRange(2, 2, last - 1, 5).getValues();           // columns B..F  (F = owner)
  var changed = false;
  var col = all.map(function (r) {
    if (String(r[0]) === from && ownerOf_(r[4]) === CTX.owner) { changed = true; return [to]; }
    return [r[0]];
  });
  if (changed) sh.getRange(2, 2, last - 1, 1).setValues(col);
}
// ---------- EXPENSES ----------
function fmtDate_(v) {
  if (v instanceof Date) return Utilities.formatDate(v, Session.getScriptTimeZone(), 'yyyy-MM-dd');
  var s = String(v).trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
  var d = new Date(s);
  if (!isNaN(d.getTime())) return Utilities.formatDate(d, Session.getScriptTimeZone(), 'yyyy-MM-dd');
  return s;
}

function readExpenses_() {
  var sh = ownedSheet_('EXP', 6);
  var last = sh.getLastRow();
  if (last < 2) return [];
  var vals = sh.getRange(2, 1, last - 1, 6).getValues();
  var out = [], dirty = false;
  vals.forEach(function (r) {
    if (r[0] === '' && r[1] === '' && r[2] === '') return;
    var id = String(r[4] || '').trim();
    if (!id) { id = Utilities.getUuid().slice(0, 8); r[4] = id; dirty = true; }
    if (ownerOf_(r[5]) !== CTX.owner) return;
    out.push({ id: id, date: fmtDate_(r[0]), category: String(r[1]), amount: Number(r[2]) || 0, note: String(r[3] || '') });
  });
  if (dirty) sh.getRange(2, 5, vals.length, 1).setValues(vals.map(function (r) { return [r[4]]; }));
  return out;
}
function validExpense_(req) {
  var date = String(req.date || '');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) fail_('Enter a valid date.');
  var amt = Number(req.amount);
  if (isNaN(amt) || amt <= 0) fail_('Amount must be greater than 0.');
  var cat = String(req.category || '').trim();
  if (!cat) fail_('Select a category.');
  return { date: date, amount: amt, category: cat, note: String(req.note || '').trim().slice(0, 300) };
}

function addExpense_(req) {
  var x = validExpense_(req);
  var sh = ownedSheet_('EXP', 6);
  var row = sh.getLastRow() + 1;
  var id = Utilities.getUuid().slice(0, 8);
  sh.getRange(row, 1).setNumberFormat('@');
  sh.getRange(row, 1, 1, 6).setValues([[x.date, x.category, x.amount, x.note, id, CTX.owner]]);
  return { ok: true, expense: { id: id, date: x.date, category: x.category, amount: x.amount, note: x.note } };
}

function findExpenseRow_(sh, id) {
  var last = sh.getLastRow();
  if (last < 2) return -1;
  var v = sh.getRange(2, 5, last - 1, 2).getValues();            // ID, Owner
  for (var i = 0; i < v.length; i++) if (String(v[i][0]) === String(id) && ownerOf_(v[i][1]) === CTX.owner) return i + 2;
  return -1;
}
function updateExpense_(req) {
  var x = validExpense_(req);
  var sh = ownedSheet_('EXP', 6);
  var row = findExpenseRow_(sh, req.id);
  if (row < 0) fail_('Entry not found. Please refresh.');
  sh.getRange(row, 1).setNumberFormat('@');
  sh.getRange(row, 1, 1, 4).setValues([[x.date, x.category, x.amount, x.note]]);
  return { ok: true, expense: { id: String(req.id), date: x.date, category: x.category, amount: x.amount, note: x.note } };
}

function deleteExpense_(req) {
  var sh = ownedSheet_('EXP', 6);
  var row = findExpenseRow_(sh, req.id);
  if (row < 0) fail_('Entry not found. Please refresh.');
  sh.deleteRow(row);
  return { ok: true };
}

// ---------- LEDGERS (Busy-style accounts: FD, persons, banks ... every transfer is a Debit / Credit pair) ----------
// 'ME' = the user's own main account (income / expenses).  A transfer FROM x TO y credits x and debits y.
function readLgAccounts_() {
  var sh = ownedSheet_('LGA', 6), last = sh.getLastRow();
  if (last < 2) return [];
  var out = [];
  sh.getRange(2, 1, last - 1, 6).getValues().forEach(function (r) {
    if (!String(r[0]).trim() || ownerOf_(r[5]) !== CTX.owner) return;
    out.push({ id: String(r[0]), name: String(r[1]), type: String(r[2] || 'Other'), note: String(r[3] || ''), opening: Number(r[4]) || 0 });
  });
  return out;
}
function readLgEntries_() {
  var sh = ownedSheet_('LGE', 7), last = sh.getLastRow();
  if (last < 2) return [];
  var out = [];
  sh.getRange(2, 1, last - 1, 7).getValues().forEach(function (r) {
    if (!String(r[5]).trim() || ownerOf_(r[6]) !== CTX.owner) return;
    out.push({ id: String(r[5]), date: fmtDate_(r[0]), from: String(r[1]), to: String(r[2]), amount: Number(r[3]) || 0, note: String(r[4] || '') });
  });
  return out;
}
function findRowById_(sh, idCol, ownCol, id) {
  var last = sh.getLastRow();
  if (last < 2) return -1;
  var v = sh.getRange(2, 1, last - 1, ownCol).getValues();
  for (var i = 0; i < v.length; i++) if (String(v[i][idCol - 1]) === String(id) && ownerOf_(v[i][ownCol - 1]) === CTX.owner) return i + 2;
  return -1;
}
function saveLgAccount_(req) {
  var name = String(req.name || '').trim().slice(0, 80);
  if (!name) fail_('Enter the account name.');
  var type = String(req.type || 'Other').trim().slice(0, 20) || 'Other';
  var note = String(req.note || '').trim().slice(0, 200);
  var opening = Number(req.opening) || 0;
  var dup = readLgAccounts_().filter(function (a) { return a.name.toLowerCase() === name.toLowerCase() && a.id !== String(req.id || ''); });
  if (dup.length) fail_('An account with this name already exists.');
  var sh = ownedSheet_('LGA', 6), id = String(req.id || '').trim();
  if (id) {
    var row = findRowById_(sh, 1, 6, id);
    if (row < 0) fail_('Account not found. Please refresh.');
    sh.getRange(row, 1, 1, 5).setValues([[id, name, type, note, opening]]);
  } else {
    id = 'L' + Utilities.getUuid().replace(/-/g, '').slice(0, 7);
    var r2 = sh.getLastRow() + 1;
    sh.getRange(r2, 1, 1, 4).setNumberFormat('@');
    sh.getRange(r2, 1, 1, 6).setValues([[id, name, type, note, opening, CTX.owner]]);
  }
  return { ok: true, account: { id: id, name: name, type: type, note: note, opening: opening } };
}
function deleteLgAccount_(req) {
  var id = String(req.id || '');
  if (readLgEntries_().some(function (e) { return e.from === id || e.to === id; })) fail_('This account has entries. Delete those entries first.');
  var sh = ownedSheet_('LGA', 6), row = findRowById_(sh, 1, 6, id);
  if (row < 0) fail_('Account not found. Please refresh.');
  sh.deleteRow(row);
  return { ok: true };
}
function validLgEntry_(req) {
  var date = String(req.date || '');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) fail_('Enter a valid date.');
  var amt = Number(req.amount);
  if (isNaN(amt) || amt <= 0) fail_('Amount must be greater than 0.');
  var from = String(req.from || ''), to = String(req.to || '');
  if (!from || !to) fail_('Choose both accounts.');
  if (from === to) fail_('From and To must be different accounts.');
  var ids = { ME: 1 };
  readLgAccounts_().forEach(function (a) { ids[a.id] = 1; });
  readCategories_().forEach(function (c) { ids['C:' + c.name] = 1; });          // a category is a ledger too
  if (!ids[from] || !ids[to]) fail_('Account not found. Please refresh.');
  return { date: date, from: from, to: to, amount: amt, note: String(req.note || '').trim().slice(0, 300) };
}
function addLgEntry_(req) {
  var x = validLgEntry_(req), sh = ownedSheet_('LGE', 7), row = sh.getLastRow() + 1, id = Utilities.getUuid().slice(0, 8);
  sh.getRange(row, 1, 1, 3).setNumberFormat('@');
  sh.getRange(row, 1, 1, 7).setValues([[x.date, x.from, x.to, x.amount, x.note, id, CTX.owner]]);
  return { ok: true, entry: { id: id, date: x.date, from: x.from, to: x.to, amount: x.amount, note: x.note } };
}
function updateLgEntry_(req) {
  var x = validLgEntry_(req), sh = ownedSheet_('LGE', 7), row = findRowById_(sh, 6, 7, req.id);
  if (row < 0) fail_('Entry not found. Please refresh.');
  sh.getRange(row, 1, 1, 3).setNumberFormat('@');
  sh.getRange(row, 1, 1, 5).setValues([[x.date, x.from, x.to, x.amount, x.note]]);
  return { ok: true, entry: { id: String(req.id), date: x.date, from: x.from, to: x.to, amount: x.amount, note: x.note } };
}
function deleteLgEntry_(req) {
  var sh = ownedSheet_('LGE', 7), row = findRowById_(sh, 6, 7, req.id);
  if (row < 0) fail_('Entry not found. Please refresh.');
  sh.deleteRow(row);
  return { ok: true };
}

// ---------- DELETE REQUESTS (a user cannot delete an entry; the main admin approves or declines it from the "VCS Management" chat) ----------
// DEL_REQS = [{id, k:'exp'|'lge', i:entry id, o:data owner, u:who asked, n:name, d:text, t:time, s:'p'ending|'a'pproved|'d'eclined}]  (kept small: a script property holds ~9 KB)
function delReqs_() { var r = []; try { r = JSON.parse(String(PropertiesService.getScriptProperties().getProperty('DEL_REQS') || '[]')); } catch (e) { r = []; } return Array.isArray(r) ? r : []; }
function delReqSave_(list) {
  if (list.length > 40) {
    var keep = list.filter(function (x) { return x.s === 'p'; }), rest = list.filter(function (x) { return x.s !== 'p'; }).slice(-Math.max(0, 40 - keep.length));
    list = rest.concat(keep).sort(function (a, b) { return a.t - b.t; });
  }
  PropertiesService.getScriptProperties().setProperty('DEL_REQS', JSON.stringify(list));
}
function delStatusMap_() {                       // shown to the main admin only: lets the chat buttons know which requests are already decided
  var m = {}; if (CTX.uid !== 'ADMIN') return m;
  delReqs_().forEach(function (x) { m[x.id] = x.s; }); return m;
}
function lgNameOf_(id) {
  if (id === 'ME') return 'My Account';
  if (String(id).indexOf('C:') === 0) return String(id).slice(2);
  var a = readLgAccounts_().filter(function (x) { return x.id === id; })[0]; return a ? a.name : String(id);
}
function requestDelete_(req) {
  var kind = String(req.kind || ''), id = String(req.id || ''), desc = '';
  need_(kind.indexOf('lic') === 0 ? 'lic' : 'exp');                  // LIC requests need LIC access, expense / ledger requests need Expenses access
  if (kind === 'lic') {
    var lp = readLic_().filter(function (x) { return x.id === id; })[0];
    if (!lp) fail_('Policy not found. Please refresh.');
    desc = 'LIC policy: ' + (lp.name || '-') + (lp.policyNo ? ' | No. ' + lp.policyNo : '') + (lp.policyName ? ' | ' + lp.policyName : '');
  } else if (kind === 'licg') {
    var lg = readLicGroups_().filter(function (g) { return g.id === id; })[0];
    if (!lg) fail_('Group not found. Please refresh.');
    desc = 'LIC group: ' + lg.name + ' (its policies stay, only the group is removed)';
  } else if (kind === 'licf') {
    if (readLicFields_().indexOf(id) < 0) fail_('Field not found. Please refresh.');
    desc = 'LIC extra field: ' + id + ' (its saved values are deleted from every policy)';
  } else if (kind === 'exp') {
    var sh = ownedSheet_('EXP', 6), row = findExpenseRow_(sh, id);
    if (row < 0) fail_('Entry not found. Please refresh.');
    var v = sh.getRange(row, 1, 1, 4).getValues()[0];
    desc = 'Entry: ' + String(v[1]) + ' | Rs. ' + Number(v[2]) + ' | ' + fmtDate_(v[0]) + (v[3] ? ' | ' + String(v[3]) : '');
  } else if (kind === 'lge') {
    var e = readLgEntries_().filter(function (x) { return x.id === id; })[0];
    if (!e) fail_('Entry not found. Please refresh.');
    desc = 'Ledger entry: ' + lgNameOf_(e.from) + ' (Cr) -> ' + lgNameOf_(e.to) + ' (Dr) | Rs. ' + e.amount + ' | ' + e.date + (e.note ? ' | ' + e.note : '');
  } else fail_('Unknown entry type.');
  var list = delReqs_();
  if (list.some(function (x) { return x.k === kind && x.i === id && x.s === 'p'; })) fail_('A delete request for this entry is already waiting for the admin.');
  var name = String(CTX.name || CTX.username || 'User'), r = { id: Utilities.getUuid().replace(/-/g, '').slice(0, 10), k: kind, i: id, o: CTX.owner, u: CTX.uid, n: name.slice(0, 40), d: desc.slice(0, 110), t: Date.now(), s: 'p' };
  list.push(r); delReqSave_(list);
  sysChatSend_('ADMIN', '🗑 Delete request\n\nFrom: ' + name + '\n' + desc + '\n\nApprove = the entry is deleted. Decline = nothing changes.  [[DEL:' + r.id + ']]');
  return { ok: true, id: r.id };
}
function decideDelete_(req) {
  if (CTX.uid !== 'ADMIN') fail_('Only the main admin can approve or decline.', 'PERM');
  var list = delReqs_(), r = null;
  list.forEach(function (x) { if (x.id === String(req.id || '')) r = x; });
  if (!r) fail_('Request not found. It may be too old - ask the user to send it again.');
  if (r.s !== 'p') fail_('This request is already ' + (r.s === 'a' ? 'approved' : 'declined') + '.');
  var ok = req.approve === true || req.approve === 'true';
  if (ok) {
    var keep = CTX.owner; CTX.owner = r.o;                         // delete from the USER's data, not the admin's
    try {
      if (r.k === 'exp') deleteExpense_({ id: r.i });
      else if (r.k === 'lic') deleteLic_({ id: r.i });
      else if (r.k === 'licg') deleteLicGroup_({ id: r.i });
      else if (r.k === 'licf') saveLicFields_({ fields: readLicFields_().filter(function (n) { return n !== r.i; }).map(function (n) { return { o: n, n: n }; }) });
      else deleteLgEntry_({ id: r.i });
    }
    catch (e) { if (!/not found/i.test(String(e && e.message))) { CTX.owner = keep; throw e; } }   // already gone = fine
    finally { CTX.owner = keep; }
  }
  r.s = ok ? 'a' : 'd'; r.at = Date.now(); delReqSave_(list);
  sysChatSend_(r.u, ok ? '✅ Your delete request was approved and the entry is deleted.\n' + r.d : '❌ Your delete request was declined by the admin. The entry is kept.\n' + r.d, 'ADMIN');
  return { ok: true, status: r.s };
}

// ---------- PLANS & PAYMENTS (the main admin sets plans + a payment QR; an expired user pays and sends the reference; the admin approves) ----------
// PAY_CFG = {plans:[{id,name,price,days}], upi, note}   PAY_QR_0..3 = the QR picture   PAY_REQS = the requests (newest last)
// days = 0 means a lifetime plan (no expiry).  Approving a request extends the account and tells the user in Chat.
var PAY_QR_CHUNK = 40000, PAY_QR_PARTS = 4;
function payProps_() { return PropertiesService.getScriptProperties(); }
function payCfg_() {
  var c = {}; try { c = JSON.parse(String(payProps_().getProperty('PAY_CFG') || '{}')) || {}; } catch (e) { c = {}; }
  return { plans: Array.isArray(c.plans) ? c.plans : [], upi: String(c.upi || ''), note: String(c.note || '') };
}
function payQr_() { var P = payProps_(), s = '', i; for (i = 0; i < PAY_QR_PARTS; i++) s += String(P.getProperty('PAY_QR_' + i) || ''); return s; }
function payReqs_() { var r = []; try { r = JSON.parse(String(payProps_().getProperty('PAY_REQS') || '[]')); } catch (e) { r = []; } return Array.isArray(r) ? r : []; }
function paySaveReqs_(list) {
  if (list.length > 300) { var keep = list.filter(function (x) { return x.status === 'pending'; }), rest = list.filter(function (x) { return x.status !== 'pending'; }).slice(-(300 - keep.length)); list = rest.concat(keep).sort(function (a, b) { return a.t - b.t; }); }
  payProps_().setProperty('PAY_REQS', JSON.stringify(list));
}
function payNeedMain_() { if (!CTX.primary) fail_('Only the main admin can do this.', 'PERM'); }
function payInfo_() {                                      // what a user sees in the payment pop-up
  var c = payCfg_(), mine = payReqs_().filter(function (x) { return x.uid === CTX.uid; }).slice(-3).reverse()
    .map(function (x) { return { id: x.id, planName: x.planName, price: x.price, utr: x.utr, status: x.status, t: x.t, at: x.at || 0 }; });
  return { ok: true, plans: c.plans, upi: c.upi, note: c.note, qr: payQr_(), mine: mine, now: Date.now() };
}
function payList_() {                                      // main admin: settings + requests
  payNeedMain_();
  var c = payCfg_(), reqs = payReqs_().slice().reverse();
  return { ok: true, plans: c.plans, upi: c.upi, note: c.note, qr: payQr_(), reqs: reqs, pending: reqs.filter(function (x) { return x.status === 'pending'; }).length };
}
function paySave_(req) {
  payNeedMain_();
  var inp = Array.isArray(req.plans) ? req.plans : [], plans = [], seen = {};
  if (inp.length > 12) fail_('At most 12 plans are allowed.');
  inp.forEach(function (x) {
    var name = String((x && x.name) || '').trim().slice(0, 40), price = Number(x && x.price), days = Math.floor(Number(x && x.days));
    if (!name) return;
    if (!(price >= 0) || price > 10000000) fail_('Enter a valid price for "' + name + '".');
    if (!(days >= 0) || days > 3650) fail_('Days for "' + name + '" must be 0 (lifetime) to 3650.');
    var id = String((x && x.id) || '').replace(/[^A-Za-z0-9]/g, '').slice(0, 12);
    if (!id || seen[id]) id = 'p' + Utilities.getUuid().replace(/-/g, '').slice(0, 6);
    seen[id] = 1; plans.push({ id: id, name: name, price: Math.round(price * 100) / 100, days: days });
  });
  var P = payProps_(), i;
  P.setProperty('PAY_CFG', JSON.stringify({ plans: plans, upi: String(req.upi || '').trim().slice(0, 80), note: String(req.note || '').trim().slice(0, 300) }));
  if (req.qrClear === true || req.qrClear === 'true') { for (i = 0; i < PAY_QR_PARTS; i++) P.setProperty('PAY_QR_' + i, ''); }
  else if (req.qr) {
    var q = String(req.qr);
    if (!PIC_RE.test(q) || q.length > PAY_QR_CHUNK * PAY_QR_PARTS) fail_('The QR picture is too big or not valid. Please choose another one.');
    for (i = 0; i < PAY_QR_PARTS; i++) P.setProperty('PAY_QR_' + i, q.slice(i * PAY_QR_CHUNK, (i + 1) * PAY_QR_CHUNK));
  }
  return { ok: true };
}
function payRequest_(req) {                                // the user says "I have paid"
  var c = payCfg_(), plan = null;
  c.plans.forEach(function (p) { if (p.id === String(req.planId || '')) plan = p; });
  if (!plan) fail_('Please choose a plan.');
  fail_('UTR type karne ki zaroorat nahi. Payment ka screenshot bhejo - reference number se payment apne aap verify hoga.');
  var utr = String(req.utr || '').trim().slice(0, 40), note = String(req.note || '').trim().slice(0, 200);
  var list = payReqs_();
  if (list.some(function (x) { return x.uid === CTX.uid && x.status === 'pending'; })) fail_('Your payment request is already waiting for the admin. Please wait.');
  var r = { id: Utilities.getUuid().replace(/-/g, '').slice(0, 10), uid: CTX.uid, name: CTX.name || '', username: CTX.username || '', planId: plan.id, planName: plan.name,
    price: plan.price, days: plan.days, utr: utr, note: note, t: Date.now(), status: 'pending' };
  list.push(r); paySaveReqs_(list);
  sysChatSend_('ADMIN', '💳 Payment request\n\nUser: ' + (r.name || r.username) + ' (' + r.username + ')\nPlan: ' + plan.name + ' · ₹' + plan.price + '\nUTR / Ref: ' + utr + (note ? '\nNote: ' + note : '') + '\n\nCheck the money in your bank / UPI app, then open 💳 Plans & Payments and tap Approve.', CTX.uid);   // shows as a message from the user, so the admin can reply
  return { ok: true };
}
function payActivate_(uid, days) {                          // makes the account usable again; returns the new end time (0 = no expiry)
  var P = payProps_(), acc = getAccount_(uid, readSettings_().values);
  if (!acc) fail_('This user no longer exists.');
  P.deleteProperty('PAYG_' + uid);
  var due = parseDue_(acc.payDue), cur = Math.max(accExpiry_(uid), tempExpiry_(uid), isNaN(due) ? 0 : due), until = 0;
  var pcell = function (v) { if (acc.row) { var c = getSheet_('USERS').getRange(acc.row, 12); c.setNumberFormat('@'); c.setValue(v); } };
  if (!days) { P.deleteProperty('ACCX_' + uid); P.deleteProperty('TMPX_' + uid); if (acc.payDue) pcell(''); return 0; }
  until = Math.max(Date.now(), cur) + days * 86400000;                // paying early adds to the time that is left
  P.deleteProperty('TMPX_' + uid); P.setProperty('ACCX_' + uid, String(until));
  if (acc.payDue) pcell(Utilities.formatDate(new Date(until), Session.getScriptTimeZone(), "yyyy-MM-dd'T'HH:mm"));
  return until;
}
function payDecide_(req) {
  payNeedMain_();
  var list = payReqs_(), r = null, i;
  for (i = 0; i < list.length; i++) if (list[i].id === String(req.id || '')) r = list[i];
  if (!r) fail_('Request not found. Please refresh.');
  if (r.status !== 'pending') fail_('This request is already ' + r.status + '.');
  var ok = req.approve === true || req.approve === 'true';
  if (ok) {
    var until = payActivate_(r.uid, Number(r.days) || 0);
    r.status = 'approved'; r.at = Date.now();
    sysChatSend_(r.uid, '✅ Payment received. Your plan "' + r.planName + '" is active' + (until ? ' until ' + Utilities.formatDate(new Date(until), Session.getScriptTimeZone(), 'dd MMM yyyy, hh:mm a') : ' (no expiry)') + '. Thank you!', 'ADMIN');
  } else {
    r.status = 'rejected'; r.at = Date.now();
    sysChatSend_(r.uid, '❌ We could not verify your payment (UTR ' + r.utr + '). Please check the UTR number and send the request again, or message the admin here.', 'ADMIN');
  }
  r.by = CTX.uid; paySaveReqs_(list);
  return { ok: true, status: r.status };
}

// ---------- PICTURES on Work entries and LIC policies ----------
// The picture is made small in the browser (JPEG). A thumbnail sits in ONE cell (shown in the lists) and the bigger picture is cut
// into 4 cells next to it, so it stays inside the same row of the sheet: Work = columns I..M, LIC = columns P..T.
var PIC_THUMB_MAX = 9000, PIC_FULL_MAX = 45000, PIC_CHUNKS = 4, PIC_RE = /^data:image\/jpeg;base64,[A-Za-z0-9+\/=]+$/;
function picIn_(req) {                                  // -> { clear:true } | { thumb, full } | null (leave the picture as it is)
  if (req.picClear === true || req.picClear === 'true') return { clear: true };
  var f = String(req.picFull || ''), t = String(req.picThumb || '');
  if (!f) return null;
  if (!PIC_RE.test(f) || f.length > PIC_FULL_MAX * PIC_CHUNKS || !PIC_RE.test(t) || t.length > PIC_THUMB_MAX) fail_('The picture is too big or not valid. Please choose another one.');
  return { thumb: t, full: f };
}
function picEnsure_(sh, lastCol) { if (sh.getMaxColumns() < lastCol) sh.insertColumnsAfter(sh.getMaxColumns(), lastCol - sh.getMaxColumns()); }
function picWrite_(sh, row, col, pic) {                 // col = the thumbnail column, the picture follows in the next PIC_CHUNKS cells
  picEnsure_(sh, col + PIC_CHUNKS);
  var vals = [pic.clear ? '' : pic.thumb], i;
  for (i = 0; i < PIC_CHUNKS; i++) vals.push(pic.clear ? '' : pic.full.slice(i * PIC_FULL_MAX, (i + 1) * PIC_FULL_MAX));
  var r = sh.getRange(row, col, 1, PIC_CHUNKS + 1); r.setNumberFormat('@'); r.setValues([vals]);
}
function picHead_(sh, col) {
  picEnsure_(sh, col + PIC_CHUNKS);
  var h = sh.getRange(1, col);
  if (String(h.getValue()) !== 'Picture') { h.setNumberFormat('@'); h.setValue('Picture'); h.setFontWeight('bold'); sh.getRange(1, col + 1, 1, PIC_CHUNKS).setValues([['Picture 2', 'Picture 3', 'Picture 4', 'Picture 5']]); }
}
function picThumbOf_(sh, row, col) { return String(sh.getRange(row, col).getValue() || ''); }
// LIC "Premium photos": up to 4 extra pictures per policy, stored in the same row: slot n = columns 21+5*(n-1) .. (thumbnail + 4 cells), i.e. U.., Z.., AE.., AJ..
var LIC_PP_N = 4, LIC_PP_COL = 21, LIC_PP_STEP = 5;
function licPpCol_(n) { return LIC_PP_COL + LIC_PP_STEP * (n - 1); }
function licPpIn_(req) {                                 // -> [{ n, pin }]
  var out = [];
  (Array.isArray(req.pp) ? req.pp : []).slice(0, LIC_PP_N).forEach(function (q) {
    var n = Number(q && q.n); if (!(n >= 1 && n <= LIC_PP_N)) return;
    var pin = picIn_({ picClear: q.clear, picFull: q.full, picThumb: q.thumb }); if (pin) out.push({ n: n, pin: pin });
  });
  return out;
}
function licPpWrite_(sh, row, list) { list.forEach(function (o) { picWrite_(sh, row, licPpCol_(o.n), o.pin); }); }
function licPpThumbs_(sh, row) { picEnsure_(sh, licPpCol_(LIC_PP_N) + PIC_CHUNKS); var t = []; for (var n = 1; n <= LIC_PP_N; n++) t.push(picThumbOf_(sh, row, licPpCol_(n))); return t; }
function picGet_(req) {                                 // the full pictures of up to 12 entries: { id: dataUrl }
  var kind = req.kind === 'lic' ? 'lic' : 'work', p = CTX.perms || {};
  if (!p[kind] || p[kind] === 'none') fail_('You do not have permission to do this.', 'PERM');
  var ids = (Array.isArray(req.ids) ? req.ids : [req.id]).map(String).slice(0, 12), out = {};
  var sh = kind === 'lic' ? licSheet_() : ownedSheet_('WORK', 8), col = kind === 'lic' ? 16 : 9;
  var slot = Number(req.slot) || 0; if (kind === 'lic' && slot >= 1 && slot <= LIC_PP_N) col = licPpCol_(slot);
  picEnsure_(sh, col + PIC_CHUNKS);
  ids.forEach(function (id) {
    var row = kind === 'lic' ? findLicRow_(sh, id) : findWorkRow_(sh, id);
    if (row < 0) return;
    var full = sh.getRange(row, col + 1, 1, PIC_CHUNKS).getValues()[0].join('');
    if (full) out[id] = full;
  });
  return { ok: true, pics: out };
}

// ---------- WORK (daily work record) ----------
function readWork_() {
  var sh = ownedSheet_('WORK', 8);
  picEnsure_(sh, 9);
  var last = sh.getLastRow();
  if (last < 2) return [];
  var vals = sh.getRange(2, 1, last - 1, 9).getValues();
  var out = [], dirty = false;
  vals.forEach(function (r) {
    if (r[0] === '' && r[1] === '' && r[2] === '' && r[3] === '' && r[4] === '' && r[5] === '') return;
    var id = String(r[6] || '').trim();
    if (!id) { id = Utilities.getUuid().slice(0, 8); r[6] = id; dirty = true; }
    if (ownerOf_(r[7]) !== CTX.owner) return;
    out.push({ id: id, date: fmtDate_(r[0]), name: String(r[1]), product: String(r[2]),
      number: String(r[3]), sticker: String(r[4]), desc: String(r[5]), pic: String(r[8] || '') });
  });
  if (dirty) sh.getRange(2, 7, vals.length, 1).setValues(vals.map(function (r) { return [r[6]]; }));
  return out;
}
function validWork_(req) {
  var date = String(req.date || '');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) fail_('Enter a valid date.');
  var w = {
    date: date,
    name: String(req.name || '').trim().slice(0, 100),
    product: String(req.product || '').trim().slice(0, 100),
    number: String(req.number || '').trim().slice(0, 60),
    sticker: String(req.sticker || '').trim().slice(0, 60),
    desc: String(req.desc || '').trim().slice(0, 500)
  };
  if (!(w.name || w.product || w.number || w.sticker || w.desc)) fail_('Fill in at least one field.');
  return w;
}

function findWorkRow_(sh, id) {
  var last = sh.getLastRow();
  if (last < 2) return -1;
  var v = sh.getRange(2, 7, last - 1, 2).getValues();            // ID, Owner
  for (var i = 0; i < v.length; i++) if (String(v[i][0]) === String(id) && ownerOf_(v[i][1]) === CTX.owner) return i + 2;
  return -1;
}
function addWork_(req) {
  var w = validWork_(req);
  var sh = ownedSheet_('WORK', 8);
  var row = sh.getLastRow() + 1;
  var id = Utilities.getUuid().slice(0, 8);
  var rng = sh.getRange(row, 1, 1, 8);
  rng.setNumberFormat('@');
  rng.setValues([[w.date, w.name, w.product, w.number, w.sticker, w.desc, id, CTX.owner]]);
  var pin = picIn_(req); w.pic = '';
  if (pin && !pin.clear) { picHead_(sh, 9); picWrite_(sh, row, 9, pin); w.pic = pin.thumb; }
  w.id = id;
  return { ok: true, work: w };
}

function updateWork_(req) {
  var w = validWork_(req);
  var sh = ownedSheet_('WORK', 8);
  var row = findWorkRow_(sh, req.id);
  if (row < 0) fail_('Entry not found. Please refresh.');
  var rng = sh.getRange(row, 1, 1, 6);
  rng.setNumberFormat('@');
  rng.setValues([[w.date, w.name, w.product, w.number, w.sticker, w.desc]]);
  var pin = picIn_(req);
  if (pin) { picHead_(sh, 9); picWrite_(sh, row, 9, pin); w.pic = pin.clear ? '' : pin.thumb; }
  else { picEnsure_(sh, 13); w.pic = picThumbOf_(sh, row, 9); }
  w.id = String(req.id);
  return { ok: true, work: w };
}

function deleteWork_(req) {
  var sh = ownedSheet_('WORK', 8);
  var row = findWorkRow_(sh, req.id);
  if (row < 0) fail_('Entry not found. Please refresh.');
  sh.deleteRow(row);
  return { ok: true };
}

// ---------- PASSWORD MANAGER ----------
// Sheet "Password Manager": Website URL | User ID | Password | ID | Owner   (every user only sees / changes their own rows)
function readPw_() {
  var sh = ownedSheet_('PW', 5);
  var last = sh.getLastRow();
  if (last < 2) return [];
  var vals = sh.getRange(2, 1, last - 1, 5).getValues();
  var out = [], dirty = false;
  vals.forEach(function (r) {
    if (r[0] === '' && r[1] === '' && r[2] === '') return;
    var id = String(r[3] || '').trim();
    if (!id) { id = Utilities.getUuid().slice(0, 8); r[3] = id; dirty = true; }
    if (ownerOf_(r[4]) !== CTX.owner) return;
    out.push({ id: id, url: String(r[0]), user: String(r[1]), pass: String(r[2]) });
  });
  if (dirty) sh.getRange(2, 4, vals.length, 1).setValues(vals.map(function (r) { return [r[3]]; }));
  return out;
}
function validPw_(req) {
  var p = {
    url: String(req.url || '').trim().slice(0, 500),
    user: String(req.user || '').trim().slice(0, 200),
    pass: String(req.pass === undefined || req.pass === null ? '' : req.pass).slice(0, 200)
  };
  if (!(p.url || p.user || p.pass)) fail_('Fill in at least one field.');
  return p;
}
function findPwRow_(sh, id) {
  var last = sh.getLastRow();
  if (last < 2) return -1;
  var v = sh.getRange(2, 4, last - 1, 2).getValues();            // ID, Owner
  for (var i = 0; i < v.length; i++) if (String(v[i][0]) === String(id) && ownerOf_(v[i][1]) === CTX.owner) return i + 2;
  return -1;
}
function addPw_(req) {
  var p = validPw_(req);
  var sh = ownedSheet_('PW', 5);
  var row = sh.getLastRow() + 1;
  var id = Utilities.getUuid().slice(0, 8);
  var rng = sh.getRange(row, 1, 1, 5);
  rng.setNumberFormat('@');
  rng.setValues([[p.url, p.user, p.pass, id, CTX.owner]]);
  p.id = id;
  return { ok: true, pw: p };
}
function updatePw_(req) {
  var p = validPw_(req);
  var sh = ownedSheet_('PW', 5);
  var row = findPwRow_(sh, req.id);
  if (row < 0) fail_('Entry not found. Please refresh.');
  var rng = sh.getRange(row, 1, 1, 3);
  rng.setNumberFormat('@');
  rng.setValues([[p.url, p.user, p.pass]]);
  p.id = String(req.id);
  return { ok: true, pw: p };
}
function deletePw_(req) {
  var sh = ownedSheet_('PW', 5);
  var row = findPwRow_(sh, req.id);
  if (row < 0) fail_('Entry not found. Please refresh.');
  sh.deleteRow(row);
  return { ok: true };
}

// Links: Movie / Web Series / Anime bookmarks (every user only sees / changes their own rows)
var LINK_TYPES = { Movie: 1, 'Web Series': 1, Anime: 1 };
// Name / Type / Link are stored ENCRYPTED in the sheet (AES-256-GCM by server.js, text starts with "enc:"), so nobody can read them there.
// Old plain rows are encrypted automatically the next time Links are read.
function lkEnc_(v) {
  v = String(v == null ? '' : v);
  if (v === '' || v.indexOf('enc:') === 0 || typeof ksEnc_ !== 'function') return v;
  return 'enc:' + ksEnc_(v);
}
function lkDec_(v) {
  v = String(v == null ? '' : v);
  if (v.indexOf('enc:') !== 0 || typeof ksDec_ !== 'function') return v;
  return ksDec_(v.slice(4));
}
function readLink_() {
  var sh = ownedSheet_('LINK', 5);
  var last = sh.getLastRow();
  if (last < 2) return [];
  var vals = sh.getRange(2, 1, last - 1, 5).getValues();
  var out = [], dirty = false, plain = false;
  vals.forEach(function (r) {
    if (r[0] === '' && r[1] === '' && r[2] === '') return;
    var id = String(r[3] || '').trim();
    if (!id) { id = Utilities.getUuid().slice(0, 8); r[3] = id; dirty = true; }
    if (typeof ksEnc_ === 'function') for (var c = 0; c < 3; c++) if (String(r[c]) !== '' && String(r[c]).indexOf('enc:') !== 0) plain = true;
    if (ownerOf_(r[4]) !== CTX.owner) return;
    out.push({ id: id, name: lkDec_(r[0]), type: lkDec_(r[1]), link: lkDec_(r[2]) });
  });
  if (dirty) sh.getRange(2, 4, vals.length, 1).setValues(vals.map(function (r) { return [r[3]]; }));
  if (plain) {                                                   // one-time: lock the old readable rows
    var rg = sh.getRange(2, 1, vals.length, 3);
    rg.setNumberFormat('@');
    rg.setValues(vals.map(function (r) { return [lkEnc_(r[0]), lkEnc_(r[1]), lkEnc_(r[2])]; }));
  }
  return out;
}
function validLink_(req) {
  var type = String(req.type || '').trim();
  if (!LINK_TYPES[type]) type = 'Movie';
  var p = {
    name: String(req.name || '').trim().slice(0, 300),
    type: type,
    link: String(req.link || '').trim().slice(0, 1000)
  };
  if (!(p.name || p.link)) fail_('Fill in at least one field.');
  return p;
}
function findLinkRow_(sh, id) {
  var last = sh.getLastRow();
  if (last < 2) return -1;
  var v = sh.getRange(2, 4, last - 1, 2).getValues();            // ID, Owner
  for (var i = 0; i < v.length; i++) if (String(v[i][0]) === String(id) && ownerOf_(v[i][1]) === CTX.owner) return i + 2;
  return -1;
}
function addLink_(req) {
  var p = validLink_(req);
  var sh = ownedSheet_('LINK', 5);
  var row = sh.getLastRow() + 1;
  var id = Utilities.getUuid().slice(0, 8);
  var rng = sh.getRange(row, 1, 1, 5);
  rng.setNumberFormat('@');
  rng.setValues([[lkEnc_(p.name), lkEnc_(p.type), lkEnc_(p.link), id, CTX.owner]]);
  p.id = id;
  return { ok: true, link: p };
}
function updateLink_(req) {
  var p = validLink_(req);
  var sh = ownedSheet_('LINK', 5);
  var row = findLinkRow_(sh, req.id);
  if (row < 0) fail_('Entry not found. Please refresh.');
  var rng = sh.getRange(row, 1, 1, 3);
  rng.setNumberFormat('@');
  rng.setValues([[lkEnc_(p.name), lkEnc_(p.type), lkEnc_(p.link)]]);
  p.id = String(req.id);
  return { ok: true, link: p };
}
function deleteLink_(req) {
  var sh = ownedSheet_('LINK', 5);
  var row = findLinkRow_(sh, req.id);
  if (row < 0) fail_('Entry not found. Please refresh.');
  sh.deleteRow(row);
  return { ok: true };
}

// ---------- Device Notes (All Options > Configuration) ----------
// One sheet, two kinds of rows:  D = a device (iPhone, Samsung ...)   N = a note that belongs to a device (Device ID column).
// Like Links: every user (or group) only sees / changes its own rows, and sees them on every phone it logs in on.
// Columns: Kind | Name / Title | Note text | ID | Owner | Device ID | Updated (ms)
function devRows_(sh) {
  var last = sh.getLastRow();
  if (last < 2) return [];
  return sh.getRange(2, 1, last - 1, 7).getValues();
}
function readDev_() {
  var sh = ownedSheet_('DEV', 5), rows = devRows_(sh), devs = [], byId = {};
  rows.forEach(function (r) {
    if (String(r[0]) !== 'D' || ownerOf_(r[4]) !== CTX.owner) return;
    var d = { id: String(r[3]), name: String(r[1]), at: Number(r[6]) || 0, notes: [] };
    byId[d.id] = d; devs.push(d);
  });
  rows.forEach(function (r) {
    if (String(r[0]) !== 'N' || ownerOf_(r[4]) !== CTX.owner) return;
    var d = byId[String(r[5])]; if (!d) return;
    d.notes.push({ id: String(r[3]), title: String(r[1]), text: String(r[2]), at: Number(r[6]) || 0 });
  });
  return devs;
}
function findDevRow_(sh, kind, id) {
  var rows = devRows_(sh);
  for (var i = 0; i < rows.length; i++) if (String(rows[i][0]) === kind && String(rows[i][3]) === String(id) && ownerOf_(rows[i][4]) === CTX.owner) return i + 2;
  return -1;
}
function putDevRow_(sh, row, vals) {
  var rng = sh.getRange(row, 1, 1, 7);
  rng.setNumberFormat('@');
  rng.setValues([vals]);
}
function addDevice_(req) {
  var name = String(req.name || '').trim().slice(0, 60);
  if (!name) fail_('Enter the device name.');
  var sh = ownedSheet_('DEV', 5), id = 'DV' + Utilities.getUuid().replace(/-/g, '').slice(0, 7), at = Date.now();
  putDevRow_(sh, sh.getLastRow() + 1, ['D', name, '', id, CTX.owner, '', String(at)]);
  return { ok: true, device: { id: id, name: name, at: at, notes: [] } };
}
function updateDevice_(req) {
  var name = String(req.name || '').trim().slice(0, 60);
  if (!name) fail_('Enter the device name.');
  var sh = ownedSheet_('DEV', 5), row = findDevRow_(sh, 'D', req.id);
  if (row < 0) fail_('Device not found. Please refresh.');
  var at = Date.now();
  putDevRow_(sh, row, ['D', name, '', String(req.id), CTX.owner, '', String(at)]);
  return { ok: true, device: { id: String(req.id), name: name, at: at } };
}
function deleteDevice_(req) {
  var sh = ownedSheet_('DEV', 5), id = String(req.id || '');
  if (findDevRow_(sh, 'D', id) < 0) fail_('Device not found. Please refresh.');
  var rows = devRows_(sh), del = [];
  rows.forEach(function (r, i) {
    if (ownerOf_(r[4]) !== CTX.owner) return;
    if ((String(r[0]) === 'D' && String(r[3]) === id) || (String(r[0]) === 'N' && String(r[5]) === id)) del.push(i + 2);
  });
  for (var k = del.length - 1; k >= 0; k--) sh.deleteRow(del[k]);        // bottom to top, so the row numbers stay right
  return { ok: true };
}
function validDevNote_(req) {
  var p = { title: String(req.title || '').trim().slice(0, 120), text: String(req.text || '').trim().slice(0, 5000) };
  if (!p.title && !p.text) fail_('Write something first.');
  return p;
}
function addDevNote_(req) {
  var p = validDevNote_(req), sh = ownedSheet_('DEV', 5), did = String(req.deviceId || '');
  if (findDevRow_(sh, 'D', did) < 0) fail_('Device not found. Please refresh.');
  var id = 'DN' + Utilities.getUuid().replace(/-/g, '').slice(0, 7), at = Date.now();
  putDevRow_(sh, sh.getLastRow() + 1, ['N', p.title, p.text, id, CTX.owner, did, String(at)]);
  return { ok: true, note: { id: id, title: p.title, text: p.text, at: at } };
}
function updateDevNote_(req) {
  var p = validDevNote_(req), sh = ownedSheet_('DEV', 5), row = findDevRow_(sh, 'N', req.id);
  if (row < 0) fail_('Note not found. Please refresh.');
  var did = String(sh.getRange(row, 6).getValue()), at = Date.now();
  putDevRow_(sh, row, ['N', p.title, p.text, String(req.id), CTX.owner, did, String(at)]);
  return { ok: true, note: { id: String(req.id), title: p.title, text: p.text, at: at } };
}
function deleteDevNote_(req) {
  var sh = ownedSheet_('DEV', 5), row = findDevRow_(sh, 'N', req.id);
  if (row < 0) fail_('Note not found. Please refresh.');
  sh.deleteRow(row);
  return { ok: true };
}

// ---------- LIC policies ----------
// Customer Name | Policy Number | Amount | Start Date | End Date | Premium Frequency | ID | Owner | Renewal Due Date
// Dates are kept as plain "yyyy-MM-dd" strings. The maturity countdown AND the next-renewal-due countdown
// are never stored - both are worked out fresh in the browser (see licNextRenewal() / licTick() in app.js).
// "Renewal Due Date" is entered ONCE (the premium due date); the app repeats it every month / quarter /
// half-year / year (per Premium Frequency) and always shows the next one. If it is empty, the Start Date is used.
// It lives in column I (9) so the Owner column (H, 8) stays where older sheets and adoptData_() expect it.
var LIC_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
var LIC_FREQS = { monthly: 1, quarterly: 1, halfyearly: 1, yearly: 1 };   // '' = one-time / single premium (no renewal)
// the LIC sheet with its extra columns (older sheets get them added automatically):
// I = Renewal Due Date | J = Policy Name | K = Total Policy Amount | L = Nominee | M = Customer Mobile | N = More Details (JSON of the extra fields you add yourself)
var LIC_EXTRA_HDR = ['Policy Name', 'Total Policy Amount', 'Nominee', 'Customer Mobile', 'More Details (JSON)'];
// O (15) = Group ID (policy group; the list of groups lives in the "Rack Config" sheet under type "LicGroups")
function licSheet_() {
  var sh = ownedSheet_('LIC', 8);
  if (sh.getMaxColumns() < 15) sh.insertColumnsAfter(sh.getMaxColumns(), 15 - sh.getMaxColumns());
  var h = sh.getRange(1, 9);
  if (String(h.getValue()) !== 'Renewal Due Date') {
    h.setNumberFormat('@'); h.setValue('Renewal Due Date'); h.setFontWeight('bold');
    sh.getRange('I:I').setNumberFormat('@');
  }
  if (String(sh.getRange(1, 10).getValue()) !== 'Policy Name') {
    var hx = sh.getRange(1, 10, 1, 5);
    hx.setNumberFormat('@'); hx.setValues([LIC_EXTRA_HDR]); hx.setFontWeight('bold');
    sh.getRange('J:N').setNumberFormat('@');
  }
  if (String(sh.getRange(1, 15).getValue()) !== 'Group ID') {
    var hg = sh.getRange(1, 15);
    hg.setNumberFormat('@'); hg.setValue('Group ID'); hg.setFontWeight('bold');
    sh.getRange('O:O').setNumberFormat('@');
  }
  picHead_(sh, 16);
  return sh;
}
// names of the extra fields this owner added (stored in the "Rack Config" sheet under type "LicFields")
function readLicFields_() {
  var sh = rackCfgSheet_(), last = sh.getLastRow(), out = [];
  if (last < 2) return out;
  sh.getRange(2, 1, last - 1, 4).getValues().forEach(function (r) {
    if (String(r[0]) !== 'LicFields' || ownerOf_(r[3]) !== CTX.owner) return;
    try { var v = JSON.parse(String(r[2])); if (Array.isArray(v)) out = v.map(String); } catch (e) {}
  });
  return out;
}
// policy groups of this owner: [{ id, name }]
function readLicGroups_() {
  var sh = rackCfgSheet_(), last = sh.getLastRow(), out = [];
  if (last < 2) return out;
  sh.getRange(2, 1, last - 1, 4).getValues().forEach(function (r) {
    if (String(r[0]) !== 'LicGroups' || ownerOf_(r[3]) !== CTX.owner) return;
    try {
      var v = JSON.parse(String(r[2]));
      if (Array.isArray(v)) out = v.filter(function (g) { return g && g.id && g.name; }).map(function (g) { return { id: String(g.id), name: String(g.name) }; });
    } catch (e) {}
  });
  return out;
}
function licExtraClean_(inp) {
  var names = readLicFields_(), out = {};
  if (!inp || typeof inp !== 'object') return out;
  names.forEach(function (n) {
    var v = inp[n];
    if (v === undefined || v === null) return;
    v = String(v).replace(/[\r\n\t]+/g, ' ').trim().slice(0, 300);
    if (v) out[n] = v;
  });
  return out;
}
function readLic_() {
  var sh = licSheet_();
  var last = sh.getLastRow();
  if (last < 2) return [];
  var vals = sh.getRange(2, 1, last - 1, 16).getValues();
  picEnsure_(sh, licPpCol_(LIC_PP_N) + PIC_CHUNKS);
  var ppc = []; for (var q = 1; q <= LIC_PP_N; q++) ppc.push(sh.getRange(2, licPpCol_(q), last - 1, 1).getValues());      // only the thumbnails
  var gids = {}; readLicGroups_().forEach(function (g) { gids[g.id] = 1; });
  var out = [], dirty = false;
  vals.forEach(function (r, ri) {
    if (r[0] === '' && r[1] === '' && r[2] === '') return;
    var id = String(r[6] || '').trim();
    if (!id) { id = Utilities.getUuid().slice(0, 8); r[6] = id; dirty = true; }
    if (ownerOf_(r[7]) !== CTX.owner) return;
    var freq = String(r[5] || '').trim().toLowerCase();
    var ex = {}; try { var j = JSON.parse(String(r[13] || '{}')); if (j && typeof j === 'object' && !Array.isArray(j)) ex = j; } catch (e) {}
    out.push({ id: id, name: String(r[0]), policyNo: String(r[1]), amount: Number(r[2]) || 0,
      startDate: LIC_DATE_RE.test(r[3]) ? String(r[3]) : '', endDate: LIC_DATE_RE.test(r[4]) ? String(r[4]) : '',
      freq: LIC_FREQS[freq] ? freq : '', dueDate: LIC_DATE_RE.test(r[8]) ? String(r[8]) : '',
      policyName: String(r[9] || ''), totalAmount: Number(r[10]) || 0, nominee: String(r[11] || ''), phone: String(r[12] || ''), extra: ex, group: gids[String(r[14] || '')] ? String(r[14]) : '', pic: String(r[15] || ''),
      pp: ppc.map(function (c) { return String(c[ri][0] || ''); }), paid: licPaidGet_(id) });
  });
  if (dirty) sh.getRange(2, 7, vals.length, 1).setValues(vals.map(function (r) { return [r[6]]; }));
  return out;
}
// premium months already paid, per policy: ["2027-01", ...]. Kept outside the sheet columns, so editing a policy never wipes it.
function licPaidGet_(id) {
  try { var v = JSON.parse(PropertiesService.getScriptProperties().getProperty('LICPAID_' + id) || '[]'); return Array.isArray(v) ? v : []; } catch (e) { return []; }
}
function setLicPaid_(req) {
  var month = String(req.month || '');
  if (!/^\d{4}-\d{2}$/.test(month)) fail_('Invalid month.');
  if (findLicRow_(licSheet_(), req.id) < 0) fail_('Entry not found. Please refresh.');
  var list = licPaidGet_(req.id).filter(function (m) { return m !== month; });
  if (req.paid === true || req.paid === 'true') list.push(month);
  list = list.sort().slice(-240);
  PropertiesService.getScriptProperties().setProperty('LICPAID_' + String(req.id), JSON.stringify(list));
  return { ok: true, id: String(req.id), paid: list };
}
function validLic_(req) {
  function dt(v) { v = String(v || '').trim(); return LIC_DATE_RE.test(v) ? v : ''; }
  var freq = String(req.freq || '').trim().toLowerCase();
  var p = {
    name: String(req.name || '').trim().slice(0, 200),
    policyNo: String(req.policyNo || '').trim().slice(0, 80),
    amount: Math.max(0, Number(req.amount) || 0),
    startDate: dt(req.startDate), endDate: dt(req.endDate), dueDate: dt(req.dueDate),
    freq: LIC_FREQS[freq] ? freq : '',
    policyName: String(req.policyName || '').trim().slice(0, 200),
    totalAmount: Math.max(0, Number(req.totalAmount) || 0),
    nominee: String(req.nominee || '').trim().slice(0, 200),
    phone: String(req.phone || '').trim().slice(0, 30),
    extra: licExtraClean_(req.extra),
    group: ''
  };
  var gid = String(req.group || '').trim();
  if (gid) readLicGroups_().forEach(function (g) { if (g.id === gid) p.group = gid; });
  if (!(p.name || p.policyNo)) fail_('Fill in at least the customer name or policy number.');
  if (p.startDate && p.endDate && p.endDate < p.startDate) fail_('Ending date cannot be before the starting date.');
  return p;
}
function findLicRow_(sh, id) {
  var last = sh.getLastRow();
  if (last < 2) return -1;
  var v = sh.getRange(2, 7, last - 1, 2).getValues();            // ID, Owner
  for (var i = 0; i < v.length; i++) if (String(v[i][0]) === String(id) && ownerOf_(v[i][1]) === CTX.owner) return i + 2;
  return -1;
}
// ---------- LIC backup / restore (JSON file). A few policies per request, because photos are big ----------
function licBackup_(req) {
  var all = readLic_(), from = Math.max(0, Number(req.offset) || 0), sh = licSheet_();
  function full(row, col) { return sh.getRange(row, col + 1, 1, PIC_CHUNKS).getValues()[0].join(''); }
  var items = all.slice(from, from + 4).map(function (x) {
    var row = findLicRow_(sh, x.id);
    if (x.pic) x.picFull = full(row, 16);
    x.ppFull = (x.pp || []).map(function (t, i) { return t ? full(row, licPpCol_(i + 1)) : ''; });
    return x;
  });
  return { ok: true, items: items, total: all.length, fields: readLicFields_(), groups: readLicGroups_() };
}
function licRestore_(req) {                      // adds ONE policy; never changes or deletes what is already there
  var x = req.item || {};
  var fields = readLicFields_(), groups = readLicGroups_(), nf = false, ng = false;
  (Array.isArray(req.fields) ? req.fields : []).forEach(function (n) { n = String(n).trim().slice(0, 40); if (n && fields.indexOf(n) < 0) { fields.push(n); nf = true; } });
  if (nf) rackCfgSet_('LicFields', '*', fields);
  var gid = '';
  (Array.isArray(req.groups) ? req.groups : []).forEach(function (q) {
    if (!q || !q.id || !q.name) return;
    var have = groups.filter(function (g) { return g.id === q.id || g.name.toLowerCase() === String(q.name).toLowerCase(); })[0];
    if (!have) { have = { id: String(q.id), name: String(q.name).slice(0, 60) }; groups.push(have); ng = true; }
    if (q.id === x.group) gid = have.id;
  });
  if (ng) rackCfgSet_('LicGroups', '*', groups);
  var p = validLic_(x); p.group = gid;
  var same = readLic_().some(function (y) { return y.id === x.id || (y.policyNo === p.policyNo && y.name === p.name && y.startDate === p.startDate); });
  if (same) return { ok: true, added: 0 };
  var sh = licSheet_(), row = sh.getLastRow() + 1, id = String(x.id || '');
  var used = row > 2 ? sh.getRange(2, 7, row - 2, 1).getValues().map(function (r) { return String(r[0]); }) : [];
  if (!/^[\w-]{4,40}$/.test(id) || used.indexOf(id) >= 0) id = Utilities.getUuid().slice(0, 8);
  var rng = sh.getRange(row, 1, 1, 15);
  rng.setNumberFormat('@');
  rng.setValues([[p.name, p.policyNo, p.amount, p.startDate, p.endDate, p.freq, id, CTX.owner, p.dueDate,
    p.policyName, p.totalAmount, p.nominee, p.phone, JSON.stringify(p.extra), p.group]]);
  var pin = picIn_({ picFull: x.picFull, picThumb: x.pic });
  if (pin && !pin.clear) picWrite_(sh, row, 16, pin);
  licPpWrite_(sh, row, licPpIn_({ pp: (x.ppFull || []).map(function (f, i) { return { n: i + 1, full: f, thumb: (x.pp || [])[i] }; }).filter(function (o) { return o.full; }) }));
  var paid = (Array.isArray(x.paid) ? x.paid : []).filter(function (m) { return /^\d{4}-\d{2}$/.test(m); }).slice(-240);
  if (paid.length) PropertiesService.getScriptProperties().setProperty('LICPAID_' + id, JSON.stringify(paid));
  return { ok: true, added: 1 };
}
function addLic_(req) {
  var p = validLic_(req);
  var sh = licSheet_();
  var row = sh.getLastRow() + 1;
  var id = Utilities.getUuid().slice(0, 8);
  var rng = sh.getRange(row, 1, 1, 15);
  rng.setNumberFormat('@');
  rng.setValues([[p.name, p.policyNo, p.amount, p.startDate, p.endDate, p.freq, id, CTX.owner, p.dueDate,
    p.policyName, p.totalAmount, p.nominee, p.phone, JSON.stringify(p.extra), p.group]]);
  var pin = picIn_(req); p.pic = '';
  if (pin && !pin.clear) { picWrite_(sh, row, 16, pin); p.pic = pin.thumb; }
  licPpWrite_(sh, row, licPpIn_(req)); p.pp = licPpThumbs_(sh, row);
  p.id = id;
  return { ok: true, lic: p };
}
function updateLic_(req) {
  var p = validLic_(req);
  var sh = licSheet_();
  var row = findLicRow_(sh, req.id);
  if (row < 0) fail_('Entry not found. Please refresh.');
  var rng = sh.getRange(row, 1, 1, 6);
  rng.setNumberFormat('@');
  rng.setValues([[p.name, p.policyNo, p.amount, p.startDate, p.endDate, p.freq]]);
  var rd = sh.getRange(row, 9);
  rd.setNumberFormat('@');
  rd.setValue(p.dueDate);
  var rx = sh.getRange(row, 10, 1, 5);
  rx.setNumberFormat('@');
  rx.setValues([[p.policyName, p.totalAmount, p.nominee, p.phone, JSON.stringify(p.extra)]]);
  var rg = sh.getRange(row, 15);
  rg.setNumberFormat('@');
  rg.setValue(p.group);
  var pin = picIn_(req);
  if (pin) { picWrite_(sh, row, 16, pin); p.pic = pin.clear ? '' : pin.thumb; }
  else p.pic = picThumbOf_(sh, row, 16);
  licPpWrite_(sh, row, licPpIn_(req)); p.pp = licPpThumbs_(sh, row);
  p.id = String(req.id);
  return { ok: true, lic: p };
}
// rename / add / remove the extra fields. x.o = old name ('' for a new one), x.n = new name. Typed values follow a rename.
function saveLicFields_(req) {
  var inp = req.fields;
  if (!Array.isArray(inp)) fail_('Invalid list.');
  var names = [], olds = [], seen = {};
  inp.forEach(function (x) {
    var n = String(x && x.n !== undefined ? x.n : '').trim().slice(0, 40), o = String(x && x.o ? x.o : '');
    if (!n || seen[n.toLowerCase()]) return;
    seen[n.toLowerCase()] = 1; names.push(n); olds.push(o);
  });
  if (names.length > 20) fail_('At most 20 extra fields are allowed.');
  if (CTX.role !== 'admin') {                                    // removing a field needs the admin's approval (requestDelete, kind 'licf')
    var keptOld = {}; olds.forEach(function (o) { if (o) keptOld[o] = 1; });
    var gone = readLicFields_().filter(function (n) { return !keptOld[n]; });
    if (gone.length) fail_('Removing a field needs the admin\'s approval. Use "Request delete" on it.', 'PERM');
  }
  var sh = licSheet_(), last = sh.getLastRow();
  if (last >= 2) {
    var own = sh.getRange(2, 8, last - 1, 1).getValues(), js = sh.getRange(2, 14, last - 1, 1).getValues(), changed = false;
    for (var i = 0; i < js.length; i++) {
      if (ownerOf_(own[i][0]) !== CTX.owner || !String(js[i][0] || '').trim()) continue;
      var old = {}; try { old = JSON.parse(String(js[i][0])) || {}; } catch (e) { old = {}; }
      var nv = {};
      names.forEach(function (n, k) { var v = olds[k] ? old[olds[k]] : undefined; if (v !== undefined && String(v) !== '') nv[n] = String(v); });
      var out = Object.keys(nv).length ? JSON.stringify(nv) : '';
      if (out !== String(js[i][0])) { js[i][0] = out; changed = true; }
    }
    if (changed) { var rg = sh.getRange(2, 14, last - 1, 1); rg.setNumberFormat('@'); rg.setValues(js); }
  }
  rackCfgSet_('LicFields', '*', names.length ? names : null);
  return { ok: true, fields: names };
}
// ---- policy groups: add / rename (id given), delete, and move policies into a group ----
function licGroupId_(groups) {
  var id; do { id = 'g' + Utilities.getUuid().slice(0, 6); } while (groups.some(function (g) { return g.id === id; }));
  return id;
}
function saveLicGroup_(req) {
  var groups = readLicGroups_();
  var name = String(req.name || '').replace(/[\r\n\t]+/g, ' ').trim().slice(0, 60);
  if (!name) fail_('Group name is required.');
  var id = String(req.id || '').trim(), cur = null;
  if (id) {
    groups.forEach(function (g) { if (g.id === id) cur = g; });
    if (!cur) fail_('Group not found. Please refresh.');
  }
  if (groups.some(function (g) { return (!cur || g.id !== cur.id) && g.name.toLowerCase() === name.toLowerCase(); })) fail_('A group with that name already exists.');
  if (cur) cur.name = name;
  else {
    if (groups.length >= 50) fail_('At most 50 groups are allowed.');
    cur = { id: licGroupId_(groups), name: name };
    groups.push(cur);
  }
  rackCfgSet_('LicGroups', '*', groups);
  return { ok: true, group: cur, groups: groups };
}
// policies of a deleted group are NOT deleted - they just become "no group"
function deleteLicGroup_(req) {
  var id = String(req.id || '').trim();
  var groups = readLicGroups_();
  var keep = groups.filter(function (g) { return g.id !== id; });
  if (keep.length === groups.length) fail_('Group not found. Please refresh.');
  var sh = licSheet_(), last = sh.getLastRow(), freed = 0;
  if (last >= 2) {
    var own = sh.getRange(2, 8, last - 1, 1).getValues(), gv = sh.getRange(2, 15, last - 1, 1).getValues(), changed = false;
    for (var i = 0; i < gv.length; i++) {
      if (ownerOf_(own[i][0]) === CTX.owner && String(gv[i][0]) === id) { gv[i][0] = ''; changed = true; freed++; }
    }
    if (changed) { var rg = sh.getRange(2, 15, last - 1, 1); rg.setNumberFormat('@'); rg.setValues(gv); }
  }
  rackCfgSet_('LicGroups', '*', keep.length ? keep : null);
  return { ok: true, groups: keep, freed: freed };
}
// req.ids = policy ids, req.group = group id ('' = take them out of every group)
function setLicGroup_(req) {
  var ids = Array.isArray(req.ids) ? req.ids.map(String) : [];
  if (!ids.length) fail_('Select at least one policy.');
  var gid = String(req.group || '').trim();
  if (gid && !readLicGroups_().some(function (g) { return g.id === gid; })) fail_('Group not found. Please refresh.');
  var sh = licSheet_(), last = sh.getLastRow(), n = 0;
  if (last >= 2) {
    var v = sh.getRange(2, 7, last - 1, 2).getValues(), gv = sh.getRange(2, 15, last - 1, 1).getValues();
    for (var i = 0; i < v.length; i++) {
      if (ids.indexOf(String(v[i][0])) >= 0 && ownerOf_(v[i][1]) === CTX.owner) { gv[i][0] = gid; n++; }
    }
    if (n) { var rg = sh.getRange(2, 15, last - 1, 1); rg.setNumberFormat('@'); rg.setValues(gv); }
  }
  return { ok: true, moved: n, group: gid };
}
function deleteLic_(req) {
  var sh = licSheet_();
  var row = findLicRow_(sh, req.id);
  if (row < 0) fail_('Entry not found. Please refresh.');
  sh.deleteRow(row);
  return { ok: true };
}

// ---------- VCS complaints ----------
// ONE shared sheet (not per-owner): a complaint is visible to the person who logged it, the person it is assigned to,
// and every admin. Columns: ID | Complaint | Details | Logged By ID | Logged By | Logged At | Assigned To ID |
// Assigned To | Status | Updated At | Updated By | Updates (running note log, one line per update)
var VCS_STATUSES = { Open: 1, Pending: 1, Closed: 1 };
// people a complaint can be assigned to: active accounts that can open the VCS tab (admins always can)
function vcsUsers_() {
  var s = readSettings_().values, out = [];
  var a = getAccount_('ADMIN', s);
  if (a) out.push({ id: 'ADMIN', name: a.name || a.username || 'Admin' });
  readUsers_().forEach(function (u) {
    if (u.active && (u.role === 'admin' || (u.perms && u.perms.vcs !== 'none'))) out.push({ id: u.id, name: u.name || u.username });
  });
  return out;
}
// name of the person making the request (the main admin's name lives in the Settings sheet)
function vcsWho_() {
  var n = CTX.name || CTX.username;
  if (n) return n;
  var a = getAccount_(CTX.uid, readSettings_().values);
  return (a && (a.name || a.username)) || 'User';
}
// the VCS sheet with its "Updates" column (older sheets get it added automatically)
function vcsSheet_() {
  var sh = getSheet_('VCS');
  if (sh.getMaxColumns() < 12) sh.insertColumnsAfter(sh.getMaxColumns(), 12 - sh.getMaxColumns());
  var h = sh.getRange(1, 12);
  if (String(h.getValue()) !== 'Updates') { h.setNumberFormat('@'); h.setValue('Updates'); h.setFontWeight('bold'); sh.getRange('L:L').setNumberFormat('@'); }
  return sh;
}
function vcsSeen_(r) {
  return CTX.role === 'admin' || String(r[3]) === CTX.uid || String(r[6]) === CTX.uid;
}
function vcsOut_(r) {
  var st = String(r[8]);
  return { id: String(r[0]), title: String(r[1]), details: String(r[2]), byId: String(r[3]), byName: String(r[4]), at: tsStr_(r[5]),
    toId: String(r[6]), toName: String(r[7]), status: VCS_STATUSES[st] ? st : 'Open', updAt: tsStr_(r[9]), updBy: String(r[10]), log: String(r[11] || '') };
}
function readVcs_() {
  var sh = vcsSheet_(), last = sh.getLastRow();
  if (last < 2) return [];
  var out = [];
  sh.getRange(2, 1, last - 1, 12).getValues().forEach(function (r) {
    if (!has_(r[0]) || (!has_(r[1]) && !has_(r[2]))) return;
    if (!vcsSeen_(r)) return;
    out.push(vcsOut_(r));
  });
  return out.reverse();                              // newest first
}
function findVcsRow_(sh, id) {
  var last = sh.getLastRow();
  if (last < 2) return -1;
  var v = sh.getRange(2, 1, last - 1, 12).getValues();
  for (var i = 0; i < v.length; i++) if (String(v[i][0]) === String(id)) return vcsSeen_(v[i]) ? i + 2 : -1;
  return -1;
}
function vcsAssignee_(toId) {
  toId = String(toId || '').trim();
  if (!toId) return { id: '', name: '' };
  var u = vcsUsers_().filter(function (x) { return x.id === toId; })[0];
  if (!u) fail_('That user cannot be given complaints (not found, disabled, or has no access to this tab).');
  return u;
}
function addVcs_(req) {
  var title = String(req.title || '').trim().slice(0, 300);
  if (!title) fail_('Write the complaint first.');
  var details = String(req.details || '').trim().slice(0, 3000);
  var to = vcsAssignee_(req.toId);
  var sh = vcsSheet_();
  var row = sh.getLastRow() + 1, id = Utilities.getUuid().slice(0, 8), now = nowStr_(), who = vcsWho_();
  var rec = [id, title, details, CTX.uid, who, now, to.id, to.name, 'Open', now, who, ''];
  var rng = sh.getRange(row, 1, 1, 12);
  rng.setNumberFormat('@');
  rng.setValues([rec]);
  return { ok: true, vcs: vcsOut_(rec) };
}
function updateVcs_(req) {
  var sh = vcsSheet_();
  var row = findVcsRow_(sh, req.id);
  if (row < 0) fail_('Complaint not found. Please refresh.');
  var st = String(req.status || '').trim();
  if (!VCS_STATUSES[st]) fail_('Status must be Open, Pending or Closed.');
  var to = vcsAssignee_(req.toId);
  var note = String(req.note || '').trim().slice(0, 1000), now = nowStr_(), who = vcsWho_();
  var rng = sh.getRange(row, 7, 1, 5);
  rng.setNumberFormat('@');
  rng.setValues([[to.id, to.name, st, now, who]]);
  if (note) {                                          // add to the running update log (newest at the bottom)
    var lc = sh.getRange(row, 12), cur = String(lc.getValue() || '');
    lc.setNumberFormat('@');
    lc.setValue((cur ? cur + '\n' : '') + '[' + now.slice(0, 16) + '] ' + who + ': ' + note);
  }
  return { ok: true, vcs: vcsOut_(sh.getRange(row, 1, 1, 12).getValues()[0]) };
}

// ---------- RACK MAPPING ----------
// Racks numbered 1-100. Every rack has rows named a, b, c, d by default (customisable per rack), e.g. location "12b".
// Every item also has a Category (Carton / Inner by default - the list can be extended).
// Rack | Row | Item Name | INS Number | (old Qty) | (old Unit) | Note | Updated | ID | Owner | Category | <one number column per category: Carton, Inner, ...>   (like Links: each user / group sees only its own rows)
// Settings live in the "Rack Config" sheet:  Type | Key | Value (JSON) | Owner   ->  Rows / <rack no. or *> / ["a","b"]   and   Cats / * / ["Carton","Inner"]
var RACK_MAX = 100;
var RACK_DEF_ROWS = ['a', 'b', 'c', 'd'], RACK_DEF_CATS = ['Carton', 'Inner'];
var RACK_ROW_RE = /^[A-Za-z0-9 _.\-]{1,12}$/;
// Every category has its OWN number column in this sheet (from column L on, header = category name),
// e.g. "Carton" | "Inner" | ...  An item stores its number in the column of the category chosen for it.
function rackCatCols_(sh, cats) {                     // -> { 'inner': 13, ... }; creates the column of every category that has none yet
  var lc = Math.max(sh.getLastColumn(), 11), map = {};
  if (lc > 11) sh.getRange(1, 12, 1, lc - 11).getValues()[0].forEach(function (h, i) {
    var k = String(h).trim().toLowerCase();
    if (k && map[k] === undefined) map[k] = 12 + i;
  });
  (cats || []).forEach(function (c) {
    var name = String(c).trim(), k = name.toLowerCase();
    if (!k || map[k] !== undefined) return;
    lc += 1;
    if (sh.getMaxColumns() < lc) sh.insertColumnsAfter(sh.getMaxColumns(), lc - sh.getMaxColumns());
    var h = sh.getRange(1, lc); h.setNumberFormat('@'); h.setValue(name); h.setFontWeight('bold');
    sh.getRange(2, lc, Math.max(sh.getMaxRows() - 1, 1), 1).setNumberFormat('@');
    map[k] = lc;
  });
  return map;
}
function rackSheet_() {
  var sh = ownedSheet_('RACK', 10);
  if (sh.getMaxColumns() < 11) sh.insertColumnsAfter(sh.getMaxColumns(), 11 - sh.getMaxColumns());
  var h = sh.getRange(1, 11);
  if (String(h.getValue()) !== 'Category') { h.setNumberFormat('@'); h.setValue('Category'); h.setFontWeight('bold'); sh.getRange('K:K').setNumberFormat('@'); }
  var h4 = sh.getRange(1, 4);
  if (String(h4.getValue()) === 'Item Code') { h4.setNumberFormat('@'); h4.setValue('INS Number'); }
  return sh;
}
function rackNum_(v) { var q = String(v === undefined || v === null ? '' : v).trim(); return (q === '' || isNaN(Number(q))) ? '' : Number(q); }
function rackCanonCat_(cat, cats) {
  for (var i = 0; i < cats.length; i++) if (String(cats[i]).toLowerCase() === cat.toLowerCase()) return String(cats[i]);
  return cat;
}
function rackOut_(r, id, cats, map) {
  var names = (cats || []).slice(), cat = String(r[10] || '').trim() || RACK_DEF_CATS[0];
  cat = rackCanonCat_(cat, names);
  if (names.indexOf(cat) < 0) names.push(cat);
  var nums = {};
  names.forEach(function (c) { var col = map[String(c).trim().toLowerCase()]; nums[c] = col ? rackNum_(r[col - 1]) : ''; });
  if (nums[cat] === '') nums[cat] = rackNum_(r[4]);          // rows saved by the first version kept their number in the old "Qty" column
  return { id: id, rack: String(r[0]).trim(), row: String(r[1]).trim(), name: String(r[2]), code: String(r[3]), note: String(r[6]), at: String(r[7]), cat: cat, nums: nums };
}
function readRack_(cats) {
  cats = cats || RACK_DEF_CATS;
  var sh = rackSheet_(), map = rackCatCols_(sh, cats), last = sh.getLastRow();
  if (last < 2) return [];
  var vals = sh.getRange(2, 1, last - 1, Math.max(sh.getLastColumn(), 11)).getValues();
  var out = [], dirty = false, dirtyId = false;
  vals.forEach(function (r) {
    if (!has_(r[0]) && !has_(r[2])) return;
    var rk = String(r[0]).trim();
    if (/^[A-Za-z]$/.test(rk)) {                      // first version used racks A-Z and rows 1-4: A -> 1 ... Z -> 26, row 1 -> a ...
      r[0] = String(rk.toUpperCase().charCodeAt(0) - 64);
      var n = parseInt(r[1], 10);
      if (n >= 1 && n <= 26) r[1] = String.fromCharCode(96 + n);
      dirty = true;
    }
    var id = String(r[8] || '').trim();
    if (!id) { id = Utilities.getUuid().slice(0, 8); r[8] = id; dirtyId = true; }
    if (ownerOf_(r[9]) !== CTX.owner) return;
    out.push(rackOut_(r, id, cats, map));
  });
  if (dirty) sh.getRange(2, 1, vals.length, 2).setValues(vals.map(function (r) { return [r[0], r[1]]; }));
  if (dirtyId) sh.getRange(2, 9, vals.length, 1).setValues(vals.map(function (r) { return [r[8]]; }));
  return out;
}
function validRack_(req) {
  var rk = String(req.rack === undefined || req.rack === null ? '' : req.rack).trim(), n = parseInt(rk, 10);
  if (!/^\d{1,3}$/.test(rk) || !(n >= 1 && n <= RACK_MAX)) fail_('Choose a rack from 1 to ' + RACK_MAX + '.');
  var row = String(req.row === undefined || req.row === null ? '' : req.row).trim();
  if (!RACK_ROW_RE.test(row)) fail_('Choose the row (letters / numbers only, up to 12 characters).');
  var name = String(req.name || '').trim().slice(0, 200);
  if (!name) fail_('Write the item name.');
  var t = String(req.total === undefined || req.total === null ? '' : req.total).trim(), total = '';
  if (t !== '') { total = Number(t); if (isNaN(total) || total < 0 || total > 100000000) fail_('The total must be a number (0 or more).'); }
  var cat = String(req.cat || '').trim().slice(0, 40) || RACK_DEF_CATS[0];
  return { rack: String(n), row: row, name: name, code: String(req.code || '').trim().slice(0, 60), note: String(req.note || '').trim().slice(0, 500), cat: cat, total: total };
}
function findRackRow_(sh, id) {
  var last = sh.getLastRow();
  if (last < 2) return -1;
  var v = sh.getRange(2, 9, last - 1, 2).getValues();            // ID, Owner
  for (var i = 0; i < v.length; i++) if (String(v[i][0]) === String(id) && ownerOf_(v[i][1]) === CTX.owner) return i + 2;
  return -1;
}
function rackSetNum_(sh, row, map, cat, total) {
  var col = map[String(cat).trim().toLowerCase()];
  if (!col) return;
  var c = sh.getRange(row, col); c.setNumberFormat('@'); c.setValue(total === '' ? '' : String(total));
}
// the category list the sheet needs columns for: the saved categories (+ this item's own, if it was removed from the list)
function rackNeedCats_(p) {
  var cats = readRackCfg_().cats.slice();
  p.cat = rackCanonCat_(p.cat, cats);
  if (cats.indexOf(p.cat) < 0) cats.push(p.cat);
  return cats;
}
function addRack_(req) {
  var p = validRack_(req), sh = rackSheet_(), cats = rackNeedCats_(p), map = rackCatCols_(sh, cats);
  var row = sh.getLastRow() + 1, id = Utilities.getUuid().slice(0, 8), now = nowStr_();
  var rng = sh.getRange(row, 1, 1, 11);
  rng.setNumberFormat('@');
  rng.setValues([[p.rack, p.row, p.name, p.code, '', '', p.note, now, id, CTX.owner, p.cat]]);
  rackSetNum_(sh, row, map, p.cat, p.total);
  return { ok: true, rack: rackOut_(sh.getRange(row, 1, 1, Math.max(sh.getLastColumn(), 11)).getValues()[0], id, cats, map) };
}
function updateRack_(req) {
  var p = validRack_(req), sh = rackSheet_();
  var row = findRackRow_(sh, req.id);
  if (row < 0) fail_('Item not found. Please refresh.');
  var cats = rackNeedCats_(p), map = rackCatCols_(sh, cats), now = nowStr_();
  var old = String(sh.getRange(row, 11).getValue() || '').trim();
  var rng = sh.getRange(row, 1, 1, 8);
  rng.setNumberFormat('@');
  rng.setValues([[p.rack, p.row, p.name, p.code, '', '', p.note, now]]);
  var c = sh.getRange(row, 11); c.setNumberFormat('@'); c.setValue(p.cat);
  if (old && old.toLowerCase() !== p.cat.toLowerCase()) rackSetNum_(sh, row, map, old, '');     // category changed: the number moves to the new column
  rackSetNum_(sh, row, map, p.cat, p.total);
  return { ok: true, rack: rackOut_(sh.getRange(row, 1, 1, Math.max(sh.getLastColumn(), 11)).getValues()[0], String(req.id), cats, map) };
}
function deleteRack_(req) {
  var sh = rackSheet_();
  var row = findRackRow_(sh, req.id);
  if (row < 0) fail_('Item not found. Please refresh.');
  sh.deleteRow(row);
  return { ok: true };
}
// ----- rack settings: custom rows per rack + category list -----
var RACK_DEF_FIELDS = ['Carton', 'Inner', 'Box', 'Scheme', 'INS No.'];
function readRackCfgDefault_() { return { rows: { '*': RACK_DEF_ROWS.slice() }, cats: RACK_DEF_CATS.slice(), fields: RACK_DEF_FIELDS.slice(), data: {}, presets: [] }; }
function rackCfgSheet_() { return ownedSheet_('RACKCFG', 4); }
function readRackCfg_() {
  var cfg = readRackCfgDefault_(), sh = rackCfgSheet_(), last = sh.getLastRow();
  if (last < 2) return cfg;
  sh.getRange(2, 1, last - 1, 4).getValues().forEach(function (r) {
    if (ownerOf_(r[3]) !== CTX.owner) return;
    var v; try { v = JSON.parse(String(r[2])); } catch (e) { return; }
    if (String(r[0]) === 'Presets') { if (Array.isArray(v)) cfg.presets = v; return; }
    if (String(r[0]) === 'Data') { if (v && typeof v === 'object' && !Array.isArray(v)) cfg.data[String(r[1])] = v; return; }
    if (!Array.isArray(v) || !v.length) return;
    v = v.map(String);
    if (String(r[0]) === 'Rows') cfg.rows[String(r[1])] = v;
    else if (String(r[0]) === 'Cats') cfg.cats = v;
    else if (String(r[0]) === 'Fields') cfg.fields = v;
  });
  return cfg;
}
// type, key, value (array)  -> writes / replaces that row.  value === null -> removes it
function rackCfgSet_(type, key, val) {
  var sh = rackCfgSheet_(), last = sh.getLastRow(), row = -1;
  if (last >= 2) {
    var v = sh.getRange(2, 1, last - 1, 4).getValues();
    for (var i = 0; i < v.length; i++) if (String(v[i][0]) === type && String(v[i][1]) === key && ownerOf_(v[i][3]) === CTX.owner) { row = i + 2; break; }
  }
  if (val === null) { if (row > 0) sh.deleteRow(row); return; }
  if (row < 0) row = sh.getLastRow() + 1;
  var rng = sh.getRange(row, 1, 1, 4);
  rng.setNumberFormat('@');
  rng.setValues([[type, key, JSON.stringify(val), CTX.owner]]);
}
function rackCfgClearOverrides_() {
  var sh = rackCfgSheet_(), last = sh.getLastRow();
  if (last < 2) return;
  var v = sh.getRange(2, 1, last - 1, 4).getValues();
  for (var i = v.length - 1; i >= 0; i--) if (String(v[i][0]) === 'Rows' && String(v[i][1]) !== '*' && ownerOf_(v[i][3]) === CTX.owner) sh.deleteRow(i + 2);
}
function cleanList_(arr, max, len, re, what) {
  if (!Array.isArray(arr)) fail_('Invalid list.');
  var out = [], seen = {};
  arr.forEach(function (x) {
    x = String(x === undefined || x === null ? '' : x).trim().slice(0, len);
    if (!x) return;
    if (re && !re.test(x)) fail_(what + ' “' + x + '” has characters that are not allowed.');
    var k = x.toLowerCase();
    if (seen[k]) return;
    seen[k] = 1; out.push(x);
  });
  if (!out.length) fail_('Keep at least one ' + what + '.');
  if (out.length > max) fail_('At most ' + max + ' ' + what + 's are allowed.');
  return out;
}
function saveRackRows_(req) {
  var rows = cleanList_(req.rows, 12, 12, RACK_ROW_RE, 'row');
  var target = String(req.rack === undefined || req.rack === null ? '*' : req.rack).trim();
  if (req.all || target === '*') {
    rackCfgClearOverrides_();
    rackCfgSet_('Rows', '*', rows);
  } else {
    var n = parseInt(target, 10);
    if (!/^\d{1,3}$/.test(target) || !(n >= 1 && n <= RACK_MAX)) fail_('Choose a rack from 1 to ' + RACK_MAX + '.');
    rackCfgSet_('Rows', String(n), rows);
  }
  return { ok: true, cfg: readRackCfg_() };
}
function saveRackCats_(req) {
  var cats = cleanList_(req.cats, 30, 40, null, 'category');
  rackCfgSet_('Cats', '*', cats);
  rackCatCols_(rackSheet_(), cats);                    // one number column per category, right in the sheet
  return { ok: true, cfg: readRackCfg_() };
}

function rackNorm_(o, firstRow) {                          // old saves were flat { field: value } -> treat as the first row
  o = (o && typeof o === 'object') ? o : {};
  var flat = Object.keys(o).some(function (k) { return typeof o[k] !== 'object'; });
  if (!flat) return o;
  var r = {}; r[firstRow] = o; return r;
}
function saveRackFields_(req) {
  var inp = req.fields;
  if (!Array.isArray(inp)) fail_('Invalid list.');
  var names = [], olds = [], seen = {};
  inp.forEach(function (x) {
    var n = String(x && x.n !== undefined ? x.n : '').trim().slice(0, 40), o = String(x && x.o ? x.o : '');
    if (!n || seen[n.toLowerCase()]) return;
    seen[n.toLowerCase()] = 1; names.push(n); olds.push(o);
  });
  if (!names.length) fail_('Keep at least one field.');
  if (names.length > 30) fail_('At most 30 fields are allowed.');
  var cfg = readRackCfg_(), first = (cfg.rows['*'] || RACK_DEF_ROWS)[0];
  Object.keys(cfg.data).forEach(function (rk) {            // keep typed values under renamed fields, drop removed ones (in every row)
    var old = rackNorm_(cfg.data[rk], (cfg.rows[rk] || cfg.rows['*'] || RACK_DEF_ROWS)[0]), nv = {}, any = false;
    Object.keys(old).forEach(function (row) {
      var src = old[row] || {}, rv = {};
      names.forEach(function (n, i) { var val = olds[i] ? src[olds[i]] : undefined; if (val !== undefined && String(val) !== '') { rv[n] = String(val); any = true; } });
      if (Object.keys(rv).length) nv[row] = rv;
    });
    rackCfgSet_('Data', rk, any ? nv : null);
  });
  rackCfgSet_('Fields', '*', names);
  return { ok: true, cfg: readRackCfg_() };
}
function saveRackPresets_(req) {
  var inp = req.presets;
  if (!Array.isArray(inp)) fail_('Invalid list.');
  if (inp.length > 400) fail_('At most 400 INS entries are allowed.');
  var out = [], seen = {};
  inp.forEach(function (x) {
    var n = String(x && x.name !== undefined ? x.name : '').trim().slice(0, 60);
    if (!n || seen[n.toLowerCase()]) return;
    seen[n.toLowerCase()] = 1;
    var vals = (x && Array.isArray(x.vals) ? x.vals : []).slice(0, 8).map(function (v) {
      var num = Math.floor(Number(String(v === undefined || v === null ? '' : v).trim()));
      return (num >= 1 && num <= 999999) ? String(num) : '';
    });
    out.push({ name: n, vals: vals });
  });
  rackCfgSet_('Presets', '*', out.length ? out : null);
  return { ok: true, cfg: readRackCfg_() };
}
function saveRackData_(req) {
  var rk = String(req.rack === undefined || req.rack === null ? '' : req.rack).trim(), n = parseInt(rk, 10);
  if (!/^\d{1,3}$/.test(rk) || !(n >= 1 && n <= RACK_MAX)) fail_('Choose a rack from 1 to ' + RACK_MAX + '.');
  var fields = readRackCfg_().fields, out = {}, any = false, inp = req.values || {};
  Object.keys(inp).slice(0, 24).forEach(function (row) {
    if (!RACK_ROW_RE.test(row)) return;
    var src = inp[row] || {}, rv = {};
    fields.forEach(function (f) { var s = String(src[f] === undefined || src[f] === null ? '' : src[f]).trim().slice(0, 200); if (s) { rv[f] = s; any = true; } });
    if (Object.keys(rv).length) out[row] = rv;
  });
  rackCfgSet_('Data', String(n), any ? out : null);
  return { ok: true, rack: String(n), values: out };
}

// ---------- TIME TABLE ----------
// Sheet "Timetable": Type | Key | Value | Owner
//   Type "Category" -> Key = category name (these fill the dropdown of every slot)
//   Type "Day"      -> Key = date (yyyy-mm-dd), Value = JSON like {"05:00":"Study","05:30":"Gym"}  (slot start time -> category)
// 40 half-hour slots: 05:00 ... 23:30, then 00:00 and 00:30 (the last slot ends at 1 AM).
function ttSlots_() {
  var out = [];
  for (var i = 0; i < 40; i++) {
    var mn = 300 + i * 30, h = Math.floor(mn / 60) % 24, m = mn % 60;
    out.push((h < 10 ? '0' : '') + h + ':' + (m < 10 ? '0' : '') + m);
  }
  return out;
}
function readTT_() {
  var sh = ownedSheet_('TT', 4), last = sh.getLastRow(), cats = [], days = {};
  if (last >= 2) {
    sh.getRange(2, 1, last - 1, 4).getValues().forEach(function (r, i) {
      if (ownerOf_(r[3]) !== CTX.owner) return;
      var type = String(r[0]).trim().toLowerCase(), key = String(r[1] instanceof Date ? fmtDate_(r[1]) : r[1]).trim();
      if (!key) return;
      if (type === 'category') cats.push({ name: key, row: i + 2 });
      else if (type === 'day') {
        var o = {};
        try { o = JSON.parse(String(r[2] || '{}')) || {}; } catch (e) { o = {}; }
        days[key] = { row: i + 2, slots: o };
      }
    });
  }
  return { cats: cats, days: days };
}
function ttDaysOut_(t) {
  var o = {};
  Object.keys(t.days).forEach(function (d) { if (Object.keys(t.days[d].slots).length) o[d] = t.days[d].slots; });
  return o;
}
function ttReply_() {
  var t = readTT_();
  return { ok: true, categories: t.cats.map(function (c) { return c.name; }), timetable: ttDaysOut_(t) };
}
function ttCatName_(v) {
  var n = String(v === undefined || v === null ? '' : v).trim().replace(/\s+/g, ' ').slice(0, 40);
  if (!n) fail_('Category name is required.');
  return n;
}
// writes one date's slots (an existing row is overwritten, a new date gets a new row)
function ttWriteDay_(t, date, day) {
  var sh = ownedSheet_('TT', 4), json = JSON.stringify(day), cur = t.days[date];
  if (cur) { var c = sh.getRange(cur.row, 3); c.setNumberFormat('@'); c.setValue(json); return; }
  if (!Object.keys(day).length) return;
  var r = sh.getRange(sh.getLastRow() + 1, 1, 1, 4);
  r.setNumberFormat('@');
  r.setValues([['Day', date, json, CTX.owner]]);
}
function addTtCat_(req) {
  var name = ttCatName_(req.name), t = readTT_();
  if (t.cats.some(function (c) { return c.name.toLowerCase() === name.toLowerCase(); })) fail_('That category already exists.');
  if (t.cats.length >= 100) fail_('Category limit (100) reached.');
  var sh = ownedSheet_('TT', 4), r = sh.getRange(sh.getLastRow() + 1, 1, 1, 4);
  r.setNumberFormat('@');
  r.setValues([['Category', name, '', CTX.owner]]);
  var out = ttReply_(); out.name = name;
  return out;
}
function updateTtCat_(req) {
  var t = readTT_(), old = String(req.oldName || ''), name = ttCatName_(req.name);
  var cur = t.cats.filter(function (c) { return c.name === old; })[0];
  if (!cur) fail_('Category not found.');
  if (t.cats.some(function (c) { return c !== cur && c.name.toLowerCase() === name.toLowerCase(); })) fail_('Another category already has that name.');
  var cell = ownedSheet_('TT', 4).getRange(cur.row, 2);
  cell.setNumberFormat('@');
  cell.setValue(name);
  if (name !== old) {                                   // renaming also updates the slots already filled
    Object.keys(t.days).forEach(function (d) {
      var s = t.days[d].slots, hit = false;
      Object.keys(s).forEach(function (k) { if (s[k] === old) { s[k] = name; hit = true; } });
      if (hit) ttWriteDay_(t, d, s);
    });
  }
  return ttReply_();
}
function deleteTtCat_(req) {
  var t = readTT_(), old = String(req.name || '');
  var cur = t.cats.filter(function (c) { return c.name === old; })[0];
  if (!cur) fail_('Category not found.');
  Object.keys(t.days).forEach(function (d) {            // slots that used it become empty (rows are updated BEFORE the category row is removed)
    var s = t.days[d].slots, hit = false;
    Object.keys(s).forEach(function (k) { if (s[k] === old) { delete s[k]; hit = true; } });
    if (hit) ttWriteDay_(t, d, s);
  });
  ownedSheet_('TT', 4).deleteRow(cur.row);
  return ttReply_();
}
// req: { date, slots: { "05:00": "Study", "05:30": "" }, replace: true|false }   ("" empties a slot)
function setTimetable_(req) {
  var date = String(req.date || '');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) fail_('Enter a valid date.');
  var valid = {}, cats = {};
  ttSlots_().forEach(function (k) { valid[k] = 1; });
  var t = readTT_();
  t.cats.forEach(function (c) { cats[c.name] = 1; });
  var patch = (req.slots && typeof req.slots === 'object') ? req.slots : {};
  var replace = req.replace === true || req.replace === 'true';
  var before = JSON.parse(JSON.stringify(t.days[date] ? t.days[date].slots : {}));
  var day = replace ? {} : JSON.parse(JSON.stringify(before));
  Object.keys(patch).forEach(function (k) {
    if (!valid[k]) fail_('Invalid time slot: ' + k);
    var c = String(patch[k] === undefined || patch[k] === null ? '' : patch[k]).trim();
    if (!c) { delete day[k]; return; }
    if (!cats[c]) fail_('Category "' + c + '" does not exist. Add it first.');
    day[k] = c;
  });
  ttWriteDay_(t, date, day);
  calQueueDay_(date, before, day);          // Google Calendar (only if this user connected one)
  return { ok: true, slots: day };
}

// ---------- CHAT (one-to-one messages + online / last-seen) ----------
// Sheet "Chat": ID | Time (ms) | From | To | Message | Sent at.   Presence ("online") = the person made any request in the last ~70 seconds.
// The website pings the server every ~20 s while it is open, so a closed / hidden tab turns "offline" quickly.
var CHAT_ONLINE_MS = 70000;
var CHAT_MAX_LEN = 2000;
var CHAT_SCAN = 2500;                    // newest rows looked at on every call

function touchSeen_(uid) {
  try {
    var now = Date.now(), cache = CacheService.getScriptCache();
    cache.put('seen_' + uid, String(now), 21600);
    if (!cache.get('seenp_' + uid)) {                      // persist at most every 2 minutes (survives the 6 h cache limit)
      PropertiesService.getScriptProperties().setProperty('LS_' + uid, String(now));
      cache.put('seenp_' + uid, '1', 120);
    }
  } catch (e) {}
}
function markOffline_(uid) {
  try {
    var t = Date.now() - CHAT_ONLINE_MS - 1000;            // shows offline right away, "last seen" ~ now
    CacheService.getScriptCache().put('seen_' + uid, String(t), 21600);
    PropertiesService.getScriptProperties().setProperty('LS_' + uid, String(t));
    CacheService.getScriptCache().remove('seenp_' + uid);
  } catch (e) {}
}
function seenMap_(ids) {
  var out = {}, cache = CacheService.getScriptCache(), props = PropertiesService.getScriptProperties().getProperties();
  var keys = ids.map(function (i) { return 'seen_' + i; }), got = ids.length ? cache.getAll(keys) : {};
  ids.forEach(function (i) {
    var a = Number(got['seen_' + i] || 0), b = Number(props['LS_' + i] || 0);
    out[i] = Math.max(a, b);
  });
  return out;
}
function presence_(ms, now) {
  return { online: !!ms && (now - ms) <= CHAT_ONLINE_MS, ago: ms ? Math.max(0, now - ms) : null };
}
function readPtr_(uid) {
  try { return JSON.parse(PropertiesService.getScriptProperties().getProperty('CR_' + uid) || '{}') || {}; } catch (e) { return {}; }
}
function chatRows_() {
  var sh = getSheet_('CHAT'), last = sh.getLastRow();
  if (last < 2) return [];
  var n = Math.min(last - 1, CHAT_SCAN);
  return sh.getRange(last - n + 1, 1, n, 10).getValues().map(function (r) {
    var rep = null, rx = null;
    if (r[6]) { try { rep = JSON.parse(String(r[6])); } catch (e) { rep = null; } }
    if (r[8]) { try { rx = JSON.parse(String(r[8])); } catch (e) { rx = null; } }
    return { id: String(r[0]), t: Number(r[1]) || 0, from: String(r[2]), to: String(r[3]), text: String(r[4]), reply: rep, edited: Number(r[7]) || 0, rx: rx, rxAt: Number(r[9]) || 0 };
  });
}
// ---------- SECRET KEY: two users connect their chat by sharing a key ----------
// CHATKEY_<userId> = this user's current key, CKI_<key> = which user owns it (so a key is found in one lookup).
// Whoever types the other's key gets that person added to his chat list; the link works both ways (chatSee_ is two-way).
function chatKeyNorm_(k) { return String(k || '').toUpperCase().replace(/[^A-Z0-9]/g, ''); }
function chatKeyFmt_(k) { return k.slice(0, 4) + '-' + k.slice(4); }
function chatKeyGet_(req) {
  var P = PropertiesService.getScriptProperties(), k = String(P.getProperty('CHATKEY_' + CTX.uid) || '');
  if (!k || (req && req.regen)) {
    if (k) P.deleteProperty('CKI_' + k);
    var al = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
    do { k = ''; for (var i = 0; i < 8; i++) k += al.charAt(Math.floor(Math.random() * al.length)); } while (P.getProperty('CKI_' + k));
    P.setProperty('CHATKEY_' + CTX.uid, k); P.setProperty('CKI_' + k, CTX.uid);
  }
  return { ok: true, key: chatKeyFmt_(k) };
}
function chatKeyUse_(req) {
  var P = PropertiesService.getScriptProperties(), fk = 'CKF_' + CTX.uid, now = Date.now();
  var f = String(P.getProperty(fk) || '').split('|'), cnt = Number(f[0]) || 0, ts = Number(f[1]) || now;
  if (now - ts > 600000) { cnt = 0; ts = now; }
  if (cnt >= 8) fail_('Too many wrong keys. Please try again after 10 minutes.');
  var k = chatKeyNorm_(req.key), ownerId = k.length === 8 ? String(P.getProperty('CKI_' + k) || '') : '';
  var s = readSettings_().values, owner = ownerId ? getAccount_(ownerId, s) : null;
  if (!owner || !owner.active) { P.setProperty(fk, (cnt + 1) + '|' + ts); fail_('Invalid secret key. Check it and try again.'); }
  if (owner.id === CTX.uid) fail_('That is your own key. Give it to the person you want to chat with.');
  var me = getAccount_(CTX.uid, s), name = owner.name || owner.username;
  if (chatSee_(me, owner)) return { ok: true, already: true, name: name };
  var holder = me.row ? me : owner, other = me.row ? owner : me;       // the link is kept in a user's own "can see" cell (the main admin has no row)
  if (!holder.row) fail_('Could not connect these two accounts.');
  var ids = (holder.see || []).concat([other.id]);
  var c = getSheet_('USERS').getRange(holder.row, 15); c.setNumberFormat('@'); c.setValue(ids.join(','));
  P.deleteProperty(fk);
  return { ok: true, already: false, name: name };
}
function chatPeers_() {
  var s = readSettings_().values;
  var list = [getAccount_('ADMIN', s)].concat(readUsers_()), me = getAccount_(CTX.uid, s);
  if (CTX.uid === 'ADMIN') list.push(sysAccount_());          // automatic "VCS Management" channel (only the main admin sees it)
  return list.filter(function (a) { return a.id !== CTX.uid && a.active && has_(a.username) && chatSee_(me, a); });
}
function chatUsers_() {
  var now = Date.now(), peers = chatPeers_(), ids = peers.map(function (a) { return a.id; });
  var seen = seenMap_(ids), ptr = readPtr_(CTX.uid), info = {}, total = 0, avm = avMap_(), lcm = locMap_();
  var myG = myChatGroups_(), gset = {}, ginfo = {};
  myG.forEach(function (g) { gset[g.id] = g; });
  chatRows_().forEach(function (r) {                    // oldest -> newest
    if (gset[r.to]) {                                   // a group message
      var go = ginfo[r.to] || (ginfo[r.to] = { unread: 0, last: null });
      if (r.from !== CTX.uid && r.t > (ptr[r.to] || 0)) go.unread++;
      go.last = r; return;
    }
    var peer = r.from === CTX.uid ? r.to : (r.to === CTX.uid ? r.from : '');
    if (!peer) return;
    var o = info[peer] || (info[peer] = { unread: 0, last: null });
    if (r.to === CTX.uid && r.t > (ptr[peer] || 0)) o.unread++;
    o.last = r;
  });
  var users = peers.map(function (a) {
    var ms = seen[a.id] || 0;
    if (!ms && a.lastLogin) { var t = parseDue_(a.lastLogin); if (!isNaN(t)) ms = t; }     // never pinged yet -> last login
    var p = presence_(ms, now), o = info[a.id] || { unread: 0, last: null };
    total += o.unread;
    return { id: a.id, name: a.name || a.username, username: a.username, role: a.role, online: p.online, ago: p.ago, pv: avCanSee_(a.id, CTX.uid) ? avVer_(avm[a.id]) : 0,
      tz: (lcm[a.id] || {}).tz || '', loc: (lcm[a.id] || {}).loc || '', temp: (lcm[a.id] || {}).temp, tempAt: (lcm[a.id] || {}).ts || 0,
      unread: o.unread, lastText: o.last ? chatPreview_(o.last.text) : '', lastTime: o.last ? o.last.t : 0, lastMine: o.last ? o.last.from === CTX.uid : false };
  });
  var nm = chatNameMap_();
  var groups = myG.map(function (g) {
    var o = ginfo[g.id] || { unread: 0, last: null };
    total += o.unread;
    return { id: g.id, isGroup: true, name: g.name, owner: g.owner, mineOwner: g.owner === CTX.uid, members: chatGroupMemberList_(g, nm),
      unread: o.unread, lastText: o.last ? chatPreview_(o.last.text) : '', lastTime: o.last ? o.last.t : 0, lastMine: o.last ? o.last.from === CTX.uid : false,
      lastFrom: o.last && o.last.from !== CTX.uid ? (nm[o.last.from] || 'Someone') : '' };
  });
  return { ok: true, users: users, groups: groups, unread: total, now: now, me: CTX.uid, mePv: avVer_(avm[CTX.uid]), meTz: (lcm[CTX.uid] || {}).tz || '' };
}
// ---------- my location / time zone (shown under my name in other people's chat as my local time) ----------
// LOC_<userId> = {"tz":"Asia/Kolkata","loc":"Kolkata","temp":28,"ts":1700000000000}   (saved automatically when the user allows location access)
function locMap_() {
  var all = PropertiesService.getScriptProperties().getProperties(), out = {};
  Object.keys(all).forEach(function (k) {
    if (k.indexOf('LOC_') !== 0 || !all[k]) return;
    try { var o = JSON.parse(String(all[k])); if (o && o.tz) out[k.slice(4)] = { tz: String(o.tz), loc: String(o.loc || ''), temp: typeof o.temp === 'number' ? o.temp : null, ts: Number(o.ts) || 0 }; } catch (e) {}
  });
  return out;
}
function getMyLocation_() {
  var o = locMap_()[CTX.uid] || { tz: '', loc: '' };
  return { ok: true, tz: o.tz, loc: o.loc, temp: o.temp, ts: o.ts };
}
// ---------- birthdays: every user saves his own date (BD_<userId> = yyyy-mm-dd); admins read the list for the Dashboard alert ----------
function setMyBirthday_(req) {
  var uid = CTX.uid || 'ADMIN', d = String(req.date || '').trim(), P = PropertiesService.getScriptProperties();
  if (!d) { P.deleteProperty('BD_' + uid); return { ok: true, birthday: '' }; }
  var m = d.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) fail_('Please choose a valid date.');
  var y = Number(m[1]), mo = Number(m[2]), da = Number(m[3]), t = new Date(y, mo - 1, da);
  if (y < 1900 || t.getMonth() !== mo - 1 || t.getDate() !== da || t.getTime() > Date.now()) fail_('Please choose a valid date.');
  P.setProperty('BD_' + uid, d);
  return { ok: true, birthday: d };
}
function birthdayList_() {
  var P = PropertiesService.getScriptProperties().getProperties(), s = readSettings_().values, out = [];
  var accs = CTX.primary ? [getAccount_('ADMIN', s)].concat(readUsers_()) : readUsers_().filter(function (u) { return u.createdBy === CTX.uid; });
  accs.forEach(function (a) {
    var d = String(P['BD_' + a.id] || '');
    if (/^\d{4}-\d{2}-\d{2}$/.test(d)) out.push({ id: a.id, name: String(a.name || a.username || ''), date: d });
  });
  return { ok: true, list: out };
}
function setMyLocation_(req) {
  var tz = String(req.tz || '').trim(), loc = String(req.loc || '').trim().slice(0, 60), P = PropertiesService.getScriptProperties();
  if (!tz) { P.deleteProperty('LOC_' + CTX.uid); return { ok: true, tz: '', loc: '', temp: null, ts: 0 }; }
  if (!/^[A-Za-z]+(\/[A-Za-z0-9_+\-]+){0,2}$/.test(tz) || tz.length > 40) fail_('Invalid location.');
  var t = Number(req.temp), temp = (req.temp !== undefined && req.temp !== null && req.temp !== '' && isFinite(t) && t > -90 && t < 70) ? Math.round(t) : null, ts = Date.now();
  P.setProperty('LOC_' + CTX.uid, JSON.stringify({ tz: tz, loc: loc, temp: temp, ts: ts }));
  return { ok: true, tz: tz, loc: loc, temp: temp, ts: ts };
}
// ---------- chat profile photos ----------
// One small (<= ~8 KB) JPEG data-URL per user, kept in the script properties as  AVT_<userId> = "<timestamp>|<data-url>".
// chatUsers only sends the timestamp (pv); the app asks for the picture itself (chatPhotos) when the timestamp changed.
function avMap_() {
  var all = PropertiesService.getScriptProperties().getProperties(), out = {};
  Object.keys(all).forEach(function (k) { if (k.indexOf('AVT_') === 0 && all[k]) out[k.slice(4)] = String(all[k]); });
  return out;
}
function avVer_(v) { var i = String(v || '').indexOf('|'); return i > 0 ? (Number(String(v).slice(0, i)) || 0) : 0; }
function setMyPhoto_(req) {
  var d = String(req.photo || ''), f = String(req.full || ''), P = PropertiesService.getScriptProperties();
  if (!d) { P.deleteProperty('AVT_' + CTX.uid); P.deleteProperty('AVF_' + CTX.uid); return { ok: true, pv: 0 }; }
  var rx = /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+\/=]+$/;
  if (d.length > 8500 || !rx.test(d)) fail_('That photo is too big or not a valid picture. Try another one.');
  // optional full-size copy (one sheet cell holds up to 50,000 characters) - shown in the big profile view, not in lists
  if (f && (f.length > 48000 || !rx.test(f))) fail_('That photo is too big or not a valid picture. Try another one.');
  var ts = Date.now();
  P.setProperty('AVT_' + CTX.uid, ts + '|' + d);
  if (f) P.setProperty('AVF_' + CTX.uid, ts + '|' + f); else P.deleteProperty('AVF_' + CTX.uid);
  return { ok: true, pv: ts };
}
// ---------- who can see my chat photo ----------
// AVP_<userId> = {"mode":"all|none|only|except","ids":[...]}.  Default = everybody who can see me in Chat. The main admin always sees every photo.
function avPriv_(id) {
  var v = String(PropertiesService.getScriptProperties().getProperty('AVP_' + id) || '');
  if (!v) return { mode: 'all', ids: [] };
  try {
    var o = JSON.parse(v);
    if (['none', 'only', 'except'].indexOf(o.mode) < 0) return { mode: 'all', ids: [] };
    return { mode: o.mode, ids: Array.isArray(o.ids) ? o.ids.map(String) : [] };
  } catch (e) { return { mode: 'all', ids: [] }; }
}
function avCanSee_(owner, viewer) {
  if (owner === viewer || viewer === 'ADMIN') return true;
  var p = avPriv_(owner);
  if (p.mode === 'none') return false;
  if (p.mode === 'only') return p.ids.indexOf(viewer) >= 0;
  if (p.mode === 'except') return p.ids.indexOf(viewer) < 0;
  return true;
}
function getPhotoPrivacy_() { var p = avPriv_(CTX.uid); return { ok: true, mode: p.mode, ids: p.ids }; }
function setPhotoPrivacy_(req) {
  var mode = String(req.mode || 'all'), P = PropertiesService.getScriptProperties();
  if (['all', 'none', 'only', 'except'].indexOf(mode) < 0) fail_('Choose who can see your photo.');
  var ok = {}; chatPeers_().forEach(function (a) { ok[a.id] = 1; });
  var ids = (Array.isArray(req.ids) ? req.ids : []).map(String).filter(function (x, i, a) { return ok[x] && a.indexOf(x) === i; }).slice(0, 200);
  if ((mode === 'only' || mode === 'except') && !ids.length && mode === 'only') mode = 'none';   // "only these people" with nobody ticked = nobody
  if (mode === 'all') P.deleteProperty('AVP_' + CTX.uid); else P.setProperty('AVP_' + CTX.uid, JSON.stringify({ mode: mode, ids: ids }));
  return { ok: true, mode: mode, ids: ids };
}
function chatPhotoFull_(req) {
  // the sharp picture is only handed out after the person re-enters THEIR OWN password (5 wrong tries lock it for 5 minutes)
  var cache = CacheService.getScriptCache(), fkey = 'pvfail_' + CTX.uid, fails = Number(cache.get(fkey) || 0);
  if (fails >= MAX_FAILS) fail_('Too many wrong attempts. Please try again in 5 minutes.', 'LOCKED');
  var me = getAccount_(CTX.uid, readSettings_().values);
  if (!me || !passMatch_(me.password, req.password)) {
    cache.put(fkey, String(fails + 1), LOCK_SECS);
    Utilities.sleep(700);
    fail_('Incorrect password.', 'BADPW');
  }
  cache.remove(fkey);
  var id = String(req.id || ''), allowed = {};
  if (id === 'me') id = CTX.uid;
  allowed[CTX.uid] = 1;
  chatPeers_().forEach(function (a) { allowed[a.id] = 1; });
  if (!allowed[id] || !avCanSee_(id, CTX.uid)) return { ok: true, pv: 0, src: '' };
  var v = String(PropertiesService.getScriptProperties().getProperty('AVF_' + id) || ''), i = v.indexOf('|');
  if (i < 1) return { ok: true, pv: 0, src: '' };
  return { ok: true, pv: Number(v.slice(0, i)) || 0, src: v.slice(i + 1) };
}
function chatPhotos_(req) {
  var want = Array.isArray(req.ids) ? req.ids.slice(0, 80) : [], allowed = {}, out = {}, m = avMap_();
  allowed[CTX.uid] = 1;
  chatPeers_().forEach(function (a) { allowed[a.id] = 1; });
  want.forEach(function (id) {
    id = String(id); if (id === 'me') id = CTX.uid;
    if (!allowed[id] || !m[id] || !avCanSee_(id, CTX.uid)) return;
    var i = m[id].indexOf('|');
    out[id] = { pv: Number(m[id].slice(0, i)) || 0, src: m[id].slice(i + 1) };
  });
  return { ok: true, photos: out };
}
function chatPing_() {
  var ptr = readPtr_(CTX.uid), total = 0;
  var gset = {}; myChatGroups_().forEach(function (g) { gset[g.id] = 1; });
  chatRows_().forEach(function (r) {
    if (r.to === CTX.uid && r.t > (ptr[r.from] || 0)) total++;
    else if (gset[r.to] && r.from !== CTX.uid && r.t > (ptr[r.to] || 0)) total++;
  });
  return { ok: true, unread: total, now: Date.now() };
}
function chatPeerOk_(id) {
  id = String(id || '').trim();
  if (!id || id === CTX.uid) fail_('Choose a user to chat with.');
  var acc = getAccount_(id, readSettings_().values);
  if (!acc || !acc.active || !has_(acc.username)) fail_('That user was not found.');
  if (!chatSee_(getAccount_(CTX.uid, readSettings_().values), acc)) fail_('That user was not found.');
  return acc;
}
function chatMsgOut_(r) {
  var o = { id: r.id, t: r.t, mine: r.from === CTX.uid, text: r.text };
  if (r.reply && r.reply.i) o.reply = { i: String(r.reply.i), n: String(r.reply.n || ''), t: String(r.reply.t || ''), mine: r.reply.f === CTX.uid };
  if (r.edited) o.edited = r.edited;
  var rx = chatRxOut_(r.rx); if (rx) o.rx = rx;
  return o;
}
// reactions: stored as {userId: emoji}; sent to the app as {emoji: {n: how many, me: 1 if I reacted with it}}
function chatRxOut_(map) {
  if (!map) return null;
  var o = {}, any = false;
  Object.keys(map).forEach(function (u) { var e = String(map[u] || ''); if (!e) return; var x = o[e] || (o[e] = { n: 0, me: 0 }); x.n++; if (u === CTX.uid) x.me = 1; any = true; });
  return any ? o : null;
}
// messages EDITED since the app last heard from the server (so the other phone shows the new text); same "since" time as the deleted list
function chatEdited_(req, rows, nm) {
  var since = Number(req.gs) || 0;
  if (!since) return [];
  return rows.filter(function (r) { return r.edited > since || r.rxAt > since; }).map(function (r) {
    var o = chatMsgOut_(r);
    if (nm) o.from = r.from === CTX.uid ? '' : (nm[r.from] || 'Someone');
    return o;
  });
}
function chatEnsureCols_(sh) {
  try {
    if (!String(sh.getRange(1, 7).getValue() || '').trim()) {
      sh.getRange(1, 7, 1, 2).setValues([['Reply to (JSON)', 'Edited at (ms)']]);
      sh.getRange(1, 7, 1, 2).setFontWeight('bold');
    }
    if (!String(sh.getRange(1, 9).getValue() || '').trim()) {
      sh.getRange(1, 9, 1, 2).setValues([['Reactions (JSON)', 'Reacted at (ms)']]);
      sh.getRange(1, 9, 1, 2).setFontWeight('bold');
    }
  } catch (e) {}
}
// req: { with: userId, after: lastTimeSeen }  -> new messages of this conversation + whether the other person has read mine
function chatFetch_(req) {
  if (isChatGroupId_(req.with)) return chatGroupFetch_(String(req.with).trim(), req);
  var w = chatPeerOk_(req.with).id, after = Number(req.after) || 0, now = Date.now();
  var rows = chatRows_().filter(function (r) { return (r.from === CTX.uid && r.to === w) || (r.from === w && r.to === CTX.uid); });
  var out = rows.filter(function (r) { return r.t > after; });
  if (!after && out.length > 300) out = out.slice(-300);
  var latestIn = 0;
  rows.forEach(function (r) { if (r.from === w && r.t > latestIn) latestIn = r.t; });
  var ptr = readPtr_(CTX.uid);
  if (latestIn > (ptr[w] || 0)) { ptr[w] = latestIn; PropertiesService.getScriptProperties().setProperty('CR_' + CTX.uid, JSON.stringify(ptr)); }
  var peerRead = Number(readPtr_(w)[CTX.uid] || 0);
  var ms = seenMap_([w])[w] || 0;
  var pr = ms ? presence_(ms, now) : null;
  return { ok: true, messages: out.map(chatMsgOut_), peerRead: peerRead, peerSeen: ms, now: now, presence: pr, edited: chatEdited_(req, rows), gone: chatGone_(req, function (r) { return (r.from === CTX.uid && r.to === w) || (r.from === w && r.to === CTX.uid); }) };
}
// Light version of chatFetch for the open chat (polled every ~1.5 s): new messages + delivered / seen info.
// req.read = 1 means "the person is looking at this chat right now" -> everything from the other person counts as seen.
function chatLive_(req) {
  if (isChatGroupId_(req.with)) return { ok: true, skip: true };
  var w = chatPeerOk_(req.with).id, after = Number(req.after) || 0, now = Date.now();
  var rows = chatRows_().filter(function (r) { return (r.from === CTX.uid && r.to === w) || (r.from === w && r.to === CTX.uid); });
  var out = rows.filter(function (r) { return r.t > after; });
  if (!after && out.length > 300) out = out.slice(-300);
  var latestIn = 0;
  rows.forEach(function (r) { if (r.from === w && r.t > latestIn) latestIn = r.t; });
  if (req.read) {
    var ptr = readPtr_(CTX.uid);
    if (latestIn > (ptr[w] || 0)) { ptr[w] = latestIn; PropertiesService.getScriptProperties().setProperty('CR_' + CTX.uid, JSON.stringify(ptr)); }
  }
  var ms = seenMap_([w])[w] || 0;
  return { ok: true, messages: out.map(chatMsgOut_), peerRead: Number(readPtr_(w)[CTX.uid] || 0), peerSeen: ms, now: now, presence: ms ? presence_(ms, now) : null,
    edited: chatEdited_(req, rows),
    gone: chatGone_(req, function (r) { return (r.from === CTX.uid && r.to === w) || (r.from === w && r.to === CTX.uid); }) };
}
// Translate messages (English / Hindi / Indonesian / Bengali) with Google Translate built into Apps Script. Results are cached 6 hours.
var TR_LANGS = { en: 1, hi: 1, id: 1, bn: 1 };
function chatTranslate_(req) {
  var to = String(req.to || '').toLowerCase();
  if (!TR_LANGS[to]) fail_('Choose English, Hindi, Indonesian or Bengali.');
  var texts = Array.isArray(req.texts) ? req.texts.slice(0, 30) : [];
  var cache = CacheService.getScriptCache(), out = [];
  texts.forEach(function (t) {
    t = String(t == null ? '' : t).slice(0, CHAT_MAX_LEN);
    if (!t.trim()) { out.push(''); return; }
    var key = 'tr' + to + Utilities.base64EncodeWebSafe(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, t)).replace(/=+$/, '').slice(0, 40);
    var hit = cache.get(key);
    if (hit !== null) { out.push(hit); return; }
    try { var r = LanguageApp.translate(t, '', to); cache.put(key, r, 21600); out.push(r); } catch (e) { out.push(null); }
  });
  return { ok: true, translations: out };
}
// ---------- chat photos & videos (stored in the main admin's Google Drive by the Node server) ----------
// A media message is a normal chat row whose text is  ksmedia:{"i":driveFileId,"k":"img|vid","n":name,"s":bytes,"c":caption}
function chatMediaParse_(text) {
  if (String(text).indexOf('ksmedia:') !== 0) return null;
  try { var o = JSON.parse(String(text).slice(8)); return (o && /^[A-Za-z0-9_-]{10,100}$/.test(String(o.i || ''))) ? o : null; } catch (e) { return null; }
}
function chatPreview_(text) {
  text = String(text).replace(/\s*\[\[DEL:[a-f0-9]+\]\]/, '');
  var o = chatMediaParse_(text);
  if (!o) return String(text).slice(0, 80);
  if (o.o) return '👻 Snap';
  return ((o.k === 'vid' ? '🎥 Video' : o.k === 'aud' ? '🎤 Voice message' : '📷 Photo') + (o.c ? ' · ' + o.c : '')).slice(0, 80);
}
function chatMediaCheck_(req) {
  if (isChatGroupId_(req.to)) chatGroupOk_(String(req.to).trim()); else chatPeerOk_(req.to);
  return { ok: true };
}
// Snap = photo / video that can be opened ONCE by the other person (one-to-one chats only). Opening marks it as seen and gives a 3-minute link; the server then deletes the file from Drive.
function chatSnapOpen_(req) {
  if (typeof mediaSign_ === 'undefined') fail_('Photos and videos need the Node server.');
  var conv = String(req.with || '').trim();
  if (isChatGroupId_(conv)) fail_('Snaps work in one-to-one chats only.');
  var peer = chatPeerOk_(conv), id = String(req.id || '').trim();
  var sh = getSheet_('CHAT'), last = sh.getLastRow();
  if (last < 2) fail_('That snap was not found.');
  var n = Math.min(last - 1, CHAT_SCAN), top = last - n + 1, vals = sh.getRange(top, 1, n, 6).getValues(), hit = -1;
  vals.forEach(function (r, i) { if (String(r[0]) === id && String(r[2]) === peer.id && String(r[3]) === CTX.uid) hit = i; });
  if (hit < 0) fail_('That snap was not found.');
  var row = vals[hit], o = chatMediaParse_(String(row[4]));
  if (!o || !o.o) fail_('That is not a snap.');
  if (o.v) fail_('This snap was already opened.');
  o.v = Date.now();
  chatEnsureCols_(sh);
  var text = 'ksmedia:' + JSON.stringify(o), r0 = top + hit, c5 = sh.getRange(r0, 5);
  c5.setNumberFormat('@'); c5.setValue(text);
  sh.getRange(r0, 8).setValue(o.v);                                   // the sender's phone picks the change up like an edit ("Opened")
  var exp = Date.now() + 180000;
  return { ok: true, fileId: o.i, t: { u: CTX.uid, e: exp, k: mediaSign_(o.i, CTX.uid, exp) },
    message: chatMsgOut_({ id: id, t: Number(row[1]) || 0, from: peer.id, to: CTX.uid, text: text, reply: null, edited: 0 }) };
}
// Hands out short-lived signed links, only for files that sit in a conversation this person belongs to.
function chatMediaTicket_(req) {
  if (typeof mediaSign_ === 'undefined') fail_('Photos and videos need the Node server.');
  var want = Array.isArray(req.ids) ? req.ids.slice(0, 40).map(String) : [], out = {}, rows = chatRows_(), mine = null;
  var exp = (Math.floor(Date.now() / 21600000) + 2) * 21600000;
  want.forEach(function (id) {
    if (!/^[A-Za-z0-9_-]{10,100}$/.test(id)) return;
    for (var i = rows.length - 1; i >= 0; i--) {
      var r = rows[i], o = chatMediaParse_(r.text);
      if (!o || o.i !== id) continue;
      if (o.o) return;                                                  // a snap (view once) is never handed out here, only by chatSnapOpen
      var ok = CTX.primary || r.from === CTX.uid || r.to === CTX.uid;      // the main admin may also open photos / videos of other users' chats (Live chats view)
      if (!ok && isChatGroupId_(r.to)) { if (mine === null) mine = myChatGroups_().map(function (g) { return g.id; }); ok = mine.indexOf(r.to) >= 0; }
      if (ok) out[id] = { u: CTX.uid, e: exp, k: mediaSign_(id, CTX.uid, exp) };
      return;
    }
  });
  return { ok: true, tickets: out };
}
function drvMeta_() { var v = PropertiesService.getScriptProperties().getProperty('DRV_META'); if (!v) return null; try { return JSON.parse(v); } catch (e) { return null; } }
function driveStatus_() {
  if (!CTX.primary) fail_('Only the main admin can manage Google Drive.', 'PERM');
  var m = drvMeta_();
  return { ok: true, configured: typeof CAL_CFG_ !== 'undefined' && !!CAL_CFG_.ready && typeof drvState_ !== 'undefined', connected: !!m, email: m ? m.email : '', at: m ? m.at : 0 };
}
function driveAuthUrl_() {
  if (!CTX.primary) fail_('Only the main admin can connect Google Drive.', 'PERM');
  if (typeof CAL_CFG_ === 'undefined' || !CAL_CFG_.ready || typeof drvState_ === 'undefined') fail_('Google sign-in is not set up on the server yet (CAL_CLIENT_ID / CAL_CLIENT_SECRET / PUBLIC_URL).');
  var url = 'https://accounts.google.com/o/oauth2/v2/auth?client_id=' + encodeURIComponent(CAL_CFG_.clientId) +
    '&redirect_uri=' + encodeURIComponent(CAL_CFG_.redirect) + '&response_type=code&access_type=offline&prompt=consent' +
    '&scope=' + encodeURIComponent('https://www.googleapis.com/auth/drive.file https://www.googleapis.com/auth/userinfo.email') +
    '&state=' + encodeURIComponent(drvState_(CTX.uid));
  return { ok: true, url: url };
}
function driveDisconnect_() {
  if (!CTX.primary) fail_('Only the main admin can disconnect Google Drive.', 'PERM');
  var p = PropertiesService.getScriptProperties();
  p.setProperty('DRV_META', ''); p.setProperty('DRV_TOK', ''); p.setProperty('DRV_FOLDER', '');
  return { ok: true };
}
function chatSend_(req) {
  if (String(req.to || '').trim() === SYS_ID) fail_('VCS Management is an automatic channel - you cannot reply here.');
  var peer = isChatGroupId_(req.to) ? chatGroupOk_(String(req.to).trim()) : chatPeerOk_(req.to);
  var text = String(req.text === undefined || req.text === null ? '' : req.text).replace(/\r\n?/g, '\n').trim();
  if (!text) fail_('Type a message first.');
  if (text.indexOf('ksmedia:') === 0 && !(typeof MEDIA_OK_ !== 'undefined' && MEDIA_OK_)) fail_('Use the 📎 button to send photos and videos.');
  if (text.length > CHAT_MAX_LEN) text = text.slice(0, CHAT_MAX_LEN);
  var cid = String(req.cid || '');
  var id = /^[A-Za-z0-9]{8,24}$/.test(cid) ? cid : Utilities.getUuid().replace(/-/g, '').slice(0, 12);
  var tail = chatRows_().slice(-300), dup = null;
  tail.forEach(function (r) { if (r.id === id && r.from === CTX.uid) dup = r; });
  if (dup) return { ok: true, message: chatMsgOut_(dup) };          // the same message sent twice (network retry) is stored once
  var rep = null;
  if (req.reply) {                                                   // quote of another message of THIS conversation (built here, never trusted from the phone)
    var rid = String(req.reply), nm0 = chatNameMap_(), isG0 = isChatGroupId_(req.to);
    chatRows_().some(function (q) {
      if (q.id !== rid) return false;
      var okc = isG0 ? q.to === peer.id : ((q.from === CTX.uid && q.to === peer.id) || (q.from === peer.id && q.to === CTX.uid));
      if (!okc) return false;
      rep = { i: q.id, f: q.from, n: nm0[q.from] || '', t: chatPreview_(q.text).replace(/\s+/g, ' ').slice(0, 100) };
      return true;
    });
  }
  var sh = getSheet_('CHAT'), row = sh.getLastRow() + 1, t = Date.now();
  chatEnsureCols_(sh);
  var last = tail.length ? tail[tail.length - 1].t : 0;
  if (t <= last) t = last + 1;                                       // keep times strictly increasing
  var rng = sh.getRange(row, 1, 1, 6);
  rng.setNumberFormat('@');
  sh.getRange(row, 2).setNumberFormat('0');
  rng.setValues([[id, t, CTX.uid, peer.id, text, nowStr_()]]);
  if (rep) { var rc = sh.getRange(row, 7); rc.setNumberFormat('@'); rc.setValue(JSON.stringify(rep)); }
  if (sh.getLastRow() > 20000) sh.deleteRows(2, 2000);              // keep the sheet from growing forever
  chatArchiveMaybe_();                                               // 24-hour rule: older chats move to the Daily Archive
  try {                                                              // keyword alert -> a message from VCS Management in the main admin's chat
    if (CTX.role !== 'admin' && peer.id !== 'ADMIN' && text.indexOf('ksmedia:') !== 0) {
      var hit = kwMatch_(text);
      if (hit.length) {
        var who = CTX.name || CTX.username || CTX.uid, isG1 = isChatGroupId_(req.to);
        sysChatSend_('ADMIN', '🔔 Keyword alert\n\nUser: ' + who + (CTX.username ? ' (' + CTX.username + ')' : '') + '\nWord: ' + hit.join(', ') + '\n' + (isG1 ? 'Group: ' : 'Sent to: ') + (peer.name || peer.username || peer.id) + '\n\n“' + text.replace(/\s+/g, ' ').slice(0, 200) + '”');
      }
    }
  } catch (e) {}
  return { ok: true, message: chatMsgOut_({ id: id, t: t, from: CTX.uid, to: peer.id, text: text, reply: rep, edited: 0 }) };
}

// ---------- EDIT a message (only your own text messages; the other person sees the new text and a small \"edited\" mark) ----------
// Tap an emoji on a message (people in that chat only). Same emoji again takes it back; another emoji replaces the old one.
function chatReact_(req) {
  var conv = String(req.with || '').trim(), isG = isChatGroupId_(conv);
  var peer = isG ? chatGroupOk_(conv) : chatPeerOk_(conv);
  var id = String(req.id || '').trim(), emoji = String(req.emoji || '').trim();
  if (!id) fail_('Choose a message first.');
  if (!emoji || emoji.length > 16 || !/\p{Extended_Pictographic}/u.test(emoji)) fail_('Choose an emoji.');
  var sh = getSheet_('CHAT'), last = sh.getLastRow();
  if (last < 2) fail_('That message was not found.');
  var n = Math.min(last - 1, CHAT_SCAN), top = last - n + 1;
  var vals = sh.getRange(top, 1, n, 10).getValues(), hit = -1;
  vals.forEach(function (r, i) {
    if (String(r[0]) !== id) return;
    var from = String(r[2]), to = String(r[3]);
    if (isG ? to === conv : ((from === CTX.uid && to === peer.id) || (from === peer.id && to === CTX.uid))) hit = i;
  });
  if (hit < 0) fail_('That message was not found (it may have been deleted).');
  chatEnsureCols_(sh);
  var row = vals[hit], map = {};
  if (row[8]) { try { map = JSON.parse(String(row[8])) || {}; } catch (e) { map = {}; } }
  if (map[CTX.uid] === emoji) delete map[CTX.uid]; else map[CTX.uid] = emoji;
  var r0 = top + hit, c9 = sh.getRange(r0, 9); c9.setNumberFormat('@'); c9.setValue(Object.keys(map).length ? JSON.stringify(map) : '');
  sh.getRange(r0, 10).setValue(Date.now());
  return { ok: true, rx: chatRxOut_(map) || {} };
}
function chatEdit_(req) {
  var conv = String(req.with || '').trim(), isG = isChatGroupId_(conv);
  var peer = isG ? chatGroupOk_(conv) : chatPeerOk_(conv);
  var id = String(req.id || '').trim();
  var text = String(req.text === undefined || req.text === null ? '' : req.text).replace(/\r\n?/g, '\n').trim();
  if (!id) fail_('Choose a message to edit.');
  if (!text) fail_('Type a message first.');
  if (text.indexOf('ksmedia:') === 0) fail_('Photos and videos cannot be edited.');
  if (text.length > CHAT_MAX_LEN) text = text.slice(0, CHAT_MAX_LEN);
  var sh = getSheet_('CHAT'), last = sh.getLastRow();
  if (last < 2) fail_('That message was not found.');
  var n = Math.min(last - 1, CHAT_SCAN), top = last - n + 1;
  var vals = sh.getRange(top, 1, n, 6).getValues(), hit = -1;
  vals.forEach(function (r, i) {
    if (String(r[0]) !== id) return;
    var from = String(r[2]), to = String(r[3]);
    var inConv = isG ? to === conv : ((from === CTX.uid && to === peer.id) || (from === peer.id && to === CTX.uid));
    if (inConv) hit = i;
  });
  if (hit < 0) fail_('That message was not found (it may have been deleted).');
  var row = vals[hit];
  if (String(row[2]) !== CTX.uid) fail_('You can edit only your own messages.', 'PERM');
  if (String(row[4]).indexOf('ksmedia:') === 0) fail_('Photos and videos cannot be edited.');
  chatEnsureCols_(sh);
  var now = Date.now(), r0 = top + hit;
  var c5 = sh.getRange(r0, 5); c5.setNumberFormat('@'); c5.setValue(text);
  var c8 = sh.getRange(r0, 8); c8.setValue(now);
  return { ok: true, message: chatMsgOut_({ id: id, t: Number(row[1]) || 0, from: CTX.uid, to: String(row[3]), text: text, reply: null, edited: now }) };
}

// ---------- CHAT TRASH (deleted messages / photos / videos vanish for EVERYBODY in the chat, but are kept for the main admin) ----------
// Sheet "Trash Bin": Trash ID | Deleted at (ms) | Deleted by ID | Deleted by name | From ID | From name | To ID | To name | Message | Sent at (ms) | Sent at | Original message ID
// A deleted message is MOVED out of the Chat sheet: nobody sees a "message deleted" note, so the other person cannot tell it is still stored.
// Photos / videos stay in Google Drive (only the chat row moves). Who may delete: your own messages; the main admin may delete any message.
var TRASH_READ = 1500;
function trashRows_(n) {
  var sh = getSheet_('TRASH'), last = sh.getLastRow();
  if (last < 2) return [];
  var cnt = Math.min(last - 1, n || TRASH_READ);
  return sh.getRange(last - cnt + 1, 1, cnt, 12).getValues().map(function (r) {
    return { id: String(r[0]), at: Number(r[1]) || 0, byId: String(r[2]), by: String(r[3]), fromId: String(r[4]), from: String(r[5]),
      toId: String(r[6]), to: String(r[7]), text: String(r[8]), sentMs: Number(r[9]) || 0, sent: tsStr_(r[10]), oid: String(r[11]) };
  });
}
// ids deleted since the time the app last heard from the server (so the other phone drops them too)
function chatGone_(req, match) {
  var since = Number(req.gs) || 0;
  if (!since) return [];
  try {
    if (since >= Number(PropertiesService.getScriptProperties().getProperty('TR_LAST') || 0)) return [];
    var out = [];
    trashRows_(300).forEach(function (r) { if (r.at > since && match({ from: r.fromId, to: r.toId })) out.push(r.oid); });
    return out;
  } catch (e) { return []; }
}
function chatDelete_(req) {
  var conv = String(req.with || '').trim(), isG = isChatGroupId_(conv);
  var peer = isG ? chatGroupOk_(conv) : chatPeerOk_(conv);
  var ids = Array.isArray(req.ids) ? req.ids.slice(0, 100).map(String) : [];
  if (!ids.length) fail_('Select a message first.');
  var want = {}; ids.forEach(function (i) { want[i] = 1; });
  var sh = getSheet_('CHAT'), last = sh.getLastRow();
  if (last < 2) return { ok: true, gone: [] };
  var n = Math.min(last - 1, CHAT_SCAN), top = last - n + 1;
  var vals = sh.getRange(top, 1, n, 6).getValues(), hit = [], denied = 0;
  vals.forEach(function (r, i) {
    var id = String(r[0]); if (!want[id]) return;
    var from = String(r[2]), to = String(r[3]);
    var inConv = isG ? to === conv : ((from === CTX.uid && to === peer.id) || (from === peer.id && to === CTX.uid));
    if (!inConv) return;
    if (from !== CTX.uid && !CTX.primary) { denied++; return; }
    hit.push({ row: top + i, id: id, t: Number(r[1]) || 0, from: from, to: to, text: String(r[4]), sent: tsStr_(r[5]) });
  });
  if (!hit.length) { if (denied) fail_('You can delete only your own messages.', 'PERM'); return { ok: true, gone: [] }; }
  var nm = chatNameMap_(), now = Date.now(), byName = nm[CTX.uid] || CTX.name || CTX.username || 'User';
  var rows = hit.map(function (h) {
    return [Utilities.getUuid().replace(/-/g, '').slice(0, 12), now, CTX.uid, byName, h.from, nm[h.from] || h.from, h.to, isG ? peer.name : (nm[h.to] || h.to), h.text, h.t, h.sent, h.id];
  });
  var tsh = getSheet_('TRASH'), start = tsh.getLastRow() + 1;
  var rng = tsh.getRange(start, 1, rows.length, 12);
  rng.setNumberFormat('@');
  tsh.getRange(start, 2, rows.length, 1).setNumberFormat('0');
  tsh.getRange(start, 10, rows.length, 1).setNumberFormat('0');
  rng.setValues(rows);                                              // saved in the Trash FIRST, then removed from the chat
  hit.slice().sort(function (a, b) { return b.row - a.row; }).forEach(function (h) { sh.deleteRow(h.row); });
  PropertiesService.getScriptProperties().setProperty('TR_LAST', String(now));
  return { ok: true, gone: hit.map(function (h) { return h.id; }) };
}
// Main admin only: the Trash card in Settings
function trashList_() {
  if (!CTX.primary) fail_('Only the main admin can open the Trash.', 'PERM');
  var rows = trashRows_(TRASH_READ).reverse().slice(0, 400);
  return { ok: true, total: Math.max(0, getSheet_('TRASH').getLastRow() - 1), items: rows.map(function (r) {
    return { id: r.id, at: r.at, by: r.by, byId: r.byId, from: r.from, to: r.to, text: r.text, sentMs: r.sentMs, sent: r.sent };
  }) };
}
function trashMediaTicket_(req) {
  if (!CTX.primary) fail_('Only the main admin can open the Trash.', 'PERM');
  if (typeof mediaSign_ === 'undefined') fail_('Photos and videos need the Node server.');
  var want = Array.isArray(req.ids) ? req.ids.slice(0, 40).map(String) : [], out = {}, rows = trashRows_(TRASH_READ);
  var exp = (Math.floor(Date.now() / 21600000) + 2) * 21600000;
  want.forEach(function (id) {
    if (!/^[A-Za-z0-9_-]{10,100}$/.test(id)) return;
    for (var i = rows.length - 1; i >= 0; i--) {
      var o = chatMediaParse_(rows[i].text);
      if (o && o.i === id) { out[id] = { u: CTX.uid, e: exp, k: mediaSign_(id, CTX.uid, exp) }; return; }
    }
  });
  return { ok: true, tickets: out };
}


// ---------- DAILY CHAT ARCHIVE (chats older than 24 hours -> saved day by day -> removed from the Chat sheet) ----------
// Sheet "Daily Archive": Day | Messages (JSON [[time ms, from name, to name, text], ...]) | Count | Saved at (ms).
// The main admin opens them in Settings > Daily Chats and downloads each day as a PDF (the PDF is drawn on the phone, so Hindi and emoji print correctly).
var ARCH_HOURS = 24, ARCH_CHUNK = 40000, ARCH_BATCH = 3000, ARCH_EVERY = 10 * 60000;
function chatArchiveMaybe_() {
  try {
    var p = PropertiesService.getScriptProperties();
    if (Date.now() - (Number(p.getProperty('ARCH_AT')) || 0) < ARCH_EVERY) return;
    if (chatArchiveRun_() < ARCH_BATCH) p.setProperty('ARCH_AT', String(Date.now()));     // still more to move -> try again on the next call
  } catch (e) { /* never block chatting because of the archive */ }
}
function chatArchiveRun_() {
  var sh = getSheet_('CHAT'), last = sh.getLastRow();
  if (last < 2) return 0;
  var cutoff = Date.now() - ARCH_HOURS * 3600000;
  var times = sh.getRange(2, 2, last - 1, 1).getValues(), k = 0;
  while (k < times.length && k < ARCH_BATCH && (Number(times[k][0]) || 0) < cutoff) k++;          // messages are stored oldest first
  if (!k) return 0;
  var vals = sh.getRange(2, 1, k, 6).getValues();
  var nm = chatNameMap_(), gn = {}, tz = Session.getScriptTimeZone(), byDay = {}, order = [];
  try { readChatGroups_().forEach(function (g) { gn[g.id] = g.name; }); } catch (e) {}
  vals.forEach(function (r) {
    var t = Number(r[1]) || 0, text = String(r[4]);
    if (chatMediaParse_(text)) text = chatPreview_(text);
    var day = Utilities.formatDate(new Date(t || Date.now()), tz, 'yyyy-MM-dd');
    if (!byDay[day]) { byDay[day] = []; order.push(day); }
    byDay[day].push([t, nm[String(r[2])] || String(r[2]), gn[String(r[3])] || nm[String(r[3])] || String(r[3]), text]);
  });
  var rows = [], now = Date.now();
  order.forEach(function (day) {
    var part = [], len = 2;
    byDay[day].forEach(function (m) {
      var l = JSON.stringify(m).length + 1;
      if (part.length && len + l > ARCH_CHUNK) { rows.push([day, JSON.stringify(part), String(part.length), String(now)]); part = []; len = 2; }
      part.push(m); len += l;
    });
    if (part.length) rows.push([day, JSON.stringify(part), String(part.length), String(now)]);
  });
  var ash = getSheet_('ARCH'), start = ash.getLastRow() + 1;
  var rng = ash.getRange(start, 1, rows.length, 4);
  rng.setNumberFormat('@');
  rng.setValues(rows);                                                // saved in the archive FIRST, then removed from the chat
  if (k >= last - 1) sh.getRange(2, 1, k, 10).clearContent(); else sh.deleteRows(2, k);   // Sheets cannot delete every non-frozen row
  return k;
}
function archiveList_() {
  if (!CTX.primary) fail_('Only the main admin can open Daily Chats.', 'PERM');
  var moved = 0;
  try { moved = chatArchiveRun_(); } catch (e) {}
  var ash = getSheet_('ARCH'), last = ash.getLastRow(), days = {}, total = 0;
  if (last >= 2) {
    var d = ash.getRange(2, 1, last - 1, 1).getValues(), c = ash.getRange(2, 3, last - 1, 1).getValues();
    for (var i = 0; i < d.length; i++) { var n = Number(c[i][0]) || 0, k = String(d[i][0]); if (!k) continue; days[k] = (days[k] || 0) + n; total += n; }
  }
  var list = Object.keys(days).sort().reverse().map(function (k) { return { day: k, count: days[k] }; });
  return { ok: true, moved: moved, total: total, days: list };
}
// Main admin: every chat of the last 24 h between OTHER users (one-to-one and groups). Chats with the admin are already in the admin's own Chat.
function chatLiveAll_() {
  if (!CTX.primary) fail_('Only the main admin can open this.', 'PERM');
  var nm = chatNameMap_(), gn = {}, convs = {};
  try { readChatGroups_().forEach(function (g) { gn[g.id] = g.name; }); } catch (e) {}
  chatRows_().forEach(function (r) {
    if (r.from === SYS_ID || r.to === SYS_ID || r.from === 'ADMIN' || r.to === 'ADMIN') return;
    var isG = r.to in gn, key = isG ? r.to : [r.from, r.to].sort().join('|');
    var c = convs[key] || (convs[key] = { key: key, group: isG, name: isG ? ('👥 ' + gn[r.to]) : ((nm[r.from] || r.from) + ' ↔ ' + (nm[r.to] || r.to)), count: 0, last: 0, items: [] });
    var text = r.text, md = chatMediaParse_(text), it = { t: r.t, f: nm[r.from] || r.from, x: text, e: r.edited ? 1 : 0 };
    if (md && md.o) { it.x = '👻 Snap (view once) — hidden'; }
    else if (md) { it.x = (md.c ? String(md.c) : ''); it.m = { i: md.i, k: md.k, n: String(md.n || ''), d: md.d || 0 }; }
    c.count++; c.last = r.t; c.items.push(it);
    if (c.items.length > 300) c.items.shift();
  });
  var list = Object.keys(convs).map(function (k) { return convs[k]; }).sort(function (a, b) { return b.last - a.last; });
  return { ok: true, convs: list };
}
function archiveDay_(req) {
  if (!CTX.primary) fail_('Only the main admin can open Daily Chats.', 'PERM');
  var day = String(req.day || '').trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) fail_('Choose a day.');
  var ash = getSheet_('ARCH'), last = ash.getLastRow(), items = [];
  if (last >= 2) {
    var d = ash.getRange(2, 1, last - 1, 1).getValues();
    for (var i = 0; i < d.length; i++) {
      if (String(d[i][0]) !== day) continue;
      try { JSON.parse(String(ash.getRange(i + 2, 2).getValue())).forEach(function (m) { items.push({ t: Number(m[0]) || 0, f: String(m[1]), to: String(m[2]), x: String(m[3]) }); }); } catch (e) {}
    }
  }
  items.sort(function (a, b) { return a.t - b.t; });
  return { ok: true, day: day, items: items };
}

// ---------- CHAT GROUPS (group chat + Ludo for everybody in it) ----------
// Sheet "Group Conversations": ID | Group name | Member user IDs | Created by | Created.   Group messages live in the Chat sheet with To = the group id (CG...).
// The creator can only add users HE can see (so the main admin's "who can see whom" rule is respected). Only the creator edits / deletes the group.
var CGRP_MAX_MEMBERS = 30;
function isChatGroupId_(id) { return /^CG[0-9a-f]{6,}$/i.test(String(id || '').trim()); }
function readChatGroups_() {
  var sh = getSheet_('CGRP'), last = sh.getLastRow(), out = [];
  if (last < 2) return out;
  sh.getRange(2, 1, last - 1, 5).getValues().forEach(function (r, i) {
    var id = String(r[0]).trim();
    if (!id) return;
    out.push({ id: id, name: String(r[1] || ''), owner: String(r[3] || '').trim(), created: tsStr_(r[4]), row: i + 2,
      members: String(r[2] || '').split(',').map(function (x) { return x.trim(); }).filter(Boolean) });
  });
  return out;
}
function myChatGroups_() { return readChatGroups_().filter(function (g) { return g.members.indexOf(CTX.uid) >= 0; }); }
function chatNameMap_() {
  var s = readSettings_().values, m = {}, a = getAccount_('ADMIN', s);
  m.ADMIN = a.name || a.username || 'Admin';
  m[SYS_ID] = SYS_NAME;
  readUsers_().forEach(function (u) { m[u.id] = u.name || u.username; });
  return m;
}
function chatGroupMemberList_(g, nm) {
  return g.members.filter(function (id) { return nm[id]; }).map(function (id) { return { id: id, name: nm[id] }; });
}
function chatGroupOk_(gid) {
  var g = readChatGroups_().filter(function (x) { return x.id === gid; })[0];
  if (!g || g.members.indexOf(CTX.uid) < 0) fail_('Group not found.');
  return g;
}
// Used by the Ludo referee on the server: members (active accounts) of a group, only if `uid` belongs to it.
function chatGroupMembers_(gid, uid) {
  var g = readChatGroups_().filter(function (x) { return x.id === gid; })[0];
  if (!g || g.members.indexOf(uid) < 0) return null;
  var s = readSettings_().values, out = [];
  g.members.forEach(function (id) {
    var a = getAccount_(id, s);
    if (a && a.active && has_(a.username)) out.push({ id: a.id, name: a.name || a.username });
  });
  return { id: g.id, name: g.name, members: out };
}
function chatGroupSave_(req) {
  var groups = readChatGroups_(), id = String(req.id || '').trim(), cur = null;
  if (id) {
    cur = groups.filter(function (g) { return g.id === id; })[0];
    if (!cur || cur.owner !== CTX.uid) fail_('Only the person who created the group can change it.', 'PERM');
  }
  var name = String(req.name || '').trim().slice(0, 40);
  if (!name) fail_('Give the group a name.');
  var s = readSettings_().values, me = getAccount_(CTX.uid, s), ids = [];
  (Object.prototype.toString.call(req.members) === '[object Array]' ? req.members : []).forEach(function (x) {
    x = String(x || '').trim();
    if (x && x !== CTX.uid && ids.indexOf(x) < 0) ids.push(x);
  });
  ids.forEach(function (m) {
    var a = getAccount_(m, s);
    var keep = cur && cur.members.indexOf(m) >= 0;      // somebody already in the group stays, even if the admin changed visibility since
    if (!a || !a.active || !has_(a.username) || (!keep && !chatSee_(me, a))) fail_('One of the selected users was not found.');
  });
  if (ids.length < 2) fail_('Select at least 2 users for a group chat.');
  if (ids.length + 1 > CGRP_MAX_MEMBERS) fail_('A group can have at most ' + CGRP_MAX_MEMBERS + ' members.');
  var members = [CTX.uid].concat(ids).join(','), sh = getSheet_('CGRP');
  if (cur) {
    var r1 = sh.getRange(cur.row, 2, 1, 2); r1.setNumberFormat('@'); r1.setValues([[name, members]]);
  } else {
    var gid = 'CG' + Utilities.getUuid().replace(/-/g, '').slice(0, 8).toLowerCase();
    var r2 = sh.getRange(sh.getLastRow() + 1, 1, 1, 5); r2.setNumberFormat('@');
    r2.setValues([[gid, name, members, CTX.uid, nowStr_()]]);
  }
  return chatUsers_();
}
function chatGroupDelete_(req) {
  var g = chatGroupOk_(String(req.id || '').trim());
  if (g.owner !== CTX.uid) fail_('Only the person who created the group can delete it.', 'PERM');
  getSheet_('CGRP').deleteRow(g.row);
  return chatUsers_();
}
function chatGroupLeave_(req) {
  var g = chatGroupOk_(String(req.id || '').trim());
  var rest = g.members.filter(function (m) { return m !== CTX.uid; });
  if (rest.length < 2) getSheet_('CGRP').deleteRow(g.row);
  else {
    var sh = getSheet_('CGRP'), c = sh.getRange(g.row, 3); c.setNumberFormat('@'); c.setValue(rest.join(','));
    if (g.owner === CTX.uid) { var o = sh.getRange(g.row, 4); o.setNumberFormat('@'); o.setValue(rest[0]); }   // the next member becomes the owner
  }
  return chatUsers_();
}
// a deleted user leaves every group (a group left with fewer than 2 people is removed)
function chatGroupDropUser_(uid) {
  var sh = getSheet_('CGRP'), dead = [];
  readChatGroups_().forEach(function (g) {
    if (g.members.indexOf(uid) < 0) return;
    var rest = g.members.filter(function (m) { return m !== uid; });
    if (rest.length < 2) { dead.push(g.row); return; }
    var c = sh.getRange(g.row, 3); c.setNumberFormat('@'); c.setValue(rest.join(','));
    if (g.owner === uid) { var o = sh.getRange(g.row, 4); o.setNumberFormat('@'); o.setValue(rest[0]); }
  });
  dead.sort(function (a, b) { return b - a; }).forEach(function (r) { sh.deleteRow(r); });
}
function chatGroupFetch_(gid, req) {
  var g = chatGroupOk_(gid), after = Number(req.after) || 0, now = Date.now(), nm = chatNameMap_();
  var rows = chatRows_().filter(function (r) { return r.to === gid; });
  var out = rows.filter(function (r) { return r.t > after; });
  if (!after && out.length > 300) out = out.slice(-300);
  var latestIn = 0;
  rows.forEach(function (r) { if (r.from !== CTX.uid && r.t > latestIn) latestIn = r.t; });
  var ptr = readPtr_(CTX.uid);
  if (latestIn > (ptr[gid] || 0)) { ptr[gid] = latestIn; PropertiesService.getScriptProperties().setProperty('CR_' + CTX.uid, JSON.stringify(ptr)); }
  return { ok: true, peerRead: 0, peerSeen: 0, now: now, presence: null, edited: chatEdited_(req, rows, nm), gone: chatGone_(req, function (r) { return r.to === gid; }), group: { id: g.id, name: g.name, members: chatGroupMemberList_(g, nm) },
    messages: out.map(function (r) { var o = chatMsgOut_(r); o.from = r.from === CTX.uid ? '' : (nm[r.from] || 'Someone'); return o; }) };
}

// ---------- BUNDLE ----------
function attAll_() {
  var out = {};
  readEmployees_().forEach(function (e) { out[e.id] = readAttendance_(empSheet_(e)); });
  return out;
}
function getAll_() {
  ensureHalfStatus_();
  var s = readSettings_(), p = CTX.perms;
  var T = p.tt === 'none' ? { cats: [], days: {} } : readTT_();
  var RC = p.rack === 'none' ? readRackCfgDefault_() : readRackCfg_();
  return {
    me: meOf_(s.values),
    settings: settingsView_(s),
    statuses: s.statuses.map(stripRow_),
    employees: cleanEmps_(readEmployees_()),
    attendanceAll: p.att === 'none' ? {} : attAll_(),
    halfTimes: p.att === 'none' ? {} : halfAll_(),
    expenses: p.exp === 'none' ? [] : readExpenses_(),
    categories: p.exp === 'none' ? [] : cleanCats_(readCategories_()),
    ledgerAccounts: p.exp === 'none' ? [] : readLgAccounts_(),
    ledgerEntries: p.exp === 'none' ? [] : readLgEntries_(),
    delReqs: delStatusMap_(),
    work: p.work === 'none' ? [] : readWork_(),
    passwords: p.pw === 'none' ? [] : readPw_(),
    links: p.link === 'none' ? [] : readLink_(),
    devices: readDev_(),
    lic: p.lic === 'none' ? [] : readLic_(),
    licFields: p.lic === 'none' ? [] : readLicFields_(),
    licGroups: p.lic === 'none' ? [] : readLicGroups_(),
    vcs: p.vcs === 'none' ? [] : readVcs_(),
    vcsUsers: p.vcs === 'none' ? [] : vcsUsers_(),
    rack: p.rack === 'none' ? [] : readRack_(RC.cats),
    rackCfg: RC,
    ttCats: T.cats.map(function (c) { return c.name; }),
    timetable: ttDaysOut_(T)
  };
}


// =====================================================================
// GOOGLE CALENDAR SYNC  (one-way: Time Table -> the user's OWN Google Calendar)
// ---------------------------------------------------------------------
// * Every user connects THEIR OWN Google account (Settings > Google Calendar). Events go to that
//   account's primary calendar only - never to the admin's, unless the admin connected theirs.
// * The refresh token is stored ENCRYPTED (key = TOKEN_SECRET) by server.js; this file only keeps
//   a small "meta" record (e-mail + time) so the Settings screen can show the status.
// * The real Calendar calls are made by server.js after the request is saved (see CAL_RT_.cal).
// * Needs the Node/Render server (server.js). Under plain Apps Script these calls are skipped.
// =====================================================================
function calTarget_() { return CTX.viewing ? CTX.owner : CTX.uid; }   // admin "view as" edits go to that user's calendar
function calMeta_(uid) {
  try { return JSON.parse(PropertiesService.getScriptProperties().getProperty('CAL_META_' + uid) || 'null'); } catch (e) { return null; }
}
function calPush_(uid, date, slot, cat) {
  if (typeof CAL_RT_ === 'undefined' || !CAL_RT_.cal) return;
  CAL_RT_.cal.push({ uid: uid, date: date, slot: slot, cat: cat || '' });
}
function calQueueDay_(date, before, after) {
  var uid = calTarget_();
  if (!calMeta_(uid)) return;                                        // this user has not connected a calendar
  var keys = {};
  Object.keys(before).forEach(function (k) { keys[k] = 1; });
  Object.keys(after).forEach(function (k) { keys[k] = 1; });
  Object.keys(keys).forEach(function (k) {
    if ((before[k] || '') !== (after[k] || '')) calPush_(uid, date, k, after[k] || '');
  });
}
function calAuthUrl_() {
  if (typeof CAL_CFG_ === 'undefined' || !CAL_CFG_.ready) fail_('Calendar sync is not set up on the server yet (CAL_CLIENT_ID / CAL_CLIENT_SECRET / PUBLIC_URL).');
  var url = 'https://accounts.google.com/o/oauth2/v2/auth?client_id=' + encodeURIComponent(CAL_CFG_.clientId) +
    '&redirect_uri=' + encodeURIComponent(CAL_CFG_.redirect) + '&response_type=code&access_type=offline&prompt=consent&include_granted_scopes=true' +
    '&scope=' + encodeURIComponent('https://www.googleapis.com/auth/calendar.events https://www.googleapis.com/auth/userinfo.email') +
    '&state=' + encodeURIComponent(calState_(CTX.uid));
  return { ok: true, url: url };
}
function calStatus_() {
  var m = calMeta_(CTX.uid);
  return { ok: true, configured: typeof CAL_CFG_ !== 'undefined' && !!CAL_CFG_.ready, connected: !!m, email: m ? m.email : '', at: m ? m.at : 0 };
}
function calDisconnect_() {
  var p = PropertiesService.getScriptProperties();
  p.setProperty('CAL_META_' + CTX.uid, '');
  p.setProperty('CAL_TOK_' + CTX.uid, '');
  return { ok: true };
}
// Push all filled slots of the next 60 days (use right after connecting, for entries made before)
function calSyncAll_() {
  var uid = calTarget_();
  if (!calMeta_(uid)) fail_('Connect Google Calendar first.');
  var tz = Session.getScriptTimeZone();
  var from = Utilities.formatDate(new Date(), tz, 'yyyy-MM-dd');
  var to = Utilities.formatDate(new Date(Date.now() + 60 * 86400000), tz, 'yyyy-MM-dd');
  var t = readTT_(), n = 0;
  Object.keys(t.days).sort().forEach(function (d) {
    if (d < from || d > to) return;
    var s = t.days[d].slots;
    Object.keys(s).forEach(function (k) { if (n < 800) { calPush_(uid, d, k, s[k]); n++; } });
  });
  return { ok: true, queued: n };
}
// Admin overview: who has connected a calendar (no event content is ever read)
function ttCalStatus_() {
  var list = [getAccount_('ADMIN', readSettings_().values)].concat(readUsers_());
  if (!CTX.primary) { var tm = teamMap_(); tm[CTX.uid] = 1; list = list.filter(function (a) { return tm[a.id]; }); }
  return { ok: true, users: list.filter(function (a) { return a.active; }).map(function (a) {
    var m = calMeta_(a.id);
    return { id: a.id, name: a.name || a.username, connected: !!m, email: m ? m.email : '', at: m ? m.at : 0 };
  }) };
}

// ---------- DUAL LOGIN: saved mobile number -> OTP by e-mail ----------
function dualPhone_(v) { var d = String(v || '').replace(/\D/g, ''); if (d.length === 12 && d.indexOf('91') === 0) d = d.slice(2); return /^[6-9]\d{9}$/.test(d) ? d : ''; }
function dualSettings_(req, uid) {
  var P = PropertiesService.getScriptProperties(), old = JSON.parse(P.getProperty('DUAL_' + uid) || '{}');
  if (req.action === 'dualSave') {
    var lock = LockService.getScriptLock(); lock.waitLock(20000);
    try {
      var cache = CacheService.getScriptCache(), fk = 'dual_pw_' + uid, fails = Number(cache.get(fk) || 0);
      if (fails >= 5) fail_('Bahut galat koshish. 10 minute baad try karo.', 'LOCKED');
      var acc = getAccount_(uid, readSettings_().values);
      if (!acc || !passMatch_(acc.password, req.password)) { cache.put(fk, String(fails + 1), 600); fail_('Current password galat hai.'); }
      var phone = dualPhone_(req.phone), email = String(req.email || '').trim();
      if (req.phone && !phone) fail_('10 digit ka sahi mobile number likho.');
      if (phone && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) fail_('Sahi e-mail likho.');
      var owner = phone && P.getProperty('DUALP_' + phone);
      if (owner && owner !== uid) fail_('Ye number save nahi ho sakta.');
      if (old.phone) P.deleteProperty('DUALP_' + old.phone);
      if (phone) { P.setProperty('DUALP_' + phone, uid); P.setProperty('DUAL_' + uid, JSON.stringify({ phone: phone, email: email })); }
      else P.deleteProperty('DUAL_' + uid);
      old = phone ? { phone: phone, email: email } : {};
    } finally { lock.releaseLock(); }
  }
  return { ok: true, phone: old.phone || '', email: old.email || '' };
}
function dualAccount_(phone) {
  var P = PropertiesService.getScriptProperties(), id = P.getProperty('DUALP_' + phone);
  if (!id) return null;
  var d = JSON.parse(P.getProperty('DUAL_' + id) || '{}'), acc = getAccount_(id, readSettings_().values);
  return (acc && d.phone === phone) ? { acc: acc, d: d } : null;
}
function dualSend_(req) {
  var phone = dualPhone_(req.phone), cache = CacheService.getScriptCache();
  if (!phone) fail_('10 digit ka sahi mobile number likho.');
  if (cache.get('dual_cd_' + phone)) fail_('OTP abhi bheja gaya hai. 1 minute ruko.', 'COOLDOWN');
  var day = 'dual_day_' + phone, sent = Number(cache.get(day) || 0);
  if (sent >= 8) fail_('Bahut zyada OTP mange gaye. Kuch ghante baad try karo.', 'LOCKED');
  cache.put('dual_cd_' + phone, '1', OTP_COOLDOWN); cache.put(day, String(sent + 1), 21600);
  var t = dualAccount_(phone);
  if (t && t.acc.active) {
    var d = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, Utilities.getUuid() + ':' + Date.now(), Utilities.Charset.UTF_8);
    var otp = String(((d[0] & 255) * 65536 + (d[1] & 255) * 256 + (d[2] & 255)) % 900000 + 100000);
    cache.put('dual_otp_' + phone, hashOtp_(otp), OTP_TTL); cache.remove('dual_tries_' + phone);
    var msg = 'Your verification code is:\n\n' + otp + '\n\nUse this code to sign in. It expires in 10 minutes. Do not share it with anyone.';
    try { MailApp.sendEmail({ to: t.d.email, subject: 'Your verification code', body: msg }); } catch (e) { console.warn('dual mail: ' + e.message); }
  }
  return { ok: true };   // same answer for unknown numbers
}
function dualVerify_(req) {
  var lock = LockService.getScriptLock(); lock.waitLock(20000);
  try {
    var phone = dualPhone_(req.phone), cache = CacheService.getScriptCache(), k = 'dual_otp_' + phone, tk = 'dual_tries_' + phone;
    var stored = cache.get(k), t = stored && dualAccount_(phone);
    if (!t) fail_('OTP galat ya expire ho gaya. Naya OTP mangao.', 'BADOTP');
    var tries = Number(cache.get(tk) || 0);
    if (tries >= OTP_MAX_TRIES) { cache.remove(k); fail_('Bahut galat OTP. Naya OTP mangao.', 'OTPEXP'); }
    if (hashOtp_(String(req.otp || '').trim()) !== stored) { cache.put(tk, String(tries + 1), OTP_TTL); fail_('OTP galat hai.', 'BADOTP'); }
    cache.remove(k); cache.remove(tk);
    var acc = t.acc;
    if (!acc.active) fail_('This account is disabled. Please contact the admin.', 'DISABLED');
    if (payGatePending_(acc.id)) fail_('Pehle joining payment karo.', 'PAYGATE');
    if (acc.row) { var c = getSheet_('USERS').getRange(acc.row, 11); c.setNumberFormat('@'); c.setValue(nowStr_()); }
    logLogin_(acc, acc.username, 'Success', 'Dual login (OTP)', cleanInfo_(req.client));
    return { ok: true, token: newToken_(acc.id) };
  } finally { lock.releaseLock(); }
}
