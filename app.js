import {UNIT,homography,markerRect,drawMarker,screenQuad,bounds,normaliseQuad,validQuad} from './geometry.js';
import {startDetection} from './detection-client.js';
import {createRenderer} from './render.js';
const $=id=>document.getElementById(id), show=(id,on=true)=>$(id).hidden=!on, status=(id,s)=>$(id).textContent=s;
const act=(id,fn,where='hostStatus')=>$(id).addEventListener('click',async()=>{try{await fn()}catch(e){console.error(e);status(where,e.message||String(e))}});
const roomAlphabet='0123456789ABCDEFGHJKMNPQRSTVWXYZ';
const token=()=>Array.from(crypto.getRandomValues(new Uint8Array(5)),x=>roomAlphabet[x&31]).join('');
const normalizeRoom=value=>value.trim().toUpperCase().replace(/O/g,'0').replace(/[IL]/g,'1');
const peerId=code=>'junkyard-wall-v1-'+code.toLowerCase();
const source=$('source'),ctx=source.getContext('2d'),photo=document.createElement('canvas'),photoCtx=photo.getContext('2d',{willReadFrequently:true});
let role='',code='',hostPeer=null,displayPeer=null,pending=null,displays=new Map(),nextId=1,mode='markers',layout=new Map(),draft=new Map(),manualPoints=[],wallBounds=null,photoVersion=0,detecting=false,activeDetection=null;
let srcKind='pattern',srcMedia=null,srcURL=null,srcStream=null,paused=false,patternTime=0,lastFrame=0,canvasStream=null,cameraStream=null,sourceEpoch=0;
let displayId=null,displaySend=null,displayClose=null,displayH=null,displayMode='markers',displayGeom=null,renderer=null,renderRAF=0,displayActive=false,displaySession=0,wake=null;
const remote=$('remoteVideo'),stage=$('stage'),marker=$('markerCanvas');
function page(p){role=p;for(const id of ['home','host','join'])show(id,id===p)}
function startHost(){if(!source.captureStream)throw Error('Canvas streaming is unsupported in this browser');page('host');drawSource(0);canvasStream=source.captureStream(25);requestAnimationFrame(sourceLoop);drawLayout();return quickHost()}
function startJoin(){page('join');const q=new URLSearchParams(location.search).get('join');if(q)$('joinCode').value=q.toUpperCase()}
function ice(id,quick=false){const v=$(id).value.trim();if(!v)return quick?[{urls:'stun:stun.l.google.com:19302'}]:[];const list=JSON.parse(v);if(!Array.isArray(list)||!list.every(v=>v&&v.urls))throw Error('ICE configuration must be an array of server objects');return list}
function roomURL(){const u=new URL(location.href);u.search='';u.hash='';u.searchParams.set('join',code);return u.href}
async function copy(s){if(navigator.clipboard?.writeText){try{await navigator.clipboard.writeText(s);return}catch{}}const a=document.createElement('textarea');a.value=s;a.style.position='fixed';a.style.opacity='0';document.body.append(a);a.select();const ok=document.execCommand('copy');a.remove();if(!ok)throw Error('Clipboard unavailable; select and copy the text manually')}
let peerLib;
function loadPeerScript(url){
  return new Promise((resolve,reject)=>{
    const script=document.createElement('script');
    const finish=()=>{
      clearTimeout(timer);
      script.remove();
      if(window.Peer)resolve(window.Peer);
      else reject(Error('Could not load quick join. Try again or use manual pairing.'));
    };
    const timer=setTimeout(finish,5000);
    script.src=url;
    script.onload=script.onerror=finish;
    document.head.append(script);
  });
}
function loadPeer(){
  if(window.Peer)return Promise.resolve(window.Peer);
  peerLib??=loadPeerScript('https://cdn.jsdelivr.net/npm/peerjs@1.5.5/dist/peerjs.min.js')
    .catch(()=>loadPeerScript('https://unpkg.com/peerjs@1.5.5/dist/peerjs.min.js'))
    .catch(error=>{peerLib=null;throw error});
  return peerLib;
}
function peerOptions(id){return {debug:0,config:{iceServers:ice(id,true)}}}
function send(d,obj){try{d.send(obj)}catch(e){console.warn(e)}}
function broadcast(obj){for(const d of displays.values())send(d,obj)}
function addDisplay(sendFn,closeFn){if(nextId>65535)throw Error('Display ID limit reached');const id=nextId++;const d={id,send:sendFn,close:closeFn,geom:null};displays.set(id,d);send(d,{type:'welcome',id,mode});updateDevices();return d}
function dropDisplay(d,close=false){if(!d||!displays.has(d.id))return;displays.delete(d.id);layout.delete(d.id);draft.delete(d.id);if(close)try{d.close()}catch{};updateDevices();drawPhoto();drawLayout()}
function geometryOK(g){return g&&Number.isFinite(g.w)&&g.w>0&&Number.isFinite(g.h)&&g.h>0&&Array.isArray(g.rect)&&g.rect.length===4&&g.rect.every(Number.isFinite)&&g.rect[2]>0&&g.rect[3]>0&&g.rect[0]>=0&&g.rect[1]>=0&&g.rect[0]+g.rect[2]<=1.001&&g.rect[1]+g.rect[3]<=1.001}
function hostMessage(d,m){if(!d||!displays.has(d.id)||!m||typeof m!=='object')return;if(m.type==='geometry'&&geometryOK(m.geom)){const g=m.geom,old=d.geom;d.geom=g;if(old&&(old.w!==g.w||old.h!==g.h||old.rect.some((v,i)=>Math.abs(v-g.rect[i])>1e-6))){layout.delete(d.id);draft.delete(d.id);send(d,{type:'transform',h:null});status('calStatus',`Display ${d.id} changed size; photograph and calibrate again.`);drawPhoto();drawLayout()}updateDevices()}else if(m.type==='bye')dropDisplay(d,true)}
function updateDevices(){const root=$('devices'),sel=$('manualSelect'),selected=sel.value;root.replaceChildren();sel.replaceChildren(new Option('Select a display…',''));if(!displays.size){const p=document.createElement('p');p.className='muted';p.textContent='No displays connected.';root.append(p)}for(const d of displays.values()){const row=document.createElement('div');row.className='device';const dot=document.createElement('span');dot.className='dot';const n=document.createElement('div');n.className='name';const strong=document.createElement('strong');strong.textContent=`Display ${d.id}`;const small=document.createElement('small');small.textContent=`${d.geom?`${d.geom.w} × ${d.geom.h}`:'Waiting for display view'} · ${layout.has(d.id)?'calibrated':'uncalibrated'}`;n.append(strong,small);const b=document.createElement('button');b.textContent='Remove';b.onclick=()=>{send(d,{type:'removed'});dropDisplay(d,true)};row.append(dot,n,b);root.append(row);if(d.geom)sel.append(new Option(`Display ${d.id}`,d.id))}if([...sel.options].some(o=>o.value===selected))sel.value=selected}
let retryHost;
function quickHostState(message, ready=false, retry=false){
  status('quickStatus',message);
  status('roomCode',code||'-----');
  $('copyLink').disabled=!ready;
  show('startQuick',retry);
}
async function quickHost(){
  quickHostState('Connecting to signaling…');
  try{
    if(hostPeer&&!hostPeer.destroyed){
      retryHost();
      return;
    }
    openHost(await loadPeer(),peerOptions('hostIce'),5);
  }catch(error){
    quickHostState(error.message,false,true);
  }
}
function openHost(Peer,options,attempts){
  const room=code||token();
  const p=new Peer(peerId(room),options);
  hostPeer=p;
  let timer,reconnecting=false;
  const unavailable=()=>{
    clearTimeout(timer);
    timer=null;
    quickHostState('Signaling is unavailable. Try again or use manual pairing.',false,true);
  };
  const waitForOpen=()=>{
    clearTimeout(timer);
    timer=setTimeout(()=>{
      if(!code){hostPeer=null;p.destroy()}
      else if(!p.disconnected&&!p.destroyed){
        timer=null;
        p.disconnect();
      }
      unavailable();
    },8000);
  };
  waitForOpen();
  p.on('open',()=>{
    if(hostPeer!==p)return;
    clearTimeout(timer);
    reconnecting=false;
    code=room;
    quickHostState('Ready to join',true);
  });
  p.on('error',error=>{
    if(hostPeer!==p)return;
    if(!code&&error.type==='unavailable-id'&&attempts>1){
      clearTimeout(timer);
      hostPeer=null;
      p.destroy();
      openHost(Peer,options,attempts-1);
    }else if(code&&['peer-unavailable','webrtc'].includes(error.type)){
      status('hostStatus',error.message);
    }else{
      unavailable();
    }
  });
  retryHost=()=>{
    reconnecting=true;
    waitForOpen();
    try{p.reconnect()}catch{unavailable()}
  };
  p.on('disconnected',()=>{
    if(hostPeer!==p||p.destroyed||!timer)return;
    if(reconnecting){unavailable();return}
    quickHostState('Reconnecting to signaling…');
    retryHost();
  });
  p.on('close',()=>clearTimeout(timer));
  p.on('connection',conn=>{let d,call;conn.on('open',()=>{d=addDisplay(m=>conn.send(m),()=>{conn.close();call?.close()});try{call=p.call(conn.peer,canvasStream,{metadata:{wall:code}});call.on('error',e=>status('hostStatus',`Media error for display ${d.id}: ${e.message}`));call.on('close',()=>{if(displays.has(d.id))dropDisplay(d,true)})}catch(e){status('hostStatus',e.message)}});conn.on('data',m=>hostMessage(d,m));conn.on('close',()=>{call?.close();dropDisplay(d)});conn.on('error',e=>{status('hostStatus',e.message);dropDisplay(d,true)})})}
