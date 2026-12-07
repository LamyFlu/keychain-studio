const {chromium}=require('playwright');
const assert=require('node:assert/strict');
(async()=>{
 const browser=await chromium.launch({channel:'msedge',headless:true});
 const page=await browser.newPage({viewport:{width:1600,height:1000},acceptDownloads:true});
 await page.goto('http://127.0.0.1:4318/keychain/index.html');
 await page.waitForFunction(()=>document.querySelector('#status').textContent==='已就緒');
 const result=await page.evaluate(async()=>{
  const {exportModel,contours}=await import('./model.js');const {unzipSync,strFromU8}=await import('./vendor/fflate.js');
  const manifold=await (await import('./vendor/manifold.js')).default();manifold.setup();
  const realFont=opentype.parse(await(await fetch('./fonts/NotoSansTC-Medium.ttf')).arrayBuffer());
  const actualContours=contours(realFont.getPath('好',0,0,8));
  const winding=new manifold.CrossSection(actualContours,'NonZero'), parity=new manifold.CrossSection(actualContours,'EvenOdd');
  const realGlyphAreas=[winding.area(),parity.area()];winding.delete();parity.delete();
  const rect=(x,y,w,h)=>[{type:'M',x,y},{type:'L',x:x+w,y},{type:'L',x:x+w,y:y+h},{type:'L',x,y:y+h},{type:'Z'}];
  const font={getAdvanceWidth:()=>4,getPath:(s)=>({commands:[...rect(s==='B'?5:0,0,2,2),...rect(s==='B'?6:1,0,2,2)]})};
  const box=(id,text,color)=>({id,text,color,font:'sans',fontSize:5,width:10,x:0,y:0,align:'left',expand:0,visible:true});
  const p={shape:'rectangle',width:60,height:32,radius:0,mode:'single',textMode:'inlay',baseColor:'#333333',textColor:'#FF0000',hole:{x:-20,y:0,diameter:4,wall:2},front:[box('one','A','#FF0000')],back:[]};
  const summarize=(data)=>{const files=unzipSync(data),xml=new DOMParser().parseFromString(strFromU8(files['3D/Objects/object_1.model']),'application/xml');const objects=[...xml.getElementsByTagName('object')].filter(o=>o.getElementsByTagName('mesh').length);const parts=objects.map(o=>{const vertices=[...o.getElementsByTagName('vertex')].map(v=>['x','y','z'].map(k=>Number(v.getAttribute(k))));let volume=0;for(const t of o.getElementsByTagName('triangle')){const [a,b,c]=['v1','v2','v3'].map(k=>vertices[Number(t.getAttribute(k))]);volume+=(a[0]*(b[1]*c[2]-b[2]*c[1])+a[1]*(b[2]*c[0]-b[0]*c[2])+a[2]*(b[0]*c[1]-b[1]*c[0]))/6;}return {name:o.getAttribute('name'),pindex:Number(o.getAttribute('pindex')),volume:Math.abs(volume)};});return {parts,settings:JSON.parse(strFromU8(files['Metadata/project_settings.config']))};};
  const one=summarize(exportModel(p,{sans:font}));p.front.push(box('two','B','#00FF00'));const two=summarize(exportModel(p,{sans:font}));p.front[1].text='A';const overlap=summarize(exportModel(p,{sans:font}));p.front[1].visible=false;const hidden=summarize(exportModel(p,{sans:font}));return {one,two,overlap,hidden,realGlyphAreas};
 });
 // Two overlapping 2x2 contours in one glyph must be a 3x2 union, not XOR.
 assert.ok(Math.abs(result.one.parts[1].volume-4.8)<0.001,JSON.stringify(result.one));
 // The actual bundled Chinese font contains overlapping contours too.
 assert.ok(result.realGlyphAreas[0]-result.realGlyphAreas[1]>2,JSON.stringify(result.realGlyphAreas));
 assert.deepEqual(result.two.settings.filament_colour,['#333333','#00FF00','#FF0000']);
 assert.equal(result.two.parts.length,3);
 assert.equal(result.overlap.parts.length,2);assert.deepEqual(result.overlap.settings.filament_colour,['#333333','#00FF00']);
 assert.deepEqual(result.hidden.settings.filament_colour,['#333333','#FF0000']);
 await page.locator('#add-text').click();await page.locator('#layer-color').fill('#ff0000');
 assert.equal(await page.locator('.layer').count(),2);await page.locator('.layer').first().locator('[title="隱藏並排除匯出"]').click();
 assert.equal(await page.locator('.layer.muted').count(),1);await page.locator('.layer').first().locator('[title="顯示並匯出"]').click();
 await page.locator('.layer').first().locator('[title="移到下方"]').click();assert.equal(await page.locator('.layer').count(),2);
 console.log('PASS: nonzero Chinese contour regression, multicolor 3MF, overlapping layers, visibility, ordering');await browser.close();
})().catch(e=>{console.error(e);process.exit(1)});
