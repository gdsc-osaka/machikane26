const $=s=>document.querySelector(s),stage=$('#stage');
const catalog=await fetch('/catalog.json').then(r=>r.json());
const modules=new Map();
let host=null,current=null,mod=null,time=0,playing=false,last=0,raf=0,fixture='',loop=false,sequence=false,generation=0,original=false,manual=null,sequenceIndex=0,segments=[],segmentDuration=0;
const plan=[{id:'E01',module:'/opening/scene.js',fixture:'E01',durationMs:8000},{id:'E07',module:'/opening/scene.js',fixture:'E07',durationMs:12000},{id:'E11',module:'/opening/scene.js',fixture:'E11',durationMs:6000},{id:'E14',module:'/opening/scene.js',fixture:'E14',durationMs:4000},{id:'E15',module:'/opening/scene.js',fixture:'E15',durationMs:10000},
 {id:'E07',fixture:'E07-approach-A'},
 {id:'E22',fixture:'peel-A'},{id:'E23',fixture:'step1-slip'},
 {id:'E22',fixture:'peel-B'},{id:'E23',fixture:'step2-slip'},
 {id:'E07',module:'/finale/scene.js',fixture:'constellation-hold',durationMs:5000},
 {id:'E26',module:'/finale/scene.js',fixture:'identification',durationMs:6650,title:'E26–28 / 星図照合から発信源同定'},
 {id:'E37',module:'/finale/scene.js',fixture:'hologram-stopwave',durationMs:15300}];
for(const e of catalog){const b=document.createElement('button');b.dataset.id=e.id;b.innerHTML=`<b>${e.id}</b><span>${e.title}</span>`;b.onclick=()=>select(e.id);$('#list').append(b)}
async function load(url){if(!modules.has(url))modules.set(url,import(url));return modules.get(url)}
function pause(){playing=false;cancelAnimationFrame(raf);$('#play').textContent='再生'}
function totalDuration(){return sequence?segments.at(-1)?.endMs||0:segmentDuration}
function elapsed(){return sequence?(segments[sequenceIndex]?.startMs||0)+time:time}
function durationLabel(ms){return (ms/1000).toFixed(1)+'s'}
function draw(){if(!mod||!host)return;mod.render(host,{timeMs:time,fixture,seed:37,reducedMotion:false,pose:manual,onAction:()=>{}});
 $('#seek').value=elapsed();$('#clock').textContent=durationLabel(elapsed())+' / '+durationLabel(totalDuration());
 $('#state').textContent=JSON.stringify({effect:current.id,timeMs:time,sequenceTimeMs:sequence?elapsed():null,source:original?'original':current.status,...host.dataset},null,2);
 if(!manual){const s=mod.getState?.(host);if(s?.pose){for(const key of ['yaw','elevation','distance'])if(Number.isFinite(s.pose[key]))$('#'+key).value=s.pose[key];if(Number.isFinite(s.pose.placementYaw))$('#placement').value=s.pose.placementYaw}}
 for(const key of ['yaw','elevation','distance','placement'])$('#'+key+'-value').textContent=$('#'+key).value+(key==='distance'?'m':'°');
}
async function waitForFrame(surface){const frame=surface.querySelector('iframe');if(!frame||frame.dataset.previewReady==='true')return;
 await new Promise((resolve,reject)=>{let timer;const listener=e=>{if(e.origin===location.origin&&e.source===frame.contentWindow&&e.data?.type==='CENTAURUS_PREVIEW_READY'){frame.dataset.previewReady='true';clearTimeout(timer);window.removeEventListener('message',listener);resolve()}};window.addEventListener('message',listener);timer=setTimeout(()=>{window.removeEventListener('message',listener);reject(Error('星図ビューの準備が完了しませんでした'))},8000)});
}
async function select(id,{autoplay=false,keepSequence=false,entry=null,at=0}={}){
 const token=++generation;pause();if(!keepSequence)sequence=false;
 const nextEntry=catalog.find(x=>x.id===id);if(!nextEntry)throw Error('Unknown effect');
 $('#loading').hidden=keepSequence&&!!host;
 try{
  const next=await load(entry?.module||nextEntry.module);if(token!==generation)return;
  const nextFixture=entry?.fixture||next.fixtures?.[0]||'timeline';
  const reuse=keepSequence&&host&&mod===next&&next.preserveHostBetweenFixtures;
  const nextHost=reuse?host:document.createElement('div');if(!reuse)nextHost.style.cssText='position:absolute;inset:0;width:100%;height:100%;opacity:0;pointer-events:none';if(!reuse)stage.append(nextHost);
  next.render(nextHost,{timeMs:at,fixture:nextFixture,seed:37,pose:null});
  await waitForFrame(nextHost);
  if(token!==generation){if(!reuse){next.dispose?.(nextHost);nextHost.remove()}return}
  if(host&&!reuse){mod?.dispose?.(host);host.remove()}
  host=nextHost;mod=next;current=nextEntry;fixture=nextFixture;time=at;manual=null;original=false;
  segmentDuration=entry?.durationMs||mod.durationMs;host.style.opacity='1';host.style.pointerEvents='auto';
  $('#title').textContent=entry?.title||current.id+' / '+current.title;
  $('#badge').textContent=sequence?'通し確認 · '+(sequenceIndex+1)+' / '+segments.length:current.status;
  $('#note').textContent=sequence?'採用原版の演出と改修した観測操作を同じ画面で確認します。':current.note;
  document.querySelectorAll('nav button').forEach(b=>b.classList.toggle('active',b.dataset.id===id));history.replaceState(null,'','#'+id);
  $('#fixture').replaceChildren(...[...new Set([fixture,...(mod.fixtures||[])])].map(f=>{const o=document.createElement('option');o.value=f;o.textContent=f;return o}));
  $('#fixture').disabled=Boolean(sequence&&mod.preserveHostBetweenFixtures);
  $('#seek').max=totalDuration();$('#angle-controls').hidden=!['E06','E07','E22','E23'].includes(id);
  $('#compare').hidden=sequence||!['E06','E07','E22','E23'].includes(id);$('#compare').textContent='改修前を見る';
  draw();$('#loading').hidden=true;if(autoplay)play();
 }catch(e){$('#loading').hidden=false;$('#loading').textContent='読み込みに失敗: '+e.message;console.error(e);throw e}
}
async function startSequence({autoplay=true}={}){
 pause();$('#loading').textContent='通し確認を準備中';$('#loading').hidden=false;
 let offset=0;segments=[];
 for(const entry of plan){const c=catalog.find(x=>x.id===entry.id),m=await load(entry.module||c.module),d=entry.durationMs||m.durationMs;segments.push({...entry,startMs:offset,endMs:offset+d});offset+=d}
 sequence=true;sequenceIndex=0;await select(segments[0].id,{entry:segments[0],keepSequence:true,autoplay});
}
function play(){if(!mod)return;playing=true;last=0;$('#play').textContent='一時停止';cancelAnimationFrame(raf);raf=requestAnimationFrame(tick)}
async function tick(now){if(!playing)return;const dt=last?now-last:0;last=now;time=Math.min(segmentDuration,time+dt);draw();if(time>=segmentDuration){
 if(sequence){sequenceIndex++;if(sequenceIndex<segments.length){const e=segments[sequenceIndex];await select(e.id,{entry:e,autoplay:true,keepSequence:true});return}sequenceIndex=segments.length-1;pause();return}
 if(loop)time=0;else{pause();return}
 }raf=requestAnimationFrame(tick)}
