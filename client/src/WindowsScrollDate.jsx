import React,{useEffect,useRef} from 'react';

// Read only the date dividers near the top of the scrollport, even in a long
// history. Its live collection also reflects pages prepended while scrolling.
export default function WindowsScrollDate({list}){
 const overlay=useRef(null),source=useRef(null);
 useEffect(()=>{
  const root=list.current,button=overlay.current;
  if(!root||!button)return;
  const dates=root.getElementsByClassName('date-divider');
  let frame=0,timer;
  function hide(){
   button.removeAttribute('data-shown');
   source.current=null;
  }
  function position(){
   frame=0;
   if(root.scrollHeight-root.clientHeight-root.scrollTop<2||root.clientHeight<80){hide();return;}
   const top=root.getBoundingClientRect().top;
   let lo=0,hi=dates.length;
   while(lo<hi){
    const mid=(lo+hi)>>1;
    if(dates[mid].getBoundingClientRect().bottom<=top)lo=mid+1;
    else hi=mid;
   }
   const date=dates[lo-1];
   if(!date||dates[lo]?.getBoundingClientRect().top<top+40){hide();return;}
   if(!button.offsetParent){hide();return;}
   const y=top-button.offsetParent.getBoundingClientRect().top+10;
   if(source.current!==date||button.textContent!==date.textContent){
    source.current=date;
    button.textContent=date.textContent;
   }
   button.style.top=y+'px';
   button.dataset.shown='true';
   clearTimeout(timer);
   timer=setTimeout(hide,1100);
  }
  function scroll(){if(!frame)frame=requestAnimationFrame(position);}
  root.addEventListener('scroll',scroll,{passive:true});
  const observer=new ResizeObserver(hide);
  observer.observe(root);
  return ()=>{
   root.removeEventListener('scroll',scroll);
   observer.disconnect();
   clearTimeout(timer);cancelAnimationFrame(frame);
  };
 },[list]);
 return <button type="button" ref={overlay} className="windows-scroll-date" tabIndex={-1}
  onMouseDown={e=>e.preventDefault()} onClick={()=>source.current?.click()}/>;
}
