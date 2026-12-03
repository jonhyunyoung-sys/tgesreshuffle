import {sharingFormHtml} from './sharing-ui.mjs';
import {copy,escapeHtml as h,groups,slotLabel,metrics,simulationChanges,csvCell,settingsWithGroup,membersInRemovedSlots,classSlots,resizeGrade,settingsWithSlot,reorderBoard,boardOrder} from './core.mjs';
import {request,isDemo,resetDemo} from './api.mjs';
import {rosterTemplate,readXlsx,XLSX_MIME} from './xlsx.mjs';
import {validateRoster} from './roster.mjs';
import {reportModel,reportHtml,reportSvg,reportXlsx,downloadBlob,pngBlob,printReport} from './board-export.mjs';
import {normalizeViewSettings,FONT_STEPS} from './view-settings.mjs';
import {entryIdentity,rememberEntry,normalizeTeacherName} from './teacher-entry.mjs';

const $=selector=>document.querySelector(selector);
const sessionKey=`jarimoeum-admin-session-v2-${isDemo?'demo':'live'}`;
let auth=null,state=null,simulation=null,busy=false,filter='all',search='',toastTimer;
let boardDrag=null;
let viewSettings=normalizeViewSettings(),viewKey=null;
let currentTeacherIdentity=null;
const entryStorageKey=`jarimoeum-entry-v1-${isDemo?'demo':'live'}`;
const entryStorage={getItem:key=>{try{return localStorage.getItem(key);}catch(_){return null;}},setItem:(key,value)=>{try{localStorage.setItem(key,value);}catch(_){}}};
const BOARD_MIME='application/x-jarimoeum-board';
const pencilIcon='<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m16 3 5 5-12 12-6 1 1-6Z"/><path d="m14 5 5 5"/></svg>';
const dialog=$('#dialog'),content=$('#dialog-content');
try{auth=JSON.parse(sessionStorage.getItem(sessionKey));if(auth?.session?.role!=='admin')auth=null;}catch(_){}
const admin=()=>auth?.session.role==='admin';
const visible=()=>simulation?.draft||state;
const canMove=m=>!!m&&!!auth&&(admin()||m.id===auth.session.memberId&&state?.settings.accepting)&&!busy;
const uid=prefix=>prefix+'_'+crypto.randomUUID();

function toast(message,error=false){clearTimeout(toastTimer);const el=$('#toast');el.textContent=message;el.hidden=false;el.classList.toggle('error',error);toastTimer=setTimeout(()=>{el.hidden=true;},6500);}
function openDialog(title,html,{wide=false,kicker='자리모음'}={}){
  $('#dialog-title').textContent=title;$('#dialog-kicker').textContent=kicker;content.innerHTML=html;dialog.classList.toggle('wide',wide);
  if(!dialog.open)dialog.showModal();
  requestAnimationFrame(()=>content.querySelector('input,select,textarea,button')?.focus());
}
function closeDialog(){if(busy)return;dialog.close();}
$('#close-dialog').addEventListener('click',closeDialog);
dialog.addEventListener('cancel',event=>{if(busy)event.preventDefault();});
function formError(error){const el=content.querySelector('.form-error');if(el)el.textContent=error.message;else toast(error.message,true);}
function errorHtml(){return '<p class="form-error" role="alert"></p>';}
function supportsCards(){return isDemo||state?.schemaVersion>=2;}
function requireCards(){
  if(supportsCards())return true;
  openDialog('관리자 기능 업데이트 필요','<p class="form-help">카드 수정·삭제와 보드 순서 저장을 사용하려면 새 서버 코드를 적용해 주세요.</p><p class="admin-explainer">제작 폴더의 apps-script/Code.gs를 Apps Script 편집기에 교체·저장한 뒤, 기존 배포를 새 버전으로 갱신하고 이 페이지를 새로고침하세요.</p><div class="dialog-actions"><button class="button primary" id="close-server-notice">확인</button></div>');
  $('#close-server-notice').addEventListener('click',closeDialog);return false;
}
function saveAuth(result){auth={token:result.token,session:result.session};sessionStorage.setItem(sessionKey,JSON.stringify(auth));state=result.state;}
function clearAuth(){auth=null;state=null;simulation=null;currentTeacherIdentity=null;sessionStorage.removeItem(sessionKey);}
function supportsNameEntry(){return isDemo||state?.schemaVersion>=3;}
function requireNameEntry(){if(supportsNameEntry())return true;openDialog('이름 입장 기능 업데이트 필요','<p class="form-help">새 Code.gs를 Apps Script에 적용하고 기존 배포를 새 버전으로 갱신해 주세요. 갱신 후에는 교사가 이름만 입력하면 자동 등록·입장할 수 있습니다.</p><button class="button primary full" id="close-name-update">확인</button>');$('#close-name-update').addEventListener('click',closeDialog);return false;}

let refreshing=false;
async function refresh(quiet=false){
  if(!auth||busy||refreshing||boardDrag||document.hidden)return;
  refreshing=true;const token=auth.token,revision=state?.revision;
  try{const result=await request('getState',{token,knownRevision:revision});if(auth?.token!==token||busy||state?.revision!==revision)return;if(result.unchanged)return;state=result;if(currentTeacherIdentity){const own=state.members.find(m=>m.id===auth.session.memberId);if(own)rememberEntry(currentTeacherIdentity.name,currentTeacherIdentity,own,entryStorage,entryStorageKey);}render();if(!quiet)toast('최신 배치를 불러왔습니다.');}
  catch(error){if(auth?.token!==token)return;if(error.code==='UNAUTHORIZED'){clearAuth();render();}if(!quiet)toast(error.message,true);else $('#sync-label').textContent='연결 확인 필요 · 새로고침해 주세요';}
  finally{refreshing=false;}
}
async function mutate(action,payload,{revision=state?.revision}={}){
  if(busy)return false;
  busy=true;setBusy(true);
  try{state=await request(action,{...payload,token:auth.token,revision});return true;}
  catch(error){
    if(error.code==='UNAUTHORIZED'){clearAuth();dialog.close();}
    if(error.code==='CONFLICT'){
      try{state=await request('getState',{token:auth.token});}catch(_){}
      if(simulation)error.message+=' 시뮬레이션을 종료하고 최신 배치에서 다시 시작하세요.';
    }
    formError(error);toast(error.message,true);return false;
  }finally{busy=false;setBusy(false);render();}
}
function setBusy(value){document.querySelectorAll('button,input,textarea,select').forEach(el=>{if(value){el.dataset.wasDisabled=el.disabled?'1':'0';el.disabled=true;}else if(el.dataset.wasDisabled!==undefined){el.disabled=el.dataset.wasDisabled==='1';delete el.dataset.wasDisabled;}});$('#sync-label').textContent=value?'저장하고 있어요…':'저장 완료';}

function applyViewSettings(){
  const key=`jarimoeum-view-v1-${isDemo?'demo':'live'}-${auth?(admin()?'admin':auth.session.memberId):'guest'}`;
  if(key!==viewKey){viewKey=key;try{viewSettings=normalizeViewSettings(JSON.parse(localStorage.getItem(key))||{});}catch(_){viewSettings=normalizeViewSettings();}}
  document.documentElement.style.setProperty('--font-scale',viewSettings.font/100);
  $('#board').dataset.layout=viewSettings.layout;$('#board-layout').value=viewSettings.layout;
  $('#font-size-label').textContent=`${viewSettings.font}%`;$('#font-smaller').disabled=viewSettings.font===FONT_STEPS[0];$('#font-larger').disabled=viewSettings.font===FONT_STEPS.at(-1);
  document.body.classList.toggle('board-focused',viewSettings.focus);
  $('#board-focus-button').textContent=viewSettings.focus?'기본 화면으로':'보드 크게 보기';$('#board-focus-button').setAttribute('aria-pressed',String(viewSettings.focus));
  $('#view-toolbar').hidden=!state;$('#my-card-button').hidden=!state||admin()||!auth;
}
function changeViewSettings(patch){viewSettings=normalizeViewSettings({...viewSettings,...patch});try{localStorage.setItem(viewKey,JSON.stringify(viewSettings));}catch(_){}applyViewSettings();}

