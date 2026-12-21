import {LiveCadence} from './live-cadence.mjs';
import {createTeacherLayers} from './teacher-layers.mjs';
import {createBoardUpdates} from './board-updates.mjs';
import {createSchoolEntry} from './school-entry.mjs';
import {initialTeacherLayout} from './teacher-layout.mjs';
import {createTouchCardDrag} from './touch-card-drag.mjs';
import {createControlMenu} from './control-menu.mjs';
import {createBoardZoom} from './board-zoom.mjs';
import {teacherInvite} from './school-links.mjs';
import {createScreenFit} from './screen-fit.mjs';
import {createDragScroll} from './drag-scroll.mjs';
import {TeacherLiveDraft} from './teacher-live-draft.mjs';
import {TeacherAutosave} from './teacher-autosave.mjs';
import {saveStatus} from './save-status.mjs';
import {createTeacherTransport} from './teacher-transport.mjs';
import {request,isDemo} from './api.mjs';
import {entryIdentity,identityForMember,rememberEntry,rememberedIdentity,forgetAutoEntry,normalizeTeacherName,browserIdentityKey} from './teacher-entry.mjs';
import {groups,escapeHtml as h,inputLockStatus,isInputOpen,formatDeadline} from './core.mjs';
import {ownPlacementLabel,visibilityLabels,slotOccupancy} from './teacher-board.mjs';
const $=s=>document.querySelector(s),dialog=$('#dialog');
const layers=createTeacherLayers($('#board'));let gestureActive=false;
const invite=teacherInvite(location.hash),scope=invite?.schoolId||'legacy';const inviteReady=!!invite||isDemo;
const sessionKey=`jarimoeum-teacher-session-v2-${isDemo?'demo':'live'}-${scope}`,identityKey=`jarimoeum-entry-v1-${isDemo?'demo':'live'}-${scope}`,browserKeyName=`jarimoeum-browser-v1-${isDemo?'demo':'live'}-${scope}`;
const storage={getItem:k=>{try{return localStorage.getItem(k);}catch(_){return null;}},setItem:(k,v)=>{try{localStorage.setItem(k,v);}catch(_){}}};
const browserKey=()=>browserIdentityKey(storage,browserKeyName);
const screenFit=createScreenFit($('#board'),$('#board-viewport'),$('#screen-fit-status'),{canLayout:()=>!gestureActive}),dragScroll=createDragScroll($('#board'));
const controlMenu=createControlMenu($('#control-menu'),$('#control-toggle'),$('#control-close'));
const boardZoom=createBoardZoom($('#board'),$('#board-viewport'),{schedule:screenFit.schedule,storageKey:`jarimoeum-zoom-teacher-${scope}`});
const mobileView=window.matchMedia?.('(max-width: 1024px), (pointer: coarse)')?.matches===true;
const layoutKey=mobileView?'jarimoeum-teacher-layout-mobile-v1':'jarimoeum-teacher-layout',savedLayout=storage.getItem(layoutKey);
let layout=initialTeacherLayout(savedLayout,mobileView);if(mobileView&&!['fit','screen'].includes(savedLayout))boardZoom.set(1);
const touchDrag=createTouchCardDrag($('#board'),$('#board-viewport'),{canDrag:()=>!!draft&&isInputOpen(state?.settings),onDrop:move,onStart:()=>{gestureActive=true;autosave?.pause();},onFinish:finishGesture});
let draft=null,autosave=null,pollTimer=0,statusTimer=0,deadlineTimer=0,lastNoticeText='',noticeExpanded=true;const cadence=new LiveCadence();
const teacherRequest=createTeacherTransport({apiUrl:isDemo?'':window.APP_CONFIG.apiUrl,fallback:request});
const boardUpdates=createBoardUpdates({storage,onChange:hint=>{if(draft&&(hint.schoolId||'legacy')===scope&&hint.revision>draft.server.revision){cadence.activity();schedulePoll(200);}}});
const schoolEntry=createSchoolEntry({invite,storage,identityKey,legacyKeys:[`jarimoeum-entry-v1-${isDemo?'demo':'live'}`,`jarimoeum-entry-v1-${isDemo?'demo':'live'}-legacy`],request:teacherRequest});
const outboxStorage={getItem:k=>localStorage.getItem(k),setItem:(k,v)=>localStorage.setItem(k,v),removeItem:k=>localStorage.removeItem(k)};
let auth=null,state=null,entering=false,restoring=false,reading=false,uncertain=false,epoch=0,message='',font=110,toastTimer,lastFitKey='';
try{const saved=JSON.parse(sessionStorage.getItem(sessionKey));if(saved?.session?.role==='teacher'&&(saved.session.schoolId||'legacy')===scope&&(!saved.session.expiresAt||saved.session.expiresAt>Date.now()))auth=saved;const value=Number(storage.getItem('jarimoeum-teacher-font'));if(value>=100&&value<=160)font=value;}catch(_){}
function toast(text){$('#toast').textContent=text;$('#toast').hidden=false;clearTimeout(toastTimer);toastTimer=setTimeout(()=>$('#toast').hidden=true,6500);}
function clearAuth(){clearTimeout(statusTimer);clearTimeout(deadlineTimer);deadlineTimer=0;lastNoticeText='';noticeExpanded=true;autosave?.dispose();autosave=null;auth=null;state=null;draft=null;gestureActive=false;dragging=false;lastFitKey='';touchDrag.cancel();layers.clear();clearTimeout(pollTimer);epoch++;uncertain=false;try{sessionStorage.removeItem(sessionKey);}catch(_){}dialog.close();render();}
function installDraft(initial){
  if(initial.school?.name)$('#entry-title').textContent=initial.school.name+' · 선생님 입장';
  autosave?.dispose();const model=new TeacherLiveDraft(initial,auth.session.memberId,sendDraft);draft=model;
  autosave=new TeacherAutosave(model,{storage:outboxStorage,key:`jarimoeum-teacher-outbox-v1-${isDemo?'demo':'live'}-${scope}-${model.memberId}`,onStatus:()=>{if(draft===model)updateStatus();},onSaved:()=>{if(draft===model)boardUpdates.publish({...model.server,revision:Math.max(model.server.revision,model.ackRevision||0)});},onState:()=>{if(draft===model)queueRender();},onBackground:()=>{if(draft===model)queueRender();}});state=model.state;
  if(model.needsSync)autosave.changed(500);schedulePoll();
}
function queueRender(){if(gestureActive){render({actor:false});return;}render();}
function finishGesture(){if(touchDrag.engaged||dragging){gestureActive=true;return;}gestureActive=false;autosave?.resume();if(draft){render();screenFit.schedule();}}
function schedulePoll(delay=cadence.delay()){
  clearTimeout(pollTimer);if(!auth||!autosave)return;
  delay=Math.max(delay,cadence.minimumWait());
  pollTimer=setTimeout(async()=>{const started=Date.now();
    if(document.visibilityState==='hidden'||globalThis.navigator?.onLine===false){schedulePoll(45000);return;}
    if(!draft.pending&&!autosave?.status.saving){try{const model=draft,changed=await autosave.poll({background:true});if(draft!==model)return;cadence.record({changed,latency:Date.now()-started,pollAfterMs:draft.pollAfterMs});}catch(_){cadence.record({failed:true});}}
    schedulePoll();
  },delay);pollTimer?.unref?.();
}
function changed(delay=450){message='';uncertain=false;cadence.activity();autosave?.changed(delay);updateStatus();schedulePoll();}
function releasePanel(){const panel=$('#dialog-body [data-teacher-panel]');if(panel)$('#teacher-panel-store').append(panel);}
function open(title,body){touchDrag.cancel();controlMenu.close();releasePanel();$('#dialog-title').textContent=title;$('#dialog-body').innerHTML=body;if(!dialog.open)dialog.showModal();$('#dialog-title').focus({preventScroll:true});}
function openPanel(title,id){open(title,'');$('#dialog-body').append($('#'+id));}
dialog.addEventListener('close',releasePanel);
function updateStatus(){
  if(!draft)return;const status=autosave?.status||{},pending=draft.needsSync,busy=!!status.saving,error=status.error;
  const presentation=saveStatus({...status,pending});clearTimeout(statusTimer);if((busy||status.retrying)&&!status.paused){statusTimer=setTimeout(updateStatus,1000);statusTimer?.unref?.();}
  $('#draft-status').textContent=presentation.label;$('#draft-status').classList.toggle('pending',pending||!!error);$('#draft-status').dataset.status=presentation.tone;layers.card?.setAttribute('data-save-state',presentation.tone);layers.card?.setAttribute('aria-describedby','draft-status');
  $('#menu-state').textContent=presentation.label;$('#save-status').textContent=presentation.message;$('#save-status').classList.toggle('failed',presentation.tone==='error');
  const previousQuick=$('#quick-status').textContent;$('#quick-status').textContent=status.storageFailed&&pending?'임시 보관 불가 · 이 화면을 닫기 전 저장을 확인하세요.':error||status.offline||status.slow?presentation.message:'';$('#quick-status').dataset.status=error?'error':pending?'pending':'saved';
  if(layers.unavailable){$('#quick-status').textContent='자리 구성이 바뀌어 내 카드를 고민 중에 임시 표시했습니다. 위치를 다시 골라 주세요.';$('#quick-status').dataset.status='error';}
  controlMenu.update({ready:true,pending,saving:busy,error:!!error});$('#reset-draft').disabled=!draft.history.length||!isInputOpen(state.settings);$('#save-confirm').disabled=busy||status.retrying||error?.code==='CONFLICT';$('#resolve-conflict').hidden=!error||!['CONFLICT','CLOSED','VALIDATION'].includes(error.code);
  $('#save-confirm').textContent=error?'다시 저장 시도':'지금 저장·최신자료 받기';$('#conflict-review').hidden=!error||!['CONFLICT','CLOSED','VALIDATION'].includes(error.code);$('#saved-position').textContent='마지막 저장 위치: '+ownPlacementLabel(draft.server,draft.memberId);
  $('#refresh-list').setAttribute('aria-busy',String(reading||!!status.reading));$('#refresh-list').disabled=reading;if(previousQuick!==$('#quick-status').textContent)screenFit.schedule();
}
function formatOwnMeta(own){
  const parts=[];
  if(own?.updatedAt){
    const date=new Date(own.updatedAt);
    if(!Number.isNaN(date.getTime()))parts.push('마지막 수정 '+date.toLocaleString('ko-KR',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit'}));
  }
  const deviceCount=Number(own?.deviceCount)||0;
  if(deviceCount>0)parts.push(`연결 기기 ${deviceCount}대`);
  return parts.join(' · ');
}
function render({actor=true}={}){
  if(draft)state=draft.state;const ready=!!state&&!!auth;document.body.classList.toggle('board-ready',ready);controlMenu.update({ready,pending:!!draft?.needsSync,saving:!!autosave?.status.saving,error:!!autosave?.status.error});$('#entry').hidden=ready;$('#workspace').hidden=!ready;$('#account').hidden=!ready;$('#logout').hidden=!ready;
  document.documentElement.style.setProperty('--font-scale',font/100);$('#board').style.setProperty('--board-column-width',`${Math.max(160,Math.round(160*font/110))}px`);$('#font-down').disabled=font<=100;$('#font-up').disabled=font>=160;$('#board').dataset.layout=ready?layout:'fit';$('#teacher-layout').value=layout;const fitKey=`${ready}|${layout}|${font}`;if(fitKey!==lastFitKey){lastFitKey=fitKey;screenFit.schedule();}$('#entry-form').hidden=!inviteReady||restoring;if(!ready)return;
  const own=draft.own;if(!own){clearAuth();return;}
  const lock=inputLockStatus(state.settings),openInput=lock.open;
  clearTimeout(deadlineTimer);deadlineTimer=0;
  if(openInput&&lock.until){const remain=Date.parse(lock.until)-Date.now();if(remain>0){deadlineTimer=setTimeout(()=>{touchDrag.cancel();dragging=false;render();},Math.min(remain,2147483000));deadlineTimer?.unref?.();}}
  const notice=String(state.settings.notice||'').trim(),noticeEl=$('#teacher-notice'),noticeBody=$('#teacher-notice-body'),noticeToggle=$('#teacher-notice-toggle'),bannerEl=$('#deadline-banner');
  const prevBannerSig=`${noticeEl.hidden}|${noticeBody.textContent}|${bannerEl.hidden}|${bannerEl.textContent}`;
  if(notice!==lastNoticeText){lastNoticeText=notice;noticeExpanded=true;}
  noticeEl.hidden=!notice;noticeBody.textContent=notice;
  const collapsible=notice.length>110||notice.split('\n').length>=3;
  noticeToggle.hidden=!collapsible;noticeToggle.textContent=noticeExpanded?'접기':'펼치기';noticeToggle.setAttribute('aria-expanded',String(noticeExpanded));
  noticeEl.classList.toggle('collapsed',collapsible&&!noticeExpanded);
  if(lock.reason==='manual'){bannerEl.hidden=false;bannerEl.textContent='관리자가 입력을 잠갔습니다. 현재 배치 확인만 가능합니다.';bannerEl.classList.add('locked');}
  else if(lock.reason==='expired'){bannerEl.hidden=false;bannerEl.textContent=`입력 기한(${formatDeadline(lock.until)})이 마감되어 잠겼습니다.`;bannerEl.classList.add('locked');}
  else if(lock.reason==='scheduled'){bannerEl.hidden=false;bannerEl.textContent=`입력 마감 기한: ${formatDeadline(lock.until)}까지`;bannerEl.classList.remove('locked');}
  else{bannerEl.hidden=true;bannerEl.textContent='';bannerEl.classList.remove('locked');}
  const nextBannerSig=`${noticeEl.hidden}|${noticeBody.textContent}|${bannerEl.hidden}|${bannerEl.textContent}`;
  if(prevBannerSig!==nextBannerSig)screenFit.schedule();
  $('#title').textContent=`${state.settings.year} ${state.settings.title}`;$('#title').title=`${state.settings.year} ${state.settings.title}`;$('#my-name').textContent=own.displayName||own.name;$('#my-position').textContent=ownPlacementLabel(state,own.id);const metaEl=$('#my-meta');if(metaEl)metaEl.textContent=formatOwnMeta(draft.saved||own);$('#visibility').textContent=visibilityLabels[state.visibility]||visibilityLabels.own;
  $('#help').textContent=openInput?'정원이 차도 중복 신청할 수 있습니다. 현황은 백그라운드에서 주기적으로 갱신됩니다.':lock.reason==='expired'?'입력 기한이 마감되었습니다.':'희망 입력이 잠겼습니다.';$('#choose').disabled=!openInput;for(const id of ['account','logout','refresh','find-me','view-button','apply'])$('#'+id).disabled=false;
  for(const [selector,key] of [['#private-memo','privateNote'],['#public-memo','note'],['#identity-memo','identityNote']]){const field=$(selector);field.disabled=!openInput;if(document.activeElement!==field)field.value=own[key]||'';}$('#identity-field').hidden=!(own.identityNote||own.sameNameCount>1);if(layers.renderBackground(state,own.id,{gesture:gestureActive}))screenFit.schedule();if(actor&&!gestureActive&&layers.renderActor(state,own.id))screenFit.schedule();updateStatus();
}
function requireServer(result){if(!(result?.schemaVersion>=5))throw new Error('교사 전용 화면을 사용하려면 관리자가 최신 Code.gs를 적용하고 기존 배포를 새 버전으로 갱신해야 합니다.');}
function acceptEntry(result,identity,name){
  requireServer(result.state);epoch++;auth={token:result.token,session:result.session};state=result.state;installDraft(state);
  try{sessionStorage.setItem(sessionKey,JSON.stringify(auth));}catch(_){}
  rememberEntry(name,identity,state.members.find(m=>m.id===auth.session.memberId),storage,identityKey);
}
async function resumeRemembered(identity){
  if(!identity)return false;
  const result=await teacherRequest('teacherResume',{...invite,name:identity.name,deviceKey:identity.key,browserKey:browserKey()});
  if(result.requiresIdentityNote||result.session?.memberId!==identity.memberId)throw Object.assign(new Error('이름을 확인하고 다시 입장해 주세요.'),{code:'AUTH'});
  acceptEntry(result,identity,identity.name);return true;
}
async function restoreSession(){
  try{const result=await teacherRequest('getState',{token:auth.token,...(invite?{schoolId:invite.schoolId}:{}),fresh:true});requireServer(result);installDraft(result);}
  catch(error){const identity=rememberedIdentity(storage,identityKey);if(error.code!=='UNAUTHORIZED'||!identity||identity.memberId!==auth?.session.memberId)throw error;await resumeRemembered(identity);}
}
async function enter(name,identity=null,note=''){
  if(entering||restoring||!inviteReady)return;entering=true;epoch++;let pending;const error=$('#dialog-body .form-error')||$('#entry-form .form-error');error.textContent='';
  $('#entry-form').querySelectorAll('input,button').forEach(el=>el.disabled=true);$('#dialog-body').querySelectorAll('input,textarea,button').forEach(el=>el.disabled=true);
  try{
    if(!identity)await schoolEntry.prepareIdentity();
    pending=identity||entryIdentity(name,storage,identityKey);const result=await teacherRequest('teacherEntry',{...invite,name:normalizeTeacherName(name),deviceKey:pending.key,browserKey:browserKey(),...(note?{identityNote:note}:{})});
    if(result.requiresIdentityNote){showDuplicate(name,pending,result.message);return;}
    acceptEntry(result,pending,name);dialog.close();message='이름으로 입장했습니다.';render();
  }catch(cause){error.textContent=cause.message;}
  finally{entering=false;$('#entry-form').querySelectorAll('input,button').forEach(el=>el.disabled=false);$('#dialog-body').querySelectorAll('input,textarea,button').forEach(el=>el.disabled=false);}
}
function showDuplicate(name,identity,text){
  open('동명이인 확인 메모',`<p class="form-help">${h(text)}</p><p class="form-help">다른 기기에서 다시 입장한 경우도 현재 담당을 남겨 주세요. 기존 카드와 배치는 보존됩니다.</p><form id="duplicate-form"><label class="field">현재 맡은 학년·반 또는 직급<textarea name="note" maxlength="100" placeholder="예: 현재 3학년 2반 담임 / 연구부장" required></textarea></label><p class="form-error" role="alert"></p><button class="button primary full">메모를 남기고 입장</button></form>`);
  $('#duplicate-form').onsubmit=e=>{e.preventDefault();const note=new FormData(e.target).get('note').trim();if(note)enter(name,identity,note);};
}
async function sendDraft(action,payload){
  const token=auth?.token,model=draft;try{return await teacherRequest(action,{...payload,token});}catch(error){if(error.code!=='UNAUTHORIZED'||!model||auth?.token!==token)throw error;const identity=identityForMember(model.own.name,model.memberId,storage,identityKey),renewed=await teacherRequest('teacherResume',{...invite,name:model.own.name,deviceKey:identity.key,browserKey:browserKey()});if(renewed.requiresIdentityNote||renewed.session?.memberId!==model.memberId){const e=new Error('이름으로 다시 입장해 주세요. 저장 대기 내용은 이 기기에 보관했습니다.');e.code='AUTH';throw e;}auth={token:renewed.token,session:renewed.session};try{sessionStorage.setItem(sessionKey,JSON.stringify(auth));}catch(_){}return teacherRequest(action,{...payload,token:auth.token});}
}
async function refresh(quiet=false){
  if(!auth||reading||dragging||touchDrag.active)return;reading=true;updateStatus();try{if(!draft)await restoreSession();else await autosave.refresh();message='목록을 새로고침했습니다.';if(!quiet)toast(message);queueRender();}catch(error){if(!draft){clearAuth();$('#entry-form .form-error').textContent=error.message;}else{message=error.message;toast(error.message,true);updateStatus();}}finally{reading=false;if(draft)updateStatus();}
}
function renderActorOnly(){if(!draft)return;state=draft.state;const own=draft.own;if(!layers.hasDock(own.placement)){render();return;}$('#my-name').textContent=own.displayName||own.name;$('#my-position').textContent=ownPlacementLabel(state,own.id);const metaEl=$('#my-meta');if(metaEl)metaEl.textContent=formatOwnMeta(draft.saved||own);if(layers.renderActor(state,own.id))screenFit.schedule();updateStatus();}
function move(placement){if(!draft||!isInputOpen(draft.state.settings))return;if(!groups(draft.state.settings).some(group=>group.slots.some(slot=>slot.id===(placement||'')))){toast('자리 구성이 바뀌었습니다. 최신 보드에서 다시 선택해 주세요.');return;}if(draft.move(placement)){epoch++;dialog.close();changed(0);renderActorOnly();autosave?.flush().catch(()=>{});}}
async function apply(){
  if(!autosave)return;try{await autosave.drain({retry:true,force:true});await autosave.refresh();toast('자동 저장 완료 · 최신자료를 확인했습니다.');queueRender();}catch(error){toast(error.message,true);updateStatus();}
}
async function reviewConflict(){
  if(!draft||draft.pending)return;
  try{const latest=await draft.latest(),server=latest.members.find(m=>m.id===draft.memberId),labels={placement:'희망 위치',note:'희망 메모',privateNote:'개별 메모',identityNote:'현재 담당'};
    const rows=Object.keys(draft.changes).map(key=>{const a=key==='placement'?ownPlacementLabel(latest,draft.memberId):server[key]||'없음',b=key==='placement'?ownPlacementLabel(state,draft.memberId):draft.own[key]||'없음';return `<section class="sync-compare"><b>${h(labels[key])}</b><div><span>서버</span><p>${h(a)}</p></div><div><span>내 화면</span><p>${h(b)}</p></div></section>`;}).join('');
    open('저장 내용 확인',`<p class="form-help">${isInputOpen(latest.settings)?'다른 화면에서 변경된 내용을 확인한 뒤 선택하세요.':'현재 희망 입력이 마감되었습니다. 대기 내용은 이 기기에 보관됩니다.'}</p>${rows}<div class="dialog-actions"><button id="use-server" class="button">서버 내용 적용</button><button id="keep-local" class="button primary" ${isInputOpen(latest.settings)?'':'disabled'}>내 변경으로 다시 저장</button></div>`);
    $('#use-server').onclick=()=>{autosave.resolved(latest,false);dialog.close();};$('#keep-local').onclick=()=>{autosave.resolved(latest,true);dialog.close();};
  }catch(error){toast(error.message,true);}
}
async function logout(){if(!auth||entering)return;controlMenu.close();const finish=()=>{const token=auth?.token;forgetAutoEntry(storage,identityKey);clearAuth();if(token)teacherRequest('logout',{token}).catch(()=>{});};try{await autosave?.drain();finish();}catch(error){open('저장 대기 중',`<p class="form-help">${h(error.message)}<br>${autosave?.status.storageFailed?'임시 보관이 불가능하여 나가면 대기 내용을 잃을 수 있습니다.':'저장 대기 내용은 이 기기에 임시 보관됩니다.'}</p><div class="dialog-actions"><button id="stay-editing" class="button primary">계속 편집</button><button id="leave-pending" class="button">${autosave?.status.storageFailed?'저장 없이 나가기':'보관 후 나가기'}</button></div>`);$('#stay-editing').onclick=()=>dialog.close();$('#leave-pending').onclick=finish;}}
function choose(){
  if(!state)return;const own=draft.own,allGroups=groups(state.settings),group=allGroups.find(g=>g.slots.some(slot=>slot.id===(own.placement||'')))||allGroups[0];
  open('위치선택',`<form id="move-form"><label class="field">학년·교무실<select id="position-group">${allGroups.map(g=>`<option value="${h(g.id)}" ${g.id===group.id?'selected':''}>${h(g.name)}</option>`).join('')}</select></label><label class="field">반·직급<select name="placement"></select></label><p class="form-help">정원이 차도 중복 신청할 수 있습니다.</p><button class="button primary full" ${isInputOpen(state.settings)?'':'disabled'}>위치 적용</button></form>`);
  const draw=()=>{const g=allGroups.find(g=>g.id===$('#position-group').value);$('#move-form [name="placement"]').innerHTML=g.slots.map(slot=>{const stats=slotOccupancy(state,slot);return `<option value="${h(slot.id)}" ${(own.placement||'')===slot.id?'selected':''}>${h(slot.name+(stats?' · '+stats.total+(slot.capacity===null?'명':'/'+slot.capacity+'명'):''))}</option>`;}).join('');};
  $('#position-group').onchange=draw;draw();$('#move-form').onsubmit=e=>{e.preventDefault();move(new FormData(e.target).get('placement'));};
}
function editMemo(key,input){if(!draft)return;if(draft.edit({[key]:input.value})){epoch++;changed(800);}}
for(const [id,key] of [['private-memo','privateNote'],['public-memo','note'],['identity-memo','identityNote']])$('#'+id).addEventListener('input',e=>editMemo(key,e.target));
$('#teacher-layout').onchange=e=>{layout=e.target.value;if(layout==='screen')boardZoom.set(1);storage.setItem(layoutKey,layout);render();};
$('#entry-form').onsubmit=e=>{e.preventDefault();enter(new FormData(e.target).get('name'));};
$('#teacher-notice-toggle').onclick=()=>{noticeExpanded=!noticeExpanded;render();screenFit.schedule();};
$('#choose').onclick=choose;$('#apply').onclick=()=>{if(draft)openPanel('자동 저장 상태','save-panel');};$('#save-confirm').onclick=apply;$('#compare-latest').onclick=reviewConflict;$('#resolve-conflict').onclick=reviewConflict;
function refreshList(){return refresh();}$('#refresh').onclick=refreshList;$('#refresh-list').onclick=refreshList;
$('#reset-draft').onclick=()=>{if(!draft?.history.length)return;open('최근 변경 되돌리기','<p class="form-help">최근 내 변경을 되돌릴까요? 이미 자동 저장되었다면 이전 내용으로 다시 저장합니다.</p><div class="dialog-actions"><button id="keep-editing" class="button">계속 편집</button><button id="cancel-confirm" class="button primary">되돌리기</button></div>');$('#keep-editing').onclick=()=>dialog.close();$('#cancel-confirm').onclick=()=>{try{if(draft.undo()){changed(200);render();}dialog.close();}catch(error){toast(error.message,true);}};};
$('#find-me').onclick=()=>{if(!draft)return;open('찾기',`<p class="find-position">${h(ownPlacementLabel(state,draft.memberId))}</p><button id="find-confirm" class="button primary full">내 카드로 이동</button>`);$('#find-confirm').onclick=()=>{dialog.close();const card=$('[data-own-card]');card?.scrollIntoView({block:'center',inline:'center',behavior:'smooth'});card?.focus({preventScroll:true});card?.classList.add('located');setTimeout(()=>card?.classList.remove('located'),2500);};};
$('#view-button').onclick=()=>{if(draft)openPanel('보기','view-panel');};$('#view-done').onclick=()=>dialog.close();
$('#memo-done').onclick=()=>{if(draft?.own.identityStatus==='pending'&&!draft.own.identityNote?.trim()){$('#memo-error').textContent='현재 담당 메모를 입력해 주세요.';$('#identity-field').closest('details').open=true;return;}dialog.close();render();};
$('#close').onclick=()=>{if(!entering)dialog.close();};dialog.addEventListener('cancel',e=>{if(entering)e.preventDefault();});
$('#logout').onclick=logout;
$('#account').onclick=()=>{if(draft){$('#memo-error').textContent='';openPanel('메모','memo-panel');}};
$('#font-down').onclick=()=>{font=Math.max(100,font-10);storage.setItem('jarimoeum-teacher-font',font);render();};$('#font-up').onclick=()=>{font=Math.min(160,font+10);storage.setItem('jarimoeum-teacher-font',font);render();};
// 보드의 카드·자리 터치는 팝업이나 이동을 실행하지 않습니다.
let dragging=false;
$('#board').addEventListener('dragstart',e=>{if(e.defaultPrevented)return;if(!e.target.closest('[data-own-card]')||!isInputOpen(state.settings))return e.preventDefault();dragging=true;gestureActive=true;autosave?.pause();dragScroll.start();e.dataTransfer.setData('application/x-jarimoeum-own','own');e.dataTransfer.effectAllowed='move';});
$('#board').addEventListener('dragover',e=>{if(dragging){const slot=e.target.closest('[data-slot]');if(slot){e.preventDefault();slot.classList.add('drag-over');}}});
$('#board').addEventListener('dragleave',e=>e.target.closest('[data-slot]')?.classList.remove('drag-over'));
$('#board').addEventListener('dragend',()=>{dragging=false;document.querySelectorAll('.drag-over').forEach(el=>el.classList.remove('drag-over'));finishGesture();});
$('#board').addEventListener('drop',e=>{const slot=e.target.closest('[data-slot]');if(dragging&&slot){e.preventDefault();dragging=false;gestureActive=false;move(slot.dataset.slot);finishGesture();}});
// 사용자 조작은 즉시 로컬 적용하고 저장과 현황 조회는 백그라운드에서 직렬 처리합니다.
window.addEventListener('beforeunload',event=>{if(draft?.needsSync||autosave?.status.saving){event.preventDefault();event.returnValue='';}});
async function init(){
  if(!invite&&!isDemo){$('#entry-title').textContent='학교 전용 링크로 입장해 주세요';$('#entry-intro').textContent='학교 관리자에게 받은 교사용 링크나 QR코드를 이용하세요.';render();return;}
  // 신규 방문은 즉시 입력창, 재방문은 서버 세션 또는 저장된 본인 키로 자동 연결합니다.
  const entryIntro='이름을 입력하고 희망 자리를 골라주세요. 같은 이름으로 다른 기기에서 입장해도 기존 기록이 이어집니다.';
  const identity=rememberedIdentity(storage,identityKey);restoring=!!auth||!!identity;$('#entry-intro').textContent=restoring?'내 보드를 불러오고 있습니다…':entryIntro;render();
  if(restoring)try{if(auth)await refresh(true);else await resumeRemembered(identity);}catch(error){clearAuth();$('#entry-form .form-error').textContent=error.message;}finally{restoring=false;$('#entry-intro').textContent=entryIntro;render();}
}
window.addEventListener('offline',()=>{updateStatus();});
window.addEventListener('online',()=>{if(autosave&&!['CONFLICT','CLOSED','AUTH','ENTRY_NOT_FOUND','SERVER_UPDATE'].includes(autosave.status.error?.code))autosave.flush({retry:true}).catch(()=>{});schedulePoll(1000+Math.floor(Math.random()*2000));});
document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible')schedulePoll(1000+Math.floor(Math.random()*2000));});
window.addEventListener('pagehide',()=>{autosave?.persist();if(autosave?.draft.needsSync&&!autosave.status.blocked)autosave.flush().catch(()=>{});});
window.addEventListener('blur',()=>{if(gestureActive){dragging=false;touchDrag.cancel();finishGesture();}});
window.addEventListener('hashchange',()=>location.reload());
init();
