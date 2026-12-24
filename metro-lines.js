/* KS · Delhi Metro sabhi lines (Dec 2026): route aur interchange batata hai. GPS alert abhi sirf Red Line par (metro-view.js). */
(function(){
  'use strict';
  var RED = 'Rithala|Rohini West|Rohini East|Madhuban Chowk|Kohat Enclave|Netaji Subhash Place|Keshav Puram|Kanhaiya Nagar|Inderlok|Shastri Nagar|Pratap Nagar|Pul Bangash|Tis Hazari|Kashmere Gate|Shastri Park|Seelampur|Welcome|Shahdara|Mansarovar Park|Jhilmil|Dilshad Garden|Shaheed Nagar|Raj Bagh|Major Mohit Sharma Rajendra Nagar|Shyam Park|Mohan Nagar|Arthala|Hindon River|Shaheed Sthal';
  var BLUE = 'Dwarka Sector 21|Dwarka Sector 8|Dwarka Sector 9|Dwarka Sector 10|Dwarka Sector 11|Dwarka Sector 12|Dwarka Sector 13|Dwarka Sector 14|Dwarka|Dwarka Mor|Nawada|Uttam Nagar West|Uttam Nagar East|Janakpuri West|Janakpuri East|Tilak Nagar|Subhash Nagar|Tagore Garden|Rajouri Garden|Ramesh Nagar|Moti Nagar|Kirti Nagar|Shadipur|Patel Nagar|Rajendra Place|Karol Bagh|Jhandewalan|RK Ashram Marg|Rajiv Chowk|Barakhamba Road|Mandi House|Supreme Court|Indraprastha|Yamuna Bank';
  var L = [
    ['🔴 Red', RED],
    ['🟡 Yellow', 'Samaypur Badli|Rohini Sector 18-19|Haiderpur Badli Mor|Jahangirpuri|Adarsh Nagar|Azadpur|Model Town|GTB Nagar|Vishwavidyalaya|Vidhan Sabha|Civil Lines|Kashmere Gate|Chandni Chowk|Chawri Bazar|New Delhi|Rajiv Chowk|Patel Chowk|Central Secretariat|Seva Teerth (Udyog Bhawan)|Lok Kalyan Marg|Jor Bagh|INA|AIIMS|Green Park|Hauz Khas|Malviya Nagar|Saket|Qutab Minar|Chhatarpur|Sultanpur|Ghitorni|Arjan Garh|Guru Dronacharya|Sikanderpur|MG Road|IFFCO Chowk|Millennium City Centre Gurugram'],
    ['🔵 Blue', BLUE + '|Akshardham|Mayur Vihar-I|Mayur Vihar Extension|New Ashok Nagar|Noida Sector 15|Noida Sector 16|Noida Sector 18|Botanical Garden|Golf Course|Noida City Centre|Noida Sector 34|Noida Sector 52|Noida Sector 61|Noida Sector 59|Noida Sector 62|Noida Electronic City'],
    ['🔵 Blue (Vaishali)', BLUE + '|Laxmi Nagar|Nirman Vihar|Preet Vihar|Karkarduma|Anand Vihar|Kaushambi|Vaishali'],
    ['🟢 Green', 'Inderlok|Ashok Park Main|Punjabi Bagh|Shivaji Park|Madipur|Paschim Vihar East|Paschim Vihar West|Peeragarhi|Udyog Nagar|Maharaja Surajmal Stadium|Nangloi|Nangloi Railway Station|Rajdhani Park|Mundka|Mundka Industrial Area|Ghevra|Tikri Kalan|Tikri Border|Pandit Shree Ram Sharma|Bahadurgarh City|Brigadier Hoshiar Singh'],
    ['🟢 Green (Kirti Nagar)', 'Kirti Nagar|Satguru Ram Singh Marg|Ashok Park Main'],
    ['🟣 Violet', 'Kashmere Gate|Lal Qila|Jama Masjid|Delhi Gate|ITO|Mandi House|Janpath|Central Secretariat|Khan Market|JLN Stadium|Jangpura|Lajpat Nagar|Moolchand|Kailash Colony|Nehru Place|Kalkaji Mandir|Govindpuri|Harkesh Nagar Okhla|Jasola Apollo|Sarita Vihar|Mohan Estate|Tughlakabad Station|Badarpur Border|Sarai|NHPC Chowk|Mewla Maharajpur|Sector 28|Badkhal Mor|Old Faridabad|Neelam Chowk Ajronda|Bata Chowk|Escorts Mujesar|Sant Surdas (Sihi)|Raja Nahar Singh (Ballabhgarh)'],
    ['🩷 Pink', 'Majlis Park|Azadpur|Shalimar Bagh|Netaji Subhash Place|Shakurpur|Punjabi Bagh West|ESI Hospital|Rajouri Garden|Mayapuri|Naraina Vihar|Delhi Cantt|South Campus|Moti Bagh|Bhikaji Cama Place|Sarojini Nagar|INA|South Extension|Lajpat Nagar|Vinobapuri|Ashram|Sarai Kale Khan Nizamuddin|Mayur Vihar-I|Mayur Vihar Pocket 1|Trilokpuri|East Vinod Nagar|Mandawali West Vinod Nagar|IP Extension|Anand Vihar|Karkarduma|Karkarduma Court|Krishna Nagar|East Azad Nagar|Welcome|Jaffrabad|Maujpur-Babarpur|Yamuna Vihar|Bhajanpura|Khajuri Khas|Nanaksar Sonia Vihar|Soorghat|Jagatpur Wazirabad|Jharoda Majra|Burari|Majlis Park'],
    ['🩷 Pink (Shiv Vihar)', 'Maujpur-Babarpur|Gokulpuri|Johri Enclave|Shiv Vihar'],
    ['🟪 Magenta', 'Krishna Park Extension|Janakpuri West|Dabri Mor|Dashrath Puri|Palam|Sadar Bazar Cantonment|Terminal 1 IGI Airport|Shankar Vihar|Vasant Vihar|Munirka|RK Puram|IIT Delhi|Hauz Khas|Panchsheel Park|Chirag Delhi|Greater Kailash|Nehru Enclave|Kalkaji Mandir|Okhla NSIC|Sukhdev Vihar|Jamia Millia Islamia|Okhla Vihar|Jasola Vihar Shaheen Bagh|Kalindi Kunj|Okhla Bird Sanctuary|Botanical Garden'],
    ['🟪 Magenta (North)', 'Deepali Chowk|Madhuban Chowk|Uttari Pitampura Prashant Vihar|Haiderpur Village|Haiderpur Badli Mor|Bhalswa|Majlis Park'],
    ['⚪ Grey', 'Dwarka|Nangli|Najafgarh|Dhansa Bus Stand'],
    ['🟠 Airport Express', 'New Delhi|Shivaji Stadium|Dhaula Kuan|Delhi Aerocity|IGI Airport T3|Dwarka Sector 21|Yashobhoomi Sector 25']
  ].map(function(l){ return { n: l[0], s: l[1].split('|') }; });
  var all = {}; L.forEach(function(l){ l.s.forEach(function(x){ all[x] = 1; }); });

  /* sabse kam station wala raasta; line badalna = 4 station jitna */
  function route(from, to){
    var q = [{ c: 0, s: from, l: -1, path: [] }], seen = {};
    while (q.length){
      q.sort(function(a, b){ return a.c - b.c; });
      var x = q.shift(), key = x.s + '#' + x.l;
      if (x.s === to) return x.path;
      if (seen[key]) continue; seen[key] = 1;
      L.forEach(function(l, li){ l.s.forEach(function(name, i){
        if (name !== x.s) return;
        [i - 1, i + 1].forEach(function(j){
          if (!l.s[j]) return;
          var same = x.l === li || (x.l >= 0 && L[x.l].n.split(' (')[0] === l.n.split(' (')[0] && /Blue/.test(l.n));
          q.push({ c: x.c + 1 + (x.l < 0 || same ? 0 : 4), s: l.s[j], l: li, path: x.path.concat({ a: name, b: l.s[j], l: li, d: j - i }) });
        });
      }); });
    }
    return [];
  }
  function html(from, to){
    var p = route(from, to); if (!p.length) return '<p class="muted">Raasta nahi mila.</p>';
    var legs = [];
    p.forEach(function(e){
      var g = legs[legs.length - 1], name = L[e.l].n.split(' (')[0];
      if (g && g.name === name && (g.l === e.l || name.indexOf('Blue') > -1)){ g.st.push(e.b); g.l = e.l; g.d = e.d; } else legs.push({ name: name, l: e.l, d: e.d, st: [e.a, e.b] });
    });
    return '<p><b>' + p.length + ' station · ' + (legs.length - 1) + ' interchange</b></p>' + legs.map(function(g, i){
      var s = L[g.l].s, ring = s[0] === s[s.length - 1], dir = ring ? g.st[g.st.length - 1] : s[g.d > 0 ? s.length - 1 : 0];
      return (i ? '<p style="text-align:center;font-weight:800">🔁 ' + g.st[0] + ' par utro, ' + g.name + ' Line pakdo</p>' : '') +
        '<div style="border:2px solid var(--line);border-radius:14px;padding:10px;margin-top:6px"><b>' + g.name + ' Line</b> · platform: <b>' + dir + '</b> ki taraf wala<div class="muted" style="margin-top:4px">' + g.st.join(' → ') + '</div></div>';
    }).join('');
  }
  window.metroLines = function(){
    var names = Object.keys(all).sort(), c = {}; try { c = JSON.parse(localStorage.getItem('ks_metro_plan') || '{}') || {}; } catch(e){}
    var sel = function(id, v){ return '<select class="input" id="' + id + '"><option value="">— Station chuno —</option>' + names.map(function(n){ return '<option' + (n === v ? ' selected' : '') + '>' + n + '</option>'; }).join('') + '</select>'; };
    var box = openModal('<h3>🗺️ Sabhi lines · Route</h3><p class="muted">Kahan se</p>' + sel('mlA', c.a) + '<p class="muted" style="margin-top:8px">Kahan tak</p>' + sel('mlB', c.b) + '<div id="mlOut" style="margin-top:10px"></div><button type="button" class="btn ghost" id="mlX" style="margin-top:10px">Band karo</button>');
    var m = box.querySelector('.modal'); m.style.maxHeight = '90vh'; m.style.overflowY = 'auto';
    function draw(){
      var a = m.querySelector('#mlA').value, b = m.querySelector('#mlB').value;
      try { localStorage.setItem('ks_metro_plan', JSON.stringify({ a: a, b: b })); } catch(e){}
      m.querySelector('#mlOut').innerHTML = a && b && a !== b ? html(a, b) : '';
    }
    m.addEventListener('change', draw); m.querySelector('#mlX').onclick = function(){ box.remove(); }; draw();
  };
  var COL = { Red: '#dc2626', Yellow: '#eab308', Blue: '#2563eb', Green: '#16a34a', Violet: '#7c3aed', Pink: '#ec4899', Magenta: '#a21caf', Grey: '#6b7280', Airport: '#f97316' };
  /* raaste ke har hisse ka line naam, colour aur platform ki disha */
  window.metroEdge = function(e){
    var name = L[e.l].n.split(' (')[0].split(' ')[1], s = L[e.l].s;
    return { name: name, color: COL[name] || '#dc2626', dir: s[0] === s[s.length - 1] ? '' : s[e.d > 0 ? s.length - 1 : 0] };
  };
  window.metroColorsOf = function(n){
    var out = []; L.forEach(function(l){ var c = window.metroEdge({ l: L.indexOf(l), d: 1 }).color; if (l.s.indexOf(n) > -1 && out.indexOf(c) < 0) out.push(c); }); return out;
  };
  window.metroRoute = route;
  window.metroHtml = html;
  window.metroNames = function(){ return Object.keys(all).sort(); };
  window.metroChanges = function(p){     // { raaste me station ka number : nayi line }
    var out = {}, name = function(e){ return L[e.l].n.split(' (')[0]; };
    p.forEach(function(e, i){ if (i && name(e) !== name(p[i-1])) out[i] = name(e); });
    return out;
  };
})();
