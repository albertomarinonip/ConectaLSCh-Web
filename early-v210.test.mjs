// v2.1: reconocer durante el movimiento, con las 18 grabaciones reales (una sesión).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {MotionEventSegmenter} from '../motion-event.js';
import {matchPersonalWindow} from '../temporal-multimodal.js';
import {EarlyRecognizer} from '../early-recognition.js';
const S=JSON.parse(fs.readFileSync(new URL('../audit/dataset-original.json',import.meta.url),'utf8').replace(/^﻿/,'')).samples;
const clone=o=>JSON.parse(JSON.stringify(o));
function stream(os,reps=1){
  let seed=11;const rnd=()=>{seed=(seed*16807)%2147483647;return seed/2147483647-.5};
  const jit=o=>{const c=clone(o);for(const h of c.slots)if(h)for(const p of h){p.x+=rnd()*.002;p.y+=rnd()*.002}return c};
  const out=[];let t=0;for(let k=0;k<8;k++){out.push({...jit(os[0]),time:t});t+=66}
  for(let r=0;r<reps;r++){const base=t;for(const o of os)out.push({...o,time:base+o.time});t=base+os.at(-1).time+66}
  return out;
}
// Igual que app.js: comparar durante el movimiento; al terminar o cortarse, no repetir lo ya dicho.
function run(frames,T){
  const seg=new MotionEventSegmenter(),early=new EarlyRecognizer(),said=[];
  for(const o of frames){
    const hands=o.slots.filter(Boolean),f=hands.length?Array(126).fill(.1):null;
    const start=seg.startedAt,moving=seg.state==='MOVING';
    const ev=seg.push({time:o.time,feature:f,hands,multimodal:o,aspectRatio:o.aspectRatio});
    const cmp=(obs,{label=null,spot=false}={})=>matchPersonalWindow([],[],label?T.filter(t=>t.label===label):T,o.aspectRatio,[],{eventComplete:true,observations:obs,spot});
    if(seg.state==='MOVING'){const m=early.step(seg,o.time,cmp);if(m)said.push({label:m.label,at:o.time,when:'durante'})}
    if(ev.completed){const rest=early.remainder(ev.completed.frames);if(rest){const m=cmp(rest.map(x=>x.multimodal),{spot:true});if(m.kind==='candidate'&&!(rest!==ev.completed.frames&&m.label===early.current))said.push({label:m.label,at:o.time,when:rest===ev.completed.frames?'final':'resto'})}}
    if(ev.aborted&&moving)early.ended(start,/final estable/.test(ev.aborted)?'timeout':'other',o.time);
  }
  return said;
}
test('cada grabación se dice durante el movimiento, antes de que termine, una sola vez',()=>{
  S.forEach((s,i)=>{
    const said=run(stream(s.observations),S.filter((_,j)=>j!==i));
    assert.equal(said.length,1,`grabación ${i}: ${JSON.stringify(said)}`);
    assert.equal(said[0].label,s.label);assert.equal(said[0].when,'durante');
    assert.ok(said[0].at<8*66+s.observations.at(-1).time+70,'antes del final');
  });
});
test('sin ejemplos de su propia seña no dice nada, ni durante ni al final',()=>{
  S.forEach((s,i)=>assert.deepEqual(run(stream(s.observations),S.filter(x=>x.label!==s.label)),[],`grabación ${i}`));
});
test('saludar largo rato sin pausa (más de 4,5 s) dice HOLA una sola vez',()=>{
  const hola=S.filter(s=>s.label==='HOLA');
  for(let i=0;i<3;i++){
    // Solo la parte en movimiento de la grabación, repetida 6 veces sin la pausa final.
    const os=hola[i].observations,a=Math.floor(os.length*.15),b=Math.ceil(os.length*.8),core=os.slice(a,b),dt=66;
    const frames=[];let t=0;for(let k=0;k<8;k++){frames.push({...clone(core[0]),time:t});t+=dt}
    for(let r=0;r<6;r++)for(const o of core){frames.push({...o,time:t});t+=dt}
    const said=run(frames,S.filter(s=>s!==hola[i]));
    assert.ok(t>4600,'dura más que el límite de una seña');
    assert.deepEqual(said.map(x=>x.label),['HOLA'],JSON.stringify(said));
  }
});
test('si paras y vuelves a hacer la seña, sí se dice otra vez',()=>{
  const s=S[0],T=S.slice(1),a=stream(s.observations),last=a.at(-1),pause=[];
  for(let k=1;k<=10;k++)pause.push({...clone(last),time:last.time+k*66});
  const b=stream(s.observations).map(o=>({...o,time:o.time+pause.at(-1).time+66}));
  assert.deepEqual(run([...a,...pause,...b],T).map(x=>x.label),['HOLA','HOLA']);
});
