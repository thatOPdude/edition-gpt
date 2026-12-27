// No device access until the user explicitly refreshes inputs or starts a take.
const drawCapturePanel=(()=>{
 let mode='screen',camera='',mic='',devices=null,pending='',panel=null,notice='',view=null
 const add=(host,tag,css,text)=>{
  let n=document.createElement(tag);n.className=css
  if(text)n.textContent=text
  host.append(n);return n
 }
 function select(host,label,choices,now,fn){
  let line=add(host,'label','sd-row')
  add(line,'span','',label)
  let sel=add(line,'select','')
  for(const [value,title] of choices)add(sel,'option','',title).value=value
  sel.value=now;sel.onchange=()=>fn(sel.value)
  return sel
 }
 function button(host,label,fn,primary=false){
  let b=add(host,'button',primary?'sd-primary':'sd-button',label)
  b.type='button';b.disabled=!!pending;b.onclick=fn;return b
 }
 function update(){
  if(view?.isConnected)draw(panel)
 }
 async function task(description,fn){
  if(pending)return
  pending=description;notice='';msg(description);update()
  try{notice=await fn()}
  catch(e){notice=e.message||'Could not complete this operation.'}
  finally{pending='';msg(notice);update()}
 }
 async function capture(){
  stop()
  const dialog=add(document.body,'dialog','')
  dialog.style.cssText='border:1px solid #444750;background:#1b1e24;color:var(--ink);border-radius:12px;width:320px;padding:18px;text-align:center'
  let header=add(dialog,'div','','Starting '+mode+'…')
  header.style.cssText='font:600 14px "Segoe UI";color:#ff979d'
  let elapsed=add(dialog,'div','','00:00')
  elapsed.style.cssText='font:26px Consolas;padding:14px'
  let finish=add(dialog,'button','','Stop & save to media bin')
  finish.type='button';finish.disabled=true
  finish.style.cssText='background:#fa858c;color:#241217'
  dialog.dataset.capture='active';dialog.oncancel=e=>e.preventDefault()
  dialog.showModal()
  let token,timer
  const guard=e=>{e.preventDefault();e.returnValue=''}
  window.addEventListener('beforeunload',guard)
  try{
   const result=await api('capture',{op:'start',mode,camera,mic})
   token=result.token
   let start=performance.now(),checking=false
   header.textContent='●  Recording '+mode
   finish.disabled=false
   await new Promise(resolve=>{
    finish.onclick=resolve
    timer=setInterval(async()=>{
     elapsed.textContent=clock((performance.now()-start)/1000).split('.')[0]
     if(checking)return
     checking=true
     try{
      if((await api('capture',{op:'status',token})).done)resolve()
     }catch{resolve()}
     finally{checking=false}
    },1000)
   })
   clearInterval(timer)
   finish.disabled=true;header.textContent='Saving take…'
   const take=await api('capture',{op:'stop',token})
   await acceptMedia(take,'bin',null)
   return take.name+' saved in media bin'
  }finally{
   clearInterval(timer)
   window.removeEventListener('beforeunload',guard)
   dialog.close();dialog.remove()
  }
 }
 function setProxy(m,key){
  let a=assets.get(m.key)
  if(!a||!doc.library.includes(m))throw Error('The selected project changed.')
  remember()
  if(key){
   m.proxy=key
   a.proxy=base+'/media/'+key
  }else{
   delete m.proxy;delete a.proxy
  }
  clearPlayers();commit()
 }
 function draw(host){
  panel=host;host.replaceChildren()
  let root=add(host,'div','sd-root');view=root
  if(pending||notice)add(root,'div',pending?'sd-status sd-busy':'sd-status',pending||notice)
  let box=add(root,'div','sd-box')
  add(box,'div','sd-heading','Record locally')
  select(box,'Source',[['screen','Entire desktop'],['camera','Camera'],['voice','Microphone']],mode,value=>{
   mode=value;mic='';notice='';update()
  })
  button(box,devices?'Refresh device list':'List cameras & microphones',e=>{
   if(!e.isTrusted)return
   task('Looking for inputs…',async()=>{
    devices=await api('capture',{op:'devices'})
    camera=devices.video.length?'0':'';mic=''
    return devices.video.length+' camera(s) · '+devices.audio.length+' microphone(s)'
   })
  })
  if(devices){
   if(mode==='camera')select(box,'Camera',devices.video.map((s,i)=>[String(i),s]),camera,v=>{camera=v;update()})
   select(box,'Mic',[['',mode==='voice'?'Select input':'Off'],...devices.audio.map((s,i)=>[String(i),s])],mic,v=>{mic=v;update()})
  }
  add(box,'p','sd-note',mode==='screen'?'Captures every monitor and the pointer at 30 fps. Hide private windows first. System audio is excluded.':
   mode==='voice'?'Choose a microphone to record a local 48 kHz WAV.':'Choose a camera and optional microphone to record MP4.')
  add(box,'p','sd-note','Stop to save in the media bin. Maximum one hour per take.')
  let start=button(box,'Start recording',e=>{
   if(e.isTrusted)task('Recording…',capture)
  },true)
  start.disabled=!!pending||mode==='camera'&&!camera||mode==='voice'&&!mic
  let proxy=add(root,'div','sd-box')
  add(proxy,'div','sd-heading','Preview proxy')
  let c=selected(),m=doc.library.find(m=>m.key===c?.key),a=assets.get(c?.key)
  if(!m||!a?.ok||a.still||c.kind!=='v'||c.title){
   add(proxy,'p','sd-note','Select a video clip to build a lightweight playback copy.')
   return
  }
  add(proxy,'p','sd-note',m.proxy?'A proxy is linked to this source. Export uses the original.':'Build a smaller playback copy for every use of this source. Export uses the original.')
  let height=select(proxy,'Max height',[['360','360p'],['540','540p'],['720','720p']],'540',()=>{})
  button(proxy,m.proxy?'Rebuild proxy':'Generate proxy',()=>task('Generating proxy…',async()=>{
   const r=await api('capture',{op:'proxy',key:m.key,height:+height.value})
   setProxy(m,r.key)
   return 'Proxy ready · '+(r.size/1048576).toFixed(1)+' MB'
  }),true)
  if(m.proxy)button(proxy,'Unlink proxy',()=>{setProxy(m,null);notice='Proxy unlinked';update()})
 }
 return draw
})()


function capturePanel(panel){drawCapturePanel(panel)}
