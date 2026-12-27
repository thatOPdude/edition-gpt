// Transitions are attached to the incoming edit, never to an absolute time.
const cutStyles={fade:'Dissolve',wipe:'Wipe',slide:'Slide',rise:'Rise',spin:'Spin',zoom:'Zoom'}
function neighbor(c,dir){
 if(c?.kind!=='v'||c.title)return
 return doc.clips.find(o=>o.kind==='v'&&!o.title&&o!==c&&o.track===c.track&&Math.abs(dir<0?end(o)-c.start:end(c)-o.start)<.00001)
}
function joined(c){
 if(!c?.join||!cutStyles[c.join.style])return null
 let prior=neighbor(c,-1)
 if(!prior||prior.id!==c.join.from)return null
 let seconds=Math.min(c.length,c.join.duration)
 return seconds>0?{prior,seconds,style:c.join.style}:null
}
function cutTails(){
 let tails=new Map()
 for(let c of doc.clips)if(c.join){
  let j=joined(c)
  if(j){
   let prior=j.prior,a=assets.get(prior.key)
   let same=prior.key===c.key&&Math.abs(prior.in+prior.length-c.in)<.001
   let handle=same||c.join.hold?0:Math.min(j.seconds,Math.max(0,(a?.duration||0)-prior.in-prior.length))
   tails.set(prior.id,{hold:j.seconds,handle})
  }
 }
 return tails
}
function pictureOn(c,t,tails){
 return active(c,t)||t>=end(c)&&t<end(c)+(tails.get(c.id)?.hold||0)
}
function pictureTime(c,t,tails){
 let tail=tails.get(c.id)
 if(!tail)return t
 return Math.min(t,Math.max(c.start,end(c)+tail.handle-1/(assets.get(c.key)?.fps||rate())))
}
function pictureStyle(c,t,tails){
 let join=joined(c),tail=tails.get(c.id)
 if(!join&&!tail)return c
 let fx={...c.fx}
 if(join){fx.enter=join.style;fx.inTime=join.seconds}
 if(tail)fx.exit='none'
 return {...c,fx}
}
function drawJoin(ctx,c,from,p,h,span){
 let join=joined(c)
 if(!join)return
 let sx=join.seconds*p
 if(sx<from)return
 ctx.save();ctx.translate(-from,0)
 ctx.fillStyle='#101e24bc';ctx.fillRect(0,18,sx,h-18)
 ctx.beginPath();ctx.moveTo(0,h-2);ctx.lineTo(sx,19);ctx.lineTo(sx,h-2);ctx.closePath();ctx.fillStyle='#68ebc956';ctx.fill()
 ctx.beginPath();ctx.moveTo(0,h-2);ctx.lineTo(sx,19);ctx.moveTo(0,19);ctx.lineTo(sx,h-2);ctx.strokeStyle='#96f7da';ctx.stroke()
 if(sx>74){ctx.font='600 11px Segoe UI';ctx.textAlign='center';ctx.fillStyle='#111c23';ctx.fillRect(sx/2-32,h/2,64,17);ctx.fillStyle='#adffe4';ctx.fillText(cutStyles[join.style],sx/2,h/2+12)}
 ctx.restore()
}
function transitionPanel(root,c){
 let box=document.createElement('div');box.className='cutBox'
 box.innerHTML='<div class="cutLabel">Transition at cut</div>'
 root.prepend(box)
 let prev=neighbor(c,-1),next=neighbor(c,1)
 if(!prev&&!next){
  box.insertAdjacentHTML('beforeend','<p>Place two video clips or images edge to edge on one track, then select either clip.</p>')
  if(c?.join){let clear=document.createElement('button');clear.textContent='Clear detached transition';clear.onclick=()=>{remember();delete c.join;commit();refreshPanel()};box.append(clear)}
  return
 }
 box.insertAdjacentHTML('beforeend','<div class="cutLine"><select aria-label="Edit point"></select><select aria-label="Transition"></select></div><div class="cutLine"><input type="range" min="1" aria-label="Transition length"><output></output></div><label><input type="checkbox"> Hold last frame</label><p></p><div class="kit"><button class="cutApply">Apply</button><button>Remove</button></div>')
 let [edge,kind]=box.querySelectorAll('select'),[len,hold]=box.querySelectorAll('input'),[apply,remove]=box.querySelectorAll('button')
 if(prev)edge.add(new Option('Into clip','in'))
 if(next)edge.add(new Option('Out of clip','out'))
 if(next&&(!prev||!joined(c)&&(joined(next)||doc.time>c.start+c.length/2)))edge.value='out'
 for(let [k,v] of Object.entries(cutStyles))kind.add(new Option(v,k))
 let right,left
 function describe(){
  let sec=+len.value/rate(),a=assets.get(left.key)
  let handle=left.key===right.key&&Math.abs(left.in+left.length-right.in)<.001?0:Math.max(0,a.duration-left.in-left.length)
  box.querySelector('output').textContent=len.value+' f · '+sec.toFixed(2)+' s'
  box.querySelector('p').textContent='At '+tc(right.start)+' · '+(a.still?'Image underlay':hold.checked||!handle?'Last frame held':handle+.0001<sec?'Uses tail then holds':'Uses outgoing footage')+'. Audio and clip timing stay put.'
 }
 function reset(){
  right=edge.value==='in'?c:next;left=neighbor(right,-1)
  let j=joined(right)
  len.max=Math.max(1,Math.floor(rate()*Math.min(3,right.length)+.00001))
  len.value=Math.max(1,Math.round((j?.seconds||.32)*rate()))
  hold.checked=!!right.join?.hold;kind.value=j?.style||'fade';remove.disabled=!right.join
  apply.textContent=j?'Update':'Apply';describe()
 }
 len.oninput=hold.onchange=describe;edge.onchange=reset;reset()
 function save(clear){
  if(neighbor(right,-1)!==left)return refreshPanel()
  stop();remember()
  if(clear)delete right.join
  else right.join={style:kind.value,from:left.id,duration:Math.min(right.length,+len.value/rate()),hold:hold.checked}
  doc.time=right.start+(clear?0:right.join.duration/2);doc.selected=right.id;clearPlayers();commit();revealHead();refreshPanel()
 }
 apply.onclick=()=>save(false);remove.onclick=()=>save(true)
}

