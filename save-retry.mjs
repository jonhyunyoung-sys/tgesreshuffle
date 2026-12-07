export const transientSaveError=error=>!error?.code||['NETWORK','BUSY','RATE_LIMIT','SERVER'].includes(error.code);
export const SAVE_RETRY_LIMIT=8;
export function saveRetryDelay(failures,random=Math.random){
  const base=Math.min(30000,1000*2**Math.max(0,Math.min(10,failures-1)));
  return Math.round(base*(1+Math.max(0,Math.min(1,random()))));
}
