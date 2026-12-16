const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert')
const box={assert,console,$:()=>({addEventListener(){}}),clamp:(x,l,h)=>Math.max(l,Math.min(h,x))}
vm.createContext(box)
for(const script of ['guard','rhythm','creative'])vm.runInContext(fs.readFileSync('docs/'+script+'.js','utf8'),box)
vm.runInContext(`
for(const ban of ['Не используй переход через чёрный','Запрет на чёрные экраны','Никаких фейдов','Затемнение — нет','Без чёрных кадров','не применять затемнения','Полностью исключить переходы','Запреты: чёрные переходы, приближения','Без fade to black','Переходы через черный не добавляй']){
  for(const phrase of ['Переходы через чёрный','Сделай цвет ярче','Заголовок: Один день']){
    for(const s of [ban+'\\n'+phrase,phrase+'\\n'+ban]){
      const g=creativeGuide(s)
      assert(!canFade(g),s)
    }
  }
}
for(let n=5;n<500;n+=5){
 const words=Array.from({length:n},(_,i)=>({start:i*.45,end:(i+1)*.45-.01,text:i%21?'текст':'текст.'}))
 for(const rate of [.5,1,1.25,2]){
  const c={words,rate}, end=n*.45
  const cuts=timedCuts(c,0,end,[4.8,6.4,5.6,7.2,5.2],0,0)
  let start=0
  for(const {t} of cuts){
    assert(t>start&&t<end)
    assert(!words.some(w=>w.start<t&&w.end>t))
    start=t
  }
  assert(Math.abs(cuts.length+1-end/rate/5.84)<2)
 }
}
console.log('60 conflicts, 396 rhythm checks OK')
`,box)
