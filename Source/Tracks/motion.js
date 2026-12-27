;(() => {
'use strict'
const axes=['x','y','scale','rotation','opacity']
const defaults={x:0,y:0,scale:100,rotation:0,opacity:100,ease:'linear',enter:'none',exit:'none',combo:'none',inTime:.5,outTime:.5,
  blend:'source-over',mask:'none',mx:50,my:50,mw:85,mh:85,keyColor:'#00ff00',tolerance:24,softness:12,spill:60,
  preset:'none',strength:100,lutMix:100,channel:'all',effectStart:0,effectLength:0}
const clamp=(v,min=0,max=1)=>Math.min(max,Math.max(min,v))
const value=(o,k)=>o?.[k]??defaults[k]??0
const ease=(p,mode)=>mode==='smooth'?p*p*(3-2*p):mode==='in'?p*p:mode==='out'?1-(1-p)**2:mode==='hold'?+(p===1):p
const rgb=color=>[1,3,5].map(i=>parseInt(color.slice(i,i+2),16))
const transform=f=>Object.fromEntries(axes.map(k=>[k,value(f,k)]))
function fxAt(c,t){
  const f=c.fx||{},keys=f.keys
  if(!keys?.length)return transform(f)
  let lo=0,hi=keys.length,at=t-c.start
  while(lo<hi){let mid=(lo+hi)>>1;if(keys[mid].t<=at)lo=mid+1;else hi=mid}
  const a=keys[Math.max(0,lo-1)],b=keys[Math.min(keys.length-1,lo)]
  const p=a===b?0:ease(clamp((at-a.t)/(b.t-a.t)),f.ease)
  return Object.fromEntries(axes.map(k=>{let v=a[k]??value(f,k);return [k,v+((b[k]??value(f,k))-v)*p]}))
}
// Preserve neighboring keys outside the trim so eased curves evaluate identically.
function motionSlice(c,offset,length){
  if(!c.fx)return undefined
  const f=structuredClone(c.fx)
  if(f.deflicker)f.deflicker.offset+=offset
  if(f.keys)for(const k of f.keys)k.t-=offset
  if(f.effectStart||f.effectLength)f.effectStart=(f.effectStart||0)-offset
  return f
}
function hasCanvasFX(){
  const bg=doc.canvas
  return !!(bg && (bg.mode==='image'||bg.mode==='blur'||(bg.color&&bg.color!=='#000000')))
}
function hasVisualFX(c){
  return !!(c.fx&&Object.keys(c.fx).some(k=>k==='keys'?c.fx.keys?.length:!['effectStart','effectLength','ease','inTime','outTime','strength','lutMix'].includes(k)&&c.fx[k]!==value(null,k)))
}
const buffers={}
function buffer(name,w,h,cpu=false){
  let b=buffers[name]??=document.createElement('canvas').getContext('2d',{willReadFrequently:cpu})
  if(b.canvas.width!==w||b.canvas.height!==h){b.canvas.width=w;b.canvas.height=h}
  else b.clearRect(0,0,w,h)
  b.imageSmoothingQuality='high'
  return b
}
function sourceSize(im){return [im.videoWidth||im.naturalWidth||im.width,im.videoHeight||im.naturalHeight||im.height]}
function aspect(im,c){
  const [w,h]=sourceSize(im)
  return assets.get(c?.key)?.ratio||w/h||1
}
function canvasBase(ctx,w,h,layers){
  const bg=doc.canvas||{}
  ctx.fillStyle=bg.color||'#000'
  ctx.fillRect(0,0,w,h)
  const base=bg.mode==='image'?{image:assets.get(bg.image)?.img}:bg.mode==='blur'?layers.find(({c,image})=>image&&!c.title):null
  if(!base?.image||!sourceSize(base.image)[0])return
  const r=aspect(base.image,base.c),blur=bg.mode==='blur'?(bg.blur??28)*h/1080:0
  const W=Math.max(w+blur*4,(h+blur*4)*r)
  ctx.save()
  if(blur)ctx.filter='blur('+blur+'px)'
  ctx.drawImage(base.image,(w-W)/2,(h-W/r)/2,W,W/r)
  ctx.restore()
}
function parseCube(str){
  let n=0,pos=0,table
  for(let line of str.split(/\r?\n/)){
    line=line.split('#')[0].trim()
    if(!line||/^TITLE\b/i.test(line))continue
    const fields=line.split(/\s+/),head=fields[0].toUpperCase()
    if(head==='LUT_3D_SIZE'){
      n=+fields[1]
      if(table||!Number.isInteger(n)||n<2||n>65)throw Error('Choose a 3D cube from 2 to 65 points per axis.')
      table=new Uint8Array(n**3*3)
    }else if(head==='DOMAIN_MIN'||head==='DOMAIN_MAX'){
      if(fields.slice(1).some(x=>+x!==+(head==='DOMAIN_MAX')))throw Error('Only 0–1 domain LUTs are supported.')
    }else{
      if(!table||fields.length!==3||!fields.every(v=>Number.isFinite(+v)))throw Error('Choose a valid 3D .cube file.')
      for(const v of fields)table[pos++]=Math.round(255*clamp(+v))
    }
  }
  if(!table||pos!==table.length)throw Error('The LUT size and sample count differ.')
  let data=''
  for(let i=0;i<table.length;i+=8192)data+=String.fromCharCode(...table.subarray(i,i+8192))
  return {size:n,data:btoa(data)}
}
const lutCache=new WeakMap()
function sampler(lut){
  if(lutCache.has(lut))return lutCache.get(lut)
  let n=lut.size,u=n-1,row=n*3,plane=n*row
  if(!Number.isInteger(n)||n<2||n>65||lut.data?.length!==n**3*4)return null
  const data=Uint8Array.from(atob(lut.data),c=>c.charCodeAt(0))
  function sample(p,x,y,z){
    const a=1-x,b=1-y
    return ((data[p]*a+data[p+3]*x)*b+(data[p+row]*a+data[p+row+3]*x)*y)*(1-z)+
      ((data[p+plane]*a+data[p+plane+3]*x)*b+(data[p+plane+row]*a+data[p+plane+row+3]*x)*y)*z
  }
  function apply(d,i,p){
    let x=d[i]*u/255,y=d[i+1]*u/255,z=d[i+2]*u/255
    let r=Math.min(x|0,u-1),g=Math.min(y|0,u-1),b=Math.min(z|0,u-1)
    let k=3*r+row*g+plane*b
    for(let j=0;j<3;j++)d[i+j]+=(sample(k+j,x-r,y-g,z-b)-d[i+j])*p
  }
  lutCache.set(lut,apply)
  return apply
}
const bands=[0,60,120,180,240,300]
const hslKeys=bands.flatMap(n=>['hue'+n,'hslSat'+n,'hslLight'+n])
const hasHsl=f=>f.hue||f.hslSat||f.hslLight||hslKeys.some(k=>f[k])
function hslBands(f){
  return [...bands,0].map(n=>[(f.hue||0)+(f['hue'+n]||0),(f.hslSat||0)+(f['hslSat'+n]||0),(f.hslLight||0)+(f['hslLight'+n]||0)])
}
function hueMix(d,i,adjust){
  let r=d[i]/255,g=d[i+1]/255,b=d[i+2]/255
  const max=Math.max(r,g,b),min=Math.min(r,g,b),delta=max-min
  if(!delta)return
  let h=(max===r?(g-b)/delta:max===g?(b-r)/delta+2:(r-g)/delta+4)
  if(h<0)h+=6
  const j=Math.min(5,Math.floor(h)),a=adjust[j],adj=adjust[j+1],q=h-j,p=1-q
  h=(h+(a[0]*p+adj[0]*q)/60+6)%6
  let l=(min+max)/2,s=clamp(delta/(1-Math.abs(2*l-1))*(1+(a[1]*p+adj[1]*q)/100))
  l=clamp(l+(a[2]*p+adj[2]*q)/100)
  const c=(1-Math.abs(2*l-1))*s,m=l-c/2
  for(let k=0;k<3;k++){
    const p=(h+6-k*2)%6
    d[i+k]=255*(m+c*clamp(Math.abs(p-3)-1))
  }
}
const tones=['low','mid','high']
function toneTable(f){
  const master=f.curve,table=new Uint8ClampedArray(768)
  for(let k=0;k<3;k++){
    const curve=f['curve'+k],bias=(f.warmth||0)*(.43-k*.43)+(f.tint||0)*(k===1?-.35:.18)
    for(let i=0;i<256;i++){
      let p=i/255,a=(1-p)**2,b=p*p
      let level=i+bias+(f.shadows||0)*a*.75+(f.highlights||0)*b*.75+
        (f.low?.[k]||0)*a+(f.mid?.[k]||0)*(1-a-b)*2+(f.high?.[k]||0)*b
      level=Math.round(clamp(level,0,255))
      level=master?.[level]??level
      table[k*256+i]=curve?.[level]??level
    }
  }
  return table
}
function grade(ctx,w,h,f){
  let lut=f.lut&&doc.luts?.[f.lut],map=lut&&sampler(lut)
  let tone=f.warmth||f.tint||f.highlights||f.shadows||tones.some(k=>f[k])||f.curve||f.curve0||f.curve1||f.curve2
  let selective=hasHsl(f)&&hslBands(f)
  if(!f.chroma&&!tone&&!selective&&!map&&!f.sharpen&&!f.denoise)return
  const frame=ctx.getImageData(0,0,w,h),d=frame.data
  const [kr,kg,kb]=rgb(value(f,'keyColor'))
  const table=tone&&toneTable(f),soft=Math.max(.0001,value(f,'softness')*.01),tol=value(f,'tolerance')*.01
  const spill=value(f,'spill')*.01,mix=value(f,'lutMix')*.01
  for(let i=0;i<d.length;i+=4){
    if(!d[i+3])continue
    if(f.chroma){
      const dr=d[i]-kr,dg=d[i+1]-kg,db=d[i+2]-kb
      const y=.299*dr+.587*dg+.114*db
      let a=clamp((Math.sqrt((dr-y)**2+(db-y)**2)*.003-tol)/soft)
      d[i+3]*=a
      if(!a)continue
      if(spill&&a<1){
        const max=Math.max(kr,kg,kb),idx=kr===max?0:kg===max?1:2
        d[i+idx]-=Math.max(0,d[i+idx]-Math.max(d[i+(idx+1)%3],d[i+(idx+2)%3]))*spill*(1-a)
      }
    }
    if(tone){d[i]=table[d[i]];d[i+1]=table[256+d[i+1]];d[i+2]=table[512+d[i+2]]}
    if(selective)hueMix(d,i,selective)
    if(map)map(d,i,mix)
  }
  if(f.denoise||f.sharpen){
    const original=d.slice(),row=w*4,reduce=(f.denoise||0)/100,sharp=(f.sharpen||0)/50
    for(let y=1;y<h-1;y++)for(let i=y*row+4;i<(y+1)*row-4;i+=4)for(let j=i;j<i+3;j++){
      const diff=original[j]-(original[j-4]+original[j+4]+original[j-row]+original[j+row])*.25
      d[j]+=diff*(sharp-reduce*clamp(1-Math.abs(diff)/40))
    }
  }
  ctx.putImageData(frame,0,0)
}

function mask(ctx,w,h,f){
  if(!f.mask||f.mask==='none')return
  if(f.mask==='polygon'&&!(f.path?.length>=3))return
  let m=buffer('matte',w,h),x=value(f,'mx')*w*.01,y=value(f,'my')*h*.01
  let a=value(f,'mw')*w*.005,b=value(f,'mh')*h*.005
  m.save()
  m.translate(x,y);m.rotate((f.maskAngle||0)*Math.PI/180)
  m.beginPath()
  if(f.mask==='polygon'){
    for(const [u,v] of f.path)m.lineTo((u-.5)*w,(v-.5)*h)
    m.closePath()
  }else if(f.mask==='ellipse')m.ellipse(0,0,a,b,0,0,Math.PI*2)
  else if(f.mask==='diamond'){m.moveTo(0,-b);m.lineTo(a,0);m.lineTo(0,b);m.lineTo(-a,0)}
  else if(f.mask==='linear')m.rect(-2*(w+h),-2*(w+h),2*(w+h),4*(w+h))
  else m.rect(-a,-b,a*2,b*2)
  m.fill();m.restore()
  ctx.save()
  ctx.globalCompositeOperation=f.invert?'destination-out':'destination-in'
  if(f.feather)ctx.filter='blur('+Math.min(w,h)*f.feather*.005+'px)'
  ctx.drawImage(m.canvas,0,0);ctx.restore()
}
function filter(f,unit,active){
  let list=[]
  if(f.brightness||f.exposure)list.push('brightness('+((1+(f.brightness||0)/100)*2**(f.exposure||0))+')')
  if(f.contrast)list.push('contrast('+(1+f.contrast/100)+')')
  if(f.saturation)list.push('saturate('+(1+f.saturation/100)+')')
  const s=value(f,'strength')/100
  switch(f.preset){
    case 'noir':list.push('grayscale('+s+') contrast('+(1+s*.35)+')');break
    case 'gold':list.push('sepia('+s*.6+') saturate('+(1+s*.5)+')');break
    case 'pop':list.push('saturate('+(1+s*.65)+') contrast('+(1+s*.15)+')');break
    case 'fade':list.push('contrast('+(1-.26*s)+') brightness('+(1+.14*s)+')');break
    case 'ice':list.push('sepia('+s*.25+') hue-rotate('+165*s+'deg)');break
  }
  if(active&&f.blur)list.push('blur('+f.blur*unit+'px)')
  return list.join(' ')||'none'
}
function distort(ctx,w,h,f,t){
  const out=buffer('warp',w,h),step=Math.max(1,Math.round(h/320)),seed=Math.floor(t*16)
  for(let y=0;y<h;y+=step){
    const band=Math.floor(y*32/h)
    let dx=Math.sin(t*4+y/h*12)*(f.wave||0)*.001*w
    const r=Math.sin(71*band+seed*232)
    if(f.glitch&&Math.abs(r)>.86)dx+=r*f.glitch*.0014*w
    out.drawImage(ctx.canvas,0,y,w,step,dx,y,w,step)
  }
  return out
}
function paintEffects(ctx,w,h,f,t){
  if(f.light){
    ctx.save()
    ctx.globalCompositeOperation='source-atop'
    const x=((t*.55)%1*1.6-.3)*w
    const grad=ctx.createLinearGradient(x-w*.25,0,x+w*.25,h*.08)
    grad.addColorStop(0,'#ffffff00');grad.addColorStop(.5,'rgba(255,249,218,'+f.light*.01+')');grad.addColorStop(1,'#ffffff00')
    ctx.fillStyle=grad;ctx.fillRect(0,0,w,h);ctx.restore()
  }
  if(f.vignette){
    ctx.save();ctx.globalCompositeOperation='source-atop'
    const grad=ctx.createRadialGradient(w/2,h/2,0,w/2,h/2,Math.hypot(w,h)/2)
    grad.addColorStop(.33,'#0000');grad.addColorStop(1,'rgba(0,0,0,'+f.vignette*.01+')')
    ctx.fillStyle=grad;ctx.fillRect(0,0,w,h);ctx.restore()
  }
}
function animate(c,t,w,h,f,active){
  let v=fxAt(c,t),dt=t-c.start,p=clamp(dt/c.length)
  let dx=v.x*.01*w,dy=v.y*.01*h,s=v.scale*.01,a=v.opacity*.01,r=v.rotation,from=0,to=1
  if(active&&f.shake){
    dx+=Math.sin(dt*48)*w*f.shake*.0004
    dy+=Math.cos(dt*73)*h*f.shake*.0005
  }
  if(f.combo==='push')s*=1+p*.2
  if(f.combo==='pull')s*=1.2-p*.2
  if(f.combo==='float')dy+=h*.035*Math.sin(dt*3)
  if(f.combo==='pulse')s*=1+Math.sin(dt*6)*.055
  for(const exit of [false,true]){
    const mode=exit?f.exit:f.enter
    if(!mode||mode==='none')continue
    const remain=exit?c.length-dt:dt
    const progress=clamp(remain/Math.min(c.length,value(f,exit?'outTime':'inTime')))
    const q=1-ease(progress,'smooth')
    if(!q)continue
    if(mode==='fade')a*=1-q
    if(mode==='slide')dx+=(exit?1:-1)*w*q
    if(mode==='rise')dy+=(exit?-1:1)*h*q
    if(mode==='wipe'){if(exit)from=q;else to=1-q}
    if(mode==='spin'){r+=(exit?1:-1)*q*180;s*=1-q}
    if(mode==='zoom'){s*=1+.6*q;a*=1-q}
    if(mode==='bounce'){s*=1-q+Math.sin(q*Math.PI*2)*.36;a*=clamp((1-q)*5)}
  }
  return {dx,dy,s,a,r:r*Math.PI/180,from,to}
}
function drawLayer(ctx,w,h,t,c,image){
  const f=c.fx||{},layout=c.layout||'full',pip=layout!=='full'
  const [iw,ih]=sourceSize(image)
  if(!iw||!ih||image.readyState<2)return
  const ratio=c.title?w/h:aspect(image,c),W=Math.min(w,h*ratio)*(pip?.34:1),H=W/ratio
  const x=pip?(layout.endsWith('r')?.79:.21)*w:w*.5,y=pip?(layout.startsWith('b')?.79:.21)*h:h*.5
  const dt=t-c.start-(f.effectStart||0),active=dt>=0&&(!f.effectLength||dt<f.effectLength)
  const v=animate(c,t,w,h,f,active)
  if(v.a<=0||v.s<=0)return
  let source=image
  if(f.chroma||f.warmth||f.tint||f.highlights||f.shadows||tones.some(k=>f[k])||f.curve||f.curve0||f.curve1||f.curve2||
    hasHsl(f)||f.lut||f.sharpen||f.denoise||f.mask&&f.mask!=='none'||active&&(f.wave||f.glitch||f.light||f.vignette)){
    const sw=Math.max(1,Math.round(Math.min(W*Math.max(1,v.s),Math.max(iw,W),w*2)))
    const sh=Math.max(1,Math.round(Math.min(sw/ratio,h*2)))
    let b=buffer('grade',sw,sh,true)
    b.drawImage(image,0,0,sw,sh)
    grade(b,sw,sh,f)
    if(active){
      if(f.wave||f.glitch)b=distort(b,sw,sh,f,dt)
      paintEffects(b,sw,sh,f,dt)
    }
    mask(b,sw,sh,f)
    source=b.canvas
  }
  const blur=active&&f.motionBlur?6:1
  let style=filter(f,h/1080,active)
  const df=f.deflicker
  if(df?.samples?.length){
    const gain=df.samples[clamp(Math.floor((t-c.start+df.offset)*df.fps+.00001),0,df.samples.length-1)]
    style='brightness('+gain+') '+(style==='none'?'':style)
  }
  for(let j=blur-1;j>=0;j--){
    const m=j?animate(c,Math.max(c.start,t-j*.0002*f.motionBlur),w,h,f,active):v
    ctx.save()
    ctx.translate(x+m.dx,y+m.dy);ctx.rotate(m.r);ctx.scale(m.s*(f.flipX?-1:1),m.s*(f.flipY?-1:1))
    if(f.left||f.right||f.top||f.bottom||m.from||m.to<1){
      const l=Math.max((f.left||0)/100,m.from),r=Math.min(1-(f.right||0)/100,m.to)
      ctx.beginPath()
      ctx.rect(W*(l-.5),H*((f.top||0)/100-.5),W*Math.max(0,r-l),H*Math.max(0,1-((f.top||0)+(f.bottom||0))/100))
      ctx.clip()
    }
    ctx.globalCompositeOperation=f.blend||'source-over'
    ctx.globalAlpha=clamp(m.a)*(j?.14:1)
    ctx.filter=style
    ctx.drawImage(source,-W/2,-H/2,W,H)
    if(!j&&active&&f.glow){
      ctx.globalCompositeOperation='screen'
      ctx.globalAlpha=clamp(m.a*f.glow/100)
      ctx.filter='blur('+Math.max(1,h/48)+'px) brightness(1.5)'
      ctx.drawImage(source,-W/2,-H/2,W,H)
    }
    ctx.restore()
  }
}
function drawComposition(ctx,w,h,t,layers){
  ctx.save()
  try{
    ctx.setTransform(1,0,0,1,0,0)
    ctx.globalAlpha=1;ctx.globalCompositeOperation='source-over';ctx.filter='none'
    ctx.imageSmoothingQuality='high'
    canvasBase(ctx,w,h,layers)
    for(const {c,image} of layers)if(image)drawLayer(ctx,w,h,t,c,image)
  }finally{ctx.restore()}
}

function persistChange(){
  if(typeof controls==='function')controls()
  persist()
}
let syncPanel=null
function motionTick(){syncPanel?.()}
const sections=new Map()
function el(parent,tag,cls,label){
  const node=document.createElement(tag)
  if(cls)node.className=cls
  if(label!=null)node.textContent=label
  parent.append(node)
  return node
}
function action(parent,label,fn,hint=''){
  const btn=el(parent,'button','egfxBtn',label)
  btn.type='button';btn.title=hint||label;btn.onclick=fn
  return btn
}
function palette(parent,choices,current,onChange){
  const select=el(parent,'select','egfxSelect')
  for(const [v,label] of Object.entries(choices)){
    const option=el(select,'option','',label)
    option.value=v
  }
  select.value=current
  select.onchange=()=>onChange(select.value)
  return select
}
function section(root,tab,label,open=false){
  const group=el(root,'details','egfxGroup')
  const key=tab+label
  group.open=sections.get(key)??open
  group.ontoggle=()=>sections.set(key,group.open)
  el(group,'summary','',label)
  return el(group,'div','egfxControls')
}
function touchKey(f,time){
  const keys=f.keys??=[]
  let k=keys.find(key=>Math.abs(key.t-time)<.45/rate())
  if(!k){
    k={...fxAt({fx:f,start:0},time),t:time}
    keys.push(k);keys.sort((a,b)=>a.t-b.t)
  }
  return k
}


function pinKeys(c,target,samples,fps){
  const ratio=assets.get(c.key).ratio/projectRatio()
  const pip=c.layout&&c.layout!=='full'
  const w=Math.min(1,ratio)*(pip?.34:1),h=Math.min(1,1/ratio)*(pip?.34:1)
  const originX=pip?(c.layout.endsWith('r')?.29:-.29):0,originY=pip?(c.layout.startsWith('b')?.29:-.29):0
  const keys=[]
  for(let i=0;i<samples.length;i++){
    const time=c.start+i/fps,t=time-target.start
    if(t<0||t>=target.length)continue
    const [px,py]=samples[i]
    const v=fxAt(c,time),angle=v.rotation*Math.PI/180
    const dx=(px-.5)*w*v.scale*(c.fx?.flipX?-1:1),dy=(py-.5)*h*v.scale*(c.fx?.flipY?-1:1)
    keys.push({...fxAt(target,time),t,
      x:originX*100+v.x+dx*Math.cos(angle)-dy*Math.sin(angle)/projectRatio(),
      y:originY*100+v.y+dx*Math.sin(angle)*projectRatio()+dy*Math.cos(angle)})
  }
  if(!keys.length)throw Error('Overlap the layer with the video by at least 0.1 seconds.')
  return keys
}
function polygonEditor(box,c,update){
  const a=assets.get(c.key)
  const canvas=el(box,'canvas','egfxPath')
  const g=canvas.getContext('2d')
  const ratio=clamp(a?.ratio||projectRatio(),.4,3)
  const w=canvas.width=640,h=canvas.height=Math.round(w/ratio)
  const still=document.createElement('canvas')
  still.width=w;still.height=h
  const pts=structuredClone(c.fx?.path||[])
  const bar=el(box,'div','egfxTrackActions')
  const back=action(bar,'Undo point',()=>{pts.pop();paint()})
  const clear=action(bar,'Clear',()=>{pts.length=0;paint()})
  const apply=action(bar,'Apply',()=>update(()=>{c.fx.path=pts}))
  el(box,'p','egfxNote','Click around the subject or drag to trace. Apply to close the shape. Move to a visible frame to refresh the guide.')
  function grab(){
    const image=a?.img||players.get(c.id)
    if(image&&!(image.readyState<2)&&sourceSize(image)[0])still.getContext('2d').drawImage(image,0,0,w,h)
    paint()
  }
  function paint(){
    g.clearRect(0,0,w,h);g.drawImage(still,0,0)
    back.disabled=clear.disabled=!pts.length;apply.disabled=pts.length<3
    g.fillStyle='#79edd137';g.strokeStyle='#79edd1';g.lineWidth=4;g.beginPath()
    for(const [x,y] of pts)g.lineTo(x*w,y*h)
    g.closePath();g.fill();g.stroke()
    g.fillStyle='#fff'
    for(const [x,y] of pts)g.fillRect(x*w-3,y*h-3,6,6)
  }
  function add(e){
    const bounds=canvas.getBoundingClientRect()
    const x=clamp((e.clientX-bounds.left)/bounds.width),y=clamp((e.clientY-bounds.top)/bounds.height)
    const prev=pts.at(-1)
    if(pts.length<512&&(!prev||Math.hypot(prev[0]-x,prev[1]-y)>.012))pts.push([x,y])
    paint()
  }
  canvas.onpointerdown=e=>{if(!e.button){canvas.setPointerCapture(e.pointerId);add(e)}}
  canvas.onpointermove=e=>{if(canvas.hasPointerCapture(e.pointerId))add(e)}
  action(box,'Refresh frame guide',grab)
  grab()
}

function analyzeControls(c,box,update,deflicker){
  const a=assets.get(c.key)
  if(c.title||a?.img||a?.still||!a?.ratio)return
  if(c.length>120){el(box,'p','egfxNote','Split clips longer than two minutes before analysis.');return}
  if(!deflicker){
    el(box,'p','egfxNote','Auto uses movement to crop the frame. Track a point to center it or attach an upper layer. Analysis replaces the target’s transform keys and uses full layout.')
  }
  let destination=''
  const upper=doc.clips.filter(o=>o.kind==='v'&&o.track>c.track&&o.start<c.start+c.length&&o.start+o.length>c.start)
  if(!deflicker&&upper.length){
    const row=el(box,'div','egfxLine')
    el(row,'span','','Point target')
    const select=palette(row,{'':'Center source',...Object.fromEntries(upper.map(o=>[o.id,'V'+o.track+' · '+(assets.get(o.key)?.name||'Overlay')+' @ '+o.start.toFixed(1)+'s']))},'',v=>destination=v)
    select.setAttribute('aria-label','Point target')
    el(box,'p','egfxNote','Upper targets keep their scale. Adjust size first. Auto reframe always affects the source.')
  }
  const preview=el(box,'div','egfxTracker')
  preview.hidden=true
  const image=el(preview,'img')
  const marker=el(preview,'span','egfxMark')
  const options=el(box,'div','egfxTrackActions')
  const status=el(box,'p','egfxNote')
  let x=.5,y=.5
  const anchor=(u,v)=>{
    x=u;y=v;marker.style.left=u*100+'%';marker.style.top=v*100+'%'
  }
  anchor(x,y)
  preview.onclick=e=>{
    const r=preview.getBoundingClientRect()
    anchor(clamp((e.clientX-r.left)/r.width),clamp((e.clientY-r.top)/r.height))
  }
  const job=async(mode)=>{
    const target=mode==='point'&&upper.find(o=>o.id===destination)
    const targetBefore=JSON.stringify(target)
    const before=JSON.stringify(c)
    for(const btn of options.children)btn.disabled=true
    try{
      status.textContent='Analyzing local clip…'
      let result=await api('track',{mode,key:c.key,in:c.in,length:c.length,x,y,fps:a.fps||rate()})
      if(selected()!==c||before!==JSON.stringify(c)||!box.isConnected){
        msg('Clip or panel changed. Analysis discarded.');return
      }
      if(mode==='frame'){
        image.src='data:image/jpeg;base64,'+result
        preview.hidden=false
        pick.textContent='Track point'
        status.textContent='Select a high-contrast detail in the first frame, then track it.'
        return
      }
      let {samples,fps,missed}=result
      if(mode==='deflicker'){
        update(()=>{(c.fx??={}).deflicker={samples,fps,offset:0}})
        msg('Luminance correction applied to '+samples.length+' samples.')
        return
      }
      if(target){
        if(!doc.clips.includes(target)||JSON.stringify(target)!==targetBefore)throw Error('The target layer changed. Track again.')
        const keys=pinKeys(c,target,samples,fps)
        update(()=>{target.layout='full';target.fx={...target.fx,keys,ease:'linear'}})
        msg('Attached layer with '+keys.length+' transform keys.'+(missed?' Held position for '+missed+' samples.':''))
        return
      }
      const ratio=a.ratio/projectRatio(),zoom=Math.max(ratio,1/ratio)*(mode==='point'?1.22:Math.abs(ratio-1)<.02?1.1:1)
      const w=Math.min(1,ratio)*zoom,h=Math.min(1,1/ratio)*zoom
      const keys=samples.map(([px,py],i)=>({
        t:i/fps,scale:zoom*100,opacity:value(c.fx,'opacity'),rotation:0,
        x:clamp((.5-px)*w*100,-50*(w-1),50*(w-1)),
        y:clamp((.5-py)*h*100,-50*(h-1),50*(h-1))
      }))
      update(()=>{
        c.layout='full';c.fx={...c.fx,keys,ease:'linear'}
      })
      msg('Added '+keys.length+' transform keys.'+(missed?' Held last position on '+missed+' uncertain samples.':''))
    }catch(err){status.textContent=err.message}
    finally{for(const btn of options.children)btn.disabled=false}
  }
  let pick
  if(deflicker){
    if(c.fx?.deflicker)action(options,'Remove deflicker',()=>update(()=>delete c.fx.deflicker))
    else action(options,'Analyze flicker',()=>job('deflicker'))
    status.textContent='Smooths rapid brightness changes. Review flashes and cuts after analysis.'
  }else{
    action(options,'Auto reframe',()=>job('auto'))
    pick=action(options,'Pick point',()=>job(preview.hidden?'frame':'point'))
    status.textContent='Framing stays inside source edges. Analyze short, steady shots for best results.'
  }
}

function motionPanel(panel,tab){
  syncPanel=null
  const c=selected(),valid=c&&c.kind!=='a'
  const root=el(panel,'div','egfx')
  let box,bg=false
  const group=(label,open)=>box=section(root,tab,label,open)
  const note=label=>el(box,'p','egfxNote',label)
  const line=()=>el(box,'div','egfxLine')
  const button=(label,fn)=>action(box,label,fn)
  const current=()=>bg?doc.canvas||{}:c.fx||{}
  const target=()=>bg?(doc.canvas??={}):(c.fx??={})
  const at=()=>clamp(doc.time-c.start,0,c.length)
  const update=(callback)=>{
    remember();callback();commit();refreshPanel();refreshPreview()
  }
  const set=(k,v)=>{
    const f=['color','image','blur','mode'].includes(k)&&tab==='Layers'?(doc.canvas??={}):target()
    if(!bg&&axes.includes(k)&&f.keys?.length)touchKey(f,at())[k]=v
    else f[k]=v
  }
  const choice=(label,k,choices,fallback)=>{
    const row=line()
    el(row,'span','',label)
    const input=palette(row,choices,current()[k]??fallback??value(current(),k),v=>update(()=>set(k,v)))
    input.setAttribute('aria-label',label)
    return input
  }
  function color(label,k,fallback){
    let row=line()
    el(row,'span','',label)
    const chip=el(row,'input','egfxColor')
    chip.type='color';chip.value=current()[k]??fallback;chip.setAttribute('aria-label',label)
    let edited=false
    chip.oninput=()=>{if(!edited)remember();edited=true;set(k,chip.value);refreshPreview()}
    chip.onchange=()=>{if(edited){persistChange();edited=false}}
  }
  function flag(label,k){
    const btn=button(label,()=>update(()=>set(k,!current()[k])))
    btn.setAttribute('aria-pressed',!!current()[k])
    return btn
  }
  const live=[]
  function slider(label,k,min,max,step=1,fallback=value(null,k)){
    const row=el(box,'div','egfxSlider')
    const title=el(row,'span','',label)
    title.title='Double-click to reset '+label
    title.ondblclick=()=>update(()=>set(k,fallback))
    const range=el(row,'input','egfxRange'),field=el(row,'input','egfxNumber')
    range.type='range';field.type='number'
    for(const input of [range,field]){
      input.min=min;input.max=max;input.step=step
      input.setAttribute('aria-label',label+(input===field?' value':''))
    }
    const display=n=>{
      field.value=Number(n.toFixed(3));range.value=n
      range.style.setProperty('--pct',clamp((n-min)/(max-min))*100+'%')
    }
    const model=current, isCanvas=bg, animated=!bg&&axes.includes(k)
    const read=()=>animated?fxAt(c,c.start+at())[k]:(isCanvas?doc.canvas:model())?.[k]??fallback
    display(read())
    let editing=false
    range.oninput=()=>{
      if(!editing)remember()
      editing=true;const n=+range.value
      display(n);set(k,n);refreshPreview()
    }
    range.onchange=()=>{
      if(!editing)return
      editing=false;persistChange();motionTick()
    }
    field.onchange=()=>{
      let n=field.value===''?read():clamp(+field.value,min,max)
      if(read()!==n){remember();set(k,n);refreshPreview();persistChange()}
      display(n);motionTick()
    }
    field.onkeydown=e=>{if(e.key==='Enter')field.blur();if(e.key==='Escape'){display(read());field.blur()}}
    if(animated)live.push(v=>{if(!editing&&document.activeElement!==field)display(v[k])})
  }
  const reset=keys=>button('Reset '+tab.toLowerCase(),()=>update(()=>{
    if(!c.fx)return
    for(const k of keys.split(' '))delete c.fx[k]
  }))
  if(tab==='Layers'){
    bg=true
    group('Project canvas',!valid)
    const mode=doc.canvas?.mode||'color'
    choice('Fill','mode',{color:'Solid color',blur:'Blur first layer',image:'Cover image'},'color')
    color('Base color','color','#000000')
    if(mode==='blur')slider('Blur','blur',1,100,1,28)
    if(mode==='image'){
      const images=Object.fromEntries(doc.library.filter(a=>assets.get(a.key)?.img).map(a=>[a.key,a.name]))
      choice('Image','image',{'':'Select an image',...images},'')
      if(!images[doc.canvas?.image])note('Import a still image and select it here. The base color fills uncovered areas.')
    }
    bg=false
  }
  if(!valid){el(root,'p','egfxNote','Select a visual clip on the timeline to edit its '+tab.toLowerCase()+'.');return}
  if(tab==='Motion'){
    group('Transform',true)
    const bar=el(box,'div','egfxKeys')
    const keys=()=>c.fx?.keys||[]
    const near=()=>keys().find(k=>Math.abs(k.t-at())<.45/rate())
    const visible=()=>keys().filter(k=>k.t>=0&&k.t<=c.length)
    const jump=n=>seek(c.start+n)
    const prev=action(bar,'‹',()=>jump(visible().findLast(k=>k.t<at()-.45/rate()).t),'Previous keyframe')
    const add=action(bar,'◇ Keyframe',()=>update(()=>{
      const f=target(),k=near()
      if(!k)touchKey(f,at())
      else {
        f.keys.splice(f.keys.indexOf(k),1)
        if(!f.keys.length)Object.assign(f,transform(k))
      }
    }),'Add or remove a transform keyframe at the playhead')
    const next=action(bar,'›',()=>jump(visible().find(k=>k.t>at()+.45/rate()).t),'Next keyframe')
    const count=el(bar,'span','egfxCount')
    const strip=el(box,'canvas','egfxStrip')
    strip.width=580;strip.height=40
    strip.title='Click a keyframe to seek. Double-click an empty position to add one.'
    const pen=strip.getContext('2d')
    const hit=e=>{
      const b=strip.getBoundingClientRect(),t=clamp((e.clientX-b.left)/b.width)*c.length
      let best=5*c.length/b.width,node
      for(const k of visible())if(Math.abs(k.t-t)<best){best=Math.abs(k.t-t);node=k}
      return {node,t}
    }
    strip.onclick=e=>{const {node,t}=hit(e);jump(node?.t??t)}
    strip.ondblclick=e=>{const {node,t}=hit(e);if(!node)update(()=>touchKey(target(),t))}
    const sync=()=>{
      if(!root.isConnected||selected()!==c)return
      const active=near(),list=visible(),t=at()
      add.textContent=active?'◆ Remove':'◇ Keyframe'
      add.setAttribute('aria-pressed',!!active)
      add.disabled=doc.time<c.start||doc.time>c.start+c.length
      prev.disabled=!list.some(k=>k.t<t-.45/rate())
      next.disabled=!list.some(k=>k.t>t+.45/rate())
      count.textContent=list.length+(list.length===1?' key':' keys')
      strip.hidden=!keys().length
      if(!strip.hidden){
        pen.clearRect(0,0,580,40)
        pen.fillStyle='#363c44';pen.fillRect(0,19,580,2)
        for(const k of list){
          const x=clamp(k.t/c.length*580,8,572)
          pen.fillStyle=k===active?'#79edd1':'#909aa7'
          pen.beginPath();pen.moveTo(x,12);pen.lineTo(x+8,20);pen.lineTo(x,28);pen.lineTo(x-8,20);pen.fill()
        }
        pen.fillStyle='#fff';pen.fillRect(clamp(t/c.length*580,0,577),0,3,40)
      }
      let v=fxAt(c,c.start+t)
      live.forEach(fn=>fn(v))
    }
    syncPanel=sync
    slider('X %','x',-200,200,.1);slider('Y %','y',-200,200,.1)
    slider('Scale %','scale',0,500,.1);slider('Rotate °','rotation',-720,720,.1);slider('Opacity %','opacity',0,100)
    if(keys().length){
      choice('Easing','ease',{linear:'Linear',smooth:'Ease both',in:'Ease in',out:'Ease out',hold:'Hold'})
      button('Clear keyframes',()=>update(()=>{Object.assign(c.fx,fxAt(c,c.start+at()));delete c.fx.keys}))
    }
    const flips=line()
    for(const [name,k] of [['Mirror X','flipX'],['Mirror Y','flipY']])flips.append(flag(name,k))
    sync()
    if(!c.title&&!assets.get(c.key)?.img&&assets.get(c.key)?.ratio){group('Tracking & auto reframe');analyzeControls(c,box,update,false)}
    group('Crop')
    for(const key of ['left','right','top','bottom'])slider(key[0].toUpperCase()+key.slice(1)+' %',key,0,99,.1)
    group('Animation & transitions',true)
    let choices={none:'None',fade:'Fade',wipe:'Wipe',slide:'Slide',rise:'Rise',spin:'Spin',zoom:'Zoom',bounce:'Bounce'}
    choice('In','enter',choices)
    if(value(c.fx,'enter')!=='none')slider('In · sec','inTime',.01,Math.max(.5,c.length),.01)
    choice('Out','exit',choices)
    if(value(c.fx,'exit')!=='none')slider('Out · sec','outTime',.01,Math.max(.5,c.length),.01)
    choice('Combo','combo',{none:'None',push:'Push in',pull:'Pull back',pulse:'Pulse',float:'Float'})
    note('Overlap two tracks and animate the upper clip for a transition.')
    box=root
    reset('x y rotation scale opacity keys ease flipX flipY left right top bottom enter exit combo inTime outTime')
  }
  if(tab==='Layers'){
    group('Compositing',true)
    choice('Blend','blend',{'source-over':'Normal',multiply:'Multiply',screen:'Screen',overlay:'Overlay',darken:'Darken',lighten:'Lighten','color-dodge':'Color dodge','color-burn':'Color burn','hard-light':'Hard light','soft-light':'Soft light',difference:'Difference',exclusion:'Exclusion',hue:'Hue',saturation:'Saturation',color:'Color',luminosity:'Luminosity'})
    slider('Opacity %','opacity',0,100)
    syncPanel=()=>{if(root.isConnected&&selected()===c)live.forEach(fn=>fn(fxAt(c,c.start+at())))}
    group('Mask',true)
    choice('Shape','mask',{none:'None',ellipse:'Ellipse',rect:'Rectangle',diamond:'Diamond',linear:'Linear',polygon:'Custom cutout'})
    if(value(c.fx,'mask')!=='none'){
      if(c.fx.mask==='polygon')polygonEditor(box,c,update)
      slider('Center X','mx',0,100,.1);slider('Center Y','my',0,100,.1)
      if(!['linear','polygon'].includes(c.fx.mask)){slider('Width %','mw',1,200);slider('Height %','mh',1,200)}
      slider('Angle °','maskAngle',-180,180)
      slider('Feather','feather',0,100)
      flag('Invert mask','invert')
    }
    group('Chroma key',true)
    flag('Remove key color','chroma')
    if(c.fx?.chroma){
      color('Key color','keyColor',defaults.keyColor)
      slider('Tolerance','tolerance',0,100);slider('Softness','softness',0,100);slider('Spill','spill',0,100)
    }
    box=root
    reset('blend mask path mx my mw mh maskAngle feather invert chroma keyColor tolerance softness spill')
  }
  if(tab==='Effects'){
    group('Effect timing',true)
    slider('Start · sec','effectStart',0,c.length,.01)
    slider('Length · sec','effectLength',0,c.length,.01)
    note('A length of 0 runs through the end of the clip.')
    group('Movement',true)
    slider('Shake','shake',0,100);slider('Wave','wave',0,100);slider('Glitch','glitch',0,100);slider('Motion trail','motionBlur',0,100)
    group('Light & focus',true)
    slider('Blur','blur',0,64,.1);slider('Glow','glow',0,100);slider('Light sweep','light',0,100);slider('Vignette','vignette',0,100)
    box=root
    reset('effectStart effectLength shake wave glitch motionBlur blur glow light vignette')
  }

  if(tab==='Color'){
    group('Adjust',true)
    slider('Exposure','exposure',-3,3,.05)
    for(const key of ['brightness','contrast','saturation','warmth','tint','highlights','shadows'])slider(key[0].toUpperCase()+key.slice(1),key,-100,100)
    group('Looks & LUTs',true)
    choice('Look','preset',{none:'Original',noir:'Noir',gold:'Amber',ice:'Ice',fade:'Matte',pop:'Vivid'})
    if(value(c.fx,'preset')!=='none')slider('Intensity','strength',0,100)
    const luts=Object.entries(doc.luts||{})
    if(luts.length)choice('3D LUT','lut',{'':'None',...Object.fromEntries(luts.map(([id,lut])=>[id,lut.name]))},'')
    if(c.fx?.lut)slider('Mix %','lutMix',0,100)
    const input=el(box,'input','egfxFile')
    input.type='file';input.accept='.cube'
    input.onchange=async()=>{
      const file=input.files?.[0]
      if(!file)return
      try{
        if(file.size>20*1024*1024)throw Error('Choose a .cube file smaller than 20 MB.')
        const lut=parseCube(await file.text())
        if(selected()!==c)return
        let id=luts.find(([k,item])=>item.data===lut.data)?.[0]
        if(!id&&luts.reduce((s,[k,item])=>s+item.data.length,lut.data.length)>4400000)throw Error('LUT storage is full. Remove unused LUTs.')
        update(()=>{
          if(!id){
            id=crypto.randomUUID()
            doc.luts??={}
            doc.luts[id]={...lut,name:file.name}
          }
          target().lut=id
        })
      }catch(error){msg(error.message)}
      input.value=''
    }
    button('Import .cube LUT',()=>input.click())
    const unused=luts.filter(([id])=>!doc.clips.some(cl=>cl.fx?.lut===id))
    if(unused.length)button('Remove unused LUTs ('+unused.length+')',()=>update(()=>unused.forEach(([id])=>delete doc.luts[id])))
    group('Color wheels')
    const wheels=el(box,'div','egfxWheels')
    tones.forEach((k,i)=>{
      const wrap=el(wheels,'div','egfxWheelWrap')
      const pad=el(wrap,'div','egfxWheel'),dot=el(pad,'span','egfxDot')
      const title=['Shadows','Midtones','Highlights'][i]
      pad.tabIndex=0;pad.title=title+' · drag or use arrow keys'
      pad.setAttribute('aria-label',pad.title)
      const draw=()=>{
        const [r,g,b]=c.fx?.[k]||[0,0,0]
        const x=(2*r-g-b)/3,y=(g-b)/Math.sqrt(3)
        dot.style.left=(50+y)+'%';dot.style.top=(50-x)+'%'
      }
      function move(x,y){
        const scale=Math.max(1,Math.hypot(x,y)/50)
        x/=scale;y/=scale
        target()[k]=[x,-x*.5+y*.8660254,-x*.5-y*.8660254]
        draw();refreshPreview()
      }
      pad.onkeydown=e=>{
        if(!e.key.startsWith('Arrow'))return
        e.preventDefault();e.stopPropagation()
        remember();move(50-parseFloat(dot.style.top)+((e.key==='ArrowUp')-(e.key==='ArrowDown')),parseFloat(dot.style.left)-50+((e.key==='ArrowRight')-(e.key==='ArrowLeft')));persistChange()
      }
      draw()
      gesture(pad,(u,v)=>move((.5-v)*100,(u-.5)*100))
      action(wrap,title,()=>update(()=>delete target()[k]),'Reset '+title.toLowerCase())
    })
    group('Tone curves')
    let channel='curve'
    const curves=el(box,'div','egfxCurves')
    const chart=el(box,'canvas','egfxChart');chart.width=512;chart.height=280
    const pen=chart.getContext('2d')
    const identity=()=>Array.from({length:256},(_,i)=>i)
    const drawCurve=()=>{
      pen.clearRect(0,0,512,280);pen.lineWidth=3;pen.strokeStyle={curve:'#edf0f5',curve0:'#ff7e8f',curve1:'#79edd1',curve2:'#89acff'}[channel]
      pen.beginPath()
      ;(c.fx?.[channel]||identity()).forEach((n,i)=>pen.lineTo(i*2+1,278-n*276/255))
      pen.stroke()
      Array.from(curves.children).forEach((btn,i)=>btn.setAttribute('aria-pressed',channel===['curve','curve0','curve1','curve2'][i]))
    }
    ;['RGB','R','G','B'].forEach((name,i)=>action(curves,name,()=>{channel=['curve','curve0','curve1','curve2'][i];drawCurve()}))
    drawCurve()
    let lastX,lastY
    gesture(chart,(u,v,first)=>{
      let curve=target()[channel]??=identity()
      let x=Math.round(u*255),y=Math.round((1-v)*255)
      if(!first&&x!==lastX){
        for(let i=Math.min(lastX,x);i<=Math.max(lastX,x);i++)curve[i]=Math.round(lastY+(y-lastY)*(i-lastX)/(x-lastX))
      }
      curve[x]=y;lastX=x;lastY=y;drawCurve();refreshPreview()
    })
    note('Draw the tone response from shadows to highlights.')
    button('Reset curve',()=>{remember();delete target()[channel];drawCurve();refreshPreview();persistChange()})
    group('HSL')
    choice('Range','channel',{all:'All colors',0:'Reds',60:'Yellows',120:'Greens',180:'Cyans',240:'Blues',300:'Magentas'})
    const band=value(c.fx,'channel')==='all'?'':c.fx.channel
    slider('Hue °','hue'+band,-180,180);slider('Saturation','hslSat'+band,-100,100);slider('Lightness','hslLight'+band,-100,100)
    note('Adjust each color range independently. All colors adds a global correction.')
    group('Detail')
    slider('Sharpen','sharpen',0,100);slider('Denoise','denoise',0,100)
    analyzeControls(c,box,update,true)
    box=root
    reset('deflicker exposure brightness contrast saturation warmth tint highlights shadows preset strength lut lutMix low mid high curve curve0 curve1 curve2 channel hue hslSat hslLight sharpen denoise '+hslKeys.join(' '))
  }
}
function gesture(node,draw){
  const sample=(e,first)=>{
    let r=node.getBoundingClientRect()
    draw(clamp((e.clientX-r.left)/r.width),clamp((e.clientY-r.top)/r.height),first)
  }
  node.onpointerdown=e=>{
    if(e.button!==0)return
    e.preventDefault();remember();node.setPointerCapture(e.pointerId);sample(e,true)
  }
  node.onpointermove=e=>{if(node.hasPointerCapture(e.pointerId))sample(e,false)}
  node.onlostpointercapture=()=>persistChange()
}
Object.assign(window,{drawComposition,fxAt,hasVisualFX,hasCanvasFX,motionPanel,motionTick,motionSlice})
})();
