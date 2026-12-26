/* Function: the extra features (beyond the sheet permissions) the main admin can switch off per user. */
(function(){
  'use strict';
  /* key, name, view ids, opener functions */
  window.FN_EXTRA = [['chat','💬 Chat',['chat','livechat']],['whatsapp','🟢 WhatsApp',['whatsapp']],['telegram','✈️ Telegram',['telegram']],['mail','📧 Mail',['mail']],
    ['stocks','📈 Stock',['stocks'],['stockListOpen']],['stockcount','🔢 Stock count',['stockcount']],['catalog','🛒 Catalog',['catalog']],['metro','🚇 Metro',[],['metroOpen']],
    ['flow','🔁 Flow',[],['flowOpen']],['auto','🤖 Auto',[],['autoOpen']],['websites','🌐 Websites',['websites']],['ytdl','⬇️ YT download',['ytdl']],['pdf','🖼️ PDF tools',['pic2pdf','pdf2pics']],
    ['status','⭕ Status',['statuses']],['ai','✨ AI',['aitab']],['ftp','📁 FTP',['ftp']],['records','🗂️ Records',['records']],['everyday','📅 Everyday task',['everyday']]];
  var off = [], last = 0;
  var find = function(k){ return window.FN_EXTRA.filter(function(x){ return off.indexOf(x[0]) >= 0 && ((x[2] || []).indexOf(k) >= 0 || (x[3] || []).indexOf(k) >= 0); }).length > 0; };
  var css = document.createElement('style'); document.head.appendChild(css);
  function paint(){
    var sel = [];
    window.FN_EXTRA.forEach(function(x){
      if (off.indexOf(x[0]) < 0) return;
      (x[2] || []).forEach(function(v){ sel.push('[data-v="' + v + '"]', '[onclick*="go(\'' + v + '\')"]'); });
      (x[3] || []).forEach(function(f){ sel.push('[onclick^="' + f + '("]'); });
    });
    css.textContent = sel.length ? sel.join(',') + '{display:none!important}' : '';
    try { if (find(S.view)) go('dashboard'); } catch(e){}
  }
  var g = window.go; if (g) window.go = function(v){ return g.call(this, find(v) ? 'dashboard' : v); };
  window.FN_EXTRA.forEach(function(x){ (x[3] || []).forEach(function(n){
    var wrap = function(){ var f = window[n]; if (typeof f !== 'function' || f._fn) return; var h = function(){ if (find(n)) return toast('You do not have access to this feature', true); return f.apply(this, arguments); }; h._fn = 1; window[n] = h; };
    window.addEventListener('load', wrap);
  }); });
  var who = '';
  setInterval(async function(){
    try {
      if (typeof S === 'undefined' || !S.token || !S.me) { who = ''; return; }
      if (S.me.primary) { if (off.length){ off = []; paint(); } return; }
      if (who === S.token && Date.now() - last < 60000) return;
      if (who !== S.token) { off = []; paint(); }
      who = S.token; last = Date.now();
      off = (await api('fnHidden')).off; paint();
    } catch(e){}
  }, 2000);
})();
