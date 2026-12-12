// Geometry and fiducials. All points use [x,y], image coordinates, clockwise TL,TR,BR,BL.
const UNIT = [[0,0],[1,0],[1,1],[0,1]];
function homography(from,to) {
  const a=from.flatMap(([x,y],i)=>{const [u,v]=to[i];return [[x,y,1,0,0,0,-u*x,-u*y,u],[0,0,0,x,y,1,-v*x,-v*y,v]]});
  for(let i=0;i<8;i++) {let k=i;for(let j=i+1;j<8;j++)if(Math.abs(a[j][i])>Math.abs(a[k][i]))k=j;[a[i],a[k]]=[a[k],a[i]];const d=a[i][i];if(Math.abs(d)<1e-10)throw Error('Degenerate quadrilateral');for(let j=i;j<9;j++)a[i][j]/=d;for(let r=0;r<8;r++)if(r!==i){const f=a[r][i];for(let j=i;j<9;j++)a[r][j]-=f*a[i][j]}}
  return [...a.map(r=>r[8]),1];
}
function project(h,[x,y]) {const w=h[6]*x+h[7]*y+h[8];return [(h[0]*x+h[1]*y+h[2])/w,(h[3]*x+h[4]*y+h[5])/w]}
function area(q){return q.reduce((s,p,i)=>s+p[0]*q[(i+1)%q.length][1]-p[1]*q[(i+1)%q.length][0],0)/2}
function validQuad(q){return q.length===4&&q.every(p=>p.every(Number.isFinite))&&area(q)>1e-8&&q.every((p,i)=>{const b=q[(i+1)%4],c=q[(i+2)%4];return (b[0]-p[0])*(c[1]-b[1])-(b[1]-p[1])*(c[0]-b[0])>1e-9})}
function markerRect(w,h){const s=Math.floor(Math.min(w,h)*.68/8)*8;return [(w-s)/2/w,(h-s)/2/h,s/w,s/h]}
const corners=[[0,0],[5,0],[5,5],[0,5]];
const cells=[];for(let y=0;y<6;y++)for(let x=0;x<6;x++)if(!corners.some(p=>p[0]===x&&p[1]===y))cells.push([x,y]);
function checksum(id){let v=(id^0xA59C)&65535;for(let i=0;i<16;i++)v=(v&1)?((v>>>1)^0xA001):v>>>1;return v&65535}
function markerBits(id){const m=Array.from({length:8},()=>Array(8).fill(0));m[1][1]=1;const word=(id*65536+checksum(id))>>>0;cells.forEach(([x,y],i)=>m[y+1][x+1]=(word>>>(31-i))&1);return m}
function drawMarker(ctx,id,rect,w,h){ctx.fillStyle='white';ctx.fillRect(0,0,w,h);const [x,y,s,t]=rect.map((v,i)=>v*(i%2?h:w));const m=markerBits(id);for(let r=0;r<8;r++)for(let c=0;c<8;c++){ctx.fillStyle=m[r][c]?'#fff':'#000';ctx.fillRect(x+c*s/8,y+r*t/8,s/8+.05,t/8+.05)}}
function decodeMarker(sample,quad,known){const h=homography(UNIT,quad);const values=[];for(let y=0;y<8;y++)for(let x=0;x<8;x++){let v=0;for(const dy of [.3,.5,.7])for(const dx of [.3,.5,.7])v+=sample(...project(h,[(x+dx)/8,(y+dy)/8]));values.push(v/9)}const lo=Math.min(...values),hi=Math.max(...values);if(hi-lo<55)return null;const b=values.map(v=>+(v>(lo+hi)/2));let border=0;for(let y=0;y<8;y++)for(let x=0;x<8;x++)if((x===0||x===7||y===0||y===7)&&b[y*8+x])border++;if(border>2)return null;
 for(let r=0;r<4;r++){const at=(x,y)=>{x++;y++;for(let i=0;i<r;i++)[x,y]=[7-y,x];return b[y*8+x]};if(corners.some(([x,y],i)=>at(x,y)!==+(i===0)))continue;let word=0;for(const [x,y] of cells)word=(word*2+at(x,y))>>>0;const id=word>>>16;if(known.has(id)&&(word&65535)===checksum(id))return {id,quad:quad.map((_,i)=>quad[(i+r)%4])}}
 return null;
}
function screenQuad(marker,rect){const [x,y,w,h]=rect;const map=homography([[x,y],[x+w,y],[x+w,y+h],[x,y+h]],marker);return UNIT.map(p=>project(map,p))}
function bounds(quads){const pts=quads.flat();const xs=pts.map(p=>p[0]),ys=pts.map(p=>p[1]);const x=Math.min(...xs),y=Math.min(...ys);return {x,y,w:Math.max(...xs)-x,h:Math.max(...ys)-y}}
function normaliseQuad(q,b){return q.map(([x,y])=>[(x-b.x)/b.w,(y-b.y)/b.h])}
function ordered(q){const x=q.reduce((s,p)=>s+p[0],0)/4,y=q.reduce((s,p)=>s+p[1],0)/4;return q.slice().sort((a,b)=>Math.atan2(a[1]-y,a[0]-x)-Math.atan2(b[1]-y,b[0]-x))}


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
async function detectPixels(rgba,w,h,known,{opencv=false,progress,partial}={}){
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
async function detect(canvas,known,options){const {width:w,height:h}=canvas;return detectPixels(canvas.getContext('2d',{willReadFrequently:true}).getImageData(0,0,w,h).data,w,h,known,options)}

// Bundled into a classic worker so the optional OpenCV UMD script can use importScripts.
self.onmessage=async({data:{rgba,w,h,known,opencv}})=>{
  try{
    const result=await detectPixels(rgba,w,h,new Set(known),{
      opencv,progress:message=>self.postMessage({type:'progress',message}),
      partial:result=>self.postMessage({type:'partial',result})
    });
    self.postMessage({type:'done',result});
  }catch(e){self.postMessage({type:'error',message:e.message||String(e)})}
};
