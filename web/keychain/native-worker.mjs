import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {createInterface} from 'node:readline';
import {fresh,validate,fitProject} from './project.js';
import {constrainHoles,rotateHoles,groupAnchor} from './holes.js';
import {initKernel,boardPoints,printOutlines,textHeight,exportModel} from './model.js';

const kernel = await initKernel();
const opentype = createRequire(import.meta.url)('./vendor/opentype.min.js');
const fontNames = {
  sans:'NotoSansTC-Medium.ttf', 'sans-bold':'NotoSansTC-Bold.ttf',
  serif:'NotoSerifTC-Medium.ttf', 'serif-bold':'NotoSerifTC-Bold.ttf',
  wenkai:'LXGWWenKaiTC-Regular.ttf',
};
const fonts = Object.fromEntries(Object.entries(fontNames).map(([id,name])=>{
  const buffer=readFileSync(new URL('fonts/'+name,import.meta.url));
  return [id,opentype.parse(buffer.buffer.slice(buffer.byteOffset,buffer.byteOffset+buffer.byteLength))];
}));
let cachedBoardKey, cachedBoard;
function preview(project) {
  const key=JSON.stringify([project.shape,project.width,project.height,project.radius,project.holes]);
  if(key!==cachedBoardKey){
    let section=new kernel.CrossSection([boardPoints(project)],'EvenOdd');
    try {
      for(const h of project.holes){
        const circle=kernel.CrossSection.circle(h.diameter/2,64);
        try {
          const at=circle.translate([h.x,-h.y]);
          try {
            const result=section.subtract(at);
            section.delete();
            section=result;
          } finally { at.delete(); }
        } finally { circle.delete(); }
      }
      const contours=section.toPolygons();
      cachedBoard=mesh(contours);
      cachedBoardKey=key;
    } finally { section.delete(); }
  }
  const side=name=>project[name].map(box=>({
    height:textHeight(box),
    lines:box.visible?printOutlines(box,fonts[box.font],project.strokeTarget).filter(p=>p.length).map(mesh):[],
  }));
  return {project,board:cachedBoard,front:side('front'),back:side('back'),anchor:groupAnchor(project.holes)};
}
function mesh(polygons){
  return {points:polygons.flat(1),triangles:polygons.length?kernel.triangulate(polygons):[]};
}
function handle(request){
  const p=validate(request.op==='fresh'?fresh():request.project);
  if(request.op==='rotate')rotateHoles(p,request.angle);
  if(request.op==='hole'){
    const h=p.holes[request.index];
    const a=p.width/2-h.diameter/2-h.wall-0.025,b=p.height/2-h.diameter/2-h.wall-0.025;
    if(Math.abs(h.x)<0.8)h.x=0;
    if(Math.abs(h.y)<0.8)h.y=0;
    for(const [x,y] of [[-a,0],[a,0],[0,-b],[0,b]]){
      if(Math.hypot(x-h.x,y-h.y)<3){h.x=x;h.y=y;break;}
    }
  }
  constrainHoles(p);
  fitProject(p,fonts);
  if(request.op==='resize'){
    const box=p[request.side][request.index];
    box.x=request.fixed[0]-(request.corner[0]?0:box.width);
    box.y=request.fixed[1]-(request.corner[1]?0:textHeight(box));
  }
  return preview(p);
}
for await(const line of createInterface({input:process.stdin})){
  try {
    const request=JSON.parse(line);
    if(request.op==='export'){
      // Transport the ZIP as bytes represented by a JSON array.
      const project=validate(request.project);
      process.stdout.write(JSON.stringify({ok:Array.from(exportModel(project,fonts))})+'\n');
    }else{
      process.stdout.write(JSON.stringify({ok:handle(request)})+'\n');
    }
  }catch(error){
    process.stdout.write(JSON.stringify({error:error.message})+'\n');
  }
}
