export function validateRoster(sheet,existingNames=[],{nameOnly=false}={}){
  const normalize=value=>String(value??'').trim().normalize('NFC');
  const rows=sheet.rows,headerIndex=rows.findIndex(row=>row?.some(value=>normalize(value)!==''));
  if(headerIndex<0)throw new Error('명단이 비어 있습니다. 서식의 교사명단 시트에 이름을 입력하세요.');
  const headers=rows[headerIndex].map(value=>normalize(value).replace(/\s/g,'').toLowerCase());
  const nameIndexes=headers.flatMap((h,i)=>['이름','성명','교사명'].includes(h)?[i]:[]),pinIndexes=headers.flatMap((h,i)=>['비밀번호','초기비밀번호','pin'].includes(h)?[i]:[]);
  if(nameIndexes.length!==1||!nameOnly&&pinIndexes.length!==1)throw new Error(nameOnly?'첫 행에 “이름” 열이 하나 있어야 합니다.':'첫 행에 “이름”과 “비밀번호” 열이 각각 하나씩 있어야 합니다.');
  const [nameCol]=nameIndexes,[pinCol]=pinIndexes,formulas=new Set(sheet.formulaCells||[]),cellErrors=new Set(sheet.errorCells||[]),existing=new Set(existingNames.map(normalize)),seen=new Map(),records=[];
  for(let i=headerIndex+1;i<rows.length;i++){
    const row=rows[i]||[],name=normalize(row[nameCol]),rawPin=nameOnly?undefined:row[pinCol];if(!name&&!normalize(rawPin))continue;
    const errors=[],warnings=[];let pin=normalize(rawPin);
    if(typeof rawPin==='number'&&Number.isInteger(rawPin)&&rawPin>=0&&rawPin<=9999){pin=String(rawPin).padStart(4,'0');if(String(rawPin).length<4)warnings.push('비밀번호를 숫자 4자리로 보정');}
    if(!name||name.length>30)errors.push('이름은 1~30자');
    if(!nameOnly&&!/^\d{4}$/.test(pin))errors.push('비밀번호는 숫자 4자리');
    if(formulas.has(`${i+1}:${nameCol}`)||!nameOnly&&formulas.has(`${i+1}:${pinCol}`))errors.push('수식 대신 값을 입력');
    if(cellErrors.has(`${i+1}:${nameCol}`)||!nameOnly&&cellErrors.has(`${i+1}:${pinCol}`))errors.push('엑셀 셀 오류 수정 필요');
    if(existing.has(name))errors.push('이미 등록된 이름');
    if(seen.has(name)){errors.push('파일 안에서 이름 중복');const previous=records[seen.get(name)];if(!previous.errors.includes('파일 안에서 이름 중복'))previous.errors.push('파일 안에서 이름 중복');}else seen.set(name,records.length);
    records.push({row:i+1,name,pin,errors,warnings});
  }
  if(!records.length)throw new Error('등록할 명단이 없습니다. 안내 시트가 아닌 교사명단 시트를 작성해 주세요.');
  if(records.length>200)throw new Error('한 파일에 최대 200명까지 등록할 수 있습니다. 파일을 나누어 업로드하세요.');
  return {records,valid:records.every(r=>!r.errors.length),members:records.filter(r=>!r.errors.length).map(({name,pin})=>nameOnly?{name}:{name,pin}),warningCount:records.filter(r=>r.warnings.length).length};
}
