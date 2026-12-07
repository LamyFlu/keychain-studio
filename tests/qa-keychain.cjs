const {chromium}=require('playwright');
const assert=require('node:assert/strict');
(async()=>{
 const browser=await chromium.launch({channel:'msedge',headless:true});
 const page=await browser.newPage({viewport:{width:1600,height:1000},acceptDownloads:true});const errors=[];
 page.on('pageerror',e=>errors.push(e.message));
 await page.goto('http://127.0.0.1:4318/keychain/index.html');
 await page.waitForFunction(()=>document.querySelector('#status').textContent==='已就緒',{timeout:90000});
 assert.equal(await page.locator('.canvas').count(),1);
 await page.screenshot({path:'keychain-preview.png'});
 let dl=page.waitForEvent('download');await page.locator('#export').click();let first=await Promise.race([dl,page.waitForSelector('#warning:not([hidden])').then(()=>null)]);if(!first)throw Error(await page.locator('#warning').textContent());await first.saveAs('keychain-test-inlay.3mf');
 await page.locator('[data-side-mode=double]').click();assert.equal(await page.locator('.canvas').count(),2);
 await page.locator('.canvas').nth(1).click({position:{x:10,y:10}});await page.locator('#add-text').click();await page.locator('#text').fill('Hello\n世界');
 await page.locator('[data-align=right]').click();assert.equal(await page.locator('#text').inputValue(),'Hello\n世界');
 dl=page.waitForEvent('download');await page.locator('#export').click();let second=await Promise.race([dl,page.waitForSelector('#warning:not([hidden])').then(()=>null)]);if(!second)throw Error(await page.locator('#warning').textContent());await second.saveAs('keychain-test-double.3mf');
 await page.screenshot({path:'keychain-double-preview.png'});
 assert.deepEqual(errors,[]);console.log('PASS: Chinese font, single inlay, dual side, multiline alignment and 3MF export');await browser.close();
})().catch(e=>{console.error(e);process.exit(1)});
