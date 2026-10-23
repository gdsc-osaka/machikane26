import {fileURLToPath} from 'node:url';
import path from 'node:path';import fs from 'node:fs/promises';
export const toolRoot=fileURLToPath(new URL('./',import.meta.url));
export const previewRoot=fileURLToPath(new URL('../../previews/adopted/',import.meta.url));
export const outputRoot=path.join(toolRoot,'output');
export async function launchBrowser(){
 const {chromium}=await import('playwright');
 return chromium.launch({headless:true,...(process.env.PREVIEW_BROWSER_CHANNEL?{channel:process.env.PREVIEW_BROWSER_CHANNEL}:{}),args:['--disable-background-timer-throttling','--disable-renderer-backgrounding','--enable-unsafe-swiftshader']});
}
export async function localPage(browser,url,viewport={width:1280,height:720}){
 const page=await browser.newPage({viewport,deviceScaleFactor:1}),errors=[];
 await page.route('**/*',route=>{const u=new URL(route.request().url());if(u.origin===new URL(url).origin||u.protocol==='data:')return route.continue();errors.push('External request blocked: '+u.origin);return route.abort()});
 page.on('pageerror',e=>errors.push(e.message));page.on('response',r=>{if(r.status()>=400)errors.push(r.status()+' '+new URL(r.url()).pathname)});
 await page.goto(url,{waitUntil:'networkidle'});return{page,errors};
}
export async function writeJSON(file,data){await fs.mkdir(path.dirname(file),{recursive:true});await fs.writeFile(file,JSON.stringify(data,null,2)+'\n')}
