let panelShape='',panelProject=null,redoStack=[],panelId=undefined,tabName='Edit',linked=new Set()
const baseClip=()=>videoClips().find(c=>!c.title&&!assets.get(c.key)?.still)||videoClips().find(c=>!c.title)
const complex=()=>hasCanvasFX()||videoClips().some(c=>!visibleClip(c)||c.title||joined(c)||assets.get(c.key)?.still||hasVisualFX(c))
function newCanvas(w,h){let cv=document.createElement('canvas');cv.width=w;cv.height=h;return cv}
const monitorCanvas=newCanvas(1,1),monitorCtx=monitorCanvas.getContext('2d',{alpha:false})
monitorCanvas.id='compCanvas';monitorCanvas.hidden=true;$('screen').append(monitorCanvas)
function prepareMonitor(w,h){
 if(monitorCanvas.width!==w||monitorCanvas.height!==h){monitorCanvas.width=w;monitorCanvas.height=h}
 monitorCanvas.hidden=false
}
function presentSample(t){
 prepareMonitor(skimCanvas.width,skimCanvas.height)
 monitorCtx.drawImage(skimCanvas,0,0)
 monitorCanvas.dataset.mode='sample'
 monitorCanvas.dataset.time=t
}
function compose(ctx,w,h,t,sources){
 let layers=[],tails=cutTails()
 for(let c of videoClips()){
  if(!visibleClip(c)||!pictureOn(c,t,tails))continue
  let a=assets.get(c.key),image=animateSticker(a,c.in+t-c.start)||sources?.get(c.id)
  if(c.title){image=newCanvas(w,h);drawTitle(image.getContext('2d'),c,w,h,t)}
  else if(!sources&&!image){
   let v=players.get(c.id)
   if(v?.readyState>=2&&!v.seeking)image=v
   else if(a?.film){
    let i=limit(Math.floor((c.in+pictureTime(c,t,tails)-c.start)/a.step),0,a.count-1)
    if(a.previewIndex!==i){
     a.previewIndex=i;a.waitFrame??=newCanvas(144,82)
     a.waitFrame.getContext('2d').drawImage(a.film,(i%8)*144,Math.floor(i/8)*82,144,82,0,0,144,82)
    }
    image=a.waitFrame
   }else if(a?.poster?.naturalWidth)image=a.poster
  }
  if(image)layers.push({c:pictureStyle(c,t,tails),image})
 }
 drawComposition(ctx,w,h,t,layers)
}
function paintLive(){
 if(!skimCanvas.hidden||busy)return
 let cv=monitorCanvas
 if(!complex()&&!(doc.monitor>1)){cv.hidden=true;cv.dataset.mode='native';return}
 let w=Math.max(2,Math.round($('screen').clientWidth/(doc.monitor||1))),h=Math.max(2,Math.round(w/projectRatio()))
 prepareMonitor(w,h)
 compose(monitorCtx,w,h,doc.time===duration()?doc.time-.000001:doc.time)
 cv.dataset.mode=waitingForVideo()?'seeking':'live'
 cv.dataset.time=doc.time
}
new ResizeObserver(paintLive).observe($('screen'))
function refreshPreview(){dismissSamples();sync();if(!playing&&waitingForVideo())handoff();tick()}
$('monitor').onchange=()=>{doc.monitor=+$('monitor').value;paintLive();persist()}
$('wide').onclick=()=>document.fullscreenElement?document.exitFullscreen():$('viewer').requestFullscreen().catch(e=>msg(e.message))
function virtual(c){assets.set(c.key,{name:c.title.text||c.title.shape||'Graphic',ok:true,duration:86400,ratio:projectRatio()})}
function placeFree(c,n){
 while(!valid(c,n,c.start))n++
 c.track=n;doc[c.kind]=Math.max(doc[c.kind],n)
}
function addGraphic(title,length,start=doc.time,kind='title',batch=false){
 if(!batch){stop();remember()}
 let c={key:'title-'+uid(),id:uid(),kind:'v',in:0,length,start,title:clone(title),gain:0,layout:'full'}
 placeFree(c,1+Math.max(0,...videoClips().filter(x=>!x.title).map(x=>x.track)))
 linked.clear();virtual(c);doc.clips.push(c);doc.selected=c.id
 if(!batch){commit();revealHead()}
 return c
}
async function acceptMedia(m,mode,c){
 let old=doc.library.find(x=>x.key===m.key)
 if(old)m=old
 if(!assets.get(m.key)?.ok&&!await prepare(m))throw Error('Cannot open '+m.name)
 if(!old)doc.library.push(m)
 if(mode==='replace'&&c&&doc.clips.includes(c)&&m.kind===c.kind){
  stop();remember();clearPlayers();Object.assign(c,{key:m.key,in:0,length:m.duration});delete c.title;placeFree(c,c.track);panelId=undefined;commit()
 }else if(mode==='add')append(m)
 library();persist()
 return m
}
function batchClips(c=selected()){
 if(!c)return []
 let list=doc.clips.filter(o=>o===c||linked.has(o.id)),groups=new Set(list.map(o=>o.group).filter(Boolean))
 return doc.clips.filter(o=>list.includes(o)||groups.has(o.group))
}
function highlight(){
 let items=batchClips()
 for(let b of document.querySelectorAll('.clip'))b.classList.toggle('linked',items.includes(b.clipData)&&b.clipData!==selected())
}
function moveBatch(c,to){
 let clips=batchClips(c),d=to-c.start
 if(clips.some(x=>x.start+d<0||row(x.kind,x.track).some(o=>!clips.includes(o)&&end(x)+d>o.start+.00001&&x.start+d<end(o)-.00001))){timeline();highlight();msg('Linked clips need free space on every lane.');return}
 remember();for(let x of clips)x.start+=d
 doc.time=to;commit()
}
function duplicate(){
 let items=batchClips();if(items.length)placeCopies(items,Math.max(...items.map(end)),'same')
}
$('redo').onclick=()=>{if(!redoStack.length)return;historyList.push(clone(doc));linked.clear();panelId=undefined;doc={...redoStack.pop(),library:doc.library,name:doc.name,saveId:doc.saveId};clearPlayers();commit()}
$('markTime').onclick=()=>{remember();doc.markers??=[];doc.markers.push({id:uid(),time:doc.time,label:'Marker '+(doc.markers.length+1)});commit();refreshPanel('Edit')}
function drawMarks(p,left,width){
 let pin=$('pin');paintRange(pin,p,left,width);pin.querySelectorAll('.markerDot').forEach(x=>x.remove())
 for(let m of doc.markers||[]){
  let x=m.time*p-left;if(x<0||x>width)continue
  let dot=document.createElement('i');dot.className='markerDot'+(m.label==='Beat'||m.beat?' beatDot':'');dot.style.left=gutter+x-4+'px';dot.title=m.label+' · '+tc(m.time)+' · Drag to retime'
  dot.onpointerdown=e=>{
   if(e.button)return
   e.stopPropagation();e.preventDefault();stop()
   let to=m.time,moved=false
   function move(f){
    if(Math.abs(f.clientX-e.clientX)<3&&!moved)return
    f.stopPropagation();moved=true;to=at(f);guide(to,'Marker');skim(to,true)
   }
   function clean(){window.removeEventListener('pointermove',move,true);window.removeEventListener('pointerup',done,true);window.removeEventListener('pointercancel',clean,true);guide(null);dismissSamples()}
   function done(){
    clean()
    if(moved){remember();m.time=to}
    seek(m.time);persist();schedulePaint()
    if(tabName==='Edit')refreshPanel()
   }
   window.addEventListener('pointermove',move,true);window.addEventListener('pointerup',done,true);window.addEventListener('pointercancel',clean,true)
  }
  pin.append(dot)
 }
}
function applyWorkspace(){
 document.body.classList.toggle('focus',!!doc.focus)
 document.body.classList.toggle('clean',doc.focus==='clean')
}
const toolIcons={
 Edit:'M4 5h16M4 12h16M4 19h16M9 3v4M15 10v4M8 17v4',
 Library:'M3 6h7l2 3h9v11H3zM6 3h6l2 2h6',
 Record:'M15 9l6-3v12l-6-3M3 6h12v12H3z',
 Motion:'M12 2v20M2 12h20M9 5l3-3 3 3M9 19l3 3 3-3M5 9l-3 3 3 3M19 9l3 3-3 3',
 Layers:'M2 7l10-5 10 5-10 5zM2 12l10 5 10-5M2 17l10 5 10-5',
 Effects:'M10 3l2 7 7 2-7 2-2 7-2-7-6-2 6-2zM19 2v6M16 5h6',
 Color:'M12 2a10 10 0 1 0 0 20 10 10 0 1 0 0-20M12 2v20M12 12l8-5M12 12l8 5',
 Text:'M4 7V4h16v3M12 4v16M8 20h8',
 Sync:'M2 12h4l3-8 5 16 3-8h5',
 Captions:'M3 5h18v14H3zM6 11h6M15 11h3M6 15h3M12 15h6',
 Audio:'M3 10v4M7 6v12M12 2v20M17 6v12M21 10v4',
 Speed:'M3 18a10 10 0 1 1 18 0M12 14l5-6M10 16h4'}
