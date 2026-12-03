export function createControlMenu(menu,trigger,closeButton){
  const close=()=>{if(menu.open)menu.close();};
  trigger.addEventListener('click',()=>{if(menu.open)return close();menu.showModal();trigger.setAttribute('aria-expanded','true');closeButton.focus({preventScroll:true});});
  closeButton.addEventListener('click',close);
  menu.addEventListener('close',()=>{trigger.setAttribute('aria-expanded',String(menu.open));});
  menu.addEventListener('click',event=>{if(event.target!==menu)return;const r=menu.getBoundingClientRect();if(event.clientX<r.left||event.clientX>r.right||event.clientY<r.top||event.clientY>r.bottom)close();});
  const resize=()=>menu.style.setProperty('--menu-height',(window.visualViewport?.height||innerHeight)+'px');resize();window.visualViewport?.addEventListener('resize',resize);
  return {close,update({ready=false,pending=false,saving=false,error=false}={}){trigger.hidden=!ready;trigger.dataset.status=error?'error':saving?'saving':pending?'pending':'saved';trigger.setAttribute('aria-label',`도구 메뉴${error?' · 반영 실패':saving?' · 반영 중':pending?' · 미반영 변경 있음':''}`);if(!ready)close();}};
}