function waitICE(pc){if(pc.iceGatheringState==='complete')return Promise.resolve();return new Promise(resolve=>{const finish=()=>{clearTimeout(t);pc.removeEventListener('icegatheringstatechange',check);resolve()};const check=()=>{if(pc.iceGatheringState==='complete')finish()};const t=setTimeout(finish,8000);pc.addEventListener('icegatheringstatechange',check)})}
function nativePC(id){return new RTCPeerConnection({iceServers:ice(id)})}
function bindNativeHost(pc,dc){let d;dc.onopen=()=>{d=addDisplay(m=>dc.send(JSON.stringify(m)),()=>pc.close());status('hostStatus',`Display ${d.id} connected`)};dc.onmessage=e=>{try{hostMessage(d,JSON.parse(e.data))}catch{}};dc.onclose=()=>dropDisplay(d);pc.onconnectionstatechange=()=>{if(['failed','closed'].includes(pc.connectionState)){dropDisplay(d);status('hostStatus',`Manual connection ${pc.connectionState}`)}}}
async function newOffer(){if(pending)throw Error('Finish or cancel the existing offer first');const pc=nativePC('hostIce');pending=pc;show('hostPair');$('offerOut').value='Gathering network candidates…';$('answerIn').value='';$('acceptAnswer').disabled=true;try{const dc=pc.createDataChannel('wall-v1');bindNativeHost(pc,dc);for(const t of canvasStream.getTracks())pc.addTrack(t,canvasStream);await pc.setLocalDescription(await pc.createOffer());await waitICE(pc);if(pending!==pc)return;$('offerOut').value=JSON.stringify({v:1,sdp:pc.localDescription});$('acceptAnswer').disabled=false;status('hostStatus','Copy offer to the display')}catch(e){if(pending===pc)cancelOffer();throw e}}
function parsePair(v,type){const p=JSON.parse(v);if(p.v!==1||p.sdp?.type!==type||typeof p.sdp.sdp!=='string')throw Error(`Invalid ${type} message`);return p.sdp}
async function acceptAnswer(){if(!pending)throw Error('No pending offer');const pc=pending;await pc.setRemoteDescription(parsePair($('answerIn').value,'answer'));pending=null;show('hostPair',false);status('hostStatus','Establishing direct connection…')}
function cancelOffer(){pending?.close();pending=null;show('hostPair',false);status('hostStatus','Pairing cancelled')}
function resetDisplayConnection(){$('connectQuick').disabled=false;displaySession++;displayClose?.();displayClose=null;displaySend=null;displayId=null;displayGeom=null;displayH=null;remote.srcObject=null;show('enterDisplay',false)}
function onDisplayData(m){if(!m||typeof m!=='object')return;if(m.type==='welcome'){displayId=m.id;displayMode=m.mode;status('displayName',`Display ${displayId}`);status('markerLabel',`DISPLAY ${displayId}`);status('joinStatus',`Connected as display ${displayId}. Enter display view.`);show('enterDisplay');if(displayActive)resizeStage()}else if(m.type==='mode'){displayMode=m.mode;updateStage()}else if(m.type==='transform'){displayH=Array.isArray(m.h)&&m.h.length===9&&m.h.every(Number.isFinite)?m.h:null;updateStage()}else if(m.type==='removed'){leaveStage();resetDisplayConnection();status('joinStatus','Removed by controller')}}
function setRemote(s){remote.srcObject=s;remote.play().catch(()=>{});updateStage()}
function displayDisconnect(msg,session){if(session!==displaySession)return;leaveStage();resetDisplayConnection();status('joinStatus',msg)}
async function quickJoin(){
  const room=normalizeRoom($('joinCode').value);
  if(!/^(?:[0-9A-HJKMNP-TV-Z]{5}|[0-9A-F]{12})$/.test(room))
    throw Error('Enter the five-character code shown on the controller.');
  $('joinCode').value=room;
  resetDisplayConnection();
  const session=displaySession;
  $('connectQuick').disabled=true;
  status('joinStatus','Connecting to signaling…');
  try{
    const Peer=await loadPeer();
    if(session!==displaySession)return;
    const p=new Peer(undefined,peerOptions('joinIce'));
    displayPeer=p;
    let conn,call;
    const fail=message=>displayDisconnect(message,session);
    const timer=setTimeout(()=>fail(conn
      ?'The display could not connect to the wall. Try again or use manual pairing.'
      :'Signaling is unavailable. Try again or use manual pairing.'),12000);
    displayClose=()=>{clearTimeout(timer);conn?.close();call?.close();p.destroy();displayPeer=null};
    p.on('open',()=>{
      if(conn||session!==displaySession)return;
      status('joinStatus','Looking for the wall…');
      conn=p.connect(peerId(room),{reliable:true,serialization:'json'});
      conn.on('open',()=>{if(session===displaySession)displaySend=m=>conn.send(m)});
      conn.on('data',m=>{
        if(session!==displaySession)return;
        if(m?.type==='welcome'){clearTimeout(timer);$('connectQuick').disabled=false}
        onDisplayData(m);
      });
      conn.on('close',()=>fail('Controller disconnected.'));
      conn.on('error',e=>fail(e.message));
    });
    p.on('call',c=>{
      if(session!==displaySession||c.peer!==peerId(room)||c.metadata?.wall!==room){c.close();return}
      call=c;
      c.on('stream',s=>{if(session===displaySession)setRemote(s)});
      c.on('close',()=>fail('Media connection closed.'));
      c.on('error',e=>fail(e.message));
      c.answer();
    });
    p.on('error',e=>fail(e.type==='peer-unavailable'
      ?'Wall not found. Check the code and make sure the controller says Ready to join.'
      :'Signaling or WebRTC connection failed. Try again or use manual pairing.'));
    p.on('disconnected',()=>{
      if(!conn?.open)fail('Signaling disconnected. Try again or use manual pairing.');
    });
  }catch(error){
    displayDisconnect(error.message,session);
  }
}
async function makeAnswer(){const offer=parsePair($('offerIn').value,'offer');resetDisplayConnection();const session=displaySession,pc=nativePC('joinIce');displayClose=()=>pc.close();status('joinStatus','Gathering network candidates…');$('answerOut').value='';pc.ontrack=e=>{if(session===displaySession)setRemote(e.streams[0]||new MediaStream([e.track]))};pc.ondatachannel=e=>{const dc=e.channel;dc.onopen=()=>{if(session===displaySession)displaySend=m=>dc.send(JSON.stringify(m))};dc.onmessage=e=>{if(session===displaySession)try{onDisplayData(JSON.parse(e.data))}catch{}};dc.onclose=()=>displayDisconnect('Controller disconnected.',session)};pc.onconnectionstatechange=()=>{if(['failed','closed'].includes(pc.connectionState))displayDisconnect(`Connection ${pc.connectionState}`,session)};try{await pc.setRemoteDescription(offer);await pc.setLocalDescription(await pc.createAnswer());await waitICE(pc);if(session!==displaySession)return;$('answerOut').value=JSON.stringify({v:1,sdp:pc.localDescription});status('joinStatus','Copy the answer to the controller')}catch(e){resetDisplayConnection();throw e}}
async function fullscreen(){if(!document.fullscreenElement&&stage.requestFullscreen)try{await stage.requestFullscreen()}catch{};resizeStage()}
async function keepAwake(){try{if(navigator.wakeLock&&displayActive&&!wake)wake=await navigator.wakeLock.request('screen')}catch{}}
async function enterStage(){if(!displayId)throw Error('Connect to a controller first');displayActive=true;show('stage');show('stageControls',false);await fullscreen();remote.play().catch(()=>{});resizeStage();keepAwake()}
function leaveStage(){displayActive=false;show('stage',false);cancelAnimationFrame(renderRAF);renderRAF=0;wake?.release().catch(()=>{});wake=null;if(document.fullscreenElement)document.exitFullscreen?.().catch(()=>{})}
function resizeStage(){if(!displayActive||!displayId)return;const w=Math.round(stage.clientWidth),h=Math.round(stage.clientHeight);if(w<16||h<16)return;const d=Math.min(devicePixelRatio||1,2);marker.width=Math.round(w*d);marker.height=Math.round(h*d);const rect=markerRect(w,h);drawMarker(marker.getContext('2d'),displayId,rect,marker.width,marker.height);const g={w,h,rect};if(!displayGeom||displayGeom.w!==w||displayGeom.h!==h){if(displayGeom)displayH=null;displayGeom=g;displaySend?.({type:'geometry',geom:g})}updateStage()}
function updateStage(){if(!displayActive)return;const showVideo=displayMode==='content'&&!!displayH;show('markerCanvas',displayMode==='markers');show('markerLabel',displayMode==='markers');show('renderCanvas',showVideo);let msg='';if(displayMode==='content'&&!displayH)msg='Waiting for calibration';else if(showVideo&&remote.readyState<2)msg='Waiting for media stream';if(msg){status('stageMessage',msg);show('stageMessage')}else show('stageMessage',false);if(showVideo&&!renderRAF)renderRAF=requestAnimationFrame(renderLoop)}
function renderLoop(){renderRAF=0;if(!displayActive||displayMode!=='content'||!displayH)return;try{renderer??=createRenderer($('renderCanvas'));renderer.draw(remote,displayH);if(remote.readyState>=2)show('stageMessage',false)}catch(e){status('stageMessage',e.message);show('stageMessage');return}renderRAF=requestAnimationFrame(renderLoop)}
function setMode(m){mode=m;broadcast({type:'mode',mode});status('hostStatus',m==='markers'?'Markers shown on displays':'Content shown on calibrated displays')}
function drawPhoto(){const c=$('photoView');if(!photo.width||!photo.height||$('photoBox').hidden)return;c.width=photo.width;c.height=photo.height;const g=c.getContext('2d');g.drawImage(photo,0,0);const scale=Math.max(1,c.width/600);g.lineWidth=2.5*scale;g.font=`bold ${15*scale}px system-ui`;for(const [id,q] of draft){g.strokeStyle='#c4f36b';g.fillStyle='#c4f36b';g.beginPath();q.forEach(([x,y],i)=>i?g.lineTo(x,y):g.moveTo(x,y));g.closePath();g.stroke();g.fillText(`D${id}`,q[0][0]+5*scale,q[0][1]-5*scale)}for(let i=0;i<manualPoints.length;i++){const [x,y]=manualPoints[i];g.fillStyle='#ff9b65';g.beginPath();g.arc(x,y,5*scale,0,Math.PI*2);g.fill();g.fillText(String(i+1),x+7*scale,y-5*scale)}}
function setPhoto(img){const w=img.videoWidth||img.naturalWidth||img.width,h=img.videoHeight||img.naturalHeight||img.height;if(!w||!h)throw Error('Empty photograph');const f=Math.min(1,1200/Math.max(w,h));photo.width=Math.round(w*f);photo.height=Math.round(h*f);photoCtx.drawImage(img,0,0,photo.width,photo.height);photoVersion++;draft.clear();manualPoints=[];show('photoBox');drawPhoto();status('calStatus','Photo ready. Detect markers or manually select screen corners.');if(detecting)activeDetection?.cancel();else runDetection()}
async function runDetection(){
 if(detecting)return;if($('photoBox').hidden)throw Error('Take or upload a photo first');
 const known=new Set([...displays.values()].filter(d=>d.geom).map(d=>d.id));if(!known.size){status('calStatus','Connect displays and enter display view before detecting.');return}
 detecting=true;$('detect').disabled=true;show('cancelDetection');const version=photoVersion;
 status('calStatus','Detecting fiducials in a background worker…');
 try{
  // Let the photo paint and the camera release before allocating worker memory.
  await new Promise((resolve,reject)=>{const timer=setTimeout(resolve,50);activeDetection={cancel:()=>{clearTimeout(timer);reject(Error('Detection cancelled'))}}});if(version!==photoVersion)return;
  activeDetection=startDetection(photo,known,{opencv:$('useCV').checked,progress:msg=>{if(version===photoVersion)status('calStatus',msg)}});
  const result=await activeDetection.promise;if(version!==photoVersion)return;
  let count=0;for(const [id,d] of result.found){const device=displays.get(id);if(!device?.geom)continue;const q=screenQuad(d.quad,device.geom.rect);if(validQuad(q)&&q.every(([x,y])=>x>=-photo.width*.25&&x<=photo.width*1.25&&y>=-photo.height*.25&&y<=photo.height*1.25)){draft.set(id,q);count++}}
  drawPhoto();status('calStatus',`${count} of ${known.size} markers found · ${result.engine}. ${result.warning?result.warning+'. ':''}Review green outlines; correct missed displays manually.`);
 }catch(e){if(version===photoVersion)status('calStatus',`${e.message}. Manual calibration is available.`)}
 finally{activeDetection=null;detecting=false;$('detect').disabled=false;show('cancelDetection',false);if(version!==photoVersion)runDetection()}
}
function drawLayout(){const c=$('layout'),g=c.getContext('2d');g.fillStyle='#10161f';g.fillRect(0,0,c.width,c.height);if(!layout.size||!wallBounds){g.fillStyle='#a9b9c9';g.font='16px system-ui';g.fillText('No calibrated displays',20,35);status('layoutInfo','Apply a calibration to see your wall geometry.');return}const b=wallBounds,s=Math.min((c.width-32)/b.w,(c.height-32)/b.h),ox=(c.width-b.w*s)/2,oy=(c.height-b.h*s)/2;for(const [id,q] of layout){g.fillStyle='#283e3c';g.strokeStyle='#c4f36b';g.lineWidth=2;g.beginPath();q.forEach(([x,y],i)=>{x=ox+(x-b.x)*s;y=oy+(y-b.y)*s;i?g.lineTo(x,y):g.moveTo(x,y)});g.closePath();g.fill();g.stroke();g.fillStyle='#e4f9d1';g.font='bold 14px system-ui';g.fillText(`D${id}`,ox+(q.reduce((s,p)=>s+p[0],0)/4-b.x)*s-9,oy+(q.reduce((s,p)=>s+p[1],0)/4-b.y)*s)}status('layoutInfo',`${layout.size} calibrated · wall aspect ${(b.w/b.h).toFixed(2)}:1`)}
function applyCalibration(){const entries=[...draft].filter(([id,q])=>displays.get(id)?.geom&&validQuad(q));if(!entries.length)throw Error('No valid screen quadrilaterals to apply');const b=bounds(entries.map(e=>e[1]));if(b.w<10||b.h<10)throw Error('Invalid wall bounds');const transforms=new Map(entries.map(([id,q])=>[id,homography(UNIT,normaliseQuad(q,b))]));wallBounds=b;layout=new Map(entries);drawSource(patternTime);for(const d of displays.values())send(d,{type:'transform',h:transforms.get(d.id)||null});updateDevices();drawLayout();status('calStatus',`${entries.length} of ${displays.size} displays calibrated. Select Show content to play.`)}
async function openCamera(){if(!navigator.mediaDevices?.getUserMedia)throw Error('Camera requires HTTPS or localhost');closeCamera();cameraStream=await navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:'environment'},width:{ideal:1920},height:{ideal:1080}},audio:false});$('cameraVideo').srcObject=cameraStream;show('cameraBox');await $('cameraVideo').play()}
function closeCamera(){cameraStream?.getTracks().forEach(t=>t.stop());cameraStream=null;$('cameraVideo').srcObject=null;show('cameraBox',false)}
function clearSource(){srcStream?.getTracks().forEach(t=>t.stop());srcStream=null;if(srcMedia instanceof HTMLVideoElement){srcMedia.pause();srcMedia.srcObject=null;srcMedia.removeAttribute('src');srcMedia.load()}if(srcURL)URL.revokeObjectURL(srcURL);srcURL=null;srcMedia=null}
function pattern(){sourceEpoch++;clearSource();srcKind='pattern';paused=false;status('sourceLabel','Animated test pattern');status('playPause','Pause')}
function newVideo(){const v=document.createElement('video');v.muted=true;v.playsInline=true;v.loop=true;return v}
async function setMedia(file){const epoch=++sourceEpoch;clearSource();srcURL=URL.createObjectURL(file);paused=false;status('playPause','Pause');if(file.type.startsWith('image/')){const im=new Image();im.src=srcURL;try{await im.decode()}catch(e){if(epoch!==sourceEpoch)return;throw e}if(epoch!==sourceEpoch)return;srcMedia=im;srcKind='image'}else{const v=newVideo();v.src=srcURL;srcMedia=v;srcKind='video';await v.play();if(epoch!==sourceEpoch)return}status('sourceLabel',file.name)}
async function screenShare(){if(!navigator.mediaDevices?.getDisplayMedia)throw Error('Screen sharing is unavailable in this browser; try desktop Chrome or Firefox');const epoch=++sourceEpoch;const s=await navigator.mediaDevices.getDisplayMedia({video:true,audio:false});if(epoch!==sourceEpoch){s.getTracks().forEach(t=>t.stop());return}clearSource();srcStream=s;const v=newVideo();v.srcObject=s;srcMedia=v;srcKind='share';paused=false;await v.play();if(epoch!==sourceEpoch)return;status('sourceLabel','Live screen share');status('playPause','Pause');s.getVideoTracks()[0].onended=()=>{if(srcStream===s)pattern()}}
function drawSource(t){const w=source.width,h=source.height;const aspect=wallBounds?wallBounds.w/wallBounds.h:w/h;ctx.fillStyle='#10161f';ctx.fillRect(0,0,w,h);if(srcKind==='pattern'){const hue=(t*.018)%360;const g=ctx.createLinearGradient(0,0,w,h);g.addColorStop(0,`hsl(${hue},80%,48%)`);g.addColorStop(1,`hsl(${(hue+125)%360},75%,34%)`);ctx.fillStyle=g;ctx.fillRect(0,0,w,h);ctx.strokeStyle='#ffffff45';ctx.lineWidth=2;for(let i=0;i<=10;i++){ctx.beginPath();ctx.moveTo(i*w/10,0);ctx.lineTo(i*w/10,h);ctx.stroke();ctx.beginPath();ctx.moveTo(0,i*h/10);ctx.lineTo(w,i*h/10);ctx.stroke()}ctx.fillStyle='#ffffff';ctx.textAlign='center';ctx.font='bold 96px system-ui';ctx.fillText('JUNKYARD',w/2,h*.45);ctx.font='32px ui-monospace,monospace';ctx.fillText('ONE IMAGE / MANY SCREENS',w/2,h*.57);ctx.beginPath();ctx.arc(w*(.5+.36*Math.sin(t*.001)),h*.76,25,0,Math.PI*2);ctx.fill();return}if(!srcMedia)return;const mw=srcMedia.videoWidth||srcMedia.naturalWidth,mh=srcMedia.videoHeight||srcMedia.naturalHeight;if(!mw||!mh||('readyState'in srcMedia&&srcMedia.readyState<2))return;const ratio=mw/mh;let dw=1,dh=1;const contain=$('fit').value==='contain';if((ratio>aspect)===contain)dh=aspect/ratio;else dw=ratio/aspect;ctx.drawImage(srcMedia,(1-dw)*w/2,(1-dh)*h/2,dw*w,dh*h)}
function sourceLoop(t){if(role!=='host')return;if(!lastFrame)lastFrame=t;const delta=Math.min(100,t-lastFrame);lastFrame=t;if(!paused)patternTime+=delta;if(mode==='content'&&!detecting&&(!paused||srcKind==='image'))drawSource(patternTime);requestAnimationFrame(sourceLoop)}
function togglePause(){paused=!paused;status('playPause',paused?'Play':'Pause');if(srcMedia instanceof HTMLVideoElement){if(paused)srcMedia.pause();else srcMedia.play().catch(e=>status('hostStatus',e.message))}}
act('create',startHost);act('joinHome',startJoin,'joinStatus');act('copyLink',async()=>{await copy(roomURL());status('hostStatus','Join link copied')});act('startQuick',quickHost);act('newOffer',newOffer);act('cancelOffer',cancelOffer);act('copyOffer',()=>copy($('offerOut').value));act('acceptAnswer',acceptAnswer);act('makeAnswer',makeAnswer,'joinStatus');act('copyAnswer',()=>copy($('answerOut').value),'joinStatus');act('enterDisplay',enterStage,'joinStatus');act('full',fullscreen,'joinStatus');act('leaveStage',leaveStage,'joinStatus');act('stageMenu',()=>show('stageControls',$('stageControls').hidden),'joinStatus');act('markers',()=>setMode('markers'));act('camera',openCamera);act('closeCam',closeCamera);act('snap',()=>{setPhoto($('cameraVideo'));closeCamera()});act('detect',runDetection,'calStatus');act('cancelDetection',()=>activeDetection?.cancel(),'calStatus');act('undoPoint',()=>{manualPoints.pop();drawPhoto()});act('clearLayout',()=>{draft.clear();manualPoints=[];drawPhoto();status('calStatus','Draft cleared; applied layout is unchanged.')});act('apply',applyCalibration,'calStatus');act('showContent',()=>{if(!layout.size)throw Error('Apply a calibration first');setMode('content')});act('pattern',pattern);act('share',screenShare);act('playPause',togglePause);
$('photoFile').onchange=async e=>{const f=e.target.files[0];if(!f)return;const url=URL.createObjectURL(f);try{const im=new Image();im.src=url;await im.decode();setPhoto(im)}catch(err){status('calStatus',`Photo could not be loaded: ${err.message}`)}finally{URL.revokeObjectURL(url);e.target.value=''}};$('mediaFile').onchange=async e=>{const f=e.target.files[0];if(f)try{await setMedia(f)}catch(err){status('hostStatus',err.message);pattern()}e.target.value=''};$('manualSelect').onchange=()=>{manualPoints=[];drawPhoto()};$('photoView').onclick=e=>{const id=Number($('manualSelect').value);if(!id||!displays.has(id)){status('calStatus','Select a display for manual corner entry.');return}const c=$('photoView'),r=c.getBoundingClientRect();manualPoints.push([(e.clientX-r.left)*c.width/r.width,(e.clientY-r.top)*c.height/r.height]);if(manualPoints.length===4){if(validQuad(manualPoints)){draft.set(id,manualPoints.slice());status('calStatus',`Display ${id} corners saved in draft.`)}else status('calStatus','Invalid corner order or shape. Click TL, TR, BR, BL in device orientation.');manualPoints=[]}drawPhoto()};$('fit').onchange=()=>drawSource(patternTime);
window.addEventListener('resize',resizeStage);document.addEventListener('fullscreenchange',resizeStage);document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible'){wake=null;keepAwake()}});window.addEventListener('pagehide',()=>{activeDetection?.cancel();try{displaySend?.({type:'bye'})}catch{};displayClose?.();hostPeer?.destroy();for(const d of displays.values())try{d.close()}catch{};pending?.close();cameraStream?.getTracks().forEach(t=>t.stop());srcStream?.getTracks().forEach(t=>t.stop())});remote.addEventListener('loadeddata',updateStage);
$('joinForm').addEventListener('submit',event=>{event.preventDefault();if(!$('connectQuick').disabled)quickJoin().catch(error=>status('joinStatus',error.message))});
if(new URLSearchParams(location.search).has('join')){
  startJoin();
  if($('joinCode').value)$('connectQuick').click();
}
