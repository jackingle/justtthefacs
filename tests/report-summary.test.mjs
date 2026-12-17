import assert from 'node:assert/strict';
import {Session,summarizeExpressions,expressionSummaryText,expressionDistributionHtml,classify} from '../analysis.mjs';

const summary=summarizeExpressions({Fear:2,Anger:6,Surprise:2,'Movement only':3,'No active AUs':2,'No face':5},20,15);
assert.deepEqual(summary.patterns,[{name:'Anger',count:6,percent:60},{name:'Fear',count:2,percent:20},{name:'Surprise',count:2,percent:20}]);
assert.equal(summary.classifiedFrames,10);
assert.equal(summary.otherFaceFrames,5);
assert.equal(summary.noFaceFrames,5);
assert.match(summary.statement,/Anger \(60%\), Fear \(20%\), Surprise \(20%\)/);
assert.match(summary.basis,/10 of 20 analyzed frames.*50%/);
assert.match(expressionSummaryText(summary),/not video duration.*does not establish what the subject actually felt/);
assert.match(expressionDistributionHtml(summary),/width:60%.*60%/);
assert.equal(summarizeExpressions({},0,0).patterns.length,0);
assert.match(summarizeExpressions({'No active AUs':10},10,10).statement,/No emotion-associated/);
assert.match(summarizeExpressions({'No face':10},10,0).basis,/10 had no usable face/);
assert.equal(summarizeExpressions({Anger:20000,Fear:1},20001,20001).patterns.length,2);
assert.match(expressionDistributionHtml(summarizeExpressions({Anger:20000,Fear:1},20001,20001)),/&lt;0.1%/);
assert.match(summarizeExpressions({Anger:1},1,1,1).basis,/Multiple faces/);

const session=new Session();
const rows=[{24:.8},{24:.8},{1:.8,2:.8,5:.8},{1:.8,2:.8,5:.8,7:.8},{45:.9},{}];
for(const [i,aus] of rows.entries())session.observe({time:i*.04,face:i!==5,aus,classification:classify(aus),threshold:.25,presentedFrames:i+1,facesDetected:i===0?2:1});
session.observe({time:.2,face:false,aus:{},classification:classify({}),threshold:.25});
const r=session.report();
assert.equal(r.version,'0.3.5');
assert.equal(r.totalFrames,6);
assert.equal(r.expressionSummary.classifiedFrames,4);
assert.equal(r.expressionSummary.otherFaceFrames,1);
assert.equal(r.expressionSummary.noFaceFrames,1);
assert.equal(r.expressionSummary.multipleFaceFrames,1);
assert.deepEqual(r.expressionSummary.patterns.map(p=>[p.name,p.percent]),[['Anger',50],['Fear',25],['Surprise',25]]);
assert.equal(r.duplicates,1);
session.rows=[]; // aggregate stats must not depend on truncated frame history
assert.equal(session.report().expressionSummary.classifiedFrames,4);
session.reset();
assert.equal(session.report().expressionSummary.classifiedFrames,0);
console.log('PASS: expression report percentages, exclusions, empty sessions, duplicate and capped-history handling.');
