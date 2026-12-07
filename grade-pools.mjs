import {copy,classSlots,boardOrder,gradePoolKind} from './core.mjs';
export function gradePoolPair(name,total,key=crypto.randomUUID()){
  name=String(name||'').trim();if(!name||name.length>20)throw new Error('학년 이름은 1~20자로 입력하세요.');
  if(!Number.isInteger(total)||total<2||total>101)throw new Error('학년 전체 정원은 부장 1명을 포함해 2~101명입니다.');
  if(typeof key!=='string'||!/^[a-zA-Z0-9_-]{1,50}$/.test(key))throw new Error('학년 보드 ID가 올바르지 않습니다.');
  const general='gp_'+key,head='gh_'+key;
  return [{id:general,name,roles:[{id:general+'_s',name:'학년 희망',capacity:total-1}]},{id:head,name:name+' 학년부장',roles:[{id:head+'_s',name:'학년부장',capacity:1}]}];
}
export function convertGradesToPools(original,{keys=[]}={}){
  const next=copy(original),old=original.settings;if(!old.grades.length)throw new Error('전환할 반 구분 학년이 없습니다.');
  if(old.offices.length+old.grades.length*2>20)throw new Error('전환 후 정원형 보드가 서버 한도인 20개를 넘습니다. 현재 구성을 먼저 확인하세요.');
  const occupiedIds=new Set([...old.grades,...old.offices].flatMap(board=>[board.id,...(board.roles||[]).map(role=>role.id)])),mapping=new Map(),replacements=new Map(),summary=[],usedKeys=[];
  old.grades.forEach((grade,index)=>{
    const slots=classSlots(grade),total=slots.length;if(total<2)throw new Error(grade.name+'은 총정원이 1명이라 일반 교사와 부장 자리로 나눌 수 없습니다.');
    const key=keys[index]||crypto.randomUUID(),pair=gradePoolPair(grade.name,total,key);usedKeys.push(key);
    for(const board of pair)for(const id of [board.id,board.roles[0].id]){if(occupiedIds.has(id))throw new Error('전환할 보드 ID가 기존 자료와 중복됩니다.');occupiedIds.add(id);}
    const general=pair[0].id+':'+pair[0].roles[0].id,head=pair[1].id+':'+pair[1].roles[0].id;
    for(const slot of slots)mapping.set(grade.id+':'+slot.id,/학년\s*부장|^부장$/.test(slot.name.trim())?head:general);
    const members=original.members.filter(m=>slots.some(slot=>m.placement===grade.id+':'+slot.id));
    summary.push({name:grade.name,total,generalCapacity:total-1,headCapacity:1,generalAssigned:members.filter(m=>mapping.get(m.placement)===general).length,headAssigned:members.filter(m=>mapping.get(m.placement)===head).length});
    next.settings.offices.push(...pair);replacements.set(grade.id,pair.map(board=>board.id));
  });
  next.settings.grades=[];next.settings.boardOrder=boardOrder(old).flatMap(id=>replacements.get(id)||[id]);
  for(const member of next.members)if(mapping.has(member.placement))member.placement=mapping.get(member.placement);
  for(const snapshot of next.snapshots||[])for(const row of snapshot.placements)if(mapping.has(row.placement))row.placement=mapping.get(row.placement);
  return {state:next,summary,keys:usedKeys};
}
export const hasGradePools=settings=>settings.offices.some(board=>gradePoolKind(board));
