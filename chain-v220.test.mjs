// v2.2: señas seguidas sin pausa, con las 18 grabaciones reales (HOLA y GRACIAS).
// Mismo camino que app.js: detector de inicio/fin + reconocimiento temprano encadenado + resto al final.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {MotionEventSegmenter,SEGMENT} from '../motion-event.js';
import {matchPersonalWindow} from '../temporal-multimodal.js';
import {EarlyRecognizer} from '../early-recognition.js';
import {SentenceBuilder} from '../sentence.js';
const S=JSON.parse(fs.readFileSync(new URL('../audit/dataset-original.json',import.meta.url),'utf8').replace(/^﻿/,'')).samples;
const clone=o=>JSON.parse(JSON.stringify(o));
const H=S.map((s,i)=>s.label==='HOLA'?i:-1).filter(i=>i>=0),G=S.map((s,i)=>s.label==='GRACIAS'?i:-1).filter(i=>i>=0);
function lerp(a,b,t){
  if(typeof a==='number'&&typeof b==='number')return a+(b-a)*t;
  if(Array.isArray(a)&&Array.isArray(b)&&a.length===b.length)return a.map((x,i)=>lerp(x,b[i],t));
  if(a&&b&&typeof a==='object'&&typeof b==='object'&&!Array.isArray(a)&&!Array.isArray(b)){const o={};for(const k of Object.keys(a))o[k]=k in b?lerp(a[k],b[k],t):a[k];return o}
  return t<.5?clone(a):clone(b);
}
// Reposo, las señas una tras otra (transición de 130 ms, sin pausa) y luego quieto.
function chain(seqs,hold=0){
  let seed=3;const rnd=()=>{seed=(seed*16807)%2147483647;return seed/2147483647-.5};
  const jit=o=>{const c=clone(o);for(const h of c.slots)if(h)for(const p of h){p.x+=rnd()*.002;p.y+=rnd()*.002}return c};
  const out=[];let t=0;
  for(let k=0;k<8;k++){out.push({...jit(seqs[0][0]),time:t});t+=66}
  seqs.forEach((os,q)=>{
    if(q>0){const prev=seqs[q-1].at(-1);for(let h=0;h<hold;h+=66){out.push({...jit(prev),time:t});t+=66}
      for(let k=1;k<=2;k++){out.push({...lerp(prev,os[0],k/3),time:t});t+=66}}
    const base=t;for(const o of os)out.push({...o,time:base+o.time});t=base+os.at(-1).time+66;
  });
  for(let k=0;k<12;k++){out.push({...jit(seqs.at(-1).at(-1)),time:t});t+=66}
  return out;
}
function run(frames,T){
  const seg=new MotionEventSegmenter(),early=new EarlyRecognizer(),said=[];
  for(const o of frames){
    const hands=o.slots.filter(Boolean),f=hands.length?Array(126).fill(.1):null;
    const start=seg.startedAt,moving=seg.state==='MOVING';
    const ev=seg.push({time:o.time,feature:f,hands,multimodal:o,aspectRatio:o.aspectRatio});
    const cmp=(obs,{label=null,spot=false}={})=>matchPersonalWindow([],[],label?T.filter(t=>t.label===label):T,o.aspectRatio,[],{eventComplete:true,observations:obs,spot});
    if(seg.state==='MOVING'){const m=early.step(seg,o.time,cmp);if(m)said.push(m.label)}
    if(ev.completed){
      const all=ev.completed.frames,rest=early.remainder(all);
      if(rest){const m=cmp(rest.map(x=>x.multimodal),{spot:rest!==all});if(m.kind==='candidate'&&!(rest!==all&&m.label===early.current))said.push(m.label)}
    }
    if(ev.aborted&&moving)early.ended(start,/final estable/.test(ev.aborted)?'timeout':'other',o.time);
  }
  return said;
}
const pairs=[];for(const i of H)for(const j of G)if((i+j)%3===0)pairs.push([i,j]);

test('dos señas seguidas sin pausa: se reconocen las dos, en orden',()=>{
  for(const [i,j] of pairs){
    const T=S.filter((_,k)=>k!==i&&k!==j);
    assert.deepEqual(run(chain([S[i].observations,S[j].observations]),T),['HOLA','GRACIAS'],`HOLA ${i} → GRACIAS ${j}`);
    assert.deepEqual(run(chain([S[j].observations,S[i].observations]),T),['GRACIAS','HOLA'],`GRACIAS ${j} → HOLA ${i}`);
  }
});
test('tres señas seguidas sin pausa (más de 4,5 s de movimiento): las tres',()=>{
  for(const [i,j] of pairs.slice(0,6)){
    const T=S.filter((_,k)=>k!==i&&k!==j),frames=chain([S[i].observations,S[j].observations,S[i].observations]);
    assert.ok(frames.at(-1).time>SEGMENT.timeoutMs,'dura más que el límite de una seña');
    assert.deepEqual(run(frames,T),['HOLA','GRACIAS','HOLA'],`${i},${j},${i}`);
  }
});
test('una seña que no está grabada en medio no bloquea la siguiente',()=>{
  let ok=0;
  for(const [i,j] of pairs){
    const T=S.filter((s,k)=>k!==i&&s.label!=='GRACIAS');
    if(run(chain([S[j].observations,S[i].observations]),T).join()==='HOLA')ok++;
  }
  // Antes de v2.2 la seña siguiente se perdía casi siempre que no había pausa; ahora ~9 de cada 10 (25/27).
  assert.ok(ok>=Math.floor(pairs.length*.85),`${ok}/${pairs.length}`);
});
test('la frase completa sale una sola vez, al terminar',()=>{
  const [i,j]=pairs[0],T=S.filter((_,k)=>k!==i&&k!==j),s=new SentenceBuilder();
  for(const label of run(chain([S[i].observations,S[j].observations]),T))s.add(label,null,0);
  assert.equal(s.close().speech,'Hola, gracias.');
});
test('el límite de 4,5 s se renueva con cada seña reconocida, hasta 15 s',()=>{
  const seg=new MotionEventSegmenter(),hand=x=>Array.from({length:21},(_,i)=>({x:x+(i%4)*.01,y:.4-Math.floor(i/4)*.01,z:0}));
  const push=t=>{const x=.4+.08*Math.sin(t/120),h=hand(x);return seg.push({time:t,feature:Array(126).fill(.1),hands:[h],multimodal:{slots:[null,h]},aspectRatio:1})};
  let t=0,r;for(;t<1000;t+=33)r=push(t);
  assert.equal(seg.state,'MOVING');
  for(;t<SEGMENT.maxEventMs+2000;t+=33){if(t%1000<33)seg.extend(t);r=push(t);if(r.aborted)break}
  assert.ok(t>=SEGMENT.maxEventMs-100,'sigue mientras se reconocen señas');
  assert.match(r.aborted,/final estable/,'pero no más de 15 s');
  // Sin señas reconocidas, se corta a los 4,5 s como antes.
  seg.reset();t=0;for(;t<8000;t+=33){r=push(t);if(r.aborted)break}
  assert.ok(t>=SEGMENT.timeoutMs&&t<SEGMENT.timeoutMs+600,String(t));
});
