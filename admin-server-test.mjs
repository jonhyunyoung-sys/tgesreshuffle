import {BrowserSchoolLoadTest} from './browser-loadtest.mjs';
import {escapeHtml as h} from './core.mjs';
export function createAdminServerTestPanel({request,getContext,isDemo=false,onFinished=()=>{}}){
  let tester=null,root=null,logs=[],message='시험 시작을 누르면 가상 100명 전용 학교를 새로 만듭니다.',report=null;
  const find=selector=>root?.querySelector(selector);
  function update(){
    const start=find('[data-test-start]');if(!start)return;start.disabled=!!tester?.running;find('[data-test-stop]').disabled=!tester?.running;find('[data-test-download]').disabled=!report||!!tester?.running;
    find('[data-test-status]').textContent=message;find('[data-test-log]').textContent=logs.join('\n');
    find('[data-test-code]').hidden=!tester?.workspace;find('[data-test-workspace]').textContent=tester?.workspace?`별도 실험 학교: ${tester.workspace.name}`:'';
    find('[data-test-summary]').innerHTML=(report?.stages||[]).map(row=>`<tr><td>${row.clients}명</td><td>${row.initialSuccess}/${row.clients}</td><td>${row.finalCorrect}/${row.clients}</td><td>${(row.elapsedMs/1000).toFixed(1)}초</td><td>${(row.p95Ms/1000).toFixed(1)}초</td><td>${row.stableDataPreserved&&row.otherPositionsPreserved?'보존':'확인 필요'}</td><td>${h(Object.entries(row.errors).map(([key,value])=>key+' '+value).join(', ')||'없음')}</td></tr>`).join('');
  }
  return {
    get running(){return !!tester?.running;},
    stop(){tester?.stop();},
    render(container){
      root=container;root.innerHTML=`<section class="server-test-panel"><h3>${isDemo?'체험 데이터 시험':'앱스크립트 서버 시험'}</h3><p class="admin-explainer">${isDemo?'현재는 브라우저 체험 모드입니다. 결과는 Google 서버 속도 측정이 아닙니다.':'현재 페이지에서 연결된 서버로 10명 → 30명 → 100명의 가상 교사 이동을 시험합니다.'} 현재 학교 대신 <b>별도 실험 학교 1개</b>를 생성하며, 이 관리자 화면의 학교는 전환하지 않습니다.</p><p class="form-help">실험용 가상 자료는 종료 후에도 별도 학교에 남습니다. API15에서는 시험도 학교 생성 한도(서버 전체 하루 5개·총 50개)에 포함됩니다. 같은 계정의 실행 자원을 사용하므로 실제 접속이 적은 시간에 실행해 주세요. 같은 브라우저에서 보내는 가상 교사 요청이며 100대 휴대폰의 화면 성능은 측정하지 않습니다.</p><div class="button-group"><button class="button primary" data-test-start>10 → 30 → 100명 시험 시작</button><button class="button" data-test-stop disabled>중지</button><button class="button" data-test-download disabled>결과 다운로드</button></div><p class="form-help" data-test-status role="status" aria-live="polite"></p><div class="table-wrap"><table><thead><tr><th>동시 인원</th><th>첫 저장 성공</th><th>최종 위치 일치</th><th>완료 시간</th><th>응답 p95</th><th>자료 보존</th><th>오류·재시도</th></tr></thead><tbody data-test-summary></tbody></table></div><pre class="server-test-log" data-test-log aria-label="서버 시험 진행 기록"></pre><p class="form-error" data-test-error role="alert"></p><p class="form-help" data-test-workspace></p><button class="button" data-test-code hidden>실험 학교 코드 복사</button></section>`;
      find('[data-test-start]').onclick=async()=>{
        if(tester?.running)return;const context=getContext();if(!context||context.schemaVersion<10){find('[data-test-error]').textContent='학교 코드로 관리자 입장한 뒤 사용하세요. 학교 분리 기능을 지원하는 서버가 필요합니다.';return;}
        if(context.saving){find('[data-test-error]').textContent='현재 보드의 저장이 끝난 뒤 시험을 시작해 주세요.';return;}
        report=null;logs=[];find('[data-test-error]').textContent='';
        tester=new BrowserSchoolLoadTest({request,operatingSchoolId:context.schoolId||'',operatingToken:context.token,isDemo,onProgress:event=>{message=event.message;logs.push(message);logs=logs.slice(-80);if(event.report)report=event.report;else if(event.row)report=tester.report;update();}});update();
        try{report=await tester.run();if(report.failure&&find('[data-test-error]'))find('[data-test-error]').textContent=report.failure.message;}catch(error){if(find('[data-test-error]'))find('[data-test-error]').textContent=error.message;}finally{update();onFinished();}
      };
      find('[data-test-stop]').onclick=()=>tester?.stop();
      find('[data-test-download]').onclick=()=>{if(!report)return;const url=URL.createObjectURL(new Blob([JSON.stringify(report,null,2)],{type:'application/json;charset=utf-8'})),link=document.createElement('a');link.href=url;link.download='자리모음_서버시험_'+new Date().toISOString().replace(/[:.]/g,'-')+'.json';link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);};
      find('[data-test-code]').onclick=async()=>{if(!tester?.workspace)return;try{await navigator.clipboard.writeText(tester.workspace.code);message='실험 학교 입장 코드를 복사했습니다.';}catch(_){find('[data-test-error]').textContent='코드 복사가 제한되어 있습니다. 브라우저의 클립보드 권한을 확인하세요.';}update();};update();
    }
  };
}
