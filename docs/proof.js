// Suggestions are tied to word indices. Never apply them during transcription.
;(()=>{
  const key='kadr.terms.v1',box=$('proofList'),input=$('terms')
  const status=text=>$('termsStatus').textContent=text
  const norm=s=>s.toLowerCase().replace(/ё/g,'е').replace(/[^\p{L}\p{N}]/gu,'')
  try{input.value=localStorage.getItem(key)||''}catch{status('Браузер не разрешил чтение словаря.')}
  function parseTerms(){
    const terms=[]
    for(const line of input.value.split('\n')){
      if(!line.trim())continue
      const fields=line.split('=').map(v=>v.trim().split(/\s+/))
      const [from,to=from]=fields
      if(fields.length>2||from.length!==to.length||from.length>8||
        [...from,...to].some(w=>!norm(w)||w.length>46))return null
      terms.push({from:from.map(norm),to,alias:fields.length===2})
    }
    return terms.sort((a,b)=>b.from.length-a.from.length)
  }
  const invalid='Проверьте словарь. До 8 слов в названии, по обе стороны знака = одинаковое число слов.'
  input.oninput=()=>{box.replaceChildren();status('Изменения не сохранены.')}
  $('clearTerms').onclick=()=>{input.value='';input.oninput()}
  $('saveTerms').onclick=()=>{
    const terms=parseTerms()
    if(!terms)return status(invalid)
    try{
      if(terms.length)localStorage.setItem(key,input.value)
      else localStorage.removeItem(key)
      status('Сохранено в этом браузере. Записей — '+terms.length+'.')
    }catch{status('Браузер не разрешил сохранение. Словарь доступен до обновления страницы.')}
  }

  // At most one substitution, insertion or deletion for longer terms.
  function near(a,b){
    if(Math.min(a.length,b.length)<5||Math.abs(a.length-b.length)>1||a[0]!==b[0])return false
    let i=0
    while(i<a.length&&a[i]===b[i])i++
    return a.slice(i+Number(a.length>=b.length))===b.slice(i+Number(b.length>=a.length))
  }
  function spelling(text,word){
    return text.replace(/^([^\p{L}\p{N}]*).*?([^\p{L}\p{N}]*)$/u,(_,left,right)=>left+word+right)
  }
  function suggest(words,terms){
    const tokens=words.map(w=>norm(w.text)),changes=[]
    let first=0
    for(let i=0;i<words.length;i++){
      const w=words[i],next=words[i+1],before=tokens[i-1],after=tokens[i+1]
      let text=w.text,reason=[]
      const match=terms.find(t=>t.from.every((v,k)=>v===tokens[i+k]))||
        terms.find(t=>!t.alias&&t.from.length===1&&near(t.from[0],tokens[i]))
      if(match){
        const replacement=match.to.map((v,k)=>spelling(words[i+k].text,v))
        if(replacement.some((v,k)=>v!==words[i+k].text)){
          changes.push({i,replacement,why:'Проверьте написание по словарю'})
          i+=replacement.length-1
          continue
        }
      }else if(tokens[i]==='компания'&&['рекламная','избирательная','предвыборная'].includes(before)){
        text=spelling(text,'кампания')
        reason.push('По контексту речь может идти о мероприятиях')
      }else if(tokens[i]==='течении'&&before==='в'&&['часа','дня','недели','месяца','года'].includes(after)){
        text=spelling(text,'течение')
        reason.push('Указан промежуток времени')
      }
      if(!tokens[i])continue
      const pause=next?next.start-w.end:0
      if(i===first&&/^[а-яёa-z]/.test(text)){
        text=text[0].toUpperCase()+text.slice(1)
        reason.push('Начало фразы')
      }
      if(!/[.!?…,:;»"]$/.test(text)){
        if((after==='что'&&['думаю','считаю','знаю','сказал','сказала','вижу'].includes(tokens[i]))||
          (after==='потому'&&tokens[i+2]==='что')||(after==='но'&&i>first)){
          text+=','
          reason.push('Связка между частями фразы')
        }else if((!next||pause>=.85)&&i-first>=2&&!['и','а','но','что','если','или','the','and','or'].includes(tokens[i])){
          const question=['как','зачем','почему','когда','где','why','how','where'].includes(tokens[first])
          text+=question?'?':'.'
          reason.push(next?'Пауза '+pause.toFixed(1)+' с':'Конец фрагмента')
        }
      }
      if(/[.!?…][»"]?$/.test(text))first=i+1
      if(text!==w.text)changes.push({i,replacement:[text],why:reason.join(' · ')})
    }
    return changes
  }
  $('proof').onclick=()=>{
    closePlan()
    const terms=parseTerms(),c=current
    if(!terms){box.textContent=invalid;return}
    const active=c.words.map((w,index)=>({...w,index})).filter(w=>inside(c,w))
    const choices=suggest(active,terms)
    if(!choices.length){box.textContent='Нет предложений. Проверьте текст на слух.';return}
    const add=(parent,tag,text)=>{
      const el=document.createElement(tag)
      el.textContent=text
      parent.append(el)
      return el
    }
    const apply=add(box,'button','Применить отмеченные правки')
    const message=add(box,'p','')
    for(const item of choices){
      const {i,replacement,why}=item,end=i+replacement.length
      const row=add(box,'div','')
      row.append(listen(c,()=>active[Math.max(0,i-2)].start,()=>active[Math.min(active.length-1,end+1)].end))
      const label=add(row,'label','')
      item.check=add(label,'input','')
      item.check.type='checkbox'
      add(label,'strong',active.slice(i,end).map(w=>w.text).join(' ')+' → '+replacement.join(' '))
      add(label,'small',why+' · '+active[i].start.toFixed(2)+' с')
      add(label,'span',active.slice(Math.max(0,i-3),end+3).map(w=>w.text).join(' '))
    }
    apply.onclick=()=>{
      const selected=choices.filter(item=>item.check.checked)
      if(!selected.length){message.textContent='Сначала отметьте проверенные правки.';return}
      stop();checkpoint();invalidate()
      const words=c.words.slice()
      for(const item of selected)item.replacement.forEach((text,k)=>{
        const index=active[item.i+k].index
        words[index]={...words[index],text}
      })
      c.words=words
      syncAI(true);draw()
      note('Применено правок — '+selected.length+'. Время слов сохранено.')
    }
  }
})()
