// Nine screen zones, with the center (8) reserved for neutral gaze.
export const zones = [0,1,2,3,4,5,6,7];
export const center = 8;

// Nine columns by six rows. Leave the two slots around fixation empty.
export const deckSlots = Array.from({length:54},(_,i)=>[i%9,Math.floor(i/9)])
  .filter(([x,y])=> x!==4 || (y!==2 && y!==3));
export const anchors = [0,2.5,5].flatMap(y=>[0,2,4,6,8].map(x=>[x,y]));

export function shuffle(previous, count = previous?.length ?? zones.length) {
  let order;
  do {
    order = Array.from({length:count},(_,i)=>i);
    for (let i = count-1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [order[i], order[j]] = [order[j], order[i]];
    }
  } while (previous && order.some((id, i) => id === previous[i]));
  return order;
}

export function eyeVector(a, width, height) {
  const p = a.face?.faceLandmarks?.[0];
  if (!p?.[477] || a.blinkActive || a.blendshapes.eyeBlinkLeft > .55 ||
      a.blendshapes.eyeBlinkRight > .55 || Math.abs(a.headYaw) > 32) return null;
  const v = [];
  // Project each iris onto axes defined by its own eye corners, correcting roll.
  for (const [left, right, iris] of [[33,133,468], [362,263,473]]) {
    const dx = (p[right].x - p[left].x) * width;
    const dy = (p[right].y - p[left].y) * height;
    const x = (p[iris].x - p[left].x) * width;
    const y = (p[iris].y - p[left].y) * height;
    const d = dx*dx + dy*dy;
    if (d < 16**2) return null;
    v.push((x*dx + y*dy)/d, (y*dx - x*dy)/d);
  }
  v.push(a.gazeX, a.gazeY, a.headYaw, a.headPitch);
  return v.every(Number.isFinite) ? v : null;
}

const median = values => values.slice().sort((a,b) => a-b)[Math.floor(values.length/2)];
export const typical = rows => rows[0].map((_,i) => median(rows.map(row => row[i])));

// Robust nearest prototype. Downweight channels with high within-target jitter,
// and limit the influence of head angle so a small posture change isn't a vote.
export function calibrate(groups, deck=false) {
  const means = groups.map(typical);
  const neutral = deck ? 7 : center;
  const floors = [.018,.012,.018,.012,.05,.05,2,2];
  const scale = floors.map((floor,i) => {
    const jitter = median(groups.flatMap((rows,j) => rows.map(v => Math.abs(v[i]-means[j][i]))));
    const spread = median(means.map(v => Math.abs(v[i]-means[neutral][i])));
    return Math.max(floor, jitter*3, spread) * (i >= 6 ? 2 : 1);
  });
  // Interpolate the user's 5 by 3 calibration lattice to each card center.
  const prototypes = deck ? deckSlots.map(([x,y])=>{
    const col = Math.min(3,Math.floor(x/2));
    const row = Math.min(1,Math.floor(y/2.5));
    const a = x/2-col, b = y/2.5-row;
    const k = row*5+col;
    return means[k].map((v,i) =>
      (1-b)*((1-a)*v+a*means[k+1][i]) + b*((1-a)*means[k+5][i]+a*means[k+6][i]));
  }).concat([means[neutral]]) : means;
  const idle = prototypes.length-1;
  const distances = v => prototypes.map(m => m.reduce((s,x,i) => s + ((x-v[i])/scale[i])**2, 0));
  function classify(v) {
    const d = distances(v);
    const best = Math.min(...d);
    return best > 36 || best === d[idle] ? idle : d.indexOf(best);
  }
  if (deck) {
    classify.reference = means;
    // Fit a local 2D plane to each calibration cell and project between slots.
    // The center is included in the fit even though it has no playing card.
    const points = [...deckSlots,[4,2.5]];
    const planes = points.map(([x,y],i) => {
      const col = Math.min(3,Math.floor(x/2)), row = Math.min(1,Math.floor(y/2.5));
      const k = row*5+col;
      const u = x/2-col, w = y/2.5-row;
      return means[k].map((a,j)=>{
        const b = means[k+1][j], c = means[k+5][j], e = means[k+6][j];
        return [((1-w)*(b-a)+w*(e-c))/2, ((1-u)*(c-a)+u*(e-b))/2.5, prototypes[i][j]];
      });
    });
    classify.project = (v,offset) => {
      const vector = offset ? v.map((x,i)=>x-offset[i]) : v;
      const d = distances(vector);
      const best = Math.min(...d);
      if (best>36) return null;
      const index = d.indexOf(best);
      let xx=.02, yy=.02, xy=0, rx=0, ry=0;
      planes[index].forEach(([a,b,c],j)=>{
        const r = vector[j]-c, weight = 1/scale[j]**2;
        xx+=weight*a*a; yy+=weight*b*b; xy+=weight*a*b;
        rx+=weight*a*r; ry+=weight*b*r;
      });
      const det = xx*yy-xy*xy;
      const [x,y] = points[index];
      return [x+(rx*yy-ry*xy)/det,y+(ry*xx-rx*xy)/det];
    };
  }
  return classify;
}

// Time-based evidence rather than frame counts. No credit across tracking gaps.
// Each row is indexed by object identity, independent of its current location.
export function evidence(samples, order, duration) {
  const runs = [];
  let tracked = 0;
  for (let i = 1; i < samples.length; i++) {
    const [t,z] = samples[i];
    const [prev,prevZ] = samples[i-1];
    if (z == null || prevZ == null || t-prev > 150) continue;
    tracked += t-prev;
    if (z === order.length || z !== prevZ) continue;
    const last = runs.at(-1);
    if (last?.z === z && last.end === prev) last.end = t;
    else runs.push({z, start:prev, end:t});
  }
  if (tracked < duration*.55) return null;
  const rows = order.map(() => [0,0,0,0]);
  let dwell = 0;
  for (const {z,start,end} of runs) {
    const ms = end-start;
    if (ms < 100) continue;
    const f = rows[order[z]];
    dwell += ms;
    f[0] += ms;
    f[1] = Math.max(f[1],ms);
    f[2] += 1;
    f[3] += ms * ((start+end)/(2*duration))**3;
  }
  if (dwell < 300) return null;
  const totals = rows[0].map((_,j) => rows.reduce((s,r) => s+r[j],0));
  return rows.map(row => row.map((x,j) => x / (totals[j] || 1)));
}

export const initialWeights = () => [.4,.2,.15,.25];

export function predict(passes, weights) {
  const features = passes[0].map((_,id) => weights.map((_,j) =>
    passes.reduce((sum,p) => sum+p[id][j],0)/passes.length));
  const scores = features.map(row => row.reduce((s,x,i) => s+x*weights[i],0));
  const ranking = shuffle(null,scores.length).sort((a,b) => scores[b]-scores[a]);
  return {ranking, scores, features};
}

// Reward evidence channels that ranked the confirmed choice highly. Blend
// back toward the prior so a few unusual games cannot dominate future trials.
export function learn(weights, features, answer) {
  const next = weights.map((w,i) => w * Math.exp(.35 * features[answer][i]));
  const total = next.reduce((a,b) => a+b);
  return next.map((w,i) => .97*w/total + .03*initialWeights()[i]);
}