function render(){
  $('#board-reference').hidden=!state||!admin()||!state.settings.referenceNotes;$('#board-reference-text').textContent=state&&admin()?state.settings.referenceNotes||'':'';
  applyViewSettings();
  $('#demo-banner').hidden=!isDemo;$('#mode-label').textContent=auth?(admin()?'관리자 모드':'교사 모드'):'우리 학교 희망 배치';
  $('#account-button').textContent=auth?(admin()?'관리자':state?.members.find(m=>m.id===auth.session.memberId)?.name||'내 계정'):'로그인';
  $('#admin-button').hidden=!admin()||!state;$('#simulate-button').hidden=!admin()||!state;
  $('#add-board-button').hidden=!admin()||!state||!!simulation;
  $('#admin-button').disabled=!!simulation;$('#simulate-button').disabled=!!simulation;
  $('#simulation-bar').hidden=!simulation;
  if(simulation){const changed=simulationChanges(simulation.original,simulation.draft).length;$('#simulation-description').textContent=`${changed}명 이동 · 실제 신청에는 영향을 주지 않습니다.${state.revision!==simulation.original.revision?' 최신 배치가 변경되어 적용할 수 없습니다.':''}`;$('#undo-simulation').disabled=!simulation.history.length;$('#apply-simulation').disabled=busy||!changed||state.revision!==simulation.original.revision;}
  if(!state){
    ['total','placed','waiting','conflict'].forEach(key=>{$(`#${key}-count`).innerHTML='—<small>'+ (key==='conflict'?'곳':'명')+'</small>';});
    $('#board-title').textContent='교사 희망 배치 보드';$('#accepting-label').textContent='입장 후 확인';$('#sync-label').textContent='관리자로 로그인해 주세요';
    $('#board').innerHTML='<div class="welcome-panel"><h2>관리자 전용 보드</h2><p>전체 카드와 보드 설정을 관리합니다.</p><button class="button primary" data-admin-login>관리자 로그인</button><p><a href="./">선생님 페이지로 이동</a></p></div>';

    $('#interaction-help').textContent='로그인하면 희망 위치를 입력할 수 있습니다.';return;
  }
  const data=visible(),counts=metrics(data);
  document.title=`${state.settings.title} · 자리모음`;
  $('#board-title').textContent=`${state.settings.year} ${state.settings.title}`;
  Object.entries(counts).forEach(([key,n])=>{$(`#${key==='total'?'total':key==='conflicts'?'conflict':key==='placed'?'placed':'waiting'}-count`).innerHTML=`${n}<small>${key==='conflicts'?'곳':'명'}</small>`;});
  $('#accepting-label').textContent=state.settings.accepting?'희망 입력 중':'희망 입력 마감';$('#accepting-label').classList.toggle('closed',!state.settings.accepting);
  $('#sync-label').textContent=`${isDemo?'이 브라우저에 저장':'서버 동기화'} · ${new Date(state.updatedAt).toLocaleTimeString('ko-KR',{hour:'2-digit',minute:'2-digit'})}`;
  $('#interaction-help').textContent=simulation?'카드를 자유롭게 옮겨 배치를 시험해 보세요.':admin()?'모든 카드를 이동할 수 있어요. 카드를 누르면 위치를 선택할 수 있습니다.':state.settings.accepting?'내 카드를 끌어 놓거나, 카드를 눌러 희망 위치를 선택하세요.':'희망 입력이 마감되었습니다. 현재 배치를 확인할 수 있습니다.';
  const allGroups=groups(data.settings).filter(g=>g.type==='waiting'||filter==='all'||g.type===filter);
  $('#board').innerHTML=allGroups.map(group=>{
    const groupCount=data.members.filter(m=>group.slots.some(s=>s.id===(m.placement||''))).length;
    const editable=admin()&&!simulation&&group.type!=='waiting';
    const controls=editable?`<div class="column-actions" aria-label="${h(group.name)} 관리"><button class="board-icon" data-add-slot="${h(group.id)}" title="${group.type==='grade'?'반 추가':'직급 추가'}" aria-label="${h(group.name)} ${group.type==='grade'?'반 추가':'직급 추가'}">+</button><button class="board-icon" data-edit-board="${h(group.id)}" title="보드 수정" aria-label="${h(group.name)} 보드 수정"><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m16 3 5 5-12 12-6 1 1-6Z"/><path d="m14 5 5 5"/></svg></button><button class="board-icon remove-board" data-delete-board="${h(group.id)}" title="보드 삭제" aria-label="${h(group.name)} 보드 삭제">×</button></div>`:'';
    const grip=editable?`<button class="board-grip" data-order-board="${h(group.id)}" aria-label="${h(group.name)} 보드 순서 변경" title="끌어서 보드 순서 변경 · 클릭하여 위치 선택">⠿</button>`:'';
    return `<article class="column ${group.type}" data-group="${h(group.id)}" aria-label="${h(group.name)}"><header class="column-head" ${editable?`data-board-drag="${h(group.id)}" draggable="true"`:''}><div class="column-heading-row"><div class="column-heading">${grip}<h2>${h(group.name)}</h2><span class="column-count">${groupCount}</span></div>${controls}</div><p>${h(group.subtitle)}</p></header>${group.slots.map(slot=>{
      const allMembers=data.members.filter(m=>(m.placement||'')===slot.id),members=allMembers.filter(m=>m.name.toLocaleLowerCase().includes(search.toLocaleLowerCase()));
      const over=slot.capacity!==null&&allMembers.length>slot.capacity;
      const slotActions=editable?`<span class="slot-actions"><button class="board-icon" data-edit-slot="${h(slot.id)}" data-parent-board="${h(group.id)}" aria-label="${h(group.name+' '+slot.name)} 수정" title="카드 수정">${pencilIcon}</button><button class="board-icon remove-board" data-delete-slot="${h(slot.id)}" data-parent-board="${h(group.id)}" aria-label="${h(group.name+' '+slot.name)} 삭제" title="카드 삭제">×</button></span>`:'';
      return `<section class="slot ${over?'over':''}" data-slot="${h(slot.id)}" aria-label="${h(group.name+' '+slot.name)}"><div class="slot-header"><b>${h(slot.name)}</b><span class="slot-header-right"><span class="slot-count">${slot.capacity===null?`${allMembers.length}명`:`${allMembers.length} / ${slot.capacity}명${over?' · 초과':''}`}</span>${slotActions}</span></div>${members.length?members.map(m=>cardHtml(m)).join(''):`<div class="empty-slot">${search?'검색 결과 없음':group.type==='waiting'?'모두 희망을 입력했어요':'여기에 카드를 놓아주세요'}</div>`}</section>`;
    }).join('')}</article>`;
  }).join('');
}
function cardHtml(member){
  const mine=member.id===auth.session.memberId,changed=simulation&&simulation.original.members.find(m=>m.id===member.id)?.placement!==member.placement;
  const actions=admin()&&!simulation?`<div class="teacher-card-actions"><button class="board-icon" data-edit-teacher="${h(member.id)}" aria-label="${h(member.name)} 선생님 카드 수정" title="선생님 카드 수정">${pencilIcon}</button><button class="board-icon remove-board" data-delete-teacher="${h(member.id)}" aria-label="${h(member.name)} 선생님 카드 삭제" title="선생님 카드 삭제">×</button></div>`:mine&&!simulation?`<div class="teacher-card-actions"><button class="board-icon" data-edit-own-card aria-label="내 메모 수정" title="내 카드 수정">${pencilIcon}</button></div>`:'';
  const identity=(admin()||mine)&&member.identityNote?`<span class="identity-memo"><b>${member.identityStatus==='pending'?'담당 확인 대기':'현재 담당'}</b> ${h(member.identityNote)}</span>`:'';
  return `<article class="teacher-card ${member.note?.includes('교육과정운영부장 희망')?'leadership-preference':' '} ${mine?'mine':''} ${changed?'changed':''}" data-card-member="${h(member.id)}" draggable="${canMove(member)}"><button class="card-main" data-member="${h(member.id)}" aria-label="${h(member.displayName||member.name)}${mine?', 내 카드':''}${canMove(member)?', 위치 이동':''}"><span class="card-line"><span class="name-wrap"><span class="card-avatar" aria-hidden="true">${h(member.name.slice(0,1))}</span><span class="teacher-name">${h(member.displayName||member.name)}${mine?'<small class="my-badge">나</small>':''}</span></span>${canMove(member)?'<span class="drag-handle" aria-hidden="true">⠿</span>':''}</span>${identity}${member.note?`<span class="card-note">${h(member.note)}</span>`:''}</button>${actions}</article>`;
}

