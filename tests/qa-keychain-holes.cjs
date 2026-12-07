const {chromium}=require('playwright');
const assert=require('node:assert/strict');
(async()=>{
 const browser=await chromium.launch({channel:'msedge',headless:true});
 try{
 const page=await browser.newPage({viewport:{width:1600,height:1100},acceptDownloads:true});
 const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.goto('http://127.0.0.1:4318/keychain/index.html');
 await page.waitForFunction(()=>document.querySelector('#status').textContent==='已就緒',null,{timeout:90000});
 const state=()=>page.evaluate(()=>JSON.parse(localStorage.getItem('block-studio-keychain-v1')));
 await page.locator('#add-hole').click();await page.locator('#add-hole').click();
 assert.equal(await page.locator('.hole').count(),3);
 await page.locator('#hole-layout').selectOption('edge');
 await page.locator('#hole-distribution').selectOption('angle');
 await page.locator('#hole-spacing').fill('45');await page.locator('#hole-spacing').press('Tab');
 await page.locator('[data-side-mode=double]').click();
 assert.equal(await page.locator('.hole').count(),6);
 assert.equal(await page.locator('.coordinate-axes').count(),2);
 let p=await state();assert.equal(p.holes.length,3);assert.equal(p.holeGroup.spacing,45);
 const mirror=await page.locator('.canvas').evaluateAll(s=>s.map(svg=>[...svg.querySelectorAll('.hole')].map(h=>[+h.getAttribute('cx'),+h.getAttribute('cy')])));
 mirror[0].forEach(([x,y],i)=>{assert.equal(x,-mirror[1][i][0]);assert.equal(y,mirror[1][i][1]);});
 // Drag a hole rotates every hole while snapping the group's middle hole to Y.
 const hole=page.locator('.canvas').first().locator('.hole').nth(1);
 const box=await hole.boundingBox();const svg=page.locator('.canvas').first();
 const pt=await svg.evaluate(svg=>{const p=svg.createSVGPoint();p.x=.3;p.y=-11;const q=p.matrixTransform(svg.getScreenCTM());return {x:q.x,y:q.y};});
 await page.mouse.move(box.x+box.width/2,box.y+box.height/2);await page.mouse.down();await page.mouse.move(pt.x,pt.y,{steps:8});await page.mouse.up();
 p=await state();assert.ok(Math.abs(p.holes[1].x)<.02);assert.ok(p.holes[1].y<0);
 await page.locator('#add-hole').click();assert.equal((await state()).holes.length,4);
 await page.locator('#remove-hole').click();assert.equal((await state()).holes.length,3);
 await page.locator('#remove-hole').click();assert.equal((await state()).holeGroup.mode,'edge');
 await page.locator('#remove-hole').click();assert.equal((await state()).holeGroup.mode,'free');
 await page.locator('#add-hole').click();
 await page.locator('#add-hole').click();await page.locator('#hole-layout').selectOption('edge');
 const saved=await state();
 const dl=page.waitForEvent('download');await page.locator('#save').click();
 const download=await dl;const fs=require('node:fs');
 const json=JSON.parse(fs.readFileSync(await download.path(),'utf8'));assert.equal(json.holes.length,3);
 await page.locator('#file').setInputFiles({name:'multi.block.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(json))});
 assert.equal((await state()).holes.length,3);
 const result=await page.evaluate(async()=>{
  const h=await import('./holes.js'),m=await import('./model.js');
  const {unzipSync,strFromU8}=await import('./vendor/fflate.js');
  const p=JSON.parse(localStorage.getItem('block-studio-keychain-v1'));p.front=[];p.back=[];
  const checks=[];
  for(const shape of ['oval','circle','rectangle','rounded']){
    p.shape=shape;if(shape==='circle')p.height=p.width;
    for(const n of [3,4,5,6]){
      p.holes=Array.from({length:n},()=>({x:0,y:0,diameter:3,wall:1.5}));
      p.holeGroup={mode:'edge',angle:178,spacing:40};h.constrainHoles(p);
      for(const angle of [2,88,178,268]){
        h.rotateHoles(p,angle);const a=h.groupAnchor(p.holes);
        if(Math.min(Math.abs(a[0]),Math.abs(a[1]))>.01)throw Error('anchor failed '+shape+' '+n+' '+a);
        const xml=strFromU8(unzipSync(m.exportModel(p,{}))['3D/Objects/object_1.model']);
        // Closed connected plate with N through-holes: Euler characteristic = 2 - 2N.
        const doc=new DOMParser().parseFromString(xml,'application/xml');
        const mesh=doc.querySelector('mesh'),v=mesh.querySelectorAll('vertex').length;
        const faces=[...mesh.querySelectorAll('triangle')].map(t=>['v1','v2','v3'].map(k=>+t.getAttribute(k)));
        const edges=new Map();for(const t of faces)for(let j=0;j<3;j++){const e=[t[j],t[(j+1)%3]].sort((a,b)=>a-b).join(',');edges.set(e,(edges.get(e)||0)+1);}
        if([...edges.values()].some(n=>n!==2))throw Error('open mesh');
        if(v-edges.size+faces.length!==2-2*n)throw Error('missing holes');
      }
      checks.push(shape+':'+n);
    }
  }
  const old={hole:{x:-10,y:0,diameter:4,wall:2}};h.ensureHoles(old);
  return {checks,legacy:old.holes.length};
 });
 assert.equal(result.checks.length,16);assert.equal(result.legacy,1);
 await page.screenshot({path:'keychain-multihole-preview.png',fullPage:true});
 assert.deepEqual(errors,[]);
 console.log('PASS: add/delete, mirrored previews, pointer rotation, odd/even axis snapping; 64 closed 3MF meshes across 4 shapes and 3–6 holes; legacy migration');
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exit(1)});
