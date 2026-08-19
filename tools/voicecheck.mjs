// Render what four different vocalisations now produce, using the cluster-aware
// role generator and the corrected fusion/attraction mapping.
import pcm from 'polygon-clipping';
import { bezierBridgeRing, circleRing, evaluate, multiToPath } from '../js/csg.js';
import { paramsFromFingerprint, mulberry32 } from '../js/voice.js';
import { writeFileSync } from 'fs';
const pc = pcm.default ?? pcm;
const W = 640, H = 520;
let EFFECTIVE_K = 1;

// Fingerprints standing in for real recordings, using the values a real one
// produced plus plausible variants.
const VOICES = {
  'low hum':      { volMean:0.42, volVar:0.18, pitchConfidence:0.82, centroid:0.10, spread:0.14, pitchMedian:0.12, velocity:0.10, noteCount:1, pitchRange:0.08, seed:1111 },
  'the recording':{ volMean:0.40, volVar:0.38, pitchConfidence:0.24, centroid:0.13, spread:0.27, pitchMedian:0.19, velocity:0.13, noteCount:5, pitchRange:0.50, seed:56038134 },
  'speech':       { volMean:0.55, volVar:0.62, pitchConfidence:0.30, centroid:0.42, spread:0.55, pitchMedian:0.35, velocity:0.55, noteCount:6, pitchRange:0.62, seed:3333 },
  'whistle':      { volMean:0.48, volVar:0.22, pitchConfidence:0.90, centroid:0.62, spread:0.12, pitchMedian:0.80, velocity:0.22, noteCount:3, pitchRange:0.30, seed:4444 },
};

function build(P, RNG) {
  const rnd = (a,b) => a + RNG()*(b-a);
  const base = 84 * P.massScale;
  const K = Math.max(1, Math.min(Math.min(3, Math.round(P.clusters)), Math.floor(Math.max(2, P.lobes) / 2.5)));
  EFFECTIVE_K = K;
  const total = Math.max(K*2, P.lobes);
  const ringR = base * 2.9 * P.separation;
  const centres = [];
  const a0 = RNG()*Math.PI*2;
  for (let c=0;c<K;c++) centres.push(K===1?[0,0]:
    [Math.cos(a0+(c/K)*Math.PI*2+rnd(-0.3,0.3))*ringR*rnd(0.85,1.15),
     Math.sin(a0+(c/K)*Math.PI*2+rnd(-0.3,0.3))*ringR*rnd(0.85,1.15)]);
  const placed=[];
  const APART=1.28;
  const fits=(x,y,r,allow,cl)=>placed.every((q,i)=>i===allow?true:Math.hypot(q.x-x,q.y-y)>(q.r+r)*(q.cl===cl?0.62:APART));
  const ms=0.14+0.22*P.sizeVar, as=0.30+0.30*P.sizeVar, T=P.taper;
  for (let c=0;c<K;c++){
    const [ox,oy]=centres[c];
    const want=Math.max(2, Math.round(total/K)+(c<total%K?1:0));
    const nMass=Math.max(1,Math.min(3,Math.round(want*0.45)));
    const first=placed.length;
    placed.push({x:ox,y:oy,r:base*rnd(1-ms,1+ms),role:'mass',host:-1,cl:c});
    for(let m=1;m<nMass;m++) for(let t=0;t<60;t++){
      const pool=[]; for(let i=first;i<placed.length;i++) if(placed[i].role==='mass') pool.push(i);
      const hi=pool[Math.floor(RNG()*pool.length)], h=placed[hi];
      const r=base*rnd(1-ms,1+ms), ang=rnd(0,Math.PI*2), d=(h.r+r)*rnd(0.72,1.02);
      const x=h.x+Math.cos(ang)*d, y=h.y+Math.sin(ang)*d;
      if(fits(x,y,r,hi,c)){placed.push({x,y,r,role:'mass',host:hi,cl:c});break;}
    }
    const masses=[]; for(let i=first;i<placed.length;i++) if(placed[i].role==='mass') masses.push(i);
    const used=new Map(masses.map(i=>[i,[]]));
    let made=placed.length-first;
    for(let k=0; made<want; k++){
      if(k>want*6) break;
      const hi=masses[k%masses.length], h=placed[hi];
      const ratio=(0.5-as*0.2+rnd(0,as*0.4))*(1-T)+rnd(0.17,0.26)*T;
      let ok=false;
      for(let t=0;t<90&&!ok;t++){
        const r=Math.max(9,h.r*ratio), ang=rnd(0,Math.PI*2);
        if(used.get(hi).some(q=>Math.abs(((ang-q+Math.PI)%(Math.PI*2))-Math.PI)<0.9)) continue;
        const gapK=rnd(1.06+0.5*T*P.attraction, 1+P.attraction*(0.8+0.2*T));
        const d=(h.r+r)*gapK, x=h.x+Math.cos(ang)*d, y=h.y+Math.sin(ang)*d;
        if(!fits(x,y,r,hi,c)) continue;
        placed.push({x,y,r,role:'accent',host:hi,cl:c}); used.get(hi).push(ang); made++; ok=true;
      }
      if(!ok) break;
    }
  }
  return placed;
}

const tiles=[];
for (const [name,fp] of Object.entries(VOICES)) {
  const P = paramsFromFingerprint(fp);
  const placed = build(P, mulberry32(P.seed));
  let x0=Infinity,y0=Infinity,x1=-Infinity,y1=-Infinity;
  for(const q of placed){x0=Math.min(x0,q.x-q.r);x1=Math.max(x1,q.x+q.r);y0=Math.min(y0,q.y-q.r);y1=Math.max(y1,q.y+q.r);}
  const f=Math.min(W*0.84/(x1-x0),H*0.84/(y1-y0),1.5), cx=(x0+x1)/2, cy=(y0+y1)/2;
  const L=placed.map(q=>({x:(q.x-cx)*f,y:(q.y-cy)*f,r:Math.max(13,q.r*f),host:q.host,role:q.role}));
  const pos=L.map(q=>circleRing(q.x,q.y,q.r));
  for(let i=0;i<L.length;i++){
    const h=L[i].host; if(h<0) continue;
    const sp = L[i].role==='mass' ? P.spread : (P.taper>0.05 ? 0.80+0.14*P.taper : P.spread);
    const br=bezierBridgeRing(L[h].x,L[h].y,L[h].r*P.fusion, L[i].x,L[i].y,L[i].r*P.fusion,{spread:sp});
    if(br) pos.push(br);
  }
  let sil; try { sil=evaluate(pc,pos,[]); } catch(e){ sil=null; }
  tiles.push({name, d: sil?multiToPath(sil):'', pieces: sil?sil.length:'-', n:L.length, P, K:EFFECTIVE_K});
  writeFileSync(new URL(`../out/voice_${name.replace(/\W+/g,'_')}.svg`, import.meta.url),
    `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="${-W/2} ${-H/2} ${W} ${H}">`
    + `<rect x="${-W/2}" y="${-H/2}" width="${W}" height="${H}" fill="#f2efe9"/>`
    + `<path fill-rule="nonzero" fill="#141414" d="${sil?multiToPath(sil):''}"/></svg>`);
}
for (const t of tiles)
  console.log(`${t.name.padEnd(14)} lobes ${String(t.n).padStart(2)} clusters ${t.P.clusters}\u2192${t.K} pieces ${t.pieces}`
    + `  fusion ${t.P.fusion.toFixed(2)} attr ${t.P.attraction.toFixed(2)} spread ${t.P.spread.toFixed(2)} taper ${t.P.taper.toFixed(2)} sep ${t.P.separation.toFixed(2)}`);
