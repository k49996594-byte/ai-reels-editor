import {env,pipeline} from './transformers.min.js'
env.allowLocalModels=true
env.allowRemoteModels=false
env.localModelPath=new URL('./models/',location.href).href
const wasm=env.backends.onnx.wasm
wasm.wasmPaths=new URL('./',location.href).href
wasm.numThreads=1
let recognize
onmessage=async({data:{audio,language}})=>{
 try{
  recognize??=await pipeline('automatic-speech-recognition','Xenova/whisper-tiny',{
   dtype:'q8',device:'wasm',progress_callback:e=>{
    if(e.status==='progress')postMessage({status:'Загрузка модели · '+(e.file.includes('encoder')?'анализ звука':e.file.includes('decoder')?'расшифровка':'словарь')+' '+Math.round(e.progress)+'%'})
   }
  })
  postMessage({status:'Whisper распознаёт речь…'})
  let part=1,count=0
  const streamer={
    put(){
      if(++count%4===0)postMessage({status:'Whisper · часть '+part+' · обработано единиц текста: '+(count-1)})
    },
    end(){part++;count=0}
  }
  const {chunks}=await recognize(audio,{streamer,language,task:'transcribe',return_timestamps:'word',chunk_length_s:25,stride_length_s:4})
  postMessage({chunks})
 }catch(e){console.error(e);postMessage({error:String(e)})}
}
