import {fresh,valid,validate,fitBox as fitTextBox,fitProject} from './project.js';
import {constrainHoles,limitHole as clampHole,groupAnchor,rotateHoles} from './holes.js';
import {initKernel,exportModel,printOutlines,printSettings,isRaised,textHeight,boardPoints} from './model.js';
if(window.KEYCHAIN_DESKTOP){document.documentElement.classList.add('desktop-app');document.getElementById('save').textContent='儲存專案';const info=document.querySelector('.inspector-foot p');if(info)info.textContent='專案自動暫存在此電腦。也可以另存 JSON，供日後開啟或交由 AI 修改。';}
const $=id=>document.getElementById(id),svgNS='http://www.w3.org/2000/svg',fonts={};
let p,selected=null,activeSide='front',drag=null,timer,holeIndex=0;
function notice(s){$('toast').textContent=s;$('toast').classList.add('show');clearTimeout(timer);timer=setTimeout(()=>$('toast').classList.remove('show'),4000);}
function remember(){localStorage.setItem('block-studio-keychain-v1',JSON.stringify(p));$('status').textContent='已自動暫存';}
function currentHole(){return p.holes[Math.min(holeIndex,p.holes.length-1)];}
function holeExtents(){const h=currentHole(),m=h.diameter/2+h.wall+0.025;return [p.width/2-m,p.height/2-m];}
function limitHole(x,y){return clampHole(p,currentHole(),x,y);}
function constrain(){constrainHoles(p);holeIndex=Math.min(holeIndex,p.holes.length-1);}
const fitBox=(box,preserve)=>fitTextBox(box,fonts,preserve);
const fitLegacy=project=>fitProject(project,fonts);

