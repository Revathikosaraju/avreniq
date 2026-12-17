import { createServer } from 'node:http';
import { createReadStream, statSync } from 'node:fs';
import { extname, resolve, sep } from 'node:path';

const root = resolve(process.argv[2] || 'dist/avreniq/browser');
const port = Number(process.argv[3] || 4173);
const mime = {'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.json':'application/json'};
createServer((request,response)=>{
  try {
    const path = decodeURIComponent(new URL(request.url,'http://localhost').pathname);
    const file = resolve(root,'.'+(path==='/'?'/index.html':path));
    if (!file.startsWith(root+sep) || !statSync(file).isFile()) throw Error('Not found');
    response.writeHead(200,{'content-type':mime[extname(file)] || 'application/octet-stream'});
    createReadStream(file).pipe(response);
  } catch {
    response.writeHead(404);
    response.end('Not found');
  }
}).listen(port,'127.0.0.1',()=>console.log('Avreniq preview on http://127.0.0.1:'+port));

