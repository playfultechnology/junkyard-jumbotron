// Geometry and fiducials. All points use [x,y], image coordinates, clockwise TL,TR,BR,BL.
export const UNIT = [[0,0],[1,0],[1,1],[0,1]];
export function homography(from,to) {
  const a=from.flatMap(([x,y],i)=>{const [u,v]=to[i];return [[x,y,1,0,0,0,-u*x,-u*y,u],[0,0,0,x,y,1,-v*x,-v*y,v]]});
  for(let i=0;i<8;i++) {let k=i;for(let j=i+1;j<8;j++)if(Math.abs(a[j][i])>Math.abs(a[k][i]))k=j;[a[i],a[k]]=[a[k],a[i]];const d=a[i][i];if(Math.abs(d)<1e-10)throw Error('Degenerate quadrilateral');for(let j=i;j<9;j++)a[i][j]/=d;for(let r=0;r<8;r++)if(r!==i){const f=a[r][i];for(let j=i;j<9;j++)a[r][j]-=f*a[i][j]}}
  return [...a.map(r=>r[8]),1];
}
export function project(h,[x,y]) {const w=h[6]*x+h[7]*y+h[8];return [(h[0]*x+h[1]*y+h[2])/w,(h[3]*x+h[4]*y+h[5])/w]}
export function area(q){return q.reduce((s,p,i)=>s+p[0]*q[(i+1)%q.length][1]-p[1]*q[(i+1)%q.length][0],0)/2}
export function validQuad(q){return q.length===4&&q.every(p=>p.every(Number.isFinite))&&area(q)>1e-8&&q.every((p,i)=>{const b=q[(i+1)%4],c=q[(i+2)%4];return (b[0]-p[0])*(c[1]-b[1])-(b[1]-p[1])*(c[0]-b[0])>1e-9})}
export function markerRect(w,h){const s=Math.floor(Math.min(w,h)*.68/8)*8;return [(w-s)/2/w,(h-s)/2/h,s/w,s/h]}
const corners=[[0,0],[5,0],[5,5],[0,5]];
const cells=[];for(let y=0;y<6;y++)for(let x=0;x<6;x++)if(!corners.some(p=>p[0]===x&&p[1]===y))cells.push([x,y]);
function checksum(id){let v=(id^0xA59C)&65535;for(let i=0;i<16;i++)v=(v&1)?((v>>>1)^0xA001):v>>>1;return v&65535}
export function markerBits(id){const m=Array.from({length:8},()=>Array(8).fill(0));m[1][1]=1;const word=(id*65536+checksum(id))>>>0;cells.forEach(([x,y],i)=>m[y+1][x+1]=(word>>>(31-i))&1);return m}
export function drawMarker(ctx,id,rect,w,h){ctx.fillStyle='white';ctx.fillRect(0,0,w,h);const [x,y,s,t]=rect.map((v,i)=>v*(i%2?h:w));const m=markerBits(id);for(let r=0;r<8;r++)for(let c=0;c<8;c++){ctx.fillStyle=m[r][c]?'#fff':'#000';ctx.fillRect(x+c*s/8,y+r*t/8,s/8+.05,t/8+.05)}}
export function decodeMarker(sample,quad,known){const h=homography(UNIT,quad);const values=[];for(let y=0;y<8;y++)for(let x=0;x<8;x++){let v=0;for(const dy of [.3,.5,.7])for(const dx of [.3,.5,.7])v+=sample(...project(h,[(x+dx)/8,(y+dy)/8]));values.push(v/9)}const lo=Math.min(...values),hi=Math.max(...values);if(hi-lo<55)return null;const b=values.map(v=>+(v>(lo+hi)/2));let border=0;for(let y=0;y<8;y++)for(let x=0;x<8;x++)if((x===0||x===7||y===0||y===7)&&b[y*8+x])border++;if(border>2)return null;
 for(let r=0;r<4;r++){const at=(x,y)=>{x++;y++;for(let i=0;i<r;i++)[x,y]=[7-y,x];return b[y*8+x]};if(corners.some(([x,y],i)=>at(x,y)!==+(i===0)))continue;let word=0;for(const [x,y] of cells)word=(word*2+at(x,y))>>>0;const id=word>>>16;if(known.has(id)&&(word&65535)===checksum(id))return {id,quad:quad.map((_,i)=>quad[(i+r)%4])}}
 return null;
}
export function screenQuad(marker,rect){const [x,y,w,h]=rect;const map=homography([[x,y],[x+w,y],[x+w,y+h],[x,y+h]],marker);return UNIT.map(p=>project(map,p))}
export function bounds(quads){const pts=quads.flat();const xs=pts.map(p=>p[0]),ys=pts.map(p=>p[1]);const x=Math.min(...xs),y=Math.min(...ys);return {x,y,w:Math.max(...xs)-x,h:Math.max(...ys)-y}}
export function normaliseQuad(q,b){return q.map(([x,y])=>[(x-b.x)/b.w,(y-b.y)/b.h])}
export function ordered(q){const x=q.reduce((s,p)=>s+p[0],0)/4,y=q.reduce((s,p)=>s+p[1],0)/4;return q.slice().sort((a,b)=>Math.atan2(a[1]-y,a[0]-x)-Math.atan2(b[1]-y,b[0]-x))}
