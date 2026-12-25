/* Upload ke baad ka animated progress bar: 1) GitHub going live  2) Render deploy 1  3) Render deploy 2.
   Render percent nahi batata, isliye Render ka % samay se andaza hai (100% sirf sach me live hone par). */
(function(){
  'use strict';
  var css = document.createElement('style');
  css.textContent = '#depBar{position:fixed;left:12px;right:12px;bottom:calc(92px + env(safe-area-inset-bottom));z-index:9999;max-width:520px;margin:0 auto;padding:14px;border-radius:20px;background:#111827;color:#fff;box-shadow:0 16px 40px rgba(0,0,0,.4)}'
    + '#depBar .h{display:flex;justify-content:space-between;align-items:center;font-weight:800;margin-bottom:4px}#depBar button{background:none;border:0;color:#fff;font-size:18px;padding:4px 8px}'
    + '#depBar .r{margin-top:10px;font-size:13px}#depBar .l{display:flex;justify-content:space-between;margin-bottom:5px}'
    + '#depBar .t{height:12px;border-radius:99px;background:#374151;overflow:hidden}'
    + '#depBar .f,.db-seg{background-image:linear-gradient(45deg,rgba(255,255,255,.35) 25%,transparent 25%,transparent 50%,rgba(255,255,255,.35) 50%,rgba(255,255,255,.35) 75%,transparent 75%);background-size:20px 20px}'
    + '#depBar .f{height:100%;border-radius:99px;background-color:#8b5cf6;transition:width .8s}'
    + '#depBar .run .f,.db-seg.wait{animation:dbMove .7s linear infinite}#depBar .ok .f{background-color:#22c55e}#depBar .bad .f{background-color:#ef4444}'
    + '@keyframes dbMove{to{background-position:20px 0}}@media (prefers-reduced-motion:reduce){#depBar .f,.db-seg{animation:none!important}}';
  css.textContent += '#depBar{touch-action:none;cursor:move;user-select:none;-webkit-user-select:none}'
    + '#depBar.mini{right:auto;width:64px;height:64px;padding:4px;margin:0;border-radius:50%;background:conic-gradient(#fff var(--p),rgba(255,255,255,.25) 0);box-shadow:0 8px 24px rgba(225,29,72,.55),0 0 0 6px rgba(244,63,94,.18)}'
    + '#depBar .ball{width:100%;height:100%;border-radius:50%;display:flex;flex-direction:column;align-items:center;justify-content:center;background:radial-gradient(circle at 32% 28%,#ff8fa3,#e11d48 55%,#9f1239);font-size:18px;line-height:1.1;font-weight:800}#depBar .ball small{font-size:11px}'
    + '#depBar.mini.done{box-shadow:0 8px 24px rgba(22,163,74,.55),0 0 0 6px rgba(34,197,94,.18)}#depBar.done .ball{background:radial-gradient(circle at 32% 28%,#86efac,#16a34a 55%,#14532d)}';
  document.head.appendChild(css);
  var pos = { bar:null, mini:null }, drag = null;           // where the person last left the card / the circle
  function place(){
    if (!box) return;
    var k = hidden ? 'mini' : 'bar', p = pos[k] || (hidden ? { x:window.innerWidth - 80, y:window.innerHeight - 170 } : null);
    if (!p){ box.style.left = box.style.top = box.style.right = box.style.bottom = box.style.width = box.style.margin = ''; return; }
    var x = Math.max(8, Math.min(p.x, window.innerWidth - box.offsetWidth - 8)), y = Math.max(8, Math.min(p.y, window.innerHeight - box.offsetHeight - 8));
    box.style.left = x + 'px'; box.style.top = y + 'px'; box.style.right = box.style.bottom = 'auto';
  }
  function make(){
    box = document.createElement('div'); box.id = 'depBar'; document.body.appendChild(box);
    box.addEventListener('pointerdown', function(e){
      if (e.target.closest('button')) return;
      var r = box.getBoundingClientRect(); drag = { sx:e.clientX, sy:e.clientY, x:r.left, y:r.top, w:r.width, moved:false }; box.setPointerCapture(e.pointerId);
    });
    box.addEventListener('pointermove', function(e){
      if (!drag) return; var dx = e.clientX - drag.sx, dy = e.clientY - drag.sy;
      if (!drag.moved && Math.abs(dx) + Math.abs(dy) < 8) return;
      drag.moved = true; if (!hidden){ box.style.width = drag.w + 'px'; box.style.margin = '0'; }
      pos[hidden ? 'mini' : 'bar'] = { x:drag.x + dx, y:drag.y + dy }; place();
    });
    box.addEventListener('pointerup', function(){ var tap = drag && !drag.moved; drag = null; if (tap && hidden){ hidden = false; redraw(); } });
    box.addEventListener('pointercancel', function(){ drag = null; });
    box.addEventListener('click', function(e){ if (e.target.closest('button')){ hidden = true; redraw(); } });
  }
  function redraw(){ if (box){ box._h = ''; box.innerHTML = ''; box.style.cssText = ''; } tick(); }

  var box = null, on = false, hidden = false, result = '', start = {}, endAt = 0;
  function est(k, t0){ start[k] = start[k] || t0 || Date.now(); return Math.min(95, Math.round(5 + 90 * (1 - Math.exp(-(Date.now() - start[k]) / 70000)))); }
  function row(name, state, pct){
    var txt = state === 'ok' ? '✅ Done' : state === 'bad' ? '❌ Failed' : state === 'run' ? pct + '%' : 'Baaki';
    return '<div class="r ' + state + '"><div class="l"><span>' + name + '</span><b>' + txt + '</b></div><div class="t"><div class="f" style="width:' + (state === 'ok' || state === 'bad' ? 100 : state === 'run' ? pct : 0) + '%"></div></div></div>';
  }
  function close(){ on = false; hidden = false; result = ''; start = {}; endAt = 0; if (box){ box.remove(); box = null; } }

  function tick(){
    var c = null, p = null;
    try { if (!S.token) return close(); c = rdcGet(); p = DEP.prog; } catch(e){ return; }
    var pending = !!(p && p.state === 'pending' && Date.now() - new Date(p.at).getTime() < 15 * 60000);
    if ((c || pending) && !on){ close(); on = true; }
    if (!on) return;
    var step = c ? c.step : 0, rows = '';
    var gh = p && p.state === 'failure' ? 'bad' : (p && p.state === 'success') || step > 1 ? 'ok' : 'run';
    var ghPct = p && p.total ? Math.max(8, Math.round(100 * p.done / p.total)) : est('gh');
    rows += row('1. GitHub par going live', gh, ghPct);
    if (c || result){
      var s1 = result === 'ok' || step > 1 ? 'ok' : result === 'bad1' ? 'bad' : 'run';
      var s2 = result === 'ok' ? 'ok' : result === 'bad2' ? 'bad' : step === 3 ? 'run' : 'wait';
      rows += row('2. Render deploy 1', s1, s1 === 'run' ? est('r1', c && c.at) : 0);
      rows += row('3. Render deploy 2', s2, s2 === 'run' ? est('r2', c && c.t2) : 0);
    }
    var finished = !c && !pending;
    if (finished && !endAt) endAt = Date.now();
    if (finished && Date.now() - endAt > 15000) return close();
    if (!box) make();
    var bad = /bad/.test(result) || gh === 'bad';
    var title = result === 'ok' ? '🎉 Sab live ho gaya' : bad ? '❌ Deploy fail hua' : finished ? '✅ Ho gaya' : '🚀 Deploy chal raha hai';
    var html = '<div class="h"><span>' + title + '</span><button type="button" aria-label="Band karo">✕</button></div>' + rows;
    if (hidden){                                      // small circle: the ring shows the overall progress
      var tmp = document.createElement('div'); tmp.innerHTML = rows;
      var all = tmp.querySelectorAll('.f'), sum = 0; [].forEach.call(all, function(f){ sum += parseFloat(f.style.width) || 0; });
      var pc = finished ? 100 : Math.round(sum / (all.length || 1));
      html = '<div class="ball">' + (bad ? '❌' : finished ? '✅' : '🚀<small>' + pc + '%</small>') + '</div>';
      box.className = 'mini' + (finished && !bad ? ' done' : ''); box.style.setProperty('--p', pc + '%');
      if (box._h !== html){ box.innerHTML = html; box._h = html; }
      return place();
    }
    box.className = '';
    if (box._h !== html){                       // sirf badlav par width update, taaki animation na ruke
      var old = [].map.call(box.querySelectorAll('.f'), function(f){ return f.style.width; });
      box.innerHTML = html; box._h = html;
      [].forEach.call(box.querySelectorAll('.f'), function(f, i){ if (!old[i]) return; var w = f.style.width; f.style.width = old[i]; f.offsetWidth; f.style.width = w; });
    }
    place();
  }

  var finish = window.rdcFinish, stop = window.rdcStop;
  if (finish) window.rdcFinish = function(){ result = 'ok'; tick(); return finish.apply(this, arguments); };
  if (stop) window.rdcStop = function(msg, bad){ var c = rdcGet(); if (bad) result = c && c.step > 1 ? 'bad2' : 'bad1'; return stop.apply(this, arguments); };
  setInterval(tick, 1000);
})();
