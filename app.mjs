import {createBoardZoom} from './board-zoom.mjs';
import {LiveCadence} from './live-cadence.mjs';
import {createBoardUpdates} from './board-updates.mjs';
import {normalizeSchoolCode,newSchoolCode,teacherLink,hangulToQwerty} from './school-links.mjs';
import {qrSvg,qrPng} from './qr.mjs';
import {createScreenFit} from './screen-fit.mjs';
import {createDragScroll} from './drag-scroll.mjs';
import {CARD_COLORS,cardValues,cardEditPayload,inlineCardHtml} from './inline-card.mjs';
import {AdminDraft} from './admin-draft.mjs';
import {AdminDropAutosave} from './admin-drop-autosave.mjs';
import {createAdminBoardRenderer} from './admin-board-render.mjs';
import {createAdminWheel} from './admin-wheel.mjs';
import {createTouchCardDrag} from './touch-card-drag.mjs';
import {createRoleDrag} from './role-drag.mjs';
import {roleMoveContext} from './role-move.mjs';
import {createTeacherTransport as createBackgroundTransport} from './teacher-transport.mjs';
import {sharingFormHtml} from './sharing-ui.mjs';
import {createAdminServerTestPanel} from './admin-server-test.mjs';
import {convertGradesToPools,gradePoolPair,hasGradePools} from './grade-pools.mjs';
import {planDuplicateCleanup} from './admin-dedupe.mjs';
import {gradePoolKind} from './core.mjs';
import {copy,escapeHtml as h,groups,slotLabel,metrics,simulationChanges,csvCell,settingsWithGroup,membersInRemovedSlots,classSlots,resizeGrade,settingsWithSlot,reorderBoard,boardOrder,inputLockStatus,isInputOpen,formatDeadline,toDatetimeLocalValue,fromDatetimeLocalValue} from './core.mjs';
import {request as apiRequest,isDemo,resetDemo} from './api.mjs';
import {rosterTemplate,readXlsx,XLSX_MIME} from './xlsx.mjs';
import {validateRoster} from './roster.mjs';
import {reportModel,reportHtml,reportSvg,reportXlsx,downloadBlob,pngBlob,printReport} from './board-export.mjs';
import {normalizeViewSettings,FONT_STEPS} from './view-settings.mjs';
import {entryIdentity,rememberEntry,normalizeTeacherName,browserIdentityKey} from './teacher-entry.mjs';

const $=selector=>document.querySelector(selector);
const request=createBackgroundTransport({apiUrl:isDemo?'':window.APP_CONFIG.apiUrl,fallback:apiRequest});
const boardRenderer=createAdminBoardRenderer($('#board'));
const sessionKey=`jarimoeum-admin-session-v2-${isDemo?'demo':'live'}`;
let auth=null,state=null,adminDraft=null,busy=false,filter='all',search='',toastTimer;
let boardDrag=null,inlineEditor=null;
let adminPollTimer=0,adminDeadlineTimer=0,adminPollRunning=false,adminIncoming=null,cardDragging=false,adminLiveMessage='',adminCheckedAt=0,adminDropSave=null;const adminCadence=new LiveCadence();
const screenFit=createScreenFit($('#board'),$('#board-viewport'),$('#screen-fit-status')),dragScroll=createDragScroll($('#board'));
const boardZoom=createBoardZoom($('#board'),$('#board-viewport'),{schedule:screenFit.schedule,storageKey:'jarimoeum-zoom-admin'});
createAdminWheel($('#board-viewport'));
const adminTouchDrag=createTouchCardDrag($('#board'),$('#board-viewport'),{
  cardSelector:'[data-card-member]',scrollPage:true,canDrag:()=>!!adminDraft&&admin()&&!busy,
  canStart:(card,event)=>!card.classList.contains('is-editing')&&!event.target.closest('input,textarea,select,summary,button:not(.card-main),.teacher-card-actions'),
  onStart:()=>{cardDragging=true;adminDropSave?.pause();},
  onDrop:(placement,card)=>{cardDragging=false;moveMember(card.dataset.cardMember,placement).catch(error=>toast(error.message,true));},
  onFinish:()=>{cardDragging=false;adminDropSave?.resume();scheduleAdminPoll(200);}
});
createRoleDrag($('#board'),$('#board-viewport'),{
  getState:()=>state,canDrag:()=>!!adminDraft&&admin()&&!busy&&!inlineEditor&&!cardDragging&&(!boardDrag||boardDrag.kind==='role')&&!adminDropSave?.pending&&!adminDropSave?.running,
  onStart:()=>{boardDrag={kind:'role'};adminDropSave?.pause();dragScroll.start();},
  onFinish:()=>{boardDrag=null;dragScroll.stop();adminDropSave?.resume();scheduleAdminPoll(200);},
  onMove:moveRoleDraft,onError:error=>toast(error.message,true)
});
let viewSettings=normalizeViewSettings(),viewKey=null,appliedView='',searchTimer=0,composingSearch=false;
let currentTeacherIdentity=null;
const entryStorageKey=`jarimoeum-entry-v1-${isDemo?'demo':'live'}`,browserKeyName=`jarimoeum-browser-v1-${isDemo?'demo':'live'}`;
const entryStorage={getItem:key=>{try{return localStorage.getItem(key);}catch(_){return null;}},setItem:(key,value)=>{try{localStorage.setItem(key,value);}catch(_){}}};
const boardUpdates=createBoardUpdates({storage:entryStorage,onChange:hint=>{if(adminDraft&&hint.schoolId===(auth?.session.schoolId||'')&&hint.revision>adminDraft.latest.revision){adminCadence.activity();scheduleAdminPoll(200);}}});
const BOARD_MIME='application/x-jarimoeum-board';
const dialog=$('#dialog'),content=$('#dialog-content');
const serverTestPanel=createAdminServerTestPanel({request,isDemo,getContext:()=>admin()&&state?{schoolId:auth.session.schoolId||'',token:auth.token,schemaVersion:state.schemaVersion,saving:busy||refreshing||!!adminDropSave?.pending||!!adminDropSave?.running}:null,onFinished:()=>scheduleAdminPoll(200)});
try{auth=JSON.parse(sessionStorage.getItem(sessionKey));if(auth?.session?.role!=='admin')auth=null;}catch(_){}
const admin=()=>auth?.session.role==='admin';
const visible=()=>state;
const canMove=m=>!!m&&!!auth&&(admin()||m.id===auth.session.memberId&&isInputOpen(state?.settings))&&!busy;
const uid=prefix=>prefix+'_'+crypto.randomUUID();
const dropRetryable=error=>!error?.code||['NETWORK','BUSY','RATE_LIMIT','SERVER'].includes(error.code);

