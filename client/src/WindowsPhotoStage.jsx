import React,{useEffect,useLayoutEffect,useRef,useState} from 'react';
import {uploadSize} from './upload-transport.mjs';

const origin={x:0,y:0};
const distance=([a,b])=>Math.hypot(a.x-b.x,a.y-b.y);
const midpoint=([a,b])=>({x:(a.x+b.x)/2,y:(a.y+b.y)/2});
const limit=(n,max)=>Math.max(-max,Math.min(n,max));

export function MediaProgress({file}){
 return <div className="windows-media-progress" role="status">
  <span aria-hidden="true"/>{file.mime?.startsWith('video/')?'Загрузка видео…':'Загрузка фото…'}
  {file.size>0&&<small>{uploadSize(file.size)}</small>}
 </div>;
}

// The bounds stay stationary. Only their inner layer is composited, so the
// point under the pointer remains fixed while zooming into a rotated picture.
export default function WindowsPhotoStage({source,file,zoom,setZoom,rotation,onStep,onClose,onToggle,onError,blocked,error}){
 const bounds=useRef(null),image=useRef(null),tap=useRef(null);
 const pointers=useRef(new Map()),gesture=useRef(null);
 const [fit,setFit]=useState(null),[pan,setPan]=useState(origin),[drag,setDrag]=useState(origin);
 const rotated=rotation%180!==0;
 const ready=!!source&&fit?.source===source;
 function measure(){
  const el=bounds.current,picture=image.current;
  if(!el||!picture?.naturalWidth||!el.clientWidth||!el.clientHeight)return;
  const w=picture.naturalWidth,h=picture.naturalHeight;
  const ratio=Math.min(el.clientWidth/(rotated?h:w),el.clientHeight/(rotated?w:h));
  setFit({source,width:w*ratio,height:h*ratio,roomX:el.clientWidth,roomY:el.clientHeight});
 }
 useLayoutEffect(()=>{
  if(!source)return;
  const observer=new ResizeObserver(measure);
  observer.observe(bounds.current);
  measure();
  return()=>observer.disconnect();
 },[source,rotated]);
 useEffect(()=>()=>clearTimeout(tap.current),[]);
 function clamp(point,scale){
  if(scale<=1||!ready)return origin;
  const x=Math.max(0,((rotated?fit.height:fit.width)*scale-fit.roomX)/2);
  const y=Math.max(0,((rotated?fit.width:fit.height)*scale-fit.roomY)/2);
  return {x:limit(point.x,x),y:limit(point.y,y)};
 }
 const offset=clamp(pan,zoom);
 useLayoutEffect(()=>{
  if(offset.x!==pan.x||offset.y!==pan.y)setPan(offset);
 },[zoom,fit]);
 function zoomAt(value,point,base={pan:offset,zoom,point}){
  if(!ready||blocked)return;
  const rect=bounds.current.getBoundingClientRect();
  const scale=Math.min(4,Math.max(1,value));
  const x=rect.x+rect.width/2,y=rect.y+rect.height/2;
  setPan(clamp({
   x:point.x-x-(base.point.x-x-base.pan.x)*scale/base.zoom,
   y:point.y-y-(base.point.y-y-base.pan.y)*scale/base.zoom
  },scale));
  setZoom(scale);
 }
 // Chromium's delegated React wheel listener is passive. Prevent the native
 // page zoom here and coalesce high-resolution wheel events once per frame.
 const wheelZoom=useRef(null);
 wheelZoom.current=(delta,point)=>zoomAt(zoom*Math.exp(-delta*.002),point);
 useEffect(()=>{
  const stage=bounds.current.parentElement;
  let frame=0,delta=0,point;
  function wheel(e){
   e.preventDefault();
   if(!e.deltaY||pointers.current.size)return;
   point={x:e.clientX,y:e.clientY};
   delta+=e.deltaY*(e.deltaMode===1?16:e.deltaMode===2?stage.clientHeight:1);
   if(!frame)frame=requestAnimationFrame(()=>{
    wheelZoom.current(limit(delta,360),point);delta=0;frame=0;
   });
  }
  stage.addEventListener('wheel',wheel,{passive:false});
  return()=>{cancelAnimationFrame(frame);stage.removeEventListener('wheel',wheel);};
 },[]);
 function begin(e){
  if(e.button!==0||blocked||!ready||pointers.current.size>=2)return;
  e.preventDefault();e.currentTarget.setPointerCapture(e.pointerId);
  const point={x:e.clientX,y:e.clientY};
  pointers.current.set(e.pointerId,point);
  const pair=[...pointers.current.values()];
  gesture.current={point:pair.length===2?midpoint(pair):point,pan:offset,zoom,
   distance:pair.length===2?Math.max(1,distance(pair)):0,moved:false};
 }
 function move(e){
  const g=gesture.current;
  if(!g||!pointers.current.has(e.pointerId))return;
  pointers.current.set(e.pointerId,{x:e.clientX,y:e.clientY});
  if(g.distance){
   const pair=[...pointers.current.values()];
   if(pair.length===2)zoomAt(g.zoom*distance(pair)/g.distance,midpoint(pair),g);
   return;
  }
  const dx=e.clientX-g.point.x,dy=e.clientY-g.point.y;
  if(!g.moved&&Math.hypot(dx,dy)<5)return;
  g.moved=true;
  if(g.zoom>1)setPan(clamp({x:g.pan.x+dx,y:g.pan.y+dy},g.zoom));
  else setDrag(Math.abs(dx)>Math.abs(dy)?{x:dx,y:0}:{x:0,y:Math.max(0,dy)});
 }
 function cancel(){pointers.current.clear();gesture.current=null;setDrag(origin);}
 function end(e){
  const g=gesture.current;
  if(!pointers.current.delete(e.pointerId)||!g||pointers.current.size)return;
  cancel();
  if(g.distance)return;
  if(!g.moved){
   if(tap.current){
    clearTimeout(tap.current);tap.current=null;
    zoomAt(zoom>1?1:2,g.point);
   }else tap.current=setTimeout(()=>{tap.current=null;onToggle();},260);
  }else if(g.zoom===1){
   const dx=e.clientX-g.point.x,dy=e.clientY-g.point.y;
   if(Math.abs(dx)>76&&Math.abs(dx)>Math.abs(dy)*1.2)onStep(dx<0?1:-1);
   else if(dy>120&&dy>Math.abs(dx)*1.2)onClose();
  }
 }
 const style=ready?{'--media-fit-width':fit.width+'px','--media-fit-height':fit.height+'px',
  transform:'translate3d('+(offset.x+drag.x)+'px,'+(offset.y+drag.y)+'px,0) scale('+zoom+') rotate('+rotation+'deg)',
  transition:gesture.current?'none':undefined}:{visibility:'hidden'};
 return <div className="photo-viewport media-gesture-viewport windows-photo-stage" data-zoomed={zoom>1}
  onPointerDown={begin} onPointerMove={move} onPointerUp={end} onPointerCancel={cancel}>
  <div ref={bounds} className="windows-photo-bounds">
   <div className="media-transform" style={style}>
    {source&&<img ref={image} alt={file.name} src={source} draggable="false" decoding="async" onLoad={measure} onError={onError}/>}
   </div>
  </div>
  {!ready&&!error&&<MediaProgress file={file}/>}
 </div>;
}
