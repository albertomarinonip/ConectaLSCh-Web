// ConectaLSCh v2.0 — comparador de señas.
// Compara la seña en vivo con tus ejemplos guardados:
// 1. Espejo: una seña hecha con la mano izquierda se compara como si fuera con la derecha,
//    así los ejemplos de ambas manos se ayudan entre sí.
// 2. Forma de la mano, posición respecto a los hombros y dirección del movimiento,
//    en una sola alineación temporal (DTW).
// 3. Inicio y final flexibles: puede sobrar un poco de movimiento antes o después
//    (por ejemplo, subir o bajar las manos).
// 4. Decide con los 2 ejemplos más parecidos de cada seña y exige ventaja clara sobre la segunda.
// Medido con 18 grabaciones reales (HOLA/GRACIAS, una sesión): ver tests/real-data-v200.test.mjs.
import {handShape,handScale,anchors,resampleTimed,sequenceQuality} from './multimodal-frame.js';

export const MATCH=Object.freeze({
  steps:24,            // puntos de tiempo que se comparan
  positionWeight:.2,   // peso de la posición respecto a los hombros
  directionWeight:.2,  // peso de la dirección del movimiento (rechaza movimientos que no son la seña)
  speedScale:.1,       // velocidad (anchos de hombro) a partir de la cual la dirección cuenta completa
  depthWeight:.25,     // la profundidad (z) de MediaPipe es ruidosa: pesa poco
  slack:.2,            // fracción de la seña en vivo que puede sobrar al inicio y al final
  band:.35,            // la alineación no puede desviarse más que esto del avance normal del tiempo
  missingCost:.6,      // costo cuando una mano falta en uno de los dos lados
  accept:.30,          // distancia máxima: promedio de los 2 ejemplos más cercanos
  ratio:.8,            // la mejor seña debe estar al menos 20 % más cerca que la segunda
  votes:2,             // ejemplos coincidentes necesarios por seña
  staticWindowMs:800,  // una postura fija se compara con lo último que se mantuvo
  pruneAt:.6,          // ejemplos claramente distintos se descartan sin DTW
  negativeMargin:.02,  // un ejemplo "no es seña" igual de cercano bloquea el resultado
  passiveExtent:.12,   // una mano casi quieta junto a otra que se mueve se puede ignorar
  minIdentity:.5,
  reverseDisplacement:.15, // si ambos movimientos van en línea (no de ida y vuelta, como saludar)
  reverseStraight:.5,      // y en direcciones opuestas (más de ~107°),
  reverseCos:-.3,          // no es la misma seña: «dar» no es «recibir»
  // v2.2: buscar una seña al final de un movimiento largo (por ejemplo, después de una seña
  // que no está grabada). Cada ejemplo se compara con el último trozo de su propio largo.
  spotRatio:1.2,spotPadMs:250,spotStepMs:250
});

const median=a=>{const s=[...a].sort((x,y)=>x-y);return s.length?s[s.length>>1]:null};

