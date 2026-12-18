// Evaluate real column heights, then choose the grid that gives the largest readable scale.
export function chooseScreenLayout(heights,width,height,columnWidth=160,gap=8){
  let best={columns:1,width:columnWidth,height:0,scale:1};
  if(!heights.length)return best;
  for(let columns=1;columns<=heights.length;columns++){
    let naturalHeight=0;for(let i=0;i<heights.length;i+=columns)naturalHeight+=Math.max(...heights.slice(i,i+columns))+(i?gap:0);
    const naturalWidth=columns*columnWidth+(columns-1)*gap,scale=Math.min(1,Math.max(1,width)/naturalWidth,Math.max(1,height)/Math.max(1,naturalHeight));
    if(columns===1||scale>best.scale+1e-6||(Math.abs(scale-best.scale)<=1e-6&&naturalWidth*scale>best.width*best.scale))best={columns,width:naturalWidth,height:naturalHeight,scale};
  }
  return best;
}
export function createScreenFit(board,viewport,output,{canLayout=()=>true}={}){
  let frame=0,observer,wasActive=false;
  const canvas=board.parentElement;
  const clearBoard=()=>{for(const key of ['width','transform','grid-template-columns','gap','padding','position','overflow'])board.style.removeProperty(key);};
  function run(){
    if(!canLayout()){frame=0;return;}
    frame=0;const active=board.dataset.layout==='screen'&&!board.closest('[hidden]');document.body.classList.toggle('screen-overview',active);
    if(active&&!wasActive)window.scrollTo({top:0,left:0,behavior:'instant'});wasActive=active;
    clearBoard();canvas.style.removeProperty('width');canvas.style.removeProperty('height');viewport.style.removeProperty('overflow');
    if(!document.body.classList.contains('board-ready')){viewport.style.removeProperty('height');if(output)output.textContent='';return;}
    // Browser page zoom must not cause us to shrink the board in the opposite direction.
    const visual=window.visualViewport,windowBottom=visual&&Math.abs(visual.scale-1)<.01?visual.height+visual.offsetTop:window.innerHeight;
    const available=Math.max(1,windowBottom-viewport.getBoundingClientRect().top-8);viewport.style.height=available+'px';
    const computed=getComputedStyle(board),columnWidth=parseFloat(computed.getPropertyValue('--board-column-width'))||160,gap=parseFloat(computed.columnGap)||8,zoom=Number(board.dataset.zoom)||1;let scale=zoom,naturalWidth=viewport.clientWidth,naturalHeight;
    if(active){
      // Suppress temporary scrollbars while measuring 1-column heights and fitting to viewport.
      viewport.style.setProperty('overflow','hidden','important');
      board.style.setProperty('grid-template-columns',`repeat(1, ${columnWidth}px)`,'important');board.style.width=columnWidth+'px';board.style.setProperty('gap',gap+'px','important');board.style.padding='0';
      const inset=parseFloat(getComputedStyle(viewport).paddingBottom)||0;
      const layout=chooseScreenLayout(Array.from(board.children).map(el=>el.offsetHeight),viewport.clientWidth,Math.max(1,available-inset),columnWidth,gap);
      naturalWidth=layout.width;scale=layout.scale*zoom;board.style.setProperty('grid-template-columns',`repeat(${layout.columns}, ${columnWidth}px)`,'important');board.style.width=naturalWidth+'px';
      if(zoom>1)viewport.style.removeProperty('overflow');
      if(output)output.textContent=`전체 맞춤 ${Math.round(layout.scale*100)}% · 확대 ${Math.round(zoom*100)}%`;
    }else{
      board.style.width=naturalWidth+'px';if(board.dataset.layout==='horizontal'){naturalWidth=board.scrollWidth;board.style.width=naturalWidth+'px';board.style.overflow='visible';}if(output)output.textContent='두 손가락으로 확대·축소, 한 손가락으로 스크롤';
    }
    naturalHeight=board.offsetHeight;canvas.style.width=naturalWidth*scale+'px';canvas.style.height=naturalHeight*scale+'px';board.style.position='absolute';board.style.transform=`scale(${scale})`;
  }
  const schedule=()=>{if(!frame&&canLayout())frame=requestAnimationFrame(run);};
  window.addEventListener('resize',schedule);window.visualViewport?.addEventListener('resize',schedule);
  if(typeof ResizeObserver!=='undefined'){observer=new ResizeObserver(schedule);observer.observe(viewport);}
  document.addEventListener('toggle',schedule,true);document.fonts?.ready.then(schedule);
  return {schedule};
}
