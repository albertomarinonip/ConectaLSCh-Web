import {feature} from './recognition-math.js';
import {renderPlan} from './sign-plan.js';
import {ObservationClock} from './recognition-clock.js';
import {isDynamicTemplate} from './temporal-sequence.js';
import {MotionEventSegmenter} from './motion-event.js';
import {visionContext,handModel} from './visual-provider.js';
import {VisualTracking,drawVisualTracking} from './visual-tracking.js';
import { SignGate, LIMITS } from "./recognition-state.js";
import { validSamples, loadSamples, saveSamples, removePersonalLabel } from "./sample-store.js";
import {observation,drawHands} from './hand-overlay.js';
import {visualDescriptor} from './multimodal.js';
import {getSignSettings,putSignSettings} from './content-store.js';
import {HandIdentityTracker} from './hand-tracker.js';
import {multimodalFrame,recordedMultimodalSample,trainingDataset,sequenceQuality} from './multimodal-frame.js';
import {matchPersonalWindow} from './temporal-multimodal.js';
import {collectCapture,checkCapture} from './capture-session.js';
import {HandRecovery} from './hand-recovery.js';
import {CameraCoach} from './camera-coach.js';
import {describeSequence,describeTemplate,compareDescriptors,matchSign} from './sign-matcher.js';
import {testMySigns,adviceFor} from './self-test.js';
import {EarlyRecognizer} from './early-recognition.js';
import {ExpressionReader,withTone,TONES} from './face-expression.js';
import {SentenceBuilder} from './sentence.js';
const $=s=>document.querySelector(s), camera=$("#camera"), resultEl=$("#signResult"), confEl=$("#confidence"), status=$("#modelStatus");
let stream=null,facing="user",videoHands=null,templates=[],recognizing=false,liveBuffer=[],liveLandmarksBuffer=[],lastVideoTime=-1;
function hasSignTemplates(){return templates.some(t=>t.metadata?.captureMode!=='background')}
const motionEvent=new MotionEventSegmenter();
// Mantiene la mano si el detector la pierde un instante (borrosa) y suaviza el temblor.
const handRecovery=new HandRecovery({maxGapMs:300});
const coach=new CameraCoach();
// v2.1: decide la seña durante el movimiento y lee el tono de la cara.
const earlyRecognizer=new EarlyRecognizer();
const expressionReader=new ExpressionReader();
const handTracker=new HandIdentityTracker();
let liveObservations=[];
let signVoiceEnabled=true;
const signTranscript=[];
// v2.2: redacción. Las señas seguidas forman una frase; la voz la dice al terminar (o cada seña, si lo eliges).
const sentence=new SentenceBuilder();
let voiceMode='sentence';try{if(localStorage.getItem('conectalsch-voz')==='sign')voiceMode='sign'}catch{}
const observationClock=new ObservationClock();
let lastCompletedAt=0,bufferTimes=[],diagnosticEnabled=false,lastDiagnostic={};
const signGate=new SignGate();
let loopId=0,rafId=null,lastSampleAt=0,startingRecognition=false;
let trainingLoadError='';
let latestDetection=null,overlayEnabled=false,cameraBusy=false,cameraRequest=0,signSettings={},settingsReady=false,activeTab='signs';

async function vision(){videoHands=await handModel()}
const visualTracking=new VisualTracking(visionContext);
const cameraBtn=$("#toggleCamera"), cameraStatus=$("#cameraStatus"), flipBtn=$("#flipCamera");

const signVoiceBtn=$("#toggleSignVoice"), signVoiceStatus=$("#signVoiceStatus");
function setSignVoiceUI(){signVoiceBtn.setAttribute("aria-pressed",String(signVoiceEnabled));signVoiceBtn.textContent=signVoiceEnabled?"🔊 Voz ON":"🔇 Voz OFF";signVoiceStatus.textContent=signVoiceEnabled?"🟢 Voz de señas activa":"⚫ Voz de señas desactivada"}
function speakSign(label,speech=null){
 if(!signVoiceEnabled||!label||!('speechSynthesis' in window))return;
 speechSynthesis.cancel(); const u=new SpeechSynthesisUtterance(speech||label.charAt(0)+label.slice(1).toLowerCase()); u.lang="es-CL"; speechSynthesis.speak(u);
}
signVoiceBtn.onclick=()=>{signVoiceEnabled=!signVoiceEnabled;if(!signVoiceEnabled)window.speechSynthesis?.cancel();setSignVoiceUI();updateVoiceHint()};setSignVoiceUI();
// v2.2.1: el iPhone (y Chrome) no dejan hablar a una página hasta que la persona la toca una vez.
// Como ahora todo parte solo, se avisa en la cámara y el primer toque desbloquea la voz.
let speechUnlocked=false;
function updateVoiceHint(){const el=$('#voiceUnlock');el.hidden=speechUnlocked||!signVoiceEnabled||!recognizing||!('speechSynthesis' in window)}
function unlockSpeech(){
 if(speechUnlocked)return;speechUnlocked=true;
 try{const u=new SpeechSynthesisUtterance(' ');u.volume=0;u.lang='es-CL';window.speechSynthesis?.speak(u)}catch{}
 updateVoiceHint();
}
for(const type of ['pointerdown','touchend','keydown'])document.addEventListener(type,unlockSpeech,{capture:true,passive:true});
$('#voiceUnlock').onclick=unlockSpeech;
// v2.2.1: la pantalla no se apaga mientras la cámara está encendida (señas sin tocar el teléfono).
let wakeLock=null;
async function keepScreenOn(on){
 try{
  if(on&&!wakeLock&&navigator.wakeLock&&!document.hidden){const w=await navigator.wakeLock.request('screen');if(!stream){w.release();return}wakeLock=w;w.addEventListener?.('release',()=>{if(wakeLock===w)wakeLock=null})}
  if(!on&&wakeLock){const w=wakeLock;wakeLock=null;await w.release()}
 }catch{wakeLock=null}
}