// A take stays separate from the timeline until the user confirms it.
let speechTask=null,review=null,syncDraft={}
const realClip=c=>c&&!c.title&&!assets.get(c.key)?.still&&assets.get(c.key)?.ok
const beatTimes=()=>[...doc.markers||[]].filter(m=>m.label==='Beat'||m.beat).sort((a,b)=>a.time-b.time)
function tapBeat(){
 let t=frameAt(Math.max(0,doc.time+(doc.tapMs||0)/1000))
 if(beatTimes().some(m=>Math.abs(m.time-t)<.5/rate()))return
 remember();doc.markers??=[];doc.markers.push({id:uid(),time:t,label:'Beat',beat:true})
 schedulePaint();persist()
 let list=beatTimes(),s='Beat '+list.length+' · '+tc(t)
 if($('tapInfo'))beatStatus()
 msg(s)
}
function stepTo(times,direction){
 stop()
 let sorted=times.sort((a,b)=>a-b)
 let t=direction>0?sorted.find(t=>t>doc.time+.00001):sorted.reverse().find(t=>t<doc.time-.00001)
 if(t==null)return syncError('No more points in this direction.')
 seek(t);revealHead()
}
function shortStamp(n){return +n.toFixed(3)}
function refreshTake(){if(tabName==='Sync')refreshPanel('Sync')}
function signature(c){return [doc.id,c.id,c.start,c.in,c.length,c.key].join(':')}
async function transcribe(c,d){
 if(speechTask||!realClip(c))return
 let from=d.from,to=d.to
 if(!Number.isFinite(from+to)||from<c.start-.00051||to>end(c)+.00051||to-from<.5||to-from>60.0001)return syncError('Choose 0.5–60 seconds within the selected clip.')
 stop()
 syncDraft.error='';syncDraft.success='';let task=speechTask={job:uid(),sig:signature(c),c,d,started:performance.now()}
 refreshTake();msg('Preparing a local English draft…')
 try{
  let result=await api('speech',{job:task.job,key:c.key,offset:Math.max(0,c.in+from-c.start),duration:to-from,lyrics:d.lyrics,group:d.group})
  if(task.cancel)return syncError('Cancelled. No lyrics were added.')
  if(!doc.clips.includes(c)||signature(c)!==task.sig)return syncError('The clip changed. Choose the song again.')
  let rows=result.rows.map(r=>({...r,s:r.s==null?null:shortStamp(from+r.s),e:r.e==null?null:shortStamp(from+r.e),words:r.words.map(w=>({...w,s:w.s==null?null:shortStamp(from+w.s),e:w.e==null?null:shortStamp(from+w.e)})),enabled:!r.review}))
  review={section:d.section,area:d.area,rows,sig:task.sig,project:doc.id,mode:'words',style:d.style,source:c.id,from,to}
  doc.syncReview=review;persist()
  msg(result.count+' word estimates · '+result.metrics.seconds+' s local processing · Review before applying.')
 }catch(e){syncError(task.cancel?'Cancelled. No lyrics were added.':e.message)}
 finally{speechTask=null;refreshTake()}
}
function toBeatDraft(c,d){
 let lines=d.lyrics.split(/\r?\n/).map(x=>x.trim()).filter(Boolean)
 let beats=beatTimes().map(m=>m.time).filter(t=>t>=d.from-.00051&&t<d.to)
 if(d.from<c.start-.00051||d.to>end(c)+.00051||d.to<=d.from)return syncError('Keep your timing range inside the selected clip.')
 if(!lines.length||!beats.length)return syncError('Enter one line per phrase and tap B at each phrase start in this range.')
 if(lines.length>beats.length)return syncError('Need '+(lines.length-beats.length)+' more beat markers for these lines.')
 let rows=lines.map((text,i)=>({text,s:shortStamp(beats[i]),e:shortStamp(beats[i+1]??d.to),enabled:true,words:[]}))
 review={section:d.section,area:d.area,rows,sig:signature(c),project:doc.id,source:c.id,style:d.style,mode:'beats',from:d.from,to:d.to}
 syncDraft.error='';doc.syncReview=review;persist();refreshTake()
}
function acceptRows(r){
 let source=doc.clips.find(c=>c.id===r.source)
 if(!source||r.sig!==signature(source))return syncError('The source moved. Discard this review and select the updated range.')
 let rows=r.rows.filter(row=>row.enabled)
 if(!rows.length)return syncError('Check at least one reviewed line.')
 let previous=r.from-.001
 for(let row of rows){
  if(!row.text.trim()||row.s==null||row.e==null||!Number.isFinite(row.s+row.e)||row.e-row.s<.01||row.s<0||row.s<previous-.00001||row.e>r.to+.001)return syncError('Check selected times. Keep each cue in range and in order, with no overlaps.')
  previous=row.e
 }
 stop();remember()
 let first
 for(let row of rows){
  let title={type:'caption',text:row.text.trim(),template:'lyrics',size:7.6,y:74,outline:4,shadow:50,caps:true,pace:.25,animation:'bounce'}
  if(row.words.length){
   title.wordOrigin=title.text
   title.wordTimes=row.words.map(w=>w.s==null||w.e==null?[-1,-1]:[w.s-row.s,w.e-row.s])
  }
  if(r.style==='highlight'){
   if(!row.words.length||row.words.some((w,i)=>w.s==null||w.e==null||w.s<row.s-.001||w.e>row.e+.001||w.e<=w.s||i&&w.s<row.words[i-1].e-.001)||row.words.length!==title.text.split(/\s+/).length){title.animation='none'}
   else{
    title.animation='karaoke';title.template='sing';title.accent='#e6ff79';title.wordOrigin=title.text
    title.wordTimes=row.words.map(w=>[w.s-row.s,w.e-row.s])
   }
  }
  if(r.style==='plain'){title.animation='none';title.box=65;title.size=5;title.caps=false;title.y=83}
  let c=addGraphic(title,row.e-row.s,row.s,'caption',true)
  first??=c
 }
 doc.selected=first.id;doc.time=first.start;review=null;delete doc.syncReview
 let d=syncDraft
 d.success=rows.length+' '+(rows.length===1?'line':'lines')+' added'
 d.error='';d.source=source.id;d.useText=false;d.section=r.section||0;d.area=r.area
 doc.syncProgress={source:source.id,section:d.section,area:d.area,to:r.to}
 commit();revealHead();refreshTake();msg(d.success+' · Undo with Ctrl Z. Select a line on the timeline to style it in Captions.')
}

