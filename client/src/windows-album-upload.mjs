// Upload at most two attachments at a time. Never use completion order to
// construct the album. Keep successful receipts for a retry of the same draft.
export async function uploadWindowsAlbum(files,signal,send,report){
 const parts=files.map(f=>({total:f.size,sent:f.uploaded?f.size:0,done:!!f.uploaded,started:false}));
 let next=0,failure=null,lastReport=-Infinity;
 function progress(force=false){
  if(signal.aborted)return;
  const now=performance.now();
  if(!force&&now-lastReport<65)return;
  lastReport=now;
  report({parts:parts.map(p=>({...p}))});
 }
 async function worker(){
  while(!failure&&next<files.length){
   signal.throwIfAborted();
   const index=next++,file=files[index],part=parts[index];
   if(file.uploaded||!file.raw)continue;
   part.started=true;progress(true);
   try{
    file.uploaded=await send(file.raw,(sent,total)=>{
     part.sent=sent;part.total=total||file.size;progress();
    });
    part.done=true;part.sent=part.total;progress(true);
   }catch(error){failure??=error;}
  }
 }
 // Wait for the second worker to settle before discarding uploads on cancel.
 await Promise.allSettled([worker(),worker()]).then(results=>{
  for(const item of results)if(item.status==='rejected')failure??=item.reason;
 });
 signal.throwIfAborted();
 if(failure)throw failure;
}
