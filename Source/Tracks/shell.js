const homeRoot=document.body
let recentList=[],homeGroup='',homeLoading=false,themeQueue=Promise.resolve()
$('themePick').value=document.documentElement.dataset.theme
$('themePick').onchange=()=>{
 const theme=$('themePick').value
 document.documentElement.dataset.theme=theme;schedulePaint()
 themeQueue=themeQueue.then(()=>api('theme',{theme})).catch(()=>{msg('Could not save theme');$('homeError').textContent='Could not save theme on this drive.'})
}
$('homeLogo').src=document.querySelector('header img').src
$('emptyAdd').onclick=()=>$('add').click()
$('createHome').onclick=()=>setup(true)
$('returnHome').onclick=enterEditor
document.querySelectorAll('#filters button').forEach(b=>b.onclick=()=>{homeGroup=b.dataset.group;drawRecent()})
for(let i=0;i<106;i++){
 let bar=document.createElement('i'),x=i/106
 let energy=(.6+.36*Math.cos(i*.19))*(.3+.7*Math.abs(Math.sin(i*9.065)+.25*Math.sin(i*.54)))
 bar.style.height=(3+energy*78)+'%';bar.style.opacity=.25+.7*Math.sin(x*Math.PI);$('homeArt').append(bar)
}
function enterEditor(){
 if(!homeRoot.classList.contains('atHome'))return
 homeRoot.classList.remove('atHome')
 $('home').inert=true
 for(let node of document.querySelectorAll('body>main,body>#timeline'))node.inert=false
 homeRoot.classList.add('entering')
 setTimeout(()=>homeRoot.classList.remove('entering'),240)
}
function homeKeys(e){
 if(e.target.matches('input,select,textarea'))return
 if(e.key==='Escape'&&!initializing)enterEditor()
 if(e.ctrlKey&&e.key.toLowerCase()==='n'){e.preventDefault();setup(true)}
 if(e.altKey&&e.key==='F4'&&bridge){e.preventDefault();closeStudio()}
}
async function openItem(item){
 if(homeLoading||loading)return
 homeLoading=true;$('homeError').textContent='Opening project…'
 try{
  let next=await api('open',{key:item.key})
  if(item.key.startsWith('save-')){next.id=uid();next.saveId=item.key.slice(5)}
  await load(next)
  $('homeError').textContent=''
 }catch{ $('homeError').textContent='Could not open this project. Check the project file and drive.' }
 finally{homeLoading=false}
}
function drawRecent(){
 let list=$('recent');list.replaceChildren()
 for(let b of $('filters').children)b.setAttribute('aria-pressed',String(b.dataset.group===homeGroup))
 let rows=recentList.filter(x=>x.key.startsWith(homeGroup))
 if(!rows.length){
  let empty=sx('div',list,'homeBlank')
  sx('b',empty,'',homeGroup==='save'?'No named projects yet':homeGroup?'No drafts yet':'Your projects will appear here')
  sx('p',empty,'',homeGroup==='save'?'Choose Save in the editor to keep a named version.':'Start a project and your edits will save automatically on this computer.')
 }
 for(let item of rows){
  let draft=item.key.startsWith('draft-')
  let b=sxBtn(list,'',()=>openItem(item),'homeItem');b.dataset.key=item.key
  let icon=sx('i',b);icon.innerHTML=draft?'<svg viewBox="0 0 24 24"><path d="M4 6v5h5M4 11a8 8 0 1 1 1 6M12 7v5l3 2"/></svg>':'<svg viewBox="0 0 24 24"><path d="M4 4h16v16H4zM9 8l6 4-6 4z"/></svg>'
  let title=sx('b',b,'',item.name);title.title=item.name
  sx('small',b,'',draft?'Draft':'Saved')
  sx('time',b,'',new Date(item.date).toLocaleString(undefined,{month:'short',day:'numeric',year:'numeric',hour:'numeric',minute:'2-digit'}))
  sx('span',b,'','↗')
 }
}
async function openHome(){
 if(speechTask){refreshPanel('Sync');msg('Finish or cancel lyric generation first.');return}
 if(loading||busy)return
 stop()
 if(!initializing&&!persist())return
 clearTimeout(saveZoom);saveZoom=0;clearTimeout(stepTimer)
 homeRoot.classList.add('atHome');$('home').inert=false
 for(let node of document.querySelectorAll('body>main,body>#timeline'))node.inert=true
 $('returnHome').hidden=initializing
 $('homeError').textContent='';homeGroup=''
 try{
  recentList=await api('list')
  let latest=recentList.find(x=>x.key.startsWith('draft-'))
  $('resumeHome').hidden=!latest
  if(latest){$('resumeHome').onclick=()=>openItem(latest);$('resumeHome').title='Resume '+latest.name}
  drawRecent()
  if(homeRoot.classList.contains('atHome')&&!document.querySelector('dialog[open]'))$('createHome').focus({preventScroll:true})
 }catch{ $('homeError').textContent='Could not read the projects folder.' }
}
