// Evaluate real column heights, then choose the grid that gives the largest readable scale.
export function chooseScreenLayout(heights,width,height,columnWidth=228,gap=12){
  let best={columns:1,width:columnWidth,height:0,scale:1};
  if(!heights.length)return best;
  for(let columns=1;columns<=heights.length;columns++){
    let naturalHeight=0;for(let i=0;i<heights.length;i+=columns)naturalHeight+=Math.max(...heights.slice(i,i+columns))+(i?gap:0);
    const naturalWidth=columns*columnWidth+(columns-1)*gap,scale=Math.min(1,Math.max(1,width)/naturalWidth,Math.max(1,height)/Math.max(1,naturalHeight));
    if(columns===1||scale>best.scale)best={columns,width:naturalWidth,height:naturalHeight,scale};
  }
  return best;
}
export function createScreenFit(board,viewport,output){
  let frame=0,observer,wasActive=false;
  function run(){
    frame=0;const active=board.dataset.layout==='screen'&&!board.closest('[hidden]');document.body.classList.toggle('screen-overview',active);
    if(active&&!wasActive)window.scrollTo({top:0,left:0,behavior:'instant'});wasActive=active;
    if(!active){for(const key of ['width','transform','grid-template-columns','gap','padding'])board.style.removeProperty(key);viewport.style.removeProperty('height');if(output)output.textContent='';return;}
    const columnWidth=parseFloat(getComputedStyle(board).getPropertyValue('--board-column-width'))||228;
    board.style.setProperty('grid-template-columns',`repeat(1, ${columnWidth}px)`,'important');board.style.width=columnWidth+'px';board.style.setProperty('gap','12px','important');board.style.padding='0';
    const visual=window.visualViewport,windowBottom=visual?visual.height+visual.offsetTop:window.innerHeight;
    const available=Math.max(1,windowBottom-viewport.getBoundingClientRect().top-8);viewport.style.height=available+'px';
    const heights=Array.from(board.children).map(el=>el.offsetHeight),layout=chooseScreenLayout(heights,viewport.clientWidth,available,columnWidth);
    board.style.setProperty('grid-template-columns',`repeat(${layout.columns}, ${columnWidth}px)`,'important');board.style.width=layout.width+'px';board.style.transform=`scale(${layout.scale})`;
    if(output)output.textContent=`전체 ${Math.round(layout.scale*100)}% · 글씨를 크게 보려면 ‘화면 맞춤’ 선택`;
  }
  const schedule=()=>{if(!frame)frame=requestAnimationFrame(run);};
  window.addEventListener('resize',schedule);window.visualViewport?.addEventListener('resize',schedule);
  if(typeof ResizeObserver!=='undefined'){observer=new ResizeObserver(schedule);observer.observe(viewport);}
  document.addEventListener('toggle',schedule,true);document.fonts?.ready.then(schedule);
  return {schedule};
}
