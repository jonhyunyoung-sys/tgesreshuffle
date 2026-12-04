// Same-origin tabs send only a revision hint. Recipients fetch their own authorized view.
export function createBoardUpdates({onChange,storage,target=globalThis.window,ChannelClass=target?.BroadcastChannel}={}){
  const source=Math.random().toString(36).slice(2),seen=new Map();let channel=null;
  const key='jarimoeum-board-update-v1';
  function receive(data){
    if(data?.type!==key||data.source===source||typeof data.schoolId!=='string'||data.schoolId.length>100||!Number.isSafeInteger(data.revision)||data.revision<1)return;
    if((seen.get(data.schoolId)||0)>=data.revision)return;seen.set(data.schoolId,data.revision);onChange?.(data);
  }
  try{if(ChannelClass){channel=new ChannelClass(key);channel.unref?.();channel.addEventListener('message',event=>receive(event.data));}}catch(_){channel=null;}
  const listener=event=>{if(event.key!==key||!event.newValue)return;try{receive(JSON.parse(event.newValue));}catch(_){}};
  target?.addEventListener?.('storage',listener);
  return {
    publish(state){const data={type:key,source,schoolId:state.school?.id||'',revision:state.revision};try{channel?.postMessage(data);}catch(_){}try{storage?.setItem(key,JSON.stringify(data));}catch(_){}},
    close(){channel?.close();target?.removeEventListener?.('storage',listener);}
  };
}
