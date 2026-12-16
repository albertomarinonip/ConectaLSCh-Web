// v2.2 — Redacción: junta las señas seguidas en una frase en español.
// HOLA + CÓMO ESTÁS → «Hola, ¿cómo estás?» (con sonrisa en HOLA: «¡Hola! ¿Cómo estás?»).
// La frase termina cuando pasan 2 segundos sin señas nuevas y sin movimiento.
// Las palabras van en el orden en que se hacen las señas: la gramática de la LSCh no se reordena.
export const SENTENCE=Object.freeze({pauseMs:2000});

const plain=s=>String(s).normalize('NFD').replace(/[̀-ͯ]/g,'').toLowerCase();
// Saludos y fórmulas que van primero y separados: «Hola, …», «Gracias, …».
// (SÍ y NO no van aquí: «No entiendo» no es «No, entiendo».)
const GREETINGS=new Set(['hola','chao','adios','gracias','buenos dias','buenas tardes','buenas noches','perdon','disculpa','por favor','bienvenido','bienvenida']);
// Palabras de pregunta: llevan tilde y convierten la frase en pregunta.
const QUESTION={que:'qué',como:'cómo',donde:'dónde',cuando:'cuándo',cuanto:'cuánto',cuanta:'cuánta',cuantos:'cuántos',cuantas:'cuántas',quien:'quién',quienes:'quiénes',cual:'cuál',cuales:'cuáles'};

const clean=label=>String(label||'').replace(/[¿?¡!.,;:]/g,' ').replace(/\s+/g,' ').trim().toLowerCase();
const cap=s=>s.charAt(0).toUpperCase()+s.slice(1);
function hasQuestionWord(text){return plain(text).split(' ').some(w=>w in QUESTION)}
function accentQuestions(text){
  return text.split(' ').map(w=>QUESTION[plain(w)]||w).join(' ').replace(/\bpor qué\b/g,'por qué').replace(/\bpor que\b/g,'por qué');
}

// items: [{label,tone}] en orden. tone: 'smile' | 'question' | 'neutral' | null.
export function composeSentence(items){
  const words=items.map(it=>({text:clean(it.label),tone:it.tone||null})).filter(w=>w.text);
  if(!words.length)return {text:'',speech:''};
  let k=0;while(k<words.length&&GREETINGS.has(plain(words[k].text)))k++;
  const head=words.slice(0,k),body=words.slice(k);
  const smile=words.some(w=>w.tone==='smile');
  const headText=head.map(w=>w.text).join(', ');
  const headSmile=head.some(w=>w.tone==='smile');
  let bodyText=body.map(w=>w.text).join(' ');
  const question=body.length?(hasQuestionWord(bodyText)||body.some(w=>w.tone==='question')):head.some(w=>w.tone==='question');
  const bodySmile=body.some(w=>w.tone==='smile');
  if(question)bodyText=accentQuestions(bodyText);
  let text;
  if(head.length&&body.length){
    const h=headSmile?`¡${cap(headText)}!`:`${cap(headText)},`;
    const b=question?`¿${headSmile?cap(bodyText):bodyText}?`:bodySmile?`¡${headSmile?cap(bodyText):bodyText}!`:`${headSmile?cap(bodyText):bodyText}.`;
    text=`${h} ${b}`;
  }else if(head.length){
    text=question?`¿${cap(headText)}?`:headSmile?`¡${cap(headText)}!`:`${cap(headText)}.`;
  }else{
    text=question?`¿${cap(bodyText)}?`:bodySmile?`¡${cap(bodyText)}!`:`${cap(bodyText)}.`;
  }
  return {text:smile?`${text} 😊`:text,speech:text};
}

export class SentenceBuilder{
  constructor({pauseMs=SENTENCE.pauseMs}={}){this.pauseMs=pauseMs;this.reset()}
  reset(){this.items=[];this.lastAt=0;this.movedAt=0}
  get open(){return this.items.length>0}
  // La misma seña dos veces seguidas (repetirla, o una pausa dentro de su movimiento) cuenta una vez.
  add(label,tone,now){
    const last=this.items.at(-1);
    if(last&&clean(last.label)===clean(label)){if(tone&&!last.tone)last.tone=tone}else this.items.push({label,tone});
    this.lastAt=now;return composeSentence(this.items);
  }
  current(){return composeSentence(this.items)}
  // La frase termina tras 2 s quieto: sin señas nuevas y sin movimiento. Los 2 s se cuentan desde
  // que paras (una seña larga puede reconocerse antes de terminar; su final no corta la frase).
  shouldClose(now,moving){
    if(moving)this.movedAt=now;
    return this.open&&!moving&&now-Math.max(this.lastAt,this.movedAt)>=this.pauseMs;
  }
  close(){const s=composeSentence(this.items);this.reset();return s}
}
