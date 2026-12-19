import test from 'node:test';
import assert from 'node:assert/strict';
import {hand,forecast,nearest,signature,classify,interval} from '../frontend/js/vault_model.js';

test('imagery training needs every class and ignores fixed offsets',()=>{
  const path=Array.from({length:48},(_,i)=>[i%4,i%3]);
  const v=signature(path);
  assert.deepEqual(v,signature(path.map(([x,y])=>[x+5,y-3])));
  const rows=[{label:0,v}];
  assert.equal(classify(rows,v,2),null);
  rows.push({label:1,v:v.map(x=>x+2)});
  assert.equal(classify(rows,v,2),0);
  assert.equal(signature([]),null);
});
test('short forecast has bounded motion and stable positions',()=>{
  assert.deepEqual(forecast([0,.5],[1,.5],100),[-.15,.5]);
  assert.equal(nearest([3,2],[[2,1],[3,2]]),1);
  assert.equal(interval(0,0),'—');
  assert.equal(interval(5,10),'24–76%');
});
test('hand geometry distinguishes curled and extended fingers',()=>{
  const make=n=>{
    const p=Array.from({length:21},()=>({x:0,y:0,z:0}));
    for(let i=0;i<4;i++)for(let j=0;j<4;j++)p[5+i*4+j].x=i<n?j:j%2;
    return p;
  };
  assert.deepEqual([0,4,2,1].map(n=>hand(make(n))),[0,1,2,null]);
});
