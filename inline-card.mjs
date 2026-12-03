import {escapeHtml as h,groups} from './core.mjs';
export const CARD_COLORS=[{value:'',label:'기본'},{value:'red',label:'빨강'},{value:'orange',label:'주황'},{value:'yellow',label:'노랑'},{value:'green',label:'초록'},{value:'blue',label:'파랑'},{value:'purple',label:'보라'},{value:'gray',label:'회색'}];
export function cardValues(member){return {name:member.name,placement:member.placement||'',note:member.note||'',identityNote:member.identityNote||'',identityReviewed:member.identityStatus==='confirmed',adminColor:member.adminColor||''};}
export function cardEditPayload(member,values){
  const before=cardValues(member),payload={memberId:member.id,name:values.name.trim()};
  for(const key of ['placement','note','identityNote','adminColor'])if(values[key]!==before[key])payload[key]=key==='placement'?(values[key]||null):values[key];
  if(values.identityReviewed!==before.identityReviewed||values.identityNote!==before.identityNote)payload.identityReviewed=values.identityReviewed;
  return payload;
}
export function inlineCardHtml(member,settings,values=cardValues(member),error=''){
  return `<form class="inline-card-form" data-inline-edit="${h(member.id)}" aria-label="${h(member.name)} 카드 바로 수정">
    <label class="field">이름<input name="name" maxlength="30" required value="${h(values.name)}"></label>
    <label class="field">관리자 카드 색상<select name="adminColor">${CARD_COLORS.map(c=>`<option value="${c.value}" ${values.adminColor===c.value?'selected':''}>${c.label}</option>`).join('')}</select></label><small>색상은 관리자에게만 표시됩니다.</small>
    <label class="field">희망 위치<select name="placement">${groups(settings).map(g=>`<optgroup label="${h(g.name)}">${g.slots.map(s=>`<option value="${h(s.id)}" ${values.placement===s.id?'selected':''}>${h(g.name+' · '+s.name)}</option>`).join('')}</optgroup>`).join('')}</select></label>
    <label class="field">희망 메모 · 공개 설정 적용<textarea name="note" maxlength="200">${h(values.note)}</textarea></label>
    <section class="private-note-read" aria-label="관리자 전용 개별 메모"><b>개별 메모 · 관리자만 확인</b><p>${h(member.privateNote||'작성된 개별 메모가 없습니다.')}</p></section>
    <label class="field">현재 담당 · 동명이인 확인<input name="identityNote" maxlength="100" value="${h(values.identityNote)}"></label><label class="checkbox-field"><input name="identityReviewed" type="checkbox" ${values.identityReviewed?'checked':''}>담당 메모 확인 완료</label>
    <p class="form-error" role="alert">${h(error)}</p><div class="button-group"><button type="button" data-inline-cancel class="button">취소</button><button class="button primary">임시 적용</button></div><small>상단 ‘반영’을 눌러야 서버에 저장됩니다.</small>
  </form>`;
}
