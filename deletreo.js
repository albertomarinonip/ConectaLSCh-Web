import {LETTERS,handFeature,classify,HoldToType,serialize,deserialize} from './fingerspell-core.js';

const VERSION='0.10.22-rc.20250304';
const SCAN_MS=4000,MAX_PER_SCAN=120,MAX_PER_LETTER=360,READY_AT=100;
const $=s=>document.querySelector(s);
const video=$('#video'),canvas=$('#canvas'),ctx=canvas.getContext('2d');

let landmarker=null,examples=[],mode='read',letterIndex=0,running=false,lastTime=-1;
let scan=null,text='';
const settings=loadSettings();
const hold=new HoldToType({holdMs:settings.hold});

// ---------- guardado (IndexedDB: cabe mucho más que localStorage) ----------
function db(){return new Promise((ok,fail)=>{const r=indexedDB.open('conectalsch-deletreo',1);r.onupgradeneeded=()=>r.result.createObjectStore('kv');r.onsuccess=()=>ok(r.result);r.onerror=()=>fail(r.error)})}
async function dbGet(key){const d=await db();return new Promise((ok,fail)=>{const r=d.transaction('kv').objectStore('kv').get(key);r.onsuccess=()=>ok(r.result);r.onerror=()=>fail(r.error)})}
async function dbSet(key,val){const d=await db();return new Promise((ok,fail)=>{const t=d.transaction('kv','readwrite');t.objectStore('kv').put(val,key);t.oncomplete=()=>ok();t.onerror=()=>fail(t.error)})}
async function saveExamples(){try{await dbSet('examples',serialize(examples))}catch(e){status('No se pudo guardar: '+e.message,true)}}
async function loadExamples(){try{const d=await dbGet('examples');if(d)examples=deserialize(d)}catch{examples=[]}}

function loadSettings(){
  let s={};try{s=JSON.parse(localStorage.getItem('conectalsch-deletreo-ajustes')||'{}')}catch{}
  return {tol:Number(s.tol)||1.1,hold:Number(s.hold)||800};
}
function saveSettings(){try{localStorage.setItem('conectalsch-deletreo-ajustes',JSON.stringify(settings))}catch{}}

// ---------- interfaz ----------
function status(msg,bad=false){const el=$('#status');el.textContent=msg;el.style.color=bad?'var(--red)':'var(--cobalt)'}
function counts(){const c=new Map();for(const e of examples)c.set(e.label,(c.get(e.label)||0)+1);return c}
function renderText(){$('#text').textContent=text}
function renderLetters(){
  const c=counts(),box=$('#letters');box.replaceChildren();
  LETTERS.forEach((l,i)=>{
    const b=document.createElement('button'),n=c.get(l)||0;
    b.innerHTML=`${l}<span>${n?n:'—'}</span>`;
    b.className=n>=READY_AT?'ready':'';b.setAttribute('aria-pressed',String(i===letterIndex));
    b.setAttribute('aria-label',`Letra ${l}, ${n} ejemplos`);
    b.onclick=()=>{letterIndex=i;renderTeach()};box.append(b);
  });
  const learned=[...c.keys()].length;
  $('#readHint').textContent=learned<2
    ?'Primero enseña al menos 2 letras en la pestaña Enseñar.'
    :`Sabe ${learned} letras. Mantén la letra quieta hasta que el círculo se llene. Para repetir la misma letra, baja la mano o cambia de forma.`;
}
function renderTeach(){
  const l=LETTERS[letterIndex],n=counts().get(l)||0;
  $('#curLetter').textContent=l;
  $('#curInfo').textContent=n
    ?`${n} ejemplos guardados. Escanea otra vez con otro ángulo o luz, o pasa a la siguiente.`
    :'Haz la letra y toca Escanear. Mientras escanea, gira un poco la mano.';
  renderLetters();
}
function setMode(m){
  mode=m;$('#tabRead').setAttribute('aria-selected',String(m==='read'));$('#tabTeach').setAttribute('aria-selected',String(m==='teach'));
  $('#readPanel').hidden=m!=='read';$('#teachPanel').hidden=m!=='teach';hold.reset();setRing(null,0);
  if(m==='teach')renderTeach();else renderLetters();
}
function setRing(label,progress){
  const ring=$('#ring');ring.hidden=!label;
  $('#ringLetter').textContent=label||'';
  $('#ringFill').setAttribute('stroke-dashoffset',String(276.5*(1-progress)));
}
function showOverlay(html){const o=$('#overlay');o.innerHTML=html;o.classList.toggle('show',!!html)}

