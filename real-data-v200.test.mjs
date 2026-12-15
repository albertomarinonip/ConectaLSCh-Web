// Pruebas con las 18 grabaciones reales (HOLA y GRACIAS, una persona, una sesión: audit/dataset-original.json).
// Cada grabación se compara SIN usarse a sí misma como ejemplo. No es una medida general de precisión.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {matchSign} from '../sign-matcher.js';
import {matchPersonalWindow} from '../temporal-multimodal.js';
import {MotionEventSegmenter} from '../motion-event.js';
import {SignGate} from '../recognition-state.js';
import {testMySigns} from '../self-test.js';
const S=JSON.parse(fs.readFileSync(new URL('../audit/dataset-original.json',import.meta.url),'utf8').replace(/^﻿/,'')).samples;
const clone=o=>JSON.parse(JSON.stringify(o));

test('cada grabación se reconoce con las otras 17, sin confundir HOLA con GRACIAS',()=>{
  let ok=0;
  S.forEach((s,i)=>{const r=matchSign(s.observations,S.filter((_,j)=>j!==i),{eventComplete:true});
    if(r.kind==='candidate')assert.equal(r.label,s.label,`grabación ${i}`);if(r.kind==='candidate')ok++});
  assert.equal(ok,18);
});
test('sin ejemplos de su seña, ninguna grabación se acepta como la otra seña',()=>{
  S.forEach((s,i)=>assert.notEqual(matchSign(s.observations,S.filter(x=>x.label!==s.label),{eventComplete:true}).kind,'candidate',`grabación ${i}`));
});
test('una postura quieta o un movimiento de solo subir y bajar no se aceptan',()=>{
  S.forEach((s,i)=>{
    const f=s.observations[0],still=s.observations.map(o=>({...clone(f),time:o.time}));
    const updown=s.observations.map((o,k,a)=>{const c=clone(f);c.time=o.time;const dy=.25*Math.sin(Math.PI*k/(a.length-1));for(const h of c.slots)if(h)for(const p of h)p.y-=dy;return c});
    const T=S.filter((_,j)=>j!==i);
    assert.notEqual(matchSign(still,T,{eventComplete:true}).kind,'candidate');
    assert.notEqual(matchSign(updown,T,{eventComplete:true}).kind,'candidate');
  });
});
test('tolera más lento, más rápido, más lejos, temblor y bajar las manos al final',()=>{
  const variants=[os=>os.map(o=>({...o,time:o.time*1.5})),os=>os.map(o=>({...o,time:o.time*.7})),
    os=>os.map(o=>{const c=clone(o),sc=.8;const z=p=>{if(p){p.x=.5+(p.x-.5)*sc;p.y=.5+(p.y-.5)*sc}};for(const h of c.slots)if(h)h.forEach(z);Object.values(c.pose?.points||{}).forEach(z);Object.values(c.face?.points||{}).forEach(z);return c}),
    os=>{const out=os.slice(),last=os.at(-1);for(let k=1;k<=5;k++){const o=clone(last);o.time=last.time+k*66;for(const h of o.slots)if(h)for(const p of h)p.y+=.07*k;out.push(o)}return out}];
  for(const v of variants)S.forEach((s,i)=>{const r=matchSign(v(s.observations),S.filter((_,j)=>j!==i),{eventComplete:true});assert.equal(r.kind,'candidate');assert.equal(r.label,s.label)});
});
function live(s,ending){
  let seed=11;const rnd=()=>{seed=(seed*16807)%2147483647;return seed/2147483647-.5};
  const jit=o=>{const c=clone(o);for(const h of c.slots)if(h)for(const p of h){p.x+=rnd()*.002;p.y+=rnd()*.002}return c};
  const os=s.observations,first=os[0],last=os.at(-1),out=[];let t=0;
  for(let k=0;k<8;k++){out.push({...jit(first),time:t});t+=66}
  for(const o of os)out.push({...o,time:t+o.time});t+=last.time+66;
  if(ending==='quieto')for(let k=0;k<10;k++){out.push({...jit(last),time:t});t+=66}
  if(ending==='bajar'){for(let k=1;k<=6;k++){const c=jit(last);for(const h of c.slots)if(h)for(const p of h)p.y+=.06*k;c.time=t;out.push(c);t+=66}
    for(let k=0;k<6;k++){out.push({slots:[null,null],time:t,none:true});t+=66}}
  return out;
}
for(const ending of ['quieto','bajar'])test(`en vivo (simulado), terminando con las manos ${ending==='quieto'?'quietas':'bajando fuera de la cámara'}: dice la seña correcta una vez`,()=>{
  S.forEach((s,i)=>{
    const T=S.filter((_,j)=>j!==i),seg=new MotionEventSegmenter(),gate=new SignGate(),said=[];
    for(const o of live(s,ending)){
      const hands=o.none?[]:o.slots.filter(Boolean),f=hands.length?Array(126).fill(.1):null;
      const ev=seg.push({time:o.time,feature:f,hands,multimodal:o.none?null:o,aspectRatio:o.aspectRatio});
      let match={kind:'waiting'};
      if(ev.completed){match=matchPersonalWindow([],[],T,o.aspectRatio,[],{eventComplete:true,observations:ev.completed.frames.map(x=>x.multimodal)});match.eventId=ev.completed.id}
      const out=gate.step({now:o.time,hands:!!f,pose:f,match});if(out.speak)said.push(out.label);
    }
    assert.deepEqual(said,[s.label],`grabación ${i}`);
  });
});
test('«Probar mis señas» con estas grabaciones: 18 de 18, sin confusiones',async()=>{
  const r=await testMySigns(S);
  assert.equal(r.total,18);assert.equal(r.ok,18);assert.equal(r.confusions,0);
});
