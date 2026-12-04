// 링크 권한은 teacherEntry에서 검증합니다. schoolInfo는 옛 본인 키 이관에만 필요합니다.
export function createSchoolEntry({invite,storage,identityKey,legacyKeys,request}){
  let pending=null;
  function prepareIdentity(){
    if(!invite||storage.getItem(identityKey))return Promise.resolve();
    const previous=legacyKeys.map(key=>storage.getItem(key)).find(Boolean);
    if(!previous)return Promise.resolve();
    if(pending)return pending;
    pending=request('schoolInfo',invite).then(info=>{
      if(!(info?.schemaVersion>=10))throw new Error('학교별 보드의 서버 갱신이 필요합니다. 관리자에게 알려주세요.');
      if(info.school.legacyLinked&&!storage.getItem(identityKey))storage.setItem(identityKey,previous);
    }).catch(error=>{pending=null;throw error;});
    return pending;
  }
  return {prepareIdentity};
}
