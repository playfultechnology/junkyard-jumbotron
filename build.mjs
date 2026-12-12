// Dependency-free build: inline CSS and the four ES modules into a single HTML file.
import {readFileSync,writeFileSync} from 'node:fs';
const read=p=>readFileSync(new URL(p,import.meta.url),'utf8');
let html=read('index.html');const css=read('style.css');
const js=['geometry.js','detector.js','render.js','app.js'].map(name=>read(name).replace(/^import .*?;\s*$/gm,'').replace(/^export /gm,'')).join('\n');
if(/<\/script/i.test(js))throw Error('Unexpected script closing tag');
html=html.replace('<link rel="stylesheet" href="style.css">',()=>`<style>\n${css}\n</style>`).replace('<script type="module" src="app.js"></script>',()=>`<script type="module">\n${js}\n</script>`);
writeFileSync(new URL('jumbotron.html',import.meta.url),html);