function snapHole(x,y,side){
 if(side==='back')x=-x;
 if(Math.abs(x)<.8)x=0;if(Math.abs(y)<.8)y=0;
 [x,y]=limitHole(x,y);
 const [a,b]=holeExtents();
 for(const [ax,ay] of [[-a,0],[a,0],[0,-b],[0,b]])if(Math.hypot(x-ax,y-ay)<3){x=ax;y=ay;break;}
 return limitHole(Math.round(x*100)/100,Math.round(y*100)/100);
}
function svgEl(tag,attrs={},parent){let e=document.createElementNS(svgNS,tag);for(const [k,v] of Object.entries(attrs))e.setAttribute(k,String(v));parent?.append(e);return e;}
function textObject(id=selected){return [...p.front,...p.back].find(t=>t.id===id);}
function panel(side){const wrap=document.createElement('div');wrap.className='panel'+(side===activeSide?' active':'');const head=document.createElement('div');head.className='panel-head';const name=document.createElement('b');name.textContent=side==='front'?'正面':'反面';const badge=document.createElement('span');badge.className='badge';badge.textContent=isRaised(p,side)?'凸出 '+p.raisedHeight+' mm':'壓入 '+p.inlayDepth+' mm';head.append(name,badge);wrap.append(head);const svg=svgEl('svg',{class:'canvas',viewBox:`${-p.width/2-10} ${-p.height/2-10} ${p.width+20} ${p.height+20}`,preserveAspectRatio:'xMidYMid meet'},wrap);svg.dataset.side=side;
 const points=boardPoints(p).map(([x,y])=>`${x},${-y}`).join(' ');svgEl('polygon',{points,fill:p.baseColor,stroke:'#356c5b','stroke-width':'.3'},svg);
 const [a,b]=holeExtents();for(const [x,y] of [[-a,0],[a,0],[0,-b],[0,b]])svgEl('circle',{cx:x,cy:y,r:'.8',fill:'#e8f6df',stroke:'#7ea58a','stroke-width':'.25',class:'anchor'},svg);
 // Full-canvas axes remain visible over the plate; coordinates follow the editor.
 const axes=svgEl('g',{'pointer-events':'none',class:'coordinate-axes'},svg);
 const ex=p.width/2+10,ey=p.height/2+10;
 for(const [x1,y1,x2,y2] of [[-ex,0,ex,0],[0,-ey,0,ey]])
   svgEl('line',{x1,y1,x2,y2,stroke:'#d8ebef','stroke-width':'.22','stroke-dasharray':'1.2 1',opacity:'.85'},axes);
 for(let x=Math.ceil(-ex/10)*10;x<ex;x+=10){svgEl('line',{x1:x,y1:-.6,x2:x,y2:.6,stroke:'#e4f3ef','stroke-width':'.2'},axes);const t=svgEl('text',{x:x+.5,y:2,'font-size':'1.7',fill:'#163e3b'},axes);t.textContent=x;}
 for(let y=Math.ceil(-ey/10)*10;y<ey;y+=10){if(!y)continue;const t=svgEl('text',{x:1,y:y-.5,'font-size':'1.7',fill:'#163e3b'},axes);t.textContent=y;}
 for(const [text,x,y] of [['X → mm',ex-12,-1],['Y ↓',1,-ey+3]]){const t=svgEl('text',{x,y,'font-size':'2',fill:'#163e3b'},axes);t.textContent=text;}
 const mirror=side==='back'?-1:1;
 if(p.holeGroup.mode==='edge'&&p.holes.length>=2){
   const [ax,ay]=groupAnchor(p.holes);
   svgEl('line',{x1:0,y1:0,x2:ax*mirror,y2:ay,stroke:'#ffc477','stroke-width':'.35','stroke-dasharray':'1 1','pointer-events':'none'},svg);
   svgEl('circle',{cx:ax*mirror,cy:ay,r:1,fill:'none',stroke:'#ffce83','stroke-width':'.3','pointer-events':'none'},svg);
 }
 p.holes.forEach((h,i)=>{
   svgEl('circle',{cx:h.x*mirror,cy:h.y,r:h.diameter/2,fill:'#f9fbf7',stroke:i===holeIndex?'#e77a36':'#a99175','stroke-width':i===holeIndex?'.6':'.35',class:'hole','data-drag':'hole','data-hole':i},svg);
   const label=svgEl('text',{x:h.x*mirror,y:h.y+.65,'text-anchor':'middle','font-size':'1.8',fill:'#7b512c','pointer-events':'none'},svg);label.textContent=i+1;
 });
 for(const box of p[side]){if(box.visible===false)continue;const g=svgEl('g',{'data-drag':'text','data-id':box.id,class:'text-box'},svg);const h=textHeight(box);svgEl('rect',{x:box.x,y:box.y,width:box.width,height:h,fill:'transparent',stroke:box.id===selected?'#f5f9e7':'transparent','stroke-dasharray':'.8 .6','stroke-width':'.3'},g);for (const polygons of printOutlines(box,fonts[box.font],p.strokeTarget)) {
   const d = polygons.map(polygon=>polygon.map(([x,y],i)=>
     (i?'L':'M')+(x+box.x).toFixed(4)+' '+(box.y-y).toFixed(4)
   ).join(' ')+' Z').join(' ');
   if(d) svgEl('path',{d,fill:box.color||p.textColor,'fill-rule':'nonzero',class:'text-path'},g);
 }svgEl('rect',{x:box.x,y:box.y,width:box.width,height:h,fill:'transparent'},g);
 if(box.id===selected){for(const [corner,x,y] of [['nw',box.x,box.y],['ne',box.x+box.width,box.y],['sw',box.x,box.y+h],['se',box.x+box.width,box.y+h]])svgEl('rect',{x:x-1.0,y:y-1.0,width:2,height:2,rx:'.3',fill:'#fff',stroke:'#305e49','stroke-width':'.24',class:'resize-handle '+corner,'data-drag':'resize','data-id':box.id,'data-corner':corner},g);}}

 svg.addEventListener('pointerdown',onDown);wrap.addEventListener('pointerdown',()=>{activeSide=side;});return wrap;}