for(let [name,d] of Object.entries(toolIcons)){
 let b=document.createElement('button');b.innerHTML='<svg viewBox="0 0 24 24"><path d="'+d+'"/></svg>'+name
 b.title=name;b.setAttribute('aria-label',name);b.onclick=()=>{if(doc.focus==='clean'){doc.focus='wide';applyWorkspace()}refreshPanel(name)}
 $('rail').append(b)
}
function refreshPanel(tab){
 if(tabName==='Sync')cleanSync()
 if(typeof tab==='string'&&toolIcons[tab]){tabName=tab;$('inspector').scrollTop=0}
 panelProject=doc;panelId=doc.selected;panelShape=editShape()
 let panel=$('tool');panel.replaceChildren();$('toolName').textContent=tabName
 for(let b of $('rail').children)b.classList.toggle('current',b.textContent===tabName)
 if(['Motion','Layers','Effects','Color'].includes(tabName)){motionPanel(panel,tabName);if(tabName==='Effects')transitionPanel(panel,selected());return}
 if(['Text','Captions'].includes(tabName))return titlePanel(panel,tabName)
 if(['Audio','Speed'].includes(tabName))return soundPanel(panel,tabName)
 if(tabName==='Sync')return rhythmPanel(panel)
 if(tabName==='Record')return capturePanel(panel)
 if(tabName==='Library')return binPanel(panel)
 panel.innerHTML='<h3>Selection</h3><div class="kit"><button id="dup">Duplicate</button><button id="nest">Compound</button><button id="linkClips">Link clips</button><button id="unlink">Unlink</button></div><p>Ctrl + click clips to select together. Drag linked clips to move them in sync.</p><h3>Workspace</h3><div class="kit"><button id="workspace">Cycle layout</button><button id="proxyToggle"></button></div><p id="freeSpace"></p><h3>Shortcuts</h3><p>Space · Play &nbsp; S · Split &nbsp; I / O · Trim<br>Ctrl D · Duplicate &nbsp; Ctrl Z / Y · Undo / redo<br>Ctrl + wheel · Zoom &nbsp; M · Marker</p><h3>Markers</h3>'
 if(selected()?.sequence){
  let row=document.createElement('div');row.className='kit';panel.querySelector('.kit').after(row)
  let open=document.createElement('button'),replace=document.createElement('button');open.textContent='Edit sequence';replace.textContent='Update render';row.append(open,replace)
  open.onclick=async()=>{stop();if(!persist())return;try{let next=await api('open',{key:'save-'+selected().sequence});next.id=uid();await load(next);msg('Save sequence edits under the same name. Reopen the parent draft and choose Update render.')}catch(e){msg(e.message)}}
  replace.onclick=()=>updateSequence(selected())
 }
 clipTools(panel);areaPanel(panel)
 $('dup').onclick=duplicate;$('nest').onclick=nestSelection
 $('workspace').onclick=()=>{doc.focus=doc.focus==='wide'?'clean':doc.focus?'':'wide';applyWorkspace();persist()}
 $('proxyToggle').textContent=doc.useProxies?'Proxies on':'Proxies off'
 $('proxyToggle').onclick=()=>{doc.useProxies=!doc.useProxies;clearPlayers();commit();refreshPanel()}
 api('storage').then(s=>{if($('freeSpace'))$('freeSpace').textContent=s.folder+' · '+(s.free/1073741824).toFixed(1)+' GB free'})
 for(let id of ['linkClips','unlink'])$(id).onclick=()=>{
  let items=batchClips();if(items.length<2)return msg('Ctrl + click at least two clips.')
  remember();let group=id==='unlink'?null:uid();for(let c of items)c.group=group
  linked.clear();commit();msg(group?'Linked '+items.length+' clips':'Clips unlinked')
 }
 for(let m of [...doc.markers||[]].sort((a,b)=>a.time-b.time)){
  let row=document.createElement('div');row.className='markRow';panel.append(row)
  let jump=document.createElement('button'),input=document.createElement('input'),del=document.createElement('button')
  jump.textContent=tc(m.time);input.value=m.label;del.textContent='×';row.append(jump,input,del)
  jump.onclick=()=>{stop();seek(m.time);revealHead()}
  input.onchange=()=>{remember();m.label=input.value;commit()}
  del.onclick=()=>{remember();doc.markers=doc.markers.filter(x=>x!==m);commit();refreshPanel()}
 }
}

