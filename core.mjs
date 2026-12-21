export const copy = value => JSON.parse(JSON.stringify(value));
export const escapeHtml = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const VALID_SLOT_COLORS=new Set(['','red','orange','yellow','green','blue','purple','gray']);
function cleanSlotColor(value){
  if(value===undefined||value===null||value==='')return '';
  if(typeof value!=='string'||!VALID_SLOT_COLORS.has(value))throw new Error('직급 색상을 확인하세요.');
  return value;
}
function normalizeSlotColors(group,slotKey){
  if(!Array.isArray(group?.[slotKey]))return group;
  for(const item of group[slotKey]){const color=cleanSlotColor(item.color);if(color)item.color=color;else delete item.color;}
  return group;
}
// Capacity-bearing grade boards use the existing generic board/role server format.
export function gradePoolKind(board){
  if(!board||!Array.isArray(board.roles)||!board.roles.length)return null;
  return /^gp_[a-zA-Z0-9_-]+$/.test(board.id)?'general':/^gh_[a-zA-Z0-9_-]+$/.test(board.id)?'head':null;
}
export function classSlots(grade){
  return grade.classSlots?copy(grade.classSlots):Array.from({length:grade.classes},(_,i)=>({id:`c${i+1}`,name:`${i+1}반`}));
}
export function resizeGrade(grade,count){
  if(!Number.isInteger(count)||count<1||count>30)throw new Error('반 수는 1~30개로 설정하세요.');
  if(!grade.classSlots)return {...copy(grade),classes:count};
  const slots=classSlots(grade).slice(0,count);
  while(slots.length<count){let n=1;while(slots.some(s=>s.name===`${n}반`))n++;slots.push({id:'c_'+crypto.randomUUID(),name:`${n}반`});}
  return {...copy(grade),classes:count,classSlots:slots};
}
export function boardOrder(settings){
  const ids=[...settings.grades,...settings.offices].map(g=>g.id);
  return [...new Set([...(settings.boardOrder||[]).filter(id=>ids.includes(id)),...ids])];
}
export function groups(settings) {
  const boards=[
    ...settings.grades.map(g => ({ id: g.id, name: g.name, type: 'grade', subtitle: `${g.classes}개 반 · 담임 희망`, slots: classSlots(g).map(s=>({id:`${g.id}:${s.id}`,name:s.name,capacity:1,...(s.color?{color:s.color}:{})})) })),
    ...settings.offices.map(o => {const poolKind=gradePoolKind(o);return { id: o.id, name: o.name, type: poolKind?'grade':'office', ...(poolKind?{poolKind}:{}), subtitle: `${o.roles.reduce((s,r)=>s+r.capacity,0)}명 · ${poolKind==='head'?'학년부장':poolKind?'학년 희망':'업무 희망'}`, slots: o.roles.map(r => ({id: `${o.id}:${r.id}`, name: r.name, capacity: r.capacity,...(r.color?{color:r.color}:{})})) };})
  ];
  return [{id:'waiting',name:'아직 고민 중',type:'waiting',subtitle:'희망 자리를 천천히 골라주세요',slots:[{id:'',name:'미배치',capacity:null}]},...boardOrder(settings).map(id=>boards.find(g=>g.id===id))];
}
export function slotLabel(settings, id) {
  for (const group of groups(settings)) {
    const slot = group.slots.find(s => s.id === (id || ''));
    if (slot) return group.type === 'waiting' ? '미배치' : group.poolKind&&group.slots.length===1?group.name:`${group.name} · ${slot.name}`;
  }
  return '삭제된 자리';
}
export function metrics(state) {
  const placed = state.members.filter(m => m.placement).length;
  const conflicts = groups(state.settings).flatMap(g=>g.slots).filter(s=>s.capacity !== null && state.members.filter(m=>m.placement===s.id).length>s.capacity).length;
  return {total:state.members.length,placed,waiting:state.members.length-placed,conflicts};
}
export function simulationChanges(original, draft) {
  return draft.members.filter(m=>original.members.find(old=>old.id===m.id)?.placement !== m.placement).map(m=>({id:m.id, placement:m.placement}));
}
export function csvCell(value) {
  let text = String(value ?? '');
  if (/^[=+\-@\t\r]/.test(text)) text = "'" + text;
  return '"' + text.replaceAll('"', '""') + '"';
}

