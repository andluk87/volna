import React,{Suspense,lazy} from 'react';

// Keep the chat mounted while fetching a rarely used tool. An offline client
// or a tab from before a server update may no longer be able to fetch a chunk.
export default function deferredPanel(load){
 const Panel=lazy(()=>load().catch(()=>({default:Unavailable})));
 return function DeferredPanel(props){
  return <Suspense fallback={<span className="notice" role="status">Загрузка…</span>}>
   <Panel {...props}/>
  </Suspense>;
 };
}

function Unavailable({onClose}){
 return <div className="error global-error" role="alert">
  Не удалось загрузить раздел. Проверьте подключение и перезапустите приложение.
  {onClose&&<button type="button" onClick={onClose}>Закрыть</button>}
 </div>;
}
