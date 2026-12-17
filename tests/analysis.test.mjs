import assert from 'node:assert/strict';
import {deriveAUs,classify,Session,fmt} from '../analysis.mjs';
const cat=(categoryName,score)=>({categoryName,score});
assert.equal(deriveAUs([cat('browOuterUpLeft',.8),cat('browOuterUpRight',.6)]).aus[2],.7);
const b=deriveAUs([cat('eyeBlinkLeft',.9),cat('eyeSquintLeft',.9),cat('eyeSquintRight',.9)]);
assert.ok(b.aus[7]<.3);assert.equal(b.aus[45],.9);
assert.equal(classify({1:.8,2:.8,5:.8}).name,'Surprise');
assert.equal(classify({1:.8,2:.8,5:.8}).match,'Rule match');
assert.equal(classify({4:.9,7:.9}).name,'Anger');
assert.equal(classify({1:.8,2:.8,4:.8}).name,'Fear');
assert.equal(classify({24:.9}).name,'Anger');
assert.equal(classify({24:.9}).match,'Single-AU fit');
assert.equal(classify({23:.8,24:.8}).name,'Anger');
assert.equal(classify({23:.8,24:.8}).match,'Partial match');
assert.equal(classify({1:.8,2:.8}).name,'Surprise');
assert.ok(classify({1:.8,2:.8}).alternatives.length);
assert.equal(classify({1:.8,2:.8,26:.8}).match,'Jaw-confounded fit');
assert.equal(classify({4:.8,5:.8,7:.8,23:.8}).best.pattern.includes(23),true);
assert.equal(classify({43:.9}).eyeClosed,true);
assert.equal(classify({43:.9}).blink,false);
assert.equal(classify({14:.8},{14:.05}).name,'Contempt');
assert.equal(classify({14:.8},{14:.05}).match,'Asymmetry not supported');
assert.equal(classify({14:.8},{}).match,'Asymmetry unverified');
assert.ok(!classify({14:.8},{}).allRuleMatches.length);
assert.equal(classify({45:.9}).name,'Movement only');
assert.equal(classify({26:.9}).name,'Movement only');
assert.equal(classify({1:.01}).name,'No active AUs');
const s=new Session();
const sample=(time,value,presentedFrames)=>{const aus={4:value};s.observe({time,aus,classification:classify(aus),face:true,threshold:.42,presentedFrames,frameDelta:.04})};
sample(0,0,1);sample(.04,.7,2);sample(.08,.9,3);sample(.12,0,4);
assert.equal(s.events.length,1);
assert.equal(s.events[0].rapid,true);
assert.equal(s.events[0].apex,.08);
assert.ok(Math.abs(s.events[0].durationUpper-.12)<.001);
sample(.12,0,4);assert.equal(s.report().totalFrames,4);assert.equal(s.report().matchCounts['Anger | Single-AU fit'],2);
assert.equal(s.report().matchCounts['No active AUs | Below activation threshold'],2);assert.equal(s.duplicates,1);
sample(.16,.8,5);sample(.4,.8,9);sample(.44,0,10);assert.equal(s.events.length,1);assert.ok(s.skipped>=3);
s.discontinuity();sample(2,.9,1);sample(2.04,0,2);assert.equal(s.events.length,1);
// Synthetic lip-press/chin-raise regression, with competing lower-face activity.
assert.equal(classify({24:.85,23:.24,17:.26,15:.68,10:.30},{},.25).name,'Anger');
assert.equal(classify({24:.8,23:.56,14:.3,4:.16},{},.25).name,'Anger');
const multi=classify({1:.95,2:.95,4:.6,5:.95,7:.6});
assert.ok(multi.allRuleMatches.some(m=>m.name==='Anger'));
assert.ok(multi.allRuleMatches.some(m=>m.name==='Surprise'));
const single=new Session();
for(const [i,v] of [0,.8,0].entries()){const aus={24:v};single.observe({time:i*.04,face:true,aus,classification:classify(aus),threshold:.42,presentedFrames:i+1})}
assert.equal(single.events[0].singleFrame,true);assert.equal(single.events[0].rapid,false);
assert.equal(fmt(71.071),'01:11.071');
console.log('PASS: regression checks — blendshape mapping, blink masking, expression rules, partial matches, candidate bounds, duplicate handling, discontinuities and time formatting.');

// Contradiction-aware scoring and reporting (v0.3.4).
for(const mouth of [{},{25:.85},{26:.85}]){
 const c=classify({1:.85,2:.85,5:.85,...mouth});
 assert.equal(c.name,'Surprise');assert.equal(c.suppressedFits.length,0);
}
for(const tension of [4,7,20]){
 const c=classify({1:.85,2:.85,5:.85,[tension]:.85});
 assert.equal(c.name,'Fear');
 assert.ok(!c.ranked.some(f=>f.name==='Surprise'));
 const excluded=c.suppressedFits.find(f=>f.name==='Surprise');
 assert.ok(excluded.suppressed&&excluded.contradictions.includes(tension)&&excluded.penalty>0);
 assert.ok(c.allRuleMatches.some(m=>m.name==='Surprise'&&m.confounded&&m.suppressed));
}
const tense=classify({1:.85,2:.85,5:.85,7:.85});
assert.equal(tense.match,'Partial match');
assert.ok(!tense.allRuleMatches.some(m=>m.name==='Fear'));
const partial=classify({1:.8,2:.8,7:.8});
assert.equal(partial.name,'Fear');
assert.equal(partial.suppressedFits.length,0);
assert.ok(partial.ranked.find(f=>f.name==='Surprise').contradictions.includes(7));
assert.notEqual(classify({7:.85}).name,'Fear');
assert.equal(classify({1:.85,2:.85,5:.85,7:.24}).name,'Surprise');
for(const eye of [{45:.9},{43:.9}]){
 const blink=classify({1:.85,2:.85,5:.85,7:.85,...eye});
 assert.deepEqual(blink.ignoredAUs,[5,7]);
 assert.ok(!blink.suppressedFits.length);
 assert.notEqual(blink.name,'Fear');
}
const contested=new Session();
const samples=[{1:.85,2:.85,5:.85,7:.85},{1:.85,2:.85,7:.85},{1:.85,2:.85,5:.85,7:.85,45:.9}];
for(const [i,aus] of samples.entries())contested.observe({time:i*.04,aus,face:true,classification:classify(aus),threshold:.25,presentedFrames:i+1});
const report=contested.report();
assert.equal(report.suppressedCounts.Surprise,1);
assert.equal(report.allRuleCounts.Surprise,undefined);
assert.ok(report.frames[0].suppressedFits.some(f=>f.name==='Surprise'&&f.contradictions.includes(7)));
assert.ok(report.frames[1].contradictedFits.some(f=>f.name==='Surprise'&&f.penalty>0));
assert.deepEqual(report.frames[2].ignoredAUs,[5,7]);
assert.equal(report.frames[2].aus[7],.85);
console.log('PASS: Surprise/Fear discrimination, blink exclusions and diagnostic reporting.');
