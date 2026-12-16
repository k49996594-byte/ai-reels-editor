// Only boolean constraints cross the render worker boundary.
const limitsList=['noFade','soft','still','continuous','plain','natural','noText','staticText','noAccent','noMusic','noRoll','normalRate','noTitle','noEffects','noReference','keepPauses','keepStart','noStroke']
function limitsOf(...sources){
  return Object.fromEntries(limitsList.filter(k=>sources.some(s=>s?.[k])).map(k=>[k,true]))
}
function canFade(b){
  return !(b?.noFade||b?.plain||b?.soft||b?.noEffects)
}
function allowedAudio(track,b){
  const out={...track}
  if(b.noMusic){delete out.music;out.hits=null}
  if(b.noEffects||b.plain)delete out.sfx
  if(b.noRoll)out.rolls=[]
  return out
}
function guardPart(p,b){
  if(!canFade(b))p.fade=false
  if(b.still||b.soft&&p.move==='jump'){p.move='still';p.curve=null}
  if(b.natural||b.plain)p.grade=null
  if(b.noRoll)p.rolls=[]
  if(b.noTitle)p.heading=null
  if(b.noText)p.frames=null
  if(b.normalRate&&p.rate!==1)throw Error('Скорость не соответствует ограничениям')
}
