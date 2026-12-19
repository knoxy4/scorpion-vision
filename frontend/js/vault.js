import {shuffle} from './oracle_model.js';
import {nearest,signature,classify,hand,interval,forecast} from './vault_model.js';

const tests=[
  ['Memory Projector','Compare where you looked with where you remember looking.'],
  ['Mental Geometry','Train a shape classifier on blank-screen eye movements.'],
  ['Rock Paper Scissors','Lock a prediction before your hand enters the frame.'],
  ['Invisible Keyboard','Recall a vanished letter grid, one character at a time.'],
  ['Digital Doppelgänger','Compare your live face with a half-second motion forecast.'],
  ['Experiment Creator','Design a timed choice or recall experiment.']
];
const shapes=['Circle','Triangle','Square','Star'], moves=['Rock','Paper','Scissors'];
const esc=x=>String(x).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
const btn=(id,text)=>`<button data-action="${id}">${text}</button>`;
const center='<span class="o-dot" style="left:50%;top:50%"></span>';
const percent=x=>Math.round(x*100)+'%';
const key='scorpion.vault.v1';
const grid=(n,cols)=>Array.from({length:n},(_,i)=>[(i%cols+.5)*9/cols-.5,(Math.floor(i/cols)+.5)*6/Math.ceil(n/cols)-.5]);
const place=([x,y])=>`left:${100*(x+.5)/9}%;top:${100*(y+.5)/6}%`;
const tiles=(labels,spots)=>labels.map((l,i)=>`<span class="v-item" style="${place(spots[i])}">${esc(l)}</span>`).join('');
const choice=(samples,spots)=>{
  if(samples.length<8) return null;
  const weights=spots.map(()=>0);
  for(const p of samples) weights[nearest(p,spots)]++;
  return weights.indexOf(Math.max(...weights));
};

