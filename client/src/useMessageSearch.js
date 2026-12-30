import {useEffect,useRef,useState} from 'react';
import {request} from './api';
import {isEmoji} from '../../shared/emoji-text.mjs';

export function savedQuery(input,saved){
 const query=input.trim(),match=saved&&/^тег:(\S+)(?:\s+|$)/iu.exec(query);
 return match&&isEmoji(match[1])?{tag:match[1],query:query.slice(match[0].length)}:{tag:'',query};
}

const empty={rows:[],more:false,busy:false,error:''};

// The first page and all continuations share the lifetime of a single query.
// A late page from a different chat must never append to the current results.
export default function useMessageSearch(token,input,{chat=null,forum=false,saved=false}={}){
 const {tag,query}=savedQuery(input,saved&&chat&&!forum),enabled=!!token&&(!!tag||query.length>=(chat?1:2));
 const path=chat?`/chats/${chat}/${forum?'messages?forum=1&':'search?'}`:'/search/messages?';
 const url=enabled?path+'q='+encodeURIComponent(query)+(tag?'&tag='+encodeURIComponent(tag):''):'';
 const [page,setPage]=useState(empty),next=useRef(null);
 useEffect(()=>{
  if(!url){setPage(empty);return;}
  const controller=new AbortController(),{signal}=controller;
  let before=null,busy=false;
  async function load(){
   if(busy||signal.aborted)return;
   busy=true;
   setPage(current=>({...current,busy:true,error:''}));
   try{
    const data=await request(url+(before?'&before='+before:''),token,undefined,signal);
    if(signal.aborted)return;
    const rows=forum?data.reverse():data;
    const append=before!==null;
    before=rows.at(-1)?.id;
    setPage(current=>({rows:append?[...current.rows,...rows]:rows,more:rows.length===50,busy:false,error:''}));
   }catch(e){
    if(!signal.aborted)setPage(current=>({...current,busy:false,error:e.message||'Не удалось выполнить поиск'}));
   }finally{busy=false;}
  }
  setPage({...empty,busy:true});
  next.current=load;
  const timer=setTimeout(load,chat?250:300);
  return()=>{clearTimeout(timer);controller.abort();next.current=null;};
 },[url,token,chat,forum]);
 return {...page,loadMore:()=>next.current?.()};
}
