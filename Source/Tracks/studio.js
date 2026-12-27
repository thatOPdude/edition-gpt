const $=id=>document.getElementById(id),uid=()=>crypto.randomUUID(),msg=s=>$('status').textContent=s
const clone=structuredClone.bind(window),limit=(v,a,b)=>Math.max(a,Math.min(b,v))
const end=c=>c.start+c.length
const clock=t=>[Math.floor(t/60),Math.floor(t%60)].map(n=>String(n).padStart(2,'0')).join(':')+'.'+String(Math.floor(t*100)%100).padStart(2,'0')
const fresh=()=>({id:uid(),name:'Untitled',fps:'source',library:[],clips:[],v:1,a:1,zoom:1,snap:true,time:0,selected:null,lanes:{a:1,v:1}})
let doc=fresh(),historyList=[],assets=new Map(),players=new Map(),playing=false,muted=false,last=0,busy=false,loading=false,drag=null,dirty=false
const videoClips=()=>doc.clips.filter(c=>c.kind==='v').sort((a,b)=>a.track-b.track||a.start-b.start)
const duration=()=>fixedEnd()||outputEnd()||Math.max(0,...doc.clips.map(end))
const selected=()=>doc.clips.find(c=>c.id===doc.selected)
const active=(c,t)=>t>=c.start&&t<end(c)
const row=(kind,n)=>doc.clips.filter(c=>c.kind===kind&&c.track===n)
const missing=()=>doc.clips.some(c=>!assets.get(c.key)?.ok)
const base=location.origin+location.pathname
const headers={'X-Edition':'1'}
async function api(action,data={}){
 let res=await fetch(base+'/'+action,{method:'POST',headers,body:data instanceof File?data:JSON.stringify(data)})
 let result=await res.json()
 if(!res.ok)throw Error(result)
 return result
}
function write(kind){
 if(loading||busy)return false
 doc.pan=scrollBox.scrollLeft/pps()
 try{
  let req=new XMLHttpRequest()
  req.open('POST',base+'/write',false);req.setRequestHeader('X-Edition','1')
  req.send(JSON.stringify({key:kind+'-'+(kind==='save'?doc.saveId:doc.id),doc}))
  if(req.status!==200)throw Error('Check available disk space.')
  dirty=false;$('saved').textContent=kind==='save'?'Saved':'Draft saved'
  return true
 }catch(e){dirty=true;$('saved').textContent='Save failed';msg('Could not save. '+e.message);return false}
}
function persist(){if(doc.clips.length||doc.markers?.length||doc.configured||doc.time||doc.library.length||doc.name!=='Untitled'||doc.a!==1||doc.v!==1||doc.mutedTracks||doc.fps!=='source'||doc.zoom!==1||!doc.snap)return write('draft');return true}
window.onbeforeunload=e=>{if(dirty||loading){e.preventDefault();e.returnValue=''}}
function remember(){$('undo').disabled=false;$('redo').disabled=true;redoStack=[];historyList.push(clone(doc));if(historyList.length>80)historyList.shift()}
function commit(){draw();persist()}
function stop(){syncStopListen();if($('playBeat'))$('playBeat').textContent='▶  Play';auditionEnd=null;dismissSamples();playing=false;schedulePaint();for(let el of players.values())el.pause();$('play').textContent='▶'}
async function projects(){
 stop()
 if((dirty||saveZoom||stepTimer)&&!persist())return
 clearTimeout(saveZoom);saveZoom=0
 try{
  let list=await api('list')
  $('items').replaceChildren()
  for(let [prefix,label] of [['draft','Drafts'],['save','Named projects']]){
   let title=document.createElement('h2');title.textContent=label;$('items').append(title)
   let group=list.filter(d=>d.key.startsWith(prefix))
   if(!group.length){let p=document.createElement('p');p.textContent='Nothing saved yet';$('items').append(p)}
   for(let item of group){
    let b=document.createElement('button'),s=document.createElement('small')
    b.textContent=item.name;s.textContent=new Date(item.date).toLocaleString();b.append(s);b.dataset.key=item.key
    b.onclick=async()=>{try{let next=await api('open',{key:item.key})
      if(prefix==='save'){next.id=uid();next.saveId=item.key.slice(5)}
      await load(next)
     }catch(e){msg(e.message)}}
    $('items').append(b)
   }
  }
  if(!$('chooser').open)$('chooser').showModal()
 }catch(e){msg(e.message)}
}
$('projects').onclick=openHome;$('dismiss').onclick=()=>initializing?setup(true):$('chooser').close()
$('new').onclick=()=>setup(true)
$('nameSave').onclick=()=>{stop();$('title').value=doc.name==='Untitled'?'':doc.name;$('naming').showModal();$('title').focus()}
$('cancel').onclick=()=>$('naming').close()
$('form').onsubmit=e=>{
 e.preventDefault()
 let name=$('title').value.trim()
 if(!name)return
 if(!doc.saveId||doc.name!==name)doc.saveId=uid()
 doc.name=name
 $('naming').close();$('project').textContent=name
 if(persist()&&write('save'))msg('Named project saved. Further edits autosave to Drafts.')
}
function markLoading(value){
 loading=value
 for(let el of document.querySelectorAll('body>header,body>main,body>section'))el.inert=value
}
function clearPlayers(){
 for(let el of players.values()){el.pause();el.removeAttribute('src');el.load();el.remove()}
 players.clear()
}
async function load(next){
 if(speechTask){msg('Cancel or finish transcription before switching projects.');return}
 review=null;syncDraft={};clipShelf=null;
 initializing=false;runway=Math.max(next.time||0,next.pan||0)+60;clearTimeout(stepTimer)
 $('chooser').close();stop();markLoading(true);msg('Opening project…')
 resetSamples();clearPlayers();historyList=[];redoStack=[];linked.clear();panelId=undefined;doc=next;review=doc.syncReview||null;for(let a of assets.values()){if(a.url?.startsWith('blob:'))URL.revokeObjectURL(a.url);a.anim?.forEach(f=>f.bitmap.close())}assets.clear();$('saved').textContent=''
 for(let m of doc.library)await prepare(m)
 markLoading(false);enterEditor();sizePanel(doc.panel);draw()
 scrollBox.scrollLeft=(doc.pan??0)*pps();scrollBox.scrollTop=0
 msg(missing()?'Missing media. Import the same file again to relink. Export is disabled.':'Drag clips to move them. Select a track label to target imports.')
}
async function prepare(m,source){
 let url=base+'/media/'+m.key,el=document.createElement(m.kind==='v'?'video':'audio')
 let a={...m,url,ok:false};assets.set(m.key,a)
 try{
  if(m.still){
   let img=new Image();img.src=url;await img.decode()
   m.duration??=5
   Object.assign(a,{img,poster:img,thumb:url,duration:86400,ok:true,ratio:img.width/img.height,width:img.width,height:img.height});await decodeSticker(a,m);return true
  }
  if(m.proxy)a.proxy=base+'/media/'+m.proxy
  if(m.kind==='a'&&m.size<=128*1024*1024){
   let file=source
   if(!file){let r=await fetch(url);if(!r.ok)throw Error();file=await r.blob()}
   a.url=url=URL.createObjectURL(file)
  }
  el.muted=true;el.preload='auto'
  let open=src=>new Promise((ok,no)=>{el.onloadeddata=ok;el.onerror=no;el.src=src})
  try{await open(url);if(m.kind==='v'&&!el.videoWidth)throw Error("Preview conversion required")}catch(err){
   if(m.kind!=='v')throw err
   let probe=await api('mediaSize',{key:m.key})
   a.native=probe
   if(!m.fallback){msg('Creating a compatible local preview for '+m.name+'…');m.fallback=(await api('capture',{op:'proxy',key:m.key,height:720})).key}
   try{await open(a.url=base+'/media/'+m.fallback)}catch{
    m.fallback=(await api('capture',{op:'proxy',key:m.key,height:720})).key;await open(a.url=base+'/media/'+m.fallback)
   }
  }
  if(!Number.isFinite(el.duration)||el.duration<.02||m.kind==='v'&&!el.videoWidth)throw Error()
  a.duration=m.duration=el.duration;a.ok=true
  if(m.kind==='v'){
   a.width=a.native?.w||el.videoWidth;a.height=a.native?.h||el.videoHeight;a.ratio=a.width/a.height
   blockFor(a,0)
   await new Promise((ok,no)=>{el.onseeked=ok;el.onerror=no;el.currentTime=Math.min(.7,m.duration/3)})
   let cv=document.createElement('canvas');cv.width=192;cv.height=108
   cv.getContext('2d').drawImage(el,0,0,192,108);a.thumb=cv.toDataURL('image/jpeg')
   a.poster=new Image();a.poster.onload=schedulePaint;a.poster.src=a.thumb
  }
  await inspect(a)
 }catch(e){a.ok=false;a.reason=e?.message||el.error?.message}
 finally{el.removeAttribute('src');el.load()}
 return a.ok
}
async function importFiles(files,zone){
 if(loading||initializing||document.body.classList.contains('atHome')||document.querySelector('dialog[open]'))return
 stop();markLoading(true)
 let cursor={v:zone?.t??doc.time,a:zone?.t??doc.time},issues=[]
 if(zone)doc.lanes[zone.k]=zone.n
 for(let [index,f] of files.entries()){
  msg('Storing '+f.name+' locally…')
  try{
   let key=await upload(f,index+1,files.length),old=doc.library.find(m=>m.key===key)
   let m=old||{key,name:f.name,size:f.size,still:/\.(png|jpg|jpeg|bmp|webp|avif|gif)$/i.test(f.name),kind:f.type.startsWith('audio/')||/\.(wav|mp3|ogg|aac|m4a|flac|opus|weba)$/i.test(f.name)?'a':'v'}
   let repair=old&&!assets.get(key)?.ok
   if(!assets.get(key)?.ok&&!await prepare(m,f))throw Error(assets.get(key)?.reason||'Cannot preview '+f.name)
   if(!old)doc.library.push(m)
   if(repair){clearPlayers();draw();msg('Media restored.')}
   else if(zone&&zone.k!==m.kind)issues.push(f.name)
   else if(append(m,cursor[m.kind]))cursor[m.kind]+=m.duration
   else issues.push(f.name)
  }catch(e){msg(e.message)}
  markLoading(false);persist();markLoading(true)
 }
 $('transfer').hidden=true;markLoading(false);draw();if(tabName==='Library'||tabName==='Sync')refreshPanel();if(issues.length)msg('Not placed · '+issues.join(', ')+' · Choose a free space or another track. The files are in Media.')
}
$('add').onclick=()=>$('files').click()
$('files').onchange=e=>{importFiles([...e.target.files]);e.target.value=''}
window.ondragover=e=>e.preventDefault()
window.ondrop=e=>{e.preventDefault();if(!$('chooser').open)importFiles([...e.dataTransfer.files])}
function append(m,start=doc.time){
 stop()
 let k=m.kind,n=doc[k]?doc.lanes[k]:1
 if(row(k,n).some(o=>start<end(o)-.00001&&start+m.duration>o.start+.00001)){
  msg('Not enough space on '+k.toUpperCase()+n+'. Choose another track or move the playhead.');return false
 }
 remember()
 linked.clear();if(!doc[k])doc[k]=1
 let c={key:m.key,id:uid(),track:n,kind:k,in:0,length:m.duration,start,gain:k==='a'?.55:1,layout:k==='v'&&n>1?'tr':'full'}
 doc.clips.push(c);doc.selected=c.id;doc.lanes[k]=n;doc.time=start
 commit();revealHead()
 let lane=document.querySelector('.row.'+k+'[data-track="'+n+'"]');if(lane){
  let top=lane.getBoundingClientRect().top-scrollBox.getBoundingClientRect().top
  if(top<36)scrollBox.scrollTop+=top-36
  if(top+lane.offsetHeight>scrollBox.clientHeight)scrollBox.scrollTop+=top+lane.offsetHeight-scrollBox.clientHeight
 }
 msg('Placed on '+k.toUpperCase()+n+' at '+tc(start)+(end(c)>duration()+.0001?' · Material past END is excluded from export.':''))
 return true
}
function library(){
 $('library').replaceChildren();$('count').textContent=doc.library.length
 for(let m of doc.library){
  let a=assets.get(m.key),b=document.createElement('button'),s=document.createElement('span'),d=document.createElement('small')
  b.className='asset';b.disabled=!a?.ok
  let pic=document.createElement(a?.thumb?'img':'b')
  if(a?.thumb)pic.src=a.thumb;else pic.textContent=a?.ok?'♫':'!'
  s.textContent=m.name;d.textContent=a?.ok?clock(m.duration):'Missing · reimport'
  b.append(pic,s,d);hookBin(b,m);b.onclick=()=>append(m);b.title=m.name;$('library').append(b)
 }
 $('hint').textContent=doc.library.length?'Click to add at the head or drag to a free lane.':'Drop video or audio here. A copy is stored locally for reopening.'
}
function fit(){
 let ratio=projectRatio()
 let w=Math.min($('stage').clientWidth,$('stage').clientHeight*ratio)
 $('screen').style.width=w+'px';$('screen').style.height=w/ratio+'px'
}
new ResizeObserver(fit).observe($('stage'))
// Low-resolution samples are for pointer feedback only. Native media owns
// playback, audio and the committed seek. Keep a small moving window in memory.
const skimCanvas=document.createElement('canvas'),skimLine=document.createElement('div')
skimCanvas.id='skimCanvas';skimCanvas.hidden=true // Scratch surface only. Present through the opaque monitor.
skimLine.id='skimLine';skimLine.hidden=true;$('sheet').append(skimLine)
const blocks=new Map(),bitmaps=new Map()
let serial=0,requested=null,composing=false,paintPending=0,settleTimer=0,exitTimer=0,hovering=false
function resetSamples(){
 dismissSamples()
 for(let b of blocks.values())b.controller.abort()
 blocks.clear()
 for(let bm of bitmaps.values())bm.close()
 bitmaps.clear()
}
function blockFor(a,number){
 let id=a.key+':'+number,b=blocks.get(id)
 if(b){blocks.delete(id);blocks.set(id,b);return b}
 b={id,keys:[],frames:[],controller:new AbortController()};blocks.set(id,b)
 if(blocks.size>5){
  let old=blocks.values().next().value;old.controller.abort();blocks.delete(old.id)
 }
 readSamples(b,a,number,'keys')
 b.ready=readSamples(b,a,number,'frames')
 return b
}
async function readSamples(b,a,number,mode){
 try{
  let r=await fetch(base+'/scrub/'+a.key+'/'+number+'/'+mode,{signal:b.controller.signal})
  if(!r.ok)return
  let reader=r.body.getReader(),pending=new Uint8Array()
  for(;;){
   let {value,done}=await reader.read()
   if(done||b.controller.signal.aborted)return !b.controller.signal.aborted&&b.frames.length>0
   let bytes=new Uint8Array(pending.length+value.length)
   bytes.set(pending);bytes.set(value,pending.length)
   let view=new DataView(bytes.buffer),at=0
   while(at+8<=bytes.length){
    let t=view.getFloat32(at,true),n=view.getUint32(at+4,true)
    if(n>2000000||!n)return
    if(at+8+n>bytes.length)break
    let blob=new Blob([bytes.subarray(at+8,at+8+n)],{type:'image/jpeg'})
    b[mode].push({t,blob});at+=8+n
   }
   pending=bytes.slice(at)
   if(requested&&(skimCanvas.hidden||requested.coarse))queueSample()
  }
 }catch{}
}
async function imageFor(c,time){
 let a=assets.get(c.key)
 if(!a?.ok)return null
 if(c.title||a.still)return {a,c,t:time,image:a.img}
 let t=limit(c.in+time-c.start,0,a.duration-.0001),part=Math.floor(t/48),rel=t-part*48
 let b=blockFor(a,part)
 let frame=b.frames[Math.round(rel*24)]||b.frames[Math.floor(rel*24)]
 if(!frame&&a.film){
  let i=limit(Math.floor(t/a.step),0,a.count-1)
  return {image:a.film,c,a,t:i*a.step,crop:[(i%8)*144,Math.floor(i/8)*82,144,82]}
 }
 if(!frame&&b.keys.length)frame=b.keys.reduce((x,y)=>Math.abs(y.t-rel)<Math.abs(x.t-rel)?y:x)
 if(!frame&&a.poster?.naturalWidth&&t<.5)return {image:a.poster,c,a,t:0}
 if(!frame)return null
 let bm=bitmaps.get(frame)
 if(!bm){
  bm=await createImageBitmap(frame.blob)
  if(b.controller.signal.aborted){bm.close();return null}
  bitmaps.set(frame,bm)
 }
 return {image:bm,c,a,t:frame.t+part*48}
}
function queueSample(){
 if(!paintPending&&!composing)paintPending=requestAnimationFrame(paintSample)
}
async function paintSample(){
 paintPending=0
 let req=requested
 if(!req||playing)return
 composing=true
 try{
  let tails=cutTails(),layers=req.t>=duration()?[]:videoClips().filter(c=>visibleClip(c)&&pictureOn(c,req.t,tails))
  let full=layers.map(c=>c.layout).lastIndexOf('full')
  if(full>0&&!complex())layers=layers.slice(full)
  let frames=await Promise.all(layers.map(c=>imageFor(c,pictureTime(c,req.t,tails))))
  if(!requested||playing||req!==requested||req.id!==serial||frames.some(x=>!x))return
  let ratio=projectRatio()
  let w=Math.round(Math.min(800,510*ratio)),h=Math.round(w/ratio)
  if(skimCanvas.width!==w||skimCanvas.height!==h){skimCanvas.width=w;skimCanvas.height=h}
  let ctx=skimCanvas.getContext('2d',{alpha:false})
  ctx.fillStyle='#000';ctx.fillRect(0,0,w,h)
  let samples=new Map()
  for(let {image,c,a,crop} of frames){
   if(crop){let cv=newCanvas(crop[2],crop[3]);cv.getContext('2d').drawImage(image,...crop,0,0,cv.width,cv.height);image=cv}
   samples.set(c.id,image)
  }
  compose(ctx,w,h,req.t,samples)
  skimCanvas.dataset.sample=frames.map(f=>f.t.toFixed(4)).join(',')
  req.coarse=frames.some(f=>!f.c.title&&!f.a.still&&Math.abs(f.t-(f.c.in+pictureTime(f.c,req.t,tails)-f.c.start))>.05)
  if(req.pending&&!waitingForVideo())return
  skimCanvas.hidden=false
  presentSample(req.t)
  while(bitmaps.size>48){let first=bitmaps.keys().next().value;bitmaps.get(first).close();bitmaps.delete(first)}
 }catch{}finally{
  composing=false
  if(requested&&requested!==req)queueSample()
 }
}
function dismissSamples(){
 let sampled=!skimCanvas.hidden
 serial++;requested=null;hovering=false;clearTimeout(settleTimer);clearTimeout(exitTimer)
 if(paintPending)cancelAnimationFrame(paintPending)
 paintPending=0;skimCanvas.hidden=true;skimLine.hidden=true
 if(sampled)paintLive()
}
function waitingForVideo(){
 return [...players.values()].some(v=>v.tagName==='VIDEO'&&(v.seeking||v.readyState<2))
}
function handoff(){
 // Retire hover/drag requests before decoding the committed time. Old callbacks
 // must never put a sampled frame back over an already settled seek.
 dismissSamples()
 if(playing||!waitingForVideo())return
 let id=serial
 requested={t:doc.time,id,pending:true}
 queueSample()
 function settle(){
  if(id!==serial||!requested?.pending)return
  if(waitingForVideo()){exitTimer=setTimeout(settle,32);return}
  dismissSamples();paintLive()
 }
 exitTimer=setTimeout(settle,32)
}
function skim(t,hover){
 if(playing||loading)return
 if(!videoClips().length){if(!hover){doc.time=t;tick()}return}
 clearTimeout(settleTimer);clearTimeout(exitTimer)
 if(!requested||requested.pending)serial++
 hovering=hover
 if(hover){
  skimLine.hidden=false;skimLine.style.left=(gutter+t*pps())+'px'
  skimLine.dataset.time=tc(t)
  skimLine.classList.toggle('flip',pps()*t-scrollBox.scrollLeft>viewWidth()-100)
 }else{
  doc.time=t;tick()
  settleTimer=setTimeout(()=>{if(drag&&!drag.c&&!playing&&!hovering){sync(true);handoff()}},135)
 }
 requested={t,id:serial};queueSample()
}
function leaveSkim(){if(hovering)dismissSamples()}
$('scroll').addEventListener('pointerleave',leaveSkim)
window.addEventListener('blur',leaveSkim)
$('scroll').addEventListener('scroll',leaveSkim)
window.addEventListener('wheel',leaveSkim,{capture:true})
window.addEventListener('pointerdown',leaveSkim,true)
window.addEventListener('keydown',leaveSkim,true)