function showLogin(role='admin'){
  role='admin';
  openDialog('관리자 로그인',`<p class="form-help">보드 구성·전체 배치·공개 범위는 관리자 페이지에서 관리합니다.</p><form id="login-form"><label class="field">관리자 비밀번호<input name="password" type="password" autocomplete="current-password" maxlength="200" required></label>${errorHtml()}<button class="button primary full">관리자 로그인</button></form><p class="form-help"><a href="./">선생님 페이지로 이동</a></p>${isDemo?'<p class="demo-hint">체험 관리자 비밀번호: demo-admin-2027</p>':''}`);
  content.querySelectorAll('[data-role]').forEach(el=>el.addEventListener('click',()=>showLogin(el.dataset.role)));
  $('#login-form').addEventListener('submit',async event=>{
    event.preventDefault();if(busy)return;
    if(role==='teacher')return submitTeacherEntry(new FormData(event.target).get('name'),{errorElement:event.target.querySelector('.form-error')});
    const form=new FormData(event.target);busy=true;setBusy(true);
    try{const result=await request('login',{role,name:form.get('name')||'',password:form.get('password')});saveAuth(result);simulation=null;dialog.close();toast('반갑습니다. 희망 자리를 골라주세요.');}
    catch(error){formError(error);}finally{busy=false;setBusy(false);render();}
  });
}
async function submitTeacherEntry(value,{identity=null,identityNote='',errorElement=null}={}){
  if(busy)return;
  const name=normalizeTeacherName(value);let pending,result,success=false;
  try{pending=identity||entryIdentity(name,entryStorage,entryStorageKey);}catch(error){if(errorElement)errorElement.textContent=error.message;return;}
  busy=true;setBusy(true);if(errorElement)errorElement.textContent='';
  try{
    result=await request('teacherEntry',{name,deviceKey:pending.key,...(identityNote?{identityNote}:{} )});
    if(!result.requiresIdentityNote){saveAuth(result);simulation=null;currentTeacherIdentity=pending;const own=state.members.find(m=>m.id===auth.session.memberId);rememberEntry(name,pending,own,entryStorage,entryStorageKey);success=true;dialog.close();}
  }catch(error){if(errorElement?.isConnected)errorElement.textContent=error.message;else toast(error.message,true);}
  finally{busy=false;setBusy(false);if(success){render();toast('이름으로 입장했습니다. 내 희망 자리를 골라주세요.');}else if(!state)$('#sync-label').textContent='관리자로 로그인해 주세요';}
  if(result?.requiresIdentityNote)showDuplicateEntry(name,pending,result.message);
}
function showDuplicateEntry(name,identity,message){
  openDialog('동명이인 확인 메모',`<p class="form-help"><b>${h(name)}</b> 선생님, ${h(message)}</p><form id="identity-entry-form"><label class="field">현재 맡은 학년·반 또는 직급<textarea name="identityNote" maxlength="100" placeholder="예: 현재 3학년 2반 담임 / 연구부장" required></textarea></label><p class="form-help">다른 기기에서 다시 접속한 경우에도 이 메모를 남겨 주세요. 기존 카드는 그대로 보존하며 관리자가 확인할 수 있습니다.</p>${errorHtml()}<div class="dialog-actions"><button type="button" class="button" id="cancel-identity-entry">취소</button><button class="button primary">메모를 남기고 입장</button></div></form>`);
  $('#cancel-identity-entry').addEventListener('click',closeDialog);
  $('#identity-entry-form').addEventListener('submit',event=>{event.preventDefault();const note=String(new FormData(event.target).get('identityNote')).trim();if(!note)return formError(new Error('현재 맡은 학년·반 또는 직급을 입력해 주세요.'));submitTeacherEntry(name,{identity,identityNote:note,errorElement:event.target.querySelector('.form-error')});});
}
async function logout(){
  if(busy)return;
  try{await request('logout',{token:auth.token});}catch(_){}
  clearAuth();dialog.close();render();showLogin();
}
function showAccount(){
  if(!auth)return showLogin();
  if(admin()){
    openDialog('관리자 계정',`<p class="form-help">학년·교무실 구성과 회원을 관리하고, 모든 선생님의 카드를 이동할 수 있습니다.</p>${simulation?'<p class="admin-explainer">시뮬레이션을 종료한 뒤 다른 계정으로 전환하세요.</p>':'<div class="dialog-actions"><button id="switch-account" class="button">선생님 페이지 열기</button><button id="logout" class="button">로그아웃</button></div>'}`);
    content.querySelector('#switch-account')?.addEventListener('click',()=>location.assign('./'));content.querySelector('#logout')?.addEventListener('click',logout);return;
  }
  const own=state.members.find(m=>m.id===auth.session.memberId);
  openDialog(`${own.displayName||own.name} 선생님`, `<p class="form-help">현재 희망: <b>${h(slotLabel(state.settings,own.placement))}</b></p><form id="profile-form"><label class="field">희망 메모<textarea name="note" maxlength="200" ${state.settings.accepting?'':'disabled'} placeholder="함께 참고할 희망 사항을 적어주세요">${h(own.note)}</textarea></label>${own.identityNote||own.sameNameCount>1?`<label class="field">현재 맡은 학년·반 또는 직급<input name="identityNote" maxlength="100" value="${h(own.identityNote||'')}" ${state.settings.accepting?'':'disabled'} ${own.identityStatus==='pending'?'required':''}></label><p class="form-help">동명이인 확인 메모는 본인과 관리자에게만 표시됩니다.</p>`:''}${errorHtml()}<div class="dialog-actions"><button type="button" id="logout" class="button">나가기</button><button class="button primary" ${state.settings.accepting?'':'disabled'}>저장</button></div></form>`);
  $('#logout').addEventListener('click',logout);
  $('#profile-form').addEventListener('submit',async e=>{e.preventDefault();const form=new FormData(e.target),payload={note:form.get('note')};if(form.has('identityNote'))payload.identityNote=form.get('identityNote');if(await mutate('updateProfile',payload)){dialog.close();toast('내 정보를 저장했습니다.');}});
}

function showMove(id){
  const member=visible()?.members.find(m=>m.id===id);if(!member)return;
  const editable=canMove(member);
  openDialog(`${member.name} 선생님`,`${member.note?`<p class="form-help">${h(member.note)}</p>`:''}<form id="move-form"><label class="field">${simulation?'시뮬레이션 위치':'희망 위치'}<select name="placement" ${editable?'':'disabled'}>${groups(visible().settings).map(g=>`<optgroup label="${h(g.name)}">${g.slots.map(s=>`<option value="${h(s.id)}" ${(member.placement||'')===s.id?'selected':''}>${h(g.type==='waiting'?'미배치':g.name+' · '+s.name)}</option>`).join('')}</optgroup>`).join('')}</select></label><p class="form-help">${editable?'정원이 찬 자리에도 희망을 입력할 수 있습니다. 정원 초과는 보드에 표시됩니다.':'다른 선생님의 희망은 확인만 할 수 있습니다.'}</p>${errorHtml()}<div class="dialog-actions"><button type="button" id="cancel-move" class="button">닫기</button>${editable?'<button class="button primary">위치 저장</button>':''}</div></form>`);
  $('#cancel-move').addEventListener('click',closeDialog);
  $('#move-form').addEventListener('submit',async event=>{event.preventDefault();if(await moveMember(id,new FormData(event.target).get('placement'))){dialog.close();}});
}
async function moveMember(id,placement){
  const member=visible().members.find(m=>m.id===id);if(!member||!canMove(member))return false;
  if((member.placement||'')===placement)return true;
  if(simulation){simulation.history.push(copy(simulation.draft));member.placement=placement||null;render();toast(`${member.name} 선생님을 이동했습니다. (시뮬레이션)`);return true;}
  const ok=await mutate('move',{memberId:id,placement:placement||null});if(ok)toast(`${member.name} 선생님의 희망 위치를 저장했습니다.`);return ok;
}
$('#board').addEventListener('click',event=>{
  if(event.target.closest('[data-admin-login]'))return showLogin('admin');
  if(event.target.closest('[data-login]'))return showLogin();
  if(event.target.closest('[data-edit-teacher]'))return editMember(event.target.closest('[data-edit-teacher]').dataset.editTeacher,{fromCard:true});
  if(event.target.closest('[data-delete-teacher]'))return deleteTeacher(event.target.closest('[data-delete-teacher]').dataset.deleteTeacher);
  if(event.target.closest('[data-edit-own-card]'))return showAccount();
  const slotEdit=event.target.closest('[data-edit-slot]');if(slotEdit)return editSlot(slotEdit.dataset.parentBoard,slotEdit.dataset.editSlot);
  const slotDelete=event.target.closest('[data-delete-slot]');if(slotDelete)return deleteSlot(slotDelete.dataset.parentBoard,slotDelete.dataset.deleteSlot);
  if(event.target.closest('[data-order-board]'))return showBoardOrder(event.target.closest('[data-order-board]').dataset.orderBoard);
  if(event.target.closest('[data-edit-board]'))return showBoardEditor(event.target.closest('[data-edit-board]').dataset.editBoard);
  if(event.target.closest('[data-delete-board]'))return deleteBoard(event.target.closest('[data-delete-board]').dataset.deleteBoard);
  if(event.target.closest('[data-add-slot]'))return addBoardSlot(event.target.closest('[data-add-slot]').dataset.addSlot);
  const card=event.target.closest('[data-member]');if(card)showMove(card.dataset.member);
});
$('#board').addEventListener('submit',event=>{if(event.target.id!=='welcome-entry-form')return;event.preventDefault();submitTeacherEntry(new FormData(event.target).get('name'),{errorElement:event.target.querySelector('.form-error')});});
function clearDragMarks(){document.querySelectorAll('.dragover,.board-drop-before,.board-drop-after').forEach(el=>el.classList.remove('dragover','board-drop-before','board-drop-after'));}
function scrollWhileDragging(event){const board=$('#board'),rect=board.getBoundingClientRect();if(event.clientX>rect.right-65)board.scrollLeft+=14;if(event.clientX<rect.left+65)board.scrollLeft-=14;}
$('#board').addEventListener('dragstart',event=>{
  const header=event.target.closest('[data-board-drag]');
  if(header){
    if(!admin()||simulation||busy||event.target.closest('.column-actions')||!requireCards()){event.preventDefault();return;}
    boardDrag={id:header.dataset.boardDrag,revision:state.revision,settings:copy(state.settings)};
    event.dataTransfer.setData(BOARD_MIME,boardDrag.id);event.dataTransfer.effectAllowed='move';return;
  }
  const card=event.target.closest('[data-card-member]');
  if(!card||event.target.closest('.teacher-card-actions')||!canMove(visible().members.find(m=>m.id===card.dataset.cardMember))){event.preventDefault();return;}
  event.dataTransfer.setData('text/plain',card.dataset.cardMember);event.dataTransfer.effectAllowed='move';
});
$('#board').addEventListener('dragover',event=>{
  if(boardDrag&&Array.from(event.dataTransfer.types).includes(BOARD_MIME)){
    const column=event.target.closest('[data-group]');if(!column||column.dataset.group==='waiting'||column.dataset.group===boardDrag.id)return;
    event.preventDefault();clearDragMarks();const rect=column.getBoundingClientRect();column.classList.add(event.clientX>rect.left+rect.width/2?'board-drop-after':'board-drop-before');scrollWhileDragging(event);return;
  }
  const slot=event.target.closest('[data-slot]');if(!slot||!auth||busy)return;event.preventDefault();event.dataTransfer.dropEffect='move';slot.classList.add('dragover');scrollWhileDragging(event);
});
$('#board').addEventListener('dragleave',event=>{const slot=event.target.closest('[data-slot]');if(slot&&!slot.contains(event.relatedTarget))slot.classList.remove('dragover');});
$('#board').addEventListener('dragend',()=>{boardDrag=null;clearDragMarks();});
$('#board').addEventListener('drop',async event=>{
  if(boardDrag&&Array.from(event.dataTransfer.types).includes(BOARD_MIME)){
    event.preventDefault();const drag=boardDrag;boardDrag=null;clearDragMarks();
    const column=event.target.closest('[data-group]');if(!column||column.dataset.group==='waiting'||column.dataset.group===drag.id)return;
    const rect=column.getBoundingClientRect();await saveBoardOrder(drag.id,column.dataset.group,event.clientX>rect.left+rect.width/2,drag);return;
  }
  const slot=event.target.closest('[data-slot]');if(!slot)return;event.preventDefault();clearDragMarks();await moveMember(event.dataTransfer.getData('text/plain'),slot.dataset.slot);
});

