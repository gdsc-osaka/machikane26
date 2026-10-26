import {parseArgs} from 'node:util';import {createPreviewServer} from './server.mjs';
const {values}=parseArgs({options:{port:{type:'string',default:'8793'}}});const port=Number(values.port);if(!Number.isInteger(port)||port<0||port>65535)throw Error('Invalid port');
const server=await createPreviewServer({port});console.log('Adopted preview: '+server.url+' / Ctrl+C to stop');
for(const signal of ['SIGINT','SIGTERM'])process.once(signal,async()=>{await server.close();process.exit(0)});
