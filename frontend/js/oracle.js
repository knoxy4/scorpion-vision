import { createVault } from './vault.js';
import {
  zones, center, eyeVector, shuffle, calibrate, typical, evidence, predict, initialWeights, learn,
  deckSlots, anchors
} from './oracle_model.js';
import {
  adaptiveDeal, labState, centerOffset, addTarget, correction, fixations, lockDeck, teach
} from './oracle_learning.js';
import { storeLesson, clearLessons, readLessons } from './oracle_archive.js';
import { renderLab } from './oracle_lab.js';

const objects = [
  ['Diamond','M2 9l5-6h10l5 6-10 12z M2 9h20 M12 21L8 9l4-6 4 6z'],
  ['Key','M14 12a5 5 0 1 0-2-2L3 19v3h4v-3h3v-3z M17 7h.1'],
  ['Clock','M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0 M12 6v6l4 3'],
  ['Sword','M8 13L18 3l4-1-1 5-10 9 M5 11l8 8 M8 16l-5 5 M2 19l3 3'],
  ['Apple','M12 8C2 2 1 14 6 20q2 3 6 1 4 2 6-1C23 14 22 2 12 8z M12 8q0-5-3-6 M13 5q1-4 6-3-1 4-6 3'],
  ['Butterfly','M12 12C1-5-1 9 6 14c-9 4 3 13 6 1 3 12 15 3 6-1 7-5 5-19-6-2z M9 3l3 5 3-5 M12 8v10'],
  ['Crown','M4 17L2 6l6 5 4-8 4 8 6-5-2 11z M5 21h14'],
  ['Moon','M21 14A10 10 0 0 1 10 2a10 10 0 1 0 11 12z M18 3v6 M15 6h6']
];
const modes = {
  natural: ['Natural choice','Choose one object as you browse for 6 seconds. Look around naturally.'],
  shuffle: ['Shuffle','Keep the same choice across three layouts. Objects move between passes.'],
  ghost: ['Ghost Grid','Choose an object in 6 seconds. Return to the center dot, then picture your object on the blank screen for 5 seconds. Only recall counts.']
};
const cardDescriptions = {
  natural: 'Pick one of 52 cards. Browse the full deck for 12 seconds.',
  shuffle: 'Find the same card across three deals. Likely cards spread apart.',
  ghost: 'Memorize a card in 12 seconds. Look back at the dot, then picture your card on the blank screen for 5 seconds.'
};
const cards = ['♠','♥','♣','♦'].flatMap((suit,s) =>
  ['A','2','3','4','5','6','7','8','9','10','J','Q','K'].map((rank,i) => {
    const name = ({A:'Ace',J:'Jack',Q:'Queen',K:'King'})[rank] || rank;
    const title = name+' of '+['Spades','Hearts','Clubs','Diamonds'][s];
    const corner = `<b>${rank}<br>${suit}</b>`;
    return {title, short:rank+suit, red:s%2,
      face:`<span class="o-card" data-red="${s%2}" role="img" aria-label="${title}">
        ${corner}<strong>${rank}</strong><i>${suit}</i>${corner}</span>`};
  }));
const cardPoint = ([x,y]) => `left:${(x+.5)*100/9}%;top:${(y+.5)*100/6}%`;
const key = 'scorpion.oracle.v1';
const fresh = () => ({n:0, hits:0, pairs:0, skipped:0, weights:initialWeights()});
const percent = n => Math.round(n*100) + '%';
const icon = id => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${objects[id][1]}"/></svg>`;
const label = id => icon(id) + objects[id][0];
const point = z => {
  const cell = [0,1,2,3,5,6,7,8,4][z];
  return `left:${[16,50,84][cell%3]}%;top:${[19,50,81][Math.floor(cell/3)]}%`;
};
const dot = z => `<span class="o-dot" style="${point(z)}"></span>`;
const board = (order,focus) => order.map((id,z) => order.length===52
  ? `<div class="o-dealt${focus===z?' o-focus':''}" style="${cardPoint(deckSlots[z])}">${cards[id].face}</div>`
  : `<div class="o-tile" style="${point(z)}">${label(id)}</div>`).join('');