function draw(){if(!p||!fonts.sans||!fonts.serif)return;const panels=$('panels');panels.replaceChildren(panel('front'));if(p.mode==='double')panels.append(panel('back'));panels.classList.toggle('dual',p.mode==='double');document.querySelectorAll('[data-shape]').forEach(x=>x.classList.toggle('active',x.dataset.shape===p.shape));document.querySelectorAll('[data-side-mode]').forEach(x=>x.classList.toggle('active',x.dataset.sideMode===p.mode));for(const [id,val] of Object.entries({width:p.width,height:p.height,radius:p.radius,'base-color':p.baseColor,'text-color':p.textColor,'hole-size':currentHole().diameter,wall:currentHole().wall,'hole-x':Number(currentHole().x.toFixed(2)),'hole-y':Number(currentHole().y.toFixed(2)),'text-mode':p.textMode,'base-thickness':p.baseThickness,'raised-height':p.raisedHeight,'inlay-depth':p.inlayDepth,'stroke-target':p.strokeTarget}))if(document.activeElement!==$(id))$(id).value=val;const chooser=$('hole-select');chooser.replaceChildren(...p.holes.map((_,i)=>new Option('孔 '+(i+1),i)));chooser.value=holeIndex;
 $('hole-distribution').value=p.holeGroup.distribution;$('hole-distance').value=p.holeGroup.distance;
 $('hole-spacing-row').hidden=p.holeGroup.distribution!=='angle';$('hole-distance-row').hidden=p.holeGroup.distribution!=='distance';
 $('hole-layout').value=p.holeGroup.mode;$('hole-angle').value=Number(p.holeGroup.angle.toFixed(2));$('hole-spacing').value=p.holeGroup.spacing;
 $('hole-group-options').hidden=p.holeGroup.mode!=='edge';$('remove-hole').disabled=p.holes.length===1;
 for(const id of ['hole-x','hole-y'])$(id).disabled=p.holeGroup.mode==='edge'&&p.holes.length>=2;
 $('hole-count').textContent=p.holes.length+' 個孔';
 $('radius-row').hidden=p.shape!=='rounded';$('single-mode-row').hidden=p.mode==='double';const raised=isRaised(p,'front');
 const total=raised?p.baseThickness+p.raisedHeight:p.baseThickness;
 $('thickness').textContent='總厚 '+Number(total.toFixed(2))+' mm'+
   (raised&&p.mode!=='double'?'':'，嵌字下方剩 '+Number((p.baseThickness-p.inlayDepth).toFixed(2))+' mm')+'。';
 inspector();}
