import test from 'node:test';
import assert from 'node:assert/strict';
import {cloudText,draftDecision,draftKey,hasOverlay,checkedRemote} from '../client/src/cloud-draft.mjs';

const remote=(text,version=1)=>({text,version,emoji_entities:[]});
function local(text,base=null){
 const key=draftKey({text});
 return {initial:key,local:key,dirty:false,base,marker:null,revision:'local-id'};
}

test('A legacy draft is not silently uploaded and never replaced without consent',()=>{
 const state=local('Локальный текст');
 assert.equal(draftDecision(state,remote('',0)),'held');
 assert.equal(draftDecision(state,remote('Другая версия')),'conflict');
 assert.equal(draftDecision(state,remote('',7)),'conflict');
 state.local=draftKey({text:'Продолжаю писать'});state.dirty=true;
 assert.equal(draftDecision(state,remote('',0)),'write');
 assert.equal(draftDecision(state,remote('С телефона')),'conflict');
});

test('A newer server version may replace a restored draft only with a matching acknowledged revision',()=>{
 const state=local('До перезапуска');
 state.marker={version:4,revision:'different'};
 assert.equal(draftDecision(state,remote('С телефона',5)),'conflict');
 state.marker.revision=state.revision;
 assert.equal(draftDecision(state,remote('С телефона',5)),'adopt');
 assert.equal(draftDecision(state,remote('',5)),'adopt');
 assert.equal(draftDecision(local(''),remote('С телефона',5)),'adopt');
});

test('A stale write triggers a choice, an echoed POST does not generate another write',()=>{
 const state=local('Новый текст',remote('До правки',3));
 state.dirty=true;
 assert.equal(draftDecision(state,remote('До правки',3)),'write');
 assert.equal(draftDecision(state,remote('Изменено в Android',4)),'conflict');
 assert.equal(draftDecision(state,remote('Новый текст',4)),'matched');
 assert.equal(draftDecision(state,remote('До правки',2)),'conflict');
});

test('Sending before debounce and retrying an interrupted clear do not revive the submitted text',()=>{
 const state=local('Отправлено');
 state.dirty=true;state.local=draftKey({text:''});
 assert.equal(draftDecision(state,remote('Отправлено',5)),'write');
 state.base=remote('',5);state.marker={version:5,clearing:true};
 assert.equal(draftDecision(state,remote('Отправлено',5)),'write');
 assert.equal(draftDecision(state,remote('Новый текст',6)),'conflict');
 assert.equal(draftDecision(state,remote('',6)),'matched');
});

test('Cloud text keeps only custom emoji coordinates and excludes editor overlays',()=>{
 const draft={text:'Привет ☀',entities:[{start:7,length:1,id:'a'.repeat(32),name:'never upload this'}]};
 assert.deepEqual(cloudText(draft),{text:draft.text,emoji_entities:[{id:'a'.repeat(32),start:7,length:1}]});
 for(const patch of [{edit:{}},{reply:{}},{file:{}},{files:[{}]},{voice:true}])assert.equal(hasOverlay({...draft,...patch}),true);
 assert.equal(hasOverlay(draft),false);
 assert.throws(()=>checkedRemote({text:'',version:-1,emoji_entities:[]}));
 assert.throws(()=>checkedRemote({version:0}));
});
