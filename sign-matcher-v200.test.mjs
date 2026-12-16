import test from 'node:test';
import assert from 'node:assert/strict';
import {multimodalFrame,recordedMultimodalSample} from '../multimodal-frame.js';
import {matchSign,MATCH} from '../sign-matcher.js';
import {matchPersonalWindow} from '../temporal-multimodal.js';
import {SignGate} from '../recognition-state.js';

// Mano sintética. curl dobla los dedos (0 = abierta). La mano izquierda es el espejo de la derecha.
function hand(x,y,{side=1,curl=0}={}){
  const f=side===1?1:-1;
  return Array.from({length:21},(_,i)=>{const finger=Math.floor((i-1)/4),joint=(i-1)%4;
    if(i===0)return {x,y,z:0};
    const spread=(finger-2)*.018*f,len=(joint+1)*.016*(1-curl*.6*(finger>0?1:0));
    return {x:x+spread+(finger===0?-.03*f:0),y:y-len-(finger===0?-.01:.02),z:joint*.002};
  });
}
const body={pose:{points:{11:{x:.68,y:.55},12:{x:.32,y:.55},13:{x:.74,y:.7},14:{x:.26,y:.7},15:{x:.75,y:.5},16:{x:.25,y:.5}}},
  face:{points:{1:{x:.5,y:.24},33:{x:.44,y:.19},263:{x:.56,y:.19},152:{x:.5,y:.34},13:{x:.5,y:.3},14:{x:.5,y:.31}},expressionEstimated:{browInnerUp:.1}}};
// path(p) da la posición de la muñeca (en la imagen) para el progreso p de 0 a 1, para la mano derecha.
// La versión izquierda se refleja respecto al centro del cuerpo (x = 1 - x).
function frames({path,side=1,curl=0,n=26,dt=60,noFace=false,jitter=0,seed=3}={}){
  let s=seed;const r=()=>{s=(s*16807)%2147483647;return (s/2147483647-.5)*jitter};
  return Array.from({length:n},(_,i)=>{
    const p=i/(n-1),[x,y]=path(p),slots=[null,null];
    const h=hand(side===1?x:1-x,y,{side,curl}).map(q=>({x:q.x+r(),y:q.y+r(),z:q.z}));
    slots[side]=h;
    const ch=noFace?{pose:body.pose}:body;
    return multimodalFrame({slots,identityConfidence:[.99,.99]},ch,i*dt,4/3);
  });
}
const toCapture=os=>os.map(o=>({time:o.time,multimodal:o,hands:o.slots.filter(Boolean),feature:Array(126).fill(0)}));
let nextId=0;
const sample=(label,os,mode='dynamic',extra={})=>({...recordedMultimodalSample(label,toCapture(os),4/3,{captureMode:mode,variant:'principal',signerId:'P',sessionId:'S',requiredChannels:[],...extra}),id:'t'+(++nextId)});
// Dos señas distintas: OLA (mano abierta, de lado a lado) y TOMAR (mano que se cierra bajando).
const wave=p=>[.3+.08*Math.sin(p*Math.PI*3),.42];
const down=p=>[.33,.36+.16*p];
const OLA=(o={})=>frames({path:wave,...o});
const TOMAR=(o={})=>frames({path:down,curl:.9,...o});
const templates=()=>[
  sample('OLA',OLA({seed:1,jitter:.004})),sample('OLA',OLA({seed:2,jitter:.004,n:30})),sample('OLA',OLA({seed:3,jitter:.004,n:24})),
  sample('TOMAR',TOMAR({seed:4,jitter:.004})),sample('TOMAR',TOMAR({seed:5,jitter:.004,n:30})),sample('TOMAR',TOMAR({seed:6,jitter:.004,n:22}))];

