import {env,pipeline} from './transformers.min.js'
env.allowRemoteModels=false
env.allowLocalModels=true
env.localModelPath=new URL('./models/',location.href).href
const wasm=env.backends.onnx.wasm
wasm.wasmPaths=new URL('./',location.href).href
wasm.numThreads=1
// GitHub Pages stores each model shard below the Git file limit.
const get=self.fetch.bind(self)
self.fetch=async(url,opts)=>{
 if(!String(url).endsWith('/e5/onnx/model_quantized.onnx'))return get(url,opts)
 const pieces=[]
 for(const n of [0,1,2]){
  postMessage({status:'Загрузка языковой модели · '+(n+1)+' из 3'})
  const r=await get(new URL('./models/e5/onnx/part0'+n,location.href))
  if(!r.ok)throw Error('E5 '+r.status)
  pieces.push(await r.blob())
 }
 return new Response(new Blob(pieces))
}
let encode
const cache=new Map()
onmessage=async({data:{questions,options,vectors}})=>{
 try{
  encode??=await pipeline('feature-extraction','e5',{dtype:'q8',device:'wasm'})
  const inputs=[...new Set([...questions,...options])].filter(s=>!cache.has(s))
  for(let i=0;i<inputs.length;i+=4){
   postMessage({status:'Сравниваю смысл · '+Math.min(i+4,inputs.length)+' из '+inputs.length})
   const batch=inputs.slice(i,i+4)
   const out=await encode(batch.map(s=>'query: '+s),{pooling:'mean',normalize:true})
   out.tolist().forEach((v,j)=>cache.set(batch[j],v))
  }
  if(vectors)return postMessage({matches:questions.map(q=>cache.get(q))})
  const matches=questions.map(q=>options.map((o,i)=>({i,score:cache.get(q).reduce((sum,v,j)=>sum+v*cache.get(o)[j],0)})).sort((a,b)=>b.score-a.score).slice(0,2))
  postMessage({matches})
 }catch(e){console.error(e);postMessage({error:true})}
}
