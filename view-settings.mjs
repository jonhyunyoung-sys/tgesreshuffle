export const FONT_STEPS=[100,110,125,140,160];
export function normalizeViewSettings(value={}){
  const size=Number(value?.font);
  return {layout:['horizontal','screen'].includes(value?.layout)?value.layout:'fit',font:Number.isFinite(size)?FONT_STEPS.reduce((a,b)=>Math.abs(b-size)<Math.abs(a-size)?b:a):110,focus:value?.focus===true};
}
