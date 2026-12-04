import {requestApi} from './live-api.mjs';
self.addEventListener('message',async event=>{const {id,apiUrl,action,payload}=event.data;try{const data=await requestApi(apiUrl,action,payload);self.postMessage({id,ok:true,data});}catch(error){self.postMessage({id,ok:false,error:{code:error.code||'NETWORK',message:error.message}});}});
