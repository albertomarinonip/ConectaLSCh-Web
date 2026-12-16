// v2.1 — Expresión de la cara mientras haces la seña.
// La cara no cambia la palabra, pero sí el tono: sonrisa → «¡Hola!», cejas arriba → «¿Hola?».
// Cada cara es distinta (por ejemplo, unas cejas que el detector siempre ve "bajas"), así que
// se compara con tu propia cara de los últimos 30 segundos y no con valores fijos.
export const EXPRESSION=Object.freeze({windowMs:30000,smile:.35,browsUp:.25,share:.35});
export const TONES=Object.freeze({
  smile:{emoji:'😊',label:'Sonrisa'},
  question:{emoji:'🤨',label:'Cejas arriba (pregunta)'},
  neutral:{emoji:'😐',label:'Normal'}
});
const avg=(a,b)=>((Number.isFinite(a)?a:0)+(Number.isFinite(b)?b:0))/2;
function signals(e){
  if(!e)return null;
  const smile=avg(e.mouthSmileLeft,e.mouthSmileRight);
  const up=Math.max(Number.isFinite(e.browInnerUp)?e.browInnerUp:0,avg(e.browOuterUpLeft,e.browOuterUpRight));
  return {smile,up};
}
function low(values){if(!values.length)return 0;const s=[...values].sort((a,b)=>a-b);return s[Math.floor(s.length*.1)]}

export class ExpressionReader{
  constructor(){this.reset()}
  reset(){this.history=[]}
  push(expression,now){
    const s=signals(expression);if(!s)return;
    this.history.push({t:now,...s});
    while(this.history.length&&now-this.history[0].t>EXPRESSION.windowMs)this.history.shift();
  }
  // Nivel base de tu cara (lo más bajo de los últimos 30 s): así una sonrisa se mide desde tu cara normal.
  base(){return {smile:low(this.history.map(h=>h.smile)),up:low(this.history.map(h=>h.up))}}
  read(expression,base=this.base()){
    const s=signals(expression);if(!s)return null;
    if(s.up-base.up>=EXPRESSION.browsUp)return 'question';
    if(s.smile-base.smile>=EXPRESSION.smile)return 'smile';
    return 'neutral';
  }
  // Tono de toda una seña: la expresión que aparece en al menos el 35 % de sus fotogramas.
  // Las cejas arriba (pregunta) son gramática en LSCh: ganan sobre la sonrisa.
  toneOf(observations){
    const base=this.base(),states=observations.map(o=>this.read(o?.expression,base)).filter(Boolean);
    if(!states.length)return null;
    const share=k=>states.filter(s=>s===k).length/states.length;
    if(share('question')>=EXPRESSION.share)return 'question';
    if(share('smile')>=EXPRESSION.share)return 'smile';
    return 'neutral';
  }
}

// Texto y voz con tono. La voz usa los signos para la entonación (pregunta o exclamación).
export function withTone(label,tone){
  const word=String(label||''),spoken=word.charAt(0)+word.slice(1).toLowerCase();
  if(tone==='question')return {text:`¿${word}? ${TONES.question.emoji}`,speech:`¿${spoken}?`};
  if(tone==='smile')return {text:`¡${word}! ${TONES.smile.emoji}`,speech:`¡${spoken}!`};
  return {text:word,speech:spoken};
}
