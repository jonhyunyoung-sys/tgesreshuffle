export class LiveCadence{
  constructor({now=Date.now,random=Math.random}={}){this.now=now;this.random=random;this.lastActivity=now();this.lastChange=0;this.empty=0;this.failures=0;this.latency=0;}
  activity(){this.lastActivity=this.now();this.empty=0;}
  record({changed=false,failed=false,latency=0}={}){this.latency=latency;if(failed){this.failures++;return;}this.failures=0;if(changed){this.lastChange=this.now();this.empty=0;}else this.empty++;}
  delay(){const jitter=Math.floor(this.random()*3000);if(this.failures)return Math.min(60000,5000*2**Math.min(4,this.failures-1))+jitter;const active=this.now()-Math.max(this.lastActivity,this.lastChange)<45000,base=active?4000:Math.min(45000,12000*2**Math.min(2,Math.floor(this.empty/3)));return Math.max(base,Math.min(30000,this.latency>3000?this.latency*2:0))+jitter;}
}
