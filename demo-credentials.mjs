// Only the offline demonstration uses these browser-side hashes. Real auth is Code.gs.
export async function demoHash(value,salt){
  const key=await crypto.subtle.importKey('raw',new TextEncoder().encode(salt),{name:'HMAC',hash:'SHA-256'},false,['sign']);
  return Array.from(new Uint8Array(await crypto.subtle.sign('HMAC',key,new TextEncoder().encode(value))),b=>b.toString(16).padStart(2,'0')).join('');
}
export async function setDemoPin(member,pin){
  member.pinSalt=crypto.randomUUID();member.pinHash=await demoHash(pin,member.pinSalt);delete member.pin;delete member.demoDefaultPin;
}
export async function protectDemoState(state){
  let changed=false;
  for(const member of [...state.members,...(state.deletedMembers||[])]){
    if(member.pin||member.demoDefaultPin){await setDemoPin(member,member.pin||'1234');changed=true;}
    if(member.demoEntryKey){member.entryKeyHash=await demoHash(member.demoEntryKey,'demo-entry-v2');delete member.demoEntryKey;changed=true;}
  }
  if(changed)Object.defineProperty(state,'_demoCredentialsChanged',{value:true,enumerable:false});
  return state;
}
