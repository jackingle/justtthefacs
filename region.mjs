export const FULL_REGION=[0,0,1,1];
export function validRegion(values){
 const [x,y,w,h]=values.map(Number);
 if(![x,y,w,h].every(Number.isFinite)||x<0||y<0||w<.08||h<.08||x+w>1.000001||y+h>1.000001)throw Error('Region must fit inside the frame, with width and height at least 8%.');
 return [x,y,w,h];
}
export function roiPixels(region,width,height){
 const [x,y,w,h]=validRegion(region);const left=Math.floor(x*width),top=Math.floor(y*height);
 return [left,top,Math.max(1,Math.min(width-left,Math.round(w*width))),Math.max(1,Math.min(height-top,Math.round(h*height)))];
}
export function readRoi(inputs){return validRegion(inputs.map(el=>Number(el.value)/100))}
export function drawRegion(canvas,source,region){
 const w=source.videoWidth||source.width,h=source.videoHeight||source.height;if(!w||!h)return;
 canvas.width=640;canvas.height=Math.max(1,Math.round(640*h/w));
 const ctx=canvas.getContext('2d');ctx.drawImage(source,0,0,canvas.width,canvas.height);
 const [x,y,rw,rh]=roiPixels(region,canvas.width,canvas.height);
 ctx.fillStyle='rgba(0,0,0,.48)';ctx.fillRect(0,0,canvas.width,y);ctx.fillRect(0,y,x,rh);ctx.fillRect(x+rw,y,canvas.width-x-rw,rh);ctx.fillRect(0,y+rh,canvas.width,canvas.height-y-rh);
 ctx.strokeStyle='#b8f56a';ctx.lineWidth=3;ctx.strokeRect(x+1,y+1,Math.max(1,rw-2),Math.max(1,rh-2));
}
export function attachRegionDrag(canvas,onChange){
 let start=null;
 const point=e=>{const r=canvas.getBoundingClientRect();return [Math.max(0,Math.min(1,(e.clientX-r.left)/r.width)),Math.max(0,Math.min(1,(e.clientY-r.top)/r.height))]};
 const update=e=>{const p=point(e);const x=Math.min(start[0],p[0]),y=Math.min(start[1],p[1]),w=Math.abs(start[0]-p[0]),h=Math.abs(start[1]-p[1]);if(w>=.08&&h>=.08)onChange([x,y,w,h]);};
 canvas.addEventListener('pointerdown',e=>{start=point(e);canvas.setPointerCapture(e.pointerId)});
 canvas.addEventListener('pointermove',e=>{if(start)update(e)});
 canvas.addEventListener('pointerup',e=>{if(start)update(e);start=null});
 canvas.addEventListener('pointercancel',()=>start=null);
}