function startSimulation(draft=null){
  if(busy||!admin()||!state)return;
  simulation={original:copy(state),draft:copy(draft||state),history:[]};render();toast('시뮬레이션을 시작했습니다. 실제 배치는 그대로 유지됩니다.');
}
function applySimulation(){
  const changes=simulationChanges(simulation.original,simulation.draft);
  if(!changes.length)return toast('이동한 카드가 없습니다.');
  openDialog('시뮬레이션을 실제 배치에 적용',`<p class="form-help">아래 ${changes.length}명의 희망 위치를 변경합니다. 현재 실제 배치는 <b>자동 복원용 배치안</b>으로 먼저 저장합니다.</p><div class="table-wrap"><table><thead><tr><th>선생님</th><th>현재 위치</th><th>적용할 위치</th></tr></thead><tbody>${changes.map(change=>{const before=simulation.original.members.find(m=>m.id===change.id);return `<tr><td>${h(before.name)}</td><td>${h(slotLabel(state.settings,before.placement))}</td><td>${h(slotLabel(state.settings,change.placement))}</td></tr>`;}).join('')}</tbody></table></div>${errorHtml()}<div class="dialog-actions"><button id="back-simulation" class="button">계속 시뮬레이션</button><button id="confirm-apply" class="button primary">${changes.length}명 배치 적용</button></div>`,{wide:true,kicker:'최종 확인'});
  $('#back-simulation').addEventListener('click',closeDialog);
  $('#confirm-apply').addEventListener('click',async()=>{
    // 백업 생성도 revision을 변경합니다. 그 revision으로 한 번만 일괄 적용합니다.
    if(state.revision!==simulation.original.revision)return formError(new Error('실제 배치가 변경되었습니다. 시뮬레이션을 종료한 뒤 다시 시작하세요.'));
    const backup=await mutate('saveSnapshot',{name:`적용 전 자동 복원 · ${new Date().toISOString().slice(0,16)}`},{revision:simulation.original.revision});
    if(!backup)return;
    simulation.original.revision=state.revision;
    if(await mutate('moveBatch',{moves:changes},{revision:state.revision})){simulation=null;dialog.close();render();toast('시뮬레이션 배치를 실제 보드에 적용했습니다.');}
  });
}
$('#simulate-button').addEventListener('click',()=>startSimulation());
$('#undo-simulation').addEventListener('click',()=>{if(simulation?.history.length){simulation.draft=simulation.history.pop();render();}});
$('#reset-simulation').addEventListener('click',()=>{if(simulation){simulation.history.push(copy(simulation.draft));simulation.draft=copy(simulation.original);render();toast('시뮬레이션 시작 위치로 돌아왔습니다.');}});
$('#cancel-simulation').addEventListener('click',()=>{simulation=null;render();toast('시뮬레이션을 종료했습니다. 실제 배치를 표시합니다.');refresh(true);});
$('#apply-simulation').addEventListener('click',applySimulation);

async function saveBoardOrder(movingId,targetId,after=false,base=null){
  if(!admin()||simulation||busy||!requireCards())return false;
  const settings=reorderBoard(base?.settings||state.settings,movingId,targetId,after);
  if(await saveBoardSettings(settings,base?.revision??state.revision)){toast('보드 순서를 저장했습니다.');return true;}
  return false;
}
function showBoardOrder(id){
  if(!admin()||simulation||busy||!requireCards())return;
  const boards=groups(state.settings).filter(g=>g.type!=='waiting'&&g.id!==id);
  if(!boards.length)return toast('이동할 다른 보드가 없습니다.');
  const base={revision:state.revision,settings:copy(state.settings)},name=findBoard(id)?.group.name;
  openDialog('보드 순서 변경',`<p class="form-help"><b>${h(name)}</b> 보드를 놓을 위치를 선택하세요. PC에서는 제목 부분을 끌어서도 옮길 수 있습니다.</p><form id="board-order-form"><label class="field">기준 보드<select name="target">${boards.map(g=>`<option value="${h(g.id)}">${h(g.name)}</option>`).join('')}</select></label><label class="field">위치<select name="side"><option value="before">기준 보드 앞</option><option value="after">기준 보드 뒤</option></select></label>${errorHtml()}<div class="dialog-actions"><button type="button" class="button" id="cancel-board-order">취소</button><button class="button primary">순서 저장</button></div></form>`);
  $('#cancel-board-order').addEventListener('click',closeDialog);
  $('#board-order-form').addEventListener('submit',async event=>{event.preventDefault();const form=new FormData(event.target);if(await saveBoardOrder(id,form.get('target'),form.get('side')==='after',base))dialog.close();});
}
function slotContext(groupId,slotId){
  const group=groups(state.settings).find(g=>g.id===groupId),slot=group?.slots.find(s=>s.id===slotId);
  return group&&slot?{group,slot}:null;
}
function editSlot(groupId,slotId){
  if(!admin()||simulation||busy||!requireCards())return;
  const context=slotContext(groupId,slotId);if(!context)return;
  const {group,slot}=context,original=copy(state.settings),revision=state.revision;
  let capacity=slot.capacity;
  openDialog(group.type==='grade'?'반 카드 수정':'직급 카드 수정',`<p class="form-help">${h(group.name)} · 이름을 바꿔도 기존 선생님의 배치는 유지됩니다.</p><form id="slot-edit-form"><label class="field">${group.type==='grade'?'반 이름':'직급 이름'}<input name="name" value="${h(slot.name)}" maxlength="30" required></label>${group.type==='office'?'<div class="quantity-field"><span>정원</span><div class="quantity-stepper"><button type="button" class="quantity-button" id="slot-capacity-minus" aria-label="정원 줄이기">−</button><output id="slot-capacity" aria-live="polite"></output><button type="button" class="quantity-button" id="slot-capacity-plus" aria-label="정원 늘리기">+</button></div></div>':''}${errorHtml()}<div class="dialog-actions"><button type="button" class="button" id="cancel-slot-edit">취소</button><button class="button primary">변경 저장</button></div></form>`);
  function drawCapacity(){if(group.type!=='office')return;$('#slot-capacity').textContent=capacity;$('#slot-capacity-minus').disabled=capacity<=1;$('#slot-capacity-plus').disabled=capacity>=100;}
  drawCapacity();
  content.querySelector('#slot-capacity-minus')?.addEventListener('click',()=>{capacity=Math.max(1,capacity-1);drawCapacity();});
  content.querySelector('#slot-capacity-plus')?.addEventListener('click',()=>{capacity=Math.min(100,capacity+1);drawCapacity();});
  $('#cancel-slot-edit').addEventListener('click',closeDialog);
  $('#slot-edit-form').addEventListener('submit',async event=>{
    event.preventDefault();let settings;try{settings=settingsWithSlot(original,groupId,slotId,{name:new FormData(event.target).get('name'),capacity});}catch(error){return formError(error);}
    if(await saveBoardSettings(settings,revision)){dialog.close();toast('카드 내용을 수정했습니다.');}
  });
}
function deleteSlot(groupId,slotId){
  if(!admin()||simulation||busy||!requireCards())return;
  const context=slotContext(groupId,slotId);if(!context)return;
  const {group,slot}=context,assigned=state.members.filter(m=>m.placement===slotId),revision=state.revision;
  let next;try{next=settingsWithSlot(state.settings,groupId,slotId,null);}catch(error){return toast(error.message,true);}
  openDialog('반·직급 카드 삭제',`<p class="form-help"><b>${h(group.name)} · ${h(slot.name)}</b> 카드를 삭제합니다.</p>${assigned.length?`<p class="admin-explainer">${h(assigned.map(m=>m.name).join(', '))} 선생님이 배치되어 있습니다. 먼저 다른 자리나 미배치로 옮겨 주세요.</p>`:'<p class="form-help">다른 반·직급과 선생님의 배치는 유지됩니다.</p>'}${errorHtml()}<div class="dialog-actions"><button class="button" id="cancel-slot-delete">${assigned.length?'닫기':'취소'}</button>${assigned.length?'':'<button class="button danger" id="confirm-slot-delete">카드 삭제</button>'}</div>`);
  $('#cancel-slot-delete').addEventListener('click',closeDialog);
  content.querySelector('#confirm-slot-delete')?.addEventListener('click',async()=>{if(await saveBoardSettings(next,revision)){dialog.close();toast('반·직급 카드를 삭제했습니다.');}});
}
function deleteTeacher(id){
  if(!admin()||simulation||busy||!requireCards())return;
  const member=state.members.find(m=>m.id===id);if(!member)return;
  const revision=state.revision;
  openDialog('선생님 카드 삭제',`<p class="form-help"><b>${h(member.name)}</b> 선생님의 카드를 삭제하시겠어요?</p><p class="admin-explainer">희망 위치와 메모가 보드에서 사라지며, 해당 이름의 로그인 계정도 삭제됩니다.</p>${errorHtml()}<div class="dialog-actions"><button class="button" id="cancel-teacher-delete">취소</button><button class="button danger" id="confirm-teacher-delete">카드와 계정 삭제</button></div>`);
  $('#cancel-teacher-delete').addEventListener('click',closeDialog);
  $('#confirm-teacher-delete').addEventListener('click',async()=>{if(await mutate('deleteMember',{memberId:id},{revision})){dialog.close();toast('선생님 카드와 계정을 삭제했습니다.');}});
}

