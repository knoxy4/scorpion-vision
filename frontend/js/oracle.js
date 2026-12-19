import {
  zones, center, eyeVector, shuffle, calibrate, typical, evidence, predict, initialWeights, learn,
  deckSlots, anchors
} from './oracle_model.js';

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
  shuffle: 'Find the same card in three full deals. Every card moves between deals.',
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
const board = order => order.map((id,z) => order.length===52
  ? `<div class="o-dealt" style="${cardPoint(deckSlots[z])}">${cards[id].face}</div>`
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
  function menu(message='') {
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
        ${summary()}
        <footer>Chance · ${deck?'1.92%':'12.5%'} &nbsp; / &nbsp; ${persistent ? 'Scores and weights saved locally' : 'Session only'}
        ${button('reset','Reset')}</footer>
      </div>
    </div>`);
    main.querySelector('[role=status]').textContent = message;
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
            sample(elapsed, eyeVector(a,video.videoWidth,video.videoHeight));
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
        if (guess===z || (deck && deckSlots[guess] &&
            deckSlots[z].every((v,j)=>Math.abs(v-deckSlots[guess][j])<=1))) correct++;
      }
    }
    if (correct < 5) return menu(`Gaze check ${correct}/8. Need 5. Hold your head still and recalibrate.`);
    validation = correct;
    classify = model;
    menu();
  }

  async function trial(run) {
    const passes = [];
    let order;
    for (let i=0; i<(mode==='shuffle'?3:1); i++) {
      order = shuffle(order,deck ? cards.length : zones.length);
      const browse = deck ? 12000 : 6000;
      const ghost = mode==='ghost';
      if (!await phase(run,dot(center) + `<small class="o-step">${i?'KEEP YOUR CHOICE':'CHOOSE ONE'} · ${modes[mode][0]}</small>`,1200)) return;
      // No calls to the face tracker during memorization. Recenter and
      // flush temporal smoothing before the blank-screen measurement.
      if (ghost) {
        if (!await phase(run,board(order),browse)) return;
        if (!await phase(run,dot(center),1400,()=>{})) return;
      }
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
        frames.push([t-settle, v && classify(typical(recent.map(row=>row.v)))]);
      })) return;
      const pass = evidence(frames,order,duration-settle);
      if (!pass) {
        record().skipped++;
        save();
        return menu('No guess. Too little stable off-center gaze or tracking lost. Check lighting and calibration.');
      }
      passes.push(pass);
    }
    locked = predict(passes,record().weights);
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
    const {ranking,features,scores} = locked;
    locked = null;
    const s = record();
    const rank = ranking.indexOf(answer)+1;
    s.n++;
    if (rank===1) s.hits++;
    if (rank<=2) s.pairs++;
    s.weights = learn(s.weights,features,answer);
    save();
    panel(heading(modes[mode][0],rank===1?'Direct hit':'Your choice ranked '+rank+' of '+ranking.length) +
      `<div class="o-guess">${deck ? cards[ranking[0]].title : label(ranking[0])}</div>
      <p>You chose ${deck ? cards[answer].title : objects[answer][0]}. Bars show relative gaze evidence.</p>
      <div class="o-bars">${ranking.slice(0,8).map(id =>
        `<div class="${id===answer?'picked':''}">${deck ? cards[id].short : objects[id][0]}<i style="width:${percent(scores[id]/scores[ranking[0]])}"></i></div>`
      ).join('')}</div>` + summary() + (classify ? button('start','Play again') : '') + button('menu','Experiments'));
  }

  main.onclick = async e => {
    const action = e.target.closest('button')?.dataset.action;
    if (!action) return;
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
    else if (action==='setup') await setup();
    else if (action==='menu') menu();
    else if (action==='reset') {
      if (confirm('Clear scores and learned weights for '+modes[mode][0]+'?')) {
        stats[statKey()] = fresh(); save(); menu();
      }
    } else if (action==='start' || action==='calibrate') {
      const run = ++token;
      try {
        if (action==='calibrate') await train(run);
        else if (classify) await trial(run);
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
    if (locked) { record().skipped++; save(); locked=null; }
    if (owned) video.srcObject?.getTracks().forEach(t=>t.stop());
    video.srcObject = null;
    classify = null;
    dialog.prepend(video);
    main.replaceChildren();
  };
  return {
    get open() { return dialog.open; },
    show() { dialog.showModal(); menu(); }
  };
}