let auditionEnd=null,listen=null,syncTimer=0
function syncStopListen(){
 if(!listen)return
 let {player,button,label}=listen;listen=null
 player.pause();player.removeAttribute('src');player.load()
 button.textContent=label;button.classList.remove('sxPlaying')
}
function cleanSync(){
 syncStopListen();clearInterval(syncTimer);syncTimer=0
}
function syncError(message){
 syncDraft.error=message;msg(message)
 if($('sxError')){$('sxError').hidden=false;$('sxError').textContent=message;$('sxError').scrollIntoView({block:'nearest'})}
}
function sx(tag,where,cls,text){
 let e=document.createElement(tag);if(cls)e.className=cls
 if(text!=null)e.textContent=text
 if(where)where.append(e);return e
}
function sxBtn(where,label,action,cls='',id=''){
 let b=sx('button',where,cls,label);b.type='button';if(id)b.id=id;b.onclick=action;return b
}
function sxDetails(where,title){
 let section=sx('details',where,'sxDetails');sx('summary',section,'',title)
 return sx('div',section,'sxOptions')
}
function sxTime(t,exact=false){
 if(t==null)return '—'
 let ms=Math.round(Math.max(0,t)*1000),seconds=Math.floor(ms/1000)
 return Math.floor(seconds/60)+':'+String(seconds%60).padStart(2,'0')+(exact?'.'+String(ms%1000).padStart(3,'0'):'')
}
const sxSpan=(a,b)=>sxTime(a)+' – '+sxTime(b)
const sxName=c=>assets.get(c?.key)?.name||'Unavailable clip'
const hasTrack=c=>realClip(c)&&assets.get(c.key).hasSound!==false
function listenTo(c,a,b,button){
 if(listen?.button===button)return syncStopListen()
 syncStopListen()
 if(!hasTrack(c)||a==null||b==null||a<c.start-.001||b>end(c)+.001||b<=a)return syncError('Choose times inside this clip before listening.')
 stop()
 let player=new Audio(),label=button.textContent,until=c.in+b-c.start
 listen={player,button,label};button.textContent='■';button.classList.add('sxPlaying')
 let fail=()=>{if(listen?.player===player){syncStopListen();syncError('This clip could not play. Check the source in Media.')}}
 player.onerror=fail
 player.onloadedmetadata=()=>{
  if(listen?.player!==player)return
  player.currentTime=Math.max(0,c.in+a-c.start)
  player.play().catch(fail)
  const check=()=>{if(listen?.player!==player)return;if(player.ended||player.currentTime>=until)syncStopListen();else requestAnimationFrame(check)}
  requestAnimationFrame(check)
 }
 player.src=assets.get(c.key).url
}
function sxPlay(parent,c,a,b){
 let play=sxBtn(parent,'▶',()=>listenTo(c,a(),b(),play),'sxPlay')
 play.title='Listen to the selected audio';play.setAttribute('aria-label','Listen to the selected audio')
 return play
}
function sxStyle(parent,d,words=true){
 let line=sx('label',parent,'sxRow','Style')
 let sel=sx('select',line);sel.id='lyricLook'
 sel.add(new Option('Bounce','bounce'));if(words)sel.add(new Option('Word highlight','highlight'));sel.add(new Option('Subtitles','plain'))
 sel.value=!words&&d.style==='highlight'?'bounce':d.style||'bounce'
 sel.onchange=()=>{d.style=sel.value;if(d===doc.syncReview)persist()}
}
function syncBounds(c,d){
 let area=workArea(),a=c.start,b=end(c),inside=area&&Math.min(area.b,b)-Math.max(area.a,a)>=.5
 let use=inside&&d.area!=='clip'
 if(use){a=Math.max(a,area.a);b=Math.min(b,area.b)}
 a=shortStamp(a);b=shortStamp(b)
 let count=Math.max(1,Math.ceil((b-a-.000001)/60)),index=limit(d.section||0,0,count-1)
 // Borrow from the previous section when a final sliver is too short to analyze.
 let edge=i=>i===count?b:shortStamp(Math.min(a+i*60,b-.5))
 return {a,b,count,index,from:edge(index),to:edge(index+1),inside,use}
}
function nextTake(d,b,i){
 d.section=limit(i,0,b.count-1);d.error='';d.success='';d.custom=null
 d.useText=false;d.lyrics='';refreshTake()
}
function sxSource(root,d){
 let clips=doc.clips.filter(hasTrack).sort((a,b)=>a.kind.localeCompare(b.kind)||a.track-b.track||a.start-b.start)
 let c=clips.find(o=>o.id===d.source)||clips[0]
 let extra=doc.library.filter(m=>!m.still&&assets.get(m.key)?.ok&&assets.get(m.key).hasSound!==false&&!clips.some(o=>o.key===m.key))
 if(!c&&!extra.length){
  let empty=sx('div',root,'sxEmpty')
  sx('div',empty,'sxNoteIcon','♫')
  sx('strong',empty,'',doc.clips.length?'Choose a clip with sound':'Start with a song')
  sx('p',empty,'',missing()?'Some media is missing. Reimport the original file to reconnect it.':'Import audio or a video with sound. You can check every line before adding it.')
  sxBtn(empty,'＋  Import media',()=>$('add').click(),'sxPrimary','syncImport')
  return
 }
 let row=sx('div',root,'sxSource')
 sx('label',row,'sxKicker',c?(c.kind==='a'?'Audio ':'Video ')+c.track+'  ·  '+sxTime(c.length):'From Media').htmlFor='syncSong'
 let pick=sx('select',row);pick.id='syncSong'
 if(!c)pick.add(new Option('Choose from Media…',''))
 for(let o of clips)pick.add(new Option(sxName(o)+'  ·  '+o.kind.toUpperCase()+o.track+'  ·  '+sxTime(o.start,true),o.id))
 for(let m of extra)pick.add(new Option('Add to timeline · '+m.name,'add:'+m.key))
 pick.add(new Option('＋ Import another file…','import'))
 pick.value=c?.id||'';pick.title=c?sxName(c):'Choose a clip'
 pick.onchange=()=>{
  let value=pick.value;pick.value=c?.id||''
  if(value==='import')return $('add').click()
  if(value.startsWith('add:')){
   let m=extra.find(x=>x.key===value.slice(4))
   if(m&&!append(m))syncError('Move the playhead to free space or choose a new target track first.')
   return
  }
  let chosen=clips.find(x=>x.id===value);if(!chosen)return
  stop();d.source=chosen.id;doc.selected=chosen.id;doc.lanes[chosen.kind]=chosen.track
  if(!active(chosen,doc.time))seek(chosen.start)
  timeline();controls();highlight();revealHead();persist();refreshTake()
 }
 if(!c)return
 d.source=c.id
 if(d.signature!==signature(c)){
  d.signature=signature(c);d.section=0;d.area='auto';d.custom=null;d.useText=false;d.success='';d.error=''
  let prog=doc.syncProgress
  if(prog?.source===c.id){d.area=prog.area;d.section=prog.section}
 }
 let b=syncBounds(c,d)
 if(d.custom&&d.custom.from>=c.start-.001&&d.custom.to<=end(c)+.001){b.from=d.custom.from;b.to=d.custom.to}
 d.from=b.from;d.to=b.to;d.section=b.index
 let summary=sx('div',row,'sxRange')
 sxPlay(summary,c,()=>d.from,()=>d.to)
 let copy=sx('div',summary)
 let which=d.custom?'Custom range':b.count>1?'Part '+(b.index+1)+' of '+b.count:b.use?'Work area':'Whole clip'
 sx('b',copy,'',which);sx('small',copy,'',sxSpan(d.from,d.to)+(b.count>1?' · 60s max':''))
 if(b.count>1){
  let back=sxBtn(summary,'‹',()=>nextTake(d,b,b.index-1),'sxArrow','prevSection');back.disabled=!b.index;back.title='Previous section'
  let next=sxBtn(summary,'Next ›',()=>nextTake(d,b,b.index+1),'sxArrow','nextSection');next.disabled=b.index===b.count-1;next.title='Next section'
 }
 return {c,b}
}