function findBoard(id){
  const grade=state.settings.grades.find(g=>g.id===id);
  if(grade)return {type:'grade',group:grade};
  const office=state.settings.offices.find(o=>o.id===id);
  return office?{type:'office',group:office}:null;
}
function focusBoard(id,type){
  if(filter!=='all'&&filter!==type){filter=type;document.querySelectorAll('[data-filter]').forEach(el=>el.classList.toggle('active',el.dataset.filter===filter));render();}
  requestAnimationFrame(()=>Array.from(document.querySelectorAll('[data-group]')).find(el=>el.dataset.group===id)?.scrollIntoView({block:'nearest',inline:'nearest',behavior:'smooth'}));
}
async function saveBoardSettings(settings,revision){
  const stranded=membersInRemovedSlots(state.members,settings);
  if(stranded.length){formError(new Error(`${stranded.map(m=>m.name).join(', ')} 선생님이 배치된 자리가 포함되어 있습니다. 카드를 미배치 또는 다른 자리로 옮긴 뒤 삭제하세요.`));return false;}
  return mutate('saveSettings',{settings},{revision});
}
function showBoardEditor(id=null,{type:initialType=filter==='office'?'office':'grade',addRole=false}={}){
  if(!admin()||simulation||busy||!state)return;
  const found=id?findBoard(id):null;if(id&&!found)return toast('보드를 찾을 수 없습니다. 새로고침해 주세요.',true);
  const original=copy(state.settings),revision=state.revision;
  let type=found?.type||initialType;
  const drafts={
    grade:found?.type==='grade'?copy(found.group):{id:uid('g'),name:'',classes:1},
    office:found?.type==='office'?copy(found.group):{id:uid('o'),name:'',roles:[{id:uid('r'),name:'교과전담',capacity:1}]}
  };
  if(addRole){if(drafts.office.roles.length>=30)return toast('직급은 교무실당 최대 30개입니다.',true);drafts.office.roles.push({id:uid('r'),name:'',capacity:1});}
  const stepper=(value,min,max,key,label)=>`<div class="quantity-stepper"><button type="button" class="quantity-button" data-count="${h(key)}" data-delta="-1" aria-label="${h(label)} 줄이기" ${value<=min?'disabled':''}>−</button><output aria-label="${h(label)}" aria-live="polite">${value}</output><button type="button" class="quantity-button" data-count="${h(key)}" data-delta="1" aria-label="${h(label)} 늘리기" ${value>=max?'disabled':''}>+</button></div>`;
  openDialog(id?'보드 수정':'새 보드 추가',`${id?'':`<div class="login-tabs" role="group" aria-label="추가할 보드 유형"><button type="button" data-quick-type="grade">학년·반</button><button type="button" data-quick-type="office">교무실·직급</button></div>`}<form id="quick-board-form"><label class="field"><span id="quick-name-label"></span><input id="quick-board-name" maxlength="30" required></label><div id="quick-board-details"></div>${errorHtml()}<div class="dialog-actions"><button type="button" id="cancel-board-edit" class="button">취소</button><button class="button primary">${id?'변경 저장':'보드 추가'}</button></div></form>`,{kicker:'보드에서 바로 관리'});
  function drawDetails(){
    const draft=drafts[type];
    $('#quick-board-details').innerHTML=type==='grade'?`<div class="quantity-field"><span>반 수</span>${stepper(draft.classes,1,30,'classes','반 수')}</div><p class="form-help">+로 마지막 반을 추가하고 −로 마지막 반을 줄일 수 있습니다. 기존 반의 카드는 유지됩니다.</p>`:`<div class="section-title"><h3>직급과 정원</h3><button type="button" id="quick-add-role" class="button">+ 직급 추가</button></div><div class="quick-roles">${draft.roles.map((r,i)=>`<div class="quick-role"><div class="quick-role-name"><label class="field"><span class="screen-reader">${i+1}번째 직급명</span><input data-quick-role="${h(r.id)}" value="${h(r.name)}" placeholder="직급 이름" maxlength="30" required></label><button type="button" class="board-icon remove-board" data-quick-remove-role="${h(r.id)}" aria-label="${h(r.name||'새 직급')} 삭제" title="직급 삭제" ${draft.roles.length<=1?'disabled':''}>×</button></div><div class="quantity-field"><span>정원</span>${stepper(r.capacity,1,100,r.id,(r.name||'직급')+' 정원')}</div></div>`).join('')}</div><p class="form-help">교무실 근무 정원: <b>${draft.roles.reduce((sum,r)=>sum+r.capacity,0)}명</b> · 직급별 + / −로 조절하세요.</p>`;
  }
  function drawType(){
    content.querySelectorAll('[data-quick-type]').forEach(el=>el.classList.toggle('active',el.dataset.quickType===type));
    $('#quick-name-label').textContent=type==='grade'?'학년 이름':'교무실 이름';
    $('#quick-board-name').maxLength=type==='grade'?20:30;
    $('#quick-board-name').placeholder=type==='grade'?'예: 1학년':'예: 본교무실';
    $('#quick-board-name').value=drafts[type].name;drawDetails();
  }
  drawType();
  content.querySelectorAll('[data-quick-type]').forEach(el=>el.addEventListener('click',()=>{type=el.dataset.quickType;drawType();$('#quick-board-name').focus();}));
  $('#cancel-board-edit').addEventListener('click',closeDialog);
  $('#quick-board-form').addEventListener('input',event=>{if(event.target.id==='quick-board-name')drafts[type].name=event.target.value;if(event.target.dataset.quickRole)drafts.office.roles.find(r=>r.id===event.target.dataset.quickRole).name=event.target.value;});
  $('#quick-board-form').addEventListener('click',event=>{
    const button=event.target.closest('button[type="button"]');if(!button||button.id==='cancel-board-edit')return;
    const draft=drafts[type];
    if(button.dataset.count){
      const delta=Number(button.dataset.delta);
      if(type==='grade'){
        const next=draft.classes+delta;if(next<1||next>30)return;
        if(delta<0&&state.members.some(m=>m.placement===`${draft.id}:${classSlots(draft).at(-1).id}`))return toast('마지막 반에 선생님이 있습니다. 카드를 다른 자리로 옮긴 뒤 줄여주세요.',true);
        Object.assign(draft,resizeGrade(draft,next));
      }else{const role=draft.roles.find(r=>r.id===button.dataset.count);if(!role)return;role.capacity=Math.max(1,Math.min(100,role.capacity+delta));}
    }else if(button.id==='quick-add-role'){
      if(draft.roles.length>=30)return toast('직급은 최대 30개입니다.',true);draft.roles.push({id:uid('r'),name:'',capacity:1});
    }else if(button.dataset.quickRemoveRole){
      if(draft.roles.length<=1)return;
      if(state.members.some(m=>m.placement===`${draft.id}:${button.dataset.quickRemoveRole}`))return toast('이 직급에 배치된 카드를 옮긴 뒤 삭제해 주세요.',true);
      draft.roles=draft.roles.filter(r=>r.id!==button.dataset.quickRemoveRole);
    }else return;
    const focusKey=button.dataset.count,focusDelta=button.dataset.delta;drawDetails();
    if(focusKey)Array.from(content.querySelectorAll('[data-count]')).find(el=>el.dataset.count===focusKey&&el.dataset.delta===focusDelta&&!el.disabled)?.focus();
    else if(button.id==='quick-add-role')content.querySelector('.quick-role:last-child input')?.focus();
  });
  $('#quick-board-form').addEventListener('submit',async event=>{
    event.preventDefault();const draft=copy(drafts[type]);draft.name=draft.name.trim();if(type==='office')draft.roles.forEach(r=>r.name=r.name.trim());
    if(!draft.name||type==='office'&&draft.roles.some(r=>!r.name))return formError(new Error('보드 이름과 직급 이름을 입력하세요.'));
    let next;try{next=settingsWithGroup(original,type,id,draft);}catch(error){return formError(error);}
    if(await saveBoardSettings(next,revision)){dialog.close();focusBoard(draft.id,type);toast(id?'보드 내용을 수정했습니다.':'새 보드를 추가했습니다.');}
  });
  if(addRole)requestAnimationFrame(()=>content.querySelector('.quick-role:last-child input')?.focus());
}
async function addBoardSlot(id){
  if(!admin()||simulation||busy)return;
  const found=findBoard(id);if(!found)return;
  if(found.type==='office')return showBoardEditor(id,{addRole:true});
  if(found.group.classes>=30)return toast('학년당 최대 30개 반입니다.',true);
  const draft=resizeGrade(found.group,found.group.classes+1);
  if(await saveBoardSettings(settingsWithGroup(state.settings,'grade',id,draft),state.revision)){focusBoard(id,'grade');toast(`${draft.name} ${draft.classes}반을 추가했습니다.`);}
}
function deleteBoard(id){
  if(!admin()||simulation||busy)return;
  const found=findBoard(id);if(!found)return;
  const revision=state.revision,next=settingsWithGroup(state.settings,found.type,id,null),stranded=membersInRemovedSlots(state.members,next);
  openDialog('보드 삭제',`<p class="form-help"><b>${h(found.group.name)}</b> 보드와 안의 ${found.type==='grade'?'반':'직급'}을 삭제합니다.</p>${stranded.length?`<p class="admin-explainer">${stranded.length}명의 선생님이 배치되어 있습니다. ${h(stranded.map(m=>m.name).join(', '))} 선생님의 카드를 미배치 또는 다른 자리로 옮긴 뒤 삭제해 주세요.</p>`:'<p class="form-help">이 보드에 배치된 선생님이 없습니다.</p>'}${errorHtml()}<div class="dialog-actions"><button class="button" id="cancel-board-delete">${stranded.length?'닫기':'취소'}</button>${stranded.length?'':'<button class="button danger" id="confirm-board-delete">보드 삭제</button>'}</div>`);
  $('#cancel-board-delete').addEventListener('click',closeDialog);
  content.querySelector('#confirm-board-delete')?.addEventListener('click',async()=>{if(await saveBoardSettings(next,revision)){dialog.close();toast('보드를 삭제했습니다.');}});
}

