// v2.0 — «Probar mis señas»: cada ejemplo guardado se compara con todos los demás
// (sin compararse consigo mismo), como si lo hicieras en vivo. Así sabes qué señas
// se reconocen bien y cuáles necesitan más ejemplos.
// Mide si tus ejemplos se parecen entre sí; en vivo el resultado puede ser menor.
import {matchSign} from './sign-matcher.js';

const pause=()=>new Promise(r=>setTimeout(r,0));

export async function testMySigns(templates,{onProgress=()=>{},isCancelled=()=>false}={}){
  const modern=templates.filter(t=>t.sampleVersion===4);
  const signs=modern.filter(t=>t.metadata?.captureMode!=='background');
  const byLabel=new Map();for(const t of signs){if(!byLabel.has(t.label))byLabel.set(t.label,[]);byLabel.get(t.label).push(t)}
  const rows=new Map([...byLabel].map(([label,items])=>[label,{label,total:items.length,ok:0,rejected:0,confused:{},reasons:{}}]));
  const testable=signs.filter(t=>byLabel.get(t.label).length>=3);
  let done=0;
  for(const t of testable){
    if(isCancelled())return null;
    const others=modern.filter(x=>x!==t);
    const r=matchSign(t.observations,others,{eventComplete:t.metadata?.captureMode==='dynamic'});
    const row=rows.get(t.label);
    if(r.kind==='candidate'&&r.label===t.label)row.ok++;
    else if(r.kind==='candidate'){row.confused[r.label]=(row.confused[r.label]||0)+1}
    else{row.rejected++;row.reasons[r.reason]=(row.reasons[r.reason]||0)+1}
    done++;onProgress(done/Math.max(1,testable.length));
    if(done%3===0)await pause();
  }
  const list=[...rows.values()].sort((a,b)=>a.label.localeCompare(b.label,'es'));
  const tested=list.filter(r=>r.total>=3),ok=tested.reduce((s,r)=>s+r.ok,0),total=tested.reduce((s,r)=>s+r.total,0);
  return {rows:list,ok,total,confusions:tested.reduce((s,r)=>s+Object.values(r.confused).reduce((a,b)=>a+b,0),0)};
}

// Consejo corto y concreto para cada seña.
export function adviceFor(row){
  const confused=Object.entries(row.confused);
  if(row.total<2)return {kind:'need',text:`1 ejemplo. Graba al menos 2 para que la app pueda reconocerla.`};
  if(row.total<3)return {kind:'need',text:`${row.total} ejemplos: ya se puede reconocer. Graba 1 más para poder probarla.`};
  if(confused.length){
    const [other,n]=confused.sort((a,b)=>b[1]-a[1])[0];
    return {kind:'bad',text:`${row.ok} de ${row.total}. Se confundió ${n} ${n===1?'vez':'veces'} con ${other}: graba más ejemplos de las dos y hazlas bien distintas.`};
  }
  if(row.ok===row.total)return {kind:'good',text:`${row.ok} de ${row.total} ✓`+(row.total<10?` · con ${10-row.total} más será más segura en otros días y lugares.`:'')};
  const missing=row.total-row.ok;
  return {kind:'warn',text:`${row.ok} de ${row.total}. ${missing} no se ${missing===1?'reconoció':'reconocieron'}: graba ${Math.max(2,missing)} ejemplos más de forma natural.`};
}