function updateHands(result){
 const valid=(result.landmarks||[]).filter(h=>h.length===21&&h.every(p=>[p.x,p.y,p.z].every(Number.isFinite)));
 const channels=observation({...result,landmarks:valid},performance.now());
 Object.assign(channels,visualTracking.snapshot(performance.now()));
 $('.videoWrap').classList.toggle('hands-on',valid.length>0);
 $('#handsStatus').textContent=valid.length?(result.recovered?'🟡 Siguiendo la mano…':`🟢 Manos detectadas · ${valid.length}`):'⚫ No se detectan manos';
 const advice=stream?coach.advice(camera,valid,performance.now()):null,coachEl=$('#cameraCoach');
 if(coachEl){coachEl.hidden=!advice;if(advice){coachEl.textContent=advice.text;coachEl.dataset.kind=advice.kind}}
 drawHands($('#handCanvas'),camera,channels,overlayEnabled);
 if(overlayEnabled)drawVisualTracking($('#handCanvas'),channels);
 $('#visualStatus').textContent=visualTracking.status;
}
$('#toggleOverlay').onclick=()=>{overlayEnabled=!overlayEnabled;$('#toggleOverlay').setAttribute('aria-checked',String(overlayEnabled));$('#toggleOverlay').textContent=overlayEnabled?'ON':'OFF';updateHands(latestDetection?.result||{landmarks:[]})};
function stopCamera(){
 cameraRequest++;visualTracking.clear();cancelCapture();visualTracking.clear();pauseRecognition();loopId++;if(rafId!==null)cancelAnimationFrame(rafId);rafId=null;latestDetection=null;lastVideoTime=-1;lastSampleAt=0;lastCompletedAt=0;bufferTimes=[];liveLandmarksBuffer=[];liveObservations=[];observationClock.reset();signGate.reset();handTracker.reset();handRecovery.reset();coach.reset();
 if(stream){stream.getTracks().forEach(t=>t.stop());stream=null}camera.srcObject=null;
 cameraBtn.textContent='📷 Cámara ON';cameraStatus.textContent='⚫ Cámara desactivada';flipBtn.disabled=true;$('#cameraEmpty').hidden=false;$('.videoWrap').classList.add('idle');updateHands({landmarks:[]});
 keepScreenOn(false);updateVoiceHint();
}
async function startCamera(){
 if(cameraBusy)return false;cameraBusy=true;cameraBtn.disabled=true;const request=++cameraRequest;let opened=null;
 try{
 pauseRecognition();loopId++;if(rafId!==null)cancelAnimationFrame(rafId);latestDetection=null;lastVideoTime=-1;lastSampleAt=0;lastCompletedAt=0;bufferTimes=[];liveLandmarksBuffer=[];liveObservations=[];observationClock.reset();signGate.reset();handTracker.reset();handRecovery.reset();coach.reset();
 if(stream)stream.getTracks().forEach(t=>t.stop());stream=null;
 opened=await navigator.mediaDevices.getUserMedia({video:{facingMode:facing,width:{ideal:1280},height:{ideal:720},frameRate:{ideal:30,max:30}},audio:false});
 if(request!==cameraRequest){opened.getTracks().forEach(t=>t.stop());return false}
 stream=opened;camera.srcObject=stream;await camera.play();if(request!==cameraRequest||!stream)return false;cameraBtn.disabled=false;$('#cameraEmpty').hidden=true;$('.videoWrap').classList.remove('idle');fitCamera();$('.videoWrap').classList.toggle('rear',facing==='environment');
 cameraBtn.textContent='⏹ Cámara OFF';cameraStatus.textContent='🟢 Cámara activa';flipBtn.disabled=false;$('#handsStatus').textContent='Preparando detección…';keepScreenOn(true);
 await vision();if(request!==cameraRequest||!stream)return false;
 const id=++loopId;rafId=requestAnimationFrame(()=>loop(id));return true;
 }catch(e){opened?.getTracks().forEach(t=>t.stop());stopCamera();
 // Permiso negado: no se vuelve a pedir solo (se pide otra vez al tocar Iniciar reconocimiento o Cámara ON).
 const denied=e?.name==='NotAllowedError'||e?.name==='SecurityError';if(denied)cameraBlocked=true;
 confEl.textContent=denied?'La cámara no tiene permiso. Permítelo en el navegador y toca 🤟 Iniciar reconocimiento.':'No se pudo iniciar la cámara o el detector. Revisa permisos y conexión.';return false}
 finally{cameraBusy=false;cameraBtn.disabled=false}
}
// v2.2.1: Cámara OFF la deja apagada (hasta tocar Cámara ON o Iniciar). Cámara ON también inicia el reconocimiento.
cameraBtn.onclick=()=>{
 if(stream){autoCamera=false;stopCamera();return}
 autoCamera=true;cameraBlocked=false;
 startCamera().then(ok=>{if(ok&&autoRecognize&&activeTab==='signs')startRecognizing()});
};
flipBtn.onclick=async()=>{if(!stream||cameraBusy)return;cancelCapture();facing=facing==='user'?'environment':'user';await startCamera()};
let previousVideoAspect=null;
function fitCamera(){if(camera.videoWidth&&camera.videoHeight){const aspect=camera.videoWidth/camera.videoHeight;if(previousVideoAspect&&Math.abs(aspect-previousVideoAspect)>.001){visualTracking.clear();handTracker.reset();handRecovery.reset();coach.reset();liveBuffer=[];bufferTimes=[];liveLandmarksBuffer=[];liveObservations=[];signGate.interrupt();cancelCapture()}previousVideoAspect=aspect;$('.videoWrap').style.aspectRatio=camera.videoWidth+'/'+camera.videoHeight}}
camera.addEventListener('resize',fitCamera);
function renderSignTranscript(){
 // La frase que se está armando va sin punto final («Hola, ¿cómo estás? …»).
 const open=sentence.open?sentence.current().text.replace(/\.$/,''):'';
 if(!signTranscript.length&&!open){resultEl.textContent='Esperando seña…';return}
 resultEl.replaceChildren();for(const text of signTranscript){const line=document.createElement('div');line.className='signTranscriptLine';line.textContent=text;resultEl.appendChild(line)}
 if(open){const line=document.createElement('div');line.className='signTranscriptLine open';line.textContent=open+' …';resultEl.appendChild(line)}
 resultEl.scrollTop=resultEl.scrollHeight;
}
function handleRecognizedSign(label,tone){
 if(!label)return;sentence.add(label,tone,performance.now());renderSignTranscript();
 if(voiceMode==='sign')speakSign(label,withTone(label,tone).speech);
}
function closeSentence(){
 if(!sentence.open)return;
 const s=sentence.close();signTranscript.push(s.text);renderSignTranscript();
 if(voiceMode==='sentence')speakSign(s.speech,s.speech);
}
const voiceModeEl=$('#voiceMode');voiceModeEl.value=voiceMode;
voiceModeEl.onchange=()=>{voiceMode=voiceModeEl.value==='sign'?'sign':'sentence';try{localStorage.setItem('conectalsch-voz',voiceMode)}catch{}};
$('#clearSigns').onclick=()=>{signTranscript.length=0;sentence.reset();renderSignTranscript();confEl.textContent='Transcripción de señas limpia.'};
let rejectionNotice=null;
function showRecognition(out,match={},hands=null){
 resultEl.classList.toggle('empty',!hasSignTemplates());
 if(!trainingReady){resultEl.textContent=trainingLoadError?'No se pudieron cargar Mis señas':'Cargando Mis señas…';confEl.textContent=trainingLoadError;return}
 if(!hasSignTemplates()){resultEl.textContent=personalSamples.length?'Tus señas están desactivadas':'Aún no tienes señas entrenadas.';confEl.textContent=personalSamples.length?'Actívalas desde Mis señas.':'Agrega una desde Mis señas.';return}
 if(out.speak)handleRecognizedSign(out.label,out.tone);else if(!signTranscript.length&&!sentence.open)renderSignTranscript();
 // Detection uncertainty belongs in the small status only; never overwrite a
 // confirmed transcription with 'No estoy seguro' or 'No se detectan manos'.
 if(out.speak||!recognizing||match.reason==='Detectando movimiento…')rejectionNotice=null;
 if(out.kind==='uncertain')rejectionNotice={reason:match.reason||'No estoy seguro; repite la seña.',until:performance.now()+2000};
 const notice=rejectionNotice&&performance.now()<rejectionNotice.until?rejectionNotice.reason:null;
 confEl.textContent=out.kind==='confirmed'?(match.early?'Seña reconocida durante el movimiento.':'Seña reconocida.'):notice|| (hands===false?'Esperando la siguiente seña.':match.reason||'Reconociendo…');
}
function renderDiagnostic(){
 if(!diagnosticEnabled)return;const x=lastDiagnostic,m=x.match||{};
 const rows=[['Candidato',m.best?.label||'—'],['Distancia total',Number.isFinite(m.best?.d)?m.best.d.toFixed(4):'—'],['Forma',Number.isFinite(m.best?.shapeD)?m.best.shapeD.toFixed(4):'—'],['Posición',Number.isFinite(m.best?.posD)?m.best.posD.toFixed(4):'—'],['Movimiento',Number.isFinite(m.best?.motionD)?m.best.motionD.toFixed(4):'—'],['Trayectoria',Number.isFinite(m.best?.pathD)?m.best.pathD.toFixed(4):'—'],['Cinemática mano',Number.isFinite(m.best?.kineticD)?m.best.kineticD.toFixed(4):'—'],['Límite personal trayectoria',Number.isFinite(m.best?.envelope?.path)?m.best.envelope.path.toFixed(4):'—'],['Recorrido en vivo',Number.isFinite(m.best?.liveMotion)?m.best.liveMotion.toFixed(3):'—'],['Recorrido mínimo',Number.isFinite(m.best?.requiredMotion)?m.best.requiredMotion.toFixed(3):'—'],['Segundo',m.second?m.second.label+' · '+m.second.d.toFixed(4):'—'],['Diferencia',Number.isFinite(m.margin)?m.margin.toFixed(4):m.best?'Solo una seña comparable':'—'],['Resultado experimental',x.kind==='confirmed'?'secuencia aceptada':m.kind==='candidate'?'coincidencia pendiente de estabilidad':'insuficiente'],['Frames válidos',String(liveBuffer.length)+' / mínimo 8'],['Manos detectadas',String(latestDetection?.result.landmarks?.length||0)],['Duración de secuencia',bufferTimes.length>1?((bufferTimes.at(-1)-bufferTimes[0])/1000).toFixed(2)+' s':'0 s'],['Estado',x.reason||'Reconocimiento detenido'],['Movimiento en vivo',motionEvent.state+' · actividad '+motionEvent.lastActivity.toFixed(3)],['Estabilidad',signGate.count+' / '+LIMITS.stableFrames+' observaciones; mínimo '+LIMITS.stableMs+' ms activos'],['Inferencia manos',x.inferenceMs?x.inferenceMs.toFixed(0)+' ms':'—'],['Video',camera.videoWidth?camera.videoWidth+' × '+camera.videoHeight:'—'],['Muestras',personalSamples.length+' personales · '+templates.length+' activas'],['Formato',templates.filter(t=>t.aspectRatio).length+' muestras con proporción conocida; las anteriores usan modo compatible'],['Origen','Solo Mis señas'],['Canales de reconocimiento','Muestras nuevas: identidad de manos, movimiento de articulaciones, posición relativa a rostro/cuerpo y expresiones disponibles']];
 const list=$('#diagnosticValues');list.replaceChildren();for(const [key,value] of rows){const dt=document.createElement('dt'),dd=document.createElement('dd');dt.textContent=key;dd.textContent=value;list.append(dt,dd)}
}
$('#toggleDiagnostics').onclick=()=>{diagnosticEnabled=!diagnosticEnabled;$('#toggleDiagnostics').setAttribute('aria-checked',String(diagnosticEnabled));$('#toggleDiagnostics').textContent=diagnosticEnabled?'ON':'OFF';$('#diagnosticValues').hidden=!diagnosticEnabled;renderDiagnostic()};

