// Run with: set NODE_PATH to your Playwright installation, then node qa.cjs.
const {chromium}=require('playwright');
const assert=require('node:assert/strict');
(async()=>{
 const browser=await chromium.launch({channel:'msedge',headless:true});
 const page=await browser.newPage({viewport:{width:1440,height:1000}});const errors=[];
 page.on('pageerror',e=>errors.push(e.message));
 await page.goto('http://127.0.0.1:4318');
 await page.locator('#new').click();await page.locator('#editor').waitFor({state:'visible'});
 await page.getByRole('button',{name:'方塊',exact:false}).first().click();
 await page.locator('#shapes button').nth(1).click();
 assert.equal(await page.locator('#objects button').count(),2);
 await page.locator('#duplicate').click();assert.equal(await page.locator('#objects button').count(),3);
 await page.locator('#undo').click();assert.equal(await page.locator('#objects button').count(),2);
 await page.locator('#redo').click();assert.equal(await page.locator('#objects button').count(),3);
 await page.locator('#project-name').fill('QA modeling study');await page.locator('#project-name').press('Tab');
 await page.locator('#save').click();await page.waitForFunction(()=>document.querySelector('#dirty').textContent==='已儲存');
 const dl=page.waitForEvent('download');await page.locator('#export').click();assert.ok((await dl).suggestedFilename().endsWith('.3mf'));
 await page.screenshot({path:'preview.png'});
 await page.locator('#home').click();await page.getByText('QA modeling study',{exact:true}).click();
 assert.equal(await page.locator('#objects button').count(),3);
 assert.deepEqual(errors,[]);console.log('PASS: create, add, duplicate, undo/redo, save/reopen, export; no browser exceptions');await browser.close();
})().catch(e=>{console.error(e);process.exit(1)});
