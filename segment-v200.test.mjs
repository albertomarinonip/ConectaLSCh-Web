import test from 'node:test';
import assert from 'node:assert/strict';
import {MotionEventSegmenter} from '../motion-event.js';
import {SignGate} from '../recognition-state.js';
import {feature} from '../recognition-math.js';
const hand=(x,y)=>Array.from({length:21},(_,i)=>({x:x+(i%4)*.012,y:y-Math.floor(i/4)*.012,z:i*.0008}));
const push=(m,t,h,extra={})=>{const hands=h?[h]:[];return m.push({feature:h?feature({landmarks:hands}):null,hands,time:t,aspectRatio:4/3,multimodal:h?{slots:[null,h],...extra}:null})};

test('la seña termina al bajar las manos fuera de la cámara, sin incluir la bajada',()=>{
  const m=new MotionEventSegmenter();let t=0,out;
  for(let i=0;i<4;i++){push(m,t,hand(.3,.45));t+=60}
  for(let i=0;i<14;i++){push(m,t,hand(.3+.1*Math.sin(i*.9),.45));t+=60}   // la seña
  for(let i=1;i<=5;i++){push(m,t,hand(.3,.45+.09*i));t+=60}              // bajar
  for(let i=0;i<6&&!out?.completed;i++){out=push(m,t,null);t+=60}
  assert.ok(out.completed,'debe completar');assert.equal(out.completed.reason,'lowered');
  assert.ok(Math.max(...out.completed.frames.map(f=>f.multimodal.slots[1][0].y))<.6,'la bajada se recorta');
});
test('si la mano se pierde de lado en medio del movimiento, no se completa',()=>{
  const m=new MotionEventSegmenter();let t=0;
  for(let i=0;i<4;i++){push(m,t,hand(.4,.45));t+=60}
  for(let i=0;i<10;i++){push(m,t,hand(.4+i*.03,.45));t+=60}
  for(let i=0;i<4;i++){const out=push(m,t,null);t+=60;assert.equal(out.completed,null)}
});
test('un salto aislado del detector no impide terminar la seña',()=>{
  const m=new MotionEventSegmenter();let t=0,done=null;
  for(let i=0;i<4;i++){push(m,t,hand(.3,.45));t+=60}
  for(let i=0;i<12;i++){push(m,t,hand(.3+.1*Math.sin(i*.9),.45));t+=60}
  const end=hand(.3+.1*Math.sin(11*.9),.45);
  for(let i=0;i<10&&!done;i++){const h=i===2?hand(end[0].x+.02,.45):end;const out=push(m,t,h);t+=60;if(out.completed)done=out.completed}
  assert.ok(done,'debe completar aunque haya un salto');assert.equal(done.reason,'settled');
});
test('los fotogramas mantenidos por predicción al final no forman parte de la seña',()=>{
  const m=new MotionEventSegmenter();let t=0;
  for(let i=0;i<4;i++){push(m,t,hand(.3,.45));t+=60}
  for(let i=0;i<14;i++){push(m,t,hand(.3+.1*Math.sin(i*.9),.45));t+=60}
  for(let i=1;i<=4;i++){push(m,t,hand(.3,.45+.09*i));t+=60}
  for(let i=1;i<=4;i++){push(m,t,hand(.3,.81+.005*i),{recovered:true});t+=60}
  let out=null;for(let i=0;i<6&&!out?.completed;i++){out=push(m,t,null);t+=60}
  assert.ok(out.completed);assert.ok(out.completed.frames.every(f=>!f.multimodal.recovered));
});
test('una seña completa que termina sin manos se dice una sola vez',()=>{
  const g=new SignGate(),match={kind:'candidate',label:'HOLA',dynamic:true,eventComplete:true,eventId:'e1'};
  assert.equal(g.step({now:0,hands:false,pose:null,match}).speak,true);
  for(let t=60;t<2000;t+=60)assert.notEqual(g.step({now:t,hands:false,pose:null,match:t<200?match:{kind:'waiting'}}).speak,true);
  assert.equal(g.step({now:2100,hands:false,pose:null,match:{...match,eventId:'e2'}}).speak,true,'otro evento sí');
});
