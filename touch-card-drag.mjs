import {edgeVelocity} from './drag-scroll.mjs';
// Native HTML drag events are not a reliable touch input path. Keep touch drops in client coordinates.
export function createTouchCardDrag(board,viewport,{canDrag=()=>true,onDrop=()=>{},holdMs=220}={}){
  let gesture=null,timer=0,frame=0,lastTime=0,ghost=null,target=null,suppressUntil=0;
  function mark(slot){if(target===slot)return;target?.classList.remove('drag-over');target=slot;target?.classList.add('drag-over');}
  function hit(x,y){const node=document.elementFromPoint(x,y),slot=node?.closest('[data-slot]');return slot&&board.contains(slot)?slot:null;}
  function reset(){clearTimeout(timer);timer=0;cancelAnimationFrame(frame);frame=0;lastTime=0;mark(null);ghost?.remove();ghost=null;gesture?.card.classList.remove('touch-drag-source');gesture=null;delete board.dataset.touchDragging;}
  function paint(){if(!ghost||!gesture)return;ghost.style.transform=`translate(${gesture.x-ghost.offsetWidth/2}px,${gesture.y-ghost.offsetHeight-16}px)`;mark(hit(gesture.x,gesture.y));}
  function tick(time){
    if(!gesture?.active)return;if(!canDrag()||board.dataset.pinching){reset();return;}const factor=lastTime?Math.min(2,(time-lastTime)/16.67):1;lastTime=time;const r=viewport.getBoundingClientRect();
    viewport.scrollTop+=edgeVelocity(gesture.y,Math.max(0,r.top),Math.min(innerHeight,r.bottom),56,12)*factor;viewport.scrollLeft+=edgeVelocity(gesture.x,Math.max(0,r.left),Math.min(innerWidth,r.right),56,12)*factor;paint();frame=requestAnimationFrame(tick);
  }
  function activate(){
    timer=0;if(!gesture||gesture.panning||!canDrag()||board.dataset.pinching||Math.abs(viewport.scrollTop-gesture.scrollY)>1||Math.abs(viewport.scrollLeft-gesture.scrollX)>1){reset();return;}
    gesture.active=true;board.dataset.touchDragging='true';gesture.card.classList.add('touch-drag-source');ghost=document.createElement('div');ghost.className='touch-drag-ghost';ghost.setAttribute('aria-hidden','true');ghost.textContent=gesture.card.textContent;document.body.append(ghost);paint();frame=requestAnimationFrame(tick);
  }
  viewport.addEventListener('touchstart',event=>{
    if(event.touches.length!==1){if(gesture?.active)suppressUntil=Date.now()+450;reset();return;}
    const card=event.target.closest('[data-own-card]');if(!card||!board.contains(card)||!canDrag())return;reset();const touch=event.touches[0];gesture={card,id:touch.identifier,startX:touch.clientX,startY:touch.clientY,x:touch.clientX,y:touch.clientY,scrollX:viewport.scrollLeft,scrollY:viewport.scrollTop,active:false};timer=setTimeout(activate,holdMs);
  },{passive:true,capture:true});
  viewport.addEventListener('touchmove',event=>{
    if(!gesture)return;if(event.touches.length!==1||board.dataset.pinching||!canDrag()){reset();return;}const touch=Array.from(event.touches).find(t=>t.identifier===gesture.id);if(!touch){reset();return;}const previousX=gesture.x,previousY=gesture.y;gesture.x=touch.clientX;gesture.y=touch.clientY;
    if(!gesture.active){
      // Cards reserve their touch gesture so browsers cannot take over a held drag.
      // A quick swipe beginning on a card still pans the board instead of moving the card.
      if(gesture.panning||Math.hypot(gesture.x-gesture.startX,gesture.y-gesture.startY)>10){clearTimeout(timer);timer=0;gesture.panning=true;viewport.scrollLeft+=previousX-gesture.x;viewport.scrollTop+=previousY-gesture.y;if(event.cancelable)event.preventDefault();}return;
    }
    if(event.cancelable)event.preventDefault();paint();
  },{passive:false,capture:true});
  viewport.addEventListener('touchend',event=>{
    if(!gesture)return;const active=gesture.active,touch=Array.from(event.changedTouches).find(t=>t.identifier===gesture.id);let destination=null;
    if(active&&touch&&event.touches.length===0&&canDrag()&&!board.dataset.pinching){destination=hit(touch.clientX,touch.clientY);if(event.cancelable)event.preventDefault();}
    const placement=destination?.dataset.slot;if(active||gesture.panning){suppressUntil=Date.now()+450;if(event.cancelable)event.preventDefault();}reset();if(destination)onDrop(placement);
  },{passive:false,capture:true});
  viewport.addEventListener('touchcancel',()=>{if(gesture?.active)suppressUntil=Date.now()+450;reset();},{passive:true,capture:true});
  viewport.addEventListener('scroll',()=>{if(gesture&&!gesture.active&&!gesture.panning)reset();},{passive:true});
  viewport.addEventListener('dragstart',event=>{if(gesture||Date.now()<suppressUntil)event.preventDefault();},true);
  viewport.addEventListener('click',event=>{if(gesture?.active||Date.now()<suppressUntil){event.preventDefault();event.stopPropagation();}},true);
  viewport.addEventListener('contextmenu',event=>{if(event.target.closest('[data-own-card]')&&(gesture||Date.now()<suppressUntil))event.preventDefault();});window.addEventListener('blur',reset);
  return {cancel:reset,get active(){return !!gesture?.active;},get engaged(){return !!gesture;}};
}
