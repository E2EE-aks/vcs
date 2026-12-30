/* KS · Home screen widget (VCS Attendance) ka button: app khulti hai, confirm karne par hi attendance lagti hai. */
(function(){
  var want = '', NAME = { P: 'Present', A: 'Absent', H: 'Half Day' };
  setInterval(async function(){
    var W = window.Capacitor && Capacitor.Plugins && Capacitor.Plugins.KsWidget; if (!W) return;
    try { var r = await W.take(); if (r && NAME[r.att]) want = r.att; } catch (e) { return; }
    if (!want || !S.token || !S.d || !S.emp || document.getElementById('wgAsk')) return;
    var code = want, t = new Date(), box = document.createElement('div'); want = ''; box.id = 'wgAsk';
    box.style.cssText = 'position:fixed;inset:0;z-index:400;display:flex;align-items:flex-end;background:#0008';
    box.innerHTML = '<div class="card" style="width:100%;margin:12px"><h3>' + esc(emp().name) + '</h3><p>Aaj (' + t.getDate() + '/' + (t.getMonth() + 1) + ') <b>' + NAME[code] + '</b> mark karein?</p><button class="btn" data-y>Haan, mark karein</button> <button class="btn soft" data-n>Nahi</button></div>';
    document.body.appendChild(box);
    box.querySelector('[data-n]').onclick = function(){ box.remove(); };
    box.querySelector('[data-y]').onclick = function(){
      box.remove();
      if (t.getFullYear() !== Number(S.d.year || t.getFullYear())) return toast('App me is saal ko chunein', true);
      setAtt([{ month: t.getMonth() + 1, day: t.getDate(), code: code }]);
    };
  }, 1500);
})();