function showAdmin(tab='members'){
  if(!admin()||simulation)return;
  openDialog('보드 관리',`<nav class="admin-tabs"><button class="tab ${tab==='members'?'active':''}" data-admin-tab="members">회원 관리</button><button class="tab ${tab==='settings'?'active':''}" data-admin-tab="settings">자리 구성</button><button class="tab ${tab==='sharing'?'active':''}" data-admin-tab="sharing">교사 공개 설정</button><button class="tab ${tab==='snapshots'?'active':''}" data-admin-tab="snapshots">저장한 배치안</button></nav><div class="admin-panel" id="admin-panel"></div>`,{wide:true,kicker:'관리자 전용'});
  content.querySelectorAll('[data-admin-tab]').forEach(el=>el.addEventListener('click',()=>showAdmin(el.dataset.adminTab)));
  if(tab==='members')renderMembers();else if(tab==='settings')renderSettings();else if(tab==='sharing')renderSharing();else renderSnapshots();
}
function renderMembers(){
  const pending=state.members.filter(m=>m.identityStatus==='pending');
  const status=m=>m.identityStatus==='pending'?'확인 대기':m.identityStatus==='confirmed'?'확인 완료':'—';
  $('#admin-panel').innerHTML=`<p class="admin-explainer">선생님이 메인 화면에 이름을 입력하면 자동으로 등록됩니다. 명단 사전 등록과 비밀번호 전달이 필요하지 않습니다.${supportsNameEntry()?'':' 이름 입장을 시작하려면 새 서버 Code.gs로 갱신해 주세요.'}</p>
    <section class="identity-review-panel"><h3>동명이인 확인 <span class="identity-badge ${pending.length?'pending':''}">${pending.length}명 대기</span></h3>${pending.length?`<div class="table-wrap"><table><thead><tr><th>이름</th><th>현재 맡은 학년·반 또는 직급</th><th>확인</th></tr></thead><tbody>${pending.map(m=>`<tr><td>${h(m.displayName||m.name)}</td><td class="note-cell">${h(m.identityNote)}</td><td><button class="button" data-review-identity="${h(m.id)}">확인 완료</button></td></tr>`).join('')}</tbody></table></div>`:'<p class="form-help">확인할 메모가 없습니다. 같은 이름으로 나중에 입장한 선생님의 메모가 여기에 표시됩니다.</p>'}</section>
    <details class="optional-registration"><summary>명단 미리 등록하기 (선택)</summary><p class="form-help">필요한 경우에만 한 줄에 이름 한 명씩 입력하세요.</p><form id="create-members"><label class="field"><span class="screen-reader">미리 등록할 선생님 이름</span><textarea name="members" placeholder="김하늘&#10;이서연" required maxlength="10000"></textarea></label>${errorHtml()}<button class="button primary">이름 명단 등록</button></form></details>
    <div class="section-title"><h3>전체 회원 <span class="muted">${state.members.length}명</span></h3><button id="export-csv" class="button">현황 CSV</button></div><div class="table-wrap"><table><thead><tr><th>이름</th><th>현재 담당 확인 메모</th><th>확인 상태</th><th>희망 위치</th><th>희망 메모</th><th>관리</th></tr></thead><tbody>${state.members.map(m=>`<tr data-admin-member="${h(m.id)}"><td>${h(m.displayName||m.name)}</td><td class="note-cell">${h(m.identityNote||'—')}</td><td>${h(status(m))}</td><td>${h(slotLabel(state.settings,m.placement))}</td><td class="note-cell">${h(m.note||'—')}</td><td><button class="button" data-edit="${h(m.id)}">정보 수정</button></td></tr>`).join('')}</tbody></table></div>`;
  $('#create-members').insertAdjacentHTML('afterend','<section class="roster-import" aria-labelledby="roster-import-title"><div class="section-title"><h3 id="roster-import-title">엑셀로 이름 미리 등록</h3><button type="button" id="roster-template" class="button">명단 서식 다운로드</button></div><p class="form-help">이름 열만 입력하면 됩니다. 한 파일 최대 200명 · .xlsx · 5MB 이하</p><form id="roster-upload-form"><label class="field">작성한 엑셀 파일<input id="roster-file" type="file" accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" required></label><p id="roster-upload-error" class="form-error" role="alert"></p><div id="roster-preview"></div><button id="confirm-roster-import" class="button primary" disabled>파일을 먼저 선택하세요</button></form></section>');
  setupRosterImport();
  content.querySelectorAll('[data-review-identity]').forEach(button=>button.addEventListener('click',async()=>{if(await mutate('reviewIdentity',{memberId:button.dataset.reviewIdentity})){showAdmin();toast('동명이인 확인 메모를 확인 완료로 표시했습니다.');}}));
  $('#create-members').addEventListener('submit',async e=>{
    e.preventDefault();if(!requireNameEntry())return;const lines=String(new FormData(e.target).get('members')).split(/\r?\n/).map(s=>normalizeTeacherName(s)).filter(Boolean);
    const members=[];
    for(const [i,line] of lines.entries()){if(!line||line.length>30)return formError(new Error(`${i+1}번째 이름을 1~30자로 입력하세요.`));members.push({name:line});}
    if(!members.length||members.length>200)return formError(new Error('한 번에 1~200명을 등록하세요.'));
    if(await mutate('createMembers',{members})){showAdmin();toast(`${members.length}명의 계정을 만들었습니다.`);}
  });
  content.querySelectorAll('[data-edit]').forEach(el=>el.addEventListener('click',()=>editMember(el.dataset.edit)));
  $('#export-csv').addEventListener('click',()=>{
    const csv='\uFEFF'+[['이름','현재 담당 확인 메모','확인 상태','희망 위치','희망 메모'],...state.members.map(m=>[m.displayName||m.name,m.identityNote||'',status(m),slotLabel(state.settings,m.placement),m.note])].map(row=>row.map(csvCell).join(',')).join('\r\n');
    const url=URL.createObjectURL(new Blob([csv],{type:'text/csv;charset=utf-8'})),link=document.createElement('a');link.href=url;link.download=`${state.settings.year}-교사희망배치.csv`;link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);toast('비밀번호를 제외한 현황을 내려받았습니다.');
  });
}
function setupRosterImport(){
  const form=$('#roster-upload-form'),fileInput=$('#roster-file'),error=$('#roster-upload-error'),preview=$('#roster-preview'),confirm=$('#confirm-roster-import');
  let sheet=null,result=null,revision=null,reading=0;
  $('#roster-template').addEventListener('click',()=>{downloadBlob(rosterTemplate({nameOnly:true}),XLSX_MIME,'교사명단_입력서식.xlsx');toast('교사명단 시트에 이름만 작성해 주세요.');});
  function drawPreview(){
    if(!result)return;
    const invalid=result.records.filter(r=>r.errors.length).length;
    preview.innerHTML=`<div class="roster-preview-heading"><p><b>${result.records.length}명 확인</b> · ${invalid?`오류 ${invalid}행`:'모두 등록 가능'}</p></div><div class="table-wrap"><table><thead><tr><th>엑셀 행</th><th>이름</th><th>확인 결과</th></tr></thead><tbody>${result.records.map(r=>`<tr class="${r.errors.length?'import-error-row':''}"><td>${r.row}</td><td>${h(r.name||'(이름 없음)')}</td><td class="import-result">${h(r.errors.length?r.errors.join(' · '):'등록 가능')}</td></tr>`).join('')}</tbody></table></div><p class="form-help">${invalid?'오류를 파일에서 수정한 뒤 다시 선택하세요.':'확인한 이름 명단을 등록합니다. 비밀번호는 사용하지 않습니다.'}</p>`;
    confirm.disabled=!result.valid;confirm.textContent=result.valid?`${result.records.length}명 일괄 등록`:'오류 수정 후 다시 선택';
  }
  fileInput.addEventListener('change',async()=>{
    const operation=++reading,file=fileInput.files?.[0];sheet=null;result=null;preview.innerHTML='';error.textContent='';confirm.disabled=true;confirm.textContent='파일을 확인하고 있어요…';
    if(!file){confirm.textContent='파일을 먼저 선택하세요';return;}
    try{
      if(!/\.xlsx$/i.test(file.name)||file.size>5*1024*1024)throw new Error('5MB 이하의 .xlsx 엑셀 파일을 선택하세요. .xls 파일은 .xlsx로 다시 저장해 주세요.');
      const parsed=await readXlsx(await file.arrayBuffer());if(operation!==reading||!form.isConnected)return;
      const validated=validateRoster(parsed,state.members.map(m=>m.name),{nameOnly:true});if(state.members.length+validated.records.length>1000)throw new Error('전체 회원은 최대 1,000명입니다. 등록할 인원을 확인하세요.');
      sheet=parsed;result=validated;revision=state.revision;drawPreview();
    }catch(cause){if(operation!==reading||!form.isConnected)return;error.textContent=cause.message;confirm.textContent='파일을 다시 선택하세요';}
  });
  form.addEventListener('submit',async event=>{
    event.preventDefault();if(!sheet||!result?.valid||busy||!requireNameEntry())return;
    try{result=validateRoster(sheet,state.members.map(m=>m.name),{nameOnly:true});drawPreview();if(!result.valid)return;}catch(cause){error.textContent=cause.message;return;}
    const count=result.members.length;
    if(await mutate('createMembers',{members:result.members},{revision})){showAdmin();toast(`${count}명의 엑셀 명단을 등록했습니다.`);}
    else if(form.isConnected&&dialog.open&&state){revision=state.revision;try{result=validateRoster(sheet,state.members.map(m=>m.name),{nameOnly:true});drawPreview();}catch(_){}error.textContent='등록 결과를 확인하지 못했습니다. 위 안내와 현재 회원 목록을 확인한 뒤 다시 시도하세요.';}
  });
}

