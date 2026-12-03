import {createControlMenu} from './control-menu.mjs';
import {createBoardZoom} from './board-zoom.mjs';
import {teacherInvite} from './school-links.mjs';
import {createScreenFit} from './screen-fit.mjs';
import {createDragScroll} from './drag-scroll.mjs';
import {TeacherDraft} from './teacher-draft.mjs';
import {request,isDemo} from './api.mjs';
import {entryIdentity,rememberEntry,normalizeTeacherName} from './teacher-entry.mjs';
import {groups,escapeHtml as h} from './core.mjs';
import {teacherBoardHtml,ownPlacementLabel,visibilityLabels,slotOccupancy} from './teacher-board.mjs';
const $=s=>document.querySelector(s),dialog=$('#dialog');
const invite=teacherInvite(location.hash),scope=invite?.schoolId||'legacy';let inviteReady=!invite&&isDemo;
const sessionKey=`jarimoeum-teacher-session-v2-${isDemo?'demo':'live'}-${scope}`,identityKey=`jarimoeum-entry-v1-${isDemo?'demo':'live'}-${scope}`;
const storage={getItem:k=>{try{return localStorage.getItem(k);}catch(_){return null;}},setItem:(k,v)=>{try{localStorage.setItem(k,v);}catch(_){}}};
const screenFit=createScreenFit($('#board'),$('#board-viewport'),$('#screen-fit-status')),dragScroll=createDragScroll($('#board'));
const controlMenu=createControlMenu($('#control-menu'),$('#control-toggle'),$('#control-close'));
const boardZoom=createBoardZoom($('#board'),$('#board-viewport'),{schedule:screenFit.schedule,storageKey:`jarimoeum-zoom-teacher-${scope}`});
let layout=storage.getItem('jarimoeum-teacher-layout')==='screen'?'screen':'fit';
let draft=null;
let auth=null,state=null,saving=false,entering=false,reading=false,uncertain=false,epoch=0,message='',font=110,toastTimer;
try{const saved=JSON.parse(sessionStorage.getItem(sessionKey));if(saved?.session?.role==='teacher'&&(saved.session.schoolId||'legacy')===scope)auth=saved;const value=Number(storage.getItem('jarimoeum-teacher-font'));if(value>=100&&value<=160)font=value;}catch(_){}
function toast(text){$('#toast').textContent=text;$('#toast').hidden=false;clearTimeout(toastTimer);toastTimer=setTimeout(()=>$('#toast').hidden=true,6500);}
function clearAuth(){epoch++;auth=null;state=null;draft=null;uncertain=false;try{sessionStorage.removeItem(sessionKey);}catch(_){}dialog.close();render();}
function releasePanel(){const panel=$('#dialog-body [data-teacher-panel]');if(panel)$('#teacher-panel-store').append(panel);}
function open(title,body){controlMenu.close();releasePanel();$('#dialog-title').textContent=title;$('#dialog-body').innerHTML=body;if(!dialog.open)dialog.showModal();$('#dialog-title').focus({preventScroll:true});}
function openPanel(title,id){open(title,'');$('#dialog-body').append($('#'+id));}
dialog.addEventListener('close',releasePanel);
function updateStatus(){
  if(!draft)return;const pending=draft.dirty;
  $('#draft-status').textContent=pending?'미저장':'저장됨';$('#draft-status').classList.toggle('pending',pending);
  $('#menu-state').textContent=saving||reading?'저장·조회 중…':uncertain?'저장 확인이 필요합니다.':pending?'변경한 내용이 있습니다. 저장해 주세요.':'저장된 상태입니다.';
  $('#quick-status').textContent=saving||reading?'저장·조회 중…':uncertain?'저장 확인 필요 · 메뉴의 저장에서 확인':'';$('#quick-status').dataset.status=uncertain?'error':pending?'pending':'saved';
  controlMenu.update({ready:true,pending,saving:saving||reading,error:uncertain});$('#reset-draft').disabled=saving||reading||!pending;
}
function render(){
  if(draft)state=draft.state;
  const ready=!!state&&!!auth;document.body.classList.toggle('board-ready',ready);controlMenu.update({ready,pending:!!draft?.dirty,saving:saving||reading,error:uncertain});$('#entry').hidden=ready;$('#workspace').hidden=!ready;$('#account').hidden=!ready;$('#logout').hidden=!ready;
  document.documentElement.style.setProperty('--font-scale',font/100);$('#font-down').disabled=saving||reading||font<=100;$('#font-up').disabled=saving||reading||font>=160;
  $('#board').dataset.layout=ready?layout:'fit';$('#teacher-layout').value=layout;screenFit.schedule();$('#entry-form').hidden=!inviteReady;
  if(!ready)return;
  const own=state.members.find(m=>m.id===auth.session.memberId);if(!own){clearAuth();return;}
  $('#title').textContent=`${state.settings.year} ${state.settings.title}`;$('#my-name').textContent=own.displayName||own.name;$('#my-position').textContent=ownPlacementLabel(state,own.id);$('#visibility').textContent=visibilityLabels[state.visibility]||visibilityLabels.own;
  $('#saved-position').textContent='마지막 저장 위치: '+ownPlacementLabel(draft.server,own.id);updateStatus();
  $('#save-status').textContent=saving?'저장하고 최신자료를 받는 중…':message||(draft.dirty?'아직 저장하지 않은 변경이 있습니다.':'저장된 상태입니다. 필요하면 최신자료를 받을 수 있습니다.');$('#save-status').classList.toggle('failed',uncertain);
  $('#help').textContent=state.settings.accepting?'정원이 차도 중복 신청할 수 있습니다. 신청 인원은 마지막 조회 기준입니다.':'희망 입력이 마감되었습니다. 신청 인원은 마지막 조회 기준입니다.';
  $('#choose').disabled=saving||reading||!state.settings.accepting;for(const id of ['account','logout','refresh','find-me','view-button','save-confirm','apply'])$('#'+id).disabled=saving||reading;
  for(const [selector,key] of [['#private-memo','privateNote'],['#public-memo','note'],['#identity-memo','identityNote']]){const field=$(selector);field.disabled=saving||reading||!state.settings.accepting;if(document.activeElement!==field)field.value=own[key]||'';}
  $('#identity-field').hidden=!(own.identityNote||own.sameNameCount>1);$('#board').innerHTML=teacherBoardHtml(state,own.id,{saving:saving||reading});
}
function requireServer(result){if(!(result?.schemaVersion>=5))throw new Error('교사 전용 화면을 사용하려면 관리자가 최신 Code.gs를 적용하고 기존 배포를 새 버전으로 갱신해야 합니다.');}
async function enter(name,identity=null,note=''){
  if(entering||!inviteReady)return;entering=true;epoch++;let pending;const error=$('#dialog-body .form-error')||$('#entry-form .form-error');error.textContent='';
  $('#entry-form').querySelectorAll('input,button').forEach(el=>el.disabled=true);$('#dialog-body').querySelectorAll('input,textarea,button').forEach(el=>el.disabled=true);
  try{
    pending=identity||entryIdentity(name,storage,identityKey);const result=await request('teacherEntry',{...invite,name:normalizeTeacherName(name),deviceKey:pending.key,...(note?{identityNote:note}:{})});
    if(result.requiresIdentityNote){showDuplicate(name,pending,result.message);return;}
    requireServer(result.state);epoch++;auth={token:result.token,session:result.session};state=result.state;draft=new TeacherDraft(state,auth.session.memberId,sendDraft);
    try{sessionStorage.setItem(sessionKey,JSON.stringify(auth));}catch(_){}
    rememberEntry(name,pending,state.members.find(m=>m.id===auth.session.memberId),storage,identityKey);dialog.close();message='이름으로 입장했습니다.';render();
  }catch(cause){error.textContent=cause.message;}
  finally{entering=false;$('#entry-form').querySelectorAll('input,button').forEach(el=>el.disabled=false);$('#dialog-body').querySelectorAll('input,textarea,button').forEach(el=>el.disabled=false);}
}
function showDuplicate(name,identity,text){
  open('동명이인 확인 메모',`<p class="form-help">${h(text)}</p><p class="form-help">다른 기기에서 다시 입장한 경우도 현재 담당을 남겨 주세요. 기존 카드와 배치는 보존됩니다.</p><form id="duplicate-form"><label class="field">현재 맡은 학년·반 또는 직급<textarea name="note" maxlength="100" placeholder="예: 현재 3학년 2반 담임 / 연구부장" required></textarea></label><p class="form-error" role="alert"></p><button class="button primary full">메모를 남기고 입장</button></form>`);
  $('#duplicate-form').onsubmit=e=>{e.preventDefault();const note=new FormData(e.target).get('note').trim();if(note)enter(name,identity,note);};
}
async function sendDraft(action,payload){
  try{return await request(action,{...payload,token:auth.token});}
  catch(error){
    if(error.code!=='UNAUTHORIZED'||!draft)throw error;
    const identity=entryIdentity(draft.own.name,storage,identityKey),renewed=await request('teacherEntry',{...invite,name:draft.own.name,deviceKey:identity.key});
    if(renewed.requiresIdentityNote||renewed.session?.memberId!==draft.memberId)throw new Error('입장 정보를 다시 확인해 주세요. 현재 임시 변경은 유지했습니다.');
    auth={token:renewed.token,session:renewed.session};try{sessionStorage.setItem(sessionKey,JSON.stringify(auth));}catch(_){}
    return request(action,{...payload,token:auth.token});
  }
}
function discardPrompt(title,action){
  if(!draft?.dirty)return action();
  open(title,'<p class="form-help">아직 서버에 반영하지 않은 위치·메모가 있습니다. 임시 변경을 버리고 진행할까요?</p><div class="dialog-actions"><button id="keep-draft" class="button">계속 편집</button><button id="discard-draft" class="button">임시 변경 버리고 진행</button></div>');
  $('#keep-draft').onclick=()=>dialog.close();$('#discard-draft').onclick=()=>{dialog.close();action();};
}
async function refresh(){
  if(!auth||saving||reading||dragging)return;controlMenu.close();reading=true;const token=auth.token,start=epoch;render();
  try{
    if(draft)await draft.reload();else{const result=await request('getState',{token,fresh:true});if(auth?.token!==token||epoch!==start)return;requireServer(result);draft=new TeacherDraft(result,auth.session.memberId,sendDraft);}
    uncertain=false;message='서버의 최신 자료를 불러왔습니다.';render();
  }catch(error){if(!state){clearAuth();$('#entry-form .form-error').textContent=error.message;}else{message=error.message+' 임시 변경은 유지했습니다.';uncertain=true;render();}}
  finally{reading=false;render();}
}
function move(placement){
  if(!draft||saving||reading||!state.settings.accepting)return;
  if(draft.move(placement)){epoch++;message='';uncertain=false;dialog.close();render();}
}
async function apply(){
  if(!draft||saving||reading||dragging)return;controlMenu.close();dialog.close();saving=true;epoch++;message='';render();
  try{await draft.sync();uncertain=false;message='서버 반영 완료 · 최신 자료를 불러왔습니다.';}
  catch(error){uncertain=true;message=error.message+' 임시 변경은 유지했습니다. 반영을 다시 시도하거나 서버 자료를 불러와 확인하세요.';}
  finally{saving=false;render();}
}
function choose(){
  if(!state||saving||reading)return;const own=draft.own,allGroups=groups(state.settings),group=allGroups.find(g=>g.slots.some(slot=>slot.id===(own.placement||'')))||allGroups[0];
  open('위치선택',`<form id="move-form"><label class="field">학년·교무실<select id="position-group">${allGroups.map(g=>`<option value="${h(g.id)}" ${g.id===group.id?'selected':''}>${h(g.name)}</option>`).join('')}</select></label><label class="field">반·직급<select name="placement"></select></label><p class="form-help">정원이 차도 중복 신청할 수 있습니다.</p><button class="button primary full" ${state.settings.accepting?'':'disabled'}>위치 적용</button></form>`);
  const draw=()=>{const g=allGroups.find(g=>g.id===$('#position-group').value);$('#move-form [name="placement"]').innerHTML=g.slots.map(slot=>{const stats=slotOccupancy(state,slot);return `<option value="${h(slot.id)}" ${(own.placement||'')===slot.id?'selected':''}>${h(slot.name+(stats?' · '+stats.total+(slot.capacity===null?'명':'/'+slot.capacity+'명'):''))}</option>`;}).join('');};
  $('#position-group').onchange=draw;draw();$('#move-form').onsubmit=e=>{e.preventDefault();move(new FormData(e.target).get('placement'));};
}
function editMemo(key,input){if(!draft||saving||reading)return;draft.edit({[key]:input.value});message='';uncertain=false;epoch++;updateStatus();$('#save-status').textContent='메모를 임시 보관했습니다. 저장을 눌러야 서버에 전달됩니다.';}
for(const [id,key] of [['private-memo','privateNote'],['public-memo','note'],['identity-memo','identityNote']])$('#'+id).addEventListener('input',e=>editMemo(key,e.target));
$('#teacher-layout').onchange=e=>{layout=e.target.value;if(layout==='screen')boardZoom.set(1);storage.setItem('jarimoeum-teacher-layout',layout);render();};
$('#entry-form').onsubmit=e=>{e.preventDefault();enter(new FormData(e.target).get('name'));};
$('#choose').onclick=choose;$('#apply').onclick=()=>{if(!draft||saving||reading)return;openPanel('저장','save-panel');};$('#save-confirm').onclick=apply;$('#refresh').onclick=()=>discardPrompt('서버 자료 불러오기',refresh);
$('#reset-draft').onclick=()=>{if(saving||reading||!draft?.dirty)return;open('취소',`<p class="form-help">저장하지 않은 위치와 메모 변경을 취소할까요?</p><div class="dialog-actions"><button id="keep-editing" class="button">계속 편집</button><button id="cancel-confirm" class="button primary">변경 취소</button></div>`);$('#keep-editing').onclick=()=>dialog.close();$('#cancel-confirm').onclick=()=>{draft.replace(draft.server);message='미저장 변경을 취소했습니다.';uncertain=false;dialog.close();render();};};
$('#find-me').onclick=()=>{if(!draft)return;open('찾기',`<p class="find-position">${h(ownPlacementLabel(state,draft.memberId))}</p><button id="find-confirm" class="button primary full">내 카드로 이동</button>`);$('#find-confirm').onclick=()=>{dialog.close();const card=$('[data-own-card]');card?.scrollIntoView({block:'center',inline:'center',behavior:'smooth'});card?.focus({preventScroll:true});card?.classList.add('located');setTimeout(()=>card?.classList.remove('located'),2500);};};
$('#view-button').onclick=()=>{if(draft&&!saving&&!reading)openPanel('보기','view-panel');};$('#view-done').onclick=()=>dialog.close();
$('#memo-done').onclick=()=>{if(draft?.own.identityStatus==='pending'&&!draft.own.identityNote?.trim()){$('#memo-error').textContent='현재 담당 메모를 입력해 주세요.';$('#identity-field').closest('details').open=true;return;}dialog.close();render();};
$('#close').onclick=()=>{if(!saving&&!entering)dialog.close();};dialog.addEventListener('cancel',e=>{if(saving||entering)e.preventDefault();});
$('#logout').onclick=()=>{if(saving||reading||entering)return;discardPrompt('나가기',()=>{const token=auth?.token;clearAuth();if(token)request('logout',{token}).catch(()=>{});});};
$('#account').onclick=()=>{if(draft&&!saving&&!reading){$('#memo-error').textContent='';openPanel('메모','memo-panel');}};
$('#font-down').onclick=()=>{font=Math.max(100,font-10);storage.setItem('jarimoeum-teacher-font',font);render();};$('#font-up').onclick=()=>{font=Math.min(160,font+10);storage.setItem('jarimoeum-teacher-font',font);render();};
// 보드의 카드·자리 터치는 팝업이나 이동을 실행하지 않습니다.
let dragging=false;
$('#board').addEventListener('dragstart',e=>{if(!e.target.closest('[data-own-card]')||saving||reading||!state.settings.accepting)return e.preventDefault();dragging=true;dragScroll.start();e.dataTransfer.setData('application/x-jarimoeum-own','own');e.dataTransfer.effectAllowed='move';});
$('#board').addEventListener('dragover',e=>{if(dragging){const slot=e.target.closest('[data-slot]');if(slot){e.preventDefault();slot.classList.add('drag-over');}}});
$('#board').addEventListener('dragleave',e=>e.target.closest('[data-slot]')?.classList.remove('drag-over'));
$('#board').addEventListener('dragend',()=>{dragging=false;document.querySelectorAll('.drag-over').forEach(el=>el.classList.remove('drag-over'));});
$('#board').addEventListener('drop',e=>{const slot=e.target.closest('[data-slot]');if(dragging&&slot){e.preventDefault();dragging=false;move(slot.dataset.slot);}});
// 교사 편집 중에는 자동 조회·자동 저장·탭 복귀 통신을 하지 않습니다.
window.addEventListener('beforeunload',event=>{if(draft?.dirty||saving){event.preventDefault();event.returnValue='';}});
async function init(){render();if(invite){$('#entry-intro').textContent='학교 링크를 확인하고 있습니다…';try{const info=await request('schoolInfo',invite);if(!(info.schemaVersion>=10))throw new Error('학교별 보드의 서버 갱신이 필요합니다. 관리자에게 알려주세요.');if(info.school.legacyLinked&&!storage.getItem(identityKey)){const previous=storage.getItem(`jarimoeum-entry-v1-${isDemo?'demo':'live'}`)||storage.getItem(`jarimoeum-entry-v1-${isDemo?'demo':'live'}-legacy`);if(previous)storage.setItem(identityKey,previous);}inviteReady=true;$('#entry-title').textContent=info.school.name+' · 선생님 입장';$('#entry-intro').textContent='이름을 입력하고 희망 자리를 골라주세요.';render();if(auth)refresh();}catch(error){$('#entry-intro').textContent=error.message;auth=null;state=null;draft=null;render();}}else if(!isDemo){$('#entry-title').textContent='학교 전용 링크로 입장해 주세요';$('#entry-intro').textContent='학교 관리자에게 받은 교사용 링크나 QR코드를 이용하세요.';}else if(auth)refresh();}
window.addEventListener('hashchange',()=>location.reload());
init();
