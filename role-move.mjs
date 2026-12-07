import {copy,gradePoolKind} from './core.mjs';

export function roleMoveContext(settings,placement,boardId){
  const source=settings.offices.find(board=>board.roles.some(role=>`${board.id}:${role.id}`===placement));
  const target=settings.offices.find(board=>board.id===boardId);
  if(!source||!target)throw new Error('직책을 옮길 학년·교무실을 선택하세요.');
  if(gradePoolKind(source)==='head'||gradePoolKind(target)==='head')throw new Error('학년부장은 별도 정원 1명으로 유지합니다.');
  if(source!==target){
    if(source.roles.length<=1)throw new Error('마지막 직책은 보드 전체를 이동하거나 직책을 추가한 뒤 옮겨주세요.');
    if(target.roles.length>=30)throw new Error('직책은 보드당 최대 30개입니다.');
  }
  return {source,target};
}

// A cross-board move changes the compound placement ID. Move its teachers and
// saved plans in the same staged transaction, keeping role/member IDs intact.
export function moveRole(state,{placement,boardId,targetPlacement=null,after=false}){
  const {source,target}=roleMoveContext(state.settings,placement,boardId);
  if(targetPlacement&&!target.roles.some(role=>`${target.id}:${role.id}`===targetPlacement))throw new Error('기준 직책을 찾을 수 없습니다.');
  if(placement===targetPlacement&&source.id===target.id)return copy(state);
  const next=copy(state),from=next.settings.offices.find(b=>b.id===source.id),to=next.settings.offices.find(b=>b.id===target.id);
  const index=from.roles.findIndex(role=>`${from.id}:${role.id}`===placement),[role]=from.roles.splice(index,1);
  const destination=targetPlacement?to.roles.findIndex(r=>`${to.id}:${r.id}`===targetPlacement)+(after?1:0):to.roles.length;
  to.roles.splice(destination,0,role);
  if(from.id!==to.id){
    const destinationId=`${to.id}:${role.id}`;
    for(const member of next.members)if(member.placement===placement)member.placement=destinationId;
    for(const plan of next.snapshots||[])for(const member of plan.placements||[])if(member.placement===placement)member.placement=destinationId;
  }
  return next;
}
