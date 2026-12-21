import {groups,escapeHtml as h,slotLabel,isInputOpen} from './core.mjs';
export const visibilityLabels={own:'이름 비공개 · 신청 인원 공개',counts:'이름 비공개 · 신청 인원 공개',all:'상호 정보 전체 공개',shared:'지정 공유 · 전체 신청 인원 공개'};
export function occupancyFor(state){return state.occupancy&&(state.occupancyScope==='all'||state.schemaVersion>=7||['all','counts'].includes(state.visibility))?state.occupancy:null;}
export function slotOccupancy(state,slot){
  const occupancy=occupancyFor(state);if(!occupancy)return null;
  const raw=occupancy[slot.id]||0,total=Number.isFinite(raw)?Math.max(0,Math.floor(raw)):0;
  return {total,over:slot.capacity!==null&&total>slot.capacity,filled:slot.capacity===null?null:Math.min(total,slot.capacity),percent:slot.capacity===null?null:Math.min(100,Math.round(total/slot.capacity*100))};
}
export function teacherBoardHtml(state,memberId,{saving=false,backgroundOnly=false}={}){
  const all=state.visibility==='all'||state.visibility==='shared',counts=!!occupancyFor(state);
  const tones=new Map(['waiting',...state.settings.grades.map(group=>group.id),...state.settings.offices.map(group=>group.id)].map((id,index)=>[id,index%12]));
  const members=state.members.filter(m=>all||m.id===memberId),own=members.find(m=>m.id===memberId);
  const warning=counts?'':'<p class="occupancy-update" role="status">전체 신청 인원을 확인하려면 관리자가 최신 Code.gs를 적용하고 기존 배포를 새 버전으로 갱신해야 합니다. 위치선택 메뉴는 계속 사용할 수 있습니다.</p>';
  return warning+groups(state.settings).map(group=>{
    const statistics=group.slots.map(slot=>slotOccupancy(state,slot)),capacity=group.slots.reduce((sum,s)=>sum+(s.capacity||0),0),total=counts?statistics.reduce((sum,s)=>sum+s.total,0):0,filled=counts?statistics.reduce((sum,s)=>sum+(s.filled||0),0):0;
    const summary=counts?(capacity?`정원 ${filled} / ${capacity}명 채움 · 신청 ${total}명`:`미배치 ${total}명`):'전체 신청 인원 확인 필요';
    return `<article class="column ${group.type}" data-group="${h(group.id)}" data-column-tone="${tones.get(group.id)||0}"><header class="column-head"><h2>${h(group.name)}</h2><p class="group-occupancy" aria-label="${h(summary)}">${counts?(capacity?`충원 ${filled}/${capacity} · 신청 ${total}`:`미배치 ${total}명`):'인원 확인 필요'}</p></header><div class="teacher-slots">${group.slots.map(slot=>{
      const cards=members.filter(m=>(m.placement||'')===slot.id),stats=slotOccupancy(state,slot),total=stats?.total||0,mine=(own?.placement||'')===slot.id,hidden=counts?Math.max(0,total-cards.length):0;
      return `<section class="slot ${mine?'my-slot':''} ${stats?.over?'over':''}" data-slot="${h(slot.id)}"${slot.color?` data-slot-color="${h(slot.color)}"`:''}><div class="slot-header"><b>${h(slot.name)}</b>${counts?`<span class="slot-count" aria-label="신청 ${total}${slot.capacity===null?'명':` / 정원 ${slot.capacity}명`}${stats.over?` · ${total-slot.capacity}명 초과`:''}">${total}${slot.capacity===null?'명':`/${slot.capacity}명`}${stats.over?` +${total-slot.capacity}`:''}</span>`:''}</div>${stats&&slot.capacity!==null?`<div class="occupancy-track ${stats.over?'over':''}" role="progressbar" aria-label="${h(group.name+' '+slot.name)} 정원 충원" aria-valuemin="0" aria-valuemax="${slot.capacity}" aria-valuenow="${stats.filled}" aria-valuetext="신청 ${total}명, 정원 ${slot.capacity}명${stats.over?', 중복 신청으로 정원 초과':''}"><span style="width:${stats.percent}%"></span></div>`:''}${backgroundOnly?`<div class="teacher-own-dock" data-own-dock="${h(slot.id)}"></div>`:''}${cards.filter(m=>!backgroundOnly||m.id!==memberId).map(m=>m.id===memberId?`<div class="teacher-card mine own-card" tabindex="-1" data-card-member="${h(m.id)}" data-own-card draggable="${isInputOpen(state.settings)&&!saving}" ${saving?'aria-busy="true"':''}><span class="teacher-name">${h(m.displayName||m.name)}</span></div>`:`<div class="teacher-card peer-card" data-card-member="${h(m.id)}" data-peer-card="${h(m.id)}"><span class="teacher-name">${h(m.displayName||m.name)}</span></div>`).join('')}${hidden?`<p class="anonymous-count" aria-label="이름 비공개 신청 ${hidden}명">비공개 ${hidden}명</p>`:''}</section>`;
    }).join('')}</div></article>`;
  }).join('');
}
export function ownPlacementLabel(state,id){const own=state.members.find(m=>m.id===id);return slotLabel(state.settings,own?.placement);}
export function optimisticPlacement(state,id,placement){
  const next=structuredClone(state),member=next.members.find(m=>m.id===id);if(!member)throw new Error('본인 카드를 찾을 수 없습니다.');
  const before=member.placement||'';member.placement=placement||null;
  if(next.occupancy&&before!==(placement||'')){next.occupancy[before]=Math.max(0,(next.occupancy[before]||0)-1);next.occupancy[placement||'']=(next.occupancy[placement||'']||0)+1;}
  return next;
}
