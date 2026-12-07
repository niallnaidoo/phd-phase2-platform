// Prediction check: simulates 300 people through the real engine under two theories with planted effects,
console.log("recovery", Number(process.argv[2]||0.8), "replications", Number(process.argv[3]||200));
// then checks whether a simple pooled choice model finds them. Stand-in model, not the thesis model.
// Run: node tools/predict-sim.mjs [recovery, default 0.8] [replications, default 200]
const B=new URL('../engine/', import.meta.url).href;
const D = await import(B+'design.js'); const C = await import(B+'config.js'); const R = await import(B+'reward.js'); const A = await import(B+'assign.js'); const { makeRng } = await import(B+'rng.js');
const { SEED, DIMS, STUDIES, REWARD, PAY } = C; const d = D.buildDesign(SEED); const s2 = STUDIES['2a'], s2b = STUDIES['2b'];
console.log('DESIGN', JSON.stringify(D.validateDesign(d)));
const comp = p => DIMS.reduce((s,k)=>s+p.scores[k],0)/5;
// ---------- A. checks on the engine ----------
const strata = {A:60,B:140,C:100};
const plans=[]; for (const [st,n] of Object.entries(strata)) for (let i=0;i<n;i++) plans.push(A.assign(SEED,s2,st,i,d));
const cnt={}; for(const p of plans){cnt[p.stratum+p.arm]=(cnt[p.stratum+p.arm]||0)+1}
console.log('ARMS', JSON.stringify(cnt));
let cellOK=true, budOK=true; const p0=plans[0];
for(const p of plans){ for(const b of p.blocks){ const paid=b.tasks.filter(t=>!t.check); const sc=paid.filter(t=>t.presentation==='scored').length; if(paid.length!==16||sc!==8) cellOK=false;
  for(const pres of ['scored','narrative']){ const ts=paid.filter(t=>t.presentation===pres); const lv={}; for(const t of ts){const [a,b2]=d.rows[t.row]; const A1=d.profiles[a],B1=d.profiles[b2]; const bud=t.budget??A1.budget; lv[bud]=(lv[bud]||0)+1; if(A1.budget!==undefined&&B1.budget!==undefined&&A1.budget!==B1.budget&&t.budget===undefined) budOK=false;} if(Object.values(lv).some(v=>v!==4)) budOK=false; } } }
console.log('CELLS 16 paid, 8 scored each:',cellOK,'| budget same in pair and 4/4 per cell:',budOK, '| sample task keys', Object.keys(p0.blocks[0].tasks[0]).join(','), '| profile keys', Object.keys(d.profiles[0]).join(','));
// arm strength
const ev=(p,w,arm,useTrue)=>R.sumTerms(R.taskTerms(useTrue?p:{...p,rating:Math.round(comp(p)*100)},w,arm?'rewarded':'unrewarded'));
const rows=d.rows.slice(0,d.pairs); let tot=0; const fl=[];
for(const w of [0,45,90]){let flips=0,smart=0,ign=0;for(const [a,b] of rows){const P=d.profiles[a],Q=d.profiles[b];const u=ev(P,w,0)-ev(Q,w,0),r=ev(P,w,1,false)-ev(Q,w,1,false);if(Math.sign(u)!==Math.sign(r))flips++;const ta=ev(P,w,1,true),tb=ev(Q,w,1,true);smart+=(r>=0?ta:tb);ign+=(u>=0?ta:tb)} fl.push(flips); tot+=(smart-ign)/3/100}
console.log('ARM STRENGTH: pay-best choice differs between arms in',fl.join(', '),'of 48 (w0,45,90); ignoring value costs R'+tot.toFixed(0),'per session');
// ---------- B. behavioural simulation ----------
// utility in rand of cost. theta = planted WTP per unit; scale = logit noise in rand.
const K=1000;
function world(name){ return (w,arm,pres)=>{ const ww=w/100; const base=40*K-20*K*ww;            // PM-a: intrinsic WTP for a value point falls with readiness pay
  let hsv=base, payoff=(REWARD.hsvPerPoint/REWARD.costPer10k)*10*K;                                // payoff-only WTP per rating point
  if(name==='contract'){ hsv += arm==='rewarded' ? payoff*(pres==='scored'?0.5:0.25) : 0; }        // reward bites more when scored; no scoring effect unrewarded
  if(name==='attention'){ hsv += (pres==='scored'?15*K:0) + (arm==='rewarded'?payoff*0.35:0); }    // scoring helps in both arms; no interaction
  const tr=30*K + (REWARD.trPerLevel/REWARD.costPer10k)*10*K*ww*0.8; return {hsv,tr}; }; }