function showBoardExport(){
  if(!state||!auth||busy)return;
  const model=reportModel(visible(),{simulation:!!simulation}),stamp=new Date().toISOString().slice(0,10),base=`교사희망배치_${state.settings.year}_${stamp}${simulation?'_시뮬레이션':''}`;
  openDialog('보드 저장·출력',`<p class="form-help">전체 보드 ${model.boards.length}개 · 선생님 ${model.counts.total}명의 배치를 저장합니다. 검색과 보기 필터에 가려진 카드도 포함하며 비밀번호는 제외합니다.</p>${model.simulation?'<p class="admin-explainer">현재 시뮬레이션을 내보냅니다. 문서와 이미지에 시뮬레이션 배치안으로 표시됩니다.</p>':''}<div class="export-options"><button class="button" data-export-format="png">이미지 저장 (PNG)</button><button class="button" data-export-format="svg">확대 가능한 이미지 (SVG)</button><button class="button" data-export-format="html">인쇄용 문서 저장</button><button class="button" data-export-format="xlsx">배치표 엑셀 저장</button><button class="button primary" data-export-format="print">인쇄 / PDF로 저장</button></div><p class="form-help">인쇄 창에서 용지를 가로 방향으로 설정하면 편리합니다. PDF 파일은 인쇄 대상에서 “PDF로 저장”을 선택하세요.</p>${errorHtml()}`);
  let working=false;
  content.querySelectorAll('[data-export-format]').forEach(button=>button.addEventListener('click',async()=>{
    if(working)return;
    try{
      const format=button.dataset.exportFormat;
      if(format==='print'){printReport(model);return;}
      if(format==='html')downloadBlob(reportHtml(model),'text/html;charset=utf-8',base+'.html');
      if(format==='svg')downloadBlob(reportSvg(model).svg,'image/svg+xml;charset=utf-8',base+'.svg');
      if(format==='xlsx')downloadBlob(reportXlsx(model),XLSX_MIME,base+'.xlsx');
      if(format==='png'){working=true;button.disabled=true;button.textContent='이미지 만드는 중…';downloadBlob(await pngBlob(model),'image/png',base+'.png');}
      toast('보드 파일을 저장했습니다.');
    }catch(error){toast(error.message,true);}finally{working=false;if(button.isConnected){button.disabled=false;if(button.dataset.exportFormat==='png')button.textContent='이미지 저장 (PNG)';}}
  }));
}
function editMember(id,{fromCard=false}={}){
  if(!admin()||simulation||busy||!requireNameEntry())return;
  const member=state.members.find(m=>m.id===id);
  if(!member)return;
  const revision=state.revision,enhanced=supportsCards();
  const extra=enhanced?`<label class="field">희망 메모<textarea name="note" maxlength="200">${h(member.note)}</textarea></label><label class="field">희망 위치<select name="placement">${groups(state.settings).map(g=>`<optgroup label="${h(g.name)}">${g.slots.map(s=>`<option value="${h(s.id)}" ${(member.placement||'')===s.id?'selected':''}>${h(g.type==='waiting'?'미배치':g.name+' · '+s.name)}</option>`).join('')}</optgroup>`).join('')}</select></label>`:'';
  openDialog(fromCard?'선생님 카드 수정':'회원 정보 수정',`<form id="edit-member"><label class="field">이름<input name="name" value="${h(member.name)}" maxlength="30" required></label><label class="field">현재 담당 · 동명이인 확인 메모<input name="identityNote" maxlength="100" value="${h(member.identityNote||'')}" placeholder="예: 현재 3학년 2반 / 교무부장"></label><label class="checkbox-field"><input type="checkbox" name="identityReviewed" ${member.identityStatus==='confirmed'?'checked':''}>동명이인 메모 확인 완료</label>${extra}${errorHtml()}<div class="dialog-actions"><button type="button" id="back-members" class="button">${fromCard?'취소':'목록으로'}</button><button class="button primary">저장</button></div></form>`);
  $('#back-members').addEventListener('click',()=>fromCard?closeDialog():showAdmin());
  $('#edit-member').addEventListener('submit',async e=>{e.preventDefault();const form=new FormData(e.target),payload={memberId:id,name:form.get('name').trim(),identityNote:form.get('identityNote'),identityReviewed:form.has('identityReviewed')};if(enhanced){payload.note=form.get('note');payload.placement=form.get('placement')||null;}if(await mutate('editMember',payload,{revision})){if(fromCard)dialog.close();else showAdmin();toast('회원 정보를 저장했습니다.');}});
}

function renderSharing(){
  $('#admin-panel').innerHTML=sharingFormHtml(state);let revision=state.revision;
  const form=$('#sharing-form'),people=Array.from(form.querySelectorAll('[data-sharing-person]'));
  const update=()=>{const mode=form.querySelector('[name="mode"]:checked')?.value;$('#sharing-members').hidden=mode!=='shared';$('#sharing-count').textContent=`공유 허용 ${form.querySelectorAll('[name="sharedMember"]:checked').length}명`;};
  form.addEventListener('change',update);
  $('#sharing-search').addEventListener('input',event=>{const query=event.target.value.trim().toLocaleLowerCase();people.forEach(person=>person.hidden=!person.dataset.search.includes(query));});
  for(const [selector,checked] of [['#sharing-select',true],['#sharing-clear',false]])$(selector).addEventListener('click',()=>{people.filter(person=>!person.hidden).forEach(person=>person.querySelector('input').checked=checked);update();});
  form.addEventListener('submit',async event=>{
    event.preventDefault();if(state.schemaVersion<6)return formError(new Error('지정 공유를 사용하려면 최신 Code.gs를 적용하고 기존 배포를 새 버전으로 갱신해 주세요.'));
    const data=new FormData(form),payload={teacherVisibility:data.get('mode'),teacherSharedMemberIds:data.getAll('sharedMember')};
    if(await mutate('saveSharing',payload,{revision})){showAdmin('sharing');toast('교사 공개 설정을 저장했습니다.');}else revision=state?.revision??revision;
  });update();
}

