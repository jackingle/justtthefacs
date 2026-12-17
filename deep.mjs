import {classify,Session,AU_NAMES,COLORS,fmt,describeFit,describeRule,explainContradictions,auList,expressionDistributionHtml,expressionSummaryText} from './analysis.mjs';
import {DEEP_AUS,defaultProfile,baselineProfile,coverageStats,thresholdFor} from './calibration.mjs';
import {validateReport} from './report-import.mjs';
import {FULL_REGION,readRoi,drawRegion,attachRegionDrag,validRegion} from './region.mjs';
const $=id=>document.getElementById(id), ENDPOINT='http://127.0.0.1:8765';
const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
let videoFile=null,resultVideoFile=null,videoUrl=null,token='',health=null,jobId=null,job=null,raw=[],report=null,profile=defaultProfile(),baseline=null,roi=[...FULL_REGION],page=0,selected=0,scanBusy=false,pollGeneration=0,eventPage=0,importedTitle=null;
const inputs=['roiX','roiY','roiW','roiH'].map($);
const video=$('video'),canvas=$('roiCanvas');
const updateRoi=()=>{if(video.readyState>=2)drawRegion(canvas,video,roi)};
const setRoi=value=>{try{roi=validRegion(value);inputs.forEach((el,i)=>el.value=(roi[i]*100).toFixed(1));$('roiNote').textContent='';updateRoi()}catch(e){$('roiNote').textContent=e.message}};
inputs.forEach(el=>el.onchange=()=>{try{roi=readRoi(inputs);$('roiNote').textContent='';updateRoi()}catch(e){$('roiNote').textContent=e.message}});
attachRegionDrag(canvas,value=>{if(!scanBusy)setRoi(value)});$('resetRegion').onclick=()=>setRoi(FULL_REGION);
for(const name of ['seeked','loadeddata','pause','timeupdate'])video.addEventListener(name,()=>{if(video.paused)updateRoi()});
$('videoFile').onchange=()=>{if(scanBusy)return;const f=$('videoFile').files[0];if(!f)return;if(raw.length&&importedTitle&&!resultVideoFile&&confirm('Attach this video to the imported report for seeking? Only attach the original source.')){if(videoUrl)URL.revokeObjectURL(videoUrl);videoFile=f;resultVideoFile=f;videoUrl=URL.createObjectURL(f);video.src=videoUrl;$('empty').hidden=true;updateButtons();return}if(raw.length&&!confirm('Opening a different video clears the displayed results. Export first if needed. Continue?'))return;raw=[];report=null;baseline=null;resultVideoFile=null;importedTitle=null;render();if(videoUrl)URL.revokeObjectURL(videoUrl);videoFile=f;videoUrl=URL.createObjectURL(f);video.src=videoUrl;$('empty').hidden=true;setRoi(FULL_REGION);$('end').value='';$('start').value='0';$('fileStatus').textContent=f.name+' · '+(f.size/1048576).toFixed(1)+' MB';updateButtons()};
video.addEventListener('loadedmetadata',()=>{if(videoFile)$('fileStatus').textContent=videoFile.name+' · '+fmt(video.duration)+' · '+video.videoWidth+' × '+video.videoHeight;updateButtons()});
video.addEventListener('loadeddata',updateButtons);video.addEventListener('canplay',updateButtons);
video.addEventListener('error',()=>{$('fileStatus').textContent='The browser cannot display this file. A supported MP4 or WebM is recommended.'});
function notice(id,msg,bad=false){const el=$(id);el.textContent=msg;el.className='notice '+(bad?'bad':'')}
function updateButtons(){
 $('scan').disabled=!health||!videoFile||video.readyState<2||scanBusy;
 $('connect').disabled=scanBusy;$('videoFile').disabled=scanBusy;$('importJson').disabled=scanBusy;
 $('cancel').disabled=!scanBusy||!jobId||!health;
 $('forget').disabled=scanBusy||!jobId||!health;
 for(const id of ['apply','exportCsv','exportEvents','exportJson','exportHtml'])$(id).disabled=scanBusy||!raw.length;
 $('baseline').disabled=scanBusy||!raw.length||!!job?.meta?.sampledLive;
 for(const el of [...inputs,$('start'),$('end'),$('size'),$('batch'),$('stride'),$('preset'),$('resetRegion'),$('defaults'),$('baseStart'),$('baseEnd'),$('baseMargin'),$('hysteresis'),...DEEP_AUS.map(id=>$('au'+id))])if(el)el.disabled=scanBusy;
}
async function api(path,options={}){
 const response=await fetch(ENDPOINT+path,{...options,headers:{'X-JTF-Token':token,...options.headers},cache:'no-store',signal:options.signal??AbortSignal.timeout(15000)});
 let result;try{result=await response.json()}catch{throw Error('The companion returned an invalid response.')}
 if(!response.ok)throw Error(result.error||'Companion returned '+response.status);
 return result;
}
$('connect').onclick=async()=>{
 if(scanBusy)return;token=$('token').value.trim();if(!token){notice('engineStatus','Paste the companion session token.',true);return}
 $('connect').disabled=true;
 try{health=await api('/health');if(!health.ready||health.apiVersion<3||!health.deep)throw Error('You need the v0.3 companion. Stop v0.2 and launch v0.3.');
  $('token').value='';notice('engineStatus','Connected · '+(health.device||'unknown').toUpperCase()+' · '+health.version);
  const state=(await api('/deep/active')).job;if(state){jobId=state.id;job=state;scanBusy=true;poll(++pollGeneration)}
 }catch(e){health=null;notice('engineStatus',e.message,true)}
 finally{updateButtons()}
};
$('scan').onclick=async()=>{
 if(scanBusy||!health||!videoFile)return;
 if(videoFile.size>512*1024*1024){notice('scanStatus','Choose a file no larger than 512 MB.',true);return}
 let region,start,end,batch,size,stride;
 try{region=readRoi(inputs);start=Number($('start').value);end=$('end').value===''?'':Number($('end').value);batch=Number($('batch').value);size=Number($('size').value);stride=Number($('stride').value);if(stride!==1&&!health.sampleStride)throw Error('Quick previews require the updated v0.3.1 companion.');
   if(!Number.isFinite(start)||start<0||(end!==''&&(!Number.isFinite(end)||end<=start)))throw Error('Choose a valid time interval.');readProfile();const h=Number($('hysteresis').value);if(!Number.isFinite(h)||h<0||h>.15)throw Error('Release hysteresis must be 0–0.15.');}
 catch(e){notice('scanStatus',e.message,true);return}
 if(raw.length&&!confirm('Start a new analysis? Export the previous report first if you need it.'))return;
 video.pause();importedTitle=null;resultVideoFile=videoFile;scanBusy=true;job=null;jobId=null;raw=[];report=null;baseline=null;page=0;selected=0;render();updateButtons();notice('scanStatus','Transferring local file to the companion…');
 const q=new URLSearchParams({roi:region.join(','),start:String(start),end:String(end),batch:String(batch),size:String(size),stride:String(stride)});
 try{
   job=await api('/deep?'+q,{method:'POST',headers:{'Content-Type':'application/octet-stream'},body:videoFile,signal:AbortSignal.timeout(180000)});
   jobId=job.id;poll(++pollGeneration);
 }catch(e){scanBusy=false;notice('scanStatus',e.message+' If an upload completed, reconnect to recover the job.',true);updateButtons()}
};
$('cancel').onclick=async()=>{
 if(!jobId)return;
 try{$('cancel').disabled=true;await api('/deep/'+jobId+'/cancel',{method:'POST'});notice('scanStatus','Cancelling after the current decode/model batch…')}
 catch(e){notice('scanStatus',e.message,true);updateButtons()}
};
$('forget').onclick=async()=>{
 if(scanBusy||!jobId)return;
 if(!confirm('Clear the companion’s in-memory results? Your current browser export remains available until this page is closed.'))return;
 try{await api('/deep/'+jobId+'/forget',{method:'POST'});jobId=null;notice('scanStatus','Companion results cleared.');updateButtons()}
 catch(e){notice('scanStatus',e.message,true)}
};
async function poll(generation){
 updateButtons();
 try{
  while(generation===pollGeneration&&jobId){
   job=await api('/deep/'+jobId);
   const total=job.meta?.total||0,n=job.processed||0;
   $('progress').max=Math.max(1,total);$('progress').value=n;
   const fps=n/Math.max(1,job.elapsed);
   notice('scanStatus',job.state[0].toUpperCase()+job.state.slice(1)+' · '+n.toLocaleString()+(total?' / '+total.toLocaleString():'')+' source frames'+(n?' · '+fps.toFixed(2)+' fps':'')+(total>n&&fps>0?' · est. '+Math.ceil((total-n)/fps/60)+' min remaining':'')+(job.error?' · '+job.error:''),job.state==='failed');
   if(['completed','failed','cancelled'].includes(job.state)){
    raw=[];
    for(let offset=0;offset<n;offset+=256){
     const data=await api('/deep/'+jobId+'?offset='+offset+'&limit=256');
     if(!Array.isArray(data.rows)||!data.rows.length)throw Error('Could not recover all processed rows.');
     raw.push(...data.rows);
    }
    if(raw.length!==n)throw Error('Result row count differs from companion status.');
    raw.sort((a,b)=>a.sourceFrame-b.sourceFrame);scanBusy=false;baseline=null;page=0;selected=0;
    if(raw.length){profile=readProfile();rebuild()}else render();
    updateButtons();return;
   }
   await sleep(1000);
  }
 }catch(e){scanBusy=false;health=null;notice('scanStatus','Connection interrupted: '+e.message+'. Reconnect to recover the local job.',true);updateButtons()}
}
function profileInputs(){ $('profile').innerHTML=DEEP_AUS.map(id=>`<label>AU${id} · ${esc(AU_NAMES[id])}<input id="au${id}" type="number" min=".01" max="1.10" step=".01" value="${profile[id].toFixed(2)}"></label>`).join('') }
function readProfile(){
 const out={};for(const id of DEEP_AUS){const v=Number($('au'+id).value);if(!Number.isFinite(v)||v<.01||v>1.1)throw Error('AU'+id+' threshold must be between 0.01 and 1.10.');out[id]=v}return out;
}
profileInputs();
$('preset').onchange=()=>{profile=defaultProfile(Number($('preset').value));baseline=null;profileInputs();if(raw.length)rebuild();notice('calStatus','Sensitivity updated from existing scores; no inference needed.')};
$('eventAU').innerHTML='<option value="">All AUs</option>'+DEEP_AUS.map(id=>'<option value="'+id+'">AU'+id+' '+esc(AU_NAMES[id])+'</option>').join('');
$('importJson').onchange=async()=>{
 if(scanBusy)return;
 const file=$('importJson').files[0];if(!file)return;
 try{
  if(file.size>128*1024*1024)throw Error('Report exceeds 128 MB.');
  const imported=validateReport(JSON.parse(await file.text()));
  if(raw.length&&!confirm('Replace the displayed report with imported scores? Export first if needed.'))return;
  const attach=videoFile&&confirm('Use the currently open video for seeking? Confirm only if it is the original source.');
  raw=imported.rows;job={meta:imported.source,state:imported.state};jobId=null;resultVideoFile=attach?videoFile:null;importedTitle=imported.title;
  baseline=null;profile=defaultProfile();$('preset').value='.25';profileInputs();page=0;eventPage=0;selected=0;
  $('frameFilter').value='';$('eventFilter').value='';$('eventAU').value='';
  rebuild();notice('scanStatus','Imported '+raw.length.toLocaleString()+' previously analyzed frames. No companion or inference needed.');updateButtons();
 }catch(e){notice('scanStatus','Import failed: '+e.message,true)}
 finally{$('importJson').value=''}
};
$('defaults').onclick=()=>{profile=defaultProfile();$('preset').value='.25';baseline=null;profileInputs();if(raw.length)rebuild();notice('calStatus','Exploratory defaults restored.')};
$('apply').onclick=()=>{try{const p=readProfile();profile=p;baseline=null;rebuild();notice('calStatus','Updated per-AU thresholds applied.');}catch(e){notice('calStatus',e.message,true)}};
$('baseline').onclick=()=>{try{
 const result=baselineProfile(raw,Number($('baseStart').value),Number($('baseEnd').value),readProfile(),Number($('baseMargin').value));
 baseline=result;profile=result.profile;rebuild();notice('calStatus','Baseline from '+result.faceFrames+' source frames applied.'+(result.multipleFaces?' Multiple faces were detected in '+result.multipleFaces+' of those frames; verify the target region.':''));
 }catch(e){notice('calStatus',e.message,true)}};
