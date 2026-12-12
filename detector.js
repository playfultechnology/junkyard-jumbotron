import {ordered,validQuad,decodeMarker,area} from './geometry.js';
const CV_URL='https://docs.opencv.org/4.10.0/opencv.js';
// Runs only inside the optional classic worker. The controller enforces a deadline.
async function loadCV(){
  if(!globalThis.cv)importScripts(CV_URL);
  const c=globalThis.cv;
  if(!c)throw Error('OpenCV unavailable');
  if(typeof c.then==='function'){
    // Some Emscripten builds expose a thenable Module that resolves to itself.
    const {value}=await new Promise((resolve,reject)=>{c.then(value=>resolve({value}),reject)});
    if(value?.Mat)return {cv:value};
  }else if(!c.Mat){await new Promise(resolve=>{c.onRuntimeInitialized=resolve});}
  const ready=c;
  if(!ready?.Mat)throw Error('OpenCV did not initialise');
  return {cv:ready};
}
function cvQuads(cv,rgba,w,h){
  let src,gray,bin;const out=[];
  try{src=new cv.Mat(h,w,cv.CV_8UC4);src.data.set(rgba);gray=new cv.Mat();bin=new cv.Mat();
    cv.cvtColor(src,gray,cv.COLOR_RGBA2GRAY);
    for(let mode=0;mode<2;mode++){
      if(mode===0)cv.threshold(gray,bin,0,255,cv.THRESH_BINARY_INV|cv.THRESH_OTSU);
      else cv.adaptiveThreshold(gray,bin,255,cv.ADAPTIVE_THRESH_GAUSSIAN_C,cv.THRESH_BINARY_INV,31,7);
      const cs=new cv.MatVector(),hier=new cv.Mat();
      try{cv.findContours(bin,cs,hier,cv.RETR_LIST,cv.CHAIN_APPROX_SIMPLE);for(let i=0;i<cs.size();i++){
        const c=cs.get(i),p=new cv.Mat();try{if(Math.abs(cv.contourArea(c))<100)continue;cv.approxPolyDP(c,p,.025*cv.arcLength(c,true),true);if(p.rows===4&&cv.isContourConvex(p))out.push(ordered(Array.from({length:4},(_,j)=>[p.data32S[j*2],p.data32S[j*2+1]])))}finally{c.delete();p.delete()}
      }}finally{cs.delete();hier.delete()}
    }
  }finally{src?.delete();gray?.delete();bin?.delete()}
  return out;
}
function hull(points){const p=points.sort((a,b)=>a[0]-b[0]||a[1]-b[1]);const cross=(a,b,c)=>(b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0]);const half=ps=>{const h=[];for(const v of ps){while(h.length>1&&cross(h.at(-2),h.at(-1),v)<=0)h.pop();h.push(v)}return h};return half(p).slice(0,-1).concat(half(p.slice().reverse()).slice(0,-1))}
// Reuse typed arrays. The convex hull of a component needs only its left/right
// extrema on each occupied row, not a heap allocation for every boundary pixel.
function fallbackQuads(gray,w,h,visit,progress){
  const seen=new Uint8Array(w*h),queue=new Int32Array(w*h),left=new Int32Array(h),right=new Int32Array(h),rows=new Int32Array(h);
  for(const threshold of [75,125,175]){
    progress?.(`Scanning markers (threshold ${threshold})…`);seen.fill(0);left.fill(-1);
    for(let i=0;i<gray.length;i++){
      if(seen[i]||gray[i]>threshold)continue;
      let n=1,k=0,rc=0,minX=w,maxX=-1,minY=h,maxY=-1;queue[0]=i;seen[i]=1;
      while(k<n){const p=queue[k++],x=p%w,y=(p/w)|0;
        if(left[y]===-1){left[y]=right[y]=x;rows[rc++]=y}else{if(x<left[y])left[y]=x;if(x>right[y])right[y]=x}
        if(x<minX)minX=x;if(x>maxX)maxX=x;if(y<minY)minY=y;if(y>maxY)maxY=y;
        let v=p-1;if(x>0&&!seen[v]&&gray[v]<=threshold){seen[v]=1;queue[n++]=v}
        v=p+1;if(x<w-1&&!seen[v]&&gray[v]<=threshold){seen[v]=1;queue[n++]=v}
        v=p-w;if(y>0&&!seen[v]&&gray[v]<=threshold){seen[v]=1;queue[n++]=v}
        v=p+w;if(y<h-1&&!seen[v]&&gray[v]<=threshold){seen[v]=1;queue[n++]=v}
      }
      const usable=n>=65&&n<=w*h*.75&&maxX-minX>=14&&maxY-minY>=14;
      const edge=[];for(let j=0;j<rc;j++){const y=rows[j];if(usable){edge.push([left[y],y]);if(right[y]!==left[y])edge.push([right[y],y])}left[y]=-1}
      if(!usable)continue;
      let q=hull(edge);while(q.length>4){let j=0,min=Infinity;for(let a=0;a<q.length;a++){const v=Math.abs(area([q[(a+q.length-1)%q.length],q[a],q[(a+1)%q.length]]));if(v<min){min=v;j=a}}q.splice(j,1)}
      if(q.length===4&&visit(ordered(q)))return;
    }
  }
}
export async function detectPixels(rgba,w,h,known,{opencv=false,progress,partial}={}){
  if(!Number.isInteger(w)||!Number.isInteger(h)||w<1||h<1||w*h>1440000||rgba.length!==w*h*4)throw Error('Invalid or oversized detection image');
  const gray=new Uint8Array(w*h);for(let i=0;i<gray.length;i++)gray[i]=.299*rgba[i*4]+.587*rgba[i*4+1]+.114*rgba[i*4+2];
  const sample=(x,y)=>gray[Math.max(0,Math.min(h-1,Math.round(y)))*w+Math.max(0,Math.min(w-1,Math.round(x)))];
  const found=new Map();let engine='JavaScript',warning='';
  function scan(q){if(validQuad(q)&&area(q)>=100)try{const d=decodeMarker(sample,q,known);if(d&&(!found.has(d.id)||area(d.quad)>area(found.get(d.id).quad)))found.set(d.id,d)}catch{}return found.size===known.size}
  if(known.size)fallbackQuads(gray,w,h,scan,progress);
  partial?.({found,engine});
  if(opencv&&found.size<known.size){try{progress?.('Trying optional OpenCV.js…');const {cv}=await loadCV();for(const q of cvQuads(cv,rgba,w,h))if(scan(q))break;engine+=' + OpenCV.js'}catch(e){warning=`OpenCV unavailable: ${e.message||e}`}}
  return {found,engine,warning};
}
// Compatibility wrapper for the existing synthetic-image tests.
export async function detect(canvas,known,options){const {width:w,height:h}=canvas;return detectPixels(canvas.getContext('2d',{willReadFrequently:true}).getImageData(0,0,w,h).data,w,h,known,options)}
