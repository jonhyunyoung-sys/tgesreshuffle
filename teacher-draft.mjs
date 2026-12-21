import {optimisticPlacement} from './teacher-board.mjs';
import {isInputOpen} from './core.mjs';
const fields=['placement','note','identityNote','privateNote'];
const value=(member,key)=>key==='placement'?(member[key]||null):(member[key]||'');
export class TeacherDraft {
  constructor(state,memberId,send){this.memberId=memberId;this.send=send;this.pending=false;this.replace(state);}
  replace(state){if(!(state?.schemaVersion>=5))throw new Error('수동 반영을 사용하려면 최신 Code.gs를 적용하고 기존 배포를 새 버전으로 갱신해 주세요.');if(!state.members.some(m=>m.id===this.memberId))throw new Error('본인 카드를 찾을 수 없습니다. 이름으로 다시 입장해 주세요.');this.server=structuredClone(state);this.state=structuredClone(state);}
  get own(){return this.state.members.find(m=>m.id===this.memberId);}
  get saved(){return this.server.members.find(m=>m.id===this.memberId);}
  get changes(){return Object.fromEntries(fields.filter(key=>value(this.own,key)!==value(this.saved,key)).map(key=>[key,value(this.own,key)]));}
  get dirty(){return Object.keys(this.changes).length>0;}
  move(placement){if(this.pending||!isInputOpen(this.state.settings))return false;this.state=optimisticPlacement(this.state,this.memberId,placement||null);return true;}
  edit(changes){if(this.pending||!isInputOpen(this.state.settings))return false;for(const key of ['note','identityNote','privateNote'])if(Object.hasOwn(changes,key))this.own[key]=changes[key];return true;}
  async sync(){
    if(this.pending)return false;this.pending=true;
    try{if(Object.hasOwn(this.changes,'privateNote')&&this.server.schemaVersion<9){const latest=await this.send('getState',{fresh:true});if(!(latest?.schemaVersion>=9))throw new Error('개별 메모를 저장하려면 관리자가 최신 Code.gs로 기존 배포를 갱신해야 합니다. 메모는 이 화면에 유지했습니다.');this.server.schemaVersion=latest.schemaVersion;this.state.schemaVersion=latest.schemaVersion;}const changes=this.changes,expected=Object.fromEntries(Object.keys(changes).map(key=>[key,value(this.saved,key)]));const result=await this.send('teacherSync',{changes,expected});this.replace(result);return true;}finally{this.pending=false;}
  }
  async reload(){if(this.pending)return false;this.pending=true;try{this.replace(await this.send('getState',{fresh:true}));return true;}finally{this.pending=false;}}
}
