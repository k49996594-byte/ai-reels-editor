// A candidate is always one contiguous interval in source time.
;(()=>{
  const transcripts=new WeakMap()
  const prompts=[
    'Необычный вопрос, который сразу привлекает внимание слушателя',
    'Полезный практический совет, как решить проблему, конкретный пример',
    'Неожиданный факт, опровержение распространённого заблуждения',
    'Итог, решение и окончательный вывод из сказанного',
    'Обычное описание событий, вводная фраза или приветствие'
  ]
  const dot=(a,b)=>a.reduce((s,x,i)=>s+x*b[i],0)
  const unit=x=>Math.min(1,Math.max(0,x))
  const question=/[?？][»”"’)]*$/u
  const dependent=/^(?:но|однако|зато|хотя|поэтому|ведь|так что|потому что|а вот|точнее|на самом деле|but|however|except|because|actually|therefore|unless|instead)(?:\s|[,.:!])/iu

  // Only infer a boundary when speech timing supports it. Compare the local
  // context on both sides of shorter pauses, without editing the transcript.
  async function pauseBreaks(c,words){
    const breaks=new Set(),candidates=[],contexts=[]
    for(let i=3;i<words.length;i++){
      const word=words[i],next=words[i+1]
      if(word.end<c.start||word.end>c.end||/[.!?…,:;]$/u.test(word.text))continue
      const pause=(next?.start??c.end)-word.end
      if((!next&&pause>4)||pause<.38||/^(?:и|а|но|что|если|чтобы|или|в|с|на|из|для|по|the|a|to|and|if|or|of|but|because)$/i.test(word.text))continue
      if(next&&dependent.test(next.text+' '))continue
      if(pause>=.85){breaks.add(i);continue}
      if(!next||i+4>=words.length)continue
      candidates.push(i)
      for(const span of [words.slice(Math.max(0,i-7),i+1),words.slice(i+1,i+9)])
        contexts.push(span.map(w=>w.text).join(' '))
    }
    if(contexts.length){
      const vectors=await semantic(contexts,[],true)
      candidates.forEach((i,j)=>{
        if(dot(vectors[2*j],vectors[2*j+1])<.83)breaks.add(i)
      })
    }
    return breaks
  }

  function sentences(c,words,breaks){
    const result=[]
    let first=0
    for(let i=0;i<words.length;i++){
      const w=words[i],token=w.text.trim()
      const inferred=breaks.has(i)&&i-first>=3
      if(!inferred&&(!/[.!?。！？][»”"’)]*$/u.test(token)||/(?:\.\.\.|^(?:[а-яa-z]|г|др|т\.д|т\.п|mr|mrs|dr|e\.g|i\.e)\.)$/iu.test(token)))continue
      const prev=words[first-1],next=words[i+1],from=words[first].start
      const span=words.slice(first,i+1)
      const text=span.map(x=>x.text).join(' ').trim()
      // Never join across a suspect stretch, even if its duration fits the goal.
      const suspect=span.some((word,k)=>word.end-word.start>4||
        (k>0&&word.start-span[k-1].end>4)||
        (words[first+k+1]&&normal(word.text)===normal(words[first+k+1].text)&&!!normal(word.text)))||
        (span.length===1&&prev&&normal(prev.text)===normal(token))
      result.push({text,suspect,inferred,first,last:i,count:i-first+1,
        start:Math.max(c.start,from-.12,prev?(prev.end+from)/2:0),
        end:Math.min(c.end,w.end+.15,next?(w.end+next.start)/2:c.end),
        complete:from>=c.start&&w.end<=c.end&&!!text,
        attached:dependent.test(text),asks:question.test(text),
        qualified:next&&dependent.test(next.text+' ')})
      first=i+1
    }
    return result
  }

  function rank(c,parts,seconds,embeddings){
    // Compare each sentence with editorial anchors relative to a neutral anchor.
    const vectors=embeddings.slice(prompts.length)
    for(const [i,s] of parts.entries()){
      const [q,tip,twist,end,neutral]=embeddings.slice(0,prompts.length).map(v=>dot(v,vectors[i]))
      const evidence=(value,cue)=>unit(.25+(value-neutral)*7+(cue ? .55 : 0))
      s.hook=evidence(q,s.asks||/^(?:как |почему |зачем |how |why )/i.test(s.text))
      s.tip=evidence(tip,/(?:совет|попробуйте|шаг |например|способ|\d+%|try |for example|step )/i.test(s.text))
      s.twist=evidence(twist,/(?:вопреки|оказалось|неожидан|на самом деле|миф |surpris|turns out|myth )/i.test(s.text))
      s.conclusion=evidence(end,/^(?:итак|в итоге|вывод|поэтому|значит|finally|therefore|in short)/i.test(s.text))
      s.link=i?unit((dot(vectors[i-1],vectors[i])-.7)/.25):0
    }
    // A new independent question or a topic reset is a stronger boundary
    // than simply getting closer to the requested running time.
    for(const [i,s] of parts.entries()){
      if(!i||s.attached||parts[i-1].asks)continue
      const intro=/^(?:вот (?:ещё |друг|неожидан)|перейдём|теперь (?:о |поговорим)|вы можете |как насчёт |you can |here is |let.s talk |next topic)/iu.test(s.text)
      const drop=i>1&&s.link<.42&&parts[i-1].link-s.link>.22&&parts[i+1]?.link-s.link>.15
      s.reset=s.asks||intro||(drop&&s.hook>.5)
    }
    const pool=[],rate=c.rate||1
    for(let i=0;i<parts.length;i++){
      const a=parts[i]
      if(a.attached||!a.complete||parts[i-1]?.asks)continue
      let help=0,surprise=0,links=0,count=0,best
      for(let j=i;j<parts.length;j++){
        const b=parts[j],len=(b.end-a.start)/rate
        if(b.suspect||len>seconds*1.35||(j>i&&(b.reset||b.start-parts[j-1].end>4)))break
        count+=b.count
        help=Math.max(help,b.tip)
        surprise=Math.max(surprise,b.twist)
        if(j>i)links+=b.link
        const wholeTopic=(!i||a.reset)&&(parts[j+1]?.reset||j===parts.length-1)
        const minimum=wholeTopic ? .5 : .6
        if(b.count===1||b.asks||b.qualified||parts[j+1]?.attached||count<5||len<seconds*minimum)continue
        const scores=[
          ['Начало',Math.max(a.hook,a.twist),20],['Польза',help,15],
          ['Неожиданность',surprise,10],['Завершённость',parts[j+1]?.reset?1:.5+.5*b.conclusion,15],
          ['Связность',i===j?1:links/(j-i),15],
          ['Длительность',unit(1-Math.abs(len/seconds-1)/.4),25]
        ].map(([name,value,max])=>({name,points:Math.round(value*max),max}))
        const score=scores.reduce((sum,x)=>sum+x.points,0)
        if(!best||score>best.score)best={start:a.start,end:b.end,first:a.first,last:b.last,len,score,scores,i,j}
      }
      if(best)pool.push(best)
    }
    const picks=[]
    for(const item of pool.sort((a,b)=>b.score-a.score)){
      const section=parts.slice(item.i,item.j+1)
      item.text=section.map(s=>s.text).join(' ')
      if(picks.some(p=>p.text===item.text||Math.min(p.end,item.end)-Math.max(p.start,item.start)>.5*Math.min(p.end-p.start,item.end-item.start)))continue
      const reasons=[parts[item.i].asks?'Вопрос и продолжение':'Непрерывная речь до конца предложения']
      if(section.some(s=>s.inferred)||parts[item.i-1]?.inferred)reasons.push('Границы оценены по паузам, проверьте на слух')
      if(parts[item.j+1]?.reset)reasons.push('До следующего вопроса или смены темы')
      if(section.length>1&&item.scores[4].points>=10)reasons.push('Соседние предложения близки по смыслу')
      if(item.len<seconds*.6)reasons.push('Короче цели, чтобы сохранить одну тему')
      if(Math.abs(item.len-seconds)<1)reasons.push('Длительность близка к цели')
      for(const [key,label] of [['tip','Возможный совет'],['twist','Неожиданный тезис'],['conclusion','Вывод']]){
        const s=key==='conclusion'?section.at(-1):section.reduce((x,y)=>x[key]>=y[key]?x:y)
        if(s[key]>=.6)reasons.push(label+' — «'+s.text+'»')
      }
      item.reason=reasons.join(' · ')
      picks.push(item)
      if(picks.length===3)break
    }
    return picks
  }

  function show(c,words,picks){
    const box=$('picks')
    function add(parent,tag,text){
      const element=document.createElement(tag)
      element.textContent=text
      parent.append(element)
      return element
    }
    add(box,'p',(picks.length<3?'Для трёх разных вариантов не хватило законченных фраз подходящей длины. ':'')+
      'Баллы — оценка по сходству с примерами E5, словам и длительности. Сборка заменит весь монтаж выбранным отрывком. Можно отменить.')
    picks.forEach((p,index)=>{
      const card=add(box,'article','')
      add(card,'strong','Вариант '+(index+1)+' · '+p.score+'/100')
      add(card,'p','Исходник '+p.start.toFixed(2)+'–'+p.end.toFixed(2)+' с · ролик '+p.len.toFixed(1)+' с')
      add(card,'blockquote',p.text)
      add(card,'p',p.reason)
      add(card,'p',p.scores.map(x=>x.name+' '+x.points+'/'+x.max).join(' · '))
      add(card,'button','▶ Прослушать').onclick=()=>{
        stop()
        c.v.currentTime=p.start
        stop.until=p.end
        play()
      }
      add(card,'button','Собрать Reels').onclick=()=>{
        stop()
        checkpoint()
        invalidate()
        const clip={...c,start:p.start,end:p.end,words:words.slice(p.first,p.last+1)}
        clips.splice(0,clips.length,clip)
        select(clip)
        note('Ролик собран. Проверьте субтитры, вставки и звук перед экспортом. Вернуться к исходнику можно кнопкой «Отменить действие».')
      }
    })
    box.scrollIntoView({block:'nearest'})
  }

  async function find(){
    const goal=$('goal')
    if(!goal.reportValidity())return
    const seconds=goal.valueAsNumber,c=current
    stop();closePlan();note('')
    const job=jobAI={}
    lock(true)
    const key=[c.start,c.end,$('language').value,$('speechModel').value,$('cleanup').checked].join(':')
    const cached=transcripts.get(c.file)
    let words=c.words?.length?c.words:cached?.key===key?cached.words:null
    let stage='речь'
    try{
      if(!words?.length){
        $('phase').textContent='Читаю звук для Whisper…'
        const audio=await samples(c)
        if(jobAI!==job)return
        const chunks=await whisper(audio,c)
        if(jobAI!==job)return
        words=timestamps(chunks,c)
        transcripts.set(c.file,{key,words})
        asr?.terminate()
        asr=null
      }
      if(!words.length)return note('Нет распознанных слов. Проверьте наличие речи, язык и попробуйте Whisper Base.')
      if(words.length<5&&duration(c)>10)return note('Нет полных предложений для ролика. Распознано слишком мало слов. Выберите Whisper Base и нажмите «Распознать и добавить субтитры».')
      stage='смысл'
      const breaks=await pauseBreaks(c,words)
      if(jobAI!==job)return
      const parts=sentences(c,words,breaks)
      // Keep boundary context when the user has trimmed the source.
      const active=parts.filter(s=>s.complete)
      if(active.length&&parts[parts.indexOf(active[0])-1]?.asks)active[0].attached=true
      if(!active.length)return note('Нет полных предложений или надёжных пауз. Проверьте границы и расшифровку.')
      stage='смысл'
      $('phase').textContent='Сравниваю предложения в E5…'
      const vectors=await semantic([...prompts,...active.map(s=>s.text)],[],true)
      if(jobAI!==job)return
      const picks=rank(c,active,seconds,vectors)
      const warning=active.some(s=>s.suspect)?'Пропущены фразы с повтором или длинной временной меткой. Проверьте расшифровку. ':''
      if(!picks.length)return note(warning+'Нет законченных отрывков подходящей длины. Измените длительность или проверьте пунктуацию.')
      note(warning)
      show(c,words,picks)
    }catch{
      if(jobAI===job)note(stage==='речь'?'Не удалось распознать речь. Проверьте звук и память устройства.':'Не удалось загрузить или запустить E5. Проверьте соединение и память устройства.')
    }finally{
      if(jobAI===job){releaseLanguage();jobAI=null;lock(false)}
    }
  }
  $('goal').oninput=closePlan
  $('findMoments').onclick=find
})()
