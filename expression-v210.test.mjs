import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {ExpressionReader,withTone} from '../face-expression.js';
const S=JSON.parse(fs.readFileSync(new URL('../audit/dataset-original.json',import.meta.url),'utf8').replace(/^﻿/,'')).samples;

test('en tus grabaciones: sonríes al hacer HOLA y casi nunca al hacer GRACIAS',()=>{
  const tone=s=>new ExpressionReader().toneOf(s.observations);
  assert.equal(S.filter(s=>s.label==='HOLA').filter(s=>tone(s)==='smile').length,9);
  assert.ok(S.filter(s=>s.label==='GRACIAS').filter(s=>tone(s)==='neutral').length>=7);
  assert.equal(S.filter(s=>tone(s)==='question').length,0,'nunca pregunta');
});
test('cejas que el detector siempre ve "bajas" no cuentan como expresión',()=>{
  const r=new ExpressionReader(),face={browDownLeft:.86,browDownRight:.86,mouthSmileLeft:0,mouthSmileRight:0};
  for(let t=0;t<3000;t+=66)r.push(face,t);
  assert.equal(r.read(face),'neutral');
});
test('cejas arriba = pregunta (gana sobre la sonrisa); sonrisa = exclamación',()=>{
  const r=new ExpressionReader();
  for(let t=0;t<3000;t+=66)r.push({browInnerUp:.02,mouthSmileLeft:.05,mouthSmileRight:.05},t);
  assert.equal(r.read({browInnerUp:.6,mouthSmileLeft:.7,mouthSmileRight:.7}),'question');
  assert.equal(r.read({browInnerUp:.03,mouthSmileLeft:.7,mouthSmileRight:.6}),'smile');
  const os=t=>Array.from({length:10},(_,i)=>({expression:i<6?t:{browInnerUp:0}}));
  assert.equal(r.toneOf(os({browInnerUp:.7})),'question');
  assert.equal(r.toneOf([{expression:null}]),null);
});
test('el texto y la voz llevan el tono',()=>{
  assert.deepEqual(withTone('HOLA','smile'),{text:'¡HOLA! 😊',speech:'¡Hola!'});
  assert.deepEqual(withTone('HOLA','question'),{text:'¿HOLA? 🤨',speech:'¿Hola?'});
  assert.deepEqual(withTone('HOLA','neutral'),{text:'HOLA',speech:'Hola'});
  assert.deepEqual(withTone('HOLA',null),{text:'HOLA',speech:'Hola'});
});
