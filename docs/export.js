importScripts('guard.js?v=15','ffmpeg-core.js')
onmessage=async({data:{parts,backing,limits}})=>{
  try{
    backing=allowedAudio(backing,limitsOf(limits,...parts.map(p=>p.bans)))
    const ff=await createFFmpegCore()
    const fs=ff.FS
    const log=[]
    ff.setLogger(({message})=>{log.push(message);if(log.length>8)log.shift()})
    function run(...args){
      ff.reset()
      if(ff.exec(...args.map(String))!==0)throw Error(log.join(' '))
    }
    let list=''
    for(const [i,p] of parts.entries()){
      guardPart(p,limitsOf(limits,p.bans))
      postMessage({status:'Экспорт фрагмента '+(i+1)+' из '+parts.length+'…'})
      fs.writeFile('source',new Uint8Array(await p.file.arrayBuffer()))
      fs.writeFile('text.png',new Uint8Array(await p.png.arrayBuffer()))
      ff.reset()
      ff.ffprobe('-v','error','-select_streams','a:0','-show_entries','stream=index','-of','csv=p=0','-o','audio','source')
      const audio=fs.readFile('audio',{encoding:'utf8'}).trim()
      const [x,y,w,h]=p.crop
      const extra=[],files=[]
      let subtitles=''
      if(p.frames){
        let script=''
        for(const [j,f] of p.frames.entries()){
          const name='word'+j+'.png'
          files.push(name)
          fs.writeFile(name,new Uint8Array(await f.png.arrayBuffer()))
          script+='file '+name+'\noption framerate 30\n'
          if(j+1<p.frames.length)script+='duration '+((p.frames[j+1].index-f.index)/30)+'\n'
        }
        fs.writeFile('timing',script)
        files.push('timing')
        extra.push('-safe','0','-f','concat','-i','timing')
        subtitles='[manual];[manual][2:v]overlay=0:'+p.top
      }
      const media=[...p.rolls]
      if(p.heading)media.push({file:p.heading.png,heading:true})
      let input=p.frames?3:2
      const rate=p.rate||1
      const filters=['crop='+[w,h,x,y].join(':'),'setpts=(PTS-STARTPTS)/'+rate,'fps=30','scale=1080:1920','setsar=1']
      if(p.move==='in'||p.move==='out'){
        const f='min(1,on/'+Math.max(1,Math.round(p.len*30)-1)+')'
        const ease='('+f+'*'+f+'*(3-2*'+f+'))'
        const zoom='1+'+(p.travel??.16)+'*'+(p.move==='in'?ease:'(1-'+ease+')')
        filters.push("zoompan=z='"+zoom+"':x='iw/2-iw/zoom/2':y='ih/2-ih/zoom/2':d=1:s=1080x1920:fps=30")
      }
      if(p.grade)filters.push('eq=brightness='+p.grade.light+':saturation='+p.grade.sat+':contrast='+(p.grade.contrast||1))
      let graph='[0:v]'+filters.join(',')
      for(const r of media){
        const name='layer'+input
        files.push(name)
        fs.writeFile(name,new Uint8Array(await r.file.arrayBuffer()))
        if(r.skip&&!r.photo)extra.push('-ss',r.skip)
        extra.push('-i',name)
        if(r.heading){
          const t=p.heading.at
          graph+='[under];[under]['+input+":v]overlay=x=0:y='300+max(0,80-320*(t-("+t+")))':enable='between(t,"+t+","+(t+2)+")'"
        }else{
          graph+='[under];['+input+':v]scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920,setsar=1,setpts=PTS-STARTPTS+'+r.start+'/TB[insert];[under][insert]overlay=0:0:'+(!r.photo?'eof_action=pass:':'')+"enable='gte(t,"+r.start+")*lt(t,"+r.end+")'"
        }
        input++
      }
      graph+='[base];[base][1:v]overlay=0:0'+subtitles
      if(p.fade){
        const d=Math.min(.24,p.len*.28)
        graph+=',fade=t=in:d='+d+',fade=t=out:st='+(p.len-d)+':d='+d
      }
      let last=-1
      ff.setProgress(({time})=>{
        const percent=Math.floor(100*time/1e6/p.len)
        if(percent>last&&percent<=100){
          last=percent
          postMessage({status:'Экспорт фрагмента '+(i+1)+' из '+parts.length+' · '+percent+'%'})
        }
      })
      const sound=p.smooth?'apad,afade=t=in:d=0.008,afade=t=out:st='+(p.len-.008)+':d=0.008':'apad'
      run('-ss',p.start,'-i','source','-i','text.png',...extra,
        ...(!audio?['-f','lavfi','-i','anullsrc']:[]),
        '-filter_complex',graph+'[out]',
        '-map','[out]','-map',audio?'0:a:0':input+':a','-af',(rate===1?'':'atempo='+rate+',')+sound,'-t',p.len,
        '-c:v','libx264','-preset','ultrafast','-crf','20','-pix_fmt','yuv420p',
        '-c:a','aac','-ar','48000','-ac','2',i+'.mp4')
      ff.setProgress(()=>{})
      list+='file '+i+'.mp4\n'
      for(const name of ['source','text.png','audio',...files])fs.unlink(name)
    }
    fs.writeFile('list',list)
    const {music,sfx,hit,volume,duck}=backing
    const mixing=music||sfx
    run('-f','concat','-i','list','-c','copy','-movflags','+faststart',mixing?'joined.mp4':'result.mp4')
    if(mixing){
      postMessage({status:'Сведение музыки и голоса…'})
      const length=parts.reduce((sum,p)=>sum+p.len,0)
      const args=['-i','joined.mp4']
      let filter='',tracks='[0:a]',count=1
      if(music){
        fs.writeFile('music',new Uint8Array(await music.arrayBuffer()))
        args.push('-stream_loop','-1','-i','music')
        const d=Math.min(1,length/3)
        filter+='[1:a]atrim=duration='+length+',volume='+volume+',afade=t=in:d='+d+',afade=t=out:st='+(length-d)+':d='+d+'[bg];'
        if(duck){
          filter+='[0:a]asplit[voice][key];[bg][key]sidechaincompress=threshold=0.025:ratio=6:attack=15:release=400[quiet];'
          tracks='[voice][quiet]'
        }else tracks+='[bg]'
        count++
      }
      if(sfx){
        fs.writeFile('effect',new Uint8Array(await sfx.arrayBuffer()))
        args.push('-i','effect')
        filter+='['+count+':a]adelay='+Math.round(hit*1000)+':all=1,volume=0.6[fx];'
        tracks+='[fx]'
        count++
      }
      filter+=tracks+'amix=inputs='+count+':duration=first:normalize=0,alimiter=limit=0.96:latency=1[mix]'
      run(...args,'-filter_complex',filter,'-map','0:v','-map','[mix]','-c:v','copy','-c:a','aac','-t',length,'-movflags','+faststart','result.mp4')
    }
    const bytes=fs.readFile('result.mp4')
    postMessage(bytes,[bytes.buffer])
  }catch(e){console.error(e);postMessage({error:true})}
}