function sync(force=false){
 let t=doc.time,live=new Set(),tails=cutTails()
 for(let c of doc.clips){
  let a=assets.get(c.key)
  if(t>duration()||!pictureOn(c,t===duration()?Math.max(0,t-.000001):t,tails)||!a?.ok)continue
  if(c.title||a.still)continue
  live.add(c.id)
  let el=players.get(c.id),created=!el
  if(!el){
   el=document.createElement(c.kind==='v'?'video':'audio')
   el.preload='auto';el.onerror=()=>{if(a.proxy&&el.src===a.proxy&&players.get(c.id)===el){delete a.proxy;el.src=a.url;sync(true);msg("Preview proxy unavailable. Using original media.");return}if(players.get(c.id)===el&&el.hasAttribute('src')){stop();msg('Cannot preview '+a.name+'. Reopen the project or try another format.')}};el.onseeked=el.onloadeddata=el.oncanplay=()=>{
    if(players.get(c.id)!==el||el.seeking||el.readyState<2||playing)return
    if(requested?.pending&&!waitingForVideo())dismissSamples()
    paintLive()
   };el.src=doc.useProxies&&a.proxy?a.proxy:a.url;players.set(c.id,el)
   if(c.kind==='v')$('screen').append(el)
  }
  let over=t>=end(c)&&tails.has(c.id),sample=pictureTime(c,t,tails),hold=over&&sample<t-.00001
  if(hold&&!el.paused)el.pause()
  el.className=c.layout;el.style.zIndex=c.track;el.muted=over||muted||silent(c);el.volume=Math.min(1,c.gain)*ampAt(c,t-c.start);soundPreview(el,c,t)
  let target=c.in+Math.max(0,sample-c.start)
  if(created||force||(!el.seeking&&!el.ended&&Math.abs(el.currentTime-target)>.095)){
   // Matroska often stores PTS in milliseconds. Don't land just before
   // the requested frame when its nominal 120 fps timestamp rounds up.
   let rounded=c.kind==='v'&&/\.(mkv|webm)$/i.test(a.name)&&!playing
   el.currentTime=rounded?Math.min(a.duration,Math.max(target,Math.round(target*1000)/1000)+.000002):target
  }
  if(playing&&!hold&&![...players.values()].some(p=>p.seeking||p.readyState<2)&&el.paused&&!el.ended&&!el.seeking&&el.readyState>=2)el.play().catch(e=>{if(e.name!=='AbortError'){stop();msg(e.message)}})
 }
 for(let [id,el] of players)if(!live.has(id)){el.pause();el.remove();el.removeAttribute('src');el.load();players.delete(id)}
 paintLive()
}
function seek(t){
 doc.time=Math.max(0,t);expandTo(doc.time);sync(true);handoff();tick()
}
function tick(){
 if(typeof motionTick==="function")motionTick()
 let c=selected(),t=doc.time
 $('time').textContent=clock(t)+' / '+clock(duration())
 let xHead=gutter+t*pps()-scrollBox.scrollLeft
 $('head').style.left=(gutter+t*pps())+'px'
 $('code').textContent=tc(t);$('cap').style.left=xHead+'px'
 $('cap').hidden=xHead<gutter-1||xHead>scrollBox.clientWidth
 $('head').style.visibility=$('cap').hidden?'hidden':'visible'
 for(let id of ['split','left','right'])$(id).disabled=!c||t-c.start<tickMin()||end(c)-t<tickMin()
 if(playing){
  let x=gutter+t*pps(),s=$('scroll')
  if(x>s.scrollLeft+s.clientWidth-6||x<s.scrollLeft+gutter)s.scrollLeft=Math.max(0,x-gutter-12)
 }
}
function frame(now){
 requestAnimationFrame(frame)
 if(playing){
  let master=doc.clips.find(c=>active(c,doc.time)&&players.has(c.id)&&!players.get(c.id).ended)
  let stalled=[...players.values()].some(el=>!el.ended&&(el.seeking||el.readyState<2))
  if(stalled){for(let el of players.values())el.pause()}
  else if(master){
   let t=master.start+players.get(master.id).currentTime-master.in
   doc.time=limit(t,doc.time,duration())
  }else doc.time=Math.min(duration(),doc.time+Math.max(0,now-last)/1000)
  let r=doc.replay&&workArea()
  if(r&&auditionEnd==null&&doc.time>=r.b){seek(r.a);revealHead()}
  if(auditionEnd!=null&&doc.time>=auditionEnd){doc.time=Math.min(duration(),auditionEnd);stop()}
  if(doc.time>=duration())stop()
  sync();tick()
 }
 last=now
}
$('play').onclick=()=>{
 if(playing)return stop()
 dismissSamples()
 let r=doc.replay&&workArea()
 if(r&&auditionEnd==null&&(doc.time>=r.b||doc.time<r.a))seek(r.a)
 else if(doc.time>=duration())seek(0)
 syncStopListen();if($('playBeat'))$('playBeat').textContent='Pause';playing=true;last=performance.now();$('play').textContent='Ⅱ';sync()
}
$('mute').onclick=()=>{muted=!muted;$('mute').textContent=muted?'Unmute':'Mute';sync()}
const scrollBox=$('scroll'),gutter=108
let repaintId=0,saveZoom=0,resizeDrag=null,scrubId=0
const rate=()=>doc.fps==='source'?(assets.get(baseClip()?.key)?.fps||30):Number(doc.fps)
const frameAt=t=>Math.round(t*rate())/rate()
const tickMin=()=>1/rate()-.00001
const viewWidth=()=>Math.max(1,scrollBox.clientWidth-gutter-6)
const fitScale=()=>viewWidth()/viewSeconds()
const pps=()=>fitScale()*doc.zoom
const maxZoom=()=>Math.max(1,Math.min(16000000/viewWidth(),Math.max(8,rate()*32/fitScale())))
function tc(t,frames=true){
 let f=Math.round(rate()),raw=Math.max(0,Math.round(t*rate())),sec=Math.floor(raw/f)
 let pad=n=>String(n).padStart(2,'0')
 if(!frames)sec=Math.floor(t+.00001)
 return (sec>=3600?pad(Math.floor(sec/3600))+':':'')+pad(Math.floor(sec/60)%60)+':'+pad(sec%60)+(frames?':'+String(raw%f).padStart(f>=100?3:2,'0'):'')
}
// Reuse the scrub decode for the existing thumbnail strip on short clips.
async function sampleStrip(a){
 let b=blockFor(a,0)
 if(!await b.ready||assets.get(a.key)!==a)return false
 let count=Math.min(96,Math.max(8,Math.ceil(a.duration*2/8)*8)),step=a.duration/count
 let sheet=document.createElement('canvas');sheet.width=144*8;sheet.height=82*(count/8)
 let ctx=sheet.getContext('2d')
 for(let i=0;i<count;i++){
  if(assets.get(a.key)!==a)return false
  let frame=b.frames[Math.min(b.frames.length-1,Math.round((i+.5)*step*24))]
  let img=await createImageBitmap(frame.blob)
  let w=Math.min(144,82*a.ratio),h=w/a.ratio
  ctx.drawImage(img,(i%8)*144+(144-w)/2,Math.floor(i/8)*82+(82-h)/2,w,h);img.close()
 }
 a.film=sheet;a.count=count;a.step=step;schedulePaint()
 return true
}
async function inspect(a){
 let read=mode=>api('inspect',{mode,key:a.key,length:a.duration})
 try{
  let info=await read('rate');a.fps=info.rate;a.hasSound=!!info.sound
  if(assets.get(a.key)!==a)return
  if(info.sound)read('peaks').then(data=>{
   if(!data.peaks)return
   a.hz=data.hz;a.peaks=Uint8Array.from(atob(data.peaks),c=>c.charCodeAt(0))
   if(assets.get(a.key)===a)schedulePaint()
  }).catch(()=>{})
  if(a.kind==='v')(async()=>{
   if(a.duration<=48&&await sampleStrip(a).catch(()=>false))return
   if(assets.get(a.key)!==a)return
   let data=await read('film')
   if(!data.image)return
   let img=new Image();img.src='data:image/jpeg;base64,'+data.image;await img.decode()
   a.film=img;a.step=data.step;a.count=data.count
   if(assets.get(a.key)===a)schedulePaint()
  })().catch(()=>{})
  schedulePaint()
 }catch{}
}
function prepareCanvas(cv,width,height){
 let ratio=Math.min(2,devicePixelRatio)
 cv.style.width=width+'px';cv.style.height=height+'px'
 let w=Math.ceil(width*ratio),h=Math.ceil(height*ratio)
 if(cv.width!==w)cv.width=w
 if(cv.height!==h)cv.height=h
 let ctx=cv.getContext('2d')
 ctx.setTransform(ratio,0,0,ratio,0,0);ctx.clearRect(0,0,width,height)
 return ctx
}
function rulerGrid(p){
 let fps=rate(),pixelFrame=p/fps
 let granular=p>=100,minor,major,divisions
 let frameLimit=5.5/pixelFrame
 if(granular){
  // Pick the minor interval first so that increasing zoom never removes detail.
  let step=[1,2,3,4,5,6,8,10,12,15,20,24,30,40,48,60].find(v=>v>=frameLimit)||Math.ceil(frameLimit)
  minor=step/fps
  let groups=[1,2,3,4,5,6,8,10,12,15,16,20,24,30]
  let enough=k=>k*minor*p>=(duration()>=3600?102:86)
  divisions=groups.find(k=>enough(k)&&Math.round(fps)%(k*step)===0&&k*minor*p<175)||groups.find(enough)||Math.ceil(100/(minor*p))
  major=minor*divisions
 }else{
  minor=[.1,.2,.5,1,2,5,10,15,30,60,120,300,600,900,1800,3600].find(s=>s*p>=8)||Math.ceil(9/p)
  divisions=[1,2,4,5,6,10,12].find(k=>k*minor*p>=78&&Math.abs(k*minor-Math.round(k*minor))<.001)||10
  major=minor*divisions
 }
 return {minor,major,divisions,granular,fps}
}
function paintRuler(p,left,width){
 let paper=document.documentElement.dataset.theme==='paper'
 let ctx=prepareCanvas($('ticks'),width,36)
 let {minor,major,divisions,granular}=rulerGrid(p)
 ctx.font='11px Consolas,monospace';ctx.textBaseline='top'
 for(let i=Math.max(0,Math.floor(left/p/minor));i*minor*p<=left+width+1;i++){
  let x=Math.round(i*minor*p-left)+.5,big=i%divisions===0,mid=i%divisions===divisions/2
  ctx.fillStyle=paper?(big?'#344459':mid?'#596f81':'#8a9aaa'):big?'#a3adba':mid?'#717e8e':'#46505f'
  ctx.fillRect(x-.5,big?20:mid?24:29,1,big?16:mid?12:7)
  if(big){
   let label=tc(i*minor,granular)
   if(x+ctx.measureText(label).width+6<width){ctx.fillStyle=paper?'#314253':'#c8d0db';ctx.fillText(label,x+4,4)}
  }
 }
 $('code').textContent=tc(doc.time)
 $('code').title=rate().toFixed(3).replace(/\.?0+$/,'')+' fps · Use ← and → to move one frame'
 let grid=minor*p
 $('lanes').style.backgroundSize=(major*p)+'px 100%, '+grid+'px 100%'
 $('lanes').style.setProperty('--minorAlpha',String(grid<7?.023:grid<14?.034:.047))
 $('ticks').dataset.step=minor.toFixed(8)
 $('ticks').dataset.major=major.toFixed(8)
}
let detailTimer=0,detailBusy=false
const details=new Map()
function detailKey(a,t,tile,p){
 if(!a.film||a.step*p<tile*1.3)return null
 let step=Math.min(1,Math.max(1/(a.fps||30),2**Math.floor(Math.log2(tile/p))))
 let start=Math.floor(t/(32*step))*32*step
 return {step,start,key:a.key,id:a.key+'-'+step+'-'+start}
}
let visibleDetail=new Map()
async function fetchDetail(){
 if(detailBusy||drag||playing)return
 let next=[...visibleDetail.values()].find(x=>!details.has(x.id))
 if(!next)return
 detailBusy=true
 try{
  let data=await api('inspect',{...next,mode:'detail'})
  let img=new Image();img.src='data:image/jpeg;base64,'+data.image;await img.decode()
  details.set(next.id,img)
 }catch{details.set(next.id,null)}
 if(details.size>24)details.delete(details.keys().next().value)
 detailBusy=false;schedulePaint()
}
function paintClip(b,c,a,p,left,width){
 let w=b.offsetWidth,h=b.clientHeight,cv=b.querySelector('canvas')
 let from=Math.max(0,Math.floor(left-c.start*p)),to=Math.min(w,Math.ceil(left+width-c.start*p))
 if(from>=to){if(cv.width>1)cv.width=1;return}
 let span=to-from
 cv.style.left=from+'px'
 let ctx=prepareCanvas(cv,span,h),isVideo=c.kind==='v'
 let top=19,bottom=h,filmH=isVideo?(a?.peaks?h-34:h-top):0
 let offset=c.in+from/p
 if(filmH>0&&(a?.film||a?.poster)){
  let tile=Math.max(32,Math.round(filmH*16/9))
  for(let x=-(from%tile);x<span;x+=tile){
   let t=offset+(x+tile/2)/p
   if(a.film){
    t=limit(t,0,Math.max(0,a.duration-.001))
    let detail=detailKey(a,t,tile,p)
    if(detail)visibleDetail.set(detail.id,detail)
    let film=detail&&details.get(detail.id)
    let i=film?limit(Math.floor((t-detail.start)/detail.step),0,31):limit(Math.floor(t/a.step),0,a.count-1)
    ctx.drawImage(film||a.film,(i%8)*144,Math.floor(i/8)*82,144,82,x,top,tile,filmH)
   }else ctx.drawImage(a.poster,x,top,tile,filmH)
  }
 }
 if(a?.peaks){
  let y=top+filmH,mid=(y+bottom)/2,amp=(bottom-y-2)/2
  ctx.fillStyle=isVideo?'#14373c':'#332d55';ctx.fillRect(0,y,span,bottom-y)
  ctx.fillStyle=isVideo?'#70c7bc':'#c6adff'
  let data=a.peaks,hz=a.hz
  for(let x=0;x<span;x++){
   let i=Math.floor((offset+x/p)*hz),j=Math.ceil((offset+(x+1)/p)*hz),peak=0
   for(;i<j;i++)peak=Math.max(peak,data[i]||0)
   if(hz<p){let ft=(offset+x/p)*hz,idx=Math.floor(ft);peak=(data[idx]||0)*(1-ft+idx)+(data[idx+1]||0)*(ft-idx)}
   let level=Math.max(.5,Math.pow(peak/255,.77)*amp)
   ctx.fillRect(x,mid-level,1,level*2)
  }
 }
 if(c.title){
  ctx.fillStyle=c.title.type==='caption'?'#3c355a':'#49333f';ctx.fillRect(0,0,span,h)
  ctx.font='600 12px Segoe UI';ctx.fillStyle='#e1d9ff';ctx.fillText(c.title.type==='sticker'?'✧   Sticker':c.title.type==='caption'?'CC   Caption':'T   Title',10,h-12)
 }
 fadeHandles(b,c,p)
 if(c.audio)drawEnvelope(ctx,c,p,h,from,span)
 if(c.join)drawJoin(ctx,c,from,p,h,span)
 let title=b.querySelector('span')
 title.style.left=(from+8)+'px';title.style.width=Math.max(0,span-18)+'px'
}
function paint(){
 repaintId=0;visibleDetail.clear()
 let p=pps(),left=scrollBox.scrollLeft,width=scrollBox.clientWidth-gutter
 if(width<=0)return
 paintRuler(p,left,width)
 drawMarks(p,left,width)
 for(let b of $('lanes').querySelectorAll('.clip')){
  let c=b.clipData
  if(c)paintClip(b,c,assets.get(c.key),p,left,width)
 }
 let x=gutter+doc.time*p-left
 $('head').style.visibility=x<gutter-1||x>scrollBox.clientWidth?'hidden':'visible'
 $('cap').style.left=x+'px';$('cap').hidden=x<gutter-1||x>scrollBox.clientWidth
 clearTimeout(detailTimer);if(visibleDetail.size)detailTimer=setTimeout(fetchDetail,170)
 $('zoom').max=Math.log2(maxZoom());$('zoom').value=Math.log2(doc.zoom)
 $('zoomValue').textContent=Number(doc.zoom.toFixed(doc.zoom<10?1:0))+'×'
}
function schedulePaint(){if(!repaintId)repaintId=requestAnimationFrame(paint)}
function layoutClips(){
 let p=pps(),d=span()
 $('pin').style.setProperty('--viewport',scrollBox.clientWidth+'px')
 $('sheet').style.width=Math.min(24000000,gutter+6+p*d)+'px'
 $('endMark').hidden=!duration()
 $('endMark').style.left=(gutter+duration()*p)+'px'
 for(let b of $('lanes').querySelectorAll('.clip')){
  let c=b.clipData,w=Math.max(1,Math.min(d-c.start,c.length)*p)
  b.style.left=(gutter+p*c.start)+'px';b.style.width=w+'px'
  b.classList.toggle('narrow',w<32)
 }
 tick();schedulePaint()
}
function timeline(){
 targets()
 doc.zoom=limit(doc.zoom||1,1,maxZoom())
 $('lanes').replaceChildren();$('lanes').classList.toggle('duo',doc.v+doc.a<=2)
 for(let kind of ['v','a'])for(let j=0;j<doc[kind];j++){
  let track=kind==='v'?doc.v-j:j+1,r=document.createElement('div'),label=document.createElement('button')
  r.className='row '+kind;r.dataset.track=track;r.dataset.kind=kind
  label.textContent=kind.toUpperCase()+track;label.className=doc.lanes[kind]===track?'target':''
  label.title='Select destination for imports'
  label.onclick=()=>{doc.lanes[kind]=track;timeline();persist()}
  let strip=document.createElement('div'),m=document.createElement('button'),off=isMuted(kind,track)
  strip.className='strip';m.className='trackMute';m.innerHTML=speaker(off)
  m.title=(off?'Unmute ':'Mute ')+label.textContent+' audio'
  m.setAttribute('aria-label',m.title);m.setAttribute('aria-pressed',String(off))
  m.onclick=()=>muteTrack(kind,track)
  strip.append(label,m,mixButton(kind,track));r.append(strip);$('lanes').append(r)
  for(let c of row(kind,track)){
   let a=assets.get(c.key),b=document.createElement('button'),s=document.createElement('span')
   b.className='clip'+(c.id===doc.selected?' selected':'')+(!a?.ok?' missing':'')
   if(c.title)b.classList.add('graphic',c.title.type==='caption'?'captionClip':'titleClip')
   b.dataset.id=c.id;b.clipData=c
   let cv=document.createElement('canvas')
   b.append(cv)
   s.textContent=(a?.ok?'':'Missing · ')+(a?.name||'Media')
   b.title=s.textContent+' · '+tc(c.start)+' – '+tc(end(c))+' · '+Math.round(c.gain*100)+'%'
   if(silent(c)){b.classList.add('silent');s.textContent='Muted · '+s.textContent}
   b.append(s)
   if(a?.ok)for(let edge of ['in','out']){
    let handle=document.createElement('i');handle.dataset.edge=edge;handle.title='Drag to trim '+edge;b.append(handle)
   }
   r.append(b)
  }
 }
 layoutClips()
}
new ResizeObserver(()=>{if(!drag)layoutClips()}).observe(scrollBox)
function controls(){
 if(panelId!==doc.selected||panelProject!==doc||panelShape!==editShape()){refreshPanel()}
 $('redo').disabled=!redoStack.length
 let c=selected()
 $('selection').textContent=c?c.kind.toUpperCase()+c.track+' · '+assets.get(c.key)?.name:'Select a clip'
 for(let id of ['offset','gain','align','skip','del','layout','clipMute'])$(id).disabled=!c
 if(c?.title||assets.get(c?.key)?.still)for(let id of ['gain','clipMute','skip'])$(id).disabled=true
 $('clipMute').textContent=c?.muted?'Unmute clip':'Mute clip'
 $('clipMute').setAttribute('aria-pressed',String(!!c?.muted))
 $('clipMute').title='Toggle this clip’s audio in preview and export'
 $('layout').hidden=c?.kind!=='v'
 $('gain').value=c?Math.round(c.gain*100):0;$('pct').textContent=$('gain').value+'%'
 $('offset').value=c?+c.start.toFixed(3):0;$('skip').value=c?+c.in.toFixed(3):0
 $('layout').value=c?.layout||'full'
 $('undo').disabled=!historyList.length
 $('play').disabled=!duration();$('save').disabled=busy||!doc.clips.length||missing()
 $('snap').textContent=doc.snap?'Snap on':'Snap off';$('snap').className=doc.snap?'target':''
 $('fps').value=doc.fps;$('project').textContent=doc.name
}
function draw(){
 for(let c of doc.clips)if(c.title)virtual(c)
 $('monitor').value=doc.monitor||1
 applyWorkspace();setRangeButton()
 stop();library();controls();fit();doc.time=Math.max(0,doc.time);runway=Math.max(runway,doc.time+viewSeconds());timeline();sync(true)
 $('projectSettings').textContent=(doc.size?doc.size.join(' × ')+' · ':'')+(doc.fixed?readable(fixedEnd())+' · ':'')+'Project settings'
 $('empty').hidden=!!doc.clips.length
 $('screen').hidden=!videoClips().length&&!doc.size
 paintLive();highlight()
}
function valid(c,n,t,len=c.length){
 return t>=0&&Number.isFinite(t)&&!row(c.kind,n).some(o=>o!==c&&t<end(o)-.00001&&t+len>o.start+.00001)
}
const at=e=>Math.max(0,frameAt((e.clientX-$('sheet').getBoundingClientRect().left-gutter)/pps()))
// Only playhead gestures use this grid. Clip edges, markers and hover use at().
function scrubTime(e){
 let p=pps(),left=scrollBox.scrollLeft
 let x=limit(e.clientX-$('ticks').getBoundingClientRect().left,0,scrollBox.clientWidth-gutter-1)
 if(!doc.snap||e.altKey)return Math.max(0,(left+x)/p)
 let {minor,granular,fps}=rulerGrid(p),spacing=minor*p
 let width=scrollBox.clientWidth-gutter
 let first=Math.max(0,Math.ceil((left-.5)/spacing)),last=Math.floor((left+width-.500001)/spacing)
 let i=Math.max(0,Math.floor((left+x)/spacing))
 // The canvas draws at rounded CSS pixels. Compare the two painted neighbors.
 let pixel=n=>Math.round(n*spacing-left)+.5
 if(x>=(pixel(i)+pixel(i+1))/2)i++
 if(last>=first)i=limit(i,first,last)
 return granular?Math.round(i*minor*fps)/fps:+(i*minor).toFixed(9)
}
function guide(t,label){
 let line=$('guide')
 line.hidden=t==null
 if(t!=null){line.style.left=(gutter+t*pps())+'px';let text=document.createElement('span');text.textContent=label+'  '+tc(t);line.replaceChildren(text);line.classList.toggle('flip',t*pps()-scrollBox.scrollLeft>viewWidth()-165)}
}
function nearest(t,c,len,alt){
 if(!doc.snap||alt)return null
 let best=9/pps(),found=null
 for(let edge of [0,doc.time,...(doc.markers||[]).map(m=>m.time),...doc.clips.filter(o=>o!==c).flatMap(o=>[o.start,end(o)])]){
  for(let delta of [edge-t,edge-t-len]){
   if(Math.abs(delta)<best&&t+delta>=0){found={to:t+delta,edge};best=Math.abs(delta)}
  }
 }
 return found
}
$('sheet').onpointerdown=e=>{
 if(drag||e.button||e.target.closest('.strip,#code')||loading)return
 stop();e.preventDefault();document.activeElement?.blur()
 let b=e.target.closest('.clip'),c=b?.clipData
 drag={pointer:e.pointerId,c,b,x:e.clientX,y:e.clientY,point:c?at(e):scrubTime(e),scroll:scrollBox.scrollLeft,edge:e.target.dataset.edge,fade:e.target.dataset.fade,oldFade:c?.audio?.[e.target.dataset.fade]||0}
 $('sheet').setPointerCapture(e.pointerId)
 if(c){
  if(e.shiftKey&&selected()?.track===c.track&&selected().kind===c.kind){
   let lo=Math.min(c.start,selected().start),hi=Math.max(c.start,selected().start)
   linked=new Set(row(c.kind,c.track).filter(x=>x.start>=lo&&x.start<=hi).map(x=>x.id))
  }else if(e.ctrlKey){if(doc.selected)linked.add(doc.selected);linked.add(c.id)}
  else linked.clear()
  doc.selected=c.id;doc.lanes[c.kind]=c.track;targets()
  document.querySelectorAll('.clip').forEach(el=>el.classList.toggle('selected',el===b))
  controls();tick();highlight()
 }else{
  let lane=e.target.closest('.row')
  if(lane){doc.lanes[lane.dataset.kind]=Number(lane.dataset.track);doc.selected=null;linked.clear();controls();targets()}
  skim(drag.point,false)
 }
}
function moveDrag(e){
 if(!drag)return
 if(drag.fade)return changeFade(e)
 let {c,b,x,y,scroll,edge}=drag
 if(!c)return
 if(Math.hypot(e.clientX-x,e.clientY-y)<3&&!drag.moving)return
 drag.moving=true
 let p=pps(),dx=(e.clientX-x+scrollBox.scrollLeft-scroll)/p
 if(edge){
  let leading=edge==='in',siblings=row(c.kind,c.track).filter(o=>o!==c)
  let min=leading?Math.max(0,c.start-c.in,...siblings.filter(o=>end(o)<=c.start+.00001).map(end)):c.start+1/rate()
  let max=leading?end(c)-1/rate():Math.min(c.start+assets.get(c.key).duration-c.in,...siblings.filter(o=>o.start>=end(c)-.00001).map(o=>o.start))

  if(!Number.isFinite(max)||max<min)return
  let point=limit(frameAt((leading?c.start:end(c))+dx),min,max)
  let hit=nearest(point,c,0,e.altKey)
  if(hit&&hit.to>=min&&hit.to<=max)point=hit.to;else hit=null
  drag.trim=leading?{start:point,in:c.in+point-c.start,length:end(c)-point}:{length:point-c.start}
  let preview={...c,...drag.trim}
  b.style.left=(gutter+preview.start*p)+'px';b.style.width=(preview.length*p)+'px'
  b.classList.add('trimming')
  paintClip(b,preview,assets.get(c.key),p,scrollBox.scrollLeft,viewWidth())
  guide(point,hit?'Snap':leading?'In':'Out')
  msg('Duration '+tc(preview.length)+' · '+(leading?'In':'Out')+' '+tc(point)+' · Alt bypasses snapping')
  return
 }
 let target=document.elementFromPoint(e.clientX,e.clientY)?.closest('.row')
 let n=target?.dataset.kind===c.kind?Number(target.dataset.track):c.track
 let t=Math.max(0,frameAt(c.start+dx)),hit=nearest(t,c,c.length,e.altKey)
 if(hit)t=hit.to
 guide(hit?.edge,'Snap')
 drag.to=t;drag.n=n
 let dest=document.querySelector('.row.'+c.kind+'[data-track="'+n+'"]')
 b.style.transform='translate('+((t-c.start)*p)+'px,'+(dest.offsetTop-b.parentElement.offsetTop)+'px)'
 let group=batchClips(c)
 if(group.length>1){
  let d=t-c.start
  let blocked=group.some(x=>x.start+d<0||row(x.kind,x.track).some(o=>!group.includes(o)&&end(x)+d>o.start+.00001&&x.start+d<end(o)-.00001))
  for(let el of $('lanes').querySelectorAll('.clip'))if(group.includes(el.clipData)){el.classList.add('moving');el.style.transform='translateX('+(d*p)+'px)';el.classList.toggle('bad',blocked)}
  msg(group.length+' linked clips · '+tc(t)+(blocked?' · Space required':''))
  return
 }
 b.classList.add('moving');b.classList.toggle('bad',!valid(c,n,t))
 msg(c.kind.toUpperCase()+n+' · '+tc(t)+(hit?' · Snapped':'')+' · Hold Alt to bypass snapping')
}
// Captured scrubbing continues even when Windows stops sending pointer moves.
function stopScrubFrame(){
 if(scrubId)cancelAnimationFrame(scrubId)
 scrubId=0
}
function endLostScrub(){
 let d=drag
 if(!d||d.c)return
 stopScrubFrame();drag=null
 let sheet=$('sheet')
 if(sheet.hasPointerCapture(d.pointer))sheet.releasePointerCapture(d.pointer)
 seek(doc.time);persist()
}
$('sheet').addEventListener('lostpointercapture',e=>{
 if(drag?.pointer===e.pointerId&&e.target===$('sheet'))endLostScrub()
})
window.addEventListener('blur',endLostScrub)
document.addEventListener('visibilitychange',()=>{if(document.hidden)endLostScrub()})
function scrubFrame(now){
 scrubId=0
 let d=drag
 if(!d||d.c||!d.latest)return
 if(!d.latest.buttons||!$('sheet').hasPointerCapture(d.pointer)||document.hidden||playing||loading){
  endLostScrub();return
 }
 let x=d.latest.clientX-$('ticks').getBoundingClientRect().left,width=scrollBox.clientWidth-gutter
 let outside=x<0?x:Math.max(0,x-width)
 let before=scrollBox.scrollLeft,more=false
 if(outside){
  let dt=limit(now-(d.lastFrame??now),0,40)/1000
  let speed=Math.sign(outside)*Math.min(1050,48+Math.abs(outside)*6)
  let p=pps(),maxTime=Math.max(86400,duration(),d.point)
  let bound=Math.max(0,Math.min(24000000-gutter,maxTime*p)-width)
  if(speed>0)expandTo((before+width+48)/p)
  let maxLeft=Math.min(bound,scrollBox.scrollWidth-scrollBox.clientWidth)
  let amount=speed*dt+(d.remainder||0)
  let goal=limit(before+amount,0,maxLeft)
  scrollBox.scrollLeft=goal
  let left=scrollBox.scrollLeft
  d.remainder=limit(goal-left,-1,1)
  more=speed<0?left>0:left<maxLeft-.5
  d.lastFrame=now
  if(before!==left)schedulePaint()
 }else{d.remainder=0;d.lastFrame=null}
 let time=scrubTime(d.latest)
 if(time!==doc.time)skim(time,false)
 if(more&&drag===d)scrubId=requestAnimationFrame(scrubFrame)
}
window.onpointermove=e=>{
 if(!drag&&!resizeDrag){
  if(!playing&&!loading&&!e.buttons&&menu.hidden&&!document.querySelector('dialog[open]')&&e.target.closest('.clip')&&!e.target.dataset.edge&&!e.target.dataset.fade){
   skim(at(e),true)
  }else leaveSkim()
  return
 }
 if(resizeDrag){sizePanel(resizeDrag.h+resizeDrag.y-e.clientY);return}
 if(!drag)return
 if(!drag.c){
  if(e.pointerId!==drag.pointer)return
  if(!(e.buttons&1))return endLostScrub()
  drag.latest=e
  if(!scrubId)scrubId=requestAnimationFrame(scrubFrame)
 }else moveDrag(e)
}
window.onpointerup=e=>{
 if(resizeDrag){resizeDrag=null;doc.panel=$('timeline').offsetHeight;persist();return}
 if(!drag)return
 if(e.pointerId!==drag.pointer)return
 stopScrubFrame()
 let {c,moving,n,to,point,edge,trim,fade,audio}=drag;drag=null;guide(null)
 if(fade){if(audio){remember();c.audio=audio;panelId=undefined;commit()}else timeline();return}
 if(moving){
  if(edge){
   if(trim){remember();c.audio=audioSlice(c,(trim.start??c.start)-c.start,trim.length);c.fx=motionSlice(c,(trim.start??c.start)-c.start,trim.length);panelId=undefined;Object.assign(c,trim);doc.time=edge==='in'?c.start:Math.max(c.start,end(c)-1/rate());commit();msg('Trimmed to '+tc(c.length))}
   else timeline()
  }else if(batchClips(c).length>1){moveBatch(c,to)}
  else if(valid(c,n,to)){
   remember();c.start=to;c.track=n;doc.lanes[c.kind]=n;doc.time=to;commit()
  }else{timeline();msg('Place clips in free space or use another track.')}
 }else{seek(c?point:scrubTime(e));timeline();highlight();persist()}
}
window.onpointercancel=e=>{if(drag&&drag.pointer!==e.pointerId)return;if(drag&&!drag.c)return endLostScrub();resizeDrag=null;drag=null;guide(null);seek(doc.time);timeline()}
function sizePanel(h){
 $('timeline').style.height=Math.round(limit(h||innerHeight*.45,Math.min(244,innerHeight*.42),Math.max(237,innerHeight-263)))+'px'
}
$('divider').onpointerdown=e=>{
 if(e.button)return
 resizeDrag={h:$('timeline').offsetHeight,y:e.clientY}
 e.currentTarget.setPointerCapture(e.pointerId);e.preventDefault()
}
$('divider').ondblclick=()=>{delete doc.panel;sizePanel();persist()}
window.addEventListener('resize',()=>sizePanel(doc.panel))
let zoomAnchor=null
function zoomTo(value,x){
 if(drag)return
 let p=pps(),anchor=limit(x??(doc.time*p-scrollBox.scrollLeft),0,viewWidth())
 if(x===undefined&&(doc.time*p-scrollBox.scrollLeft<0||doc.time*p-scrollBox.scrollLeft>viewWidth()))anchor=viewWidth()/2
 let time=(scrollBox.scrollLeft+anchor)/p
 if(zoomAnchor&&Math.abs(zoomAnchor.x-anchor)<.01&&Math.abs(zoomAnchor.t*p-anchor-scrollBox.scrollLeft)<=.6)time=zoomAnchor.t
 zoomAnchor={x:anchor,t:time}
 doc.zoom=limit(value,1,maxZoom())
 layoutClips();scrollBox.scrollLeft=time*pps()-anchor
 doc.pan=scrollBox.scrollLeft/pps()
 clearTimeout(saveZoom);saveZoom=setTimeout(()=>{saveZoom=0;persist()},300)
}
$('zoom').oninput=()=>zoomTo(2**Number($('zoom').value))
$('zoomOut').onclick=()=>zoomTo(doc.zoom/1.5)
$('zoomIn').onclick=()=>zoomTo(doc.zoom*1.5)
$('zoomFit').onclick=()=>{zoomTo(1);scrollBox.scrollLeft=0}
window.addEventListener('wheel',e=>{
 if(e.ctrlKey||e.metaKey){
  e.preventDefault()
  if(e.target.closest('#timeline')&&!loading){
   let dy=e.deltaY*(e.deltaMode===1?18:1)
   zoomTo(doc.zoom*Math.exp(limit(-dy*.002,-.65,.65)),e.clientX-scrollBox.getBoundingClientRect().left-gutter)
  }
 }else if(e.target.closest('#scroll')&&(e.shiftKey||scrollBox.scrollHeight<=scrollBox.clientHeight)&&!e.deltaX){
  e.preventDefault();scrollBox.scrollLeft+=e.deltaY*(e.deltaMode===1?18:1)
 }
},{capture:true,passive:false})
window.addEventListener('keydown',e=>{
 if(document.body.classList.contains('atHome'))return
 if((e.ctrlKey||e.metaKey)&&['+','=','-','0','_'].includes(e.key)){e.preventDefault();e.stopImmediatePropagation();return}
 if(e.key==='Escape'&&drag){if(!drag.c)return endLostScrub();drag=null;guide(null);seek(doc.time);timeline();return}
 if(loading||document.querySelector('dialog[open]')||!menu.hidden||e.target.matches('input,select,textarea,[contenteditable]')||drag)return
 if(['ArrowLeft','ArrowRight'].includes(e.key)){
  e.preventDefault();stop();seek(frameAt(doc.time)+(e.key==='ArrowLeft'?-1:1)*(e.shiftKey?10:1)/rate())
  revealHead();clearTimeout(stepTimer);stepTimer=setTimeout(persist,220)
 }
 if(e.key==='Escape'&&resizeDrag)resizeDrag=null
},true)
scrollBox.addEventListener('scroll',()=>{doc.pan=scrollBox.scrollLeft/pps();expandTo(doc.pan+viewWidth()/pps());schedulePaint()})
function edit(action){
 let c=selected(),t=doc.time
 if(!c||(['split','left','right'].includes(action)&&(t-c.start<tickMin()||end(c)-t<tickMin())))return
 stop();remember()
 let old=end(c),shift=0
 if(action==='split'){
  let next={...clone(c),key:c.title?'title-'+uid():c.key,fx:motionSlice(c,t-c.start,old-t),id:uid(),start:t,in:c.in+t-c.start,length:old-t}
  next.audio=audioSlice(c,t-c.start,old-t);c.audio=audioSlice(c,0,t-c.start);delete next.join;for(let x of doc.clips)if(x.join?.from===c.id)x.join.from=next.id
  c.length=t-c.start;doc.clips.push(next);doc.selected=next.id
 }else if(action==='left'){
  shift=t-c.start;c.audio=audioSlice(c,shift,c.length-shift);c.fx=motionSlice(c,shift,c.length-shift);c.in+=shift;c.length-=shift;doc.time=c.start
 }else if(action==='right'){
  shift=old-t;c.audio=audioSlice(c,0,t-c.start);c.length=t-c.start;doc.time=c.start
 }else{
  linked.clear();shift=c.length;doc.clips=doc.clips.filter(o=>o!==c);doc.selected=null;doc.time=c.start
 }
 if(shift&&(action==='ripple'||(['left','right'].includes(action)&&c.kind==='v'&&c.track===1)))for(let o of row(c.kind,c.track))if(o.start>=old-.00001)o.start=Math.max(0,o.start-shift)
 commit()
}
for(let id of ['left','right','split','del'])$(id).onclick=()=>edit(id)
$('undo').onclick=()=>{
 redoStack.push(clone(doc));panelId=undefined;linked.clear();let prev=historyList.pop();doc={...prev,name:doc.name,saveId:doc.saveId,library:doc.library};clearPlayers();commit()
}
function adjust(id){
 let c=selected()
 if(!c||!assets.get(c.key)?.ok)return
 let t=id==='align'?doc.time:id==='offset'?Number($('offset').value):c.start
 let skip=id==='skip'?limit(Number($('skip').value),0,assets.get(c.key).duration-.02):c.in
 let len=c.length+c.in-skip
 if(!Number.isFinite(len)||len<tickMin()||!valid(c,c.track,t,len)){
  controls();msg('Choose a free time on this track and keep some media after the cut.');return
 }
 remember();c.audio=audioSlice(c,skip-c.in,len);c.fx=motionSlice(c,skip-c.in,len);c.start=t;c.in=skip;c.length=len;c.layout=$('layout').value
 if(id==='align'||id==='offset')doc.time=t
 commit()
}
for(let id of ['skip','offset','layout'])$(id).onchange=()=>adjust(id)
$('align').onclick=()=>adjust('align')
$('gain').oninput=()=>{
 let c=selected();if(!c)return
 if(!$('gain').dataset.edit){remember();$('gain').dataset.edit='1'}
 c.gain=Number($('gain').value)/100;$('pct').textContent=$('gain').value+'%';sync();persist();$('undo').disabled=false
}
$('gain').onchange=()=>{delete $('gain').dataset.edit}
for(let kind of ['v','a'])$('add'+kind.toUpperCase()).onclick=()=>{
 remember();doc.lanes[kind]=++doc[kind];commit()
 $('scroll').scrollTop=kind==='a'?$('scroll').scrollHeight:0
 msg('Track '+kind.toUpperCase()+doc[kind]+' selected. Import, click media or drag a clip here.')
}
$('fps').onchange=()=>{doc.fps=$('fps').value;draw();persist()}
$('snap').onclick=()=>{doc.snap=!doc.snap;controls();persist()}