function pauseRecognition(){recognizing=false;earlyRecognizer.reset();closeSentence();liveBuffer=[];bufferTimes=[];liveLandmarksBuffer=[];liveObservations=[];motionEvent.reset();lastDiagnostic={reason:'Reconocimiento detenido'};renderDiagnostic();signGate.interrupt();window.speechSynthesis?.cancel();$('#startRecognition').textContent='🤟 Iniciar reconocimiento';showRecognition({kind:'waiting'});updateVoiceHint()}
// v2.2.1: automático. Al abrir Señas (o volver a la app) la cámara y el reconocimiento parten solos
// si tienes señas grabadas. Un solo toque en «Iniciar reconocimiento» enciende la cámara si hace falta.
let autoCamera=true,autoRecognize=true,cameraBlocked=false;
function startRecognizing(){
 if(recognizing||capturing||!stream||!videoHands||!hasSignTemplates())return false;
 if(!visualTracking.enabled)visualTracking.enable().then(()=>{syncVisualButton();updateHands(latestDetection?.result||{landmarks:[]})});
 recognizing=true;earlyRecognizer.reset();liveBuffer=[];bufferTimes=[];liveLandmarksBuffer=[];liveObservations=[];motionEvent.reset();signGate.interrupt();$('#startRecognition').textContent='⏹ Parar reconocimiento';showRecognition({kind:'waiting'});updateVoiceHint();
 return true;
}
async function ensureRecognition(){
 if(startingRecognition||recognizing||capturing||!hasSignTemplates())return;
 startingRecognition=true;
 try{
  if(!stream){
   const opening=startCamera();
   $('#startRecognition').textContent='⏳ Encendiendo la cámara…';confEl.textContent='Encendiendo la cámara…';
   if(!await opening)return;
  }
  if(autoRecognize&&activeTab==='signs')startRecognizing();
 }finally{startingRecognition=false;if(!recognizing)$('#startRecognition').textContent='🤟 Iniciar reconocimiento'}
}
function autoStart(){
 if(activeTab!=='signs'||document.hidden||capturing||!trainingReady||!hasSignTemplates())return;
 if(!stream){if(autoCamera&&!cameraBlocked&&!cameraBusy)ensureRecognition();return}
 if(autoRecognize&&!recognizing&&!cameraBusy)startRecognizing();
}
$('#startRecognition').onclick=()=>{
 if(capturing||startingRecognition)return;
 if(recognizing){autoRecognize=false;pauseRecognition();return}
 autoRecognize=true;autoCamera=true;cameraBlocked=false;
 if(!hasSignTemplates()){showRecognition({kind:'waiting'});return}
 if(stream&&!cameraBusy){startRecognizing();return}
 ensureRecognition();
};
function loop(id){
 if(!stream||id!==loopId)return;
 try{
 const now=performance.now();
 if(lastCompletedAt&&now-lastCompletedAt>LIMITS.maxGapMs){visualTracking.clear();handTracker.reset();handRecovery.reset();coach.reset();liveBuffer=[];bufferTimes=[];liveLandmarksBuffer=[];liveObservations=[];motionEvent.reset();latestDetection=null;signGate.interrupt();updateHands({landmarks:[]});lastDiagnostic={reason:'Interrupción de fotogramas; esperando una secuencia nueva'};renderDiagnostic();if(recognizing)showRecognition({kind:'waiting'})}
 if(now-lastSampleAt>=50&&camera.readyState>=2&&camera.currentTime!==lastVideoTime){
 lastSampleAt=now;lastVideoTime=camera.currentTime;
 const result=handRecovery.process(videoHands.detectForVideo(camera,now),now),completed=performance.now();
 const clock=observationClock.observe(now,completed);lastCompletedAt=completed;
 if(clock.interrupted){liveBuffer=[];bufferTimes=[];liveLandmarksBuffer=[];liveObservations=[];signGate.interrupt()}
 visualTracking.process(camera,now,{enabled:visualTracking.enabled&&(overlayEnabled||recognizing||capturing),handMs:completed-now});
 const tracked=handTracker.update(result,now),snapshot=visualTracking.snapshot(now);
 const observed=multimodalFrame(tracked,snapshot,now,camera.videoWidth/camera.videoHeight),currentFeature=feature(result);
 if(result.recovered)observed.recovered=true;
 if(observed.expression)expressionReader.push(observed.expression,now);
 const faceEl=$('#faceExpression'),faceState=observed.expression?expressionReader.read(observed.expression):null;
 if(faceEl){faceEl.hidden=!faceState;if(faceState){faceEl.textContent=`${TONES[faceState].emoji} ${TONES[faceState].label}`;faceEl.dataset.kind=faceState}}
 latestDetection={result,time:now,multimodal:observed,feature:currentFeature};updateHands(result);
 if(recognizing){const f=currentFeature;let match={kind:'waiting',reason:'Esperando el inicio de una seña'};
 const aspect=camera.videoWidth/camera.videoHeight;
 const liveVisual=visualDescriptor(visualTracking.snapshot(performance.now()));
 const startBefore=motionEvent.startedAt,wasMoving=motionEvent.state==='MOVING';
 const event=motionEvent.push({feature:f,hands:result.landmarks,time:now,aspectRatio:aspect,visual:liveVisual,multimodal:observed});
 const dynamicTemplates=templates.filter(t=>isDynamicTemplate(t,aspect)||t.metadata?.captureMode==='background');
 let toneFrames=liveObservations.slice(-15);
 if(!f){liveBuffer=[];bufferTimes=[];liveLandmarksBuffer=[];liveObservations=[];match.reason='No se detectan manos'}else{
   liveBuffer.push(f);bufferTimes.push(now);liveObservations.push(observed);liveLandmarksBuffer.push(result.landmarks.map(h=>h.map(p=>({x:p.x,y:p.y,z:p.z}))));if(liveBuffer.length>60){liveBuffer.shift();bufferTimes.shift();liveLandmarksBuffer.shift();liveObservations.shift()}
   // Static signs may still use a stable hold. Dynamic signs are classified only
   // when their complete movement event ends, preventing held-pose false positives.
   const staticTemplates=templates.filter(t=>!isDynamicTemplate(t,aspect));
   if(staticTemplates.length)match=matchPersonalWindow(liveBuffer,bufferTimes,staticTemplates,aspect,liveLandmarksBuffer,{observations:liveObservations});
   if(event.state==='MOVING'){
     match={kind:'waiting',reason:'Detectando movimiento…'};
     // v2.1: no esperar a que pares o bajes las manos.
     // v2.2: también encadena señas sin pausa (compare con label: solo esa seña; spot: buscar al final).
     const early=dynamicTemplates.some(t=>t.metadata?.captureMode==='dynamic')?earlyRecognizer.step(motionEvent,now,(obs,{label=null,spot=false}={})=>matchPersonalWindow([],[],label?dynamicTemplates.filter(t=>t.label===label):dynamicTemplates,aspect,[],{eventComplete:true,observations:obs,spot})):null;
     if(early){match=early;toneFrames=early.frames}
   }
 }
 if(event.completed){
   const ef=event.completed.frames.map(x=>x.feature),et=event.completed.frames.map(x=>x.time),el=event.completed.frames.map(x=>x.hands);
   const ev=event.completed.frames.map(x=>x.visual||null);
   toneFrames=event.completed.frames.map(x=>x.multimodal);
   // v2.2: si ya se dijo alguna seña durante el movimiento, se compara solo lo que quedó después.
   const all=event.completed.frames,rest=earlyRecognizer.remainder(all);
   if(rest&&rest!==all)toneFrames=rest.map(x=>x.multimodal);
   if(!rest){match={kind:'waiting',reason:'Ya dicha durante el movimiento'};if(f)signGate.hold(earlyRecognizer.lastLabel,f)}
   else if(rest!==all){
     match=dynamicTemplates.length?matchPersonalWindow([],[],dynamicTemplates,aspect,[],{eventComplete:true,observations:rest.map(x=>x.multimodal),spot:true}):match;
     if(match.kind==='candidate'&&match.label===earlyRecognizer.current){match={kind:'waiting',reason:'Ya dicha durante el movimiento'};if(f)signGate.hold(earlyRecognizer.lastLabel,f)}
     else if(match.kind==='candidate')match.eventId=event.completed.id+':resto';
   }
   else match=dynamicTemplates.length?matchPersonalWindow(ef,et,dynamicTemplates,aspect,el,{eventComplete:true,visualFrames:ev,observations:all.map(x=>x.multimodal)}):match;
   liveBuffer=[];bufferTimes=[];liveLandmarksBuffer=[];liveObservations=[];
 }
 if(event.completed&&!match.early&&!match.eventId)match.eventId=event.completed.id;
 if(event.aborted){const said=wasMoving&&earlyRecognizer.alreadySaid(startBefore);if(wasMoving)earlyRecognizer.ended(startBefore,/final estable/.test(event.aborted)?'timeout':'other',now);match=said?{kind:'waiting',reason:'Ya dicha durante el movimiento'}:{kind:'uncertain',reason:event.aborted}}
 const out=signGate.step({now:clock.time,hands:!!f,pose:f,match});
 if(out.speak)out.tone=expressionReader.toneOf(toneFrames.filter(Boolean));
 lastDiagnostic={match,kind:out.kind,inferenceMs:completed-now,reason:!f?'No se detectan manos':out.speak?'Seña confirmada':out.kind==='confirmed'?'Confirmada; voz ya emitida':signGate.latched?'Voz bloqueada hasta retirar o cambiar la mano':match.kind==='candidate'?'Pendiente de estabilidad':match.reason};
 if(out.clearBuffer){liveBuffer=[];bufferTimes=[];liveLandmarksBuffer=[];liveObservations=[];lastDiagnostic.reason='Cambio de manos; reuniendo una nueva secuencia'}showRecognition(out,match,!!f);
 if(sentence.shouldClose(performance.now(),motionEvent.state==='MOVING'))closeSentence();
 }else lastDiagnostic={reason:'Reconocimiento detenido',inferenceMs:completed-now};
 renderDiagnostic();lastCompletedAt=performance.now();observationClock.finish(lastCompletedAt);
 }
 }catch(e){console.error('ConectaLSCh: fallo de seguimiento',e);stopCamera();confEl.textContent='El seguimiento se detuvo. Vuelve a activar la cámara.';return}
 rafId=requestAnimationFrame(()=>loop(id));
}

