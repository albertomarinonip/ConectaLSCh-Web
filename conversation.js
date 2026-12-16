// v1.9.0 — Conversación: junta tus señas y la voz de la persona oyente en una sola pantalla,
// con tres modos: Conversación, Pantalla completa y Cara a cara.
// No cambia el reconocimiento: observa lo que app.js ya muestra (#signResult y los subtítulos).
const $=s=>document.querySelector(s);
const convo=$('#convo');
const MODES=['chat','full','face'];
let mode='chat',signBubbles=[],lastMe='',lastThem='';
const messages=[];

// ---------- burbujas ----------
function time(){return new Date().toLocaleTimeString('es-CL',{hour:'2-digit',minute:'2-digit'})}
function renderEmpty(){
  if(messages.length)return;
  convo.innerHTML='<p class="convo-empty">Aquí aparece la conversación: tus señas a la derecha y lo que dice la otra persona a la izquierda.</p>';
}
function add(who,text){
  text=String(text||'').trim();if(!text)return;
  if(!messages.length)convo.replaceChildren();
  messages.push({who,text});
  const b=document.createElement('div');b.className='bubble '+who;
  const label={me:'Tú, en señas',typed:'Tú, escrito',them:'Persona oyente'}[who];
  b.innerHTML='<span class="who"></span><span class="txt"></span>';
  b.querySelector('.who').textContent=`${label} · ${time()}`;b.querySelector('.txt').textContent=text;
  convo.insertBefore(b,$('#convoInterim'));
  if(who==='them')lastThem=text;else lastMe=text;
  updateStages();scrollEnd();
  return b;
}
function setInterim(text){
  let el=$('#convoInterim');
  if(!el){el=document.createElement('div');el.id='convoInterim';el.className='bubble them interim';convo.append(el)}
  el.textContent=text?text+'…':'';el.hidden=!text;if(text){if(!messages.length&&convo.querySelector('.convo-empty'))convo.querySelector('.convo-empty').remove();scrollEnd()}
}
function scrollEnd(){convo.scrollTop=convo.scrollHeight;if(mode==='chat'){const r=convo.getBoundingClientRect();if(r.bottom>innerHeight)convo.lastElementChild?.scrollIntoView({block:'nearest'})}}
function clearAll(){messages.length=0;signBubbles=[];lastMe='';lastThem='';convo.replaceChildren();renderEmpty();updateStages()}

// ---------- tus señas: leer lo que app.js agrega en #signResult ----------
// v2.2: la última línea puede ser una frase en curso (clase «open»): su burbuja se va completando.
new MutationObserver(()=>{
  const lines=[...document.querySelectorAll('#signResult .signTranscriptLine')].map(l=>({text:l.textContent,open:l.classList.contains('open')}));
  if(lines.length<signBubbles.length)signBubbles=[];
  lines.forEach((l,i)=>{
    let b=signBubbles[i];
    if(!b){b=add('me',l.text);if(!b)return;signBubbles[i]=b}
    else if(b.querySelector('.txt').textContent!==l.text){b.querySelector('.txt').textContent=l.text;lastMe=l.text;updateStages();scrollEnd()}
    b.classList.toggle('composing',l.open);
  });
}).observe($('#signResult'),{childList:true,subtree:true});
$('#clearSigns')?.addEventListener('click',clearAll);

