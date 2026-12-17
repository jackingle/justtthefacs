import {classify} from './analysis.mjs';
const ENDPOINT='http://127.0.0.1:8765';
export class Engine{
 constructor(){this.kind='mediapipe';this.impl=null;this.token='';this.modelId=''}
 async load(kind='mediapipe',token='',options={}){
  this.kind=kind;this.impl=null;this.token=token.trim();
  if(kind.startsWith('mediapipe')){
   const {MediaPipeEngine}=await import('./mediapipe-engine.mjs');
   this.impl=new MediaPipeEngine({...options,enhanced:kind==='mediapipe'});await this.impl.load();this.modelId=kind==='mediapipe'?'MediaPipe Enhanced (blendshape + landmark AU proxies)':'MediaPipe Face Landmarker (legacy AU proxies)';return;
  }
  if(!this.token)throw Error('Paste the companion session token.');
  const res=await fetch(ENDPOINT+'/health',{headers:{'X-JTF-Token':this.token},signal:AbortSignal.timeout(5000),cache:'no-store'});
  if(!res.ok)throw Error('Local companion rejected the connection. Check the token.');
  const data=await res.json();if(!data.ready)throw Error('Local companion is not ready.');
  this.modelId=data.engine;this.modelVersion=data.version;
 }
 resetTracking(){this.impl?.resetTracking()}
 close(){this.impl?.close()}
 lockReference(){if(this.kind!=='mediapipe'||!this.impl)throw Error('Connect MediaPipe Enhanced first.');return this.impl.lockReference()}
 clearReference(){this.impl?.clearReference()}
 async analyze(image,threshold){
  if(this.kind.startsWith('mediapipe'))return {...await this.impl.analyze(image,threshold),engine:this.modelId,kind:this.kind};
  if(!this.modelId)throw Error('Local companion is not connected.');
  const start=performance.now();
  const canvas=new OffscreenCanvas(image.width,image.height);canvas.getContext('2d').drawImage(image,0,0);
  const png=await canvas.convertToBlob({type:'image/png'});
  const res=await fetch(ENDPOINT+'/analyze',{method:'POST',headers:{'X-JTF-Token':this.token,'Content-Type':'image/png'},body:png,signal:AbortSignal.timeout(25000),cache:'no-store'});
  if(!res.ok){let msg;try{msg=(await res.json()).error}catch{}throw Error(msg||'Local companion failed ('+res.status+')')}
  const r=await res.json();
  const aus=Object.fromEntries(Object.entries(r.aus||{}).filter(([k,v])=>/^\d+$/.test(k)&&Number.isFinite(v)&&v>=0&&v<=1));
  const classification=r.face?classify(aus,{},threshold):{name:'Unclassified',match:'No face',ranked:[],alternatives:[]};
  return {face:!!r.face,aus,classification,asymmetry:{},faceScore:r.faceScore,facesDetected:r.facesDetected,facesAnalyzed:r.facesAnalyzed,elapsed:performance.now()-start,modelElapsed:r.elapsed,engine:r.engine,kind:'pyfeat'};
 }
}