function sxRangeOptions(where,c,d,b){
 if(b.inside){
  let swap=sxBtn(where,b.use?'Use whole clip':'Use work area',()=>{
   d.area=b.use?'clip':'auto';nextTake(d,b,0)
  },'sxWide')
  swap.title='Change which part of the song is used'
 }
 let row=sx('div',where,'sxPair')
 for(let [key,title] of [['from','Start here'],['to','End here']]){
  sxBtn(row,title,()=>{
   let t=shortStamp(limit(doc.time,c.start,end(c)))
   let from=key==='from'?t:Math.max(d.from,t-60),to=key==='to'?t:Math.min(end(c),t+60,d.to>t?d.to:t+60)
   if(to-from<.5)return syncError('Move the playhead at least half a second inside the clip.')
   d.custom={from:shortStamp(from),to:shortStamp(to)};d.error='';refreshTake()
  })
 }
 if(d.custom)sxBtn(where,'Reset section',()=>{d.custom=null;refreshTake()},'sxWide')
 sx('p',where,'','Use the playhead to adjust the start or end. Each pass can cover up to 60 seconds.')
}
function sxLyrics(root,d){
 let source=sxSource(root,d)
 if(!source)return
 let {c,b}=source
 if(d.success){
  let ok=sx('div',root,'sxSuccess')
  sx('b',ok,'','✓  '+d.success)
  sx('p',ok,'','Select a line to edit it in Captions. Ctrl Z undoes this batch.')
  if(b.index+1<b.count)sxBtn(ok,'Next section  →',()=>nextTake(d,b,b.index+1),'sxPrimary','continueLyrics')
  else sxBtn(ok,'Edit in Captions',()=>refreshPanel('Captions'),'sxPrimary')
  sxBtn(ok,'Back to lyrics',()=>{d.success='';refreshTake()},'sxLink')
  return
 }
 if(d.to-d.from<.5){sx('p',root,'sxWarn','Choose a clip at least half a second long.');return}
 let generate=sxBtn(root,d.useText?'Match my lyrics':'Generate lyrics',()=>{
  let words=d.useText?d.lyrics.trim():''
  if(d.useText&&!words)return syncError('Paste the lines for this section first.')
  if(!doc.clips.includes(c)||signature(c)!==d.signature)return refreshTake()
  syncStopListen();transcribe(c,{...d,lyrics:words})
 },'sxPrimary','runSpeech')
 sx('p',root,'sxHint','English · Runs on this PC. Review the words and timing before adding them.')
 let own=sx('details',root,'sxDetails');own.open=!!d.useText
 sx('summary',own,'','Use my own lyrics')
 let body=sx('div',own,'sxOptions')
 sx('p',body,'','Paste just the lyrics in this section. We’ll match them to the voice.')
 let text=sx('textarea',body);text.id='lyricSource';text.value=d.lyrics||'';text.rows=4;text.placeholder='One phrase per line'
 text.oninput=()=>{d.lyrics=text.value}
 text.onchange=()=>{doc.lyricNotes=d.lyrics;persist()}
 own.ontoggle=()=>{d.useText=own.open;generate.textContent=own.open?'Match my lyrics':'Generate lyrics'}
 let options=sxDetails(root,'Style and timing')
 sxStyle(options,d)
 let label=sx('label',options,'sxRow','Words per line')
 let group=sx('select',label);group.id='wordCount'
 for(let i=1;i<=8;i++)group.add(new Option('Up to '+i,i))
 group.value=d.group;group.onchange=()=>d.group=+group.value
 sxRangeOptions(options,c,d,b)
}
function beatStatus(){
 let beats=beatTimes(),n=beats.length
 if($('tapInfo'))$('tapInfo').textContent=n?n+' beat'+(n===1?'':'s')+'  ·  Last at '+sxTime(beats[n-1].time,true):'No beats yet'
 if($('tap'))$('tap').disabled=!duration()
 for(let id of ['backBeat','jumpBeat','removeTap'])if($(id))$(id).disabled=!n
}
function sxBeatPanel(root,d){
 sx('strong',root,'sxHeading','Mark the rhythm')
 sx('p',root,'','Play the timeline and press B on each beat. Purple diamonds show where to cut or place a line.')
 if(!duration()){
  sxBtn(root,'＋  Import media',()=>$('add').click(),'sxPrimary')
  return
 }
 let controls=sx('div',root,'sxBeatButtons')
 let play=sxBtn(controls,playing?'Pause':'▶  Play',()=>{$('play').click();play.textContent=playing?'Pause':'▶  Play'},'','playBeat')
 sxBtn(controls,'Tap beat   B',tapBeat,'sxPrimary','tap')
 sx('p',root,'sxHint').id='tapInfo'
 let row=sx('div',root,'sxPair')
 sxBtn(row,'‹  Previous',()=>stepTo(beatTimes().map(m=>m.time),-1),'','backBeat')
 sxBtn(row,'Next  ›',()=>stepTo(beatTimes().map(m=>m.time),1),'','jumpBeat')
 sxBtn(root,'Remove last tap',()=>{
  let idx=doc.markers?.findLastIndex(m=>m.beat)
  if(!(idx>=0))return syncError('No hand-tapped beats to remove.')
  remember();doc.markers.splice(idx,1);schedulePaint();persist();beatStatus()
 },'sxLink','removeTap')
 beatStatus()
 let lyric=sxDetails(root,'Place lyrics on beats')
 let src=sxSource(lyric,d)
 if(src){
  sx('p',lyric,'','Enter one line for each beat, starting with the first marker in this section.')
  let t=sx('textarea',lyric);t.rows=4;t.placeholder='One line per beat';t.value=d.lyrics||'';t.id='beatLyrics'
  t.oninput=()=>d.lyrics=t.value;t.onchange=()=>{doc.lyricNotes=d.lyrics;persist()}
  sxStyle(lyric,d,false)
  sxBtn(lyric,'Review beat timing',()=>{stop();toBeatDraft(src.c,{...d,style:d.style==='highlight'?'bounce':d.style})},'sxPrimary','timeBeats')
 }
 let adv=sxDetails(root,'More beat tools')
 let offset=sx('label',adv,'sxRow','Tap offset (ms)'),delay=sx('input',offset)
 delay.type='number';delay.min=-500;delay.max=500;delay.step=10;delay.value=doc.tapMs||0
 delay.onchange=()=>{doc.tapMs=limit(+delay.value,-500,500);delay.value=doc.tapMs;persist()}
 sx('p',adv,'','Use a negative offset if your taps land late. To find beats automatically, select the song and open Audio → Beat markers.')
 sxBtn(adv,'Open Audio',()=>refreshPanel('Audio'),'sxWide')
}
function sxBusy(root,task){
 let wrap=sx('div',root,'sxEmpty')
 sx('strong',wrap,'',task.d.lyrics?'Matching your lyrics…':'Listening to the song…')
 sx('p',wrap,'sxClip',sxName(task.c))
 let bar=sx('progress',wrap);bar.setAttribute('aria-label','Analyzing selected audio')
 let time=sx('p',wrap)
 function update(){time.textContent=sxSpan(task.d.from,task.d.to)+'  ·  '+Math.floor((performance.now()-task.started)/1000)+'s elapsed'}
 update();syncTimer=setInterval(update,500)
 let cancel=sxBtn(wrap,'Cancel',async()=>{
  task.cancel=true;cancel.disabled=true;cancel.textContent='Cancelling…'
  await api('speech',{job:task.job,cancel:true}).catch(()=>{})
 },'sxWide','cancelSpeech')
}

