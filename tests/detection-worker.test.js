import test from 'node:test';
import assert from 'node:assert/strict';
import {Worker as NodeWorker} from 'node:worker_threads';
import {readFileSync} from 'node:fs';
import {markerBits} from '../geometry.js';
import {startDetection} from '../detection-client.js';
const bundle=readFileSync(new URL('../detector-worker.js',import.meta.url),'utf8');
function picture(){const w=1200,h=900,rgba=new Uint8ClampedArray(w*h*4);const bits=markerBits(1);for(let y=0;y<h;y++)for(let x=0;x<w;x++){const i=(y*w+x)*4;let v=200;if(x>=420&&x<740&&y>=250&&y<570)v=bits[(y-250)/40|0][(x-420)/40|0]?240:20;rgba[i]=rgba[i+1]=rgba[i+2]=v;rgba[i+3]=255}return {w,h,rgba}}
// Run the actual generated classic worker in a real Node worker thread. The
// bridge supplies browser-style message events; it does not emulate a browser.
function workerRun(input,code=bundle){return new Promise((resolve,reject)=>{
 const worker=new NodeWorker(`const {parentPort}=require('node:worker_threads');global.self=global;self.postMessage=x=>parentPort.postMessage(x);${code}\nparentPort.on('message',data=>self.onmessage({data}));`,{eval:true});
 const timer=setTimeout(()=>{worker.terminate();reject(Error('Worker timeout'))},10000);const messages=[];
 worker.on('message',m=>{messages.push(m);if(m.type==='done'||m.type==='error'){clearTimeout(timer);worker.terminate();resolve(messages)}});worker.on('error',e=>{clearTimeout(timer);worker.terminate();reject(e)});worker.postMessage(input,[input.rgba.buffer]);
})}
test('generated worker detects marker in 1200px camera frame and reports progress',async()=>{const messages=await workerRun({...picture(),known:[1],opencv:false});assert.ok(messages.some(x=>x.type==='progress'));const last=messages.at(-1);assert.equal(last.type,'done');assert.equal(last.result.found.size,1);assert.ok(last.result.found.has(1))});
test('optional OpenCV failure preserves native detection results',async()=>{const messages=await workerRun({...picture(),known:[1,2],opencv:true});const result=messages.at(-1).result;assert.equal(result.found.size,1);assert.match(result.warning,/OpenCV unavailable/)});
const canvas={width:1,height:1,getContext:()=>({getImageData:()=>({data:new Uint8ClampedArray(4)})})};
test('client deadline terminates unresponsive worker and preserves partial results',async()=>{const original=global.Worker;let terminated=false;global.Worker=class{postMessage(){this.onmessage({data:{type:'partial',result:{found:new Map([[1,{}]]),engine:'JavaScript'}}})}terminate(){terminated=true}};try{const r=await startDetection(canvas,new Set([1,2]),{timeout:15}).promise;assert.equal(r.found.size,1);assert.match(r.warning,/timed out/);assert.equal(terminated,true)}finally{global.Worker=original}});
test('cancel terminates worker, rejects and permits a new detection',async()=>{const original=global.Worker;let terminated=0;global.Worker=class{postMessage(){}terminate(){terminated++}};try{const a=startDetection(canvas,new Set([1]));a.cancel();await assert.rejects(a.promise,/cancelled/);const b=startDetection(canvas,new Set([1]));b.cancel();await assert.rejects(b.promise,/cancelled/);assert.equal(terminated,2)}finally{global.Worker=original}});
