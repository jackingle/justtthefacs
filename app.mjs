import {Engine} from './engine.mjs';
import {Session,AU_NAMES,COLORS,fmt,classify,describeFit,explainContradictions,auList,expressionDistributionHtml,expressionSummaryText} from './analysis.mjs';
import {coverageStats,thresholdFor} from './calibration.mjs';
import {FULL_REGION,roiPixels,readRoi,drawRegion,attachRegionDrag,validRegion} from './region.mjs';
const overlay=document.body.dataset.mode==='overlay',panel=document.getElementById('panel');
const $=id=>document.getElementById(id),esc=s=>String(s??'').replace(/[&<>"']/g,x=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[x]));
const session=new Session();let engine=new Engine(),connectionVersion=0,overlayBusy=false;
let threshold=.25,mouthThreshold=.20,settingsRevision=0,mode='live',settings=false,modelReady=false,modelError=false,busy=false,epoch=0,lastResult=null,lastInfo={time:0,duration:null,paused:true,rate:1,frameDelta:1/30},lastDisplayed=null,stable=false,displayCandidate=null,candidateCount=0,smoothName=null,frameToken=0,localCallback=null,lastMeta=null,videoURL=null;
let region=[...FULL_REGION],draftRegion=[...FULL_REGION],previewSource=null;
let readTimes=[];
let videoEnded=false;
let title='Video',parentOrigin=null,lastRenderedReport=0,sessionStarted=Date.now(),lastLiveTime=0,lastRapid=null,pausedByUser=false;
panel.innerHTML=`<div class="panel-head"><img src="icons/32.png" alt=""><strong class="grip" id="grip">Just the FACS</strong><div class="head-actions"><button id="settingsBtn" title="Settings" aria-label="Settings">⚙</button>${overlay?'<button id="placeBtn" title="Switch overlay corner" aria-label="Switch overlay corner">↔</button><button id="closeBtn" title="Close overlay" aria-label="Close overlay">×</button>':''}</div></div>
<div class="statusline"><span><i class="statusdot wait" id="statusDot"></i><span id="status">Loading live engine…</span></span><span id="perf">—</span></div>
<div id="settingsBox" class="settings" hidden><label class="settingrow"><span>Analysis engine</span><select id="engineSelect"><option value="mediapipe" selected>MediaPipe Enhanced · Live</option><option value="mediapipe-legacy">MediaPipe Original · comparison</option><option value="pyfeat">Py-Feat v2 · direct AU estimates</option></select></label><label id="tokenRow" class="settingrow" hidden><span>Session token</span><input id="engineToken" type="password" autocomplete="off" placeholder="From local companion"></label><div id="mpOptions"><label class="settingrow">Acceleration<select id="acceleration"><option value="auto">GPU preferred / CPU fallback</option><option value="cpu">CPU only</option></select></label><label class="settingrow" id="cropOption">Automatic face crop<input id="autoCrop" type="checkbox" checked></label></div><button id="connectEngine">Connect engine</button><div class="tiny" id="engineNote">MediaPipe runs locally; mouth and brow AU proxies can differ substantially from Py-Feat.</div><details><summary>Target face region</summary><div class="tiny">Pause and analyze a frame, then drag on the preview. Apply to start a new session.</div><canvas id="liveRoiCanvas" width="320" height="180" aria-label="Face selection preview"></canvas><div class="live-roi-fields"><label>X %<input id="liveRoiX" type="number" min="0" max="92" value="0"></label><label>Y %<input id="liveRoiY" type="number" min="0" max="92" value="0"></label><label>W %<input id="liveRoiW" type="number" min="8" max="100" value="100"></label><label>H %<input id="liveRoiH" type="number" min="8" max="100" value="100"></label></div><div class="exports"><button id="applyRoi">Apply region</button><button id="fullRoi">Full frame</button></div><div id="liveRoiNote" class="tiny"></div></details><label class="settingrow"><span>Activation threshold <b id="sensity">0.25</b></span><input id="sensitivity" type="range" min="0.15" max="0.75" step="0.01" value="0.25" aria-label="Activation threshold (lower is more sensitive)"></label><div id="enhancedOptions"><label class="settingrow"><span>Mouth activation threshold <b id="mouthValue">0.20</b></span><input id="mouthSensitivity" type="range" min=".08" max=".75" step=".01" value=".20" aria-label="Mouth activation threshold"></label><div class="tiny">Adaptive mouth-shape reference learns from closed-mouth samples; not an inferred neutral expression.</div><div class="exports"><button id="lockReference">Set resting mouth</button><button id="clearReference">Clear reference</button></div><div class="tiny" id="referenceNote" role="status"></div></div><label class="settingrow">Stabilize display (2 matching frames)<input type="checkbox" id="stableToggle"></label><label class="settingrow">Show FACS footnote<input type="checkbox" id="facsToggle" checked></label><div class="tiny">Lower threshold catches smaller movements and more false positives. Model scores are not emotion probabilities.</div></div>
<nav class="tabs" aria-label="Analysis mode"><button id="openDeep" title="Open frame-by-frame analysis of a local video">Deep ↗</button><button class="active" data-mode="live">Live</button><button data-mode="inspect">Inspect</button><button data-mode="report">Report</button></nav>
<div id="live" class="section"><div class="emotion-top"><span class="emotion-label">Best-fit expression pattern</span><span class="tag weak" id="match">Waiting</span></div><div class="emotion" id="emotion">Ready when you are</div><div id="alternatives" class="alternatives">Play a video to begin.</div><div id="frameStamp" class="tiny tabnums">Analyzed frame —</div><div id="liveCoverage" class="warning" hidden></div><div class="facnote" id="facnote"><strong id="auTitle">FACS action units</strong> <span id="fac">—</span></div><div id="rapid" class="warning" hidden></div><div id="confounds" class="notice">Visible pattern, not an internal emotion.</div></div>
<div class="section" id="inspect" hidden><h2 class="heading">Current frame <span class="muted tabnums" id="inspectTime">—</span></h2><div class="mini"><strong id="inspectLabel">Waiting</strong><span id="inspectMatch"></span></div><div class="tiny" id="geometryDetail"></div><div class="tiny" id="contradictionDetail"></div><div class="divider"></div><div class="au-grid" id="aus"><span class="tiny">No frame analyzed yet.</span></div><div class="divider"></div><h2 class="heading">Recent movement events</h2><div class="tiny">Select to seek to the peak. Brief events are candidates, not confirmed microexpressions.</div><div id="events" class="eventlist"><span class="tiny">No completed events.</span></div></div>
<div class="section" id="report" hidden><h2 class="heading" id="reportHeading">Expression summary</h2><div class="expression-overview"><div id="expressionStatement" class="expression-statement">Analyze a video to build an expression summary.</div><div id="expressionDistribution" class="expression-distribution"></div><div id="expressionBasis" class="tiny"></div><p id="expressionDisclaimer" class="notice"></p></div><div class="divider"></div><h2 class="heading">FACS evidence</h2><div class="stats"><div class="stat"><strong id="frames">0</strong><span>sampled frames</span></div><div class="stat"><strong id="faceFrames">0</strong><span>face frames</span></div><div class="stat"><strong id="rapidCount">0</strong><span>brief candidates</span></div></div><div id="reportCoverage" class="warning"></div><div id="summary" class="summary">Analyze a video to build a report.</div><div class="counts" id="counts"></div><div class="divider"></div><h2 class="heading">Review events</h2><div id="reportEvents" class="eventlist"></div><div class="exports"><button id="csvBtn">Frames CSV</button><button id="eventsBtn">Events CSV</button><button id="jsonBtn">JSON</button><button id="htmlBtn">Report HTML</button><button id="resetBtn">Clear session</button></div><p class="notice">Sampled frames only. Rule matching is experimental; it is not certified FACS, a validated emotion detector, or a truthfulness assessment.</p></div>
<div class="controls"><button id="toggle" title="Play or pause" aria-label="Play or pause">▶</button><button id="back" title="Previous approximate frame" aria-label="Previous approximate frame">‹|</button><button id="forward" title="Next approximate frame" aria-label="Next approximate frame">|›</button><button id="analyze" title="Analyze current frame" aria-label="Analyze current frame">◎</button><select id="rate" aria-label="Playback speed">${[.25,.5,.75,1,1.25,1.5,2].map(x=>`<option value="${x}" ${x===1?'selected':''}>${x}×</option>`).join('')}</select><span class="time tabnums" id="time">00:00.000</span><input id="seek" class="range" type="range" min="0" max="1" step="0.001" value="0" aria-label="Seek video" disabled></div>`;
const post=(type,data={})=>{if(overlay&&parentOrigin)parent.postMessage({jtf:1,type,...data},parentOrigin)};
function setStatus(t,kind='wait'){$('status').textContent=t;$('statusDot').className='statusdot '+kind}
function waiting(txt){setStatus(txt,'wait');$('emotion').textContent='Waiting';$('emotion').style.color=COLORS.Unclassified;$('match').textContent='No frame';$('match').className='tag weak';$('alternatives').textContent=txt;$('fac').textContent='—';$('rapid').hidden=true}
function updateInfo(info){
 lastInfo={...lastInfo,...info};if(info.title)title=info.title;
 $('toggle').textContent=lastInfo.paused?'▶':'Ⅱ';$('time').textContent=fmt(lastInfo.time);
 if([...$('rate').options].some(o=>Number(o.value)===lastInfo.rate))$('rate').value=String(lastInfo.rate);
 const seek=$('seek');seek.disabled=!Number.isFinite(lastInfo.duration)||lastInfo.duration<=0;
 if(!seek.disabled){seek.max=String(lastInfo.duration);if(document.activeElement!==seek)seek.value=String(lastInfo.time||0)}
 if(!overlay&&$('fileInfo')&&videoURL)$('fileInfo').textContent=`${title} · ${lastInfo.width||'—'} × ${lastInfo.height||'—'} · ${fmt(lastInfo.duration)}`;
}
function changeMode(m){mode=m;for(const btn of document.querySelectorAll('.tabs button[data-mode]')){btn.classList.toggle('active',btn.dataset.mode===m);btn.setAttribute('aria-selected',String(btn.dataset.mode===m))}for(const n of ['live','inspect','report'])$(n).hidden=n!==m;if(m==='report')renderReport(true);if(m==='inspect')renderInspect()}
document.querySelectorAll('.tabs button[data-mode]').forEach(b=>b.onclick=()=>changeMode(b.dataset.mode));
$('openDeep').onclick=()=>chrome.tabs.create({url:chrome.runtime.getURL('deep.html')});
$('settingsBtn').onclick=()=>{$('settingsBox').hidden=!$('settingsBox').hidden;$('settingsBtn').setAttribute('aria-expanded',String(!$('settingsBox').hidden))};
const mouthIds=[10,12,14,15,17,20,23,24,25,26,28];
function activeThreshold(){return engine.kind==='mediapipe'?Object.fromEntries(Object.keys(AU_NAMES).map(id=>[id,mouthIds.includes(Number(id))?mouthThreshold:threshold])):threshold}
function updateSensitivity(){
 settingsRevision++;session.discontinuity();displayCandidate=null;candidateCount=0;lastDisplayed=null;
 if(lastResult?.face){lastResult={...lastResult,thresholds:activeThreshold(),classification:classify(lastResult.aus,lastResult.asymmetry,activeThreshold())};renderFrame(lastResult,lastResult.time,false);if(mode==='inspect')renderInspect()}
}
$('sensitivity').oninput=e=>{threshold=Number(e.target.value);$('sensity').textContent=threshold.toFixed(2);updateSensitivity()};
$('mouthSensitivity').oninput=e=>{mouthThreshold=Number(e.target.value);$('mouthValue').textContent=mouthThreshold.toFixed(2);updateSensitivity()};
$('lockReference').onclick=()=>{try{if(!lastInfo.paused||!lastResult?.face)throw Error('Pause on a comfortably closed resting mouth and analyze that frame first.');engine.lockReference();session.discontinuity();settingsRevision++;$('referenceNote').textContent='Manual mouth-shape reference saved; play to compare.'}catch(e){$('referenceNote').textContent=e.message}};
$('clearReference').onclick=()=>{engine.clearReference();session.discontinuity();settingsRevision++;$('referenceNote').textContent='Adaptive reference reset.'};
$('stableToggle').onchange=e=>{stable=e.target.checked;lastDisplayed=null;displayCandidate=null;candidateCount=0;if(lastResult)renderFrame(lastResult,lastResult.time,false)};
$('facsToggle').onchange=e=>$('facnote').hidden=!e.target.checked;
$('toggle').onclick=()=>control('toggle');$('back').onclick=()=>control('step',-1);$('forward').onclick=()=>control('step',1);$('analyze').onclick=()=>control('analyze');$('rate').onchange=e=>control('rate',Number(e.target.value));$('seek').oninput=e=>$('time').textContent=fmt(Number(e.target.value));$('seek').onchange=e=>control('seek',Number(e.target.value));
if(overlay){$('closeBtn').onclick=()=>post('close');$('placeBtn').onclick=()=>post('position');let drag=null;$('grip').onpointerdown=e=>{drag={x:e.screenX,y:e.screenY};$('grip').setPointerCapture(e.pointerId)};$('grip').onpointermove=e=>{if(drag){post('drag',{dx:e.screenX-drag.x,dy:e.screenY-drag.y});drag={x:e.screenX,y:e.screenY}}};$('grip').onpointerup=$('grip').onpointercancel=()=>drag=null;
 let prevHeight=0;new ResizeObserver(()=>{const h=Math.min(680,Math.ceil(panel.getBoundingClientRect().height));if(h!==prevHeight){prevHeight=h;post('resize',{height:h})}}).observe(panel);
}
function reset(reason='New session'){videoEnded=false;engine.resetTracking();readTimes=[];$('referenceNote').textContent='';session.reset();sessionStarted=Date.now();lastResult=null;lastDisplayed=null;displayCandidate=null;candidateCount=0;lastRapid=null;lastLiveTime=0;$('liveCoverage').hidden=true;waiting(reason);if(modelReady)setStatus(reason,'wait');renderInspect();renderReport(true)}
function breakSequence(){engine.resetTracking();readTimes=[];$('referenceNote').textContent='Reference reset after seeking.';session.discontinuity();lastDisplayed=null;displayCandidate=null;candidateCount=0;lastRapid=null;lastLiveTime=0}
function control(action,value){
 if(overlay){post('control',{action,value});return}
 const v=$('video');if(!v.src)return;
 if(action==='toggle'){if(v.paused)v.play().catch(e=>setStatus(e.message,'error'));else v.pause()}
 else if(action==='seek'){v.currentTime=Math.max(0,Math.min(v.duration||Infinity,value))}
 else if(action==='step'){v.pause();v.currentTime=Math.max(0,Math.min(v.duration||Infinity,v.currentTime+(value<0?-1:1)*(lastInfo.frameDelta||1/30)))}
 else if(action==='rate')v.playbackRate=value;
 else if(action==='analyze')localFrame(true);
}
async function process(image,{time,info,frameDelta,presentedFrames,force,isCurrent=()=>true}){
 const generation=connectionVersion;const usedEngine=engine;const usedThreshold=activeThreshold(),revision=settingsRevision;
 if(!$('settingsBox').hidden){previewSource=new OffscreenCanvas(image.width,image.height);previewSource.getContext('2d').drawImage(image,0,0);showRoiPreview()}
 const [x,y,w,h]=roiPixels(region,image.width,image.height);let cropped=null,result;
 try{if(x||y||w!==image.width||h!==image.height)cropped=await createImageBitmap(image,x,y,w,h);result=await usedEngine.analyze(cropped||image,usedThreshold)}
 finally{cropped?.close()}
 if(generation!==connectionVersion||!isCurrent()||!modelReady||revision!==settingsRevision)return;
 result.thresholds=usedThreshold;const now=performance.now();readTimes=readTimes.filter(t=>now-t<2000);readTimes.push(now);result.liveFPS=readTimes.length>3?(readTimes.length-1)*1000/Math.max(1,now-readTimes[0]):null;lastResult={...result,time};if(info)updateInfo(info);
 session.observe({time,face:result.face,aus:result.aus,classification:result.classification,threshold:usedThreshold,presentedFrames,frameDelta:frameDelta||lastInfo.frameDelta,faceScore:result.faceScore,facesDetected:result.facesDetected,facesAnalyzed:result.facesAnalyzed,engine:result.engine,asymmetry:result.asymmetry,rawAUs:result.rawAUs,evidence:result.evidence,delegate:result.delegate,autoCrop:result.autoCrop,autoRegion:result.autoRegion,referenceState:result.referenceState});
 renderFrame(result,time,force);renderCoverage();if(mode==='inspect')renderInspect();if(mode==='report')renderReport(videoEnded);return result;
}
function renderCoverage(){
 const c=coverageStats(session.total,session.skipped,session.maxGap);const el=$('liveCoverage');el.hidden=session.total<3||!c.warning;
 el.textContent=c.warning?(c.coverage*100).toFixed(1)+'% estimated sample coverage · '+c.warning+' Use Deep Analysis.':'';
}
function renderFrame(r,t,force=false){
 $('frameStamp').textContent='Analyzed frame '+fmt(t);
 if(!r.face){$('emotion').textContent='No face';$('emotion').style.color=COLORS.Unclassified;$('match').textContent='Not detected';$('match').className='tag weak';$('alternatives').textContent='Face tracking is unavailable in this frame.';$('fac').textContent='—';$('rapid').hidden=true;lastDisplayed=null;displayCandidate=null;candidateCount=0;setStatus('Watching video','wait');return}
 setStatus((r.kind==='pyfeat'?'Py-Feat v2':r.kind==='mediapipe'?'MediaPipe Enhanced':'MediaPipe Original')+(r.delegate?' · '+r.delegate:'')+' · local analysis','');$('perf').textContent=Math.round(r.elapsed||0)+' ms'+(Number.isFinite(r.liveFPS)&&!lastInfo.paused?' · '+r.liveFPS.toFixed(1)+' fps':'');
 const c=r.classification;
 if(displayCandidate===c.name)candidateCount++;else{displayCandidate=c.name;candidateCount=1}
 if(!stable||!lastDisplayed||force||candidateCount>=2)lastDisplayed=c;
 const d=lastDisplayed;const stale=d!==c;
 $('emotion').textContent=d.name;$('emotion').style.color=COLORS[d.name]||COLORS.Unclassified;
 $('match').textContent=d.match+(stale?' · held':'');$('match').className='tag '+(d.match==='Rule match'?'':d.match==='Partial match'?'partial':'weak');
 const full=[...new Set((c.allRuleMatches||[]).filter(m=>!m.confounded).map(m=>m.name))];
 const best=c.best;
 const alternatives=c.alternatives?.map(a=>a.name+' ('+a.hits.map(id=>'AU'+id).join('+')+')')||[];
 $('alternatives').textContent=[stale?'Main display held; current: '+c.name:null,best?'Supporting: '+best.hits.map(id=>'AU'+id).join(' + '):null,alternatives.length?'Other fits: '+alternatives.join(' / ')+(c.closeFit?' · close scores':''):null,full.length?'Full rules: '+full.join(' / '):null,explainContradictions(c)].filter(Boolean).join(' · ')||'No emotion-specific AU pattern.';
 const active=Object.entries(r.aus).filter(([id,v])=>v>=thresholdFor(r.thresholds??activeThreshold(),id)).sort((a,b)=>b[1]-a[1]);$('fac').textContent=active.length?active.map(([id])=>'AU'+id+' '+AU_NAMES[id]).join(' · '):' No AUs above threshold';
 const notes=[c.blink?'Blink detected':null,c.eyeClosed?'Eyes closed (AU43)':null,r.facesDetected>1?'Multiple faces; largest selected':null,r.autoCrop?'Auto face crop':null,r.referenceState||null,c.speechConfound?'Jaw / speech movement may confound pattern':null,'Visible pattern, not an internal emotion.'].filter(Boolean);$('confounds').textContent=notes.join(' · ');
 const ev=session.events.findLast(e=>e.rapid&&Math.abs(e.offset-t)<.12);
 if(ev?.rapid&&ev!==lastRapid&&Math.abs(ev.offset-t)<.12){lastRapid=ev;lastLiveTime=performance.now()}
 $('rapid').hidden=!lastRapid||performance.now()-lastLiveTime>2500;
 if(!$('rapid').hidden)$('rapid').textContent='Brief AU'+lastRapid.id+' candidate · up to '+Math.round(lastRapid.durationUpper*1000)+' ms';
}
function renderInspect(){
 $('inspectTime').textContent=lastResult?fmt(lastResult.time):'—';$('inspectLabel').textContent=lastResult?.face?lastResult.classification.name:'No face / no frame';$('inspectMatch').textContent=lastResult?.face?lastResult.classification.match:'';
 const scores=lastResult?.face?Object.entries(lastResult.aus).sort((a,b)=>b[1]-a[1]):[];
 const ev=lastResult?.evidence,raw=lastResult?.rawAUs;
 $('contradictionDetail').textContent=lastResult?.face?explainContradictions(lastResult.classification):'';
 $('geometryDetail').textContent=ev?.geometry?('Mouth reference: '+(ev.reference?ev.reference.kind+' ('+ev.reference.samples+' samples)':'not ready')+' · AU24 raw '+(raw?.[24]??0).toFixed(2)+' / enhanced '+(lastResult.aus[24]??0).toFixed(2)+' · AU23 enhanced '+(lastResult.aus[23]??0).toFixed(2)):'';
 $('aus').innerHTML=scores.length?scores.map(([id,v])=>`<div class="au-row" title="${esc(AU_NAMES[id])} — model score"><strong>AU${id} <span class="muted">${esc(AU_NAMES[id])}</span></strong><div class="bar"><span style="width:${Math.round(v*100)}%;opacity:${v>=thresholdFor(lastResult?.thresholds??activeThreshold(),id)?1:.42}"></span></div><span class="tabnums">${v.toFixed(2)}</span></div>`).join(''):'<span class="tiny">No face data.</span>';
 eventList($('events'),session.events.slice(-24).reverse());
}
function eventList(target,events){
 target.textContent='';
 if(!events.length){target.innerHTML='<span class="tiny">No completed movement events yet.</span>';return}
 for(const ev of events){const b=document.createElement('button');b.className='event';b.innerHTML=`<span><span class="${ev.rapid?'candidate':''}">AU${ev.id} · ${esc(AU_NAMES[ev.id])}</span><small>${ev.rapid?'Brief candidate · ':''}${Math.round(ev.durationLower*1000)}–${Math.round(ev.durationUpper*1000)} ms observed bounds</small></span><span class="tabnums">${fmt(ev.apex)}</span>`;b.onclick=()=>{control('seek',ev.apex);changeMode('inspect')};target.append(b)}
}
function reportData(){return {...session.report(),mode:'live',playbackEnded:videoEnded,region:[...region],engine:engine.modelId,engineKind:engine.kind,engineVersion:engine.modelVersion,method:engine.kind==='pyfeat'?'Py-Feat v2 direct AU presence scores; heuristic expression rules, unvalidated for emotional states.':engine.kind==='mediapipe'?'MediaPipe enhanced blendshape + landmark AU proxies; experimental geometry reference; not validated for emotional states.':'MediaPipe blendshape AU proxies; heuristic expression rules, unvalidated for emotional states.',title,threshold:activeThreshold(),videoInfo:{...lastInfo},generatedAt:new Date().toISOString()}}
function finishPlayback(){videoEnded=true;changeMode('report')}
function narrative(r){
 if(!r.totalFrames)return 'Analyze a video to build a report.';
 const sorted=Object.entries(r.matchCounts).filter(([name])=>!name.startsWith('No face')&&!name.startsWith('Unclassified')&&!name.startsWith('Ambiguous')&&!name.startsWith('No active AUs')&&!name.startsWith('Movement only')).sort((a,b)=>b[1]-a[1]);
 const topAU=Object.entries(r.auCounts).filter(([id])=>id!=='45').sort((a,b)=>b[1]-a[1]).slice(0,3).map(([id,n])=>'AU'+id+' ('+AU_NAMES[id]+')');
 const brief=r.events.filter(e=>e.rapid).length;
 return `Reviewed ${r.totalFrames.toLocaleString()} sampled frames; a face was detected in ${r.faceFrames.toLocaleString()}. ${sorted.length?'Leading detailed rule-fit counts: '+sorted.slice(0,3).map(([name,n])=>name+' ('+n+' frames)').join(', ')+'.':'No reliable expression pattern predominated.'} ${topAU.length?'Most frequent action-unit scores above threshold: '+topAU.join(', ')+'.':''} ${r.suppressedCounts?.Surprise?'Surprise excluded by tension in '+r.suppressedCounts.Surprise+' frames. ':''}${brief} brief movement candidate${brief===1?'':'s'} recorded. Approximate skipped frames: ${r.estimatedSkipped.toLocaleString()}. ${r.coverage.warning||''} ${r.truncatedRows?'Only the most recent 24,000 frame rows are retained.':''}`;
}
function renderReport(force=false){
 if(!force&&performance.now()-lastRenderedReport<450)return;lastRenderedReport=performance.now();const r=reportData(),summary=r.expressionSummary;$('reportHeading').textContent=videoEnded?'End-of-video expression summary':'Expression summary';$('expressionStatement').textContent=summary.statement;$('expressionDistribution').innerHTML=expressionDistributionHtml(summary);$('expressionBasis').textContent=summary.basis;$('expressionDisclaimer').textContent=r.totalFrames?summary.disclaimer:'';$('frames').textContent=r.totalFrames.toLocaleString();$('faceFrames').textContent=r.faceFrames.toLocaleString();$('rapidCount').textContent=r.events.filter(e=>e.rapid).length.toLocaleString();$('summary').textContent=narrative(r);$('reportCoverage').textContent=r.totalFrames?'Sampled '+r.observedRange.map(fmt).join('–')+(Number.isFinite(r.videoInfo.duration)?' of '+fmt(r.videoInfo.duration):'')+' · Estimated within-session coverage '+(100*r.coverage.coverage).toFixed(1)+'% · largest within-segment gap '+Math.round(r.coverage.largestGap*1000)+' ms'+(r.coverage.warning?' · '+r.coverage.warning:''):'';
 $('counts').innerHTML=Object.entries(r.matchCounts).sort((a,b)=>b[1]-a[1]).map(([name,n])=>`<div class="count-row"><span>${esc(name)}</span><div class="bar"><span style="width:${r.totalFrames?n/r.totalFrames*100:0}%;background:${COLORS[name.split(' | ')[0]]||'#9aafa5'}"></span></div><span class="tabnums">${n}</span></div>`).join('');
 const ranked=r.events.slice().sort((a,b)=>Number(b.rapid)-Number(a.rapid)||b.peak-a.peak).slice(0,25);eventList($('reportEvents'),ranked);
}
function download(content,type,name){
 const blob=new Blob([content],{type});const url=URL.createObjectURL(blob);const a=document.createElement('a');a.href=url;a.download=name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),3000);
}
const csv=v=>'"'+String(v??'').replace(/"/g,'""')+'"';
const csvRows=rows=>rows.map(row=>row.map(csv).join(',')).join('\r\n');
$('csvBtn').onclick=()=>{const r=reportData(),ids=Object.keys(AU_NAMES);download(csvRows([['media_time_s','segment','expression_pattern','match','candidate_fits','suppressed_fits','contradicted_fits','ignored_aus','activation_threshold','engine','face_score','faces_detected','blink','eye_closed','jaw_speech_confound','delegate','auto_crop','reference_state','AU24_original','AU23_geometry','AU24_geometry',...ids.map(x=>'AU'+x+'_score')],...r.frames.map(f=>[f.time,f.segment,f.label,f.match,(f.candidateFits||[]).map(describeFit).join('; '),(f.suppressedFits||[]).map(describeFit).join('; '),(f.contradictedFits||[]).map(describeFit).join('; '),auList(f.ignoredAUs),typeof f.threshold==='object'?JSON.stringify(f.threshold):f.threshold,f.engine,f.faceScore,f.facesDetected,f.blink,f.eyeClosed,f.speechConfound,f.delegate,f.autoCrop,f.referenceState,f.rawAUs?.[24],f.evidence?.contributions?.[23]?.geometry,f.evidence?.contributions?.[24]?.geometry,...ids.map(id=>f.aus[id]??'')])]),'text/csv','just-the-facs-frames.csv')};
$('eventsBtn').onclick=()=>{const r=reportData();download(csvRows([['AU','segment','onset_s','apex_s','offset_s','duration_lower_s','duration_upper_s','peak_model_score','brief_candidate'],...r.events.map(e=>[e.id,e.segment,e.onset,e.apex,e.offset,e.durationLower,e.durationUpper,e.peak,e.rapid])]),'text/csv','just-the-facs-events.csv')};
$('jsonBtn').onclick=()=>download(JSON.stringify(reportData(),null,2),'application/json','just-the-facs-report.json');
$('htmlBtn').onclick=()=>{const r=reportData();download(`<!doctype html><html lang="en"><meta charset="utf-8"><title>Just the FACS report</title><style>body{font:15px system-ui;color:#182322;max-width:820px;margin:40px auto;padding:16px;line-height:1.55}table{border-collapse:collapse;width:100%;font-size:13px}td,th{padding:8px;border-bottom:1px solid #ccc;text-align:left}h1{border-bottom:3px solid #6e9f39}small{color:#59655b}</style><h1>Just the FACS · Video report</h1><p><strong>${esc(r.title)}</strong> · ${esc(r.generatedAt)}</p><h2>Expression summary</h2><p>${esc(expressionSummaryText(r.expressionSummary))}</p><h2>FACS evidence</h2><p>${esc(narrative(r))}</p><p>Observed media-time range: ${r.observedRange?.map(fmt).join(' to ')||'—'} · Activation threshold: ${esc(typeof r.threshold==='object'?JSON.stringify(r.threshold):r.threshold)}</p><h2>Expression pattern counts</h2><table><tr><th>Pattern</th><th>Sampled frames</th></tr>${Object.entries(r.matchCounts).map(([k,v])=>`<tr><td>${esc(k)}</td><td>${v}</td></tr>`).join('')}</table><h2>Movement events</h2><table><tr><th>AU</th><th>Onset</th><th>Peak</th><th>Offset</th><th>Brief candidate</th></tr>${r.events.map(e=>`<tr><td>AU${e.id} ${esc(AU_NAMES[e.id])}</td><td>${fmt(e.onset)}</td><td>${fmt(e.apex)}</td><td>${fmt(e.offset)}</td><td>${e.rapid?'Yes':'No'}</td></tr>`).join('')}</table><p><small>${esc(r.method)} Frame counts reflect sampled frames, not emotional duration. Repeated review can count frames more than once. Print this document as PDF using your browser.</small></p></html>`,'text/html','just-the-facs-report.html')};
$('resetBtn').onclick=()=>{if(session.total&&!confirm('Clear all analyzed frames and movement events for this session?'))return;connectionVersion++;frameToken++;reset('Session cleared');if(modelReady)control('analyze')};
if(overlay){
 // The first parent message establishes the origin; frames are never forwarded elsewhere.
 addEventListener('message',async e=>{
  if(e.source!==parent||e.data?.jtf!==1)return;
  if(parentOrigin===null){parentOrigin=e.origin;post('resize',{height:Math.ceil(panel.getBoundingClientRect().height)});if(modelReady)post('ready')}
  if(e.origin!==parentOrigin)return;
  const m=e.data;
  if(m.type==='state'){if(m.paused===false)videoEnded=false;updateInfo(m)}
  else if(m.type==='ended'&&m.epoch===epoch)finishPlayback();
  else if(m.type==='waiting'){waiting(m.message)}
  else if(m.type==='reset'){epoch=m.epoch;reset('Waiting for video frame…')}
  else if(m.type==='discontinuity'){epoch=m.epoch;breakSequence()}
  else if(m.type==='frame'){
    if(m.epoch<epoch||!modelReady||overlayBusy){m.bitmap?.close();post('ack',{id:m.id,epoch:m.epoch});return}
    epoch=m.epoch;overlayBusy=true;
    try{await process(m.bitmap,{time:m.time,info:m.info,presentedFrames:m.presentedFrames,frameDelta:m.info?.frameDelta,force:m.force,isCurrent:()=>m.epoch===epoch})}catch(err){setStatus('Frame analysis failed','error');$('alternatives').textContent=String(err.message||err).slice(0,110)}
    finally{overlayBusy=false;m.bitmap?.close();post('ack',{id:m.id,epoch:m.epoch})}
  }
 });
} else {
 const v=$('video'),file=$('file'),player=$('player');
 function loadFile(f){if(!f)return;if(videoURL)URL.revokeObjectURL(videoURL);videoURL=URL.createObjectURL(f);title=f.name;v.src=videoURL;$('empty').hidden=true;reset('Video loaded');lastMeta=null;frameToken++;v.load()}
 file.onchange=()=>loadFile(file.files?.[0]);player.ondragover=e=>{e.preventDefault()};player.ondrop=e=>{e.preventDefault();loadFile(e.dataTransfer.files?.[0])};
 const localInfo=()=>({time:v.currentTime,duration:Number.isFinite(v.duration)?v.duration:null,paused:v.paused,rate:v.playbackRate,width:v.videoWidth,height:v.videoHeight,frameDelta:lastInfo.frameDelta,title});
 async function frame(force=false,meta){
   if(!modelReady||busy||v.readyState<2||!videoURL)return;
   const token=frameToken;busy=true;let bitmap;
   try{const t=meta?.mediaTime??v.currentTime, width=Math.min(960,v.videoWidth),height=Math.round(v.videoHeight*width/v.videoWidth);bitmap=await createImageBitmap(v,{resizeWidth:width,resizeHeight:height,resizeQuality:'medium'});if(token!==frameToken)return;await process(bitmap,{time:t,info:localInfo(),presentedFrames:meta?.presentedFrames,frameDelta:lastInfo.frameDelta,force,isCurrent:()=>token===frameToken})}
   catch(e){setStatus('Video frame unavailable','error');$('alternatives').textContent=String(e.message||e).slice(0,110)}
   finally{bitmap?.close();busy=false}
 }
 globalThis.localFrame=frame;
 function monitored(_,meta){if(lastMeta){const diff=meta.presentedFrames-lastMeta.presentedFrames,dt=meta.mediaTime-lastMeta.mediaTime;if(diff>0&&dt>0&&dt/diff>.008&&dt/diff<.12)lastInfo.frameDelta=dt/diff}lastMeta=meta;frame(false,meta);localCallback=v.requestVideoFrameCallback(monitored)}
 if(v.requestVideoFrameCallback)localCallback=v.requestVideoFrameCallback(monitored);else setInterval(()=>{if(!v.paused)frame(false)},40);
 for(const event of ['loadedmetadata','play','pause','ratechange','timeupdate'])v.addEventListener(event,()=>{updateInfo(localInfo());if(event==='play')videoEnded=false;if(event==='pause')frame(true)});
 v.addEventListener('ended',()=>{updateInfo(localInfo());finishPlayback()});
 v.addEventListener('loadeddata',()=>frame(true));v.addEventListener('seeked',()=>{frameToken++;breakSequence();updateInfo(localInfo());setTimeout(()=>frame(true),30)});
 v.addEventListener('error',()=>{setStatus('Video format not supported','error');$('alternatives').textContent='Try an MP4 (H.264) or WebM file.'});
}
function localFrame(force){if(globalThis.localFrame)globalThis.localFrame(force)}
const roiInputs=['liveRoiX','liveRoiY','liveRoiW','liveRoiH'].map($);
function showRoiPreview(){if(previewSource)drawRegion($('liveRoiCanvas'),previewSource,draftRegion);}
function setDraftRoi(value){draftRegion=validRegion(value);roiInputs.forEach((el,i)=>el.value=(draftRegion[i]*100).toFixed(1));showRoiPreview();}
attachRegionDrag($('liveRoiCanvas'),setDraftRoi);
roiInputs.forEach(el=>el.onchange=()=>{try{draftRegion=readRoi(roiInputs);showRoiPreview();$('liveRoiNote').textContent=''}catch(e){$('liveRoiNote').textContent=e.message}});
$('fullRoi').onclick=()=>setDraftRoi(FULL_REGION);
$('applyRoi').onclick=()=>{try{const next=readRoi(roiInputs);if(session.total&&!confirm('Applying a new target region clears the current analysis. Continue?'))return;region=next;connectionVersion++;frameToken++;reset('Target region applied');$('liveRoiNote').textContent='Region applied.';if(modelReady)control('analyze')}catch(e){$('liveRoiNote').textContent=e.message}};
$('engineSelect').onchange=()=>{const kind=$('engineSelect').value;$('tokenRow').hidden=kind!=='pyfeat';$('mpOptions').hidden=kind==='pyfeat';$('cropOption').hidden=kind!=='mediapipe';$('enhancedOptions').hidden=engine.kind!=='mediapipe';$('engineNote').textContent=kind==='pyfeat'?'Run the local companion first. No frames leave this device.':kind==='mediapipe'?'Landmark-assisted mouth proxies, optional GPU, and adaptive reference. Connect to apply.':'Original blendshape-only adapter for comparison.'};
$('connectEngine').onclick=async()=>{
 if(session.total&&!confirm('Switching or reconnecting starts a new session. Export current results first if needed. Continue?'))return;
 const generation=++connectionVersion;modelReady=false;post('not-ready');$('connectEngine').disabled=true;setStatus('Connecting…','wait');
 const next=new Engine(),kind=$('engineSelect').value,token=$('engineToken').value;
 try{await next.load(kind,token,{acceleration:$('acceleration').value,autoCrop:$('autoCrop').checked});if(generation!==connectionVersion){next.close();return;}engine.close();engine=next;$('enhancedOptions').hidden=kind!=='mediapipe';threshold=.25;$('sensitivity').value=threshold;$('sensity').textContent=threshold.toFixed(2);stable=false;$('stableToggle').checked=stable;modelReady=true;modelError=false;reset('Engine ready');$('auTitle').textContent=kind==='pyfeat'?'FACS AU scores':'FACS proxies';$('engineToken').value='';$('engineNote').textContent=next.modelId;$('settingsBox').hidden=true;setStatus(kind==='pyfeat'?'Py-Feat v2 ready':(kind==='mediapipe'?'MediaPipe Enhanced':'MediaPipe Original')+' · '+(next.impl?.delegate||'CPU')+' ready','wait');$('emotion').textContent='Waiting for video';$('alternatives').textContent='Play a video or analyze a paused frame.';if(overlay)post('ready');else localFrame(true)}
 catch(e){if(generation!==connectionVersion)return;modelError=true;setStatus('Connection failed','error');$('emotion').textContent='Engine unavailable';$('alternatives').textContent=String(e.message||e).slice(0,140);$('engineNote').textContent='Check the local companion console and token.'}
 finally{$('connectEngine').disabled=false}
};

// Default live mode uses the lightweight bundled engine; the companion is opt-in.
$('connectEngine').click();
