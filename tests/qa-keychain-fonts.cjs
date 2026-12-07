const {chromium}=require('playwright');
const assert=require('node:assert/strict');
(async()=>{
 const browser=await chromium.launch({channel:'msedge',headless:true});
 const page=await browser.newPage({viewport:{width:1600,height:1100},acceptDownloads:true});
 const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.goto('http://127.0.0.1:4318/keychain/index.html');
 await page.waitForFunction(()=>document.querySelector('#status').textContent==='已就緒',{timeout:90000});
 await page.locator('#text').fill('你好 ABC');
 for(const font of ['sans','sans-bold','serif','serif-bold','wenkai']){
   await page.locator('#font').selectOption(font);
   const box=await page.locator('#box-width').inputValue();assert.ok(Number(box)>10,font);
   const download=page.waitForEvent('download',{timeout:30000});await page.locator('#export').click();
   const file=await Promise.race([download,page.waitForSelector('#warning:not([hidden])',{timeout:30000}).then(()=>null)]);
   if(!file)throw Error(font+': '+await page.locator('#warning').textContent());
   assert.ok((await file.suggestedFilename()).endsWith('.3mf'));
 }
 assert.deepEqual(errors,[]);console.log('PASS: five fonts render Chinese and export 3MF');await browser.close();
})().catch(e=>{console.error(e);process.exit(1)});
