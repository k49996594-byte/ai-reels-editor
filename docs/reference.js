// Сравнение центрального масштабирования со статичным кадром по сетке.
// Требуем выигрыш в нескольких квадрантах, чтобы движение одного объекта не считалось зумом.
function scaleMotion(a,b,w,h){
  const error=scale=>{
    const q=[0,0,0,0]
    for(let y=20;y<h-20;y+=4)for(let x=16;x<w-16;x+=4){
      const u=Math.round((x-w/2)/scale+w/2),v=Math.round((y-h/2)/scale+h/2)
      q[+(x>w/2)+2*(y>h/2)]+=Math.abs(a[v*w+u]-b[y*w+x])
    }
    return q
  }
  const base=error(1)
  if(avg(base)<1200)return 0
  let best=1,min=avg(base)*.73
  for(const s of [.9,.94,.97,1.03,1.06,1.1]){
    const q=error(s)
    if(avg(q)<min&&q.filter((n,i)=>n<base[i]*.85).length>=3){best=s;min=avg(q)}
  }
  return Math.sign(best-1)
}
function analyzeShots(stats,shots,lens){
  const moves=[],inserts=[],dips=[]
  const distance=(a,b)=>avg(a.thumb.map((v,i)=>Math.abs(v-b.thumb[i])))
  const samples=shots.map((t,i)=>stats[Math.min(stats.length-1,Math.floor((t+lens[i]/2)*5))])
  for(const [i,t] of shots.entries()){
    const votes=stats.slice(Math.round(t*5),Math.round((t+lens[i])*5)).map(s=>s.motion).filter(Boolean)
    const sign=votes.length>=2&&Math.abs(avg(votes))>.65?Math.sign(avg(votes)):0
    moves.push(sign>0?'in':sign<0?'out':null)
    if(i&&i+1<shots.length&&lens[i]<=3&&distance(samples[i-1],samples[i+1])<16&&
        distance(samples[i-1],samples[i])>32&&samples[i].light>18)inserts.push({at:t,len:lens[i]})
  }
  stats.forEach(({light},i)=>{
    if(light<14&&stats[i-1]?.light>=14&&stats[i-2]?.light>45&&stats.slice(i+1,i+5).some(f=>f.light>45))dips.push(i/5)
  })
  return {moves,inserts,dips}
}
function referenceText(stats){
  const candidates=stats.map(s=>s.text).filter(Boolean)
  const cluster=candidates.map(a=>candidates.filter(b=>Math.abs(a.y-b.y)<.045)).sort((a,b)=>b.length-a.length)[0]
  if(!cluster||cluster.length<Math.max(3,stats.length*.15))
    return {style:null,description:'Устойчивую область надписей определить не удалось. Оформление не переносится.'}
  const yellow=avg(cluster.map(t=>t.yellow)),dark=avg(cluster.map(t=>t.dark))>.6
  const style={
    position:clamp(Math.round(100*avg(cluster.map(t=>t.y))),18,80),
    size:clamp(Math.round(1920*avg(cluster.map(t=>t.size))),54,82),
    ink:yellow>.7?'#ffe586':'#ffffff',stroke:dark?6:4
  }
  if(yellow>.08&&yellow<.7)style.accent='#ffe586'
  const shift=Math.max(...cluster.map(t=>t.y))-Math.min(...cluster.map(t=>t.y))
  return {style,description:[
    'Вероятные надписи · адаптация для 1080 × 1920 · центр '+style.position+'% сверху · ≈ '+style.size+' пикс. · '+(yellow>.7?'желтоватые.':'светлые.'),
    dark?'Тёмные края могут быть обводкой или фоном.':'Обводка не определена.',
    shift>.025?'Положение меняется.':'Положение устойчивое.',
    style.accent?'Возможны жёлтые акценты.':'Выделение слов не установлено.',
    'Точный шрифт и тип анимации неизвестны.'
  ].join(' ')}
}
async function referenceAudio(file,end){
  try{
    const hits=await accents(file,end)
    const gaps=hits.slice(1).map((t,i)=>t-hits[i])
    const period=[...gaps].sort((a,b)=>a-b)[Math.floor(gaps.length/2)]
    const steady=gaps.length>=4&&period<=1.5&&gaps.filter(d=>Math.abs(d-period)<.08).length>=gaps.length*.65
    return {hits,period:steady?period:null,description:'Звуковых пиков '+hits.length+
      (steady?' · примерный пульс '+Math.round(60/period)+' уд/мин':' · устойчивый пульс не определён')+
      '. Пики могут быть речью или шумом.'}
  }catch{return {hits:[],description:'Звук отсутствует или недоступен для анализа.'}}
}
