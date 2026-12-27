// Local media finder, generated PNG assets, reusable clip layouts and scene markers.
;(()=>{
'use strict'
let query='',filter='all',current='',job='',project
const opened=new Map()
function el(p,tag,cls='',text=''){
 const n=document.createElement(tag);n.className=cls;n.textContent=text;p.append(n);return n
}
const row=p=>el(p,'div','et-line')
const note=(p,s)=>el(p,'p','et-note',s)
function btn(p,name,action,help=name){
 const b=el(p,'button','',name);b.type='button';b.title=help;b.setAttribute('aria-label',help);b.onclick=action;return b
}
function section(p,name,initial){
 const d=el(p,'details');d.open=opened.get(name)??initial
 el(d,'summary','',name)
 d.ontoggle=()=>{if(d.isConnected)opened.set(name,d.open)}
 return el(d,'div','et-group')
}
function field(p,label,type,value=''){
 const l=el(p,'label','et-field');el(l,'span','',label)
 const i=el(l,type==='select'?'select':'input');if(type!=='select')i.type=type
 i.value=value;i.setAttribute('aria-label',label);return i
}
const palettes={
 Fjord:['#152538','#125278','#86f8d6'],
 Orchid:['#271439','#6632ad','#fc96cd'],
 Dusk:['#20205e','#df686e','#ffc781'],
 Carbon:['#101319','#303941','#141b20'],
 Citrus:['#ff5677','#ff8d55','#fff8ab'],
 Polar:['#8aa1fd','#f9e3ff','#a1e5ff']
}
const art=['Cheer','Orbit','Cloud','Okay','Bloom','Medal']
function paint(canvas,id){
 const g=canvas.getContext('2d'),w=canvas.width,h=canvas.height
 if(Object.hasOwn(palettes,id)){
  const grad=g.createLinearGradient(0,h,w,0)
  palettes[id].forEach((v,i)=>grad.addColorStop(i/2,v));g.fillStyle=grad;g.fillRect(0,0,w,h)
  const light=g.createRadialGradient(w*.8,h*.1,0,w*.8,h*.1,w*.6)
  light.addColorStop(0,'#ffffff3a');light.addColorStop(1,'#ffffff00');g.fillStyle=light;g.fillRect(0,0,w,h)
  return
 }
 const r=Math.min(w,h)/110
 g.translate(w/2,h/2);g.scale(r,r);g.lineJoin=g.lineCap='round';g.lineWidth=6
 function circle(x,y,r,color){g.beginPath();g.arc(x,y,r,0,Math.PI*2);g.fillStyle=color;g.fill()}
 function line(color,...points){
  g.beginPath();for(let n=0;n<points.length;n+=2)g.lineTo(points[n],points[n+1])
  g.strokeStyle=color;g.stroke()
 }
 const ink='#241830'
 switch(id){
 case 'Cheer':
  circle(0,0,46,'#fcd34b')
  line(ink,-26,-7,-16,-15,-6,-7);line(ink,6,-7,16,-15,26,-7)
  g.beginPath();g.arc(0,8,22,0,Math.PI);g.fillStyle=ink;g.fill();break
 case 'Orbit':
  g.rotate(-.48);circle(0,0,33,'#bb97f9')
  g.beginPath();g.ellipse(0,0,49,13,0,-.25,Math.PI+.25)
  g.strokeStyle='#f9cbff';g.stroke();circle(42,-19,6,'#ffeba2');circle(-38,-28,3,'#ffeba2');break
 case 'Cloud':
  circle(0,-8,29,'#b9dfff');circle(-28,4,21,'#b9dfff');circle(28,4,21,'#b9dfff')
  g.fillRect(-28,0,56,25);circle(-12,-4,4,ink);circle(12,-4,4,ink)
  g.lineWidth=4;line(ink,-5,7,0,10,5,7);break
 case 'Okay':
  circle(0,0,46,'#53dfab');g.lineWidth=11;line('#153e35',-22,0,-6,16,23,-16);break
 case 'Bloom':
  for(let n=0;n<8;n++){circle(0,-28,18,'#fc8eae');g.rotate(Math.PI/4)}
  circle(0,0,19,'#ffe78f');break
 case 'Medal':
  g.lineWidth=18;line('#ff6377',-23,37,0,0,23,37)
  circle(0,-9,34,'#ffe58a');circle(0,-9,26,'#fcad3c')
  g.lineWidth=7;line('#fff6da',-7,-15,0,-21,0,2);line('#fff6da',-8,2,8,2)
 }
}
async function generate(id){
 if(job)return msg(job)
 const origin=doc
 try{
  job='Creating '+id+'…';msg(job)
  const canvas=document.createElement('canvas')
  const ratio=art.includes(id)?1:projectRatio(),size=art.includes(id)?1024:Math.min(4096,Math.max(1920,...(doc.size||[])))
  canvas.width=Math.max(1,Math.round(size*Math.min(1,ratio)))
  canvas.height=Math.max(1,Math.round(size*Math.min(1,1/ratio)))
  paint(canvas,id)
  const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/png'))
  if(!blob)throw Error('Cannot render image.')
  const file=new File([blob],id+'.png',{type:'image/png'})
  const key=await api('import',file)
  if(origin!==doc)return
  const media=doc.library.find(o=>o.key===key)
  if(!media)await acceptMedia({key,name:file.name,kind:'v',size:file.size,still:true},'bin')
  if(origin!==doc)return
  current=key;query='';filter='all';refreshPanel();msg(id+' is ready in Media.')
 }catch(e){msg(e.message)}finally{job=''}
}
function stock(view){
 const box=section(view,'Local backgrounds & stickers',!doc.library.length)
 note(box,'Click to create a PNG in Media. Place it on an upper track as an overlay or on Video 1 as a background.')
 for(const [icons,names] of [[false,Object.keys(palettes)],[true,art]]){
  const grid=el(box,'div','et-grid'+(icons?' et-icons':''))
  for(const id of names){
   const b=btn(grid,'',()=>generate(id),'Create '+id+'.png')
   const canvas=el(b,'canvas');canvas.width=icons?152:260;canvas.height=icons?96:116;paint(canvas,id)
   if(!icons)el(b,'span','',id)
  }
 }
}
function layouts(view,c){
 if(!c||c.title||c.kind!=='v')return
 const box=section(view,'Layout templates',true)
 note(box,'Apply to the selected video or still. Replace its source later to reuse the layout.')
 const grid=el(box,'div','et-grid')
 const presets={'Full canvas':'full','Top left':'tl','Top right':'tr','Bottom left':'bl','Bottom right':'br'}
 for(const [name,layout] of Object.entries(presets)){
  const button=btn(grid,name,()=>{
   if(c.layout===layout)return
   stop();remember();c.layout=layout;commit();refreshPanel()
  })
  if(c.layout===layout)button.className='et-active'
 }
}
async function scenes(c){
 if(job)return msg(job)
 const before=doc,src=JSON.stringify([c.key,c.start,c.length,c.in])
 try{
  job='Detecting scene changes locally…';msg(job)
  const times=await api('scenes',{key:c.key})
  if(doc!==before||!doc.clips.includes(c)||src!==JSON.stringify([c.key,c.start,c.length,c.in]))return msg('Clip changed during detection. Run again.')
  const added=[],margin=.5/rate()
  const existing=(doc.markers||[]).map(m=>m.time)
  for(const source of times){
   const time=c.start+source-c.in
   if(!Number.isFinite(time)||time<c.start+margin||time>=c.start+c.length-margin||existing.some(t=>Math.abs(t-time)<=margin))continue
   added.push({id:uid(),time,label:'Scene '+(added.length+1)});existing.push(time)
  }
  if(!added.length)return msg('No new scene changes in this clip.')
  remember();doc.markers=[...(doc.markers||[]),...added].sort((a,b)=>a.time-b.time)
  commit();msg('Added '+added.length+' scene markers. Undo removes this batch.')
 }catch(e){msg(e.message)}finally{job=''}
}
function replaceClip(c,m){
 if(!doc.clips.includes(c)||!assets.get(m.key)?.ok||c.title||c.kind!==m.kind)return
 if(!m.still&&m.duration<c.length-.00001)return msg('Use a longer source or trim the selected clip first.')
 stop();remember()
 c.key=m.key;c.in=0;clearPlayers();commit();refreshPanel()
 msg('Replaced the selected source from its beginning. Undo to restore.')
}

globalThis.binPanel=function(panel){
 if(doc.id!==project){query='';filter='all';current='';project=doc.id}
 const c=selected(),view=el(panel,'div','edtype')
 if(c?.kind==='v'&&!c.title&&!assets.get(c.key)?.still&&assets.get(c.key)?.ok){
  btn(view,'Detect scene changes',()=>scenes(c),'Add markers to the selected video without splitting it').className='et-primary'
 }
 const q=field(view,'Search','search',query);q.placeholder='Name, tag, color, 1080p…'
 const type=field(view,'Show','select')
 for(const [k,v] of Object.entries({all:'All media',v:'Video',a:'Audio',still:'Images',used:'On timeline',free:'Unused',missing:'Missing'}))type.add(new Option(v,k))
 type.value=filter
 const list=el(view,'div','et-list'),details=el(view,'div','et-group')
 const tags=m=>doc.mediaTags?.[m.key]||''
 const uses=new Map()
 for(const o of doc.clips)uses.set(o.key,(uses.get(o.key)||0)+1)
 function render(){
  list.replaceChildren();details.replaceChildren()
  const results=doc.library.filter(m=>{
   const kind=m.still?'still':m.kind
   if(![kind,'all',uses.has(m.key)?'used':'free',assets.get(m.key)?.ok?'':'missing'].includes(filter))return false
   const string=(m.name+' '+tags(m)+' '+indexMedia(assets.get(m.key))).toLowerCase()
   return query.toLowerCase().trim().split(/\s+/).every(t=>string.includes(t))
  })
  if(!results.length){note(list,doc.library.length?'No matches.':'Import footage or create an image below.');return}
  const m=results.find(o=>o.key===current)||results.find(o=>o.key===c?.key)||results[0]
  for(const o of results){
   const b=btn(list,'',()=>{current=o.key;render()},o.name)
   if(m===o)b.className='et-active'
   el(b,'time','',!assets.get(o.key)?.ok?'Offline':o.still?'Image':o.kind==='v'?'Video':'Audio')
   el(b,'span','',o.name)
  }
  note(details,m.name+' · '+(m.still?'Image':Number(m.duration||0).toFixed(2)+' s')+' · Used '+(uses.get(m.key)||0)+'×').style.overflowWrap='anywhere'
  note(details,indexMedia(assets.get(m.key)))
  const tag=field(details,'Tags','text',tags(m));tag.placeholder='Gaming, match, intro';tag.maxLength=256
  tag.onchange=()=>{
   if(tags(m)===tag.value.trim())return
   remember();doc.mediaTags??={};doc.mediaTags[m.key]=tag.value.trim();persist()
  }
  tag.onkeydown=e=>{if(e.key==='Enter')tag.blur()}
  if(!assets.get(m.key)?.ok){note(details,'Import the original file again to relink it.');return}
  const actions=row(details)
  btn(actions,'Add clip',()=>append(m),'Add at the playhead on the targeted track')
  if(c&&!c.title&&m.kind===c.kind){
   btn(actions,'Replace clip',()=>replaceClip(c,m),'Keep timing and layout, use this source from its beginning')
   note(details,'Replace starts at source time zero. Timing, layout and effects stay on the selected clip.')
  }
 }
 q.oninput=()=>{query=q.value;render()}
 type.onchange=()=>{filter=type.value;render()}
 render();layouts(view,c);stock(view)
}
})()
