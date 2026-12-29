import test from 'node:test';
import assert from 'node:assert/strict';
import {CallRecovery} from '../client/src/call-recovery.mjs';

function legacyCall(t){
  t.mock.timers.enable({apis:['setTimeout']});
  const call={id:'a'.repeat(32),status:'active',media_reporting:false};
  const failures=[],requests=[];
  const pc={connectionState:'disconnected'};
  const recovery=new CallRecovery({
    pc,getCall:()=>call,isCurrent:()=>true,onPhase:()=>{},onFailure:e=>failures.push(e),
    request:(...args)=>requests.push(args)
  });
  t.after(()=>recovery.dispose());
  return {pc,call,recovery,failures,requests};
}

test('a legacy peer reconnecting during the grace period keeps the call open',async t=>{
  const {pc,call,recovery,failures,requests}=legacyCall(t);
  await recovery.disconnected();
  t.mock.timers.tick(10000);
  pc.connectionState='connected';
  await recovery.sync(call);
  t.mock.timers.tick(20001);
  assert.deepEqual(failures,[]);
  assert.deepEqual(requests,[]);

  // The next disconnect still needs its own full timeout.
  pc.connectionState='failed';
  await recovery.disconnected();
  t.mock.timers.tick(19999);
  assert.deepEqual(failures,[]);
  t.mock.timers.tick(1);
  assert.equal(failures.length,1);
});

test('legacy disconnect timeout remains bounded across repeated events and stops on disposal',async t=>{
  const {pc,recovery,failures}=legacyCall(t);
  await recovery.disconnected();
  t.mock.timers.tick(15000);
  pc.connectionState='failed';
  await recovery.disconnected();
  t.mock.timers.tick(5000);
  assert.equal(failures.length,1);
  recovery.dispose();
  await recovery.disconnected();
  t.mock.timers.tick(20001);
  assert.equal(failures.length,1);
});
