export function normalizeSchoolCode(value){
  const code=String(value||'').normalize('NFKC').trim().toUpperCase();
  if(!/^[A-Z0-9_-]{8,64}$/.test(code))throw new Error('입장 코드는 영문·숫자·밑줄·하이픈으로 8~64자 입력하세요.');return code;
}
export function newSchoolCode(){const bytes=crypto.getRandomValues(new Uint8Array(12)),alphabet='ABCDEFGHJKLMNPQRSTUVWXYZ23456789';return Array.from(bytes,b=>alphabet[b%32]).join('');}
export function teacherInvite(hash=''){
  const params=new URLSearchParams(hash.replace(/^#/,'')),schoolId=params.get('school')||'',teacherKey=params.get('join')||'';
  return /^[-a-zA-Z0-9_]{1,100}$/.test(schoolId)&&/^[-a-zA-Z0-9_]{32,128}$/.test(teacherKey)?{schoolId,teacherKey}:null;
}
export function teacherLink(base,school){
  if(!school?.id||!school.teacherKey)throw new Error('학교 입장 코드로 로그인한 후 교사 링크를 생성하세요.');
  const url=new URL('./',base);if(!['http:','https:'].includes(url.protocol))throw new Error('웹 페이지에서 링크를 생성하세요.');url.search='';url.hash=new URLSearchParams({school:school.id,join:school.teacherKey}).toString();return url.href;
}