window.onkeydown=e=>{
 if(document.body.classList.contains('atHome')&&!document.querySelector('dialog[open]'))return homeKeys(e)
 if(e.target.matches('textarea,[contenteditable],input:not([type=range])'))return
 if(!menu.hidden){
  if(e.key==='Escape'){e.preventDefault();closeMenu();return}
  if(e.key==='ArrowDown'||e.key==='ArrowUp'){
   e.preventDefault();let opts=[...menu.querySelectorAll('button:enabled')]
   opts[(opts.indexOf(document.activeElement)+(e.key==='ArrowDown'?1:-1)+opts.length)%opts.length].focus()
   return
  }
  if(e.key==='Enter'||e.key===' ')return
  closeMenu()
 }
 if(!loading&&!document.querySelector('dialog[open]')&&e.key==='Delete'&&e.target.type!=='number'&&selected()){
  e.preventDefault();if(!e.repeat)edit(e.shiftKey?'ripple':'del');return
 }
 if(e.key==='F4'&&e.altKey&&bridge){e.preventDefault();closeStudio();return}
 if(e.ctrlKey&&e.key==='s'){e.preventDefault();if(!document.querySelector('dialog[open]'))$('nameSave').click();return}
 if(e.code==='Space'&&e.target.type==='range'){e.preventDefault();if(!e.repeat)$('play').click();return}
 if(loading||e.altKey||document.querySelector('dialog[open]')||['INPUT','SELECT'].includes(e.target.tagName))return
 if(!e.ctrlKey&&e.key.toLowerCase()==='b'){e.preventDefault();if(!e.repeat)tapBeat();return}
 if(!e.ctrlKey&&['[',']'].includes(e.key)){e.preventDefault();stepTo(beatTimes().map(m=>m.time),e.key==='['?-1:1);return}
 if(e.ctrlKey&&['i','o'].includes(e.key.toLowerCase())){e.preventDefault();if(!e.repeat)setArea(e.key.toLowerCase()==='i'?'start':'end');return}
 if(!e.ctrlKey&&e.key.toLowerCase()==='l'){e.preventDefault();if(!e.repeat)toggleReplay();return}
 if(editKeys(e))return
 if(e.ctrlKey&&e.key==='d'){e.preventDefault();duplicate();return}
 let id=e.ctrlKey?(e.key==='z'&&!e.shiftKey?'undo':['z','Z','y'].includes(e.key)?'redo':null):({' ':'play',s:'split',m:'markTime',i:'left',o:'right',delete:'del'})[e.key.toLowerCase()]
 if(id){e.preventDefault();if(!e.repeat)$(id).click()}
}
const isMuted=(kind,n)=>!!doc.mutedTracks?.[kind+n]
const silent=c=>!!c.muted||isMuted(c.kind,c.track)||!!doc.solo&&doc.solo!==c.kind+c.track
function speaker(off){
 return '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true"><path d="M3 9h4l5-4v14l-5-4H3z"/>'+(off?'<path d="m16 9 6 6m0-6-6 6"/>':'<path d="M16 8q4 4 0 8m3-11q7 7 0 14"/>')+'</svg>'
}
function audioChanged(){
 for(let c of doc.clips){
  let el=players.get(c.id)
  if(el)el.muted=muted||silent(c)
 }
 timeline();controls();persist()
}
function muteClip(){
 let c=selected();if(!c)return
 remember();c.muted=!c.muted
 audioChanged()
 msg(c.muted?'Clip audio muted.':isMuted(c.kind,c.track)?'Clip unmuted. The track is still muted.':'Clip audio restored.')
}
function muteTrack(k,n){
 remember();doc.mutedTracks??={}
 doc.mutedTracks[k+n]=!isMuted(k,n)
 audioChanged()
 msg(k.toUpperCase()+n+(isMuted(k,n)?' audio muted.':' audio restored. Individually muted clips remain silent.'))
}
function removeTrack(k,n){
 let count=row(k,n).length,tag=k.toUpperCase()+n
 function remove(){
  stop();remember()
  doc.clips=doc.clips.filter(c=>c.kind!==k||c.track!==n)
  for(let c of doc.clips)if(c.kind===k&&c.track>n)c.track--
  linked.clear();if(!selected())doc.selected=null
  doc.mutedTracks??={}
  for(let i=n;i<doc[k];i++)doc.mutedTracks[k+i]=isMuted(k,i+1)
  delete doc.mutedTracks[k+doc[k]]
  if(k==='v'&&doc.hiddenVideo){for(let i=n;i<doc.v;i++)doc.hiddenVideo[i]=!!doc.hiddenVideo[i+1];delete doc.hiddenVideo[doc.v]}
  if(doc.solo?.[0]===k){let i=Number(doc.solo.slice(1));if(i===n)doc.solo=null;else if(i>n)doc.solo=k+(i-1)}
  doc[k]--
  let was=doc.lanes[k]
  doc.lanes[k]=Math.max(1,Math.min(doc[k],was>n?was-1:was))
  commit();msg(tag+' removed. Undo restores the track and its clips.')
 }
 if(!count)return remove()
 $('removeTitle').textContent='Remove track '+tag+'?'
 $('removeText').textContent='This removes '+count+' clip'+(count===1?'':'s')+' from the timeline. Media files stay in the library.'
 $('removeYes').onclick=()=>{$('removal').close();remove()}
 $('removal').showModal();$('removeNo').focus()
}
$('removeNo').onclick=()=>$('removal').close()
$('clipMute').onclick=muteClip
const menu=$('context')
function closeMenu(){menu.hidden=true;menu.replaceChildren()}
function option(id,text,action,disabled=false){
 let b=document.createElement('button')
 b.dataset.action=id;b.textContent=text;b.disabled=disabled;b.setAttribute('role','menuitem')
 b.onclick=()=>{closeMenu();action()}
 menu.append(b)
}
$('lanes').oncontextmenu=e=>{
 let lane=e.target.closest('.row')
 if(!lane||loading)return
 e.preventDefault();drag=null;closeMenu()
 let k=lane.dataset.kind,n=Number(lane.dataset.track),tag=k.toUpperCase()+n
 let b=e.target.closest('.clip'),c=doc.clips.find(c=>c.id===b?.dataset.id)
 let caption=document.createElement('div');menu.append(caption)
 if(c){
  stop();if(!batchClips().includes(c))linked.clear();doc.selected=c.id;doc.lanes[k]=n;targets()
  let t=e.button===2?at(e):doc.time
  document.querySelectorAll('.clip').forEach(el=>el.classList.toggle('selected',el===b))
  controls();seek(t)
  caption.textContent=tag+'  ·  '+assets.get(c.key).name
  if(!c.title&&!assets.get(c.key)?.still)option('muteClip',c.muted?'Unmute clip audio':'Mute clip audio',muteClip)
  if(c.kind==='v'&&!c.title)option('join','Transition at cut…',()=>refreshPanel('Effects'))
  option('duplicate','Duplicate  ·  Ctrl D',duplicate)
  option('split','Split here  ·  '+clock(t),()=>edit('split'),$('split').disabled)
  option('delete','Delete clip  ·  Leave gap',()=>edit('del'))
  option('ripple','Ripple delete  ·  '+tag+' only',()=>edit('ripple'))
 }else{
  caption.textContent=tag+'  ·  '+(k==='a'?'Audio':'Video')+' track'
  option('muteTrack',isMuted(k,n)?'Unmute track audio':'Mute track audio',()=>muteTrack(k,n))
  option('solo',doc.solo===k+n?'Disable solo':'Solo track audio',()=>mixToggle(k,n,false))
  option('remove','Remove track'+(row(k,n).length?'…':''),()=>{stop();removeTrack(k,n)})
 }
 menu.hidden=false
 menu.style.left=limit(e.clientX,6,innerWidth-menu.offsetWidth-6)+'px'
 menu.style.top=limit(e.clientY,6,innerHeight-menu.offsetHeight-6)+'px'
 menu.querySelector('button:enabled')?.focus({preventScroll:true})
}
window.addEventListener('pointerdown',e=>{if(!menu.contains(e.target))closeMenu()},true)
window.addEventListener('blur',closeMenu)
$('scroll').addEventListener('scroll',closeMenu)
window.addEventListener('resize',closeMenu)
menu.oncontextmenu=e=>e.preventDefault()
function upload(file,num,count){
 return new Promise((resolve,reject)=>{
  let xhr=new XMLHttpRequest()
  let label=num+' / '+count+' · '+file.name
  $('transfer').hidden=false;$('meter').value=0;$('transferName').textContent=label
  function progress(e){
   let pct=Math.min(100,Math.round(100*e.loaded/file.size))
   $('meter').value=pct;$('transferPct').textContent=pct+'%'
  }
  progress({loaded:0});xhr.open('POST',base+'/import');xhr.setRequestHeader('X-Edition','1')
  xhr.upload.onprogress=progress
  xhr.upload.onload=()=>{$('meter').removeAttribute('value');$('transferPct').textContent='Storing…'}
  xhr.onerror=xhr.onabort=()=>reject(Error('Import interrupted. Please try again.'))
  xhr.onload=()=>{
   try{
    let result=JSON.parse(xhr.responseText)
    if(xhr.status!==200)throw Error(result)
    $('transferPct').textContent='Preparing…';resolve(result)
   }catch(e){reject(e)}
  }
  xhr.send(file)
 })
}

