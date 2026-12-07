import {createTouchCardDrag} from './touch-card-drag.mjs';
import {roleMoveContext} from './role-move.mjs';
const MIME='application/x-jarimoeum-role';

export function createRoleDrag(board,viewport,{getState,canDrag,onStart=()=>{},onFinish=()=>{},onMove,onError=()=>{}}){
  let moving=null,native=false,suppressUntil=0;
  function clear(){board.querySelectorAll('.role-drop-before,.role-drop-after,.role-drop-into').forEach(node=>node.classList.remove('role-drop-before','role-drop-after','role-drop-into'));}
  function finish(){if(!moving)return;if(native)suppressUntil=Date.now()+450;native=false;moving=null;clear();onFinish();}
  function start(handle){if(!canDrag())return false;moving=handle.dataset.roleDrag;onStart();return true;}
  function target(node){return node?.closest('[data-slot]')||node?.closest('[data-group]');}
  function destination(node,point){
    const column=node?.closest('[data-group]');if(!column)throw new Error('학년 또는 교무실 직책 칸에 놓아주세요.');
    const boardId=column.dataset.group;roleMoveContext(getState().settings,moving,boardId);
    const slot=node.closest('[data-slot]'),rect=slot?.getBoundingClientRect();
    return {placement:moving,boardId,targetPlacement:slot?.dataset.slot||null,after:!!rect&&point.clientY>rect.top+rect.height/2};
  }
  const touch=createTouchCardDrag(board,viewport,{
    cardSelector:'[data-role-drag]',scrollPage:true,canDrag,
    onStart:handle=>start(handle),onFinish:finish,
    findTarget:node=>{const candidate=target(node);try{destination(candidate,{clientY:0});return candidate;}catch(_){return null;}},
    dropValue:(node,point)=>destination(node,point),
    onDrop:value=>{try{onMove(value);}catch(error){onError(error);}}
  });
  board.addEventListener('dragstart',event=>{
    if(event.defaultPrevented)return;const handle=event.target.closest('[data-role-drag]');if(!handle)return;
    if(!start(handle)){event.preventDefault();onError(new Error('현재 편집·저장이 끝난 뒤 직책을 이동해 주세요.'));return;}
    native=true;event.stopPropagation();event.dataTransfer.setData(MIME,moving);event.dataTransfer.effectAllowed='move';
    const preview=handle.closest('[data-slot]')?.querySelector?.('.slot-header');if(preview)event.dataTransfer.setDragImage?.(preview,12,12);
  },true);
  board.addEventListener('dragover',event=>{
    if(!moving||!Array.from(event.dataTransfer.types).includes(MIME))return;
    event.stopPropagation();event.preventDefault();clear();
    try{const node=target(event.target),value=destination(node,event);event.dataTransfer.dropEffect='move';node.classList.add(node.dataset.slot?(value.after?'role-drop-after':'role-drop-before'):'role-drop-into');}
    catch(_){event.dataTransfer.dropEffect='none';}
  },true);
  board.addEventListener('drop',event=>{
    if(!moving||!Array.from(event.dataTransfer.types).includes(MIME))return;
    event.stopPropagation();event.preventDefault();
    try{if(!canDrag())throw new Error('현재 편집·저장이 끝난 뒤 직책을 이동해 주세요.');onMove(destination(target(event.target),event));}catch(error){onError(error);}finally{finish();}
  },true);
  board.addEventListener('dragend',()=>finish(),true);
  board.addEventListener('click',event=>{if(Date.now()<suppressUntil&&event.target.closest('[data-role-drag]')){event.preventDefault();event.stopPropagation();}},true);
  window.addEventListener('blur',()=>{touch.cancel();finish();});
  return {cancel(){touch.cancel();finish();}};
}
