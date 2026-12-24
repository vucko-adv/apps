'use strict';
/** carscan_page.js - the phone's page of carscan.js (a string: the build packs only .js files). %KEY% is the address's key. */
module.exports = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Zeiger: the car</title><style>
:root{color-scheme:dark}*{box-sizing:border-box}body{margin:0;padding:20px 16px 48px;background:#0b0e13;color:#eef1f5;font:17px/1.45 -apple-system,Roboto,sans-serif;max-width:640px;margin:auto}
h1{font-size:26px;margin:0 0 4px}h2{font-size:19px;margin:32px 0 8px}p{margin:0 0 12px;color:#a9b1bd}a{color:inherit;text-decoration:none}
.go{display:block;padding:16px;border-radius:14px;background:#ff6a1a;color:#140600;font-weight:700;text-align:center;font-size:19px;margin:18px 0 8px}.go.off{background:#2a303a;color:#a9b1bd;pointer-events:none}
.f{display:flex;gap:12px;align-items:center;padding:13px 0;border-bottom:1px solid #232933}.f b{display:block;font-weight:600}.f span{color:#a9b1bd;font-size:15px}.f i{margin-left:auto;font-style:normal;color:#ff9a5c;white-space:nowrap}
form{display:flex;gap:8px}input{flex:1;min-width:0;padding:13px;border-radius:12px;border:1px solid #39414e;background:#141922;color:#fff;font-size:17px}button{padding:0 18px;border:0;border-radius:12px;background:#2f3743;color:#fff;font-size:17px;font-weight:600}
dl{display:grid;grid-template-columns:repeat(auto-fill,minmax(140px,1fr));gap:8px;margin:0}dl div{background:#141922;border-radius:10px;padding:8px 12px}dt{color:#a9b1bd;font-size:14px}dd{margin:0;font-weight:600;font-variant-numeric:tabular-nums;min-height:1.45em;overflow-wrap:anywhere}#m{min-height:1.5em}
</style></head><body><h1>The car, for Zeiger</h1><p id="s" role="status">Connecting...</p>
<a class="go off" id="all" href="/%KEY%/all.zip">Download everything</a><p>One zip file. Keys, contacts and other private files are not in it.</p>
<h2>Files</h2><div id="f"></div>
<h2>Notes</h2><p>Parked, write what you are about to do, tap Add, then do it: "handbrake on".</p>
<form id="n"><input id="t" maxlength="300" aria-label="Note" autocomplete="off"><button>Add</button></form><p id="m" role="status"></p>
<h2>Now</h2><dl id="v"></dl><script>
var K='/%KEY%/',$=function(i){return document.getElementById(i)},had='';
function kb(n){return n>1048576?(n/1048576).toFixed(1)+' MB':Math.max(1,Math.round(n/1024))+' KB'}
function el(t,x){var e=document.createElement(t);if(x!==undefined)e.textContent=x;return e}
function show(s){
 $('s').textContent=s.ready?(s.catalog?'Ready.':'Ready, but the car does not let the app read its list of signals.'):'Reading the head unit: '+s.names+' names so far. This takes up to half a minute.';
 $('all').className='go'+(s.ready?'':' off');
 var sig=JSON.stringify(s.files);
 if(sig!==had){had=sig;$('f').textContent='';s.files.forEach(function(f){var a=el('a');a.className='f';a.href=K+f.name;var d=el('div');d.appendChild(el('b',f.name));d.appendChild(el('span',f.about));a.appendChild(d);a.appendChild(el('i',kb(f.size)));$('f').appendChild(a)})}
 var v=$('v');v.textContent='';Object.keys(s.values).forEach(function(k){var d=el('div');d.appendChild(el('dt',k));d.appendChild(el('dd',s.values[k]||'-'));v.appendChild(d)})}
function get(){fetch(K+'state').then(function(r){if(!r.ok)throw 0;return r.json()}).then(show,function(){$('s').textContent='The car does not answer. Is "Look over the car" still on, and the phone on the same Wi-Fi?';$('all').className='go off'}).then(function(){setTimeout(get,document.hidden?5000:1000)})}
$('n').onsubmit=function(e){e.preventDefault();var t=$('t').value.trim();if(!t)return;fetch(K+'note',{method:'POST',body:t}).then(function(r){if(!r.ok)throw 0;$('t').value='';$('m').textContent='Added: '+t},function(){throw 0}).catch(function(){$('m').textContent='Not added, try again.'})};
get();
</script></body></html>`;
