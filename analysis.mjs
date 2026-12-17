import {thresholdFor,coverageStats} from './calibration.mjs';
// Py-Feat AU presence scores or MediaPipe blendshape proxies; neither is certified FACS measurement.
// Rule patterns are a conservative subset of published FACS Investigator's Guide mappings.
export const COLORS={Anger:'#ff7876',Fear:'#c4a8ff',Surprise:'#ffd16e',Sadness:'#86b7ff',Happiness:'#b8f56a',Disgust:'#a6d879',Contempt:'#f3a16c',Unclassified:'#b8c7c0',Ambiguous:'#b8c7c0','Movement only':'#b8c7c0','No active AUs':'#b8c7c0'};
export const AU_NAMES={1:'Inner brow raise',2:'Outer brow raise',4:'Brow lower',5:'Upper lid raise',6:'Cheek raise',7:'Lid tighten',9:'Nose wrinkle',10:'Upper lip raise',11:'Nasolabial deepener',12:'Lip corner pull',14:'Dimple',15:'Lip corner lower',17:'Chin raise',20:'Lip stretch',23:'Lip tighten',24:'Lip press',25:'Lips apart',26:'Jaw drop',28:'Lip suck',43:'Eyes closed',45:'Blink'};
const mean=(a,b)=>(a+b)/2;
export function deriveAUs(categories){
 const c=Object.fromEntries((categories||[]).map(x=>[x.categoryName,x.score]));const g=n=>Math.max(0,Math.min(1,Number(c[n])||0));const pair=n=>mean(g(n+'Left'),g(n+'Right'));const maxPair=n=>Math.max(g(n+'Left'),g(n+'Right'));
 const blink=maxPair('eyeBlink');
 const aus={1:g('browInnerUp'),2:pair('browOuterUp'),4:pair('browDown'),5:pair('eyeWide'),6:pair('cheekSquint'),7:pair('eyeSquint'),9:maxPair('noseSneer'),10:maxPair('mouthUpperUp'),12:pair('mouthSmile'),14:maxPair('mouthDimple'),15:pair('mouthFrown'),17:g('mouthShrugLower'),20:pair('mouthStretch'),24:pair('mouthPress'),26:g('jawOpen'),45:blink};
 if(blink>.60){aus[5]*=.25;aus[7]*=.25}
 return {aus,asymmetry:{14:Math.abs(g('mouthDimpleLeft')-g('mouthDimpleRight')),7:Math.abs(g('eyeSquintLeft')-g('eyeSquintRight'))},blendshapes:c};
}
// These are exploratory FACS-inspired patterns, not a certified EMFACS dictionary.
// Supporting patterns can rank a candidate but never count as a full rule.
const RULES=[
 {name:'Surprise',patterns:[[1,2,5],[1,2,26]]},
 {name:'Fear',patterns:[[1,2,4],[5,20],[1,2,5,20]]},
 {name:'Anger',patterns:[[4,5],[4,7],[17,24],[4,5,7,23],[4,5,7,24]],support:[[23,24],[4,23],[4,24]]},
 {name:'Sadness',patterns:[[1,4],[1,4,15],[6,15],[15,17]]},
 {name:'Happiness',patterns:[[6,12],[12]]},
 {name:'Disgust',patterns:[[9],[9,17],[10,17]]},
 {name:'Contempt',patterns:[[14],[12,14]],unilateral:true}
];
const weights={Anger:{4:1.4,5:.65,7:1,17:.85,23:1.7,24:1.7},Surprise:{1:1,2:1,5:1.5,26:.55},Fear:{1:.8,2:.8,4:1.3,5:1,20:1.8},Sadness:{1:1,4:1.1,6:.65,15:1.4,17:.85},Happiness:{6:1,12:1.5},Disgust:{9:1.5,10:1.3,17:.8},Contempt:{12:.6,14:1.5}};
export function classify(aus,asymmetry={},threshold=.25){
 const ranked=[],allRuleMatches=[];
 const active=Object.keys(aus).map(Number).filter(id=>Number.isFinite(aus[id])&&aus[id]>0&&aus[id]>=thresholdFor(threshold,id));
 const value=id=>Math.max(0,Math.min(1,Number(aus[id])||0));
 const scaled=id=>Math.min(1,value(id)/(2*Math.max(.05,thresholdFor(threshold,id))));
 const asymKnown=Number.isFinite(asymmetry[14]);
 for(const rule of RULES){
   let best=null;
   for(const pattern of [...rule.patterns,...(rule.support||[])]){
     const hits=pattern.filter(id=>active.includes(id));
     // Jaw opening alone, eye closure, and blinks do not identify an emotion.
     if(!hits.some(id=>id!==26))continue;
     if(rule.name==='Surprise'&&pattern.includes(26)&&!hits.includes(26))continue;
     const supporting=rule.support?.includes(pattern)||false;
     const coverage=hits.length/pattern.length;
     const weakSingle=pattern.length===1&&((rule.name==='Happiness'&&value(6)<thresholdFor(threshold,6))||(rule.name==='Disgust'&&value(9)<Math.max(.65,thresholdFor(threshold,9))));
     const asymUnverified=rule.unilateral&&(!asymKnown||asymmetry[14]<.5||value(14)<.65);
     const exact=coverage===1&&!supporting&&!weakSingle&&!asymUnverified;
     const jawConfounded=rule.name==='Surprise'&&pattern.includes(26)&&value(5)<thresholdFor(threshold,5);
     const weight=id=>weights[rule.name]?.[id]??1;
     const support=pattern.reduce((sum,id)=>sum+weight(id)*scaled(id),0)/pattern.reduce((sum,id)=>sum+weight(id),0);
     // Include the inactive components' continuous scores, not just activated hits.
     // A shared brow pair no longer ties merely because the other components are below threshold.
     const rank=.58*support+.19*coverage+.18*Math.max(...hits.map(scaled))+(exact&&!jawConfounded?.05:0)-(jawConfounded?.12:0)-(asymUnverified?.12:0)-(weakSingle?.08:0);
     const quality=jawConfounded?'Jaw-confounded fit':asymUnverified?(asymKnown?'Asymmetry not supported':'Asymmetry unverified'):exact?'Rule match':hits.length>=2?'Partial match':'Single-AU fit';
     const cand={name:rule.name,pattern,hits,coverage,exact,rank,quality,confounded:jawConfounded,asymUnverified};
     if(exact)allRuleMatches.push({name:rule.name,pattern,confounded:jawConfounded});
     if(!best||cand.rank>best.rank+1e-9||Math.abs(cand.rank-best.rank)<=1e-9&&cand.hits.length>best.hits.length)best=cand;
   }
   if(best)ranked.push(best);
 }
 ranked.sort((a,b)=>b.rank-a.rank);
 const best=ranked[0]||null;
 const alternatives=ranked.slice(1,3);
 const label=best?.name||(active.length?'Movement only':'No active AUs');
 const match=best?.quality||(active.length?'Nonspecific AU activity':'Below activation threshold');
 return {name:label,match,best,alternatives,ranked,allRuleMatches,activeAUs:active,closeFit:!!(best&&alternatives[0]&&best.rank-alternatives[0].rank<.07),speechConfound:value(26)>.34,blink:value(45)>.6,eyeClosed:active.includes(43)};
}
export class Session{
 constructor(){this.reset()}
 reset(){this.rows=[];this.events=[];this.counts={};this.matchCounts={};this.allRuleCounts={};this.confoundedRuleCounts={};this.auCounts={};this.total=0;this.faces=0;this.skipped=0;this.duplicates=0;this.last=null;this.active=new Map();this.segment=0;this.truncated=0;this.truncatedEvents=0;this.minTime=Infinity;this.maxTime=-Infinity;this.sourceFrames=0;this.maxGap=0}
 discontinuity(){this.active.clear();this.last=null;this.segment++}
 observe({time,aus,classification,face,threshold,presentedFrames,frameDelta=.033,faceScore,facesDetected,facesAnalyzed,engine,sourceFrame,hysteresis=0,asymmetry={},rawAUs,evidence,delegate,autoCrop,autoRegion,referenceState}){
   if(!Number.isFinite(time))return;
   if(this.last&&Math.abs(time-this.last.time)<.001){this.duplicates++;return}
   const dt=this.last?time-this.last.time:0;const last=this.last;
   const sourceDiff=Number.isFinite(presentedFrames)&&Number.isFinite(last?.presentedFrames)?presentedFrames-last.presentedFrames:null;
   const missed=sourceDiff!==null&&sourceDiff>0?Math.max(0,sourceDiff-1):dt>0&&frameDelta>0?Math.max(0,Math.round(dt/frameDelta)-1):0;
   if(dt>0){this.skipped+=missed;this.maxGap=Math.max(this.maxGap,dt)}
   if(last&&(dt<=0||dt>.13)){this.active.clear();this.segment++}
   this.total++;this.sourceFrames+=1+missed;this.minTime=Math.min(this.minTime,time);this.maxTime=Math.max(this.maxTime,time);
   const label=face?classification.name:'No face';
   this.counts[label]=(this.counts[label]||0)+1;const quality=face?classification.match:'No face';const mk=label+' | '+quality;this.matchCounts[mk]=(this.matchCounts[mk]||0)+1;if(face)this.faces++;
   const ruleMatches=face?(classification.allRuleMatches||[]):[];
   for(const name of new Set(ruleMatches.filter(m=>!m.confounded).map(m=>m.name)))this.allRuleCounts[name]=(this.allRuleCounts[name]||0)+1;
   for(const name of new Set(ruleMatches.filter(m=>m.confounded).map(m=>m.name)))this.confoundedRuleCounts[name]=(this.confoundedRuleCounts[name]||0)+1;
   if(this.rows.length>=24000){this.rows.shift();this.truncated++}
   this.rows.push({time,segment:this.segment,label,threshold,engine,faceScore,facesDetected,facesAnalyzed,sourceFrame,match:face?classification.match:'No face',ruleMatches,candidateFits:face?(classification.ranked||[]).slice(0,3).map(({name,pattern,hits,quality,rank})=>({name,pattern,hits,quality,score:rank})):[],closeFit:!!classification?.closeFit,asymmetry:face?asymmetry:{},rawAUs:face?rawAUs:undefined,evidence:face?evidence:undefined,delegate,autoCrop,autoRegion,referenceState,aus:face?{...aus}:{},blink:classification?.blink||false,eyeClosed:classification?.eyeClosed||false,speechConfound:classification?.speechConfound||false});
   if(!face){this.active.clear();this.last={time,presentedFrames,face:false};return}
   for(const id of Object.keys(AU_NAMES).map(Number)){
     const val=aus[id]||0;const activation=thresholdFor(threshold,id);const e=this.active.get(id);
     if(val>=activation)this.auCounts[id]=(this.auCounts[id]||0)+1;
     const above=val>=Math.max(0,activation-(e?hysteresis:0));
     if(above){
       if(e){e.samples++;e.last=time;e.maxGap=Math.max(e.maxGap,dt);if(val>e.peak){e.peak=val;e.apex=time}}
       else if(last&&last.face&&dt>0&&dt<=.10&&!last.above?.includes(id))this.active.set(id,{id,before:last.time,onset:time,last:time,apex:time,peak:val,samples:1,maxGap:dt,segment:this.segment});
     }else if(e){
       this.active.delete(id);const upper=time-e.before,lower=e.last-e.onset;const rapid=id!==45&&id!==43&&e.samples>=2&&upper<=.50&&upper>=.04&&Math.max(e.maxGap,dt)<=.10;
       const singleFrame=id!==45&&id!==43&&e.samples===1&&upper<=.50&&Math.max(e.maxGap,dt)<=.10;
       const event={...e,singleFrame,offset:time,durationLower:lower,durationUpper:upper,rapid};
       if(this.events.length>=240000){this.events.shift();this.truncatedEvents++}this.events.push(event);
     }
   }
   this.last={time,presentedFrames,face:true,above:Object.keys(aus).map(Number).filter(id=>aus[id]>=thresholdFor(threshold,id))};
 }
 report(){return {version:'0.3.3',method:'Local facial movement estimates and heuristic expression-pattern rules; unvalidated for emotional state or microexpression detection.',totalFrames:this.total,faceFrames:this.faces,estimatedSkipped:this.skipped,coverage:coverageStats(this.total,this.skipped,this.maxGap),duplicates:this.duplicates,observedRange:this.total?[this.minTime,this.maxTime]:null,counts:{...this.counts},matchCounts:{...this.matchCounts},allRuleCounts:{...this.allRuleCounts},confoundedRuleCounts:{...this.confoundedRuleCounts},auCounts:{...this.auCounts},truncatedRows:this.truncated,truncatedEvents:this.truncatedEvents,events:this.events.slice(),frames:this.rows.slice()}}
}
export const fmt=t=>{if(!Number.isFinite(t))return '—';const ms=Math.round(t*1000),s=Math.floor(ms/1000),m=Math.floor(s/60);return `${String(m).padStart(2,'0')}:${String(s%60).padStart(2,'0')}.${String(ms%1000).padStart(3,'0')}`};
