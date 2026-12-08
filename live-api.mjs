export class ApiError extends Error {
  constructor(code,message){super(message);this.code=code;}
}
export async function requestApi(apiUrl,action,payload={}) {
  let response;
  try {
    // text/plain은 교차 출처 preflight를 피합니다. no-cors는 응답을 읽을 수 없어 사용하지 않습니다.
    response = await fetch(apiUrl,{method:'POST',headers:{'Content-Type':'text/plain;charset=utf-8'},body:JSON.stringify({action,...payload}),redirect:'follow',credentials:'omit',signal:AbortSignal.timeout(30000)});
  } catch (_) {throw new ApiError('NETWORK','서버 응답을 확인하지 못했습니다. 새로고침으로 저장 결과를 확인한 뒤 다시 시도하세요.');}
  let result;
  try {result=await response.json();}catch(_){throw new ApiError('NETWORK','API 응답을 읽을 수 없습니다. Apps Script의 /exec 주소와 “모든 사용자” 배포 권한을 확인하세요.');}
  if(!response.ok || !result.ok){if(action==='teacherResume'&&(result.error?.code==='UNAUTHORIZED'||result.error?.code==='FORBIDDEN'||String(result.error?.message).includes('지원하지 않는 요청')))throw new ApiError('SERVER_UPDATE','자동 입장에 필요한 서버 갱신이 필요합니다. 이름으로 입장하거나 관리자에게 알려주세요.');if(['openSchool','claimLegacySchool','schoolInfo'].includes(action)&&(result.error?.code==='UNAUTHORIZED'||String(result.error?.message).includes('지원하지 않는 요청')))throw new ApiError('SCHOOL_SERVER_UPDATE','학교별 보드를 사용하려면 최신 Code.gs를 저장하고 기존 웹 앱 배포를 새 버전으로 갱신해 주세요.');if(action==='teacherEntry'&&(result.error?.code==='UNAUTHORIZED'||String(result.error?.message).includes('지원하지 않는 요청')))throw new ApiError('ENTRY_SERVER_UPDATE','이름으로 입장 기능의 서버 갱신이 필요합니다. 관리자에게 알려주세요.');if(action==='changeSchoolCode'&&String(result.error?.message).includes('지원하지 않는 요청'))throw new ApiError('SERVER_UPDATE','관리자 코드 변경을 위해 최신 Code.gs를 저장하고 기존 웹 앱 배포를 새 버전으로 갱신해 주세요.');if(['saveSharing','adminSync'].includes(action)&&String(result.error?.message).includes('지원하지 않는 요청'))throw new ApiError('SERVER_UPDATE','관리자 반영·공개 설정을 위해 최신 Code.gs를 저장하고 현재 웹 앱 배포를 새 버전으로 갱신해 주세요. 임시 변경은 유지했습니다.');throw new ApiError(result.error?.code||'SERVER',result.error?.message||'서버 요청에 실패했습니다.');}
  return result.data;
}
