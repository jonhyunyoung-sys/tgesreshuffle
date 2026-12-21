import {copy} from './core.mjs';

const normalizeName=value=>String(value??'').trim().normalize('NFC');
const timestamp=value=>{const parsed=Date.parse(value||'');return Number.isFinite(parsed)?parsed:0;};

export function memberFreshness(member,index=0){
  return [timestamp(member?.updatedAt),timestamp(member?.firstEnteredAt),timestamp(member?.createdAt),index];
}

function compareFreshness(a,b){
  for(let i=0;i<4;i++){if(a.score[i]!==b.score[i])return a.score[i]-b.score[i];}
  return 0;
}

export function planDuplicateCleanup(members=[],{ignoreNames=[]}={}){
  const ignored=new Set((Array.isArray(ignoreNames)?ignoreNames:[]).map(normalizeName).filter(Boolean));
  const byName=new Map();
  members.forEach((member,index)=>{
    const name=normalizeName(member?.name);
    if(!name||ignored.has(name))return;
    if(!byName.has(name))byName.set(name,[]);
    byName.get(name).push({member,index,score:memberFreshness(member,index)});
  });
  const groups=[],removeIds=[];
  for(const [name,rows] of byName){
    if(rows.length<2)continue;
    rows.sort((a,b)=>compareFreshness(b,a));
    const keep=rows[0].member;
    const remove=rows.slice(1).map(row=>row.member);
    groups.push({name,keep,remove});
    for(const item of remove)removeIds.push(item.id);
  }
  return {groups,removeIds,removedCount:removeIds.length};
}

export function deduplicateMembersState(state,{now=new Date().toISOString(),attachKeys=null}={}){
  const plan=planDuplicateCleanup(state?.members||[],{ignoreNames:state?.settings?.homonymNames||[]});
  if(!plan.removedCount)return {changed:false,state,groups:0,removed:0};
  const next=copy(state),byId=new Map(next.members.map(member=>[member.id,member])),removedSet=new Set(plan.removeIds);
  const replacementById=new Map();
  next.deletedMembers=Array.isArray(next.deletedMembers)?next.deletedMembers:[];
  for(const group of plan.groups){
    const keep=byId.get(group.keep.id);
    for(const item of group.remove){
      const removed=byId.get(item.id);
      if(!removed)continue;
      if(attachKeys)attachKeys(keep,removed);
      replacementById.set(removed.id,keep.id);
      next.deletedMembers.push({...copy(removed),deletedAt:now,deduplicatedInto:keep.id});
    }
  }
  next.deletedMembers=next.deletedMembers.slice(-200);
  if(Array.isArray(next.settings?.teacherSharedMemberIds)){
    const seen=new Set(),mapped=[];
    for(const id of next.settings.teacherSharedMemberIds){
      const resolved=replacementById.get(id)||id;
      if(removedSet.has(resolved)||seen.has(resolved))continue;
      seen.add(resolved);
      mapped.push(resolved);
    }
    next.settings.teacherSharedMemberIds=mapped;
  }
  next.snapshots=Array.isArray(next.snapshots)?next.snapshots:[];
  next.snapshots.unshift({
    id:'auto_dedupe_'+crypto.randomUUID(),
    name:'중복 이름 정리 전 자동 보관',
    createdAt:now,
    placements:state.members.map(member=>({id:member.id,placement:member.placement||null}))
  });
  next.snapshots=next.snapshots.slice(0,10);
  next.members=next.members.filter(member=>!removedSet.has(member.id));
  next.revision=state.revision+1;
  next.viewRevision=next.revision;
  next.updatedAt=now;
  return {changed:true,state:next,groups:plan.groups.length,removed:plan.removedCount};
}
