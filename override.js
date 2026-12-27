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
    box.style.cssText = 'position:fixed;inset:0;z-index:10001;overflow:auto;background:var(--bg,#fff);color:var(--ink,#111);padding:calc(18px + env(safe-area-inset-top)) 16px 30px';
    box.innerHTML = '<h3>admin override rules - vcs</h3><div data-s></div><p data-msg role="status"></p>' + B('data-x>Band karein');
    document.body.appendChild(box);
    var step = box.querySelector('[data-s]'), msg = box.querySelector('[data-msg]');
    function say(t){ msg.textContent = t; }
    function call(action, p){ return callServer(Object.assign({ action: action, token: tok }, p || {})).then(function(r){ if (!r.ok){ var e = new Error(r.error || 'Request failed'); e.code = r.code; throw e; } return r; }); }
    function end(){ if (tok) call('logout').catch(function(){}); tok = ''; }
    box.querySelector('[data-x]').onclick = function(){ end(); box.remove(); };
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
    function upload(){
      step.innerHTML = '<p><b>Single ya multiple files</b></p><input class="input" type="file" data-f multiple><p><b>Ya ZIP</b></p><input class="input" type="file" data-z accept=".zip">' + B('data-ovgo>Aage: list dekhein') + '<div data-list></div>';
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
          list.innerHTML = '<ul>' + files.map(function(f){ return '<li>' + esc(f.path) + '</li>'; }).join('') + '</ul>' + B('data-pub>Publish karein');
          list.querySelector('[data-pub]').onclick = async function(){
            this.disabled = true; say('Upload ho raha hai…');
            try {
              var out = [];
              for (var i = 0; i < files.length; i++) out.push({ path: files[i].path, b64: depB64(await files[i].file.arrayBuffer()) });
              var res = await call('deployUpload', { files: out, confirmBackend: true });
              list.innerHTML = ''; say(res.unchanged ? 'Koi badlav nahi: files pehle se yahi hain.' : '✅ Upload ho gaya: ' + res.changed.length + ' file. Deploy hone me 1-2 minute lagenge.');
            } catch (e){ this.disabled = false; say(e.message); }
          };
        } catch (e){ say(e.message); }
      };
    }
  };
})();
