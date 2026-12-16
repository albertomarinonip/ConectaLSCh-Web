// Executes the real app modules with a minimal UI/camera fixture and a virtual clock.
// It checks wiring, storage and speech events, not browser rendering or real vision.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import {webcrypto} from 'node:crypto';
import {fileURLToPath} from 'node:url';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
let now=0,nextId=0;const frames=new Map(),timers=new Map(),elements=new Map(),downloads=[],spoken=[];
class Element {
  constructor(tag='div'){this.tagName=tag;this.children=[];this._text='';this.value='';this.hidden=false;this.disabled=false;this.checked=false;this.dataset={};this.style={};this.attrs={};this.scrollHeight=0;
    const classes=new Set();this.classList={add:x=>classes.add(x),remove:x=>classes.delete(x),contains:x=>classes.has(x),toggle:(x,on)=>{if(on??!classes.has(x)){classes.add(x);return true}classes.delete(x);return false}};
  }
  get textContent(){return this._text+this.children.map(c=>c.textContent).join('')}
  set textContent(t){this._text=String(t);this.children=[]}
  set innerHTML(t){this.textContent=t.replace(/<[^>]+>/g,'')}
  append(...xs){this.children.push(...xs);if(this.tagName==='select'&&!this.value)this.value=xs[0]?.value||''}
  appendChild(x){this.append(x);return x}
  replaceChildren(...xs){this._text='';this.children=[];this.append(...xs)}
  get options(){return this.children}
  setAttribute(k,v){this.attrs[k]=v}
  addEventListener(){}
  focus(){}
  getContext(){return {clearRect(){},beginPath(){},moveTo(){},lineTo(){},stroke(){},arc(){},fill(){}}}
  async play(){}
  click(){if(this.download)downloads.push({name:this.download,blob:urls.get(this.href)});else return this.onclick?.()}
}
const html=fs.readFileSync(path.join(root,'index.html'),'utf8');
for(const match of html.matchAll(/<([\w-]+)\b([^>]*\bid="([^"]+)"[^>]*)>/g)){
  const e=new Element(match[1]);e.value=match[2].match(/\bvalue="([^"]*)"/)?.[1]||'';e.hidden=/\bhidden\b/.test(match[2]);e.disabled=/\bdisabled\b/.test(match[2]);elements.set('#'+match[3],e);
}
elements.get('#captureMode').value='dynamic';
for(const selector of ['.videoWrap','.main-nav'])elements.set(selector,new Element());
for(const id of ['#camera','#trainingCamera'])Object.assign(elements.get(id),{videoWidth:640,videoHeight:480,readyState:4});
Object.defineProperty(elements.get('#camera'),'currentTime',{get:()=>now/1000});
const storage=new Map([['conectalsch-personal-v1','[]']]);
const store={getItem:k=>storage.get(k)??null,setItem:(k,v)=>storage.set(k,String(v)),removeItem:k=>storage.delete(k)};
const urls=new Map();
class Url extends URL{}
Url.createObjectURL=b=>{const u='blob:qa-'+(++nextId);urls.set(u,b);return u};Url.revokeObjectURL=()=>{};
const control={side:'Right',motionAt:null,mode:'present',auto:false,stageActive:false};
function landmarks(){
  const active=elements.get('#captureStage').dataset.kind==='recording';
  if(control.auto&&active&&!control.stageActive){control.motionAt=now+200;control.stageActive=true}
  if(!active)control.stageActive=false;
  const progress=control.motionAt===null?0:Math.max(0,Math.min(1,(now-control.motionAt)/900));
  const h=Array.from({length:21},(_,i)=>({x:.35+progress*.16+(i%4)*.012*(control.side==='Left'?-1:1),y:.42-Math.floor(i/4)*.012,z:i*.0008}));
  if(control.mode==='unknown')h.forEach((p,i)=>{p.x=.5+Math.sin(i)*.14;p.y=.5+Math.cos(i)*.14;p.z=.1*Math.sin(i)});
  return {landmarks:control.mode==='none'?[]:[h],handednesses:control.mode==='none'?[]:[[{categoryName:control.side,score:.99}]]};
}
const c={console,crypto:webcrypto,Blob,URL:Url,performance:{now:()=>now},localStorage:store,sessionStorage:store,
  document:{querySelector:s=>{if(!elements.has(s))throw Error('Missing UI element '+s);return elements.get(s)},createElement:t=>new Element(t),addEventListener(type,fn){if(type==='visibilitychange')c.visibilityHandlers.push(fn)},hidden:false},
  navigator:{mediaDevices:{getUserMedia:async()=>({getTracks:()=>[{stop(){}}]})}},
  speechSynthesis:{cancel(){},speak:u=>spoken.push(u.text)},SpeechSynthesisUtterance:class{constructor(t){this.text=t}},
  SpeechRecognition:class{constructor(){c.testRec=this}start(){this.onstart?.()}stop(){this.onend?.()}},
  MutationObserver:class{observe(){}},confirm:()=>true,scrollTo(){},
  setTimeout:(fn,ms)=>{const id=++nextId;timers.set(id,{fn,due:now+ms});return id},clearTimeout:id=>timers.delete(id),
  requestAnimationFrame:fn=>{const id=++nextId;frames.set(id,fn);return id},cancelAnimationFrame:id=>frames.delete(id)};
