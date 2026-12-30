import {useState,useEffect,useRef,useCallback} from 'react';
import {readDrafts,writeDrafts,clearDrafts,originalDraft} from './drafts.mjs';
import {restoreComposers,storeDraftChanges} from './outgoing.mjs';

const storage={getItem:key=>sessionStorage.getItem(key),setItem:(key,value)=>sessionStorage.setItem(key,value),removeItem:key=>sessionStorage.removeItem(key)};
const demoStorage={getItem:key=>storage.getItem('demo.'+key),setItem:(key,value)=>storage.setItem('demo.'+key,value),removeItem:key=>storage.removeItem('demo.'+key)};
const storeFor=id=>id===-1?demoStorage:storage;
const migrated=id=>'volna.drafts.imported.'+id;
const storageId=id=>id===-1?1:id;

export default function useDrafts(userId){
 const [state,setState]=useState({owner:null,items:{}}),[failed,setFailed]=useState(false);
 const owner=useRef(null),previous=useRef({}),restored=useRef(new WeakSet());
 useEffect(()=>{
  let live=true;
  if(userId>0){
   try{
    const key='volna.drafts.v1.'+userId,old=localStorage.getItem(key);
    if(old&&!sessionStorage.getItem(key))sessionStorage.setItem(key,old);
    localStorage.removeItem(key);
   }catch{}
  }
  owner.current=userId||null;
  const initial=readDrafts(storeFor(userId),storageId(userId));
  previous.current=initial;
  setState({owner:owner.current,items:initial});
  setFailed(false);
  let imported=false;
  try{imported=sessionStorage.getItem(migrated(userId))==='1';}catch{}
  if(userId>0)restoreComposers(userId,imported?{}:initial).then(saved=>{
   if(!live||owner.current!==userId)return;
   try{sessionStorage.setItem(migrated(userId),'1');}catch{}
   for(const draft of Object.values(saved))restored.current.add(draft);
   // An editor already touched while storage was opening always wins.
   setState(current=>{
    if(current.owner!==userId)return current;
    const items={...current.items};
    for(const id of new Set([...Object.keys(initial),...Object.keys(saved)])){
     if(current.items[id]!==initial[id])continue;
     if(saved[id])items[id]=saved[id];
     else delete items[id];
    }
    return {owner:userId,items,ready:true};
   });
  }).catch(()=>{if(live)setFailed(true);});
  return()=>{live=false;};
 },[userId]);
 useEffect(()=>{
  if(!userId||state.owner!==userId||owner.current!==userId)return;
  const changes=[];
  for(const key of new Set([...Object.keys(previous.current),...Object.keys(state.items)])){
   const current=state.items[key],old=previous.current[key];
   if(current===old||!current||restored.current.has(originalDraft(current)))continue;
   if(originalDraft(current)!==originalDraft(old))changes.push([Number(key),originalDraft(current),originalDraft(old)]);
  }
  previous.current=state.items;
  const cached=writeDrafts(storeFor(userId),storageId(userId),state.items);
  if(!cached)setFailed(true);
  if(changes.length)storeDraftChanges(userId,changes)
   .then(()=>{if(owner.current===userId&&cached)setFailed(false);})
   .catch(()=>{if(owner.current===userId)setFailed(true);});
 },[state,userId]);
 const setDrafts=useCallback(update=>setState(previous=>{
  const id=owner.current,items=previous.owner===id?previous.items:{};
  return {...previous,owner:id,items:typeof update==='function'?update(items):update};
 }),[]);
 const clear=useCallback(()=>{
  clearDrafts(storeFor(owner.current),storageId(owner.current));
  owner.current=null;
  setState({owner:null,items:{}});
 },[]);
 return [state.owner===userId?state.items:{},setDrafts,clear,failed,userId>0&&state.owner===userId&&state.ready===true];
}
