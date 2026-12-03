// QR Model 2 byte mode, versions 1–10, medium error correction. No remote QR service.
const WORDS=[0,26,44,70,100,134,172,196,242,292,346],ECC=[0,10,16,26,18,24,16,18,22,22,26],BLOCKS=[0,1,1,1,2,2,4,4,4,5,5];
const ALIGN=[[],[],[6,18],[6,22],[6,26],[6,30],[6,34],[6,22,38],[6,24,42],[6,26,46],[6,28,50]];
function multiply(a,b){let result=0;for(let i=7;i>=0;i--){result=(result<<1)^((result>>>7)*0x11d);result^=((b>>>i)&1)*a;}return result;}
function remainder(data,degree){
  let generator=[1],power=1;for(let i=0;i<degree;i++){const next=Array(generator.length+1).fill(0);generator.forEach((v,j)=>{next[j]^=v;next[j+1]^=multiply(v,power);});generator=next;power=multiply(power,2);}
  const result=[...data,...Array(degree).fill(0)];for(let i=0;i<data.length;i++){const factor=result[i];generator.forEach((v,j)=>result[i+j]^=multiply(v,factor));}return result.slice(-degree);
}
export function qrMatrix(text,{mask=0}={}){
  if(!Number.isInteger(mask)||mask<0||mask>7)throw new Error('QR 마스크를 확인하세요.');
  const bytes=new TextEncoder().encode(text);let version=1;for(;version<=10;version++){const capacity=(WORDS[version]-ECC[version]*BLOCKS[version])*8;if(4+(version<10?8:16)+bytes.length*8<=capacity)break;}
  if(version>10)throw new Error('교사 링크가 너무 깁니다. 짧은 웹 주소에서 QR을 생성하세요.');
  const bits=[],append=(v,n)=>{for(let i=n-1;i>=0;i--)bits.push((v>>>i)&1);},dataLength=WORDS[version]-ECC[version]*BLOCKS[version];append(4,4);append(bytes.length,version<10?8:16);bytes.forEach(b=>append(b,8));append(0,Math.min(4,dataLength*8-bits.length));while(bits.length%8)bits.push(0);
  const data=[];for(let i=0;i<bits.length;i+=8)data.push(bits.slice(i,i+8).reduce((a,b)=>(a<<1)|b,0));for(let i=0;data.length<dataLength;i++)data.push(i%2?0x11:0xec);
  const blocks=[],checks=[],count=BLOCKS[version],degree=ECC[version],shortLength=Math.floor(WORDS[version]/count),shortCount=count-WORDS[version]%count;let offset=0;
  for(let i=0;i<count;i++){const len=shortLength-degree+(i>=shortCount?1:0),block=data.slice(offset,offset+len);offset+=len;blocks.push(block);checks.push(remainder(block,degree));}
  const words=[];for(let i=0;i<Math.max(...blocks.map(b=>b.length));i++)for(const b of blocks)if(i<b.length)words.push(b[i]);for(let i=0;i<degree;i++)for(const b of checks)words.push(b[i]);
  const size=17+4*version,matrix=Array.from({length:size},()=>Array(size).fill(false)),fixed=matrix.map(row=>row.map(()=>false)),set=(x,y,value)=>{if(x>=0&&y>=0&&x<size&&y<size){matrix[y][x]=!!value;fixed[y][x]=true;}};
  for(let i=0;i<size;i++){set(6,i,i%2===0);set(i,6,i%2===0);}
  for(const [cx,cy] of [[3,3],[size-4,3],[3,size-4]])for(let dy=-4;dy<=4;dy++)for(let dx=-4;dx<=4;dx++){const d=Math.max(Math.abs(dx),Math.abs(dy));set(cx+dx,cy+dy,d!==2&&d!==4);}
  for(const y of ALIGN[version])for(const x of ALIGN[version]){if(x===6&&(y===6||y===size-7)||y===6&&x===size-7)continue;for(let dy=-2;dy<=2;dy++)for(let dx=-2;dx<=2;dx++)set(x+dx,y+dy,Math.max(Math.abs(dx),Math.abs(dy))!==1);}
  let rem=mask;for(let i=0;i<10;i++)rem=(rem<<1)^((rem>>>9)*0x537);const format=((mask<<10)|rem)^0x5412,bit=i=>(format>>>i)&1;
  for(let i=0;i<=5;i++)set(8,i,bit(i));set(8,7,bit(6));set(8,8,bit(7));set(7,8,bit(8));for(let i=9;i<15;i++)set(14-i,8,bit(i));for(let i=0;i<8;i++)set(size-1-i,8,bit(i));for(let i=8;i<15;i++)set(8,size-15+i,bit(i));set(8,size-8,true);
  if(version>=7){let r=version;for(let i=0;i<12;i++)r=(r<<1)^((r>>>11)*0x1f25);const v=(version<<12)|r;for(let i=0;i<18;i++){const a=size-11+i%3,b=Math.floor(i/3);set(a,b,(v>>>i)&1);set(b,a,(v>>>i)&1);}}
  const masked=(x,y)=>[()=>((x+y)%2)===0,()=>y%2===0,()=>x%3===0,()=>(x+y)%3===0,()=>(Math.floor(x/3)+Math.floor(y/2))%2===0,()=>x*y%2+x*y%3===0,()=>(x*y%2+x*y%3)%2===0,()=>((x+y)%2+x*y%3)%2===0][mask]();
  let index=0;for(let right=size-1;right>=1;right-=2){if(right===6)right=5;for(let vertical=0;vertical<size;vertical++){const y=((right+1)&2)===0?size-1-vertical:vertical;for(let j=0;j<2;j++){const x=right-j;if(!fixed[y][x]){const value=index<words.length*8?((words[index>>>3]>>>(7-(index&7)))&1)!==0:false;matrix[y][x]=value!==masked(x,y);index++;}}}}
  return matrix;
}
export function qrSvg(text){const matrix=qrMatrix(text),size=matrix.length+8,path=[];matrix.forEach((row,y)=>row.forEach((dark,x)=>{if(dark)path.push(`M${x+4},${y+4}h1v1h-1z`);}));return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}" width="610" height="610" role="img" aria-label="선생님 입장 QR코드" shape-rendering="crispEdges"><rect width="100%" height="100%" fill="white"/><path d="${path.join('')}" fill="black"/></svg>`;}
export async function qrPng(text){const matrix=qrMatrix(text),moduleSize=16,canvas=document.createElement('canvas');canvas.width=canvas.height=(matrix.length+8)*moduleSize;const ctx=canvas.getContext('2d');ctx.fillStyle='white';ctx.fillRect(0,0,canvas.width,canvas.height);ctx.fillStyle='black';matrix.forEach((row,y)=>row.forEach((dark,x)=>{if(dark)ctx.fillRect((x+4)*moduleSize,(y+4)*moduleSize,moduleSize,moduleSize);}));return new Promise((resolve,reject)=>canvas.toBlob(blob=>blob?resolve(blob):reject(new Error('QR 이미지 생성 실패')),'image/png'));}