const SR=window.SpeechRecognition||window.webkitSpeechRecognition;let rec=null,listening=false,wantListening=false,listenRestart=null;const listenBtn=$("#toggleListening"),listenStatus=$("#listeningStatus");
function setListeningUI(on){listening=on;listenBtn.textContent=on?"⏹️ Desactivar escucha":"🎙️ Activar escucha";listenStatus.textContent=on?"🟢 Escucha activa":"⚫ Escucha desactivada"}
const subtitlePanel=$("#subtitles"), subtitleHistory=$("#subtitleHistory"), subtitleInterim=$("#subtitleInterim");
let hasSubtitleHistory=false;
const subtitleSegments=[];
let restoringTranscript=false;
function persistTranscript(){if(restoringTranscript)return;try{localStorage.setItem('conectalsch-current-transcript-v1',JSON.stringify(subtitleSegments))}catch{$('#noteStatus').textContent='No se pudo conservar el borrador. Guarda una nota antes de cerrar.'}}
function appendSubtitle(text,at=new Date().toISOString()){text=text.trim();if(!text)return;subtitleSegments.push({text,at});persistTranscript();if(!hasSubtitleHistory){subtitleHistory.innerHTML="";hasSubtitleHistory=true}const line=document.createElement("span");line.className="subtitleLine";line.textContent=text;subtitleHistory.appendChild(line);subtitlePanel.scrollTop=subtitlePanel.scrollHeight}
function showSubtitleMessage(text){if(!hasSubtitleHistory)subtitleHistory.innerHTML=`<span class="subtitlePlaceholder">${text}</span>`}
if(SR){rec=new SR();rec.lang='es-CL';rec.continuous=true;rec.interimResults=true;
 rec.onstart=()=>{if(!wantListening){try{rec.stop()}catch{}return}setListeningUI(true)};
 rec.onresult=e=>{if(!wantListening)return;let interim='';for(let i=e.resultIndex;i<e.results.length;i++){const text=e.results[i][0].transcript;if(e.results[i].isFinal)appendSubtitle(text);else interim+=text}subtitleInterim.textContent=interim;subtitlePanel.scrollTop=subtitlePanel.scrollHeight};
 rec.onend=()=>{subtitleInterim.textContent='';clearTimeout(listenRestart);if(wantListening){listenRestart=setTimeout(()=>{if(wantListening)try{rec.start()}catch{stopListening()}},400)}else setListeningUI(false)};
 rec.onerror=e=>{if(['not-allowed','service-not-allowed','audio-capture','network','language-not-supported'].includes(e.error)){stopListening();listenStatus.textContent=e.error==='network'?'Error de conexión de voz':'Micrófono o servicio de voz no disponible';showSubtitleMessage('No se pudo iniciar la escucha. Revisa permisos y conexión.')}};
}
listenBtn.onclick=()=>{if(!rec){showSubtitleMessage('Reconocimiento de voz no disponible');return}if(wantListening){stopListening()}else{wantListening=true;listenBtn.textContent='⏹ Detener escucha';try{rec.start()}catch{stopListening()}}};