function reviewPanel(root,r){
 let c=doc.clips.find(c=>c.id===r.source)
 let ready=hasTrack(c)&&signature(c)===r.sig
 sx('strong',root,'sxHeading','Review lyrics')
 sx('div',root,'sxClip',sxName(c)+' · '+sxSpan(r.from,r.to))
 if(!ready)sx('p',root,'sxWarn','The source changed. Undo that edit or discard this review to start again.')
 let wrap=sx('div',root,'sxActions')
 let apply=sxBtn(wrap,'Add selected lines',()=>{syncStopListen();acceptRows(r)},'sxPrimary','addReviewed')
 let count=sx('small',wrap)
 function recount(){
  let n=r.rows.filter(x=>x.enabled).length
  apply.disabled=!n||!ready
  apply.textContent=n?'Add '+n+' line'+(n===1?'':'s')+' to timeline':'Select lines to add'
  count.textContent=n+' of '+r.rows.length+' selected'
 }
 recount()
 if(r.rows.some(x=>x.review))sx('p',root,'sxHint','Check amber lines by ear. Tick the ones you want to keep.')
 let tools=sxDetails(root,'Style and selection')
 sxStyle(tools,r,r.mode==='words')
 let pairs=sx('div',tools,'sxPair')
 function selectAll(value){
  for(let row of r.rows)row.enabled=value&&row.s!=null&&row.e!=null
  persist();refreshTake()
 }
 sxBtn(pairs,'All timed lines',()=>selectAll(true))
 sxBtn(pairs,'Clear selection',()=>selectAll(false))
 let discard=sxBtn(tools,'Discard review',()=>{
  if(!discard.dataset.confirm){discard.dataset.confirm='1';discard.textContent='Discard all draft lines? Click again';return}
  delete doc.syncReview;review=null;syncDraft.error='';syncDraft.success='';persist();refreshTake()
 },'sxLink','discardTake')
 function timing(host,obj,name){
  let line=sx('div',host,'sxTiming')
  for(let key of ['s','e']){
   let item=sx('label',line,'',key==='s'?'Start':'End')
   let input=sx('input',item);input.type='number';input.step=.01;input.min=0;input.value=obj[key]??'';input.placeholder='Seconds'
   input.setAttribute('aria-label',name+(key==='s'?' start':' end'))
   input.oninput=()=>obj[key]=input.value===''?null:+input.value
   sxBtn(item,'Use playhead',()=>{input.value=shortStamp(doc.time);input.oninput();persist()},'sxHere')
  }
 }
 root.addEventListener('change',()=>{if(doc.syncReview===r)persist()})
 for(let [i,row] of r.rows.entries()){
  let box=sx('div',root,'sxCue'+(row.review?' sxCheck':''))
  let head=sx('div',box,'sxCueHead')
  let include=sx('input',head);include.type='checkbox';include.checked=row.enabled;include.setAttribute('aria-label','Include line '+(i+1))
  include.onchange=()=>{row.enabled=include.checked;recount()}
  let txt=sx('textarea',head);txt.value=row.text;txt.rows=1;txt.setAttribute('aria-label','Line '+(i+1))
  txt.oninput=()=>{row.text=txt.value;txt.style.height='auto';txt.style.height=txt.scrollHeight+3+'px'}
  txt.oninput()
  sxPlay(head,c,()=>row.s,()=>row.e)
  let detail=sxDetails(box,'')
  let show=()=>{detail.parentNode.firstChild.textContent=row.s==null||row.e==null?'Set the timing':sxTime(row.s,true)+' – '+sxTime(row.e,true)}
  show();detail.addEventListener('input',show);detail.addEventListener('click',()=>queueMicrotask(show))
  sx('small',detail,'','Timeline seconds');timing(detail,row,'Line')
  if(row.words?.length){
   let words=sxDetails(detail,'Word timing')
   for(let word of row.words){sx('b',words,'',word.text);timing(words,word,word.text)}
  }
 }
}
function rhythmPanel(panel){
 cleanSync()
 if(syncDraft.project!==doc.id)syncDraft={project:doc.id,lyrics:doc.lyricNotes||'',mode:'words',style:'bounce',group:4}
 let d=syncDraft,sel=selected()
 if(sel?.id!==d.observed){
  d.observed=sel?.id
  if(hasTrack(sel)&&sel.id!==d.source){d.source=sel.id;d.custom=null;d.error='';d.success=''}
 }
 let root=sx('div',panel,'sxRoot')
 review=doc.syncReview||null
 let mode=speechTask?'words':review?.mode||d.mode
 let tabs=sx('div',root,'sxTabs')
 for(let [id,label] of [['words','Lyrics'],['beats','Beat markers']]){
  let button=sxBtn(tabs,label,()=>{
   d.mode=id;d.error='';d.success='';refreshTake()
  },'','sx'+id)
  button.setAttribute('aria-pressed',String(mode===id));button.disabled=!!speechTask||!!review
 }
 let error=sx('p',root,'sxWarn',d.error||'');error.id='sxError';error.hidden=!d.error
 if(speechTask)return sxBusy(root,speechTask)
 if(review){
  if(review.project!==doc.id){review.sig=doc.id+review.sig.slice(review.project.length);review.project=doc.id}
  d.source=review.source;d.signature=review.sig;d.mode=mode
  return reviewPanel(root,review)
 }
 if(mode==='beats')sxBeatPanel(root,d)
 else sxLyrics(root,d)
}


