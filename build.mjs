// Dependency-free build of the classic worker and standalone HTML.
import {readFileSync,writeFileSync} from 'node:fs';
const read=p=>readFileSync(new URL(p,import.meta.url),'utf8');
const write=(p,s)=>writeFileSync(new URL(p,import.meta.url),s);
const strip=s=>s.replace(/^import .*?;\s*$/gm,'').replace(/^export /gm,'');
const worker=['geometry.js','detector.js','worker-entry.js'].map(p=>strip(read(p))).join('\n');
write('detector-worker.js',worker);
let html=read('index.html');const css=read('style.css');
const js=['geometry.js','detection-client.js','render.js','app.js'].map(name=>strip(read(name)).replace('const embeddedWorker = null; // BUILD_WORKER',()=>`const embeddedWorker = ${JSON.stringify(worker)};`)).join('\n');
if(/<\/script/i.test(js))throw Error('Unexpected script closing tag');
html=html.replace('<link rel="stylesheet" href="style.css">',()=>`<style>\n${css}\n</style>`).replace('<script type="module" src="app.js?v=0.1.1"></script>',()=>`<script type="module">\n${js}\n</script>`);
write('jumbotron.html',html);
