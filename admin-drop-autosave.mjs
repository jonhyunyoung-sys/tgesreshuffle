import {copy,boardOrder} from './core.mjs';
const transient=error=>!error.code||['NETWORK','BUSY','RATE_LIMIT','SERVER'].includes(error.code);
const failure=(message,code='VALIDATION')=>Object.assign(new Error(message),{code});
export class AdminDropAutosave{
  constructor(model,{onState=()=>{},onStatus=()=>{},onSaved=()=>{},settle=async value=>value,setTimer=(...args)=>globalThis.setTimeout(...args),clearTimer=(...args)=>globalThis.clearTimeout(...args)}={}){Object.assign(this,{model,onState,onStatus,onSaved,settle,setTimer,clearTimer});this.moves=new Map();this.serial=0;this.order=null;this.attempt=null;this.running=null;this.error=null;this.paused=false;this.disposed=false;this.timer=null;this.failures=0;this.waiters=[];}
  get pending(){return !!(this.moves.size||this.order||this.attempt);}
  notify(){if(!this.disposed)this.onStatus();}
  move(id,placement){this.moves.set(id,{placement:placement||null,version:++this.serial});this.start();}
  reorder(){this.order={value:boardOrder(this.model.state.settings),version:++this.serial};this.start();}
  start(){this.notify();if(!this.paused&&!this.error)this.flush().catch(()=>{});}
  pause(){this.paused=true;this.clearTimer(this.timer);this.timer=null;this.notify();}
  resume(){this.paused=false;this.clearTimer(this.timer);this.timer=null;this.waiters.splice(0).forEach(resolve=>resolve());if(!this.error||transient(this.error)){this.error=null;this.start();}else this.notify();}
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
    return {batchId:crypto.randomUUID(),patch:copy(patch),versions,orderVersion:this.order?.version};
  }
  flush(){
    if(this.disposed||this.paused)return Promise.resolve(false);if(this.running)return this.running;if(this.error)return Promise.reject(this.error);if(!this.pending)return Promise.resolve(true);
    let attempt;try{this.attempt||=this.build();attempt=this.attempt;}catch(error){this.error=error;this.notify();return Promise.reject(error);}
    let job;job=(async()=>{
      const {patch}=attempt,hasChanges=patch.create.length||patch.update.length||patch.settings;
      const result=hasChanges?await this.model.send('adminSync',{batchId:attempt.batchId,patch}):this.model.latest;
      await this.settle(result);if(this.paused&&!this.disposed)await new Promise(resolve=>this.waiters.push(resolve));if(this.disposed)return false;
      this.model.confirmDrop(result,patch);
      for(const [id,version] of Object.entries(attempt.versions))if(this.moves.get(id)?.version===version)this.moves.delete(id);
      if(this.order?.version===attempt.orderVersion)this.order=null;this.attempt=null;this.error=null;this.failures=0;if(hasChanges)this.onSaved(result);this.onState();return true;
    })().catch(error=>{if(!transient(error))this.attempt=null;this.error=error;this.failures++;if(!this.disposed&&!this.paused&&transient(error)&&this.failures<5){this.timer=this.setTimer(()=>{this.timer=null;this.error=null;this.flush().catch(()=>{});},Math.min(30000,1000*2**(this.failures-1)));}throw error;}).finally(()=>{if(this.running===job)this.running=null;this.notify();if(!this.disposed&&!this.paused&&!this.error&&this.pending)this.flush().catch(()=>{});});this.running=job;this.notify();return job;
  }
  async drain(){if(this.paused)throw failure('카드를 놓은 뒤 반영해 주세요.');if(this.error&&transient(this.error)){this.clearTimer(this.timer);this.timer=null;this.error=null;}while(this.pending||this.running){if(this.paused)throw failure('카드를 놓은 뒤 반영해 주세요.');await this.flush();}}
  clear(){if(this.running)throw failure('이동 저장이 끝난 뒤 취소해 주세요.');this.clearTimer(this.timer);this.timer=null;this.moves.clear();this.order=null;this.attempt=null;this.error=null;this.failures=0;this.notify();}
  dispose(){this.disposed=true;this.clearTimer(this.timer);this.timer=null;this.waiters.splice(0).forEach(resolve=>resolve());}
}