let clipShelf=null
function copyBatch(cut=false){
 let items=batchClips()
 if(!items.length)return msg('Select clips before copying.')
 clipShelf={items:clone(items),primary:clone(selected()),project:doc.id}
 if(cut){
  stop();remember();doc.time=Math.min(...items.map(c=>c.start))
  doc.clips=doc.clips.filter(c=>!items.includes(c));doc.selected=null;linked.clear();commit();revealHead()
 }
 msg((cut?'Cut ':'Copied ')+items.length+' · Ctrl V pastes at the playhead. Ctrl Shift V pastes style.')
}
function placeCopies(items,t,where){
 let minTime=Math.min(...items.map(c=>c.start)),keys=new Map(),groups=new Map()
 let shifts={}
 for(let k of ['v','a']){
  let n=Math.min(...items.filter(c=>c.kind===k).map(c=>c.track))
  shifts[k]=where==='same'?0:(where==='free'?doc[k]+1:doc.lanes[k]||1)-n
 }
 for(let o of items)keys.set(o.id,uid())
 let copies=items.map(o=>{
  let c=clone(o)
  c.id=keys.get(o.id);c.track+=shifts[o.kind];c.start=Math.max(0,t+(o.start-minTime))
  if(c.group){if(!groups.has(c.group))groups.set(c.group,uid());c.group=groups.get(c.group)}
  if(c.join){if(keys.has(c.join.from))c.join.from=keys.get(c.join.from);else delete c.join}
  if(c.title)c.key='title-'+uid()
  return c
 })
 if(copies.some(c=>!valid(c,c.track,c.start)))return msg('Paste blocked · Nothing overwritten. Try Edit → New lanes or move the playhead.')
 stop();remember();linked.clear()
 for(let c of copies){doc.clips.push(c);doc[c.kind]=Math.max(doc[c.kind],c.track);linked.add(c.id)}
 doc.selected=copies[0].id;doc.time=t;commit();revealHead()
 msg('Placed '+copies.length+' at '+tc(t))
}
function pasteBatch(where='target'){
 if(clipShelf?.project!==doc.id)return msg('Copy clips from this project first.')
 placeCopies(clipShelf.items,doc.time,where)
}
function pasteAttributes(){
 let source=clipShelf?.primary
 let items=batchClips().filter(c=>c.kind===source?.kind&&!!c.title===!!source?.title&&(!source.title||source.title.type===c.title.type))
 if(!items.length)return msg('Copy a matching video, audio clip or title first.')
 stop();remember()
 for(let c of items){
  if(c.kind==='v'){c.fx=clone(source.fx);c.layout=source.layout}
  if(c.kind==='a'){c.audio=clone(source.audio);c.gain=source.gain}
  if(c.title){
   let {text,translation,shape,wordTimes,wordOrigin}=c.title
   c.title={...clone(source.title),text,translation,shape,wordTimes,wordOrigin}
  }
 }
 commit();refreshPanel();msg('Applied style to '+items.length+' · Timing unchanged')
}
function editKeys(e){
 let k=e.key.toLowerCase()
 if(e.ctrlKey&&['c','v','x','a'].includes(k)){
  e.preventDefault();if(e.repeat)return true
  if(k==='v')e.shiftKey?pasteAttributes():pasteBatch()
  else if(k==='a'){
   linked=new Set(doc.clips.map(c=>c.id));doc.selected??=doc.clips[0]?.id
   controls();timeline();highlight();msg(linked.size+' clips selected')
  }else copyBatch(k==='x')
  return true
 }
 if(!e.ctrlKey&&['arrowup','arrowdown'].includes(k)){
  e.preventDefault();stepTo(doc.clips.flatMap(c=>[c.start,end(c)]),k==='arrowup'?-1:1);return true
 }
 if(!e.ctrlKey&&[',','.'].includes(k)&&selected()){
  e.preventDefault();stop();let c=selected();moveBatch(c,c.start+(k===','?-1:1)*(e.shiftKey?10:1)/rate());revealHead();return true
 }
 return false
}
function clipTools(panel){
 let box=document.createElement('div')
 box.innerHTML='<h3>Clipboard</h3><div class="kit"><button title="Ctrl C">Copy</button><button title="Ctrl X">Cut</button><button title="Ctrl V · Use targeted tracks">Paste</button><button title="Paste to new lanes">New lanes</button><button title="Ctrl Shift V · Paste clip settings">Paste style</button><button title="Deselect additional clips">Clear selection</button></div><p>Shift + click for a range · Ctrl + click for multiple clips. Comma and period nudge by one frame. ↑ ↓ jump cuts.</p>'
 let actions=[()=>copyBatch(),()=>copyBatch(true),()=>pasteBatch(),()=>pasteBatch('free'),pasteAttributes,()=>{linked.clear();doc.selected=null;controls();timeline();persist()}]
 box.querySelectorAll('button').forEach((b,i)=>b.onclick=actions[i])
 panel.querySelector('p').after(box)
}
function ampAt(c,dt){
 let pts=c.audio?.points
 if(!pts?.length)return 1
 let i=pts.findIndex(o=>o.time>=dt)
 if(i<0)return pts.at(-1).level
 if(!i)return pts[0].level
 let a=pts[i-1],b=pts[i]
 return a.level+(b.level-a.level)*limit((dt-a.time)/(b.time-a.time),0,1)
}
function audioSlice(c,offset,len){
 if(!c.audio)return undefined
 let a=clone(c.audio)
 if(offset>0.00001)a.fadeIn=0
 if(offset+len<c.length-.00001)a.fadeOut=0
 if(a.points?.length)a.points=[{time:0,level:ampAt(c,offset)},...a.points.filter(x=>x.time>offset+.00001&&x.time<offset+len-.00001).map(o=>({...o,time:o.time-offset})),{time:len,level:ampAt(c,offset+len)}]
 return a
}
function drawEnvelope(ctx,c,p,h,from,span){
 let a=c.audio
 if(!a||!a.points?.length&&!a.fadeIn&&!a.fadeOut)return
 let y=t=>h-4-(h-26)*ampAt(c,t)*Math.min(1,a.fadeIn?t/Math.min(c.length,a.fadeIn):1)*Math.min(1,a.fadeOut?(c.length-t)/Math.min(c.length,a.fadeOut):1)
 ctx.save();ctx.lineWidth=1.5;ctx.strokeStyle='#ffe189';ctx.fillStyle='#ffe189';ctx.beginPath()
 for(let x=0;x<=span;x+=2)ctx.lineTo(x,y((x+from)/p))
 ctx.stroke()
 for(let point of a.points||[]){ctx.beginPath();ctx.arc(point.time*p-from,y(point.time),3,0,Math.PI*2);ctx.fill()}
 ctx.restore()
}
function automationPanel(host,c){
 let box=document.createElement('div');box.className='cutBox'
 box.innerHTML='<div class="cutLabel">Volume automation</div><div class="cutLine"><input type="range" min="0" max="100" aria-label="Key volume"><output></output></div><div class="kit"><button class="cutApply">Set at head</button><button>Dip for 1 s</button><button>Remove key</button><button>Reset line</button></div><p>Relative to clip gain · Linear between keys. Dip lowers music by 75% with 120 ms ramps.</p>'
 host.append(box)
 let input=box.querySelector('input'),out=box.querySelector('output')
 const pos=()=>limit(doc.time-c.start,0,c.length)
 input.value=Math.round(ampAt(c,pos())*100);input.oninput=()=>out.textContent=input.value+'%';input.oninput()
 let [set,dip,remove,clear]=box.querySelectorAll('button')
 let points=c.audio?.points||[]
 function change(list){
  if(list.length>80)return msg('Use up to 80 keys per clip.')
  stop();remember();c.audio??={};c.audio.points=list.sort((a,b)=>a.time-b.time);commit();refreshPanel()
 }
 set.onclick=()=>{
  if(doc.time<c.start||doc.time>end(c))return msg('Place the playhead in this clip.')
  let time=pos(),list=points.length?[...points]:[{time:0,level:1},{time:c.length,level:1}]
  change([...list.filter(o=>Math.abs(o.time-time)>.0001),{time,level:+input.value/100}])
 }
 dip.onclick=()=>{
  let t=pos(),a=Math.max(0,t-.12),b=Math.min(t+1,c.length),z=Math.min(b+.12,c.length)
  if(!active(c,doc.time)||b-t<.02)return msg('Choose a point before the end of this clip.')
  let list=points.filter(o=>o.time<a-.0001||o.time>z+.0001)
  if(t-a>.0001)list.push({time:a,level:ampAt(c,a)})
  list.push({time:t,level:.25*ampAt(c,t)},{time:b,level:.25*ampAt(c,b)})
  if(z-b>.0001)list.push({time:z,level:ampAt(c,z)})
  change(list)
 }
 clear.onclick=()=>change([]);remove.disabled=clear.disabled=!points.length
 remove.onclick=()=>{let pt=points.reduce((a,b)=>Math.abs(a.time-pos())<Math.abs(b.time-pos())?a:b);change(points.filter(x=>x!==pt))}
 for(let o of points){
  let btn=document.createElement('button');btn.textContent=tc(c.start+o.time)+' · '+Math.round(o.level*100)+'%'
  btn.onclick=()=>{stop();seek(c.start+o.time);revealHead();input.value=Math.round(o.level*100);input.oninput()};box.append(btn)
 }
}

