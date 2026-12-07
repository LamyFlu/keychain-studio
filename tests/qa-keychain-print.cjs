const {chromium} = require('playwright');
const assert = require('node:assert/strict');

(async () => {
  const browser = await chromium.launch({channel:'msedge', headless:true});
  try {
    const page = await browser.newPage({viewport:{width:1600,height:1000},acceptDownloads:true});
    await page.goto('http://127.0.0.1:4318/keychain/index.html');
    await page.waitForFunction(() => document.querySelector('#status').textContent === '已就緒');
    const set = async (id,value) => {
      await page.locator(id).fill(value);
      await page.locator(id).press('Tab');
    };
    await set('#base-thickness','5');
    await set('#inlay-depth','1.2');
    await set('#inlay-depth','5');
    assert.equal(await page.locator('#inlay-depth').inputValue(),'1.2');
    await page.locator('[data-side-mode=double]').click();
    await set('#raised-height','0.7');
    assert.match(await page.locator('#thickness').textContent(),/5\.7 mm/);
    const result = await page.evaluate(async () => {
      const {printOutlines,exportModel} = await import('./model.js');
      const {unzipSync,strFromU8} = await import('./vendor/fflate.js');
      const p = JSON.parse(localStorage.getItem('block-studio-keychain-v1'));
      const box = {text:'I',font:'test',align:'left',fontSize:8,width:5,x:0,y:0,expand:0};
      const font = {getAdvanceWidth:()=>4,getPath:()=>({commands:[
        {type:'M',x:0,y:0},{type:'L',x:4,y:0},
        {type:'L',x:4,y:0.12},{type:'L',x:0,y:0.12},{type:'Z'}
      ]})};
      const span = target => {
        const ys = printOutlines(box,font,target).flat(2).map(([,y])=>y);
        return Math.max(...ys)-Math.min(...ys);
      };
      const plain = span(0);
      const reinforced = span(p.strokeTarget);
      p.front = [{...box,color:'#FF0000'}];
      p.back = [{...box,color:'#0000FF'}];
      const zBounds = project => {
        const archive = unzipSync(exportModel(project,{test:font}));
        const xml = new DOMParser().parseFromString(strFromU8(archive['3D/Objects/object_1.model']),'application/xml');
        return Object.fromEntries([...xml.querySelectorAll('object')].filter(obj=>obj.querySelector('mesh')).map(obj=>{
          const z = [...obj.querySelectorAll('vertex')].map(v=>Number(v.getAttribute('z')));
          return [obj.getAttribute('name'),[Math.min(...z),Math.max(...z)]];
        }));
      };
      return {plain,reinforced,double:zBounds(p),inlay:zBounds({...p,mode:'single',textMode:'inlay'})};
    });
    assert.ok(Math.abs(result.plain-0.12)<0.001);
    assert.ok(result.reinforced>=0.42);
    assert.deepEqual(result.double['底板'],[0,5]);
    assert.deepEqual(result.double['文字 #FF0000'],[5,5.7]);
    assert.deepEqual(result.double['文字 #0000FF'],[0,1.2]);
    assert.deepEqual(result.inlay['文字 #FF0000'],[3.8,5]);
    console.log('PASS: custom 3MF thickness, protected inset floor, optional thin-stroke reinforcement',result);
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode=1; });
