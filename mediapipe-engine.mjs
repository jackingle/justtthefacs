import {FaceLandmarker,FilesetResolver} from './vendor/vision_bundle.mjs';
import {deriveAUs,classify} from './analysis.mjs';
import {enhancedAUs,MouthReference,nextFaceCrop} from './mediapipe-features.mjs';
const FULL=[0,0,1,1];
export class MediaPipeEngine{
 constructor({enhanced=true,acceleration='auto',autoCrop=true}={}){this.enhanced=enhanced;this.acceleration=acceleration;this.autoCrop=autoCrop;this.reference=new MouthReference();this.resetTracking()}
 resetTracking(){this.reference.clear();this.crop=null;this.lastGeometry=null;this.index=0;this.lastFace=null}
 lockReference(){return this.reference.lock(this.lastGeometry)}
 clearReference(){this.reference.clear()}
 async create(delegate){
  return FaceLandmarker.createFromOptions(this.vision,{baseOptions:{modelAssetPath:new URL('./models/face_landmarker.task',import.meta.url).href,delegate},runningMode:'IMAGE',outputFaceBlendshapes:true,numFaces:1,minFaceDetectionConfidence:.55,minFacePresenceConfidence:.55});
 }
 async load(){
  this.vision=await FilesetResolver.forVisionTasks(new URL('./vendor/wasm/',import.meta.url).href.replace(/\/$/,''));
  if(this.acceleration!=='cpu'){try{this.model=await this.create('GPU');this.delegate='GPU';return}catch{}}
  this.model=await this.create('CPU');this.delegate='CPU';
 }
 async switchToCPU(){this.model?.close();this.model=await this.create('CPU');this.delegate='CPU';this.resetTracking()}
 close(){this.model?.close();this.model=null}
 async analyze(image,threshold){
  if(!this.model)throw Error('Model not initialized');
  const start=performance.now();
  let source=FULL,input=image;
  // A periodic full-frame refresh also prevents the crop from being permanently locked.
  if(this.enhanced&&this.autoCrop&&this.crop&&this.index++%24!==0){
    source=this.crop;const [x,y,w,h]=source;const sw=image.width*w,sh=image.height*h;
    const scale=Math.min(2,512/Math.max(sw,sh));
    const ow=Math.max(1,Math.round(sw*scale)),oh=Math.max(1,Math.round(sh*scale));
    if(!this.canvas)this.canvas=new OffscreenCanvas(ow,oh);
    if(this.canvas.width!==ow)this.canvas.width=ow;if(this.canvas.height!==oh)this.canvas.height=oh;
    this.canvas.getContext('2d').drawImage(image,image.width*x,image.height*y,sw,sh,0,0,ow,oh);input=this.canvas;
  }else if(this.enhanced&&!this.crop)this.index=1;
  let r;
  try{r=this.model.detect(input)}catch(e){if(this.delegate!=='GPU')throw e;await this.switchToCPU();source=FULL;input=image;r=this.model.detect(image)}
  if(!r.faceBlendshapes?.[0]?.categories?.length){this.resetTracking();return {face:false,aus:{},classification:{name:'No face',match:'No face',ranked:[],alternatives:[]},elapsed:performance.now()-start,delegate:this.delegate}}
  const categories=r.faceBlendshapes[0].categories,landmarks=r.faceLandmarks?.[0];
  if(this.enhanced){
   const newCrop=this.autoCrop?nextFaceCrop(landmarks,source,this.crop):null;
   if(this.crop&&newCrop&&Math.hypot((this.crop[0]+this.crop[2]/2)-(newCrop[0]+newCrop[2]/2),(this.crop[1]+this.crop[3]/2)-(newCrop[1]+newCrop[3]/2))>.22)this.reference.clear();
   this.crop=newCrop;
   const derived=enhancedAUs(categories,landmarks,input.width,input.height,this.reference);
   this.lastGeometry=derived.geometry;
   return {face:true,...derived,classification:classify(derived.aus,derived.asymmetry,threshold),elapsed:performance.now()-start,delegate:this.delegate,autoCrop:source!==FULL,autoRegion:source,referenceState:this.reference.locked?(derived.evidence.reference?'Manual reference':'Reference pose mismatch'):derived.evidence.reference?'Adaptive reference':'Learning mouth reference'};
  }
  const {aus,asymmetry}=deriveAUs(categories);
  return {face:true,aus,asymmetry,classification:classify(aus,asymmetry,threshold),elapsed:performance.now()-start,delegate:this.delegate};
 }
}
