// Text, vector stickers and timed subtitles. All style coordinates are project percentages.
;(()=>{
'use strict'
const base={type:'title',font:'Segoe UI',bold:true,italic:false,caps:false,align:'center',
 size:8,x:50,y:50,width:88,tracking:0,leading:116,color:'#ffffff',accent:'#79edd1',
 outline:0,stroke:'#131620',shadow:28,box:0,background:'#101317',animation:'none',pace:.35}
const styles={
 headline:{label:'Headline',size:10,animation:'fade'},
 lyrics:{label:'Bounce',font:'Arial',size:7.6,y:74,shadow:50,outline:4,caps:true,animation:'bounce',pace:.25},
 badge:{label:'Tag',size:6.5,background:'#79edd1',color:'#111b1a',box:100,shadow:0,animation:'pop'},
 lower:{label:'Lower third',align:'left',size:5.4,box:80,animation:'slide',y:81,width:84},
 cinema:{label:'Cinema',font:'Georgia',bold:false,tracking:10,caps:true,size:6,animation:'fade'},
 type:{label:'Typewriter',font:'Consolas',bold:false,size:6.5,animation:'type',box:85},
 caption:{label:'Subtitles',box:70,y:84,size:4.8,shadow:12},
 sing:{label:'Highlight',y:79,size:6,outline:4,animation:'karaoke',accent:'#ffe15e'}
}
const shapes={heart:'Heart',arrow:'Pointer',target:'Target',burst:'Spark',ring:'Ring',bolt:'Bolt'}
const anims={none:'Still',fade:'Fade in / out',pop:'Pop',bounce:'Bounce',slide:'Slide up',pulse:'Pulse',spin:'Spin',wiggle:'Wiggle',type:'Typewriter',karaoke:'Word highlight'}
const preset=(template,text,type='title')=>({template,type,text,...styles[template]})
const sticker=shape=>({type:'sticker',shape,text:shapes[shape],color:({heart:'#ff5875',bolt:'#ffdf59',burst:'#ffeea6'})[shape]||'#79edd1',size:17,animation:({arrow:'wiggle',ring:'spin',target:'none',burst:'spin',bolt:'bounce'})[shape]||'pulse'})
const props=o=>({...base,...(o.type==='sticker'?sticker(o.shape):styles[o.template]||{}),...o})
const clamp=v=>Math.min(1,Math.max(0,v))
function vector(g,p,sz){
 g.scale(sz/100,sz/100)
 g.lineJoin=g.lineCap='round';g.lineWidth=7;g.strokeStyle=g.fillStyle=p.color
 g.beginPath()
 const points=a=>{for(let i=0;i<a.length;i+=2)g.lineTo(a[i],a[i+1]);g.closePath()}
 switch(p.shape){
 case 'heart':
  g.moveTo(0,-22);g.bezierCurveTo(-29,-71,-83,-12,0,44);g.bezierCurveTo(83,-12,29,-71,0,-22);break
 case 'bolt':points([5,-48,-36,10,-8,10,-18,48,37,-16,8,-16,23,-48]);break
 case 'arrow':points([-46,15,2,-13,-9,-32,47,-32,20,18,9,1,-37,30]);break
 case 'burst':
  for(let i=0;i<16;i++){const r=i%2?16:i%4?33:48;g.lineTo(r*Math.cos(i*Math.PI/8),r*Math.sin(i*Math.PI/8))}g.closePath();break
 case 'target':
  g.lineWidth=4;g.arc(0,0,33,0,Math.PI*2)
  for(let i=0;i<4;i++){g.rotate(Math.PI/2);g.moveTo(16,0);g.lineTo(47,0)}
  g.stroke();g.beginPath();g.arc(0,0,4,0,Math.PI*2);break
 case 'ring':g.arc(0,0,41,0,Math.PI*1.7);g.stroke();return
 }
 g.fill()
}
function lines(g,raw,maxWidth){
 const rows=[]
 for(const line of raw.split('\n')){
  let row=''
  for(const word of line.trim().split(/(\s+)/)){
   if(g.measureText(row+word).width<=maxWidth){row+=word;continue}
   if(row.trim())rows.push(row.trimEnd())
   row=''
   if(g.measureText(word).width<=maxWidth){row=word.trimStart();continue}
   for(const ch of word){
    if(row&&g.measureText(row+ch).width>maxWidth){rows.push(row);row=''}
    row+=ch
   }
  }
  rows.push(row.trimEnd())
 }
 return rows
}
function draw(g,c,w,h,t){
 const p=props(c.title),sec=Math.max(0,t-c.start),progress=clamp(sec/c.length)
 const pace=Math.max(.01,Math.min(p.pace,c.length*.45)),a=clamp(sec/pace),z=clamp((c.length-sec)/pace)
 const fs=p.size*h/100,st=p.type==='sticker',max=p.width*w/100
 g.save()
 try{
  g.translate(w*p.x/100,h*p.y/100)
  let k=1
  switch(p.animation){
   case 'fade':g.globalAlpha*=Math.min(a,z);break
   case 'pop':k=1+2.7*(a-1)**3+1.7*(a-1)**2;break
   case 'bounce':k=(1-.36*Math.cos(a*2.8*Math.PI)*(1-a)**2)*(.8+.2*z);g.translate(0,fs*.3*(1-a)**3);break
   case 'slide':g.translate(0,fs*(1-a)**3);g.globalAlpha*=Math.min(a,z);break
   case 'pulse':k=1+Math.sin(sec*Math.PI/pace)*.08;break
   case 'spin':g.rotate(sec*Math.PI/(pace*4));break
   case 'wiggle':g.rotate(.15*Math.sin(sec*Math.PI/pace));break
  }
  if(k<=0)return
  g.scale(k,k)
  g.shadowColor='rgba(0,0,0,.85)';g.shadowOffsetY=fs*p.shadow/360;g.shadowBlur=fs*p.shadow/180
  if(st){vector(g,p,fs);return}
  const font=n=>{g.font=(p.italic?'italic ':'')+(p.bold?'bold ':'')+n+'px "'+p.font+'", sans-serif';g.letterSpacing=n*p.tracking/100+'px'}
  const rows=[]
  for(const [str,n] of [[p.text,fs],[p.translation,fs*.78]]){
   if(!str)continue
   font(n)
   for(const line of lines(g,p.caps?str.toUpperCase():str,max))
    rows.push({line,n,width:g.measureText(line).width,height:n*p.leading/100})
  }
  if(!rows.length)return
  let height=0,width=0,chars=0,words=0
  for(const r of rows){height+=r.height;width=Math.max(width,r.width);chars+=Array.from(r.line).length;words+=(r.line.match(/\S+/g)||[]).length}
  const left=p.align==='left'?-max/2:p.align==='right'?max/2-width:-width/2
  if(p.box){
   g.save();g.shadowColor='transparent';g.fillStyle=p.background;g.globalAlpha*=p.box/100
   g.beginPath();g.roundRect(left-fs*.28,-height/2-fs*.1,width+fs*.56,height+fs*.2,fs*.18);g.fill();g.restore()
  }
  let y=-height/2,reveal=Math.ceil(chars*clamp(progress*1.35)),highlight=Math.floor(progress*words)
  if(p.wordTimes)highlight=p.text===p.wordOrigin?p.wordTimes.findIndex(([start,end])=>sec+(c.in||0)>=start&&sec+(c.in||0)<end):-1
  g.textBaseline='middle';g.textAlign='left';g.lineJoin='round'
  for(const r of rows){
   font(r.n)
   const x=p.align==='left'?left:p.align==='right'?left+width-r.width:-r.width/2
   const mid=y+r.height/2
   let line=r.line
   if(p.animation==='type'){
    const list=Array.from(line);line=list.slice(0,Math.max(0,reveal)).join('');reveal-=list.length
   }
   g.save()
   if(p.outline){
    g.strokeStyle=p.stroke;g.lineWidth=r.n*p.outline/50;g.strokeText(line,x,mid);g.shadowColor='transparent'
   }
   g.fillStyle=p.color;g.fillText(line,x,mid)
   if(p.animation==='karaoke'){
    for(const m of line.matchAll(/\S+/g)){
     if(highlight--===0){g.shadowColor='transparent';g.fillStyle=p.accent;g.fillText(m[0],x+g.measureText(line.slice(0,m.index)).width,mid)}
    }
   }
   g.restore()
   y+=r.height
  }
 }finally{g.restore()}
}
globalThis.drawTitle=draw

const cues=()=>doc.clips.filter(c=>c.title?.type==='caption').sort((a,b)=>a.start-b.start)
const stamp=t=>{
 const ms=Math.round(t*1000),pad=n=>String(n).padStart(2,'0')
 return [pad(Math.floor(ms/3600000)),pad(Math.floor(ms/60000)%60),pad(Math.floor(ms/1000)%60)].join(':')+'.'+String(ms%1000).padStart(3,'0')
}
function seconds(str){
 if(!/^(?:(?:\d+:)?[0-5]?\d:)?\d+(?:[.,]\d+)?$/.test(str.trim()))return NaN
 return str.replace(',','.').split(':').reduce((a,b)=>a*60+Number(b),0)
}
function parse(raw,timed,start,span){
 raw=raw.replace(/^\uFEFF/,'').replace(/\r\n?/g,'\n').trim()
 if(!raw)throw Error('This file has no captions.')
 if(!timed){
  const text=raw.split(/\n+/).map(s=>s.trim()).filter(Boolean)
  const length=span>0?span/text.length:2.5
  return text.map((text,i)=>({text,start:start+i*length,length}))
 }
 const items=[]
 for(const block of raw.split(/\n[ \t]*\n+/)){
  if(/^(WEBVTT|NOTE|STYLE|REGION)\b/.test(block))continue
  const lines=block.split('\n'),i=lines.findIndex(l=>l.includes('-->'))
  if(i<0||i>1||lines.slice(i+1).some(l=>l.includes('-->')))throw Error('Check subtitle timing and blank lines near cue '+(items.length+1)+'.')
  const [a,b]=lines[i].split('-->'),s=seconds(a),e=seconds(b.trim().split(/\s+/)[0])
  const text=lines.slice(i+1).join('\n').replace(/<\/?(b|i|u|font|c)(\s[^>]*|\.[^>]*)?>/gi,'').trim()
  if(!text||!Number.isFinite(s)||!Number.isFinite(e)||e<=s)throw Error('Invalid cue '+(items.length+1)+'. Check text and times.')
  items.push({start:s,length:e-s,text})
 }
 if(!items.length)throw Error('This file has no cues.')
 return items.sort((a,b)=>a.start-b.start)
}
function serialize(list,format){
 const time=t=>format==='srt'?stamp(t).replace('.',','):stamp(t)
 return (format==='vtt'?'WEBVTT\n\n':'')+list.map(c=>{
  const text=[c.title.text,c.title.translation].filter(Boolean).join('\n').trim().replace(/\n\s*\n/g,'\n')
  return {text,c}
 }).filter(o=>o.text).map(({text,c},i)=>format==='txt'?text:
  (format==='srt'?i+1+'\n':'')+time(c.start)+' --> '+time(c.start+c.length)+'\n'+text).join(format==='txt'?'\n':'\n\n')+'\n'
}
function element(parent,tag,cls='',text=''){
 const el=document.createElement(tag)
 if(cls)el.className=cls
 if(text)el.textContent=text
 parent.append(el);return el
}
const div=(p,cls='et-line')=>element(p,'div',cls)
function btn(p,s,f,hint=s){
 const b=element(p,'button','',s);b.type='button';b.title=hint;b.onclick=f;return b
}
const note=(p,s)=>element(p,'p','et-note',s)
const open=new Map()
function group(p,name,initial=false){
 const d=element(p,'details')
 d.open=open.get(name)??initial
 element(d,'summary','',name)
 d.ontoggle=()=>{if(d.isConnected)open.set(name,d.open)}
 return div(d,'et-group')
}
function field(p,label,type,value){
 const l=element(p,'label','et-field')
 element(l,'span','',label)
 const input=element(l,type==='area'?'textarea':type==='select'?'select':'input')
 if(!['area','select'].includes(type))input.type=type
 input.setAttribute('aria-label',label)
 input.value=value??''
 return input
}
function chooseClip(c){
 stop();doc.selected=c.id;seek(c.start);commit();revealHead();refreshPanel()
}
function timing(p,c){
 const line=div(p),a=field(line,'In','text',stamp(c.start)),b=field(line,'Out','text',stamp(c.start+c.length))
 a.parentElement.classList.add('et-ts');b.parentElement.classList.add('et-ts')
 function apply(s,e){
  const len=e-s
  if(!Number.isFinite(s)||!Number.isFinite(e)||s<0||len<.001||e>86400)return msg('Use seconds or HH:MM:SS.mmm with Out after In, within 24 hours.')
  if(!valid(c,c.track,s,len))return msg('This timing overlaps another clip on the same track.')
  remember();c.start=s;c.length=len;chooseClip(c)
 }
 const actions=div(p)
 btn(actions,'In here',()=>apply(doc.time,seconds(b.value)),'Start at playhead')
 btn(actions,'Out here',()=>apply(seconds(a.value),doc.time),'End at playhead')
 btn(actions,'Apply',()=>apply(seconds(a.value),seconds(b.value))).className='et-primary'
}
function templates(p,c,caption){
 const g=group(p,caption?'Caption presets':'Text presets',!c)
 const grid=div(g,'et-grid')
 const ids=caption?['caption','lyrics','sing','badge']:['headline','lyrics','badge','lower','cinema','type']
 for(const id of ids){
  const title=preset(id,styles[id].label,caption?'caption':'title')
  const b=btn(grid,'',()=>{
   if(c){
    remember()
    const old=c.title
    c.title={...title,text:old.text,translation:old.translation,wordTimes:old.wordTimes,wordOrigin:old.wordOrigin}
    commit();refreshPanel()
   }else addGraphic({...title,text:caption?'Your caption':id==='lyrics'?'LET’S GO!':'Your title'},caption?2.5:4,doc.time,title.type)
  },(c?'Restyle with ':'Add ')+title.label)
  if(c?.title.template===id)b.className='et-active'
  const cv=element(b,'canvas');cv.width=260;cv.height=84
  draw(cv.getContext('2d'),{title:{...title,size:id==='cinema'?30:35,y:50,width:92},length:3,start:0},260,84,2.35)
  b.setAttribute('aria-label',b.title)
 }
 if(!caption){
  const panel=group(p,'Vector stickers',!c)
  const grid=div(panel,'et-grid et-icons')
  for(const shape in shapes){
   const b=btn(grid,'',()=>addGraphic(sticker(shape),3,doc.time,'sticker'),'Add '+shapes[shape])
   const cv=element(b,'canvas');cv.width=152;cv.height=96
   draw(cv.getContext('2d'),{title:{...sticker(shape),size:72,animation:'none'},start:0,length:3},152,96,1)
   b.setAttribute('aria-label',b.title)
  }
 }
}
function editor(p,c){
 const st=c.title.type==='sticker',caption=c.title.type==='caption'
 const values=props(c.title)
 function live(el,key,read=()=>el.value,cb=()=>{}){
  let pending=false
  el.oninput=()=>{
   if(!pending){stop();remember();pending=true}
   values[key]=c.title[key]=read()
   cb();refreshPreview()
  }
  el.onchange=el.onblur=()=>{
   if(!pending)return
   pending=false;commit();if(caption)p.dispatchEvent(new Event("cuechange"))
  }
  return el
 }
 function range(p,key,label,lo,hi,step=1,suffix=''){
  const r=field(p,label,'range')
  r.min=lo;r.max=hi;r.step=step;r.value=values[key]
  const out=element(r.parentElement,'output','',r.value+suffix)
  live(r,key,()=>+r.value,()=>{out.textContent=r.value+suffix})
 }
 function select(p,key,label,items){
  const s=field(p,label,'select')
  for(const [k,v] of Object.entries(items))s.add(new Option(v,k))
  s.value=values[key];live(s,key)
  return s
 }
 function colour(p,key,label){live(field(p,label,'color',values[key]),key)}
 if(!st){
  const area=live(field(p,caption?'Caption':'Text','area',values.text),'text')
  area.maxLength=4096;area.rows=3;area.placeholder='Enter text'
  if(caption){
   const other=live(field(p,'Second language · optional','area',values.translation),'translation')
   other.rows=2;other.maxLength=4096;other.placeholder='Enter a translation'
  }
 }
 timing(group(p,'Timing',caption),c)
 if(caption)transcript(p,cues(),c)
 const g=group(p,st?'Sticker':'Typography',true)
 if(st)select(g,'shape','Artwork',shapes)
 else{
  const fonts=['Segoe UI','Arial','Arial Black','Georgia','Impact','Consolas','Times New Roman','Verdana','Tahoma','Trebuchet MS','Courier New','Poppins','Bahnschrift','Comic Sans MS']
  select(g,'font','Typeface',Object.fromEntries(fonts.map(f=>[f,f])))
  const buttons=div(g)
  for(const [key,label] of [['bold','Bold'],['italic','Italic'],['caps','ALL CAPS']]){
   const b=btn(buttons,label,()=>{
    stop();remember();values[key]=c.title[key]=!values[key]
    b.setAttribute('aria-pressed',values[key]);commit()
   })
   b.setAttribute('aria-pressed',values[key])
  }
  select(g,'align','Align',{left:'Left',center:'Center',right:'Right'})
 }
 range(g,'size','Size',1,st?100:40,.1,'%')
 colour(g,'color','Fill')
 if(!st){
  range(g,'tracking','Tracking',-10,60,1,'%')
  range(g,'leading','Line gap',75,200,1,'%')
 }
 const pos=group(p,'Position')
 range(pos,'x','Horizontal',0,100,.1,'%')
 range(pos,'y','Vertical',0,100,.1,'%')
 if(!st)range(pos,'width','Wrap width',10,100,1,'%')
 const motion=group(p,'Animation')
 const options={...anims}
 if(st){delete options.karaoke;delete options.type}
 select(motion,'animation','Style',options)
 range(motion,'pace','Pace',.05,3,.05,'s')
 if(!st){
  colour(motion,'accent','Highlight')
  note(motion,'Word highlight and Typewriter follow clip duration. Pace controls the other motions.')
 }
 const fx=group(p,'Finishing')
 range(fx,'shadow','Shadow',0,100)
 if(!st){
  range(fx,'outline','Outline',0,14)
  colour(fx,'stroke','Stroke')
  range(fx,'box','Backdrop',0,100,1,'%')
  colour(fx,'background','Panel fill')
 }
 if(caption&&cues().length>1){
  btn(p,'Apply style to all captions',()=>{
   remember()
   for(const item of cues())item.title={...c.title,text:item.title.text,translation:item.title.translation,wordTimes:item.title.wordTimes,wordOrigin:item.title.wordOrigin}
   commit();refreshPanel();msg('Styled all captions. Undo to revert.')
  })
 }
}

// Remove one explicitly reviewed interval, preserving source in-points and easing.
function cutCue(c){
 if(!doc.clips.includes(c))return
 const a=c.start,b=a+c.length,out=[]
 function slice(o,from,to,newId){
  const length=to-from,offset=from-o.start
  if(length<.00001)return
  const piece=structuredClone(o)
  if(newId)piece.id=uid()
  piece.start=from>=b?a:from
  piece.in=(o.in||0)+offset
  piece.length=length
  if(o.fx)piece.fx=motionSlice(o,offset,length)
  if(piece.audio){
   piece.audio=audioSlice(o,offset,length)
   if(offset>0)piece.audio.fadeIn=0
   if(to<o.start+o.length)piece.audio.fadeOut=0
  }
  out.push(piece)
 }
 for(const o of doc.clips){
  const end=o.start+o.length
  if(end<=a)out.push(o)
  else if(o.start>=b)out.push({...o,start:o.start-c.length})
  else{
   if(o.start<a)slice(o,o.start,a,false)
   if(end>b)slice(o,b,end,o.start<a)
  }
 }
 stop();remember()
 doc.clips=out
 if(doc.markers)doc.markers=doc.markers.filter(m=>m.time<a||m.time>=b).map(m=>m.time>=b?{...m,time:m.time-c.length}:m)
 doc.time=a;doc.selected=null
 clearPlayers();commit();revealHead();refreshPanel()
 msg('Cut '+c.length.toFixed(3)+' s across all tracks. Undo restores it.')
}
function review(g,c){
 const box=div(g,'et-group')
 const reviewButton=btn(box,'Review ripple cut…',()=>{
  box.replaceChildren()
  note(box,'Cut the entire cue from '+stamp(c.start)+' to '+stamp(c.start+c.length)+' on ALL tracks? Later clips and markers move earlier. A fixed project length stays fixed.')
  const line=div(box)
  btn(line,'Cancel',()=>{box.replaceChildren(reviewButton)})
  btn(line,'Cut all tracks',()=>cutCue(c)).style.color='#ff9797'
 },'Review removal of the selected cue range, including audio and video')
}

function transcript(p,list,c){
 const g=group(p,'Transcript · '+list.length,!c)
 const q=field(g,'Find','search');q.placeholder='Search either language'
 const tools=div(g);let fillers=false
 const toggle=btn(tools,'Filler words',()=>{
  fillers=!fillers;toggle.setAttribute('aria-pressed',fillers);render()
 },'Show cues with common English filler words for manual review')
 btn(tools,'At playhead',()=>{
  const found=list.find(o=>doc.time>=o.start&&doc.time<o.start+o.length)
  if(found)chooseClip(found);else msg('No caption at playhead.')
 })
 if(c){
  const index=list.indexOf(c)
  if(list.length>1){
   const nav=div(g)
   btn(nav,'‹ Previous',()=>chooseClip(list[index-1])).disabled=index<=0
   btn(nav,'Next ›',()=>chooseClip(list[index+1])).disabled=index>=list.length-1
  }
  review(g,c)
 }
 const holder=div(g,'et-list')
 function render(){
  holder.replaceChildren()
  const term=q.value.toLowerCase().trim()
  for(const o of cues()){
   const text=[o.title.text,o.title.translation].filter(Boolean).join(' / ')
   if(!text.toLowerCase().includes(term)||(fillers&&!/\b(um+|uh+|erm+|hmm+|you know)\b/i.test(text)))continue
   const b=btn(holder,'',()=>chooseClip(o),text)
   if(o===c)b.className='et-active'
   element(b,'time','',stamp(o.start).slice(o.start<3600?3:0))
   element(b,'span','',text||'Empty caption')
  }
  if(!holder.childElementCount)note(holder,'No matching captions.')
 }
 q.oninput=render;p.addEventListener("cuechange",render);render()
 const line=div(g)
 for(const fmt of ['srt','vtt','txt'])btn(line,fmt.toUpperCase(),async()=>{
  try{
   const text=serialize(cues(),fmt)
   if(!text.trim()||text.trim()==='WEBVTT')throw Error('No caption text to save.')
   const path=await api('subtitle',{name:doc.name+'.'+fmt,text})
   msg('Saved '+path)
  }catch(e){msg(e.message)}
 },'Save all captions as '+fmt.toUpperCase()+' in Exports')
 note(g,'Save both languages in one file. SRT and VTT include cue times.')
}
async function importCues(file,lyrics=false){
 if(!file)return
 const current=doc,start=doc.time,span=duration()-doc.time
 try{
  if(file.size>2*1024*1024)throw Error('Use a subtitle file under 2 MB.')
  const raw=await file.text()
  if(current!==doc)return
  const phrases=lyrics?raw.split(/\r?\n/).flatMap(line=>line.match(/(?:\S+\s*){1,4}/g)||[]).join('\n'):raw
  const items=parse(phrases,!/\.txt$/i.test(file.name),start,span)
  if(items.length>2000||items.some(o=>o.text.length>4096||o.length<.001||o.start+o.length>86400))throw Error('Import up to 2,000 cues, each 1 ms or longer, within 24 hours and under 4,097 characters.')
  remember()
  let first
  for(const item of items){
   const clip=addGraphic(preset(lyrics?'lyrics':'caption',item.text,'caption'),item.length,item.start,'caption',true)
   if(!first)first=clip
  }
  chooseClip(first);msg('Imported '+items.length+' caption'+(items.length===1?'':'s')+'.')
 }catch(e){msg(e.message)}
}
globalThis.titlePanel=function(panel,tab){
 const cap=tab==='Captions',s=selected(),c=s?.title&&(s.title.type==='caption')===cap?s:null
 const view=div(panel,'edtype')
 view.addEventListener('keydown',e=>{if(e.target.matches('input,textarea,select'))e.stopPropagation()})
 const line=div(view)
 btn(line,cap?'+ Caption':'+ New title',()=>addGraphic(cap?preset('caption','Your caption','caption'):preset('headline','Your title'),cap?2.5:4,doc.time,cap?'caption':'title')).className='et-primary'
 if(cap){
  const input=element(view,'input');input.type='file';input.accept='.srt,.vtt,.txt';input.hidden=true
  input.onchange=()=>{importCues(input.files[0]);input.value=''}
  btn(line,'Import file',()=>input.click(),'Import SRT, VTT or plain TXT')
  const lyrics=element(view,'input');lyrics.type='file';lyrics.accept='.txt';lyrics.hidden=true
  lyrics.onchange=()=>{importCues(lyrics.files[0],true);lyrics.value=''}
  btn(view,'Lyric TXT · 4 words per bounce',()=>lyrics.click(),'Split each line into groups of up to four words and apply the white Bounce preset')
  if(!c)note(view,'SRT / VTT keep original cue times. TXT uses one line per cue, spaced evenly from the playhead to the end or 2.5 seconds each on an empty timeline.')
 }
 if(c)editor(view,c)
 else if(!cap)note(view,'Add a title or sticker at the playhead. Select its timeline clip to edit.')
 if(cap&&!c&&cues().length)transcript(view,cues(),c)
 if(!c||c.title.type!=='sticker')templates(view,c,cap)
 else templates(view,null,false)
}
})()
