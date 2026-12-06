/* KS · Battery alert: WhatsApp message when the charger is connected and when the battery is full (100%).
   - Android app (new APK): the phone itself watches the battery, so it works even when the app is closed.
   - Any other case (browser / old APK): works only while the app is open (Battery API; not every browser has it).
   Only the main admin uses it; the message goes to the VCS alert number (same as the other WhatsApp alerts).
   Settings > Battery alert: ON / OFF for THIS phone + a test button. */
(function(){
  'use strict';
  var C = window.Capacitor;
  var native = !!C && (C.isNativePlatform ? C.isNativePlatform() : (C.getPlatform ? C.getPlatform() !== 'web' : false));
  var KB = null;
  try { if (native) KB = (C.Plugins && C.Plugins.KsBatt) || (C.registerPlugin ? C.registerPlugin('KsBatt') : null); } catch(e){ KB = null; }
  var KEY = 'ks_batt_on';
  var $ = function(s, r){ return (r || document).querySelector(s); };
  var say = function(m, bad){ try { toast(m, bad); } catch(e){} };
  function isOn(){ try { return localStorage.getItem(KEY) !== '0'; } catch(e){ return true; } }   // ON unless switched off on this phone
  function setOn(v){ try { localStorage.setItem(KEY, v ? '1' : '0'); } catch(e){} }
  function ready(){ try { return typeof S !== 'undefined' && !!S.token && !!S.me && !!S.me.primary; } catch(e){ return false; } }
  var lastSig = '', batt = null, wasChg = null, sentFull = false;

  function send(kind, level){
    try { return api('battAlert', { kind:kind, level:level, device:(navigator.platform || 'Browser') }); } catch(e){ return Promise.reject(e); }
  }

  /* browser fallback: only while the page is open */
  function webCheck(late){                                                     // late = the page was asleep: do not announce an old plug-in as if it were new
    if (!batt || !ready() || !isOn()) return;
    var chg = !!batt.charging, pct = Math.round((batt.level || 0) * 100);
    if (wasChg === null){ wasChg = chg; sentFull = false; return; }          // first look: no message for the state we start in
    if (chg && !wasChg){ sentFull = false; if (late !== true) send('plug', pct).catch(function(){}); }
    if (!chg && wasChg){ sentFull = false; }
    wasChg = chg;
    if (chg && pct >= 100 && !sentFull){ sentFull = true; send('full', pct).catch(function(){ sentFull = false; }); }
  }
  function webStart(){
    if (batt || !navigator.getBattery) return;
    navigator.getBattery().then(function(b){
      batt = b;
      ['chargingchange', 'levelchange'].forEach(function(ev){ b.addEventListener(ev, function(){ webCheck(); }); });
      setInterval(function(){ webCheck(); }, 20000);                          // back-up: some browsers miss battery events
      document.addEventListener('visibilitychange', function(){ if (!document.hidden) webCheck(true); });
      webCheck();
    }).catch(function(){});
  }

  function sync(){
    if (!ready()) return;
    var sig = [isOn(), String(S.token || '').slice(-12)].join('|');
    if (sig === lastSig) return; lastSig = sig;
    if (KB){
      KB.set({ on:isOn(), api:(typeof API_URL !== 'undefined' ? API_URL : ''), token:String(S.token || '') }).catch(function(){});
    } else if (isOn()){
      webStart(); webCheck();
    }
  }
  setInterval(sync, 10000); setTimeout(sync, 2500);

  window.battCard = function(){
    var on = isOn();
    var how = KB ? 'Android app: works even when the app is closed.' : (navigator.getBattery ? 'This browser: works ONLY while this page stays open on screen (a browser cannot watch the battery once the page is closed or the phone is locked). Use the Android app for always-on alerts.' : 'This browser cannot read the battery at all (iPhone / Safari / Firefox). Use the Android app.');
    return '<div class="card"><h3>🔋 Battery alert</h3>' +
      '<p class="muted" style="margin-bottom:12px">WhatsApp message when the charger is connected and when the battery reaches 100%. ' + how + '</p>' +
      '<label class="check" style="display:flex;gap:8px;align-items:center;margin-bottom:12px"><input type="checkbox" id="battOn" ' + (on ? 'checked' : '') + ' onchange="battToggle(this.checked)"> <b>Alert ON on this phone</b></label>' +
      '<div class="muted" id="battSt" style="margin-bottom:10px"></div>' +
      '<div style="display:flex;gap:8px;flex-wrap:wrap"><button class="btn ghost" type="button" onclick="battTest()">Send test alert</button><button class="btn ghost" type="button" onclick="battStatus()">Check battery now</button></div></div>';
  };
  window.battToggle = function(v){ setOn(v); lastSig = ''; sync(); say(v ? 'Battery alert ON ✓' : 'Battery alert OFF'); };
  window.battTest = async function(){
    try { await send('test', -1); say('Test alert WhatsApp par bhej diya ✓'); }
    catch(e){ say((e && e.message) || 'Test alert nahi gaya', true); }
  };
  window.battStatus = async function(){
    var el = $('#battSt'); if (!el) return;
    try {
      if (KB){ var r = await KB.status(); el.textContent = 'Battery ' + (r.level != null ? r.level + '%' : '?') + ' · ' + (r.charging ? 'charging' : 'not charging') + (r.authBad ? ' · login expired: open the app once' : ''); }
      else if (navigator.getBattery){ var b = await navigator.getBattery(); el.textContent = 'Battery ' + Math.round(b.level * 100) + '% · ' + (b.charging ? 'charging' : 'not charging'); }
      else el.textContent = 'Battery information is not available here.';
    } catch(e){ el.textContent = 'Could not read the battery.'; }
  };
})();
