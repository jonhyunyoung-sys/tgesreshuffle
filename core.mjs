export const copy = value => JSON.parse(JSON.stringify(value));
export const escapeHtml = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export function groups(settings) {
  return [
    { id: 'waiting', name: '아직 고민 중', type: 'waiting', subtitle: '희망 자리를 천천히 골라주세요', slots: [{id: '', name: '미배치', capacity: null}] },
    ...settings.grades.map(g => ({ id: g.id, name: g.name, type: 'grade', subtitle: `${g.classes}개 반 · 담임 희망`, slots: Array.from({length: g.classes}, (_, i) => ({id: `${g.id}:c${i+1}`, name: `${i+1}반`, capacity: 1})) })),
    ...settings.offices.map(o => ({ id: o.id, name: o.name, type: 'office', subtitle: `${o.roles.reduce((s,r)=>s+r.capacity,0)}명 · 업무 희망`, slots: o.roles.map(r => ({id: `${o.id}:${r.id}`, name: r.name, capacity: r.capacity})) }))
  ];
}
export function slotLabel(settings, id) {
  for (const group of groups(settings)) {
    const slot = group.slots.find(s => s.id === (id || ''));
    if (slot) return group.type === 'waiting' ? '미배치' : `${group.name} · ${slot.name}`;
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
  if(group===null){
    if(index<0)throw new Error('삭제할 보드를 찾을 수 없습니다.');
    next[key].splice(index,1);
  }else if(index>=0){
    if(group.id!==id)throw new Error('기존 보드 ID는 변경할 수 없습니다.');
    next[key][index]=copy(group);
  }else{
    if(id!==null)throw new Error('수정할 보드를 찾을 수 없습니다. 최신 보드를 다시 불러오세요.');
    if(next[key].length>=(type==='grade'?12:20))throw new Error(type==='grade'?'학년은 최대 12개입니다.':'교무실은 최대 20개입니다.');
    next[key].push(copy(group));
  }
  return next;
}
export function membersInRemovedSlots(members,nextSettings) {
  const valid=new Set(groups(nextSettings).flatMap(g=>g.slots.map(s=>s.id)));
  return members.filter(member=>!valid.has(member.placement||''));
}
