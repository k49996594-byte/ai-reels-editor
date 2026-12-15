importScripts('ffmpeg-core.js')
onmessage=async({data:{file,force,hevc}})=>{
  try{
    const ff=await createFFmpegCore()
    const fs=ff.FS
    ff.reset()
    fs.writeFile('source',new Uint8Array(await file.arrayBuffer()))
    ff.ffprobe('-v','error','-show_entries','stream=codec_name,codec_type,width,height,duration:stream_side_data=rotation:format=duration','-of','json','-o','info','source')
    const {streams,format}=JSON.parse(fs.readFile('info',{encoding:'utf8'}))
    const video=streams.find(s=>s.codec_type==='video')
    if(!video)return postMessage({error:'Видеодорожка не найдена.'})
    const audio=streams.find(s=>s.codec_type==='audio')
    const codec=video.codec_name
    const copy=!force&&(codec==='h264'||(codec==='hevc'&&hevc))
    const sound=!audio||audio.codec_name==='aac'?['-c:a','copy']:['-c:a','aac','-b:a','192k']
    const stage=copy?(sound[1]==='copy'?'Перепаковка без перекодирования':'Копирование видео и подготовка звука'):'Лёгкая копия для просмотра'
    postMessage({stage,codec})
    const seconds=+video.duration||+format?.duration
    let last=0
    ff.setProgress(({time})=>{
      // FFmpeg сообщает время в микросекундах. 100% только после проверки файла.
      const percent=Math.min(99,Math.floor(time/10000/seconds))
      if(seconds>0&&percent>last){
        last=percent
        postMessage({stage,codec,percent})
      }
    })
    ff.reset()
    const visual=copy?['-c:v','copy',...(codec==='hevc'?['-tag:v','hvc1']:[])]:
      ['-vf',"fps='min(source_fps,15)',scale='min(640,iw)':'min(640,ih)':force_original_aspect_ratio=decrease:force_divisible_by=2:flags=fast_bilinear",
       '-c:v','libx264','-preset','ultrafast','-crf','24','-pix_fmt','yuv420p']
    if(ff.exec('-xerror','-i','source','-map','0:V:0','-map','0:a:0?',...visual,...sound,'out.mp4')){
      if(copy)return postMessage({retry:true})
      return postMessage({error:'FFmpeg не смог обработать видео ('+codec+'). Возможны повреждение файла или нехватка памяти.'})
    }
    const bytes=fs.readFile('out.mp4')
    const rotated=video.side_data_list?.some(s=>Math.abs(s.rotation)%180===90)
    const size=rotated?[video.height,video.width]:[video.width,video.height]
    postMessage({bytes,copy,size},[bytes.buffer])
  }catch{
    postMessage({error:'Не удалось прочитать файл. Проверьте целостность видео и доступную память браузера.'})
  }
}
