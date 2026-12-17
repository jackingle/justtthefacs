// Activated only by explicit extension interaction. No video or results are sent off-device.
(()=>{
  if(globalThis.__jtfHost){globalThis.__jtfHost.show();return;}
  const origin=chrome.runtime.getURL('').replace(/\/$/,'');
  let iframe=null,video=null,ready=false,busy=false,callback=null,timer=null,visible=true,placement='right',panelHeight=245,offsetX=0,offsetY=0,epoch=0,seq=0,frameDelta=1/30,prevMeta=null;
  let lastSentTime=-1, failureTime=0, lastError='', resizeTimer=null;
  const listeners=[];
  const post=(type,data={},transfer=[])=>{if(iframe?.contentWindow)iframe.contentWindow.postMessage({jtf:1,type,...data},origin,transfer)};
  const activeVideos=()=>Array.from(document.querySelectorAll('video')).filter(v=>v.getBoundingClientRect().width>50&&v.getBoundingClientRect().height>35).sort((a,b)=>{const score=v=>{const r=v.getBoundingClientRect();return r.width*r.height*(v.paused?1:2)*(v.readyState>=2?1:0.1)};return score(b)-score(a)});
  function make(){
    iframe=document.createElement('iframe');iframe.src=chrome.runtime.getURL('overlay.html');iframe.title='Just the FACS live analysis';iframe.setAttribute('allow','');Object.assign(iframe.style,{position:'fixed',border:'0',background:'transparent',width:'348px',height:panelHeight+'px',zIndex:'2147483647',borderRadius:'14px',colorScheme:'dark',boxShadow:'0 12px 30px #0005',maxWidth:'calc(100vw - 12px)'});document.documentElement.append(iframe);
  }
  function position(){
    if(!iframe)return;const fs=document.fullscreenElement;if(fs&&fs.tagName!=='VIDEO'&&!fs.contains(iframe)){fs.append(iframe)}else if(!fs&&iframe.parentNode!==document.documentElement){document.documentElement.append(iframe)}
    const r=video?.getBoundingClientRect();const w=Math.min(348,innerWidth-12),h=Math.min(panelHeight,innerHeight-12);iframe.style.width=w+'px';iframe.style.height=h+'px';
    const use=r&&r.width>100&&r.height>100&&r.bottom>0&&r.top<innerHeight&&r.right>0&&r.left<innerWidth;
    let x=use?(placement==='left'?r.left+12:r.right-w-12):innerWidth-w-14;
    let y=use?Math.max(r.top+10,Math.min(r.bottom-h-55,r.top+18)):14;
    x=Math.max(6,Math.min(innerWidth-w-6,x+offsetX));y=Math.max(6,Math.min(innerHeight-h-6,y+offsetY));
    iframe.style.left=x+'px';iframe.style.top=y+'px';iframe.style.display=visible?'block':'none';
  }
  const info=()=>({time:video?.currentTime??0,duration:Number.isFinite(video?.duration)?video.duration:null,paused:video?.paused??true,rate:video?.playbackRate??1,frameDelta,width:video?.videoWidth??0,height:video?.videoHeight??0,title:document.title.slice(0,180)});
  function state(){post('state',info())}
  function clearVideo(){
    if(video&&callback!=null&&video.cancelVideoFrameCallback)try{video.cancelVideoFrameCallback(callback)}catch{}
    for(const [v,event,cb] of listeners.splice(0))v.removeEventListener(event,cb);
    callback=null;video=null;prevMeta=null;
  }
  function add(v,event,cb){v.addEventListener(event,cb);listeners.push([v,event,cb])}
  function pick(){
    const chosen=activeVideos()[0]||null;
    if(chosen===video){position();return}
    clearVideo();video=chosen;epoch++;busy=false;lastSentTime=-1;post('reset',{reason:'video changed',epoch});state();
    if(video){
      const v=video;
      add(v,'play',()=>{state();sendFrame(true)});add(v,'pause',()=>{state();sendFrame(true)});add(v,'seeked',()=>{epoch++;busy=false;lastSentTime=-1;post('discontinuity',{epoch});state();sendFrame(true)});add(v,'ratechange',state);add(v,'ended',()=>{state();post('ended',{epoch})});
      add(v,'loadedmetadata',()=>{epoch++;busy=false;post('reset',{reason:'source changed',epoch});state()});
      const tick=(_,meta)=>{if(video!==v)return;if(prevMeta){const n=meta.presentedFrames-prevMeta.presentedFrames,dt=meta.mediaTime-prevMeta.mediaTime;if(n>0&&dt>0&&dt/n>.008&&dt/n<.12)frameDelta=dt/n}prevMeta=meta;sendFrame(false,meta.mediaTime,meta.presentedFrames);callback=v.requestVideoFrameCallback(tick)};
      if(v.requestVideoFrameCallback)callback=v.requestVideoFrameCallback(tick);sendFrame(true);
    }else post('waiting',{message:'Play a video on this tab.'});position();
  }
  async function sendFrame(force=false,time,presentedFrames){
    const v=video;if(!ready||busy||!v||v.readyState<2||(!visible&&!force))return;
    const t=Number.isFinite(time)?time:v.currentTime;if(!force&&Math.abs(t-lastSentTime)<.002)return;
    if(Date.now()-failureTime<1000)return;
    const e=epoch;busy=true;const id=++seq;lastSentTime=t;
    try{
      const w=Math.min(960,v.videoWidth),h=Math.max(1,Math.round(v.videoHeight*w/v.videoWidth));
      const b=await createImageBitmap(v,{resizeWidth:w,resizeHeight:h,resizeQuality:'medium'});
      if(e!==epoch||!iframe){b.close();busy=false;return}
      post('frame',{bitmap:b,id,epoch:e,time:t,presentedFrames,info:info(),force},[b]);lastError='';
      // Recover if iframe reloads/crashes; never accumulate frames.
      setTimeout(()=>{if(e===epoch&&id===seq)busy=false},30000);
    }catch(err){busy=false;failureTime=Date.now();const msg='Video frame unavailable. Protected or cross-origin video may block capture; try a local file.';if(lastError!==msg){lastError=msg;post('waiting',{message:msg})}}
  }
  function onMessage(e){
    if(!iframe||e.source!==iframe.contentWindow||e.origin!==origin||e.data?.jtf!==1)return;
    const m=e.data;
    if(m.type==='ready'){ready=true;busy=false;state();sendFrame(true)}
    else if(m.type==='not-ready'){ready=false;busy=false;}
    else if(m.type==='ack'){if(m.epoch===epoch&&m.id===seq)busy=false;}
    else if(m.type==='resize'){panelHeight=Math.min(680,Math.max(100,Number(m.height)||245));position()}
    else if(m.type==='close')destroy();
    else if(m.type==='position'){placement=placement==='right'?'left':'right';offsetX=offsetY=0;position()}
    else if(m.type==='drag'){offsetX+=Math.max(-100,Math.min(100,Number(m.dx)||0));offsetY+=Math.max(-100,Math.min(100,Number(m.dy)||0));position()}
    else if(m.type==='control'&&video){
      if(m.action==='toggle'){if(video.paused)video.play().catch(()=>{});else video.pause()}
      else if(m.action==='seek'&&Number.isFinite(m.value)){video.currentTime=Math.max(0,Math.min(Number.isFinite(video.duration)?video.duration:Infinity,m.value))}
      else if(m.action==='step'){video.pause();video.currentTime=Math.max(0,Math.min(Number.isFinite(video.duration)?video.duration:Infinity,video.currentTime+(m.value<0?-1:1)*frameDelta))}
      else if(m.action==='rate'&&[.25,.5,.75,1,1.25,1.5,2].includes(m.value))video.playbackRate=m.value;
      else if(m.action==='analyze')sendFrame(true);
      state();
    }
  }
  function runtime(m,s,reply){if(m.type==='jtf-stop'){destroy();reply({ok:true})}}
  function destroy(){clearVideo();clearInterval(timer);clearTimeout(resizeTimer);removeEventListener('message',onMessage);removeEventListener('resize',position);removeEventListener('scroll',position);document.removeEventListener('fullscreenchange',position);chrome.runtime.onMessage.removeListener(runtime);iframe?.remove();iframe=null;delete globalThis.__jtfHost}
  globalThis.__jtfHost={show(){visible=true;position();pick()},destroy};
  make();addEventListener('message',onMessage);addEventListener('resize',position);addEventListener('scroll',position,{passive:true});document.addEventListener('fullscreenchange',position);chrome.runtime.onMessage.addListener(runtime);
  pick();timer=setInterval(()=>{pick();state();if(video&&!video.requestVideoFrameCallback)sendFrame(!video.paused)},500);
})();
