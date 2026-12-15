import {prepareVoice} from './voice.js?v=1'
const get=self.fetch.bind(self)
self.fetch=async(url,opts)=>{
  const file=String(url)
  if(!file.includes('/whisper-small/onnx/')||!file.endsWith('.onnx'))return get(url,opts)
  const count=file.endsWith('encoder_model_quantized.onnx')?3:4
  const parts=[]
  for(let i=0;i<count;i++){
    postMessage({status:'Whisper Small · '+(count===3?'анализ звука':'расшифровка')+' · загрузка '+(i+1)+' из '+count})
    const r=await get(file+'.0'+i,opts)
    if(!r.ok)throw Error('Small')
    parts.push(await r.blob())
  }
  const body=new Blob(parts)
  return new Response(body,{headers:{'Content-Length':String(body.size)}})
}
import {env,pipeline} from './transformers.min.js'
env.allowLocalModels=true
env.allowRemoteModels=false
env.localModelPath=new URL('./models/',location.href).href
const wasm=env.backends.onnx.wasm
wasm.wasmPaths=new URL('./',location.href).href
wasm.numThreads=1
const hz=16000
let recognize

// Give each inference its own time origin. Prefer quiet boundaries, without
// depending on Whisper's cross-window text alignment to recover later speech.
function split(a){
  const ends=[]
  let start=0
  while(a.length-start>18*hz){
    let best=Infinity,cut
    for(let i=start+10*hz;i<=Math.min(start+16*hz,a.length-5*hz);i+=320){
      let power=0
      for(let k=i-800;k<i+800;k++)power+=a[k]*a[k]
      const cost=power+.00001*Math.abs((i-start)/hz-14)
      if(cost<best){best=cost;cut=i}
    }
    ends.push(cut)
    start=cut
  }
  return [...ends,a.length]
}
function audible(a,start,end){
  let active=0
  for(let i=start;i<end;i+=320){
    let power=0
    for(let k=i;k<Math.min(end,i+320);k++)power+=a[k]*a[k]
    if(power/320>.00000025&&++active>=5)return true
  }
  return false
}
function gaps(a,from,to,words){
  const missing=[]
  let cursor=from
  for(const {timestamp:[s,e]} of [...words,{timestamp:[to/hz,to/hz]}]){
    const next=Math.round(s*hz)
    if((!words.length||next-cursor>=3*hz)&&audible(a,cursor,next))missing.push([cursor,next])
    cursor=Math.max(cursor,Math.round(e*hz))
  }
  return missing
}
onmessage=async({data:{audio:source,language,model,cleanup}})=>{
 try{
  if(!recognize){
   recognize=await pipeline('automatic-speech-recognition','Xenova/whisper-'+model,{
   dtype:'q8',device:'wasm',progress_callback:e=>{
    if(e.status==='progress')postMessage({status:'Загрузка модели · '+(e.file.includes('encoder')?'анализ звука':e.file.includes('decoder')?'расшифровка':'словарь')+' '+Math.round(e.progress)+'%'})
   }
  })
   // Transformers.js 3.7.2 passes the count of 10 ms mel frames to
   // _extract_token_timestamps, which slices 20 ms encoder positions.
   // Restrict alignment to actual speech input, excluding Whisper padding.
   const modelInstance=recognize.model
   const generate=modelInstance.generate.bind(modelInstance)
   modelInstance.generate=options=>generate({...options,num_frames:Math.max(1,Math.ceil(options.num_frames/2))})
  }
  postMessage({status:cleanup?'Подавляю фоновый шум…':'Выравниваю громкость…'})
  const audio=prepareVoice(source,cleanup)
  const ends=split(audio),chunks=[],warnings=[]
  let start=0
  async function decode(lo,hi){
    if(!audible(audio,lo,hi))return []
    const segment=audio.slice(lo,hi)
    let peak=0
    for(const x of segment)peak=Math.max(peak,Math.abs(x))
    if(peak<.1){
      const gain=Math.min(12,.5/peak)
      for(let j=0;j<segment.length;j++)segment[j]*=gain
    }
    const result=await recognize(segment,{language,task:'transcribe',return_timestamps:'word'})
    const list=[]
    for(const {text,timestamp:[a,b]} of result.chunks){
      if(!text.trim()||!Number.isFinite(a))continue
      const begin=Math.max(lo/hz+a,list.at(-1)?.timestamp[1]??lo/hz)
      const end=Math.min(hi/hz,lo/hz+(b??a+.35))
      if(end>begin)list.push({text,timestamp:[begin,end]})
    }
    return list
  }
  // Timestamp alignment can collapse onto a single token or land outside
  // the input. Change the acoustic context, then retain only the gap itself.
  async function recover(lo,hi){
    const left=Math.max(0,lo-2*hz),right=Math.min(audio.length,hi+2*hz)
    const retry=await decode(left,right)
    return retry.filter(({timestamp:[a,b]})=>(a+b)*hz/2>=lo&&(a+b)*hz/2<hi&&b-a<=4)
      .map(({text,timestamp:[a,b]})=>({text,timestamp:[Math.max(lo/hz,a),Math.min(hi/hz,b)]}))
  }
  for(const [i,end] of ends.entries()){
    const report=(done,label)=>postMessage({progress:done/audio.length,status:
      'Whisper '+model+' · часть '+(i+1)+' из '+ends.length+' · '+label+' · '+(done/hz).toFixed(1)+' из '+(audio.length/hz).toFixed(1)+' с'})
    report(start,'распознаю')
    // A word spanning a cut belongs to the window containing its midpoint.
    // Use the surrounding speech for inference, never for extra running time.
    const context=hz
    const decoded=await decode(Math.max(0,start-context),Math.min(audio.length,end+context))
    const words=decoded.filter(({timestamp:[a,b]})=>(a+b)*hz/2>=start&&(a+b)*hz/2<end)
      .map(({text,timestamp:[a,b]})=>({text,timestamp:[Math.max(start/hz,a),Math.min(end/hz,b)]}))
    for(const [lo,hi] of gaps(audio,start,end,words)){
      report(start,'повторная проверка звука')
      const mid=hi-lo>8*hz?Math.floor((lo+hi)/2):hi
      words.push(...await decode(lo,mid))
      if(mid<hi)words.push(...await decode(mid,hi))
    }
    words.sort((a,b)=>a.timestamp[0]-b.timestamp[0])
    for(const [lo,hi] of gaps(audio,start,end,words)){
      report(start,'уточняю метки с соседними фразами')
      words.push(...await recover(lo,hi))
    }
    words.sort((a,b)=>a.timestamp[0]-b.timestamp[0])
    for(let k=words.length-1;k>=0;k--){
      const [a,b]=words[k].timestamp
      if(b-a<=4)continue
      const better=await recover(Math.round(a*hz),Math.round(b*hz))
      if(better.length>=2)words.splice(k,1,...better)
    }
    for(const [lo,hi] of gaps(audio,start,end,words))warnings.push([lo/hz,hi/hz])
    for(const w of words)if(w.timestamp[1]-w.timestamp[0]>4)warnings.push(w.timestamp)
    const prev=chunks.at(-1),next=words[0]
    if(prev&&next&&prev.text.trim().toLowerCase()===next.text.trim().toLowerCase()&&
       prev.timestamp[1]===start/hz&&next.timestamp[0]===start/hz&&
       Math.min(prev.timestamp[1]-prev.timestamp[0],next.timestamp[1]-next.timestamp[0])<.08){
      prev.timestamp[1]=next.timestamp[1]
      words.shift()
    }
    chunks.push(...words)
    report(end,'проверено')
    start=end
  }
  postMessage({chunks,warnings})
 }catch{postMessage({error:true})}
}
