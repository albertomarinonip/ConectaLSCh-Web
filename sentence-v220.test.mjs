import test from 'node:test';
import assert from 'node:assert/strict';
import {composeSentence,SentenceBuilder} from '../sentence.js';
const say=(...items)=>composeSentence(items.map(x=>typeof x==='string'?{label:x}:x));

test('saludo + pregunta: «Hola, ¿cómo estás?»',()=>{
  assert.deepEqual(say('HOLA','CÓMO ESTÁS'),{text:'Hola, ¿cómo estás?',speech:'Hola, ¿cómo estás?'});
});
test('con sonrisa en el saludo: «¡Hola! ¿Cómo estás?»',()=>{
  assert.deepEqual(say({label:'HOLA',tone:'smile'},'CÓMO ESTÁS'),{text:'¡Hola! ¿Cómo estás? 😊',speech:'¡Hola! ¿Cómo estás?'});
});
test('una sola seña',()=>{
  assert.equal(say('HOLA').text,'Hola.');
  assert.equal(say({label:'GRACIAS',tone:'smile'}).text,'¡Gracias! 😊');
  assert.equal(say('¿CÓMO ESTÁS?').text,'¿Cómo estás?');
});
test('palabras de pregunta: llevan tilde y signos de pregunta, aunque el nombre de la seña no los tenga',()=>{
  assert.equal(say('COMO ESTAS').text,'¿Cómo estas?');
  assert.equal(say('BAÑO','DONDE').text,'¿Baño dónde?');
  assert.equal(say('POR QUE').text,'¿Por qué?');
});
test('cejas arriba convierten la frase en pregunta (sí/no)',()=>{
  assert.equal(say({label:'TÚ',tone:'question'},{label:'SORDO',tone:'question'}).text,'¿Tú sordo?');
});
test('NO no se separa con coma: «No entiendo» no es «No, entiendo»',()=>{
  assert.equal(say('NO','ENTIENDO').text,'No entiendo.');
});
test('varios saludos seguidos y fórmulas de cortesía',()=>{
  assert.equal(say('HOLA','BUENOS DÍAS').text,'Hola, buenos días.');
  assert.equal(say('POR FAVOR','AGUA').text,'Por favor, agua.');
});
test('la frase se cierra tras 2 s sin señas y sin movimiento',()=>{
  const s=new SentenceBuilder();
  s.add('HOLA','smile',1000);s.add('CÓMO ESTÁS',null,2200);
  assert.equal(s.shouldClose(3900,false),false,'todavía no pasan 2 s');
  assert.equal(s.shouldClose(4300,false),true);
  assert.equal(s.close().text,'¡Hola! ¿Cómo estás? 😊');
  assert.equal(s.open,false);assert.equal(s.shouldClose(9999,false),false);
});
test('los 2 s se cuentan desde que paras de moverte, no desde que se reconoció la seña',()=>{
  // GRACIAS largo: se reconoce a los 3/4 (1000 ms) y el movimiento sigue hasta 2600 ms.
  const s=new SentenceBuilder();
  s.add('GRACIAS',null,1000);
  for(let t=1000;t<=2600;t+=100)assert.equal(s.shouldClose(t,true),false,'hay un movimiento en curso');
  assert.equal(s.shouldClose(3100,false),false,'pausa corta entre señas: la frase sigue abierta');
  s.add('HOLA',null,3900);
  assert.equal(s.shouldClose(5800,false),false);
  assert.equal(s.shouldClose(5900,false),true);
  assert.equal(s.close().text,'Gracias, hola.');
});

test('la misma seña dos veces seguidas cuenta una vez',()=>{
  const s=new SentenceBuilder();
  s.add('HOLA',null,0);s.add('HOLA','smile',900);s.add('CÓMO ESTÁS',null,1800);
  assert.equal(s.current().text,'¡Hola! ¿Cómo estás? 😊');
  assert.equal(s.close().speech,'¡Hola! ¿Cómo estás?');
  const g=new SentenceBuilder();g.add('GRACIAS',null,0);g.add('GRACIAS',null,700);
  assert.equal(g.close().text,'Gracias.');
});