const heading = (tag,title) => `<small>ORACLE &nbsp; // &nbsp; ${tag}</small><h2>${title}</h2>`;
const button = (id,name) => `<button data-action="${id}">${name}</button>`;

// A printed reticle, built from interlaced curves. Only visible in the menu.
function reticle() {
  const spokes = Array.from({length: 144}, (_,i) =>
    `<g transform="rotate(${i*2.5})">
      <path d="M0 -46 Q-76 -89 0 -146 Q76 -89 0 -46" stroke-width=".75"/>
      <path d="M0 -160v${i%6 ? 4 : 10}" stroke-width="1.2"/>
    </g>`).join('');
  return `<svg class="o-iris" viewBox="-175 -175 350 350" aria-hidden="true">
    <g fill="none" stroke="currentColor">${spokes}
      <circle r="146"/><circle r="47" stroke-width="3"/>
      <path d="M-174 0h348 M0 -174v348" stroke="#d93d14"/>
      <path d="M-155 -142v-13h13 M155 -142v-13h-13 M-155 142v13h13 M155 142v13h-13"/>
    </g>
    <circle r="42"/><circle r="16" fill="#fa501e"/><circle r="5" fill="#eeebe1"/>
  </svg>`;
}
const iris = reticle();

export function createOracle(vision, source) {
  const dialog = document.querySelector('#oracle');
  const main = dialog.querySelector('main');
  const video = dialog.querySelector('video');
  const exit = dialog.querySelector('.o-exit');
  let mode = 'natural', classify, validation, owned, token = 0, locked;
  let deck = false;
  let sigma=.6, archiveError=false, returnToLab=false;
  const locations = () => stats.locations ??= {};
  let stats = {}, persistent = true;
  try { stats = JSON.parse(localStorage.getItem(key)) || {}; } catch { persistent = false; }
  const statKey = () => deck ? 'deck-'+mode : mode;
  const record = () => stats[statKey()] ??= fresh();
  function save() {
    try { localStorage.setItem(key, JSON.stringify(stats)); } catch { persistent = false; }
  }
  function panel(html) {
    dialog.scrollTop = 0;
    if (video.parentNode !== dialog) dialog.prepend(video);
    exit.hidden = false;
    dialog.classList.remove('observing');
    video.hidden = true;
    main.innerHTML = `<div class="o-panel">${html}</div>`;
  }
  function summary() {
    const s = stats[statKey()] ?? fresh();
    return `<p class="mono">${s.n} scored · ${s.skipped} skipped · Top 1 ${s.n ? percent(s.hits/s.n) : '—'} · Top 2 ${s.n ? percent(s.pairs/s.n) : '—'}</p>`;
  }
  let inVault=false;
  const vault=createVault({panel,phase,video,vision,ready:()=>Boolean(classify),
    project:v=>classify.project(v),setup,run:()=>++token,valid:id=>id===token && dialog.open});
  function menu(message='') {
    if (inVault) return vault.home(message);
    locked = null;
    panel(`<div class="o-console">
      <div class="o-print">
        <small>SCORPION VISION &nbsp; / &nbsp; 05</small>
        <h2>ORACLE</h2>${iris}
        <div class="o-caption">OCULAR STUDIES &nbsp; / &nbsp; ${deck?'52 CARDS':'8 OBJECTS'}</div>
      </div>
      <div class="o-controls">
        <div class="o-set">
          <button data-action="objects" aria-pressed="${!deck}">8 objects</button>
          <button data-action="deck" aria-pressed="${deck}">52 cards &nbsp; ♠ ♥ ♣ ♦</button>
        </div>
        <div class="o-modes">${Object.entries(modes).map(([id,[name,desc]],i) =>
          `<button data-action="${id}" aria-pressed="${id===mode}">
          <em>0${i+1}</em><b>${name}</b><span>${deck?cardDescriptions[id]:desc}</span></button>`).join('')}</div>
        <p role="status"></p>
        ${classify ? `<p>Gaze check · ${validation}/8 ${deck?'within one card':'targets'}. Keep the same posture.</p>` : ''}
        <div class="o-actions">
          ${button(classify ? 'start' : 'setup', classify ? 'Start '+modes[mode][0] : 'Set up webcam')}
          ${classify ? button('setup','Recalibrate') : ''}
        </div>
        ${deck ? button('lab-train','Learning Lab →') : ''}
        ${summary()}
        <footer>Chance · ${deck?'1.92%':'12.5%'} &nbsp; / &nbsp; ${persistent ? 'Local storage' : 'Session only'}
        ${button('reset','Reset')}</footer>
        ${deck?'<div class="ol-note">Feedback saves gaze traces locally. Manage data in Learning Lab → Learn.</div>':''}
      </div>
    </div>`);
    main.querySelector('[role=status]').textContent = message;
  }

  function lab(tab='train',message='') {
    panel(renderLab({tab,mode,modes,cards,lab:labState(record()),map:locations(),
      skips:record().skipped,ready:Boolean(classify),archiveError:archiveError || !persistent}));
    main.querySelector('[role=status]').textContent = message;
  }

  async function download() {
    const name=statKey();
    try {
      const trials=(await readLessons(name)).sort((a,b)=>a.at-b.at);
      const data={name,version:1,cards:cards.map(c=>c.title),deckSlots,locations:locations(),stats:stats[name],trials};
      const url=URL.createObjectURL(new Blob([JSON.stringify(data)],{type:'application/json'}));
      const link=document.createElement('a');
      link.href=url;
      link.download='oracle-'+name+'.json';
      link.click();
      setTimeout(()=>URL.revokeObjectURL(url),1000);
    } catch { lab('learn','Could not read the local archive.'); }
  }

  function feedback(result,answer,practice=false) {
    const current=labState(record());
    teach(current,result,answer,practice);
    const {passes,sigma,ranking,rival}=result;
    const lesson={at:Date.now(),answer,practice,ranking,rival,sigma,passes,
      calibration:result.reference, generation:result.generation};
    storeLesson(statKey(),current.lessons,lesson).catch(()=>{archiveError=true;});
    save();
  }

  async function setup() {
    const run = ++token;
    classify = null;
    panel(heading('SETUP','Connecting camera…'));
    try {
      await vision.init(msg => { if (run === token) main.querySelector('h2').textContent = msg; });
      if (run !== token) return;
      if (!video.srcObject?.active) {
        const shared = source.srcObject?.getVideoTracks()[0]?.readyState === 'live';
        const stream = shared ? source.srcObject : await navigator.mediaDevices.getUserMedia({
          audio:false, video:{width:{ideal:1920},height:{ideal:1080},frameRate:{ideal:30}}
        });
        if (run !== token) {
          if (!shared) stream.getTracks().forEach(t=>t.stop());
          return;
        }
        owned = !shared;
        video.srcObject = stream;
      }
      await video.play();
      if (run !== token) return;
      panel(heading('SETUP','Follow the orange dot') +
        `<div class="o-preview"></div><p>Face the light and center both eyes. Keep your head steady while you look at each dot. ${deck?'Fifteen':'Nine'} training points, then eight checks. Esc exits.</p>` +
        button('calibrate','Begin calibration') + button('menu','Back'));
      main.querySelector('.o-preview').append(video);
      video.hidden = false;
    } catch (error) {
      if (run === token) menu('Camera or face model unavailable. ' + error.message);
    }
  }

  // A separate frame loop keeps the ordinary HUD, microphone and telemetry
  // out of the trial. Do not sample the same decoded video frame twice.
  let lastFrame;
  function phase(run, html, duration, sample) {
    dialog.scrollTop = 0;
    if (video.parentNode !== dialog) dialog.prepend(video);
    video.hidden = true;
    exit.hidden = true;
    dialog.classList.add('observing');
    main.innerHTML = html;
    return new Promise((resolve,reject) => {
      const start = performance.now();
      function tick() {
        if (token !== run) return resolve(false);
        const now = performance.now();
        const elapsed = now-start;
        if (elapsed >= duration) return resolve(true);
        try {
          if (sample && video.readyState >= 2 && lastFrame !== video.currentTime) {
            lastFrame = video.currentTime;
            const a = vision.analyzeFrame(video, now, 'oracle');
            sample(elapsed, eyeVector(a,video.videoWidth,video.videoHeight),a);
          }
        } catch (error) { reject(error); return; }
        requestAnimationFrame(tick);
      }
      requestAnimationFrame(tick);
    });
  }

  async function train(run) {
    const groups = [];
    const training = deck ? shuffle(null,anchors.length) : [center,...shuffle()];
    const checks = deck ? shuffle().map(i=>[10,13,16,20,31,35,38,41][i]) : shuffle();
    const targets = [...training,...checks];
    let model, correct = 0;
    const deviations=[];
    for (const [i,z] of targets.entries()) {
      const rows = [];
      const fitting = i<training.length;
      const target = deck ? `<span class="o-dot" style="${cardPoint((fitting?anchors:deckSlots)[z])}"></span>` : dot(z);
      const html = target + `<small class="o-step">${fitting?'CALIBRATE':'CHECK'} · ${i+1} / ${targets.length}</small>`;
      if (!await phase(run,html,1300,(t,v) => { if (t>=550 && v) rows.push(v); })) return;
      if (rows.length < 5) return menu('Eyes lost. Improve lighting, move closer and try again.');
      if (fitting) {
        groups[z] = rows;
        if (i===training.length-1) model = calibrate(groups,deck);
      } else {
        const guess = model(typical(rows));
        const point=deck && model.project(typical(rows));
        if (point) deviations.push([Math.hypot(...point.map((v,j)=>v-deckSlots[z][j]))]);
        if (guess===z || (deck && deckSlots[guess] &&
            deckSlots[z].every((v,j)=>Math.abs(v-deckSlots[guess][j])<=1))) correct++;
      }
    }
    if (correct < 5) return menu(`Gaze check ${correct}/8. Need 5. Hold your head still and recalibrate.`);
    validation = correct;
    classify = model;
    if (deck) sigma=Math.max(.38,Math.min(1.15,typical(deviations)[0]*.85));
    if (returnToLab && deck) lab();
    else menu();
  }

  async function drill(run,full) {
    const map=locations(), order=shuffle(null,52);
    // Measure the previous map on new fixations, before adding any of this run.
    const previous=structuredClone(map);
    let raw=0,adjusted=0;
    const priority=z=>map[z]?map[z].error-0.15*map[z].n:Infinity;
    const slots=shuffle(null,52).sort((a,b)=>priority(b)-priority(a)).slice(0,full?52:8);
    let accepted=0;
    for (const [i,z] of slots.entries()) {
      const rows=[];
      const html=board(order,z)+`<small class="ol-count">${i+1} / ${slots.length}</small>`;
      if (!await phase(run,html,1450,(t,v)=>{if(t>650 && v) rows.push(v);})) return;
      if (rows.length<5) continue;
      const p=classify.project(typical(rows));
      const hit=point=>deckSlots[z].every((x,j)=>Math.abs(point[j]-x)<.5);
      if (p && hit(p)) raw++;
      if (p && hit(correction(previous,p))) adjusted++;
      if (p && addTarget(map,z,p)) {
        accepted++;
        save();
      }
    }
    lab('train',`Accepted ${accepted} of ${slots.length} targets. `+
      (accepted<slots.length/2?'Recalibrate in better light before continuing.':
        Object.keys(previous).length ? `Exact slots before this update · raw ${raw}/${slots.length}, with map ${adjusted}/${slots.length}.` :
        `Raw gaze landed on ${raw}/${slots.length} exact slots. Repeat to check the new map.`));
  }

  async function trial(run,practice=false) {
    const passes = [];
    let order,answer;
    const learning=deck && labState(record());
    for (let i=0; i<(mode==='shuffle'?3:1); i++) {
      order = deck && i ? adaptiveDeal(order,lockDeck(passes,learning,sigma).ranking)
        : shuffle(order,deck ? cards.length : zones.length);
      const browse = deck ? 12000 : 6000;
      const ghost = mode==='ghost';
      const centerRows=[];
      const captureCenter=(t,v)=>{if (t>650 && v) centerRows.push(v);};
      if (practice && i===0) {
        const z=shuffle(null,52)[0];
        answer=order[z];
        if (!await phase(run,board(order,z),3000)) return;
      }
      const prompt=i || practice ? 'KEEP YOUR CHOICE' : 'CHOOSE ONE';
      if (!await phase(run,dot(center)+`<small class="o-step">${prompt} · ${modes[mode][0]}</small>`,1200,deck ? captureCenter : null)) return;
      // No calls to the face tracker during memorization. Recenter and
      // flush temporal smoothing before the blank-screen measurement.
      if (ghost) {
        if (!await phase(run,board(order),browse)) return;
        centerRows.length=0;
        if (!await phase(run,dot(center),1400,captureCenter)) return;
      }
      const offset=deck ? centerOffset(centerRows,classify) : null;
      if (deck && centerRows.length>=5 && !offset) {
        if (!practice) { record().skipped++; save(); }
        return menu('Center check failed. Look at the orange dot between deals or recalibrate.');
      }
      const trace=[];
      const duration = ghost ? 5000 : i ? (deck ? 9000 : 4000) : browse;
      const settle = 400;
      const frames = [], recent = [];
      if (!await phase(run,ghost ? '' : board(order),duration,(t,v) => {
        if (t<settle) return;
        // Smooth isolated landmark jumps without carrying data across a blink or pass.
        if (!v) recent.length = 0;
        else {
          recent.push({t,v});
          while (recent[0].t < t-90) recent.shift();
        }
        const smooth=v && typical(recent.map(row=>row.v));
        const point=smooth && (deck ? classify.project(smooth,offset) : classify(smooth));
        frames.push([t-settle,point]);
        if (deck) trace.push([Math.round(t-settle),v?.map(x=>Math.round(x*10000)/10000)??null,point]);
      })) return;
      const pass = deck ? fixations(frames,duration-settle,locations()) : evidence(frames,order,duration-settle);
      if (!pass) {
        if (!practice) { record().skipped++; save(); }
        return menu('No guess. Too little stable off-center gaze or tracking lost. Check lighting and calibration.');
      }
      passes.push(deck ? {...pass,order,trace,offset} : pass);
    }
    if (deck) {
      const result=lockDeck(passes,learning,sigma);
      result.reference=classify.reference;
      result.generation=learning.generation;
      if (practice) {
        feedback(result,answer,true);
        return lab('train',`Target ${cards[answer].title} · guessed ${cards[result.ranking[0]].title}. Guided lesson recorded separately.`);
      }
      locked=result;
    } else locked = predict(passes,record().weights);
    showGuess();
  }

  function showGuess() {
    const guess = locked.ranking[0];
    panel(heading(modes[mode][0],'ORACLE’s guess') +
      `<div class="o-guess" role="status">${deck ? cards[guess].face+cards[guess].title : label(guess)}</div>
       <p>${classify ? button('start','Play again') : ''}${button('menu','Experiments')}</p>
       <small>Optional feedback</small><br>
       ${button(guess,'Correct')}${button('other','I chose something else')}
       <div class="o-options${deck?' o-corrections':''}" hidden>${deck
         ? cards.map((c,id)=>id===guess ? '<span></span>' : button(id,`<span data-red="${c.red}">${c.short}</span>`)).join('')
         : zones.filter(id=>id!==guess).map(id=>button(id,label(id))).join('')}</div>`);
  }

  function score(answer) {
    if (deck) feedback(locked,answer);
    const {ranking,features,scores} = locked;
    locked = null;
    const s = record();
    const rank = ranking.indexOf(answer)+1;
    s.n++;
    if (rank===1) s.hits++;
    if (rank<=2) s.pairs++;
    if (!deck) s.weights = learn(s.weights,features,answer);
    save();
    panel(heading(modes[mode][0],rank===1?'Direct hit':'Your choice ranked '+rank+' of '+ranking.length) +
      `<div class="o-guess">${deck ? cards[ranking[0]].title : label(ranking[0])}</div>
      <p>You chose ${deck ? cards[answer].title : objects[answer][0]}. Bars show relative gaze evidence.</p>
      <div class="o-bars">${ranking.slice(0,8).map(id =>
        `<div class="${id===answer?'picked':''}">${deck ? cards[id].short : objects[id][0]}<i style="width:${percent(scores[id]/scores[ranking[0]])}"></i></div>`
      ).join('')}</div>` + (deck ? '<p>Student updated · '+s.lab.lessons+' lessons</p>'+button('lab-evolve','View model test') : '') +
      summary() + (classify ? button('start','Play again') : '') + button('menu','Experiments'));
  }

  main.onclick = async e => {
    const action = e.target.closest('button')?.dataset.action;
    if (!action) return;
    if (inVault && !['calibrate','menu'].includes(action)) return vault.click(action);
    if (locked) {
      if (action==='other') {
        main.querySelector('.o-options').hidden = false;
        return;
      }
      if (locked.ranking.includes(Number(action))) return score(Number(action));
      if (action!=='start' && action!=='menu') return;
      locked = null;
      record().skipped++;
      save();
    }
    if (action==='deck' || action==='objects') {
      if (deck !== (action==='deck')) classify=null;
      deck = action==='deck';
      menu();
    }
    else if (action in modes) { mode=action; menu(); }
    else if (action==='setup' || action==='lab-setup') {
      returnToLab=action==='lab-setup';
      await setup();
    }
    else if (action.startsWith('lab-')) lab(action.slice(4));
    else if (action==='download') await download();
    else if (action==='clear-map' && confirm('Clear the shared 52-position training map?')) {
      delete stats.locations; save(); lab('train','Location map cleared.');
    }
    else if (action==='menu') menu();
    else if (action==='reset') {
      const name=statKey();
      if (confirm('Clear scores, models and saved trials for '+modes[mode][0]+(deck?' · 52 cards?':' · objects?'))) {
        stats[name] = fresh(); save(); menu();
        if (deck) clearLessons(name).catch(()=>{ archiveError=true; menu('The archive could not be cleared.'); });
      }
    } else if (['start','calibrate','focus','sweep','practice'].includes(action)) {
      const run = ++token;
      try {
        if (action==='calibrate') await train(run);
        else if (classify && (action==='focus' || action==='sweep')) await drill(run,action==='sweep');
        else if (classify) await trial(run,action==='practice');
      } catch (err) {
        if (run===token) { classify=null; menu('Tracking failed. '+err.message); }
      }
    }
  };
  function interrupt() {
    if (!dialog.open) return;
    if (locked) { classify = null; main.querySelector('[data-action=start]')?.remove(); return; }
    if (!classify && !dialog.classList.contains('observing')) return;
    token++;
    classify = null;
    menu('View changed. Recalibrate before starting another trial.');
  }
  window.addEventListener('resize',interrupt);
  document.addEventListener('visibilitychange',()=>{ if (document.hidden) interrupt(); });
  exit.onclick = () => dialog.close();
  dialog.onclose = () => {
    token++;
    vault.cleanup();
    if (locked) { record().skipped++; save(); locked=null; }
    if (owned) video.srcObject?.getTracks().forEach(t=>t.stop());
    video.srcObject = null;
    classify = null;
    dialog.prepend(video);
    main.replaceChildren();
  };
  return {
    get open() { return dialog.open; },
    show(mode) {
      inVault=mode==='vault';
      if(inVault) deck=true;
      returnToLab=false;
      dialog.setAttribute('aria-label',inVault?'The Vault':'ORACLE');
      dialog.showModal(); menu();
    }
  };
}
