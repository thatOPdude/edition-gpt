// Local mix automation and non-destructive renders.
function soundPreview(el,c,t){
 const a=c.audio
 if(!a)return
 const fIn=Math.min(c.length,a.fadeIn||0),fOut=Math.min(c.length,a.fadeOut||0)
 const ramp=x=>Math.max(0,Math.min(1,x))
 el.volume=(fIn?ramp((t-c.start)/fIn):1)*(fOut?ramp((c.start+c.length-t)/fOut):1)*el.volume
}

const soundUI=(()=>{
 let job='',speech='',voice='slt',message='',current=null
 const node=(host,tag,cls,text)=>{
  let n=document.createElement(tag);n.className=cls
  if(text!=null)n.textContent=text
  host.append(n);return n
 }
 const note=(host,text)=>node(host,'p','sd-note',text)
 const group=(host,text)=>{
  let box=node(host,'div','sd-box')
  node(box,'div','sd-heading',text)
  return box
 }
 const row=(host,label)=>{
  let line=node(host,'label','sd-row');node(line,'span','',label)
  return line
 }
 function menu(host,label,options){
  let sel=node(row(host,label),'select','')
  for(let [v,title] of Object.entries(options))node(sel,'option','',title).value=v
  return sel
 }
 function check(host,label){
  let n=node(row(host,label),'input','');n.type='checkbox';return n
 }
 function range(host,label,min,max,step,value,suffix,change){
  let line=row(host,label),out=node(line,'output','')
  let x=node(host,'input','sd-range')
  Object.assign(x,{type:'range',min,max,step,value})
  let show=()=>{out.textContent=(+x.value).toFixed(step<.1?2:step<1?1:0)+suffix}
  show();x.oninput=()=>{show();if(change)change(+x.value)}
  return x
 }
 function button(host,label,action,primary=false){
  let b=node(host,'button',primary?'sd-primary':'sd-button',label)
  b.type='button';b.onclick=action;b.disabled=!!job;return b
 }
 function status(){
  if(!current?.isConnected)return
  let n=current.querySelector('.sd-status')
  n.textContent=job||message
  n.hidden=!n.textContent
  n.classList.toggle('sd-busy',!!job)
  for(let b of current.querySelectorAll('button'))b.disabled=!!job
 }
 function inform(text){
  message=text;msg(text);status()
 }
 async function make(c,op,options,mode){
  if(job)return
  const project=doc, snapshot=c?JSON.stringify(c):'', name=assets.get(c?.key)?.name
  job=op==='beats'?'Finding transients…':'Rendering a local copy…'
  status();msg(job)
  try{
   const r=await api('sound',{op,clip:c,name,...options})
   if(doc!==project||c&&(!doc.clips.includes(c)||JSON.stringify(c)!==snapshot)){
    message='The edit changed during processing. Run the operation again.'
    return
   }
   if(op==='beats'){
    let known=(doc.markers||[]).map(m=>m.time).sort((a,b)=>a-b),i=0
    let marks=[]
    for(const relative of r.times){
     const time=c.start+relative
     while(i<known.length&&known[i]<time-.03)i++
     if(time<end(c)&&!(known[i]<=time+.03))marks.push({id:uid(),time,label:'Beat'})
    }
    if(marks.length){
     remember();doc.markers??=[];doc.markers.push(...marks);doc.markers.sort((a,b)=>a.time-b.time);commit()
    }
    message=marks.length+' markers added'+(r.bpm?'  ·  ≈ '+r.bpm+' BPM':'')
   }else{
    await acceptMedia(r,mode,c)
    message=r.name+' ready'
   }
  }catch(e){message=e.message||'Could not process this clip.'}
  finally{job='';inform(message)}
 }
 function live(host,c){
  let box=group(host,'Clip mix')
  const update=(key,v)=>{
   if(!doc.clips.includes(c))return
   if(key==='gain')c.gain=v/100
   else{c.audio??={};c.audio[key]=v}
   refreshPreview()
  }
  for(let [key,label] of [['gain','Volume'],['fadeIn','Fade in'],['fadeOut','Fade out']]){
   const gain=key==='gain'
   const input=range(box,label,0,gain?100:Math.min(60,c.length),gain?1:.01,
    gain?Math.round(c.gain*100):Math.min(c.length,c.audio?.[key]||0),gain?' %':' s',null)
   let changing=false,render=input.oninput
   input.oninput=()=>{
    if(!changing){remember();changing=true}
    render();update(key,+input.value)
   }
   input.onchange=()=>{changing=false;commit()}
  }
 }
 function audio(host,c){
  live(host,c);automationPanel(host,c)
  let mix=group(host,'Sound processing')
  let voiceFx=check(mix,'Enhance speech'),denoise=check(mix,'Reduce noise'),normalize=check(mix,'Normalize · −16 LUFS target')
  let pitch=range(mix,'Pitch',-12,12,.5,0,' st')
  let pan=range(mix,'Balance · L / R',-100,100,1,0,' %')
  let stereo=menu(mix,'Stereo',{keep:'Original',center:'Center sum',sides:'Cancel center'})
  note(mix,'Center cancellation reduces centered vocals and instruments. The center sum includes shared sounds.')
  let target=menu(mix,'Result',{replace:'Use on clip',bin:'Media bin'})
  button(mix,'Apply to a new version',()=>{
   if(!voiceFx.checked&&!denoise.checked&&!normalize.checked&&!+pitch.value&&!+pan.value&&stereo.value==='keep'){
    inform('Choose a sound adjustment first.');return
   }
   make(c,'process',{voice:voiceFx.checked,denoise:denoise.checked,normalize:normalize.checked,
    pitch:+pitch.value,pan:+pan.value/100,stereo:stereo.value},target.value)
  },true)
  if(c.kind==='v')note(mix,'Applying creates a high-quality H.264 copy of this video segment.')
  let tools=group(host,'Beat markers')
  let sensitivity=range(tools,'Sensitivity',0,100,1,50,' %')
  button(tools,'Mark detected onsets',()=>make(c,'beats',{sensitivity:+sensitivity.value/100}))
  let extract=group(host,'Extract audio')
  note(extract,'Copy the selected source range as 48 kHz stereo WAV, before clip volume and fades.')
  button(extract,'Extract WAV to media bin',()=>make(c,'extract',{},'bin'))
 }
 function tts(host){
  let box=group(host,'Offline narration')
  let script=node(box,'textarea','')
  Object.assign(script,{rows:3,placeholder:'Type English narration…',value:speech,maxLength:2000})
  script.oninput=()=>speech=script.value
  let sel=menu(box,'Flite voice',{slt:'SLT',awb:'AWB',rms:'RMS',kal16:'KAL'})
  sel.value=voice;sel.onchange=()=>voice=sel.value
  button(box,'Create speech in media bin',()=>{
   if(!speech.trim()){inform('Enter some narration first.');return}
   make(null,'tts',{text:speech,voice},'bin')
  },true)
 }
 function speed(host,c){
  let video=c.kind==='v'
  let box=group(host,'Time remap')
  let target=menu(box,'Result',{replace:'Use on clip',bin:'Media bin'})
  let rate=range(box,'Start speed',.25,4,.05,1,'×')
  let ramp=check(box,'Linear ramp')
  let more=node(box,'div','')
  let final=range(more,'End speed',.25,4,.05,2,'×')
  let result=node(box,'div','sd-length')
  let show=()=>{
   let a=+rate.value,b=ramp.checked?+final.value:a
   more.hidden=!ramp.checked
   let d=a===b?c.length/a:c.length*Math.log(b/a)/(b-a)
   result.textContent=c.length.toFixed(2)+' s   →   '+d.toFixed(2)+' s'
  }
  for(const x of [rate,final,ramp])x.addEventListener('input',show)
  show()
  let flow=video&&check(box,'Optical flow')
  note(box,'Audio pitch stays constant. Ramps use short audio sections.'+(video?' Optical flow can take several minutes.':''))
  button(box,'Render speed change',()=>make(c,'speed',{rate:+rate.value,endRate:ramp.checked?+final.value:+rate.value,flow:!!flow.checked},target.value),true)
  button(box,'Reverse segment',()=>make(c,'reverse',{},target.value))
  note(box,'Video versions use H.264. Originals stay in the media bin.')
  if(video){
   let still=group(host,'Freeze frame')
   let seconds=range(still,'Hold',.1,15,.1,2,' s')
   button(still,'Save current frame as clip',()=>{
    if(doc.time<c.start||doc.time>=end(c)){inform('Move the playhead onto the selected clip.');return}
    make(c,'freeze',{offset:doc.time-c.start,duration:+seconds.value},'bin')
   })
   note(still,'Adds a silent still video to the media bin.')
   let fx=group(host,'Camera motion')
   note(fx,'Uses the result destination above. Stabilization may crop edges.')
   button(fx,'Stabilize · two passes',()=>make(c,'stabilize',{},target.value))
   let frames=range(fx,'Blend',2,12,1,4,' frames')
   button(fx,'Apply motion blur',()=>make(c,'blur',{frames:+frames.value},target.value))
  }
 }
 return (panel,tab)=>{
  panel.replaceChildren()
  current=node(panel,'div','sd-root')
  let banner=node(current,'div','sd-status')
  banner.setAttribute('role','status')
  let c=selected(),a=assets.get(c?.key)
  if(c&&a?.ok&&!a.still&&!c.title){
   if(tab==='Speed')speed(current,c)
   else audio(current,c)
  }else note(current,'Select a video or audio clip on the timeline to edit it.')
  if(tab==='Audio')tts(current)
  status()
 }
})()

function soundPanel(panel,tab){soundUI(panel,tab)}
