const clamp=(n,a,b)=>Math.max(a,Math.min(b,n))
const avg=a=>a.reduce((s,x)=>s+x,0)/a.length
const round2=n=>Math.round(n*100)/100
let reference,scanId,backing={}
function frameStats(data,w,h){
  const gray=new Float32Array(w*h),rgb=[0,0,0]
  let sat=0,weight=0,center=0
  for(let i=0;i<gray.length;i++){
    const r=data[i*4],g=data[i*4+1],b=data[i*4+2]
    rgb[0]+=r;rgb[1]+=g;rgb[2]+=b
    gray[i]=.299*r+.587*g+.114*b
    sat+=Math.max(r,g,b)-Math.min(r,g,b)
  }
  const rows=[]
  for(let y=1;y<h-1;y++){
    let hits=0,yellow=0
    for(let x=1;x<w-1;x++){
      const i=y*w+x,d=Math.abs(gray[i]-gray[i-1])+Math.abs(gray[i]-gray[i-w])
      weight+=d;center+=d*x
      if(gray[i]>165&&Math.min(gray[i-1],gray[i+1],gray[i+w],gray[i-w])<100){
        hits++
        if(data[i*4+2]<135)yellow++
      }
    }
    if(hits>=6)rows.push({y,yellow,hits})
  }
  const text=rows.length>=3&&rows.length<h*.25?{y:avg(rows.map(r=>r.y))/h,size:rows.length/h,yellow:avg(rows.map(r=>r.yellow/r.hits))>.45}:null
  return {gray,rgb:rgb.map(n=>n/gray.length),light:avg(gray),sat:sat/gray.length,x:weight?center/weight/w:.5,text}
}
function onceMedia(v,event){
  return new Promise((resolve,reject)=>{
    const finish=ok=>{clearTimeout(timer);v['on'+event]=v.onerror=null;ok?resolve():reject(Error('Файл не читается'))}
    const timer=setTimeout(()=>finish(false),12000)
    v['on'+event]=()=>finish(true)
    v.onerror=()=>finish(false)
  })
}
$('reference').onchange=()=>{
  $('match').checked=false
  $('match').disabled=true
  reference=null
  closePlan()
  $('report').textContent='Нажмите «Анализировать».'
}
$('halt').onclick=()=>{if(scanId)scanId.cancel=true}
$('scan').onclick=async()=>{
  const file=$('reference').files[0],report=$('report')
  if(!file){report.textContent='Сначала выберите видео.';return}
  const id=scanId={},v=document.createElement('video'),canvas=document.createElement('canvas')
  $('scan').disabled=$('reference').disabled=true
  $('halt').hidden=false
  v.muted=true;v.playsInline=true
  v.src=URL.createObjectURL(file)
  try{
    await onceMedia(v,'loadeddata')
    const w=canvas.width=160,h=canvas.height=224,g=canvas.getContext('2d',{willReadFrequently:true})
    const end=Math.min(v.duration,60),shots=[0],stats=[]
    let prev
    for(let i=0;i<end*5;i++){
      if(id.cancel){report.textContent='Анализ остановлен.';return}
      const t=i/5
      if(i){v.currentTime=t;await onceMedia(v,'seeked')}
      g.drawImage(v,0,0,w,h)
      const {gray,...f}=frameStats(g.getImageData(0,0,w,h).data,w,h)
      if(prev){
        let diff=0
        for(let k=0;k<gray.length;k++)diff+=Math.abs(gray[k]-prev[k])
        const color=avg(f.rgb.map((n,j)=>Math.abs(n-stats.at(-1).rgb[j])))
        if((diff/gray.length>42||color>47)&&t-shots.at(-1)>.35)shots.push(t)
      }
      stats.push(f);prev=gray
      report.textContent='Анализ · '+Math.round(100*(i+1)/Math.ceil(end*5))+'%'
    }
    const lens=shots.map((t,i)=>round2((shots[i+1]??end)-t))
    const text=stats.map(s=>s.text).filter(Boolean)
    const x=avg(stats.map(s=>s.x)),sat=avg(stats.map(s=>s.sat)),light=avg(stats.map(s=>s.light))
    const hex='#'+[0,1,2].map(i=>Math.round(avg(stats.map(s=>s.rgb[i]))).toString(16).padStart(2,'0')).join('')
    const style=text.length>=Math.max(2,stats.length*.1)?{
      position:clamp(Math.round(100*avg(text.map(s=>s.y))),8,92),
      size:clamp(Math.round(1920*avg(text.map(s=>s.size))),48,104),
      ink:avg(text.map(s=>+s.yellow))>.5?'#ffe566':'#ffffff',stroke:9
    }:null
    const sec=round2(avg(lens))
    reference={lens:lens.length>1?lens:[],style,x:Math.round(100*x),grade:{light:clamp((light-128)/500,-.09,.09),sat:clamp(.88+sat/300,.88,1.25)}}
    report.textContent=['Оценка за '+round2(end)+' с · склеек '+(shots.length-1)+' ('+Math.round((shots.length-1)*60/end)+'/мин)',
      'Планы, с — '+lens.join(' · '),'Среднее '+sec+' с · '+(shots.length===1?'без смены плана':sec<1.5?'быстро':sec<3?'умеренно':'спокойно'),
      'Центр деталей по ширине '+reference.x+'% · средний цвет '+hex+' · яркость '+Math.round(light*100/255)+'%',
      style?'Вероятные надписи на высоте '+style.position+'% сверху, '+(style.ink==='#ffffff'?'светлые':'желтоватые')+', контрастные, размер ≈ '+style.size+' пикс. Шрифт неизвестен.':'Надписи уверенно не определены.'].join('\n')
    $('match').disabled=false
    $('match').checked=true
    closePlan()
  }catch{report.textContent='Не удалось прочитать референс. Попробуйте MP4 H.264.'}
  finally{URL.revokeObjectURL(v.src);$('scan').disabled=$('reference').disabled=false;$('halt').hidden=true;scanId=null}
}
const effectIds=['move','transition','rate','tone']
const profiles=new Map()
try{for(const pair of JSON.parse(localStorage.getItem('kadr.styles')||'[]'))profiles.set(...pair)}catch{}
function showClients(){
  $('clients').length=1
  for(const name of profiles.keys())$('clients').add(new Option(name,name))
}
showClients()
function storeProfiles(name){
  try{
    localStorage.setItem('kadr.styles',JSON.stringify([...profiles]))
    showClients()
    $('clients').value=name
    $('saved').textContent=name?'Сохранено на этом устройстве.':'Профиль удалён.'
  }catch{$('saved').textContent='Браузер не разрешил сохранение.'}
}
$('storeStyle').onclick=()=>{
  const name=$('client').value.trim()
  if(!name){$('saved').textContent='Введите название.';return}
  profiles.set(name,{rules:$('rules').value,style:styleOf(current||{}),effects:Object.fromEntries(effectIds.map(id=>[id,$(id).value]))})
  storeProfiles(name)
  closePlan()
}
$('clients').onchange=()=>{
  const name=$('clients').value,p=profiles.get(name)
  $('client').value=name
  $('rules').value=p?.rules||''
  for(const id of effectIds)$(id).value=p?.effects[id]||''
  $('saved').textContent=p?'Оформление применится через план монтажа.':'Без сохранённого стиля.'
  closePlan()
}
$('forget').onclick=()=>{
  if(profiles.delete($('clients').value)){storeProfiles('');$('clients').onchange()}
}
$('studio').oninput=closePlan
const runtime=c=>duration(c)/(c.rate||1)
function colorOf(c){
  return c.grade||({rich:{sat:1.35,light:0},bright:{sat:1,light:.08},mono:{sat:0,light:0}}[c.tone])
}
function headingPaint(g,c,y){
  const s=styleOf(c)
  g.save()
  g.font='bold 84px '+s.font
  g.textAlign='center'
  g.lineWidth=10
  g.strokeStyle=s.outline
  g.fillStyle=s.accent
  g.strokeText(c.heading.text,540,y,960)
  g.fillText(c.heading.text,540,y,960)
  g.restore()
}
function camera(c,t){
  let progress=clamp((t-c.start)/duration(c),0,1)
  if(c.move==='out')progress=1-progress
  const zoom=c.move==='in'||c.move==='out'?1+progress*.16:1
  const color=colorOf(c)
  const [x,y,w,h]=crop(c)
  ctx.save()
  if(color)ctx.filter='saturate('+color.sat+') brightness('+(1+color.light)+')'
  ctx.drawImage(c.v,x+w*(1-1/zoom)/2,y+h*(1-1/zoom)/2,w/zoom,h/zoom,0,0,1080,1920)
  ctx.restore()
  if(c.heading){
    const dt=(t-c.heading.at)/(c.rate||1)
    if(dt>=0&&dt<2)headingPaint(ctx,c,420+Math.max(0,80-320*dt))
  }
}
async function overlayData(c,offset){
  const rate=c.rate||1,len=runtime(c)
  const rolls=[]
  for(const r of backing.rolls||[]){
    const start=Math.max(0,r.start-offset),end=Math.min(len,r.start+r.len-offset)
    if(end<=start)continue
    rolls.push({...r,start,end,skip:Math.max(0,offset-r.start),photo:r.file.type.startsWith('image/')})
  }
  let heading
  if(c.heading){
    const at=(c.heading.at-c.start)/rate
    if(at<len&&at+2>0){
      const canvas=document.createElement('canvas')
      canvas.width=1080;canvas.height=200
      headingPaint(canvas.getContext('2d'),c,120)
      heading={at,png:await new Promise(resolve=>canvas.toBlob(resolve))}
    }
  }
  return {rolls,heading,rate,move:c.move,fade:c.transition==='fade',grade:colorOf(c)}
}
// Use Russian labels even when the browser's native file picker is in English.
for(const id of ['reference','roll','music','sfx']){
  const input=$(id),choose=document.createElement('button'),clear=document.createElement('button')
  const box=document.createElement('div')
  box.className='upload'
  const empty=id==='roll'?'＋ Фото и видео':id==='reference'?'＋ Выбрать видео':'＋ Выбрать аудио'
  input.hidden=true
  input.parentElement.after(box)
  choose.textContent=empty
  choose.onclick=()=>input.click()
  clear.textContent='×'
  clear.title='Убрать файл'
  clear.hidden=true
  clear.onclick=()=>{
    input.value=''
    input.dispatchEvent(new Event('change',{bubbles:true}))
    closePlan()
  }
  input.addEventListener('change',()=>{
    const names=[...input.files].map(f=>f.name).join(', ')
    choose.textContent=names||empty
    choose.title=names
    clear.hidden=!names
    closePlan()
  })
  box.append(choose,clear)
}
