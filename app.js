'use strict';
const $=id=>document.getElementById(id);
const defaults={mode:'training',meter:4,normalBpm:68,from:50,to:68,bars:8,increment:2,accent:true,volume:100,countIn:false,sound:'plop',subdivision:1};
let cfg={...defaults};
try{const current=localStorage.getItem('uebungsmetronom-v3');const saved=JSON.parse(current||localStorage.getItem('uebungsmetronom-v1'));if(saved)for(const k in defaults)if(typeof saved[k]===typeof defaults[k])cfg[k]=saved[k];if(!current&&cfg.volume===65)cfg.volume=100}catch{}
const int=(v,min,max)=>Math.min(max,Math.max(min,Math.round(Number(v)||min)));
cfg.mode=cfg.mode==='normal'?'normal':'training';cfg.meter=cfg.meter===3?3:4;
for(const k of ['normalBpm','from','to'])cfg[k]=int(cfg[k],20,300);
cfg.subdivision=int(cfg.subdivision,1,4);cfg.sound=cfg.sound==='stick'?'stick':'plop';
cfg.bars=int(cfg.bars,1,999);cfg.increment=int(cfg.increment,1,280);cfg.volume=int(cfg.volume,0,100);
let ctx,master,running=false,starting=false,interval,session=0,timers=new Set(),tempo=cfg.from,beatIndex=0,subIndex=0,barIndex=0,nextTime=0,stickBuffers=new Map();
function save(){try{localStorage.setItem('uebungsmetronom-v3',JSON.stringify(cfg))}catch{}}
function selection(el,on){el.classList.toggle('selected',on);el.setAttribute('aria-pressed',String(on))}
function validate(){return cfg.mode==='normal'||cfg.to>=cfg.from}
function stages(){return Math.max(0,Math.ceil((cfg.to-cfg.from)/cfg.increment))}
function tempoAt(bar){return cfg.mode==='normal'?cfg.normalBpm:Math.min(cfg.from+Math.floor(Math.max(0,bar)/cfg.bars)*cfg.increment,cfg.to)}
function error(message=''){$('error').textContent=message;$('error').hidden=!message}
function drawBeats(){const box=$('beats');box.replaceChildren();for(let i=0;i<cfg.meter;i++){const d=document.createElement('span');d.className='beat'+(i===0?' first':'');d.textContent=String(i+1);box.append(d)}const dots=$('subdivisionDots');dots.replaceChildren();dots.hidden=cfg.subdivision===1;for(let i=0;i<cfg.subdivision;i++)dots.append(document.createElement('span'))}
function display(bpm,beat=-1,bar=0,sub=-1){
 $('bpm').textContent=bpm;
 Array.from($('beats').children).forEach((el,i)=>el.classList.toggle('active',i===beat));
 Array.from($('subdivisionDots').children).forEach((el,i)=>el.classList.toggle('active',i===sub));
 if(running)$('statusText').textContent=bar<0?'Einzählen':'Läuft';
 if(cfg.mode==='training'){
  if(bar<0){$('stage').textContent='Einzählen';$('barsDone').textContent='0 / '+cfg.bars+' Takte';$('fill').style.width='0%';$('progressBar').setAttribute('aria-valuenow','0');$('nextTempo').textContent='Übung beginnt nach diesem Takt';return}
  const target=bpm>=cfg.to,level=Math.min(stages(),Math.floor(bar/cfg.bars));
  const done=target?cfg.bars:bar%cfg.bars;
  $('stage').textContent=target?'Zieltempo erreicht':'Tempo '+(level+1)+' von '+(stages()+1);
  $('barsDone').textContent=target?'':done+' / '+cfg.bars+' Takte';
  $('fill').style.width=((target?1:done/cfg.bars)*100)+'%';
  $('progressBar').setAttribute('aria-valuemax',cfg.bars);$('progressBar').setAttribute('aria-valuenow',done);
  $('nextTempo').textContent=target?'Metronom bleibt bei '+cfg.to+' BPM':'Nächstes Tempo: '+Math.min(cfg.to,bpm+cfg.increment)+' BPM';
 }
}
function refresh(){
 selection($('normalTab'),cfg.mode==='normal');selection($('trainingTab'),cfg.mode==='training');selection($('m3'),cfg.meter===3);selection($('m4'),cfg.meter===4);
 const train=cfg.mode==='training';
 $('normalSettings').hidden=train;$('trainingSettings').hidden=!train;$('progress').hidden=!train;$('minus').hidden=train;$('plus').hidden=train;
 for(const k of ['normalBpm','from','to','bars','increment','volume'])$(k).value=cfg[k];
 $('tempoSlider').value=cfg.normalBpm;$('subdivision').value=cfg.subdivision;$('sound').value=cfg.sound;$('countIn').checked=cfg.countIn;$('accent').checked=cfg.accent;$('volumeOutput').textContent=cfg.volume+'%';
 $('trainingInfo').textContent=validate()?cfg.from+' → '+cfg.to+' BPM · '+(stages()*cfg.bars)+' Takte bis zum Zieltempo':'Das Zieltempo darf nicht unter dem Starttempo liegen.';
 $('start').disabled=!validate();
 drawBeats();display(train?cfg.from:cfg.normalBpm);save();
}
function makeLoudClick(sound,frequency,duration){
 const length=Math.ceil(ctx.sampleRate*duration),buffer=ctx.createBuffer(1,length,ctx.sampleRate),data=buffer.getChannelData(0);
 let previous=0;
 for(let i=0;i<length;i++){
  const t=i/ctx.sampleRate;
  const phase=2*Math.PI*frequency*t;
  const attack=Math.min(1,t/.0012);
  const position=t/duration;
  const envelope=position<.40?1:Math.pow(Math.max(0,(1-position)/.60),.62);
  let sample;
  if(sound==='stick'){
   const noise=Math.random()*2-1,high=noise-previous;previous=noise;
   const wood=(Math.sin(phase)+.42*Math.sin(phase*1.63)+.20*Math.sin(phase*2.23))*Math.exp(-t*24);
   const snap=.27*high*Math.exp(-t*160);
   sample=Math.tanh(5.4*(wood+snap));
  }else{
   sample=Math.tanh(4.5*Math.sin(phase))/Math.tanh(4.5);
  }
  data[i]=.98*sample*attack*envelope;
 }
 return buffer;
}
function click(t,accent,sub){
 const g=ctx.createGain(),peak=sub?.81:accent?1:.96;
 const duration=Math.min(.09,.90*60/tempo/cfg.subdivision);
 const frequency=cfg.sound==='stick'?(accent?2180:sub?1610:1850):(accent?1750:sub?1120:1450);
 const key=cfg.sound+':'+frequency+':'+duration.toFixed(3);
 if(!stickBuffers.has(key)){
  if(stickBuffers.size>=96)stickBuffers.clear();
  stickBuffers.set(key,makeLoudClick(cfg.sound,frequency,duration));
 }
 const n=ctx.createBufferSource();n.buffer=stickBuffers.get(key);g.gain.value=peak;n.connect(g);g.connect(master);n.start(t);
}
function notifyAt(t,bpm,beat,bar,sub,id){
 const timer=setTimeout(()=>{timers.delete(timer);if(running&&session===id){display(bpm,beat,bar,sub)}},Math.max(0,(t-ctx.currentTime)*1000));timers.add(timer)
}
function schedule(){
 if(!running)return;
 if(nextTime<ctx.currentTime-.15)nextTime=ctx.currentTime+.02;
 while(nextTime<ctx.currentTime+.12){
  tempo=tempoAt(barIndex);click(nextTime,beatIndex===0&&subIndex===0&&cfg.accent,subIndex!==0);notifyAt(nextTime,tempo,beatIndex,barIndex,subIndex,session);
  nextTime+=60/tempo/cfg.subdivision;
  subIndex++;if(subIndex===cfg.subdivision){subIndex=0;beatIndex++;if(beatIndex===cfg.meter){beatIndex=0;barIndex++}}
 }
}
function lock(on){for(const id of ['normalTab','trainingTab','m3','m4','normalBpm','tempoSlider','from','to','bars','increment','minus','plus','countIn','subdivision'])$(id).disabled=on}
function setStatus(on){$('status').classList.toggle('running',on);$('statusText').textContent=on?'Läuft':'Bereit';$('playIcon').textContent=on?'■':'▶';$('startText').textContent=on?'Stopp':'Start';lock(on)}
// Request media playback (rather than ambient sound) and keep the screen
// awake only while actively practising. Both APIs are browser-dependent.
let wakeLock=null,wakePending=false,mediaPlayback=false;
function mobileStatus(message){$('mobileStatus').textContent=message;}
function setMediaPlayback(on){
 mediaPlayback=false;
 if(!('audioSession' in navigator))return;
 try{navigator.audioSession.type=on?'playback':'auto';mediaPlayback=on&&navigator.audioSession.type==='playback'}catch{}
}
function showWakeStatus(message){
 const audioStatus=mediaPlayback?'Medienwiedergabe aktiv':'Stummmodus abhängig vom Browser';
 mobileStatus(audioStatus+' · '+message);
}
async function keepScreenAwake(){
 if(!running||document.visibilityState!=='visible'||wakePending||wakeLock&&!wakeLock.released)return;
 if(!navigator.wakeLock){showWakeStatus('Wachhalten nicht unterstützt');return}
 const id=session;wakePending=true;showWakeStatus('Bildschirm wird wach gehalten …');
 try{
  const lock=await navigator.wakeLock.request('screen');
  if(!running||id!==session||document.visibilityState!=='visible'){await lock.release();return}
  wakeLock=lock;showWakeStatus('Bildschirm bleibt an');
  lock.addEventListener('release',()=>{
   if(wakeLock===lock){wakeLock=null;if(running)showWakeStatus('Bildschirmsperre nicht verhindert')}
  });
 }catch{if(running&&id===session)showWakeStatus('Wachhalten nicht verfügbar')}
 finally{wakePending=false;if(running&&id!==session&&document.visibilityState==='visible')keepScreenAwake()}
}
function releaseScreen(){
 const lock=wakeLock;wakeLock=null;
 if(lock&&!lock.released)lock.release().catch(()=>{});
 mobileStatus('Bildschirm wird bei Start wach gehalten');
}
document.addEventListener('visibilitychange',()=>{
 if(running&&document.visibilityState==='visible'){
  keepScreenAwake();
  if(ctx&&ctx.state!=='running')ctx.resume().catch(()=>{});
 }
});
async function start(){
 if(running||starting||!validate())return;starting=true;error();const id=++session;
 try{
  setMediaPlayback(true);
  ctx=ctx||new (window.AudioContext||window.webkitAudioContext)();await ctx.resume();
  if(id!==session)return;
  master=ctx.createGain();master.gain.value=cfg.volume/100;master.connect(ctx.destination);
  running=true;beatIndex=0;subIndex=0;barIndex=cfg.countIn?-1:0;nextTime=ctx.currentTime+.035;
  setStatus(true);schedule();interval=setInterval(schedule,25);keepScreenAwake();
 }catch(e){if(id===session){stop();error('Audio konnte nicht gestartet werden. Bitte erneut versuchen.')}}finally{starting=false}
}
function stop(){session++;running=false;releaseScreen();setMediaPlayback(false);if(ctx&&ctx.state==='running')ctx.suspend().catch(()=>{});clearInterval(interval);for(const t of timers)clearTimeout(t);timers.clear();if(master){try{master.disconnect()}catch{}master=null}setStatus(false);$('start').disabled=!validate();display(cfg.mode==='training'?cfg.from:cfg.normalBpm)}
function toggle(){if(running||starting)stop();else start()}
function configChanged(k,value){if(running||starting)return;cfg[k]=value;error();refresh()}
for(const [id,mode] of [['normalTab','normal'],['trainingTab','training']])$(id).onclick=()=>configChanged('mode',mode);
$('m3').onclick=()=>configChanged('meter',3);$('m4').onclick=()=>configChanged('meter',4);
for(const [k,min,max] of [['normalBpm',20,300],['from',20,300],['to',20,300],['bars',1,999],['increment',1,280]])$(k).addEventListener('change',e=>configChanged(k,int(e.target.value,min,max)));
$('tempoSlider').addEventListener('input',e=>configChanged('normalBpm',int(e.target.value,20,300)));
$('minus').onclick=()=>configChanged('normalBpm',int(cfg.normalBpm-1,20,300));$('plus').onclick=()=>configChanged('normalBpm',int(cfg.normalBpm+1,20,300));
$('countIn').onchange=e=>configChanged('countIn',e.target.checked);
$('subdivision').onchange=e=>configChanged('subdivision',Number(e.target.value));
$('sound').onchange=e=>{cfg.sound=e.target.value;save()};
$('accent').onchange=e=>{cfg.accent=e.target.checked;save()};
$('volume').oninput=e=>{cfg.volume=Number(e.target.value);$('volumeOutput').textContent=cfg.volume+'%';if(master)master.gain.setValueAtTime(cfg.volume/100,ctx.currentTime);save()};
$('start').onclick=toggle;$('reset').onclick=()=>{stop();error()};
document.addEventListener('keydown',e=>{if(e.code==='Space'&&!e.repeat&&!['INPUT','BUTTON','TEXTAREA','SELECT'].includes(document.activeElement.tagName)){e.preventDefault();toggle()}});
window.addEventListener('pagehide',stop);
refresh();

if(location.protocol==='file:'){$('offlineStatus').textContent='Lokale Datei · Version 5 · ohne Internet nutzbar'}
else if('serviceWorker' in navigator){
 navigator.serviceWorker.register('./sw.js').then(()=>navigator.serviceWorker.ready).then(()=>{$('offlineStatus').textContent='Offline bereit · Version 5'}).catch(()=>{$('offlineStatus').textContent='Offline-Speicherung nicht verfügbar'});
}else{$('offlineStatus').textContent='Offline-Speicherung wird von diesem Browser nicht unterstützt'}
