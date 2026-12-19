import {deckSlots, shuffle, typical} from './oracle_model.js';

const distance = (a,b) => Math.hypot(a[0]-b[0], a[1]-b[1]);
const clamp = (x,lo,hi) => Math.max(lo,Math.min(hi,x));
const sum = values => values.reduce((a,b)=>a+b,0);
const normalize = values => { const total=sum(values)||1; return values.map(x=>x/total); };
export const windowSize = 12;
export const signals = ['Dwell','Longest','Visits','Late','First','Across deals'];
const model = weights => ({weights:normalize([...weights,.06,.22]), bias:{}});
export function labState(s) {
  return s.lab ??= {active:model(s.weights), student:model(s.weights), generation:0,
    lessons:0, practice:0, history:[], comparisons:[], candidate:null};
}

// Set aside distant candidates before filling the rest of a random derangement.
export function adaptiveDeal(previous,ranking) {
  const fixed = new Map();
  for (const id of ranking.slice(0,6)) {
    const free = shuffle(null,52).filter(z=>previous[z]!==id && !fixed.has(z));
    const spread = z => Math.min(...[...fixed.keys()].map(k=>distance(deckSlots[z],deckSlots[k])));
    fixed.set(fixed.size ? free.sort((a,b)=>spread(b)-spread(a))[0] : free[0], id);
  }
  const used = new Set(fixed.values());
  let order;
  do {
    const rest = shuffle(null,52).filter(id=>!used.has(id));
    order = deckSlots.map((_,z)=>fixed.get(z) ?? rest.pop());
  } while (order.some((id,z)=>previous[z]===id));
  return order;
}

export function addTarget(map,z,point) {
  const expected = deckSlots[z], error = distance(point,expected);
  if (!Number.isFinite(error) || error>2.4) return false;
  const cell = map[z] ??= {n:0,dx:0,dy:0,error:0};
  const rate = 1/Math.min(++cell.n,10);
  cell.dx += rate*(expected[0]-point[0]-cell.dx);
  cell.dy += rate*(expected[1]-point[1]-cell.dy);
  cell.error += rate*(error-cell.error);
  return true;
}

// Smooth local displacement rather than shifting the whole deck. Deliberate
// calibration targets have substantially more influence than free-choice data.
export function correction(map,point,prior=1) {
  let x=0,y=0,total=prior;
  for (const [z,c] of Object.entries(map)) {
    const w = Math.min(4,c.n)*Math.exp(-.5*distance(deckSlots[z],point)**2);
    x+=c.dx*w; y+=c.dy*w; total+=w;
  }
  return [point[0]+x/total,point[1]+y/total];
}

// Segment fixations in continuous grid coordinates. Gaps, blinks and center
// fixation end a run. Adjacent-card jitter need not destroy a fixation.
export function fixations(frames,duration,map) {
  const runs = [];
  let run, tracked=0, last;
  for (const [t,p] of frames) {
    if (!p) { run=null; last=null; continue; }
    if (last!=null && t-last<=150) tracked+=t-last;
    else run=null;
    last=t;
    if (distance(p,[4,2.5])<.65 || p[0]<-1 || p[0]>9 || p[1]<-1 || p[1]>6) {
      run=null; continue;
    }
    if (!run || distance(p,run.mean)>.85) {
      run={start:t,end:t,mean:p,n:1};
      runs.push(run);
    } else {
      run.n++; run.end=t;
      run.mean=run.mean.map((x,j)=>x+(p[j]-x)/run.n);
    }
  }
  const stable = runs.filter(r=>r.end-r.start>=100).map(r=>({
    point:correction(map,r.mean),ms:r.end-r.start,time:(r.start+r.end)/(2*duration)
  }));
  if (tracked<duration*.55 || sum(stable.map(f=>f.ms))<300) return null;
  return {stable,quality:tracked/duration};
}

function passFeatures(pass,m,sigma) {
  const rows=deckSlots.map(()=>[0,0,0,0,0]);
  for (const {point,ms,time} of pass.stable) {
    const adjusted=correction(m.bias,point,5);
    const mass=normalize(deckSlots.map(slot=>Math.exp(-.5*(distance(slot,adjusted)/sigma)**2)));
    mass.forEach((w,z)=>{
      const row=rows[pass.order[z]];
      row[0]+=ms*w; row[1]=Math.max(row[1],ms*w); row[2]+=w;
      row[3]+=ms*w*time**3; row[4]+=ms*w*(1-time)**3;
    });
  }
  const totals=rows[0].map((_,j)=>sum(rows.map(r=>r[j])));
  return rows.map(row=>row.map((x,j)=>x/(totals[j]||1)));
}