// Un solo punto de referencia por secuencia (mediana): más estable que el de cada fotograma.
function sequenceAnchor(os){
  const bodies=os.map(o=>anchors(o).body).filter(Boolean);
  if(bodies.length>=os.length*.5)return {kind:'body',x:median(bodies.map(b=>b.x)),y:median(bodies.map(b=>b.y)),scale:median(bodies.map(b=>b.scale))};
  const faces=os.map(o=>anchors(o).face).filter(Boolean);
  // Ancho de hombros ≈ 2,6 veces la distancia entre los ojos.
  if(faces.length>=os.length*.5)return {kind:'face',x:median(faces.map(f=>f.x)),y:median(faces.map(f=>f.y)),scale:median(faces.map(f=>f.scale))*2.6};
  return null;
}
function slotExtent(os,slot){
  const seen=os.filter(o=>o.slots[slot]);if(seen.length<2)return 0;
  const first=seen[0],h=first.slots[slot],a=first.aspectRatio;
  let w=h[0],scale=.015;for(const p of h)scale=Math.max(scale,Math.hypot((p.x-w.x)*a,p.y-w.y));
  let extent=0;
  for(const o of seen)for(const j of [0,4,8,12,16,20]){const p=o.slots[slot][j],b=h[j];extent=Math.max(extent,Math.hypot((p.x-b.x)*a,p.y-b.y)/scale)}
  return extent;
}
// Trayectoria propia de cada mano (sin depender de hombros ni cara): muñeca respecto a su posición
// típica en la seña, en unidades de ~un ancho de hombros (2,1 veces el tamaño de la mano).
function ownFrame(os,slot){
  const seen=os.filter(o=>o.slots[slot]);if(!seen.length)return null;
  const xs=seen.map(o=>o.slots[slot][0].x*o.aspectRatio),ys=seen.map(o=>o.slots[slot][0].y);
  return {x:median(xs),y:median(ys),scale:Math.max(.02,median(seen.map(o=>handScale(o.slots[slot],o.aspectRatio))))*2.1};
}
// Orientación canónica: [mano principal, otra mano]. mirror invierte el eje horizontal.
// p: posición respecto a los hombros (si se ven); r: trayectoria propia (siempre).
function orient(rs,order,mirror,anchor,own){
  return rs.map(o=>order.map(slot=>{
    const h=o.slots[slot];if(!h)return null;
    const s=Float32Array.from(handShape(h,o.aspectRatio));
    for(let j=0;j<s.length;j+=3){if(mirror)s[j]=-s[j];s[j+2]*=MATCH.depthWeight}
    let p=null,r=null;
    if(anchor){p=[(h[0].x*o.aspectRatio-anchor.x)/anchor.scale,(h[0].y-anchor.y)/anchor.scale];if(mirror)p[0]=-p[0]}
    const f=own[slot];if(f){r=[(h[0].x*o.aspectRatio-f.x)/f.scale,(h[0].y-f.y)/f.scale];if(mirror)r[0]=-r[0]}
    return {s,p,r,v:null,vr:null};
  }));
}
// Dirección local del movimiento de cada mano (vector unitario, más corto si la mano va lenta).
// v: medida respecto a los hombros (la normal). vr: con la trayectoria propia, por si no se ven hombros ni cara.
function direction(a,b){
  if(!a||!b)return [0,0];
  const dx=b[0]-a[0],dy=b[1]-a[1],speed=Math.hypot(dx,dy),g=Math.min(1,speed/MATCH.speedScale);
  return speed>1e-6?[dx/speed*g,dy/speed*g]:[0,0];
}
function addDirection(view){
  for(let t=0;t<view.length;t++)for(let k=0;k<view[t].length;k++){
    const c=view[t][k];if(!c)continue;
    const a=view[Math.max(0,t-1)][k],b=view[Math.min(view.length-1,t+1)][k];
    if(c.p)c.v=direction(a?.p,b?.p);
    if(c.r)c.vr=direction(a?.r,b?.r);
  }
  return view;
}
const dirOf=(x,y)=>x.v&&y.v?Math.hypot(x.v[0]-y.v[0],x.v[1]-y.v[1]):x.vr&&y.vr?Math.hypot(x.vr[0]-y.vr[0],x.vr[1]-y.vr[1]):0;
// Desplazamiento neto de la mano principal (del inicio al final), respecto al cuerpo.
function displacement(view){
  // Sin el 10 % del inicio y del final: ahí puede haber movimiento de entrada o salida.
  const cut=Math.floor(view.length*.1),inner=view.slice(cut,view.length-cut);
  let pts=inner.map(f=>f[0]?.p).filter(Boolean);if(pts.length<6)pts=inner.map(f=>f[0]?.r).filter(Boolean);if(pts.length<6)return null;
  const mean=a=>[a.reduce((s,p)=>s+p[0],0)/a.length,a.reduce((s,p)=>s+p[1],0)/a.length];
  const a=mean(pts.slice(0,3)),b=mean(pts.slice(-3)),d=[b[0]-a[0],b[1]-a[1]];
  let path=0;for(let i=1;i<pts.length;i++)path+=Math.hypot(pts[i][0]-pts[i-1][0],pts[i][1]-pts[i-1][1]);
  return {d,size:Math.hypot(...d),straight:path>1e-6?Math.hypot(...d)/path:0};
}
function opposite(a,b){
  if(!a||!b||a.size<MATCH.reverseDisplacement||b.size<MATCH.reverseDisplacement)return false;
  if(a.straight<MATCH.reverseStraight||b.straight<MATCH.reverseStraight)return false;
  return (a.d[0]*b.d[0]+a.d[1]*b.d[1])/(a.size*b.size)<MATCH.reverseCos;
}
// Resumen barato (promedios) para descartar rápido ejemplos que no se parecen nada.
function summary(view){
  const hands=view[0].length,out=[];
  for(let k=0;k<hands;k++){
    const frames=view.map(f=>f[k]).filter(Boolean);
    if(!frames.length){out.push(null);continue}
    const s=new Float32Array(63);let px=0,py=0,np=0;
    for(const f of frames){for(let j=0;j<63;j++)s[j]+=f.s[j]/frames.length;if(f.p){px+=f.p[0];py+=f.p[1];np++}}
    out.push({s,p:np?[px/np,py/np]:null});
  }
  return out;
}
function describeObservations(os){
  const n=os.length||1,present=[0,1].map(i=>os.filter(o=>o.slots[i]).length/n);
  const sig=[0,1].filter(i=>present[i]>=.5);
  const anchor=sequenceAnchor(os),rs=resampleTimed(os,MATCH.steps),extent=[0,1].map(i=>slotExtent(os,i)),own=[0,1].map(i=>ownFrame(os,i));
  const views=[];let alt=null;
  if(sig.length===1)views.push(addDirection(orient(rs,sig,sig[0]===0,anchor,own)));
  if(sig.length===2){
    views.push(addDirection(orient(rs,[1,0],false,anchor,own)),addDirection(orient(rs,[0,1],true,anchor,own)));
    const act=extent[1]>=extent[0]?1:0,pas=1-act;
    if(extent[pas]<MATCH.passiveExtent&&extent[act]>=3*Math.max(extent[pas],.02))alt=addDirection(orient(rs,[act],act===0,anchor,own));
  }
  return {hands:sig.length,views,alt,anchor:anchor?.kind||null,extent:Math.max(0,...sig.map(i=>extent[i])),
    duration:os.length?os.at(-1).time-os[0].time:0,summaries:views.map(summary),altSummary:alt?summary(alt):null,
    displacements:views.map(displacement),altDisplacement:alt?displacement(alt):null};
}
const cache=new WeakMap();
export function describeTemplate(t){if(!cache.has(t))cache.set(t,describeObservations(t.observations));return cache.get(t)}
export const describeSequence=describeObservations;