function inspector(){renderLayers();const b=textObject();$('text-settings').hidden=!b;$('no-selection').hidden=!!b;if(!b)return;for(const [id,val] of Object.entries({text:b.text,font:b.font,'font-size':b.fontSize,'box-width':b.width,'text-x':b.x,'text-y':b.y,'layer-color':b.color,'expand':b.expand}))if(document.activeElement!==$(id))$(id).value=val;document.querySelectorAll('[data-align]').forEach(x=>x.classList.toggle('active',x.dataset.align===b.align));const target=$('align-target'),old=target.value;target.replaceChildren(new Option('底板','board'));for(const item of p[activeSide])if(item.id!==b.id)target.add(new Option(item.text.replaceAll('\n',' / ').slice(0,20)||'空白文字框',item.id));if([...target.options].some(x=>x.value===old))target.value=old;}
let layerDrag=null;
function renderLayers(){
 const list=$('layers');list.replaceChildren();
 for(const side of ['front','back']){
  const disabled=side==='back'&&p.mode!=='double';
  const group=document.createElement('section');group.className='layer-group'+(disabled?' disabled':'');group.dataset.side=side;
  const heading=document.createElement('div');heading.className='layer-group-title';
  const title=document.createElement('b');title.textContent=side==='front'?'正面圖層':'反面圖層';
  const count=document.createElement('span');count.textContent=disabled?'開啟雙面模式':`${p[side].length} 個文字框`;heading.append(title,count);group.append(heading);
  const rows=document.createElement('div');rows.className='layer-rows';
  for(const b of [...p[side]].reverse()){
   const row=document.createElement('div');row.className='layer'+(selected===b.id?' active':'')+(b.visible===false?' muted':'');row.dataset.id=b.id;row.draggable=!disabled;
   row.addEventListener('dragstart',e=>{if(disabled){e.preventDefault();return;}layerDrag={side,id:b.id};e.dataTransfer.effectAllowed='move';e.dataTransfer.setData('text/plain',b.id);row.classList.add('dragging');});
   row.addEventListener('dragend',()=>{layerDrag=null;document.querySelectorAll('.dragging,.drop-before,.drop-after,.drop-target').forEach(el=>el.classList.remove('dragging','drop-before','drop-after','drop-target'));});
   const grip=document.createElement('span');grip.className='layer-grip';grip.textContent='⠿';grip.title='拖曳移動圖層';
   const name=document.createElement('button');name.className='layer-name';name.title='選取文字圖層';name.disabled=disabled;const dot=document.createElement('span');dot.className='layer-dot';dot.style.background=b.color||p.textColor;const label=document.createElement('span');label.textContent=(b.text.trim().replaceAll('\n',' / ')||'空白文字框').slice(0,16);name.append(dot,label);name.onclick=()=>{selected=b.id;activeSide=side;draw();};
   const show=document.createElement('button');show.className='layer-action';show.textContent=b.visible===false?'隱':'顯';show.title=b.visible===false?'顯示並匯出':'隱藏並排除匯出';show.setAttribute('aria-label',show.title);show.disabled=disabled;show.onclick=()=>change(()=>{b.visible=b.visible===false;});
   const up=document.createElement('button');up.className='layer-action';up.textContent='↑';up.title='移到上方';up.disabled=disabled||p[side].indexOf(b)===p[side].length-1;up.onclick=()=>change(()=>{const i=p[side].indexOf(b);[p[side][i],p[side][i+1]]=[p[side][i+1],p[side][i]];});
   const down=document.createElement('button');down.className='layer-action';down.textContent='↓';down.title='移到下方';down.disabled=disabled||p[side].indexOf(b)===0;down.onclick=()=>change(()=>{const i=p[side].indexOf(b);[p[side][i],p[side][i-1]]=[p[side][i-1],p[side][i]];});
   const remove=document.createElement('button');
   remove.className='layer-action layer-delete';remove.textContent='×';
   remove.title='刪除此文字圖層';remove.setAttribute('aria-label','刪除文字圖層：'+label.textContent);
   remove.disabled=disabled;remove.draggable=false;
   remove.onpointerdown=e=>e.stopPropagation();
   remove.onclick=e=>{e.stopPropagation();change(()=>{
    p[side]=p[side].filter(item=>item.id!==b.id);
    if(selected===b.id)selected=null;
   });};
   row.append(grip,name,show,up,down,remove);rows.append(row);
  }
  if(!p[side].length){const empty=document.createElement('div');empty.className='layer-empty';empty.textContent=disabled?'啟用雙面後可加入文字':'拖曳圖層到這裡，或新增文字';rows.append(empty);}
  group.append(rows);
  group.addEventListener('dragover',e=>{if(!layerDrag||disabled)return;e.preventDefault();e.dataTransfer.dropEffect='move';group.classList.add('drop-target');group.querySelectorAll('.drop-before,.drop-after').forEach(el=>el.classList.remove('drop-before','drop-after'));const row=e.target.closest('.layer');if(row&&row.dataset.id!==layerDrag.id){const r=row.getBoundingClientRect();row.classList.add(e.clientY<r.top+r.height/2?'drop-before':'drop-after');}});
  group.addEventListener('dragleave',e=>{if(!group.contains(e.relatedTarget))group.classList.remove('drop-target');});
  group.addEventListener('drop',e=>{if(!layerDrag||disabled)return;e.preventDefault();const source=layerDrag;const row=e.target.closest('.layer');const targetId=row?.dataset.id;if(source.side===side&&source.id===targetId){layerDrag=null;draw();return;}const before=row?e.clientY<row.getBoundingClientRect().top+row.getBoundingClientRect().height/2:true;layerDrag=null;change(()=>{const sourceList=p[source.side],idx=sourceList.findIndex(x=>x.id===source.id);if(idx<0)return;const [item]=sourceList.splice(idx,1);const destination=p[side],target=destination.findIndex(x=>x.id===targetId);destination.splice(target<0?destination.length:target+(before?1:0),0,item);selected=item.id;activeSide=side;});});
  list.append(group);
 }
}
function change(fn){const old=structuredClone(p);try{fn();printSettings(p);constrain();remember();draw();}catch(e){p=old;holeIndex=Math.min(holeIndex,p.holes.length-1);notice(e.message);draw();}}
function numberInput(id,min,max,fn){$(id).onchange=()=>{const value=Number($(id).value);if(!$(id).value.trim()||!valid(value,min,max)){ $(id).blur();notice('數值超出範圍');draw();return;}const old=structuredClone(p);try{fn(value);printSettings(p);constrain();remember();draw();}catch(e){p=old;$(id).blur();notice(e.message);draw();}};}
document.querySelectorAll('[data-shape]').forEach(b=>b.onclick=()=>change(()=>{p.shape=b.dataset.shape;}));document.querySelectorAll('[data-side-mode]').forEach(b=>b.onclick=()=>change(()=>{p.mode=b.dataset.sideMode;if(p.mode==='single'&&activeSide==='back'){activeSide='front';selected=null;}}));
numberInput('base-thickness',0.6,30,value=>p.baseThickness=value);
numberInput('raised-height',0.1,10,value=>p.raisedHeight=value);
numberInput('inlay-depth',0.1,29.8,value=>p.inlayDepth=value);
numberInput('stroke-target',0,1.2,value=>p.strokeTarget=value);
numberInput('width',15,180,v=>{p.width=v;});numberInput('height',15,180,v=>{p.height=v;});numberInput('radius',0,40,v=>p.radius=v);numberInput('hole-size',2,15,v=>currentHole().diameter=v);numberInput('wall',1,8,v=>currentHole().wall=v);numberInput('hole-x',-90,90,v=>currentHole().x=v);numberInput('hole-y',-90,90,v=>currentHole().y=v);
$('hole-select').onchange=()=>{holeIndex=Number($('hole-select').value);draw();};
$('add-hole').onclick=()=>change(()=>{
 if(p.holes.length>=24)throw Error('最多 24 個孔');
 const angle=(-90+(p.holes.length-1)*45)*Math.PI/180;const h={...currentHole(),x:100*Math.cos(angle),y:100*Math.sin(angle)};p.holes.push(h);holeIndex=p.holes.length-1;
 if(p.holeGroup.mode==='edge')p.holeGroup.spacing=Math.min(p.holeGroup.spacing,359/(p.holes.length-1));
});
$('remove-hole').onclick=()=>change(()=>{if(p.holes.length>1){p.holes.splice(holeIndex,1);holeIndex=Math.min(holeIndex,p.holes.length-1);if(p.holes.length<2)p.holeGroup.mode='free';}});
$('hole-layout').onchange=()=>change(()=>{p.holeGroup.mode=$('hole-layout').value;if(p.holeGroup.mode==='edge'&&p.holes.length<2)throw Error('沿外緣孔組需要至少 2 個孔');});
numberInput('hole-angle',-3600,3600,v=>p.holeGroup.angle=v);
numberInput('hole-spacing',1,180,v=>p.holeGroup.spacing=v);
numberInput('hole-distance',2,180,v=>p.holeGroup.distance=v);
$('hole-distribution').onchange=()=>change(()=>p.holeGroup.distribution=$('hole-distribution').value);
for(const [id,key] of [['base-color','baseColor'],['text-color','textColor']])$(id).oninput=()=>change(()=>p[key]=$(id).value.toUpperCase());$('text-mode').onchange=()=>change(()=>p.textMode=$('text-mode').value);
const updateText=(key,value)=>change(()=>{let b=textObject();if(b){b[key]=value;if(key==='text'||key==='font')fitBox(b,'anchor');}});$('text').oninput=()=>updateText('text',$('text').value);$('font').onchange=()=>updateText('font',$('font').value);$('layer-color').oninput=()=>updateText('color',$('layer-color').value.toUpperCase());numberInput('expand',0,0.4,v=>{let b=textObject();b.expand=v;fitBox(b,'anchor');});numberInput('font-size',2,40,v=>{let b=textObject();b.fontSize=v;fitBox(b,'anchor');});numberInput('text-x',-180,180,v=>textObject().x=v);numberInput('text-y',-180,180,v=>textObject().y=v);document.querySelectorAll('[data-align]').forEach(b=>b.onclick=()=>updateText('align',b.dataset.align));
$('add-text').onclick=()=>change(()=>{const side=activeSide==='back'&&p.mode==='double'?'back':'front';let b={id:crypto.randomUUID(),text:'文字',font:'sans',fontSize:7,width:Math.min(38,p.width-8),x:-Math.min(38,p.width-8)/2,y:-5,align:'center',color:p.textColor,expand:0.1,visible:true};fitBox(b,'center');p[side].push(b);selected=b.id;});$('delete-text').onclick=()=>change(()=>{p[activeSide]=p[activeSide].filter(x=>x.id!==selected);selected=null;});$('copy-text').onclick=()=>change(()=>{let b=structuredClone(textObject());b.id=crypto.randomUUID();b.x+=2;b.y+=2;p[activeSide].push(b);selected=b.id;});
document.querySelectorAll('[data-place]').forEach(btn=>btn.onclick=()=>change(()=>{const b=textObject(),other=p[activeSide].find(x=>x.id===$('align-target').value),r=other?{x:other.x,y:other.y,w:other.width,h:textHeight(other)}:{x:-p.width/2,y:-p.height/2,w:p.width,h:p.height},h=textHeight(b);switch(btn.dataset.place){case'left':b.x=r.x;break;case'hcenter':b.x=r.x+(r.w-b.width)/2;break;case'right':b.x=r.x+r.w-b.width;break;case'top':b.y=r.y;break;case'vcenter':b.y=r.y+(r.h-h)/2;break;case'bottom':b.y=r.y+r.h-h;}b.x=Math.round(b.x*10)/10;b.y=Math.round(b.y*10)/10;}));
function coords(svg,e){let a=svg.createSVGPoint();a.x=e.clientX;a.y=e.clientY;const m=svg.getScreenCTM();if(!m)return [0,0];a=a.matrixTransform(m.inverse());return [a.x,a.y];}
function onDown(e){
 if(e.button!==0)return;
 const svg=e.currentTarget,side=svg.dataset.side,target=e.target.closest('[data-drag]');activeSide=side;
 if(!target){selected=null;draw();return;}
 const [x,y]=coords(svg,e),type=target.dataset.drag;if(type==='hole')holeIndex=Number(target.dataset.hole);
 selected=type==='text'||type==='resize'?target.dataset.id:null;
 const box=textObject();
 drag={type,side,id:selected,start:[x,y],origin:type==='text'?[box.x,box.y]:[side==='back'?-currentHole().x:currentHole().x,currentHole().y],svg};
 if(type==='hole'){drag.angle=p.holeGroup.angle;drag.pointerAngle=Math.atan2(y,side==='back'?-x:x)*180/Math.PI;}
 if(type==='resize'){
  const corner=target.dataset.corner,right=corner.includes('e'),bottom=corner.includes('s');
  drag.corner=corner;drag.fontSize=box.fontSize;
  drag.fixed=[right?box.x:box.x+box.width,bottom?box.y:box.y+textHeight(box)];
  drag.vector=[x-drag.fixed[0],y-drag.fixed[1]];
 }
 svg.setPointerCapture(e.pointerId);svg.addEventListener('pointermove',onMove);svg.addEventListener('pointerup',onUp,{once:true});svg.addEventListener('pointercancel',onUp,{once:true});inspector();
}
function onMove(e){
 if(!drag)return;
 const [x,y]=coords(drag.svg,e),nx=drag.origin[0]+x-drag.start[0],ny=drag.origin[1]+y-drag.start[1];
 if(drag.type==='hole'){
   if(p.holeGroup.mode==='edge'&&p.holes.length>=2){
     const angle=Math.atan2(y,drag.side==='back'?-x:x)*180/Math.PI;
     const old=structuredClone(p);try{rotateHoles(p,drag.angle+angle-drag.pointerAngle);}catch{p=old;return;}
   }else [currentHole().x,currentHole().y]=snapHole(nx,ny,drag.side);
 }
 else if(drag.type==='resize'){
  const b=textObject(drag.id);if(!b)return;
  const [vx,vy]=drag.vector,denom=vx*vx+vy*vy;
  const factor=denom?((x-drag.fixed[0])*vx+(y-drag.fixed[1])*vy)/denom:1;
  b.fontSize=Math.round(Math.max(2,Math.min(40,drag.fontSize*factor))*100)/100;
  fitBox(b,'none');
  b.x=drag.corner.includes('e')?drag.fixed[0]:drag.fixed[0]-b.width;
  b.y=drag.corner.includes('s')?drag.fixed[1]:drag.fixed[1]-textHeight(b);
  b.x=Math.round(b.x*1000)/1000;b.y=Math.round(b.y*1000)/1000;
 }else{
  const b=textObject(drag.id);if(!b)return;
  let sx=nx,sy=ny,h=textHeight(b),others=p[drag.side].filter(t=>t.id!==b.id&&t.visible!==false),xs=[-p.width/2,0,p.width/2],ys=[-p.height/2,0,p.height/2];
  for(const o of others){xs.push(o.x,o.x+o.width/2,o.x+o.width);ys.push(o.y,o.y+textHeight(o)/2,o.y+textHeight(o));}
  for(const v of xs)for(const offset of [0,b.width/2,b.width])if(Math.abs(sx+offset-v)<.8)sx=v-offset;
  for(const v of ys)for(const offset of [0,h/2,h])if(Math.abs(sy+offset-v)<.8)sy=v-offset;
  b.x=Math.round(sx*10)/10;b.y=Math.round(sy*10)/10;
 }
 remember();const old=drag.svg;for(const other of document.querySelectorAll('.canvas'))if(other!==old)other.parentElement.replaceWith(panel(other.dataset.side));const holder=old.parentElement,newPanel=panel(drag.side),newSvg=newPanel.querySelector('svg');holder.replaceWith(newPanel);drag.svg=newSvg;newSvg.setPointerCapture(e.pointerId);newSvg.addEventListener('pointermove',onMove);newSvg.addEventListener('pointerup',onUp,{once:true});newSvg.addEventListener('pointercancel',onUp,{once:true});inspector();
}
function onUp(){drag=null;draw();}
function download(data,name,type){let url=URL.createObjectURL(new Blob([data],{type}));let a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),600000);}
$('save').onclick=()=>download(JSON.stringify(p,null,2),'keychain.block.json','application/json');$('open').onclick=()=>$('file').click();$('file').onchange=async()=>{let f=$('file').files[0];if(!f)return;try{let q=validate(JSON.parse(await f.text()));fitLegacy(q);const old=p;p=q;try{constrain();}catch(e){p=old;throw e;}selected=null;activeSide='front';remember();draw();notice('已開啟專案');}catch(e){notice(e.message);}finally{$('file').value='';}};
$('export').onclick=async()=>{let btn=$('export');btn.disabled=true;btn.textContent='產生模型中…';$('warning').hidden=true;await new Promise(r=>setTimeout(r,30));try{validate(p);let data=exportModel(p,fonts);download(data,'keychain.3mf','model/3mf');notice(window.KEYCHAIN_DESKTOP?'請在另存新檔視窗選擇匯出位置。':'3MF 已匯出；開啟切片器後請確認材質與色槽。');}catch(e){$('warning').textContent=e.message;$('warning').hidden=false;notice('無法匯出：'+e.message);console.error(e);}finally{btn.disabled=false;btn.textContent='匯出拓竹相容 3MF ↗';}};
async function start(){try{const fontFiles={'sans':'NotoSansTC-Medium.ttf','sans-bold':'NotoSansTC-Bold.ttf','serif':'NotoSerifTC-Medium.ttf','serif-bold':'NotoSerifTC-Bold.ttf','wenkai':'LXGWWenKaiTC-Regular.ttf'};await Promise.all(Object.entries(fontFiles).map(async ([key,name])=>{let r=await fetch('fonts/'+name);if(!r.ok)throw Error('字型載入失敗：'+name);fonts[key]=opentype.parse(await r.arrayBuffer());}));await initKernel();try{p=validate(JSON.parse(localStorage.getItem('block-studio-keychain-v1')));fitLegacy(p);constrain();}catch{p=fresh();constrain();}fitLegacy(p);selected=p.front[0]?.id;draw();$('status').textContent='已就緒';}catch(e){$('status').textContent='載入失敗';$('warning').hidden=false;$('warning').textContent='載入失敗：'+e.message;console.error(e);}}
start();
