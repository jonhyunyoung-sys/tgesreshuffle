import {copy,groups} from './core.mjs';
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
  if(!response.ok || !result.ok)throw new ApiError(result.error?.code||'SERVER',result.error?.message||'서버 요청에 실패했습니다.');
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
export function resetDemo(){localStorage.removeItem(DEMO_KEY);sessionStorage.removeItem('jarimoeum-session-demo');location.reload();}
let sessions = new Map();
function demoRequest(action,req){
  const state=loadDemo();
  if(action==='login'){
    const admin=req.role==='admin';
    const member=state.members.find(m=>m.name===req.name?.trim()&&m.pin===req.password);
    if(admin?req.password!=='demo-admin-2027':!member)throw new ApiError('AUTH','이름 또는 비밀번호를 확인하세요.');
    const session={role:admin?'admin':'teacher',memberId:member?.id||null};
    const token=crypto.randomUUID();sessions.set(token,session);
    sessionStorage.setItem('jarimoeum-demo-auth',JSON.stringify({token,session}));
    return {token,session,state:view(state,session)};
  }
  let session=sessions.get(req.token);
  if(!session){try{const auth=JSON.parse(sessionStorage.getItem('jarimoeum-demo-auth'));if(auth?.token===req.token)session=auth.session;}catch(_){}}
  if(!session)throw new ApiError('UNAUTHORIZED','다시 로그인하세요.');
  if(action==='logout'){sessions.delete(req.token);sessionStorage.removeItem('jarimoeum-demo-auth');return {};}
  const admin=session.role==='admin';
  if(action==='getState')return view(state,session);
  if(!['move','updateProfile'].includes(action)&&!admin)throw new ApiError('FORBIDDEN','관리자만 사용할 수 있습니다.');
  if(req.revision!==state.revision)throw new ApiError('CONFLICT','다른 창에서 먼저 수정했습니다. 새로고침 후 다시 시도하세요.');
  const member=id=>{const m=state.members.find(m=>m.id===id);if(!m)throw new ApiError('VALIDATION','회원을 찾을 수 없습니다.');return m;};
  const slot=id=>{if(!groups(state.settings).some(g=>g.slots.some(s=>s.id===(id||''))))throw new ApiError('VALIDATION','없는 자리입니다.');};
  if(action==='move'){
    if(!admin&&(req.memberId!==session.memberId||!state.settings.accepting))throw new ApiError('FORBIDDEN','이 카드를 이동할 수 없습니다.');
    slot(req.placement);member(req.memberId).placement=req.placement||null;
  }else if(action==='updateProfile'){
    if(!state.settings.accepting)throw new ApiError('CLOSED','현재 희망 입력이 마감되었습니다.');
    const m=member(session.memberId);m.note=String(req.note||'').trim().slice(0,200);
    if(req.pin){if(!/^\d{4}$/.test(req.pin))throw new ApiError('VALIDATION','비밀번호는 숫자 4자리입니다.');m.pin=req.pin;}
  }else if(action==='createMembers'){
    const names=state.members.map(m=>m.name);
    for(const m of req.members){if(!m.name||names.includes(m.name)||!/^\d{4}$/.test(m.pin))throw new ApiError('VALIDATION','중복 이름이나 비밀번호 형식을 확인하세요.');names.push(m.name);}
    state.members.push(...req.members.map(m=>({...m,id:crypto.randomUUID(),placement:null,note:'',updatedAt:new Date().toISOString()})));
  }else if(action==='editMember'){
    if(!req.name||state.members.some(m=>m.id!==req.memberId&&m.name===req.name)||!/^\d{4}$/.test(req.pin))throw new ApiError('VALIDATION','중복 이름이나 비밀번호 형식을 확인하세요.');
    Object.assign(member(req.memberId),{name:req.name,pin:req.pin});
  }else if(action==='saveSettings'){
    const ids=groups(req.settings).flatMap(g=>g.slots.map(s=>s.id));
    if(state.members.some(m=>!ids.includes(m.placement||'')))throw new ApiError('VALIDATION','선생님이 배치된 자리는 삭제할 수 없습니다. 먼저 카드를 미배치로 옮겨주세요.');
    state.settings=copy(req.settings);
  }else if(action==='moveBatch'){
    for(const move of req.moves){slot(move.placement);member(move.id).placement=move.placement||null;}
  }else if(action==='saveSnapshot'){
    state.snapshots.unshift({id:crypto.randomUUID(),name:req.name,createdAt:new Date().toISOString(),placements:state.members.map(m=>({id:m.id,placement:m.placement}))});state.snapshots=state.snapshots.slice(0,10);
  }else throw new ApiError('VALIDATION','지원하지 않는 요청입니다.');
  state.revision++;state.updatedAt=new Date().toISOString();storeDemo(state);
  return view(state,session);
}
function view(state,session){const safe=copy(state);if(session.role!=='admin'){safe.members.forEach(m=>delete m.pin);safe.snapshots=[];}return safe;}
