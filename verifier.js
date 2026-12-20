const $=(i)=>document.getElementById(i), flip=(h)=>(h[0]==='a'?'b':'a')+h.slice(1);
let pristine=null,cur=null,keys=null,tsaKey=null;
const T=[
 ['Flip one lock signature',false,(b)=>{b.lockSigs[b.roster[0].P]=flip(b.lockSigs[b.roster[0].P])}],
 ['Flip one ban request',false,(b)=>{b.bans[0].sig=flip(b.bans[0].sig)}],
 ['Flip one timestamp token',false,(b)=>{b.stamps[b.roster[0].P].sig=flip(b.stamps[b.roster[0].P].sig)}],
 ['Remove one timestamp token',false,(b)=>{delete b.stamps[b.roster[0].P]}],
 ['Token after the deadline',true,async(b)=>{const t=b.stamps[b.roster[0].P];t.genTime=b.dV+1;t.sig=await signWith(tsaKey,tsaMsg(t.imprint,t.genTime))}],
 ['Server adds a ban',false,(b)=>{const [x,y]=[b.roster[4].P,b.roster[5].P].sort();b.bans.push({minP:x,maxP:y,requesterP:x,sig:'00'.repeat(64)})}],
 ['Server rigs the randomness',false,(b)=>{b.drandRand=flip(b.drandRand)}],
 ['Flip a ring-hash signature',false,(b)=>{b.ringSigs[b.roster[1].P].ringHash=flip(b.ringSigs[b.roster[1].P].ringHash)}],
 ['Move the deadline',false,(b)=>{b.dV+=5}],
 ['Member signs two locks',true,async(b)=>{const P=b.roster[2].P,o=toHex(sha256(enc('other lock')));b.evidence.push({P,preCommit:o,sig:await signWith(keys[P],lockSigMessage(b.groupId,b.v,fromHex(o),b.roster.length))})}]
];
$('atk').append(...T.map(([l,nk,fn])=>{const b=document.createElement('button');b.className='atk';b.textContent=l;b.dataset.nk=nk?1:'';b.onclick=async()=>{if(!cur)return;const c=structuredClone(cur);await fn(c);cur=c;$('last').textContent='Tampered: '+l.toLowerCase();$('reset').disabled=false;render()};return b}));
async function render(){
 if(!cur)return; const r=await verifyBundle(cur);
 const V={green:['Verified','Every check passed.'],amber:[r.dead?'DEAD version: no draw counts':'Nothing forged, with caveats',r.dead?'A signature has no timestamp before the deadline. The group must start a new version.':'No tampering found. Amber items are limits of this offline build or the demo profile.'],red:['TAMPERING DETECTED','At least one check failed. This draw must not be trusted.']}[r.verdict];
 $('verdict').className='glass '+r.verdict;$('vt').textContent=V[0];$('vd').textContent=V[1];
 $('checks').replaceChildren(...r.checks.map((c)=>{const d=document.createElement('div');d.className='chk '+c.status;d.innerHTML='<div class="dot"></div><div><b></b><span></span></div>';d.querySelector('b').textContent=c.title;d.querySelector('span').textContent=c.detail;return d}));
 const R=$('ring');R.replaceChildren();
 if(r.ring){const s=[...cur.roster.map(m=>m.P)].sort();let p=s[0];const f=document.createDocumentFragment();for(let i=0;i<=s.length;i++){const u=document.createElement('u');u.textContent=p.slice(0,6);f.append(u);if(i<s.length){const a=document.createElement('i');a.textContent=' → ';f.append(a);p=r.ring.next[p]}}R.append(f)}else R.innerHTML='<small>No valid ring to show.</small>';
 $('meta').textContent=`${cur.roster.length} members · ${cur.bans.length} bans · ${cur.demo?'demo profile':'live profile'} · group ${cur.groupId.slice(0,8)}`;
 $('dl').disabled=false;document.querySelectorAll('#atk button').forEach(b=>b.disabled=!!b.dataset.nk&&!keys);
}
function setBundle(b,k,t){pristine=b;cur=structuredClone(b);keys=k;tsaKey=t;$('last').textContent='';$('reset').disabled=true;render()}
$('demo').onclick=async()=>{$('demo').textContent='Creating…';const s=await makeSample({n:6});setBundle(s.bundle,s.keys,s.tsaKey);$('demo').textContent='Create demo bundle'};
$('file').onchange=async(e)=>{const f=e.target.files[0];if(!f)return;try{setBundle(JSON.parse(await f.text()),null,null)}catch{$('vt').textContent='That file is not a bundle';$('verdict').className='glass red'}};
$('reset').onclick=()=>{cur=structuredClone(pristine);$('last').textContent='';$('reset').disabled=true;render()};
$('dl').onclick=()=>{const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([JSON.stringify(cur,null,1)],{type:'application/json'}));a.download='frostcycle-bundle.json';a.click()};
// snow
const cv=$('sn'),g=cv.getContext('2d');let W,H;const F=Array.from({length:70},()=>({x:Math.random(),y:Math.random(),r:Math.random()*1.8+.5,v:Math.random()*.0004+.0001}));
const rs=()=>{W=cv.width=innerWidth;H=cv.height=innerHeight};addEventListener('resize',rs);rs();
(function t(){g.clearRect(0,0,W,H);g.fillStyle='#dff0ffaa';for(const f of F){f.y+=f.v;if(f.y>1)f.y=0;g.beginPath();g.arc(f.x*W+Math.sin(f.y*9+f.x*20)*8,f.y*H,f.r,0,6.3);g.fill()}if(!matchMedia('(prefers-reduced-motion: reduce)').matches)requestAnimationFrame(t)})();
if(location.hash==='#session'&&localStorage.getItem('fc-bundle')){try{setBundle(JSON.parse(localStorage.getItem('fc-bundle')),null,null)}catch{$('demo').click()}}else $('demo').click();
