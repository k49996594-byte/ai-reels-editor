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
