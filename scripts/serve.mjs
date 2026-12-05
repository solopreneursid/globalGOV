import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { fileURLToPath } from 'node:url';
const types={'.html':'text/html; charset=utf-8','.css':'text/css; charset=utf-8','.mjs':'text/javascript; charset=utf-8','.json':'application/json; charset=utf-8'};
const assets=new Set(['index.html','nyc.html','country-jobs.mjs','style.css','app.mjs','dates.mjs','intelligence.mjs','backup.mjs','pilot.html','pilot.css','pilot-app.mjs','pilot-data.mjs','life-guide.html','life-guide.css','life-guide.mjs','life-data.mjs','life-state.mjs','catalogue.json']);
export function createPreviewServer(siteDirectory) {
  const root=resolve(siteDirectory);
  return createServer(async (req,res)=>{
    if (!['GET','HEAD'].includes(req.method)) {res.writeHead(405,{allow:'GET, HEAD'}).end();return;}
    const path=new URL(req.url,'http://localhost').pathname;
    const name=path==='/' ? 'index.html' : path.slice(1);
    if (!assets.has(name) && !/^details\/[0-9a-f]{64}\.json$/.test(name)) {res.writeHead(404).end('Not found');return;}
    try {
      const body=await readFile(join(root,name)); const ext=name.slice(name.lastIndexOf('.'));
      res.writeHead(200,{'content-type':types[ext],'x-content-type-options':'nosniff','referrer-policy':'no-referrer','x-frame-options':'DENY','cache-control':'no-store','content-security-policy':"default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'"});
      res.end(req.method==='HEAD' ? undefined : body);
    } catch {res.writeHead(404).end('Build the site first.');}
  });
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (process.argv.length > 3) throw new Error('Usage: node scripts/serve.mjs [site-directory]');
  const root=process.argv[2] ? resolve(process.argv[2]) : resolve(import.meta.dirname,'..','dist');
  const port=Number(process.env.PORT || 4173);
  if (!Number.isInteger(port) || port<1 || port>65535) throw new Error('Invalid PORT.');
  createPreviewServer(root).listen(port,'127.0.0.1',()=>console.log(`Preview available at http://127.0.0.1:${port}`));
}
