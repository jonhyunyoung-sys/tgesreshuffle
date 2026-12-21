const CHO=['r','R','s','e','E','f','a','q','Q','t','T','d','w','W','c','z','x','v','g'];
const JUNG=['k','o','i','O','j','p','u','P','h','hk','ho','hl','y','n','nj','np','nl','b','m','ml','l'];
const JONG=['','r','R','rt','s','sw','sg','e','f','fr','fa','fq','ft','fx','fv','fg','a','q','qt','t','T','d','w','c','z','x','v','g'];
const JAMO={ㄱ:'r',ㄲ:'R',ㄳ:'rt',ㄴ:'s',ㄵ:'sw',ㄶ:'sg',ㄷ:'e',ㄸ:'E',ㄹ:'f',ㄺ:'fr',ㄻ:'fa',ㄼ:'fq',ㄽ:'ft',ㄾ:'fx',ㄿ:'fv',ㅀ:'fg',ㅁ:'a',ㅂ:'q',ㅃ:'Q',ㅄ:'qt',ㅅ:'t',ㅆ:'T',ㅇ:'d',ㅈ:'w',ㅉ:'W',ㅊ:'c',ㅋ:'z',ㅌ:'x',ㅍ:'v',ㅎ:'g',ㅏ:'k',ㅐ:'o',ㅑ:'i',ㅒ:'O',ㅓ:'j',ㅔ:'p',ㅕ:'u',ㅖ:'P',ㅗ:'h',ㅘ:'hk',ㅙ:'ho',ㅚ:'hl',ㅛ:'y',ㅜ:'n',ㅝ:'nj',ㅞ:'np',ㅟ:'nl',ㅠ:'b',ㅡ:'m',ㅢ:'ml',ㅣ:'l'};
export function hangulToQwerty(value){
  let out='';
  for(const ch of String(value??'')){
    const code=ch.codePointAt(0);
    if(code>=0xAC00&&code<=0xD7A3){const idx=code-0xAC00;out+=CHO[Math.floor(idx/588)]+JUNG[Math.floor((idx%588)/28)]+JONG[idx%28];}
    else if(Object.hasOwn(JAMO,ch))out+=JAMO[ch];
    else out+=ch;
  }
  return out;
}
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
