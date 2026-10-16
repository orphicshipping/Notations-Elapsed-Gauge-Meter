// SPDX-License-Identifier: AGPL-3.0-only
import {test} from 'node:test';import assert from 'node:assert/strict';import{parsePath,TriangleBuilder,rgba}from'../geometry.mjs';
test('path parser preserves disconnected intervals and relative commands',()=>{assert.deepEqual(parsePath('M1,2L3,4 M8 9h2v-3'),[[[1,2],[3,4]],[[8,9],[10,9],[10,6]]]);});
test('closed paths and implicit lines parse correctly',()=>assert.deepEqual(parsePath('M0 0 10 0 10 10Z'),[[[0,0],[10,0],[10,10],[0,0]]]));
test('unsupported primitives fail explicitly rather than fabricate marks',()=>assert.throws(()=>parsePath('M0 0Q1 2 3 4'),/Unsupported/));
test('display colours and alpha preserved',()=>{assert.deepEqual(rgba('#fa0',.25),[1,170/255,0,.25]);assert.deepEqual(rgba('rgb(0, 255, 128)'),[0,1,128/255,1]);});
test('thick lines create triangles with finite positions even at duplicate points',()=>{const b=new TriangleBuilder();b.stroke([[0,0],[0,0],[10,10],[20,0]],2,rgba('#fff'));assert.equal(b.positions.length,36);assert.ok(b.positions.every(Number.isFinite));});
test('dashed cursor is geometry with gaps',()=>{const b=new TriangleBuilder();b.stroke([[0,0],[0,14]],1,rgba('#fff'),[3,4]);assert.equal(b.positions.length,36);});
test('missing-data hatches stay bounded',()=>{const b=new TriangleBuilder();b.hatch(10,10,30,5);for(let i=0;i<b.positions.length;i+=3){assert.ok(b.positions[i]>=9.5&&b.positions[i]<=40.5);assert.ok(b.positions[i+1]>=9.5&&b.positions[i+1]<=15.5);}});