export function rankDeck(passes,m,sigma,ties=shuffle(null,52)) {
  const rows=passes.map(p=>passFeatures(p,m,clamp(sigma,.38,1.15)));
  // Repeated support for the same card in different locations is useful even
  // when no single observation is decisive.
  const agreement=normalize(deckSlots.map((_,id)=>
    Math.exp(sum(rows.map(r=>Math.log(.0001+r[id][0])))/rows.length)));
  const features=deckSlots.map((_,id)=>[
    ...rows[0][id].map((_,j)=>sum(rows.map(r=>r[id][j]))/rows.length),agreement[id]
  ]);
  const scores=features.map(f=>sum(f.map((x,j)=>x*m.weights[j])));
  const ranking=[...ties].sort((a,b)=>scores[b]-scores[a]);
  return {scores,features,ranking};
}

export function lockDeck(passes,lab,sigma) {
  const ties=shuffle(null,52);
  const result=rankDeck(passes,lab.active,sigma,ties);
  result.rival=lab.candidate ? rankDeck(passes,lab.candidate.model,sigma,ties).ranking : null;
  return {...result,passes,sigma};
}

function updateStudent(m,locked,answer,practice) {
  const {features,scores}=rankDeck(locked.passes,m,locked.sigma);
  // Multiclass log-loss update: penalize features favoring other cards,
  // including on a miss with very little evidence for the actual choice.
  const temperature=Math.max(.06,Math.max(...scores)/4);
  const probabilities=normalize(scores.map(s=>Math.exp(s/temperature)));
  const next=m.weights.map((w,j)=>{
    const expected=sum(features.map((row,i)=>probabilities[i]*row[j]));
    const change=clamp((features[answer][j]-expected)/temperature,-1,1);
    return w*Math.exp(.24*change);
  });
  m.weights=normalize(next).map(w=>w*.97+.03/next.length);
  for (const pass of locked.passes) {
    const slot=pass.order.indexOf(answer);
    const nearby=pass.stable.filter(f=>distance(deckSlots[slot],f.point)<(practice?2:1.45));
    if (!nearby.length) continue;
    const best=nearby.sort((a,b)=>b.ms-a.ms)[0];
    if (best.ms>=180) addTarget(m.bias,slot,best.point);
  }
}

// Scores are computed before feedback. A challenger is frozen for its entire
// forward test. Later lessons affect only the student until the next snapshot.
export function teach(lab,locked,answer,practice=false) {
  const rank=locked.ranking.indexOf(answer)+1;
  const rival=locked.rival ? locked.rival.indexOf(answer)+1 : null;
  if (!practice) {
    lab.history.push({at:Date.now(),answer,guess:locked.ranking[0],rank,rival,
      generation:lab.generation,quality:sum(locked.passes.map(p=>p.quality))/locked.passes.length,
      slots:locked.passes.map(p=>[p.order.indexOf(answer),p.order.indexOf(locked.ranking[0])])});
    if (lab.history.length>500) lab.history.shift();
    const c=lab.candidate;
    if (c && rival!=null) {
      c.n++; c.hits+=Number(rank===1); c.wins+=Number(rival===1);
      c.baseRR+=1/rank; c.testRR+=1/rival;
      if (c.n===windowSize) {
        const promoted=c.wins>c.hits && c.testRR>c.baseRR;
        if (promoted) { lab.active=c.model; lab.generation++; }
        lab.comparisons.push({at:Date.now(),hits:c.hits,wins:c.wins,promoted});
        lab.comparisons=lab.comparisons.slice(-30);
        lab.candidate=null;
      }
    }
  } else lab.practice++;
  updateStudent(lab.student,locked,answer,practice);
  lab.lessons++;
  if (!lab.candidate || lab.candidate.n===0) {
    lab.candidate={model:structuredClone(lab.student),n:0,hits:0,wins:0,baseRR:0,testRR:0};
  }
}

export function centerOffset(vectors,calibration) {
  if (vectors.length<4) return null;
  const middle=typical(vectors);
  const point=calibration.project(middle);
  if (!point || distance(point,[4,2.5])>1.25) return null;
  return middle.map((v,j)=>.7*(v-calibration.reference[7][j]));
}
