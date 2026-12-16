// Ограничения применяются после профиля, референса и рекомендаций E5.
const directions=[
  ['Энергичная реклама, стремительный ритм, азарт, драйв и яркие краски',2],
  ['Тихая лирическая история, нежность, уют, неспешное созерцание',7],
  ['Напряжённое драматичное кино, тайна, тревога и ожидание развязки',4],
  ['Деловой разбор, экспертное объяснение, ясная сдержанная подача',5]
]
function creativeGuide(brief){
  const g={warnings:[],limits:[]},positive=[]
  const scoped=[]
  let banned=false
  for(const line of brief.normalize('NFKC').split('\n')){
    const header=line.match(/^\s*(?:#+\s*)?(запреты|ограничения|запрещено|не использовать|исключить|нельзя|требования|монтаж|задачи)\s*[:：]\s*/i)
    if(header)banned=!/требования|монтаж|задачи/i.test(header[1])
    else if(!line.trim()||/^.{1,32}:\s*$/.test(line))banned=false
    const content=line.slice(header?.[0].length||0)
    if(content.trim())scoped.push(banned?content.split(/[,;]+/).map(s=>'без '+s).join('\n'):content)
  }
  const clauses=scoped.join('\n').replace(/[‐‑‒–—−]/g,'-')
    .split(/[;!?\n]+|\.\s+|,\s+|\s+(?:но|и)\s+(?=не |без )/i)
  for(const raw of clauses){
    const phrase=raw.trim().toLowerCase()
    if(!phrase)continue
    if(/^заголовок\s*[:\-]/.test(phrase)){positive.push(raw);continue}
    const denial=/(?:^|[\s:—-])(?:нет|нельзя|запрет[а-яё]*|запрещ[а-яё]*|недопустим[а-яё]*|исключ[а-яё]*|отключ[а-яё]*|никак[а-яё]*|никогда|не|без|убрать|убери|избега[а-яё]*|необходимо исключить)(?=[\s,:.!-]|$)/i
    const fadeObject=/(?:затемн|фейд|fade|затухани[ея] (?:кадр|видео)|переход|черн(?:ы|о|а|у|е)|black|провал в темноту)/i
    const normalized=phrase.replaceAll('ё','е')
    const forbidFade=denial.test(phrase)&&fadeObject.test(normalized)&&!(/ч[её]рно[- ]?бел/.test(phrase)&&!/переход|затемн|fade/.test(phrase))
    const index=phrase.search(/(?:^|[\s:])(не|без|никак[а-яё]*|никогда|нет|нельзя|запрет[а-яё]*|недопустим[а-яё]*|отключ[а-яё]*|исключ[а-яё]*|избегай[а-яё]*|запрещ[а-яё]*|откажись|ни)(?=[\s:,.!-]|$)/)
    // Bind a postposed prohibition to the object on its left as well.
    const tail=index<0?'':phrase.slice(index).trim()
    const trailing=/^не (нуж|надо|стоит|добавляй$|применяй$|используй$)/.test(tail)
    const postfix=index>0&&!/переход|затемн|цвет|эффект|камер|музык|приближ|титр|скле|пауз|скорост|встав|заголов|анимац|обводк/.test(tail)
    const negative=trailing||postfix||index<0?phrase:tail
    const request=index<0?raw.trim():trailing?'':raw.trim().slice(0,index)
    if(request&&!postfix&&(!forbidFade||index>0&&fadeObject.test(tail))){
      // Referencing a style is separate from requesting an operation.
      const reference=/референс|по образцу|как (?:в|на) (?:примере|образце)|пример[ау]? монтаж/i.test(request)
      if(reference)g.referenceRequested=true
      if(!reference||/(приблиз|отдал|затемн|субтитр|цвет|ускор|замедл|переход|камер)/i.test(request))positive.push(request)
    }
    if(index<0&&!forbidFade)continue
    const before=g.limits.length
    function limit(key,label){g[key]=true;g.limits.push(label)}
    if(forbidFade)limit('noFade','без перехода через чёрный')
    if(/заголов/.test(negative))limit('noTitle','без заголовка')
    if(/обводк/.test(negative))limit('noStroke','без обводки')
    if(/эффект/.test(negative))limit('noEffects','без дополнительных эффектов')
    if(!forbidFade&&/затемн|через ч[её]рн|переход.*ч[её]рн/.test(negative))limit('noFade','без затемнения')
    if(/цвет|ч[её]рно[- ]?бел|монохром|обесцве|градаци.*сер|ч[/-]?б(?:\s|$)/.test(negative))limit('natural','сохранить исходный цвет')
    if(/анимац/.test(negative))limit('staticText','текст без анимации')
    if(/выделен|подсвет/.test(negative))limit('noAccent','текст без акцентов')
    if(/сует|спешк|тороп/.test(negative))limit('slow','неспешный ритм')
    if(/начал|вступлен|первые секун/.test(negative))limit('keepStart','сохранить начало')
    if(/пауз|тишин/.test(negative))limit('keepPauses','оставить паузы')
    if(/резк|рывк|скачк/.test(negative))limit('soft','без скачков масштаба и затемнений')
    else if(!forbidFade&&/переход/.test(negative))limit('noFade','без эффекта перехода')
    if(/скле|нарез|режь|разрез|монтажных разрыв/.test(negative)&&!/резк.*скле/.test(negative))limit('continuous','без новых склеек')
    if(/эффект|ярк|насыщ|фильтр/.test(negative))limit('plain','исходный цвет, без звуковых эффектов')
    if(/камер|приближ|отдал|зум|масштаб|наезд|движен/.test(negative))limit('still','статичная камера')
    if(/титр/.test(negative)&&!/анимац|обводк|подсвет|выделен/.test(negative))limit('noText','скрыть автосубтитры')
    if(/встав|перебив|b.roll/.test(negative))limit('noRoll','без вставок')
    if(/музык/.test(negative))limit('noMusic','без музыки')
    if(/скорост|ускор|замедл/.test(negative))limit('normalRate','исходная скорость')
    if(/референс/.test(negative)&&before===g.limits.length)limit('noReference','не переносить стиль референса')
    if(before===g.limits.length&&!/без (засечек|обводк)/.test(negative)){
      g.warnings.push('Неясное ограничение, автоматические эффекты отключены — '+raw)
      g.restricted=true
    }
  }
  if(g.restricted)Object.assign(g,{noMusic:true,noTitle:true,noEffects:true,natural:true,noFade:true,still:true,normalRate:true,keepPauses:true,continuous:true,noRoll:true,noReference:true})
  g.limits=[...new Set(g.limits)]
  g.positive=positive.join('\n')
  const text=g.positive.toLowerCase()
  const pace=text.match(/кажды[еийую]+\s*(\d+(?:[.,]\d+)?)\s*с/)
  if(pace)g.pace=clamp(Number(pace[1].replace(',','.')),1,60)
  if(/статичн.*камер|камер.*статичн/.test(text))g.still=true
  g.caption={}
  for(const line of positive.map(s=>s.toLowerCase()).filter(s=>/титр|надпис/.test(s))){
    if(/бел/.test(line))g.caption.ink='#ffffff'
    if(/ж[её]лт/.test(line))g.caption.ink='#ffe586'
    if(/внизу|снизу/.test(line))g.caption.position=76
    if(/вверху|сверху/.test(line))g.caption.position=24
    if(/по центру|в центре/.test(line))g.caption.position=50
    if(/мелк|небольш/.test(line))g.caption.size=54
    if(/крупн/.test(line))g.caption.size=82
  }
  if(/без обводк/i.test(brief))g.caption.stroke=0
  if(/без засечек|гротеск/i.test(brief))g.caption.font='sans-serif'
  else if(/с засечками/i.test(brief))g.caption.font='serif'
  if(g.caption.ink&&!/акцент|выдел|подсвет/.test(text))g.noAccent=true
  return g
}

function speechUnits(c){
  const units=[]
  let words=[]
  const active=(c.words||[]).filter(w=>inside(c,w))
  active.forEach((w,i)=>{
    words.push(w)
    const next=active[i+1]
    if(next&& (next.start<w.end||(words.length<12&&!/[.!?…]$/.test(w.text)&&next.start-w.end<.42&&!(words.length>=6&&/[,;:]$/.test(w.text)))))return
    units.push({words,start:Math.max(c.start,words[0].start),end:Math.min(c.end,w.end),
      text:words.map(x=>x.text).join(' ')})
    words=[]
  })
  return units
}

// План строится на копиях. Интервалы речи остаются в координатах исходника.
async function creativePlan({group,guide:g,cmd,items,extra,topic,ref}){
  const rows=[],units=[],lines=[]
  const track={...extra,rolls:[],hits:null}
  if(g.noMusic)delete track.music
  if(g.plain)delete track.sfx
  for(const source of group){
    const c={...source},ops=items.filter(a=>a.owner===source&&a.checked)
    ops.forEach(a=>a.change?.(c))
    c.style={size:68,stroke:5,position:70,outline:'#111318',ink:'#ffffff',...c.style,...g.caption}
    c.captions=c.style.preset?presetSettings(c.style):{animated:!g.staticText,highlight:!g.noAccent}
    if(g.normalRate)c.rate=1
    if(g.noText)c.style={...c.style,visible:false}
    const phrases=speechUnits(c)
    const gaps=ops.filter(a=>!a.change&&!g.continuous&&phrases.length&&
      (!g.keepStart||a.start>phrases[0].end)&&!phrases.some(u=>u.start<a.end&&u.end>a.start))
    rows.push({c,phrases,gaps})
    units.push(...phrases)
  }
  const clauses=cmd.unknown.filter(s=>g.positive.includes(s)).map(s=>s.trim()).filter(s=>s.length>=8)
  const mood=cmd.unknown.filter(s=>g.positive.includes(s)).join(' ')
  if(clauses.length){
    const matches=await matchInstructions(clauses)
    for(const match of matches){
      if(!match)continue
      const {id,value,label}=match
      if(id==='pace'&&!ref)g.pace??=value
      else if(id==='move'&&!cmd.move&&!$('move').value&&!g.still){
        cmd.move=value
        lines.push(label)
      }
    }
  }
  const names=g.noRoll?[]:extra.rolls.map(r=>r.file.name.replace(/\.[^.]+$/,'').replace(/[_-]/g,' '))
  const focusText=topic||mood||'Главная мысль и полезный вывод'
  const queries=[mood||focusText,...directions.map(d=>d[0]),...abstain,focusText,'Самое важное открытие, польза и главный вывод',...names,...units.map(u=>u.text)]
  const [request,...vectors]=await semantic(queries,[],true)
  const similarity=(a,b)=>a.reduce((s,v,i)=>s+v*b[i],0)
  const ranked=directions.map(d=>({d,score:similarity(request,vectors.shift())})).sort((a,b)=>b.score-a.score)
  const baseline=Math.max(...vectors.splice(0,abstain.length).map(v=>similarity(request,v)))
  const uncertain=g.restricted||!mood||ranked[0].score<.84||ranked[0].score-Math.max(baseline,ranked[1].score)<.01
  const [style,basePace]=uncertain?['Нейтральная подача',5]:ranked[0].d
  const rhythm=!g.slow&&!g.pace&&ref?.lens.length?ref.lens:null
  const singleTake=ref?!ref.lens.length&&!g.pace&&!g.slow:uncertain&&!g.pace&&!extra.hits&&!g.slow
  const pace=g.slow?7:g.pace||(rhythm?round2(avg(rhythm)):basePace)
  if(g.explanation)lines.push(g.explanation)
  if(ref){
    lines.push('Референс · '+(rhythm?'длины планов '+rhythm.join(' / ')+' с с привязкой к фразам':singleTake?'без новых склеек':'темп по ТЗ или стилю'))
    if(ref.audio.period&&!g.noMusic)lines.push('Пульс референса ≈ '+Math.round(60/ref.audio.period)+' уд/мин · ориентир для границ фраз')
    if(ref.inserts.length&&names.length)lines.push('Длительности вероятных вставок · '+ref.inserts.map(r=>r.len).join(' / ')+' с')
  }
  if(uncertain&&!ref&&mood)g.warnings.push('Стиль неоднозначен. Предложен нейтральный вариант.')
  lines.push(style+(singleTake||g.continuous?'':' · ориентир смены плана '+pace+' с'))
  if(mood)lines.push('Смысловой ориентир E5, без гарантии выполнения всех условий — '+mood)
  if(g.limits.length)lines.push([...new Set(g.limits)].join(' · '))
  const [target,idea,...rest]=vectors
  units.forEach((u,i)=>{
    u.vector=rest[names.length+i]
    u.score=.7*similarity(u.vector,target)+.3*similarity(u.vector,idea)
  })
  const output=[]
  let offset=0
  const append=p=>{output.push(p);offset+=runtime(p)}
  const stamp=t=>t.toFixed(2)+' с'
  for(const [index,source] of clips.entries()){
    if(!group.includes(source)){append(source);continue}
    const {c,phrases,gaps}=rows.shift()
    if(uncertain&&!ref&&!c.style?.preset){
      c.captions={animated:!g.staticText,highlight:c.style.textMotion==='highlight'&&!g.noAccent}
      c.style={ink:'#ffffff',outline:'#111318',stroke:5,...c.style,...g.caption}
    }
    enforceGuide(c,g)
    const rate=c.rate||1
    const key=[...phrases].sort((a,b)=>b.score-a.score)[0]
    if(!key)g.warnings.push('№'+(index+1)+' · нет речи с метками. Границы рассчитаны по времени.')
    if(cmd.tone){c.tone=cmd.tone;delete c.grade}
    if(g.natural||g.plain||(!ref&&!cmd.tone&&!$('tone').value)){
      c.tone='plain'
      delete c.grade
    }
    c.transition=g.soft||g.noFade||g.plain?'cut':cmd.transition||$('transition').value||'cut'
    if(c.grade)lines.push('Мягкая коррекция · яркость +'+Math.round(c.grade.light*100)+'% · контраст ×'+round2(c.grade.contrast)+' · насыщенность ×'+round2(c.grade.sat))
    const sub=styleOf(c)
    if(phrases.length&&sub.visible)lines.push(($('textMotion').querySelector('option[value='+sub.textMotion+']')?.textContent||'Текст')+' · '+sub.size+' пикс. · '+sub.position+'% сверху · '+sub.ink+' · обводка '+sub.stroke+' пикс.'+(!c.captions.highlight?'':' · подсветка '+sub.accent))
    const firstShot=output.length,shotLines=[]
    let shot=0
    c.rhythm=[]
    let start=c.start
    const render=(end,reason='конец фрагмента',count=1)=>{
      if(end<=start)return
      const local=phrases.filter(u=>u.start>=start&&u.start<end)
      const accent=key&&local.includes(key)
      const measured=ref?.moves?.[shot%ref.moves.length]
      const words=c.words?.filter(w=>w.start<end&&w.end>start).map(w=>accent&&key.words.includes(w)&&!g.noAccent?{...w,key:true}:w)
      const p={...c,start,end,words}
      const framing=frameShot(p,shot++,count,accent,measured,cmd.move||$('move').value,g)
      enforceGuide(p,g)
      for(const u of local){
        u.at=offset+(u.start-start)/rate
        u.until=offset+(u.end-start)/rate
      }
      const from=offset
      append(p)
      const color=p.grade?'цвет референса':({mono:'ч/б',plain:'исходный цвет',rich:'насыщенный цвет',bright:'светлее'})[p.tone]
      shotLines.push(lines.length)
      lines.push(stamp(from)+' – '+stamp(offset)+' · №'+(index+1)+' ('+stamp(start)+' – '+stamp(end)+') · '+
        ['@motion@',framing,'граница — '+reason,color,p.transition==='fade'?'через чёрный':'стык',rate!==1&&'×'+rate].filter(Boolean).join(' · '))
      if(words?.length&&styleOf(p).visible)lines.push('Субтитры '+stamp(from+Math.max(0,words[0].start-p.start)/rate)+' – '+stamp(Math.min(offset,from+(words.at(-1).end-p.start)/rate)))
      if(accent)lines.push('Акцент по смыслу '+stamp(key.at)+' · «'+key.text+'»')
      if(p.heading&&p.heading.at>=start&&p.heading.at<end)lines.push('Заголовок '+stamp(from+(p.heading.at-start)/rate)+' · '+p.heading.text)
      start=end
    }
    for(const gap of [...gaps.sort((a,b)=>a.start-b.start),{start:c.end,end:c.end}]){
      const cuts=singleTake||g.continuous?[]:timedCuts(c,start,gap.start,rhythm||[pace],shot,offset,phrases,g.noMusic?[]:extra.hits,g.noMusic?null:ref)
      for(const cut of cuts)render(cut.t,cut.why+' · ориентир '+round2(cut.target)+' с',cuts.length+1)
      render(gap.start,gap.start===c.end?'конец фрагмента':'начало тишины',cuts.length+1)
      if(gap.end>gap.start)lines.push('Убрать тишину исходника '+stamp(gap.start)+' – '+stamp(gap.end))
      start=gap.end
    }
    const shots=output.slice(firstShot)
    connectShots(shots,c.zoom,cmd.move||$('move').value,g)
    shots.forEach((p,i)=>{
      const {from,to,base}=cameraCurve(p)
      lines[shotLines[i]]=lines[shotLines[i]].replace('@motion@',motionName(p)+' · ×'+round2(base*from)+(from===to?'':' → ×'+round2(base*to)))
    })
  }
  lines.unshift('Итого · '+output.length+' планов · '+stamp(offset)+' · в среднем '+stamp(offset/output.length))
  names.forEach((name,i)=>{
    const roll={...extra.rolls[i]}
    if(ref?.inserts.length&&$('rollLen').value===$('rollLen').defaultValue)
      roll.len=ref.inserts[i%ref.inserts.length].len
    const matches=units.map(u=>({u,score:similarity(rest[i],u.vector)})).sort((a,b)=>b.score-a.score)
    const match=matches.find(({u,score})=>score>=.83&&/[а-яёa-z]{3}/i.test(name)&&
      !track.rolls.some(r=>r.start<u.at+roll.len&&r.start+r.len>u.at||ref?.inserts.length&&Math.abs(r.start-u.at)<ref.end/ref.inserts.length*.6))
    if(!match)return g.warnings.push('Нет уверенного места по имени файла — '+roll.file.name)
    const start=match.u.at,len=Math.min(roll.len,offset-start)
    track.rolls.push({...roll,start,len})
    lines.push('Вставка '+stamp(start)+' – '+stamp(start+len)+' · '+roll.file.name+' → «'+match.u.text+'»')
  })
  const applied=[ref&&'анализ референса',rhythm&&!g.continuous&&'ритм с поправкой на речь',...g.limits,
    output.some(p=>p.words?.length&&styleOf(p).visible)&&'субтитры',output.some(p=>p.heading)&&'заголовок',track.music&&'музыка',track.rolls.length&&'вставки'].filter(Boolean)
  if(applied.length)lines.push('Учтено · '+applied.join(' · '))
  for(const s of new Set([...g.warnings,...cmd.unknown])){
    const caption=/титр|надпис/i.test(s)&&Object.keys(g.caption).length&&output.some(p=>p.words?.length&&styleOf(p).visible)
    lines.push((caption?'Учтено оформление, проверьте образец · ':'Не подтверждено или не выполнено · ')+s)
  }
  if(track.music)lines.push('Музыка с начала · '+Math.round(track.volume*100)+'%')
  if(track.sfx)lines.push('Звуковой эффект · '+stamp(track.hit))
  return {label:lines.join('\n'),checked:true,change:()=>{},proposal:{output,track,focus:clips.indexOf(group[0])}}
}
$('mode').addEventListener('change',()=>{
  const creative=$('mode').value==='creative'
  $('creativeHint').hidden=!creative
  $('automatic').disabled=creative
})