$("#clearSubtitles").onclick=()=>{hasSubtitleHistory=false;subtitleSegments.length=0;persistTranscript();$("#noteStatus").textContent="Subtítulos limpiados. Tus notas se conservan.";subtitleHistory.innerHTML='<span class="subtitlePlaceholder">Esperando voz…</span>';subtitleInterim.textContent="";subtitlePanel.scrollTop=0};
$("#speakReply").onclick=()=>{speechSynthesis.cancel();let u=new SpeechSynthesisUtterance($("#replyText").value);u.lang="es-CL";speechSynthesis.speak(u)};



// Personal samples use a separate key so original and legacy templates are preserved.
let personalSamples=[],captureId=0,capturing=false,trainingReady=false,savingSamples=false;
const trainingStatus=$('#trainingStatus'),recordBtn=$('#recordSample');
function refreshDictionary(){
 templates=personalSamples.filter(t=>signSettings[t.label]?.enabled!==false).map(t=>({...t,label:signSettings[t.label]?.alias||t.label}));
 const counts=new Map();for(const t of personalSamples)counts.set(t.label,(counts.get(t.label)||0)+1);
 const list=$('#signDictionary');list.replaceChildren();
 for(const [label,count] of [...counts].sort((a,b)=>a[0].localeCompare(b[0],'es'))){const li=document.createElement('li'),button=document.createElement('button'),small=document.createElement('span');button.textContent=signSettings[label]?.alias||label;small.textContent=count+(count===1?' ejemplo':' ejemplos')+(signSettings[label]?.enabled===false?' · personales OFF':'');button.append(small);button.onclick=()=>{$('#signName').value=label;$('#trainingDetails').open=true;$('#signName').focus()};li.append(button);list.append(li)}
 renderPlan($('#planSummary'),$('#signPlan'),personalSamples,label=>{$('#signName').value=label;$('#trainingDetails').open=true;$('#signName').focus()});
 refreshManager();
 renderDiagnostic();
 $('#startRecognition').disabled=!hasSignTemplates();
 status.textContent=`Mis señas: ${counts.size} señas · ${templates.length} ejemplos activos. Sin dataset precargado.`;
 if(!recognizing)showRecognition({kind:'waiting'});
}
async function initTraining(){
 try{const restored=await loadSamples();personalSamples=restored.samples;
 trainingStatus.textContent=restored.warning||(personalSamples.length?'Tus muestras están guardadas. Listo para agregar ejemplos.':'Aún no tienes ejemplos. Graba tu primera seña.');
 trainingReady=true;refreshDictionary();recordBtn.disabled=false;
 }catch(e){trainingLoadError=e.message;trainingStatus.textContent=e.message;recordBtn.disabled=true;showRecognition({kind:'waiting'})}
}
async function savePersonal(next){
 if(savingSamples)throw Error('Espera a que termine el guardado anterior.');
 savingSamples=true;
 try{const result=await saveSamples(next);personalSamples=next;refreshDictionary();return result}
 finally{savingSamples=false}
}
function downloadJson(data,name){
 const url=URL.createObjectURL(new Blob([JSON.stringify(data)],{type:'application/json'}));
 const a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
}
function cancelCapture(){
 if(!capturing)return;captureId++;capturing=false;recordBtn.disabled=!trainingReady;
 $('#startRecognition').disabled=!hasSignTemplates();
 trainingStatus.textContent='Grabación cancelada. No se guardó el ejemplo.';
}
let pendingSample=null,pendingSamples=[];
const wait=ms=>new Promise(r=>setTimeout(r,ms));
async function prepareTrainingCamera(){
 if(!stream&&!await startCamera())return false;
 const preview=$('#trainingCamera');preview.srcObject=stream;try{await preview.play()}catch{}
 $('#trainingCapture').hidden=false;return true;
}
function setCaptureStage(text,kind=''){const el=$('#captureStage');el.textContent=text;el.dataset.kind=kind}
function trainingMonitor({hands=0,activity=0,face=false,pose=false,frames=0,continuity=0,qualityScore=0,state='READY',quality='' }={}){
 const mh=$('#monitorHands'),mm=$('#monitorMotion'),mf=$('#monitorFace'),mfr=$('#monitorFrames'),mq=$('#monitorQuality');
 if(mh)mh.textContent=hands?`🖐️ Manos: ${hands} detectada${hands===1?'':'s'}`:'🖐️ Manos: no detectadas';
 if(mm)mm.textContent=`➜ Movimiento: ${state==='MOVING'?'activo':activity>=.04?'iniciando':'esperando'} · ${activity.toFixed(3)}`;
 if(mf)mf.textContent=`🙂 Rostro: ${face?'detectado (apoyo)':'no disponible'}`;
 const mp=$('#monitorPose'),mc=$('#monitorContinuity'),ms=$('#monitorScore');
 if(mp)mp.textContent=`🧍 Brazos/pose: ${pose?'detectados (apoyo)':'no disponibles'}`;
 if(mc)mc.textContent=`🔗 Continuidad manos: ${Math.round(continuity*100)}%`;
 if(ms)ms.textContent=`🎯 Calidad captura: ${Math.round(qualityScore)} / 100`;
 if(mfr)mfr.textContent=`🎞️ Frames: ${frames}`;
 if(mq)mq.textContent=quality||'La captura se guardará solo si las manos y el movimiento tienen calidad suficiente.';
}
function drawTrainingOverlay(result){
 const canvas=$('#trainingOverlay'),video=$('#trainingCamera');if(!canvas||!video?.videoWidth)return;
 canvas.width=video.videoWidth;canvas.height=video.videoHeight;
 const channels=observation({...result,landmarks:(result?.landmarks||[])},performance.now());Object.assign(channels,visualTracking.snapshot(performance.now()));
 drawHands(canvas,video,channels,true);drawVisualTracking(canvas,channels);
}
async function capturePersonalExample(label){
 if(!await prepareTrainingCamera())return;
 const metadata={extractorVersion:'mediapipe-0.10.22-rc.20250304/separate-v2',captureMode:$('#captureMode').value,signerId:$('#signerId').value.trim(),sessionId:$('#sessionId').value.trim(),variant:$('#signVariant').value.trim()||'principal',requiredChannels:[$('#requireFace').checked?'face':null,$('#requirePose').checked?'pose':null].filter(Boolean)};
 if(!metadata.signerId||!metadata.sessionId){trainingStatus.textContent='Completa el código de persona y sesión para guardar ejemplos.';return}
 const wanted=metadata.captureMode==='dynamic'?Math.max(1,Math.min(10,Number($('#captureCount').value)||1)):1;
 pauseRecognition();$('#startRecognition').disabled=true;capturing=true;recordBtn.disabled=true;$('#captureReview').hidden=true;pendingSample=null;pendingSamples=[];const id=++captureId;
 try{
  if(!videoHands)await vision();
  if(!visualTracking.enabled)await visualTracking.enable();syncVisualButton();
  trainingMonitor();
  for(let n=3;n>0;n--){if(id!==captureId)return;setCaptureStage(String(n),'countdown');trainingStatus.textContent=`Prepárate: ${n}… manos, hombros y rostro visibles.`;await new Promise(r=>setTimeout(r,1000))}
  if(id!==captureId)return;
  setCaptureStage(metadata.captureMode==='static'?'MANTÉN LA POSTURA':metadata.captureMode==='background'?'MOVIMIENTO SIN SEÑA':'HAZ LA SEÑA COMPLETA','recording');
  const aspectRatio=camera.videoWidth/camera.videoHeight;
  if(wanted>1){await captureSeries(label,metadata,wanted,id,aspectRatio);return}
  const frames=await collectCapture({mode:metadata.captureMode,getObservation:()=>latestDetection,isCancelled:()=>id!==captureId||!stream,
   onFrame:({latest,frames,activity,state,progress})=>{
    drawTrainingOverlay(latest.result);$('#captureProgress').style.width=progress+'%';
    const q=sequenceQuality(frames.map(f=>f.multimodal));
    trainingMonitor({hands:latest.result.landmarks.length,activity,face:!!latest.multimodal.face,pose:!!latest.multimodal.pose,frames:frames.length,continuity:q.handCoverage,state,quality:'Capturando la secuencia…'});
    $('#monitorScore').textContent='Identidad manos: '+Math.round(q.identityCoverage*100)+'%';
   }});
  if(id!==captureId||!frames)return;
  const quality=checkCapture(frames,metadata.captureMode,metadata.requiredChannels);
  pendingSample=recordedMultimodalSample(label,frames,aspectRatio,metadata);
  setCaptureStage('✓ LISTA PARA REVISAR','done');
  trainingStatus.textContent=`Captura de ${label}: ${frames.length} fotogramas. Guarda al menos 2 ejemplos de cada seña (mejor 10).`;
  trainingMonitor({hands:frames.at(-1).hands.length,frames:frames.length,face:quality.faceCoverage>=.8,pose:quality.poseCoverage>=.8,continuity:quality.handCoverage,state:'COMPLETE',quality:'La captura pasó el control de seguimiento. Aún no mide precisión de reconocimiento.'});
  $('#monitorScore').textContent='Identidad manos: '+Math.round(quality.identityCoverage*100)+'%';$('#captureReview').hidden=false;
 }catch(e){if(id===captureId){setCaptureStage('Repite la captura','error');$('#captureStage').dataset.reason=String(e.message||'').replace(/\s*Repite la captura\.?$/,'');trainingStatus.textContent=`No se guardó: ${e.message}`;trainingMonitor({quality:e.message})}}
 finally{if(id===captureId){capturing=false;recordBtn.disabled=false;$('#startRecognition').disabled=!hasSignTemplates()}}
}
// v2.0: grabar varias repeticiones seguidas. Cada repetición válida queda lista para guardar.
// Los movimientos de descanso (subir o bajar las manos) que no se parecen a la seña se ignoran.
function resemblesSign(sample,refs){
 if(!refs.length)return true;
 const q=describeSequence(sample.observations);
 return refs.some(r=>compareDescriptors(q,describeTemplate(r)).d<=.5);
}
async function captureSeries(label,metadata,wanted,id,aspectRatio){
 const refs=personalSamples.filter(t=>t.label===label&&t.sampleVersion===4&&t.metadata?.captureMode==='dynamic');
 let misses=0,lastError='';
 while(pendingSamples.length<wanted&&id===captureId&&stream){
  setCaptureStage(`HAZ LA SEÑA · ${pendingSamples.length+1} de ${wanted}`,'recording');
  let frames=null,problem='';
  try{
   frames=await collectCapture({mode:'dynamic',getObservation:()=>latestDetection,isCancelled:()=>id!==captureId||!stream,
    onFrame:({latest,frames,activity,state,progress})=>{
     drawTrainingOverlay(latest.result);$('#captureProgress').style.width=Math.round((pendingSamples.length+progress/100)/wanted*100)+'%';
     const q=sequenceQuality(frames.map(f=>f.multimodal));
     trainingMonitor({hands:latest.result.landmarks.length,activity,face:!!latest.multimodal.face,pose:!!latest.multimodal.pose,frames:frames.length,continuity:q.handCoverage,state,quality:`Repetición ${pendingSamples.length+1} de ${wanted}: haz la seña y deja las manos quietas un momento.`});
    }});
   if(id!==captureId||!frames)return;
   checkCapture(frames,'dynamic',metadata.requiredChannels);
  }catch(e){
   if(/No detecté inicio y final/.test(e.message)){if(pendingSamples.length)break;throw e}
   problem=String(e.message||'').replace(/\s*Repite la captura\.?$/,'');
  }
  if(id!==captureId)return;
  let sample=null;
  if(!problem){sample=recordedMultimodalSample(label,frames,aspectRatio,metadata);if(!resemblesSign(sample,[...refs,...pendingSamples]))problem=`Movimiento ignorado: no se parece a tus otras repeticiones de ${label}.`}
  if(problem){
   misses++;lastError=problem;setCaptureStage('Repite','error');$('#captureStage').dataset.reason=problem;trainingStatus.textContent=problem;
   if(misses>=6)break;await wait(1100);continue;
  }
  pendingSamples.push(sample);misses=0;setCaptureStage(`✓ ${pendingSamples.length} de ${wanted}`,'done');await wait(650);
 }
 if(id!==captureId)return;
 $('#captureProgress').style.width='100%';
 if(!pendingSamples.length){setCaptureStage('Repite la captura','error');$('#captureStage').dataset.reason=lastError||'No se grabó ninguna repetición.';trainingStatus.textContent=`No se guardó: ${lastError||'no se grabó ninguna repetición.'}`;return}
 const n=pendingSamples.length;
 // Prueba rápida: ¿cada repetición se reconoce como esta seña usando las demás?
 let check='';
 const others=personalSamples.filter(t=>t.sampleVersion===4);
 if(refs.length+n>=3){
  let ok=0;for(const s of pendingSamples){const r=matchSign(s.observations,[...others,...pendingSamples.filter(x=>x!==s)],{eventComplete:true});if(r.kind==='candidate'&&r.label===label)ok++}
  check=` Prueba rápida: ${ok} de ${n} se reconocen como ${label}.`;
 }
 setCaptureStage(`✓ ${n} LISTAS PARA REVISAR`,'done');
 trainingStatus.textContent=`Grabaste ${n} repeticiones de ${label}.${check}`;
 trainingMonitor({frames:pendingSamples.at(-1).observations.length,state:'COMPLETE',quality:'Revisa y guarda. Si alguna repetición salió mal, toca Repetir.'});
 $('#saveCapture').textContent=`✓ Guardar ${n} ejemplos`;$('#captureReview').hidden=false;
}
recordBtn.onclick=async()=>{
 if(capturing||savingSamples||startingRecognition||cameraBusy||!trainingReady)return;
 const label=$('#signName').value.trim().normalize('NFC').toLocaleUpperCase('es-CL');
 if(!label||label.length>60){trainingStatus.textContent='Escribe un nombre de hasta 60 caracteres.';return}
 await capturePersonalExample(label);
};
$('#saveCapture').onclick=async()=>{if(pendingSamples.length&&!savingSamples){try{const label=pendingSamples[0].label,n=pendingSamples.length;const stored=await savePersonal([...personalSamples,...pendingSamples]);pendingSamples=[];$('#captureReview').hidden=true;$('#saveCapture').textContent='✓ Guardar ejemplo';navigator.storage?.persist?.().catch(()=>{});trainingStatus.textContent=`${n} ejemplos de ${label} guardados. ${stored.warning}`;setCaptureStage('✓ GUARDADOS','done')}catch(e){trainingStatus.textContent=`No se guardaron: ${e.message}`}return}
 if(!pendingSample||savingSamples)return;try{const label=pendingSample.label;const stored=await savePersonal([...personalSamples,pendingSample]);pendingSample=null;$('#captureReview').hidden=true;navigator.storage?.persist?.().catch(()=>{});trainingStatus.textContent=`Ejemplo de ${label} guardado. ${stored.warning} Agrega otro ejemplo natural para mejorar el reconocimiento.`;setCaptureStage('✓ GUARDADO','done')}catch(e){trainingStatus.textContent=`No se guardó: ${e.message}`}};
