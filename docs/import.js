importScripts('ffmpeg-core.js')
onmessage=async({data:{file,force}})=>{
  try{
    const ff=await createFFmpegCore()
    const fs=ff.FS
    ff.reset()
    fs.writeFile('source',new Uint8Array(await file.arrayBuffer()))
    ff.ffprobe('-v','error','-show_entries','stream=codec_name,codec_type','-of','json','-o','info','source')
    const {streams}=JSON.parse(fs.readFile('info',{encoding:'utf8'}))
    const video=streams.find(s=>s.codec_type==='video')
    if(!video)return postMessage({error:'Видеодорожка не найдена.'})
    const audio=streams.find(s=>s.codec_type==='audio')
    const copy=!force&&video.codec_name==='h264'
    const codec=video.codec_name
    let last=-1
    ff.setProgress(({progress})=>{
      const percent=Math.floor(progress*100)
      if(percent>last&&percent<=100){
        last=percent
        postMessage({progress,codec})
      }
    })
    ff.reset()
    // FFmpeg применяет матрицу поворота при декодировании. При копировании она остаётся в MP4.
    const visual=copy?['-c:v','copy']:['-vf','pad=ceil(iw/2)*2:ceil(ih/2)*2','-c:v','libx264','-preset','veryfast','-crf','17','-pix_fmt','yuv420p','-vsync','0']
    const sound=audio?.codec_name==='aac'?['-c:a','copy']:['-c:a','aac','-b:a','192k']
    if(ff.exec('-xerror','-i','source','-map','0:V:0','-map','0:a:0?',...visual,...sound,'out.mp4')){
      return postMessage({error:'FFmpeg не смог обработать видео ('+codec+'). Возможны повреждение файла или нехватка памяти.'})
    }
    const bytes=fs.readFile('out.mp4')
    postMessage({bytes,copy},[bytes.buffer])
  }catch{
    postMessage({error:'Не удалось прочитать файл. Проверьте целостность видео и доступную память браузера.'})
  }
}
