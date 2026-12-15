const intents=[
 ['Приблизь камеру к человеку','move','in','Приближение'],
 ['Отдаляй камеру от человека','move','out','Отдаление'],
 ['Сделай цвета насыщеннее и краски сочнее','tone','rich','Насыщенный цвет'],
 ['Осветли картинку','tone','bright','Светлее'],
 ['Обесцветь видео, сделай как старое чёрно-белое кино','tone','mono','Чёрно-белый кадр'],
 ['Плавные переходы, кадры мягко сменяют друг друга','transition','fade','Переход через чёрный'],
 ['Резкие склейки кадров','transition','cut','Резкая склейка'],
 ['Сделай видео быстрее, ускорь движение героев','rate',1.25,'Скорость ×1,25'],
 ['Замедли воспроизведение','rate',.75,'Скорость ×0,75'],
 ['Убери длинные паузы в речи','min',1,'Поиск пауз'],
 ['Добавь текст субтитров к речи','visible',true,'Автосубтитры'],
 ['Удали повторы слов','repeat',true,'Поиск повторов'],
 ['Убери слова паразиты','fill',true,'Поиск слов-паразитов']
]
let languageWorker
function semantic(questions,options,vectors=false){
  languageWorker??=new Worker('meaning.js?v=4',{type:'module'})
  return new Promise((resolve,reject)=>{
    languageWorker.onerror=reject
    languageWorker.onmessage=({data})=>{
      if(data.status)$('phase').textContent=data.status
      else if(data.error)reject(Error('E5'))
      else resolve(data.matches)
    }
    languageWorker.postMessage({questions,options,vectors})
  })
}
function releaseLanguage(){
  languageWorker?.terminate()
  languageWorker=null
}
function readExtras(){
  const files=[...$('roll').files]
  return {music:$('music').files[0],sfx:$('sfx').files[0],duck:$('duck').checked,volume:+$('volume').value/100,hit:Math.max(0,+$('hit').value),
    rolls:files.map((file,i)=>({file,start:Math.max(0,+$('rollAt').value)+i*Math.max(.2,+$('rollLen').value),len:Math.max(.2,+$('rollLen').value)}))}
}
async function accents(file,end=Infinity){
  const ctx=new OfflineAudioContext(1,1,16000)
  const a=(await ctx.decodeAudioData(await file.arrayBuffer())).getChannelData(0)
  let prev=0
  const hits=[]
  for(let i=0;i+800<a.length&&i<end*16000;i+=800){
    let energy=0
    for(let j=i;j<i+800;j++)energy+=a[j]**2/800
    if(energy>.002&&energy>prev*2.6&&i/16000-(hits.at(-1)??0)>.32)hits.push(i/16000)
    prev=prev*.8+energy*.2
  }
  return hits
}
function interpret(text){
  const lines=text.split(/(?:[;\n!?]+|\.\s+|,\s+|\s+и\s+(?=добавь|убери|сделай|ускорь|замедли|приблизь|выдели))/i)
  const cmd=parse(lines.join('\n')),rest=cmd.unknown
  cmd.unknown=[]
  for(const raw of rest){
    const s=raw.trim().toLowerCase()
    const styling=/стилистик|в стиле|настроени|атмосфер|референс|сюжет|эстетик/.test(s)
    const request=/^(?:сдела[йт]|добав|примен|включ|перевед|обесцвет|хочу|пусть|использу)/.test(s)
    const speed=s.match(/^(?:скорость|ускорь в)\s*(\d+(?:[.,]\d+)?)\s*(?:раза?|x|×)?$/)
    const head=raw.match(/^заголовок\s*[:—-]\s*(.+)/i)
    if(head)cmd.headline=head[1].slice(0,60)
    else if(speed&&+speed[1].replace(',','.')>=.5&&+speed[1].replace(',','.')<=2)cmd.rate=+speed[1].replace(',','.')
    else if(/(^|\s)(не|без|никогда)\s/.test(s))cmd.unknown.push(raw)
    else if(/(сократ|удал|убер|выреж).*(тишин|паузы)/.test(s))cmd.min=+$('threshold').value
    else if(!styling&&/переход.*(?:через ч[её]рн|затемнен)|^через ч[её]рн/.test(s))cmd.transition='fade'
    else if(/плавн.*переход/.test(s))cmd.transition='cut'
    else if(/исходн.*цвет|естественн.*цвет|сохрани.*цвет/.test(s))cmd.tone='plain'
    else if(/резк.*(переход|скле)/.test(s))cmd.transition='cut'
    else if(/^(приблизь|приближение)|камер.*(движется|едет|идёт) к /.test(s))cmd.move='in'
    else if(/^(отдали|отдаление)|камер.*(движется|едет|идёт) от /.test(s))cmd.move='out'
    else if(/^ускорь( видео)?$/.test(s))cmd.rate=1.25
    else if(/^замедли( видео)?$/.test(s))cmd.rate=.75
    else if(!styling&&(request||/^ч[её]рно[- ]бел/.test(s))&&/ч[её]рно[- ]бел|обесцвет/.test(s)&&!/титр|надпис|текст/.test(s))cmd.tone='mono'
    else if(!styling&&/светлее/.test(s)&&(request||s==='светлее'||/кадр|видео|картинк/.test(s)))cmd.tone='bright'
    else if(!styling&&/насыщенн/.test(s)&&/цвет|краск|оттен|видео|картинк/.test(s))cmd.tone='rich'
    else cmd.unknown.push(raw)
  }
  return cmd
}
// Cosine similarity is a ranking signal. Only grounded requests can authorize an effect.
const abstain=[
  'Общее пожелание к стилю и настроению ролика без конкретной команды',
  'Используй загруженный пример монтажа как стилистический ориентир',
  'Оставь всё естественным, без изменений',
  'Описание сюжета и того, что происходит в кадре'
]
const candidates=[
  ...intents.filter(([,id,value])=>id==='move'||value==='rich'||value==='bright'),
  ['Пусть кадры часто сменяют друг друга, быстрый темп монтажа','pace',2,'Частая смена планов'],
  ['Дай зрителю время рассмотреть каждый кадр, длинные планы','pace',7,'Длинные планы']
]
const domains={
  move:/камер|объектив|план|зум|наезд|приблиз|отдал/i,
  tone:/цвет|краск|оттен|освещ|светле|ярк|сочн/i,
  pace:/темп|ритм|план|скле|смен.{0,12}кадр/i
}
async function matchInstructions(phrases){
  const result=await semantic(phrases,[...candidates.map(i=>i[0]),...abstain,...directions.map(d=>d[0])])
  return result.map(([first,second],i)=>{
    const action=candidates[first.i]
    if(!action||first.score<.90||first.score-second.score<.02)return null
    const [,id,value,label]=action
    if(!domains[id].test(phrases[i])||/стилистик|в стиле|референс|эстетик/i.test(phrases[i]))return null
    return {id,value,label}
  })
}
async function resolveBrief(cmd){
  if($('mode').value!=='semantic'||!cmd.unknown.length)return
  const phrases=cmd.unknown.slice()
  const result=await matchInstructions(phrases)
  result.forEach((action,i)=>{
    if(!action||action.id==='pace'||cmd[action.id]!==undefined)return
    cmd[action.id]=action.value
    cmd.unknown=cmd.unknown.filter(s=>s!==phrases[i])
    cmd.explanation.push('«'+phrases[i]+'» → '+action.label)
  })
}
// Apply constraints both before proposing effects and after merging every source of settings.
function enforceGuide(c,g){
  if(g.natural||g.plain){c.tone='plain';delete c.grade}
  if(g.noFade||g.soft||g.plain)c.transition='cut'
  if(g.still){c.move='still';c.zoom=1}
  if(g.normalRate)c.rate=1
  if(g.noText)c.style={...c.style,visible:false}
  if(g.continuous)c.rhythm=[]
}
function constrainBrief(cmd,g,extra){
  enforceGuide(cmd,g)
  if(g.still)delete cmd.zoom
  if(g.keepPauses||g.continuous)delete cmd.min
  if(g.noText){cmd.visible=false;cmd.keys=[]}
  if(g.noRoll)extra.rolls=[]
  if(g.noMusic)delete extra.music
  if(g.plain||g.restricted)delete extra.sfx
}
async function headlineAt(topic,words,c){
  if(!topic)return c.start
  const valid=words.filter(w=>inside(c,w))
  const exact=valid.find(w=>normal(w.text)===normal(topic))
  if(exact)return exact.start
  if($('mode').value!=='semantic'||!valid.length)return null
  const groups=[]
  for(let i=0;i<valid.length;i+=5)groups.push(valid.slice(i,i+5))
  const [[best]]=await semantic([topic],groups.map(g=>g.map(w=>w.text).join(' ')))
  return best.score>=.84?groups[best.i][0].start:null
}
function extraSuggestions(cmd,ref,profile,creative){
  const items=[]
  const add=(label,change)=>items.push({label,checked:true,change})
  if(profile)add('Оформление клиента «'+$('clients').value+'»',c=>c.style={...profile.style})
  if(ref)add('Референс · центр деталей '+ref.x+'%, цвет'+(ref.style?', оформление слов':'')+(ref.lens.length?', ритм склеек':'')+(ref.moves.some(Boolean)?', движение камеры':''),c=>{
    if(!creative)c.x=ref.x
    c.grade=ref.grade
    c.style={...c.style,...ref.style}
    c.rhythm=ref.lens
    c.cameraMoves=ref.moves
  })
  for(const id of effectIds){
    const value=cmd[id]||$(id).value
    if(!value)continue
    const found=[...$(id).options].find(o=>o.value===String(value))
    const label=id==='rate'?'Скорость ×'+value:found?.textContent
    add(label,c=>{c[id]=id==='rate'?+value:value;if(id==='tone')delete c.grade})
  }
  return items
}
async function directPlan(){
  stop();closePlan();note('')
  if(scanId)return note('Дождитесь анализа референса.')
  if($('reference').files.length&&!reference){
    await $('scan').onclick()
    if(!reference)return note('Анализ референса не завершён. Проверьте файл.')
  }
  const id=jobAI={}
  lock(true)
  const isActive=()=>jobAI===id
  const group=$('allClips').checked?[...clips]:[current]
  const creative=$('mode').value==='creative'
  const brief=$('rules').value+'\n'+$('brief').value
  const guide=creativeGuide(brief)
  const cmd=interpret(guide.positive)
  cmd.explanation=[]
  const topic=$('topic').value.trim(),headline=cmd.headline||$('headline').value.trim()
  const ref=$('match').checked&&!guide.noReference?reference:null,profile=profiles.get($('clients').value)
  const extra=readExtras()
  if(guide.referenceRequested&&!ref&&!guide.noReference)guide.warnings.push('Референс не выбран или перенос выключен. Стиль не перенесён.')
  constrainBrief(cmd,guide,extra)
  const items=[]
  try{
    $('phase').textContent='Разбираю задание…'
    if(creative){
      cmd.visible??=true
      if(guide.noText){cmd.visible=false;cmd.keys=[]}
      if(guide.keepPauses)delete cmd.min
      if(cmd.repeat||cmd.fill)guide.warnings.push('Проверьте повторы и слова-паразиты отдельно в быстром режиме.')
    }
    try{await resolveBrief(cmd)}catch{cmd.unknown.push('Модель недоступна, использованы команды')}
    if(!isActive())return
    constrainBrief(cmd,guide,extra)
    if(!topic)releaseLanguage()
    if(cmd.min!==undefined&&!(cmd.min>=.5&&cmd.min<=60))return note('Выберите паузу от 0,5 до 60 секунд.')
    if($('beat').checked&&extra.music){
      const hits=await accents(extra.music)
      if(hits.length)extra.hits=hits
      else cmd.unknown.push('Явных ударов не найдено')
    }
    if(!isActive())return
    let placed=false
    for(const [i,c] of group.entries()){
      const local={...cmd,unknown:[]}
      const fresh=!c.words?.length&&(creative||cmd.visible||cmd.keys||cmd.repeat||cmd.fill||(topic&&headline&&!placed))
      let words=c.words||[],quiet=[],recognized=false
      if(fresh||cmd.min){
        $('phase').textContent='Звук · фрагмент '+(i+1)+' из '+group.length
        try{
          const audio=await samples(c)
          if(!isActive())return
          if(cmd.min)quiet=pauses(audio,c,cmd.min)
          if(fresh){
            words=timestamps(await whisper(audio,c),c)
            if(!isActive())return
            if(!words.length)throw Error('Нет слов')
            recognized=true
          }
        }catch{
          if(!isActive())return
          cmd.unknown.push('Фрагмент '+(clips.indexOf(c)+1)+' · звук или речь недоступны')
          delete local.visible
        }
      }
      const ops=extraSuggestions(cmd,ref,profile,creative)
      ops.push(...suggestions(c,local,words,quiet,recognized))
      cmd.unknown.push(...local.unknown)
      if(headline&&!placed){
        const at=await headlineAt(topic,words,c)
        if(!isActive())return
        if(at!=null){
          placed=true
          ops.push({label:'Заголовок «'+headline+'» с '+round2(at)+' с исходника',checked:true,change:p=>p.heading={text:headline,at}})
        }
      }
      for(const op of ops){
        op.owner=c
        op.guide=guide
        if(group.length>1)op.label='№'+(clips.indexOf(c)+1)+' · '+op.label
        items.push(op)
      }
    }
    if(headline&&!placed)cmd.unknown.push('Место для заголовка не найдено')
    if(creative){
      asr?.terminate()
      asr=null
      const proposal=await creativePlan({group,guide,cmd,items,extra,topic,ref})
      if(!isActive())return
      review(current,[proposal])
      note([...new Set([...guide.warnings,...cmd.unknown.filter(s=>!guide.positive.includes(s))]),'Проверьте таймкоды готового ролика. Применяется весь план сразу.'].join('\n'))
      return
    }
    if(extra.rolls.some(r=>r.start>=total()))cmd.unknown.push('Проверьте момент вставки за пределами текущего ролика')
    if(extra.sfx&&extra.hit>=total())cmd.unknown.push('Проверьте момент звукового эффекта')
    if(extra.music||extra.sfx||extra.rolls.length||backing.music||backing.sfx||backing.rolls?.length){
      const label=[extra.music&&'Музыка '+Math.round(extra.volume*100)+'%',extra.hits&&'ритм по ударам',extra.sfx&&'эффект с '+extra.hit+' с',extra.rolls.length&&'вставок '+extra.rolls.length+' с '+extra.rolls[0].start+' с'].filter(Boolean).join(' · ')
      items.push({label:label||'Убрать вставки и добавленный звук',global:extra,checked:true,change:()=>{}})
    }
    review(current,items)
    const info=[...guide.limits,...guide.warnings,...cmd.explanation,...cmd.unknown.map(s=>'Не выполнено или пока не поддерживается — '+s)]
    if(!guide.warnings.length&&$('automatic').checked&&items.length&&items.every(a=>a.checked)&&!cmd.unknown.length){
      applyDirector()
      note([...info,$('notice').textContent,'Удаление повторов и слов-паразитов требует отдельной проверки.'].join('\n'))
    }else note([...info,items.length?'Проверьте план перед применением.':'Нет предложений.'].join('\n'))
  }catch(e){
    console.error(e)
    if(isActive())note('Не удалось собрать план. Проверьте файлы или выберите быстрый режим.')
  }finally{if(isActive()){releaseLanguage();jobAI=null;lock(false)}}
}
function rhythmParts(parts,track,offset){
  const output=[]
  for(const c of parts){
    const len=runtime(c),lens=c.rhythm||[]
    const cuts=[]
    if(track.hits){
      for(const t of track.hits){
        const point=t-offset
        if(point-(cuts.at(-1)||0)>=.65&&len-point>.35)cuts.push(point)
      }
    }else if(lens.length){
      for(let t=lens[0],i=1;t<len-.3&&i<100;t+=lens[i++%lens.length])if(t-(cuts.at(-1)||0)>.32)cuts.push(t)
    }
    let start=c.start
    for(const [i,t] of [...cuts,len].entries()){
      const end=t===len?c.end:c.start+t*(c.rate||1)
      const move=c.move||c.cameraMoves?.[i%c.cameraMoves.length]
      const zoom=!c.cameraMoves&&i%2?Math.min(3,c.zoom*1.14):c.zoom
      output.push({...c,start,end,move,zoom,rhythm:[]})
      start=end
    }
    offset+=len
  }
  return output
}
function applyDirector(){
  const chosen=planItems.filter(a=>a.input.checked)
  if(!chosen.length)return note('Отметьте изменения в плане.')
  const track=chosen.find(a=>a.global)?.global||backing
  if(chosen[0].proposal)return commitDirector(chosen[0].proposal)
  const output=[]
  let focus
  for(const source of clips){
    const ops=chosen.filter(a=>!a.global&&(a.owner||current)===source)
    if(!ops.length&&!track.hits){output.push(source);continue}
    const c={...source}
    ops.forEach(a=>a.change?.(c))
    const guide=planItems.find(a=>a.owner===source)?.guide
    if(guide)enforceGuide(c,guide)
    let start=c.start
    const parts=[]
    const cuts=ops.filter(a=>!a.change).sort((a,b)=>a.start-b.start)
    for(const cut of cuts){
      if(cut.start-start>=.1)parts.push({...c,start,end:cut.start})
      start=Math.max(start,cut.end)
    }
    if(c.end-start>=.1)parts.push({...c,start})
    if(!parts.length)return note('Слишком короткий остаток. Снимите часть отметок.')
    if(cuts.length)parts.forEach(p=>{
      p.smooth=true
      if(p.words)p.words=p.words.filter(w=>Math.min(w.end,p.end)-Math.max(w.start,p.start)>.03)
    })
    focus??=output.length
    const arranged=guide?.continuous?parts:rhythmParts(parts,track,total(output))
    if(guide)for(const piece of arranged)enforceGuide(piece,guide)
    output.push(...arranged)
  }
  commitDirector({output,track,focus})
}
function commitDirector({output,track,focus}){
  checkpoint();invalidate()
  backing={...track,hits:null}
  clips.splice(0,clips.length,...output)
  closePlan()
  select(clips[focus??clips.indexOf(current)]||clips[0])
  note('План применён. Длительность '+total().toFixed(2)+' с. Для возврата нажмите «Отменить действие».')
}
$('plan').onclick=directPlan
$('apply').onclick=applyDirector
$('abort').addEventListener('click',releaseLanguage)
$('allClips').onchange=$('mode').onchange=closePlan
for(const s of ['Плавные переходы','Приблизь камеру','Скорость 1,25','Заголовок: Моя история']){
  const b=document.createElement('button')
  b.textContent=s
  b.onclick=()=>{$('brief').value+=($('brief').value?'\n':'')+s;closePlan()}
  $('examples').append(b)
}
