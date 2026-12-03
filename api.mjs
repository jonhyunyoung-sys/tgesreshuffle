import {copy,groups} from './core.mjs';
import {applyAdminTransaction} from './admin-transaction.mjs';
const DEMO_KEY = 'jarimoeum-demo-v1';
export const isDemo = !window.APP_CONFIG?.apiUrl;
export class ApiError extends Error {
  constructor(code,message){super(message);this.code=code;}
}
export async function request(action,payload={}) {
  if(isDemo) {await new Promise(resolve=>setTimeout(resolve,120));return demoRequest(action,payload);}
  let response;
  try {
    // text/plain은 교차 출처 preflight를 피합니다. no-cors는 응답을 읽을 수 없어 사용하지 않습니다.
    response = await fetch(window.APP_CONFIG.apiUrl,{method:'POST',headers:{'Content-Type':'text/plain;charset=utf-8'},body:JSON.stringify({action,...payload}),redirect:'follow',credentials:'omit',signal:AbortSignal.timeout(30000)});
  } catch (_) {throw new ApiError('NETWORK','서버 응답을 확인하지 못했습니다. 새로고침으로 저장 결과를 확인한 뒤 다시 시도하세요.');}
  let result;
  try {result=await response.json();}catch(_){throw new ApiError('NETWORK','API 응답을 읽을 수 없습니다. Apps Script의 /exec 주소와 “모든 사용자” 배포 권한을 확인하세요.');}
  if(!response.ok || !result.ok){if(action==='teacherEntry'&&(result.error?.code==='UNAUTHORIZED'||String(result.error?.message).includes('지원하지 않는 요청')))throw new ApiError('ENTRY_SERVER_UPDATE','이름으로 입장 기능의 서버 갱신이 필요합니다. 관리자에게 알려주세요.');if(['saveSharing','adminSync'].includes(action)&&String(result.error?.message).includes('지원하지 않는 요청'))throw new ApiError('SERVER_UPDATE','관리자 반영·공개 설정을 위해 최신 Code.gs를 저장하고 현재 웹 앱 배포를 새 버전으로 갱신해 주세요. 임시 변경은 유지했습니다.');throw new ApiError(result.error?.code||'SERVER',result.error?.message||'서버 요청에 실패했습니다.');}
  return result.data;
}
export function demoSeed() {
  const settings={title:'새 학기, 우리의 자리',year:2027,accepting:true,grades:[1,2,3,4,5,6].map(n=>({id:`g${n}`,name:`${n}학년`,classes:3})),offices:[{id:'o1',name:'본교무실',roles:[{id:'r1',name:'교무부장',capacity:1},{id:'r2',name:'연구부장',capacity:1},{id:'r3',name:'교과전담',capacity:3}]},{id:'o2',name:'별관 교무실',roles:[{id:'r4',name:'체육전담',capacity:2},{id:'r5',name:'생활교육',capacity:1}]}]};
  const names=['김하늘','이서연','박지훈','최유진','정민서','강도윤','윤서준','장수빈','임지우','한수연','오지호','서가은','신예린','권민재','황서윤','안도현','송지안','류하윤','전시우','홍수아','문지민','백선우','조은서','배현우'];
  const placements=['g1:c1','g1:c2','g2:c1','g2:c2','g3:c1','g3:c3','g4:c1','g4:c2','g5:c1','g5:c2','g6:c1','g6:c2','o1:r1','o1:r2','o1:r3','o1:r3','o2:r4','o2:r5',null,null,null,null,'g2:c1',null];
  return {revision:1,settings,members:names.map((name,i)=>({id:`m${i+1}`,name,pin:'1234',placement:placements[i],note:['아이들의 첫 시작을 함께하고 싶어요.','함께 의논하며 만들어 가요.','',''][i%4],updatedAt:new Date().toISOString()})),snapshots:[],updatedAt:new Date().toISOString()};
}
function loadDemo(){try{const saved=JSON.parse(localStorage.getItem(DEMO_KEY));if(saved?.settings&&saved?.members)return saved;}catch(_){}return demoSeed();}
function storeDemo(state){localStorage.setItem(DEMO_KEY,JSON.stringify(state));}
export function resetDemo(){localStorage.removeItem(DEMO_KEY);localStorage.removeItem('jarimoeum-entry-v1-demo');sessionStorage.removeItem('jarimoeum-session-demo');sessionStorage.removeItem('jarimoeum-admin-session-v2-demo');sessionStorage.removeItem('jarimoeum-teacher-session-v2-demo');sessionStorage.removeItem('jarimoeum-demo-auth');location.reload();}
let sessions = new Map();
function demoRequest(action,req){
  const state=loadDemo();
  function issue(session){const token=crypto.randomUUID();sessions.set(token,session);sessionStorage.setItem('jarimoeum-demo-auth-'+token,JSON.stringify({token,session}));return {token,session,state:view(state,session)};}
  if(action==='teacherEntry'){
    const name=String(req.name||'').trim().normalize('NFC');if(!name||name.length>30||!/^[-_a-zA-Z0-9]{32,128}$/.test(req.deviceKey||''))throw new ApiError('ENTRY_INVALID','이름과 입장 정보를 확인하세요.');
    const own=state.members.find(m=>m.demoEntryKey===req.deviceKey);if(own)return issue({role:'teacher',memberId:own.id});
    if((state.deletedMembers||[]).some(m=>m.demoEntryKey===req.deviceKey))throw new ApiError('ENTRY_REMOVED','관리자가 삭제한 계정입니다. 관리자에게 문의하세요.');
    const matches=state.members.filter(m=>m.name===name);let member=matches.length===1&&!matches[0].demoEntryKey?matches[0]:null;
    if(!member&&matches.length&&!String(req.identityNote||'').trim())return {requiresIdentityNote:true,name,message:'같은 이름의 선생님이 이미 있습니다. 현재 맡고 계신 학년·반 또는 직급을 메모해 주세요. 관리자가 확인할 수 있습니다.'};
    if(!member){if(!state.settings.accepting)throw new ApiError('CLOSED','희망 입력이 마감되어 새로 입장할 수 없습니다.');if(state.members.length>=1000)throw new ApiError('VALIDATION','최대 1,000명까지 등록할 수 있습니다.');const identityNote=matches.length?String(req.identityNote||'').trim():'';if(identityNote.length>100)throw new ApiError('ENTRY_INVALID','확인 메모는 100자 이내로 입력하세요.');member={id:crypto.randomUUID(),name,placement:null,note:'',identityNote,identityStatus:identityNote?'pending':'none',updatedAt:new Date().toISOString()};state.members.push(member);}
    member.demoEntryKey=req.deviceKey;state.revision++;state.updatedAt=new Date().toISOString();storeDemo(state);return issue({role:'teacher',memberId:member.id});
  }
  if(action==='login'){
    const admin=req.role==='admin';
    const member=state.members.find(m=>m.name===req.name?.trim()&&m.pin===req.password);
    if(admin?req.password!=='demo-admin-2027':!member)throw new ApiError('AUTH','이름 또는 비밀번호를 확인하세요.');
    const session={role:admin?'admin':'teacher',memberId:member?.id||null};
    const token=crypto.randomUUID();sessions.set(token,session);
    sessionStorage.setItem('jarimoeum-demo-auth-'+token,JSON.stringify({token,session}));
    return {token,session,state:view(state,session)};
  }
  let session=sessions.get(req.token);
  if(!session){try{const auth=JSON.parse(sessionStorage.getItem('jarimoeum-demo-auth-'+req.token));if(auth?.token===req.token)session=auth.session;}catch(_){}}
  if(!session)throw new ApiError('UNAUTHORIZED','다시 로그인하세요.');
  if(session.role==='teacher'&&!state.members.some(m=>m.id===session.memberId))throw new ApiError('UNAUTHORIZED','삭제된 계정입니다. 관리자에게 문의하세요.');
  if(action==='logout'){sessions.delete(req.token);sessionStorage.removeItem('jarimoeum-demo-auth-'+req.token);return {};}
  const admin=session.role==='admin';
  if(action==='getState')return req.knownRevision===state.revision?{unchanged:true,revision:state.revision}:view(state,session);
  if(action==='adminSync'){if(!admin)throw new ApiError('FORBIDDEN','관리자만 반영할 수 있습니다.');const updated=applyAdminTransaction(state,req.patch,req.batchId);if(updated.revision!==state.revision)storeDemo(updated);return view(updated,session);}
  if(action==='saveSharing'&&!admin)throw new ApiError('FORBIDDEN','관리자만 사용할 수 있습니다.');
  if(action==='teacherSync'){
    if(admin)throw new ApiError('FORBIDDEN','교사 계정으로 입장해 주세요.');
    const changes=req.changes,expected=req.expected,m=state.members.find(m=>m.id===session.memberId),next={};
    if(!changes||typeof changes!=='object'||Array.isArray(changes)||!expected||typeof expected!=='object'||Array.isArray(expected)||Object.keys(changes).length!==Object.keys(expected).length)throw new ApiError('VALIDATION','반영할 항목을 확인하세요.');
    let changed=false;
    for(const key of Object.keys(changes)){
      if(!['placement','note','identityNote'].includes(key)||!Object.hasOwn(expected,key))throw new ApiError('VALIDATION','허용되지 않은 변경 항목입니다.');
      let desired=changes[key],previous=expected[key];const actual=key==='placement'?(m[key]||null):(m[key]||'');
      if(key==='placement'){
        if(desired!==null&&(typeof desired!=='string'||!groups(state.settings).some(g=>g.slots.some(s=>s.id===desired))))throw new ApiError('VALIDATION','없는 자리입니다.');
        if(expected[key]!==null&&typeof expected[key]!=='string')throw new ApiError('VALIDATION','이전 위치를 확인하세요.');
        desired=desired||null;previous=previous||null;
      }else{if(typeof desired!=='string'||typeof expected[key]!=='string')throw new ApiError('VALIDATION','메모를 확인하세요.');desired=desired.trim();if(desired.length>(key==='note'?200:100)||key==='identityNote'&&m.identityStatus==='pending'&&!desired)throw new ApiError('VALIDATION','메모 길이를 확인하세요.');}
      if(actual!==desired&&actual!==previous)throw new ApiError('CONFLICT','본인 자료가 다른 화면에서 변경되었습니다. 임시 변경은 유지했습니다.');
      next[key]=desired;if(actual!==desired)changed=true;
    }
    if(changed){if(!state.settings.accepting)throw new ApiError('CLOSED','희망 입력이 마감되었습니다.');for(const key of Object.keys(next)){if(key==='identityNote'&&m[key]!==next[key])m.identityStatus=next[key]?'pending':'none';m[key]=next[key];}m.updatedAt=new Date().toISOString();state.revision++;state.updatedAt=m.updatedAt;storeDemo(state);}
    return view(state,session);
  }
  if(!['move','updateProfile'].includes(action)&&!admin)throw new ApiError('FORBIDDEN','관리자만 사용할 수 있습니다.');
  if(!(action==='move'&&!admin&&Object.hasOwn(req,'expectedPlacement'))&&req.revision!==state.revision)throw new ApiError('CONFLICT','다른 창에서 먼저 수정했습니다. 새로고침 후 다시 시도하세요.');
  const member=id=>{const m=state.members.find(m=>m.id===id);if(!m)throw new ApiError('VALIDATION','회원을 찾을 수 없습니다.');return m;};
  const slot=id=>{if(!groups(state.settings).some(g=>g.slots.some(s=>s.id===(id||''))))throw new ApiError('VALIDATION','없는 자리입니다.');};
  if(action==='move'){
    if(!admin&&(req.memberId!==session.memberId||!state.settings.accepting))throw new ApiError('FORBIDDEN','이 카드를 이동할 수 없습니다.');
    if(!admin&&Object.hasOwn(req,'expectedPlacement')&&(member(req.memberId).placement||null)!==(req.expectedPlacement||null))throw new ApiError('CONFLICT','본인의 카드가 다른 화면에서 이동되었습니다. 최신 위치를 확인하세요.');
    slot(req.placement);member(req.memberId).placement=req.placement||null;
  }else if(action==='updateProfile'){
    if(!state.settings.accepting)throw new ApiError('CLOSED','현재 희망 입력이 마감되었습니다.');
    const m=member(session.memberId);m.note=String(req.note||'').trim().slice(0,200);
    if(req.pin){if(!/^\d{4}$/.test(req.pin))throw new ApiError('VALIDATION','비밀번호는 숫자 4자리입니다.');m.pin=req.pin;}
    if(req.identityNote!==undefined){const note=String(req.identityNote).trim();if(note.length>100||m.identityStatus==='pending'&&!note)throw new ApiError('VALIDATION','현재 담당 메모를 1~100자로 입력하세요.');if(m.identityNote!==note){m.identityNote=note;m.identityStatus=note?'pending':'none';}}
  }else if(action==='createMembers'){
    const names=state.members.map(m=>m.name);
    for(const m of req.members){if(!m.name||names.includes(m.name)||m.pin&&!/^\d{4}$/.test(m.pin))throw new ApiError('VALIDATION','중복 이름이나 비밀번호 형식을 확인하세요.');names.push(m.name);}
    state.members.push(...req.members.map(m=>({...m,id:crypto.randomUUID(),placement:null,note:'',updatedAt:new Date().toISOString()})));
  }else if(action==='editMember'){
    if(!req.name||member(req.memberId).name!==req.name&&state.members.some(m=>m.id!==req.memberId&&m.name===req.name)||req.pin&&!/^\d{4}$/.test(req.pin))throw new ApiError('VALIDATION','중복 이름이나 비밀번호 형식을 확인하세요.');
    member(req.memberId).name=req.name;if(req.pin)member(req.memberId).pin=req.pin;
    if(req.note!==undefined)member(req.memberId).note=String(req.note).trim().slice(0,200);
    if(req.placement!==undefined){if(!admin&&Object.hasOwn(req,'expectedPlacement')&&(member(req.memberId).placement||null)!==(req.expectedPlacement||null))throw new ApiError('CONFLICT','본인의 카드가 다른 화면에서 이동되었습니다. 최신 위치를 확인하세요.');
    slot(req.placement);member(req.memberId).placement=req.placement||null;}
    if(req.identityNote!==undefined&&member(req.memberId).identityNote!==String(req.identityNote).trim()){member(req.memberId).identityNote=String(req.identityNote).trim().slice(0,100);member(req.memberId).identityStatus=req.identityNote?'pending':'none';}
    if(req.identityReviewed!==undefined){const m=member(req.memberId);m.identityStatus=m.identityNote?(req.identityReviewed?'confirmed':'pending'):'none';if(req.identityReviewed&&m.identityNote)m.identityReviewedAt=new Date().toISOString();}
  }else if(action==='reviewIdentity'){
    const m=member(req.memberId);if(!m.identityNote)throw new ApiError('VALIDATION','확인할 메모가 없습니다.');m.identityStatus='confirmed';m.identityReviewedAt=new Date().toISOString();
  }else if(action==='saveSharing'){
    const sharing=validateSharing(req.teacherVisibility,req.teacherSharedMemberIds,state);Object.assign(state.settings,sharing);
  }else if(action==='deleteMember'){
    const removed=member(req.memberId);state.deletedMembers=state.deletedMembers||[];state.deletedMembers.push({...removed,deletedAt:new Date().toISOString()});state.deletedMembers=state.deletedMembers.slice(-200);state.members=state.members.filter(m=>m.id!==req.memberId);if(Array.isArray(state.settings.teacherSharedMemberIds))state.settings.teacherSharedMemberIds=state.settings.teacherSharedMemberIds.filter(id=>id!==req.memberId);
  }else if(action==='saveSettings'){
    const ids=groups(req.settings).flatMap(g=>g.slots.map(s=>s.id));
    if(state.members.some(m=>!ids.includes(m.placement||'')))throw new ApiError('VALIDATION','선생님이 배치된 자리는 삭제할 수 없습니다. 먼저 카드를 미배치로 옮겨주세요.');
    const sharing=validateSharing(req.settings.teacherVisibility===undefined?'own':req.settings.teacherVisibility,req.settings.teacherSharedMemberIds===undefined?[]:req.settings.teacherSharedMemberIds,state);state.settings={...copy(req.settings),...sharing};
  }else if(action==='moveBatch'){
    for(const move of req.moves){slot(move.placement);member(move.id).placement=move.placement||null;}
  }else if(action==='saveSnapshot'){
    state.snapshots.unshift({id:crypto.randomUUID(),name:req.name,createdAt:new Date().toISOString(),placements:state.members.map(m=>({id:m.id,placement:m.placement}))});state.snapshots=state.snapshots.slice(0,10);
  }else throw new ApiError('VALIDATION','지원하지 않는 요청입니다.');
  state.revision++;state.updatedAt=new Date().toISOString();storeDemo(state);
  return view(state,session);
}
function view(state,session){
  const safe=copy(state),admin=session.role==='admin',mode=['own','all','counts','shared'].includes(state.settings.teacherVisibility)?state.settings.teacherVisibility:'own',ids=Array.isArray(state.settings.teacherSharedMemberIds)?state.settings.teacherSharedMemberIds:[],allowed=mode==='shared'&&ids.includes(session.memberId),visibility=admin?'all':mode==='shared'?(allowed?'shared':'own'):mode,counts=new Map(),ordinal=new Map();
  const shown=state.members.filter(m=>admin||mode==='all'||m.id===session.memberId||allowed&&ids.includes(m.id));
  state.members.forEach(m=>counts.set(m.name,(counts.get(m.name)||0)+1));safe.schemaVersion=8;safe.visibility=visibility;delete safe.deletedMembers;delete safe.recentAdminBatches;if(!admin){delete safe.settings.teacherSharedMemberIds;delete safe.settings.referenceNotes;}
  safe.occupancyScope='all';safe.occupancy={};state.members.forEach(m=>{const key=m.placement||'';safe.occupancy[key]=(safe.occupancy[key]||0)+1;});
  safe.members.forEach(m=>{delete m.demoEntryKey;delete m.entryKeyHash;ordinal.set(m.name,(ordinal.get(m.name)||0)+1);m.sameNameCount=counts.get(m.name);m.displayName=counts.get(m.name)>1?`${m.name} · ${ordinal.get(m.name)}`:m.name;if(!admin){delete m.pin;if(m.id!==session.memberId){delete m.identityNote;delete m.identityStatus;delete m.identityReviewedAt;}}});
  safe.members=safe.members.filter(m=>shown.some(item=>item.id===m.id));if(!admin)safe.snapshots=[];return safe;
}
function validateSharing(mode,ids,state){
  if(!['own','counts','all','shared'].includes(mode)||!Array.isArray(ids)||ids.length>1000||new Set(ids).size!==ids.length||ids.some(id=>typeof id!=='string'||!/^[-_a-zA-Z0-9]{1,100}$/.test(id)||!state.members.some(m=>m.id===id)))throw new ApiError('VALIDATION','공개 범위와 공유할 선생님 명단을 확인하세요.');
  return {teacherVisibility:mode,teacherSharedMemberIds:[...ids]};
}
