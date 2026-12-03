import {CARD_COLORS} from './inline-card.mjs';
import {copy,groups} from './core.mjs';
const fields=['name','placement','note','privateNote','adminColor','identityNote','identityStatus','identityReviewedAt'];
const value=(m,key)=>key==='placement'||key==='identityReviewedAt'?(m[key]||null):key==='identityStatus'?(m[key]||'none'):(m[key]||'');
const equal=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
function fail(code,message){const error=new Error(message);error.code=code;throw error;}
export function applyAdminTransaction(state,patch,batchId){
  const fingerprint=JSON.stringify(patch),prior=(state.recentAdminBatches||[]).find(b=>b.id===batchId);
  if(prior){if(prior.hash!==fingerprint)fail('VALIDATION','반영 요청 ID가 중복되었습니다.');return copy(state);}
  if(typeof batchId!=='string'||!/^[-_a-zA-Z0-9]{1,100}$/.test(batchId)||!patch||Object.keys(patch).some(k=>!['settings','snapshots','create','update','remove'].includes(k))||['create','update','remove'].some(k=>!Array.isArray(patch[k])||patch[k].length>1000))fail('VALIDATION','반영 요청을 확인하세요.');
  const next=copy(state),now=new Date().toISOString(),seen=new Set();let changed=false;
  const id=id=>{if(typeof id!=='string'||!/^[-_a-zA-Z0-9]{1,100}$/.test(id)||seen.has(id))fail('VALIDATION','카드 ID를 확인하세요.');seen.add(id);};
  const get=id=>{const m=next.members.find(m=>m.id===id);if(!m)fail('CONFLICT','카드가 삭제되었거나 다른 화면에서 변경되었습니다.');return m;};
  if(patch.settings){if(!equal(state.settings,patch.settings.before)&&!equal(state.settings,patch.settings.after))fail('CONFLICT','보드 설정이 다른 화면에서 변경되었습니다.');next.settings=copy(patch.settings.after);changed=!equal(state.settings,next.settings);}
  for(const row of patch.remove){id(row.id);const m=next.members.find(m=>m.id===row.id);if(!m)continue;if(!row.before||!fields.every(k=>Object.hasOwn(row.before,k)&&equal(value(m,k),row.before[k])))fail('CONFLICT','삭제할 카드가 다른 화면에서 변경되었습니다.');next.deletedMembers=[...(next.deletedMembers||[]),{...m,deletedAt:now}].slice(-200);next.members=next.members.filter(m=>m.id!==row.id);changed=true;}
  for(const row of patch.create){id(row.id);if(Object.keys(row).some(k=>k!=='id'&&!fields.includes(k)))fail('VALIDATION','새 카드 항목을 확인하세요.');const existing=next.members.find(m=>m.id===row.id);if(existing){if(!fields.every(k=>equal(value(existing,k),value(row,k))))fail('CONFLICT','같은 ID의 다른 카드가 있습니다.');continue;}if(next.members.some(m=>m.name===row.name))fail('CONFLICT','같은 이름이 이미 있습니다.');next.members.push({id:row.id,...Object.fromEntries(fields.map(k=>[k,value(row,k)])),createdAt:now,updatedAt:now});changed=true;}
  for(const row of patch.update){id(row.id);const m=get(row.id),keys=Object.keys(row.after||{});if(!keys.length||!row.before||keys.length!==Object.keys(row.before).length||keys.some(k=>!fields.includes(k)||!Object.hasOwn(row.before,k)))fail('VALIDATION','카드 수정 항목을 확인하세요.');for(const key of keys){const actual=value(m,key);if(!equal(actual,row.after[key])&&!equal(actual,row.before[key]))fail('CONFLICT','선생님 카드가 다른 화면에서 변경되었습니다.');if(key==='name'&&actual!==row.after[key]&&next.members.some(other=>other.id!==m.id&&other.name===row.after[key]))fail('CONFLICT','이름이 중복됩니다.');if(!equal(actual,row.after[key])){m[key]=row.after[key];m.updatedAt=now;changed=true;}}}
  if(patch.snapshots){if(!equal(state.snapshots,patch.snapshots.before)&&!equal(state.snapshots,patch.snapshots.after))fail('CONFLICT','배치안이 변경되었습니다.');if(!Array.isArray(patch.snapshots.after)||patch.snapshots.after.length>10)fail('VALIDATION','배치안 목록을 확인하세요.');next.snapshots=copy(patch.snapshots.after);if(!equal(state.snapshots,next.snapshots))changed=true;}
  const slots=new Set(groups(next.settings).flatMap(g=>g.slots.map(s=>s.id)));
  if(next.members.length>1000||next.members.some(m=>typeof m.name!=='string'||!m.name.trim()||m.name.length>30||typeof m.note!=='string'||m.note.length>200||(m.identityNote||'').length>100||typeof (m.privateNote||'')!=='string'||(m.privateNote||'').length>1000||!CARD_COLORS.some(c=>c.value===(m.adminColor||''))||!['none','pending','confirmed'].includes(m.identityStatus||'none')||!slots.has(m.placement||'')))fail('VALIDATION','이름·메모·자리 구성을 확인하세요.');
  if(next.settings.teacherSharedMemberIds)next.settings.teacherSharedMemberIds=next.settings.teacherSharedMemberIds.filter(id=>next.members.some(m=>m.id===id));
  if(!['own','counts','all','shared'].includes(next.settings.teacherVisibility||'own'))fail('VALIDATION','공개 범위를 확인하세요.');
  if(changed){if(patch.create.length||patch.update.length||patch.remove.length||patch.settings)next.snapshots.unshift({id:'auto_'+batchId,name:'반영 전 위치 자동 보관',createdAt:now,placements:state.members.map(m=>({id:m.id,placement:m.placement||null}))});next.snapshots=next.snapshots.slice(0,10);next.recentAdminBatches=[...(next.recentAdminBatches||[]),{id:batchId,hash:fingerprint}].slice(-20);next.revision=state.revision+1;next.updatedAt=now;}
  return next;
}
