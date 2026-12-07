import {ensureHoles} from './holes.js';
import initManifold from './vendor/manifold.js';
import {zipSync,strToU8} from './vendor/fflate.js';
import bambuProfile from './bambu-profile.js';
import {renderPreviews} from './preview.js';

let kernel;
export async function initKernel(){kernel=await initManifold();kernel.setup();return kernel;}

export const printDefaults = {
  baseThickness: 3.6,
  raisedHeight: 0.4,
  inlayDepth: 0.8,
  strokeTarget: 0.42,
};

export function printSettings(project) {
  const settings = {};
  for (const key of Object.keys(printDefaults)) {
    settings[key] = project[key] === undefined ? printDefaults[key] : project[key];
  }
  const limits = {baseThickness:[0.6,30], raisedHeight:[0.1,10], inlayDepth:[0.1,29.8], strokeTarget:[0,1.2]};
  for (const [key, [min,max]] of Object.entries(limits)) {
    if (!Number.isFinite(settings[key]) || settings[key] < min || settings[key] > max) {
      throw Error('厚度或目標筆畫寬度超出設定範圍。');
    }
  }
  if ((project.mode === 'double' || project.textMode === 'inlay') &&
      settings.inlayDepth > settings.baseThickness - 0.2 + 1e-9) {
    throw Error('嵌字下方至少須保留 0.2 mm 底板。請增加底板厚度或減少嵌字深度。');
  }
  return settings;
}

export function isRaised(project, side) {
  return side === 'front' && (project.mode === 'double' || project.textMode === 'raised');
}
// Curves are split until the chord stays within CURVE_TOLERANCE of the true
// outline (error <= |second difference| / n^2 bound), so large lettering stays
// smooth and small lettering does not carry needless facets.
const CURVE_TOLERANCE = 0.005;
const steps = bend => Math.min(96, Math.max(2, Math.ceil(Math.sqrt(bend / CURVE_TOLERANCE))));
export function contours(path, mirror=false){
  const result=[];let points=[],cur=[0,0],start=[0,0];
  const point=(x,y)=>[mirror?-x:x,-y];
  const close=()=>{if(points.length>2){if(Math.hypot(points[0][0]-points.at(-1)[0],points[0][1]-points.at(-1)[1])<1e-6)points.pop();if(points.length>2)result.push(points);}points=[];};
  for(const c of path.commands){if(c.type==='M'){close();cur=[c.x,c.y];start=cur;points.push(point(...cur));}
    else if(c.type==='L'){cur=[c.x,c.y];points.push(point(...cur));}
    else if(c.type==='Q'){const a=cur,n=steps(Math.hypot(a[0]-2*c.x1+c.x,a[1]-2*c.y1+c.y)/4);for(let i=1;i<=n;i++){let t=i/n,u=1-t;points.push(point(u*u*a[0]+2*u*t*c.x1+t*t*c.x,u*u*a[1]+2*u*t*c.y1+t*t*c.y));}cur=[c.x,c.y];}
    else if(c.type==='C'){const a=cur,n=steps(0.75*Math.max(Math.hypot(a[0]-2*c.x1+c.x2,a[1]-2*c.y1+c.y2),Math.hypot(c.x1-2*c.x2+c.x,c.y1-2*c.y2+c.y)));for(let i=1;i<=n;i++){let t=i/n,u=1-t;points.push(point(u*u*u*a[0]+3*u*u*t*c.x1+3*u*t*t*c.x2+t*t*t*c.x,u*u*u*a[1]+3*u*u*t*c.y1+3*u*t*t*c.y2+t*t*t*c.y));}cur=[c.x,c.y];}
    else if(c.type==='Z'){cur=start;close();}}
  close();return result;
}
export function textPaths(box,font){
  const lines=box.text.split('\n'), paths=[];
  lines.forEach((line,i)=>{const width=font.getAdvanceWidth(line,box.fontSize,{kerning:true});let x=box.x;if(box.align==='center')x+=(box.width-width)/2;if(box.align==='right')x+=box.width-width;
    paths.push(font.getPath(line,x,box.y+box.fontSize*(0.95+i*1.3),box.fontSize,{kerning:true}));});return paths;
}
export function textHeight(box){return Math.max(1,box.text.split('\n').length)*box.fontSize*1.3;}

const outlineCache = new WeakMap();