// Non-destructive edit range. Source time stays in project coordinates.
function workArea(){
 let a=doc.workIn??0,b=Math.min(duration(),doc.workOut??duration())
 return b>a+.00001&&(doc.workIn!=null||doc.workOut!=null)?{a,b}:null
}
function setArea(edge){
 stop()
 let t=limit(frameAt(doc.time),0,duration())
 if(!duration()||edge==='start'&&t>=duration()||edge==='end'&&!t)return msg('Place the playhead inside the project.')
 remember()
 if(edge==='start'){doc.workIn=t;if(doc.workOut<=t)delete doc.workOut}
 else if(edge==='end'){doc.workOut=t;if(doc.workIn>=t)delete doc.workIn}
 else if(edge==='selection'){
  let batch=batchClips();if(!batch.length){historyList.pop();return}
  doc.workIn=Math.min(...batch.map(c=>c.start));doc.workOut=Math.min(duration(),Math.max(...batch.map(end)))
 }else{delete doc.workIn;delete doc.workOut;doc.replay=false}
 commit();refreshPanel();rangeMessage()
}
function rangeMessage(){
 let r=workArea()
 msg(r?'Range '+tc(r.a)+' – '+tc(r.b)+' · '+tc(r.b-r.a)+' · '+(doc.replay?'Looping':'Loop off'):'No range · Ctrl I marks in, Ctrl O marks out')
}
function toggleReplay(){
 if(!workArea())return msg('Mark a range with Ctrl I and Ctrl O first.')
 doc.replay=!doc.replay
 if(doc.replay){let r=workArea();if(doc.time<r.a||doc.time>=r.b)seek(r.a)}
 setRangeButton();schedulePaint();persist();rangeMessage()
}
function setRangeButton(){
 let b=$('loopWork'),r=workArea()
 b.classList.toggle('target',!!(r&&doc.replay));b.title=r?'Loop '+tc(r.a)+' – '+tc(r.b)+' · L':'Loop range · Ctrl I / Ctrl O to mark'
 if($('loopInPanel'))$('loopInPanel').textContent=r&&doc.replay?'Loop on':'Loop off'
}
function areaPanel(panel){
 let r=workArea(),s=document.createElement('div');s.className='cutBox'
 s.innerHTML='<div class="cutLabel">Work area</div><div class="kit"><button>Mark in · Ctrl I</button><button>Mark out · Ctrl O</button><button>Use selection</button><button id="loopInPanel">Loop off</button><button>Split at beats</button><button>Clear range</button></div><p></p>'
 s.querySelector('p').textContent=r?tc(r.a)+' – '+tc(r.b)+' · '+tc(r.b-r.a):'Set a range to loop or export just that part.'
 let actions=[()=>setArea('start'),()=>setArea('end'),()=>setArea('selection'),toggleReplay,splitBeats,()=>setArea('clear')]
 s.querySelectorAll('button').forEach((b,i)=>b.onclick=actions[i])
 panel.prepend(s);setRangeButton()
}
function paintRange(pin,p,left,width){
 pin.querySelector('.workBand')?.remove()
 let r=workArea();if(!r)return
 let x=limit(r.a*p-left,0,width),z=limit(r.b*p-left,0,width)
 if(z<=x)return
 let band=document.createElement('i');band.className='workBand'+(doc.replay?' repeat':'')
 band.style.left=gutter+x+'px';band.style.width=(z-x)+'px';pin.append(band)
}
function splitBeats(){
 let c=selected(),r=workArea()
 if(!c||c.title)return msg('Select a video or sound clip first.')
 let times=beatTimes().map(m=>frameAt(m.time)).filter(t=>t>=c.start+tickMin()&&t<=end(c)-tickMin()&&(!r||t>=r.a&&t<=r.b))
 let cuts=[...new Set(times)].filter((t,i,a)=>!i||t-a[i-1]>=tickMin())
 if(!cuts.length||cuts.length>100)return msg('Select a range containing 1 to 100 beat markers in this clip.')
 stop();remember();linked.clear()
 let origin=clone(c),starts=[c.start,...cuts],last
 for(let i=0;i<starts.length;i++){
  let start=starts[i],length=(starts[i+1]??end(origin))-start,offset=start-origin.start
  let piece=i?{...clone(origin),id:uid()}:c
  Object.assign(piece,{start,length,in:origin.in+offset,fx:motionSlice(origin,offset,length),audio:audioSlice(origin,offset,length)})
  if(i){delete piece.join;doc.clips.push(piece)}
  last=piece
 }
 for(let x of doc.clips)if(x.join?.from===c.id)x.join.from=last.id
 doc.selected=last.id;commit();msg('Split at '+cuts.length+' beats. Ctrl Z restores the clip.')
}
$('loopWork').onclick=toggleReplay
$('renderArea').onchange=optionsChanged

