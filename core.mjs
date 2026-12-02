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
