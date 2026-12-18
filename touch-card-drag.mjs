import {edgeVelocity} from './drag-scroll.mjs';
// Native HTML drag events are not a reliable touch input path. Keep touch drops in client coordinates.
export function createTouchCardDrag(board,viewport,{canDrag=()=>true,canStart=()=>true,cardSelector='[data-own-card]',scrollPage=false,onDrop=()=>{},onStart=()=>{},onFinish=()=>{},holdMs=40,findTarget=node=>node?.closest('[data-slot]'),dropValue=target=>target.dataset.slot}={}){
  let gesture=null,timer=0,frame=0,lastTime=0,ghost=null,ghostW=0,ghostH=0,target=null,suppressUntil=0;
  function mark(slot){if(target===slot)return;target?.classList.remove('drag-over');target=slot;target?.classList.add('drag-over');}
  function hit(x,y){const slot=findTarget(document.elementFromPoint(x,y));return slot&&board.contains(slot)?slot:null;}
  function reset(notify=true){const engaged=!!gesture;clearTimeout(timer);timer=0;cancelAnimationFrame(frame);frame=0;lastTime=0;mark(null);ghost?.remove();ghost=null;ghostW=0;ghostH=0;gesture?.card.classList.remove('touch-drag-source');gesture=null;delete board.dataset.touchDragging;if(engaged&&notify)onFinish();}
  function paint(){if(!ghost||!gesture)return;ghost.style.transform=`translate(${gesture.x-ghostW/2}px,${gesture.y-ghostH-16}px)`;mark(hit(gesture.x,gesture.y));}
  function tick(time){
    if(!gesture?.active)return;if(!canDrag()||board.dataset.pinching){reset();return;}const factor=lastTime?Math.min(2,(time-lastTime)/16.67):1;lastTime=time;const r=viewport.getBoundingClientRect();
    const before=viewport.scrollTop,dy=edgeVelocity(gesture.y,Math.max(0,r.top),Math.min(innerHeight,r.bottom),56,12)*factor;viewport.scrollTop+=dy;if(scrollPage&&Math.abs(viewport.scrollTop-before)<.5&&dy)window.scrollBy?.({top:dy,left:0,behavior:'instant'});const dx=edgeVelocity(gesture.x,Math.max(0,r.left),Math.min(innerWidth,r.right),56,12)*factor;viewport.scrollLeft+=dx;if(dx||dy)paint();frame=requestAnimationFrame(tick);
  }
  function activate(){
    timer=0;if(!gesture||gesture.panning||!canDrag()||board.dataset.pinching||Math.abs(viewport.scrollTop-gesture.scrollY)>1||Math.abs(viewport.scrollLeft-gesture.scrollX)>1){reset();return;}
    gesture.active=true;board.dataset.touchDragging='true';gesture.card.classList.add('touch-drag-source');ghost=document.createElement('div');ghost.className='touch-drag-ghost';ghost.setAttribute('aria-hidden','true');ghost.textContent=gesture.card.querySelector?.('.teacher-name')?.textContent||gesture.card.getAttribute?.('aria-label')||gesture.card.textContent;document.body.append(ghost);ghostW=ghost.offsetWidth;ghostH=ghost.offsetHeight;paint();frame=requestAnimationFrame(tick);
  }
  viewport.addEventListener('touchstart',event=>{
    if(event.touches.length!==1){if(gesture?.active)suppressUntil=Date.now()+450;reset();return;}
    const card=event.target.closest(cardSelector);if(!card||!board.contains(card)||!canDrag()||!canStart(card,event))return;reset();const touch=event.touches[0];gesture={card,id:touch.identifier,startX:touch.clientX,startY:touch.clientY,x:touch.clientX,y:touch.clientY,scrollX:viewport.scrollLeft,scrollY:viewport.scrollTop,active:false};onStart(card);timer=setTimeout(activate,holdMs);
  },{passive:true,capture:true});
  viewport.addEventListener('touchmove',event=>{
    if(!gesture)return;if(event.touches.length!==1||board.dataset.pinching||!canDrag()){reset();return;}const touch=Array.from(event.touches).find(t=>t.identifier===gesture.id);if(!touch){reset();return;}gesture.x=touch.clientX;gesture.y=touch.clientY;
    if(!gesture.active){if(Math.hypot(gesture.x-gesture.startX,gesture.y-gesture.startY)<4)return;clearTimeout(timer);timer=0;activate();if(!gesture?.active)return;}
    if(event.cancelable)event.preventDefault();paint();
  },{passive:false,capture:true});
  viewport.addEventListener('touchend',event=>{
    if(!gesture)return;const active=gesture.active,touch=Array.from(event.changedTouches).find(t=>t.identifier===gesture.id);let destination=null;
    if(active&&touch&&event.touches.length===0&&canDrag()&&!board.dataset.pinching){destination=hit(touch.clientX,touch.clientY);if(event.cancelable)event.preventDefault();}
    const card=gesture.card;if(active||gesture.panning){suppressUntil=Date.now()+450;if(event.cancelable)event.preventDefault();}reset(false);try{if(destination)onDrop(dropValue(destination,touch),card);}finally{onFinish();}
  },{passive:false,capture:true});
  viewport.addEventListener('touchcancel',()=>{if(gesture?.active)suppressUntil=Date.now()+450;reset();},{passive:true,capture:true});
  viewport.addEventListener('scroll',()=>{if(gesture&&!gesture.active&&!gesture.panning)reset();},{passive:true});
  viewport.addEventListener('dragstart',event=>{if(gesture||Date.now()<suppressUntil)event.preventDefault();},true);
  viewport.addEventListener('click',event=>{if(gesture?.active||Date.now()<suppressUntil){event.preventDefault();event.stopPropagation();}},true);
  viewport.addEventListener('contextmenu',event=>{if(event.target.closest(cardSelector)&&(gesture||Date.now()<suppressUntil))event.preventDefault();});window.addEventListener('blur',()=>reset());
  return {cancel:reset,get active(){return !!gesture?.active;},get engaged(){return !!gesture;}};
}
