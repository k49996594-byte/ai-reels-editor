// Boundaries refer to source time. The rhythm and beat grid use output time.
function timedCuts(c,from,to,lens,first,offset,phrases=[],hits=[],ref=null){
  if(!lens.length||to<=from)return []
  const rate=c.rate||1
  const words=(c.words||[]).filter(w=>w.start>=from&&w.end<=to)
  const starts=new Map(phrases.map((u,i)=>[u.start,i]))
  const edges=[]
  for(let i=1;i<words.length;i++){
    const prev=words[i-1],w=words[i]
    if(w.start<prev.end)continue
    const j=starts.get(w.start)
    const a=phrases[j-1]?.vector,b=phrases[j]?.vector
    const change=a&&b?1-a.reduce((s,v,k)=>s+v*b[k],0):0
    const pause=w.start-prev.end
    const sentence=/[.!?…]["»)]?$/.test(prev.text)
    const clause=/[,;:–—]$/.test(prev.text)
    const hinge=/^(поэтому|однако|теперь|затем|сначала|далее|итак|например|but|then|finally)$/i.test(w.text)
    const weight=(sentence?.44:clause?.25:0)+Math.min(.28,pause*.7)+(hinge?.22:0)+Math.min(.25,change)
    const why=sentence?'конец предложения':pause>=.25?'пауза в речи':hinge?'переход к новой мысли':clause?'граница части фразы':change>.12?'смена смысла по E5':'между словами'
    edges.push({t:w.start,weight,why})
  }
  const out=[]
  let start=from,ideal=from
  while(out.length<240){
    const target=clamp(lens[(first+out.length)%lens.length],.5,60)
    const remaining=(to-start)/rate
    const tail=Math.max(.32,Math.min(2,target*.48))
    if(remaining<target+tail-.001)break
    ideal=clamp(ideal+target*rate,start+target*.76*rate,start+target*1.24*rate)
    const lower=start+target*.55*rate,upper=Math.min(to-tail*rate,start+target*1.52*rate)
    let best
    for(const e of edges){
      if(e.t<lower||e.t>upper)continue
      const point=offset+(e.t-from)/rate
      const beat=hits?.some(t=>Math.abs(t-point)<.15)||ref?.audio?.period&&ref.audio.hits.some(t=>Math.abs(t-point%ref.end)<.12)
      const cost=2*Math.abs(e.t-ideal)/(rate*target)-e.weight-(beat?.23:0)
      if(!best||cost<best.cost)best={...e,cost,why:e.why+(beat?' и удар':'')}
    }
    if(!best){
      let t=Math.min(upper,ideal)
      const word=words.find(w=>w.start<t&&w.end>t)
      if(word)t=word.end
      if(t>to-tail*rate||t<=start)break
      best={t,why:word?'после длинного слова':'ритм в отрезке без меток'}
    }
    out.push({...best,target})
    start=best.t
  }
  return out
}
function frameShot(p,i,count,accent,measured,explicit,g){
  const base=p.zoom||1
  if(g.still||explicit==='still'){
    p.move='still'
    if(g.still)p.zoom=1
    return 'статичная камера по ТЗ'
  }
  if(count===1&&!measured&&!explicit){p.move='still';return 'единый план'}
  if(g.soft){
    p.move=i%2?'out':'in'
    p.travel=Math.min(3/base-1,.065)
    return 'мягкая смена масштаба без скачка'
  }
  const push=accent||i%4===1
  const move=explicit||measured||(push?'in':i%4===3?'out':'still')
  const level=accent?1.09:i%4===2?1.16:i%4===3?1.03:1
  p.zoom=round2(Math.min(3,base*level))
  p.move=move
  p.travel=Math.min(3/p.zoom-1,accent?.12:Math.min(.1,.035*runtime(p)))
  if(p.travel<=.001)p.move='still'
  return explicit?'выбранное движение':measured?'движение в образце':accent?'акцент на ключевой мысли':i%4===2?'укрупнение для смены плана':move==='out'?'возврат к общему плану':push?'плавный акцент':'общий план'
}

// Keep measured lengths intact in the report. Only the repeatable pattern is filtered.
function referencePattern(lengths,verbatim=false){
  const values=lengths.filter(n=>Number.isFinite(n)&&n>0)
  if(verbatim||values.length<2)return {lens:values,ignored:[]}
  const sorted=[...values].sort((a,b)=>a-b)
  const median=sorted[Math.floor((sorted.length-1)/2)]
  const low=Math.min(1,median/4)
  const high=Math.max(9,median*3)
  const sparse=values.length===2&&sorted[1]>high
  const use=t=>t>=low&&t<=high
  let lens=values.filter(use)
  // Two observations do not establish a distribution. Never loop a flash alone.
  if(sparse&&median<1)lens=[5]
  return {lens,ignored:values.filter(t=>!lens.includes(t)),sparse}
}
function patternNote(pattern){
  if(!pattern.ignored.length)return ''
  return (pattern.sparse?'Мало наблюдений. ':'')+'Вне повторяемого ритма · '+pattern.ignored.join(' / ')+' с. Ориентир '+round2(avg(pattern.lens))+' с. Для точного повтора включите «Сохранять длинные планы».'
}

// One continuous scale curve per run. Jumps are allowed only for the jump operation.
function connectShots(parts,base,explicit,guide={}){
  if(!parts.length)return
  const limit=3/base
  let last=parts[0].move==='out'?Math.min(limit,1.16):1
  const direction=explicit==='in'||explicit==='out'
  const length=total(parts)
  let time=0
  for(const [i,p] of parts.entries()){
    delete p.curve
    if(guide.still||p.move==='still'&&explicit==='still'){
      p.zoom=guide.still?1:base
      p.move='still'
      continue
    }
    let from=last,to=from
    const step=clamp(p.travel??.14,.055,.16)
    if(p.move==='jump'&&!guide.soft){
      if(parts.length===1)to=Math.min(limit,1.16)
      else from=to=i%2?Math.min(limit,1.16):1
    }else if(direction){
      const scaleAt=t=>1+Math.min(limit-1,.2)*(explicit==='in'?t:1-t)
      from=scaleAt(time/length)
      to=scaleAt((time+runtime(p))/length)
      p.move=explicit
    }else if(p.move==='in'||p.move==='out'){
      const sign=p.move==='in'?1:-1
      to=clamp(from+sign*step,1,Math.min(limit,1.24))
      if(Math.abs(to-from)<.035)to=clamp(from-sign*step,1,Math.min(limit,1.24))
      p.move=to===from?'still':to>from?'in':'out'
    }
    p.curve={from,to,base}
    p.zoom=round2(base*Math.min(from,to))
    last=to
    time+=runtime(p)
  }
}
function cameraCurve(c){
  if(c.curve)return c.curve
  const high=1+Math.min(3/c.zoom-1,c.travel??.16)
  return {base:c.zoom,from:c.move==='out'?high:1,to:c.move==='in'||c.move==='jump'?high:1}
}
function cameraScale(c,t){
  const {from,to,lo=0,hi=1}=cameraCurve(c)
  const f=lo+(hi-lo)*clamp((t-c.start)/duration(c),0,1)
  return from+(to-from)*(c.move==='jump'?Number(f>=.5):f*f*(3-2*f))
}
function motionName(p){
  return ({jump:'резкая смена крупности',in:'плавное приближение',out:'плавное отдаление'})[p.move]||'статика'
}
