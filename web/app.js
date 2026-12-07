import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { TransformControls } from 'three/addons/controls/TransformControls.js';
const $=id=>document.getElementById(id);
const shapes={box:['▰','方塊'],cylinder:['▥','圓柱'],sphere:['●','球體'],cone:['▲','圓錐']};
let project=null,projectId=null,selected=null,dirty=false,history=[],future=[],restoring=false;
let toastTimer;
function toast(s){$('toast').textContent=s;$('toast').classList.add('show');clearTimeout(toastTimer);toastTimer=setTimeout(()=>$('toast').classList.remove('show'),3500);}
async function api(path,method='GET',data){const r=await fetch(path,{method,headers:data?{'Content-Type':'application/json'}:{},body:data?JSON.stringify(data):undefined});if(!r.ok){const e=await r.json();throw Error(e.error||'操作失敗');}return r;}
function action(fn){return async(...args)=>{try{await fn(...args);}catch(e){toast(e.message);}};}
function mark(){dirty=true;$('dirty').textContent='未儲存';}
function snapshot(){if(!restoring&&project){history.push(JSON.stringify(project));if(history.length>80)history.shift();future=[];}}
function undo(redo=false){const src=redo?future:history,dst=redo?history:future;if(!src.length)return;dst.push(JSON.stringify(project));project=JSON.parse(src.pop());selected=project.objects.find(o=>o.id===selected?.id)||null;mark();rebuild();}
function fresh(name='新建專案'){return {schema_version:1,name,units:'mm',surface_tolerance_mm:0.08,palette:['#E87945','#4BA69D','#E9C46A','#6389D5'],objects:[]};}
async function launch(){const list=await(await api('/api/projects')).json();$('projects').replaceChildren();for(const p of list){const b=document.createElement('button');b.className='project-card';const art=document.createElement('div');art.className='art';art.textContent='▦';const name=document.createElement('b');name.textContent=p.name;const sub=document.createElement('small');sub.textContent=`${p.objects} 個形狀 · 開啟專案 ↗`;b.append(art,name,sub);b.onclick=action(async()=>{open(await(await api('/api/projects/'+p.id)).json(),p.id);});$('projects').append(b);}if(!list.length)$('projects').textContent='尚無專案。建立第一個模型，或匯入 JSON 專案。';}
function open(p,id){project=p;projectId=id;selected=null;history=[];future=[];dirty=false;$('dirty').textContent='已儲存';$('launcher').hidden=true;$('editor').hidden=false;$('editor-actions').hidden=false;rebuild();frame();}
$('new').onclick=action(async()=>{const p=fresh();const {id}=await(await api('/api/projects','POST',p)).json();open(p,id);});
$('home').onclick=action(async()=>{if(dirty&&!confirm('專案尚未儲存。確定返回專案管理？'))return;$('editor').hidden=true;$('editor-actions').hidden=true;$('launcher').hidden=false;await launch();});
$('save').onclick=action(async()=>{await api('/api/projects/'+projectId,'PUT',project);dirty=false;$('dirty').textContent='已儲存';toast('專案已儲存');});
function download(data,name){const url=URL.createObjectURL(data);const a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}
const filename=()=>project.name.replace(/[<>:"/\\|?*\x00-\x1f]/g,'_').slice(0,100)||'model';
$('json').onclick=()=>download(new Blob([JSON.stringify(project,null,2)],{type:'application/json'}),filename()+'.block.json');
$('export').onclick=action(async()=>{const button=$('export');button.disabled=true;button.textContent='產生最佳化網格…';try{const r=await api('/api/export','POST',project);download(await r.blob(),filename()+'.3mf');toast('已匯出彩色 3MF；請在 Bambu Studio 確認耗材對應');}finally{button.disabled=false;button.textContent='匯出彩色 3MF ↗';}});
$('import').onclick=()=>$('file').click();$('file').onchange=action(async()=>{const file=$('file').files[0];if(!file)return;try{const p=JSON.parse(await file.text());const {id}=await(await api('/api/projects','POST',p)).json();open(p,id);}finally{$('file').value='';}});
$('project-name').onchange=()=>{snapshot();project.name=$('project-name').value;mark();};
$('tolerance').onchange=()=>{snapshot();project.surface_tolerance_mm=Number($('tolerance').value);mark();};
$('undo').onclick=()=>undo();$('redo').onclick=()=>undo(true);
for(const [shape,[icon,label]] of Object.entries(shapes)){const b=document.createElement('button');const i=document.createElement('i');i.textContent=icon;b.append(i,label);b.onclick=()=>{snapshot();const o={id:crypto.randomUUID(),name:label,shape,position:[0,0,10],size:[20,20,20],rotation:[0,0,0],filament:project.objects.length%project.palette.length};project.objects.push(o);selected=o;mark();rebuild();};$('shapes').append(b);}

// Model coordinates are millimetres, right-handed Z-up; transforms use XYZ Euler degrees.
THREE.Object3D.DEFAULT_UP.set(0,0,1);
const viewport=$('viewport'),scene=new THREE.Scene();scene.background=new THREE.Color('#eef1eb');
const camera=new THREE.PerspectiveCamera(38,1,0.1,10000);camera.position.set(160,-210,175);
const renderer=new THREE.WebGLRenderer({antialias:true});renderer.setPixelRatio(Math.min(devicePixelRatio,2));viewport.append(renderer.domElement);
const orbit=new OrbitControls(camera,renderer.domElement);orbit.target.set(0,0,8);orbit.mouseButtons={LEFT:THREE.MOUSE.PAN,MIDDLE:THREE.MOUSE.DOLLY,RIGHT:THREE.MOUSE.ROTATE};orbit.enableDamping=true;
const transform=new TransformControls(camera,renderer.domElement);scene.add(transform.getHelper());transform.setTranslationSnap(1);transform.setRotationSnap(THREE.MathUtils.degToRad(5));
let dragging=false;
transform.addEventListener('dragging-changed',e=>{dragging=e.value;orbit.enabled=!dragging;if(dragging)snapshot();else if(selected){const m=meshes.get(selected.id);selected.position=m.position.toArray().map(round);selected.rotation=[m.rotation.x,m.rotation.y,m.rotation.z].map(x=>round(THREE.MathUtils.radToDeg(x)));selected.size=m.scale.toArray().map(x=>Math.max(.1,Math.min(1000,round(Math.abs(x)))));mark();rebuild();}});
const round=x=>Math.round(x*1000)/1000;
scene.add(new THREE.HemisphereLight(0xffffff,0x9ba996,2.4));const light=new THREE.DirectionalLight(0xffffff,2.5);light.position.set(80,-60,150);scene.add(light);
const grid=new THREE.GridHelper(400,40,0xb3c1af,0xd5ddd1);grid.rotation.x=Math.PI/2;grid.position.z=-.06;scene.add(grid);
const axes=new THREE.AxesHelper(25);axes.position.set(-190,-190,0);scene.add(axes);
let meshes=new Map(),selectionBox=null;
function geometry(shape){let g;switch(shape){case'box':g=new THREE.BoxGeometry(1,1,1);break;case'cylinder':g=new THREE.CylinderGeometry(.5,.5,1,64);g.rotateX(Math.PI/2);break;case'cone':g=new THREE.ConeGeometry(.5,1,64);g.rotateX(Math.PI/2);break;default:g=new THREE.SphereGeometry(.5,48,32);}return g;}
function rebuild(){transform.detach();if(selectionBox){scene.remove(selectionBox);selectionBox.dispose();selectionBox=null;}for(const m of meshes.values()){scene.remove(m);m.geometry.dispose();m.material.dispose();}meshes.clear();for(const o of project.objects){const m=new THREE.Mesh(geometry(o.shape),new THREE.MeshStandardMaterial({color:project.palette[o.filament],roughness:.68,metalness:0}));m.position.fromArray(o.position);m.scale.fromArray(o.size);m.rotation.set(...o.rotation.map(THREE.MathUtils.degToRad),'ZYX');m.userData.id=o.id;scene.add(m);meshes.set(o.id,m);}if(selected){const m=meshes.get(selected.id);transform.attach(m);selectionBox=new THREE.BoxHelper(m,0x58745a);scene.add(selectionBox);}renderList();inspect();$('empty').hidden=project.objects.length>0;$('project-name').value=project.name;$('tolerance').value=String(project.surface_tolerance_mm);}
function renderList(){$('objects').replaceChildren();$('count').textContent=project.objects.length;for(const o of project.objects){const b=document.createElement('button');b.className=selected?.id===o.id?'active':'';const s=document.createElement('span');s.className='swatch';s.style.background=project.palette[o.filament];b.append(s,document.createTextNode(o.name));b.onclick=()=>{selected=o;rebuild();};$('objects').append(b);}}
function inspect(){$('inspector').hidden=!selected;$('inspector-empty').hidden=!!selected;$('vectors').replaceChildren();$('palette').replaceChildren();if(!selected)return;$('object-name').value=selected.name;for(const [key,title] of [['position','位置 · mm'],['size','尺寸 · mm'],['rotation','旋轉 · °']]){const label=document.createElement('label');label.textContent=title;const row=document.createElement('div');row.className='vector';for(let i=0;i<3;i++){const l=document.createElement('label');l.textContent=['X','Y','Z'][i];l.className='axis-'+i;const input=document.createElement('input');input.type='number';input.step=key==='rotation'?5:1;input.value=selected[key][i];if(key==='size'){input.min=.1;input.max=1000;}input.onchange=()=>{const v=Number(input.value);const valid=Number.isFinite(v)&&(key==='size'?v>=.1&&v<=1000:Math.abs(v)<=(key==='rotation'?36000:10000));if(!valid){input.value=selected[key][i];toast('數值超出允許範圍');return;}snapshot();selected[key][i]=v;mark();rebuild();};l.append(input);row.append(l);}label.append(row);$('vectors').append(label);}project.palette.forEach((c,i)=>{const input=document.createElement('input');input.type='color';input.value=c;input.title=`色槽 ${i+1}：點選套用；修改顏色會更新同色槽物件`;input.className=selected.filament===i?'active':'';input.onclick=()=>{if(selected.filament!==i){snapshot();selected.filament=i;mark();rebuild();}};input.onchange=()=>{snapshot();project.palette[i]=input.value.toUpperCase();mark();rebuild();};$('palette').append(input);});}
$('object-name').onchange=()=>{if(selected){snapshot();selected.name=$('object-name').value;mark();rebuild();}};
$('duplicate').onclick=()=>{if(!selected)return;snapshot();const o=structuredClone(selected);o.id=crypto.randomUUID();o.name+=' 副本';o.position[0]+=25;project.objects.push(o);selected=o;mark();rebuild();};
function remove(){if(!selected)return;snapshot();project.objects=project.objects.filter(o=>o.id!==selected.id);selected=null;mark();rebuild();}
$('delete').onclick=remove;
$('bed').onclick=()=>{if(!selected)return;snapshot();const box=new THREE.Box3().setFromObject(meshes.get(selected.id));selected.position[2]-=box.min.z;mark();rebuild();};
function frame(){orbit.target.set(0,0,8);camera.position.set(160,-210,175);if(meshes.size){const box=new THREE.Box3();for(const m of meshes.values())box.expandByObject(m);const center=box.getCenter(new THREE.Vector3()),size=box.getSize(new THREE.Vector3());orbit.target.copy(center);camera.position.copy(center).add(new THREE.Vector3(1,-1.4,1.1).normalize().multiplyScalar(Math.max(100,size.length()*1.8)));}orbit.update();}
$('frame').onclick=frame;
document.querySelectorAll('[data-mode]').forEach(b=>b.onclick=()=>setMode(b.dataset.mode));
function setMode(mode){transform.setMode(mode);document.querySelectorAll('[data-mode]').forEach(b=>b.classList.toggle('active',b.dataset.mode===mode));}
let down;
renderer.domElement.addEventListener('pointerdown',e=>{down=[e.clientX,e.clientY];});renderer.domElement.addEventListener('pointerup',e=>{if(e.button!==0||dragging||transform.axis||!down||Math.hypot(e.clientX-down[0],e.clientY-down[1])>4)return;const r=renderer.domElement.getBoundingClientRect(),mouse=new THREE.Vector2((e.clientX-r.left)/r.width*2-1,-(e.clientY-r.top)/r.height*2+1),ray=new THREE.Raycaster();ray.setFromCamera(mouse,camera);const hit=ray.intersectObjects([...meshes.values()])[0];selected=hit?project.objects.find(o=>o.id===hit.object.userData.id):null;rebuild();});
new ResizeObserver(()=>{const w=viewport.clientWidth,h=viewport.clientHeight;if(w&&h){renderer.setSize(w,h);camera.aspect=w/h;camera.updateProjectionMatrix();}}).observe(viewport);
window.addEventListener('keydown',e=>{if(!project||$('editor').hidden||['INPUT','SELECT','TEXTAREA'].includes(document.activeElement.tagName))return;if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='s'){e.preventDefault();$('save').click();return;}if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='z'){e.preventDefault();undo(e.shiftKey);return;}if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='d'){e.preventDefault();$('duplicate').click();return;}if(e.key==='Delete')remove();if(e.key.toLowerCase()==='f')frame();if(e.key.toLowerCase()==='w')setMode('translate');if(e.key.toLowerCase()==='e')setMode('rotate');if(e.key.toLowerCase()==='r')setMode('scale');});
window.addEventListener('beforeunload',e=>{if(dirty){e.preventDefault();e.returnValue='';}});
renderer.setAnimationLoop(()=>{if($('editor').hidden)return;orbit.update();selectionBox?.update();renderer.render(scene,camera);});
action(launch)();
