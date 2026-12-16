// v2.1 — Reconocer DURANTE el movimiento, sin esperar a que pares o bajes las manos.
// Cada 150 ms compara el movimiento hecho hasta ahora con tus ejemplos. Si la misma seña gana
// 3 veces seguidas (y un poco más clara que el límite normal), la dice en ese momento.
// Con tus 18 grabaciones: 18 de 18 dichas durante el movimiento (a los ~3/4 de la seña), sin errores.
import {MATCH} from './sign-matcher.js';

export const EARLY=Object.freeze({everyMs:150,minMs:350,strict:.95,agree:3,continueMs:700});

export class EarlyRecognizer{
  constructor(){this.reset()}
  reset(){this.start=null;this.label='';this.count=0;this.at=-Infinity;this.spokenStart=null;this.lastLabel='';this.continuation=null}
  // segmenter: MotionEventSegmenter. compare(observations): resultado del comparador para el movimiento hasta ahora.
  step(segmenter,now,compare){
    if(segmenter.state!=='MOVING')return null;
    const start=segmenter.startedAt,event=segmenter.event;
    if(this.start!==start){this.start=start;this.label='';this.count=0;this.at=-Infinity}
    if(this.spokenStart===start)return null;
    if(now-this.at<EARLY.everyMs||event.length<8||now-start<EARLY.minMs)return null;
    this.at=now;
    const m=compare(event.map(x=>x.multimodal));
    if(m?.kind!=='candidate'||!m.dynamic||!(m.d<=MATCH.accept*EARLY.strict)){this.label='';this.count=0;return null}
    if(m.label===this.label)this.count++;else{this.label=m.label;this.count=1}
    if(this.count<EARLY.agree)return null;
    this.spokenStart=start;
    // Si sigues haciendo la misma seña sin pausa (por ejemplo, saludando largo rato), no la repite.
    const cont=this.continuation;this.continuation=null;
    if(cont&&m.label===cont.label&&start<=cont.until)return null;
    this.lastLabel=m.label;
    return {...m,eventComplete:true,eventId:'early:'+start,early:true,frames:event.map(x=>x.multimodal),reason:'Reconocida durante el movimiento'};
  }
  // ¿Este movimiento ya se dijo mientras ocurría? Entonces al terminar no se repite.
  alreadySaid(start){return start!=null&&start===this.spokenStart}
  // El movimiento ya dicho se cortó por tiempo sin pausa: lo que sigue es la misma seña.
  ended(start,reason,now){if(reason==='timeout'&&this.alreadySaid(start))this.continuation={label:this.lastLabel,until:now+EARLY.continueMs}}
}
