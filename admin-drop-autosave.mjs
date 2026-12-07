import {copy,boardOrder} from './core.mjs';
import {transientSaveError as transient,saveRetryDelay,SAVE_RETRY_LIMIT} from './save-retry.mjs';
const failure=(message,code='VALIDATION')=>Object.assign(new Error(message),{code});
export class AdminDropAutosave{
  constructor(model,{onState=()=>{},onStatus=()=>{},onSaved=()=>{},settle=async value=>value,setTimer=(...args)=>globalThis.setTimeout(...args),clearTimer=(...args)=>globalThis.clearTimeout(...args),now=Date.now,random=Math.random}={}){Object.assign(this,{model,onState,onStatus,onSaved,settle,setTimer,clearTimer,now,random});this.moves=new Map();this.serial=0;this.order=null;this.attempt=null;this.running=null;this.error=null;this.paused=false;this.disposed=false;this.timer=null;this.failures=0;this.retryAt=0;this.waiters=[];}
  get pending(){return !!(this.moves.size||this.order||this.attempt);}
  notify(){if(!this.disposed)this.onStatus();}
  move(id,placement){this.moves.set(id,{placement:placement||null,version:++this.serial});this.start();}
  reorder(){this.order={value:boardOrder(this.model.state.settings),version:++this.serial};this.start();}
  start(){this.notify();if(!this.paused&&!this.error)this.flush().catch(()=>{});}
  pause(){this.paused=true;this.clearTimer(this.timer);this.timer=null;this.notify();}
  resume(){this.paused=false;this.clearTimer(this.timer);this.timer=null;this.waiters.splice(0).forEach(resolve=>resolve());if(this.error&&transient(this.error)&&this.failures<SAVE_RETRY_LIMIT){if(this.retryAt>this.now())this.scheduleRetry(this.retryAt-this.now());else{this.error=null;this.start();}}else if(!this.error)this.start();else this.notify();}
  scheduleRetry(delay){this.clearTimer(this.timer);this.retryAt=this.now()+delay;this.timer=this.setTimer(()=>{this.timer=null;this.retryAt=0;this.error=null;this.flush().catch(()=>{});},delay);this.notify();}
  build(){
    if(this.model.batchId||this.model.pending)throw failure('이전 관리자 반영을 먼저 확인해 주세요.','CONFLICT');
    const latest=this.model.latest,patch={create:[],update:[],remove:[]},versions={};
    for(const [id,item] of this.moves){
      const member=latest.members.find(m=>m.id===id),local=this.model.state.members.find(m=>m.id===id);if(!local){this.moves.delete(id);continue;}
      if(!member){const row=this.model.patch.create.find(m=>m.id===id);if(!row)throw failure('삭제된 카드입니다. 최신 자료를 확인하세요.','CONFLICT');patch.create.push(row);}
      else if((member.placement||null)!==item.placement)patch.update.push({id,before:{placement:member.placement||null},after:{placement:item.placement}});
      versions[id]=item.version;
    }
    if(this.order){const ids=boardOrder(latest.settings);if(ids.length!==this.order.value.length||this.order.value.some(id=>!ids.includes(id)))throw failure('새 보드 설정을 먼저 반영해 주세요.');patch.settings={before:copy(latest.settings),after:{...copy(latest.settings),boardOrder:[...this.order.value]}};}
    return {batchId:crypto.randomUUID(),patch:copy(patch),versions,orderVersion:this.order?.version,...(latest.schemaVersion>=14?{knownViewRevision:latest.viewRevision||0}:{})};
  }
  flush(){
    if(this.disposed||this.paused)return Promise.resolve(false);if(this.running)return this.running;if(this.error)return Promise.reject(this.error);if(!this.pending)return Promise.resolve(true);
    let attempt;try{this.attempt||=this.build();attempt=this.attempt;}catch(error){this.error=error;this.notify();return Promise.reject(error);}
    let job;job=(async()=>{
      const {patch}=attempt,hasChanges=patch.create.length||patch.update.length||patch.settings;
      const result=hasChanges?await this.model.send('adminSync',{batchId:attempt.batchId,patch,...(attempt.knownViewRevision!==undefined?{compact:true,knownViewRevision:attempt.knownViewRevision}:{})}):this.model.latest;
      await this.settle(result);if(this.paused&&!this.disposed)await new Promise(resolve=>this.waiters.push(resolve));if(this.disposed)return false;
      this.model.confirmDrop(result,patch);
      for(const [id,version] of Object.entries(attempt.versions))if(this.moves.get(id)?.version===version)this.moves.delete(id);
      if(this.order?.version===attempt.orderVersion)this.order=null;this.attempt=null;this.error=null;this.failures=0;this.retryAt=0;if(hasChanges)this.onSaved(result);this.onState();return true;
    })().catch(error=>{if(!transient(error)||error.code==='BUSY'&&!this.attempt?.uncertain)this.attempt=null;if(error.code!=='BUSY'&&transient(error)&&this.attempt)this.attempt.uncertain=true;this.error=error;this.failures++;if(!this.disposed&&transient(error)&&this.failures<SAVE_RETRY_LIMIT){const delay=saveRetryDelay(this.failures,this.random);if(this.paused)this.retryAt=this.now()+delay;else this.scheduleRetry(delay);}throw error;}).finally(()=>{if(this.running===job)this.running=null;this.notify();if(!this.disposed&&!this.paused&&!this.error&&this.pending)this.flush().catch(()=>{});});this.running=job;this.notify();return job;
  }
  async drain(){if(this.paused)throw failure('카드를 놓은 뒤 반영해 주세요.');if(this.error&&transient(this.error)){this.clearTimer(this.timer);this.timer=null;this.error=null;}while(this.pending||this.running){if(this.paused)throw failure('카드를 놓은 뒤 반영해 주세요.');await this.flush();}}
  resolveMoves(latest,keepLocal){
    if(this.running||this.paused)throw failure('이동 처리가 끝난 뒤 확인해 주세요.');
    if(this.order)throw failure('보드 순서 변경이 함께 있습니다. 서버 자료 불러오기에서 전체 변경을 확인해 주세요.');
    const moves=[...this.moves.keys()].map(id=>{const member=latest.members.find(m=>m.id===id);if(!member)throw failure('회원이 삭제되거나 바뀌었습니다. 서버 자료 불러오기에서 확인해 주세요.');return {id,placement:member.placement||null};});
    if(!keepLocal)this.model.stage('moveBatch',{moves});
    this.model.confirmDrop(latest,{create:[],remove:[],update:moves.map(row=>({id:row.id,before:{},after:{placement:row.placement}}))});
    this.clearTimer(this.timer);this.timer=null;this.retryAt=0;this.attempt=null;this.error=null;this.failures=0;
    if(!keepLocal)this.moves.clear();this.onState();this.notify();if(keepLocal)this.start();
  }
  clear(){if(this.running)throw failure('이동 저장이 끝난 뒤 취소해 주세요.');this.clearTimer(this.timer);this.timer=null;this.moves.clear();this.order=null;this.attempt=null;this.error=null;this.failures=0;this.notify();}
  dispose(){this.disposed=true;this.clearTimer(this.timer);this.timer=null;this.waiters.splice(0).forEach(resolve=>resolve());}
}