// ---------- cámara y MediaPipe ----------
async function start(){
  $('#startBtn').disabled=true;$('#startBtn').textContent='Cargando…';
  try{
    const stream=await navigator.mediaDevices.getUserMedia({video:{facingMode:'user',width:{ideal:1280},height:{ideal:720},frameRate:{ideal:30,max:30}},audio:false});
    video.srcObject=stream;await video.play();
    const lib=await import(`https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${VERSION}/+esm`);
    const files=await lib.FilesetResolver.forVisionTasks(`https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${VERSION}/wasm`);
    const opts={baseOptions:{modelAssetPath:'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task',delegate:'GPU'},runningMode:'VIDEO',numHands:1,minHandDetectionConfidence:.5,minHandPresenceConfidence:.5,minTrackingConfidence:.5};
    try{landmarker=await lib.HandLandmarker.createFromOptions(files,opts)}
    catch{opts.baseOptions.delegate='CPU';landmarker=await lib.HandLandmarker.createFromOptions(files,opts)}
    $('#start').hidden=true;$('#stage').classList.remove('idle');running=true;requestAnimationFrame(loop);
  }catch(e){
    $('#startBtn').disabled=false;$('#startBtn').textContent='Reintentar';
    status(e.name==='NotAllowedError'?'Debes permitir la cámara en el navegador.':'No se pudo iniciar: '+e.message,true);
  }
}

function draw(lm){
  const w=video.videoWidth,h=video.videoHeight;if(canvas.width!==w){canvas.width=w;canvas.height=h}
  ctx.clearRect(0,0,w,h);if(!lm)return;
  const E=[[0,1],[1,2],[2,3],[3,4],[0,5],[5,6],[6,7],[7,8],[5,9],[9,10],[10,11],[11,12],[9,13],[13,14],[14,15],[15,16],[13,17],[17,18],[18,19],[19,20],[0,17]];
  ctx.strokeStyle='#ffffffee';ctx.lineWidth=Math.max(2,w/320);ctx.beginPath();
  for(const [a,b] of E){ctx.moveTo(lm[a].x*w,lm[a].y*h);ctx.lineTo(lm[b].x*w,lm[b].y*h)}ctx.stroke();
  ctx.fillStyle='#6f8cff';for(const p of lm){ctx.beginPath();ctx.arc(p.x*w,p.y*h,Math.max(3,w/200),0,7);ctx.fill()}
}

function loop(){
  if(!running)return;
  const now=performance.now();
  if(video.readyState>=2&&video.currentTime!==lastTime){
    lastTime=video.currentTime;
    const r=landmarker.detectForVideo(video,now);
    const lm=r.landmarks?.[0]||null;
    const side=r.handedness?.[0]?.[0]?.categoryName||r.handednesses?.[0]?.[0]?.categoryName;
    const vec=lm?handFeature(lm,{mirror:side==='Left',aspect:video.videoWidth/video.videoHeight||1}):null;
    draw(lm);
    $('#stage').classList.toggle('on',!!vec);
    $('#badge').textContent=vec?'🟢 Mano detectada':'🟠 Muestra tu mano';
    if(scan)stepScan(vec,now);
    else if(mode==='read')stepRead(vec,now);
  }
  requestAnimationFrame(loop);
}

function stepRead(vec,now){
  const learned=new Set(examples.map(e=>e.label)).size;
  if(learned<2){setRing(null,0);return}
  const res=classify(vec,examples,{maxDistance:settings.tol});
  const {progress,typed}=hold.push(res.label,now);
  setRing(res.label,progress);
  if(typed){text+=typed;renderText();if(navigator.vibrate)navigator.vibrate(30)}
}

