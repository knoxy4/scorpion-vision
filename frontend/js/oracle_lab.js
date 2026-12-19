import {deckSlots} from './oracle_model.js';
import {signals,windowSize} from './oracle_learning.js';

const pct=x=>Math.round(100*x)+'%';
const when=t=>new Date(t).toLocaleDateString();
const btn=(id,label)=>`<button data-action="${id}">${label}</button>`;
const rate=(rows,k)=>rows.length?pct(rows.filter(r=>r.rank<=k).length/rows.length):'—';
const metric=(label,value)=>`<div><small>${label}</small><strong>${value}</strong></div>`;

function heatmap(history,field) {
  const counts=deckSlots.map(()=>0);
  history.forEach(r=>r.slots.forEach(pair=>counts[pair[field]]++));
  const max=Math.max(1,...counts);
  return `<div class="ol-map">${deckSlots.map(([x,y],z)=>
    `<span style="grid-area:${y+1}/${x+1};background:rgba(242,82,26,${.04+.86*counts[z]/max})">${counts[z]||'·'}</span>`).join('')}</div>`;
}

function confusion(history,cards) {
  const counts=new Map();
  for (const r of history) {
    const key=r.answer*52+r.guess;
    counts.set(key,(counts.get(key)||0)+1);
  }
  const max=Math.max(1,...counts.values());
  const cells=[...counts].map(([key,n])=>{
    const y=Math.floor(key/52), x=key%52;
    return `<rect x="${x}" y="${y}" width="1" height="1" fill="${x===y?'#166951':'#ca3610'}" opacity="${.5+.5*n/max}">
      <title>Chose ${cards[y].short}, guessed ${cards[x].short} · ${n}</title></rect>`;
  });
  const labels=['♠','♥','♣','♦'].map((s,i)=>`<text x="${6+i*13}" y="-1">${s}</text><text x="-3" y="${7+i*13}">${s}</text>`);
  return `<svg class="ol-matrix" viewBox="-4 -4 57 57" aria-label="Actual cards down, predicted cards across">
    <rect width="52" height="52" fill="#dfddd2"/>
    <path stroke="#bcb9aa" stroke-width=".15" d="M13 0v52M26 0v52M39 0v52M0 13h52M0 26h52M0 39h52"/>
    <g font-size="3">${labels.join('')}</g>${cells.join('')}</svg>`;
}

function analysis(lab,cards,skips) {
  const rows=lab.history;
  if (!rows.length) return '<p>Confirm or correct a game to start the charts. Guided drills stay separate.</p>';
  const quality=rows.reduce((sum,r)=>sum+r.quality,0)/rows.length;
  const trend=[];
  for (let i=0;i<rows.length;i+=10) {
    const block=rows.slice(i,i+10), hit=rate(block,1);
    trend.push(`<i title="Games ${i+1}–${i+block.length} · ${hit}" style="height:${hit}"></i>`);
  }
  return `<div class="ol-metrics">${[1,3,5,10].map(n=>metric('Top '+n,rate(rows,n))).join('')}</div>
  <p>Last ${rows.length} scored games · ${pct(quality)} usable tracking time · ${skips} lifetime skips. Chance for one card is 1.92%.</p>
  <h3>Exact hits over time</h3>
  <div class="ol-trend">${trend.join('')}</div><p>Oldest to newest, up to 10 games per bar. Hover for the rate.</p>
  <div class="ol-columns"><div><h3>Where you chose</h3>${heatmap(rows,0)}</div>
  <div><h3>Where ORACLE guessed</h3>${heatmap(rows,1)}</div></div>
  <p>Counts per layout. Shuffle contributes one location per deal.</p>
  <div class="ol-columns"><div><h3>Card confusion matrix</h3>${confusion(rows,cards)}
  <p>Choices down, guesses across. Ace to king in each suit. Green marks hits. Hover for counts.</p></div>
  <div><h3>Latest games</h3><table><thead><tr><th>Date</th><th>Choice</th><th>Guess</th><th>Rank</th></tr></thead>
  <tbody>${rows.slice(-10).reverse().map(r=>`<tr><td>${when(r.at)}</td><td>${cards[r.answer].short}</td><td>${cards[r.guess].short}</td><td>${r.rank}</td></tr>`).join('')}</tbody></table></div></div>`;
}

