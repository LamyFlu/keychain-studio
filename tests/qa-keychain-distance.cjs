const {chromium}=require('playwright');
const assert=require('node:assert/strict');
(async()=>{
 const browser=await chromium.launch({channel:'msedge',headless:true});
 try{
  const page=await browser.newPage({viewport:{width:1600,height:1100}});
  const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.goto('http://127.0.0.1:4318/keychain/index.html');
  await page.waitForFunction(()=>document.querySelector('#status').textContent==='已就緒',null,{timeout:90000});
  assert.equal(await page.locator('[data-shape]').count(),3);
  assert.equal(await page.locator('[data-shape=circle]').count(),0);
  await page.locator('#add-hole').click();
  await page.locator('#hole-layout').selectOption('edge');
  await page.locator('#hole-distribution').selectOption('distance');
  await page.locator('#hole-distance').fill('9');await page.locator('#hole-distance').press('Tab');
  assert.equal(await page.locator('#hole-spacing-row').isVisible(),false);
  const p=await page.evaluate(()=>JSON.parse(localStorage.getItem('block-studio-keychain-v1')));
  assert.equal(p.holeGroup.distance,9);
  for(let i=1;i<2;i++)assert.ok(Math.abs(Math.hypot(p.holes[i].x-p.holes[i-1].x,p.holes[i].y-p.holes[i-1].y)-9)<.001);
  assert.equal(p.holes.length,2);assert.equal(p.holeGroup.mode,'edge');
  const hole=page.locator('.canvas').first().locator('.hole').first();
  const box=await hole.boundingBox();
  const target=await page.locator('.canvas').first().evaluate((svg,hole)=>{const p=svg.createSVGPoint();p.x=-hole.y;p.y=hole.x;const q=p.matrixTransform(svg.getScreenCTM());return {x:q.x,y:q.y};},p.holes[0]);
  await page.mouse.move(box.x+box.width/2,box.y+box.height/2);await page.mouse.down();await page.mouse.move(target.x,target.y,{steps:8});await page.mouse.up();
  const rotated=await page.evaluate(()=>JSON.parse(localStorage.getItem('block-studio-keychain-v1')));
  assert.ok(Math.abs(rotated.holes[0].x+rotated.holes[1].x)<.02);
  assert.ok(Math.abs(Math.hypot(rotated.holes[1].x-rotated.holes[0].x,rotated.holes[1].y-rotated.holes[0].y)-9)<.001);
  const legacy={...rotated,shape:'circle',width:60,height:60,front:[],back:[]};
  await page.locator('#file').setInputFiles({name:'legacy-circle.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(legacy))});
  await page.waitForFunction(()=>{const p=JSON.parse(localStorage.getItem('block-studio-keychain-v1'));return p.shape==='oval'&&p.height===60;});
  assert.equal(await page.locator('[data-shape=oval]').getAttribute('class'),'active');
  const result=await page.evaluate(async()=>{
   const h=await import('./holes.js'),m=await import('./model.js');
   const p=JSON.parse(localStorage.getItem('block-studio-keychain-v1'));p.front=[];p.back=[];
   let maxError=0,checks=0,snapError=0;
   for(const shape of ['oval','circle','rectangle','rounded']){
    p.shape=shape;p.width=60;p.height=shape==='circle'?60:32;
    for(const n of [2,3,4,5,6]){
     p.holes=Array.from({length:n},()=>({x:0,y:0,diameter:3,wall:1.5}));
     p.holeGroup={mode:'edge',angle:180,spacing:30,distribution:'distance',distance:8};
     h.constrainHoles(p);
     for(const angle of [2,40,88,135,178,225,268]){
      h.rotateHoles(p,angle);
      for(let i=1;i<n;i++)maxError=Math.max(maxError,Math.abs(Math.hypot(p.holes[i].x-p.holes[i-1].x,p.holes[i].y-p.holes[i-1].y)-8));
      if([2,88,178,268].includes(angle)){
       const a=h.groupAnchor(p.holes);snapError=Math.max(snapError,Math.min(Math.abs(a[0]),Math.abs(a[1])));
      }
      m.exportModel(p,{});checks++;
     }
    }
   }
   p.holes=Array.from({length:24},()=>({x:0,y:0,diameter:3,wall:1.5}));p.holeGroup.distance=100;
   let rejected=false;try{h.constrainHoles(p);}catch{rejected=true;}
   const legacy={hole:{x:0,y:0,diameter:4,wall:2},holeGroup:{mode:'edge',angle:180,spacing:30}};
   h.ensureHoles(legacy);
   return {maxError,snapError,checks,rejected,legacy:legacy.holeGroup.distribution};
  });
  assert.ok(result.maxError<.001,JSON.stringify(result));assert.ok(result.snapError<.02,JSON.stringify(result));
  assert.equal(result.checks,140);assert.equal(result.rejected,true);assert.equal(result.legacy,'angle');
  await page.locator('#hole-distribution').selectOption('angle');
  assert.equal(await page.locator('#hole-spacing-row').isVisible(),true);
  await page.locator('#hole-distribution').selectOption('distance');
  await page.screenshot({path:'keychain-distance-preview.png',fullPage:true});
  assert.deepEqual(errors,[]);console.log('PASS: two-hole UI rotation, fixed center distances, axis anchors, circle and angle migration, invalid spacing; 140 3MF exports',result);
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exit(1)});
