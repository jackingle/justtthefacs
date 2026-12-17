import assert from 'node:assert/strict';
import {deriveAUs,classify,Session} from '../analysis.mjs';
import {mouthGeometry,MouthReference,enhancedAUs,nextFaceCrop} from '../mediapipe-features.mjs';
// Synthetic normalized geometry: identical closed-mouth appearance, then independent
// vertical and horizontal compression. No footage or subject-specific data is embedded.
function face({lip=.024,gap=.003,width=.24,yaw=0}={}){
 const p=Array.from({length:478},()=>({x:.5,y:.5}));
 const put=(i,x,y)=>p[i]={x,y};
 put(33,.3,.36);put(263,.7,.36);put(1,.5+yaw,.50);put(152,.5,.8);
 put(61,.5-width/2,.615);put(291,.5+width/2,.615);
 for(const [outer,inner,x] of [[0,13,.5],[37,82,.46],[267,312,.54]]){
  put(inner,x,.615);put(outer,x,.615-lip);
 }
 for(const [outer,inner,x] of [[17,14,.5],[84,87,.46],[314,317,.54]]){
  put(inner,x,.615+gap);put(outer,x,.615+gap+lip);
 }
 return p;
}
const cats=(o={})=>Object.entries(o).map(([categoryName,score])=>({categoryName,score}));
const ref=new MouthReference();
const rest=face(),compressed=face({lip:.008,width:.188}),open=face({gap:.09,lip:.008,width:.24});
const restGeo=mouthGeometry(rest,600,600);assert.ok(restGeo);
assert.ok(restGeo.gap<.075);assert.equal(ref.reference(restGeo),null);
for(let i=0;i<12;i++)ref.observe(restGeo,{});
assert.equal(ref.reference(restGeo).kind,'adaptive');
let r=enhancedAUs(cats(),rest,600,600,ref);assert.equal(r.aus[24],0);assert.equal(r.aus[23],0);
r=enhancedAUs(cats(),compressed,600,600,ref);assert.ok(r.aus[24]>.5);assert.ok(r.aus[23]>.5);assert.equal(classify(r.aus,r.asymmetry,.25).name,'Anger');
assert.equal(r.rawAUs[24],0);assert.equal(r.evidence.contributions[24].blendshape,0);
r=enhancedAUs(cats(),open,600,600,ref);assert.equal(r.aus[24],0);assert.ok(r.aus[25]>.9);
r=enhancedAUs(cats({mouthPucker:.9}),compressed,600,600,ref);assert.equal(r.aus[24],0);assert.equal(r.aus[23],0);
r=enhancedAUs(cats({mouthPressLeft:.7,mouthPressRight:.7}),null,600,600,ref);assert.deepEqual(r.aus,deriveAUs(cats({mouthPressLeft:.7,mouthPressRight:.7})).aus);
assert.throws(()=>ref.lock(mouthGeometry(open,600,600)));ref.lock(restGeo);assert.equal(ref.reference(restGeo).kind,'manual');
assert.equal(ref.reference({...restGeo,yaw:.21}),null);ref.clear();assert.equal(ref.reference(restGeo),null);
const landmarks=Array.from({length:478},(_,i)=>({x:.4+(i%2)*.2,y:.25+(i%3)*.15}));
const c=nextFaceCrop(landmarks,[0,0,1,1]);assert.ok(c);
assert.ok(c[0]>=0&&c[1]>=0&&c[0]+c[2]<=1.00001&&c[1]+c[3]<=1.00001);
const projected=landmarks.map(p=>({x:(p.x-c[0])/c[2],y:(p.y-c[1])/c[3]}));
assert.deepEqual(nextFaceCrop(projected,c,c),c);
assert.equal(nextFaceCrop([],c),null);
const session=new Session();
r=enhancedAUs(cats(),compressed,600,600,{reference:()=>({...restGeo,kind:'manual',samples:1}),observe:()=>{}});
session.observe({time:1,face:true,aus:r.aus,rawAUs:r.rawAUs,evidence:r.evidence,classification:classify(r.aus),threshold:{23:.2,24:.2},delegate:'GPU',autoCrop:true});
assert.equal(session.report().frames[0].rawAUs[24],0);assert.equal(session.report().frames[0].delegate,'GPU');
console.log('PASS: synthetic lip geometry, reference readiness, closure vs compression, speech/pucker safeguards, crop projection, raw/enhanced exports.');
