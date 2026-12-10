// Deletreo (alfabeto manual): lógica pura, sin cámara ni DOM, para poder probarla.
export const LETTERS=['A','B','C','D','E','F','G','H','I','J','K','L','LL','M','N','Ñ','O','P','Q','R','RR','S','T','U','V','W','X','Y','Z'];
export const DIM=63;

// 21 puntos → vector de 63 números: centrado en la muñeca, escalado por el tamaño de la palma.
// aspect = ancho/alto del video, para que la forma no se deforme en cámaras 16:9.
// La mano izquierda se refleja para que ambas manos produzcan la misma forma.
export function handFeature(landmarks,{mirror=false,aspect=1}={}){
  if(!Array.isArray(landmarks)||landmarks.length!==21)return null;
  const w=landmarks[0],m=landmarks[9];
  const scale=Math.hypot((m.x-w.x)*aspect,m.y-w.y,((m.z||0)-(w.z||0))*aspect);
  if(!Number.isFinite(scale)||scale<1e-4)return null;
  const out=new Float32Array(DIM);
  for(let i=0;i<21;i++){
    const p=landmarks[i];
    let x=(p.x-w.x)*aspect/scale;if(mirror)x=-x;
    out[i*3]=x;out[i*3+1]=(p.y-w.y)/scale;out[i*3+2]=((p.z||0)-(w.z||0))*aspect/scale;
  }
  return out;
}

export function distance(a,b){let s=0;for(let i=0;i<DIM;i++){const d=a[i]-b[i];s+=d*d}return Math.sqrt(s)}

// k vecinos más cercanos. Devuelve la letra solo si gana con claridad y está cerca de algo aprendido.
export function classify(vec,examples,{k=7,maxDistance=1.1,minVotes=.6}={}){
  if(!vec||!examples.length)return {label:null,confidence:0,nearest:Infinity};
  const best=[];
  for(const ex of examples){
    const d=distance(vec,ex.vec);
    if(best.length<k||d<best[best.length-1].d){
      best.push({d,label:ex.label});best.sort((x,y)=>x.d-y.d);if(best.length>k)best.pop();
    }
  }
  const nearest=best[0].d;
  if(nearest>maxDistance)return {label:null,confidence:0,nearest};
  const votes=new Map();
  for(const b of best){if(b.d<=maxDistance*1.4)votes.set(b.label,(votes.get(b.label)||0)+1/(b.d+.05))}
  let label=null,top=0,total=0;
  for(const [l,v] of votes){total+=v;if(v>top){top=v;label=l}}
  const confidence=total?top/total:0;
  return confidence>=minVotes?{label,confidence,nearest}:{label:null,confidence,nearest};
}

// Mantener la misma letra un tiempo para escribirla. Después hay que cambiar de forma o bajar la mano.
export class HoldToType{
  constructor({holdMs=800}={}){this.holdMs=holdMs;this.reset()}
  reset(){this.current=null;this.since=0;this.locked=null}
  push(label,time){
    if(label!==this.current){this.current=label;this.since=time;if(label!==this.locked)this.locked=null}
    if(!label){this.locked=null;return {progress:0,typed:null}}
    if(this.locked===label)return {progress:1,typed:null};
    const progress=Math.min(1,(time-this.since)/this.holdMs);
    if(progress>=1){this.locked=label;return {progress:1,typed:label}}
    return {progress,typed:null};
  }
}

// Guardado compacto: Float32 → números con 3 decimales.
export function serialize(examples){return {version:1,kind:'conectalsch-deletreo',examples:examples.map(e=>({label:e.label,vec:Array.from(e.vec,v=>Math.round(v*1000)/1000)}))}}
export function deserialize(data){
  if(!data||data.kind!=='conectalsch-deletreo'||!Array.isArray(data.examples))throw new Error('Archivo no válido para deletreo.');
  return data.examples.filter(e=>typeof e.label==='string'&&Array.isArray(e.vec)&&e.vec.length===DIM).map(e=>({label:e.label,vec:Float32Array.from(e.vec)}));
}