const SCALE=70*K, RECOV=Number(process.argv[2]||0.8);
function simData(wname, rep){ const W=world(wname); const rng=makeRng(`sim|${wname}|${rep}`); const data=[]; const paySum={};
  for(const p of plans){ const trait=1+0.25*rng.normal(), noiseSc=SCALE*(1+0.2*Math.abs(rng.normal())); const choices=[];
    for(const b of p.blocks) for(const t of b.tasks){ const [a,bb]=d.rows[t.row]; const L=d.profiles[t.flip?bb:a], Rr=d.profiles[t.flip?a:bb]; if(t.check){choices.push({weight:b.weight,presentation:t.presentation,profileId:(comp(L)>comp(Rr)?L:Rr).id,check:true});continue}
      const th=W(b.weight,p.arm,t.presentation); const perc=q=>{const c=comp(q); if(t.presentation==='scored') return c; const sd=1.0; return 5+RECOV*(c-5)+Math.sqrt(1-RECOV*RECOV)*sd*rng.normal();};
      const u=q=>trait*th.hsv*perc(q)+th.tr*q.tr-q.cost;
      const du=(u(L)-u(Rr))/noiseSc; const pick=rng.next()<1/(1+Math.exp(-du))?L:Rr;
      data.push({arm:p.arm,w:b.weight,pres:t.presentation,stratum:p.stratum,person:p.stratum+p.index,x:[comp(L)-comp(Rr),L.tr-Rr.tr,-(L.cost-Rr.cost)/100000],y:pick===L?1:0});
      choices.push({weight:b.weight,presentation:t.presentation,profileId:pick.id,check:false}); }
    const pay=R.payout(d,s2,p.arm,p.stratum,choices); if(p.stratum!=='C'){ const k=p.arm; (paySum[k]=paySum[k]||[]).push(pay.perf/100); for(const bl of pay.blocks){const kk=p.arm+bl.weight;(paySum[kk]=paySum[kk]||[]).push(bl.total/100)} if(pay.floorUsed) paySum.floor=(paySum.floor||0)+1; } }
  return {data,paySum}; }
function fit(rowsD){ let b=[0,0,0]; for(let it=0;it<25;it++){ const g=[0,0,0],H=[[0,0,0],[0,0,0],[0,0,0]]; for(const r of rowsD){const z=b[0]*r.x[0]+b[1]*r.x[1]+b[2]*r.x[2];const p=1/(1+Math.exp(-z));for(let i=0;i<3;i++){g[i]+=(r.y-p)*r.x[i];for(let j=0;j<3;j++)H[i][j]+=p*(1-p)*r.x[i]*r.x[j]}}
    const inv=inv3(H); const step=[0,1,2].map(i=>inv[i][0]*g[0]+inv[i][1]*g[1]+inv[i][2]*g[2]); b=b.map((v,i)=>v+step[i]); if(Math.max(...step.map(Math.abs))<1e-8)break;} return b; }
function inv3(m){const [a,b,c]=m[0],[d2,e,f]=m[1],[g,h,i]=m[2];const A1=e*i-f*h,B1=-(d2*i-f*g),C1=d2*h-e*g,det=a*A1+b*B1+c*C1;return [[A1/det,-(b*i-c*h)/det,(b*f-c*e)/det],[B1/det,(a*i-c*g)/det,-(a*f-c*d2)/det],[C1/det,-(a*h-b*g)/det,(a*e-b*d2)/det]];}
function contrasts(data){ const wtp={}; for(const arm of ['rewarded','unrewarded']) for(const w of [0,45,90]) for(const pres of ['scored','narrative']){ const b=fit(data.filter(r=>r.arm===arm&&r.w===w&&r.pres===pres)); wtp[arm+w+pres]={hsv:b[0]/b[2]*100,tr:b[1]/b[2]*100}; }   // in R thousand
  const m=(arm,w)=>(wtp[arm+w+'scored'].hsv+wtp[arm+w+'narrative'].hsv)/2;
  const slope=((m('unrewarded',90)-m('unrewarded',0))+(m('rewarded',90)-m('rewarded',0)))/2/0.9;
  const sc=arm=>[0,45,90].reduce((s,w)=>s+wtp[arm+w+'scored'].hsv-wtp[arm+w+'narrative'].hsv,0)/3;
  const trSlope=['rewarded','unrewarded'].reduce((s,arm)=>s+((wtp[arm+90+'scored'].tr+wtp[arm+90+'narrative'].tr)-(wtp[arm+0+'scored'].tr+wtp[arm+0+'narrative'].tr))/2,0)/2/0.9;
  return {PMa:slope,PMb:sc('unrewarded'),PMc:sc('rewarded')-sc('unrewarded'),trSlope}; }
const REPS=Number(process.argv[3]||200); const mean=a=>a.reduce((x,y)=>x+y,0)/a.length, sd=a=>{const m=mean(a);return Math.sqrt(mean(a.map(x=>(x-m)**2)))};
for(const wname of ['contract','attention']){ const out={PMa:[],PMb:[],PMc:[],trSlope:[]}; let pay=null;
  for(let r=0;r<REPS;r++){ const {data,paySum}=simData(wname,r); const c=contrasts(data); for(const k in out) out[k].push(c[k]); if(r===0) pay=paySum; }
  const W=world(wname); const planted={PMa:-20, PMb:(wname==='attention'?15:0), PMc:(wname==='contract'?(REWARD.hsvPerPoint/REWARD.costPer10k)*10*0.25:0)};
  console.log('\nWORLD',wname,'(R thousand per value point; 300 people;',REPS,'replications)');
  for(const k of ['PMa','PMb','PMc']){ const m=mean(out[k]),s=sd(out[k]); const detect=out[k].filter(v=>Math.abs(v)/s>1.96).length/REPS; console.log(` ${k}: planted ${planted[k].toFixed(1)} | recovered mean ${m.toFixed(1)} | spread (SD) ${s.toFixed(1)} | detected in ${(detect*100).toFixed(0)}% of runs`); }
  console.log(' readiness WTP slope per unit weight: recovered',mean(out.trSlope).toFixed(0),'(planted',((REWARD.trPerLevel/REWARD.costPer10k)*10*0.8).toFixed(0)+')');
  const f=k=>pay[k]?mean(pay[k]).toFixed(0):'-'; console.log(' pay, strata A and B, one run: performance R'+f('rewarded')+' rewarded, R'+f('unrewarded')+' unrewarded | by round rewarded',f('rewarded0'),f('rewarded45'),f('rewarded90'),'| unrewarded',f('unrewarded0'),f('unrewarded45'),f('unrewarded90'),'| at floor:',pay.floor||0);
}