function renderSettings(){
  const draft=copy(state.settings),revision=state.revision;
  $('#admin-panel').innerHTML=`<form id="settings-form"><div class="inline-fields"><label class="field">보드 이름<input id="setting-title" maxlength="60" required value="${h(draft.title)}"></label><label class="field" style="max-width:150px">학년도<input id="setting-year" type="number" min="2000" max="2200" required value="${draft.year}"></label></div><label class="checkbox-field"><input id="setting-accepting" type="checkbox" ${draft.accepting?'checked':''}>선생님 희망 입력 허용</label><p class="admin-explainer">체크를 해제하면 교사의 신규 입장·카드 이동·메모 수정을 마감합니다. 관리자는 계속 배치를 수정할 수 있습니다. 선생님이 있는 반·직급은 카드를 미배치로 옮긴 뒤 삭제하세요.</p><p class="admin-explainer">교사 보드의 공개 범위와 공유할 선생님은 <button type="button" class="text-button" id="open-sharing-settings">교사 공개 설정</button>에서 관리합니다.</p><div class="section-title"><h3>학년별 반 수</h3><button type="button" class="button" id="add-grade">학년 추가</button></div><p class="row-labels">학년명 / 반 수</p><div id="grade-rows"></div><div class="section-title"><h3>교무실 <span id="office-total"></span></h3><button type="button" class="button" id="add-office">교무실 추가</button></div><p class="form-help">교무실을 추가하고, 직급별 정원을 설정하세요. 정원의 합이 교무실 근무 인원입니다.</p><div id="office-rows"></div>${errorHtml()}<div class="dialog-actions"><button class="button primary">자리 구성 저장</button></div></form>`;
  $('#open-sharing-settings').addEventListener('click',()=>showAdmin('sharing'));
  function drawRows(){
    $('#grade-rows').innerHTML=draft.grades.map((g,i)=>`<div class="grade-row"><input aria-label="${i+1}번째 학년명" data-grade-name="${i}" value="${h(g.name)}" maxlength="20" required><input aria-label="${h(g.name)} 반 수" data-grade-count="${i}" type="number" min="1" max="30" value="${g.classes}" required><button type="button" class="icon-button" data-remove-grade="${i}" aria-label="${h(g.name)} 삭제">×</button></div>`).join('');
    $('#office-total').textContent=`${draft.offices.length}개`;
    $('#office-rows').innerHTML=draft.offices.map((o,i)=>`<div class="office-editor"><div class="office-title"><input aria-label="${i+1}번째 교무실명" data-office-name="${i}" value="${h(o.name)}" maxlength="30" required><button type="button" class="button" data-remove-office="${i}">교무실 삭제</button></div><p class="row-labels">직급명 / 정원 (명)</p>${o.roles.map((r,j)=>`<div class="role-row"><input aria-label="직급명" data-role-name="${i},${j}" value="${h(r.name)}" maxlength="30" required><input aria-label="${h(r.name)} 정원" data-role-count="${i},${j}" type="number" min="1" max="100" value="${r.capacity}" required><button type="button" class="icon-button" data-remove-role="${i},${j}" aria-label="${h(r.name)} 직급 삭제">×</button></div>`).join('')}<button type="button" class="text-button" data-add-role="${i}" style="margin-top:12px">직급 추가</button></div>`).join('');
  }
  function syncRows(){
    content.querySelectorAll('[data-grade-name]').forEach(el=>draft.grades[+el.dataset.gradeName].name=el.value);
    content.querySelectorAll('[data-grade-count]').forEach(el=>draft.grades[+el.dataset.gradeCount].classes=Number(el.value));
    content.querySelectorAll('[data-office-name]').forEach(el=>draft.offices[+el.dataset.officeName].name=el.value);
    content.querySelectorAll('[data-role-name],[data-role-count]').forEach(el=>{const key=el.dataset.roleName||el.dataset.roleCount,[i,j]=key.split(',').map(Number);if(el.dataset.roleName)draft.offices[i].roles[j].name=el.value;else draft.offices[i].roles[j].capacity=Number(el.value);});
  }
  drawRows();
  $('#settings-form').addEventListener('click',event=>{
    const button=event.target.closest('button[type="button"]');if(!button)return;syncRows();
    if(button.id==='add-grade'){if(draft.grades.length>=12)return toast('학년은 최대 12개입니다.',true);draft.grades.push({id:uid('g'),name:`${draft.grades.length+1}학년`,classes:3});}
    else if(button.id==='add-office'){if(draft.offices.length>=20)return toast('교무실은 최대 20개입니다.',true);draft.offices.push({id:uid('o'),name:'새 교무실',roles:[{id:uid('r'),name:'교과전담',capacity:1}]});}
    else if(button.dataset.removeGrade!==undefined)draft.grades.splice(+button.dataset.removeGrade,1);
    else if(button.dataset.removeOffice!==undefined)draft.offices.splice(+button.dataset.removeOffice,1);
    else if(button.dataset.addRole!==undefined){const office=draft.offices[+button.dataset.addRole];if(office.roles.length>=30)return toast('직급은 교무실당 최대 30개입니다.',true);office.roles.push({id:uid('r'),name:'새 직급',capacity:1});}
    else if(button.dataset.removeRole!==undefined){const [i,j]=button.dataset.removeRole.split(',').map(Number);if(draft.offices[i].roles.length===1)return toast('교무실에 직급이 하나 이상 있어야 합니다.',true);draft.offices[i].roles.splice(j,1);}
    drawRows();
  });
  $('#settings-form').addEventListener('submit',async event=>{event.preventDefault();syncRows();draft.title=$('#setting-title').value.trim();draft.year=Number($('#setting-year').value);draft.accepting=$('#setting-accepting').checked;if(state.schemaVersion<4)return formError(new Error('공개 범위 설정을 위해 새 Code.gs를 적용하고 기존 배포를 새 버전으로 갱신해 주세요.'));try{draft.grades=draft.grades.map(g=>resizeGrade(g,g.classes));if(draft.boardOrder)draft.boardOrder=boardOrder(draft);}catch(error){return formError(error);}if(await saveBoardSettings(draft,revision)){showAdmin('settings');toast('자리 구성을 저장했습니다.');}});
}
function renderSnapshots(){
  $('#admin-panel').innerHTML=`<h3>현재 배치 저장</h3><p class="form-help">현재 실제 배치를 이름 붙여 보관합니다. 최근 10개가 서버에 저장됩니다. 불러오면 시뮬레이션에서 먼저 검토할 수 있습니다.</p><form id="snapshot-form"><div class="save-snapshot-row"><input name="name" aria-label="배치안 이름" placeholder="예: 1차 협의 전 배치" maxlength="40" required><button class="button primary">현재 배치 저장</button></div>${errorHtml()}</form><h3>저장한 배치안</h3><div class="snapshot-list">${state.snapshots.length?state.snapshots.map(s=>`<div class="snapshot"><div><b>${h(s.name)}</b><p>${new Date(s.createdAt).toLocaleString('ko-KR')} · ${s.placements.length}명</p></div><button class="button" data-load-snapshot="${h(s.id)}">시뮬레이션으로 불러오기</button></div>`).join(''):'<p class="form-help">아직 저장한 배치안이 없습니다.</p>'}</div>`;
  $('#snapshot-form').addEventListener('submit',async event=>{event.preventDefault();if(await mutate('saveSnapshot',{name:new FormData(event.target).get('name')})){showAdmin('snapshots');toast('현재 배치를 저장했습니다.');}});
  content.querySelectorAll('[data-load-snapshot]').forEach(el=>el.addEventListener('click',()=>{
    const snapshot=state.snapshots.find(s=>s.id===el.dataset.loadSnapshot),draft=copy(state),valid=groups(state.settings).flatMap(g=>g.slots.map(s=>s.id));
    const invalid=snapshot.placements.some(p=>state.members.some(m=>m.id===p.id)&&!valid.includes(p.placement||''));
    if(invalid)return toast('현재 구성에서 삭제된 자리가 있는 배치안입니다. 자리 구성을 먼저 확인하세요.',true);
    let matched=0;
    draft.members.forEach(m=>{const saved=snapshot.placements.find(p=>p.id===m.id);if(saved){m.placement=saved.placement;matched++;}});
    dialog.close();startSimulation(draft);toast(`“${snapshot.name}”에서 ${matched}명의 위치를 불러왔습니다. 이후 추가된 회원은 현재 위치를 유지합니다.`);
  }));
}

$('#admin-button').addEventListener('click',()=>showAdmin());
$('#add-board-button').addEventListener('click',()=>showBoardEditor());
$('#account-button').addEventListener('click',showAccount);
$('#refresh-button').addEventListener('click',()=>refresh());
$('#board-layout').addEventListener('change',event=>changeViewSettings({layout:event.target.value}));
$('#font-smaller').addEventListener('click',()=>changeViewSettings({font:FONT_STEPS[Math.max(0,FONT_STEPS.indexOf(viewSettings.font)-1)]}));
$('#font-larger').addEventListener('click',()=>changeViewSettings({font:FONT_STEPS[Math.min(FONT_STEPS.length-1,FONT_STEPS.indexOf(viewSettings.font)+1)]}));
$('#board-focus-button').addEventListener('click',()=>changeViewSettings({focus:!viewSettings.focus}));
$('#export-board-button').addEventListener('click',showBoardExport);
$('#my-card-button').addEventListener('click',()=>{
  if(!auth||admin())return;
  filter='all';search='';$('#search').value='';document.querySelectorAll('[data-filter]').forEach(el=>el.classList.toggle('active',el.dataset.filter==='all'));render();
  requestAnimationFrame(()=>{const card=Array.from(document.querySelectorAll('[data-card-member]')).find(el=>el.dataset.cardMember===auth.session.memberId);if(card){card.scrollIntoView({block:'center',inline:'center',behavior:'smooth'});card.classList.add('located');setTimeout(()=>card.classList.remove('located'),2500);card.querySelector('.card-main')?.focus({preventScroll:true});}});
});
$('#reset-demo').addEventListener('click',()=>{openDialog('체험 보드 초기화','<p class="form-help">이 브라우저의 체험 회원과 배치안을 처음 상태로 되돌립니다.</p><div class="dialog-actions"><button id="cancel-reset" class="button">취소</button><button id="confirm-reset" class="button danger">체험 초기화</button></div>');$('#cancel-reset').addEventListener('click',closeDialog);$('#confirm-reset').addEventListener('click',resetDemo);});
$('#search').addEventListener('input',event=>{search=event.target.value.trim();render();});
document.querySelectorAll('[data-filter]').forEach(el=>el.addEventListener('click',()=>{filter=el.dataset.filter;document.querySelectorAll('[data-filter]').forEach(tab=>tab.classList.toggle('active',tab===el));render();}));
setInterval(()=>{if(auth&&!busy&&!dialog.open&&!simulation&&!boardDrag&&!document.hidden)refresh(true);},30000);
window.addEventListener('beforeunload',event=>{if(simulation&&simulationChanges(simulation.original,simulation.draft).length){event.preventDefault();event.returnValue='';}});

async function init(){
  if(isDemo&&!auth){try{saveAuth(await request('login',{role:'admin',password:'demo-admin-2027'}));}catch(error){toast(error.message,true);}}
  render();if(auth)await refresh(true);
}
init();
