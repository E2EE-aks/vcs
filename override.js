/* KS · "admin override rules - vcs": login page se upload. Admin ka username + password zaroori.
   Koi naya server raasta nahi: wahi login aur wahi Deploy permission server par check hoti hai. Password / token save nahi hota. */
(function(){
  'use strict';
  var form = document.getElementById('loginForm'); if (!form) return;
  var open = document.createElement('button'); open.type = 'button'; open.id = 'ovrBtn'; open.className = 'btn ghost'; open.textContent = 'admin override rules - vcs'; open.style.cssText = 'width:100%;margin-top:12px';
  form.appendChild(open);
  function B(x){ return '<button type="button" class="btn" style="width:100%;margin-top:12px" ' + x + '</button>'; }
  open.onclick = function(){
    var tok = '', box = document.createElement('div');
    box.className = 'ovr';
    box.innerHTML = '<div class="ovr-wrap"><div class="ovr-head"><span>🚀</span><div><b>admin override rules - vcs</b><small>Sirf admin · GitHub upload</small></div></div><div class="ovr-card" data-s></div><p data-msg role="status"></p><div data-prog></div>' + B('data-x>Band karein') + '</div>';
    document.body.appendChild(box);
    var step = box.querySelector('[data-s]'), msg = box.querySelector('[data-msg]');
    function say(t){ msg.textContent = t; }
    function call(action, p){ return callServer(Object.assign({ action: action, token: tok }, p || {})).then(function(r){ if (!r.ok){ var e = new Error(r.error || 'Request failed'); e.code = r.code; throw e; } return r; }); }
    function end(){ if (tok) call('logout').catch(function(){}); tok = ''; }
    box.querySelector('[data-x]').onclick = function(){ alive = false; end(); box.remove(); };
    step.innerHTML = '<input class="input" data-u placeholder="Admin username" autocapitalize="off" autocomplete="off"><input class="input" data-p type="password" placeholder="Admin password" autocomplete="off" style="margin-top:10px">' + B('data-in>Aage');
    step.querySelector('[data-in]').onclick = async function(){
      var btn = this, u = step.querySelector('[data-u]').value.trim(), pw = step.querySelector('[data-p]');
      if (!u || !pw.value) return say('Username aur password dono likhein.');
      btn.disabled = true; say('Check ho raha hai…');
      try {
        var r = await call('login', { username: u, password: pw.value, client: await collectClient() });
        tok = r.token; pw.value = '';
        await call('deployStatus');                       // sirf Deploy permission wala aage jayega
        say(''); upload();
      } catch (e){ end(); pw.value = ''; btn.disabled = false; say(e.message); }
    };
    var prog = box.querySelector('[data-prog]');
    function bar(id, title, pct, note, bad){
      var el = prog.querySelector('[data-b="' + id + '"]');
      if (!el){ el = document.createElement('div'); el.className = 'ovr-card'; el.dataset.b = id; prog.appendChild(el); }
      el.innerHTML = '<div class="ovr-row"><b>' + title + '</b><b>' + pct + '%</b></div><div class="ovr-bar' + (bad ? ' bad' : '') + '"><i style="width:' + pct + '%"></i></div><small>' + esc(note) + '</small>';
    }
    async function send(body){                              // upload percent ke liye XHR
      await wakeApi();
      return new Promise(function(ok, no){
        var x = new XMLHttpRequest(), data = JSON.stringify(body), mb = function(n){ return (n / 1048576).toFixed(2) + ' MB'; };
        x.open('POST', API_URL); x.setRequestHeader('Content-Type', 'text/plain;charset=utf-8');
        x.upload.onprogress = function(e){ if (!e.lengthComputable) return; var p = Math.floor(e.loaded / e.total * 100);
          bar('up', '⬆️ Upload', p, p < 100 ? mb(e.loaded) + ' ho gaya · ' + mb(e.total - e.loaded) + ' baaki (' + (100 - p) + '%)' : 'Bhej diya. GitHub par save ho raha hai…'); };
        x.onerror = function(){ no(new Error('Upload beech me toot gaya. History check karke dobara try karein.')); };
        x.onload = function(){ var j; try { j = JSON.parse(x.responseText); } catch (e){ return no(new Error('Server ka jawab samajh nahi aaya.')); }
          if (!j.ok) return no(new Error(j.error || 'Upload fail')); bar('up', '⬆️ Upload', 100, 'Pura ho gaya'); ok(j); };
        x.send(data);
      });
    }
    var alive = true;
    async function watch(){                                 // Render + GitHub checks, har 5 second, max 10 minute
      var STAGE = { created: [10, 'Shuru ho raha hai'], queued: [10, 'Line me hai'], build_in_progress: [40, 'Build ho raha hai'], pre_deploy_in_progress: [60, 'Tayyari'], update_in_progress: [80, 'Naya server chalu ho raha hai'], live: [100, 'Live ho gaya ✅'] };
      for (var i = 0; i < 120 && alive && tok; i++){
        var rd = null, gh = null;
        try { rd = await call('renderStatus'); } catch (e){}
        try { gh = await call('deployProgress'); } catch (e){}
        var rdDone = false, ghDone = false;
        if (gh && gh.total){ bar('gh', '🔎 GitHub checks', Math.round(gh.done / gh.total * 100), gh.done + '/' + gh.total + ' ho gaye · ' + (gh.total - gh.done) + ' baaki' + (gh.state === 'failure' ? ' · koi check FAIL hua' : ''), gh.state === 'failure'); ghDone = gh.state !== 'pending'; }
        if (rd && rd.deploys && rd.deploys.length){
          var d = rd.deploys.filter(function(x){ return rd.head && x.sha === rd.head.sha; })[0];
          var st = d ? (STAGE[d.status] || (/fail|cancel/.test(d.status) ? [100, 'Deploy FAIL: ' + d.status] : [50, d.status])) : [5, 'Render ke shuru hone ka intezaar (shayad is commit ka deploy na bane)'];
          var bad = !!d && /fail|cancel/.test(d.status);
          bar('rd', '☁️ Render deploy', st[0], st[1] + (st[0] < 100 ? ' · lagbhag ' + (100 - st[0]) + '% baaki' : ''), bad); rdDone = bad || (!!d && d.status === 'live');
        } else if (rd) { bar('rd', '☁️ Render deploy', 0, 'Render status connected nahi hai (RENDER_API_KEY chahiye)'); rdDone = true; }
        else bar('rd', '☁️ Render deploy', 0, 'Status abhi nahi mil raha, dobara try kar raha hai…');
        if (rdDone && ghDone) return;
        await new Promise(function(r){ setTimeout(r, 5000); });
      }
    }
    function upload(){
      step.innerHTML = '<label class="ovr-drop">📄 <b>Single ya multiple files</b><input type="file" data-f multiple></label><label class="ovr-drop">🗜️ <b>Ya ZIP</b><input type="file" data-z accept=".zip"></label>' + B('data-ovgo>Aage: list dekhein') + '<div data-list></div>';
      var list = step.querySelector('[data-list]');
      step.onchange = function(){ list.innerHTML = ''; };
      step.querySelector('[data-ovgo]').onclick = async function(){
        try {
          say('Files padh raha hoon…'); list.innerHTML = '';
          var files = [], z = step.querySelector('[data-z]').files[0], loose = Array.from(step.querySelector('[data-f]').files);
          if (z){
            var inside = await depUnzip(z), parts = inside.map(function(f){ return String(f.webkitRelativePath || f.name).split('/'); });
            var strip = parts.length && parts.every(function(p){ return p.length > 1 && p[0] === parts[0][0]; });
            inside.forEach(function(f, i){ var p = parts[i].slice(strip ? 1 : 0).join('/'); if (!/(^|\/)(\.git|node_modules)\/|\.DS_Store$/.test(p)) files.push({ path: p, file: f }); });
          }
          if (loose.length){
            var repo = ((await call('deployFiles')).files || []).map(function(x){ return x.path; });
            loose.forEach(function(f){ var m = repo.filter(function(p){ return p.split('/').pop() === f.name; }); files = files.filter(function(x){ return x.path !== (m.length === 1 ? m[0] : f.name); }); files.push({ path: m.length === 1 ? m[0] : f.name, file: f }); });
          }
          if (!files.length) return say('Pehle file ya ZIP chunein.');
          say(files.length + ' file GitHub par jayengi. List dekh kar Publish dabayein.');
          list.innerHTML = '<div class="ovr-chips">' + files.map(function(f){ return '<span>' + esc(f.path) + '</span>'; }).join('') + '</div>' + B('data-pub>Publish karein');
          list.querySelector('[data-pub]').onclick = async function(){
            this.disabled = true; say('Upload ho raha hai…');
            try {
              var out = [];
              for (var i = 0; i < files.length; i++) out.push({ path: files[i].path, b64: depB64(await files[i].file.arrayBuffer()) });
              var res = await send({ action: 'deployUpload', token: tok, files: out, confirmBackend: true });
              list.innerHTML = ''; say(res.unchanged ? 'Koi badlav nahi: files pehle se yahi hain.' : '✅ Upload ho gaya: ' + res.changed.length + ' file. Ab deploy ka status neeche dekhein.'); if (!res.unchanged) watch();
            } catch (e){ this.disabled = false; say(e.message); }
          };
        } catch (e){ say(e.message); }
      };
    }
  };
})();
