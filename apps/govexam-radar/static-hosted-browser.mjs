import assert from "node:assert/strict";
import {chromium} from "playwright";
const mode=process.env.RELEASE_MODE||"preview";assert.ok(["preview","production"].includes(mode));
const origin=mode==="production"?"https://globalgov-static.pages.dev":"https://zero-cost-preview.globalgov-static.pages.dev";
const browser=await chromium.launch({headless:true});
try{
 const context=await browser.newContext({viewport:{width:390,height:844}});
 const page=await context.newPage();const requests=[];page.on("request",r=>requests.push(r.url()));
 await page.goto(origin+"/",{waitUntil:"domcontentloaded"});
 await page.getByRole("button",{name:"Search",exact:true}).click();
 await page.locator("#results article a").first().waitFor({timeout:60000});
 await page.locator("#results article a").first().click();
 await page.getByRole("link",{name:/Read the official recruitment notice \/ apply|View official recruitment record/}).waitFor({timeout:30000});
 assert.match(await page.locator("#observed").textContent(),/Last observed:/);
 assert.ok(requests.every(x=>new URL(x).origin===origin&&!new URL(x).pathname.startsWith("/api/")));
 const direct=page.url();await context.close();
 const noJs=await browser.newContext({javaScriptEnabled:false});const p=await noJs.newPage();
 await p.goto(direct);assert.equal(await p.locator("[data-job-id]").isVisible(),false);
 await noJs.close();console.log(JSON.stringify({hostedMobileSearch:true,officialLink:true,noJsFailClosed:true}));
}finally{await browser.close();}
