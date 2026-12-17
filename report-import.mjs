import {DEEP_AUS} from './calibration.mjs';
// Only raw scores are used, not any earlier expression classifications.
export function validateReport(report){
 const isLive=report?.mode==='live',sampledLive=isLive||report?.source?.sampledLive===true;
 const input=isLive?report.frames:report?.mode==='deep'?report.rawRows:null;
 if(!Array.isArray(input)||!input.length||input.length>24000)throw Error('Choose a Live or Deep Analysis report JSON containing 1–24,000 raw rows.');
 let lastTime=-1,lastFrame=-1;
 const rows=input.map((r,i)=>{
  const sourceFrame=isLive?i:r?.sourceFrame;
  const face=isLive?r?.label!=='No face'&&Object.keys(r?.aus||{}).length>0:r?.face;
  if(!Number.isFinite(r?.time)||r.time<0||r.time<=lastTime||!Number.isSafeInteger(sourceFrame)||sourceFrame<=lastFrame||typeof face!=='boolean')throw Error('Raw timestamps must be strictly increasing; exports with repeated seeks need a fresh continuous scan.');
  lastTime=r.time;lastFrame=sourceFrame;
  const aus={};if(face){
   const keys=sampledLive?[...DEEP_AUS,45].filter(id=>Object.hasOwn(r.aus||{},id)):DEEP_AUS;
   if(!keys.length)throw Error('Missing raw action-unit scores.');
   for(const id of keys){const v=r.aus?.[id];if(typeof v!=='number'||!Number.isFinite(v)||v<0||v>1)throw Error('Missing or invalid AU'+id+' score.');aus[id]=v}
  }
  const count=v=>Number.isSafeInteger(v)&&v>=0?v:0;
  const asymmetry={};if(Number.isFinite(r.asymmetry?.[14])&&r.asymmetry[14]>=0&&r.asymmetry[14]<=1)asymmetry[14]=r.asymmetry[14];
  return {time:r.time,sourceFrame,face,aus,asymmetry,facesDetected:count(r.facesDetected),facesAnalyzed:count(r.facesAnalyzed),faceScore:Number.isFinite(r.faceScore)?r.faceScore:null,engine:String(r.engine??report.engine??'Unknown engine').slice(0,100),device:String(r.device??'unknown').slice(0,40)};
 });
 const original=report.source||{},source={};
 for(const k of ['total','expectedSourceFrames','sourceFrames','sourceFPS','sampleStride','firstFrame','lastFrame','startTime','endTime','width','height','timestampOrigin'])if(Number.isFinite(original[k])&&original[k]>=0)source[k]=original[k];
 for(const k of ['roi','cropPixels','analysisSize'])if(Array.isArray(original[k])&&original[k].length<=4&&original[k].every(Number.isFinite))source[k]=original[k];
 if(sampledLive){
  source.sampledLive=true;
  if(isLive){
   const d=report.videoInfo?.frameDelta;
   source.sourceFPS=Number.isFinite(d)&&d>0?1/d:24;
   source.expectedSourceFrames=Number.isFinite(report.coverage?.expected)?report.coverage.expected:rows.length+Math.max(0,Number(report.estimatedSkipped)||0);
  }
 }
 source.total=Math.max(rows.length,source.total||0);
 source.expectedSourceFrames=Math.max(source.total,source.expectedSourceFrames||0);
 return {rows,source,state:sampledLive?'imported':['completed','cancelled','failed'].includes(report.jobState)?report.jobState:'imported',title:String(report.title??'Imported report').slice(0,250)};
}
