// Experimental, local blendshape/landmark evidence. Geometry is not a certified AU measurement.
import {deriveAUs} from './analysis.mjs';
const clamp=v=>Math.max(0,Math.min(1,v));
const ramp=(v,a,b)=>clamp((v-a)/(b-a));
const med=a=>[...a].sort((x,y)=>x-y)[Math.floor(a.length/2)];
const q80=a=>[...a].sort((x,y)=>x-y)[Math.floor((a.length-1)*.8)];
export function mouthGeometry(points,width,height){
 const ids=[33,263,1,152,61,291,13,14,0,17,37,82,267,312,84,87,314,317];
 if(!points||!Number.isFinite(width)||!Number.isFinite(height)||width<=0||height<=0||ids.some(i=>!Number.isFinite(points[i]?.x)||!Number.isFinite(points[i]?.y)))return null;
 const p=i=>({x:points[i].x*width,y:points[i].y*height});
 const d=(a,b)=>Math.hypot(p(a).x-p(b).x,p(a).y-p(b).y);
 const left=p(33),right=p(263),nose=p(1),eye=d(33,263),mouth=d(61,291);
 if(eye<20||mouth/eye<.25||mouth/eye>.95)return null;
 const ux=(right.x-left.x)/eye,uy=(right.y-left.y)/eye;
 const vertical=(a,b)=>Math.abs((p(a).x-p(b).x)*(-uy)+(p(a).y-p(b).y)*ux);
 const thickness=(med([vertical(0,13),vertical(37,82),vertical(267,312)])+med([vertical(17,14),vertical(84,87),vertical(314,317)]))/eye;
 const yaw=((nose.x-(left.x+right.x)/2)*ux+(nose.y-(left.y+right.y)/2)*uy)/eye;
 const pitch=vertical(1,152)/eye;
 const gap=vertical(13,14)/mouth;
 if(!Number.isFinite(thickness)||thickness<.002||thickness>.25||Math.abs(yaw)>.28||gap>.75)return null;
 return {thickness,gap,width:mouth/eye,yaw,pitch};
}
export class MouthReference{
 constructor(){this.clear()}
 clear(){this.samples=[];this.locked=null}
 lock(g){if(!g||g.gap>.075)throw Error('Pause on an unobstructed, comfortably closed resting mouth.');this.locked={...g};return this.locked}
 reference(g){
  if(!g)return null;
  const same=x=>Math.abs(x.yaw-g.yaw)<.12&&Math.abs(x.pitch-g.pitch)<.14;
  if(this.locked)return same(this.locked)?{...this.locked,kind:'manual',samples:1}:null;
  const a=this.samples.filter(same);
  if(a.length<10)return null;
  return {thickness:q80(a.map(x=>x.thickness)),width:q80(a.map(x=>x.width)),kind:'adaptive',samples:a.length};
 }
 observe(g,blend){
  if(this.locked||!g||g.gap>.075)return;
  if(Math.max(blend.mouthSmileLeft||0,blend.mouthSmileRight||0,blend.mouthPucker||0,blend.mouthFunnel||0)>.22)return;
  if(Math.max(blend.mouthPressLeft||0,blend.mouthPressRight||0,blend.mouthRollUpper||0,blend.mouthRollLower||0)>.35)return;
  this.samples.push({...g});if(this.samples.length>150)this.samples.shift();
 }
}
export function enhancedAUs(categories,landmarks,width,height,ref){
 const base=deriveAUs(categories),aus={...base.aus},b=base.blendshapes;
 const g=name=>clamp(Number(b[name])||0);
 const meanPair=name=>(g(name+'Left')+g(name+'Right'))/2;
 const geo=mouthGeometry(landmarks,width,height);
 const reference=ref?.reference(geo)||null;
 const evidence={direct:{...base.aus},geometry:geo,reference:reference?{kind:reference.kind,samples:reference.samples,thickness:reference.thickness,width:reference.width}:null,contributions:{}};
 if(geo){
  const closed=1-ramp(geo.gap,.016,.105);
  const other=1-ramp(Math.max(meanPair('mouthSmile'),g('mouthPucker'),g('mouthFunnel')),.20,.65);
  const roll=(g('mouthRollUpper')+g('mouthRollLower'))/2;
  const stretch=meanPair('mouthStretch');
  const press=base.aus[24],mouthClose=g('mouthClose');
  const rollCue=ramp(roll,.07,.42),stretchCue=ramp(stretch,.06,.42),closeCue=ramp(mouthClose,.06,.50),pressCue=ramp(press,.02,.24);
  // Separate corroboration from simple closure. Ordinary closed lips cannot by themselves activate AU23/24.
  const blendPress=closed*other*.60*Math.min(closeCue,Math.max(pressCue,.75*rollCue));
  const blendTight=closed*other*.55*Math.min(rollCue,stretchCue);
  let geomPress=0,geomTight=0;
  if(reference){
   const thin=ramp(1-geo.thickness/Math.max(.005,reference.thickness),.075,.38);
   const narrow=ramp(1-geo.width/Math.max(.12,reference.width),.045,.20);
   geomPress=closed*other*thin*(.25+.75*Math.max(narrow,closeCue,pressCue,.65*rollCue))*.88;
   geomTight=closed*other*thin*Math.max(narrow,stretchCue,.65*rollCue)*.85;
  }
  aus[24]=clamp(Math.max(press,blendPress,geomPress));
  aus[23]=clamp(Math.max(blendTight,geomTight));
  aus[25]=ramp(geo.gap,.025,.25); // lip separation, not an affect label
  aus[28]=closed*roll; // lip-roll/suck proxy, not a full expression rule
  evidence.contributions={24:{blendshape:press,combined:blendPress,geometry:geomPress},23:{combined:blendTight,geometry:geomTight},25:{geometry:aus[25]},28:{blendshape:aus[28]}};
  ref?.observe(geo,b);
 }
 return {aus,asymmetry:base.asymmetry,rawAUs:base.aus,evidence,geometry:geo};
}
// Stable one-pass crop based on the previous detected landmarks, inside the user-selected region.
export function nextFaceCrop(landmarks,source,previous=null){
 if(!Array.isArray(landmarks)||landmarks.length<468)return null;
 const pts=landmarks.slice(0,468).filter(p=>Number.isFinite(p.x)&&Number.isFinite(p.y));
 if(pts.length<450)return null;
 const xs=pts.map(p=>source[0]+p.x*source[2]),ys=pts.map(p=>source[1]+p.y*source[3]);
 const x0=Math.min(...xs),x1=Math.max(...xs),y0=Math.min(...ys),y1=Math.max(...ys);
 const w=x1-x0,h=y1-y0;if(w<.02||h<.035||w>1.1||h>1.1)return null;
 const cx=(x0+x1)/2,cy=(y0+y1)/2;
 const cw=Math.min(1,Math.max(.22,w*2.1)),ch=Math.min(1,Math.max(.25,h*1.9));
 const target=[Math.max(0,Math.min(1-cw,cx-cw/2)),Math.max(0,Math.min(1-ch,cy-ch/2)),cw,ch];
 // Avoid jitter when the complete face is comfortably inside the previous crop.
 if(previous&&x0>previous[0]+previous[2]*.12&&x1<previous[0]+previous[2]*.88&&y0>previous[1]+previous[3]*.12&&y1<previous[1]+previous[3]*.88&&w<previous[2]*.75&&h<previous[3]*.75)return previous;
 return target;
}
