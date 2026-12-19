// node --test tests/oracle.test.mjs (Node 22.7+)
import test from 'node:test';
import assert from 'node:assert/strict';
import {zones,center,calibrate,shuffle,evidence,predict,initialWeights,learn,eyeVector,anchors,deckSlots} from '../frontend/js/oracle_model.js';

const fake = (z,step=40) => Array.from({length:Math.floor(4000/step)+1},(_,i)=>[i*step,z]);

test('deck calibration distinguishes 52 slots and excludes central fixation',()=>{
  const gaze = ([x,y])=>[x/20,y/20,x/20,y/20,x/10,y/10,0,0];
  const classify = calibrate(anchors.map(point=>[gaze(point)]),true);
  assert.equal(deckSlots.length,52);
  deckSlots.forEach((point,i)=>assert.equal(classify(gaze(point)),i));
  assert.equal(classify(gaze([4,2.5])),52);
  let deal = shuffle(null,52);
  assert.equal(evidence(fake(52),deal,4000),null);
  const passes = [];
  for (let i=0; i<3; i++) {
    const next = shuffle(deal);
    assert.equal(new Set(next).size,52);
    assert.ok(next.every((id,z)=>deal[z]!==id));
    passes.push(evidence(fake(next.indexOf(51)),next,4000));
    deal = next;
  }
  assert.equal(predict(passes,initialWeights()).ranking[0],51);
});

test('both irises and open eyes required',()=>{
  const a = {face:null};
  assert.equal(eyeVector(a,1280,720),null);
  const p = Array.from({length:478},()=>({x:.4,y:.4}));
  p[133].x=p[263].x=.5;
  p[468].x=p[473].x=.45;
  Object.assign(a,{face:{faceLandmarks:[p]},blendshapes:{},gazeX:0,gazeY:0,headYaw:0,headPitch:0});
  assert.equal(eyeVector(a,1280,720).length,8);
  a.blendshapes.eyeBlinkRight=.9;
  assert.equal(eyeVector(a,1280,720),null);
});

test('robust calibration handles outliers and distinguishes neutral gaze',()=>{
  const groups = [...zones,center].map(z=>{
    const x=(z%3)*.08, y=Math.floor(z/3)*.08;
    const v=[x,y,x,y,x,y,0,0];
    return [v,v,v.map(a=>a+100)];
  });
  const classify=calibrate(groups);
  groups.forEach(([v],z)=>assert.equal(classify(v),z));
});

test('shuffle moves every object and scores by identity across passes',()=>{
  let order = zones;
  const passes = [];
  for (let i=0; i<3; i++) {
    const next = shuffle(order);
    assert.deepEqual([...next].sort(),zones);
    assert.ok(order.every((id,z)=>next[z]!==id));
    order = next;
    passes.push(evidence(fake(order.indexOf(6)),order,4000));
  }
  const {ranking,features} = predict(passes,initialWeights());
  assert.equal(ranking[0],6);
  const updated = learn(initialWeights(),features,6);
  assert.ok(Math.abs(updated.reduce((a,b)=>a+b)-1)<1e-6);
});

test('reject tracking loss, center-only recall and isolated flashes',()=>{
  for (const samples of [[],fake(null),fake(8),fake(3,200),fake(2).map(([t],i)=>[t,i%2])]) {
    assert.equal(evidence(samples,zones,4000),null);
  }
});

test('gaze evidence uses time rather than frame counts and learns from feedback',()=>{
  const frames = [...fake(1,20).filter(([t])=>t<2000),...fake(2,50).filter(([t])=>t>=2000)];
  const f = evidence(frames,zones,4000);
  assert.ok(Math.abs(f[1][0]-f[2][0])<.02);
  assert.ok(f[2][3]>f[1][3]);
  assert.ok(learn(initialWeights(),f,2)[3] > initialWeights()[3]);
});
