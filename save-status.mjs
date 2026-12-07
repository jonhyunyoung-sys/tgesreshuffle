export function saveStatus(status={},now=Date.now()){
  const pending=!!status.pending,error=status.error;
  if(status.offline)return {label:'오프라인',tone:'error',message:status.storageFailed?'인터넷 연결이 끊겼습니다. 임시 보관이 불가능하므로 이 화면을 유지해 주세요.':'인터넷 연결을 기다립니다. 연결되면 대기 내용을 다시 저장합니다.'};
  if(status.paused)return {label:'이동 중',tone:'pending',message:'카드를 놓으면 백그라운드 저장을 재개합니다.'};
  if(error?.code==='CONFLICT')return {label:'충돌 확인',tone:'error',message:'다른 화면에서 같은 정보를 수정했습니다. 내 변경은 유지했습니다. 서버 위치와 비교해 선택해 주세요.'};
  if(error&&status.retrying){const seconds=Math.max(1,Math.ceil(((status.retryAt||now)-now)/1000));return {label:`${seconds}초 후 재시도`,tone:'pending',message:`${error.code==='BUSY'?'서버가 다른 저장을 처리 중입니다.':'연결 또는 저장 응답을 확인하지 못했습니다.'} ${seconds}초 뒤 자동 재시도합니다. 계속 이동해도 마지막 위치를 보관합니다.`};}
  if(error)return {label:'저장 확인 필요',tone:'error',message:error.message};
  if(status.saving){const seconds=Math.max(0,Math.floor((now-(status.savingSince||now))/1000));return {label:seconds>=5?`저장 중 ${seconds}초`:'저장 중',tone:'saving',message:seconds>=5?'서버 응답을 기다리는 중입니다. 이동은 계속할 수 있으며 마지막 위치를 이어서 저장합니다.':'백그라운드에서 저장 중입니다. 계속 편집할 수 있습니다.'};}
  if(pending)return {label:'저장 대기',tone:'pending',message:'마지막 변경 내용을 자동 저장합니다.'};
  return {label:'저장 완료',tone:'saved',message:status.savedAt?'서버 저장 완료 · '+new Date(status.savedAt).toLocaleTimeString('ko-KR',{hour:'2-digit',minute:'2-digit',second:'2-digit'}):'현재 서버에 저장된 내용입니다.'};
}