function handCost(x,y){
  let s=0;for(let j=0;j<63;j++){const d=x.s[j]-y.s[j];s+=d*d}
  const shape=Math.sqrt(s/63),pos=x.p&&y.p?Math.hypot(x.p[0]-y.p[0],x.p[1]-y.p[1]):0;
  return {shape,pos,dir:dirOf(x,y)};
}
function frameCost(a,b){
  let sum=0,shape=0,pos=0,dir=0,n=0;
  for(let k=0;k<a.length;k++){
    const x=a[k],y=b[k];
    if(x&&y){const c=handCost(x,y);sum+=c.shape+MATCH.positionWeight*c.pos+MATCH.directionWeight*c.dir;shape+=c.shape;pos+=c.pos;dir+=c.dir;n++}
    else if(x||y){sum+=MATCH.missingCost;shape+=MATCH.missingCost;n++}
  }
  return n?{total:sum/n,shape:shape/n,pos:pos/n,dir:dir/n}:{total:MATCH.missingCost,shape:MATCH.missingCost,pos:0,dir:0};
}
// Solo el total (sin crear objetos): es lo que se calcula en cada celda del DTW.
function frameTotal(a,b){
  let sum=0,n=0;
  for(let k=0;k<a.length;k++){
    const x=a[k],y=b[k];
    if(x&&y){
      const xs=x.s,ys=y.s;let s=0;for(let j=0;j<63;j++){const d=xs[j]-ys[j];s+=d*d}
      let c=Math.sqrt(s/63);
      if(x.p&&y.p)c+=MATCH.positionWeight*Math.hypot(x.p[0]-y.p[0],x.p[1]-y.p[1]);
      c+=MATCH.directionWeight*dirOf(x,y);
      sum+=c;n++;
    }else if(x||y){sum+=MATCH.missingCost;n++}
  }
  return n?sum/n:MATCH.missingCost;
}
function proxy(a,b){
  let sum=0,n=0;
  for(let k=0;k<a.length;k++){
    const x=a[k],y=b[k];if(!x||!y){if(x||y){sum+=MATCH.missingCost;n++}continue}
    const c=handCost(x,y);sum+=c.shape+MATCH.positionWeight*c.pos;n++;
  }
  return n?sum/n:MATCH.missingCost;
}
// DTW con inicio y final abiertos en la seña en vivo (Q). La plantilla (T) se recorre completa.
let scratch=null;
function dtw(Q,T){
  const n=Q.length,m=T.length,w=m+1,size=(n+1)*w,skip=Math.floor(n*MATCH.slack);
  if(!scratch||scratch.D.length<size)scratch={D:new Float64Array(size),L:new Int32Array(size),B:new Uint8Array(size)};
  const {D,L,B}=scratch;D.fill(Infinity,0,size);
  for(let i=0;i<=skip;i++){D[i*w]=0;L[i*w]=0}
  // Banda: evita alinear toda la plantilla con un pedacito de la seña en vivo
  // (si no, un movimiento que solo empieza igual podría parecer la seña completa).
  for(let i=1;i<=n;i++)for(let j=1;j<=m;j++){
    if(Math.abs(i/n-j/m)>MATCH.band)continue;
    const dg=D[(i-1)*w+j-1],up=D[(i-1)*w+j],lf=D[i*w+j-1];
    let best=dg,dir=0;if(up<best){best=up;dir=1}if(lf<best){best=lf;dir=2}
    if(best===Infinity)continue;
    const k=i*w+j,from=dir===0?(i-1)*w+j-1:dir===1?(i-1)*w+j:i*w+j-1;
    D[k]=best+frameTotal(Q[i-1],T[j-1]);L[k]=L[from]+1;B[k]=dir;
  }
  let end=-1,d=Infinity;
  for(let i=n-skip;i<=n;i++){const k=i*w+m;if(L[k]&&D[k]/L[k]<d){d=D[k]/L[k];end=i}}
  if(end<0)return {d:Infinity,shapeD:Infinity,posD:Infinity,dirD:Infinity};
  // Recorrer el camino para informar forma, posición y dirección por separado.
  let i=end,j=m,shape=0,pos=0,dir=0,steps=0,first=end-1;
  while(i>0&&j>0){first=i-1;const c=frameCost(Q[i-1],T[j-1]);shape+=c.shape;pos+=c.pos;dir+=c.dir;steps++;const b=B[i*w+j];if(b===0){i--;j--}else if(b===1)i--;else j--}
  // v2.2: dónde empieza y termina la seña dentro del movimiento en vivo (para encadenar señas).
  return {d,shapeD:shape/steps,posD:pos/steps,dirD:dir/steps,startStep:first,endStep:end-1,steps:n};
}
function compareViews(qView,qSummary,tViews,tSummaries,qDisp=null,tDisps=[]){
  let best={d:Infinity,shapeD:Infinity,posD:Infinity,dirD:Infinity,pruned:false};
  tViews.forEach((tv,i)=>{
    if(opposite(qDisp,tDisps[i])){if(best.d===Infinity)best={...best,reversed:true};return}
    if(proxy(qSummary,tSummaries[i])>MATCH.pruneAt){if(best.d===Infinity)best={...best,pruned:true};return}
    const r=dtw(qView,tv);if(r.d<best.d)best={...r,pruned:false};
  });
  return best;
}
export function compareDescriptors(q,t){
  if(q.hands&&q.hands===t.hands)return compareViews(q.views[0],q.summaries[0],t.views,t.summaries,q.displacements[0],t.displacements);
  if(q.hands===2&&t.hands===1&&q.alt)return compareViews(q.alt,q.altSummary,t.views,t.summaries,q.altDisplacement,t.displacements);
  if(q.hands===1&&t.hands===2&&t.alt)return compareViews(q.views[0],q.summaries[0],[t.alt],[t.altSummary],q.displacements[0],[t.altDisplacement]);
  return {d:Infinity,shapeD:Infinity,posD:Infinity,dirD:Infinity,incompatible:true};
}