async function seek(ms){pause();manual=null;
 if(sequence){const t=Math.max(0,Math.min(totalDuration(),ms));let index=segments.findIndex(e=>t<e.endMs);if(index<0)index=segments.length-1;const e=segments[index];sequenceIndex=index;
  if(current.id!==e.id||fixture!==(e.fixture||mod.fixtures?.[0])||e.module){await select(e.id,{entry:e,keepSequence:true,at:t-e.startMs})}else{time=t-e.startMs;draw()}
 }else{time=Math.min(segmentDuration,Math.max(0,ms));draw()}
 return getState();
}
function getState(){return{effect:current?.id,timeMs:time,elapsedMs:elapsed(),durationMs:totalDuration(),segmentDurationMs:segmentDuration,playing,sequence,fixture,original,data:{...host?.dataset}}}
$('#play').onclick=()=>{if(playing)pause();else if(sequence&&elapsed()>=totalDuration())startSequence();else{if(time>=segmentDuration)time=0;play()}};
$('#restart').onclick=()=>seek(0);$('#seek').oninput=e=>seek(+e.target.value);
$('#fixture').onchange=e=>{pause();sequence=false;fixture=e.target.value;time=0;segmentDuration=mod.durationMs;manual=null;$('#seek').max=segmentDuration;draw()};
$('#loop').onclick=()=>{loop=!loop;$('#loop').textContent='ループ '+(loop?'ON':'OFF')};$('#sequence').onclick=()=>startSequence();
$('#ratio').onclick=()=>{const wide=$('.stage-frame').classList.toggle('wide');$('#ratio').textContent=wide?'16:9 / 横長':'4:3 / iPad';draw()};$('#fullscreen').onclick=()=>$('.stage-frame').requestFullscreen();
for(const key of ['yaw','distance','placement'])$('#'+key).oninput=()=>{pause();manual={yaw:+$('#yaw').value,elevation:45,distance:+$('#distance').value,placementYaw:+$('#placement').value};draw()};
document.querySelectorAll('[data-target]').forEach(b=>b.onclick=()=>{const p={A:[60,45],B:[120,45],C:[0,45]}[b.dataset.target];$('#yaw').value=p[0];$('#yaw').dispatchEvent(new Event('input'))});$('#auto').onclick=()=>{manual=null;draw()};
$('#compare').onclick=async()=>{pause();const next=await load(original?current.module:current.original);mod.dispose?.(host);host.replaceChildren();original=!original;mod=next;time=0;manual=null;segmentDuration=mod.durationMs;fixture=mod.fixtures?.[0]||'timeline';$('#fixture').replaceChildren(...(mod.fixtures||[fixture]).map(f=>{const o=document.createElement('option');o.value=f;o.textContent=f;return o}));$('#seek').max=segmentDuration;$('#compare').textContent=original?'改修版へ戻す':'改修前を見る';draw()};
let drag=null;stage.addEventListener('pointerdown',e=>{if(!['E06','E07','E22','E23'].includes(current.id)||original)return;pause();drag={x:e.clientX,yaw:+$('#yaw').value};stage.setPointerCapture(e.pointerId)});stage.addEventListener('pointermove',e=>{if(!drag)return;$('#yaw').value=drag.yaw+(e.clientX-drag.x)*.15;$('#yaw').dispatchEvent(new Event('input'))});stage.addEventListener('pointerup',()=>drag=null);stage.addEventListener('pointercancel',()=>drag=null);window.addEventListener('resize',()=>draw());
if(new URLSearchParams(location.search).has('capture'))document.body.classList.add('capture');
window.Adopted={catalog,plan,select,seek,play,pause,startSequence,getState,draw,setPose:p=>{manual={...p,elevation:45};draw()},setFixture:f=>{fixture=f;draw()},getSegments:()=>segments};
await select(location.hash.slice(1)||'E01');
