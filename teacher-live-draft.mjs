import {TeacherDraft} from './teacher-draft.mjs';
import {optimisticPlacement} from './teacher-board.mjs';
import {isInputOpen} from './core.mjs';
export const LIVE_FIELDS=['placement','note','identityNote','privateNote'];
const value=(m,key)=>key==='placement'?(m[key]||null):(m[key]||'');
const values=m=>Object.fromEntries(LIVE_FIELDS.map(key=>[key,value(m,key)]));
const valid=(key,v)=>key==='placement'?(v===null||typeof v==='string'&&v.length<=160):typeof v==='string'&&v.length<=(key==='privateNote'?1000:key==='note'?200:100);
const same=(key,a,b)=>key==='placement'?a===b:String(a).trim()===String(b).trim();
export class TeacherLiveDraft extends TeacherDraft{
  constructor(state,id,send){super(state,id,send);this.background=structuredClone(state);this.versions=Object.fromEntries(LIVE_FIELDS.map(k=>[k,0]));this.history=[];this.attempt=null;}
  get needsSync(){return this.dirty||!!this.attempt;}
  change(changes,record=true){
    if(!isInputOpen(this.state.settings))return false;const keys=LIVE_FIELDS.filter(k=>Object.hasOwn(changes,k)&&value(this.own,k)!==changes[k]);if(!keys.length)return false;
    if(keys.some(k=>!valid(k,changes[k])))throw new Error('입력 내용을 확인하세요.');
    if(record){const before=Object.fromEntries(keys.map(k=>[k,value(this.own,k)])),after=Object.fromEntries(keys.map(k=>[k,changes[k]])),last=this.history.at(-1),now=Date.now();if(keys.length===1&&keys[0]!=='placement'&&last?.keys.join()===keys.join()&&now-last.at<1500){last.after=after;last.at=now;}else this.history.push({keys,before,after,at:now});this.history=this.history.slice(-20);}
    for(const key of keys){this.versions[key]++;if(key==='placement')this.state=optimisticPlacement(this.state,this.memberId,changes[key]);else this.own[key]=changes[key];}return true;
  }
  move(placement){return this.change({placement:placement||null});}
  edit(changes){return this.change(Object.fromEntries(Object.entries(changes).filter(([k])=>LIVE_FIELDS.includes(k)&&k!=='placement')));}
  undo(){const item=this.history.at(-1);if(!item||!isInputOpen(this.state.settings))return false;if(item.keys.some(k=>!same(k,value(this.own,k),item.after[k])))throw new Error('다른 화면에서 바뀐 내용이 있어 되돌릴 수 없습니다. 최신 내용을 확인하세요.');this.history.pop();return this.change(item.before,false);}
  merge(result,versions,{readBase=null}={}){
    const current=values(this.own),keep=LIVE_FIELDS.filter(k=>this.versions[k]!==versions[k]&&!(readBase&&Object.hasOwn(readBase,k)&&current[k]===readBase[k]));super.replace(result);this.background=structuredClone(result);
    for(const key of keep){if(readBase&&Object.hasOwn(readBase,key))this.saved[key]=readBase[key];if(key==='placement')this.state=optimisticPlacement(this.state,this.memberId,current[key]);else this.own[key]=current[key];}
  }
  expand(result){
    if(result.kind==='saveAck'){
      if(result.own?.id!==this.memberId||result.viewRevision!==(this.server.viewRevision||0)||!Number.isInteger(result.revision))throw new Error('저장 확인 응답을 확인할 수 없습니다.');
      const next=optimisticPlacement(structuredClone(this.server),this.memberId,result.own.placement||null);Object.assign(next.members.find(m=>m.id===this.memberId),result.own);return next;
    }
    if(result.kind!=='positions')return result;
    if(result.own?.id!==this.memberId||!Array.isArray(result.placements)||!result.occupancy)throw new Error('서버 응답의 본인 정보를 확인할 수 없습니다.');
    const next=structuredClone(this.server),positions=new Map(result.placements);next.revision=result.revision;next.viewRevision=result.viewRevision;next.schemaVersion=result.schemaVersion;next.updatedAt=result.updatedAt;next.occupancy=structuredClone(result.occupancy);next.occupancyScope='all';
    for(const m of next.members)if(positions.has(m.id))m.placement=positions.get(m.id);Object.assign(next.members.find(m=>m.id===this.memberId),result.own);return next;
  }
  async sync(){
    if(this.pending)return false;this.pending=true;
    try{
      if(!this.attempt){
        if(Object.hasOwn(this.changes,'privateNote')&&this.server.schemaVersion<9){const latest=await this.send('getState',{fresh:true});if(!(latest?.schemaVersion>=9)){const e=new Error('개별 메모 자동 저장에는 최신 서버 코드가 필요합니다.');e.code='SERVER_UPDATE';throw e;}this.server.schemaVersion=this.state.schemaVersion=latest.schemaVersion;}
        const changes=this.changes;this.attempt={changes,expected:Object.fromEntries(Object.keys(changes).map(k=>[k,value(this.saved,k)])),base:values(this.saved),...(this.server.schemaVersion>=11?{viewRevision:this.server.viewRevision||0}:{}),versions:{...this.versions}};
      }
      const attempt=this.attempt,result=await this.send('teacherSync',{changes:attempt.changes,expected:attempt.expected,...(attempt.viewRevision!==undefined?{compact:true,knownViewRevision:attempt.viewRevision}:{ }),...(this.server.schemaVersion>=14&&Object.keys(attempt.changes).every(key=>key==='placement')?{ackOnly:true}:{})}),base=attempt.base||values(this.saved),background=this.background;this.merge(this.expand(result),attempt.versions,{readBase:Object.fromEntries(LIVE_FIELDS.filter(k=>!Object.hasOwn(attempt.changes,k)).map(k=>[k,base[k]]))});if(result.kind==='saveAck'){this.background=background;this.ackRevision=Math.max(this.ackRevision||0,result.revision);}else this.ackRevision=0;this.attempt=null;return true;
    }catch(error){if(error.code==='BUSY'){if(!this.attempt?.uncertain)this.attempt=null;}else if(error.code&&!['NETWORK','RATE_LIMIT','SERVER'].includes(error.code))this.attempt=null;else if(this.attempt)this.attempt.uncertain=true;throw error;}finally{this.pending=false;}
  }
  reloadBackground(){return this.reload({background:true});}
  async reload({background=false}={}){
    if(this.pending)return false;if(this.needsSync&&!background)throw new Error('자동 저장이 끝난 뒤 목록을 새로고침하세요.');this.pending=true;const versions={...this.versions},base=values(this.saved);if(background)for(const key of Object.keys(this.changes))versions[key]--;
    try{const result=await this.send('getState',{knownRevision:this.server.revision,...(this.server.schemaVersion>=11?{compact:true,knownViewRevision:this.server.viewRevision||0}:{})});this.pollAfterMs=result.pollAfterMs||0;if(result.unchanged)return false;
      if(this.ackRevision&&result.revision<this.ackRevision)return false;
      const expanded=this.expand(result),changed=result.kind!=='positions'||JSON.stringify(this.server.occupancy)!==JSON.stringify(expanded.occupancy)||expanded.members.some(m=>{const old=this.server.members.find(v=>v.id===m.id);return !old||LIVE_FIELDS.some(k=>value(old,k)!==value(m,k));});this.merge(expanded,versions,{readBase:base});this.ackRevision=0;return changed;
    }finally{this.pending=false;}
  }
  async latest(){if(this.pending)throw new Error('처리 중입니다. 잠시 후 다시 시도하세요.');return this.send('getState',{fresh:true});}
  resolve(latest,keepLocal=false){
    if(this.pending)throw new Error('처리 중에는 변경할 수 없습니다.');const changes=this.changes;super.replace(latest);this.background=structuredClone(latest);this.ackRevision=0;this.attempt=null;this.history=[];if(keepLocal)for(const key of Object.keys(changes)){this.versions[key]++;if(key==='placement')this.state=optimisticPlacement(this.state,this.memberId,changes[key]);else this.own[key]=changes[key];}
  }
  snapshot(){const keys=new Set([...Object.keys(this.changes),...Object.keys(this.attempt?.changes||{})]);return {version:1,local:Object.fromEntries([...keys].map(k=>[k,value(this.own,k)])),base:Object.fromEntries([...keys].map(k=>[k,value(this.saved,k)])),versions:{...this.versions},attempt:this.attempt?structuredClone(this.attempt):null};}
  restore(data){
    if(data?.version!==1||!data.local||!data.base)return false;const keys=Object.keys(data.local);if(keys.length>4||keys.some(k=>!LIVE_FIELDS.includes(k)||!valid(k,data.local[k])||!valid(k,data.base[k])))return false;
    if(LIVE_FIELDS.some(k=>!Number.isSafeInteger(data.versions?.[k])||data.versions[k]<0))return false;
    const a=data.attempt;if(a&&(a.viewRevision!==undefined&&(!Number.isSafeInteger(a.viewRevision)||a.viewRevision<0)||!a.changes||!a.expected||Object.keys(a.changes).length>4||Object.keys(a.expected).length!==Object.keys(a.changes).length||Object.keys(a.changes).some(k=>!LIVE_FIELDS.includes(k)||!keys.includes(k)||!valid(k,a.changes[k])||!valid(k,a.expected[k]))||LIVE_FIELDS.some(k=>!Number.isSafeInteger(a.versions?.[k])||a.versions[k]<0)||a.base&&LIVE_FIELDS.some(k=>!valid(k,a.base[k]))))return false;
    for(const key of keys){this.saved[key]=data.base[key];if(key==='placement')this.state=optimisticPlacement(this.state,this.memberId,data.local[key]);else this.own[key]=data.local[key];}this.versions={...data.versions};this.attempt=a?{...structuredClone(a),uncertain:true}:null;return true;
  }
}
