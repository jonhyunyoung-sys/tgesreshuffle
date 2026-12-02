import {groups,metrics,escapeHtml as h} from './core.mjs';
import {writeXlsx} from './xlsx.mjs';

export function reportModel(state,{simulation=false,createdAt=new Date().toISOString()}={}){
  return {title:`${state.settings.year} ${state.settings.title}`,simulation,createdAt,counts:metrics(state),boards:groups(state.settings).map(group=>({id:group.id,name:group.name,type:group.type,subtitle:group.subtitle,slots:group.slots.map(slot=>({name:slot.name,capacity:slot.capacity,members:state.members.filter(m=>(m.placement||'')===slot.id).map(m=>({name:m.displayName||m.name,note:m.note||''}))}))}))};
}
export function reportHtml(model){
  const stamp=new Date(model.createdAt).toLocaleString('ko-KR');
  return `<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${h(model.title)}${model.simulation?' · 시뮬레이션':''}</title><style>
*{box-sizing:border-box}body{margin:0;padding:30px;background:#fff;color:#20372c;font-family:"Malgun Gothic","Apple SD Gothic Neo",system-ui,sans-serif;font-size:15px;line-height:1.6}h1{font-size:28px;margin:0 0 8px}header{border-bottom:2px solid #234b40;padding-bottom:18px;margin-bottom:22px}header p{margin:5px 0;color:#435c4d}.sim-label{display:inline-block;background:#fff0cc;color:#735214;padding:4px 9px;font-weight:bold}.report-boards{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,280px),1fr));gap:18px}.report-board{border:1px solid #a5b7ab;border-radius:8px;overflow:hidden;align-self:start}.report-board h2{font-size:18px;background:#e8f0ea;margin:0;padding:12px 14px;break-after:avoid}.report-slot{margin:10px;padding:10px;border:1px solid #c8d5cc;border-radius:6px;break-inside:avoid}.report-slot h3{display:flex;justify-content:space-between;gap:8px;font-size:15px;margin:0 0 8px}.report-slot h3 span{font-weight:normal;font-size:13px}.over{border-color:#b75c36;background:#fff8ee}.report-member{border-top:1px solid #e0e7e2;padding:8px 0;break-inside:avoid;overflow-wrap:anywhere}.report-member b{font-size:15px}.report-member p{margin:4px 0 0;color:#435c4d;font-size:14px;white-space:pre-wrap}.empty{font-size:13px;color:#52685b;margin:0}.report-toolbar{display:flex;justify-content:flex-end;margin-bottom:18px}.report-toolbar button{font:inherit;padding:10px 18px;background:#234b40;color:white;border:0;border-radius:6px;cursor:pointer}footer{margin-top:24px;font-size:12px;color:#52685b}@page{size:A4 landscape;margin:10mm}@media print{body{padding:0;font-size:10pt}h1{font-size:18pt}header{margin-bottom:6mm;padding-bottom:4mm}.report-toolbar{display:none}.report-boards{display:block;column-count:3;column-gap:6mm}.report-board{display:block;break-inside:avoid;margin:0 0 6mm;border-radius:0}.report-board h2{font-size:12pt;padding:3mm}.report-slot h3,.report-member b{font-size:10pt}.report-member p{font-size:9pt}.report-slot{margin:3mm;padding:2.5mm}.report-slot h3 span,.empty{font-size:9pt}*{-webkit-print-color-adjust:exact;print-color-adjust:exact}}
</style></head><body><div class="report-toolbar"><button onclick="window.print()">인쇄 / PDF로 저장</button></div><header><h1>${h(model.title)}</h1>${model.simulation?'<p class="sim-label">시뮬레이션 배치안 · 실제 신청과 다를 수 있습니다</p>':''}<p>전체 ${model.counts.total}명 · 희망 입력 ${model.counts.placed}명 · 미입력 ${model.counts.waiting}명 · 정원 초과 ${model.counts.conflicts}곳</p><p>저장 시각: ${h(stamp)}</p></header><main class="report-boards">${model.boards.map(board=>`<section class="report-board"><h2>${h(board.name)}</h2>${board.slots.map(slot=>`<section class="report-slot ${slot.capacity!==null&&slot.members.length>slot.capacity?'over':''}"><h3>${h(slot.name)}<span>${slot.members.length}명${slot.capacity===null?'':` / 정원 ${slot.capacity}명`}</span></h3>${slot.members.length?slot.members.map(member=>`<div class="report-member"><b>${h(member.name)}</b>${member.note?`<p>${h(member.note)}</p>`:''}</div>`).join(''):'<p class="empty">희망자 없음</p>'}</section>`).join('')}</section>`).join('')}</main><footer>자리모음 · 비밀번호를 제외한 배치 현황</footer></body></html>`;
}
export function reportXlsx(model){
  const rows=[['보드','반·직급','정원','희망 인원','이름','희망 메모']];
  for(const board of model.boards)for(const slot of board.slots){const members=slot.members.length?slot.members:[{name:'',note:''}];for(const member of members)rows.push([board.name,slot.name,slot.capacity??'',slot.members.length,member.name,member.note]);}
  return writeXlsx([{name:model.simulation?'시뮬레이션 배치현황':'배치현황',rows,widths:[24,24,12,14,22,60]},{name:'내보내기 정보',rows:[['항목','내용'],['보드 이름',model.title],['배치 유형',model.simulation?'시뮬레이션 (실제 배치와 다를 수 있음)':'현재 실제 배치'],['저장 시각',new Date(model.createdAt).toLocaleString('ko-KR')],['개인정보','로그인 비밀번호는 내보내지 않습니다.']],widths:[24,80]}]);
}
export function wrapText(value,width,fontSize){
  const result=[];const limit=Math.max(1,width/fontSize);
  for(const paragraph of String(value??'').split(/\r?\n/)){
    let line='',units=0;
    for(const char of Array.from(paragraph)){const cost=/[\u0000-\u00ff]/.test(char)?0.62:1;if(line&&units+cost>limit){result.push(line);line='';units=0;}line+=char;units+=cost;}
    result.push(line);
  }
  return result;
}
export function reportSvg(model){
  const columns=Math.min(3,Math.max(1,model.boards.length)),cardWidth=334,gap=20,padding=26,width=padding*2+columns*cardWidth+(columns-1)*gap;
  const elements=[];const clean=value=>h(String(value).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g,' '));
  const rect=(x,y,w,height,fill,stroke='#d4e0d8',r=8)=>elements.push(`<rect x="${x}" y="${y}" width="${w}" height="${height}" rx="${r}" fill="${fill}" stroke="${stroke}"/>`);
  const text=(value,x,y,size=16,color='#243e30',bold=false)=>elements.push(`<text x="${x}" y="${y}" font-size="${size}" fill="${color}"${bold?' font-weight="700"':''}>${clean(value)}</text>`);
  const titleLines=wrapText(model.title,width-padding*2,28);let top=45;
  for(const line of titleLines){text(line,padding,top,28,'#234b40',true);top+=36;}
  if(model.simulation){text('시뮬레이션 배치안 · 실제 신청과 다를 수 있습니다',padding,top,16,'#8a5620',true);top+=28;}
  const summary=`전체 ${model.counts.total}명 · 입력 ${model.counts.placed}명 · 미입력 ${model.counts.waiting}명 · 정원 초과 ${model.counts.conflicts}곳`;
  for(const line of wrapText(summary,width-padding*2,16)){text(line,padding,top,16);top+=24;}
  top+=18;let rowTop=top,rowBottom=top;
  model.boards.forEach((board,index)=>{
    if(index&&index%columns===0){rowTop=rowBottom+gap;rowBottom=rowTop;}
    const x=padding+(index%columns)*(cardWidth+gap),start=rowTop;
    const boardContentStart=elements.length;let y=start+20;
    const headings=wrapText(board.name,cardWidth-32,21);for(const line of headings){text(line,x+16,y+21,21,'#234b40',true);y+=28;}
    y+=12;
    for(const slot of board.slots){
      const slotStart=y,slotIndex=elements.length,over=slot.capacity!==null&&slot.members.length>slot.capacity;
      const labelLines=wrapText(`${slot.name} · ${slot.members.length}명${slot.capacity===null?'':` / ${slot.capacity}명`}`,cardWidth-52,16);
      for(const line of labelLines){text(line,x+26,y+23,16,over?'#9a4826':'#345a42',true);y+=23;}y+=10;
      if(!slot.members.length){text('희망자 없음',x+26,y+18,14,'#52685b');y+=32;}
      for(const member of slot.members){
        const memberStart=y,memberIndex=elements.length;
        for(const line of wrapText(member.name,cardWidth-76,17)){text(line,x+36,y+24,17,'#243e30',true);y+=25;}
        if(member.note){y+=2;for(const line of wrapText(member.note,cardWidth-76,15)){text(line,x+36,y+20,15,'#435c4d');y+=22;}}
        y+=11;const card=`<rect x="${x+24}" y="${memberStart}" width="${cardWidth-48}" height="${y-memberStart}" rx="6" fill="#ffffff" stroke="#d7e2da"/>`;elements.splice(memberIndex,0,card);y+=9;
      }
      y+=6;elements.splice(slotIndex,0,`<rect x="${x+12}" y="${slotStart}" width="${cardWidth-24}" height="${y-slotStart}" rx="7" fill="${over?'#fff5e9':'#f6f9f6'}" stroke="${over?'#bf8056':'#d4e0d8'}"/>`);y+=12;
    }
    y+=4;elements.splice(boardContentStart,0,`<rect x="${x}" y="${start}" width="${cardWidth}" height="${y-start}" rx="10" fill="#edf3ee" stroke="#b5cabb"/>`);rowBottom=Math.max(rowBottom,y);
  });
  const height=rowBottom+60;text('자리모음 · '+new Date(model.createdAt).toLocaleString('ko-KR'),padding,height-22,13,'#52685b');
  return {width,height,svg:`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" font-family="Malgun Gothic, Apple SD Gothic Neo, sans-serif"><title>${clean(model.title)}${model.simulation?' · 시뮬레이션':''}</title><rect width="100%" height="100%" fill="white"/>${elements.join('')}</svg>`};
}
export function downloadBlob(value,mime,filename){
  const blob=value instanceof Blob?value:new Blob([value],{type:mime}),url=URL.createObjectURL(blob),link=document.createElement('a');link.href=url;link.download=filename;document.body.appendChild(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),30000);
}
export async function pngBlob(model){
  const {svg,width,height}=reportSvg(model);
  if(width*height>16000000||height>16000)throw new Error('보드가 커서 PNG 한 장에 담기 어렵습니다. SVG 이미지나 인쇄용 문서로 저장해 주세요.');
  const scale=width*height*4<=16000000&&height*2<=16000?2:1;
  const url=URL.createObjectURL(new Blob([svg],{type:'image/svg+xml;charset=utf-8'}));
  try{
    const image=new Image();await new Promise((resolve,reject)=>{image.onload=resolve;image.onerror=()=>reject(new Error('이미지 변환에 실패했습니다. SVG 형식으로 저장해 주세요.'));image.src=url;});
    const canvas=document.createElement('canvas');canvas.width=width*scale;canvas.height=height*scale;const context=canvas.getContext('2d');if(!context)throw new Error('이미지를 만들 수 없습니다. SVG로 저장해 주세요.');context.scale(scale,scale);context.drawImage(image,0,0);
    return await new Promise((resolve,reject)=>canvas.toBlob(blob=>blob?resolve(blob):reject(new Error('PNG 저장에 실패했습니다. SVG로 저장해 주세요.')),'image/png'));
  }finally{URL.revokeObjectURL(url);}
}
export function printReport(model){
  const popup=window.open('','_blank');if(!popup)throw new Error('인쇄 창이 차단되었습니다. 팝업을 허용하거나 인쇄용 문서를 내려받아 열어주세요.');
  popup.document.open();popup.document.write(reportHtml(model));popup.document.close();popup.opener=null;
  const start=()=>{if(!popup.closed){popup.focus();popup.print();}};
  if(popup.document.fonts?.ready)popup.document.fonts.ready.then(()=>setTimeout(start,100));else setTimeout(start,200);
}