$('mute').title='Preview only. Use clip or track mute to affect export.'
$('del').title='Delete selected clip and leave a gap. Shift+Delete shifts later clips on this track.'
function targets(){
 for(let kind of ['v','a']){
  for(let el of document.querySelectorAll('.row.'+kind+' .strip button:first-child'))el.classList.toggle('target',Number(el.closest('.row').dataset.track)===doc.lanes[kind])
  let box=$(kind==='v'?'targetV':'targetA'),label=kind==='v'?'Video':'Audio'
  box.replaceChildren()
  for(let i=1;i<=doc[kind];i++)box.add(new Option(label+' '+i,i))
  box.add(new Option('+ New '+label.toLowerCase(),'new'))
  box.value=doc[kind]?String(doc.lanes[kind]):'new'
  box.onchange=()=>{
   if(box.value==='new')return $(kind==='v'?'addV':'addA').click()
   doc.lanes[kind]=+box.value;timeline();persist();msg(label+' '+doc.lanes[kind]+' selected for new clips.')
  }
 }
}
const bridge=window.chrome?.webview
function closeStudio(){
 if(speechTask){refreshPanel('Sync');msg('Cancel the active transcription or wait before closing.');return}
 if(document.querySelector("dialog[data-capture]"))return
 if(loading||busy){msg('Finish the import or export before closing.');return}
 if(dirty&&!persist()){alert('Draft could not be saved. Check drive space before closing.');return}
 if(!initializing&&!persist())return
 bridge.postMessage('close')
}
if(bridge){
 $('windows').hidden=false
 $('minWin').onclick=()=>bridge.postMessage('min')
 $('maxWin').onclick=()=>bridge.postMessage('max')
 $('exitWin').onclick=closeStudio
 document.querySelector('header').onmousedown=e=>{
  if(e.button===0&&!e.target.closest('button,select,input')){e.preventDefault();bridge.postMessage('drag')}
 }
 bridge.addEventListener('message',e=>{
  if(e.data==='checkClose')return closeStudio()
  let max=e.data==='maximized'
  $('maxWin').title=max?'Restore':'Maximize';$('maxWin').setAttribute('aria-label',$('maxWin').title)
  $('maxWin').querySelector('path').setAttribute('d',max?'M2 5h9v9H2z M5 5V2h9v9h-3':'M2.5 2.5h11v11h-11z')
 })
 bridge.postMessage('ready')
}
let initializing=true,creating=true
const projectRatio=()=>doc.size?doc.size[0]/doc.size[1]:assets.get(baseClip()?.key)?.ratio||16/9
const outputEnd=()=>Math.max(0,...videoClips().map(end))
const fixedEnd=()=>doc.fixed?Math.max(1,Math.round(doc.fixed*rate()))/rate():0
const viewSeconds=()=>duration()?Math.max(1,duration()*1.12):30
let runway=0,stepTimer
const span=()=>Math.max(viewSeconds()*2,viewSeconds()+60,runway,...doc.clips.map(end))
function expandTo(t){
 if(t+viewSeconds()/doc.zoom*.2>=span()){
  runway=t+Math.max(30,viewSeconds());layoutClips()
 }
}
function revealHead(){
 let x=doc.time*pps()-scrollBox.scrollLeft
 if(x<0||x>viewWidth())scrollBox.scrollLeft=Math.max(0,doc.time*pps()-viewWidth()*.45)
}
function readable(t){
 let ms=Math.round(t*1000)
 return [Math.floor(ms/3600000),Math.floor(ms/60000)%60,Math.floor(ms/1000)%60].map(n=>String(n).padStart(2,'0')).join(':')+'.'+String(ms%1000).padStart(3,'0')
}
function seconds(value){
 let parts=value.trim().split(':')
 if(parts.length>3||!parts.every((p,i)=>i===parts.length-1?/^\d+(\.\d{1,3})?$/.test(p):/^\d+$/.test(p))||parts.slice(1).some(n=>+n>=60))return NaN
 return parts.reduce((t,n)=>t*60+Number(n),0)
}
function settingsValues(){
 let fixed=$('durationMode').value==='fixed'?seconds($('fixedTime').value):0
 let size=$('resolution').value==='source'?null:[+$('projectW').value,+$('projectH').value]
 return {name:$('projectName').value.trim()||'Untitled',size,fixed,fps:$('projectRate').value,quality:$('quality').value,configured:true}
}
function updateSetup(){
 let custom=$('resolution').value==='custom',auto=$('durationMode').value==='auto'
 $('fixedTime').disabled=auto
 $('projectW').disabled=$('projectH').disabled=!custom
 let opts=settingsValues()
 let error=''
 if(!auto&&!(opts.fixed>0&&opts.fixed<=86400))error='Enter a duration up to 24 hours, such as 00:01:30.000.'
 if(opts.size?.some(n=>n<16||n>8192||n%2!==0))error='Both dimensions must be even numbers between 16 and 8192.'
 let ratio=opts.size?opts.size[0]/opts.size[1]:creating?16/9:assets.get(baseClip()?.key)?.ratio||16/9
 let icon=$('aspect').firstElementChild
 icon.style.width=Math.min(60,42*ratio)+'px';icon.style.height=Math.min(42,60/ratio)+'px'
 $('outputInfo').textContent=[opts.size?opts.size.join(' × '):'Source size',opts.fps==='source'?'Source fps':opts.fps+' fps',auto?'Auto':error?'Fixed':readable(opts.fixed)].join('  ·  ')
 $('outputHelp').textContent=(auto?'Ends at the last video clip. ':'Rounds to a whole frame. Gaps render black. Later clips stay editable. ')+(opts.quality==='source'?'Copies compatible streams when possible.':'Uses H.264 encoding.')
 $('settingsError').textContent=error;$('applySettings').disabled=!!error
}
function resolutionChanged(){
 let mode=$('resolution').value
 if(mode!=='custom'){
  let [w,h]=mode==='source'?['','']:mode.split('x')
  $('projectW').value=w;$('projectH').value=h
 }else if(!$('projectW').value){$('projectW').value=1920;$('projectH').value=1080}
 updateSetup()
}
function setup(isNew){
 stop();creating=isNew
 let values=isNew?fresh():doc
 $('chooser').close()
 $('setupTitle').textContent=isNew?'New project':'Project settings'
 $('applySettings').textContent=isNew?'Create project':'Apply settings'
 $('browseSaved').hidden=!isNew
 $('setupCancel').hidden=false
 $('projectName').value=values.name==='Untitled'?'':values.name
 $('durationMode').value=values.fixed?'fixed':'auto'
 $('fixedTime').value=readable(values.fixed||30)
 $('projectRate').innerHTML=$('fps').innerHTML;$('projectRate').value=values.fps
 $('quality').value=values.quality||'source'
 $('resolution').value=values.size?values.size.join('x'):'source'
 if(!$('resolution').value)$('resolution').value='custom'
 $('projectW').value=values.size?.[0]||'';$('projectH').value=values.size?.[1]||''
 resolutionChanged();$('setup').showModal()
}
$('setupForm').oninput=updateSetup
$('resolution').onchange=resolutionChanged
$('durationMode').onchange=updateSetup
$('setup').oncancel=()=>{}
$('chooser').oncancel=e=>{if(initializing){e.preventDefault();setup(true)}}
$('browseSaved').onclick=()=>{$('setup').close();openHome()}
$('setupCancel').onclick=()=>$('setup').close()
$('projectSettings').onclick=()=>setup(false)
$('setupForm').onsubmit=async e=>{
 e.preventDefault();updateSetup();if($('applySettings').disabled)return
 let opts=settingsValues()
 $('setup').close()
 if(creating){
  if(speechTask){msg("Wait for the local draft or cancel it on Sync.");return}
  if((dirty||saveZoom)&&!persist())return
  clearTimeout(saveZoom);clearTimeout(stepTimer);saveZoom=0
  await load({...fresh(),...opts});persist()
 }else{
  remember()
  if(opts.name!==doc.name)delete doc.saveId
  Object.assign(doc,opts)
  commit();revealHead()
 }
 msg('Position the playhead, then import or click media to place it on the selected track.')
}

/*TOOLS*/
sizePanel();draw();requestAnimationFrame(frame)
msg('Ctrl + wheel to zoom · Shift + wheel to pan · ← / → to step one frame')
openHome()
