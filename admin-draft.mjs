import {CARD_COLORS} from './inline-card.mjs';
import {copy,groups} from './core.mjs';
import {expandAdminPositions} from './admin-positions.mjs';
import {convertGradesToPools} from './grade-pools.mjs';
import {moveRole} from './role-move.mjs';
const fields=['name','placement','note','privateNote','adminColor','identityNote','identityStatus','identityReviewedAt'];
const value=(m,key)=>key==='placement'||key==='identityReviewedAt'?(m[key]||null):key==='identityStatus'?(m[key]||'none'):(m[key]||'');
const editable=m=>Object.fromEntries(fields.map(key=>[key,value(m,key)]));
const equal=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
function member(state,id){const m=state.members.find(m=>m.id===id);if(!m)throw new Error('선생님 카드를 찾을 수 없습니다.');return m;}
function validate(state){
  const slots=new Set(groups(state.settings).flatMap(g=>g.slots.map(s=>s.id)));if(state.members.length>1000)throw new Error('선생님은 최대 1,000명입니다.');
  for(const g of state.settings.grades||[])for(const s of g.classSlots||[])if(s.color&&!CARD_COLORS.some(c=>c.value===s.color))throw new Error('직급 색상을 확인하세요.');
  for(const o of state.settings.offices||[])for(const r of o.roles||[])if(r.color&&!CARD_COLORS.some(c=>c.value===r.color))throw new Error('직급 색상을 확인하세요.');
  for(const m of state.members){if(!m.name||m.name.length>30||m.note?.length>200||m.identityNote?.length>100||m.privateNote?.length>1000||!CARD_COLORS.some(c=>c.value===(m.adminColor||'')))throw new Error('이름과 메모 길이를 확인하세요.');if(!slots.has(m.placement||''))throw new Error('선생님이 있는 자리는 먼저 카드를 옮긴 뒤 삭제하세요.');}
}
export function adminPatch(base,draft){
  const before=new Map(base.members.map(m=>[m.id,m])),after=new Map(draft.members.map(m=>[m.id,m])),patch={create:[],update:[],remove:[]};
  for(const m of draft.members){const old=before.get(m.id);if(!old){patch.create.push({id:m.id,...editable(m)});continue;}const changed=fields.filter(key=>!equal(value(old,key),value(m,key)));if(changed.some(key=>key==='identityStatus'||key==='identityReviewedAt')&&!changed.includes('identityNote'))changed.push('identityNote');if(changed.length)patch.update.push({id:m.id,before:Object.fromEntries(changed.map(key=>[key,value(old,key)])),after:Object.fromEntries(changed.map(key=>[key,value(m,key)]))});}
  for(const m of base.members)if(!after.has(m.id))patch.remove.push({id:m.id,before:editable(m)});
  if(!equal(base.settings,draft.settings))patch.settings={before:base.settings,after:draft.settings};
  if(!equal(base.snapshots,draft.snapshots))patch.snapshots={before:base.snapshots,after:draft.snapshots};
  return patch;
}
function mergeRemote(base,local,latest){
  const patch=adminPatch(base,local),next=copy(latest),baseline=copy(latest);let conflicts=0;
  const baseById=new Map(base.members.map(m=>[m.id,m])),localById=new Map(local.members.map(m=>[m.id,m])),latestById=new Map(latest.members.map(m=>[m.id,m])),nextById=new Map(next.members.map(m=>[m.id,m])),baselineById=new Map(baseline.members.map(m=>[m.id,m]));
  for(const row of patch.update){
    const current=latestById.get(row.id);
    if(!current){const oldMember=copy(baseById.get(row.id)||member(base,row.id)),newMember=copy(localById.get(row.id)||member(local,row.id));baseline.members.push(oldMember);baselineById.set(oldMember.id,oldMember);next.members.push(newMember);nextById.set(newMember.id,newMember);conflicts++;continue;}
    const nextMember=nextById.get(row.id),baseMember=baselineById.get(row.id);
    for(const key of Object.keys(row.after))if(!equal(value(current,key),row.after[key])){
      nextMember[key]=copy(row.after[key]);baseMember[key]=copy(row.before[key]);if(!equal(value(current,key),row.before[key]))conflicts++;
    }
  }
  const removedIds=new Set();
  for(const row of patch.remove){const current=latestById.get(row.id);if(!current)continue;if(!equal(editable(current),row.before))conflicts++;removedIds.add(row.id);Object.assign(baselineById.get(row.id)||member(baseline,row.id),copy(row.before));}
  if(removedIds.size){next.members=next.members.filter(m=>!removedIds.has(m.id));for(const id of removedIds)nextById.delete(id);}
  const replaceIds=new Set();
  for(const row of patch.create){const current=latestById.get(row.id);if(current&&equal(editable(current),editable(row)))continue;replaceIds.add(row.id);if(current)conflicts++;}
  if(replaceIds.size){
    baseline.members=baseline.members.filter(m=>!replaceIds.has(m.id));next.members=next.members.filter(m=>!replaceIds.has(m.id));
    for(const row of patch.create)if(replaceIds.has(row.id))next.members.push(copy(localById.get(row.id)||member(local,row.id)));
  }
  for(const key of ['settings','snapshots'])if(patch[key]&&!equal(patch[key].after,latest[key])){next[key]=copy(patch[key].after);baseline[key]=copy(patch[key].before);if(!equal(patch[key].before,latest[key]))conflicts++;}
  validate(next);const totals=new Map(),ordinals=new Map();next.members.forEach(m=>totals.set(m.name,(totals.get(m.name)||0)+1));next.members.forEach(m=>{ordinals.set(m.name,(ordinals.get(m.name)||0)+1);m.sameNameCount=totals.get(m.name);m.displayName=m.sameNameCount>1?`${m.name} · ${ordinals.get(m.name)}`:m.name;});
  return {state:next,base:baseline,conflicts};
}
export class AdminDraft{
  constructor(state,send){this.send=send;this.pending=false;this.replace(state);}
  replace(state){this.base=copy(state);this.state=copy(state);this.latest=copy(state);this.remoteConflicts=0;this.history=[];this._historyBase=new WeakMap();this.batchId=null;this._patchCache=null;}
  applyBoardControls(updated){
    if(!this.dirty){this.replace(updated);return true;}
    const keys=['accepting','acceptingUntil','notice','homonymNames'];
    const targets=[this.base,this.state,this.latest,...this.history.map(item=>this._historyBase.get(item)).filter(Boolean)];
    for(const target of targets){
      if(!target?.settings)continue;
      for(const key of keys){
        if(Object.hasOwn(updated.settings||{},key))target.settings[key]=updated.settings[key];
        else delete target.settings[key];
      }
      if(Number(updated.schemaVersion)>0)target.schemaVersion=Math.max(Number(target.schemaVersion)||0,Number(updated.schemaVersion));
    }
    this._patchCache=null;
    if(!this.receive(updated)){this.latest=copy(updated);this.base.revision=updated.revision;this.state.revision=updated.revision;this.base.updatedAt=updated.updatedAt;this.state.updatedAt=updated.updatedAt;}
    return true;
  }
  applyMemberAnomaly(memberId,updated){
    if(!this.dirty){this.replace(updated);return true;}
    const fresh=updated?.members?.find(m=>m.id===memberId);
    const targets=[this.base,this.state,this.latest,...this.history.map(item=>this._historyBase.get(item)).filter(Boolean)];
    for(const target of targets){
      if(!target)continue;
      if(Number(updated.schemaVersion)>0)target.schemaVersion=Math.max(Number(target.schemaVersion)||0,Number(updated.schemaVersion));
      const row=target.members?.find(m=>m.id===memberId);
      if(row&&fresh){row.anomaly=!!fresh.anomaly;row.anomalySummary=fresh.anomalySummary||'';}
    }
    this._patchCache=null;
    if(!this.receive(updated)){this.latest=copy(updated);this.base.revision=updated.revision;this.state.revision=updated.revision;this.base.updatedAt=updated.updatedAt;this.state.updatedAt=updated.updatedAt;}
    return true;
  }
  receive(latest){
    latest=expandAdminPositions(this.latest,latest);
    if(this.pending||this.batchId)return false;if(latest.revision<=this.latest.revision)return true;
    try{const merged=mergeRemote(this.base,this.state,latest);this.base=merged.base;this.state=merged.state;this.latest=copy(latest);this.remoteConflicts=merged.conflicts;this._patchCache=null;return true;}catch(_){return false;}
  }
  confirmDrop(result,patch){
    result=expandAdminPositions(this.latest,result);
    this._patchCache=null;
    const latest=result.revision>=this.latest.revision?result:this.latest;
    const expected=new Map(this.latest.members.map(member=>[member.id,member.placement||null]));for(const row of patch.update)if(Object.hasOwn(row.after,'placement'))expected.set(row.id,row.after.placement);
    const placementOnly=Number.isInteger(latest.viewRevision)&&latest.viewRevision===this.latest.viewRevision&&!patch.settings&&!patch.create.length&&patch.update.every(row=>Object.keys(row.after).every(key=>key==='placement'))&&latest.members.length===expected.size&&latest.members.every(member=>expected.has(member.id)&&expected.get(member.id)===(member.placement||null))&&equal(latest.snapshots,this.latest.snapshots);
    const bases=new Set([this.base,...this.history.map(item=>this._historyBase.get(item)).filter(Boolean)]);
    for(const targetBase of bases){
      for(const row of [...patch.update,...patch.create]){const saved=latest.members.find(m=>m.id===row.id);if(!saved)continue;let base=targetBase.members.find(m=>m.id===row.id);if(!base){targetBase.members.push(copy(saved));base=targetBase.members.at(-1);}base.placement=saved.placement||null;}
      if(patch.settings){if(latest.settings.boardOrder)targetBase.settings.boardOrder=copy(latest.settings.boardOrder);else delete targetBase.settings.boardOrder;}
    }
    if(latest.revision===this.latest.revision)return;
    // Acknowledging only our moves does not require rebasing every undo snapshot.
    if(placementOnly){this.latest=copy(latest);for(const target of [this.base,this.state]){target.revision=latest.revision;target.updatedAt=latest.updatedAt;target.schemaVersion=latest.schemaVersion;}return;}
    if(!this.receive(latest)){this.latest=copy(latest);this.base.revision=latest.revision;}
  }
  get patch(){return this._patchCache||=adminPatch(this.base,this.state);}
  get summary(){const p=this.patch;return {created:p.create.length,updated:p.update.length,removed:p.remove.length,settings:!!p.settings,snapshots:!!p.snapshots};}
  get dirty(){const s=this.summary;return !!(s.created||s.updated||s.removed||s.settings||s.snapshots);}
  stage(action,req={}){
    if(this.pending)throw new Error('서버 반영 중입니다.');const next=copy(this.state),now=new Date().toISOString();
    if(action==='move')member(next,req.memberId).placement=req.placement||null;
    else if(action==='moveBatch'){for(const move of req.moves)member(next,move.id).placement=move.placement||null;}
    else if(action==='gradePools')Object.assign(next,convertGradesToPools(next,{keys:req.keys}).state);
    else if(action==='moveRole')Object.assign(next,moveRole(next,req));
    else if(action==='createMembers'){
      if(!Array.isArray(req.members)||!req.members.length||req.members.length>200)throw new Error('한 번에 1~200명을 추가하세요.');
      for(const input of req.members){const name=String(input.name||'').trim().normalize('NFC');if(next.members.some(m=>m.name===name))throw new Error(name+' 이름이 이미 있습니다. 기존 카드를 확인하세요.');next.members.push({id:input.id||crypto.randomUUID(),name,placement:input.placement||null,note:input.note||'',privateNote:'',adminColor:input.adminColor||'',identityNote:input.identityNote||'',identityStatus:'none',updatedAt:now});}
    }else if(action==='editMember'){
      const m=member(next,req.memberId),name=String(req.name||'').trim().normalize('NFC');if(name!==m.name&&next.members.some(other=>other.id!==m.id&&other.name===name))throw new Error('이름이 중복됩니다.');m.name=name;
      for(const key of ['placement','note','identityNote','adminColor'])if(Object.hasOwn(req,key)){if(key==='identityNote'&&m.identityNote!==req[key])m.identityStatus=req[key]?'pending':'none';m[key]=req[key];}
      if(Object.hasOwn(req,'identityReviewed')){m.identityStatus=m.identityNote?(req.identityReviewed?'confirmed':'pending'):'none';m.identityReviewedAt=req.identityReviewed&&m.identityNote?now:null;}
    }else if(action==='deleteMember'){member(next,req.memberId);next.members=next.members.filter(m=>m.id!==req.memberId);if(next.settings.teacherSharedMemberIds)next.settings.teacherSharedMemberIds=next.settings.teacherSharedMemberIds.filter(id=>id!==req.memberId);}
    else if(action==='saveSettings')next.settings=copy(req.settings);
    else if(action==='saveSharing'){if(!['own','counts','all','shared'].includes(req.teacherVisibility)||!Array.isArray(req.teacherSharedMemberIds)||req.teacherSharedMemberIds.some(id=>!next.members.some(m=>m.id===id)))throw new Error('공개 범위와 공유 명단을 확인하세요.');next.settings.teacherVisibility=req.teacherVisibility;next.settings.teacherSharedMemberIds=[...new Set(req.teacherSharedMemberIds)];}
    else if(action==='reviewIdentity'){const m=member(next,req.memberId);if(!m.identityNote)throw new Error('확인할 메모가 없습니다.');m.identityStatus='confirmed';m.identityReviewedAt=now;}
    else if(action==='saveSnapshot'){const name=String(req.name||'').trim();if(!name||name.length>40)throw new Error('배치안 이름을 1~40자로 입력하세요.');next.snapshots.unshift({id:crypto.randomUUID(),name,createdAt:now,placements:next.members.map(m=>({id:m.id,placement:m.placement||null}))});next.snapshots=next.snapshots.slice(0,10);}
    else throw new Error('지원하지 않는 임시 편집입니다.');
    validate(next);const totals=new Map(),ordinals=new Map();next.members.forEach(m=>totals.set(m.name,(totals.get(m.name)||0)+1));next.members.forEach(m=>{ordinals.set(m.name,(ordinals.get(m.name)||0)+1);m.sameNameCount=totals.get(m.name);m.displayName=m.sameNameCount>1?`${m.name} · ${ordinals.get(m.name)}`:m.name;});const snap=copy(this.state);this._historyBase.set(snap,this.base);this.history.push(snap);this.history=this.history.slice(-20);this.state=next;this.batchId=null;this._patchCache=null;return this.state;
  }
  undo(){if(this.pending||!this.history.length)return false;const previous=this.history.at(-1),entryBase=this._historyBase.get(previous)||this.base,merged=mergeRemote(entryBase,previous,this.latest);this.history.pop();this.state=merged.state;this.base=merged.base;this.remoteConflicts=merged.conflicts;this.batchId=null;this._patchCache=null;return true;}
  reset(){if(this.pending)return;this.replace(this.latest);}
  async sync(){
    if(this.pending)return false;this.pending=true;
    try{if(this.base.schemaVersion<9){const latest=await this.send('getState',{fresh:true});if(!(latest?.schemaVersion>=9))throw new Error('관리자 일괄 반영을 위해 최신 Code.gs를 저장하고 현재 웹 앱 배포를 새 버전으로 갱신해 주세요. 임시 변경은 유지했습니다.');this.base.schemaVersion=latest.schemaVersion;this.state.schemaVersion=latest.schemaVersion;}this.batchId||=crypto.randomUUID();const result=await this.send('adminSync',{batchId:this.batchId,patch:this.patch});this.replace(result);return true;}finally{this.pending=false;}
  }
}