let binDrag=null
function hookBin(b,m){
 b.draggable=!b.disabled
 b.querySelectorAll('img').forEach(x=>x.draggable=false)
 b.ondragstart=e=>{
  if(!assets.get(m.key)?.ok||loading||busy){e.preventDefault();return}
  stop();binDrag=m;e.dataTransfer.effectAllowed='copy';e.dataTransfer.setData('application/x-edition',m.key)
 }
 b.ondragend=()=>{binDrag=null;resetDrop()}
}
function resetDrop(){
 $('sheet').querySelector('.landing')?.remove()
 if(!drag)guide(null)
}
function dropZone(e){
 let lane=e.target.closest('.row')
 if(!lane||e.target.closest('.strip')||e.clientX<$('sheet').getBoundingClientRect().left+scrollBox.scrollLeft+gutter)return
 let k=lane.dataset.kind,n=+lane.dataset.track,t=at(e),length=binDrag?.duration||0,hit=nearest(t,null,length,e.altKey)
 if(hit)t=hit.to
 let blocked=binDrag&&(k!==binDrag.kind||!valid({kind:k},n,t,length))
 return {lane,k,n,t,blocked,length}
}
window.ondragover=e=>{
 e.preventDefault();if(loading||busy||document.querySelector('dialog[open]'))return
 let zone=dropZone(e);resetDrop()
 if(!zone)return
 let {lane,t,k,n,blocked,length}=zone
 let g=document.createElement('div');g.className='landing'+(blocked?' blocked':'')
 g.style.left=gutter+t*pps()+'px';g.style.width=Math.max(4,length*pps())+'px'
 lane.append(g);guide(t,blocked?'Blocked':k.toUpperCase()+n)
 e.dataTransfer.dropEffect=blocked?'none':'copy'
}
window.addEventListener('dragleave',e=>{if(!e.relatedTarget)resetDrop()})
window.ondrop=e=>{
 e.preventDefault()
 let zone=dropZone(e),m=binDrag;binDrag=null;resetDrop()
 if(loading||busy||document.querySelector('dialog[open]'))return
 if(m){
  if(!zone||zone.blocked)return msg('Drop onto free space on a matching lane.')
  doc.lanes[zone.k]=zone.n;append(m,zone.t)
 }else if(e.dataTransfer.files.length)importFiles([...e.dataTransfer.files],zone)
}
function fadeHandles(b,c,p){
 if(!realClip(c)||!assets.get(c.key)?.peaks||b.offsetWidth<60)return
 for(let key of ['fadeIn','fadeOut']){
  let handle=b.querySelector('[data-fade='+key+']')
  if(!handle){
   handle=document.createElement('em');handle.dataset.fade=key;b.append(handle)
  }
  handle.title=(key==='fadeIn'?'Fade in':'Fade out')+' · Drag to adjust · '+(c.audio?.[key]||0).toFixed(2)+' s'
  handle.style[key==='fadeIn'?'left':'right']=limit((c.audio?.[key]||0)*p-5,11,b.offsetWidth-23)+'px'
  handle.style.top=key==='fadeIn'?'20px':'auto';handle.style.bottom=key==='fadeOut'?'4px':'auto'
 }
}
function changeFade(e){
 let {c,b,fade,x,oldFade}=drag
 if(Math.abs(e.clientX-x)<2&&!drag.moving)return
 drag.moving=true
 let d=limit(oldFade+(e.clientX-x)/pps()*(fade==='fadeIn'?1:-1),0,Math.min(c.length,60))
 drag.audio={...c.audio,[fade]:+d.toFixed(3)}
 paintClip(b,{...c,audio:drag.audio},assets.get(c.key),pps(),scrollBox.scrollLeft,viewWidth())
 guide(fade==='fadeIn'?c.start+d:end(c)-d,fade==='fadeIn'?'Fade in':'Fade out')
 msg('Audio fade · '+d.toFixed(3)+' s')
}
function mixToggle(kind,n,eye){
 stop();remember()
 if(eye){doc.hiddenVideo??={};doc.hiddenVideo[n]=!doc.hiddenVideo[n]}
 else doc.solo=doc.solo===kind+n?null:kind+n
 clearPlayers();commit()
 msg(eye?'Video visibility changed. Audio is independent.':doc.solo?'Solo · Only '+doc.solo.toUpperCase()+' audio will play and export.':'Solo off')
}
function mixButton(k,n){
 let b=document.createElement('button'),eye=k==='v',on=eye?!!doc.hiddenVideo?.[n]:doc.solo===k+n
 b.className='laneExtra'+(on?' engaged':'');b.textContent=eye?'':'S'
 if(eye)b.innerHTML='<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M1 10Q10-2 19 10Q10 22 1 10Z"/><circle cx="10" cy="10" r="3"/>'+(on?'<path d="M2 2L18 18"/>':'')+'</svg>'
 b.title=eye?(on?'Show video':'Hide video')+' · audio unchanged':on?'Disable solo':'Solo this track in preview and export'
 b.setAttribute('aria-label',b.title);b.setAttribute('aria-pressed',String(on));b.onclick=()=>mixToggle(k,n,eye)
 return b
}
function visibleClip(c){return c.kind!=='v'||!doc.hiddenVideo?.[c.track]}

function editShape(){
 let c=selected()
 return [c?.start,c?.in,c?.length,c?.track,c?.key,doc.fps,doc.clips.length,tabName==='Effects'?neighbor(c,-1)?.id:null,tabName==='Effects'?neighbor(c,1)?.id:null].join('/')
}