function evolve(lab) {
  const c=lab.candidate;
  return `<div class="ol-metrics">${metric('Live version',lab.generation+1)}${metric('Lessons',lab.lessons)}
    ${metric('Live hits',c?.hits??0)}${metric('Trial hits',c?.wins??0)}</div>
    <h3>Forward test · ${c?.n??0} / ${windowSize} games</h3>
    <progress max="${windowSize}" value="${c?.n??0}"></progress>
    <p>Each answer trains a student. After its first lesson we test a frozen copy against the live model on the next ${windowSize} scored games. To replace the live version it must win both exact hits and mean reciprocal rank, which rewards guesses near the top. Small batches are noisy.</p>
    <h3>How each model weighs your gaze</h3>
    <table><thead><tr><th>Signal</th><th>Live</th><th>On trial</th><th>Student</th></tr></thead>
    <tbody>${signals.map((name,i)=>`<tr><td>${name}</td><td>${pct(lab.active.weights[i])}</td><td>${c?pct(c.model.weights[i]):'—'}</td><td>${pct(lab.student.weights[i])}</td></tr>`).join('')}</tbody></table>
    ${lab.comparisons.slice(-5).reverse().map(r=>`<p>${when(r.at)} · Live ${r.hits}, trial ${r.wins} · ${r.promoted?'Promoted':'Kept live model'}</p>`).join('')}`;
}

export function renderLab({tab,mode,modes,cards,lab,map,skips,ready,archiveError}) {
  const cells=Object.values(map);
  const error=cells.length ? (cells.reduce((s,c)=>s+c.error,0)/cells.length).toFixed(2) : '—';
  const views={
    train:()=>`<div class="ol-metrics">${metric('Mapped',cells.length+'/52')}${metric('Raw miss',error)}
      ${metric('Game labels',lab.lessons-lab.practice)}${metric('Drills',lab.practice)}</div>
      <h3>Sniper · location training</h3>
      <p>Keep your head still and follow the orange outline. Fixate the center of each highlighted card. The map below shows accepted samples by slot. Raw miss is the average distance in grid steps before correction. This map helps all three card games.</p>
      <div class="ol-map ol-training">${deckSlots.map(([x,y],z)=>`<span style="grid-area:${y+1}/${x+1}" class="${map[z]?'sampled':''}">${map[z]?.n||'·'}</span>`).join('')}</div>
      ${ready ? btn('focus','Train 8 weak spots')+btn('sweep','Train all 52') : btn('lab-setup','Set up webcam')}
      <h3>${modes[mode][0]} · practice</h3>
      <p>${mode==='ghost'?'Memorize the outlined card. After the dot, recall it on the empty screen. Only blank-screen gaze is scored.':'Follow a highlighted card, then find it without the outline. The target is known so feedback is automatic.'} Guided rounds teach the student without counting as live games.</p>
      ${ready ? btn('practice','Guided round')+btn('start','Play and learn') : ''}
      <p>Switch to Experiments to change game. Repeat location training after moving the camera.</p>`,
    analyze:()=>analysis(lab,cards,skips),
    evolve:()=>evolve(lab),
    learn:()=>`<h3>What gets saved</h3><p>Each confirmed or corrected choice trains this experiment’s student, including the timing of visits and small recurring position errors. Play again without feedback to skip learning.</p>
      <p>The latest 200 labeled trials per game stay in this browser with deal order, eye and head measurements, calibration, tracking quality, results and timing. No camera images or audio. Charts use the most recent 500 scored games. Earlier scores remain in lifetime totals.</p>
      ${btn('download','Export this game · JSON')}${btn('reset','Reset this game')}${btn('clear-map','Clear shared location map')}
      <p>Reset clears this game’s scores, models and saved trials. Clearing locations affects all three card games.</p>`
  };
  return `<div class="ol"><small>ORACLE &nbsp;/&nbsp; 52 CARDS &nbsp;/&nbsp; ${modes[mode][0]}</small>
    <h2>Learning Lab</h2><nav>${Object.keys(views).map(id=>`<button data-action="lab-${id}" aria-pressed="${tab===id}">${id}</button>`).join('')}${btn('menu','Experiments')}</nav>
    <p role="status"></p>${archiveError?'<p>Browser storage unavailable. Some progress may only last this session.</p>':''}
    ${views[tab]()}</div>`;
}
