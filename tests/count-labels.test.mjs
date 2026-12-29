import {test} from 'node:test';
import assert from 'node:assert/strict';
import {chatCount,voteCount,memberCount} from '../client/src/count-labels.mjs';

test('Russian counters in chat lists, polls and groups use the right plural forms',()=>{
 assert.deepEqual([0,1,2,5,11,14,21,32,111].map(chatCount),
  ['0 чатов','1 чат','2 чата','5 чатов','11 чатов','14 чатов','21 чат','32 чата','111 чатов']);
 assert.equal(voteCount(1),'1 голос');
 assert.equal(voteCount(12),'12 голосов');
 assert.equal(memberCount(24),'24 участника');
});
