// Keep native vertical scrolling; use the wheel for a purely horizontal board.
export function createAdminWheel(viewport,{pageCanScroll=()=>{
  if(/hidden|clip/.test(getComputedStyle(document.body).overflowY))return false;
  const page=document.scrollingElement||document.documentElement;return page.scrollHeight>page.clientHeight+1;
},styleOf=node=>getComputedStyle(node)}={}){
  const handler=event=>{
    if(event.defaultPrevented||event.ctrlKey||event.metaKey||!event.cancelable||!event.deltaY||event.deltaX)return;
    if(event.target.closest?.('input,textarea,select,[contenteditable="true"],dialog'))return;
    for(let node=event.target;node&&node!==viewport;node=node.parentElement){
      if(node.scrollHeight>node.clientHeight+1&&/(auto|scroll)/.test(styleOf(node).overflowY))return;
    }
    const max=viewport.scrollWidth-viewport.clientWidth;if(max<=1)return;
    if(!event.shiftKey&&(viewport.scrollHeight>viewport.clientHeight+1||pageCanScroll()))return;
    const units=event.deltaMode===1?16:event.deltaMode===2?viewport.clientWidth:1;
    const next=Math.max(0,Math.min(max,viewport.scrollLeft+event.deltaY*units));if(Math.abs(next-viewport.scrollLeft)<.5)return;
    event.preventDefault();viewport.scrollLeft=next;
  };
  viewport.addEventListener('wheel',handler,{passive:false});
  return {dispose(){viewport.removeEventListener('wheel',handler);}};
}