export function createVault({panel,phase,video,vision,ready,project,setup,run,valid}){
  let db,warning='',selected,scene,detector,config,round,buffer='',pending;
  try { db=JSON.parse(localStorage.getItem(key)); } catch { warning='Storage unavailable.'; }
  db??={models:[[],[]],results:[],protocols:[]};
  const save=()=>{try{localStorage.setItem(key,JSON.stringify(db));}catch{warning='Changes are session only.';}};
  const root=()=>document.querySelector('#oracle main');
  function page(title,body){
    panel(`<section class="vault"><small>SCORPION / 06 &nbsp; + &nbsp; THE VAULT</small>
      <h2>${title}</h2>${body}<p role="status">${esc(warning)}</p></section>`);
  }
  const back=()=>btn('menu','All experiments');
  const start=()=>btn('v-start','Begin')+back();
  function cleanup(){
    if(scene) URL.revokeObjectURL(scene);
    scene=null; pending=null; buffer='';
    detector?.close(); detector=null;
  }
  function home(msg=''){
    cleanup();
    page('The Vault',`<p>${ready()?'Gaze calibrated · keep this window and posture steady.':'Use a webcam and follow 15 dots, then 8 checks.'}</p>
      ${ready()?'':btn('v-setup','Calibrate webcam')}
      <div class="v-list">${tests.map(([name,info],i)=>btn('v-'+i,`<em>0${i+1}</em><b>${name}</b><span>${info}</span>`)).join('')}</div>
      ${btn('v-history','Results · '+db.results.length)}${ready()?btn('v-setup','Recalibrate'):''}
      <p>Experimental predictions. Features, protocols and results stay in this browser. Esc exits.</p><p>${esc(msg)}</p>`);
  }
  const title=()=>tests[selected][0];
  function record(metric,note,hit=null,n=0,details={}){
    db.results.unshift({at:new Date().toISOString(),test:title(),metric,note,hit,n,...details});
    db.results.length=Math.min(500,db.results.length);save();
  }
  function history(){
    const groups=new Map();
    for(const r of db.results.filter(r=>r.hit!=null)){
      const g=groups.get(r.metric)||{hits:0,total:0,n:r.n,base:0};
      g.base+=Number(r.baselineHit===true);
      g.total++;g.hits+=Number(r.hit);groups.set(r.metric,g);
    }
    page('Results',back()+btn('v-export','Export JSON')+btn('v-clear','Clear Vault data')+
      [...groups].map(([name,g])=>`<p><b>${esc(name)}</b> · ${g.hits}/${g.total} correct · ${percent(g.hits/g.total)} · 95% interval ${interval(g.hits,g.total)} · past favorite ${percent(g.base/g.total)} · uniform chance ${percent(1/g.n)}</p>`).join('')+
      '<p>Approximate Wilson intervals. Learning and repeated choices can make rounds dependent. Training is excluded from accuracy.</p>'+
      db.results.slice(0,40).map(r=>`<div class="v-row">${new Date(r.at).toLocaleString()} · ${esc(r.metric)}<br><b>${esc(r.note)}</b></div>`).join(''));
  }
  function intro(){
    const text=[
      'Choose a local picture. Study it for 8 seconds, then picture it on the blank screen for 5 seconds. Compare the two gaze maps.',
      'Imagine one shape on the blank screen for 5 seconds. Label your attempt afterward. Give each shape at least one example to unlock predictions. Try imagining without tracing.',
      'Keep your hand hidden. Decide during the countdown. After the guess locks, show your throw with fingers pointing up for 3 seconds. Confirm the camera reading or correct it.',
      'Study the alphabet for 7 seconds. When it disappears, look where your next letter was for 2 seconds. Repeat to compose text.',
      'Move slowly for 20 seconds. The light mesh follows your face. Orange shows a 500 ms extrapolation. We compare it to holding still using nose position error.'
    ];
    if(selected===5) return creator();
    const counts=selected===1?shapes.map((s,i)=>s+' '+db.models[0].filter(r=>r.label===i).length).join(' · '):'';
    page(title(),`<p>${text[selected]}</p><p>${counts}</p>`+
      (selected===0?'<input type="file" accept="image/png,image/jpeg,image/webp" id="v-file">':'')+start());
  }
  function creator(c={}){
    page(title(),`<label>Name<input id="v-name" maxlength="40" value="${esc(c.name||'Choice study')}"></label>
      <label>2–16 distinct words, symbols or cards separated by commas<textarea id="v-labels" maxlength="320">${esc(c.labels?.join(', ')||'A♠, K♥, Q♣, J♦')}</textarea></label>
      <label>Viewing seconds<input id="v-view" type="number" min="2" max="30" value="${c.view??6}"></label>
      <label>Recall seconds · 0 scores viewing instead<input id="v-recall" type="number" min="0" max="30" value="${c.recall??0}"></label>
      <label>Rounds<input id="v-count" type="number" min="1" max="50" value="${c.count??5}"></label>
      <label><input id="v-random" type="checkbox" ${c.random===false?'':'checked'}> Randomize each layout</label>
      <label><input id="v-signals" type="checkbox" ${c.signals?'checked':''}> Include blink count, head rotation range and brow movement</label>
      <p>Choose a target privately. Recall runs measure the blank screen only. Record your answer after each reveal.</p>
      ${btn('v-save','Save protocol')}${start()}<hr>
      ${db.protocols.map((p,i)=>btn('load-'+i,esc(p.name))).join('')}`);
  }
  function read(){
    const field=id=>root().querySelector('#v-'+id);
    const labels=field('labels').value.split(',').map(x=>x.trim());
    const name=field('name').value.trim();
    if(!name||labels.length<2||labels.length>16||new Set(labels).size!==labels.length||labels.some(x=>!x||x.length>18))
      throw Error('Enter a name and 2–16 unique labels up to 18 characters each.');
    function number(id){
      const f=field(id);
      if(!f.value||!f.checkValidity()) throw Error('Check timing and round limits.');
      return +f.value;
    }
    return {name,labels,view:number('view'),recall:number('recall'),count:number('count'),random:field('random').checked,signals:field('signals').checked};
  }
  async function collect(id,html,ms,metrics){
    const points=[];
    let blinking=false;
    if(!await phase(id,html,ms,(t,v,a)=>{
      if(metrics && t>350 && a.face?.faceLandmarks?.length){
        if(a.blinkActive&&!blinking)metrics.blinks++;
        blinking=a.blinkActive;
        metrics.yaw.push(a.headYaw);
        metrics.brow.push(a.blendshapes.browInnerUp||0);
      }
      if(v && t>350){
        const p=project(v);
        if(p)points.push(p);
      }
    })) return null;
    if(points.length<Math.max(8,ms/250)) throw Error('Too few tracked frames. Improve lighting and retry.');
    return points;
  }
  async function recall(id,ms,metrics){
    if(!await phase(id,center,1200,()=>{}))return null;
    return collect(id,'',ms,metrics);
  }
  async function memory(id){
    if(!scene){
      const file=root().querySelector('#v-file').files[0];
      if(!file)throw Error('Choose a picture first.');
      scene=URL.createObjectURL(file);
    }
    const image=new Image();image.src=scene;await image.decode();
    if(!valid(id))return;
    const observed=await collect(id,`<img class="v-scene" src="${scene}">`,8000);
    if(!observed)return;
    const remembered=await recall(id,5000);
    if(!remembered)return;
    const spots=grid(54,9);
    const maps=[observed,remembered].map(points=>{
      const bins=spots.map(()=>0);
      for(const p of points)bins[nearest(p,spots)]+=1/points.length;
      return bins;
    });
    const overlap=percent(maps[0].reduce((s,x,i)=>s+Math.min(x,maps[1][i]),0));
    record(title(),overlap+' spatial overlap');
    page(title(),`<p>${overlap} overlap across 54 screen regions. This compares gaze locations, not memory accuracy.</p>`+
      maps.map((m,j)=>`<b>${j?'Recall':'Viewing'}</b><div class="v-map" style="--screen:${innerWidth}/${innerHeight}"><img src="${scene}">${m.map((x,i)=>`<i style="${place(spots[i])};opacity:${Math.sqrt(x/Math.max(...m))}"></i>`).join('')}</div>`).join('')+start());
  }
  function feedback(labels,guess,extra=''){
    const previous=db.results.filter(r=>r.test===title() && (selected!==5||r.protocol===JSON.stringify(config)));
    const counts=labels.map(label=>previous.filter(r=>r.answer===label).length);
    pending.baseline=shuffle(null,labels.length).sort((a,b)=>counts[b]-counts[a])[0];
    page(title(),`<h3>${guess==null?'Training round':'Prediction · '+esc(labels[guess])}</h3><p>${esc(extra)}</p>`+
      labels.map((l,i)=>btn('answer-'+i,esc(l))).join('')+back());
  }
  async function geometry(id){
    const points=await recall(id,5000);
    if(!points)return;
    const v=signature(points), guess=classify(db.models[0],v,4);
    pending={guess,v,labels:shapes};
    feedback(shapes,guess,'Which shape did you imagine?');
  }
  async function rps(id){
    if(!detector){
      page(title(),'<p>Loading MediaPipe hand tracker…</p>'+back());
      const task=await vision._visionMod.HandLandmarker.createFromOptions(vision._fileset,{
        baseOptions:{modelAssetPath:'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task'},
        runningMode:'VIDEO',numHands:1});
      if(!valid(id)){task.close();return;}
      detector=task;
    }
    const samples=[];
    for(const k of [3,2,1]) if(!await phase(id,`<h2>${k}</h2>`,900,(_,v)=>{if(v)samples.push(v.slice(0,6));}))return;
    const v=signature(samples);
    if(!v)throw Error('Keep your eyes visible during the countdown.');
    const learned=classify(db.models[1],v,3);
    const guess=learned??shuffle(null,3)[0];
    const votes=[0,0,0];
    if(!await phase(id,'<h2>Locked · show your hand</h2>',3000,t=>{
      if(t<500)return;
      const gesture=hand(detector.detectForVideo(video,performance.now()).landmarks[0]);
      if(gesture!=null)votes[gesture]++;
    }))return;
    const seen=Math.max(...votes)>=4?moves[votes.indexOf(Math.max(...votes))]:'Unclear';
    pending={guess,v,labels:moves,training:learned==null};
    feedback(moves,guess,`${learned==null?'Random warm-up. ':''}Camera saw ${seen}. Confirm your actual throw below.`);
  }
  async function keyboard(id,preview=true){
    const letters=Array.from('ABCDEFGHIJKLMNOPQRSTUVWXYZ'),spots=grid(26,7);
    if(preview && !await phase(id,tiles(letters,spots),7000))return;
    const points=await recall(id,2000);
    if(!points)return;
    const letter=letters[choice(points,spots)];
    buffer+=letter;
    record(title(),'Estimated '+letter);
    page(title(),`<h3>${buffer}</h3>`+btn('v-next','Next letter')+btn('v-start','Show grid again')+btn('v-delete','Backspace')+back());
  }
  async function twin(id){
    const queue=[];
    let previous,ghost,ctx,err=0,still=0,n=0;
    if(!await phase(id,'<canvas class="v-twin" width="960" height="540"></canvas>',20000,(t,v,a)=>{
      const p=a.face?.faceLandmarks?.[0];
      if(!p)return;
      ctx??=root().querySelector('canvas').getContext('2d');
      ctx.clearRect(0,0,960,540);
      const now=p.flatMap(l=>[1-l.x,l.y]);
      function draw(arr,color){
        ctx.fillStyle=color;
        for(let i=0;i<arr.length;i+=2)ctx.fillRect(arr[i]*960,arr[i+1]*540,2,2);
      }
      const nose=[now[2],now[3]];
      if(previous && t-previous.t>=120){
        const next=ghost=forecast(now,previous.now,t-previous.t);
        queue.push({t,nose,next:[next[2],next[3]]});previous=null;
      }
      previous??={t,now};
      while(queue.length && t-queue[0].t>=500){
        const old=queue.shift();
        if(t-old.t>610)continue;
        const diff=q=>Math.hypot(q[0]-nose[0],q[1]-nose[1]);
        err+=diff(old.next);still+=diff(old.nose);n++;
      }
      if(ghost)draw(ghost,'#ff5824');
      draw(now,'#fff');
    }))return;
    if(!n)throw Error('No continuous face track. Retry with steady lighting.');
    const note='Mean nose error in normalized frame units · prediction '+(err/n).toFixed(3)+' · stationary '+(still/n).toFixed(3);
    record(title(),note);page(title(),'<p>'+note+'. Lower is better.</p>'+start());
  }
  async function custom(id){
    const labels=config.random?shuffle(null,config.labels.length).map(i=>config.labels[i]):config.labels;
    const spots=grid(labels.length,Math.ceil(Math.sqrt(labels.length)));
    const screen=tiles(labels,spots);
    let points;
    const metrics=config.signals?{blinks:0,yaw:[],brow:[]}:null;
    if(config.recall){
      if(!await phase(id,screen,config.view*1000))return;
      points=await recall(id,config.recall*1000,metrics);
    }else points=await collect(id,screen,config.view*1000,metrics);
    if(!points)return;
    const guess=choice(points,spots);
    const range=values=>Math.max(...values)-Math.min(...values);
    pending={labels,guess,signals:metrics&&{blinks:metrics.blinks,yaw:range(metrics.yaw),brow:range(metrics.brow)}};
    feedback(labels,guess,`Round ${round+1} / ${config.count}. Which did you choose?`);
  }
  function answer(i){
    const {guess,v,labels,training,baseline,signals}=pending;
    pending=null;
    if(v){
      const rows=db.models[selected-1];
      rows.push({label:i,v});if(rows.length>300)rows.shift();
    }
    const metric=selected===5?config.name+' · '+labels.length+' targets':title();
    const note='Choice '+labels[i]+(guess==null?' · training':' · guessed '+labels[guess])+
      (signals?` · ${signals.blinks} blinks · yaw ${signals.yaw.toFixed(1)}° · brow range ${signals.brow.toFixed(2)}`:'');
    record(metric,note,training||guess==null?null:guess===i,labels.length,{
      answer:labels[i],prediction:labels[guess],baselineHit:baseline===i,signals,
      protocol:selected===5?JSON.stringify(config):undefined,layout:labels
    });
    if(selected===5 && ++round<config.count)page(title(),'<p>'+esc(note)+'</p>'+btn('v-next','Next round')+back());
    else page(title(),'<p>'+esc(note)+'</p>'+btn('v-again','Again')+btn('v-history','Results')+back());
  }
  async function click(action){
    const id=run();
    try{
      if(action==='v-setup')return await setup();
      if(action==='v-history')return history();
      if(action==='v-clear'){
        if(confirm('Delete all Vault results, saved protocols and learned examples?')){
          localStorage.removeItem(key);db={models:[[],[]],results:[],protocols:[]};home();
        }
        return;
      }
      if(action==='v-export'){
        const link=document.createElement('a');
        link.href=URL.createObjectURL(new Blob([JSON.stringify(db)],{type:'application/json'}));
        link.download='vault.json';link.click();setTimeout(()=>URL.revokeObjectURL(link.href),1000);return;
      }
      if(!ready())return home('Calibrate the webcam first.');
      if(/^v-[0-5]$/.test(action)){selected=Number(action.slice(2));return intro();}
      if(action.startsWith('answer-'))return answer(+action.slice(7));
      if(action.startsWith('load-'))return creator(db.protocols[+action.slice(5)]);
      if(action==='v-save'){
        const c=read();db.protocols=[c,...db.protocols.filter(p=>p.name!==c.name)].slice(0,30);
        save();return creator(c);
      }
      if(action==='v-delete'){buffer=buffer.slice(0,-1);root().querySelector('h3').textContent=buffer||'—';return;}
      if(selected===5 && action!=='v-next'){
        if(action==='v-start')config=read();
        round=0;
      }
      await [memory,geometry,rps,()=>keyboard(id,action!=='v-next'),twin,custom][selected](id);
    }catch(e){
      if(!valid(id))return;
      if(root().querySelector('[role=status]') && selected!==0)root().querySelector('[role=status]').textContent=e.message;
      else home(e.message);
    }
  }
  return {home,cleanup,click};
}
