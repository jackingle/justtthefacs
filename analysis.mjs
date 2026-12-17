import {thresholdFor,coverageStats} from './calibration.mjs';
// Py-Feat AU presence scores or MediaPipe blendshape proxies; neither is certified FACS measurement.
// Rule patterns are a conservative subset of published FACS Investigator's Guide mappings.
export const COLORS={Anger:'#ff7876',Fear:'#c4a8ff',Surprise:'#ffd16e',Sadness:'#86b7ff',Happiness:'#b8f56a',Disgust:'#a6d879',Contempt:'#f3a16c',Unclassified:'#b8c7c0',Ambiguous:'#b8c7c0'};
export const AU_NAMES={1:'Inner brow raise',2:'Outer brow raise',4:'Brow lower',5:'Upper lid raise',6:'Cheek raise',7:'Lid tighten',9:'Nose wrinkle',10:'Upper lip raise',11:'Nasolabial deepener',12:'Lip corner pull',14:'Dimple',15:'Lip corner lower',17:'Chin raise',20:'Lip stretch',23:'Lip tighten',24:'Lip press',25:'Lips apart',26:'Jaw drop',28:'Lip suck',43:'Eyes closed',45:'Blink'};
const mean=(a,b)=>(a+b)/2;
export function deriveAUs(categories){
 const c=Object.fromEntries((categories||[]).map(x=>[x.categoryName,x.score]));const g=n=>Math.max(0,Math.min(1,Number(c[n])||0));const pair=n=>mean(g(n+'Left'),g(n+'Right'));const maxPair=n=>Math.max(g(n+'Left'),g(n+'Right'));
 const blink=maxPair('eyeBlink');
 const aus={1:g('browInnerUp'),2:pair('browOuterUp'),4:pair('browDown'),5:pair('eyeWide'),6:pair('cheekSquint'),7:pair('eyeSquint'),9:maxPair('noseSneer'),10:maxPair('mouthUpperUp'),12:pair('mouthSmile'),14:maxPair('mouthDimple'),15:pair('mouthFrown'),17:g('mouthShrugLower'),20:pair('mouthStretch'),24:pair('mouthPress'),26:g('jawOpen'),45:blink};
 if(blink>.60){aus[5]*=.25;aus[7]*=.25}
 return {aus,asymmetry:{14:Math.abs(g('mouthDimpleLeft')-g('mouthDimpleRight')),7:Math.abs(g('eyeSquintLeft')-g('eyeSquintRight'))},blendshapes:c};
}
const RULES=[
 {name:'Surprise',patterns:[[1,2,5],[1,2,26]]},
 {name:'Fear',patterns:[[1,2,4],[5,20],[1,2,5,20]]},
 {name:'Anger',patterns:[[4,5],[4,7],[17,24],[4,5,7,23],[4,5,7,24]]},
 {name:'Sadness',patterns:[[1,4],[1,4,15],[6,15],[15,17]]},
 {name:'Happiness',patterns:[[6,12],[12]]},
 {name:'Disgust',patterns:[[9],[9,17],[10,17]]},
 {name:'Contempt',patterns:[[14]],unilateral:true}
];
export function classify(aus,asymmetry={},threshold=.42){
 const ranked=[],allRuleMatches=[];
 for(const rule of RULES){
   let best=null;
   for(const pattern of rule.patterns){
     const hits=pattern.filter(id=>(aus[id]||0)>=thresholdFor(threshold,id));
     const coverage=hits.length/pattern.length;const avg=hits.reduce((sum,id)=>sum+aus[id],0)/Math.max(1,hits.length);
     if(rule.unilateral&&(asymmetry[14]||0)<.28)continue;
     // For low-specificity single AUs we require additional evidence to give a rule match.
     const weakSingle=pattern.length===1&&((rule.name==='Happiness'&&(aus[6]||0)<thresholdFor(threshold,6))||(rule.name==='Disgust'&&(aus[9]||0)<Math.max(.65,thresholdFor(threshold,9)))||(rule.name==='Contempt'&&((asymmetry[14]||0)<.5||(aus[14]||0)<.65)));
     const exact=coverage===1&&!weakSingle;
     const rank=(exact?2:hits.length>=2?1:0)+coverage*.65+avg*.35+(hits.length-1)*.09;
     const cand={name:rule.name,pattern,hits,coverage,exact,rank,quality:exact?'Rule match':hits.length>=2?'Partial match':'Weak component'};
     if(exact)allRuleMatches.push({name:rule.name,pattern,confounded:rule.name==='Surprise'&&pattern.includes(26)&&(aus[5]||0)<thresholdFor(threshold,5)});
     if(hits.length&&(!best||cand.rank>best.rank))best=cand;
   }
   if(best)ranked.push(best);
 }
 ranked.sort((a,b)=>b.rank-a.rank);
 // A single nonspecific component is not enough to assign the main label.
 const best=ranked[0];const meaningful=best&&(best.exact||best.hits.length>=2);
 const alternatives=ranked.filter(x=>x!==best&&x.hits.length>=2&&(x.exact===best?.exact||x.rank>1.8)).slice(0,2);
 const tied=meaningful&&alternatives.some(x=>Math.abs(x.rank-best.rank)<1e-9);
 const speechConfound=(aus[26]||0)>.34;
 // Jaw opening is not proof of speech. Flag surprise matches that depend on the jaw without upper-lid support.
 const jawConfounded=meaningful&&best.exact&&best.name==='Surprise'&&best.pattern.includes(26)&&(aus[5]||0)<thresholdFor(threshold,5);
 return {name:tied?'Ambiguous':jawConfounded?'Unclassified':meaningful?best.name:'Unclassified',match:tied?'Ambiguous match':jawConfounded?'Jaw-confounded match':meaningful?best.quality:'No reliable pattern',best:best||null,alternatives:tied?[best,...alternatives]:alternatives,ranked,allRuleMatches,speechConfound,blink:(aus[45]||0)>.6,eyeClosed:(aus[43]||0)>=thresholdFor(threshold,43)};
}
export class Session{
 constructor(){this.reset()}
 reset(){this.rows=[];this.events=[];this.counts={};this.matchCounts={};this.allRuleCounts={};this.confoundedRuleCounts={};this.auCounts={};this.total=0;this.faces=0;this.skipped=0;this.duplicates=0;this.last=null;this.active=new Map();this.segment=0;this.truncated=0;this.truncatedEvents=0;this.minTime=Infinity;this.maxTime=-Infinity;this.sourceFrames=0;this.maxGap=0}
 discontinuity(){this.active.clear();this.last=null;this.segment++}
 observe({time,aus,classification,face,threshold,presentedFrames,frameDelta=.033,faceScore,facesDetected,facesAnalyzed,engine,sourceFrame,hysteresis=0}){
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
   this.rows.push({time,segment:this.segment,label,threshold,engine,faceScore,facesDetected,facesAnalyzed,sourceFrame,match:face?classification.match:'No face',ruleMatches,aus:face?{...aus}:{},blink:classification?.blink||false,eyeClosed:classification?.eyeClosed||false,speechConfound:classification?.speechConfound||false});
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
 report(){return {version:'0.3.1',method:'Local facial movement estimates and heuristic expression-pattern rules; unvalidated for emotional state or microexpression detection.',totalFrames:this.total,faceFrames:this.faces,estimatedSkipped:this.skipped,coverage:coverageStats(this.total,this.skipped,this.maxGap),duplicates:this.duplicates,observedRange:this.total?[this.minTime,this.maxTime]:null,counts:{...this.counts},matchCounts:{...this.matchCounts},allRuleCounts:{...this.allRuleCounts},confoundedRuleCounts:{...this.confoundedRuleCounts},auCounts:{...this.auCounts},truncatedRows:this.truncated,truncatedEvents:this.truncatedEvents,events:this.events.slice(),frames:this.rows.slice()}}
}
export const fmt=t=>{if(!Number.isFinite(t))return '—';const ms=Math.round(t*1000),s=Math.floor(ms/1000),m=Math.floor(s/60);return `${String(m).padStart(2,'0')}:${String(s%60).padStart(2,'0')}.${String(ms%1000).padStart(3,'0')}`};
