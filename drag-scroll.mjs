export function edgeVelocity(position,start,end,edge=72,max=22){
  const margin=Math.min(edge,(end-start)/3);if(margin<=0)return 0;
  if(position<start+margin)return -max*Math.min(1,Math.max(0,(start+margin-position)/margin));
  if(position>end-margin)return max*Math.min(1,Math.max(0,(position-end+margin)/margin));return 0;
}
export function createDragScroll(board){
  let active=false,point=null,frame=0,last=0;
  function tick(time){
    if(!active)return;const factor=last?Math.min(2,(time-last)/16.67):1;last=time;
    if(point){
      let el=point.target instanceof Element?point.target:null,scrolled=false;
      for(;el&&el!==document.body;el=el.parentElement){
        if(el.scrollHeight<=el.clientHeight+1||!/(auto|scroll)/.test(getComputedStyle(el).overflowY))continue;
        const r=el.getBoundingClientRect(),dy=edgeVelocity(point.y,Math.max(0,r.top),Math.min(innerHeight,r.bottom))*factor,before=el.scrollTop;el.scrollTop+=dy;if(el.scrollTop!==before){scrolled=true;break;}
      }
      if(!scrolled)window.scrollBy(0,edgeVelocity(point.y,0,innerHeight)*factor);
      const viewport=board.closest?.('.board-viewport'),horizontal=viewport?.scrollWidth>viewport?.clientWidth?viewport:board,rect=horizontal.getBoundingClientRect();if(horizontal.scrollWidth>horizontal.clientWidth)horizontal.scrollLeft+=edgeVelocity(point.x,Math.max(0,rect.left),Math.min(innerWidth,rect.right))*factor;
    }
    frame=requestAnimationFrame(tick);
  }
  function stop(){active=false;point=null;last=0;cancelAnimationFrame(frame);}
  document.addEventListener('dragover',e=>{if(active)point={x:e.clientX,y:e.clientY,target:e.target};},true);
  for(const name of ['drop','dragend'])document.addEventListener(name,stop,true);window.addEventListener('blur',stop);
  return {start(){stop();active=true;frame=requestAnimationFrame(tick);},stop};
}
