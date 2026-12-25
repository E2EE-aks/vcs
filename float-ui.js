/* Floating bottom bar (✕ se band, gola bankar rahe, gole ko kheench sakte ho, tap karo to wapas) + WhatsApp ka naya look */
(function(){
  'use strict';
  var css = document.createElement('style');
  css.textContent = 'body.has-btm #grpBar{left:16px!important;right:16px!important;bottom:calc(16px + env(safe-area-inset-bottom))!important;border-radius:30px!important;overflow:visible!important;box-shadow:0 14px 34px rgba(76,29,149,.32)!important;border:1.5px solid rgba(124,58,237,.28)!important}'
    + '#grpBar #gbX{position:absolute;top:-13px;right:-4px;flex:none!important;width:28px;height:28px;min-width:0;padding:0;border-radius:50%!important;border:2px solid #fff;background:linear-gradient(135deg,#7c3aed,#db2777)!important;color:#fff!important;font-size:13px;font-weight:800;line-height:1;box-shadow:0 4px 10px rgba(0,0,0,.3)}'
    + '#gbBall{display:none;position:fixed;z-index:126;width:62px;height:62px;border-radius:50%;border:0;color:#fff;font-size:25px;touch-action:none;background:radial-gradient(circle at 32% 28%,#c4b5fd,#7c3aed 55%,#4c1d95);box-shadow:0 8px 24px rgba(124,58,237,.55),0 0 0 6px rgba(139,92,246,.2)}'
    + 'body.has-btm.gb-min #grpBar{display:none!important}body.has-btm.gb-min:not(.wa-conv) #gbBall{display:block}';

  /* WhatsApp */
  var W = 'html body #waRoot ', card = 'color-mix(in srgb,var(--ios-tx,#111) 5%,var(--ios-bg,#fff))';
  css.textContent += W + '.wa-top{margin:8px 10px 6px;padding:10px 14px;border-radius:22px;background:linear-gradient(120deg,#075e54,#128c7e 55%,#25d366);color:#fff;box-shadow:0 8px 20px rgba(18,140,126,.35)}'
    + W + '.wa-top .wa-title,' + W + '.wa-top b,' + W + '.wa-top small,' + W + '.wa-top button{color:#fff}' + W + '.wa-top button{background:rgba(255,255,255,.18);border-radius:50%}'
    + W + '.wa-srch:has(>input:only-child){padding:0;border:0}'
    + W + '.wa-chips button{border-radius:20px;padding:7px 16px;box-shadow:0 2px 6px rgba(0,0,0,.07)}' + W + '.wa-chips button.on{background:linear-gradient(90deg,#128c7e,#25d366);color:#fff}'
    + W + '.wa-side .wa-list .wa-row{margin:6px 10px;padding:10px 12px;border-radius:18px;background:' + card + ';box-shadow:0 3px 10px rgba(0,0,0,.07)}'
    + W + '.wa-side .wa-list .wa-row::after{display:none}' + W + '.wa-side .wa-list .wa-row:active{transform:scale(.98)}'
    + W + '.wa-side .wa-list .wa-row.on{background:rgba(37,211,102,.18)}'
    + W + '.wa-av{background:linear-gradient(135deg,#6366f1,#a855f7)}' + W + '.wa-list .wa-row:nth-child(4n+2) .wa-av{background:linear-gradient(135deg,#f59e0b,#ef4444)}'
    + W + '.wa-list .wa-row:nth-child(4n+3) .wa-av{background:linear-gradient(135deg,#06b6d4,#2563eb)}' + W + '.wa-list .wa-row:nth-child(4n) .wa-av{background:linear-gradient(135deg,#10b981,#0d9488)}'
    + W + '.wa-tabs{box-shadow:0 10px 28px rgba(18,140,126,.28);border:1px solid rgba(37,211,102,.35)}' + W + '.wa-tabs button.on{background:linear-gradient(135deg,#128c7e,#25d366);color:#fff}'
    + W + '.wa-head{background:linear-gradient(120deg,#075e54,#128c7e);color:#fff;border:0}' + W + '.wa-head b,' + W + '.wa-head small,' + W + '.wa-head button{color:#fff}'
    + W + '.wa-msgs{background-image:radial-gradient(rgba(18,140,126,.13) 1.5px,transparent 1.6px);background-size:22px 22px}'
    + W + '.wa-b{border-radius:16px;box-shadow:0 2px 6px rgba(0,0,0,.12)}' + W + '.wa-b.in{border-bottom-left-radius:4px}' + W + '.wa-b.out{border-bottom-right-radius:4px}'
    + W + '.wa-comp{border:0;background:transparent}' + W + '.wa-comp textarea{border-radius:24px;border:1.5px solid rgba(37,211,102,.5)}';
  document.head.appendChild(css);

  var KEY = 'ks_gb', st = {}; try { st = JSON.parse(localStorage.getItem(KEY) || '{}') || {}; } catch(e){}
  var save = function(){ try { localStorage.setItem(KEY, JSON.stringify(st)); } catch(e){} };
  var ball = document.createElement('button'); ball.id = 'gbBall'; ball.type = 'button'; ball.textContent = '☰'; ball.setAttribute('aria-label', 'Bottom bar kholo');
  function place(){
    var x = st.x == null ? 16 : st.x, y = st.y == null ? window.innerHeight - 170 : st.y;
    ball.style.left = Math.max(8, Math.min(x, window.innerWidth - 70)) + 'px'; ball.style.top = Math.max(8, Math.min(y, window.innerHeight - 70)) + 'px';
  }
  function min(on){ st.min = on; save(); document.body.classList.toggle('gb-min', !!on); if (on) place(); }
  var drag = null;
  ball.addEventListener('pointerdown', function(e){ var r = ball.getBoundingClientRect(); drag = { sx: e.clientX, sy: e.clientY, x: r.left, y: r.top, moved: false }; ball.setPointerCapture(e.pointerId); });
  ball.addEventListener('pointermove', function(e){
    if (!drag) return; var dx = e.clientX - drag.sx, dy = e.clientY - drag.sy;
    if (!drag.moved && Math.abs(dx) + Math.abs(dy) < 8) return;
    drag.moved = true; st.x = drag.x + dx; st.y = drag.y + dy; place();
  });
  ball.addEventListener('pointerup', function(){ if (drag && drag.moved) save(); });
  ball.addEventListener('pointercancel', function(){ drag = null; });
  ball.addEventListener('click', function(){ var moved = drag && drag.moved; drag = null; if (!moved) min(false); });
  window.addEventListener('resize', place);

  var x = document.createElement('button'); x.id = 'gbX'; x.type = 'button'; x.textContent = '✕'; x.setAttribute('aria-label', 'Bottom bar band karo');
  x.addEventListener('click', function(e){ e.stopPropagation(); min(true); });
  function attach(){
    var bar = document.getElementById('grpBar'); if (!bar) return setTimeout(attach, 500);
    var add = function(){ if (x.parentNode !== bar) bar.appendChild(x); };
    add(); new MutationObserver(add).observe(bar, { childList: true });
  }
  document.body.appendChild(ball); if (st.min) min(true); attach();
})();
