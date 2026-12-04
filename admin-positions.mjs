export function expandAdminPositions(base,result){
  if(result.kind!=='adminPositions')return result;
  if(result.viewRevision!==(base.viewRevision||0)||!Array.isArray(result.placements)||result.placements.length!==base.members.length)throw new Error('관리자 최신 자료를 다시 불러와 주세요.');
  const positions=new Map();for(const row of result.placements){if(!Array.isArray(row)||positions.has(row[0])||typeof row[0]!=='string'||row[1]!==null&&typeof row[1]!=='string')throw new Error('위치 응답을 확인할 수 없습니다.');positions.set(row[0],row);}
  const next=structuredClone(base);for(const member of next.members){const row=positions.get(member.id);if(!row)throw new Error('회원 명단이 변경되었습니다. 최신 자료를 다시 불러와 주세요.');member.placement=row[1];if(row[2])member.updatedAt=row[2];}
  for(const key of ['schemaVersion','revision','viewRevision','updatedAt','occupancy','occupancyScope','pollAfterMs'])if(Object.hasOwn(result,key))next[key]=structuredClone(result[key]);return next;
}