// ---------- voz de la persona oyente ----------
// Evitar que la voz del teléfono (al leer tus señas) se transcriba como si fuera la otra persona.
let spoken={text:'',until:0};
const origSpeak=speechSynthesis?.speak?.bind(speechSynthesis);
if(origSpeak)speechSynthesis.speak=u=>{spoken={text:norm(u.text),until:Date.now()+8000};u.addEventListener('end',()=>{spoken.until=Date.now()+1500});origSpeak(u)};
function norm(t){return String(t).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g,'').replace(/[^a-zñ0-9 ]/g,'').trim()}
function isEcho(text){if(Date.now()>spoken.until||!spoken.text)return false;const n=norm(text);return !!n&&spoken.text.includes(n)}
const listening=()=>($('#listeningStatus')?.textContent||'').includes('🟢');
let subCount=document.querySelectorAll('#subtitleHistory .subtitleLine').length;
new MutationObserver(()=>{
  const lines=[...document.querySelectorAll('#subtitleHistory .subtitleLine')];
  if(lines.length<subCount)subCount=0;
  for(const l of lines.slice(subCount))if(listening()&&!isEcho(l.textContent))add('them',l.textContent);
  subCount=lines.length;
}).observe($('#subtitleHistory'),{childList:true});
new MutationObserver(()=>{const t=$('#subtitleInterim').textContent;setInterim(listening()&&!isEcho(t)?t:'')}).observe($('#subtitleInterim'),{childList:true,characterData:true,subtree:true});

// Botón Escuchar dentro de la conversación: usa la misma escucha de la pestaña Escuchar.
const listenBtn=$('#convoListen');
function syncListen(){const on=listening();listenBtn.setAttribute('aria-pressed',String(on));listenBtn.textContent=on?'⏹ Dejar de escuchar':'🎙️ Escuchar';$('#faceMic').hidden=!on}
listenBtn.onclick=()=>$('#toggleListening').click();
new MutationObserver(syncListen).observe($('#listeningStatus'),{childList:true,characterData:true,subtree:true});
// Al ir a Mis señas se apaga la escucha, igual que la cámara.
$('#tab-samples')?.addEventListener('click',()=>{if(listening())$('#toggleListening').click()});

// Respuesta escrita: también queda en la conversación.
$('#speakReply')?.addEventListener('click',()=>add('typed',$('#replyText').value));

// ---------- modos ----------
const recBtn=$('#startRecognition'),fullRec=$('#fullRecognize');
function syncRec(){fullRec.disabled=recBtn.disabled;fullRec.textContent=recBtn.textContent;fullRec.setAttribute('aria-label',recBtn.textContent)}
fullRec.onclick=()=>recBtn.click();
new MutationObserver(syncRec).observe(recBtn,{childList:true,characterData:true,subtree:true,attributes:true,attributeFilter:['disabled']});

function updateStages(){
  $('#fullCaptionMe').textContent=lastMe||'Tus señas aparecerán aquí';
  $('#fullCaptionMe').classList.toggle('empty',!lastMe);
  $('#fullCaptionThem').textContent=lastThem;$('#fullCaptionThem').hidden=!lastThem;
  $('#faceText').textContent=lastMe||'…';
  $('#faceHeard').textContent=lastThem;$('#faceHeard').hidden=!lastThem;
}
function setMode(m){
  if(!MODES.includes(m))m='chat';mode=m;
  document.body.classList.remove('mode-chat','mode-full','mode-face');document.body.classList.add('mode-'+m);
  for(const b of document.querySelectorAll('.modes button'))b.setAttribute('aria-checked',String(b.dataset.mode===m));
  try{localStorage.setItem('conectalsch-modo',m)}catch{}
  if(m!=='chat')window.scrollTo(0,0);
  syncRec();updateStages();
}
for(const b of document.querySelectorAll('.modes button'))b.onclick=()=>setMode(b.dataset.mode);
for(const b of document.querySelectorAll('[data-exit-mode]'))b.onclick=()=>setMode('chat');
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&mode!=='chat')setMode('chat')});
// Los modos solo existen en la pestaña Señas.
for(const id of ['tab-listen','tab-samples'])$('#'+id)?.addEventListener('click',()=>{if(mode!=='chat')setMode('chat')});

let saved='chat';try{saved=localStorage.getItem('conectalsch-modo')||'chat'}catch{}
renderEmpty();syncListen();setMode(saved==='full'?'chat':saved);
