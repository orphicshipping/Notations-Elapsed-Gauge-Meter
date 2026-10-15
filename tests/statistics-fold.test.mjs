import test from 'node:test';
import assert from 'node:assert/strict';
import {foldValues} from '../src/scientific-core.mjs';
test('statistics folds a 250000-sample synthetic series without argument spreading',()=>{
 const values=Array.from({length:250000},(_,i)=>i%100);
 const result=foldValues(values);
 assert.equal(result.minimum,0);assert.equal(result.maximum,99);
 assert.equal(result.mean,values.reduce((mean,value,i)=>mean+(value-mean)/(i+1),0));
});
test('statistics preserves original empty, signed-zero and arithmetic fold semantics',()=>{
 for(const values of [[],[0,-0],[-0,0],[-0],[-3,2,9],[1e308,1e308],[-1e308,1e308]]){
  const expected={minimum:values.length?Math.min(...values):null,maximum:values.length?Math.max(...values):null,mean:values.length?values.reduce((mean,value,i)=>mean+(value-mean)/(i+1),0):null};
  assert.deepEqual(foldValues(values),expected);
 }
});
