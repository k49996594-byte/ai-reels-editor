const $=id=>document.getElementById(id), ctx=$('frame').getContext('2d')
const clips=[], fields=['start','end','zoom','x','y','caption']
let current, playing=false, worker, result
const duration=c=>c.end-c.start
const total=(items=clips)=>items.reduce((s,c)=>s+runtime(c),0)
const time=t=>Math.floor(t/60)+':'+String(Math.floor(t%60)).padStart(2,'0')
function message(s=''){$('status').textContent=s}
function invalidate(){
  document.querySelector("video").pause()
  if(result) URL.revokeObjectURL(result)
  result=null
  $('result').hidden=true
  message()
}
function crop(c,dimensions=c.v){
  const {videoWidth:w,videoHeight:h}=dimensions
  const k=Math.min(w/1080,h/1920)/(c.curve?.base??c.zoom)
  const even=n=>2*Math.floor(n/2)
  const a=even(1080*k),b=even(1920*k)
  return [even((w-a)*c.x/100),even((h-b)*c.y/100),a,b]
}
function title(g,text){
  g.font='bold 64px sans-serif'
  g.textAlign='center'
  let lines=[], line=''
  for(const ch of text.trim()){
    if(ch==='\n'||g.measureText(line+ch).width>940){
      lines.push(line)
      line=''
    }
    if(ch!=='\n') line+=ch
  }
  if(line)lines.push(line)
  lines.reverse().forEach((s,i)=>{
    const w=g.measureText(s).width+44,y=1510-i*85
    g.fillStyle='#000c'
    g.fillRect(540-w/2,y-63,w,82)
    g.fillStyle='white'
    g.fillText(s,540,y)
  })
}
function draw(){
  if(!current)return
  const v=current.v
  if(v.readyState>=2){
    camera(current,v.currentTime)
    title(ctx,current.caption)
    previewWord(current,v.currentTime)
  }
  const t=total(clips.slice(0,clips.indexOf(current)))+Math.max(0,Math.min(duration(current),v.currentTime-current.start))/(current.rate||1)
  $('seek').max=total()
  $('seek').value=t
  $('clock').value=time(t)+' / '+time(total())
}
function stop(){
  stop.until=null
  playing=false
  current?.v.pause()
  $('play').textContent='▶'
  cancelAnimationFrame(stop.timer)
}
function list(){
  $('count').value=clips.length
  $('empty').hidden=$('hint').hidden=!!current
  $('settings').disabled=$('seek').disabled=$('play').disabled=$('save').disabled=!current
  $('list').replaceChildren()
  clips.forEach((c,i)=>{
    const box=document.createElement('div')
    if(c===current)box.className='active'
    function button(text,action,disabled=false){
      const b=document.createElement('button')
      b.textContent=text
      b.disabled=disabled
      b.onclick=()=>{stop();action()}
      box.append(b)
    }
    button((i+1)+' · '+runtime(c).toFixed(2)+' с · '+(c.original||c.file).name,()=>select(c))
    for(const d of [-1,1])button(d<0?'↑':'↓',()=>{
      checkpoint()
      clips.splice(i,1)
      clips.splice(i+d,0,c)
      invalidate()
      select(c)
    },!clips[i+d])
    button('Удалить',()=>{
      checkpoint()
      clips.splice(i,1)

      invalidate()
      select(clips[i]||clips.at(-1))
    })
    $('list').append(box)
  })
}
function select(c,t=c?.start){
  stop()
  current=c
  syncAI()
  list()
  if(!c){
    ctx.clearRect(0,0,1080,1920)
    $('clock').value='0:00 / 0:00'
    $('seek').value=0
    for(const id of fields)$(id).value=$(id).defaultValue
    return
  }
  for(const id of fields)$(id).value=c[id]
  c.v.playbackRate=c.rate||1
  c.v.currentTime=t
  draw()
}
async function openVideo(file,signal){
  signal.throwIfAborted()
  const v=document.createElement('video')
  v.playsInline=true
  v.preload='auto'
  const ok=await new Promise(resolve=>{
    const cancel=()=>finish(false)
    const finish=success=>{
      clearTimeout(timer)
      signal.removeEventListener('abort',cancel)
      v.onerror=v.onloadeddata=null
      resolve(success)
    }
    signal.addEventListener('abort',cancel)
    const timer=setTimeout(cancel,15000)
    v.onerror=cancel
    v.onloadeddata=()=>finish(true)
    v.src=URL.createObjectURL(file)
  })
  if(ok&&Number.isFinite(v.duration)&&v.duration>=.1&&v.videoWidth&&v.videoHeight)return v
  URL.revokeObjectURL(v.src)
  v.removeAttribute('src')
  v.load()
  signal.throwIfAborted()
  return null
}
async function convertVideo(file,signal,force=false){
  signal.throwIfAborted()
  const bar=$('importProgress')
  bar.removeAttribute('value')
  $('importText').textContent='Проверяю кодеки · '+file.name
  asr?.terminate()
  asr=null
  const task=new Worker('import.js?v=2')
  let result,cancel
  try{
    result=await new Promise((resolve,reject)=>{
      cancel=()=>reject(signal.reason)
      signal.addEventListener('abort',cancel)
      task.onerror=()=>reject(Error('Конвертация прервана. Проверьте свободную память устройства.'))
      task.onmessage=({data})=>{
        if(data.error)return reject(Error(data.error))
        if(data.bytes||data.retry)return resolve(data)
        if(data.percent)bar.value=data.percent/100
        $('importText').textContent=data.stage+' · '+data.codec+(data.percent?' · '+data.percent+'%':'')+' · '+file.name
      }
      const hevc=!!document.createElement('video').canPlayType('video/mp4; codecs="hvc1.1.6.L93.B0"')
      task.postMessage({file,force,hevc})
    })
  }finally{
    signal.removeEventListener('abort',cancel)
    task.terminate()
  }
  if(result.retry)return convertVideo(file,signal,true)
  const converted=new File([result.bytes],file.name.replace(/\.[^.]*$/,'')+'.mp4',{type:'video/mp4'})
  const v=await openVideo(converted,signal)
  if(!v&&result.copy)return convertVideo(file,signal,true)
  if(!v)throw Error('Браузер не открыл полученный MP4. Нужна поддержка H.264.')
  bar.value=1
  const [videoWidth,videoHeight]=result.size
  return {v,file:converted,original:file,sourceSize:{videoWidth,videoHeight},proxy:!result.copy}
}
async function load(files){
  if($('desk').disabled)return
  stop()
  invalidate()
  $('desk').disabled=$('save').disabled=true
  syncAI()
  const failed=[],first=clips.length
  const controller=new AbortController(),signal=controller.signal
  $('cancelImport').onclick=()=>controller.abort()
  $('cancelImport').hidden=false
  $('importProgress').hidden=false
  $('importInfo').hidden=false
  try{
    for(const source of files){
      $('importText').textContent='Открываю '+source.name
      $('importProgress').removeAttribute('value')
      try{
        const v=await openVideo(source,signal)
        if(!v&&!/^video\//i.test(source.type)&&!/[.](mov|qt|mp4|m4v)$/i.test(source.name))
          throw Error('Выберите видео MOV или MP4.')
        const media=v?{file:source,v}:await convertVideo(source,signal)
        media.v.onseeked=draw
        if(clips.length===first)checkpoint()
        clips.push({...media,start:0,end:Math.floor(media.v.duration*100+1e-7)/100,x:50,y:50,zoom:1,caption:''})
      }catch(e){
        if(signal.aborted)break
        failed.push(source.name+' — '+(e.message||'Ошибка импорта видео.'))
      }
    }
  }finally{
    $('cancelImport').hidden=true
    $('cancelImport').onclick=null
    $('desk').disabled=false
    select(clips[first]||current)
    const feedback=[...failed]
    if(signal.aborted)feedback.push('Импорт остановлен. Уже добавленные фрагменты сохранены.')
    else if(clips.slice(first).some(c=>c.proxy))feedback.push('Для просмотра создана лёгкая копия. Экспорт использует оригинал.')
    $('importInfo').hidden=!feedback.length
    $('importProgress').hidden=true
    $('importText').textContent=feedback.join(' · ')
    if(failed.length)message('Не удалось открыть видео — '+failed.join(' · '))
  }
}
$('add').onclick=$('choose').onclick=()=>$('files').click()
$('files').onchange=e=>{load([...e.target.files]);e.target.value=''}
window.ondragover=e=>e.preventDefault()
window.ondrop=e=>{e.preventDefault();load([...e.dataTransfer.files])}
for(const id of fields)$(id)[['start','end'].includes(id)?'onchange':'oninput']=()=>{
  stop()
  const c=current,value=id==='caption'?$(id).value:$(id).valueAsNumber
  const next={...c,[id]:value}
  if(!(next.start>=0&&next.end<=c.v.duration&&duration(next)>=.09999)){
    $(id).value=c[id]
    return message('Оставьте минимум 0,1 с в пределах исходника до '+c.v.duration.toFixed(2)+' с.')
  }
  invalidate()
  if(!$(id).dirty)checkpoint()
  $(id).dirty=true
  if(id==='zoom'){delete c.curve;delete c.travel}
  c[id]=value
  if(id==='start'||id==='end'){
    c.v.currentTime=id==='start'?value:value-.04
    $(id).dirty=false
    syncAI(true)
    list()
  }
  draw()
}
for(const id of ['caption','zoom','x','y'])$(id).onchange=()=>$(id).dirty=false
$('seek').oninput=e=>{
  let t=+e.target.value
  for(const c of clips){
    if(t<runtime(c)||c===clips.at(-1))return select(c,Math.min(c.end-.001,c.start+t*(c.rate||1)))
    t-=runtime(c)
  }
}
$('split').onclick=()=>{
  stop()
  const c=current,t=+c.v.currentTime.toFixed(2)
  if(t-c.start<.09999||c.end-t<.09999)return message('Передвиньте ползунок минимум на 0,1 с от края фрагмента.')
  checkpoint()
  let rightCurve
  if(c.move&&c.move!=='still'){
    const curve=cameraCurve(c)
    const middle=(curve.lo??0)+((curve.hi??1)-(curve.lo??0))*(t-c.start)/duration(c)
    c.curve={...curve,hi:middle}
    rightCurve={...curve,lo:middle}
  }
  const right={...c,start:t,curve:rightCurve??c.curve}
  c.end=t
  clips.splice(clips.indexOf(c)+1,0,right)
  invalidate()
  select(right)
}
function tick(){
  const c=current
  draw()
  if(stop.until&&c.v.currentTime>=stop.until)return stop()
  if(c.v.ended||c.v.currentTime>=c.end){
    const next=clips[clips.indexOf(c)+1]
    if(!next)return stop()
    if(next.v===c.v&&Math.abs(next.start-c.end)<1e-7&&!c.v.ended){
      // Preserve the media clock through a visual cut. Never seek backwards.
      current=next
      next.v.playbackRate=next.rate||1
      syncAI()
      list()
      for(const id of fields)$(id).value=next[id]
      draw()
      stop.timer=requestAnimationFrame(tick)
      return
    }
    select(next)
    return play()
  }
  stop.timer=requestAnimationFrame(tick)
}
function play(){
  if(current.v.currentTime>=current.end-.005)select(clips[0])
  playing=true
  $('play').textContent='Ⅱ'
  current.v.play().catch(e=>{if(e.name!=='AbortError'){stop();message('Ошибка воспроизведения')}})
  tick()
}
$('play').onclick=()=>playing?stop():play()
function finish(s){
  worker?.terminate()
  worker=null
  $('desk').disabled=$('save').disabled=false
  syncAI()
  $('cancel').hidden=true
  message(s)
}
$('cancel').onclick=()=>finish('Экспорт отменён')
$('save').onclick=async()=>{
  stop()
  invalidate()
  $('desk').disabled=$('save').disabled=true
  syncAI()
  asr?.terminate()
  asr=null
  $('cancel').hidden=false
  $('cancel').scrollIntoView({block:'center'})
  message('Подготовка экспорта… Оставьте вкладку открытой.')
  const fail=()=>finish('Ошибка экспорта. Попробуйте короткое видео MP4 и проверьте доступную память.')
  try{
    const job=worker=new Worker('export.js?v=16')
    job.onerror=fail
    job.onmessage=({data})=>{
      if(data.error)return fail()
      if(data.status)return message(data.status)
      result=URL.createObjectURL(new Blob([data],{type:'video/mp4'}))
      document.querySelector('video').src=document.querySelector('a[download]').href=result
      $('result').hidden=false
      finish('Готово! Проверьте ролик и скачайте его.')
      $('result').scrollIntoView()
    }
    const parts=[],sourceIds=new Map()
    const limits=limitsOf(liveGuide())
    for(const source of clips){
      const c={...source,bans:limitsOf(source.bans,limits)}
      enforceGuide(c,c.bans)
      const layer=document.createElement('canvas')
      layer.width=1080
      layer.height=1920
      title(layer.getContext('2d'),c.caption)
      const png=await new Promise(resolve=>layer.toBlob(resolve))
      if(job!==worker)return
      const offset=parts.reduce((s,p)=>s+p.len,0)
      const subtitles=await sequence(c,job,offset)
      if(job!==worker)return
      const overlay=await overlayData(c,offset)
      if(job!==worker)return
      if(!sourceIds.has(c.v))sourceIds.set(c.v,sourceIds.size)
      parts.push({sourceId:sourceIds.get(c.v),end:c.end,...overlay,...subtitles,smooth:c.smooth,file:c.original||c.file,start:c.start,len:runtime(c),crop:crop(c,c.sourceSize),png})
    }
    job.postMessage({parts,backing:allowedAudio(backing,limits),limits})
  }catch{fail()}
}