function indexMedia(a){
 if(!a?.ok)return 'offline'
 if(a.index)return a.index
 let words=[a.kind==='a'?'audio':a.still?'image':'video',a.still?'':a.duration<15?'short':'long']
 if(a.width){
  words.push(a.ratio>1?'landscape horizontal':a.ratio<1?'portrait vertical':'square',a.width+'x'+a.height,a.height+'p',a.fps?Math.round(a.fps)+'fps':'')
  let src=a.film||a.poster||a.img
  if(src?.width){
   let ctx=newCanvas(32,18).getContext('2d')
   ctx.drawImage(src,0,0,32,18)
   let data=ctx.getImageData(0,0,32,18).data,lum=0,colors={}
   for(let i=0;i<data.length;i+=4){
    let [r,g,b]=[data[i],data[i+1],data[i+2]],max=Math.max(r,g,b),min=Math.min(r,g,b),d=max-min
    lum+=.2126*r+.7152*g+.0722*b
    if(d<32||max<52)continue
    let h=max===r?(g-b)/d:max===g?2+(b-r)/d:4+(r-g)/d
    let name=['red','orange','yellow','lime','green','teal','cyan','azure','blue','purple','magenta','pink'][(Math.round(h*2)+12)%12]
    colors[name]=(colors[name]||0)+1
   }
   words.push(lum/576<80?'dark':lum/576>175?'bright':'midtone')
   words.push(...Object.keys(colors).filter(k=>colors[k]>32).sort((a,b)=>colors[b]-colors[a]).slice(0,3))
  }
 }
 if(a.peaks)words.push('sound');if(a.film||a.still)a.index=words.join(' ')
 return words.join(' ')
}
async function decodeSticker(a,m){
 if(!/\.(gif|webp|avif)$/i.test(m.name)||!window.ImageDecoder)return
 let ext=m.name.split('.').pop().toLowerCase()
 let decoder
 try{
  decoder=new ImageDecoder({data:await (await fetch(a.url)).arrayBuffer(),type:'image/'+ext,preferAnimation:true})
  await decoder.tracks.ready
  let count=decoder.tracks.selectedTrack.frameCount
  if(count<=1)return
  if(count>1200||count*a.width*a.height>36000000)throw Error('Use a shorter animation under 36 megapixels total.')
  let frames=[],total=0
  for(let i=0;i<count;i++){
   let {image}=await decoder.decode({frameIndex:i})
   total+=Math.max(.01,(image.duration||100000)/1000000)
   let bitmap=await createImageBitmap(image);image.close();frames.push({bitmap,end:total})
  }
  a.anim=frames;a.period=total;m.duration=total
 }finally{decoder?.close()}
}
function animateSticker(a,t){
 if(!a?.anim)return a?.img
 let pos=Math.max(0,t)%a.period
 return (a.anim.find(o=>o.end>pos)||a.anim[0]).bitmap
}
let cancelRender=false
$('outFPS').innerHTML+=$('fps').innerHTML
$('outQuality').innerHTML+=$('quality').innerHTML
for(let id of ['outFPS','outQuality','outSize','bitrate'])$(id).onchange=optionsChanged
function withOptions(){
 let preset=$('preset').selectedIndex,format=$('format').value,codec=$('encoder').value
 let project={...doc,exporter:{format,codec,kbps:$('bitrate').disabled?0:limit(+$('bitrate').value,0,500000),discord:preset===1}}
 if(preset===1)Object.assign(project,{size:projectRatio()<1?[720,1280]:[1280,720],fps:'30'})
 if(preset===2)project.size=[1920,1080]
 if(preset===3)Object.assign(project,{size:[1080,1920],fps:'30'})
 if(preset===4)Object.assign(project,{size:[640,Math.max(16,Math.round(320/projectRatio())*2)],fps:'15'})
 if(!preset){
  let size=$('outSize').value
  if(size)project.size=size==='source'?null:size.split('×').map(Number)
  if($('outFPS').value)project.fps=$('outFPS').value
  if($('outQuality').value)project.quality=$('outQuality').value
 }
 let a=assets.get(baseClip()?.key)
 if(a?.width)project.baseSize=[Math.ceil(a.width/2)*2,Math.ceil(a.height/2)*2]
 if($('renderArea').checked&&workArea())project.exporter.range=workArea()
 return project
}
function optionsChanged(){
 let format=$('format').value,v=$('encoder').value
 let choices=({mp4:['auto','h264','hevc'],mov:['h264','hevc','prores'],mkv:['h264','hevc'],webm:['vp9'],gif:['gif'],mp3:['mp3'],aac:['aac'],flac:['flac'],wav:['pcm']})[format]
 $('encoder').replaceChildren(...choices.map(x=>new Option(({auto:'Match / H.264',h264:'H.264',hevc:'HEVC',prores:'ProRes HQ',pcm:'24-bit PCM'})[x]||x.toUpperCase(),x)))
 if(choices.includes(v))$('encoder').value=v
 $('bitrate').disabled=$('preset').selectedIndex===1||!['auto','h264','hevc','vp9'].includes($('encoder').value)
 let p=withOptions(),audio=['wav','aac','mp3','flac'].includes(format)
 for(let id of ['outFPS','outQuality','outSize'])$(id).parentElement.hidden=audio||!!$('preset').selectedIndex
 $('outQuality').disabled=!!p.exporter.kbps||['prores','gif'].includes(v)
 let nativeRate=assets.get(baseClip()?.key)?.fps||30
 let area=p.exporter.range
 $('outSummary').textContent=clock(area?area.b-area.a:duration())+' · '+(audio?'48 kHz stereo':(p.size||p.baseSize||[1920,1080]).join(' × ')+' · '+(p.fps==='source'?+nativeRate.toFixed(3):p.fps)+' fps · '+(p.exporter.kbps?p.exporter.kbps+' kb/s':p.exporter.discord?'under 20 MB':format==='gif'?'silent':p.exporter.codec==='prores'?'ProRes HQ':(p.quality||'source')+' quality'))+' · Local files only'
 $('renderNow').disabled=!audio&&!videoClips().length
}
$('preset').onchange=()=>{$('format').value=$('preset').selectedIndex===4?'gif':'mp4';$('encoder').value='auto';$('bitrate').value=0;optionsChanged()}
$('format').onchange=()=>{$('preset').selectedIndex=0;optionsChanged()}
$('encoder').onchange=optionsChanged
$('save').onclick=()=>{
 stop();persist()
 $('renderArea').checked=false;$('renderArea').parentElement.hidden=!workArea()
 if(workArea())$('whichArea').textContent='Only '+tc(workArea().a)+' – '+tc(workArea().b)
 let o=doc.delivery||{}
 for(let id of ['outFPS','outQuality','outSize'])$(id).value=o[id]||''
 $('preset').selectedIndex=o.preset||0;$('format').value=videoClips().length?o.format||'mp4':'wav'
 $('bitrate').value=o.kbps||0;optionsChanged();if(o.codec&&[...$('encoder').options].some(x=>x.value===o.codec))$('encoder').value=o.codec
 optionsChanged();$('outPath').textContent='';$('delivery').showModal()
}
$('delivery').oncancel=e=>{if(busy)e.preventDefault()}
$('backOut').onclick=()=>{if(busy)cancelRender=true;else $('delivery').close()}
async function composite(project){
 let tails=cutTails()
 let j=await api('begin',{...project,clips:project.clips.map(c=>({...c,transitionTail:tails.get(c.id)}))}),reader
 try{
  let response=await fetch(base+'/frames/'+j.id)
  if(!response.ok)throw Error('Could not open the frame stream')
  reader=response.body.getReader()
  let pending=new Uint8Array(),surfaces=new Map(),cv=newCanvas(j.w,j.h),ctx=cv.getContext('2d',{alpha:false,willReadFrequently:true})
  async function read(size){
   let data=new Uint8Array(size),pos=0
   while(pos<size){
    if(!pending.length){let {value,done}=await reader.read();if(done)throw Error('Source ended early. Check clip length.');pending=value}
    let n=Math.min(size-pos,pending.length);data.set(pending.subarray(0,n),pos);pending=pending.subarray(n);pos+=n
   }
   return data.buffer
  }
  let pack=Math.max(1,Math.min(15,Math.floor(8388608/(4*j.w*j.h)))),batch=[]
  $('renderProgress').max=j.count;$('backOut').disabled=false;$('backOut').textContent='Cancel'
  for(let n=0;n<j.count;n++){
   if(cancelRender)throw Error('Render cancelled')
   let count=new Uint32Array(await read(4))[0],sources=new Map()
   for(let i=0;i<count;i++){
    let [index,w,h]=new Uint32Array(await read(12)),id=project.clips[index].id
    let image=surfaces.get(id)||newCanvas(w,h);surfaces.set(id,image)
    image.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(await read(w*h*4)),w,h),0,0)
    sources.set(id,image)
   }
   for(let id of surfaces.keys())if(!sources.has(id))surfaces.delete(id)
   compose(ctx,j.w,j.h,(j.offset||0)+n/j.rate,sources)
   batch.push(ctx.getImageData(0,0,j.w,j.h).data)
   if(batch.length===pack||n===j.count-1){
    let res=await fetch(base+'/feed/'+j.id,{method:'POST',headers,body:new Blob(batch)});batch=[]
    if(!res.ok)throw Error(await res.json())
    $('renderProgress').value=n+1;$('outPath').textContent='Rendering frame '+(n+1)+' / '+j.count
   }
  }
  $('backOut').disabled=true
  return await api('finish',j)
 }catch(e){if(reader)await reader.cancel().catch(()=>{});await api('abort',j).catch(()=>{});throw e}
}
async function deliver(p){
 busy=true;cancelRender=false;stop();$('exportFields').hidden=true;$('renderProgress').hidden=false;$('renderProgress').removeAttribute('value')
 $('renderNow').disabled=true;$('backOut').disabled=true;$('outPath').textContent='Preparing local render…'
 try{
  if(p.solo)p={...p,clips:p.clips.map(c=>p.solo===c.kind+c.track?c:{...c,muted:true})}
  let o=p.exporter
  if(['wav','mp3','flac','aac'].includes(o.format))return await api('audioOut',p)
  if(!o.range&&!complex()&&o.format==='mp4'&&o.codec==='auto'&&!o.kbps&&!o.discord&&!o.nest)return await api('export',p)
  return await composite(p)
 }finally{
  busy=false;$('backOut').disabled=false;$('backOut').textContent='Back';$('renderProgress').hidden=true;$('renderNow').disabled=false;$('exportFields').hidden=false;paintLive()
 }
}
$('renderNow').onclick=async()=>{
 let p=withOptions();doc.delivery={...p.exporter,preset:$('preset').selectedIndex,outFPS:$('outFPS').value,outQuality:$('outQuality').value,outSize:$('outSize').value};persist()
 try{let path=await deliver(p);$('outPath').textContent='Saved to '+path;msg('Saved to '+path)}
 catch(e){$('outPath').textContent=e.message}
}
async function nestSelection(){
 let items=batchClips()
 if(!items.some(c=>c.kind==='v'))return msg('Select at least one visual clip.')
 let start=Math.min(...items.map(c=>c.start)),len=Math.max(...items.map(end))-start
 let p={...clone(doc),syncReview:null,workIn:null,workOut:null,replay:false,name:doc.name+' · Sequence',saveId:uid(),id:uid(),time:0,fixed:len,markers:[],size:doc.size||withOptions().baseSize||[1920,1080],exporter:{format:'mp4',nest:true},clips:items.map(c=>({...clone(c),start:c.start-start}))}
 let original=doc,media;clearTimeout(saveZoom);clearTimeout(stepTimer);saveZoom=0
 stop();persist();$('delivery').showModal();$('outSummary').textContent='Compound · '+clock(len)
 try{
  await api('write',{key:'save-'+p.saveId,doc:p})
  doc=p;media=await deliver(p)
 }catch(e){msg(e.message);return}finally{doc=original;$('delivery').close();paintLive()}
 try{
  await acceptMedia(media,'bin');remember();linked.clear()
  doc.clips=doc.clips.filter(c=>!items.includes(c))
  let c={kind:'v',key:media.key,id:uid(),start,length:media.duration,in:0,gain:1,layout:'full',sequence:p.saveId}
  placeFree(c,Math.min(...items.filter(c=>c.kind==='v').map(c=>c.track)));doc.clips.push(c);doc.selected=c.id;commit();msg('Compound created. Editable sequence saved in Projects.')
 }catch(e){msg(e.message)}
}

async function updateSequence(c){
 if(!c?.sequence)return
 stop();if(!persist())return
 let original=doc,media
 clearTimeout(saveZoom);clearTimeout(stepTimer);saveZoom=0
 $('delivery').showModal();$('outSummary').textContent='Updating from saved sequence…'
 try{
  let p=await api('open',{key:'save-'+c.sequence})
  for(let m of p.library)if(!assets.get(m.key)?.ok&&!await prepare(m))throw Error('Relink '+m.name+' in the sequence first.')
  doc=p;for(let item of p.clips)if(item.title)virtual(item)
  media=await deliver({...p,exporter:{format:'mp4',nest:true}})
 }catch(e){msg(e.message);return}finally{doc=original;$('delivery').close();paintLive()}
 try{
  await acceptMedia(media,'bin');remember();clearPlayers()
  c.key=media.key;c.in=0;c.length=media.duration;placeFree(c,c.track);commit();refreshPanel()
  msg('Updated from saved sequence. Undo restores the previous render.')
 }catch(e){msg(e.message)}
}
