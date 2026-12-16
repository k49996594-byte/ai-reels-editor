const subtitleStyles={
  minimal:['Минималистичный',60,'#ffffff','#ffffff','sans-serif',2,72],
  expert:['Экспертный',68,'#ffffff','#82f4c9','sans-serif',3,65],
  dynamic:['Динамичный',86,'#ffffff','#e6ff38','sans-serif',9,61],
  premium:['Премиальный',74,'#fffbf2','#ffd493','serif',2,71],
  podcast:['Подкастовый',74,'#ffffff','#ffffff','sans-serif',0,68]
}
function presetStyle(key){
  const [,size,ink,accent,font,stroke,position]=subtitleStyles[key]
  return {...defaults,textMotion:({minimal:"fade",expert:"highlight",dynamic:"groups",premium:"pulse",podcast:"highlight"})[key],preset:key,size,ink,accent,font,stroke,position}
}
function presetSettings(style){
  return {highlight:style.preset!=='minimal',animated:['dynamic','podcast','expert'].includes(style.preset)}
}
function styleGallery(){
  for(const [key,[name]] of Object.entries(subtitleStyles)){
    const button=document.createElement('button'),tile=document.createElement('canvas')
    button.dataset.style=key
    tile.width=1080;tile.height=370
    const g=tile.getContext('2d'),bg=g.createLinearGradient(0,0,1080,370)
    bg.addColorStop(0,'#403553');bg.addColorStop(.62,'#172a3c');bg.addColorStop(1,'#24635c')
    g.fillStyle=bg
    g.fillRect(0,0,1080,370)
    const words=['Это','важный','момент'].map((text,i)=>({text,start:i,end:i+1}))
    const s=presetStyle(key)
    const sample={words,captions:presetSettings(s),start:0,end:3}
    const cue=cuesFor(sample,s)[0]
    renderCue(g,sample,cue,textFrame(cue,1.16,s),s,185)
    button.append(tile,name)
    button.onclick=()=>{
      stop();checkpoint();invalidate();closePlan()
      const group=$('allClips').checked?clips:[current]
      for(const c of group){
        c.style=presetStyle(key)
        c.captions=presetSettings(c.style)
        enforceGuide(c,limitsOf(c.bans,liveGuide()))
      }
      syncAI(true)
      const word=current.words?.find(w=>inside(current,w))
      if(word)current.v.currentTime=Math.max(word.start,current.start)+.01
      draw()
      note(name+' · '+group.length+' фрагм. '+(word?'Проверьте оформление в окне видео.':'Для текста на видео распознайте речь.'))
    }
    $('presets').append(button)
  }
}
styleGallery()