c.window=c;c.visibilityHandlers=[];c.fireVisibility=()=>{for(const fn of c.visibilityHandlers)fn()};const context=vm.createContext(c),modules=new Map();
const visionSource=`export function handModel(){return Promise.resolve({detectForVideo:()=>detect()})}
export async function visionContext(){return {files:{},lib:{FaceLandmarker:{createFromOptions:async()=>({close(){},detectForVideo:()=>({faceLandmarks:[]})})},PoseLandmarker:{createFromOptions:async()=>({close(){},detectForVideo:()=>({landmarks:[]})})}}}}`;
c.detect=landmarks;
async function load(file){
  if(modules.has(file))return modules.get(file);
  const source=path.basename(file)==='visual-provider.js'?visionSource:fs.readFileSync(file,'utf8');
  const m=new vm.SourceTextModule(source,{context,identifier:file});modules.set(file,m);
  return m;
}
const entry=await load(path.join(root,'app.js'));
await entry.link((specifier,parent)=>load(path.resolve(path.dirname(parent.identifier),specifier)));
await entry.evaluate();
async function tick(){
  now+=50;
  for(const [id,t] of [...timers])if(t.due<=now){timers.delete(id);t.fn()}
  const pending=[...frames.values()];frames.clear();for(const fn of pending)fn(now);
  await new Promise(resolve=>setImmediate(resolve));
}
async function until(fn,limit=400){for(let i=0;i<limit;i++){if(fn())return;await tick()}throw Error('Timed out: '+elements.get('#trainingStatus').textContent+' / '+elements.get('#confidence').textContent)}
await until(()=>elements.get('#recordSample').disabled===false);
elements.get('#tab-samples').click();
async function capture(label,mode,side='Right'){
  elements.get('#signName').value=label;elements.get('#captureMode').value=mode;
  control.side=side;control.motionAt=null;control.auto=mode==='dynamic';control.mode=mode==='background'?'none':'present';
  elements.get('#recordSample').click();
  await until(()=>!elements.get('#captureReview').hidden||elements.get('#captureStage').dataset.kind==='error');
  assert.equal(elements.get('#captureStage').dataset.kind,'done',elements.get('#trainingStatus').textContent);
  await elements.get('#saveCapture').click();
}
await capture('HOLA','dynamic');await capture('HOLA','dynamic');
await capture('HOLA','dynamic','Left');await capture('HOLA','dynamic','Left');
await capture('POSTURA','static');await capture('POSTURA','static');
await capture('REPOSO','background');
console.log('PASS real app capture pipeline: two dynamic samples per hand, two static samples and a no-hand negative');
const saved=JSON.parse(storage.get('conectalsch-personal-v1'));
assert.equal(saved.length,7);assert(saved.every(s=>s.sampleVersion===4&&s.observations[0].vector.length===216));
assert(saved.at(-1).observations.some(o=>o.slots.every(h=>h===null)));
elements.get('#exportDataset').click();const dataset=JSON.parse(await downloads.at(-1).blob.text());assert.equal(dataset.samples.length,7);
elements.get('#exportSamples').click();const backup=JSON.parse(await downloads.at(-1).blob.text());assert.equal(backup.version,3);
if(process.env.CONNECTA_QA_DATASET)fs.writeFileSync(process.env.CONNECTA_QA_DATASET,JSON.stringify(dataset));
console.log('PASS v4 sample storage and dataset/backup export through the actual UI handlers');
// v2.2.1: al ir a Señas con señas grabadas, la cámara y el reconocimiento parten solos (sin tocar botones).
control.auto=false;control.motionAt=null;control.mode='present';
elements.get('#tab-signs').click();
await until(()=>elements.get('#startRecognition').textContent.includes('Parar'));
assert.match(elements.get('#cameraStatus').textContent,/activa/);
// La voz necesita un primer toque en la página (iPhone/Chrome): se avisa sobre la cámara y el toque la activa.
assert.equal(elements.get('#voiceUnlock').hidden,false,'avisa que la voz necesita un toque');
elements.get('#voiceUnlock').click();assert.equal(elements.get('#voiceUnlock').hidden,true);assert.equal(spoken.at(-1),' ','el toque desbloquea la voz sin sonido');
console.log('PASS v2.2.1 automatic start: camera and recognition start on their own; voice unlock notice');
for(const side of ['Right','Left']){
  const before=spoken.length;control.side=side;control.motionAt=now+250;
  await until(()=>spoken.length>before);
  assert.match(spoken.at(-1),/^Hola/);
  // v2.1: puede decirse durante el movimiento; esperar a que la mano termine antes de la siguiente seña.
  for(let i=0;i<50;i++)await tick();
  assert.equal(spoken.length,before+1,'una sola vez por seña');
}
const before=spoken.length;control.mode='unknown';control.motionAt=now+250;for(let i=0;i<50;i++)await tick();assert.equal(spoken.length,before);
control.mode='none';for(let i=0;i<20;i++)await tick();assert.match(elements.get('#signResult').textContent,/Hola/);
elements.get('#tab-listen').click();elements.get('#toggleListening').click();const phrase=[{transcript:'Prueba de voz.'}];phrase.isFinal=true;c.testRec.onresult({resultIndex:0,results:[phrase]});assert.match(elements.get('#subtitleHistory').textContent,/Prueba de voz/);
// v2.2: dos señas seguidas forman una sola frase; la voz la dice una vez al terminar.
elements.get('#tab-signs').click();elements.get('#clearSigns').click();
await until(()=>elements.get('#startRecognition').textContent.includes('Parar'));   // vuelve a partir solo
{
  const before=spoken.length;control.mode='present';control.side='Right';
  for(let rep=0;rep<2;rep++){
    control.mode='none';for(let i=0;i<4;i++)await tick();              // bajar la mano
    control.mode='present';control.motionAt=now+250;                     // subirla y hacer la seña
    for(let i=0;i<34;i++)await tick();
  }
  assert.equal(spoken.length,before,'la voz espera el final de la frase');
  assert.match(elements.get('#signResult').textContent,/Hola …/,'la frase se va armando en pantalla');
  for(let i=0;i<60;i++)await tick();
  assert.deepEqual(spoken.slice(before),['Hola.'],'la misma seña dos veces seguidas cuenta una vez; la voz habla una sola vez');
  assert.match(elements.get('#signResult').textContent,/Hola\./);
  assert.doesNotMatch(elements.get('#signResult').textContent,/…/,'la frase quedó cerrada');
}
console.log('PASS v2.2 sentence: signs build one sentence on screen; voice speaks once when it ends');
// v2.2.1: lo que la persona elige se respeta al cambiar de pestaña.
{
  const rec=elements.get('#startRecognition'),cam=elements.get('#toggleCamera'),camStatus=()=>elements.get('#cameraStatus').textContent;
  rec.click();assert.match(rec.textContent,/Iniciar/,'Parar detiene el reconocimiento');
  elements.get('#tab-listen').click();elements.get('#tab-signs').click();
  await until(()=>/activa/.test(camStatus()));for(let i=0;i<10;i++)await tick();
  assert.match(rec.textContent,/Iniciar/,'después de Parar no vuelve a partir solo');
  rec.click();await until(()=>rec.textContent.includes('Parar'));
  cam.click();assert.match(camStatus(),/desactivada/,'Cámara OFF apaga la cámara');assert.match(rec.textContent,/Iniciar/);
  elements.get('#tab-listen').click();elements.get('#tab-signs').click();for(let i=0;i<10;i++)await tick();
  assert.match(camStatus(),/desactivada/,'después de Cámara OFF no se enciende sola');
  rec.click();assert.match(rec.textContent,/Encendiendo/,'un toque enciende la cámara…');
  await until(()=>rec.textContent.includes('Parar'));assert.match(camStatus(),/activa/,'…y empieza a reconocer');
  // Al salir de la app y volver, vuelve a partir solo.
  c.document.hidden=true;c.fireVisibility();assert.match(camStatus(),/desactivada/);
  c.document.hidden=false;c.fireVisibility();await until(()=>rec.textContent.includes('Parar'));
}
console.log('PASS v2.2.1 choices respected: Parar and Cámara OFF stay; one tap starts both; returning to the app restarts');
console.log('PASS main camera loop: each hand variant recognized; unknown silent; transcript retained; voice input intact');
// v2.0: grabar 3 repeticiones seguidas y guardarlas juntas.
elements.get('#tab-samples').click();
{
  const savedBefore=JSON.parse(storage.get('conectalsch-personal-v1')).length;
  elements.get('#signName').value='CHAO';elements.get('#captureMode').value='dynamic';elements.get('#captureCount').value='3';
  control.side='Right';control.mode='present';control.motionAt=null;control.auto=true;control.stageActive=false;
  elements.get('#recordSample').click();
  await until(()=>!elements.get('#captureReview').hidden||(elements.get('#captureStage').dataset.kind==='error'&&!elements.get('#recordSample').disabled),900);
  assert.equal(elements.get('#captureStage').dataset.kind,'done',elements.get('#trainingStatus').textContent+' / '+elements.get('#captureStage').dataset.reason);
  assert.match(elements.get('#saveCapture').textContent,/Guardar 3 ejemplos/);
  await elements.get('#saveCapture').click();
  const saved=JSON.parse(storage.get('conectalsch-personal-v1'));
  assert.equal(saved.length,savedBefore+3);assert.equal(saved.filter(s=>s.label==='CHAO').length,3);
  elements.get('#captureCount').value='';
}
console.log('PASS v2.0 series capture: three repetitions in one go, saved together');
