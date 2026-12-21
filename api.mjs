import {demoHash,setDemoPin,protectDemoState} from './demo-credentials.mjs';
import {ApiError,requestApi} from './live-api.mjs';
import {normalizeSchoolCode} from './school-links.mjs';
import {copy,groups,isInputOpen} from './core.mjs';
import {applyAdminTransaction} from './admin-transaction.mjs';
import {planDuplicateCleanup,deduplicateMembersState} from './admin-dedupe.mjs';
const DEMO_KEY = 'jarimoeum-demo-v1';
function memberHasKey(member,hash){return !!hash&&(member?.entryKeyHash===hash||Array.isArray(member?.entryKeyHashes)&&member.entryKeyHashes.includes(hash));}
function attachDemoKey(member,hash){
  if(!member||!hash)return;
  const list=[];
  for(const item of [...(Array.isArray(member.entryKeyHashes)?member.entryKeyHashes:[]),member.entryKeyHash,hash])if(item&&!list.includes(item))list.push(item);
  member.entryKeyHashes=list.slice(-10);member.entryKeyHash=hash;
}
function cleanBrowserKey(value){return typeof value==='string'&&/^[A-Za-z0-9_-]{32,128}$/.test(value)?value:'';}
function memberBrowserKeys(member){
  const seen=new Set();
  for(const item of (Array.isArray(member?.browserKeyHashes)?member.browserKeyHashes:[]))if(typeof item==='string'&&item)seen.add(item);
  return [...seen];
}
function attachDemoBrowserKey(member,hash){
  if(!member||!hash)return;
  const list=memberBrowserKeys(member);
  if(!list.includes(hash))list.push(hash);
  member.browserKeyHashes=list.slice(-10);
}
function mergeDemoKeys(target,source){
  for(const item of [...(Array.isArray(source?.entryKeyHashes)?source.entryKeyHashes:[]),source?.entryKeyHash])if(item)attachDemoKey(target,item);
  for(const item of memberBrowserKeys(source))attachDemoBrowserKey(target,item);
}
function memberKeyList(member){
  const seen=new Set();
  for(const item of [...(Array.isArray(member?.entryKeyHashes)?member.entryKeyHashes:[]),member?.entryKeyHash])if(typeof item==='string'&&item)seen.add(item);
  return [...seen];
}
function memberDeviceCount(member){
  return Math.max(memberBrowserKeys(member).length,memberKeyList(member).length);
}
function demoAnomalySig(text){
  let h1=0x811c9dc5,h2=0x01000193;
  for(let i=0;i<text.length;i++){const c=text.charCodeAt(i);h1=Math.imul(h1^c,0x01000193);h2=Math.imul(h2^(c+i*31),0x85ebca6b);}
  return ((h1>>>0).toString(16).padStart(8,'0')+(h2>>>0).toString(16).padStart(8,'0')).toUpperCase();
}
function computeAnomalyMap(state){
  const members=Array.isArray(state?.members)?state.members:[],namesByKey=new Map(),keysById=new Map(),result=new Map();
  for(const m of members){
    const crossKeys=[...memberBrowserKeys(m).map(k=>'b:'+k),...memberKeyList(m).map(k=>'e:'+k)],name=String(m?.name||'').normalize('NFC');
    keysById.set(m.id,crossKeys);
    for(const k of crossKeys){if(!namesByKey.has(k))namesByKey.set(k,new Set());if(name)namesByKey.get(k).add(name);}
  }
  for(const m of members){
    const crossKeys=keysById.get(m.id)||[],deviceCount=memberDeviceCount(m),ownName=String(m?.name||'').normalize('NFC');
    const shared=new Set();
    for(const k of crossKeys){const names=namesByKey.get(k);if(names)for(const n of names)if(n!==ownName)shared.add(n);}
    const sharedNames=[...shared].sort(),reasons=[];
    if(sharedNames.length)reasons.push('동일 기기 타인 접속');
    if(deviceCount>=3)reasons.push(`연결 기기 ${deviceCount}대`);
    if(!reasons.length){result.set(m.id,{active:false,summary:'',signature:''});continue;}
    const sig=demoAnomalySig(`${demoSchool?.id||'legacy'}:${m.id}:${JSON.stringify([deviceCount>=3?deviceCount:0,sharedNames])}`);
    const active=m.anomalyAck!==sig;
    result.set(m.id,{active,summary:active?reasons.join(' · '):'',signature:sig});
  }
  return result;
}
async function demoDeviceTag(entryHash){
  if(!entryHash)return '';
  const digest=await demoHash(entryHash,'activity-device-tag:'+(demoSchool?.id||'legacy'));
  return digest.replace(/[^A-Za-z0-9]/g,'').slice(0,4).toUpperCase();
}
function recordDemoActivity(state,entry){
  if(!state||!entry?.type)return;
  const row={at:entry.at||new Date().toISOString(),type:entry.type,actor:entry.actor||'teacher',memberId:entry.memberId||'',name:entry.name||''};
  if(entry.type==='move'){row.from=entry.from||null;row.to=entry.to||null;}
  if(entry.device)row.device=String(entry.device);
  const log=Array.isArray(state.activityLog)?state.activityLog:[];
  log.push(row);
  state.activityLog=log.slice(-200);
}
function cleanHomonymNames(value){
  if(value===undefined||value===null)return [];
  if(!Array.isArray(value)||value.length>200)throw new ApiError('VALIDATION','동명이인 목록은 최대 200개입니다.');
  const seen=new Set(),result=[];
  for(const item of value){const name=String(item??'').trim().normalize('NFC');if(!name||name.length>30)throw new ApiError('VALIDATION','동명이인 이름을 1~30자로 입력하세요.');if(!seen.has(name)){seen.add(name);result.push(name);}}
  return result;
}
function isHomonymName(settings,name){
  const key=String(name||'').trim().normalize('NFC');
  return !!key&&Array.isArray(settings?.homonymNames)&&settings.homonymNames.some(item=>String(item||'').trim().normalize('NFC')===key);
}
let demoSchool=null;
const demoStoreKey=()=>demoSchool&&!demoSchool.legacyLinked?DEMO_KEY+'-'+demoSchool.id:DEMO_KEY;
export const isDemo = !window.APP_CONFIG?.apiUrl;
export {ApiError} from './live-api.mjs';
let demoQueue=Promise.resolve();
export async function request(action,payload={}){if(isDemo){await new Promise(resolve=>setTimeout(resolve,120));const result=demoQueue.then(()=>demoRequest(action,payload));demoQueue=result.catch(()=>{});return result;}return requestApi(window.APP_CONFIG.apiUrl,action,payload);}
export function demoSeed() {
  const settings={title:'새 학기, 우리의 자리',year:2027,accepting:true,grades:[1,2,3,4,5,6].map(n=>({id:`g${n}`,name:`${n}학년`,classes:3})),offices:[{id:'o1',name:'본교무실',roles:[{id:'r1',name:'교무부장',capacity:1},{id:'r2',name:'연구부장',capacity:1},{id:'r3',name:'교과전담',capacity:3}]},{id:'o2',name:'별관 교무실',roles:[{id:'r4',name:'체육전담',capacity:2},{id:'r5',name:'생활교육',capacity:1}]}]};
  const names=['김하늘','이서연','박지훈','최유진','정민서','강도윤','윤서준','장수빈','임지우','한수연','오지호','서가은','신예린','권민재','황서윤','안도현','송지안','류하윤','전시우','홍수아','문지민','백선우','조은서','배현우'];
  const placements=['g1:c1','g1:c2','g2:c1','g2:c2','g3:c1','g3:c3','g4:c1','g4:c2','g5:c1','g5:c2','g6:c1','g6:c2','o1:r1','o1:r2','o1:r3','o1:r3','o2:r4','o2:r5',null,null,null,null,'g2:c1',null];
  return {revision:1,settings,members:names.map((name,i)=>({id:`m${i+1}`,name,demoDefaultPin:true,placement:placements[i],note:['아이들의 첫 시작을 함께하고 싶어요.','함께 의논하며 만들어 가요.','',''][i%4],updatedAt:new Date().toISOString()})),snapshots:[],updatedAt:new Date().toISOString()};
}
function loadDemo(){try{const saved=JSON.parse(localStorage.getItem(demoStoreKey()));if(saved?.settings&&saved?.members)return saved;}catch(_){}if(demoSchool&&!demoSchool.legacyLinked){const state=demoSeed();state.members=[];state.settings.title=demoSchool.name+' 교사 희망 배치';return state;}return demoSeed();}
function storeDemo(state){
  let previous;try{previous=JSON.parse(localStorage.getItem(demoStoreKey()));}catch(_){}
  const metadata=s=>JSON.stringify({settings:s.settings,snapshots:s.snapshots,members:s.members.map(({placement,updatedAt,...m})=>m)});
  state.viewRevision=previous&&metadata(previous)===metadata(state)?(previous.viewRevision||0):state.revision;
  localStorage.setItem(demoStoreKey(),JSON.stringify(state));
}
export function resetDemo(){localStorage.removeItem(demoStoreKey());const scope=demoSchool?.id||'legacy';localStorage.removeItem('jarimoeum-entry-v1-demo-'+scope);if(!demoSchool)localStorage.removeItem('jarimoeum-entry-v1-demo');location.reload();}

