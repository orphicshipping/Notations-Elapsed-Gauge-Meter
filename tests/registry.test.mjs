import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import * as registry from '../src/procedure.mjs';
import {evaluateFrame, demoEvidence} from '../src/evidence.mjs';

test('registry mirrors match runtime definitions and contain only existing demo procedure', async () => {
  const procedures=JSON.parse(await readFile(new URL('../spec/procedure-registry.json',import.meta.url),'utf8'));
  const quantities=JSON.parse(await readFile(new URL('../spec/quantity-registry.json',import.meta.url),'utf8'));
  assert.deepEqual(procedures,registry.PROCEDURE_REGISTRY);
  assert.deepEqual(quantities,registry.QUANTITY_REGISTRY);
  assert.deepEqual(Object.keys(procedures.procedures),[registry.PROCEDURE.id]);
  assert.equal(registry.getProcedure(registry.PROCEDURE.id),registry.PROCEDURE);
  assert.throws(()=>registry.getProcedure('station-thermal'),/Unknown procedure/);
  assert.throws(()=>registry.getProcedure('__proto__'),/Unknown procedure/);
  assert.throws(()=>{registry.QUANTITY_REGISTRY.quantities.power.canonicalUnit='°C';},TypeError);
});

test('limits route by procedure, quantity and unit without treating watts as temperature', () => {
  const id=registry.PROCEDURE.id;
  assert.deepEqual(registry.getQuantityLimit(id,'temperature','°C'),registry.PROCEDURE.temperature);
  assert.equal(registry.getQuantityLimit(id,'power','W'),null,'No power gate is declared; null is not conformance clearance');
  assert.throws(()=>registry.getQuantityLimit(id,'temperature','W'),/unit/);
  assert.throws(()=>registry.getQuantityLimit(id,'power','°C'),/unit/);
  assert.throws(()=>registry.getQuantityLimit(id,'unknown','W'),/quantity/);
  assert.throws(()=>registry.getQuantityLimit('unknown','power','W'),/procedure/);
});

test('v1 Celsius boundary and mandatory CPU remain unchanged until a separate schema contract', () => {
  for(const value of [79.99999999999999,80,81]){
    const s=demoEvidence();s.frames=s.frames.slice(0,1);s.frames[0].readings[0].value=value;
    assert.equal(evaluateFrame(s,0).status,value<80?'offline-checks-only':'refused');
  }
  const s=demoEvidence();s.frames=s.frames.slice(0,1);s.frames[0].readings=s.frames[0].readings.slice(0,1);
  assert.match(evaluateFrame(s,0).reasons.join(' '),/cpu.temperature: required reading is missing/);
});
