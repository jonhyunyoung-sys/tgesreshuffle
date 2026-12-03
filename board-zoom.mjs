export const clampZoom=value=>Math.min(2.5,Math.max(.45,Number(value)||1));
export function pinchGeometry(touches){const [a,b]=touches;return {distance:Math.hypot(b.clientX-a.clientX,b.clientY-a.clientY),x:(a.clientX+b.clientX)/2,y:(a.clientY+b.clientY)/2};}
export function zoomAnchor(scroll,point,ratio){return (scroll+point)*ratio-point;}
export function createBoardZoom(board,viewport,{schedule,storageKey='jarimoeum-board-zoom'}={}){
  let zoom=1,pinch=null,suppressClickUntil=0,anchorFrame=0,anchor=null;try{zoom=clampZoom(localStorage.getItem(storageKey));}catch(_){}
  const label=document.querySelector('#zoom-label'),down=document.querySelector('#zoom-out'),up=document.querySelector('#zoom-in'),reset=document.querySelector('#zoom-reset');
  function show(){board.dataset.zoom=String(zoom);if(label)label.textContent=Math.round(zoom*100)+'%';if(down)down.disabled=zoom<=.45;if(up)up.disabled=zoom>=2.5;}
  function save(){try{localStorage.setItem(storageKey,String(zoom));}catch(_){}}
  function set(value,point=null,nextPoint=point){
    const old=zoom;zoom=clampZoom(value);show();schedule?.();
    if(!point){cancelAnimationFrame(anchorFrame);anchorFrame=0;anchor=null;return;}
    const r=viewport.getBoundingClientRect();
    if(!anchor)anchor={zoom:old,x:point.x-r.left,y:point.y-r.top,scrollX:viewport.scrollLeft,scrollY:viewport.scrollTop};
    anchor.endX=nextPoint.x-r.left;anchor.endY=nextPoint.y-r.top;
    if(!anchorFrame)anchorFrame=requestAnimationFrame(()=>{anchorFrame=0;const a=anchor;anchor=null;if(!a)return;viewport.scrollLeft=(a.scrollX+a.x)*zoom/a.zoom-a.endX;viewport.scrollTop=(a.scrollY+a.y)*zoom/a.zoom-a.endY;});
  }
  function finish(){if(pinch){pinch=null;delete board.dataset.pinching;suppressClickUntil=Date.now()+450;save();}}
  viewport.addEventListener('touchstart',event=>{if(event.touches.length!==2||event.target.closest('input,textarea,select'))return;if(event.cancelable)event.preventDefault();pinch=pinchGeometry(event.touches);board.dataset.pinching='true';suppressClickUntil=Date.now()+1000;},{passive:false});
  viewport.addEventListener('touchmove',event=>{if(!pinch||event.touches.length!==2)return;if(event.cancelable)event.preventDefault();const next=pinchGeometry(event.touches),ratio=next.distance/Math.max(1,pinch.distance);set(zoom*ratio,pinch,next);pinch=next;},{passive:false});
  viewport.addEventListener('touchend',event=>{if(event.touches.length<2)finish();},{passive:true});viewport.addEventListener('touchcancel',finish,{passive:true});
  viewport.addEventListener('click',event=>{if(pinch||Date.now()<suppressClickUntil){event.preventDefault();event.stopPropagation();}},true);
  viewport.addEventListener('dragstart',event=>{if(pinch||Date.now()<suppressClickUntil)event.preventDefault();},true);
  const center=()=>{const r=viewport.getBoundingClientRect();return {x:r.left+viewport.clientWidth/2,y:r.top+Math.min(viewport.clientHeight,innerHeight)/2};};
  down?.addEventListener('click',()=>{set(zoom/1.15,center());save();});up?.addEventListener('click',()=>{set(zoom*1.15,center());save();});reset?.addEventListener('click',()=>{set(1);viewport.scrollLeft=viewport.scrollTop=0;save();});show();
  return {get value(){return zoom;},set(value){set(value);save();}};
}
