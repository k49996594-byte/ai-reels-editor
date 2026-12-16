const defaults={visible:true,textMotion:'fade',motionSpeed:1,motionPower:85,font:'sans-serif',size:80,ink:'#ffffff',accent:'#81f4c6',outline:'#000000',stroke:9,position:68}
const historyStack=[]
let jobAI,planItems=[],bound,asr
const note=s=>$('notice').textContent=s
const normal=s=>s.toLowerCase().replace(/[^а-яёa-z0-9]/gi,'')
const styleOf=c=>({...defaults,...c.style})
const inside=(c,w)=>w.end>c.start&&w.start<c.end
function release(old){
  const used=new Set([...clips,...historyStack.flatMap(s=>s.clips)].map(c=>c.v))
  for(const {v} of old)if(!used.has(v))URL.revokeObjectURL(v.src)
}
function checkpoint(){
  historyStack.push({record:$('planRecord').textContent,backing,clips:clips.map(c=>({...c})),index:clips.indexOf(current),t:current?.v.currentTime})
  if(historyStack.length>15)release(historyStack.shift().clips)
  $('undo').disabled=false
}
function closePlan(){
  $('proofList').replaceChildren()
  $('picks').replaceChildren()
  planItems=[]
  $('review').hidden=true
  $('changes').replaceChildren()
}
function syncAI(force=false){
  const c=current
  $('studio').disabled=$('desk').disabled
  $('ai').disabled=!c||$('desk').disabled
  $('undo').disabled=!historyStack.length||$('desk').disabled
  const changed=force||bound!==c
  if(changed){closePlan();note('')}
  bound=c
  $('target').textContent=c?'Выбран фрагмент '+(clips.indexOf(c)+1)+' · '+c.file.name+' · '+duration(c).toFixed(2)+' с. Для всего ролика отметьте «Все фрагменты».':'Добавьте видео и выберите фрагмент.'
  if(!changed)return
  $('words').replaceChildren()
  $('transcript').hidden=true
  if(!c)return
  for(const [id,value] of Object.entries(styleOf(c))){
    if(!$(id))continue
    if(id==='visible')$(id).checked=value
    else $(id).value=value
  }
  for(const b of $('presets').children)b.setAttribute('aria-pressed',b.dataset.style===c.style?.preset)
  ;(c.words||[]).forEach((word,i)=>{
    if(!inside(c,word))return
    $('transcript').hidden=false
    const row=document.createElement('div')
    const star=document.createElement('button')
    const update=changes=>{
      checkpoint()
      invalidate()
      closePlan()
      c.words=c.words.map((w,j)=>i===j?{...w,...changes}:w)
      star.setAttribute('aria-pressed',!!c.words[i].key)
      draw()
    }
    row.append(listen(c,()=>c.words[i].start,()=>c.words[i].end))
    for(const [key,label] of [['start','Начало'],['end','Конец'],['text','Слово']]){
      const input=document.createElement('input')
      input.setAttribute('aria-label',label+' '+(i+1))
      if(key!=='text'){input.type='number';input.step='.01'}
      else input.maxLength=48
      input.value=word[key]
      input.onchange=()=>{
        const value=key==='text'?input.value.trim():input.valueAsNumber
        const w={...c.words[i],[key]:value}
        if(!(w.start>=Math.max(0,c.words[i-1]?.end||0)&&w.end<=(c.words[i+1]?.start??c.v.duration)&&w.end>w.start&&inside(c,w))){
          input.value=c.words[i][key]
          return note('Проверьте время. Слова не должны пересекаться.')
        }
        update({[key]:value})
        note('')
      }
      row.append(input)
    }
    star.textContent='★'
    star.title='Ключевое слово'
    star.setAttribute('aria-pressed',!!word.key)
    star.onclick=()=>update({key:!c.words[i].key})
    row.append(star)
    $('words').append(row)
  })
}
$('undo').onclick=()=>{
  const state=historyStack.pop()
  invalidate()
  showRecord(state.record)
  backing=state.backing
  release(clips.splice(0,clips.length,...state.clips))
  select(clips[state.index],state.t)
  note('Действие отменено.')
}
for(const [id,value] of Object.entries(defaults)){
  const input=$(id)
  input.oninput=()=>{
    if(!input.checkValidity()||input.value==='')return
    if(!input.dirty)checkpoint()
    input.dirty=true
    invalidate()
    closePlan()
    const group=$('allClips').checked?clips:[current]
    for(const clip of group){
      clip.style={...clip.style,[id]:id==='visible'?input.checked:typeof value==='number'?+input.value:input.value}
      if(id==='textMotion')clip.captions={...clip.captions,animated:input.value!=='static',highlight:true}
      if(id==='ink'||id==='accent')clip.style[id+'Chosen']=true
    }
    draw()
  }
  input.onchange=()=>{input.dirty=false;input.value=styleOf(current)[id]}
}
function listen(c,from,to){
  const button=document.createElement('button')
  button.textContent='▶'
  button.title='Прослушать с контекстом'
  button.onclick=()=>{
    stop()
    c.v.currentTime=Math.max(c.start,from()-.25)
    stop.until=Math.min(c.end,to()+.25)
    play()
  }
  return button
}
// Preview and export both sample the same timed cue in output seconds.
function cuesFor(c,s){
  const cues=[],rate=c.rate||1
  const words=(c.words||[]).filter(w=>inside(c,w)&&w.text.trim())
  const mode=c.bans?.staticText?'static':s.textMotion
  for(const w of words){
    const start=(Math.max(w.start,c.start)-c.start)/rate,end=(Math.min(w.end,c.end)-c.start)/rate
    const prev=cues.at(-1)
    if(!prev||prev.tokens.length>=3||start-prev.end>.28||/[.!?…]$/.test(prev.tokens.at(-1).w.text)){
      cues.push({start,end,mode,tokens:[]})
    }
    const cue=cues.at(-1)
    cue.tokens.push({w,start,end})
    cue.end=end
  }
  return cues
}
function textFrame(cue,t,s){
  const {start,end,mode,tokens}=cue
  if(t<start||t>=end)return null
  let i=tokens.findLastIndex(x=>x.start<=t)
  const active=tokens[i]
  const group=mode==='fade'||mode==='groups'
  const elapsed=t-(group?start:active.start)
  const duration=Math.min(group?end-start:active.end-active.start,.32/s.motionSpeed)
  const u=clamp(elapsed/Math.max(.001,duration),0,1)
  const strength=s.motionPower/100
  const ease=u*u*(3-2*u)
  const rising=(1-ease)*strength
  const pulse=mode==='pulse'?Math.sin(Math.PI*u)*strength:0
  const lit=mode==='highlight'&&t<active.end
  return {i,lit,pulse,rising,mode,key:[group||mode==='static'?0:i,lit,mode==='static'?0:Math.round(1000*(mode==='pulse'?pulse:rising))].join('/')}
}
function renderCue(g,c,cue,state,s,y){
  const {mode,i,lit,rising,pulse}=state
  const line=cue.tokens.map(t=>t.w)
  const highlight=!c.bans?.noAccent&&c.captions?.highlight!==false
  const show=mode==='words'?i+1:line.length
  const display=w=>s.preset==='dynamic'?w.text.toUpperCase():w.text
  g.save()
  g.font=(s.preset==='premium'?'italic 600 ':s.preset==='minimal'?'500 ':'700 ')+s.size+'px '+s.font
  const widths=line.map(w=>g.measureText(display(w)).width)
  const gap=g.measureText(' ').width
  const width=widths.reduce((a,b)=>a+b,0)+gap*(line.length-1)
  const scale=Math.min(mode==='pulse'?0.93:1,915/Math.max(width,1))
  g.translate(540,y+(mode==='groups'?38*rising:0))
  if(mode==='fade'||mode==='groups')g.globalAlpha=1-.92*rising
  const size=scale*(mode==='groups'?1-.24*rising:1)
  g.scale(size,size)
  g.textAlign='center'
  g.textBaseline='middle'
  g.lineJoin='round'
  g.strokeStyle=s.outline
  g.lineWidth=s.stroke
  g.shadowColor='rgba(0,0,0,.65)'
  g.shadowBlur=8
  g.shadowOffsetY=3
  function pill(left,w,fill,pad){
    g.save()
    g.shadowBlur=0
    g.shadowOffsetY=0
    g.fillStyle=fill
    g.beginPath()
    g.roundRect(left-pad,-s.size*.72,w+pad*2,s.size*1.42,20)
    g.fill()
    g.restore()
  }
  if(s.preset==='expert'||s.preset==='podcast'){
    const visible=widths.slice(0,show).reduce((a,b)=>a+b,0)+gap*(show-1)
    pill(-width/2,visible,s.preset==='expert'?'#0e192ee8':'#120f21de',24)
  }
  let x=-width/2
  for(let j=0;j<show;j++){
    const w=line[j],active=j===i,emphasis=highlight&&active&&lit
    if(emphasis&&s.preset==='podcast')pill(x,widths[j],'#713eca',gap*.45)
    g.save()
    g.translate(x+widths[j]/2,0)
    if(active&&mode==='words')g.globalAlpha=1-.8*rising
    if(active&&pulse){
      const grow=1+Math.min(.23,gap*1.7/Math.max(widths[j],1))*pulse
      g.scale(grow,1+.23*pulse)
    }
    g.fillStyle=highlight&&(w.key||emphasis)?s.accent:s.ink
    if(emphasis){
      g.shadowColor=s.accent
      g.shadowBlur=4+18*s.motionPower/100
      g.translate(0,-8*s.motionPower/100*(1-rising))
    }
    if(s.stroke)g.strokeText(display(w),0,0)
    g.fillText(display(w),0,0)
    g.restore()
    x+=widths[j]+gap
  }
  g.restore()
}
function previewWord(c,t){
  if(!c.words)return
  const s=styleOf(c),at=(t-c.start)/(c.rate||1)
  if(!s.visible)return
  const cue=cuesFor(c,s).find(q=>q.start<=at&&q.end>at)
  if(cue)renderCue(ctx,c,cue,textFrame(cue,at,s),s,Math.round(s.position*19.2))
}
async function sequence(c,job,offset){
  const s=styleOf(c)
  if(!s.visible||!c.words?.length)return {}
  const cues=cuesFor(c,s)
  if(!cues.length)return {}
  const frames=[],canvas=document.createElement('canvas')
  canvas.width=1080
  canvas.height=224
  const g=canvas.getContext('2d')
  const first=Math.round(offset*30),count=Math.round((offset+runtime(c))*30)-first
  let index=0,last=null
  for(let n=0;n<count;n++){
    if(worker!==job)return {}
    const at=Math.max(0,(n+first)/30-offset)+1e-7
    while(index<cues.length&&cues[index].end<=at)index++
    const cue=cues[index],state=cue&&textFrame(cue,at,s)
    const key=state?index+'-'+state.key:'blank'
    if(key===last)continue
    last=key
    g.clearRect(0,0,1080,224)
    if(state)renderCue(g,c,cue,state,s,112)
    frames.push({index:n,png:await new Promise(resolve=>canvas.toBlob(resolve))})
  }
  return {frames,top:Math.round(s.position*19.2)-112}
}
function mixSpeech(channels){
  const a=new Float32Array(channels[0].length)
  // Compare power every 100 ms, as cancellation may only affect part of a file.
  for(let i=0;i<a.length;i+=1600){
    const end=Math.min(a.length,i+1600)
    let loudest=0,strongest,mixed=0
    for(const channel of channels){
      let energy=0
      for(let j=i;j<end;j++){
        energy+=channel[j]**2
        a[j]+=channel[j]/channels.length
      }
      if(energy>loudest){loudest=energy;strongest=channel}
    }
    for(let j=i;j<end;j++)mixed+=a[j]**2
    if(mixed<.2*loudest)a.set(strongest.subarray(i,end),i)
  }
  return a
}
async function samples(c){
  const job=jobAI,n=Math.round(duration(c)*16000)
  const start=Math.round(c.start*16000)
  try{
    const decoder=new OfflineAudioContext(1,1,16000)
    const data=await decoder.decodeAudioData(await c.file.arrayBuffer())
    if(data.length-start<n-320)throw Error()
    return mixSpeech(Array.from({length:data.numberOfChannels},(_,i)=>data.getChannelData(i).subarray(start,start+n)))
  }catch{
    if(jobAI!==job)throw Error()
    $('phase').textContent='Повторно извлекаю звук через FFmpeg…'
    const reader=new Worker('audio.js?v=1')
    try{
      const channels=await new Promise((resolve,reject)=>{
        if(job)job.cancelAudio=()=>reject(Error())
        reader.onerror=reject
        reader.onmessage=({data})=>data.error?reject(Error()):resolve(data.channels)
        reader.postMessage({file:c.file,start:c.start,len:duration(c)})
      })
      if(!channels[0].length)throw Error()
      if(channels[0].length<n-1600){
        $('speechReport').textContent+='Аудиодорожка короче выбранного видео: доступно '+(channels[0].length/16000).toFixed(2)+' с из '+duration(c).toFixed(2)+' с. '
      }
      return mixSpeech(channels)
    }finally{reader.terminate();if(job)delete job.cancelAudio}
  }
}
function pauses(a,c,min){
  // A video may end later than its audio stream. Count that tail only for
  // silence detection, never as decoded or transcribed samples.
  const result=[]
  let start=0
  for(let i=0;i<=a.length;i+=320){
    let sum=0
    for(let j=i;j<Math.min(i+320,a.length);j++)sum+=a[j]*a[j]
    if(sum/320>.000025||i+320>=a.length){
      const stop=i+320>=a.length&&sum/320<=.000025?duration(c)*16000:i
      if(stop-start>=min*16000)result.push({start:c.start+start/16000+.16,end:c.start+stop/16000-.16,label:'Тихая пауза',checked:true})
      start=i+320
    }
  }
  return result
}
function whisper(audio,c){
  const model=$('speechModel').value
  if(asr&&asr.model!==model){asr.terminate();asr=null}
  asr??=new Worker('speech.js?v=6',{type:'module'})
  asr.model=model
  $('speechProgress').removeAttribute('value')
  $('phase').textContent='Подготовка Whisper…'
  return new Promise((resolve,reject)=>{
    asr.onerror=reject
    asr.onmessage=({data})=>{
      if(data.progress!=null)$('speechProgress').value=data.progress
      if(data.status)$('phase').textContent=data.status
      else if(data.error)reject(Error(data.error))
      else{
        const gaps=data.warnings.map(pair=>pair.map(t=>(c.start+t).toFixed(1)).join('–'))
        const last=data.chunks.at(-1)?.timestamp[1]||0
        const warning=gaps.length?' Проверьте звук или метки на участках исходника (с): '+gaps.slice(0,6).join(', ')+(gaps.length>6?' и ещё '+(gaps.length-6):'')+'.':''
        $('speechReport').textContent+='Whisper '+model+' · обработано '+audioSeconds.toFixed(2)+' с из '+duration(c).toFixed(2)+' с · слов: '+data.chunks.length+' · конец последнего слова: '+last.toFixed(2)+' с от начала фрагмента.'+warning+' '
        resolve(data.chunks)
      }
    }
    const audioSeconds=audio.length/16000
    asr.postMessage({audio,model,cleanup:$('cleanup').checked,language:$('language').value},[audio.buffer])
  })
}
function timestamps(chunks,c){
  const words=[]
  const round=t=>Math.round(t*100)/100
  for(const {timestamp:[a,b],text} of chunks){
    if(!text.trim()||a==null)continue
    const start=Math.max(words.at(-1)?.end??c.start,round(c.start+a))
    const end=Math.min(c.end,round(c.start+(b??a+.35)))
    if(end>start)words.push({start,end,text:text.trim()})
  }
  return words
}
function lock(busy){
  $('speechProgress').removeAttribute('value')
  if(busy)$('speechReport').textContent=''
  $('busy').hidden=!busy
  if(busy)$('busy').scrollIntoView({block:'nearest'})
  $('desk').disabled=$('save').disabled=busy
  syncAI()
}
$('abort').onclick=()=>{
  jobAI?.cancelAudio?.()
  jobAI=null
  asr?.terminate()
  asr=null
  lock(false)
  note('Обработка остановлена. Монтаж не изменён.')
}
const examples=['Добавь субтитры','Убери паузы длиннее 1 с','Убери повторы','Удали слова-паразиты','Выдели слово радуга','Увеличь масштаб до 120%','Скрой субтитры']
for(const s of examples){
  const b=document.createElement('button')
  b.textContent=s
  b.onclick=()=>{$('brief').value+=($('brief').value?'\n':'')+s;closePlan()}
  $('examples').append(b)
}
$('brief').oninput=$('threshold').oninput=$('cleanup').onchange=$('speechModel').onchange=$('language').onchange=closePlan
function parse(text){
  const cmd={unknown:[]}
  for(const raw of text.split(/[;\n]/)){
    const s=raw.trim().toLowerCase().replace(/[.!]$/,'').replace(/\s+/g,' ')
    if(!s)continue
    let m
    if(/^(добавь|создай|включи|покажи|добавить) (авто)?субтитры$/.test(s))cmd.visible=true
    else if(/^скрой субтитры$/.test(s))cmd.visible=false
    else if((m=s.match(/^(?:убери|удали|удалить|найди) (?:длинные )?паузы(?: (?:от|длиннее|больше) (\d+(?:[.,]\d+)?) ?(?:с|сек|секунд[ыау]?)?)?$/)))cmd.min=m[1]?Number(m[1].replace(',','.')):+$('threshold').value
    else if(/^(убери|удали|найди|удалить) повторы$/.test(s))cmd.repeat=true
    else if(/^(убери|удали|найди|удалить) слова[- ]паразиты$/.test(s))cmd.fill=true
    else if((m=s.match(/^выдели слово ([а-яёa-z0-9]+)$/)))(cmd.keys??=[]).push(m[1])
    else if((m=s.match(/^увеличь масштаб до (\d+)%$/))&&+m[1]>=100&&+m[1]<=300)cmd.zoom=+m[1]/100
    else cmd.unknown.push(raw)
  }
  return cmd
}
function suggestions(c,cmd,words,quiet,fresh){
  const items=[...quiet]
  if(fresh||cmd.visible!==undefined)items.push({label:(fresh?'Добавить расшифровку · слов с метками — '+words.length+'. ':'')+(cmd.visible===false?'Скрыть':'Показать')+' автосубтитры',checked:true,change:clip=>{
    clip.words=words
    clip.style={...clip.style,visible:cmd.visible!==false}
  }})
  if(cmd.zoom)items.push({label:'Масштаб '+Math.round(cmd.zoom*100)+'%',checked:true,change:clip=>clip.zoom=cmd.zoom})
  for(const key of cmd.keys||[]){
    if(!words.some(w=>inside(c,w)&&normal(w.text)===key)){cmd.unknown.push('Слово не найдено — '+key);continue}
    items.push({label:'Выделить «'+key+'» и показать субтитры',checked:true,change:clip=>{
      clip.words=(clip.words||words).map(w=>normal(w.text)===key?{...w,key:true}:w)
      clip.style={...clip.style,visible:true}
    }})
  }
  const active=words.filter(w=>inside(c,w))
  active.forEach((w,i)=>{
    const name=normal(w.text)
    const repeat=cmd.repeat&&name&&name===normal(active[i-1]?.text||'')&&w.start-active[i-1].end<1
    const fill=cmd.fill&&/^(ну|типа|короче|ээ+|эм+|мм+|um+|uh+|erm+|like)$/.test(name)
    if((repeat||fill)&&w.end-w.start>.08)items.push({label:(repeat?'Повтор':'Возможное слово-паразит')+' «'+w.text+'»',start:Math.max(c.start,w.start+.025),end:Math.min(c.end,w.end-.025)})
  })
  return items.filter(a=>a.change||a.end>a.start)
}
function review(c,items){
  planItems=items
  $('review').hidden=!items.length
  for(const item of items){
    const row=document.createElement('div'),label=document.createElement('label')
    const input=item.input=document.createElement('input')
    input.type='checkbox'
    input.checked=!!item.checked
    input.onchange=updateTiming
    label.append(input,item.label)
    if(item.proposal){
      const details=document.createElement('div')
      details.className='timeline'
      for(const text of item.label.split('\n')){
        const line=document.createElement('div')
        line.textContent=text
        if(/^\d+\.\d+ с –/.test(text))line.className='shot'
        if(/^Не /.test(text))line.className='warning'
        details.append(line)
      }
      label.replaceChildren(input,'Применить весь план',details)
    }
    if(!item.change){
      if(!item.owner||item.owner===c)row.append(listen(c,()=>item.start,()=>item.end))
      label.append(' · удалить '+item.start.toFixed(2)+'–'+item.end.toFixed(2)+' с')
    }
    row.append(label)
    $('changes').append(row)
  }
  updateTiming()
}
$('dismiss').onclick=()=>{closePlan();note('')}
async function analyze(cmd,direct=false){
  stop()
  closePlan()
  note('')
  if(cmd.min!==undefined&&!(cmd.min>=.5&&cmd.min<=60))return note('Выберите паузу от 0,5 до 60 секунд.')
  const c=current,id=jobAI={}
  lock(true)
  $('phase').textContent='Читаю звуковую дорожку…'
  const fresh=direct||(!c.words?.length&&(cmd.visible||cmd.fill||cmd.repeat||cmd.keys))
  try{
    let words=c.words||[],quiet=[]
    if(fresh||cmd.min){
      const audio=await samples(c)
      if(jobAI!==id)return
      if(cmd.min)quiet=pauses(audio,c,cmd.min)
      if(fresh){
        $('phase').textContent='Подготовка Whisper…'
        const chunks=await whisper(audio,c)
        if(jobAI!==id)return
        words=timestamps(chunks,c)
        if(!words.length)return note('Нет слов с пригодными метками. Проверьте язык и звук.')
      }
    }
    if(direct){
      checkpoint()
      invalidate()
      c.words=words
      c.style={...c.style,visible:true}
      syncAI(true)
      draw()
      note('Распознано слов с метками — '+words.length+'. Проверьте текст перед монтажом.')
    }else{
      const items=suggestions(c,cmd,words,quiet,fresh)
      review(c,items)
      note([...(cmd.unknown?.length?['Не выполнено или пока не поддерживается — '+cmd.unknown.join(' / ')]:[]),items.length?'Проверьте план перед применением.':'Нет предложений. Проверьте задание или порог паузы.'].join('\n'))
    }
  }catch(e){
    if(jobAI!==id)return
    console.error(e)
    asr?.terminate()
    asr=null
    note('Не удалось полностью извлечь или распознать звук. Проверьте аудиодорожку, подключение при первой загрузке и свободную память. Попробуйте короткий MP4 со звуком AAC в свежем Chrome.')
  }finally{
    if(jobAI===id){jobAI=null;lock(false)}
  }
}
$('transcribe').onclick=()=>analyze({},true)

$('silence').onclick=()=>analyze({min:+$('threshold').value})

$('watchText').onclick=()=>{
  const w=current.words?.find(w=>inside(current,w)&&w.text)
  if(!w)return note('Сначала распознайте речь в этом фрагменте.')
  if(!styleOf(current).visible)return note('Включите показ слов.')
  stop()
  current.v.currentTime=Math.max(current.start,w.start-.15)
  stop.until=Math.min(current.end,current.v.currentTime+5)
  $('screen').scrollIntoView({block:'center'})
  play()
}
