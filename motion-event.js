import {handShape,handScale} from './multimodal-frame.js';
// Detect each hand's activity separately. Opposing movements must not cancel.
// v2.0: (1) la quietud final se mide con la mediana de los últimos 3 fotogramas, para que el
// temblor normal del detector no impida terminar la seña; (2) una seña también termina cuando
// las manos bajan y salen de la cámara (el final natural), recortando la bajada.
export const SEGMENT=Object.freeze({startActivity:.04,quietActivity:.022,quietMs:200,minDurationMs:260,minFrames:8,
  missingToleranceMs:120,timeoutMs:4500,exitMinDurationMs:400,exitDescent:.8,exitBottom:.86,maxTrim:.4,maxEventMs:15000});
const slotsOf=o=>o?.multimodal?.slots||o?.hands||[];
export class MotionEventSegmenter {
  constructor(){this.reset()}
  reset(){this.state='READY';this.pre=[];this.event=[];this.prev=null;this.activeCount=0;this.activeSince=null;this.quietSince=null;this.startedAt=0;this.lastActivity=0;this.missingSince=null;this.recent=[];this.aliveFrom=0}
  // v2.2: en una frase sin pausas, cada seña reconocida renueva el límite de 4,5 s
  // (el límite cuenta desde la última seña, hasta un máximo de 15 s por movimiento).
  extend(time){if(this.state==='MOVING')this.aliveFrom=Math.max(this.aliveFrom,time)}
  _activity(obs,aspect){
    if(!this.prev)return 0;
    const dt=obs.time-this.prev.time;if(dt<=0)return 0;
    const a=this.prev.multimodal?.slots||this.prev.hands,b=obs.multimodal?.slots||obs.hands;
    let activity=0;
    for(let i=0;i<2;i++){
      const x=a[i],y=b[i];if(!x||!y)continue;
      const scale=Math.max(.02,(handScale(x,aspect)+handScale(y,aspect))/2);
      const travel=Math.hypot((y[0].x-x[0].x)*aspect,y[0].y-x[0].y)/scale;
      const sx=handShape(x,aspect),sy=handShape(y,aspect);
      const shape=Math.sqrt(sx.reduce((s,v,j)=>s+(v-sy[j])**2,0)/sx.length);
      const fingerChange=Math.max(...[4,8,12,16,20].map(j=>Math.hypot(sx[j*3]-sy[j*3],sx[j*3+1]-sy[j*3+1],sx[j*3+2]-sy[j*3+2])));
      activity=Math.max(activity,(travel+Math.min(fingerChange,.45)*.35+Math.min(shape,.35)*.2)*50/Math.max(25,dt));
    }return activity;
  }
  // Las manos salieron de la cámara después de un movimiento completo: ¿fue bajando (descanso)?
  _exitCompletion(){
    // Los últimos fotogramas "mantenidos" por predicción (mano ya perdida) no son parte de la seña.
    let ev=this.event;while(ev.length&&ev.at(-1).multimodal?.recovered)ev=ev.slice(0,-1);
    if(ev.length<SEGMENT.minFrames||ev.at(-1).time-this.startedAt<SEGMENT.exitMinDurationMs)return null;
    let exitSlot=-1;
    for(let k=0;k<2;k++){
      const seen=ev.filter(o=>slotsOf(o)[k]);if(seen.length<4)continue;
      const last=slotsOf(seen.at(-1))[k],recent=seen.slice(-6).map(o=>slotsOf(o)[k][0].y);
      const scale=Math.max(.02,handScale(last,1));
      if(seen.at(-1)!==ev.at(-1))continue;
      if(last[0].y>=SEGMENT.exitBottom||(last[0].y-Math.min(...recent))/scale>=SEGMENT.exitDescent){exitSlot=k;break}
    }
    if(exitSlot<0)return null;
    // Recortar la bajada rápida final (no es parte de la seña).
    let cut=ev.length-1;const minKeep=Math.ceil(ev.length*(1-SEGMENT.maxTrim));
    while(cut>minKeep){
      const a=slotsOf(ev[cut-1])[exitSlot],b=slotsOf(ev[cut])[exitSlot];if(!a||!b)break;
      const scale=Math.max(.02,handScale(a,1));
      if((b[0].y-a[0].y)/scale<.25)break;
      cut--;
    }
    const frames=ev.slice(0,cut+1);
    if(frames.length<SEGMENT.minFrames||frames.at(-1).time-frames[0].time<SEGMENT.minDurationMs)return null;
    return {reason:'lowered',frames,id:frames[0].time+':'+frames.at(-1).time};
  }
  push({feature,hands,time,aspectRatio=1,visual=null,multimodal=null}){
    if(this.prev && (time<=this.prev.time||time-this.prev.time>350)){
      const wasMoving=this.state==='MOVING';this.reset();
      if(wasMoving)return {state:'READY',completed:null,activity:0,aborted:'Interrupción de fotogramas'};
    }
    if(!feature||!hands?.length){
      this.missingSince??=time;
      if(this.state==='MOVING' && time-this.missingSince<=SEGMENT.missingToleranceMs)return {state:'MOVING',completed:null,activity:0};
      const wasMoving=this.state==='MOVING';
      const exit=wasMoving?this._exitCompletion():null;
      this.reset();
      if(exit)return {state:'COMPLETE',completed:exit,activity:0};
      return {state:'READY',completed:null,activity:0,aborted:wasMoving?'Se perdieron las manos durante la seña':null};
    }
    this.missingSince=null;
    const obs={feature:feature.slice(),hands:hands.map(h=>h.map(p=>({x:p.x,y:p.y,z:p.z}))),time,visual,multimodal};
    const activity=this._activity(obs,aspectRatio);this.lastActivity=activity;
    if(this.state==='READY'){
      this.pre.push(obs);
      // Preserve the lead-in by elapsed time across different camera frame rates.
      while(this.pre.length>1 && (time-this.pre[0].time>350 || this.pre.length>60))this.pre.shift();
      if(activity>=SEGMENT.startActivity){this.activeCount++;this.activeSince??=time}else{this.activeCount=0;this.activeSince=null}
      if(this.activeCount>=2 && time-this.activeSince>=50){this.state='MOVING';this.startedAt=this.pre[0].time;this.event=this.pre.slice();this.quietSince=null;this.recent=[]}
    }else{
      this.event.push(obs);
      this.recent.push(activity);if(this.recent.length>3)this.recent.shift();
      const smooth=[...this.recent].sort((a,b)=>a-b)[this.recent.length>>1];
      if(smooth<=SEGMENT.quietActivity)this.quietSince??=time;else this.quietSince=null;
      const duration=time-this.startedAt;
      if(duration>=SEGMENT.minDurationMs&&this.quietSince!==null&&time-this.quietSince>=SEGMENT.quietMs&&this.event.length>=SEGMENT.minFrames){
        const frames=this.event.slice(),completed={reason:'settled',frames,id:frames[0].time+':'+frames.at(-1).time};
        this.reset();this.prev=obs;return {state:'COMPLETE',activity,completed};
      }
      // A timeout is not evidence that a linguistic movement was completed.
      if(time-Math.max(this.startedAt,this.aliveFrom)>=SEGMENT.timeoutMs||duration>=SEGMENT.maxEventMs){this.reset();return {state:'READY',activity,completed:null,aborted:'La seña no tuvo un final estable'} }
    }
    this.prev=obs;return {state:this.state,completed:null,activity};
  }
}
