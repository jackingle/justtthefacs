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
 {name:'Fear',patterns:[[1,2,4],[5,20],[1,2,4,5],[1,2,5,20],[1,2,4,5,20]],support:[[1,2,7],[1,2,5,7],[1,2,4,5,7,20]]},
 {name:'Anger',patterns:[[4,5],[4,7],[17,24],[4,5,7,23],[4,5,7,24]],support:[[23,24],[4,23],[4,24]]},
 {name:'Sadness',patterns:[[1,4],[1,4,15],[6,15],[15,17]]},
 {name:'Happiness',patterns:[[6,12],[12]]},
 {name:'Disgust',patterns:[[9],[9,17],[10,17]]},
 {name:'Contempt',patterns:[[14],[12,14]],unilateral:true}
];
const weights={Anger:{4:1.4,5:.65,7:1,17:.85,23:1.7,24:1.7},Surprise:{1:1,2:1,5:1.5,26:.55},Fear:{1:.8,2:.8,4:1.3,5:1,7:1.7,20:1.8},Sadness:{1:1,4:1.1,6:.65,15:1.4,17:.85},Happiness:{6:1,12:1.5},Disgust:{9:1.5,10:1.3,17:.8},Contempt:{12:.6,14:1.5}};
// Heuristic competing evidence, not universal exclusions or calibrated probabilities.
// Count related mouth cues as a group so correlated proxies do not double-penalize a fit.
function contradictionEvidence(name,active,scaled,value){
 const has=id=>active.includes(id), all=ids=>ids.every(has), result=[];
 const group=(ids,weight)=>{
  const hits=ids.filter(has);
  if(hits.length)result.push({aus:hits,penalty:weight*Math.max(...hits.map(scaled))});
 };
 if(name==='Surprise'){
  group([4],.34);group([7],.40);group([20],.40);group([23,24],.13);
 }
 if(name==='Fear'){
  if(all([6,12])||has(12)&&value(12)>=.65)group([12],.16);
  group([23,24],.15);
 }
 if(name==='Anger'){
  if(all([6,12])||has(12)&&value(12)>=.65)group([12],.25);
  if(all([1,2,5,26])&&!has(4)&&!has(7))group([1,2,5,26],.12);
 }
 return {contradictions:[...new Set(result.flatMap(x=>x.aus))],penalty:Math.min(.65,result.reduce((s,x)=>s+x.penalty,0))};
}
export const auList=ids=>(ids||[]).map(id=>'AU'+id).join('+');
export function describeFit(f){return f.name+' ('+auList(f.hits)+(f.contradictions?.length?'; conflicting '+auList(f.contradictions)+'; penalty '+f.penalty.toFixed(2):'')+(f.suppressed?'; suppressed':'')+')'}
export function describeRule(m){return m.name+' ('+auList(m.pattern)+(m.suppressed?'; suppressed':m.contradictions?.length&&m.confounded?'; contradicted':'')+(m.contradictions?.length?' by '+auList(m.contradictions):'')+(m.jawConfounded||m.confounded&&!m.contradictions?.length?'; jaw-confounded':'')+')'}
export function explainContradictions(c){
 if(!c)return '';
 const down=c.contradictedFits||c.ranked?.filter(f=>f.contradictions?.length)||[];
 return [...(c.suppressedFits||[]).map(f=>f.name+' excluded by '+auList(f.contradictions)),...down.map(f=>f.name+' penalized by '+auList(f.contradictions)),c.ignoredAUs?.length?'Eye cues ignored during blink / closure: '+auList(c.ignoredAUs):''].filter(Boolean).join(' · ');
}
export function classify(aus,asymmetry={},threshold=.25){
 const ranked=[],allRuleMatches=[];
 const active=Object.keys(aus).map(Number).filter(id=>Number.isFinite(aus[id])&&aus[id]>0&&aus[id]>=thresholdFor(threshold,id));
 const value=id=>Math.max(0,Math.min(1,Number(aus[id])||0));
 // Do not treat a blink/closed eyelid as evidence of fear-like lid tightening or eye widening.
 const eyeConfounded=value(45)>.6||active.includes(43);
 const ignoredAUs=eyeConfounded?active.filter(id=>id===5||id===7):[];
 const eligible=active.filter(id=>!ignoredAUs.includes(id));
 const has=id=>eligible.includes(id);
 const scoredValue=id=>eyeConfounded&&(id===5||id===7)?0:value(id);
 const scaled=id=>Math.min(1,scoredValue(id)/(2*Math.max(.05,thresholdFor(threshold,id))));
 const asymKnown=Number.isFinite(asymmetry[14]);
 for(const rule of RULES){
   let best=null;
   const {contradictions,penalty}=contradictionEvidence(rule.name,eligible,scaled,value);
   // A complete raised-brow/wide-eye configuration with clear tension cannot win
   // as Surprise. Keep the contradicted hypothesis in diagnostics instead.
   const tension=rule.name==='Surprise'&&[4,7,20].some(has);
   const suppressed=tension&&[1,2,5].every(has);
   for(const pattern of [...rule.patterns,...(rule.support||[])]){
     const hits=pattern.filter(has);
     if(!hits.some(id=>id!==26))continue;
     if(rule.name==='Surprise'&&pattern.includes(26)&&!hits.includes(26))continue;
     const supporting=rule.support?.includes(pattern)||false;
     // Lid tension alone is nonspecific. The added Fear cue requires raised brows.
     if(rule.name==='Fear'&&supporting&&(![1,2,7].every(has)))continue;
     const coverage=hits.length/pattern.length;
     const weakSingle=pattern.length===1&&((rule.name==='Happiness'&&value(6)<thresholdFor(threshold,6))||(rule.name==='Disgust'&&value(9)<Math.max(.65,thresholdFor(threshold,9))));
     const asymUnverified=rule.unilateral&&(!asymKnown||asymmetry[14]<.5||value(14)<.65);
     const exact=coverage===1&&!supporting&&!weakSingle&&!asymUnverified;
     const jawConfounded=rule.name==='Surprise'&&pattern.includes(26)&&!has(5);
     const conflicting=tension||penalty>=.13;
     const confounded=jawConfounded||conflicting;
     const weight=id=>weights[rule.name]?.[id]??1;
     const support=pattern.reduce((sum,id)=>sum+weight(id)*scaled(id),0)/pattern.reduce((sum,id)=>sum+weight(id),0);
     const baseRank=.58*support+.19*coverage+.18*Math.max(...hits.map(scaled))+(exact&&!jawConfounded?.05:0)-(jawConfounded?.12:0)-(asymUnverified?.12:0)-(weakSingle?.08:0);
     const rank=baseRank-penalty;
     const quality=suppressed?'Suppressed by tension':conflicting?'Contradicted fit':jawConfounded?'Jaw-confounded fit':asymUnverified?(asymKnown?'Asymmetry not supported':'Asymmetry unverified'):exact?'Rule match':hits.length>=2?'Partial match':'Single-AU fit';
     const cand={name:rule.name,pattern,hits,coverage,exact,rank,baseRank,penalty,contradictions,suppressed,quality,confounded,jawConfounded,asymUnverified};
     if(exact)allRuleMatches.push({name:rule.name,pattern,confounded,jawConfounded,contradictions,suppressed});
     if(!best||cand.rank>best.rank+1e-9||Math.abs(cand.rank-best.rank)<=1e-9&&cand.hits.length>best.hits.length)best=cand;
   }
   if(best)ranked.push(best);
 }
 ranked.sort((a,b)=>Number(a.suppressed)-Number(b.suppressed)||b.rank-a.rank);
 const suppressedFits=ranked.filter(c=>c.suppressed);
 const fits=ranked.filter(c=>!c.suppressed);
 const best=fits[0]||null;
 const alternatives=fits.slice(1,3);
 const label=best?.name||(active.length?'Movement only':'No active AUs');
 const match=best?.quality||(active.length?'Nonspecific AU activity':'Below activation threshold');
 return {name:label,match,best,alternatives,ranked:fits,suppressedFits,allRuleMatches,activeAUs:active,ignoredAUs,closeFit:!!(best&&alternatives[0]&&best.rank-alternatives[0].rank<.07),speechConfound:value(26)>.34,blink:value(45)>.6,eyeClosed:active.includes(43)};
}
const recordFit=({name,pattern,hits,quality,rank,baseRank,penalty,contradictions,suppressed})=>({name,pattern,hits,quality,score:rank,baseScore:baseRank,penalty,contradictions,suppressed});
// Aggregate one winning label per frame, not overlapping rules or AU events.
// Use lifetime session counters, which remain complete even when frame rows are capped.
const EXPRESSION_NAMES=['Anger','Fear','Surprise','Sadness','Happiness','Disgust','Contempt'];
export const formatExpressionPercent=p=>p>0&&p<.05?'<0.1%':Number(p.toFixed(1))+'%';
export function summarizeExpressions(counts={},totalFrames=0,faceFrames=0,multipleFaceFrames=0){
 const classifiedFrames=EXPRESSION_NAMES.reduce((n,name)=>n+(counts[name]||0),0);
 const patterns=EXPRESSION_NAMES.filter(name=>counts[name]>0).map(name=>({
  name,count:counts[name],percent:100*counts[name]/classifiedFrames
 })).sort((a,b)=>b.count-a.count);
 const otherFaceFrames=Math.max(0,faceFrames-classifiedFrames),noFaceFrames=Math.max(0,totalFrames-faceFrames);
 const statement=patterns.length?'The subject’s facial expressions matched the following emotion-associated patterns: '+patterns.map(p=>p.name+' ('+formatExpressionPercent(p.percent)+')').join(', ')+'.':totalFrames?'No emotion-associated facial expression patterns were classified in the analyzed frames.':'Analyze a video to build an expression summary.';
 const basis=totalFrames?classifiedFrames.toLocaleString()+' of '+totalFrames.toLocaleString()+' analyzed frames received an expression label ('+formatExpressionPercent(100*classifiedFrames/totalFrames)+'). '+otherFaceFrames.toLocaleString()+' had a face but no emotion-associated label; '+noFaceFrames.toLocaleString()+' had no usable face. Percentages are based only on classified frames (including weak and partial fits), not video duration. Rounding and repeated review may affect the distribution.'+(multipleFaceFrames?' Multiple faces were detected in '+multipleFaceFrames.toLocaleString()+' frames; analyzed faces may not be the same subject throughout.':''):'';
 return {classifiedFrames,otherFaceFrames,noFaceFrames,totalFrames,faceFrames,multipleFaceFrames,denominator:'classified_frames',patterns,statement,basis,disclaimer:'This analysis is limited to visible facial-expression patterns. It does not establish what the subject actually felt, or imply intent, motive, or truthfulness.'};
}
export function expressionDistributionHtml(s){
 return s.patterns.map(p=>`<div class="expression-share"><span>${p.name}</span><div class="bar"><span style="width:${p.percent}%;background:${COLORS[p.name]}"></span></div><strong>${formatExpressionPercent(p.percent).replace('<','&lt;')}</strong></div>`).join('');
}
export function expressionSummaryText(s){return [s.statement,s.basis,s.disclaimer].filter(Boolean).join(' ')}
export class Session{
 constructor(){this.reset()}
 reset(){this.rows=[];this.events=[];this.counts={};this.matchCounts={};this.allRuleCounts={};this.confoundedRuleCounts={};this.suppressedCounts={};this.auCounts={};this.total=0;this.faces=0;this.multipleFaceFrames=0;this.skipped=0;this.duplicates=0;this.last=null;this.active=new Map();this.segment=0;this.truncated=0;this.truncatedEvents=0;this.minTime=Infinity;this.maxTime=-Infinity;this.sourceFrames=0;this.maxGap=0}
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
   this.counts[label]=(this.counts[label]||0)+1;const quality=face?classification.match:'No face';const mk=label+' | '+quality;this.matchCounts[mk]=(this.matchCounts[mk]||0)+1;if(face)this.faces++;if(facesDetected>1)this.multipleFaceFrames++;
   const ruleMatches=face?(classification.allRuleMatches||[]):[];
   for(const name of new Set(ruleMatches.filter(m=>!m.confounded).map(m=>m.name)))this.allRuleCounts[name]=(this.allRuleCounts[name]||0)+1;
   for(const name of new Set(ruleMatches.filter(m=>m.confounded).map(m=>m.name)))this.confoundedRuleCounts[name]=(this.confoundedRuleCounts[name]||0)+1;
   for(const c of face?(classification.suppressedFits||[]):[])this.suppressedCounts[c.name]=(this.suppressedCounts[c.name]||0)+1;
   if(this.rows.length>=24000){this.rows.shift();this.truncated++}
   this.rows.push({time,segment:this.segment,label,threshold,engine,faceScore,facesDetected,facesAnalyzed,sourceFrame,match:face?classification.match:'No face',ruleMatches,candidateFits:face?(classification.ranked||[]).slice(0,3).map(recordFit):[],suppressedFits:face?(classification.suppressedFits||[]).map(recordFit):[],contradictedFits:face?(classification.ranked||[]).filter(f=>f.contradictions?.length).map(recordFit):[],ignoredAUs:face?(classification.ignoredAUs||[]):[],closeFit:!!classification?.closeFit,asymmetry:face?asymmetry:{},rawAUs:face?rawAUs:undefined,evidence:face?evidence:undefined,delegate,autoCrop,autoRegion,referenceState,aus:face?{...aus}:{},blink:classification?.blink||false,eyeClosed:classification?.eyeClosed||false,speechConfound:classification?.speechConfound||false});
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
 report(){return {version:'0.3.5',method:'Local facial movement estimates and heuristic expression-pattern rules; unvalidated for emotional state or microexpression detection.',totalFrames:this.total,faceFrames:this.faces,estimatedSkipped:this.skipped,coverage:coverageStats(this.total,this.skipped,this.maxGap),duplicates:this.duplicates,observedRange:this.total?[this.minTime,this.maxTime]:null,counts:{...this.counts},expressionSummary:summarizeExpressions(this.counts,this.total,this.faces,this.multipleFaceFrames),matchCounts:{...this.matchCounts},allRuleCounts:{...this.allRuleCounts},confoundedRuleCounts:{...this.confoundedRuleCounts},suppressedCounts:{...this.suppressedCounts},auCounts:{...this.auCounts},truncatedRows:this.truncated,truncatedEvents:this.truncatedEvents,events:this.events.slice(),frames:this.rows.slice()}}
}
export const fmt=t=>{if(!Number.isFinite(t))return '—';const ms=Math.round(t*1000),s=Math.floor(ms/1000),m=Math.floor(s/60);return `${String(m).padStart(2,'0')}:${String(s%60).padStart(2,'0')}.${String(ms%1000).padStart(3,'0')}`};
