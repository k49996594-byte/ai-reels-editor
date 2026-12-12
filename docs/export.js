importScripts('ffmpeg-core.js')
onmessage=async({data:parts})=>{
  try{
    const ff=await createFFmpegCore()
    const fs=ff.FS
    function run(...args){
      ff.reset()
      if(ff.exec(...args.map(String))!==0)throw Error('FFmpeg')
    }
    let list=''
    for(const [i,p] of parts.entries()){
      postMessage({status:'Экспорт фрагмента '+(i+1)+' из '+parts.length+'…'})
      fs.writeFile('source',new Uint8Array(await p.file.arrayBuffer()))
      fs.writeFile('text.png',new Uint8Array(await p.png.arrayBuffer()))
      ff.reset()
      ff.ffprobe('-v','error','-select_streams','a:0','-show_entries','stream=index','-of','csv=p=0','-o','audio','source')
      const audio=fs.readFile('audio',{encoding:'utf8'}).trim()
      const [x,y,w,h]=p.crop
      run('-ss',p.start,'-i','source','-i','text.png',
        ...(!audio?['-f','lavfi','-i','anullsrc']:[]),
        '-filter_complex','[0:v]crop='+[w,h,x,y].join(':')+',scale=1080:1920,setsar=1,fps=30[base];[base][1:v]overlay=0:0[out]',
        '-map','[out]','-map',audio?'0:a:0':'2:a','-af','apad','-t',p.len,
        '-c:v','libx264','-preset','ultrafast','-crf','20','-pix_fmt','yuv420p',
        '-c:a','aac','-ar','48000','-ac','2',i+'.mp4')
      list+='file '+i+'.mp4\n'
      for(const name of ['source','text.png','audio'])fs.unlink(name)
    }
    fs.writeFile('list',list)
    run('-f','concat','-i','list','-c','copy','-movflags','+faststart','result.mp4')
    const bytes=fs.readFile('result.mp4')
    postMessage(bytes,[bytes.buffer])
  }catch(e){console.error(e);postMessage({error:true})}
}
