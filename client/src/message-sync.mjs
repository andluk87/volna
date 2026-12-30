// Views may contain old pages as well as messages from several forum topics.
export function newest(old,row){
 return old&&(old.sync_revision??-1)>(row.sync_revision??-1)?old:row;
}

export function merge(current,rows){
 const all=new Map(current.map(m=>[m.id,m]));
 for(const row of rows)all.set(row.id,newest(all.get(row.id),row));
 return [...all.values()].sort((a,b)=>a.id-b.id);
}

export async function changedHistory(messages,fetchChanges,stale){
 const groups=new Map(),updates=new Map(),removed=new Set();
 for(const m of messages){
  if(!Number.isSafeInteger(m?.id)||m.id<=0||!m.chat_id)continue;
  if(!groups.has(m.chat_id))groups.set(m.chat_id,new Map());
  const group=groups.get(m.chat_id);
  group.set(m.id,Math.min(m.sync_revision??-1,group.get(m.id)??Infinity));
 }
 for(const [chat,group] of groups){
  const all=[...group].sort((a,b)=>a[0]-b[0]);
  for(let offset=0;offset<all.length;offset+=1000){
   let batch=all.slice(offset,offset+1000);
   while(batch.length){
    if(stale())return null;
    const data=await fetchChanges(chat,batch);
    if(stale())return null;
    if(!Array.isArray(data?.updates)||!Array.isArray(data?.removed))break;
    for(const id of data.removed)if(group.has(id))removed.add(id);
    for(const row of data.updates)if(row.chat_id===chat&&group.has(row.id))updates.set(row.id,row);
    const cursor=data.updates.at(-1)?.id;
    if(!data.more||!Number.isSafeInteger(cursor)||cursor<batch[0][0])break;
    batch=batch.filter(([id])=>id>cursor);
   }
  }
 }
 return {updates,removed};
}

export function applyHistoryChanges(rows,{updates,removed},pins=false,forum=false){
 return rows.map(row=>updates.has(row.id)?newest(row,updates.get(row.id)):row)
  .filter(row=>!removed.has(row.id)&&(!pins||row.pinned&&!row.deleted_at)&&(!forum||!row.deleted_at));
}
