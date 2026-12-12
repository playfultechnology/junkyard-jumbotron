// The standalone build embeds the same classic worker as a Blob.
const embeddedWorker = null; // BUILD_WORKER
export function startDetection(canvas,known,{opencv=false,progress=()=>{},timeout=25000}={}){
  let worker,url,timer,settle,partial=null,finished=false;
  const cleanup=()=>{clearTimeout(timer);worker?.terminate();if(url)URL.revokeObjectURL(url)};
  const promise=new Promise((resolve,reject)=>{
    settle=(err,result)=>{if(finished)return;finished=true;cleanup();if(err&&partial)resolve({...partial,warning:err.message});else if(err)reject(err);else resolve(result)};
    try{
      if(typeof Worker==='undefined')throw Error('Background detection is unsupported');
      if(embeddedWorker)url=URL.createObjectURL(new Blob([embeddedWorker],{type:'text/javascript'}));
      worker=new Worker(url||new URL('./detector-worker.js',import.meta.url));
      worker.onmessage=({data})=>{
        if(data.type==='progress')progress(data.message);
        else if(data.type==='partial')partial=data.result;
        else if(data.type==='done')settle(null,data.result);
        else if(data.type==='error')settle(Error(data.message));
      };
      worker.onerror=e=>{e.preventDefault?.();settle(Error(e.message||'Detection worker stopped'))};
      worker.onmessageerror=()=>settle(Error('Could not read detection result'));
      timer=setTimeout(()=>settle(Error('Detection timed out; use manual corners or try a closer photo')),timeout);
      const w=canvas.width,h=canvas.height;
      const rgba=canvas.getContext('2d',{willReadFrequently:true}).getImageData(0,0,w,h).data;
      worker.postMessage({rgba,w,h,known:[...known],opencv},[rgba.buffer]);
    }catch(e){settle(e)}
  });
  return {promise,cancel:()=>{partial=null;settle(Error('Detection cancelled'))}};
}