function staticWindow(os){
  const last=os.at(-1).time,out=os.filter(o=>last-o.time<=MATCH.staticWindowMs);
  return out.length>=6&&last-out[0].time>=MATCH.staticWindowMs*.7?out:null;
}
function channelOk(t,quality){
  return !(t.metadata?.requiredChannels||[]).some(c=>(c==='face'?quality.faceCoverage:quality.poseCoverage)<.7);
}
// observations: secuencia en vivo. templates: ejemplos guardados (versión 4).
export function matchSign(observations,templates,{eventComplete=false,diagnostics=false,spot=false}={}){
  if(observations.length<8)return {kind:'waiting',reason:'Reuniendo movimiento'};
  const dynamicQuery=!!eventComplete;
  const os=dynamicQuery?observations:staticWindow(observations);
  if(!os)return {kind:'waiting',reason:'Mantén la postura un momento'};
  const quality=sequenceQuality(os);
  if(quality.handCoverage<.8)return {kind:'uncertain',reason:'Las manos no se vieron bien durante la seña; repítela'};
  if(quality.identityCoverage<MATCH.minIdentity)return {kind:'uncertain',reason:'No pude seguir bien cada mano; repite la seña'};
  const q=describeObservations(os);
  if(!q.hands)return {kind:'uncertain',reason:'No se detectan manos suficientes'};
  const comparisons=[],crops=new Map();
  // spot: si el movimiento en vivo es bastante más largo que el ejemplo, comparar solo su final.
  const viewFor=desc=>{
    if(!spot||!dynamicQuery)return {key:null,q,os};
    const want=desc.duration*MATCH.spotRatio+MATCH.spotPadMs;
    if(q.duration<=want+MATCH.spotStepMs)return {key:null,q,os};
    const key=Math.ceil(want/MATCH.spotStepMs);
    if(!crops.has(key)){
      const from=os.at(-1).time-key*MATCH.spotStepMs,sub=os.filter(o=>o.time>=from);
      crops.set(key,sub.length>=8?{key,q:describeObservations(sub),os:sub}:{key:null,q,os});
    }
    return crops.get(key);
  };
  for(const t of templates){
    const mode=t.metadata?.captureMode;if(mode==='background')continue;
    if((mode==='dynamic')!==dynamicQuery)continue;
    if(!channelOk(t,quality))continue;
    const desc=describeTemplate(t),view=viewFor(desc),qq=view.q;
    if(!qq.hands)continue;
    if(dynamicQuery){
      const elapsed=qq.duration;
      if(elapsed<Math.max(250,desc.duration*.4)||elapsed>desc.duration*2.6+600)continue;
      // Una seña con movimiento necesita movimiento en vivo (no basta una postura quieta).
      if(qq.extent<Math.max(.1,Math.min(desc.extent*.4,.45)))continue;
    }
    const r=compareDescriptors(qq,desc);if(!Number.isFinite(r.d))continue;
    comparisons.push({label:t.label,d:r.d,shapeD:r.shapeD,posD:r.posD,motionD:r.dirD,id:t.id,dynamic:mode==='dynamic',variant:t.metadata?.variant,startStep:r.startStep,endStep:r.endStep,steps:r.steps,crop:view.key,t0:view.os[0].time,t1:view.os.at(-1).time});
  }
  const groups=new Map();for(const c of comparisons){if(!groups.has(c.label))groups.set(c.label,[]);groups.get(c.label).push(c)}
  const scored=[];
  for(const [label,items] of groups){
    items.sort((a,b)=>a.d-b.d);if(items.length<MATCH.votes)continue;
    const used=items.slice(0,MATCH.votes),score=used.reduce((s,x)=>s+x.d,0)/used.length;
    scored.push({...items[0],label,d:score,rawBestD:items[0].d,supportCount:items.length,voteCount:used.length,requiredVotes:MATCH.votes});
  }
  scored.sort((a,b)=>a.d-b.d);
  const [best,second]=scored,details=diagnostics?{comparisons}:{};
  if(!best){
    const closest=comparisons.sort((a,b)=>a.d-b.d)[0];
    return {kind:'uncertain',...details,best:closest,reason:closest?`Solo hay un ejemplo de ${closest.label} con esta forma; graba otro`:'No hay ejemplos comparables (manos o duración distintas)'};
  }
  const margin=second?second.d-best.d:Infinity;
  if(best.d>MATCH.accept)return {kind:'uncertain',...details,best,second,margin,reason:`No se parece lo suficiente a tus ejemplos (lo más cercano: ${best.label})`};
  if(second&&best.d>MATCH.ratio*second.d)return {kind:'uncertain',...details,best,second,margin,reason:`Se parece a dos señas: ${best.label} y ${second.label}`};
  // El ejemplo más parecido de todos (aunque su seña tenga un solo ejemplo) debe ser de la seña elegida.
  const rival=comparisons.filter(c=>c.label!==best.label).sort((a,b)=>a.d-b.d)[0];
  if(rival&&rival.d<=best.rawBestD)return {kind:'uncertain',...details,best,second,margin,reason:`Se parece más a ${rival.label}; graba otro ejemplo de esa seña`};
  const bq=best.crop!=null&&crops.get(best.crop)?.q||q;
  for(const t of templates){
    if(t.metadata?.captureMode!=='background'||!channelOk(t,quality))continue;
    const r=compareDescriptors(bq,describeTemplate(t));
    if(r.d<=best.d+MATCH.negativeMargin)return {kind:'uncertain',...details,best,second,margin,reason:'Se parece a un movimiento que marcaste como «no es seña»'};
  }
  // v2.2: momento (en ms del video) en que empieza y termina la seña reconocida.
  const t0=best.t0??os[0].time,t1=best.t1??os.at(-1).time,at=k=>t0+(t1-t0)*k/Math.max(1,best.steps-1);
  const span=Number.isFinite(best.endStep)?{startTime:at(best.startStep),endTime:at(best.endStep)}:{};
  return {kind:'candidate',...details,label:best.label,d:best.d,dynamic:best.dynamic,best,second,margin,eventComplete:dynamicQuery,...span,reason:'Coincide con tus ejemplos'};
}