test('reconoce cada seña con ejemplos nuevos (temblor y velocidad distintos)',()=>{
  const T=templates();
  assert.equal(matchSign(OLA({seed:9,jitter:.004,n:34}),T,{eventComplete:true}).label,'OLA');
  assert.equal(matchSign(TOMAR({seed:8,jitter:.004,n:20}),T,{eventComplete:true}).label,'TOMAR');
});
test('espejo: una seña grabada con la derecha se reconoce hecha con la izquierda',()=>{
  const r=matchSign(OLA({side:0,seed:11,jitter:.004}),templates(),{eventComplete:true});
  assert.equal(r.kind,'candidate');assert.equal(r.label,'OLA');
});
test('una postura quieta no se acepta como seña con movimiento',()=>{
  const still=frames({path:()=>[.33,.42]});
  assert.notEqual(matchSign(still,templates(),{eventComplete:true}).kind,'candidate');
});
test('un movimiento distinto con la misma forma de mano se rechaza',()=>{
  const upDown=frames({path:p=>[.3,.3+.25*Math.sin(p*Math.PI)]});
  assert.notEqual(matchSign(upDown,templates(),{eventComplete:true}).kind,'candidate');
});
test('una seña con movimiento solo se compara cuando el movimiento terminó',()=>{
  const r=matchSign(OLA({seed:12}),templates(),{eventComplete:false});
  assert.notEqual(r.kind,'candidate');
  const gate=new SignGate();for(let i=0;i<30;i++)assert.notEqual(gate.step({now:i*50,hands:true,pose:Array(126).fill(0),match:r}).speak,true);
});
test('se necesitan dos ejemplos coincidentes de la seña',()=>{
  const T=[sample('OLA',OLA({seed:1})),sample('TOMAR',TOMAR({seed:4})),sample('TOMAR',TOMAR({seed:5}))];
  const r=matchSign(OLA({seed:2,jitter:.004}),T,{eventComplete:true});
  assert.notEqual(r.kind,'candidate','no debe aceptar TOMAR');assert.match(r.reason,/Se parece más a OLA/);
});
test('si dos señas se parecen demasiado, no habla',()=>{
  const T=[...templates(),sample('OLA2',OLA({seed:21,jitter:.004})),sample('OLA2',OLA({seed:22,jitter:.004}))];
  const r=matchSign(OLA({seed:23,jitter:.004}),T,{eventComplete:true});
  assert.equal(r.kind,'uncertain');assert.match(r.reason,/dos señas/);
});
test('un ejemplo marcado «no es seña» bloquea un movimiento igual',()=>{
  const T=[...templates(),sample('NO',OLA({seed:31,jitter:.004}),'background')];
  const r=matchSign(OLA({seed:32,jitter:.004}),T,{eventComplete:true});
  assert.equal(r.kind,'uncertain');assert.match(r.reason,/no es seña/);
});
test('si la seña necesita el rostro y no se ve, esos ejemplos no cuentan',()=>{
  const T=[sample('OLA',OLA({seed:1}),'dynamic',{requiredChannels:['face']}),sample('OLA',OLA({seed:2}),'dynamic',{requiredChannels:['face']})];
  assert.notEqual(matchSign(OLA({seed:3,noFace:true}),T,{eventComplete:true}).kind,'candidate');
  assert.equal(matchSign(OLA({seed:3}),T,{eventComplete:true}).kind,'candidate');
});
test('la posición respecto al cuerpo importa: la misma ola junto a la cara no es la ola del pecho',()=>{
  const high=frames({path:p=>[.3+.08*Math.sin(p*Math.PI*3),.2]});
  const T=templates();
  const r=matchSign(high,T,{eventComplete:true});
  assert.ok(r.kind!=='candidate'||r.d>matchSign(OLA({seed:40,jitter:.004}),T,{eventComplete:true}).d);
});
test('una seña de una mano se reconoce aunque la otra mano esté quieta a la vista',()=>{
  const os=OLA({seed:41,jitter:.004}).map(o=>multimodalFrame({slots:[hand(.7,.62,{side:0,curl:.5}),o.slots[1]],identityConfidence:[.99,.99]},body,o.time,4/3));
  const r=matchSign(os,templates(),{eventComplete:true});
  assert.equal(r.kind,'candidate');assert.equal(r.label,'OLA');
});
test('postura fija: se reconoce al mantenerla y no durante un movimiento',()=>{
  const fixed=(seed,n=30)=>frames({path:()=>[.34,.4],curl:.9,n,seed,jitter:.003});
  const T=[sample('PUÑO',fixed(1),'static'),sample('PUÑO',fixed(2),'static'),...templates()];
  const live=fixed(3,24);
  const r=matchPersonalWindow([],[],T,4/3,[],{observations:live});
  assert.equal(r.kind,'candidate');assert.equal(r.label,'PUÑO');assert.equal(r.dynamic,false);
});
test('el comparador nuevo es rápido: 100 ejemplos en menos de medio segundo',()=>{
  const T=[];for(let i=0;i<50;i++){T.push(sample('OLA'+(i%10),OLA({seed:100+i,jitter:.004})));T.push(sample('TOMAR'+(i%10),TOMAR({seed:200+i,jitter:.004})))}
  const t0=performance.now();matchSign(OLA({seed:999,jitter:.004}),T,{eventComplete:true});
  assert.ok(performance.now()-t0<500,`${(performance.now()-t0).toFixed(0)} ms`);
  assert.equal(MATCH.votes,2);
});
test('v2.1: el movimiento en dirección contraria no es la misma seña',()=>{
  const up=frames({path:p=>[.33,.52-.16*p],curl:.9});
  const r=matchSign(up,templates(),{eventComplete:true});
  assert.ok(r.kind!=='candidate'||r.label!=='TOMAR',JSON.stringify([r.kind,r.label]));
});
test('v2.1: sin hombros ni cara visibles, la dirección del movimiento igual se compara',()=>{
  const strip=os=>os.map(o=>({...o,pose:null,face:null}));
  const T=templates().map(t=>({...t,observations:strip(t.observations)}));
  assert.equal(matchSign(strip(OLA({seed:51,jitter:.004})),T,{eventComplete:true}).label,'OLA');
  const upDown=strip(frames({path:p=>[.3,.3+.25*Math.sin(p*Math.PI)]}));
  assert.notEqual(matchSign(upDown,T,{eventComplete:true}).kind,'candidate');
});
