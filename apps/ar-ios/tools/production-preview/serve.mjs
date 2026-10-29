import {fileURLToPath} from'node:url';import{parseArgs}from'node:util';
import{createPreviewServer}from'../adopted-preview/server.mjs';
const{values}=parseArgs({options:{port:{type:'string',default:'8794'}}}),port=Number(values.port);
if(!Number.isInteger(port)||port<0||port>65535)throw Error('Invalid port');
const server=await createPreviewServer({root:fileURLToPath(new URL('../../previews/production/',import.meta.url)),port});
console.log(server.url+'/filter-lab.html');
for(const signal of['SIGINT','SIGTERM'])process.once(signal,async()=>{await server.close();process.exit(0)});