// ---------- escaneo: cuenta regresiva y luego 4 s guardando cuadros ----------
function startScan(){
  if(!running||scan)return;
  const label=LETTERS[letterIndex];
  scan={label,phase:'count',t0:performance.now(),frames:[]};
  $('#scanBtn').disabled=true;
}
function stepScan(vec,now){
  const el=now-scan.t0;
  if(scan.phase==='count'){
    const left=3-Math.floor(el/1000);
    if(left>0){showOverlay(`${left}<small>Prepara la letra ${scan.label}</small>`);return}
    scan.phase='rec';scan.t0=now;return;
  }
  if(vec)scan.frames.push(vec);
  const pct=Math.min(100,Math.round(el/SCAN_MS*100));
  showOverlay(`${scan.label} · ${pct}%<small>Gira un poco la mano · ${scan.frames.length} cuadros</small>`);
  if(el>=SCAN_MS)finishScan();
}
async function finishScan(){
  const {label,frames}=scan;scan=null;showOverlay('');$('#scanBtn').disabled=false;
  if(frames.length<20){status(`Muy pocos cuadros con la mano visible (${frames.length}). Acércate a la luz y repite.`,true);return}
  const step=Math.max(1,frames.length/MAX_PER_SCAN),picked=[];
  for(let i=0;i<frames.length&&picked.length<MAX_PER_SCAN;i+=step)picked.push(frames[Math.floor(i)]);
  examples.push(...picked.map(vec=>({label,vec})));
  const mine=examples.filter(e=>e.label===label);
  if(mine.length>MAX_PER_LETTER){const drop=new Set(mine.slice(0,mine.length-MAX_PER_LETTER));examples=examples.filter(e=>!drop.has(e))}
  await saveExamples();
  status(`${label}: ${picked.length} cuadros guardados.`);
  renderTeach();
}

// ---------- botones ----------
$('#startBtn').onclick=start;
$('#tabRead').onclick=()=>setMode('read');
$('#tabTeach').onclick=()=>setMode('teach');
$('#scanBtn').onclick=startScan;
$('#prevBtn').onclick=()=>{letterIndex=(letterIndex+LETTERS.length-1)%LETTERS.length;renderTeach()};
$('#nextBtn').onclick=()=>{letterIndex=(letterIndex+1)%LETTERS.length;renderTeach()};
$('#delLetterBtn').onclick=async()=>{
  const l=LETTERS[letterIndex];if(!confirm(`¿Borrar todos los ejemplos de ${l}?`))return;
  examples=examples.filter(e=>e.label!==l);await saveExamples();status(`${l} borrada.`);renderTeach();
};
$('#spaceBtn').onclick=()=>{text+=' ';renderText()};
$('#backBtn').onclick=()=>{text=text.slice(0,-1);renderText()};
$('#clearBtn').onclick=()=>{text='';renderText()};
$('#speakBtn').onclick=()=>{
  if(!text.trim()||!('speechSynthesis' in window))return;
  const u=new SpeechSynthesisUtterance(text.toLowerCase());u.lang='es-CL';speechSynthesis.cancel();speechSynthesis.speak(u);
};
document.addEventListener('keydown',e=>{
  if(e.target.matches('input,textarea'))return;
  if(mode==='teach'&&(e.key==='Enter'||e.key===' ')){e.preventDefault();startScan()}
  else if(mode==='read'&&e.key===' '){e.preventDefault();text+=' ';renderText()}
  else if(mode==='read'&&e.key==='Backspace'){e.preventDefault();text=text.slice(0,-1);renderText()}
});

const tol=$('#tol'),holdInput=$('#hold');
tol.value=settings.tol;holdInput.value=settings.hold;
const showSettings=()=>{$('#tolVal').textContent=Number(settings.tol).toFixed(2);$('#holdVal').textContent=(settings.hold/1000).toFixed(1)+' s'};
tol.oninput=()=>{settings.tol=Number(tol.value);saveSettings();showSettings()};
holdInput.oninput=()=>{settings.hold=Number(holdInput.value);hold.holdMs=settings.hold;saveSettings();showSettings()};
showSettings();

$('#exportBtn').onclick=()=>{
  const blob=new Blob([JSON.stringify(serialize(examples))],{type:'application/json'});
  const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download=`conectalsch-deletreo-${new Date().toISOString().slice(0,10)}.json`;a.click();
  setTimeout(()=>URL.revokeObjectURL(a.href),1000);
};
$('#importBtn').onclick=()=>$('#importFile').click();
$('#importFile').onchange=async e=>{
  const f=e.target.files[0];if(!f)return;
  try{examples=deserialize(JSON.parse(await f.text()));await saveExamples();status(`Respaldo cargado: ${examples.length} cuadros.`);renderTeach()}
  catch(err){status(err.message,true)}
  e.target.value='';
};

await loadExamples();
setMode(new Set(examples.map(e=>e.label)).size<2?'teach':'read');