$('#repeatCapture').onclick=async()=>{if((!pendingSample&&!pendingSamples.length)||capturing)return;const label=(pendingSample||pendingSamples[0]).label;pendingSample=null;pendingSamples=[];$('#captureReview').hidden=true;$('#saveCapture').textContent='✓ Guardar ejemplo';await capturePersonalExample(label)};
$('#exportSamples').onclick=()=>{if(!trainingReady){trainingStatus.textContent='Espera a que se carguen tus ejemplos antes de descargar el respaldo.';return}downloadJson({format:'conectalsch-personal',version:3,schemaVersion:3,samples:personalSamples,settings:signSettings},'ConectaLSCh-mis-senas.json')};
$('#exportDataset').onclick=()=>{if(!trainingReady)return;const data=trainingDataset(personalSamples);if(!data.samples.length){trainingStatus.textContent='Graba ejemplos nuevos para exportar los datos multimodales.';return}downloadJson(data,'ConectaLSCh-dataset-v1.json');trainingStatus.textContent=`Datos exportados: ${data.samples.length} capturas nuevas; ${data.excludedLegacy} antiguas quedan en el respaldo compatible.`};
$('#importSamples').onclick=()=>{if(capturing||savingSamples||!trainingReady){trainingStatus.textContent='Espera a que termine la preparación o grabación.';return}$('#samplesFile').click()};
$('#samplesFile').onchange=async e=>{
 const file=e.target.files[0];if(!file)return;
 try{
 if(capturing||savingSamples||!trainingReady)throw Error('Espera a que termine la grabación.');
 if(file.size>200000000)throw Error('El archivo supera los 200 MB.');
 const data=JSON.parse(await file.text());
 if(data.format!=='conectalsch-personal'||![1,2,3].includes(data.version)||(data.version>=2&&data.schemaVersion!==data.version)||!validSamples(data.samples))throw Error('El archivo no es un respaldo compatible.');
 const unique=new Map(personalSamples.map(t=>[JSON.stringify(t),t]));
 for(const t of data.samples){const normalized={...t,label:t.label.trim().normalize('NFC').toLocaleUpperCase('es-CL')};unique.set(JSON.stringify(normalized),normalized)}
 const added=unique.size-personalSamples.length;const stored=await savePersonal([...unique.values()]);
 if(data.settings&&validSettings(data.settings)){try{await putSignSettings({...data.settings,...signSettings});signSettings={...data.settings,...signSettings};refreshDictionary()}catch{trainingStatus.textContent='Ejemplos guardados; no se pudieron importar sus ajustes.';return}}
 trainingStatus.textContent=`Respaldo importado: ${added} ejemplos nuevos. Tus ejemplos anteriores se conservaron. ${stored.warning}`;
 }catch(e){trainingStatus.textContent=`No se importó: ${e.message}`}finally{e.target.value=''}
};


