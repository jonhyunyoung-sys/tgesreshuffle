import {transientSaveError as transient,saveRetryDelay,SAVE_RETRY_LIMIT} from './save-retry.mjs';
export class TeacherAutosave{
  constructor(draft,{onStatus=()=>{},onState=()=>{},onSaved=()=>{},onBackground=onState,storage=null,key='',setTimer=(...args)=>globalThis.setTimeout(...args),clearTimer=(...args)=>globalThis.clearTimeout(...args),now=Date.now,random=Math.random,isOnline=()=>globalThis.navigator?.onLine!==false}={}){
    Object.assign(this,{draft,onStatus,onState,onSaved,onBackground,storage,key,setTimer,clearTimer,now,random,isOnline});
    this.timer=null;this.retryTimer=null;this.retryAt=0;this.running=null;this.error=null;this.blocked=false;this.failures=0;this.firstChange=0;this.disposed=false;this.storageFailed=false;this.savedAt=0;this.savingSince=0;
    try{const raw=storage?.getItem(key);if(raw)draft.restore(JSON.parse(raw));}catch(_){}this.persist();
  }
  get status(){return {saving:!!this.running,reading:!!this.reading,paused:!!this.paused,pending:this.draft.needsSync,error:this.error,blocked:this.blocked,retrying:!!this.retryTimer||!!this.retryAt&&!this.blocked,storageFailed:this.storageFailed,offline:!this.isOnline(),failures:this.failures,retryAt:this.retryAt,savedAt:this.savedAt,savingSince:this.savingSince,slow:!!this.running&&this.now()-this.savingSince>=5000};}
  clearRetry({keepDeadline=false}={}){this.clearTimer(this.retryTimer);this.retryTimer=null;if(!keepDeadline)this.retryAt=0;this.releaseRetry?.();this.releaseRetry=null;}
  scheduleRetry(delay){
    this.clearRetry();this.retryAt=this.now()+delay;this.retryReady=new Promise(resolve=>{this.releaseRetry=resolve;});
    this.retryTimer=this.setTimer(()=>{this.clearRetry();this.flush().catch(()=>{});},delay);
  }
  pause(){this.paused=true;this.clearTimer(this.timer);this.timer=null;this.clearRetry({keepDeadline:true});this.persist();this.notify();}
  resume(){
    this.paused=false;
    if(this.error&&transient(this.error)&&!this.blocked&&this.retryAt>this.now())this.scheduleRetry(this.retryAt-this.now());
    else if(this.draft.needsSync&&!this.blocked)this.flush().catch(()=>{});
    this.notify();
  }
  notify(){if(!this.disposed)this.onStatus(this.status);}
  persist(){try{if(!this.storage||!this.key)return;if(this.draft.needsSync)this.storage.setItem(this.key,JSON.stringify(this.draft.snapshot()));else this.storage.removeItem(this.key);}catch(_){this.storageFailed=true;}}
  changed(delay=450){
    if(this.disposed)return;this.persist();
    if(!this.draft.needsSync){this.error=null;this.blocked=false;this.failures=0;this.clearRetry();}
    else if(this.error&&!transient(this.error))this.blocked=true;
    // Editing must never reset the failure count or bypass a server cooldown.
    this.clearTimer(this.timer);this.timer=null;
    if(!this.draft.needsSync){this.firstChange=0;this.notify();return;}this.firstChange||=this.now();
    if(!this.paused&&!this.blocked&&!this.running&&!this.retryTimer)this.timer=this.setTimer(()=>{this.timer=null;this.flush().catch(()=>{});},Math.min(delay,Math.max(0,2500-(this.now()-this.firstChange))));
    this.notify();
  }
  flush({retry=false,force=false}={}){
    if(this.disposed||this.paused)return Promise.resolve(false);
    if(retry){this.blocked=false;this.error=null;this.failures=0;this.clearRetry();}
    this.clearTimer(this.timer);this.timer=null;
    if(this.reading)return this.reading.then(()=>this.flush({force,retry}));
    if(this.running)return this.running.then(()=>this.draft.needsSync?this.flush({force}):true);
    if(this.blocked)return Promise.reject(this.error||new Error('저장 내용을 확인해 주세요.'));
    if(this.retryTimer)return Promise.resolve(false);
    if(!force&&!this.draft.needsSync){this.error=null;this.failures=0;this.clearRetry();this.notify();return Promise.resolve(true);}
    this.firstChange=0;this.savingSince=this.now();
    const task=this.isOnline()?this.draft.sync():Promise.reject(Object.assign(new Error('인터넷 연결을 기다립니다. 변경 내용은 이 기기에 보관합니다.'),{code:'NETWORK'}));
    this.persist();let job;
    job=task.then(()=>{
      this.clearRetry();this.error=null;this.failures=0;this.savedAt=this.now();this.persist();
      if(!this.disposed){this.onSaved();this.onState();}return true;
    }).catch(error=>{
      this.clearRetry();this.error=error;this.failures++;this.blocked=!transient(error)||this.failures>=SAVE_RETRY_LIMIT;this.persist();
      if(!this.disposed&&!this.blocked){const wait=saveRetryDelay(this.failures,this.random);if(this.paused)this.retryAt=this.now()+wait;else this.scheduleRetry(wait);}throw error;
    }).finally(()=>{if(this.running===job)this.running=null;this.savingSince=0;if(!this.disposed&&!this.error&&this.draft.needsSync)this.changed(0);this.notify();});
    this.running=job;this.notify();return job;
  }
  async drain(options={}){
    if(this.paused)throw new Error('카드를 놓은 뒤 저장해 주세요.');await this.flush(options);
    while(this.draft.needsSync&&!this.disposed){if(this.paused)throw new Error('카드를 놓은 뒤 저장해 주세요.');if(this.retryTimer)await this.retryReady;else await this.flush();}
    return !this.draft.needsSync;
  }
  async refresh(){if(this.reading)await this.reading;if(this.draft.needsSync||this.running)await this.drain();if(this.draft.needsSync)return false;await this.poll();return true;}
  poll({background=false}={}){
    // Saving has priority over background polling, including its retry cooldown.
    if(this.disposed||!this.isOnline()||this.running||this.reading||this.draft.pending||this.retryTimer||!background&&(this.paused||this.draft.needsSync||this.blocked))return Promise.resolve(false);
    let job;job=(background?this.draft.reloadBackground():this.draft.reload()).then(changed=>{this.persist();if(!this.disposed){if(changed)(background?this.onBackground:this.onState)();if(this.draft.needsSync&&!this.paused&&!this.running&&!this.blocked&&!this.retryTimer)this.changed(150);}return changed;}).finally(()=>{if(this.reading===job)this.reading=null;this.notify();});this.reading=job;return job;
  }
  resolved(latest,keepLocal){this.clearRetry();this.blocked=false;this.error=null;this.failures=0;this.draft.resolve(latest,keepLocal);this.persist();this.onState();this.changed(150);}
  dispose(){this.persist();this.disposed=true;this.clearTimer(this.timer);this.timer=null;this.clearRetry();}
}