// 이름을 수정해도 기존 카드가 연결된 학년·교무실·직급 ID는 유지합니다.
export function settingsWithGroup(settings,type,id,group) {
  if(!['grade','office'].includes(type))throw new Error('보드 유형이 올바르지 않습니다.');
  const next=copy(settings),key=type==='grade'?'grades':'offices';
  const index=next[key].findIndex(item=>item.id===id);
  if(type==='office'&&index>=0&&group&&gradePoolKind(next[key][index])){
    const kind=gradePoolKind(next[key][index]);if(gradePoolKind(group)!==kind||kind==='head'&&group.roles.length!==1)throw new Error('학년부장 보드는 정원 자리 1개를 유지해야 합니다.');
    if(kind==='head'&&group.roles[0].capacity!==1)throw new Error('학년부장 정원은 1명입니다.');
  }
  if(group===null){
    if(index<0)throw new Error('삭제할 보드를 찾을 수 없습니다.');
    next[key].splice(index,1);
  }else if(index>=0){
    if(group.id!==id)throw new Error('기존 보드 ID는 변경할 수 없습니다.');
    const prepared=type==='grade'&&group.classSlots?resizeGrade(group,group.classes):copy(group);
    next[key][index]=normalizeSlotColors(prepared,type==='grade'?'classSlots':'roles');
  }else{
    if(id!==null)throw new Error('수정할 보드를 찾을 수 없습니다. 최신 보드를 다시 불러오세요.');
    if(next[key].length>=(type==='grade'?12:20))throw new Error(type==='grade'?'학년은 최대 12개입니다.':'교무실은 최대 20개입니다.');
    next[key].push(normalizeSlotColors(copy(group),type==='grade'?'classSlots':'roles'));
  }
  if(next.boardOrder)next.boardOrder=boardOrder(next);
  return next;
}
export function membersInRemovedSlots(members,nextSettings) {
  const valid=new Set(groups(nextSettings).flatMap(g=>g.slots.map(s=>s.id)));
  return members.filter(member=>!valid.has(member.placement||''));
}
export function settingsWithSlot(settings,groupId,slotId,value){
  const next=copy(settings),grade=next.grades.find(g=>g.id===groupId),office=next.offices.find(o=>o.id===groupId);
  if(!grade&&!office)throw new Error('보드를 찾을 수 없습니다.');
  const list=grade?classSlots(grade):office.roles;
  const index=list.findIndex(s=>`${groupId}:${s.id}`===slotId);
  if(index<0)throw new Error('반·직급을 찾을 수 없습니다.');
  if(value===null){if(list.length<=1)throw new Error('마지막 반·직급은 보드 전체 삭제로 지워주세요.');list.splice(index,1);}
  else{const name=String(value.name||'').trim();if(!name||name.length>30)throw new Error('이름은 1~30자로 입력하세요.');list[index].name=name;if(Object.hasOwn(value,'color')&&value.color!==undefined){const color=cleanSlotColor(value.color);if(color)list[index].color=color;else delete list[index].color;}if(office){if(!Number.isInteger(value.capacity)||value.capacity<1||value.capacity>100)throw new Error('정원은 1~100명으로 설정하세요.');if(gradePoolKind(office)==='head'&&value.capacity!==1)throw new Error('학년부장 정원은 1명입니다.');list[index].capacity=value.capacity;}}
  if(grade){grade.classSlots=list;grade.classes=list.length;}else office.roles=list;
  return next;
}
export function reorderBoard(settings,movingId,targetId,after=false){
  const next=copy(settings),ids=boardOrder(settings);
  if(!ids.includes(movingId)||!ids.includes(targetId))throw new Error('이동할 보드를 찾을 수 없습니다.');
  if(movingId===targetId)return next;
  ids.splice(ids.indexOf(movingId),1);ids.splice(ids.indexOf(targetId)+(after?1:0),0,movingId);next.boardOrder=ids;
  return next;
}
export function inputLockStatus(settings,now=Date.now()){
  if(settings?.accepting===false)return {open:false,reason:'manual',until:''};
  const raw=typeof settings?.acceptingUntil==='string'?settings.acceptingUntil.trim():'';
  if(raw){
    const ms=Date.parse(raw);
    if(Number.isFinite(ms)){
      if(now>=ms)return {open:false,reason:'expired',until:raw};
      return {open:true,reason:'scheduled',until:raw};
    }
  }
  return {open:true,reason:'open',until:''};
}
export function isInputOpen(settings,now=Date.now()){return inputLockStatus(settings,now).open;}
export function formatDeadline(iso,now=new Date()){
  if(!iso||typeof iso!=='string')return '';
  const date=new Date(iso);
  if(Number.isNaN(date.getTime()))return '';
  const options={month:'numeric',day:'numeric',weekday:'short',hour:'2-digit',minute:'2-digit',hour12:false};
  if(date.getFullYear()!==now.getFullYear())options.year='numeric';
  return date.toLocaleString('ko-KR',options);
}
export function toDatetimeLocalValue(iso){
  if(!iso||typeof iso!=='string')return '';
  const date=new Date(iso);
  if(Number.isNaN(date.getTime()))return '';
  const pad=n=>String(n).padStart(2,'0');
  return `${date.getFullYear()}-${pad(date.getMonth()+1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}
export function fromDatetimeLocalValue(value){
  const text=String(value??'').trim();
  if(!text)return '';
  const match=text.match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/);
  if(!match)throw new Error('마감 기한 날짜와 시간을 올바르게 입력하세요.');
  const [,y,m,d,hh,mm]=match.map(Number);
  const date=new Date(y,m-1,d,hh,mm,0,0);
  if(Number.isNaN(date.getTime())||date.getFullYear()!==y||date.getMonth()!==m-1||date.getDate()!==d||y<2000||y>2200)throw new Error('마감 기한 날짜와 시간을 올바르게 입력하세요.');
  return date.toISOString();
}
