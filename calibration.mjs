// Experimental, user-selected baseline and per-AU thresholds. No inferred internal emotion.
export const DEEP_AUS=[1,2,4,5,6,7,9,10,11,12,14,15,17,20,23,24,25,26,28,43];
export const defaultProfile=(value=.25)=>Object.fromEntries(DEEP_AUS.map(id=>[id,value]));
export function thresholdFor(profile,id){
 const t=typeof profile==='number'?profile:Number(profile?.[id]??.42);
 return Number.isFinite(t)?Math.max(0,Math.min(1.1,t)):.42;
}
function median(a){const v=[...a].sort((x,y)=>x-y),i=Math.floor(v.length/2);return v.length%2?v[i]:(v[i-1]+v[i])/2}
export function baselineProfile(rows,start,end,floor,margin=.10){
 if(!Number.isFinite(start)||!Number.isFinite(end)||end<=start||!Number.isFinite(margin)||margin<.02||margin>.5)throw Error('Choose a valid baseline interval and margin.');
 const selected=rows.filter(r=>r.face&&r.time>=start&&r.time<=end);
 if(selected.length<10)throw Error('The baseline requires at least 10 detected source frames.');
 const stats={},profile={};
 for(const id of DEEP_AUS){
   const a=selected.map(r=>r.aus?.[id]).filter(Number.isFinite);
   if(a.length<10)throw Error('Baseline is missing AU'+id+' data.');
   const center=median(a),mad=median(a.map(v=>Math.abs(v-center)));
   const t=Math.max(thresholdFor(floor,id),center+Math.max(margin,3*mad));
   profile[id]=Math.min(1.1,Math.ceil(t*1000)/1000);
   stats[id]={median:center,mad,threshold:profile[id],samples:a.length};
 }
 return {profile,stats,start,end,margin,faceFrames:selected.length,multipleFaces:selected.filter(x=>x.facesDetected>1).length};
}
export function coverageStats(total,skipped,largestGap,sourceTotal=null){
 const expected=sourceTotal??(total+skipped),coverage=expected>0?Math.min(1,total/expected):null;
 return {expected,coverage,largestGap,adequateTemporalCoverage:total>=3&&coverage>=.95&&largestGap<=.10,
  warning:total<3?'Not enough samples for temporal analysis.':coverage<.95?'Insufficient frame coverage; brief movement counts are unreliable.':largestGap>.10?'Sample gaps too wide for reliable brief movement timing.':null};
}