// Las repeticiones seguidas solo aplican a señas con movimiento.
function syncCaptureCount(){const dyn=$('#captureMode').value==='dynamic';for(const id of ['#captureCount','#captureCountLabel','#captureCountHint'])$(id).hidden=!dyn}
$('#captureMode').onchange=syncCaptureCount;syncCaptureCount();
// v2.0: probar mis señas.
let selfTestRun=0;
$('#testSigns').onclick=async()=>{
 if(!trainingReady)return;
 const run=++selfTestRun,button=$('#testSigns'),statusEl=$('#testStatus'),list=$('#testResults');
 button.disabled=true;list.replaceChildren();statusEl.textContent='Probando… 0 %';
 try{
  const result=await testMySigns(templates,{onProgress:p=>{statusEl.textContent=`Probando… ${Math.round(p*100)} %`},isCancelled:()=>run!==selfTestRun});
  if(!result)return;
  if(!result.rows.length){statusEl.textContent='Aún no tienes señas para probar. Graba al menos 3 ejemplos de una seña.';return}
  for(const row of result.rows){
   const li=document.createElement('li'),name=document.createElement('strong'),text=document.createElement('span'),a=adviceFor(row);
   li.dataset.kind=a.kind;name.textContent=row.label;text.textContent=a.text;li.append(name,text);list.append(li);
  }
  statusEl.textContent=result.total?`Resultado: ${result.ok} de ${result.total} ejemplos reconocidos${result.confusions?` · ${result.confusions} confundidos`:''}. En vivo puede ser menor: graba en días y lugares distintos.`:'Graba al menos 3 ejemplos de una seña para poder probarla.';
 }catch(e){statusEl.textContent='No se pudo probar: '+e.message}
 finally{if(run===selfTestRun)button.disabled=false}
};

// Personal data is the only recognition source. Never read the retired original caches.
Promise.allSettled([initTraining(),loadSignSettings()]).then(()=>{refreshDictionary();autoStart()});
document.addEventListener("visibilitychange",()=>{if(document.hidden){stopCamera();stopListening()}else autoStart()});
window.addEventListener?.('pageshow',e=>{if(e.persisted)autoStart()});