function toast(message,error=false){if(!error&&adminDraft?.dirty&&!busy&&/저장|추가|삭제|수정|등록/.test(message))message='[미반영] '+message;clearTimeout(toastTimer);const el=$('#toast');el.textContent=message;el.hidden=false;el.classList.toggle('error',error);toastTimer=setTimeout(()=>{el.hidden=true;},6500);}
function openDialog(title,html,{wide=false,kicker='자리모음'}={}){
  closeCardContextMenu();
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
function saveAuth(result,{keepDraft=false}={}){auth={token:result.token,session:result.session};sessionStorage.setItem(sessionKey,JSON.stringify(auth));if(!keepDraft||!adminDraft)adminDraft=new AdminDraft(result.state,(action,payload)=>request(action,{...payload,token:auth.token}));if(keepDraft){adminDraft.base.school=result.state.school;adminDraft.state.school=result.state.school;adminDraft.latest.school=result.state.school;}state=adminDraft.state;if(adminDropSave?.model!==adminDraft)installDropAutosave();adminIncoming=null;adminLiveMessage='자동 갱신 대기';adminCadence.activity();scheduleAdminPoll(500);}
function clearAuth(){adminDropSave?.dispose();adminDropSave=null;clearTimeout(adminPollTimer);clearTimeout(adminDeadlineTimer);adminDeadlineTimer=0;adminIncoming=null;adminLiveMessage='';auth=null;state=null;adminDraft=null;inlineEditor=null;currentTeacherIdentity=null;sessionStorage.removeItem(sessionKey);}
function supportsNameEntry(){return isDemo||state?.schemaVersion>=3;}
function requireNameEntry(){if(supportsNameEntry())return true;openDialog('이름 입장 기능 업데이트 필요','<p class="form-help">새 Code.gs를 Apps Script에 적용하고 기존 배포를 새 버전으로 갱신해 주세요. 갱신 후에는 교사가 이름만 입력하면 자동 등록·입장할 수 있습니다.</p><button class="button primary full" id="close-name-update">확인</button>');$('#close-name-update').addEventListener('click',closeDialog);return false;}

let refreshing=false;
function installDropAutosave(){
  adminDropSave?.dispose();const model=adminDraft;let saver;
  saver=new AdminDropAutosave(model,{
    settle:async()=>{while(!saver.disposed&&(cardDragging||boardDrag||inlineEditor||dialog.open))await new Promise(resolve=>setTimeout(resolve,40));},
    onState:()=>{if(adminDraft!==model)return;state=model.state;adminLiveMessage='이동 자동 저장 완료';render();},
    onSaved:()=>{if(adminDraft===model){boardUpdates.publish(model.latest);adminCadence.activity();}},
    onStatus:()=>{if(adminDraft===model)updateDropStatus();}
  });adminDropSave=saver;
}
function updateDropStatus(){
  const saver=adminDropSave,model=adminDraft;if(!saver||!model||!state)return;const working=!!saver.running;
  $('#apply-simulation').disabled=busy||working||!(model.dirty||inlineDirty());$('#undo-simulation').disabled=busy||working||!(model.history.length||inlineDirty());$('#reset-simulation').disabled=busy||working||!(model.dirty||inlineDirty());
  $('#review-drop-conflict').hidden=saver.error?.code!=='CONFLICT';
  const message=saver.error?(saver.timer?'서버 대기 · 자동 재시도 예정 · 계속 이동해도 최종 위치를 보관합니다':'이동 저장 확인 필요 · '+saver.error.message):saver.paused?'드래그 중 · 놓으면 이동 저장을 재개합니다':working||saver.pending?'이동을 백그라운드에서 저장 중 · 계속 드래그할 수 있습니다':'';
  if(message)$('#sync-label').textContent=message;
  $('#quick-status').textContent=`${state.members.length}명 · ${message||((model.dirty||inlineDirty())?'나머지 미반영 변경은 상단 반영으로 저장':'이동 자동 저장 · 최신 자료 자동 갱신')}`;$('#quick-status').dataset.status=saver.error?'error':saver.pending||model.dirty||inlineDirty()?'pending':'saved';
}
function scheduleAdminPoll(delay=adminCadence.delay()){
  clearTimeout(adminPollTimer);if(!auth||!adminDraft)return;
  delay=Math.max(delay,adminCadence.minimumWait());
  adminPollTimer=setTimeout(async()=>{await pollAdmin();scheduleAdminPoll();},delay);adminPollTimer?.unref?.();
}
function receiveAdminIncoming(){
  if(!adminIncoming||busy||refreshing||adminDropSave?.pending||adminDropSave?.running||boardDrag||cardDragging||inlineEditor||dialog.open)return false;
  if(adminIncoming.revision<=adminDraft.latest.revision){adminIncoming=null;return false;}
  if(!adminDraft.receive(adminIncoming)){adminLiveMessage='새 자료 대기 · 미반영 변경을 반영하거나 취소해 주세요';return false;}
  state=adminDraft.state;adminIncoming=null;adminLiveMessage=adminDraft.remoteConflicts?'자동 갱신 · 같은 항목의 변경 충돌은 반영 시 확인합니다':'자동 갱신 중';render();return true;
}
async function pollAdmin(){
  if(!auth||!adminDraft||serverTestPanel.running||adminPollRunning||adminDropSave?.pending||adminDropSave?.running||busy||refreshing||document.visibilityState==='hidden'||globalThis.navigator?.onLine===false)return;
  receiveAdminIncoming();const model=adminDraft,token=auth.token,known=adminIncoming||model.latest,started=Date.now();adminPollRunning=true;
  try{
    const result=await request('getState',{token,compact:true,knownRevision:known.revision,knownViewRevision:known.viewRevision||0});
    if(auth?.token!==token||adminDraft!==model)return;
    adminCheckedAt=Date.now();
    adminCadence.record({changed:!result.unchanged,latency:Date.now()-started,pollAfterMs:result.pollAfterMs});
    if(!result.unchanged&&result.revision>model.latest.revision){adminIncoming=result;adminLiveMessage='새 자료 수신 · 현재 조작이 끝나면 표시합니다';receiveAdminIncoming();}
    if(!adminIncoming)adminLiveMessage=model.remoteConflicts?'자동 갱신 · 같은 항목의 변경 충돌은 반영 시 확인합니다':'자동 갱신 중';
    if(!busy)$('#sync-label').textContent=adminLiveMessage+' · '+new Date().toLocaleTimeString('ko-KR',{hour:'2-digit',minute:'2-digit',second:'2-digit'});
  }catch(error){if(adminDraft===model){adminCadence.record({failed:true});adminLiveMessage=error.code==='UNAUTHORIZED'?'자동 조회 중단 · 관리자 재입장이 필요합니다':'자동 조회 재시도 중';if(!busy)$('#sync-label').textContent=adminLiveMessage;}}
  finally{adminPollRunning=false;}
}
function discardWorkspace(action){
  if(!adminDraft?.dirty&&!inlineDirty())return action();
  openDialog('미반영 변경 확인','<p class="form-help">이 화면의 미반영 변경을 버리고 진행할까요?</p><div class="dialog-actions"><button class="button" id="keep-workspace">계속 편집</button><button class="button" id="discard-workspace">변경 버리고 진행</button></div>');
  $('#keep-workspace').onclick=closeDialog;$('#discard-workspace').onclick=()=>{dialog.close();action();};
}
async function refresh(quiet=false,discard=false){
  if(!auth||busy||refreshing||boardDrag)return;
  if(adminDropSave?.pending||adminDropSave?.running){if(adminDropSave.error&&!dropRetryable(adminDropSave.error)&&!adminDropSave.running){if(!discard)return discardWorkspace(()=>refresh(quiet,true));adminDropSave.clear();}else try{await adminDropSave.drain();}catch(error){toast(error.message,true);return;}}
  if((adminDraft?.dirty||inlineDirty())&&!discard)return discardWorkspace(()=>refresh(quiet,true));
  refreshing=true;busy=true;render();setBusy(true);const token=auth.token;
  try{const result=await request('getState',{token,fresh:true});if(auth?.token!==token)return;inlineEditor=null;adminDraft=new AdminDraft(result,(action,payload)=>request(action,{...payload,token:auth.token}));state=adminDraft.state;installDropAutosave();if(!quiet)toast('최신 서버 자료를 불러왔습니다.');}
  catch(error){formError(error);toast(error.message,true);}
  finally{busy=false;refreshing=false;setBusy(false);render();scheduleAdminPoll(500);}
}
async function mutate(action,payload,options={}){
  if(busy||refreshing||!adminDraft)return false;
  try{if(!commitInline())return false;adminDraft.stage(action,payload);state=adminDraft.state;render();return true;}
  catch(error){formError(error);toast(error.message,true);return false;}
}
function setBusy(value){document.querySelectorAll('button,input,textarea,select').forEach(el=>{if(value){el.dataset.wasDisabled=el.disabled?'1':'0';el.disabled=true;}else if(el.dataset.wasDisabled!==undefined){el.disabled=el.dataset.wasDisabled==='1';delete el.dataset.wasDisabled;}});$('#sync-label').textContent=value?'저장하고 있어요…':'저장 완료';}

function applyViewSettings(){
  const key=`jarimoeum-view-v1-${isDemo?'demo':'live'}-${auth?(admin()?'admin-'+(auth.session.schoolId||'legacy'):auth.session.memberId):'guest'}`;
  if(key!==viewKey){viewKey=key;try{viewSettings=normalizeViewSettings(JSON.parse(localStorage.getItem(key))||{});}catch(_){viewSettings=normalizeViewSettings();}}
  const signature=JSON.stringify([key,!!state,viewSettings]);if(signature===appliedView)return;appliedView=signature;
  document.documentElement.style.setProperty('--font-scale',viewSettings.font/100);
  $('#board').dataset.layout=state?viewSettings.layout:'fit';screenFit.schedule();$('#board-layout').value=viewSettings.layout;
  $('#font-size-label').textContent=`${viewSettings.font}%`;$('#font-smaller').disabled=viewSettings.font===FONT_STEPS[0];$('#font-larger').disabled=viewSettings.font===FONT_STEPS.at(-1);
  document.body.classList.toggle('board-focused',viewSettings.focus);
  $('#board-focus-button').textContent=viewSettings.focus?'기본 화면으로':'보드 크게 보기';$('#board-focus-button').setAttribute('aria-pressed',String(viewSettings.focus));
  $('#view-toolbar').hidden=!state;$('#my-card-button').hidden=!state||admin()||!auth;
}
function changeViewSettings(patch){if(patch.layout==='screen')boardZoom.set(1);viewSettings=normalizeViewSettings({...viewSettings,...patch});try{localStorage.setItem(viewKey,JSON.stringify(viewSettings));}catch(_){}applyViewSettings();}

function render(){
  if(adminDraft)state=adminDraft.state;
  document.body.classList.toggle('board-ready',!!state);
  $('#quick-status').textContent=state?`${state.members.length}명 · ${busy?'서버와 통신 중…':adminDraft?.dirty||inlineDirty()?'미반영 변경 있음 · 상단 반영을 눌러 저장':'관리자 임시 편집'}`:'';$('#quick-status').dataset.status=adminDraft?.dirty||inlineDirty()?'pending':'saved';
  $('#board-reference').hidden=!state||!admin()||!state.settings.referenceNotes;$('#board-reference-text').textContent=state&&admin()?state.settings.referenceNotes||'':'';
  const noticeText=state&&admin()?String(state.settings.notice||'').trim():'';
  $('#admin-notice-banner').hidden=!noticeText;$('#admin-notice-text').textContent=noticeText;
  applyViewSettings();
  $('#demo-banner').hidden=!isDemo;$('#mode-label').textContent=auth?(state?.school?state.school.name+' · 관리자':'관리자 모드'):'학교 관리자 입장';
  $('#account-button').textContent=auth?(admin()?'관리자':state?.members.find(m=>m.id===auth.session.memberId)?.name||'내 계정'):'로그인';
  $('#invite-teachers-button').hidden=!admin()||!state;$('#invite-teachers-button').disabled=busy;$('#invite-teachers-button').textContent=state?.school?'교사 링크·QR':'학교 코드 연결';$('#admin-button').hidden=!admin()||!state;$('#edit-members-button').hidden=!admin()||!state;$('#edit-members-button').disabled=busy;$('#simulate-button').hidden=true;
  $('#lock-schedule-button').hidden=!admin()||!state;$('#lock-schedule-button').disabled=busy;
  $('#notice-button').hidden=!admin()||!state;$('#notice-button').disabled=busy;
  $('#notice-button').textContent=noticeText?'공지사항 · 게시 중':'공지사항';
  $('#add-board-button').hidden=!admin()||!state;$('#add-board-button').disabled=busy;
  $('#admin-button').disabled=busy;$('#simulation-bar').hidden=!admin()||!state;
  if(adminDraft){const changes=adminDraft.summary;$('#simulation-description').textContent=`추가 ${changes.created} · 수정 ${changes.updated} · 삭제 ${changes.removed}${changes.settings?' · 설정 변경':''}${changes.snapshots?' · 배치안 변경':''} — 드롭 이동은 자동 저장 · 나머지는 반영으로 저장`;$('#undo-simulation').disabled=busy||!!adminDropSave?.running||!(adminDraft.history.length||inlineDirty());$('#reset-simulation').disabled=busy||!!adminDropSave?.running||!(adminDraft.dirty||inlineDirty());$('#apply-simulation').disabled=busy||!!adminDropSave?.running||!(adminDraft.dirty||inlineDirty());}
  if(!state){
    clearTimeout(adminDeadlineTimer);adminDeadlineTimer=0;
    ['total','placed','waiting','conflict'].forEach(key=>{$(`#${key}-count`).innerHTML='—<small>'+ (key==='conflict'?'곳':'명')+'</small>';});
    $('#board-title').textContent='교사 희망 배치 보드';$('#accepting-label').textContent='입장 후 확인';$('#sync-label').textContent='관리자로 로그인해 주세요';
    $('#board').innerHTML='<div class="welcome-panel"><h2>관리자 전용 보드</h2><p>전체 카드와 보드 설정을 관리합니다.</p><button class="button primary" data-admin-login>학교 코드로 입장</button><p><a href="./">선생님 페이지로 이동</a></p></div>';

    $('#interaction-help').textContent='로그인하면 희망 위치를 입력할 수 있습니다.';return;
  }
  const data=visible(),counts=metrics(data),baseMembers=new Map(adminDraft.base.members.map(member=>[member.id,member])),membersBySlot=new Map();
  for(const member of data.members){const key=member.placement||'';if(!membersBySlot.has(key))membersBySlot.set(key,[]);membersBySlot.get(key).push(member);}
  document.title=`${state.settings.title} · 자리모음`;
  $('#board-title').textContent=`${state.settings.year} ${state.settings.title}`;
  Object.entries(counts).forEach(([key,n])=>{$(`#${key==='total'?'total':key==='conflicts'?'conflict':key==='placed'?'placed':'waiting'}-count`).innerHTML=`${n}<small>${key==='conflicts'?'곳':'명'}</small>`;});
  const lock=inputLockStatus(state.settings);
  clearTimeout(adminDeadlineTimer);adminDeadlineTimer=0;
  if(lock.open&&lock.until){const remain=Date.parse(lock.until)-Date.now();if(remain>0){adminDeadlineTimer=setTimeout(()=>render(),Math.min(remain,2147483000));adminDeadlineTimer?.unref?.();}}
  $('#accepting-label').textContent=lock.reason==='manual'?'입력 잠금':lock.reason==='expired'?'기한 마감 (잠금)':lock.reason==='scheduled'?`입력 중 · ~${formatDeadline(lock.until)}`:'희망 입력 중';
  $('#accepting-label').classList.toggle('closed',!lock.open);
  $('#lock-schedule-button').textContent=lock.open?(lock.until?'잠금·기한 설정됨':'잠금·기한'):'잠금 해제·기한';
  $('#lock-schedule-button').classList.toggle('is-locked',!lock.open);
  $('#sync-label').textContent=`${adminLiveMessage||'자동 갱신 대기'} · ${new Date(adminCheckedAt||state.updatedAt).toLocaleTimeString('ko-KR',{hour:'2-digit',minute:'2-digit',second:'2-digit'})}`;
  $('#interaction-help').textContent='카드·보드 드래그 이동은 즉시 자동 저장합니다. 나머지 편집은 상단 반영 버튼으로 저장하세요.';
  const allGroups=groups(data.settings).filter(g=>g.type==='waiting'||filter==='all'||g.type===filter);
  const boardHTML=allGroups.map(group=>{
    const groupCount=group.slots.reduce((count,slot)=>count+(membersBySlot.get(slot.id)?.length||0),0);
    const editable=admin()&&group.type!=='waiting';
    const controls=editable?`<div class="column-actions" aria-label="${h(group.name)} 관리"><button class="board-icon" data-add-teacher-board="${h(group.id)}" title="선생님 카드 추가" aria-label="${h(group.name)} 선생님 카드 추가">👤+</button>${group.poolKind==='head'?'':`<button class="board-icon" data-add-slot="${h(group.id)}" title="${group.type==='grade'&&!group.poolKind?'반 추가':'직급 추가'}" aria-label="${h(group.name)} ${group.type==='grade'&&!group.poolKind?'반 추가':'직급 추가'}">+</button>`}<button class="board-icon" data-edit-board="${h(group.id)}" title="보드 수정" aria-label="${h(group.name)} 보드 수정">설정</button><button class="board-icon remove-board" data-delete-board="${h(group.id)}" title="보드 삭제" aria-label="${h(group.name)} 보드 삭제">×</button></div>`:admin()?`<div class="column-actions"><button class="board-icon" data-add-teacher-board="${h(group.id)}" title="선생님 카드 추가" aria-label="고민 중 보드에 선생님 카드 추가">👤+</button></div>`:'';
    const grip=editable?`<button class="board-grip" data-order-board="${h(group.id)}" aria-label="${h(group.name)} 보드 순서 변경" title="끌어서 보드 순서 변경 · 클릭하여 위치 선택">⠿</button>`:'';
    return `<article class="column ${group.type}" data-group="${h(group.id)}" aria-label="${h(group.name)}"><header class="column-head" ${editable?`data-board-drag="${h(group.id)}" draggable="true"`:''}><div class="column-heading-row"><div class="column-heading">${grip}<h2 title="${h(group.name)}">${h(group.name)}</h2><span class="column-count">${groupCount}</span></div>${controls}</div><p>${h(group.subtitle)}</p></header>${group.slots.map(slot=>{
      const allMembers=membersBySlot.get(slot.id)||[],members=allMembers.filter(m=>m.name.toLocaleLowerCase().includes(search.toLocaleLowerCase()));
      const over=slot.capacity!==null&&allMembers.length>slot.capacity;
      const roleGrip=editable&&(group.type==='office'||group.poolKind==='general')?`<button class="board-icon role-grip" data-role-drag="${h(slot.id)}" draggable="true" title="직책 끌어 이동 · 눌러 위치 선택" aria-label="${h(group.name+' '+slot.name)} 직책 이동">⠿</button>`:'';
      const slotActions=editable?`<span class="slot-actions"><button class="board-icon" data-add-teacher="${h(slot.id)}" title="이 자리에 선생님 추가" aria-label="${h(slot.name)} 선생님 카드 추가">+</button><button class="board-icon" data-edit-slot="${h(slot.id)}" data-parent-board="${h(group.id)}" aria-label="${h(group.name+' '+slot.name)} 수정" title="반·직급 설정">설정</button><button class="board-icon remove-board" data-delete-slot="${h(slot.id)}" data-parent-board="${h(group.id)}" aria-label="${h(group.name+' '+slot.name)} 삭제" title="카드 삭제">×</button></span>`:admin()?`<span class="slot-actions"><button class="board-icon" data-add-teacher="" aria-label="고민 중에 선생님 카드 추가" title="선생님 카드 추가">+</button></span>`:'';
      return `<section class="slot ${over?'over':''}" data-slot="${h(slot.id)}" data-slot-color="${h(slot.color||'')}" aria-label="${h(group.name+' '+slot.name)}"><div class="slot-header">${roleGrip}${slotNameHtml(group,slot,editable)}<span class="slot-header-right"><span class="slot-count">${slot.capacity===null?`${allMembers.length}명`:`${allMembers.length} / ${slot.capacity}명${over?' · 초과':''}`}</span>${slotActions}</span></div>${members.length?members.map(m=>cardHtml(m,baseMembers)).join(''):`<div class="empty-slot">${search?'검색 결과 없음':group.type==='waiting'?'모두 희망을 입력했어요':'여기에 카드를 놓아주세요'}</div>`}</section>`;
    }).join('')}</article>`;
  }).join('');if(boardRenderer.render(boardHTML))screenFit.schedule();updateDropStatus();
}
function slotNameHtml(group,slot,editable){
  if(!editable)return `<b>${h(slot.name)}</b>`;
  if(inlineEditor?.kind==='slot'&&inlineEditor.id===slot.id)return `<input class="card-name-input slot-name-input" data-inline-name="${h(slot.id)}" data-editing-slot="${h(slot.id)}" name="name" maxlength="30" required aria-label="${h(group.name+' '+(group.type==='grade'?'반':'직급')+' 이름 수정')}" value="${h(inlineEditor.values.name)}" ${inlineEditor.error?'aria-invalid="true"':''}>`;
  return `<button type="button" class="slot-name-button" title="${h(slot.name)}" data-edit-slot-name="${h(slot.id)}" data-parent-board="${h(group.id)}" aria-label="${h(group.name+' '+slot.name+' 이름 수정')}">${h(slot.name)}</button>`;
}
const MEMO_ICON_SVG='<svg viewBox="0 0 20 20" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="2.2" y="4.2" width="15.6" height="11.6" rx="2"/><path d="M3 5.4 10 10.8 17 5.4"/></svg>';
function hasMemberMemo(member){return !!(String(member?.note||'').trim()||String(member?.privateNote||'').trim()||String(member?.identityNote||'').trim());}
function isHomonymName(name){
  const key=normalizeTeacherName(name);
  return !!key&&Array.isArray(state?.settings?.homonymNames)&&state.settings.homonymNames.some(item=>normalizeTeacherName(item)===key);
}
function closeCardContextMenu(){
  const menu=$('#card-context-menu');
  if(!menu)return;
  menu.hidden=true;menu.innerHTML='';menu.dataset.memberId='';
}
async function ensureServerVersion(minVersion){
  if(isDemo||(Number(state?.schemaVersion)||0)>=minVersion)return true;
  const token=auth?.token,model=adminDraft;if(!token||!model)return false;
  const latest=await request('getState',{token,fresh:true});
  if(auth?.token!==token||adminDraft!==model)return false;
  const version=Number(latest?.schemaVersion)||0;
  if(version>0){
    for(const target of [model.base,model.state,model.latest]){if(target)target.schemaVersion=Math.max(Number(target.schemaVersion)||0,version);}
    if(state)state.schemaVersion=Math.max(Number(state.schemaVersion)||0,version);
  }
  if(!model.dirty&&latest?.revision>model.latest.revision&&model.receive(latest))state=model.state;
  return version>=minVersion;
}
async function toggleHomonymName(name){
  if(!admin()||busy||!state)return false;
  const key=normalizeTeacherName(name);if(!key)return false;
  const token=auth.token,model=adminDraft;busy=true;setBusy(true);
  try{
    if(!(await ensureServerVersion(20))){toast('동명이인 표시 설정을 사용하려면 최신 Code.gs(API 20)로 서버를 갱신해 주세요.',true);return false;}
    if(auth?.token!==token||adminDraft!==model)return false;
    const current=Array.isArray(state.settings.homonymNames)?state.settings.homonymNames:[];
    const exists=current.some(item=>normalizeTeacherName(item)===key);
    const nextNames=exists?current.filter(item=>normalizeTeacherName(item)!==key):[...current,key];
    const updated=await request('saveBoardControls',{token,homonymNames:nextNames});
    if(auth?.token!==token||adminDraft!==model)return false;
    model.applyBoardControls(updated);state=model.state;boardUpdates.publish(updated);adminCadence.activity();
    render();
    toast(!exists?`‘${key}’ 동명이인 표시를 켰습니다. 이제 다른 기기 입장 시 식별 메모를 요청합니다.`:`‘${key}’ 동명이인 표시를 껐습니다. 같은 이름은 같은 계정으로 연결됩니다.`);
    return true;
  }catch(error){toast(error.message,true);return false;}
  finally{busy=false;setBusy(false);render();}
}
function anomalyKind(member){
  if(!member?.anomaly)return '';
  return String(member.anomalySummary||'').includes('동일 기기')?'cross':'multi';
}
async function acknowledgeAnomaly(memberId){
  if(!admin()||busy||!state)return false;
  const member=state.members.find(m=>m.id===memberId);if(!member)return false;
  const token=auth.token,model=adminDraft;busy=true;setBusy(true);
  try{
    if(!(await ensureServerVersion(22))){toast('이상 표시 해제를 사용하려면 최신 Code.gs(API 22)로 서버를 갱신해 주세요.',true);return false;}
    if(auth?.token!==token||adminDraft!==model)return false;
    const updated=await request('acknowledgeAnomaly',{token,memberId});
    if(auth?.token!==token||adminDraft!==model)return false;
    model.applyMemberAnomaly(memberId,updated);state=model.state;boardUpdates.publish(updated);adminCadence.activity();
    render();
    toast(`‘${member.name}’ 선생님의 이상 표시를 확인 완료 처리했습니다.`);
    return true;
  }catch(error){toast(error.message,true);return false;}
  finally{busy=false;setBusy(false);render();}
}
function openCardContextMenu(memberId,clientX=0,clientY=0){
  if(!admin()||busy||!state)return;
  const member=state.members.find(m=>m.id===memberId);if(!member)return;
  const menu=$('#card-context-menu');if(!menu)return;
  const homonym=isHomonymName(member.name),anomKind=anomalyKind(member);
  const colors=CARD_COLORS.map(c=>`<button type="button" class="ctx-color-dot ${(member.adminColor||'')===c.value?'selected':''}" data-ctx-color="${h(c.value)}" data-swatch="${h(c.value)}" title="${h(c.label)}" aria-label="카드 색상 ${h(c.label)}"></button>`).join('');
  menu.dataset.memberId=member.id;
  menu.innerHTML=`<div class="ctx-head"><b>${h(member.displayName||member.name)}</b><span>${h(slotLabel(state.settings,member.placement))}</span></div>`
    +(anomKind?`<div class="ctx-anomaly-note is-${anomKind}">이상 감지 · ${h(member.anomalySummary||'접속 확인 필요')}</div><button type="button" role="menuitem" class="ctx-item ctx-anomaly-ack is-${anomKind}" data-ctx-action="ack-anomaly">이상 확인 완료 (${anomKind==='cross'?'빨간':'분홍'} 표시 해제)</button><div class="ctx-divider"></div>`:'')
    +`<button type="button" role="menuitem" class="ctx-item" data-ctx-action="edit-detail">회원정보 수정</button>`
    +`<button type="button" role="menuitem" class="ctx-item" data-ctx-action="edit-name">이름 바로 수정</button>`
    +`<button type="button" role="menuitem" class="ctx-item" data-ctx-action="view-memo">메모 보기</button>`
    +`<button type="button" role="menuitem" class="ctx-item" data-ctx-action="view-activity">이동 이력 보기</button>`
    +`<div class="ctx-divider"></div>`
    +`<button type="button" role="menuitemcheckbox" aria-checked="${homonym}" class="ctx-item" data-ctx-action="toggle-homonym"><span>동명이인 표시 설정</span><em class="ctx-toggle-pill ${homonym?'on':''}">${homonym?'ON':'OFF'}</em></button>`
    +`<div class="ctx-divider"></div>`
    +`<div class="ctx-colors" role="group" aria-label="카드 색상">${colors}</div>`
    +`<div class="ctx-divider"></div>`
    +`<button type="button" role="menuitem" class="ctx-item danger" data-ctx-action="delete">카드 삭제</button>`;
  menu.hidden=false;
  const rect=menu.getBoundingClientRect?.()||{width:220,height:260};
  const width=rect.width||220,height=rect.height||260;
  const maxX=Math.max(8,(globalThis.innerWidth||1200)-width-8);
  const maxY=Math.max(8,(globalThis.innerHeight||800)-height-8);
  const left=Math.max(8,Math.min(Number(clientX)||0,maxX));
  const top=Math.max(8,Math.min(Number(clientY)||0,maxY));
  menu.style.left=`${Math.round(left)}px`;
  menu.style.top=`${Math.round(top)}px`;
}
function cardHtml(member,baseMembers){
  const editing=inlineEditor?.kind!=='slot'&&inlineEditor?.id===member.id,mine=member.id===auth.session.memberId,changed=adminDraft&&baseMembers.get(member.id)?.placement!==member.placement;
  const hasMemo=admin()&&!editing&&hasMemberMemo(member),homonym=admin()&&!editing&&isHomonymName(member.name),anomKind=admin()&&!editing?anomalyKind(member):'';
  const memoButton=hasMemo?`<button type="button" class="card-memo-badge" data-view-memo="${h(member.id)}" aria-label="${h(member.displayName||member.name)} 메모 보기" title="메모 보기">${MEMO_ICON_SVG}</button>`:'';
  const homonymBadge=homonym?`<span class="card-homonym-tag" title="동명이인 표시 설정 ON · 우클릭으로 해제">동명이인</span>`:'';
  const actions=admin()?`<div class="teacher-card-actions"><button class="board-icon remove-board" data-delete-teacher="${h(member.id)}" aria-label="${h(member.name)} 선생님 카드 삭제" title="선생님 카드 삭제">×</button></div>`:'';
  const nameTitle=anomKind&&member.anomalySummary?`${member.displayName||member.name} · 이상 감지: ${member.anomalySummary}`:(member.displayName||member.name);
  const name=editing?`<input class="card-name-input" data-inline-name="${h(member.id)}" name="name" aria-label="선생님 이름 수정" maxlength="30" required value="${h(inlineEditor.values.name)}" ${inlineEditor.error?'aria-invalid="true"':''}>`:`<button class="card-main" data-member="${h(member.id)}" aria-label="${h(member.displayName||member.name)}, 이름 수정"><span class="card-line"><span class="name-wrap"><span class="teacher-name" title="${h(nameTitle)}">${h(member.displayName||member.name)}</span></span></span></button>`;
  return `<article class="teacher-card ${editing?'is-name-editing':''} ${hasMemo?'has-memo':''} ${homonym?'is-homonym':''} ${anomKind?'is-anomaly is-anomaly-'+anomKind:''} ${mine?'mine':''} ${changed?'changed':''}" data-card-member="${h(member.id)}" data-homonym="${homonym?'true':''}" data-anomaly="${anomKind}" data-color="${h(member.adminColor||'')}" draggable="${!editing&&canMove(member)}">${memoButton}${name}${homonymBadge}${actions}</article>`;
}

function showLogin(mode='enter'){
  if(!['enter','create','legacy'].includes(mode))mode='enter';
  const create=mode==='create',legacy=mode==='legacy';
  const codeInputHtml=`<div class="code-input-row"><input name="code" type="${create||legacy?'text':'password'}" lang="en" inputmode="latin" maxlength="64" minlength="8" autocomplete="${create||legacy?'off':'current-password'}" autocapitalize="characters" spellcheck="false" style="ime-mode:disabled" required value="${create?newSchoolCode():''}" placeholder="영문·숫자 8~64자">${mode==='enter'?'<button type="button" class="button code-toggle-button" id="toggle-login-code" aria-pressed="false">보기</button>':''}</div>`;
  openDialog(legacy?'기존 학교 자료 연결':create?'새 학교 보드 만들기':'학교 관리자 입장',`<p class="form-help">학교 입장 코드마다 보드와 선생님 자료가 분리됩니다. 코드는 관리자끼리만 공유하고 선생님께는 교사용 링크를 배포하세요.</p><nav class="school-entry-tabs"><button class="button ${mode==='enter'?'primary':''}" data-school-mode="enter">코드로 입장</button><button class="button ${create?'primary':''}" data-school-mode="create">새 학교 보드 만들기</button></nav><form id="login-form">${create||legacy?'<label class="field">학교 이름<input name="schoolName" maxlength="40" required placeholder="예: 새봄초등학교"></label>':''}<label class="field">${create||legacy?'등록할 관리자 입장 코드':'관리자 입장 코드'}${codeInputHtml}</label>${create?'<div class="button-group"><button type="button" class="button" id="generate-school-code">새 코드 생성</button><button type="button" class="button" id="copy-school-code">코드 복사</button></div><p class="form-help">입장 코드를 따로 보관해 주세요. 다른 관리자도 같은 코드로 들어올 수 있습니다.</p>':''}${legacy?'<label class="field">기존 관리자 비밀번호 · 최초 연결 확인용<input name="legacyPassword" type="password" maxlength="200" autocomplete="current-password" required></label><p class="form-help">회원·배치·메모를 보존하여 새 입장 코드에 연결합니다. 이후에는 코드만 입력합니다.</p>':''}${errorHtml()}<button class="button primary full">${legacy?'기존 자료를 코드에 연결':create?'학교 보드 생성':'입장하기'}</button></form>${mode==='enter'?'<p class="form-help"><button class="text-button" data-school-mode="legacy">기존 비밀번호 보드를 입장 코드로 연결하기</button></p>':''}<p class="form-help">${isDemo?'체험 모드 · 이 브라우저에만 저장됩니다.':''}</p>`);
  const codeInput=$('#login-form [name="code"]');
  const convertCode=()=>{if(!codeInput)return;const converted=hangulToQwerty(codeInput.value);if(converted!==codeInput.value)codeInput.value=converted;};
  codeInput?.addEventListener('compositionend',convertCode);
  codeInput?.addEventListener('input',event=>{if(!event.isComposing)convertCode();});
  content.querySelector('#toggle-login-code')?.addEventListener('click',event=>{
    if(!codeInput)return;
    const show=codeInput.type==='password';
    codeInput.type=show?'text':'password';
    event.currentTarget.textContent=show?'숨기기':'보기';
    event.currentTarget.setAttribute('aria-pressed',String(show));
    codeInput.focus();
  });
  if(mode==='enter')requestAnimationFrame(()=>codeInput?.focus());
  content.querySelectorAll('[data-school-mode]').forEach(button=>button.onclick=()=>{if(!busy)showLogin(button.dataset.schoolMode);});
  content.querySelector('#generate-school-code')?.addEventListener('click',()=>{$('#login-form [name="code"]').value=newSchoolCode();});
  content.querySelector('#copy-school-code')?.addEventListener('click',()=>copyLink($('#login-form [name="code"]').value,$('#login-form [name="code"]')));
  $('#login-form').onsubmit=async event=>{
    event.preventDefault();if(busy)return;convertCode();const form=new FormData(event.target);let code;try{code=normalizeSchoolCode(hangulToQwerty(form.get('code')));}catch(error){return formError(error);}busy=true;setBusy(true);
    try{const result=await request(legacy?'claimLegacySchool':'openSchool',{code,...(create?{create:true}:{}),...(create||legacy?{schoolName:form.get('schoolName')}:{}),...(legacy?{legacyPassword:form.get('legacyPassword')}:{})});
      if((adminDraft?.dirty||inlineDirty())&&(auth?.session.schoolId||'')!==(result.session.schoolId||'')&&!(!(auth?.session.schoolId)&&result.state.school?.legacyLinked))throw new Error('다른 학교로 바꾸기 전에 현재 임시 변경을 반영하거나 취소해 주세요.');
      saveAuth(result,{keepDraft:!!adminDraft?.dirty||inlineDirty()});dialog.close();toast(`${result.state.school?.name||'학교'} 보드에 입장했습니다.`);
    }catch(error){formError(error);}finally{busy=false;setBusy(false);render();}
  };
}
async function copyLink(text,input){try{await navigator.clipboard.writeText(text);toast('복사했습니다.');}catch(_){input?.focus();input?.select();toast('자동 복사가 되지 않아 내용을 선택했습니다. 복사해 주세요.',true);}}
function showTeacherInvite(){
  if(!admin()||!state)return;if(!state.school)return showLogin('legacy');let link;try{link=teacherLink(location.href,state.school);}catch(error){return toast(error.message,true);}
  openDialog('선생님께 배포하기',`<p class="form-help"><b>${h(state.school.name)}</b> 선생님 전용 링크입니다. 이름만 입력해 이 학교 보드에 입장합니다. 관리자 입장 코드는 포함하지 않습니다.</p><label class="field">교사용 링크<input id="teacher-invite-url" value="${h(link)}" readonly></label><div class="button-group"><button class="button primary" id="copy-teacher-link">링크 복사</button><a class="button" href="${h(link)}" target="_blank" rel="noopener noreferrer">교사 화면 확인</a></div><div class="invite-qr" id="invite-qr"></div><p class="form-error" id="qr-error" role="alert"></p><div class="button-group"><button class="button" id="download-qr-svg">QR 저장 · SVG</button><button class="button" id="download-qr-png">QR 저장 · PNG</button></div><p class="form-help">이 링크와 QR코드를 선생님께 공유하세요. 학교에 처음 들어오는 선생님도 직접 이름을 등록할 수 있습니다.</p>`);
  $('#copy-teacher-link').onclick=()=>copyLink(link,$('#teacher-invite-url'));
  try{$('#invite-qr').innerHTML=qrSvg(link);}catch(error){$('#qr-error').textContent=error.message;$('#download-qr-svg').disabled=true;$('#download-qr-png').disabled=true;return;}
  $('#download-qr-svg').onclick=()=>downloadBlob(qrSvg(link),'image/svg+xml','선생님-입장-QR.svg');
  $('#download-qr-png').onclick=async()=>{const button=$('#download-qr-png');button.disabled=true;try{downloadBlob(await qrPng(link),'image/png','선생님-입장-QR.png');}catch(error){$('#qr-error').textContent=error.message;}finally{button.disabled=false;}};
}

async function submitTeacherEntry(value,{identity=null,identityNote='',errorElement=null}={}){
  if(busy)return;
  const name=normalizeTeacherName(value);let pending,result,success=false;
  try{pending=identity||entryIdentity(name,entryStorage,entryStorageKey);}catch(error){if(errorElement)errorElement.textContent=error.message;return;}
  busy=true;setBusy(true);if(errorElement)errorElement.textContent='';
  try{
    result=await request('teacherEntry',{name,deviceKey:pending.key,browserKey:browserIdentityKey(entryStorage,browserKeyName),...(identityNote?{identityNote}:{})});
    if(!result.requiresIdentityNote){saveAuth(result,{keepDraft:!!adminDraft?.dirty});currentTeacherIdentity=pending;const own=state.members.find(m=>m.id===auth.session.memberId);rememberEntry(name,pending,own,entryStorage,entryStorageKey);success=true;dialog.close();}
  }catch(error){if(errorElement?.isConnected)errorElement.textContent=error.message;else toast(error.message,true);}
  finally{busy=false;setBusy(false);if(success){render();toast('이름으로 입장했습니다. 내 희망 자리를 골라주세요.');}else if(!state)$('#sync-label').textContent='관리자로 로그인해 주세요';}
  if(result?.requiresIdentityNote)showDuplicateEntry(name,pending,result.message);
}
function showDuplicateEntry(name,identity,message){
  openDialog('동명이인 확인 메모',`<p class="form-help"><b>${h(name)}</b> 선생님, ${h(message)}</p><form id="identity-entry-form"><label class="field">현재 맡은 학년·반 또는 직급<textarea name="identityNote" maxlength="100" placeholder="예: 현재 3학년 2반 담임 / 연구부장" required></textarea></label><p class="form-help">다른 기기에서 다시 접속한 경우에도 이 메모를 남겨 주세요. 기존 카드는 그대로 보존하며 관리자가 확인할 수 있습니다.</p>${errorHtml()}<div class="dialog-actions"><button type="button" class="button" id="cancel-identity-entry">취소</button><button class="button primary">메모를 남기고 입장</button></div></form>`);
  $('#cancel-identity-entry').addEventListener('click',closeDialog);
  $('#identity-entry-form').addEventListener('submit',event=>{event.preventDefault();const note=String(new FormData(event.target).get('identityNote')).trim();if(!note)return formError(new Error('현재 맡은 학년·반 또는 직급을 입력해 주세요.'));submitTeacherEntry(name,{identity,identityNote:note,errorElement:event.target.querySelector('.form-error')});});
}
async function logout(discard=false){
  if(busy)return;if((adminDraft?.dirty||inlineDirty())&&!discard)return discardWorkspace(()=>logout(true));
  const token=auth?.token;clearAuth();dialog.close();render();showLogin();if(token)request('logout',{token}).catch(()=>{});
}
function showAccount(){
  if(!auth)return showLogin();
  if(admin()){
    openDialog('관리자 계정',`<p class="form-help">편집은 임시 적용되며 상단 반영 버튼으로 저장합니다.</p>${state.school?'<button id="change-admin-code" class="button">관리자 코드 변경</button>':'<p class="form-help">관리자 입장 코드를 사용하려면 먼저 기존 학교 자료를 입장 코드에 연결하세요.</p>'}<div class="dialog-actions"><button id="reauth-admin" class="button">입장 코드로 다시 인증</button><button id="switch-account" class="button">선생님 페이지 열기</button><button id="logout" class="button">로그아웃</button></div>`);
    if(state.school)$('#change-admin-code').onclick=showCodeChange;
    $('#reauth-admin').onclick=()=>showLogin('admin');$('#switch-account').onclick=()=>{try{window.open(teacherLink(location.href,state.school),'_blank','noopener,noreferrer');}catch(error){toast(error.message,true);}};$('#logout').onclick=()=>logout();return;
  }
  const own=state.members.find(m=>m.id===auth.session.memberId);
  openDialog(`${own.displayName||own.name} 선생님`, `<p class="form-help">현재 희망: <b>${h(slotLabel(state.settings,own.placement))}</b></p><form id="profile-form"><label class="field">희망 메모<textarea name="note" maxlength="200" ${state.settings.accepting?'':'disabled'} placeholder="함께 참고할 희망 사항을 적어주세요">${h(own.note)}</textarea></label>${own.identityNote||own.sameNameCount>1?`<label class="field">현재 맡은 학년·반 또는 직급<input name="identityNote" maxlength="100" value="${h(own.identityNote||'')}" ${state.settings.accepting?'':'disabled'} ${own.identityStatus==='pending'?'required':''}></label><p class="form-help">동명이인 확인 메모는 본인과 관리자에게만 표시됩니다.</p>`:''}${errorHtml()}<div class="dialog-actions"><button type="button" id="logout" class="button">나가기</button><button class="button primary" ${state.settings.accepting?'':'disabled'}>저장</button></div></form>`);
  $('#logout').addEventListener('click',logout);
  $('#profile-form').addEventListener('submit',async e=>{e.preventDefault();const form=new FormData(e.target),payload={note:form.get('note')};if(form.has('identityNote'))payload.identityNote=form.get('identityNote');if(await mutate('updateProfile',payload)){dialog.close();toast('내 정보를 저장했습니다.');}});
}
function showCodeChange(){
  if(!admin()||busy||!state?.school)return;
  if(!isDemo&&state.schemaVersion<16){openDialog('코드 변경 서버 업데이트',`<p class="form-help">최신 apps-script/Code.gs로 교체한 뒤 기존 웹 앱 배포를 새 버전으로 갱신하고 이 페이지를 새로고침하세요. 기존 자료와 입장 코드는 유지됩니다.</p><button id="close-code-update" class="button primary">확인</button>`);$('#close-code-update').onclick=closeDialog;return;}
  if(adminDropSave?.pending||adminDropSave?.running)return toast('카드 저장이 끝난 뒤 코드를 변경해 주세요.',true);
  let attempt=null;
  openDialog('관리자 코드 변경',`<p class="form-help">학교 자료와 교사용 링크·QR은 유지됩니다. 변경 후 다른 관리자 기기는 새 코드로 다시 입장해야 합니다. 현재 화면의 미반영 편집은 유지됩니다.</p><form id="change-school-code-form"><label class="field">현재 관리자 코드<input name="currentCode" type="password" minlength="8" maxlength="64" autocomplete="current-password" required></label><label class="field">새 관리자 코드<input name="newCode" type="password" minlength="8" maxlength="64" autocomplete="new-password" required></label><label class="field">새 코드 확인<input name="confirmCode" type="password" minlength="8" maxlength="64" autocomplete="new-password" required></label><p class="form-help">영문·숫자·밑줄·하이픈 8~64자. 새 코드를 따로 보관하세요. 이 변경은 즉시 서버에 저장됩니다.</p>${errorHtml()}<div class="dialog-actions"><button type="button" id="cancel-code-change" class="button">취소</button><button class="button primary">코드 변경</button></div></form>`);
  const codeForm=$('#change-school-code-form');dialog.addEventListener('close',()=>{attempt=null;codeForm.reset?.();},{once:true});
  $('#cancel-code-change').onclick=closeDialog;
  $('#change-school-code-form').addEventListener('submit',async event=>{
    event.preventDefault();if(busy)return;
    try{
      const form=new FormData(event.target),currentCode=normalizeSchoolCode(form.get('currentCode')),newCode=normalizeSchoolCode(form.get('newCode'));
      if(newCode!==normalizeSchoolCode(form.get('confirmCode')))throw new Error('새 코드와 확인 코드가 일치하지 않습니다.');
      if(currentCode===newCode)throw new Error('현재 코드와 다른 새 코드를 입력하세요.');
      if(!attempt||attempt.currentCode!==currentCode||attempt.newCode!==newCode)attempt={currentCode,newCode,changeId:crypto.randomUUID()};
      busy=true;setBusy(true);await request('changeSchoolCode',{token:auth.token,...attempt});
      event.target.reset?.();attempt=null;dialog.close();toast('관리자 코드를 변경했습니다. 다음 입장부터 새 코드를 사용하세요.');
    }catch(error){formError(error);}finally{if(busy){busy=false;setBusy(false);render();scheduleAdminPoll(200);}}
  });
}

function showMove(id){
  const member=visible()?.members.find(m=>m.id===id);if(!member)return;
  const editable=canMove(member);
  openDialog(`${member.name} 선생님`,`${member.note?`<p class="form-help">${h(member.note)}</p>`:''}<form id="move-form"><label class="field">임시 희망 위치<select name="placement" ${editable?'':'disabled'}>${groups(visible().settings).map(g=>`<optgroup label="${h(g.name)}">${g.slots.map(s=>`<option value="${h(s.id)}" ${(member.placement||'')===s.id?'selected':''}>${h(g.type==='waiting'?'미배치':g.name+' · '+s.name)}</option>`).join('')}</optgroup>`).join('')}</select></label><p class="form-help">${editable?'정원이 찬 자리에도 희망을 입력할 수 있습니다. 정원 초과는 보드에 표시됩니다.':'다른 선생님의 희망은 확인만 할 수 있습니다.'}</p>${errorHtml()}<div class="dialog-actions"><button type="button" id="cancel-move" class="button">닫기</button>${editable?'<button class="button primary">임시 위치 적용</button>':''}</div></form>`);
  $('#cancel-move').addEventListener('click',closeDialog);
  $('#move-form').addEventListener('submit',async event=>{event.preventDefault();if(await moveMember(id,new FormData(event.target).get('placement'))){dialog.close();}});
}
async function moveMember(id,placement){
  const member=visible().members.find(m=>m.id===id);if(!member||!canMove(member))return false;
  if((member.placement||'')===placement)return true;

  const ok=await mutate('move',{memberId:id,placement:placement||null});if(ok){adminDropSave?.move(id,placement);adminLiveMessage='이동 자동 저장 중';}return ok;
}
$('#board').addEventListener('click',event=>{
  if(event.defaultPrevented)return;
  if(event.target.closest('[data-admin-login]'))return showLogin('admin');
  if(event.target.closest('[data-login]'))return showLogin();
  if(event.target.closest('[data-add-teacher]'))return addTeacherCard(event.target.closest('[data-add-teacher]').dataset.addTeacher);
  if(event.target.closest('[data-add-teacher-board]')){const group=groups(state.settings).find(g=>g.id===event.target.closest('[data-add-teacher-board]').dataset.addTeacherBoard);return addTeacherCard(group?.slots[0]?.id||'');}
  if(event.target.closest('[data-delete-teacher]'))return deleteTeacher(event.target.closest('[data-delete-teacher]').dataset.deleteTeacher);
  if(event.target.closest('[data-view-memo]'))return showMemberMemo(event.target.closest('[data-view-memo]').dataset.viewMemo);
  if(event.target.closest('[data-edit-own-card]'))return showAccount();
  const slotName=event.target.closest('[data-edit-slot-name]');if(slotName)return editSlotName(slotName.dataset.parentBoard,slotName.dataset.editSlotName);
  const slotEdit=event.target.closest('[data-edit-slot]');if(slotEdit)return editSlot(slotEdit.dataset.parentBoard,slotEdit.dataset.editSlot);
  const slotDelete=event.target.closest('[data-delete-slot]');if(slotDelete)return deleteSlot(slotDelete.dataset.parentBoard,slotDelete.dataset.deleteSlot);
  if(event.target.closest('[data-order-board]'))return showBoardOrder(event.target.closest('[data-order-board]').dataset.orderBoard);
  if(event.target.closest('[data-role-drag]'))return showRoleOrder(event.target.closest('[data-role-drag]').dataset.roleDrag);
  if(event.target.closest('[data-edit-board]'))return showBoardEditor(event.target.closest('[data-edit-board]').dataset.editBoard);
  if(event.target.closest('[data-delete-board]'))return deleteBoard(event.target.closest('[data-delete-board]').dataset.deleteBoard);
  if(event.target.closest('[data-add-slot]'))return addBoardSlot(event.target.closest('[data-add-slot]').dataset.addSlot);
  if(event.target.closest('[data-inline-cancel]')){inlineEditor=null;render();return;}
  const card=event.target.closest('[data-member]');if(card)admin()?editMember(card.dataset.member):showMove(card.dataset.member);
});
$('#board').addEventListener('submit',event=>{if(event.target.id!=='welcome-entry-form')return;event.preventDefault();submitTeacherEntry(new FormData(event.target).get('name'),{errorElement:event.target.querySelector('.form-error')});});
function clearDragMarks(){document.querySelectorAll('.dragover,.board-drop-before,.board-drop-after').forEach(el=>el.classList.remove('dragover','board-drop-before','board-drop-after'));}
$('#board').addEventListener('contextmenu',event=>{
  if(!admin()||busy||!state)return;
  const card=event.target.closest('[data-card-member]');
  if(!card||card.classList?.contains?.('is-name-editing')||event.target.closest('input,textarea,select'))return;
  event.preventDefault();
  openCardContextMenu(card.dataset.cardMember,event.clientX,event.clientY);
});
$('#card-context-menu')?.addEventListener('click',async event=>{
  const menu=$('#card-context-menu'),memberId=menu?.dataset?.memberId;
  if(!memberId)return closeCardContextMenu();
  const member=state?.members.find(m=>m.id===memberId);
  const colorBtn=event.target.closest('[data-ctx-color]');
  if(colorBtn&&member){
    const color=colorBtn.dataset.ctxColor||'';
    closeCardContextMenu();
    if(await mutate('editMember',{memberId:member.id,name:member.name,adminColor:color}))toast('카드 색상을 임시 변경했습니다. 상단 반영을 눌러 저장하세요.');
    return;
  }
  const actionBtn=event.target.closest('[data-ctx-action]');
  if(!actionBtn||!member)return;
  const action=actionBtn.dataset.ctxAction;
  closeCardContextMenu();
  if(action==='edit-detail')showMemberEditor(member.id);
  else if(action==='ack-anomaly')await acknowledgeAnomaly(member.id);
  else if(action==='edit-name')editMember(member.id);
  else if(action==='view-memo')showMemberMemo(member.id);
  else if(action==='view-activity')showAdmin('activity',{memberId:member.id});
  else if(action==='toggle-homonym')await toggleHomonymName(member.name);
  else if(action==='delete')deleteTeacher(member.id);
});
document.addEventListener('pointerdown',event=>{const menu=$('#card-context-menu');if(menu&&!menu.hidden&&!event.target.closest?.('#card-context-menu'))closeCardContextMenu();});
document.addEventListener('click',event=>{const menu=$('#card-context-menu');if(menu&&!menu.hidden&&!event.target.closest?.('#card-context-menu'))closeCardContextMenu();});
document.addEventListener('keydown',event=>{if(event.key==='Escape')closeCardContextMenu();});
window.addEventListener('scroll',closeCardContextMenu,{passive:true});
window.addEventListener('resize',closeCardContextMenu);
window.addEventListener('blur',closeCardContextMenu);
$('#board-viewport')?.addEventListener('scroll',closeCardContextMenu,{passive:true});
$('#board').addEventListener('dragstart',event=>{
  closeCardContextMenu();
  if(event.defaultPrevented||boardDrag?.kind==='role')return;
  const header=event.target.closest('[data-board-drag]');
  if(header){
    if(!admin()||busy||event.target.closest('.column-actions,details')||!requireCards()){event.preventDefault();return;}
    adminDropSave?.pause();dragScroll.start();boardDrag={id:header.dataset.boardDrag,revision:state.revision,settings:copy(state.settings)};
    event.dataTransfer.setData(BOARD_MIME,boardDrag.id);event.dataTransfer.effectAllowed='move';return;
  }
  const card=event.target.closest('[data-card-member]');
  if(!card||card.classList.contains('is-editing')||event.target.closest('input,textarea,select,button:not(.card-main)')||event.target.closest('.teacher-card-actions,summary')||!canMove(visible().members.find(m=>m.id===card.dataset.cardMember))){event.preventDefault();return;}
  cardDragging=true;adminDropSave?.pause();dragScroll.start();event.dataTransfer.setData('text/plain',card.dataset.cardMember);event.dataTransfer.effectAllowed='move';
});
$('#board').addEventListener('dragover',event=>{
  if(event.defaultPrevented)return;
  if(boardDrag&&Array.from(event.dataTransfer.types).includes(BOARD_MIME)){
    const column=event.target.closest('[data-group]');if(!column||column.dataset.group==='waiting'||column.dataset.group===boardDrag.id)return;
    event.preventDefault();clearDragMarks();const rect=column.getBoundingClientRect();column.classList.add(event.clientX>rect.left+rect.width/2?'board-drop-after':'board-drop-before');return;
  }
  const slot=event.target.closest('[data-slot]');if(!slot||!auth||busy)return;event.preventDefault();event.dataTransfer.dropEffect='move';slot.classList.add('dragover');
});
$('#board').addEventListener('dragleave',event=>{const slot=event.target.closest('[data-slot]');if(slot&&!slot.contains(event.relatedTarget))slot.classList.remove('dragover');});
$('#board').addEventListener('dragend',()=>{cardDragging=false;boardDrag=null;clearDragMarks();adminDropSave?.resume();scheduleAdminPoll(200);});
$('#board').addEventListener('drop',async event=>{
  if(event.defaultPrevented)return;
  cardDragging=false;
  if(boardDrag&&Array.from(event.dataTransfer.types).includes(BOARD_MIME)){
    event.preventDefault();const drag=boardDrag;boardDrag=null;clearDragMarks();
    const column=event.target.closest('[data-group]');if(!column||column.dataset.group==='waiting'||column.dataset.group===drag.id){adminDropSave?.resume();return;}
    const rect=column.getBoundingClientRect();if(await saveBoardOrder(drag.id,column.dataset.group,event.clientX>rect.left+rect.width/2,drag))adminDropSave?.reorder();adminDropSave?.resume();return;
  }
  const slot=event.target.closest('[data-slot]');if(!slot){adminDropSave?.resume();return;}event.preventDefault();clearDragMarks();await moveMember(event.dataTransfer.getData('text/plain'),slot.dataset.slot);adminDropSave?.resume();
});

function startSimulation(draft=null){
  if(busy||!adminDraft||!draft)return;
  mutate('moveBatch',{moves:draft.members.filter(m=>state.members.some(existing=>existing.id===m.id)).map(m=>({id:m.id,placement:m.placement||null}))});
}
async function applySimulation(){
  if(!commitInline())return;
  if(adminDropSave?.pending||adminDropSave?.running){try{if(adminDropSave.error&&!dropRetryable(adminDropSave.error)&&!adminDropSave.running)adminDropSave.clear();else await adminDropSave.drain();}catch(error){toast(error.message,true);return;}}
  if(busy||!adminDraft||!commitInline())return;if(!adminDraft.dirty){render();return;}busy=true;render();setBusy(true);
  try{await adminDraft.sync();state=adminDraft.state;boardUpdates.publish(adminDraft.base);adminCadence.activity();toast('서버 반영 완료 · 최신 보드를 불러왔습니다.');}
  catch(error){toast(error.message,true);}
  finally{busy=false;setBusy(false);render();}
}
$('#simulate-button').onclick=()=>{};
$('#undo-simulation').onclick=()=>{if(!busy&&inlineEditor){inlineEditor=null;render();return;}if(!busy&&adminDraft?.undo()){state=adminDraft.state;render();}};
$('#reset-simulation').onclick=()=>{if(!busy&&adminDraft&&!adminDropSave?.running){adminDropSave?.clear();inlineEditor=null;adminDraft.reset();state=adminDraft.state;receiveAdminIncoming();render();toast('미반영 변경을 취소했습니다.');}};
$('#cancel-simulation').onclick=()=>refresh();
$('#apply-simulation').onclick=applySimulation;
$('#review-drop-conflict').onclick=async()=>{
  const saver=adminDropSave;if(!saver||saver.running||saver.paused||!commitInline())return;
  const serial=saver.serial;
  try{
    const latest=await request('getState',{token:auth.token,fresh:true});
    if(saver!==adminDropSave||saver.serial!==serial)return toast('이동 내용이 바뀌었습니다. 충돌 확인을 다시 눌러 주세요.');
    const rows=[...saver.moves].map(([id,item])=>{const member=latest.members.find(m=>m.id===id),local=state.members.find(m=>m.id===id);return `<section class="sync-compare"><b>${h(local?.name||'선생님')}</b><p>서버: ${h(member?slotLabel(latest.settings,member.placement):'삭제된 회원')}</p><p>내 화면: ${h(slotLabel(state.settings,item.placement))}</p></section>`;}).join('');
    openDialog('이동 충돌 확인',`<p class="form-help">같은 카드가 다른 화면에서 이동했습니다. 아래 선택은 이동 위치에만 적용하며 다른 미반영 정보는 유지합니다.</p>${rows}${errorHtml()}<div class="dialog-actions"><button id="drop-use-server" class="button">서버 위치 적용</button><button id="drop-keep-local" class="button primary">내 위치로 다시 저장</button></div>`);
    for(const [selector,keep] of [['#drop-use-server',false],['#drop-keep-local',true]])content.querySelector(selector).onclick=()=>{try{saver.resolveMoves(latest,keep);dialog.close();render();}catch(error){formError(error);}};
  }catch(error){toast(error.message,true);}
};

async function saveBoardOrder(movingId,targetId,after=false,base=null){
  if(!admin()||busy||!requireCards())return false;
  const settings=reorderBoard(base?.settings||state.settings,movingId,targetId,after);
  if(await saveBoardSettings(settings,base?.revision??state.revision)){toast('보드 순서를 저장했습니다.');return true;}
  return false;
}
function moveRoleDraft(value){
  if(!admin()||busy||!adminDraft||!requireCards())return;
  if(adminDropSave?.pending||adminDropSave?.running)throw new Error('카드 저장이 끝난 뒤 직책을 이동해 주세요.');
  if(!commitInline())throw new Error('이름 편집을 마친 뒤 직책을 이동해 주세요.');
  adminDraft.stage('moveRole',value);state=adminDraft.state;render();
  toast('직책을 임시 이동했습니다. 상단 반영을 눌러 저장하세요.');
}
function showRoleOrder(placement){
  if(!admin()||busy||!state||!requireCards())return;
  if(adminDropSave?.pending||adminDropSave?.running)return toast('카드 저장이 끝난 뒤 직책을 이동해 주세요.',true);
  const choices=[];
  for(const board of state.settings.offices){
    try{roleMoveContext(state.settings,placement,board.id);}catch(_){continue;}
    for(const role of board.roles)if(`${board.id}:${role.id}`!==placement)choices.push({placement,boardId:board.id,targetPlacement:`${board.id}:${role.id}`,after:false,label:`${board.name} · ${role.name} 앞`});
    choices.push({placement,boardId:board.id,targetPlacement:null,after:false,label:`${board.name} · 맨 아래`});
  }
  if(!choices.length)return toast('옮길 수 있는 직책 칸이 없습니다.',true);
  openDialog('직책 위치 선택',`<p class="form-help">직책의 이름·정원과 배치된 선생님을 함께 옮깁니다. 이동 후 상단 반영으로 저장합니다.</p><form id="role-order-form"><label class="field">옮길 위치<select name="destination">${choices.map((choice,index)=>`<option value="${index}">${h(choice.label)}</option>`).join('')}</select></label>${errorHtml()}<div class="dialog-actions"><button type="button" id="cancel-role-order" class="button">취소</button><button class="button primary">임시 이동</button></div></form>`);
  $('#cancel-role-order').onclick=closeDialog;
  $('#role-order-form').addEventListener('submit',event=>{event.preventDefault();try{const raw=new FormData(event.target).get('destination');if(!/^\d+$/.test(String(raw))||!choices[Number(raw)])throw new Error('이동할 위치를 선택하세요.');moveRoleDraft(choices[Number(raw)]);dialog.close();}catch(error){formError(error);}});
}
function showBoardOrder(id){
  if(!admin()||busy||!requireCards())return;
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
function slotColorFieldHtml(selected=''){
  const notice=!isDemo&&state?.schemaVersion<17?'<p class="form-help">직급 색상을 서버에 저장하려면 최신 Code.gs(API 17)로 교체한 뒤 기존 웹 앱 배포를 새 버전으로 갱신하세요.</p>':'';
  return `<fieldset class="slot-color-picker"><legend>직급 강조 색상 (관리자·선생님 보드 공통)</legend><div class="slot-color-options">${CARD_COLORS.map(c=>`<label class="slot-color-option"><input type="radio" name="color" value="${c.value}" ${selected===c.value?'checked':''}><i class="slot-color-swatch" data-swatch="${c.value}" aria-hidden="true"></i><span>${c.label}</span></label>`).join('')}</div></fieldset>${notice}`;
}
function editSlot(groupId,slotId){
  if(!admin()||busy||!requireCards())return;
  const context=slotContext(groupId,slotId);if(!context)return;
  if(context.group.poolKind==='head')return showPoolBoardEditor(findBoard(groupId).group);
  const {group,slot}=context,hasCapacity=group.type==='office'||group.poolKind==='general',original=copy(state.settings),revision=state.revision;
  let capacity=slot.capacity;
  openDialog(group.type==='grade'&&!group.poolKind?'반 카드 수정':'직급 카드 수정',`<p class="form-help">${h(group.name)} · 이름을 바꿔도 기존 선생님의 배치는 유지됩니다.</p><form id="slot-edit-form"><label class="field">${group.type==='grade'&&!group.poolKind?'반 이름':'직급 이름'}<input name="name" value="${h(slot.name)}" maxlength="30" required></label>${hasCapacity?'<div class="quantity-field"><span>정원</span><div class="quantity-stepper"><button type="button" class="quantity-button" id="slot-capacity-minus" aria-label="정원 줄이기">−</button><output id="slot-capacity" aria-live="polite"></output><button type="button" class="quantity-button" id="slot-capacity-plus" aria-label="정원 늘리기">+</button></div></div>':''}${slotColorFieldHtml(slot.color||'')}${errorHtml()}<div class="dialog-actions"><button type="button" class="button" id="cancel-slot-edit">취소</button><button class="button primary">변경 저장</button></div></form>`);
  function drawCapacity(){if(!hasCapacity)return;$('#slot-capacity').textContent=capacity;$('#slot-capacity-minus').disabled=capacity<=1;$('#slot-capacity-plus').disabled=capacity>=100;}
  drawCapacity();
  content.querySelector('#slot-capacity-minus')?.addEventListener('click',()=>{capacity=Math.max(1,capacity-1);drawCapacity();});
  content.querySelector('#slot-capacity-plus')?.addEventListener('click',()=>{capacity=Math.min(100,capacity+1);drawCapacity();});
  $('#cancel-slot-edit').addEventListener('click',closeDialog);
  $('#slot-edit-form').addEventListener('submit',async event=>{
    event.preventDefault();const data=new FormData(event.target);let settings;try{settings=settingsWithSlot(original,groupId,slotId,{name:data.get('name'),capacity,color:String(data.get('color')||'')});}catch(error){return formError(error);}
    if(await saveBoardSettings(settings,revision)){dialog.close();toast('카드 내용을 수정했습니다.');}
  });
}
function deleteSlot(groupId,slotId){
  if(!admin()||busy||!requireCards())return;
  const context=slotContext(groupId,slotId);if(!context)return;
  const {group,slot}=context,assigned=state.members.filter(m=>m.placement===slotId),revision=state.revision;
  let next;try{next=settingsWithSlot(state.settings,groupId,slotId,null);}catch(error){return toast(error.message,true);}
  openDialog('반·직급 카드 삭제',`<p class="form-help"><b>${h(group.name)} · ${h(slot.name)}</b> 카드를 삭제합니다.</p>${assigned.length?`<p class="admin-explainer">${h(assigned.map(m=>m.name).join(', '))} 선생님이 배치되어 있습니다. 먼저 다른 자리나 미배치로 옮겨 주세요.</p>`:'<p class="form-help">다른 반·직급과 선생님의 배치는 유지됩니다.</p>'}${errorHtml()}<div class="dialog-actions"><button class="button" id="cancel-slot-delete">${assigned.length?'닫기':'취소'}</button>${assigned.length?'':'<button class="button danger" id="confirm-slot-delete">카드 삭제</button>'}</div>`);
  $('#cancel-slot-delete').addEventListener('click',closeDialog);
  content.querySelector('#confirm-slot-delete')?.addEventListener('click',async()=>{if(await saveBoardSettings(next,revision)){dialog.close();toast('반·직급 카드를 삭제했습니다.');}});
}
function addTeacherCard(placement=''){
  if(!adminDraft||busy)return;
  openDialog('선생님 카드 추가',`<form id="add-teacher-card"><label class="field">이름<input name="name" maxlength="30" autocomplete="off" required></label><label class="field">추가할 위치<select name="placement">${groups(state.settings).map(g=>`<optgroup label="${h(g.name)}">${g.slots.map(slot=>`<option value="${h(slot.id)}" ${slot.id===placement?'selected':''}>${h(g.name+' · '+slot.name)}</option>`).join('')}</optgroup>`).join('')}</select></label><p class="form-help">카드는 화면에 먼저 추가됩니다. 상단 반영 버튼을 눌러야 이름으로 입장할 수 있는 계정이 저장됩니다.</p>${errorHtml()}<button class="button primary">카드 임시 추가</button></form>`);
  $('#add-teacher-card').onsubmit=async event=>{event.preventDefault();const data=new FormData(event.target);if(await mutate('createMembers',{members:[{name:data.get('name'),placement:data.get('placement')||null}]})){dialog.close();toast('선생님 카드를 임시 추가했습니다.');}};
}

function deleteTeacher(id){
  if(!admin()||busy||!requireCards())return;
  const member=state.members.find(m=>m.id===id);if(!member)return;
  const revision=state.revision;
  openDialog('선생님 카드 삭제',`<p class="form-help"><b>${h(member.name)}</b> 선생님의 카드를 삭제하시겠어요?</p><p class="admin-explainer">희망 위치와 메모가 보드에서 사라지며, 해당 이름의 로그인 계정도 삭제됩니다.</p>${errorHtml()}<div class="dialog-actions"><button class="button" id="cancel-teacher-delete">취소</button><button class="button danger" id="confirm-teacher-delete">카드와 계정 삭제</button></div>`);
  $('#cancel-teacher-delete').addEventListener('click',closeDialog);
  $('#confirm-teacher-delete').addEventListener('click',async()=>{if(await mutate('deleteMember',{memberId:id},{revision})){dialog.close();toast('선생님 카드와 계정을 삭제했습니다.');}});
}

async function showGradePoolConversion(event){
  event?.stopPropagation?.();
  if(!admin()||busy||refreshing||!commitInline())return;
  if(adminDropSave?.pending||adminDropSave?.running){dialog.close();toast('이동 저장을 마친 뒤 학년 전환을 다시 선택해 주세요.',true);return;}
  if(adminDraft.dirty)return toast('현재 미반영 변경을 먼저 반영하거나 취소한 뒤 전환해 주세요.',true);
  const model=adminDraft,token=auth.token;
  openDialog('학년 구성 확인', '<p class="form-help">현재 서버 자료를 확인하고 있습니다.</p>');
  try{
    const latest=await request('getState',{token,fresh:true});
    if(auth?.token!==token||adminDraft!==model||!dialog.open)return;
    if(model.dirty||inlineEditor||!model.receive(latest))throw new Error('현재 편집 상태가 바뀌었습니다. 다시 확인해 주세요.');
    state=model.state;render();const plan=convertGradesToPools(state),backup=copy(state);
    openDialog('학년별 정원으로 전환',`<p class="form-help">기존 총정원을 유지하면서 일반 교사와 학년부장 1명으로 나눕니다. 이름·메모·회원·교무실 배치는 유지합니다.</p><div class="table-wrap"><table><thead><tr><th>학년</th><th>전체 정원</th><th>일반 교사</th><th>학년부장</th></tr></thead><tbody>${plan.summary.map(row=>`<tr><td>${h(row.name)}</td><td>${row.total}명</td><td>${row.generalCapacity}명</td><td>1명</td></tr>`).join('')}</tbody></table></div><p class="admin-explainer">기존 반 배치는 같은 학년의 일반 자리로 모읍니다. 부장으로 명시된 자리만 부장 보드로 옮기며, 메모를 보고 임의로 부장을 선정하지 않습니다. 부장 자리가 비어 있으면 관리자가 해당 교사를 옮겨 주세요.</p><p class="form-help">전환 전 관리자 자료 백업(JSON)을 다운로드합니다. 백업에는 관리자용 메모가 포함됩니다. 전환은 임시 적용되며 상단 ‘반영’을 눌러야 서버에 저장됩니다.</p>${errorHtml()}<div class="dialog-actions"><button id="cancel-grade-conversion" class="button">취소</button><button id="apply-grade-conversion" class="button primary">백업 다운로드 · 임시 전환</button></div>`,{wide:true});
    $('#cancel-grade-conversion').onclick=closeDialog;
    $('#apply-grade-conversion').onclick=()=>{
      if(auth?.token!==token||adminDraft!==model||model.dirty||inlineEditor)return formError(new Error('자료가 바뀌었습니다. 최신 자료로 다시 전환해 주세요.'));
      try{downloadBlob(JSON.stringify(backup,null,2),'application/json;charset=utf-8','교사배치_학년전환전_'+new Date().toISOString().replace(/[:.]/g,'-')+'.json');model.stage('gradePools',{keys:plan.keys});state=model.state;filter='all';search='';$('#search').value='';document.querySelectorAll('[data-filter]').forEach(el=>el.classList.toggle('active',el.dataset.filter==='all'));dialog.close();render();toast('학년 정원 구성으로 임시 전환했습니다. 상단 반영을 눌러 저장하세요.');}catch(error){formError(error);}
    };
  }catch(error){formError(error);toast(error.message,true);}
}
function showPoolBoardEditor(board){
  const original=copy(state.settings),revision=state.revision,head=gradePoolKind(board)==='head';
  openDialog(head?'학년부장 보드 수정':'학년 정원 수정',`<form id="pool-board-form"><label class="field">보드 이름<input name="name" maxlength="30" required value="${h(board.name)}"></label><label class="field">${head?'학년부장 정원 (고정)':'일반 교사 정원'}<input name="capacity" type="number" min="1" max="100" value="${head?1:board.roles[0].capacity}" ${head?'readonly':''} required></label>${slotColorFieldHtml(board.roles[0]?.color||'')}${errorHtml()}<div class="dialog-actions"><button type="button" id="cancel-pool-board" class="button">취소</button><button class="button primary">임시 적용</button></div></form>`);
  $('#cancel-pool-board').onclick=closeDialog;
  $('#pool-board-form').onsubmit=async event=>{event.preventDefault();const form=new FormData(event.target),next=copy(board),color=String(form.get('color')||'');next.name=String(form.get('name')||'').trim();next.roles[0].capacity=head?1:Number(form.get('capacity'));if(color)next.roles[0].color=color;else delete next.roles[0].color;if(!next.name||!Number.isInteger(next.roles[0].capacity)||next.roles[0].capacity<1||next.roles[0].capacity>100)return formError(new Error('이름과 정원을 확인하세요.'));try{if(await saveBoardSettings(settingsWithGroup(original,'office',board.id,next),revision)){dialog.close();focusBoard(board.id,'grade');}}catch(error){formError(error);}};
}
function showNewPoolGradeEditor(){
  if(!admin()||busy)return;const original=copy(state.settings),revision=state.revision;
  openDialog('학년 추가',`<form id="pool-grade-form"><label class="field">학년 이름<input name="name" maxlength="20" required placeholder="예: 1학년"></label><label class="field">학년 전체 정원 · 부장 1명 포함<input name="total" type="number" min="2" max="101" value="7" required></label><p class="form-help">일반 교사 자리와 정원 1명의 학년부장 보드를 함께 만듭니다.</p>${errorHtml()}<div class="dialog-actions"><button type="button" class="button" id="pool-create-office">교무실 추가로 변경</button><button class="button primary">학년 추가</button></div></form>`);
  $('#pool-create-office').onclick=()=>showBoardEditor(null,{type:'office'});
  $('#pool-grade-form').onsubmit=async event=>{event.preventDefault();try{if(original.offices.length+2>20)throw new Error('보드 수 한도를 확인하세요.');const form=new FormData(event.target),pair=gradePoolPair(form.get('name'),Number(form.get('total'))),next=copy(original);next.offices.push(...pair);next.boardOrder=boardOrder(next);if(await saveBoardSettings(next,revision)){dialog.close();focusBoard(pair[0].id,'grade');}}catch(error){formError(error);}};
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
  if(!admin()||busy||!state)return;
  const found=id?findBoard(id):null;if(id&&!found)return toast('보드를 찾을 수 없습니다. 새로고침해 주세요.',true);
  if(found?.type==='office'&&gradePoolKind(found.group)==='head')return showPoolBoardEditor(found.group);
  if(!id&&initialType==='grade'&&hasGradePools(state.settings))return showNewPoolGradeEditor();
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
    $('#quick-board-details').innerHTML=type==='grade'?`<div class="quantity-field"><span>반 수</span>${stepper(draft.classes,1,30,'classes','반 수')}</div><p class="form-help">+로 마지막 반을 추가하고 −로 마지막 반을 줄일 수 있습니다. 기존 반의 카드는 유지됩니다.</p>`:`<div class="section-title"><h3>직급과 정원</h3><button type="button" id="quick-add-role" class="button">+ 직급 추가</button></div><div class="quick-roles">${draft.roles.map((r,i)=>`<div class="quick-role"><div class="quick-role-name"><label class="field"><span class="screen-reader">${i+1}번째 직급명</span><input data-quick-role="${h(r.id)}" value="${h(r.name)}" placeholder="직급 이름" maxlength="30" required></label><button type="button" class="board-icon remove-board" data-quick-remove-role="${h(r.id)}" aria-label="${h(r.name||'새 직급')} 삭제" title="직급 삭제" ${draft.roles.length<=1?'disabled':''}>×</button></div><div class="quantity-field"><span>정원</span>${stepper(r.capacity,1,100,r.id,(r.name||'직급')+' 정원')}</div><label class="quick-role-color"><span>강조 색상</span><select data-quick-role-color="${h(r.id)}">${CARD_COLORS.map(c=>`<option value="${c.value}" ${(r.color||'')===c.value?'selected':''}>${c.label}</option>`).join('')}</select></label></div>`).join('')}</div><p class="form-help">교무실 근무 정원: <b>${draft.roles.reduce((sum,r)=>sum+r.capacity,0)}명</b> · 직급별 + / −로 조절하세요.</p>`;
  }
  function drawType(){
    content.querySelectorAll('[data-quick-type]').forEach(el=>el.classList.toggle('active',el.dataset.quickType===type));
    $('#quick-name-label').textContent=type==='grade'||gradePoolKind(drafts[type])?'학년 이름':'교무실 이름';
    $('#quick-board-name').maxLength=type==='grade'?20:30;
    $('#quick-board-name').placeholder=type==='grade'?'예: 1학년':'예: 본교무실';
    $('#quick-board-name').value=drafts[type].name;drawDetails();
  }
  drawType();
  content.querySelectorAll('[data-quick-type]').forEach(el=>el.addEventListener('click',()=>{if(el.dataset.quickType==='grade'&&hasGradePools(original))return showNewPoolGradeEditor();type=el.dataset.quickType;drawType();$('#quick-board-name').focus();}));
  $('#cancel-board-edit').addEventListener('click',closeDialog);
  $('#quick-board-form').addEventListener('input',event=>{if(event.target.id==='quick-board-name')drafts[type].name=event.target.value;if(event.target.dataset.quickRole)drafts.office.roles.find(r=>r.id===event.target.dataset.quickRole).name=event.target.value;});
  $('#quick-board-form').addEventListener('change',event=>{if(!event.target.dataset.quickRoleColor)return;const role=drafts.office.roles.find(r=>r.id===event.target.dataset.quickRoleColor);if(!role)return;if(event.target.value)role.color=event.target.value;else delete role.color;});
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
    if(await saveBoardSettings(next,revision)){dialog.close();focusBoard(draft.id,gradePoolKind(draft)?'grade':type);toast(id?'보드 내용을 수정했습니다.':'새 보드를 추가했습니다.');}
  });
  if(addRole)requestAnimationFrame(()=>content.querySelector('.quick-role:last-child input')?.focus());
}
async function addBoardSlot(id){
  if(!admin()||busy)return;
  const found=findBoard(id);if(!found)return;
  if(found.type==='office'&&gradePoolKind(found.group)==='head')return showPoolBoardEditor(found.group);
  if(found.type==='office')return showBoardEditor(id,{addRole:true});
  if(found.group.classes>=30)return toast('학년당 최대 30개 반입니다.',true);
  const draft=resizeGrade(found.group,found.group.classes+1);
  if(await saveBoardSettings(settingsWithGroup(state.settings,'grade',id,draft),state.revision)){focusBoard(id,'grade');toast(`${draft.name} ${draft.classes}반을 추가했습니다.`);}
}
function deleteBoard(id){
  if(!admin()||busy)return;
  const found=findBoard(id);if(!found)return;
  const revision=state.revision,next=settingsWithGroup(state.settings,found.type,id,null),stranded=membersInRemovedSlots(state.members,next);
  openDialog('보드 삭제',`<p class="form-help"><b>${h(found.group.name)}</b> 보드와 안의 ${found.type==='grade'?'반':'직급'}을 삭제합니다.</p>${stranded.length?`<p class="admin-explainer">${stranded.length}명의 선생님이 배치되어 있습니다. ${h(stranded.map(m=>m.name).join(', '))} 선생님의 카드를 미배치 또는 다른 자리로 옮긴 뒤 삭제해 주세요.</p>`:'<p class="form-help">이 보드에 배치된 선생님이 없습니다.</p>'}${errorHtml()}<div class="dialog-actions"><button class="button" id="cancel-board-delete">${stranded.length?'닫기':'취소'}</button>${stranded.length?'':'<button class="button danger" id="confirm-board-delete">보드 삭제</button>'}</div>`);
  $('#cancel-board-delete').addEventListener('click',closeDialog);
  content.querySelector('#confirm-board-delete')?.addEventListener('click',async()=>{if(await saveBoardSettings(next,revision)){dialog.close();toast('보드를 삭제했습니다.');}});
}

