import test from 'node:test';
import assert from 'node:assert/strict';
import {handFeature,classify,HoldToType,serialize,deserialize,LETTERS} from '../fingerspell-core.js';

// Mano sintética: cada dedo extendido (1) o doblado (0).
function hand(fingers,{rot=0,scale=1,dx=.5,dy=.6,noise=0,seed=1}={}){
  let s=seed;const rnd=()=>{s=(s*16807)%2147483647;return (s/2147483647-.5)*2*noise};
  const pts=[{x:0,y:0,z:0}];
  const bases=[[-.35,-.25],[-.18,-.9],[0,-.95],[.17,-.9],[.32,-.8]];
  fingers.forEach((ext,f)=>{
    const [bx,by]=bases[f];
    for(let j=1;j<=4;j++){
      const t=j/4,len=ext?1:.35;
      pts.push({x:bx*(f?1:1+t)+(ext?0:.15*t),y:by*(f?.55+.45*t*len*(ext?1:-.2):t),z:ext?0:-.2*t});
    }
  });
  // reordenar como MediaPipe: 0 muñeca, 1-4 pulgar, 5-8 índice... ya está en ese orden. El 9 debe ser la base del medio.
  const c=Math.cos(rot),sn=Math.sin(rot);
  return pts.map(p=>({x:dx+scale*.2*(p.x*c-p.y*sn)+rnd()*.01,y:dy+scale*.2*(p.x*sn+p.y*c)+rnd()*.01,z:p.z*scale*.2+rnd()*.01}));
}
const SHAPES={A:[1,0,0,0,0],B:[0,1,1,1,1],D:[0,1,0,0,0],V:[0,1,1,0,0],Y:[1,0,0,0,1]};

function train(){
  const ex=[];let seed=7;
  for(const [label,f] of Object.entries(SHAPES))
    for(let i=0;i<80;i++)ex.push({label,vec:handFeature(hand(f,{rot:(i%9-4)*.06,scale:.7+(i%5)*.15,noise:1,seed:seed++}))});
  return ex;
}

test('el vector no depende de la posición ni del tamaño de la mano',()=>{
  const a=handFeature(hand(SHAPES.V,{dx:.3,scale:.6})),b=handFeature(hand(SHAPES.V,{dx:.7,dy:.4,scale:1.4}));
  for(let i=0;i<63;i++)assert.ok(Math.abs(a[i]-b[i])<1e-4);
});

test('mano izquierda reflejada = mano derecha',()=>{
  const r=hand(SHAPES.D),l=r.map(p=>({x:1-p.x,y:p.y,z:p.z}));
  const a=handFeature(r),b=handFeature(l,{mirror:true});
  for(let i=0;i<63;i++)assert.ok(Math.abs(a[i]-b[i])<1e-4);
});

test('reconoce cada letra con ruido, giro y tamaño nuevos',()=>{
  const ex=train();let ok=0,total=0;
  for(const [label,f] of Object.entries(SHAPES))
    for(let i=0;i<20;i++){total++;const r=classify(handFeature(hand(f,{rot:(i%7-3)*.07,scale:.8+(i%4)*.2,noise:1,seed:5000+i})),ex);if(r.label===label)ok++;else assert.notEqual(r.label!==null&&r.label!==label,true,`confundió ${label} con ${r.label}`)}
  assert.ok(ok/total>=.95,`acierto ${ok}/${total}`);
});

test('no inventa letra para una forma que no aprendió',()=>{
  const ex=train();
  const r=classify(handFeature(hand([1,1,1,1,1],{noise:1,seed:99})),ex,{maxDistance:.5});
  assert.equal(r.label,null);
});

test('mantener escribe una vez; repetir exige cambiar o bajar la mano',()=>{
  const h=new HoldToType({holdMs:800});
  assert.equal(h.push('A',0).typed,null);
  assert.equal(h.push('A',500).typed,null);
  assert.equal(h.push('A',800).typed,'A');
  assert.equal(h.push('A',2000).typed,null);
  h.push(null,2100);h.push('A',2200);
  assert.equal(h.push('A',3000).typed,'A');
  h.push('B',3100);assert.equal(h.push('B',3900).typed,'B');
});

test('respaldo: guardar y cargar conserva los datos',()=>{
  const ex=train().slice(0,10),back=deserialize(JSON.parse(JSON.stringify(serialize(ex))));
  assert.equal(back.length,10);assert.equal(back[3].label,ex[3].label);
  assert.ok(Math.abs(back[3].vec[20]-ex[3].vec[20])<1e-3);
  assert.throws(()=>deserialize({kind:'otra'}));
});

test('el alfabeto incluye letras propias del español',()=>{
  for(const l of ['Ñ','LL','RR'])assert.ok(LETTERS.includes(l));
});
