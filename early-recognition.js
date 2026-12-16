// v2.1 — Reconocer DURANTE el movimiento, sin esperar a que pares o bajes las manos.
// Cada 150 ms compara el movimiento hecho hasta ahora con tus ejemplos. Si la misma seña gana
// 3 veces seguidas (y un poco más clara que el límite normal), la dice en ese momento.
// Con tus 18 grabaciones: 18 de 18 dichas durante el movimiento (a los ~3/4 de la seña), sin errores.
//
// v2.2 — Señas encadenadas sin pausa (HOLA → CÓMO ESTÁS → …).
// Después de decir una seña, sigue su movimiento hasta que termina (el comparador dice dónde
// termina) y busca la siguiente seña desde ahí. Si al final queda un trozo sin decir, se compara
// ese trozo. La misma seña repetida sin pausa (saludar largo rato) se dice una sola vez.
import {MATCH} from './sign-matcher.js';

export const EARLY=Object.freeze({everyMs:150,minMs:350,strict:.95,agree:3,continueMs:700,restMinMs:350,trackRise:1.15,sameGapMs:1000});

const windowFrom=(event,from)=>{const out=[];for(const x of event)if(x.time>=from&&x.multimodal)out.push(x.multimodal);return out};
const spanOf=os=>os.length?os.at(-1).time-os[0].time:0;

export class EarlyRecognizer{
  constructor(){this.reset()}
  reset(){this.at=-Infinity;this.lastLabel='';this.continuation=null;this.newEvent(null)}
  newEvent(start){
    this.start=start;this.cursor=start;this.label='';this.count=0;
    this.said=0;            // señas reconocidas en este movimiento (dichas o calladas por repetición)
    this.current='';        // la última reconocida
    this.currentEnd=null;   // dónde termina su movimiento, según el comparador
    this.currentBest=Infinity; // su mejor parecido mientras se sigue
    this.tracking=false;    // ¿la última seña todavía podría estar ocurriendo?
  }
  // segmenter: MotionEventSegmenter. compare(observations, {label, spot}): resultado del comparador
  // (label: solo contra los ejemplos de esa seña; spot: buscar la seña al final de un movimiento largo).
  step(segmenter,now,compare){
    if(segmenter.state!=='MOVING')return null;
    const start=segmenter.startedAt,event=segmenter.event;
    if(this.start!==start)this.newEvent(start);
    if(now-this.at<EARLY.everyMs||event.length<8||now-start<EARLY.minMs)return null;
    if(this.tracking){
      // ¿Sigue siendo la misma seña? Mientras se parezca igual de bien, su final se mueve con ella.
      // Si el parecido empeora, el movimiento nuevo ya es otra seña (no se la "come").
      this.at=now;
      const m=compare(windowFrom(event,this.cursor),{label:this.current});
      if(m?.kind==='candidate'&&m.label===this.current&&Number.isFinite(m.endTime)&&m.d<=this.currentBest*EARLY.trackRise){
        this.currentBest=Math.min(this.currentBest,m.d);this.currentEnd=Math.max(this.currentEnd,m.endTime);segmenter.extend?.(now);return null;
      }
      // Ya terminó: la siguiente seña empieza donde terminó esta.
      this.tracking=false;this.cursor=this.currentEnd;this.label='';this.count=0;
      return null;
    }
    const win=windowFrom(event,this.cursor);
    if(win.length<8||spanOf(win)<EARLY.minMs)return null;
    this.at=now;
    const m=compare(win,{spot:true});
    if(m?.kind!=='candidate'||!m.dynamic||!(m.d<=MATCH.accept*EARLY.strict)){this.label='';this.count=0;return null}
    if(this.said&&m.label===this.current&&!(m.startTime-this.cursor>EARLY.sameGapMs)){
      // La misma seña otra vez, pegada a la anterior: es la misma seña que continúa (no se repite).
      this.label='';this.count=0;
      if(Number.isFinite(m.endTime))this.cursor=Math.max(this.cursor,m.endTime);
      segmenter.extend?.(now);return null;
    }
    if(m.label===this.label)this.count++;else{this.label=m.label;this.count=1}
    if(this.count<EARLY.agree)return null;
    const index=this.said++;segmenter.extend?.(now);
    if(Number.isFinite(m.startTime))this.cursor=Math.max(this.cursor,m.startTime);
    this.current=m.label;this.currentEnd=Number.isFinite(m.endTime)?Math.max(m.endTime,this.cursor):now;this.currentBest=m.d;this.tracking=true;this.label='';this.count=0;
    // Si sigues haciendo la misma seña después de un corte por tiempo (saludar largo rato), no la repite.
    if(index===0){const cont=this.continuation;this.continuation=null;if(cont&&m.label===cont.label&&start<=cont.until)return null}
    this.lastLabel=m.label;
    return {...m,eventComplete:true,eventId:`early:${start}:${index}`,early:true,frames:win,reason:'Reconocida durante el movimiento'};
  }
  // ¿En este movimiento ya se reconoció alguna seña mientras ocurría?
  alreadySaid(start){return start!=null&&start===this.start&&this.said>0}
  // Al terminar el movimiento: lo que falta comparar. Todo, si no se dijo nada; el trozo después
  // de la última seña dicha, si es suficientemente largo; o null si no queda nada.
  remainder(frames){
    if(!frames?.length)return null;
    if(!this.alreadySaid(frames[0].time))return frames;
    const from=this.tracking?this.currentEnd:this.cursor;
    const rest=frames.filter(x=>x.time>from);
    return rest.length>=8&&spanOf(rest)>=EARLY.restMinMs?rest:null;
  }
  // El movimiento ya dicho se cortó por tiempo sin pausa: lo que sigue es la misma seña.
  ended(start,reason,now){if(reason==='timeout'&&this.alreadySaid(start))this.continuation={label:this.current,until:now+EARLY.continueMs}}
}