function showAdmin(tab='members',options={}){
  if(!admin())return;
  if(tab!=='server-test')serverTestPanel.stop();
  openDialog('보드 관리',`<nav class="admin-tabs"><button class="tab ${tab==='members'?'active':''}" data-admin-tab="members">회원 관리</button><button class="tab ${tab==='settings'?'active':''}" data-admin-tab="settings">자리 구성</button><button class="tab ${tab==='sharing'?'active':''}" data-admin-tab="sharing">교사 공개 설정</button><button class="tab ${tab==='snapshots'?'active':''}" data-admin-tab="snapshots">저장한 배치안</button><button class="tab ${tab==='activity'?'active':''}" data-admin-tab="activity">이동 이력</button><button class="tab ${tab==='server-test'?'active':''}" data-admin-tab="server-test">서버 시험</button></nav><div class="admin-panel" id="admin-panel"></div>`,{wide:true,kicker:'관리자 전용'});
  content.querySelectorAll('[data-admin-tab]').forEach(el=>el.addEventListener('click',()=>showAdmin(el.dataset.adminTab)));
  if(tab==='members')renderMembers();else if(tab==='settings')renderSettings();else if(tab==='sharing')renderSharing();else if(tab==='activity')renderActivityLog(options.memberId||'');else if(tab==='server-test')serverTestPanel.render($('#admin-panel'));else renderSnapshots();
}
function renderActivityLog(initialMemberId=''){
  const panel=$('#admin-panel'),members=[...state.members].sort((a,b)=>(a.displayName||a.name).localeCompare(b.displayName||b.name,'ko'));
  const selectedId=members.some(m=>m.id===initialMemberId)?initialMemberId:'';
  panel.innerHTML=`<div class="activity-toolbar"><label class="field"><span>선생님 필터</span><select id="activity-member-filter" aria-label="선생님 선택"><option value="">전체 선생님</option>${members.map(m=>`<option value="${h(m.id)}" ${m.id===selectedId?'selected':''}>${h(m.displayName||m.name)}</option>`).join('')}</select></label><button type="button" id="refresh-activity-log" class="button">새로고침</button></div><p class="form-help">실제 자리 이동, 새 기기 최초 연결, 최초 입장, 메모 저장만 최근 200건까지 보관합니다. 단순 조회와 기존 기기 재입장은 기록하지 않으며 메모 본문·기기 원문은 저장하지 않습니다.</p><div id="activity-log-body"><p class="form-help">이동 이력을 불러오는 중입니다…</p></div>`;
  const select=$('#activity-member-filter'),refreshBtn=$('#refresh-activity-log'),body=$('#activity-log-body');
  const labels={move:'자리 이동',device:'새 기기 연결',join:'최초 입장',memo:'메모 수정'};
  let loadSeq=0;
  async function load(memberId){
    const seq=++loadSeq,token=auth?.token;if(!token)return;
    body.innerHTML='<p class="form-help">이동 이력을 불러오는 중입니다…</p>';
    try{
      if(!(await ensureServerVersion(21))){
        if(seq!==loadSeq||!body.isConnected)return;
        body.innerHTML='<p class="admin-explainer">이동 이력을 조회하려면 최신 Code.gs(API 21)로 교체한 뒤 기존 웹 앱 배포를 새 버전으로 갱신하고 새로고침해 주세요.</p>';
        return;
      }
      const res=await request('getActivityLog',{token,fresh:true,...(memberId?{memberId}:{})});
      if(seq!==loadSeq||auth?.token!==token||!body.isConnected)return;
      const items=Array.isArray(res?.items)?res.items:[];
      if(!items.length){body.innerHTML='<p class="form-help">표시할 이동·연결 이력이 없습니다.</p>';return;}
      const rows=items.map(item=>{
        const type=labels[item.type]?item.type:'move';
        const detail=type==='move'?`${slotLabel(state.settings,item.from)} → ${slotLabel(state.settings,item.to)}`:type==='device'?'다른 기기에서 같은 이름으로 입장':type==='join'?'새 카드로 입장':'희망·개별 메모 저장';
        const actor=item.actor==='admin'?'관리자':item.device?`선생님 · 기기 ${item.device}`:'선생님';
        return `<tr><td>${h(formatUpdatedAt(item.at))}</td><td><b>${h(item.name||'알 수 없음')}</b></td><td><span class="activity-badge activity-${h(type)}">${h(labels[type])}</span></td><td>${h(detail)}</td><td>${h(actor)}</td></tr>`;
      }).join('');
      body.innerHTML=`<div class="table-wrap"><table><thead><tr><th>시각</th><th>선생님</th><th>구분</th><th>내용</th><th>주체·기기</th></tr></thead><tbody>${rows}</tbody></table></div>`;
    }catch(error){
      if(seq!==loadSeq||!body.isConnected)return;
      body.innerHTML=`<p class="form-error" role="alert">${h(error.message||'이동 이력을 불러오지 못했습니다.')}</p>`;
    }
  }
  select?.addEventListener('change',()=>load(select.value));
  refreshBtn?.addEventListener('click',()=>load(select?.value||''));
  return load(selectedId);
}
function formatUpdatedAt(value){
  if(!value)return '기록 없음';
  const date=new Date(value);
  return Number.isNaN(date.getTime())?'기록 없음':date.toLocaleString('ko-KR',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit'});
}
function memberMemoSummary(member){
  const parts=[];
  if(String(member?.privateNote||'').trim())parts.push('개별');
  if(String(member?.note||'').trim())parts.push('희망');
  if(String(member?.identityNote||'').trim())parts.push('담당');
  return parts.length?parts.join('·'):'없음';
}
async function showDuplicateCleanup(event){
  event?.stopPropagation?.();
  if(!admin()||busy||refreshing||!commitInline())return;
  if(adminDropSave?.pending||adminDropSave?.running){dialog.close();toast('이동 저장을 마친 뒤 중복 정리를 다시 선택해 주세요.',true);return;}
  if(adminDraft.dirty)return toast('현재 미반영 변경을 먼저 반영하거나 취소한 뒤 정리해 주세요.',true);
  const model=adminDraft,token=auth.token;
  openDialog('중복 이름 확인', '<p class="form-help">최신 서버 자료를 확인하고 있습니다.</p>');
  try{
    const latest=await request('getState',{token,fresh:true});
    if(auth?.token!==token||adminDraft!==model||!dialog.open)return;
    if(model.dirty||inlineEditor||!model.receive(latest))throw new Error('현재 편집 상태가 바뀌었습니다. 다시 확인해 주세요.');
    state=model.state;render();
    const plan=planDuplicateCleanup(state.members,{ignoreNames:state.settings.homonymNames||[]}),backup=copy(state),serverReady=isDemo||state.schemaVersion>=18;
    if(!plan.removedCount){
      openDialog('중복 이름 정리',`<p class="form-help">정리할 중복 이름이 없습니다.</p><div class="dialog-actions"><button type="button" id="close-dedupe" class="button primary">닫기</button></div>`);
      $('#close-dedupe').onclick=closeDialog;return;
    }
    const rows=plan.groups.map(group=>{
      const keep=group.keep;
      const keepRow=`<tr><td><b>${h(group.name)}</b></td><td><span class="dedupe-keep">유지 (최신)</span></td><td>${h(slotLabel(state.settings,keep.placement))}</td><td>${h(formatUpdatedAt(keep.updatedAt||keep.firstEnteredAt||keep.createdAt))}</td><td>${h(memberMemoSummary(keep))}</td></tr>`;
      const removeRows=group.remove.map(item=>`<tr><td>${h(group.name)}</td><td><span class="dedupe-remove">삭제 예정</span></td><td>${h(slotLabel(state.settings,item.placement))}</td><td>${h(formatUpdatedAt(item.updatedAt||item.firstEnteredAt||item.createdAt))}</td><td>${h(memberMemoSummary(item))}</td></tr>`).join('');
      return keepRow+removeRows;
    }).join('');
    openDialog('중복 이름 정리 (최신 기록 유지)',`<p class="form-help">중복 이름 <b>${plan.groups.length}명</b>의 이전 카드 <b>${plan.removedCount}개</b>를 정리합니다. 가장 최신 기록 1개만 남기고, 이전 기기 접속 키는 유지 계정으로 병합합니다.</p>${serverReady?'':'<p class="admin-explainer">실행하려면 먼저 최신 Code.gs(API 18)로 교체하고 기존 웹 앱 배포를 새 버전으로 갱신한 뒤 새로고침하세요.</p>'}<p class="form-help">실행 전에 관리자 PC에 JSON 백업을 자동 다운로드하고, 서버 Google Drive에도 비공개 백업 파일과 배치안 스냅샷을 남깁니다. 백업 파일에는 관리자용 메모가 포함되므로 외부에 공유하지 마세요.</p><div class="table-wrap"><table><thead><tr><th>이름</th><th>처리</th><th>배치 위치</th><th>최근 수정</th><th>메모</th></tr></thead><tbody>${rows}</tbody></table></div>${errorHtml()}<div class="dialog-actions"><button type="button" id="cancel-dedupe" class="button">취소</button><button type="button" id="confirm-deduplicate-members" class="button primary" ${serverReady?'':'disabled'}>백업 저장 · 중복 정리 실행</button></div>`,{wide:true});
    $('#cancel-dedupe').onclick=closeDialog;
    $('#confirm-deduplicate-members').onclick=async()=>{
      if(!serverReady||busy||auth?.token!==token||adminDraft!==model||model.dirty||inlineEditor)return formError(new Error('자료가 바뀌었거나 서버 업데이트가 필요합니다. 다시 확인해 주세요.'));
      const button=$('#confirm-deduplicate-members');
      busy=true;setBusy(true);if(button)button.disabled=true;
      try{
        const stamp=new Date().toISOString().replace(/[:.]/g,'-');
        downloadBlob(JSON.stringify(backup,null,2),'application/json;charset=utf-8',`교사배치_중복정리전_${stamp}.json`);
        const updated=await request('deduplicateMembers',{token,revision:state.revision});
        if(auth?.token!==token||adminDraft!==model)return;
        model.replace(updated);state=model.state;dialog.close();render();showAdmin('members');
        const info=updated.deduplication;
        toast(info?.changed?`중복 ${info.groups}명 · 이전 카드 ${info.removed}개를 정리했습니다. (PC·Drive 백업 완료)`:'정리할 중복 이름이 없습니다.');
      }catch(error){formError(error);if(button?.isConnected)button.disabled=false;}
      finally{busy=false;setBusy(false);}
    };
  }catch(error){formError(error);toast(error.message,true);}
}
function renderMembers(){
  const pending=state.members.filter(m=>m.identityStatus==='pending');
  const duplicates=planDuplicateCleanup(state.members,{ignoreNames:state.settings.homonymNames||[]});
  const status=m=>m.identityStatus==='pending'?'확인 대기':m.identityStatus==='confirmed'?'확인 완료':'—';
  $('#admin-panel').innerHTML=`<p class="admin-explainer">같은 이름은 여러 기기에서도 같은 계정으로 이어집니다. 실제 동명이인은 관리자가 ‘김하늘A / 김하늘B’처럼 구분된 이름으로 별도 안내해 주세요.${supportsNameEntry()?'':' 이름 입장을 시작하려면 새 서버 Code.gs로 갱신해 주세요.'}</p>
    ${duplicates.removedCount?`<section class="duplicate-cleanup-panel"><div><h3>중복 이름 정리 <span class="identity-badge pending">중복 ${duplicates.groups.length}명 · ${duplicates.removedCount}개 카드</span></h3><p class="form-help">같은 이름으로 여러 번 등록된 카드를 가장 최신 기록 1개만 남기고 정리합니다. 실행 전 PC와 비공개 Drive에 백업을 저장합니다.</p></div><button type="button" id="deduplicate-members-button" class="button primary">백업 후 중복 정리</button></section>`:''}
    <section class="identity-review-panel"><h3>동명이인 확인 <span class="identity-badge ${pending.length?'pending':''}">${pending.length}명 대기</span></h3>${pending.length?`<div class="table-wrap"><table><thead><tr><th>이름</th><th>현재 맡은 학년·반 또는 직급</th><th>확인</th></tr></thead><tbody>${pending.map(m=>`<tr><td>${h(m.displayName||m.name)}</td><td class="note-cell">${h(m.identityNote)}</td><td><button class="button" data-review-identity="${h(m.id)}">확인 완료</button></td></tr>`).join('')}</tbody></table></div>`:'<p class="form-help">확인할 이전 동명이인 메모가 없습니다. 앞으로는 같은 이름이 같은 계정으로 연결됩니다.</p>'}</section>
    <details class="optional-registration"><summary>명단 미리 등록하기 (선택)</summary><p class="form-help">필요한 경우에만 한 줄에 이름 한 명씩 입력하세요.</p><form id="create-members"><label class="field"><span class="screen-reader">미리 등록할 선생님 이름</span><textarea name="members" placeholder="김하늘&#10;이서연" required maxlength="10000"></textarea></label>${errorHtml()}<button class="button primary">이름 명단 등록</button></form></details>
    <div class="section-title"><h3>전체 회원 <span class="muted">${state.members.length}명</span></h3><button id="export-csv" class="button">현황 CSV</button></div><div class="table-wrap"><table><thead><tr><th>이름</th><th>현재 담당 확인 메모</th><th>확인 상태</th><th>희망 위치</th><th>희망 메모</th><th>개별 메모 · 관리자 전용</th><th>관리</th></tr></thead><tbody>${state.members.map(m=>`<tr data-admin-member="${h(m.id)}"><td>${h(m.displayName||m.name)}</td><td class="note-cell">${h(m.identityNote||'—')}</td><td>${h(status(m))}</td><td>${h(slotLabel(state.settings,m.placement))}</td><td class="note-cell">${h(m.note||'—')}</td><td class="note-cell">${h(m.privateNote||'—')}</td><td><button class="button" data-edit="${h(m.id)}">정보 수정</button></td></tr>`).join('')}</tbody></table></div>`;
  $('#create-members').insertAdjacentHTML('afterend','<section class="roster-import" aria-labelledby="roster-import-title"><div class="section-title"><h3 id="roster-import-title">엑셀로 이름 미리 등록</h3><button type="button" id="roster-template" class="button">명단 서식 다운로드</button></div><p class="form-help">이름 열만 입력하면 됩니다. 한 파일 최대 200명 · .xlsx · 5MB 이하</p><form id="roster-upload-form"><label class="field">작성한 엑셀 파일<input id="roster-file" type="file" accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" required></label><p id="roster-upload-error" class="form-error" role="alert"></p><div id="roster-preview"></div><button id="confirm-roster-import" class="button primary" disabled>파일을 먼저 선택하세요</button></form></section>');
  setupRosterImport();
  content.querySelector('#deduplicate-members-button')?.addEventListener('click',showDuplicateCleanup);
  content.querySelectorAll('[data-review-identity]').forEach(button=>button.addEventListener('click',async()=>{if(await mutate('reviewIdentity',{memberId:button.dataset.reviewIdentity})){showAdmin();toast('동명이인 확인 메모를 확인 완료로 표시했습니다.');}}));
  $('#create-members').addEventListener('submit',async e=>{
    e.preventDefault();if(!requireNameEntry())return;const lines=String(new FormData(e.target).get('members')).split(/\r?\n/).map(s=>normalizeTeacherName(s)).filter(Boolean);
    const members=[];
    for(const [i,line] of lines.entries()){if(!line||line.length>30)return formError(new Error(`${i+1}번째 이름을 1~30자로 입력하세요.`));members.push({name:line});}
    if(!members.length||members.length>200)return formError(new Error('한 번에 1~200명을 등록하세요.'));
    if(await mutate('createMembers',{members})){showAdmin();toast(`${members.length}명의 계정을 만들었습니다.`);}
  });
  content.querySelectorAll('[data-edit]').forEach(el=>el.addEventListener('click',()=>showMemberEditor(el.dataset.edit)));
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
  const model=reportModel(visible(),{simulation:!!adminDraft?.dirty}),stamp=new Date().toISOString().slice(0,10),base=`교사희망배치_${state.settings.year}_${stamp}${adminDraft?.dirty?'_미반영':''}`;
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
function inlineDirty(){if(!inlineEditor)return false;const item=inlineEditor.kind==='slot'?slotContext(inlineEditor.groupId,inlineEditor.id)?.slot:state?.members.find(m=>m.id===inlineEditor.id);return !!item&&item.name!==inlineEditor.values.name;}
function commitInline(){
  if(!inlineEditor)return true;
  try{
    if(inlineDirty()){
      if(inlineEditor.kind==='slot'){
        const context=slotContext(inlineEditor.groupId,inlineEditor.id);if(!context)throw new Error('반·직급을 찾을 수 없습니다.');
        adminDraft.stage('saveSettings',{settings:settingsWithSlot(adminDraft.state.settings,inlineEditor.groupId,inlineEditor.id,{name:inlineEditor.values.name,capacity:context.slot.capacity})});
      }else adminDraft.stage('editMember',{memberId:inlineEditor.id,name:inlineEditor.values.name.trim()});
    }
    inlineEditor=null;state=adminDraft.state;return true;
  }
  catch(error){inlineEditor.error=error.message;const input=$('[data-inline-name]');input?.setAttribute('aria-invalid','true');toast(error.message,true);return false;}
}
function editMember(id){
  if(inlineEditor?.kind!=='slot'&&inlineEditor?.id===id)return;
  if(!admin()||busy||!commitInline())return;
  const member=state.members.find(m=>m.id===id);if(!member)return;
  dialog.close();filter='all';search='';$('#search').value='';document.querySelectorAll('[data-filter]').forEach(el=>el.classList.toggle('active',el.dataset.filter==='all'));
  inlineEditor={id,values:cardValues(member),error:''};render();
  requestAnimationFrame(()=>{const input=$('[data-inline-name]');if(viewSettings.layout!=='screen')input?.scrollIntoView({block:'nearest',behavior:'smooth'});input?.focus({preventScroll:true});});
}
function editSlotName(groupId,id){
  if(inlineEditor?.kind==='slot'&&inlineEditor.id===id)return;
  if(!admin()||busy||!requireCards()||!commitInline())return;
  const context=slotContext(groupId,id);if(!context||context.group.type==='waiting')return;
  inlineEditor={kind:'slot',groupId,id,values:{name:context.slot.name},error:''};render();
  requestAnimationFrame(()=>{$('[data-inline-name]')?.focus({preventScroll:true});});
}
$('#board').addEventListener('input',event=>{
  const input=event.target.closest('[data-inline-name]');if(!input||!inlineEditor)return;
  inlineEditor.values.name=input.value;inlineEditor.error='';input.removeAttribute('aria-invalid');
  $('#quick-status').textContent='미반영 변경 있음 · 상단 반영을 눌러 저장';$('#apply-simulation').disabled=busy||!!adminDropSave?.running||!(adminDraft.dirty||inlineDirty());$('#reset-simulation').disabled=busy||!!adminDropSave?.running||!(adminDraft.dirty||inlineDirty());$('#undo-simulation').disabled=busy||!!adminDropSave?.running||!(adminDraft.history.length||inlineEditor);
});
$('#board').addEventListener('keydown',event=>{
  if(!event.target.closest('[data-inline-name]')||!inlineEditor||event.isComposing||event.keyCode===229)return;
  if(event.key==='Escape'){event.preventDefault();inlineEditor=null;render();}
  else if(event.key==='Enter'){event.preventDefault();if(commitInline())render();}
});
$('#board').addEventListener('focusout',event=>{
  if(event.target.closest('[data-inline-name]')&&inlineEditor&&!busy&&commitInline())render();
});
function showMemberMemo(id){
  if(!admin()||!state||!commitInline())return;
  const member=state.members.find(m=>m.id===id);if(!member)return;
  render();
  const sections=[];
  if(String(member.privateNote||'').trim())sections.push(`<section class="memo-view-section memo-view-private"><b>개별 메모 · 관리자만 확인</b><p>${h(member.privateNote.trim())}</p></section>`);
  if(String(member.note||'').trim())sections.push(`<section class="memo-view-section"><b>희망 메모 · 공개 설정 적용</b><p>${h(member.note.trim())}</p></section>`);
  if(String(member.identityNote||'').trim())sections.push(`<section class="memo-view-section"><b>현재 담당 · 동명이인 확인 (${member.identityStatus==='confirmed'?'확인 완료':'확인 대기'})</b><p>${h(member.identityNote.trim())}</p></section>`);
  openDialog(`${member.displayName||member.name} 선생님 메모`,`<p class="form-help">현재 배치: <b>${h(slotLabel(state.settings,member.placement))}</b></p><div class="memo-view-list">${sections.join('')||'<p class="form-help">작성된 메모가 없습니다.</p>'}</div><div class="dialog-actions"><button type="button" class="button" id="edit-member-from-memo">회원정보 수정</button><button type="button" class="button primary" id="close-member-memo">닫기</button></div>`,{kicker:'선생님 메모'});
  $('#close-member-memo').addEventListener('click',closeDialog);
  $('#edit-member-from-memo').addEventListener('click',()=>showMemberEditor(member.id));
}
function showMemberEditor(id){
  if(!admin()||busy||!commitInline())return;
  const member=state.members.find(m=>m.id===id);if(!member)return;
  render();
  const homonym=isHomonymName(member.name);
  const homonymBox=`<section class="homonym-toggle-box"><div><b>동명이인 표시 설정: <span class="ctx-toggle-pill ${homonym?'on':''}">${homonym?'ON':'OFF'}</span></b><p class="form-help">ON으로 켜면 같은 이름(‘${h(member.name)}’)으로 다른 기기에서 입장할 때 식별 메모를 입력하도록 안내하고 별도 카드로 구분합니다. 중복 정리에서도 제외됩니다.</p></div><button type="button" class="button" id="toggle-homonym-in-editor">${homonym?'동명이인 표시 끄기':'동명이인 표시 켜기'}</button></section>`;
  openDialog('회원정보 수정',`<p class="form-help">${h(member.displayName||member.name)} 선생님의 상세 정보입니다.</p>${homonymBox}${inlineCardHtml(member,state.settings)}`,{kicker:'관리자 전용'});
  content.querySelector('#toggle-homonym-in-editor')?.addEventListener('click',async()=>{if(await toggleHomonymName(member.name))showMemberEditor(member.id);});
  const form=content.querySelector('[data-inline-edit]');
  form.querySelector('[data-inline-cancel]').addEventListener('click',()=>showAdmin('members'));
  form.addEventListener('submit',async event=>{
    event.preventDefault();
    const data=new FormData(form),values={name:String(data.get('name')||''),placement:String(data.get('placement')||''),note:String(data.get('note')||''),identityNote:String(data.get('identityNote')||''),identityReviewed:data.has('identityReviewed'),adminColor:String(data.get('adminColor')||'')};
    if(await mutate('editMember',cardEditPayload(member,values))){showAdmin('members');toast('회원정보에 임시 적용했습니다. 상단 반영을 눌러 저장하세요.');}
  });
}

function renderSharing(){
  $('#admin-panel').innerHTML=sharingFormHtml(state);let revision=state.revision;
  const form=$('#sharing-form'),people=Array.from(form.querySelectorAll('[data-sharing-person]'));
  const update=()=>{const mode=form.querySelector('[name="mode"]:checked')?.value;$('#sharing-members').hidden=mode!=='shared';$('#sharing-count').textContent=`공유 허용 ${form.querySelectorAll('[name="sharedMember"]:checked').length}명`;};
  form.addEventListener('change',update);
  $('#sharing-search').addEventListener('input',event=>{const query=event.target.value.trim().toLocaleLowerCase();people.forEach(person=>person.hidden=!person.dataset.search.includes(query));});
  for(const [selector,checked] of [['#sharing-select',true],['#sharing-clear',false]])$(selector).addEventListener('click',()=>{people.filter(person=>!person.hidden).forEach(person=>person.querySelector('input').checked=checked);update();});
  form.addEventListener('submit',async event=>{
    event.preventDefault();
    const data=new FormData(form),payload={teacherVisibility:data.get('mode'),teacherSharedMemberIds:data.getAll('sharedMember')};
    if(await mutate('saveSharing',payload,{revision})){showAdmin('sharing');toast('교사 공개 설정을 저장했습니다.');}else revision=state?.revision??revision;
  });update();
}

function supportsBoardControls(){return isDemo||state?.schemaVersion>=19;}
function formatPresetLocal(date){return toDatetimeLocalValue(date.toISOString());}
async function showLockSchedule(){
  if(!admin()||busy||!state||!commitInline())return;
  if(!supportsBoardControls()){busy=true;setBusy(true);try{await ensureServerVersion(19);}catch(_){}finally{busy=false;setBusy(false);}if(!admin()||!state)return;}
  const lock=inputLockStatus(state.settings),ready=supportsBoardControls();
  const statusText=lock.reason==='manual'?'현재 상태: 수동 잠금 중 (선생님 입력 차단)':lock.reason==='expired'?`현재 상태: 기한 마감 (${formatDeadline(lock.until)})`:lock.reason==='scheduled'?`현재 상태: 입력 허용 · 기한 ${formatDeadline(lock.until)}까지`:'현재 상태: 입력 허용 (기한 없음)';
  openDialog('잠금·기한 설정',`<p class="form-help"><b>${h(statusText)}</b></p>${ready?'':'<p class="admin-explainer">즉시 저장하려면 최신 Code.gs(API 19)로 교체한 뒤 기존 웹 앱 배포를 새 버전으로 갱신하고 새로고침하세요.</p>'}<form id="lock-schedule-form"><fieldset class="slot-color-picker"><legend>입력 잠금 상태</legend><label class="checkbox-field"><input type="radio" name="accepting" value="open" ${state.settings.accepting!==false?'checked':''}>선생님 입력 허용 (기한 내 자동 운영)</label><label class="checkbox-field"><input type="radio" name="accepting" value="locked" ${state.settings.accepting===false?'checked':''}>지금 바로 잠금 (선생님은 조회만 가능)</label></fieldset><label class="field">입력 마감 기한 (선택)<input id="lock-deadline-input" name="acceptingUntil" type="datetime-local" value="${h(toDatetimeLocalValue(state.settings.acceptingUntil||''))}"></label><div class="deadline-presets"><button type="button" class="button" data-deadline-preset="1h">+1시간</button><button type="button" class="button" data-deadline-preset="today18">오늘 18:00</button><button type="button" class="button" data-deadline-preset="tomorrow18">내일 18:00</button><button type="button" class="button" data-deadline-preset="clear">기한 해제</button></div><p class="form-help">설정한 기한이 지나면 서버와 선생님 보드가 자동으로 입력을 잠급니다. 관리자는 잠금·기한과 관계없이 계속 수정할 수 있습니다. 저장은 즉시 서버에 반영되며 미반영 보드 편집은 그대로 유지됩니다.</p>${errorHtml()}<div class="dialog-actions"><button type="button" id="cancel-lock-schedule" class="button">취소</button><button class="button primary" ${ready?'':'disabled'}>즉시 저장</button></div></form>`,{kicker:'입력 제어'});
  $('#cancel-lock-schedule').onclick=closeDialog;
  content.querySelectorAll('[data-deadline-preset]').forEach(btn=>btn.addEventListener('click',()=>{
    const input=$('#lock-deadline-input'),now=new Date(),preset=btn.dataset.deadlinePreset;
    if(preset==='clear'){input.value='';return;}
    const target=new Date(now);
    if(preset==='1h'){target.setHours(target.getHours()+1,target.getMinutes(),0,0);}
    else if(preset==='today18'){target.setHours(18,0,0,0);}
    else if(preset==='tomorrow18'){target.setDate(target.getDate()+1);target.setHours(18,0,0,0);}
    input.value=formatPresetLocal(target);
  }));
  $('#lock-schedule-form').onsubmit=async event=>{
    event.preventDefault();if(!ready||busy)return;
    const data=new FormData(event.target),accepting=data.get('accepting')!=='locked';
    let acceptingUntil='';
    try{acceptingUntil=fromDatetimeLocalValue(data.get('acceptingUntil'));}catch(error){return formError(error);}
    if(accepting&&acceptingUntil&&Date.parse(acceptingUntil)<=Date.now())return formError(new Error('입력 허용 상태에서는 미래의 마감 기한을 설정하거나 기한을 해제해 주세요.'));
    const token=auth.token,model=adminDraft;busy=true;setBusy(true);
    try{
      const updated=await request('saveBoardControls',{token,accepting,acceptingUntil});
      if(auth?.token!==token||adminDraft!==model)return;
      model.applyBoardControls(updated);state=model.state;boardUpdates.publish(updated);adminCadence.activity();
      dialog.close();render();
      toast(!accepting?'선생님 입력을 즉시 잠갔습니다.':acceptingUntil?`입력 기한을 ${formatDeadline(acceptingUntil)}까지로 저장했습니다.`:'입력 잠금과 기한을 해제했습니다.');
    }catch(error){formError(error);}finally{busy=false;setBusy(false);render();}
  };
}
async function showNoticeEditor(){
  if(!admin()||busy||!state||!commitInline())return;
  if(!supportsBoardControls()){busy=true;setBusy(true);try{await ensureServerVersion(19);}catch(_){}finally{busy=false;setBusy(false);}if(!admin()||!state)return;}
  const ready=supportsBoardControls(),initial=String(state.settings.notice||'');
  openDialog('선생님 공지사항',`<p class="form-help">저장한 공지사항은 선생님 보드 상단에 바로 표시됩니다. 내용을 비우고 저장하면 공지가 숨겨집니다.</p>${ready?'':'<p class="admin-explainer">즉시 저장하려면 최신 Code.gs(API 19)로 교체한 뒤 기존 웹 앱 배포를 새 버전으로 갱신하고 새로고침하세요.</p>'}<form id="notice-form"><label class="field">공지 내용 (최대 1,000자)<textarea id="notice-input" name="notice" maxlength="1000" rows="5" placeholder="예: 12월 26일(금) 오후 6시까지 희망 자리를 입력해 주세요. 동명이인은 이름 뒤에 A/B를 붙여 입장해 주세요.">${h(initial)}</textarea></label><p id="notice-counter" class="notice-counter">${initial.length} / 1,000자</p><p class="form-help">공지사항 저장은 즉시 서버에 반영되며, 미반영 보드 편집은 그대로 유지됩니다.</p>${errorHtml()}<div class="dialog-actions"><button type="button" id="clear-notice" class="button" ${ready?'':'disabled'}>공지 지우기</button><button type="button" id="cancel-notice" class="button">취소</button><button class="button primary" ${ready?'':'disabled'}>즉시 저장</button></div></form>`,{kicker:'공지 관리'});
  const input=$('#notice-input'),counter=$('#notice-counter');
  const updateCount=()=>{if(counter&&input)counter.textContent=`${input.value.length} / 1,000자`;};
  input?.addEventListener('input',updateCount);
  $('#cancel-notice').onclick=closeDialog;
  async function saveNotice(noticeText){
    if(!ready||busy)return;
    const trimmed=String(noticeText||'').trim();
    if(trimmed.length>1000)return formError(new Error('공지사항은 1,000자 이내로 입력하세요.'));
    const token=auth.token,model=adminDraft;busy=true;setBusy(true);
    try{
      const updated=await request('saveBoardControls',{token,notice:trimmed});
      if(auth?.token!==token||adminDraft!==model)return;
      model.applyBoardControls(updated);state=model.state;boardUpdates.publish(updated);adminCadence.activity();
      dialog.close();render();
      toast(trimmed?'공지사항을 저장했습니다. 선생님 보드 상단에 표시됩니다.':'공지사항을 숨겼습니다.');
    }catch(error){formError(error);}finally{busy=false;setBusy(false);render();}
  }
  $('#clear-notice').onclick=()=>saveNotice('');
  $('#notice-form').onsubmit=event=>{event.preventDefault();return saveNotice(new FormData(event.target).get('notice'));};
}
function renderSettings(){
  const draft=copy(state.settings),revision=state.revision;
  $('#admin-panel').innerHTML=`<form id="settings-form"><div class="inline-fields"><label class="field">보드 이름<input id="setting-title" maxlength="60" required value="${h(draft.title)}"></label><label class="field" style="max-width:150px">학년도<input id="setting-year" type="number" min="2000" max="2200" required value="${draft.year}"></label></div><label class="checkbox-field"><input id="setting-accepting" type="checkbox" ${draft.accepting?'checked':''}>선생님 희망 입력 허용</label><p class="admin-explainer">체크를 해제하면 교사의 신규 입장·카드 이동·메모 수정을 마감합니다. 관리자는 계속 배치를 수정할 수 있습니다. 즉시 잠금·마감 기한과 공지사항은 <button type="button" class="text-button" id="open-lock-schedule">잠금·기한 설정</button> · <button type="button" class="text-button" id="open-notice-editor">공지사항 작성</button>에서 바로 저장할 수 있습니다.</p><p class="admin-explainer">교사 보드의 공개 범위와 공유할 선생님은 <button type="button" class="text-button" id="open-sharing-settings">교사 공개 설정</button>에서 관리합니다.</p><div class="section-title"><h3>${hasGradePools(draft)?'학년별 정원':'학년별 반 수'}</h3><button type="button" class="button" id="add-grade">학년 추가</button></div><p class="row-labels">${hasGradePools(draft)?'학년과 부장 정원은 아래 각 보드에서 수정합니다.':'학년명 / 반 수'}</p>${draft.grades.length?'<button type="button" id="convert-grade-pools" class="button">학년별 정원 + 부장 1명으로 전환</button>':''}<div id="grade-rows"></div><div class="section-title"><h3>${hasGradePools(draft)?'학년·학년부장·교무실 정원':'교무실'} <span id="office-total"></span></h3><button type="button" class="button" id="add-office">교무실 추가</button></div><p class="form-help">${hasGradePools(draft)?'학년에도 직급별 이름과 정원을 추가할 수 있습니다. 학년부장은 별도 1명으로 고정합니다.':'교무실을 추가하고, 직급별 정원을 설정하세요. 정원의 합이 교무실 근무 인원입니다.'}</p><div id="office-rows"></div>${errorHtml()}<div class="dialog-actions"><button class="button primary">자리 구성 임시 적용</button></div></form>`;
  content.querySelector('#convert-grade-pools')?.addEventListener('click',showGradePoolConversion);
  $('#open-sharing-settings').addEventListener('click',event=>{event.stopPropagation();showAdmin('sharing');});
  content.querySelector('#open-lock-schedule')?.addEventListener('click',event=>{event.stopPropagation();showLockSchedule();});
  content.querySelector('#open-notice-editor')?.addEventListener('click',event=>{event.stopPropagation();showNoticeEditor();});
  function drawRows(){
    $('#grade-rows').innerHTML=draft.grades.map((g,i)=>`<div class="grade-row"><input aria-label="${i+1}번째 학년명" data-grade-name="${i}" value="${h(g.name)}" maxlength="20" required><input aria-label="${h(g.name)} 반 수" data-grade-count="${i}" type="number" min="1" max="30" value="${g.classes}" required><button type="button" class="icon-button" data-remove-grade="${i}" aria-label="${h(g.name)} 삭제">×</button></div>`).join('');
    $('#office-total').textContent=`${draft.offices.length}개`;
    $('#office-rows').innerHTML=draft.offices.map((o,i)=>`<div class="office-editor"><div class="office-title"><input aria-label="${i+1}번째 교무실명" data-office-name="${i}" value="${h(o.name)}" maxlength="30" required><button type="button" class="button" data-remove-office="${i}">${gradePoolKind(o)?'보드 삭제':'교무실 삭제'}</button></div><p class="row-labels">직급명 / 정원 (명)</p>${o.roles.map((r,j)=>`<div class="role-row"><input aria-label="직급명" data-role-name="${i},${j}" value="${h(r.name)}" maxlength="30" required><input aria-label="${h(r.name)} 정원" data-role-count="${i},${j}" type="number" min="1" max="${gradePoolKind(o)==='head'?1:100}" value="${r.capacity}" ${gradePoolKind(o)==='head'?'readonly':''} required><button type="button" class="icon-button" data-remove-role="${i},${j}" aria-label="${h(r.name)} 직급 삭제">×</button></div>`).join('')}${gradePoolKind(o)==='head'?'':`<button type="button" class="text-button" data-add-role="${i}" style="margin-top:12px">직급 추가</button>`}</div>`).join('');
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
    if(button.id==='add-grade'){if(hasGradePools(draft)){if(draft.offices.length+2>20)return toast('보드 수 한도를 확인하세요.',true);let n=1;while(draft.offices.some(o=>o.name===n+'학년'))n++;draft.offices.push(...gradePoolPair(n+'학년',7));if(draft.boardOrder)draft.boardOrder=boardOrder(draft);drawRows();return;}if(draft.grades.length>=12)return toast('학년은 최대 12개입니다.',true);draft.grades.push({id:uid('g'),name:`${draft.grades.length+1}학년`,classes:3});}
    else if(button.id==='add-office'){if(draft.offices.length>=20)return toast('교무실은 최대 20개입니다.',true);draft.offices.push({id:uid('o'),name:'새 교무실',roles:[{id:uid('r'),name:'교과전담',capacity:1}]});}
    else if(button.dataset.removeGrade!==undefined)draft.grades.splice(+button.dataset.removeGrade,1);
    else if(button.dataset.removeOffice!==undefined)draft.offices.splice(+button.dataset.removeOffice,1);
    else if(button.dataset.addRole!==undefined){const office=draft.offices[+button.dataset.addRole];if(gradePoolKind(office)==='head')return toast('학년부장은 1명으로 유지합니다.',true);if(office.roles.length>=30)return toast('직급은 교무실당 최대 30개입니다.',true);office.roles.push({id:uid('r'),name:'새 직급',capacity:1});}
    else if(button.dataset.removeRole!==undefined){const [i,j]=button.dataset.removeRole.split(',').map(Number);if(draft.offices[i].roles.length===1)return toast('교무실에 직급이 하나 이상 있어야 합니다.',true);draft.offices[i].roles.splice(j,1);}
    drawRows();
  });
  $('#settings-form').addEventListener('submit',async event=>{event.preventDefault();syncRows();draft.title=$('#setting-title').value.trim();draft.year=Number($('#setting-year').value);draft.accepting=$('#setting-accepting').checked;try{for(const board of draft.offices)if(gradePoolKind(board)==='head'&&board.roles[0].capacity!==1)throw new Error('학년부장 정원은 1명입니다.');draft.grades=draft.grades.map(g=>resizeGrade(g,g.classes));if(draft.boardOrder)draft.boardOrder=boardOrder(draft);}catch(error){return formError(error);}if(await saveBoardSettings(draft,revision)){showAdmin('settings');toast('자리 구성을 저장했습니다.');}});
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

$('#invite-teachers-button').addEventListener('click',showTeacherInvite);
$('#lock-schedule-button').addEventListener('click',showLockSchedule);
$('#notice-button').addEventListener('click',showNoticeEditor);
$('#edit-notice-inline').addEventListener('click',showNoticeEditor);
$('#admin-button').addEventListener('click',()=>{if(commitInline()){render();showAdmin('settings');}});
$('#edit-members-button').addEventListener('click',()=>{if(commitInline()){render();showAdmin('members');}});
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
function searchChanged(event){clearTimeout(searchTimer);if(composingSearch||event.isComposing)return;searchTimer=setTimeout(()=>{search=$('#search').value.trim();render();},80);}
$('#search').addEventListener('input',searchChanged);
$('#search').addEventListener('compositionstart',()=>{composingSearch=true;clearTimeout(searchTimer);});
$('#search').addEventListener('compositionend',event=>{composingSearch=false;searchChanged(event);});
document.querySelectorAll('[data-filter]').forEach(el=>el.addEventListener('click',()=>{filter=el.dataset.filter;document.querySelectorAll('[data-filter]').forEach(tab=>tab.classList.toggle('active',tab===el));render();}));
// 드롭 이동은 자동 저장하며 나머지 편집은 수동 반영합니다. 서버 변경은 백그라운드 조회로 병합합니다.
document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible')scheduleAdminPoll(200);});
window.addEventListener('online',()=>scheduleAdminPoll(200));
window.addEventListener('focus',()=>scheduleAdminPoll(200));
dialog.addEventListener('close',()=>{serverTestPanel.stop();scheduleAdminPoll(200);});
window.addEventListener('beforeunload',event=>{if(serverTestPanel.running||adminDraft?.dirty||inlineDirty()||busy||adminDropSave?.pending||adminDropSave?.running){event.preventDefault();event.returnValue='';}});

async function init(){
  if(isDemo&&!auth){try{saveAuth(await request('login',{role:'admin',password:'demo-admin-2027'}));}catch(error){toast(error.message,true);}}
  render();if(auth&&!state)await refresh(true);else if(!auth)showLogin();
}
init();
