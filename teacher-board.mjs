import {groups,escapeHtml as h,slotLabel} from './core.mjs';
export const visibilityLabels={own:'자신 정보만 확인 가능',counts:'타인 인원수만 공개',all:'상호 정보 전체 공개',shared:'허용된 선생님끼리 공유'};
export function teacherBoardHtml(state,memberId,{saving=false}={}){
  const all=state.visibility==='all'||state.visibility==='shared',counts=state.visibility==='counts'||all;
  const members=state.members.filter(m=>all||m.id===memberId),own=members.find(m=>m.id===memberId);
  return groups(state.settings).map(group=>`<article class="column ${group.type}"><header class="column-head"><h2>${h(group.name)}</h2></header><div class="teacher-slots">${group.slots.map(slot=>{
    const cards=members.filter(m=>(m.placement||'')===slot.id),total=counts?(state.occupancy?.[slot.id]||0):cards.length,mine=(own?.placement||'')===slot.id;
    return `<section class="slot ${mine?'my-slot':''} ${slot.capacity!==null&&total>slot.capacity?'over':''}" data-slot="${h(slot.id)}"><div class="slot-header"><b>${h(slot.name)}</b>${counts?`<span class="slot-count">${total}${slot.capacity!==null?' / '+slot.capacity:''}명</span>`:''}</div>${cards.map(m=>m.id===memberId?`<button class="teacher-card mine own-card" data-own-card draggable="${state.settings.accepting&&!saving}" ${saving?'aria-busy="true"':''}><span class="teacher-name">${h(m.displayName||m.name)} <small class="my-badge">나</small></span><span class="card-note">${saving?'저장 중…':'끌어서 이동 · 눌러 위치 선택'}</span></button>`:`<div class="teacher-card peer-card"><span class="teacher-name">${h(m.displayName||m.name)}</span>${m.note?`<span class="card-note">${h(m.note)}</span>`:''}</div>`).join('')}${!cards.length?`<button class="slot-target" data-place="${h(slot.id)}" ${!state.settings.accepting||saving?'disabled':''} aria-label="${h(group.name+' '+slot.name)}으로 내 카드 이동">여기로 이동</button>`:''}${state.visibility==='counts'&&total-(mine?1:0)>0?`<p class="anonymous-count">다른 선생님 ${total-(mine?1:0)}명</p>`:''}</section>`;
  }).join('')}</div></article>`).join('');
}
export function ownPlacementLabel(state,id){const own=state.members.find(m=>m.id===id);return slotLabel(state.settings,own?.placement);}
export function optimisticPlacement(state,id,placement){
  const next=structuredClone(state),member=next.members.find(m=>m.id===id);if(!member)throw new Error('본인 카드를 찾을 수 없습니다.');
  const before=member.placement||'';member.placement=placement||null;
  if(next.occupancy&&before!==(placement||'')){next.occupancy[before]=Math.max(0,(next.occupancy[before]||0)-1);next.occupancy[placement||'']=(next.occupancy[placement||'']||0)+1;}
  return next;
}
