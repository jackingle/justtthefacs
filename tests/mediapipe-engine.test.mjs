import assert from 'node:assert/strict';
import {MediaPipeEngine} from '../mediapipe-engine.mjs';
import {Engine} from '../engine.mjs';
// Mock task output; real MediaPipe/WASM/delegate execution requires a browser.
const landmarks=Array.from({length:478},(_,i)=>({x:.4+(i%2)*.2,y:.25+(i%3)*.15}));
const face={faceLandmarks:[landmarks],faceBlendshapes:[{categories:[{categoryName:'mouthPressLeft',score:.4},{categoryName:'mouthPressRight',score:.4}]}]};
globalThis.OffscreenCanvas=class{constructor(w,h){this.width=w;this.height=h}getContext(){return {drawImage(){}}}};
const image={width:854,height:480};
const model=new MediaPipeEngine({enhanced:true});
model.delegate='CPU';let inputs=[];
model.model={detect(input){inputs.push(input);return face},close(){}};
const a=await model.analyze(image,.2);
assert.equal(a.face,true);assert.equal(a.autoCrop,false);assert.equal(a.rawAUs[24],.4);
const b=await model.analyze(image,.2);assert.equal(b.autoCrop,true);assert.notEqual(inputs[1],image);
model.model.detect=()=>({});assert.equal((await model.analyze(image,.2)).face,false);assert.equal(model.crop,null);
model.model.detect=()=>face;assert.equal((await model.analyze(image,.2)).autoCrop,false);
// GPU errors fall back to a CPU task and retry the original frame.
const gpu=new MediaPipeEngine();gpu.delegate='GPU';gpu.model={detect(){throw Error('GPU test failure')},close(){}};
gpu.create=async delegate=>{assert.equal(delegate,'CPU');return {detect:()=>face,close(){}}};
assert.equal((await gpu.analyze(image,.25)).delegate,'CPU');
const legacy=new MediaPipeEngine({enhanced:false});legacy.delegate='CPU';legacy.model={detect:()=>face,close(){}};
const old=await legacy.analyze(image,.25);assert.equal(old.aus[24],.4);assert.equal(old.rawAUs,undefined);assert.equal(old.aus[23],undefined);
const wrapper=new Engine();wrapper.kind='mediapipe';wrapper.impl={analyze:async()=>({face:true,aus:{24:.8}})};
assert.equal((await wrapper.analyze(image,.2)).aus[24],.8);
console.log('PASS: mocked live engine, auto-crop/loss recovery, GPU-to-CPU retry, legacy comparison, async wrapper.');