function stopListening(){wantListening=false;clearTimeout(listenRestart);listening=false;try{rec?.stop()}catch{}setListeningUI(false)}
const tabs=['signs','listen','samples'];
function selectTab(name){if(!tabs.includes(name))return;if(activeTab==='signs'&&name!=='signs')stopCamera();if(activeTab==='listen'&&name!=='listen')stopListening();activeTab=name;for(const id of tabs){$('#panel-'+id).hidden=id!==name;const button=$('#tab-'+id);button.setAttribute('aria-selected',String(id===name));button.tabIndex=id===name?0:-1}window.scrollTo(0,0);if(name==='signs')autoStart()}
for(const name of tabs)$('#tab-'+name).onclick=()=>selectTab(name);
$('.main-nav').onkeydown=e=>{let i=tabs.indexOf(document.activeElement.id?.replace('tab-',''));if(i<0)return;if(e.key==='ArrowRight')i=(i+1)%tabs.length;else if(e.key==='ArrowLeft')i=(i+tabs.length-1)%tabs.length;else if(e.key==='Home')i=0;else if(e.key==='End')i=tabs.length-1;else return;e.preventDefault();selectTab(tabs[i]);$('#tab-'+tabs[i]).focus()};
$('#trainShortcut').onclick=()=>{selectTab('samples');$('#trainingDetails').open=true;$('#signName').focus()};
new MutationObserver(()=>{$('#captureFeedback').textContent=trainingStatus.textContent}).observe(trainingStatus,{childList:true,subtree:true,characterData:true});
function validSettings(values){return values&&typeof values==='object'&&!Array.isArray(values)&&Object.entries(values).every(([key,value])=>key.length>0&&key.length<=60&&value&&typeof value.enabled==='boolean'&&typeof value.alias==='string'&&value.alias.trim().length>0&&value.alias.length<=60)}
async function loadSignSettings(){try{const values=await getSignSettings();if(!validSettings(values))throw Error();signSettings=values;settingsReady=true;refreshDictionary()}catch{$('#settingsStatus').textContent='No se pudieron cargar los ajustes. Tus ejemplos siguen conservados.'}}
function refreshManager(){
 const select=$('#manageSign'),previous=select.value;select.replaceChildren();for(const label of [...new Set(personalSamples.map(t=>t.label))].sort()){const option=document.createElement('option');option.value=label;option.textContent=label;select.append(option)}if([...select.options].some(o=>o.value===previous))select.value=previous;
 $('#saveSignSettings').disabled=!personalSamples.length||!settingsReady;$('#deleteSign').disabled=!personalSamples.length||!trainingReady;showSettings();
}
function showSettings(){const label=$('#manageSign').value;$('#signAlias').value=signSettings[label]?.alias||label;$('#signEnabled').checked=signSettings[label]?.enabled!==false;$('#signAlias').disabled=false}
$('#manageSign').onchange=showSettings;
$('#saveSignSettings').onclick=async()=>{
 const label=$('#manageSign').value;if(!label||!settingsReady)return;
 const alias=($('#signAlias').disabled?label:$('#signAlias').value.trim().normalize('NFC').toLocaleUpperCase('es-CL'));if(!alias||alias.length>60){$('#settingsStatus').textContent='Escribe un nombre de hasta 60 caracteres.';return}
 if(alias!==label&&personalSamples.some(t=>t.label!==label&&(signSettings[t.label]?.alias||t.label)===alias)){$('#settingsStatus').textContent='Ese nombre ya pertenece a otra seña.';return}
 const next={...signSettings,[label]:{alias,enabled:$('#signEnabled').checked}};
 try{await putSignSettings(next);signSettings=next;pauseRecognition();refreshDictionary();$('#settingsStatus').textContent='Ajustes guardados. No se eliminó ningún ejemplo.'}catch{$('#settingsStatus').textContent='No se pudieron guardar los ajustes.'}
};
$('#deleteSign').onclick=async()=>{
 const label=$('#manageSign').value;if(!label||!trainingReady||savingSamples||capturing)return;
 const count=personalSamples.filter(t=>t.label===label).length;
 if(!confirm('¿Eliminar los '+count+' ejemplos personales de '+label+'? Descarga un respaldo si quieres recuperarlos después.'))return;
 savingSamples=true;$('#deleteSign').disabled=true;
 try{personalSamples=await removePersonalLabel(label);pauseRecognition();refreshDictionary();$('#settingsStatus').textContent='Ejemplos personales eliminados de ambas copias.'}catch(e){$('#settingsStatus').textContent=e.message}finally{savingSamples=false;refreshManager()}
};
// Preserve confirmed transcript across an explicit PWA update; notes live in IndexedDB.
try{const pending=sessionStorage.getItem('conectalsch-update-transcript'),draft=pending||localStorage.getItem('conectalsch-current-transcript-v1');if(draft){const value=JSON.parse(draft);if(Array.isArray(value)&&value.every(s=>typeof s.text==='string')){restoringTranscript=true;for(const segment of value)appendSubtitle(segment.text,segment.at);restoringTranscript=false;persistTranscript();if(pending)sessionStorage.removeItem('conectalsch-update-transcript')}}}catch{restoringTranscript=false}

if('serviceWorker' in navigator){
 let registration=null,updating=false;
 navigator.serviceWorker.register('./sw.js',{updateViaCache:'none'}).then(r=>{registration=r;const pending=()=>{$('#updateNotice').hidden=!(r.waiting&&navigator.serviceWorker.controller)};pending();r.addEventListener('updatefound',()=>{const worker=r.installing;worker?.addEventListener('statechange',()=>{if(worker.state==='installed')pending()})});r.update().catch(()=>{})}).catch(()=>{});
 $('#applyUpdate').onclick=()=>{if(!registration?.waiting){$('#updateNotice').hidden=true;return}if(capturing||savingSamples){$('#updateNotice span').textContent='Termina de grabar o guardar antes de actualizar.';return}try{sessionStorage.setItem('conectalsch-update-transcript',JSON.stringify(subtitleSegments))}catch{}stopCamera();stopListening();updating=true;registration.waiting.postMessage({type:'ACTIVATE_UPDATE'})};
 navigator.serviceWorker.addEventListener('controllerchange',()=>{if(updating)location.reload()});
}

function syncVisualButton(){const b=$('#toggleVisual');b.setAttribute('aria-checked',String(visualTracking.enabled));b.textContent=visualTracking.enabled?'ON':'OFF'}
$('#toggleVisual').onclick=async()=>{const button=$('#toggleVisual');if(visualTracking.enabled){visualTracking.disable();button.setAttribute('aria-checked','false');button.textContent='OFF'}else{button.disabled=true;$('#visualStatus').textContent='Cargando seguimiento opcional…';await visualTracking.enable();button.disabled=false;button.setAttribute('aria-checked',String(visualTracking.enabled));button.textContent=visualTracking.enabled?'ON':'OFF'}updateHands(latestDetection?.result||{landmarks:[]})};

try{let id=localStorage.getItem('conectalsch-signer-id');if(!id){id='P-'+crypto.randomUUID().slice(0,8);localStorage.setItem('conectalsch-signer-id',id)}$('#signerId').value=id}catch{$('#signerId').value='P-001'}
$('#sessionId').value=new Date().toISOString().slice(0,10)+'-sesion1';