function rebuild(){
 if(!raw.length){report=null;render();return}
 const hysteresis=Number($('hysteresis').value);
 if(!Number.isFinite(hysteresis)||hysteresis<0||hysteresis>.15)throw Error('Release hysteresis must be 0–0.15.');
 const session=new Session();
 for(const r of raw){
   const classification=r.face?classify(r.aus,r.asymmetry||{},profile):{name:'Unclassified',match:'No face',speechConfound:false};
   session.observe({time:r.time,sourceFrame:r.sourceFrame,presentedFrames:job?.meta?.sampledLive?undefined:r.sourceFrame+1,frameDelta:1/(job?.meta?.sourceFPS||24),aus:r.aus||{},classification,face:r.face,threshold:profile,faceScore:r.faceScore,facesDetected:r.facesDetected,facesAnalyzed:r.facesAnalyzed,engine:r.engine,asymmetry:r.asymmetry,hysteresis});
 }
 const base=session.report(),coverage=coverageStats(raw.length,base.estimatedSkipped,session.maxGap,job?.meta?.expectedSourceFrames??job?.meta?.total??raw.length);
 report={...base,frames:base.frames.map(({threshold,...row})=>row),mode:'deep',engine:raw[0].engine,device:raw[0].device,jobState:job?.state,source:job?.meta,coverage,thresholds:{...profile},baseline,hysteresis,method:job?.meta?.sampledLive?'Imported live sampled estimates; best-fit expression patterns, not internal emotions. Source frame indices are sample indices.':'Py-Feat v2 AU presence scores, FFmpeg source frame enumeration, best-fit expression patterns; unvalidated for emotional states.',title:importedTitle||resultVideoFile?.name||'Local video (recovered job)',generatedAt:new Date().toISOString(),multipleFaceFrames:raw.filter(r=>r.facesDetected>1).length,rawRows:raw};
 page=0;eventPage=0;selected=Math.min(selected,raw.length-1);render();
}
function render(){
 const r=report,summary=r?.expressionSummary;
 $('expressionStatement').textContent=summary?.statement||'Run an analysis to view an expression summary.';
 $('expressionDistribution').innerHTML=summary?expressionDistributionHtml(summary):'';
 $('expressionBasis').textContent=summary?.basis||'';
 $('expressionDisclaimer').textContent=summary?.disclaimer||'';
 $('frameCount').textContent=(r?.totalFrames||0).toLocaleString();$('faceCount').textContent=(r?.faceFrames||0).toLocaleString();
 $('multiCount').textContent=(r?.multipleFaceFrames||0).toLocaleString();$('eventCount').textContent=(r?.events?.filter(e=>e.rapid).length||0).toLocaleString();
 if(!r){$('summary').textContent='Run an analysis to view a summary.';$('coverage').textContent='No source frames analyzed.';$('patternCounts').textContent='';$('ruleCounts').textContent='';$('frameRules').textContent='';$('eventPageInfo').textContent='';$('frames').textContent='';$('frameAUs').textContent='';$('frameLabel').textContent='—';$('frameDetail').textContent='';$('events').textContent='';$('pageInfo').textContent='—';$('prevPage').disabled=true;$('nextPage').disabled=true;return}
 const c=r.coverage, pct=c.coverage===null?'Unknown':(c.coverage*100).toFixed(1)+'%';
 notice('coverage',pct+' of selected source frames · largest gap '+Math.round(c.largestGap*1000)+' ms · '+(r.source?.sampledLive?'Imported live samples — not full source coverage':r.source?.sampleStride>1?'Sampled preview — not complete frame coverage':r.jobState==='completed'?'Complete decode':'Partial scan')+(c.warning?' · '+c.warning:'')+(r.faceFrames<r.totalFrames?' · '+(r.totalFrames-r.faceFrames)+' frames without a usable face':''),!!c.warning||r.jobState!=='completed');
 const patterns=Object.entries(r.matchCounts).sort((a,b)=>b[1]-a[1]),top=Object.entries(r.auCounts).sort((a,b)=>b[1]-a[1]).slice(0,5);
 $('summary').textContent='Reviewed '+r.totalFrames.toLocaleString()+(r.source?.sampledLive?' live samples':' source frames')+' in the selected interval. Leading AU scores above their individual thresholds: '+(top.map(([id,n])=>'AU'+id+' '+AU_NAMES[id]+' ('+n+')').join(', ')||'none')+'. Pattern labels are heuristic, not internal emotional states. '+(r.suppressedCounts?.Surprise?'Surprise excluded by tension in '+r.suppressedCounts.Surprise+' frames. ':'')+(r.multipleFaceFrames?'Multiple faces appeared in '+r.multipleFaceFrames+' frames; only the largest within the region was analyzed. ':'')+' '+r.events.length+' bounded movements: '+r.events.filter(e=>e.rapid).length+' brief and '+r.events.filter(e=>e.singleFrame).length+' single-frame candidates. '+(r.truncatedEvents?'The event list is capped, '+r.truncatedEvents+' earlier events omitted.':'');
 $('patternCounts').innerHTML=patterns.map(([k,n])=>`<div class="count-row"><span>${esc(k)}</span><div class="bar"><span style="width:${n/r.totalFrames*100}%;background:${COLORS[k.split(' | ')[0]]||'#98ada4'}"></span></div><span>${n}</span></div>`).join('');
 $('ruleCounts').innerHTML=Object.entries(r.allRuleCounts).sort((a,b)=>b[1]-a[1]).map(([k,n])=>'<div class="count-row"><span>'+esc(k)+'</span><div class="bar"><span style="width:'+n/r.totalFrames*100+'%;background:'+COLORS[k]+'"></span></div><span>'+n+'</span></div>').join('')||'<span class="notice">No unconfounded full rule matches.</span>';
 renderPage();inspect(selected,false);renderEvents();
}
function renderEvents(){
 const type=$('eventFilter').value,au=$('eventAU').value;
 const frameAt=new Map((report?.frames||[]).map(r=>[r.time,r]));
 const events=(report?.events||[]).filter(e=>(!au||e.id===Number(au))&&(!type||type==='brief'&&e.rapid||type==='single'&&e.singleFrame||type==='other'&&!e.rapid&&!e.singleFrame)).sort((a,b)=>a.apex-b.apex);
 eventPage=Math.max(0,Math.min(eventPage,Math.ceil(events.length/50)-1));
 $('eventPageInfo').textContent=events.length?(eventPage*50+1)+'–'+Math.min(events.length,(eventPage+1)*50)+' of '+events.length+' ('+report.events.length+' total)':'No matching events';
 $('prevEvent').disabled=eventPage===0;$('nextEvent').disabled=(eventPage+1)*50>=events.length;
 $('events').innerHTML=events.length?events.slice(eventPage*50,(eventPage+1)*50).map(e=>`<button class="event" data-apex="${e.apex}"><span>AU${e.id} · ${esc(AU_NAMES[e.id])}<small>${fmt(e.onset)} → ${fmt(e.apex)} → ${fmt(e.offset)} · ${Math.round(e.durationLower*1000)}–${Math.round(e.durationUpper*1000)} ms</small><small>Apex best fit: ${esc(frameAt.get(e.apex)?.label||'No sample')} · ${esc(frameAt.get(e.apex)?.match||'')}</small></span><span class="${e.rapid?'candidate':''}">${e.rapid?'Brief candidate':e.singleFrame?'Single-frame candidate':'Movement'}</span></button>`).join(''):'<span class="notice">No complete onset–offset movement candidates.</span>';
 $('events').querySelectorAll('button').forEach(b=>b.onclick=()=>{let i=raw.findIndex(x=>Math.abs(x.time-Number(b.dataset.apex))<.001);if(i>=0){$('frameFilter').value='';page=Math.floor(i/50);renderPage();inspect(i,true)}});
}
$('eventFilter').onchange=$('eventAU').onchange=()=>{eventPage=0;renderEvents()};
$('prevEvent').onclick=()=>{eventPage--;renderEvents()};$('nextEvent').onclick=()=>{eventPage++;renderEvents()};
$('frameFilter').onchange=()=>{page=0;renderPage()};
function renderPage(){
 const filter=$('frameFilter').value;
 const rows=(report?.frames||[]).map((r,index)=>({...r,index})).filter(r=>!filter||(r.label===filter||r.ruleMatches.some(m=>m.name===filter&&!m.confounded)||r.candidateFits?.some(m=>m.name===filter)));
 page=Math.max(0,Math.min(page,Math.ceil(rows.length/50)-1));
 $('frames').innerHTML=rows.slice(page*50,(page+1)*50).map((r,i)=>`<tr><td><button data-index="${r.index}">${r.sourceFrame}</button></td><td>${fmt(r.time)}</td><td>${esc(r.label)}</td><td>${esc(r.match)}${r.ruleMatches.length?' · '+esc([...new Set(r.ruleMatches.map(describeRule))].join(', ')):''}</td></tr>`).join('');
 $('frames').querySelectorAll('button').forEach(b=>b.onclick=()=>inspect(Number(b.dataset.index),true));
 $('pageInfo').textContent=rows.length?`${page*50+1}–${Math.min(rows.length,(page+1)*50)} of ${rows.length}`:'—';
 $('prevPage').disabled=page===0;$('nextPage').disabled=(page+1)*50>=rows.length;
}
$('prevPage').onclick=()=>{page--;renderPage()};$('nextPage').onclick=()=>{page++;renderPage()};
function inspect(i,seek){
 selected=i;const r=report?.frames[i],source=raw[i];if(!r||!source)return;
 if(seek&&videoUrl&&resultVideoFile===videoFile){video.pause();video.currentTime=r.time}
 $('frameLabel').textContent=r.label;$('frameLabel').style.color=COLORS[r.label]||'var(--muted)';
 $('frameDetail').textContent='Frame '+r.sourceFrame+' · '+fmt(r.time)+' · '+r.match+' · '+(source.facesDetected||0)+' detected / '+(source.facesAnalyzed||0)+' analyzed';
 $('frameRules').textContent=[r.candidateFits?.length?'Best fits: '+r.candidateFits.map(describeFit).join(' / ')+(r.closeFit?' · close scores':''):'',r.ruleMatches.length?'Full rules: '+r.ruleMatches.map(describeRule).join(' · '):'No full rule match.',explainContradictions(r)].filter(Boolean).join(' · ');
 $('frameAUs').innerHTML=Object.entries(r.aus).sort((a,b)=>b[1]-a[1]).map(([id,v])=>{
   const t=thresholdFor(profile,id),base=baseline?.stats?.[id]?.median,delta=base===undefined?'':' · Δ '+(v-base>=0?'+':'')+(v-base).toFixed(2);
   return `<div class="au-row"><strong>AU${id} <span class="muted">${esc(AU_NAMES[id])}</span></strong><div class="bar"><span style="width:${v*100}%;opacity:${v>=t?1:.4}"></span></div><span title="Threshold ${t.toFixed(2)}">${v.toFixed(2)}${delta}</span></div>`
 }).join('')||'<span class="notice">No face scores.</span>';
}
function download(content,type,name){const u=URL.createObjectURL(new Blob([content],{type})),a=document.createElement('a');a.href=u;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(u),5000)}
const csv=v=>'"'+String(v??'').replace(/"/g,'""')+'"';const csvRows=rows=>rows.map(r=>r.map(csv).join(',')).join('\r\n');
$('exportCsv').onclick=()=>{if(!report)return;download(csvRows([['source_frame_or_sample','media_time_s','visible_pattern','match','candidate_fits','suppressed_fits','contradicted_fits','ignored_aus','all_full_rule_matches','faces_detected','faces_analyzed','device',...DEEP_AUS.map(id=>'AU'+id+'_score'),...DEEP_AUS.map(id=>'AU'+id+'_threshold'),...DEEP_AUS.map(id=>'AU'+id+'_baseline_delta')],...report.frames.map((r,i)=>[r.sourceFrame,r.time,r.label,r.match,(r.candidateFits||[]).map(describeFit).join('; '),(r.suppressedFits||[]).map(describeFit).join('; '),(r.contradictedFits||[]).map(describeFit).join('; '),auList(r.ignoredAUs),r.ruleMatches.map(describeRule).join('; '),r.facesDetected,r.facesAnalyzed,raw[i].device,...DEEP_AUS.map(id=>r.aus[id]??''),...DEEP_AUS.map(id=>report.thresholds[id]),...DEEP_AUS.map(id=>report.baseline?.stats[id]&&Number.isFinite(r.aus[id])?r.aus[id]-report.baseline.stats[id].median:'')])]),'text/csv','just-the-facs-deep-frames.csv')};
$('exportEvents').onclick=()=>{if(report)download(csvRows([['AU','onset_s','apex_s','offset_s','duration_lower_s','duration_upper_s','peak_model_score','brief_candidate','single_frame_candidate'],...report.events.map(e=>[e.id,e.onset,e.apex,e.offset,e.durationLower,e.durationUpper,e.peak,e.rapid,e.singleFrame])]),'text/csv','just-the-facs-deep-events.csv')};
$('exportJson').onclick=()=>{if(report)download(JSON.stringify(report,null,2),'application/json','just-the-facs-deep-report.json')};
$('exportHtml').onclick=()=>{if(!report)return;const r=report;download(`<!doctype html><html lang="en"><meta charset="utf-8"><title>Just the FACS deep report</title><style>body{font:15px system-ui;max-width:950px;margin:30px auto;padding:20px;color:#172220}table{border-collapse:collapse;width:100%}td,th{border-bottom:1px solid #ddd;text-align:left;padding:7px}h1{border-bottom:3px solid #739f44}</style><h1>Just the FACS · Deep Analysis report</h1><p>${esc(r.title)} · ${esc(r.generatedAt)} · ${esc(r.device)}</p><h2>Expression summary</h2><p>${esc(expressionSummaryText(r.expressionSummary))}</p><h2>FACS evidence</h2><p>${esc($('coverage').textContent)}</p><p>${esc($('summary').textContent)}</p><h2>Visible pattern counts</h2><table><tr><th>Pattern / match</th><th>Frames</th></tr>${Object.entries(r.matchCounts).map(([k,n])=>`<tr><td>${esc(k)}</td><td>${n}</td></tr>`).join('')}</table><h2>All full rule matches (overlapping frames)</h2><table><tr><th>Rule</th><th>Frames</th></tr>${Object.entries(r.allRuleCounts).map(([k,n])=>`<tr><td>${esc(k)}</td><td>${n}</td></tr>`).join('')}</table><h2>Temporal candidates</h2><table><tr><th>AU</th><th>Onset</th><th>Apex</th><th>Offset</th><th>Duration bounds (ms)</th></tr>${r.events.map(e=>`<tr><td>AU${e.id} ${esc(AU_NAMES[e.id])}</td><td>${fmt(e.onset)}</td><td>${fmt(e.apex)}</td><td>${fmt(e.offset)}</td><td>${Math.round(e.durationLower*1000)}–${Math.round(e.durationUpper*1000)}</td></tr>`).join('')}</table><p>${esc(r.method)}</p></html>`,'text/html','just-the-facs-deep-report.html')};
updateButtons();
