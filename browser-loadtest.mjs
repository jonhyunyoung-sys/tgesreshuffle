import {TeacherLiveDraft} from './teacher-live-draft.mjs';
import {TeacherAutosave} from './teacher-autosave.mjs';
import {groups} from './core.mjs';
const error=(code,message)=>Object.assign(new Error(message),{code});
async function limited(items,limit,fn){let index=0,failed=false;const results=[],jobs=await Promise.allSettled(Array.from({length:Math.min(limit,items.length)},async()=>{while(!failed&&index<items.length){const i=index++;try{results[i]=await fn(items[i],i);}catch(e){failed=true;throw e;}}}));const rejected=jobs.find(job=>job.status==='rejected');if(rejected)throw rejected.reason;return results;}
function stable(value){if(Array.isArray(value))return value.map(stable);if(value&&typeof value==='object')return Object.fromEntries(Object.keys(value).sort().map(key=>[key,stable(value[key])]));return value;}
const protectedData=state=>JSON.stringify(stable({settings:state.settings,snapshots:state.snapshots,members:state.members.map(({placement,updatedAt,...member})=>member).sort((a,b)=>a.id.localeCompare(b.id))}));
export class BrowserSchoolLoadTest{
  constructor({request,operatingSchoolId='',operatingToken='',isDemo=false,onProgress=()=>{},stages=[10,30,100],now=Date.now,sleep=ms=>new Promise(r=>setTimeout(r,ms)),stageTimeoutMs=240000}={}){
    Object.assign(this,{request,operatingSchoolId,operatingToken,isDemo,onProgress,stages,now,sleep,stageTimeoutMs});this.savers=[];this.records=[];this.running=false;this.stopped=false;this.workspace=null;
  }
  stop(){if(!this.running)return;this.stopped=true;for(const saver of this.savers)saver.dispose();this.progress('중지 요청됨 · 이미 보낸 저장 요청의 결과를 기다립니다.');}
  progress(message,extra={}){this.onProgress({message,...extra});}
  active(){if(this.stopped)throw error('STOPPED','사용자가 시험을 중지했습니다.');}
  async send(action,payload){
    if(this.records.length>=1800)throw error('TEST_BUDGET','시험 요청 상한에 도달했습니다.');const started=this.now(),record={action,ms:0,ok:false,code:null};this.records.push(record);
    try{const result=await this.request(action,payload);record.ok=true;return result;}catch(e){record.code=e.code||'NETWORK';throw e;}finally{record.ms=this.now()-started;}
  }
  scoped(token,{memberId=null}={}){
    if(!token||token===this.operatingToken)throw error('TEST_ISOLATION','실험 계정의 인증이 운영 계정과 분리되지 않았습니다.');
    return async(action,payload={},allowStopped=false)=>{
      if(!allowStopped)this.active();
      if(!['getState','createMembers','saveSharing','adminSync','teacherSync'].includes(action)||Object.hasOwn(payload,'token')||Object.hasOwn(payload,'schoolId'))throw error('TEST_ISOLATION','실험 요청 경로가 올바르지 않습니다.');
      if(memberId&&!['getState','teacherSync'].includes(action))throw error('TEST_ISOLATION','가상 교사는 본인 조회·이동만 할 수 있습니다.');
      const result=await this.send(action,{...payload,token,schoolId:this.workspace.id});
      if(result.school&&result.school.id!==this.workspace.id)throw error('TEST_ISOLATION','응답이 다른 학교에 속해 있어 중단했습니다.');
      if(result.members&&this.ids&&result.members.some(member=>!this.ids.has(member.id)))throw error('TEST_ISOLATION','가상 회원 외 정보가 응답에 포함되었습니다.');
      if(memberId&&result.own&&result.own.id!==memberId)throw error('TEST_ISOLATION','저장 응답의 가상 교사 정보가 다릅니다.');return result;
    };
  }
  async run(){
    if(this.running)throw error('BUSY','이미 시험 중입니다.');if(!this.stages.length||this.stages.some(n=>!Number.isInteger(n)||n<1||n>100))throw error('VALIDATION','시험 인원은 1~100명입니다.');
    this.running=true;this.stopped=false;const report={kind:this.isDemo?'browser-demo-school-loadtest':'actual-google-school-loadtest',startedAt:new Date(this.now()).toISOString(),singleBrowser:true,productionMutationsSent:0,stages:[],passed:false};this.report=report;
    try{
      this.active();this.progress('별도 실험 학교를 생성합니다. 현재 학교 보드는 전환하지 않습니다.');
      const runId=crypto.randomUUID().replace(/-/g,''),schoolName='서버시험-'+runId.slice(0,20),code='LOADTEST-'+runId.toUpperCase();
      const auth=await this.send('openSchool',{create:true,code,schoolName});
      if(!auth?.token||auth.token===this.operatingToken||auth.session?.role!=='admin'||!auth.session.schoolId||auth.session.schoolId===this.operatingSchoolId||auth.state?.school?.id!==auth.session.schoolId||auth.state.school.name!==schoolName||auth.state.school.legacyLinked||auth.state.members?.length!==0||!auth.state.school.teacherKey||auth.state.schemaVersion<10)throw error('TEST_ISOLATION','새 빈 실험 학교가 확인되지 않았습니다. 가상 회원을 등록하지 않고 중단했습니다.');
      this.workspace={id:auth.session.schoolId,name:schoolName,code};const admin=this.scoped(auth.token);let state=auth.state;
      const entries=Array.from({length:100},(_,i)=>({name:`가상-${runId.slice(0,6)}-${String(i+1).padStart(3,'0')}`,pin:String(crypto.getRandomValues(new Uint16Array(1))[0]%10000).padStart(4,'0')}));
      this.progress('실험 학교에만 가상 교사 100명을 등록합니다.');state=await admin('createMembers',{revision:state.revision,members:entries});
      if(state.members?.length!==100||new Set(state.members.map(m=>m.name)).size!==100||new Set(state.members.map(m=>m.id)).size!==100||state.members.some(m=>!entries.some(e=>e.name===m.name)))throw error('TEST_ISOLATION','가상 명단을 확인할 수 없습니다.');this.ids=new Set(state.members.map(m=>m.id));
      state=await admin('saveSharing',{revision:state.revision,teacherVisibility:'all',teacherSharedMemberIds:[]});
      const patch={create:[],remove:[],update:state.members.map((m,i)=>({id:m.id,before:{note:m.note||'',privateNote:m.privateNote||'',adminColor:m.adminColor||''},after:{note:'가상 공개 메모 '+i,privateNote:'가상 비공개 메모 '+i,adminColor:i%2?'blue':'purple'}}))};
      state=await admin('adminSync',{batchId:'loadtest-'+crypto.randomUUID(),patch});const baseline=protectedData(state),expected=new Map(state.members.map(m=>[m.id,m.placement||null])),byName=new Map(state.members.map(m=>[m.name,m.id]));
      this.progress('가상 계정을 준비합니다. 동시 접속 준비 요청은 3명씩 나누어 보냅니다.');
      const clients=await limited(entries,3,async(entry,index)=>{
        this.active();const teacher=await this.send('login',{role:'teacher',schoolId:this.workspace.id,teacherKey:state.school.teacherKey,name:entry.name,password:entry.pin});
        if(teacher?.session?.role!=='teacher'||teacher.session.schoolId!==this.workspace.id||teacher.session.memberId!==byName.get(entry.name)||teacher.state?.school?.id!==this.workspace.id||teacher.state.members.some(m=>!this.ids.has(m.id)||m.id!==teacher.session.memberId&&(m.privateNote!==undefined||m.adminColor!==undefined)))throw error('TEST_ISOLATION','가상 계정의 학교·권한·비공개 정보 분리를 확인할 수 없습니다.');
        if((index+1)%10===0)this.progress(`가상 계정 준비 ${index+1}/100명`);
        return new TeacherLiveDraft(teacher.state,teacher.session.memberId,this.scoped(teacher.token,{memberId:teacher.session.memberId}));
      });
      const slots=groups(state.settings).flatMap(g=>g.slots.map(s=>s.id)).filter(Boolean);
      for(const [round,count] of this.stages.entries()){
        this.active();const selected=clients.slice(0,count),targets=selected.map((draft,i)=>{const p=slots[(i+round+1)%slots.length];return p===(draft.own.placement||null)?slots[(slots.indexOf(p)+1)%slots.length]:p;}),savers=selected.map(draft=>new TeacherAutosave(draft)),start=this.now(),startRecord=this.records.length;this.savers=savers;
        this.progress(`${count}명 동시 저장을 시작합니다.`,{clients:count,complete:0});
        const first=await Promise.allSettled(selected.map((draft,i)=>{draft.move(targets[i]);return savers[i].flush();}));let last=0;
        while(!this.stopped&&savers.some(s=>s.running||s.draft.needsSync&&!s.blocked)&&this.now()-start<this.stageTimeoutMs){if(this.now()-last>=1000){this.progress(`${count}명 · 저장 완료 ${savers.filter(s=>!s.running&&!s.draft.needsSync).length}/${count}`,{clients:count,complete:savers.filter(s=>!s.running&&!s.draft.needsSync).length});last=this.now();}await this.sleep(100);}
        const timedOut=this.now()-start>=this.stageTimeoutMs;for(const saver of savers)saver.dispose();await Promise.allSettled(savers.map(s=>s.running).filter(Boolean));
        const actual=await admin('getState',{fresh:true},true),positions=new Map(actual.members.map(m=>[m.id,m.placement||null]));let correct=0;
        for(const [i,draft] of selected.entries()){if(positions.get(draft.memberId)===targets[i])correct++;expected.set(draft.memberId,targets[i]);}
        const records=this.records.slice(startRecord).filter(r=>r.action==='teacherSync'),times=records.map(r=>r.ms).sort((a,b)=>a-b),errors={};for(const r of records)if(!r.ok)errors[r.code]=(errors[r.code]||0)+1;const at=p=>times.length?times[Math.min(times.length-1,Math.ceil(times.length*p)-1)]:0;
        const row={clients:count,initialSuccess:first.filter(r=>r.status==='fulfilled'&&r.value===true).length,finalCorrect:correct,requests:records.length,saveElapsedMs:this.now()-start,elapsedMs:this.now()-start,p50Ms:at(.5),p95Ms:at(.95),maxMs:at(1),errors,stableDataPreserved:protectedData(actual)===baseline,otherPositionsPreserved:clients.slice(count).every(d=>positions.get(d.memberId)===expected.get(d.memberId)),timedOut,stopped:this.stopped,peerRefreshVerified:false,privateInfoHidden:false,passed:false};report.stages.push(row);
        const saved=correct===count&&row.stableDataPreserved&&row.otherPositionsPreserved&&!timedOut&&!this.stopped&&savers.every(s=>!s.draft.needsSync);
        if(saved){
          this.progress(`${count}명 위치 저장 확인 · 가상 교사 100명의 최신 현황을 검증합니다.`);
          await limited(clients,3,draft=>draft.reloadBackground());
          row.peerRefreshVerified=clients.every(draft=>draft.state.members.length===100&&draft.state.members.every(m=>(m.placement||null)===positions.get(m.id))&&Object.values(draft.state.occupancy||{}).reduce((n,value)=>n+value,0)===100);
          row.privateInfoHidden=clients.every(draft=>draft.state.members.every(m=>m.id===draft.memberId||m.privateNote===undefined&&m.adminColor===undefined));
        }
        row.elapsedMs=this.now()-start;row.passed=saved&&row.peerRefreshVerified&&row.privateInfoHidden&&!this.stopped;
        this.progress(`${count}명 시험 ${row.passed?'통과':'확인 필요'} · 최종 위치 ${correct}/${count}`,{row});if(!row.passed)break;
        if(round<this.stages.length-1)await this.sleep(3000);
      }
      report.passed=report.stages.length===this.stages.length&&report.stages.every(row=>row.passed);report.testSchool={id:this.workspace.id,name:this.workspace.name};
    }catch(e){report.failure={code:e.code||'NETWORK',message:e.message};}
    finally{for(const saver of this.savers)saver.dispose();this.running=false;report.finishedAt=new Date(this.now()).toISOString();report.requests=this.records.length;report.stopped=this.stopped;this.progress(report.passed?'시험 완료 · 모든 단계의 최종 위치와 자료 보존 확인':this.stopped?'중지 완료 · 이미 보낸 요청 확인 후 종료했습니다.':'시험 종료 · 결과를 확인해 주세요.',{finished:true,report});}
    return report;
  }
}
