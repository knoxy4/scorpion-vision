export function nearest(point,spots) {
  const d=spots.map(([x,y])=>Math.hypot(x-point[0],y-point[1]));
  return d.indexOf(Math.min(...d));
}

export function signature(samples) {
  if(samples.length<12) return null;
  const mean=j=>samples.reduce((s,p)=>s+p[j],0)/samples.length;
  const x=mean(0), y=mean(1);
  const out=[];
  // Time-normalized trajectory relative to the participant's own center.
  for(let i=0;i<12;i++){
    const part=samples.slice(Math.floor(i*samples.length/12),Math.floor((i+1)*samples.length/12));
    out.push(...[x,y].map((m,j)=>part.reduce((s,p)=>s+p[j]-m,0)/part.length));
  }
  return out;
}

export function classify(rows,v,n) {
  if(!v || !Array.from({length:n},(_,i)=>rows.some(r=>r.label===i)).every(Boolean)) return null;
  const neighbors=rows.map(r=>({id:r.label,d:Math.hypot(...v.map((x,j)=>x-r.v[j]))}))
    .sort((a,b)=>a.d-b.d).slice(0,5);
  const votes=Array(n).fill(0);
  for(const {id,d} of neighbors) votes[id]+=1/(.05+d);
  return votes.indexOf(Math.max(...votes));
}

export function hand(p){
  if(!p) return null;
  const length=(i,j)=>Math.hypot(p[i].x-p[j].x,p[i].y-p[j].y,p[i].z-p[j].z);
  const fingers=[8,12,16,20].map(i=>length(i,i-3)>.86*(length(i,i-1)+length(i-1,i-2)+length(i-2,i-3)));
  return ({'0000':0,'1111':1,'1100':2})[fingers.map(Number).join('')]??null;
}

export function interval(hits,n){
  if(!n) return '—';
  const p=hits/n,z=1.96,k=1+z*z/n;
  const r=z*Math.sqrt((p*(1-p)+z*z/(4*n))/n);
  return [-1,1].map(sign=>Math.round(100*(p+z*z/(2*n)+sign*r)/k)).join('–')+'%';
}

export function forecast(p,prev,dt){
  return p.map((x,i)=>x+Math.max(-.15,Math.min(.15,(x-prev[i])*500/dt)));
}
