/* KS · Profile > VCS Downloader. Link file seedha browser se; video ke liye VCS ka YT Download; torrent / bade kaam Maglev Android app se. */
(function(){
  'use strict';
  var APP = 'https://github.com/Kaos599/Maglev/releases/latest';
  var B = 'type="button" class="btn" style="width:100%;margin-top:10px"';
  function ytView(){ var b = document.querySelector('#nav button[data-v="ytdl"], #nav button[data-v="ytdownload"], #nav button[data-v="youtube"]'); return b && !b.classList.contains('hidden') ? b.dataset.v : ''; }
  function open(){
    var box = document.createElement('div');
    box.style.cssText = 'position:fixed;inset:0;z-index:300;overflow:auto;background:var(--bg,#fff);color:var(--ink,#111);padding:calc(16px + env(safe-area-inset-top)) 16px 30px';
    box.innerHTML = '<h3>⬇️ VCS Downloader</h3><input class="input" data-u placeholder="https:// ya magnet: link yahan paste karein" style="width:100%">' +
      '<button ' + B + ' data-get>Download karein</button><button ' + B + ' data-share>Maglev app me bhejein</button>' +
      (ytView() ? '<button ' + B + ' data-yt>YouTube / Instagram (VCS)</button>' : '') +
      '<p data-m role="status"></p><p><small>Torrent, magnet aur tez download ke liye Maglev Android app chahiye. Ye alag open-source app hai (GPL-3). Sirf wahi cheez download karein jiska aapko haq hai.</small></p>' +
      '<a class="btn soft" style="display:block;text-align:center" target="_blank" rel="noopener" href="' + APP + '">Maglev app install karein</a><button ' + B + ' data-x>Band karein</button>';
    document.body.appendChild(box);
    var inp = box.querySelector('[data-u]'), msg = box.querySelector('[data-m]');
    box.addEventListener('click', async function(e){
      var t = e.target;
      if (t.closest('[data-x]')) return box.remove();
      if (t.closest('[data-yt]')){ var v = ytView(); box.remove(); return go(v); }
      var get = t.closest('[data-get]'), share = t.closest('[data-share]'); if (!get && !share) return;
      var u = inp.value.trim();
      if (!/^(https?:\/\/|magnet:\?)/i.test(u)) return (msg.textContent = 'Sahi https:// ya magnet: link likhein.');
      if (share){
        if (navigator.share) { try { await navigator.share({ text: u }); } catch (x) {} return; }
        try { await navigator.clipboard.writeText(u); msg.textContent = 'Link copy ho gaya. Maglev kholkar paste karein.'; } catch (x) { msg.textContent = 'Link ko haath se copy karke Maglev me paste karein.'; }
        return;
      }
      var a = document.createElement('a'); a.href = u; a.rel = 'noopener'; if (!/^magnet:/i.test(u)) { a.target = '_blank'; a.download = ''; }
      document.body.appendChild(a); a.click(); a.remove();
      msg.textContent = /^magnet:/i.test(u) ? 'Maglev app khul jana chahiye.' : 'Link khol diya. Direct file link ho to download shuru ho jayega.';
    });
  }
  setInterval(function(){
    var v = document.getElementById('view');
    if (!S.token || S.view !== 'profile' || !v || v.querySelector('#vcsDl')) return;
    var b = document.createElement('button'); b.type = 'button'; b.id = 'vcsDl'; b.className = 'btn'; b.style.cssText = 'width:100%;margin-bottom:12px'; b.textContent = '⬇️ VCS Downloader'; b.onclick = open;
    var row = v.querySelector('.pf-row'); v.insertBefore(b, row ? row.nextSibling : v.firstChild);
  }, 500);
})();
