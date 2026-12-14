// Fallback for containers that Web Audio decodes only partially.
importScripts('ffmpeg-core.js')
onmessage=async({data:{file,start,len}})=>{
  try{
    const ff=await createFFmpegCore()
    ff.FS.writeFile('source',new Uint8Array(await file.arrayBuffer()))
    if(ff.exec('-ss',String(start),'-i','source','-t',String(len),'-map','0:a:0','-vn','-af','aresample=16000:async=1:first_pts=0:min_hard_comp=0.02','-ac','2','-ar','16000','-f','f32le','pcm'))throw Error()
    const bytes=ff.FS.readFile('pcm')
    const pcm=new Float32Array(bytes.buffer,bytes.byteOffset,bytes.byteLength/4)
    const channels=[new Float32Array(pcm.length/2),new Float32Array(pcm.length/2)]
    for(let i=0;i<pcm.length;i++)channels[i%2][i>>1]=pcm[i]
    postMessage({channels},channels.map(c=>c.buffer))
  }catch{postMessage({error:true})}
}
