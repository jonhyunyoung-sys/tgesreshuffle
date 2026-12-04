export class LiveCadence{
  constructor({now=Date.now,random=Math.random}={}){this.now=now;this.random=random;this.lastActivity=now();this.lastChange=0;this.empty=0;this.failures=0;this.latency=0;this.serverFloor=0;this.completedAt=null;}
  activity(){this.lastActivity=this.now();this.empty=0;}
  record({changed=false,failed=false,latency=0,pollAfterMs=0}={}){this.completedAt=this.now();this.latency=latency>0?(this.latency?Math.round(this.latency*.7+latency*.3):latency):0;if(failed){this.failures++;return;}this.serverFloor=Number.isFinite(pollAfterMs)?Math.max(0,Math.min(20000,pollAfterMs)):0;this.failures=0;if(changed){this.lastChange=this.now();this.empty=0;}else this.empty++;}
  cooldown(){return this.failures?Math.min(60000,5000*2**Math.min(4,this.failures-1)):Math.max(800,this.serverFloor);}
  minimumWait(){return this.completedAt===null?0:Math.max(0,this.cooldown()-(this.now()-this.completedAt));}
  delay(){const jitter=Math.floor(this.random()*750);if(this.failures)return this.cooldown()+jitter;const active=this.now()-Math.max(this.lastActivity,this.lastChange)<60000,base=active?1500:Math.min(10000,4000+1000*Math.floor(this.empty/3));return Math.max(base,this.serverFloor,Math.min(15000,this.latency>3000?Math.round(this.latency*.8):0))+jitter;}
}
