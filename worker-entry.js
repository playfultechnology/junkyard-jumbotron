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
