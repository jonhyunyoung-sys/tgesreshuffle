const memory=new Map(),browserMemory=new Map();
export const normalizeTeacherName=value=>String(value??'').trim().normalize('NFC');
export function browserIdentityKey(storage,storageKey='jarimoeum-browser-v1'){
  try{const saved=storage?.getItem?.(storageKey);if(typeof saved==='string'&&/^[A-Za-z0-9_-]{32,128}$/.test(saved)){browserMemory.set(storageKey,saved);return saved;}}catch(_){}
  const cached=browserMemory.get(storageKey);
  if(typeof cached==='string'&&/^[A-Za-z0-9_-]{32,128}$/.test(cached))return cached;
  const created=crypto.randomUUID()+crypto.randomUUID();
  browserMemory.set(storageKey,created);
  try{storage?.setItem?.(storageKey,created);}catch(_){}
  return created;
}
function readEntries(storage,key){
  try{const parsed=JSON.parse(storage.getItem(key));if(Array.isArray(parsed))return parsed.filter(item=>typeof item?.name==='string'&&typeof item.key==='string'&&/^[A-Za-z0-9_-]{32,128}$/.test(item.key));}catch(_){}
  return memory.get(key)||[];
}
function saveEntries(storage,key,entries){memory.set(key,entries);try{storage.setItem(key,JSON.stringify(entries));}catch(_){} }
export function entryIdentity(name,storage,storageKey){
  name=normalizeTeacherName(name);if(!name||name.length>30)throw new Error('이름을 1~30자로 입력하세요.');
  const entries=readEntries(storage,storageKey),known=entries.find(item=>item.name===name);
  if(known)return {...known};
  const identity={name,key:crypto.randomUUID()+crypto.randomUUID(),memberId:null};
  saveEntries(storage,storageKey,[...entries,identity].slice(-1000));return identity;
}
export function rememberEntry(enteredName,identity,member,storage,storageKey){
  const entries=readEntries(storage,storageKey),names=[...new Set([normalizeTeacherName(enteredName),normalizeTeacherName(member.name)])];
  const kept=entries.filter(item=>!names.includes(item.name));
  for(const name of names)kept.push({name,key:identity.key,memberId:member.id});saveEntries(storage,storageKey,kept.slice(-1000));
  try{storage.setItem(storageKey+'-last',JSON.stringify({name:normalizeTeacherName(member.name),key:identity.key,memberId:member.id}));}catch(_){}
}
export function rememberedIdentity(storage,storageKey){
  const entries=readEntries(storage,storageKey);let saved;
  try{const raw=storage.getItem(storageKey+'-last');if(raw!==null){saved=JSON.parse(raw);if(!saved)return null;return entries.find(e=>e.key===saved.key&&e.memberId===saved.memberId)||null;}}catch(_){return null;}
  return [...entries].reverse().find(e=>typeof e.memberId==='string'&&e.memberId)||null;
}
export function forgetAutoEntry(storage,storageKey){try{storage.setItem(storageKey+'-last','null');}catch(_){} }
export function newPersonIdentity(name){return {name:normalizeTeacherName(name),key:crypto.randomUUID()+crypto.randomUUID(),memberId:null};}
export function identityForMember(name,memberId,storage,storageKey){return readEntries(storage,storageKey).find(item=>item.memberId===memberId)||entryIdentity(name,storage,storageKey);}
