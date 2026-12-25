import {readFile,writeFile,mkdir,rm,cp} from 'node:fs/promises';
const assets={};
for(const file of ['index.html','style.css','app.js'])assets[file]=await readFile('client/'+file,'utf8');
await rm('dist',{recursive:true,force:true});
await mkdir('dist/server',{recursive:true});await mkdir('dist/.openai',{recursive:true});
await cp('.openai/hosting.json','dist/.openai/hosting.json');await cp('drizzle','dist/drizzle',{recursive:true});
await writeFile('dist/server/index.js','const ASSETS='+JSON.stringify(assets)+';\n'+await readFile('worker/index.js','utf8'));
console.log('Built Worker with embedded client and schema migration');
