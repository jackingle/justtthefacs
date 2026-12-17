import {DEEP_AUS} from './calibration.mjs';
// Only raw scores are trusted as user-supplied data, not the prior derived classification.
export function validateReport(report){
 if(report?.mode!=='deep'||!Array.isArray(report.rawRows)||!report.rawRows.length||report.rawRows.length>24000)throw Error('Choose a Deep Analysis report JSON containing 1–24,000 raw source rows.');
 let lastTime=-1,lastFrame=-1;
 const rows=report.rawRows.map(r=>{
  if(!Number.isFinite(r?.time)||r.time<0||r.time<=lastTime||!Number.isSafeInteger(r.sourceFrame)||r.sourceFrame<=lastFrame||typeof r.face!=='boolean')throw Error('Invalid or unordered raw source timestamps or frames.');
  lastTime=r.time;lastFrame=r.sourceFrame;
  const aus={};if(r.face){for(const id of DEEP_AUS){const v=r.aus?.[id];if(typeof v!=='number'||!Number.isFinite(v)||v<0||v>1)throw Error('Missing or invalid AU'+id+' score.');aus[id]=v}}
  const count=v=>Number.isSafeInteger(v)&&v>=0?v:0;
  return {time:r.time,sourceFrame:r.sourceFrame,face:r.face,aus,facesDetected:count(r.facesDetected),facesAnalyzed:count(r.facesAnalyzed),faceScore:Number.isFinite(r.faceScore)?r.faceScore:null,engine:String(r.engine??'Py-Feat v2').slice(0,100),device:String(r.device??'unknown').slice(0,40)};
 });
 const original=report.source||{},source={};
 for(const k of ['total','expectedSourceFrames','sourceFrames','sourceFPS','sampleStride','firstFrame','lastFrame','startTime','endTime','width','height','timestampOrigin'])if(Number.isFinite(original[k])&&original[k]>=0)source[k]=original[k];
 for(const k of ['roi','cropPixels','analysisSize'])if(Array.isArray(original[k])&&original[k].length<=4&&original[k].every(Number.isFinite))source[k]=original[k];
 source.total=Math.max(rows.length,source.total||0);
 source.expectedSourceFrames=Math.max(source.total,source.expectedSourceFrames||0);
 return {rows,source,state:['completed','cancelled','failed'].includes(report.jobState)?report.jobState:'imported',title:String(report.title??'Imported report').slice(0,250)};
}
