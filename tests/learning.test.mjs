import test from 'node:test';
import assert from 'node:assert/strict';
import {anchors,calibrate,deckSlots,initialWeights,shuffle} from '../frontend/js/oracle_model.js';
import {adaptiveDeal,addTarget,centerOffset,correction,fixations,labState,lockDeck,teach,windowSize} from '../frontend/js/oracle_learning.js';

const session=()=>labState({weights:initialWeights()});
const gaze=([x,y])=>[x/20,y/20,x/20,y/20,x/10,y/10,0,0];
const order=deckSlots.map((_,i)=>i);
const pass=(x=1)=>({stable:[{ms:800,time:.6,point:[x,0]}],order,quality:1});

test('project interpolates within cells and checks central drift',()=>{
  const c=calibrate(anchors.map(p=>[gaze(p)]),true);
  for(const [x,y] of [[1.4,3.75],[7.2,4],[0,0],[4,2.5]]) {
    const p=c.project(gaze([x,y]));
    assert.ok(Math.hypot(p[0]-x,p[1]-y)<.1);
  }
  assert.equal(centerOffset(Array(8).fill(gaze([1,1])),c),null);
  const rows=Array(8).fill(gaze([4.5,2.5]));
  assert.ok(c.project(rows[0],centerOffset(rows,c))[0]<4.25);
});

test('rejects unsupported targets and learns local corrections',()=>{
  const map={};
  assert.equal(addTarget(map,0,[7,4]),false);
  for(let i=0;i<4;i++) addTarget(map,0,[.7,.1]);
  assert.ok(correction(map,[.7,.1])[0]<.25);
  assert.ok(correction(map,[8,4])[0]>7.99);
});

test('soft attention preserves neighboring evidence and skips center or lost gaze',()=>{
  const f=p=>Array.from({length:51},(_,i)=>[40*i,p]);
  assert.equal(fixations(f([4,2.5]),2000,{}),null);
  assert.equal(fixations(f(null),2000,{}),null);
  const measured=fixations(f([.6,0]),2000,{});
  const {ranking,scores}=lockDeck([{...measured,order}],session(),.5);
  assert.equal(ranking[0],1);
  assert.ok(scores[0]>scores[3] && scores[0]>0);
});

test('adaptive shuffle separates the leaders and keeps all cards moving',()=>{
  let previous=order;
  for(let i=0;i<25;i++) {
    const ranking=shuffle(null,52);
    const next=adaptiveDeal(previous,ranking);
    assert.deepEqual([...next].sort((a,b)=>a-b),order);
    assert.ok(next.every((id,j)=>id!==previous[j]));
    const [[x,y],[u,v]]=ranking.slice(0,2).map(id=>deckSlots[next.indexOf(id)]);
    assert.ok(Math.hypot(x-u,y-v)>=4);
    previous=next;
  }
});

test('corrections change student bias without leaking labels into live or held-out rankings',()=>{
  const lab=session(), before=structuredClone(lab.active);
  const first=lockDeck([pass()],lab,.5);
  assert.equal(first.rival,null);
  teach(lab,first,0);
  assert.equal(lab.student.bias[0].n,1);
  assert.equal(lab.candidate.n,0);
  const second=lockDeck([pass()],lab,.5);
  teach(lab,second,0);
  const frozen=structuredClone(lab.candidate);
  teach(lab,lockDeck([pass()],lab,.5),0,true);
  assert.deepEqual(lab.candidate,frozen);
  assert.equal(lab.practice,1);
  assert.equal(lab.history.length,2);
  assert.deepEqual(lab.active,before);
  const restored=JSON.parse(JSON.stringify(lab));
  assert.deepEqual(restored.student,lab.student);
});

test('promotion requires a full future batch, more hits and better reciprocal rank',()=>{
  for(const outcome of ['win','tie','bad rank']) {
    const lab=session();
    teach(lab,lockDeck([pass()],lab,.5),0);
    const candidate=structuredClone(lab.candidate.model);
    for(let i=0;i<windowSize;i++) {
      assert.equal(lab.generation,0);
      const result=lockDeck([pass()],lab,.5);
      result.ranking=[1,0];
      result.rival=outcome==='tie' ? [1,0] : outcome==='bad rank' && i ? [1,2,3,0] : [0,1];
      teach(lab,result,0);
    }
    assert.equal(lab.generation,Number(outcome==='win'));
    assert.equal(lab.candidate.n,0);
    if (outcome==='win') assert.deepEqual(lab.active,candidate);
  }
});

test('a persistent synthetic 0.7-card miss is corrected from past labels alone',()=>{
  const lab=session();
  const play=()=>lockDeck([pass(1.7)],lab,.5);
  assert.equal(play().ranking[0],2);
  for(let i=0;i<1+2*windowSize;i++) teach(lab,play(),1);
  assert.equal(play().ranking[0],1);
  assert.equal(lab.generation,1);
});
