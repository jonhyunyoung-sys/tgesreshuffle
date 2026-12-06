const transient=e=>!e.code||['NETWORK','BUSY','RATE_LIMIT','SERVER'].includes(e.code);
export class TeacherAutosave{
  constructor(draft,{onStatus=()=>{},onState=()=>{},onSaved=()=>{},onBackground=onState,storage=null,key='',setTimer=(...args)=>globalThis.setTimeout(...args),clearTimer=(...args)=>globalThis.clearTimeout(...args),now=Date.now,random=Math.random}={}){Object.assign(this,{draft,onStatus,onState,onSaved,onBackground,storage,key,setTimer,clearTimer,now,random});this.timer=null;this.retryTimer=null;this.running=null;this.error=null;this.blocked=false;this.failures=0;this.firstChange=0;this.disposed=false;this.storageFailed=false;try{const raw=storage?.getItem(key);if(raw)draft.restore(JSON.parse(raw));}catch(_){}this.persist();}
  get status(){return {saving:!!this.running,reading:!!this.reading,paused:!!this.paused,pending:this.draft.needsSync,error:this.error,blocked:this.blocked,retrying:!!this.retryTimer,storageFailed:this.storageFailed};}
  pause(){this.paused=true;this.clearTimer(this.timer);this.clearTimer(this.retryTimer);this.timer=this.retryTimer=null;this.persist();this.notify();}
  resume(){this.paused=false;if(this.draft.needsSync&&!this.blocked)this.flush().catch(()=>{});else this.notify();}
  notify(){if(!this.disposed)this.onStatus(this.status);}
  persist(){try{if(!this.storage||!this.key)return;if(this.draft.needsSync)this.storage.setItem(this.key,JSON.stringify(this.draft.snapshot()));else this.storage.removeItem(this.key);}catch(_){this.storageFailed=true;}}
  changed(delay=450){
    if(this.disposed)return;this.persist();if(!this.draft.needsSync){this.error=null;this.blocked=false;this.failures=0;this.clearTimer(this.retryTimer);this.retryTimer=null;}
    if(this.error&&['CONFLICT','CLOSED','FORBIDDEN','UNAUTHORIZED','AUTH','ENTRY_NOT_FOUND','SERVER_UPDATE'].includes(this.error.code))this.blocked=true;else if(this.error){this.error=null;this.failures=0;this.blocked=false;}
    this.clearTimer(this.timer);this.timer=null;if(!this.draft.needsSync){this.firstChange=0;this.notify();return;}this.firstChange||=this.now();
    if(!this.paused&&!this.blocked&&!this.running&&!this.retryTimer&&this.draft.needsSync)this.timer=this.setTimer(()=>{this.timer=null;this.flush().catch(()=>{});},Math.min(delay,Math.max(0,2500-(this.now()-this.firstChange))));this.notify();
  }
  flush({retry=false,force=false}={}){
    if(this.disposed||this.paused)return Promise.resolve(false);if(retry){this.blocked=false;this.error=null;this.failures=0;this.clearTimer(this.retryTimer);this.retryTimer=null;}
    this.clearTimer(this.timer);this.timer=null;if(this.reading)return this.reading.then(()=>this.flush({force,retry}));if(this.running)return this.running.then(()=>this.draft.needsSync?this.flush({force}):true);
    if(this.blocked)return Promise.reject(this.error||new Error('저장 내용을 확인해 주세요.'));if(!force&&!this.draft.needsSync)return Promise.resolve(true);
    this.firstChange=0;const task=this.draft.sync();this.persist();let job;
    job=task.then(()=>{this.clearTimer(this.retryTimer);this.retryTimer=null;this.error=null;this.failures=0;this.persist();if(!this.disposed){this.onSaved();this.onState();}return true;}).catch(error=>{
      this.clearTimer(this.retryTimer);this.retryTimer=null;this.error=error;this.failures++;this.blocked=!transient(error)||this.failures>=5;this.persist();
      if(!this.disposed&&!this.paused&&!this.blocked){const wait=Math.min(30000,1000*2**(this.failures-1))+Math.floor(this.random()*800);this.retryTimer=this.setTimer(()=>{this.retryTimer=null;this.flush().catch(()=>{});},wait);}throw error;
    }).finally(()=>{if(this.running===job)this.running=null;if(!this.disposed&&!this.error&&this.draft.needsSync)this.changed(0);this.notify();});this.running=job;this.notify();return job;
  }
  async drain(options={}){if(this.paused)throw new Error('카드를 놓은 뒤 저장해 주세요.');await this.flush(options);while(this.draft.needsSync&&!this.disposed){if(this.paused)throw new Error('카드를 놓은 뒤 저장해 주세요.');await this.flush();}return !this.draft.needsSync;}
  async refresh(){if(this.reading)await this.reading;if(this.draft.needsSync||this.running)await this.drain();if(this.draft.needsSync)return false;await this.poll();return true;}
  poll({background=false}={}){if(this.disposed||this.running||this.reading||this.draft.pending||!background&&(this.paused||this.draft.needsSync||this.blocked))return Promise.resolve(false);let job;job=(background?this.draft.reloadBackground():this.draft.reload()).then(changed=>{this.persist();if(!this.disposed){if(changed)(background?this.onBackground:this.onState)();if(this.draft.needsSync&&!this.paused&&!this.running&&!this.blocked&&!this.retryTimer)this.changed(150);}return changed;}).finally(()=>{if(this.reading===job)this.reading=null;this.notify();});this.reading=job;return job;}
  resolved(latest,keepLocal){this.clearTimer(this.retryTimer);this.retryTimer=null;this.blocked=false;this.error=null;this.failures=0;this.draft.resolve(latest,keepLocal);this.persist();this.onState();this.changed(150);}
  dispose(){this.persist();this.disposed=true;this.clearTimer(this.timer);this.clearTimer(this.retryTimer);this.timer=this.retryTimer=null;}
}