let sessions = new Map();
async function demoRequest(action,req){
  demoSchool=null;let routeSession=sessions.get(req.token);if(!routeSession){try{routeSession=JSON.parse(sessionStorage.getItem('jarimoeum-demo-auth-'+req.token))?.session;}catch(_){}}
  let schools;try{schools=JSON.parse(localStorage.getItem('jarimoeum-demo-schools'))||[];}catch(_){schools=[];}
  if(['openSchool','claimLegacySchool'].includes(action)){
    const code=normalizeSchoolCode(req.code);let school=null;
    for(const item of schools){if(item.code){item.codeSalt=crypto.randomUUID();item.codeHash=await demoHash(item.code,item.codeSalt);delete item.code;}if(await demoHash(code,item.codeSalt)===item.codeHash)school=item;}
    localStorage.setItem('jarimoeum-demo-schools',JSON.stringify(schools));
    if(action==='claimLegacySchool'){
      if(req.legacyPassword!=='demo-admin-2027')throw new ApiError('AUTH','기존 관리자 비밀번호를 확인하세요.');
      const linked=schools.find(s=>s.legacyLinked);if(linked&&linked.id!==school?.id)throw new ApiError('EXISTS','기존 보드는 이미 코드에 연결되었습니다.');if(school&&!school.legacyLinked)throw new ApiError('EXISTS','다른 보드의 코드입니다.');
    }
    if(!school){if(req.create!==true&&action!=='claimLegacySchool')throw new ApiError('SCHOOL_NOT_FOUND','등록된 입장 코드가 없습니다. 새 학교라면 새 보드 만들기를 선택하세요.');const name=String(req.schoolName||'').trim();if(!name||name.length>40)throw new ApiError('VALIDATION','학교 이름을 1~40자로 입력하세요.');school={id:crypto.randomUUID(),codeSalt:crypto.randomUUID(),name,teacherKey:(crypto.randomUUID()+crypto.randomUUID()).replace(/-/g,''),legacyLinked:action==='claimLegacySchool'};school.codeHash=await demoHash(code,school.codeSalt);schools.push(school);localStorage.setItem('jarimoeum-demo-schools',JSON.stringify(schools));}
    else if(req.create===true)throw new ApiError('EXISTS','이미 등록된 코드입니다.');demoSchool=school;
    const state=await protectDemoState(loadDemo());storeDemo(state);const session={role:'admin',memberId:null,schoolId:school.id,adminEpoch:school.adminEpoch||''},token=crypto.randomUUID();sessions.set(token,session);sessionStorage.setItem('jarimoeum-demo-auth-'+token,JSON.stringify({token,session}));return {token,session,state:view(state,session)};
  }
  if(routeSession){if(req.schoolId!==undefined&&req.schoolId!==(routeSession.schoolId||''))throw new ApiError('FORBIDDEN','다른 학교에 접근할 수 없습니다.');if(routeSession.schoolId){demoSchool=schools.find(s=>s.id===routeSession.schoolId);if(!demoSchool)throw new ApiError('UNAUTHORIZED','학교 입장 정보를 확인하세요.');}}
  else if(req.schoolId){demoSchool=schools.find(s=>s.id===req.schoolId);if(!demoSchool||req.teacherKey!==demoSchool.teacherKey||!(['schoolInfo','teacherEntry','teacherResume'].includes(action)||action==='login'&&req.role==='teacher'))throw new ApiError('FORBIDDEN','올바른 교사용 링크로 입장하세요.');}
  if(routeSession?.role==='admin'){const linked=schools.find(s=>s.legacyLinked);if(demoSchool?(routeSession.adminEpoch||'')!==(demoSchool.adminEpoch||''):linked?.adminEpoch)throw new ApiError('UNAUTHORIZED','관리자 코드가 변경되었습니다. 새 코드로 다시 입장하세요.');}
  if(!routeSession&&!req.schoolId&&schools.some(s=>s.legacyLinked)&&['teacherEntry','teacherResume','login'].includes(action))throw new ApiError('SCHOOL_REQUIRED','관리자는 코드로, 교사는 학교 링크로 입장하세요.');
  if(action==='schoolInfo'){if(!demoSchool)throw new ApiError('SCHOOL_REQUIRED','학교 전용 링크로 입장하세요.');return {schemaVersion:22,school:{id:demoSchool.id,name:demoSchool.name,legacyLinked:!!demoSchool.legacyLinked}};}
  const state=await protectDemoState(loadDemo());if(state._demoCredentialsChanged)storeDemo(state);
  function issue(session,deviceTag=''){session.schoolId=demoSchool?.id||'';if(session.role==='teacher')session.deviceTag=deviceTag||'';const token=crypto.randomUUID();sessions.set(token,session);sessionStorage.setItem('jarimoeum-demo-auth-'+token,JSON.stringify({token,session}));return {token,session,state:view(state,session)};}
  if(action==='teacherEntry'||action==='teacherResume'){
    const name=String(req.name||'').trim().normalize('NFC');if(!name||name.length>30||!/^[-_a-zA-Z0-9]{32,128}$/.test(req.deviceKey||''))throw new ApiError('ENTRY_INVALID','이름과 입장 정보를 확인하세요.');
    const entryHash=await demoHash(req.deviceKey,'demo-entry-v2'),bKey=cleanBrowserKey(req.browserKey),browserHash=bKey?await demoHash(bKey,'demo-browser-v1'):'',tag=await demoDeviceTag(browserHash||entryHash),own=state.members.find(m=>memberHasKey(m,entryHash));
    const now=new Date().toISOString();
    const bindBrowserAndIssue=member=>{
      if(browserHash&&!memberBrowserKeys(member).includes(browserHash)){attachDemoBrowserKey(member,browserHash);state.revision++;state.updatedAt=now;if(computeAnomalyMap(state).get(member.id)?.active)state.viewRevision=state.revision;storeDemo(state);}
      return issue({role:'teacher',memberId:member.id},tag);
    };
    if(action==='teacherResume'||req.resumeOnly===true){if(!own)throw new ApiError('ENTRY_NOT_FOUND','이전 카드를 찾을 수 없습니다. 이름을 확인하고 다시 입장해 주세요.');return bindBrowserAndIssue(own);}
    const matches=state.members.filter(m=>String(m.name||'').trim().normalize('NFC')===name);
    if(own&&(String(own.name||'').trim().normalize('NFC')===name||!matches.length))return bindBrowserAndIssue(own);
    if(matches.length){
      const homonym=isHomonymName(state.settings,name);
      const unclaimedSingle=matches.length===1&&!matches[0].entryKeyHash&&!(Array.isArray(matches[0].entryKeyHashes)&&matches[0].entryKeyHashes.length);
      if(!homonym||unclaimedSingle){
        const latest=matches.length===1?matches[0]:planDuplicateCleanup(matches).groups[0].keep;
        attachDemoKey(latest,entryHash);if(browserHash)attachDemoBrowserKey(latest,browserHash);if(!latest.firstEnteredAt)latest.firstEnteredAt=now;
        recordDemoActivity(state,{at:now,type:'device',actor:'teacher',memberId:latest.id,name:latest.name,device:tag});
        state.revision++;state.updatedAt=now;if(computeAnomalyMap(state).get(latest.id)?.active)state.viewRevision=state.revision;storeDemo(state);return issue({role:'teacher',memberId:latest.id},tag);
      }
      const identityNote=String(req.identityNote||'').trim();
      if(!identityNote)return {requiresIdentityNote:true,name,message:'같은 이름의 선생님이 이미 있습니다. 동명이인 구분을 위해 현재 맡고 계신 학년·반 또는 직급을 메모해 주세요. 관리자가 확인할 수 있습니다.'};
      if(!isInputOpen(state.settings))throw new ApiError('CLOSED',state.settings.accepting===false?'현재 희망 입력이 잠겨 있습니다. 관리자에게 문의하세요.':'설정한 희망 입력 기한이 마감되었습니다. 관리자에게 문의하세요.');
      if(state.members.length>=1000)throw new ApiError('VALIDATION','최대 1,000명까지 등록할 수 있습니다.');
      if(identityNote.length>100)throw new ApiError('ENTRY_INVALID','확인 메모는 100자 이내로 입력하세요.');
      const dup={id:crypto.randomUUID(),name,placement:null,note:'',identityNote,identityStatus:'pending',createdAt:now,updatedAt:now,firstEnteredAt:now};
      attachDemoKey(dup,entryHash);if(browserHash)attachDemoBrowserKey(dup,browserHash);state.members.push(dup);
      recordDemoActivity(state,{at:now,type:'join',actor:'teacher',memberId:dup.id,name:dup.name,device:tag});
      state.revision++;state.updatedAt=now;storeDemo(state);return issue({role:'teacher',memberId:dup.id},tag);
    }
    if(!isInputOpen(state.settings))throw new ApiError('CLOSED',state.settings.accepting===false?'현재 희망 입력이 잠겨 있습니다. 관리자에게 문의하세요.':'설정한 희망 입력 기한이 마감되었습니다. 관리자에게 문의하세요.');
    if(state.members.length>=1000)throw new ApiError('VALIDATION','최대 1,000명까지 등록할 수 있습니다.');
    const member={id:crypto.randomUUID(),name,placement:null,note:'',identityNote:'',identityStatus:'none',createdAt:now,updatedAt:now,firstEnteredAt:now};
    attachDemoKey(member,entryHash);if(browserHash)attachDemoBrowserKey(member,browserHash);state.members.push(member);
    recordDemoActivity(state,{at:now,type:'join',actor:'teacher',memberId:member.id,name:member.name,device:tag});
    state.revision++;state.updatedAt=now;storeDemo(state);return issue({role:'teacher',memberId:member.id},tag);
  }
  if(action==='login'){
    if(demoSchool&&req.role==='admin')throw new ApiError('FORBIDDEN','학교 관리자는 입장 코드로 인증하세요.');
    const admin=req.role==='admin';
    let member=null;for(const candidate of state.members)if(candidate.name===req.name?.trim()&&candidate.pinHash&&await demoHash(req.password||'',candidate.pinSalt)===candidate.pinHash){member=candidate;break;}
    if(admin?req.password!=='demo-admin-2027':!member)throw new ApiError('AUTH','이름 또는 비밀번호를 확인하세요.');
    const session={role:admin?'admin':'teacher',memberId:member?.id||null,...(demoSchool?{schoolId:demoSchool.id}:{})};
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
  if(action==='changeSchoolCode'){
    if(!admin)throw new ApiError('FORBIDDEN','관리자만 입장 코드를 변경할 수 있습니다.');
    if(!demoSchool||session.schoolId!==demoSchool.id)throw new ApiError('SCHOOL_REQUIRED','학교 입장 코드로 접속한 뒤 변경하세요.');
    if(!/^[A-Za-z0-9_-]{1,100}$/.test(req.changeId||''))throw new ApiError('VALIDATION','코드 변경 요청을 확인하세요.');
    const current=normalizeSchoolCode(req.currentCode),next=normalizeSchoolCode(req.newCode),fingerprint=await demoHash(JSON.stringify([current,next]),demoSchool.id),actor=await demoHash(req.token,demoSchool.id),prior=demoSchool.lastAdminCodeChange;
    if(prior?.id===req.changeId){if(prior.fingerprint!==fingerprint||prior.actor!==actor)throw new ApiError('VALIDATION','이미 사용한 코드 변경 요청입니다.');return {changed:true};}
    if(await demoHash(current,demoSchool.codeSalt)!==demoSchool.codeHash)throw new ApiError('AUTH','현재 관리자 코드를 확인하세요.');
    if(current===next)throw new ApiError('VALIDATION','현재 코드와 다른 새 코드를 입력하세요.');
    for(const item of schools)if(await demoHash(next,item.codeSalt)===item.codeHash)throw new ApiError('VALIDATION','사용할 수 없는 새 코드입니다. 다른 코드를 입력하세요.');
    const updated={...demoSchool,codeSalt:crypto.randomUUID(),adminEpoch:crypto.randomUUID(),lastAdminCodeChange:{id:req.changeId,fingerprint,actor}};updated.codeHash=await demoHash(next,updated.codeSalt);
    const updatedSession={...session,adminEpoch:updated.adminEpoch};
    localStorage.setItem('jarimoeum-demo-schools',JSON.stringify(schools.map(item=>item.id===updated.id?updated:item)));sessions.set(req.token,updatedSession);sessionStorage.setItem('jarimoeum-demo-auth-'+req.token,JSON.stringify({token:req.token,session:updatedSession}));return {changed:true};
  }
  if(action==='getState'){const same=req.knownViewRevision===undefined||req.knownViewRevision===(state.viewRevision||0);return {...(req.knownRevision===state.revision&&same?{unchanged:true,revision:state.revision}:req.compact===true&&req.knownViewRevision===(state.viewRevision||0)?(admin?adminPositionsView(state):positionsView(state,session)):view(state,session)),pollAfterMs:1500};}
  if(action==='getActivityLog'){
    if(!admin)throw new ApiError('FORBIDDEN','관리자만 이동 이력을 확인할 수 있습니다.');
    const filterId=typeof req.memberId==='string'&&req.memberId.trim()?req.memberId.trim():'';
    const rawLog=Array.isArray(state.activityLog)?state.activityLog:[];
    const items=(filterId?rawLog.filter(item=>item&&item.memberId===filterId):rawLog).slice().reverse();
    return {schemaVersion:22,revision:state.revision,items};
  }
  if(action==='acknowledgeAnomaly'){
    if(!admin)throw new ApiError('FORBIDDEN','관리자만 이상 표시를 해제할 수 있습니다.');
    const target=state.members.find(m=>m.id===req.memberId);
    if(!target)throw new ApiError('VALIDATION','회원을 찾을 수 없습니다.');
    const info=computeAnomalyMap(state).get(target.id);
    if(info?.signature&&target.anomalyAck!==info.signature){
      target.anomalyAck=info.signature;
      state.revision++;state.viewRevision=state.revision;state.updatedAt=new Date().toISOString();
      storeDemo(state);
    }
    return view(state,session);
  }
  if(action==='deduplicateMembers'){
    if(!admin)throw new ApiError('FORBIDDEN','관리자만 사용할 수 있습니다.');
    if(req.revision!==state.revision)throw new ApiError('CONFLICT','다른 창에서 먼저 수정했습니다. 새로고침 후 다시 시도하세요.');
    const now=new Date().toISOString(),stamp=now.replace(/[:.]/g,'-');
    const result=deduplicateMembersState(state,{now,attachKeys:mergeDemoKeys});
    if(result.changed)storeDemo(result.state);
    return {...view(result.state,session),deduplication:{changed:result.changed,groups:result.groups,removed:result.removed,backupName:result.changed?'demo-backup-'+stamp+'.json':''}};
  }
  if(action==='saveBoardControls'){
    if(!admin)throw new ApiError('FORBIDDEN','관리자만 사용할 수 있습니다.');
    const hasAccepting=Object.hasOwn(req,'accepting'),hasUntil=Object.hasOwn(req,'acceptingUntil'),hasNotice=Object.hasOwn(req,'notice'),hasHomonym=Object.hasOwn(req,'homonymNames');
    if(!hasAccepting&&!hasUntil&&!hasNotice&&!hasHomonym)throw new ApiError('VALIDATION','저장할 설정 항목이 없습니다.');
    if(hasAccepting){if(typeof req.accepting!=='boolean')throw new ApiError('VALIDATION','잠금 설정이 올바르지 않습니다.');state.settings.accepting=req.accepting;}
    if(hasUntil){const raw=req.acceptingUntil;if(raw===undefined||raw===null||raw==='')state.settings.acceptingUntil='';else{if(typeof raw!=='string'||raw.length>40||!Number.isFinite(Date.parse(raw)))throw new ApiError('VALIDATION','입력 마감 기한 형식을 확인하세요.');const d=new Date(Date.parse(raw)),y=d.getUTCFullYear();if(y<2000||y>2200)throw new ApiError('VALIDATION','입력 마감 기한 연도를 확인하세요.');state.settings.acceptingUntil=d.toISOString();}}
    if(hasNotice){if(typeof req.notice!=='string'||req.notice.trim().length>1000)throw new ApiError('VALIDATION','공지사항은 1,000자 이내로 입력하세요.');state.settings.notice=req.notice.trim();}
    if(hasHomonym)state.settings.homonymNames=cleanHomonymNames(req.homonymNames);
    state.revision++;state.viewRevision=state.revision;state.updatedAt=new Date().toISOString();storeDemo(state);
    return view(state,session);
  }
  if(action==='adminSync'){if(!admin)throw new ApiError('FORBIDDEN','관리자만 반영할 수 있습니다.');const updated=applyAdminTransaction(state,req.patch,req.batchId);if(updated.revision!==state.revision){const beforeMap=new Map(state.members.map(m=>[m.id,m.placement||null]));for(const m of updated.members){if(beforeMap.has(m.id)&&beforeMap.get(m.id)!==(m.placement||null))recordDemoActivity(updated,{at:updated.updatedAt,type:'move',actor:'admin',memberId:m.id,name:m.name,from:beforeMap.get(m.id),to:m.placement||null});}storeDemo(updated);}return req.compact===true&&req.knownViewRevision===(updated.viewRevision||0)?adminPositionsView(updated):view(updated,session);}
  if(action==='saveSharing'&&!admin)throw new ApiError('FORBIDDEN','관리자만 사용할 수 있습니다.');
  if(action==='teacherSync'){
    if(admin)throw new ApiError('FORBIDDEN','교사 계정으로 입장해 주세요.');
    const beforeView=state.viewRevision||0;
    const changes=req.changes,expected=req.expected,m=state.members.find(m=>m.id===session.memberId),next={};
    if(!changes||typeof changes!=='object'||Array.isArray(changes)||!expected||typeof expected!=='object'||Array.isArray(expected)||Object.keys(changes).length!==Object.keys(expected).length)throw new ApiError('VALIDATION','반영할 항목을 확인하세요.');
    let changed=false;
    for(const key of Object.keys(changes)){
      if(!['placement','note','identityNote','privateNote'].includes(key)||!Object.hasOwn(expected,key))throw new ApiError('VALIDATION','허용되지 않은 변경 항목입니다.');
      let desired=changes[key],previous=expected[key];const actual=key==='placement'?(m[key]||null):(m[key]||'');
      if(key==='placement'){
        if(desired!==null&&(typeof desired!=='string'||!groups(state.settings).some(g=>g.slots.some(s=>s.id===desired))))throw new ApiError('VALIDATION','없는 자리입니다.');
        if(expected[key]!==null&&typeof expected[key]!=='string')throw new ApiError('VALIDATION','이전 위치를 확인하세요.');
        desired=desired||null;previous=previous||null;
      }else{if(typeof desired!=='string'||typeof expected[key]!=='string')throw new ApiError('VALIDATION','메모를 확인하세요.');desired=desired.trim();if(desired.length>(key==='privateNote'?1000:key==='note'?200:100)||key==='identityNote'&&m.identityStatus==='pending'&&!desired)throw new ApiError('VALIDATION','메모 길이를 확인하세요.');}
      if(actual!==desired&&actual!==previous)throw new ApiError('CONFLICT','본인 자료가 다른 화면에서 변경되었습니다. 임시 변경은 유지했습니다.');
      next[key]=desired;if(actual!==desired)changed=true;
    }
    if(changed){
      if(!isInputOpen(state.settings))throw new ApiError('CLOSED',state.settings.accepting===false?'현재 희망 입력이 잠겨 있습니다. 관리자에게 문의하세요.':'설정한 희망 입력 기한이 마감되었습니다. 관리자에게 문의하세요.');
      const prevPlacement=m.placement||null;let memoChanged=false;
      for(const key of Object.keys(next)){
        if(key==='identityNote'&&m[key]!==next[key])m.identityStatus=next[key]?'pending':'none';
        if(key!=='placement'&&(m[key]||'')!==next[key])memoChanged=true;
        m[key]=next[key];
      }
      m.updatedAt=new Date().toISOString();state.revision++;state.updatedAt=m.updatedAt;
      if(prevPlacement!==(m.placement||null))recordDemoActivity(state,{at:m.updatedAt,type:'move',actor:'teacher',memberId:m.id,name:m.name,from:prevPlacement,to:m.placement||null,device:session.deviceTag||''});
      if(memoChanged)recordDemoActivity(state,{at:m.updatedAt,type:'memo',actor:'teacher',memberId:m.id,name:m.name,device:session.deviceTag||''});
      storeDemo(state);
    }
    if(req.ackOnly===true&&Object.keys(changes).every(key=>key==='placement')&&req.knownViewRevision===(state.viewRevision||0)){const safe=view(state,session);return {kind:'saveAck',schemaVersion:22,revision:state.revision,viewRevision:state.viewRevision||0,updatedAt:state.updatedAt,own:safe.members.find(member=>member.id===session.memberId)};}
    return req.compact===true&&req.knownViewRevision===beforeView?positionsView(state,session):view(state,session);
  }
  if(!['move','updateProfile'].includes(action)&&!admin)throw new ApiError('FORBIDDEN','관리자만 사용할 수 있습니다.');
  if(!(action==='move'&&!admin&&Object.hasOwn(req,'expectedPlacement'))&&req.revision!==state.revision)throw new ApiError('CONFLICT','다른 창에서 먼저 수정했습니다. 새로고침 후 다시 시도하세요.');
  const member=id=>{const m=state.members.find(m=>m.id===id);if(!m)throw new ApiError('VALIDATION','회원을 찾을 수 없습니다.');return m;};
  const slot=id=>{if(!groups(state.settings).some(g=>g.slots.some(s=>s.id===(id||''))))throw new ApiError('VALIDATION','없는 자리입니다.');};
  if(action==='move'){
    if(!admin&&(req.memberId!==session.memberId||!isInputOpen(state.settings)))throw new ApiError('FORBIDDEN','이 카드를 이동할 수 없습니다.');
    if(!admin&&Object.hasOwn(req,'expectedPlacement')&&(member(req.memberId).placement||null)!==(req.expectedPlacement||null))throw new ApiError('CONFLICT','본인의 카드가 다른 화면에서 이동되었습니다. 최신 위치를 확인하세요.');
    slot(req.placement);
    const target=member(req.memberId),prevMovePlacement=target.placement||null;
    target.placement=req.placement||null;
    if(prevMovePlacement!==target.placement)recordDemoActivity(state,{at:new Date().toISOString(),type:'move',actor:admin?'admin':'teacher',memberId:target.id,name:target.name,from:prevMovePlacement,to:target.placement,device:admin?'':(session.deviceTag||'')});
  }else if(action==='updateProfile'){
    if(!isInputOpen(state.settings))throw new ApiError('CLOSED',state.settings.accepting===false?'현재 희망 입력이 잠겨 있습니다. 관리자에게 문의하세요.':'설정한 희망 입력 기한이 마감되었습니다. 관리자에게 문의하세요.');
    const m=member(session.memberId);m.note=String(req.note||'').trim().slice(0,200);
    if(req.pin){if(!/^\d{4}$/.test(req.pin))throw new ApiError('VALIDATION','비밀번호는 숫자 4자리입니다.');await setDemoPin(m,req.pin);}
    if(req.identityNote!==undefined){const note=String(req.identityNote).trim();if(note.length>100||m.identityStatus==='pending'&&!note)throw new ApiError('VALIDATION','현재 담당 메모를 1~100자로 입력하세요.');if(m.identityNote!==note){m.identityNote=note;m.identityStatus=note?'pending':'none';}}
  }else if(action==='createMembers'){
    const names=state.members.map(m=>m.name);
    for(const m of req.members){if(!m.name||names.includes(m.name)||m.pin&&!/^\d{4}$/.test(m.pin))throw new ApiError('VALIDATION','중복 이름이나 비밀번호 형식을 확인하세요.');names.push(m.name);}
    const additions=[];for(const m of req.members){const added={id:crypto.randomUUID(),name:m.name,placement:null,note:'',updatedAt:new Date().toISOString()};if(m.pin)await setDemoPin(added,m.pin);additions.push(added);}state.members.push(...additions);
  }else if(action==='editMember'){
    if(!req.name||member(req.memberId).name!==req.name&&state.members.some(m=>m.id!==req.memberId&&m.name===req.name)||req.pin&&!/^\d{4}$/.test(req.pin))throw new ApiError('VALIDATION','중복 이름이나 비밀번호 형식을 확인하세요.');
    member(req.memberId).name=req.name;if(req.pin)await setDemoPin(member(req.memberId),req.pin);
    if(req.note!==undefined)member(req.memberId).note=String(req.note).trim().slice(0,200);
    if(req.placement!==undefined){if(!admin&&Object.hasOwn(req,'expectedPlacement')&&(member(req.memberId).placement||null)!==(req.expectedPlacement||null))throw new ApiError('CONFLICT','본인의 카드가 다른 화면에서 이동되었습니다. 최신 위치를 확인하세요.');
    slot(req.placement);
    const target=member(req.memberId),prevMovePlacement=target.placement||null;
    target.placement=req.placement||null;
    if(prevMovePlacement!==target.placement)recordDemoActivity(state,{at:new Date().toISOString(),type:'move',actor:admin?'admin':'teacher',memberId:target.id,name:target.name,from:prevMovePlacement,to:target.placement,device:admin?'':(session.deviceTag||'')});}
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
    const sharing=validateSharing(req.settings.teacherVisibility===undefined?'own':req.settings.teacherVisibility,req.settings.teacherSharedMemberIds===undefined?[]:req.settings.teacherSharedMemberIds,state);
    const nextSettings={...copy(req.settings),...sharing};
    if(nextSettings.acceptingUntil!==undefined&&nextSettings.acceptingUntil!==''){if(typeof nextSettings.acceptingUntil!=='string'||nextSettings.acceptingUntil.length>40||!Number.isFinite(Date.parse(nextSettings.acceptingUntil)))throw new ApiError('VALIDATION','입력 마감 기한 형식을 확인하세요.');const d=new Date(Date.parse(nextSettings.acceptingUntil)),y=d.getUTCFullYear();if(y<2000||y>2200)throw new ApiError('VALIDATION','입력 마감 기한 연도를 확인하세요.');nextSettings.acceptingUntil=d.toISOString();}
    if(nextSettings.notice!==undefined){if(typeof nextSettings.notice!=='string'||nextSettings.notice.trim().length>1000)throw new ApiError('VALIDATION','공지사항은 1,000자 이내로 입력하세요.');nextSettings.notice=nextSettings.notice.trim();}
    nextSettings.homonymNames=cleanHomonymNames(nextSettings.homonymNames);
    state.settings=nextSettings;
  }else if(action==='moveBatch'){
    for(const move of req.moves){slot(move.placement);const target=member(move.id),prev=target.placement||null;target.placement=move.placement||null;if(prev!==target.placement)recordDemoActivity(state,{at:new Date().toISOString(),type:'move',actor:admin?'admin':'teacher',memberId:target.id,name:target.name,from:prev,to:target.placement,device:admin?'':(session.deviceTag||'')});}
  }else if(action==='saveSnapshot'){
    state.snapshots.unshift({id:crypto.randomUUID(),name:req.name,createdAt:new Date().toISOString(),placements:state.members.map(m=>({id:m.id,placement:m.placement}))});state.snapshots=state.snapshots.slice(0,10);
  }else throw new ApiError('VALIDATION','지원하지 않는 요청입니다.');
  state.revision++;state.updatedAt=new Date().toISOString();storeDemo(state);
  return view(state,session);
}
function view(state,session){
  const safe=copy(state),admin=session.role==='admin',mode=['own','all','counts','shared'].includes(state.settings.teacherVisibility)?state.settings.teacherVisibility:'own',ids=Array.isArray(state.settings.teacherSharedMemberIds)?state.settings.teacherSharedMemberIds:[],allowed=mode==='shared'&&ids.includes(session.memberId),visibility=admin?'all':mode==='shared'?(allowed?'shared':'own'):mode,counts=new Map(),ordinal=new Map();
  const shown=state.members.filter(m=>admin||mode==='all'||m.id===session.memberId||allowed&&ids.includes(m.id));
  const anomalies=admin?computeAnomalyMap(state):null;
  state.members.forEach(m=>counts.set(m.name,(counts.get(m.name)||0)+1));safe.school=demoSchool?{id:demoSchool.id,name:demoSchool.name,legacyLinked:!!demoSchool.legacyLinked,...(admin?{teacherKey:demoSchool.teacherKey}:{})}:null;safe.schemaVersion=22;safe.viewRevision=state.viewRevision||0;safe.visibility=visibility;delete safe.deletedMembers;delete safe.recentAdminBatches;delete safe.activityLog;if(!admin){delete safe.settings.teacherSharedMemberIds;delete safe.settings.referenceNotes;delete safe.settings.homonymNames;}
  safe.occupancyScope='all';safe.occupancy={};state.members.forEach(m=>{const key=m.placement||'';safe.occupancy[key]=(safe.occupancy[key]||0)+1;});
  safe.members.forEach(m=>{const deviceCount=memberDeviceCount(m),anom=anomalies?.get(m.id);delete m.demoEntryKey;delete m.entryKeyHash;delete m.entryKeyHashes;delete m.browserKeyHashes;delete m.anomalyAck;delete m.pin;delete m.pinSalt;delete m.pinHash;delete m.demoDefaultPin;ordinal.set(m.name,(ordinal.get(m.name)||0)+1);m.sameNameCount=counts.get(m.name);m.displayName=counts.get(m.name)>1?`${m.name} · ${ordinal.get(m.name)}`:m.name;if(admin||m.id===session.memberId)m.deviceCount=deviceCount;if(admin){m.anomaly=!!anom?.active;m.anomalySummary=anom?.active?anom.summary:'';}if(!admin){delete m.adminColor;delete m.pin;if(m.id!==session.memberId){delete m.privateNote;delete m.identityNote;delete m.identityStatus;delete m.identityReviewedAt;}}});
  safe.members=safe.members.filter(m=>shown.some(item=>item.id===m.id));if(!admin)safe.snapshots=[];return safe;
}
function adminPositionsView(state){return {kind:'adminPositions',schemaVersion:22,revision:state.revision,viewRevision:state.viewRevision||0,updatedAt:state.updatedAt,placements:state.members.map(m=>[m.id,m.placement||null,m.updatedAt||null]),occupancyScope:'all',occupancy:state.members.reduce((all,m)=>{const key=m.placement||'';all[key]=(all[key]||0)+1;return all;},{})};}
function positionsView(state,session){
  const safe=view(state,session);
  return {kind:'positions',schemaVersion:22,revision:state.revision,viewRevision:state.viewRevision||0,updatedAt:state.updatedAt,own:safe.members.find(m=>m.id===session.memberId),occupancy:safe.occupancy,occupancyScope:'all',placements:safe.members.map(m=>[m.id,m.placement||null])};
}
function validateSharing(mode,ids,state){
  if(!['own','counts','all','shared'].includes(mode)||!Array.isArray(ids)||ids.length>1000||new Set(ids).size!==ids.length||ids.some(id=>typeof id!=='string'||!/^[-_a-zA-Z0-9]{1,100}$/.test(id)||!state.members.some(m=>m.id===id)))throw new ApiError('VALIDATION','공개 범위와 공유할 선생님 명단을 확인하세요.');
  return {teacherVisibility:mode,teacherSharedMemberIds:[...ids]};
}
