// Excel Open XML(.xlsx) 서식 생성과 명단 읽기. 외부 서버에 파일을 전송하지 않습니다.
const encoder=new TextEncoder();
const MIME='application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
export const XLSX_MIME=MIME;
const MAIN='http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const REL='http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const PKG='http://schemas.openxmlformats.org/package/2006/relationships';
const table=Uint32Array.from({length:256},(_,i)=>{let c=i;for(let k=0;k<8;k++)c=c&1?0xedb88320^(c>>>1):c>>>1;return c>>>0;});
export function crc32(bytes){let c=0xffffffff;for(const b of bytes)c=table[(c^b)&255]^(c>>>8);return (c^0xffffffff)>>>0;}
const xml=value=>String(value??'').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g,' ').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&apos;'}[c]));
function colName(index){let result='';for(let n=index+1;n;n=Math.floor((n-1)/26))result=String.fromCharCode(65+(n-1)%26)+result;return result;}
export function zipStore(entries){
  const locals=[],centrals=[];let offset=0;
  for(const [name,value] of entries){
    const filename=encoder.encode(name),data=typeof value==='string'?encoder.encode(value):value,crc=crc32(data);
    const local=new Uint8Array(30+filename.length+data.length),l=new DataView(local.buffer);
    l.setUint32(0,0x04034b50,true);l.setUint16(4,20,true);l.setUint16(6,0x800,true);l.setUint16(12,33,true);l.setUint32(14,crc,true);l.setUint32(18,data.length,true);l.setUint32(22,data.length,true);l.setUint16(26,filename.length,true);local.set(filename,30);local.set(data,30+filename.length);
    const central=new Uint8Array(46+filename.length),c=new DataView(central.buffer);
    c.setUint32(0,0x02014b50,true);c.setUint16(4,20,true);c.setUint16(6,20,true);c.setUint16(8,0x800,true);c.setUint16(14,33,true);c.setUint32(16,crc,true);c.setUint32(20,data.length,true);c.setUint32(24,data.length,true);c.setUint16(28,filename.length,true);c.setUint32(42,offset,true);central.set(filename,46);
    locals.push(local);centrals.push(central);offset+=local.length;
  }
  const centralSize=centrals.reduce((n,c)=>n+c.length,0),end=new Uint8Array(22),e=new DataView(end.buffer);
  e.setUint32(0,0x06054b50,true);e.setUint16(8,entries.length,true);e.setUint16(10,entries.length,true);e.setUint32(12,centralSize,true);e.setUint32(16,offset,true);
  const result=new Uint8Array(offset+centralSize+22);let at=0;for(const part of [...locals,...centrals,end]){result.set(part,at);at+=part.length;}return result;
}
export function writeXlsx(sheets){
  const entries=[];
  entries.push(['[Content_Types].xml',`<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${sheets.map((_,i)=>`<Override PartName="/xl/worksheets/sheet${i+1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')}</Types>`]);
  entries.push(['_rels/.rels',`<?xml version="1.0"?><Relationships xmlns="${PKG}"><Relationship Id="rId1" Type="${REL}/officeDocument" Target="xl/workbook.xml"/></Relationships>`]);
  entries.push(['xl/workbook.xml',`<?xml version="1.0" encoding="UTF-8"?><workbook xmlns="${MAIN}" xmlns:r="${REL}"><sheets>${sheets.map((s,i)=>`<sheet name="${xml(s.name)}" sheetId="${i+1}" r:id="rId${i+1}"/>`).join('')}</sheets></workbook>`]);
  entries.push(['xl/_rels/workbook.xml.rels',`<?xml version="1.0"?><Relationships xmlns="${PKG}">${sheets.map((_,i)=>`<Relationship Id="rId${i+1}" Type="${REL}/worksheet" Target="worksheets/sheet${i+1}.xml"/>`).join('')}<Relationship Id="rIdStyles" Type="${REL}/styles" Target="styles.xml"/></Relationships>`]);
  entries.push(['xl/styles.xml',`<?xml version="1.0"?><styleSheet xmlns="${MAIN}"><fonts count="2"><font><sz val="12"/><name val="맑은 고딕"/></font><font><b/><sz val="12"/><color rgb="FFFFFFFF"/><name val="맑은 고딕"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF234B40"/><bgColor indexed="64"/></patternFill></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="3"><xf numFmtId="49" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"><alignment vertical="top" wrapText="1"/></xf><xf numFmtId="49" fontId="1" fillId="2" borderId="0" xfId="0" applyFill="1" applyFont="1"><alignment vertical="center" wrapText="1"/></xf><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`]);
  sheets.forEach((sheet,index)=>{
    const widths=sheet.widths||sheet.rows[0]?.map(()=>24)||[24];
    const cells=sheet.rows.map((row,r)=>`<row r="${r+1}"${r===0?' ht="28" customHeight="1"':''}>${row.map((value,c)=>`<c r="${colName(c)}${r+1}" s="${r===0?1:0}" t="inlineStr"><is><t xml:space="preserve">${xml(value)}</t></is></c>`).join('')}</row>`).join('');
    entries.push([`xl/worksheets/sheet${index+1}.xml`,`<?xml version="1.0" encoding="UTF-8"?><worksheet xmlns="${MAIN}"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><sheetFormatPr defaultRowHeight="22"/><cols>${widths.map((w,i)=>`<col min="${i+1}" max="${i+1}" width="${w}" style="0" customWidth="1"/>`).join('')}</cols><sheetData>${cells}</sheetData>${sheet.rosterValidation?'<dataValidations count="2"><dataValidation type="textLength" operator="between" allowBlank="1" showErrorMessage="1" errorTitle="이름 확인" error="이름은 1~30자로 입력하세요." sqref="A2:A201"><formula1>1</formula1><formula2>30</formula2></dataValidation><dataValidation type="custom" allowBlank="1" showErrorMessage="1" errorTitle="비밀번호 확인" error="숫자 4자리를 텍스트로 입력하세요." sqref="B2:B201"><formula1>AND(LEN(B2)=4,ISNUMBER(--B2))</formula1></dataValidation></dataValidations>':''}<pageMargins left="0.3" right="0.3" top="0.4" bottom="0.4" header="0.2" footer="0.2"/></worksheet>`]);
  });
  return zipStore(entries);
}
export function rosterTemplate({nameOnly=false}={}){if(nameOnly)return writeXlsx([{name:'교사명단',rows:[['이름']],widths:[32]},{name:'작성안내',rows:[['항목','작성 방법'],['사전 등록은 선택','선생님은 이름만 입력하면 자동 등록·입장합니다. 이 서식은 명단을 미리 넣고 싶을 때만 사용하세요.'],['작성','교사명단 시트의 A열에 이름을 입력하세요. 한 번에 최대 200명입니다.'],['동명이인','같은 이름은 같은 계정으로 연결됩니다. 동명이인은 김하늘A / 김하늘B처럼 구분된 이름으로 안내해 주세요.'],['비밀번호','교사 입장에는 비밀번호를 사용하지 않습니다.'],['주의','기존 이름과 겹치는 사전 명단은 등록 전에 확인합니다.']],widths:[24,90]}]);return writeXlsx([
  {name:'교사명단',rows:[['이름','비밀번호']],widths:[26,22],rosterValidation:true},
  {name:'작성안내',rows:[['항목','작성 방법'],['이름','교사명단 시트의 A열에 이름을 입력하세요. 1~30자입니다.'],['비밀번호','B열에 숫자 4자리를 입력하세요. 예: 0007. 열은 텍스트 형식입니다.'],['동명이인','김하늘A / 김하늘B처럼 서로 다른 로그인 이름으로 구분하세요.'],['등록 범위','한 파일에 최대 200명입니다. 기존 회원은 변경하지 않고 새 회원만 등록합니다.'],['업로드','교사명단 시트를 작성하고 .xlsx로 저장한 뒤 관리자 화면에서 업로드하세요.'],['예시 (입력용 아님)','김하늘 / 0007 — 이 안내 시트의 내용은 등록되지 않습니다.']],widths:[24,90]}
]);}
function decodeXml(value){return String(value).replace(/&(#x[\da-f]+|#\d+|amp|lt|gt|quot|apos);/gi,(_,entity)=>{if(entity[0]==='#'){const cp=entity[1].toLowerCase()==='x'?parseInt(entity.slice(2),16):parseInt(entity.slice(1),10);if(cp>0x10ffff||cp<0||cp>=0xd800&&cp<=0xdfff)throw new Error('엑셀 문자열에 올바르지 않은 문자가 있습니다.');return String.fromCodePoint(cp);}return {amp:'&',lt:'<',gt:'>',quot:'"',apos:"'"}[entity.toLowerCase()];});}
function attrs(source){return Object.fromEntries([...source.matchAll(/([\w:.-]+)\s*=\s*(["'])([\s\S]*?)\2/g)].map(m=>[m[1],decodeXml(m[3])]));}
function tags(source,name){return [...source.matchAll(new RegExp(`<(?:(?:[\\w.-]+):)?${name}\\b([^>]*?)(?:\\/>|>([\\s\\S]*?)<\\/(?:(?:[\\w.-]+):)?${name}\\s*>)`,'g'))].map(m=>({attrs:attrs(m[1]),body:m[2]||''}));}
function textRuns(source){return tags(source.replace(/<(?:[\w.-]+:)?rPh\b[^>]*>[\s\S]*?<\/(?:[\w.-]+:)?rPh\s*>/g,''),'t').map(t=>t.body.startsWith('<![CDATA[')?t.body.slice(9,-3):decodeXml(t.body)).join('');}
function partPath(target){const parts=[];for(const part of (target.startsWith('/')?target.slice(1):'xl/'+target).split('/')){if(!part||part==='.')continue;if(part==='..'){if(!parts.length)throw new Error('엑셀 파일 경로가 올바르지 않습니다.');parts.pop();}else parts.push(part);}return parts.join('/');}
export async function readXlsx(input,{preferredSheet='교사명단'}={}){
  const bytes=input instanceof Uint8Array?input:new Uint8Array(input);
  if(bytes.length<22||bytes.length>5*1024*1024)throw new Error('5MB 이하의 .xlsx 엑셀 파일을 선택하세요.');
  const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);let end=-1;
  for(let i=bytes.length-22;i>=Math.max(0,bytes.length-65557);i--)if(view.getUint32(i,true)===0x06054b50&&i+22+view.getUint16(i+20,true)===bytes.length){end=i;break;}
  if(end<0)throw new Error('엑셀 파일을 읽을 수 없습니다. .xlsx 형식으로 다시 저장하세요.');
  const count=view.getUint16(end+10,true),entries=new Map();let at=view.getUint32(end+16,true),total=0;
  if(count>512||count===65535)throw new Error('명단 서식으로 만든 간단한 엑셀 파일을 사용하세요.');
  for(let i=0;i<count;i++){
    if(at+46>bytes.length||view.getUint32(at,true)!==0x02014b50)throw new Error('엑셀 압축 파일 구조가 올바르지 않습니다.');
    const flags=view.getUint16(at+8,true),method=view.getUint16(at+10,true),crc=view.getUint32(at+16,true),compressed=view.getUint32(at+20,true),size=view.getUint32(at+24,true),n=view.getUint16(at+28,true),extra=view.getUint16(at+30,true),comment=view.getUint16(at+32,true),offset=view.getUint32(at+42,true);
    if(flags&1)throw new Error('암호로 보호된 엑셀 파일은 읽을 수 없습니다.');
    if(at+46+n+extra+comment>bytes.length||size>8*1024*1024||(total+=size)>24*1024*1024)throw new Error('엑셀 파일의 크기나 구조를 확인하세요.');
    const name=new TextDecoder().decode(bytes.subarray(at+46,at+46+n));if(entries.has(name))throw new Error('엑셀 파일 안에 중복된 데이터가 있습니다.');entries.set(name,{flags,method,crc,compressed,size,offset});at+=46+n+extra+comment;
  }
  async function readPart(name){
    const entry=entries.get(name);if(!entry)throw new Error('엑셀 통합문서의 필수 자료가 없습니다.');
    const o=entry.offset;if(o+30>bytes.length||view.getUint32(o,true)!==0x04034b50)throw new Error('엑셀 파일의 압축 정보를 확인하세요.');
    const start=o+30+view.getUint16(o+26,true)+view.getUint16(o+28,true);if(start+entry.compressed>bytes.length)throw new Error('엑셀 파일이 끝까지 저장되지 않았습니다.');
    let data=bytes.slice(start,start+entry.compressed);
    if(entry.method===8){
      let stream;try{stream=new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'));}catch(_){throw new Error('이 브라우저에서는 엑셀 압축을 읽을 수 없습니다. 최신 Chrome·Edge·Safari를 사용하세요.');}
      const reader=stream.getReader(),chunks=[];let size=0;
      try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>entry.size||size>8*1024*1024){await reader.cancel();throw new Error('엑셀 파일의 압축 해제 크기가 올바르지 않습니다.');}chunks.push(value);}}finally{reader.releaseLock();}
      data=new Uint8Array(size);let offset=0;for(const chunk of chunks){data.set(chunk,offset);offset+=chunk.length;}
    }else if(entry.method!==0)throw new Error('지원하지 않는 엑셀 압축 방식입니다.');
    if(data.length!==entry.size||crc32(data)!==entry.crc)throw new Error('엑셀 파일이 손상되었습니다. 다시 저장해 업로드하세요.');
    let text;try{text=data[0]===255&&data[1]===254?new TextDecoder('utf-16le',{fatal:true}).decode(data):new TextDecoder('utf-8',{fatal:true}).decode(data);}catch(_){throw new Error('엑셀 문자의 인코딩을 읽을 수 없습니다.');}
    if(/<!DOCTYPE|<!ENTITY/i.test(text))throw new Error('외부 문서 선언이 포함된 엑셀은 읽을 수 없습니다.');
    if((text.match(/<(?![!?/])/g)||[]).length>100000)throw new Error('명단 파일에 요소가 너무 많습니다. 입력 서식에 명단만 넣어 주세요.');
    if(typeof DOMParser!=='undefined'){const parsed=new DOMParser().parseFromString(text,'application/xml');if(parsed.getElementsByTagNameNS('*','parsererror').length)throw new Error('엑셀 내부 문서가 올바르지 않습니다. 파일을 다시 저장하세요.');}
    return text;
  }
  const workbook=await readPart('xl/workbook.xml'),relations=tags(await readPart('xl/_rels/workbook.xml.rels'),'Relationship').map(r=>r.attrs),sheets=tags(workbook,'sheet').map(s=>s.attrs);
  const selected=sheets.find(s=>s.name===preferredSheet)||sheets[0];if(!selected)throw new Error('엑셀에 시트가 없습니다.');
  const relId=Object.entries(selected).find(([key])=>key.endsWith(':id'))?.[1];
  const relation=relations.find(r=>r.Id===relId);if(!relation||relation.TargetMode==='External')throw new Error('명단 시트 연결을 읽을 수 없습니다.');
  const sharedRelation=relations.find(r=>r.Type?.endsWith('/sharedStrings'));
  const sharedPath=sharedRelation?partPath(sharedRelation.Target):'xl/sharedStrings.xml';
  const shared=entries.has(sharedPath)?tags(await readPart(sharedPath),'si').map(si=>textRuns(si.body)):[];
  const worksheet=await readPart(partPath(relation.Target)),rows=[],formulaCells=[],errorCells=[];let cells=0,nextRow=1;
  for(const row of tags(worksheet,'row')){
    const rowNumber=Number(row.attrs.r||nextRow);nextRow=rowNumber+1;if(!Number.isInteger(rowNumber)||rowNumber<1||rowNumber>10001)throw new Error('명단 시트는 10,000행 이하로 정리해 주세요.');
    const values=[];let nextCol=0;
    for(const cell of tags(row.body,'c')){
      if(++cells>50000)throw new Error('명단 파일에 셀이 너무 많습니다.');
      const address=cell.attrs.r?.match(/^([A-Z]+)(\d+)$/);let col=nextCol;
      if(address){col=0;for(const ch of address[1])col=col*26+ch.charCodeAt(0)-64;col--;}
      if(col>255)throw new Error('명단 시트는 256열 이하로 정리해 주세요.');nextCol=col+1;
      if(tags(cell.body,'f').length)formulaCells.push(`${rowNumber}:${col}`);
      const value=tags(cell.body,'v')[0]?.body||'';let parsed;
      if(cell.attrs.t==='s'){if(!value)parsed='';else{const index=Number(value);if(!Number.isInteger(index)||index<0||index>=shared.length)throw new Error('엑셀 문자열 참조가 올바르지 않습니다.');parsed=shared[index];}}
      else if(cell.attrs.t==='inlineStr')parsed=textRuns(cell.body);
      else if(cell.attrs.t==='e'){parsed='#엑셀오류';errorCells.push(`${rowNumber}:${col}`);}
      else if(cell.attrs.t==='b')parsed=value==='1';
      else if(cell.attrs.t==='str')parsed=decodeXml(value);
      else parsed=value!==''&&Number.isFinite(Number(value))?Number(value):decodeXml(value);
      values[col]=parsed;
    }
    rows[rowNumber-1]=values;
  }
  return {name:selected.name,rows,formulaCells,errorCells};
}
