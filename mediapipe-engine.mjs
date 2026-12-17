import {FaceLandmarker,FilesetResolver} from './vendor/vision_bundle.mjs';
import {deriveAUs,classify} from './analysis.mjs';
export class MediaPipeEngine{
 async load(){
  const vision=await FilesetResolver.forVisionTasks(new URL('./vendor/wasm/',import.meta.url).href.replace(/\/$/,''));
  this.model=await FaceLandmarker.createFromOptions(vision,{baseOptions:{modelAssetPath:new URL('./models/face_landmarker.task',import.meta.url).href,delegate:'CPU'},runningMode:'IMAGE',outputFaceBlendshapes:true,numFaces:1,minFaceDetectionConfidence:.55,minFacePresenceConfidence:.55});
 }
 analyze(image,threshold){
  if(!this.model)throw Error('Model not initialized');
  const start=performance.now();const r=this.model.detect(image);const elapsed=performance.now()-start;
  if(!r.faceBlendshapes?.[0]?.categories?.length)return {face:false,aus:{},classification:{name:'Unclassified',match:'No face',ranked:[],alternatives:[]},elapsed};
  const {aus,asymmetry}=deriveAUs(r.faceBlendshapes[0].categories);return {face:true,aus,asymmetry,classification:classify(aus,asymmetry,threshold),elapsed};
 }
}
