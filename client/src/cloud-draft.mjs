// The cloud protocol only carries composer text and custom emoji ranges.
// Keep attachment metadata, quotes and message edits in the local editor.
export function cloudText(draft) {
 const text = typeof draft?.text === 'string' ? draft.text : '';
 const spans = draft?.entities ?? draft?.emoji_entities;
 const emoji_entities = (Array.isArray(spans) ? spans : []).map(({id,start,length})=>({id,start,length}));
 return {text,emoji_entities};
}
export const draftKey = draft => JSON.stringify(cloudText(draft));
export const hasOverlay = draft => !!(draft?.edit || draft?.file || draft?.files?.length || draft?.reply || draft?.voice);

export function checkedRemote(row) {
 if(!Number.isSafeInteger(row?.version) || row.version<0 || typeof row.text!=='string' ||
    row.text.length>4000 || !Array.isArray(row.emoji_entities))throw Error('Некорректный черновик');
 return {...cloudText(row),version:row.version};
}

// The marker refers to an immutable IndexedDB draft revision. A stale marker
// alone is never permission to discard restored text or an offline change.
export function draftDecision({initial,local,dirty,base,marker,revision},remote) {
 const incoming=draftKey(remote);
 if(base && remote.version<base.version)return 'conflict';
 if(local===incoming)return 'matched';
 if(dirty && marker?.clearing && marker.version===remote.version && !JSON.parse(local).text)return 'write';
 if(base && remote.version===base.version && draftKey(base)===incoming)
  return dirty?'write':'held';
 if(dirty)return (!base && (remote.version===0 || incoming===initial))?'write':'conflict';
 if(base && local===draftKey(base))return 'adopt';
 if(!base && marker && marker.revision===revision && marker.version<remote.version)return 'adopt';
 if(!base && !JSON.parse(local).text)return 'adopt';
 if(!base && remote.version===0)return 'held';
 return 'conflict';
}
