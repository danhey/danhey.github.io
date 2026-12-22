'use strict'
const $=id=>document.getElementById(id), fmt=n=>n.toLocaleString('en-US')
const [blue,olive,orange,red,purple,grey,light]=meta.colors
const stars=rows.map((r,i)=>Object.assign({i},Object.fromEntries(meta.columns.map((c,j)=>[c,r[j]]))))
const ids=new Map(stars.map(s=>[s.id,s])), aliases=new Map(stars.filter(s=>s.huber_id).map(s=>[s.huber_id,s]))
// Hours from each visit start, following the previously reviewed eclipse windows.
const windowsById={L01176:[null,[10.3,15.9]],L04259:[null,[17.7,22]],L15471:[null,[-1,4.4]],L04089:[null,[14.8,20]],L05839:[[4.4,8],[14.6,19.5]],L01623:[null,[-1,4.3]],L04514:[[5.5,8],[17.3,22]]}
const special=meta.special.map(i=>ids.get(i)), channel=['L4 PSF','L4 aperture','L4 raw PSF','Huber']
const kinds={agree:'Agreed',change:'Reclassified',flag:'Flagged'}, marks={agree:'✓',change:'✎',flag:'⚑'}
const byName=id=>ids.get(id)||aliases.get(id)
const classes=meta.classes
const display=c=>c==='Delta Scuti'?'δ Scuti':c
for(const c of classes){
  $('cls').add(new Option(display(c),c))
  $('label').add(new Option(display(c),c))
}
function primaryReview(r){
  if(!r?.label)return ''
  return classes.includes(r.label)?r.label:(meta.groups[r.label]||'')
}
const size=60, storeKey='roman.lmc.review.v1'
let db,backend='memory',reviews=new Map(),queue=[],page=0,current=null,active=null,curves=null,periods=[],last=null,busy=false,prefer='hr',dirty=false,drafts=new Map()
function warn(msg){$('warning').textContent=msg;$('warning').hidden=!msg}
function memoryWarning(){warn('Browser storage unavailable. Reviews are in memory only. Download a backup before closing.')}
async function openStore(){
 try{
  db=await new Promise((resolve,reject)=>{
   const req=indexedDB.open(storeKey,1)
   req.onupgradeneeded=()=>req.result.createObjectStore('reviews',{keyPath:'id'})
   req.onerror=()=>reject(req.error)
   req.onsuccess=()=>resolve(req.result)
  })
  const data=await new Promise((resolve,reject)=>{
   const r=db.transaction('reviews').objectStore('reviews').getAll()
   r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error)
  })
  reviews=new Map(data.map(r=>[r.id,r]));backend='db'
 }catch(e){
  try{localStorage.setItem(storeKey+'.test','1');localStorage.removeItem(storeKey+'.test')
   reviews=new Map(JSON.parse(localStorage.getItem(storeKey)||'[]').map(r=>[r.id,r]));backend='local'
  }catch(e){memoryWarning()}
 }
}
async function persist(updates){
 if(backend==='db') await new Promise((res,rej)=>{
  const tx=db.transaction('reviews','readwrite'), st=tx.objectStore('reviews')
  tx.oncomplete=res;tx.onabort=()=>rej(tx.error)
  for(const [id,r] of updates) r?st.put(r):st.delete(id)
 })
 if(backend==='local'){
  const copy=new Map(reviews)
  for(const [id,r] of updates) r?copy.set(id,r):copy.delete(id)
  localStorage.setItem(storeKey,JSON.stringify([...copy.values()]))
 }
 for(const [id,r] of updates) r?reviews.set(id,r):reviews.delete(id)
 if(backend==='memory')memoryWarning()
}
function getPrefs(){try{return JSON.parse(localStorage.getItem(storeKey+'.prefs'))||{}}catch{return {}}}
function remember(){
 try{localStorage.setItem(storeKey+'.prefs',JSON.stringify({id:current?.id,group:$('group').value,cls:$('cls').value,status:$('status').value,prefer}))}catch{}
}
function pool(){
 const query=$('search').value.toUpperCase().trim()
 let s=$('group').value
 if(query)return stars.filter(o=>[o.id,o.huber_id,o.ogle_id,o.vsx_id,o.gaia_id].some(x=>x&&String(x).toUpperCase().includes(query)))
 let list=s==='special'?special:stars
 return list.filter(o=>(!$('cls').value||o.primary_class===$('cls').value)&&
  (s==='special'||(s==='all'&&o.id!=='P217-09253')||(s==='dsct'&&o.primary_class==='Delta Scuti')||
   (s==='pl'&&o.refined_class==='DSCT-like (P-L selected)')||(s==='direct'&&o.refined_class==='DSCT-like')||(s==='hub'&&o.hasH)||(s==='l4'&&o.hasL)||(s==='both'&&o.hasH&&o.hasL)||(s==='transit'&&o.transit)||(s==='new'&&o.uncatalogued)))
}
function rebuild(goal,advance=false){
 const all=pool(), st=$('search').value?'':$('status').value
 queue=all.filter(o=>{
  const r=reviews.get(o.id)
  return !st||(st==='todo'&&!r)||(st==='done'&&r)||st===r?.kind
 })
 const done=all.filter(o=>reviews.has(o.id)).length
 $('progress').max=all.length||1;$('progress').value=done
 $('stat').textContent=fmt(done)+' / '+fmt(all.length)
 $('storage').textContent=backend==='memory'?'Session only':fmt(reviews.size)+' saved locally'
 $('count').textContent=fmt(queue.length)+' stars'
 $('empty').hidden=!!queue.length;$('work').hidden=!queue.length
 let next=queue.includes(goal)?goal:queue[0]
 if(advance&&queue.length){
  const first=queue.find(o=>!reviews.has(o.id))
  next=queue.includes(goal)?goal:(first||queue.at(-1))
 }
 select(next)
}
function list(){
 const wrap=$('list')
 wrap.replaceChildren()
 for(const s of queue.slice(page*size,page*size+size)){
  const el=document.createElement('button'),r=reviews.get(s.id)
  el.textContent=s.id
  const sub=document.createElement('small')
  sub.textContent=display(primaryReview(r)||r?.label||s.primary_class)
  el.append(sub)
  if(r){const mark=document.createElement('em');mark.textContent=marks[r.kind];el.append(mark)}
  if(current===s)el.className='selected'
  el.onclick=()=>select(s);wrap.append(el)
 }
 $('page').textContent=queue.length?(page+1)+' / '+Math.ceil(queue.length/size):'–'
 $('pback').disabled=!page;$('pfwd').disabled=(page+1)*size>=queue.length
 const sel=wrap.querySelector('.selected')
 if(sel && (sel.offsetTop-wrap.offsetTop<wrap.scrollTop||sel.offsetTop-wrap.offsetTop+sel.clientHeight>wrap.scrollTop+wrap.clientHeight))sel.scrollIntoView({block:'nearest'})
}
const cache=new Map(),waiting=new Map()
function receive(j,str){
 const data=new Int16Array(Uint8Array.from(atob(str),v=>v.charCodeAt(0)).buffer)
 cache.set(j,data);if(cache.size>5)cache.delete(cache.keys().next().value)
}
function load(j){
 if(cache.has(j))return Promise.resolve(cache.get(j))
 if(waiting.has(j))return waiting.get(j)
 const req=new Promise((res,rej)=>{
  const sc=document.createElement('script')
  sc.src='lc/'+j+'.js'
  sc.onload=()=>{sc.remove();cache.has(j)?res(cache.get(j)):rej(Error('Missing records'))}
  sc.onerror=()=>{sc.remove();rej(Error('Missing local light curve file '+j))}
  document.head.append(sc)
 }).finally(()=>waiting.delete(j))
 waiting.set(j,req);return req
}
function unpack(arr,i){
 const total=times[1].length+times[2].length
 let off=(i%meta.shard)*4*total
 return [1,2].map(b=>channel.map((name,k)=>{
  const raw=arr.subarray(off,off+=times[b].length)
  return Array.from(raw,(v,j)=>v===-32768?null:{m:times[b][j],h:(times[b][j]-times[b][0])*24,y:v*.5,b,k}).filter(Boolean)
 }))
}
function form(){return {label:$('label').value,note:$('note').value,p:$('period').value,adopt:$('adopt').checked}}
function draft(){dirty=true;$('saveInfo').textContent='Draft · save with a decision';controls()}
function controls(){
 const valid=!!curves&&!!active?.length&&!busy
 $('agree').disabled=$('flag').disabled=!valid
 $('change').disabled=!valid||!$('label').value.trim()||$('label').value.trim()===current?.primary_class
 $('download').disabled=!valid;$('undo').disabled=!last||busy
}
let version=0
async function select(s){
 if(current&&dirty)drafts.set(current.id,form())
 const token=++version
 dirty=false;current=s;active=curves=null;zoom={};drag=null
 if(!s){page=0;list();controls();$('empty').append($('undo'));return}
 document.querySelector('.review .flex').append($('undo'))
 let i=queue.indexOf(s)
 page=Math.floor(i/size);list();remember()
 const r=reviews.get(s.id),draftState=drafts.get(s.id)
 $('place').textContent=fmt(i+1)+' of '+fmt(queue.length)
 $('prev').disabled=i===0;$('next').disabled=i===queue.length-1
 $('name').textContent=s.id;$('alias').textContent=s.huber_id&&s.huber_id!==s.id?' / '+s.huber_id:''
 $('position').textContent='RA '+s.ra.toFixed(6)+'°   ·   Dec '+s.dec.toFixed(6)+'°   ·   F146 '+s.F146.toFixed(2)+' mag'
 $('decision').textContent=r?kinds[r.kind]:'Unreviewed';$('decision').className=r?'saved':''
 $('proposed').replaceChildren(Object.assign(document.createElement('small'),{textContent:'Roman primary class'}),document.createTextNode(display(s.primary_class)))
 $('label').value=draftState?.label??(r?.kind==='change'?primaryReview(r):'')
 $('note').value=draftState?.note??r?.note??''
 $('adopt').checked=draftState?.adopt??!!r?.period
 $('saveInfo').textContent=draftState?'Unsaved draft':r?(r.schema===2?'Saved · ':'Earlier decision · ')+(r.label||'Flagged for follow-up'):'Decisions save and advance automatically'
 const info=[s.refined_class,s.ogle_sep!=null&&s.ogle_sep<.3?'OGLE type · '+s.ogle_type:null,s.lead,
  s.eclipse_coverage?'Coverage · '+s.eclipse_coverage:null,s.ogle_id&&s.ogle_sep<1?s.ogle_id+' ('+s.ogle_sep.toFixed(2)+'″)':s.uncatalogued?'No variability catalogue match within 1″':null,
  s.vsx_id&&s.vsx_sep<1?'VSX '+s.vsx_id:null,s.gaia_id&&s.gaia_sep<1?'Gaia '+s.gaia_id:null]
 $('evidence').textContent=info.filter(Boolean).join('   ·   ')||'Roman F146 observations'
 $('masklabel').hidden=!windowsById[s.id]
 $('mask').checked=!!windowsById[s.id]
 $('align').checked=!windowsById[s.id]&&/eclipse|^ecl-|dip|transit/i.test(s.refined_class+' '+s.classification_refined)
 periods=[]
 function add(name,p){if(p>0)periods.push([name,p])}
 add('Reviewed',r?.period)
 if(s.ogle_sep!=null&&s.ogle_sep<.3)add('OGLE',s.ogle_period)
 add(s.id==='L09821'||s.id==='L07432'?'Eclipse trial':'Pulsation trial',s.trial)
 add('Roman trial',s.roman_fold_d)
 periods.push(['Custom',null])
 $('basis').replaceChildren(...periods.map(([name,p],j)=>new Option(name,j)))
 $('basis').selectedIndex=0
 $('period').value=draftState?.p??periods[0][1]??''
 if(draftState)$('basis').selectedIndex=periods.length-1
 $('legend').textContent='Loading local observations…';$('samples').textContent=''
 for(const id of ['time','fold']){$(id).width=1}
 controls();diagram()
 try{
  const arr=await load(Math.floor(s.i/meta.shard))
  if(token!==version)return
  curves=unpack(arr,s.i)
  for(let k=0;k<4;k++)$('mode').querySelector('[value="'+k+'"]').disabled=!curves.some(b=>b[k].length)
  $('mode').options[1].disabled=!s.hasH||!s.hasL
  if($('mode').selectedOptions[0]?.disabled)$('mode').value='auto'
  plot()
 }catch(e){if(token===version)$('legend').textContent='Cannot display this star. '+e.message}
}
function move(delta){const s=queue[queue.indexOf(current)+delta];if(s)select(s)}
async function save(kind){
 if(!current||busy||$(kind).disabled)return
 const s=current,{label,note,p,adopt}=form()
 if(adopt&&!(+p>0&&Number.isFinite(+p)))return warn('Enter a positive period or uncheck the period box.')
 const record={id:s.id,kind,schema:2,label:kind==='agree'?s.primary_class:kind==='change'?label.trim():'',note,period:adopt?+p:null,updated:new Date().toISOString()}
 const old=reviews.get(s.id),goal=queue[queue.indexOf(s)+1]
 busy=true;controls()
 try{
  await persist([[s.id,record]])
  last={s,old};drafts.delete(s.id)
  if(backend!=='memory')warn('')
  if(current===s){
   dirty=false
   if($('search').value&&!goal){$('search').value='';rebuild(pool().includes(s)?s:null)}
   else rebuild(goal,true)
  }
 }catch(e){warn('Could not save. Keep this tab open and download a backup. '+e.message)}
 finally{busy=false;controls()}
}
function reset(s){$('search').value=$('cls').value=$('status').value='';$('group').value=s?.id==='P217-09253'?'transit':'all';rebuild(s)}
$('undo').onclick=async()=>{
 if(!last||busy)return
 busy=true;controls()
 try{
  const {s,old}=last
  await persist([[s.id,old]]);last=null
  if(pool().includes(s)){$('status').value='';rebuild(s)}else reset(s)
 }catch(e){warn(e.message)}finally{busy=false;controls()}
}
// Local canvas plots use the project's science palette and Palatino labels.
let zoom={},drag=null,hit={},images={}
function canvas(id){
 const el=$(id), w=el.clientWidth,h=el.clientHeight,d=window.devicePixelRatio||1
 el.width=w*d;el.height=h*d
 const ctx=el.getContext('2d')
 ctx.scale(d,d);ctx.font='12px Palatino, "Palatino Linotype", serif'
 return {ctx,w,h}
}
function line(c,x,y,a,b,color='#dce2e6'){
 c.strokeStyle=color;c.beginPath();c.moveTo(x,y);c.lineTo(a,b);c.stroke()
}
function label(c,t,x,y,align='center',color='#374754'){
 c.fillStyle=color;c.textAlign=align;c.fillText(t,x,y)
}
function axis(c,left,top,right,bot,x0,x1,y0,y1,xticks,yticks,ytitle,xtitle,background){
 const X=x=>left+(x-x0)/(x1-x0)*(right-left),Y=y=>top+(y-y0)/(y1-y0)*(bot-top)
 if(background)c.drawImage(background,left,top,right-left,bot-top)
 for(let v of xticks){
  if(!background)line(c,X(v),top,X(v),bot,'#f0f3f5')
  label(c,v,X(v),bot+14)
 }
 if(ytitle){
  for(let v of yticks){
   if(!background)line(c,left,Y(v),right,Y(v),'#e6ebef')
   label(c,v,left-5,Y(v)+4,'right')
  }
  c.save();c.translate(11,(bot+top)/2);c.rotate(-Math.PI/2);label(c,ytitle,0,0);c.restore()
 }
 c.strokeStyle='#92a1ad';c.strokeRect(left,top,right-left,bot-top)
 label(c,xtitle,(left+right)/2,bot+30)
 return {X,Y,left,top,right,bot,x0,x1}
}
function ticks(a,b,n){
 const d=(b-a)/n,k=10**Math.floor(Math.log10(d))
 const step=k*[1,2,2.5,5,10].find(x=>x*k>=d)
 let out=[]
 for(let u=Math.ceil(a/step);u<=Math.floor(b/step)&&out.length<15;u++)out.push(+((u*step).toPrecision(5)))
 return out
}
function diagram(){
 if(!current)return
 const s=current, hasHr=Number.isFinite(s.teff)&&Number.isFinite(s.logL)&&s.logL>=-.6&&s.logL<=3.8
 const type=prefer==='hr'&&hasHr?'hr':'cmd', hr=type==='hr'
 $('hr').disabled=!hasHr
 for(const k of ['hr','cmd'])$(k).className=type===k?'on':''
 const {ctx:c,w,h}=canvas('diagram'),[bounds,raw]=fields[type]
 if(!images[type]){
  const a=document.createElement('canvas');a.width=310;a.height=370
  const g=a.getContext('2d'), im=g.createImageData(310,370),bytes=atob(raw)
  for(let i=0;i<bytes.length;i++){
   const t=(bytes.charCodeAt(i)/255)**.68
   im.data.set([255-237*t,255-196*t,255-165*t,255],i*4)
  }
  g.putImageData(im,0,0);images[type]=a
 }
 const [x0,x1,y0,y1]=bounds
 const ax=axis(c,46,8,w-9,h-33,x0,x1,y0,y1,hr?[14000,11000,8000,5000]:[-1,0,1,2],hr?[0,1,2,3]:[15,17,19,21,23],hr?'log (L / L☉)':'F158₀ (mag)',hr?'Effective temperature (K)':'(F062 − F158)₀ (mag)',images[type])
 const x=hr?s.teff:s.colour_0,y=hr?s.logL:s.F158_0
 const ok=Number.isFinite(x)&&Number.isFinite(y),px=ax.X(x),py=ax.Y(y)
 const visible=ok&&px>=ax.left&&px<=ax.right&&py>=ax.top&&py<=ax.bot
 if(visible){
  c.beginPath();c.arc(px,py,6,0,Math.PI*2)
  c.strokeStyle='white';c.lineWidth=4;c.stroke()
  c.strokeStyle=red;c.lineWidth=2.2;c.stroke()
  c.beginPath();c.arc(px,py,2.3,0,Math.PI*2);c.fillStyle=red;c.fill()
 }
 $('coords').textContent=ok?(hr?'≈ '+fmt(Math.round(x))+' K   ·   log L/L☉ '+y.toFixed(2):'Colour '+x.toFixed(2)+'   ·   F158₀ '+y.toFixed(2)):'No reliable dereddened CMD match'
 $('quality').textContent=[hr?'Estimated at LMC distance':!hasHr?'H–R unavailable':'Dereddened Roman PSF',s.foreground?'Possible foreground':null,s.unblended===false?'Crowding':null,s.well_measured===false?'Uncertain photometry':null,s.map_ok===false?'Extinction map flag':null,ok&&!visible?'Outside plot range':null].filter(Boolean).join(' · ')
}
function chart(id,fold=false){
 const {ctx:c,w,h}=canvas(id),p=+$('period').value,points=[],sets=fold?[0]:[1,2]
 hit[id]=[]
 if(fold&&!(p>0)){
  label(c,'No adopted period for this star',w/2,h/2-5)
  label(c,'Enter a trial period in days to fold both visits.',w/2,h/2+15)
  return
 }
 const origin=times[1][0]
 for(const set of active){
  const cut=fold&&$('mask').checked&&windowsById[current.id]?.[set.b-1]
  const lev=fold&&$('align').checked?set.data.map(q=>q.y).sort((a,b)=>a-b)[Math.floor(.2*set.data.length)]:0
  for(const q of set.data){
  if(cut&&q.h>=cut[0]&&q.h<=cut[1])continue
  const x=fold?((q.m-origin)/p)%1:q.h
  const key=fold?0:q.b,range=zoom[id+key]
  if(range&&(x<range[0]||x>range[1]))continue
  points.push({...q,y:q.y-lev,key,x,color:set.color})
  }
 }
 const values=points.map(q=>q.y).sort((a,b)=>a-b),n=values.length
 let slice=$('scale').value==='tight'?Math.floor(n*.01):0
 const lo=values[slice]??-5,hi=values[n-1-slice]??5,margin=Math.max(1,.08*(hi-lo))
 const bot=h-34,top=7,split=60+(w-85)*.31
 for(const b of sets){
  const left=b===2?split+14:60,right=b===1?split:w-10
  const [a,z]=zoom[id+b]||[0,fold?1:b===1?7:21.35]
  const title=fold?'Phase · both visits':(right-left<135?'V':'Visit ')+b+' (h)'
  const ax=axis(c,left,top,right,bot,a,z,lo-margin,hi+margin,ticks(a,z,Math.max(2,(right-left)/49)),ticks(lo-margin,hi+margin,Math.max(2,(bot-top)/25)),b===2?'':'Δ F146 (mmag)',title)
  const marks=[]
  c.save();c.beginPath();c.rect(left,top,right-left,bot-top);c.clip()
  for(const q of points){
   if(q.key!==b)continue
   const x=ax.X(q.x),y=ax.Y(q.y)
   c.fillStyle=q.color;c.globalAlpha=.72
   c.beginPath();c.arc(x,y,1.55,0,Math.PI*2);c.fill()
   marks.push({x,y,q})
  }
  c.restore()
  if(!marks.length)label(c,right-left<140?'No data':'No data in this view',(left+right)/2,(top+bot)/2)
  hit[id].push({...ax,marks,b})
 }
}
function plot(){
 if(!curves)return
 const mode=$('mode').value,preferHub=current.curve_source==='Huber'
 active=[]
 for(const [index,block] of curves.entries()){
  const keys=mode==='compare'?[0,3]:mode==='auto'?[(preferHub?[3,0,1,2]:[0,3,1,2]).find(k=>block[k].length)]:[+mode]
  for(const k of keys){
   if(!block[k]?.length)continue
   active.push({data:block[k],k,b:index+1,color:mode==='compare'?(k===3?olive:blue):index?olive:blue})
  }
 }
 $('legend').replaceChildren()
 for(const s of active){
  const el=document.createElement('span');el.style.setProperty('--dot',s.color)
  const det=current[(s.k===3?'hub':'l4')+s.b]
  el.textContent='V'+s.b+' · '+channel[s.k]+' · WFI'+String(det).padStart(2,'0')
  $('legend').append(el)
 }
 $('samples').textContent=fmt(active.reduce((x,y)=>x+y.data.length,0))+' samples · drag to zoom'
 const p=+$('period').value
 $('hours').textContent=p>0?(p<1/24?(p*1440).toFixed(2)+' min':(p*24).toFixed(3)+' h'):''
 $('foldInfo').textContent=p>0?($('align').checked?'20th percentile by visit':'Median centred by visit')+' · phase zero at visit 1 start':'No period assumed'
 chart('time');chart('fold',true);controls()
}
for(const id of ['time','fold']){
 const el=$(id)
 el.onpointerdown=e=>{
  const ax=hit[id]?.find(a=>e.offsetX>=a.left&&e.offsetX<=a.right)
  if(ax){drag={ax,x:e.offsetX};el.setPointerCapture(e.pointerId)}
 }
 el.onpointermove=e=>{
  $('tip').hidden=true
  if(drag)return
  const a=hit[id]?.find(a=>e.offsetX>=a.left&&e.offsetX<=a.right)
  if(!a)return
  let best=9,q
  for(const r of a.marks){const d=Math.hypot(e.offsetX-r.x,e.offsetY-r.y);if(d<best){best=d;q=r.q}}
  if(q){
   $('tip').textContent=channel[q.k]+' · V'+q.b+' · MJD '+q.m.toFixed(6)+' · '+q.y.toFixed(1)+' mmag'
   $('tip').style.left=Math.max(4,Math.min(innerWidth-320,e.clientX+12))+'px'
   $('tip').style.top=Math.max(0,e.clientY-34)+'px';$('tip').hidden=false
  }
 }
 el.onpointerleave=()=>$('tip').hidden=true
 el.onpointercancel=()=>drag=null
 el.onpointerup=e=>{
  if(!drag)return
  const {ax,x}=drag;drag=null
  const xx=Math.min(ax.right,Math.max(ax.left,e.offsetX))
  if(Math.abs(x-xx)<9)return
  zoom[id+ax.b]=[Math.min(x,xx),Math.max(x,xx)].map(u=>ax.x0+(ax.x1-ax.x0)*(u-ax.left)/(ax.right-ax.left))
  plot()
 }
 el.ondblclick=()=>{zoom={};plot()}
}
function download(name,type,text){
 const a=document.createElement('a')
 a.download=name;a.href=URL.createObjectURL(new Blob([text],{type}));document.body.append(a);a.click();a.remove()
 setTimeout(()=>URL.revokeObjectURL(a.href),30000)
}
function csv(name,records){
 const quote=x=>'"'+String(x??'').replaceAll('"','""')+'"'
 download(name+'.csv','text/csv;charset=utf-8',records.map(r=>r.map(quote).join(',')).join('\r\n')+'\r\n')
}
$('download').onclick=()=>csv(current.id+'_F146',[['id','visit','source','mjd','offset_mmag'],...active.flatMap(s=>s.data.map(q=>[current.id,q.b,channel[q.k],q.m,q.y]))])
$('export').onclick=()=>{
 const data=[['id','huber_id','ra','dec','F146','original_class','roman_class','decision','manual_class','review_period_days','notes','updated_utc','primary_class','manual_primary','review_basis']]
 for(const s of stars){
  const r=reviews.get(s.id)
  if(r)data.push([s.id,s.huber_id,s.ra,s.dec,s.F146,s.classification_refined,s.refined_class,r.kind,r.label,r.period,r.note,r.updated,s.primary_class,primaryReview(r),r.schema===2?"primary":"legacy"])
 }
 csv('lmc_manual_classifications',data)
}
$('backup').onclick=()=>download('roman_reviews_'+new Date().toISOString().slice(0,10)+'.json','application/json',JSON.stringify({format:storeKey,reviews:[...reviews.values()]},null,2))
$('restore').onclick=()=>$('upload').click()
$('upload').onchange=async e=>{
 const file=e.target.files[0];e.target.value=''
 if(!file||busy)return
 try{
  const data=JSON.parse(await file.text())
  if(data.format!==storeKey||!Array.isArray(data.reviews))throw Error('Select a Roman review backup.')
  const updates=data.reviews.map(r=>{
   if(!ids.has(r.id)||!Object.hasOwn(kinds,r.kind)||typeof r.note!=='string'||typeof r.label!=='string'||(r.period!=null&&!(Number.isFinite(r.period)&&r.period>0)))throw Error('Invalid backup record')
   return [r.id,r]
  })
  const conflicts=updates.filter(([i])=>reviews.has(i)).length
  if(!confirm('Import '+updates.length+' saved reviews? This will replace '+conflicts+' existing reviews with matching IDs.'))return
  busy=true;controls();await persist(updates);last=null;rebuild(current)
 }catch(e){warn('Import failed. '+e.message)}finally{busy=false;controls()}
}
for(const k of ['group','cls','status'])$(k).onchange=()=>{
 $('search').value=''
 if(k==='group'&&['dsct','direct','pl'].includes($('group').value))$('cls').value=''
 if(k==='cls'&&$('cls').value&&$('cls').value!=='Delta Scuti'&&['dsct','direct','pl'].includes($('group').value))$('group').value='all'
 rebuild(pool().find(s=>!reviews.has(s.id)))
}
$('search').oninput=()=>rebuild()
$('search').onkeydown=e=>{if(e.key==='Enter')e.target.blur()}
$('all').onclick=$('clear').onclick=()=>reset()
$('next').onclick=()=>move(1);$('prev').onclick=()=>move(-1)
$('pback').onclick=()=>{page--;list();$('list').scrollTop=0}
$('pfwd').onclick=()=>{page++;list();$('list').scrollTop=0}
$('skip').onclick=()=>{if(queue.at(-1)===current)select(queue[0]);else move(1)}
for(const k of ['agree','change','flag'])$(k).onclick=()=>save(k)
for(const k of ['label','note','adopt'])$(k).oninput=draft
for(const k of ['hr','cmd'])$(k).onclick=()=>{prefer=k;remember();diagram()}
for(const k of ['mode','scale','align','mask'])$(k).onchange=()=>{zoom={};plot()}
$('resetZoom').onclick=()=>{zoom={};plot()}
function updatePeriod(p,custom){
 if(custom)$('basis').selectedIndex=periods.length-1
 $('period').value=p||'';delete zoom.fold0;plot()
 if($('adopt').checked)draft()
}
$('period').oninput=()=>{delete zoom.fold0;$('basis').selectedIndex=periods.length-1;plot();if($('adopt').checked)draft()}
$('basis').onchange=()=>updatePeriod(periods[$('basis').selectedIndex][1],false)
$('half').onclick=()=>updatePeriod(+$('period').value/2,true)
$('twice').onclick=()=>updatePeriod(+$('period').value*2,true)
$('help').onclick=()=>$('guide').showModal();$('close').onclick=()=>$('guide').close()
window.addEventListener('keydown',e=>{
 if(e.ctrlKey||e.metaKey||e.altKey||e.repeat||$('guide').open||!current||e.target.matches('input,select,textarea'))return
 const action={a:'agree',f:'flag',s:'skip',c:'change',arrowleft:'prev',arrowright:'next','?':'help'}[e.key.toLowerCase()]
 if(action){e.preventDefault();if(action==='change'&&$('change').disabled)$('label').focus();else $(action).click()}
})
window.addEventListener('resize',()=>{if(current){diagram();plot()}})
window.addEventListener('beforeunload',e=>{if(dirty||drafts.size||busy||(backend==='memory'&&reviews.size)){e.preventDefault();e.returnValue=''}})
async function start(){
 await openStore()
 const prefs=getPrefs()
 for(const k of ['group','cls','status'])if(prefs[k]&&[...$(k).options].some(o=>o.value===prefs[k]))$(k).value=prefs[k]
 if(meta.groups[prefs.cls])$('cls').value=meta.groups[prefs.cls]
 prefer=prefs.prefer||'hr'
 const sample=location.hash.slice(1).toLowerCase()
 if(['dsct','pl','direct'].includes(sample)){
  $('group').value=sample;$('cls').value=$('status').value=''
  rebuild(pool().find(s=>!reviews.has(s.id)));return
 }
 const exact=byName(location.hash.slice(1).toUpperCase())
 if(exact&&!pool().includes(exact))reset(exact)
 else if(exact){$('status').value='';rebuild(exact)}
 else rebuild(exact||byName(prefs.id)||pool().find(s=>!reviews.has(s.id)))
}
start().catch(e=>warn('Could not open review data. '+e.message))