// A round erosion followed by dilation estimates how much of a stroke can
// be covered by a line of the target width. Allow a little loss at sharp tips.
function needsSupport(section, radius) {
  const core = section.offset(-radius, 'Round', 2, 16);
  try {
    if (core.isEmpty()) return true;
    const printable = core.offset(radius, 'Round', 2, 16);
    try {
      const area = section.area();
      return area - printable.area() > Math.max(0.015, area * 0.04);
    } finally { printable.delete(); }
  } finally { core.delete(); }
}

export function printOutlines(box, font, target) {
  const key = JSON.stringify([box.text, box.fontSize, box.width, box.align, box.expand, target]);
  let cache = outlineCache.get(font);
  if (!cache) outlineCache.set(font, cache = new Map());
  if (cache.has(key)) return cache.get(key);
  const {CrossSection} = kernel;
  const radius = target / 2;
  const outlines = textPaths({...box, x:0, y:0},font).map(path => {
    const polygons = contours(path);
    if (!polygons.length) return [];
    const allocations = [];
    const own = value => (allocations.push(value), value);
    try {
      let section = own(new CrossSection(polygons,'NonZero'));
      if (box.expand > 0) section = own(section.offset(box.expand,'Round',2,16));
      if (radius > 0 && !section.isEmpty()) {
        const components = section.decompose().map(own);
        const reinforced = components.map(component => {
          if (!needsSupport(component,radius)) return component;
          // Bound the change to half the chosen width on each side.
          for (const fraction of [0.25,0.5,0.75,1]) {
            const widened = own(component.offset(radius*fraction,'Round',2,16));
            if (fraction === 1 || !needsSupport(widened,radius)) return widened;
          }
        });
        section = own(CrossSection.union(reinforced));
      }
      return section.toPolygons();
    } finally { for (const object of allocations.reverse()) object.delete(); }
  });
  if (cache.size >= 32) cache.delete(cache.keys().next().value);
  cache.set(key, outlines);
  return outlines;
}
export function boardPoints(p){const w=p.width/2,h=p.height/2;if(p.shape==='rectangle')return [[-w,-h],[w,-h],[w,h],[-w,h]];
 if(p.shape==='circle'||p.shape==='oval'){return Array.from({length:128},(_,i)=>{let t=i*Math.PI*2/128;return [w*Math.cos(t),h*Math.sin(t)];});}
 const r=Math.min(p.radius,w,h),pts=[];for(const [x,y,a] of [[w-r,h-r,0],[-w+r,h-r,90],[-w+r,-h+r,180],[w-r,-h+r,270]])for(let i=0;i<=12;i++){let t=(a+i*90/12)*Math.PI/180;pts.push([x+r*Math.cos(t),y+r*Math.sin(t)]);}return pts;
}
const escape=s=>s.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('"','&quot;').replaceAll('>','&gt;');
export function exportModel(p,fonts){
  if(!kernel)throw Error('幾何核心尚未載入');const {Manifold,CrossSection}=kernel, allocated=[];const own=x=>(allocated.push(x),x);
  const {baseThickness,raisedHeight,inlayDepth,strokeTarget} = printSettings(p);
  try{
    const board=own(new CrossSection([boardPoints(p)],'EvenOdd'));
    let shape=board;
    const holes=ensureHoles(p);
    for(let i=0;i<holes.length;i++){
      const h=holes[i];
      const hole=own(CrossSection.circle(h.diameter/2,64));
      const holeAt=own(hole.translate([h.x,-h.y]));
      const clearance=own(CrossSection.circle(h.diameter/2+h.wall,64));
      const clearanceAt=own(clearance.translate([h.x,-h.y]));
      if(own(clearanceAt.subtract(board)).area()>0.01)
        throw Error('孔 '+(i+1)+' 太靠近邊緣，請將孔位向內移');
      for(let j=0;j<i;j++){
        const other=holes[j];
        if(Math.hypot(h.x-other.x,h.y-other.y)<(h.diameter+other.diameter)/2+Math.max(h.wall,other.wall))
          throw Error('孔 '+(j+1)+' 與孔 '+(i+1)+' 太近，請增加孔距');
      }
      shape=own(shape.subtract(holeAt));
    }
    if(shape.isEmpty())throw Error('穿孔後底板沒有剩餘體積');
    let base=own(shape.extrude(baseThickness));const colorPieces=new Map();
    for(const side of p.mode==='double'?['front','back']:['front']){
      let covered=null;
      // Later layers are drawn on top. Remove their footprint from lower layers
      // so different filaments never overlap in the exported solid.
      for(const b of [...p[side]].reverse()){
        if(b.visible===false||!b.text.trim())continue;
        if(fonts[b.font]?.charToGlyphIndex){for(const ch of b.text){if(!/\s/u.test(ch)&&fonts[b.font].charToGlyphIndex(ch)===0)throw Error('字型不包含字元「'+ch+'」，請更換字型或文字。');}}
        const glyphs=[];
        for(const outlines of printOutlines(b,fonts[b.font],strokeTarget)){
          const polys=outlines.map(polygon=>polygon.map(([x,y])=>[
            side==='back'?-(x+b.x):x+b.x, y-b.y
          ]));
          if(polys.length)glyphs.push(own(new CrossSection(polys,'NonZero')));
        }
        if(!glyphs.length)continue;
        let section=own(CrossSection.union(glyphs));
        const outside=own(section.subtract(shape));
        if(outside.area()>0.01)throw Error((side==='front'?'正面':'反面')+'文字超出底板或碰到孔，請調整文字框、字體大小、加粗量或孔位。');
        if(covered) {const clipped=own(section.subtract(covered));covered=own(CrossSection.union([covered,section]));section=clipped;}
        else covered=section;
        if(section.isEmpty())continue;
        const raised = isRaised(p,side);
        const z = side==='back' ? 0 : raised ? baseThickness : baseThickness-inlayDepth;
        const solid = own(section.extrude(raised ? raisedHeight : inlayDepth));
        const vol = z === 0 ? solid : own(solid.translate([0,0,z]));
        if(!raised)base=own(base.subtract(vol));
        const color=(b.color||p.textColor).toUpperCase();if(!colorPieces.has(color))colorPieces.set(color,[]);colorPieces.get(color).push(vol);
      }
    }
    const colors=[p.baseColor.toUpperCase()];for(const color of colorPieces.keys())if(!colors.includes(color))colors.push(color);
    if(colors.length>16)throw Error('最多支援 16 個不同耗材顏色（含底板）。');
    const meshes=[{name:'底板',color:0,m:base.getMesh()}];
    for(const [color,pieces] of colorPieces){let text=own(Manifold.union(pieces));meshes.push({name:'文字 '+color,color:colors.indexOf(color),m:text.getMesh()});}
    return make3mf(p,meshes,colors);
  }finally{for(const o of allocated.reverse())o.delete();}
}
const xmlHead='<?xml version="1.0" encoding="UTF-8"?>\n';
const coreNs='xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02" xmlns:BambuStudio="http://schemas.bambulab.com/package/2021" xmlns:p="http://schemas.microsoft.com/3dmanufacturing/production/2015/06" requiredextensions="p"';
const uuid=()=>globalThis.crypto?.randomUUID?.()??'xxxxxxxx-xxxx-4xxx-8xxx-xxxxxxxxxxxx'.replace(/x/g,()=>(Math.random()*16|0).toString(16));
const luminance=hex=>{const v=parseInt(hex.slice(1,7),16);return (0.2126*(v>>16&255)+0.7152*(v>>8&255)+0.0722*(v&255))/255;};
// Rough purge estimate per colour change (darker to lighter needs the most).
// Bambu Studio can recalculate these from the flushing volumes dialog.
function flushVolume(from,to){
  if(from===to)return 0;
  const lighter=Math.max(0,luminance(to)-luminance(from));
  return Math.round(Math.min(800,180+520*lighter));
}
// Resize the captured project profile so every per-filament array has exactly
// one slot per exported colour. Slot i reuses captured filament i (or slot 1).
export function projectSettings(colors){
  const d=structuredClone(bambuProfile),F=d.filament_colour.length,N=colors.length;
  const source=i=>i<F?i:0;
  for(const [key,value] of Object.entries(d)){
    if(!Array.isArray(value)||!value.length||key.startsWith('flush_volumes_'))continue;
    if(key==='different_settings_to_system'||key==='inherits_group'){
      d[key]=[value[0],...colors.map((_,i)=>value[1+source(i)]),value.at(-1)];continue;}
    if(value.length%F)continue;
    const k=value.length/F;
    d[key]=colors.flatMap((_,i)=>value.slice(source(i)*k,source(i)*k+k));
  }
  d.filament_self_index=colors.flatMap((_,i)=>Array((d.filament_self_index.length/N)|0).fill(String(i+1)));
  d.filament_colour=[...colors];d.filament_multi_colour=[...colors];
  d.filament_dev_value_count=(bambuProfile.filament_dev_value_count||[]).map(entry=>{
    const [name,counts]=entry.split(':');const list=counts.split(',');return name+':'+colors.map((_,i)=>list[source(i)]).join(',');});
  const nozzles=Math.max(1,Math.round(bambuProfile.flush_volumes_vector.length/F));
  d.flush_volumes_vector=Array(N*nozzles).fill(bambuProfile.flush_volumes_vector[0]);
  d.flush_volumes_matrix=Array.from({length:nozzles},()=>colors.flatMap(from=>colors.map(to=>String(flushVolume(from,to))))).flat();
  return d;
}
export const bambuVersion=bambuProfile.version;
function make3mf(p,parts,colors){
 const n=parts.length,assembly=n+1,app=`BambuStudio-${bambuVersion}`;
 let objects=`${xmlHead}<model unit="millimeter" xml:lang="en-US" ${coreNs}>\n <metadata name="BambuStudio:3mfVersion">1</metadata>\n <resources>\n  <basematerials id="${n+2}">`;
 colors.forEach((c,i)=>objects+=`<base name="Filament ${i+1}" displaycolor="${c}FF"/>`);objects+='</basematerials>\n';
 // Single-sided flush (inlay) text prints face down so the lettering becomes the
 // smooth first layer: rotate 180 degrees about X. Previews still show the front.
 const faceDown=p.mode!=='double'&&p.textMode==='inlay';
 let top=0;for(const {m} of parts)for(let j=2;j<m.vertProperties.length;j+=m.numProp)top=Math.max(top,m.vertProperties[j]);
 const place=(x,y,z)=>faceDown?[x,-y,top-z]:[x,y,z];
 let components='',cfgParts='';
 parts.forEach((part,i)=>{const id=i+1,m=part.m;
  objects+=`  <object id="${id}" p:UUID="${uuid()}" type="model" name="${escape(part.name)}" pid="${n+2}" pindex="${part.color}">\n   <mesh>\n    <vertices>\n`;
  for(let j=0;j<m.vertProperties.length;j+=m.numProp){const [x,y,z]=place(m.vertProperties[j],m.vertProperties[j+1],m.vertProperties[j+2]);objects+=`     <vertex x="${+x.toFixed(5)}" y="${+y.toFixed(5)}" z="${+z.toFixed(5)}"/>\n`;}
  objects+='    </vertices>\n    <triangles>\n';
  for(let j=0;j<m.triVerts.length;j+=3)objects+=`     <triangle v1="${m.triVerts[j]}" v2="${m.triVerts[j+1]}" v3="${m.triVerts[j+2]}"/>\n`;
  objects+='    </triangles>\n   </mesh>\n  </object>\n';
  components+=`    <component p:path="/3D/Objects/object_1.model" objectid="${id}" p:UUID="${uuid()}" transform="1 0 0 0 1 0 0 0 1 0 0 0"/>\n`;
  cfgParts+=`    <part id="${id}" subtype="normal_part">\n      <metadata key="name" value="${escape(part.name)}"/>\n      <metadata key="matrix" value="1 0 0 0 0 1 0 0 0 0 1 0 0 0 0 1"/>\n      <metadata key="extruder" value="${part.color+1}"/>\n    </part>\n`;
 });
 objects+=' </resources>\n <build/>\n</model>\n';
 const [bedW,bedH]=(bambuProfile.printable_area?.[2]||'256x256').split('x').map(Number);
 const center=`${bedW/2} ${bedH/2} 0`;
 const today=new Date().toISOString().slice(0,10);
 const identifyId=1;
 const previews=renderPreviews(parts,colors,{bed:[bedW,bedH],offset:[bedW/2,bedH/2],identifyId,pickMirrorY:faceDown});
 let box=[Infinity,Infinity,-Infinity,-Infinity];
 for(const {m} of parts)for(let j=0;j<m.vertProperties.length;j+=m.numProp){
  const x=m.vertProperties[j]+bedW/2,y=(faceDown?-1:1)*m.vertProperties[j+1]+bedH/2;
  box=[Math.min(box[0],x),Math.min(box[1],y),Math.max(box[2],x),Math.max(box[3],y)];}
 const bedTypes={'Cool Plate':'cool_plate','Engineering Plate':'eng_plate','High Temp Plate':'hot_plate','Textured PEI Plate':'textured_plate','Supertack Plate':'supertack_plate'};
 const plateJson=JSON.stringify({bbox_all:box,bbox_objects:[{area:previews.area,bbox:box,id:identifyId,layer_height:+bambuProfile.layer_height||0.2,name:'Keychain'}],
  bed_type:bedTypes[bambuProfile.curr_bed_type]||'textured_plate',filament_colors:[],filament_ids:[],first_extruder:0,is_seq_print:false,
  nozzle_diameter:+(bambuProfile.nozzle_diameter?.[0])||0.4,version:2});
 const model=`${xmlHead}<model unit="millimeter" xml:lang="en-US" ${coreNs}>\n <metadata name="Application">${app}</metadata>\n <metadata name="BambuStudio:3mfVersion">1</metadata>\n <metadata name="BlockStudio:Generator">Keychain Studio</metadata>\n <metadata name="CreationDate">${today}</metadata>\n <metadata name="ModificationDate">${today}</metadata>\n <metadata name="Title">${escape(p.name||'Keychain')}</metadata>\n <resources>\n  <object id="${assembly}" p:UUID="${uuid()}" type="model">\n   <components>\n${components}   </components>\n  </object>\n </resources>\n <build p:UUID="${uuid()}">\n  <item objectid="${assembly}" p:UUID="${uuid()}" transform="1 0 0 0 1 0 0 0 1 ${center}" printable="1"/>\n </build>\n</model>\n`;
 // Arachne varies line width along a stroke, which keeps thin and tapering
 // glyph strokes filled instead of dropping or gapping them like "classic".
 const cfg=`${xmlHead}<config>\n  <object id="${assembly}">\n    <metadata key="name" value="Keychain"/>\n    <metadata key="extruder" value="1"/>\n    <metadata key="wall_generator" value="arachne"/>\n${cfgParts}  </object>\n  <plate>\n    <metadata key="plater_id" value="1"/>\n    <metadata key="plater_name" value="Keychain"/>\n    <metadata key="locked" value="false"/>\n    <metadata key="thumbnail_file" value="Metadata/plate_1.png"/>\n    <metadata key="thumbnail_no_light_file" value="Metadata/plate_no_light_1.png"/>\n    <metadata key="top_file" value="Metadata/top_1.png"/>\n    <metadata key="pick_file" value="Metadata/pick_1.png"/>\n    <model_instance>\n      <metadata key="object_id" value="${assembly}"/>\n      <metadata key="instance_id" value="0"/>\n      <metadata key="identify_id" value="${identifyId}"/>\n    </model_instance>\n  </plate>\n  <assemble>\n   <assemble_item object_id="${assembly}" instance_id="0" transform="1 0 0 0 1 0 0 0 1 ${center}" offset="0 0 0" />\n  </assemble>\n</config>\n`;
 const content=`${xmlHead}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">\n <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>\n <Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml"/>\n <Default Extension="png" ContentType="image/png"/>\n <Default Extension="gcode" ContentType="text/x.gcode"/>\n</Types>\n`;
 const rels=`${xmlHead}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">\n <Relationship Target="/3D/3dmodel.model" Id="rel-1" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/>\n <Relationship Target="/Metadata/plate_1.png" Id="rel-2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/thumbnail"/>\n <Relationship Target="/Metadata/plate_1.png" Id="rel-4" Type="http://schemas.bambulab.com/package/2021/cover-thumbnail-middle"/>\n <Relationship Target="/Metadata/plate_1_small.png" Id="rel-5" Type="http://schemas.bambulab.com/package/2021/cover-thumbnail-small"/>\n</Relationships>\n`;
 const modelRels=`${xmlHead}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">\n <Relationship Target="/3D/Objects/object_1.model" Id="rel-1" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/>\n</Relationships>\n`;
 const sliceInfo=`${xmlHead}<config>\n  <header>\n    <header_item key="X-BBL-Client-Type" value="slicer"/>\n    <header_item key="X-BBL-Client-Version" value="${bambuVersion}"/>\n  </header>\n</config>\n`;
 const settings=JSON.stringify(projectSettings(colors),null,4);
 return zipSync({
  '[Content_Types].xml':strToU8(content),'_rels/.rels':strToU8(rels),
  '3D/3dmodel.model':strToU8(model),'3D/_rels/3dmodel.model.rels':strToU8(modelRels),
  '3D/Objects/object_1.model':strToU8(objects),
  'Metadata/model_settings.config':strToU8(cfg),'Metadata/project_settings.config':strToU8(settings),
  'Metadata/slice_info.config':strToU8(sliceInfo),'Metadata/plate_1.json':strToU8(plateJson),
  // PNGs are already compressed; store them as-is.
  'Metadata/plate_1.png':[previews.plate,{level:0}],'Metadata/plate_1_small.png':[previews.small,{level:0}],
  'Metadata/plate_no_light_1.png':[previews.noLight,{level:0}],'Metadata/top_1.png':[previews.top,{level:0}],
  'Metadata/pick_1.png':[previews.pick,{level:0}]},{level:6});
}
