// Headless controller smoke test using a minimal mocked DOM/companion, not a real browser.
import fs from 'node:fs';
import assert from 'node:assert/strict';
import {DEEP_AUS} from '../calibration.mjs';
const html=fs.readFileSync(new URL('../deep.html',import.meta.url),'utf8');
class Element {
 constructor(id){this.id=id;this.value='';this.textContent='';this.style={};this.hidden=false;this.disabled=false;this.files=[];this.listeners={};}
 addEventListener(name,fn){(this.listeners[name]??=[]).push(fn)}
 emit(name){for(const f of this.listeners[name]||[])f()} querySelectorAll(){return []}
 pause(){this.paused=true}
 getContext(){return {drawImage(){},fillRect(){},strokeRect(){}}}
 getBoundingClientRect(){return {width:640,height:360,left:0,top:0}}
}
const elements=new Map([...html.matchAll(/id="([^"]+)"/g)].map(m=>[m[1],new Element(m[1])]));
for(const id of DEEP_AUS){const e=new Element('au'+id);e.value='.25';elements.set('au'+id,e)}
for(const [id,val] of Object.entries({roiX:'0',roiY:'0',roiW:'100',roiH:'100',start:'0',end:'',size:'640',batch:'8',stride:'1',preset:'.25',baseStart:'0',baseEnd:'1',baseMargin:'.10',hysteresis:'.05'}))elements.get(id).value=val;
const video=elements.get('video');Object.assign(video,{readyState:2,videoWidth:854,videoHeight:480,duration:1});
globalThis.document={getElementById:id=>elements.get(id)};
globalThis.confirm=()=>true;
const rows=Array.from({length:12},(_,i)=>({sourceFrame:i,time:i/24,face:true,facesDetected:2,facesAnalyzed:1,faceScore:.98,engine:'test',device:'cpu',aus:Object.fromEntries(DEEP_AUS.map(id=>[id,id===24?.8:.1]))}));
const state={id:'test-job',state:'completed',processed:12,elapsed:5,meta:{total:12,sourceFPS:24,roi:[0,0,1,1]}};
const requests=[];
globalThis.fetch=async(url,options={})=>{
 requests.push({url,options});let result;
 if(url.endsWith('/health'))result={ready:true,apiVersion:3,deep:true,version:'2.1.5',device:'cpu'};
 else if(url.endsWith('/deep/active'))result={job:null};
 else if(url.includes('/deep?'))result={...state,state:'running'};
 else if(url.includes('?offset='))result={...state,rows};
 else if(url.endsWith('/deep/test-job'))result=state;
 else throw Error('Unexpected API request '+url);
 return {ok:true,json:async()=>result}
};
await import('../deep.mjs');
elements.get('token').value='local-test-token';
await elements.get('connect').onclick();
assert.match(elements.get('engineStatus').textContent,/Connected/);
const file=new Blob(['test data'],{type:'video/mp4'});Object.defineProperty(file,'name',{value:'sample.mp4'});
video.readyState=0;elements.get('videoFile').files=[file];elements.get('videoFile').onchange();
assert.equal(elements.get('scan').disabled,true);video.readyState=2;video.emit('loadeddata');assert.equal(elements.get('scan').disabled,false);
await elements.get('scan').onclick();
for(let i=0;i<50&&elements.get('frameCount').textContent!=='12';i++)await new Promise(r=>setTimeout(r,10));
assert.equal(elements.get('frameCount').textContent,'12');assert.equal(elements.get('multiCount').textContent,'12');
assert.match(elements.get('coverage').textContent,/100.0%/);assert.match(elements.get('frames').innerHTML,/Anger/);
assert.equal(elements.get('exportJson').disabled,false);
assert.match(elements.get('expressionStatement').textContent,/Anger \(100%\)/);
assert.match(elements.get('expressionBasis').textContent,/12 of 12 analyzed frames.*100%/);
assert.match(elements.get('expressionDisclaimer').textContent,/visible facial-expression patterns/);
assert.match(elements.get('expressionDistribution').innerHTML,/width:100%/);
elements.get('baseline').onclick();assert.match(elements.get('calStatus').textContent,/12 source frames/);
assert.ok(requests.every(r=>r.options.headers['X-JTF-Token']==='local-test-token'));
assert.equal(requests.filter(r=>r.url.includes('/deep?')).length,1);
const count=requests.length;
const imported=new Blob([JSON.stringify({mode:'deep',rawRows:rows,source:state.meta,jobState:'completed',title:'previous.mp4'})]);elements.get('importJson').files=[imported];await elements.get('importJson').onchange();
assert.match(elements.get('scanStatus').textContent,/Imported 12/);assert.equal(requests.length,count);
elements.get('preset').value='.15';elements.get('preset').onchange();assert.equal(requests.length,count);
assert.match(elements.get('eventPageInfo').textContent,/No matching events/);
const live=new Blob([JSON.stringify({mode:'live',engine:'MediaPipe proxies',videoInfo:{frameDelta:1/24},coverage:{expected:24},frames:rows.map(r=>({time:r.time,label:'Unclassified',aus:{24:.8,45:.01}}))})]);elements.get('importJson').files=[live];await elements.get('importJson').onchange();
assert.match(elements.get('coverage').textContent,/50.0%.*Imported live/);
assert.match(elements.get('expressionStatement').textContent,/Anger \(100%\)/);
assert.match(elements.get('frames').innerHTML,/Anger/);assert.equal(elements.get('baseline').disabled,true);
assert.equal(requests.length,count);
console.log('PASS: mocked deep controller upload, recovery, summary, coverage, baseline and export enabling.');
