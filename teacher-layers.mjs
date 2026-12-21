import {createAdminBoardRenderer} from './admin-board-render.mjs';
import {teacherBoardHtml,slotOccupancy} from './teacher-board.mjs';
import {groups,isInputOpen} from './core.mjs';

const setText=(node,value)=>{if(node&&node.textContent!==value)node.textContent=value;};
const setAttr=(node,key,value)=>{if(node&&node.getAttribute(key)!==String(value))node.setAttribute(key,String(value));};
// The background owns peer cards and docks. This renderer alone owns the movable card.
export function createTeacherLayers(board,{renderer=null}={}){
  const doc=board.ownerDocument||globalThis.document,separated=typeof doc?.createElement==='function'&&typeof board.querySelectorAll==='function';
  const background=renderer||createAdminBoardRenderer(board,{preserveChildren:node=>node.hasAttribute?.('data-own-dock')});
  let actor=null,actorId=null,previous=null,shape='',slots=new Map(),docks=new Map(),columns=new Map(),deferred=false,unavailable=false;
  function index(){slots=new Map(Array.from(board.querySelectorAll('[data-slot]')).map(node=>[node.dataset.slot,node]));docks=new Map(Array.from(board.querySelectorAll('[data-own-dock]')).map(node=>[node.dataset.ownDock,node]));columns=new Map(Array.from(board.querySelectorAll('[data-group]')).map(node=>[node.dataset.group,node]));}
  function stats(state,placements){
    const affected=new Set(placements);for(const group of groups(state.settings)){
      if(!group.slots.some(slot=>affected.has(slot.id)))continue;
      for(const slot of group.slots){
        if(!affected.has(slot.id))continue;const node=slots.get(slot.id),value=slotOccupancy(state,slot);if(!node||!value)continue;
        node.classList.toggle('over',value.over);const count=node.querySelector('.slot-count');setText(count,`${value.total}${slot.capacity===null?'명':`/${slot.capacity}명`}${value.over?` +${value.total-slot.capacity}`:''}`);
        setAttr(count,'aria-label',`신청 ${value.total}${slot.capacity===null?'명':` / 정원 ${slot.capacity}명`}${value.over?` · ${value.total-slot.capacity}명 초과`:''}`);
        const track=node.querySelector('.occupancy-track');if(track){track.classList.toggle('over',value.over);setAttr(track,'aria-valuenow',value.filled);setAttr(track,'aria-valuetext',`신청 ${value.total}명, 정원 ${slot.capacity}명${value.over?', 중복 신청으로 정원 초과':''}`);const bar=track.querySelector('span');if(bar&&bar.style.width!==value.percent+'%')bar.style.width=value.percent+'%';}
      }
      const values=group.slots.map(slot=>slotOccupancy(state,slot));if(values.some(value=>!value))continue;
      const capacity=group.slots.reduce((sum,slot)=>sum+(slot.capacity||0),0),total=values.reduce((sum,value)=>sum+value.total,0),filled=values.reduce((sum,value)=>sum+(value.filled||0),0),summary=columns.get(group.id)?.querySelector('.group-occupancy');
      setText(summary,capacity?`충원 ${filled}/${capacity} · 신청 ${total}`:`미배치 ${total}명`);setAttr(summary,'aria-label',capacity?`정원 ${filled} / ${capacity}명 채움 · 신청 ${total}명`:`미배치 ${total}명`);
    }
  }
  return {
    get separated(){return separated;},get card(){return actor;},get deferred(){return deferred;},get unavailable(){return unavailable;},
    hasDock(placement){return !separated||docks.has(placement||'');},
    renderBackground(state,id,{gesture=false}={}){
      if(!separated)return background.render(teacherBoardHtml(state,id));
      const nextShape=JSON.stringify(groups(state.settings).map(group=>[group.id,group.slots.map(slot=>slot.id)]));
      if(gesture&&shape&&nextShape!==shape){deferred=true;return false;}
      const changed=background.render(teacherBoardHtml(state,id,{backgroundOnly:true}));if(changed||!docks.size)index();shape=nextShape;deferred=false;return changed;
    },
    renderActor(state,id){
      if(!separated)return background.render(teacherBoardHtml(state,id));
      const own=state.members.find(member=>member.id===id);if(!own)return false;const requested=own.placement||'';unavailable=!docks.has(requested);const destination=unavailable?'':requested,dock=docks.get(destination);if(!dock)return false;let changed=false;
      if(!actor||actorId!==id){actor?.remove();actor=doc.createElement('div');actor.className='teacher-card mine own-card';actor.setAttribute('tabindex','-1');actor.setAttribute('data-card-member',id);actor.setAttribute('data-own-card','');const name=doc.createElement('span');name.className='teacher-name';actor.append(name);actorId=id;previous=null;changed=true;}
      const name=actor.querySelector('.teacher-name'),label=own.displayName||own.name;if(name.textContent!==label){name.textContent=label;changed=true;}setAttr(actor,'draggable',isInputOpen(state.settings));
      if(unavailable)setAttr(actor,'aria-label',label+' · 이전 자리가 변경되었습니다. 위치를 다시 골라 주세요.');else actor.removeAttribute('aria-label');
      if(actor.parentElement!==dock){dock.append(actor);changed=true;}
      if(previous!==destination){slots.get(previous)?.classList.remove('my-slot');slots.get(destination)?.classList.add('my-slot');stats(state,[previous,destination]);previous=destination;changed=true;}
      return changed;
    },
    clear(){actor?.remove();actor=null;actorId=null;previous=null;shape='';deferred=false;unavailable=false;slots.clear();docks.clear();columns.clear();background.invalidate?.();}
  };
}
