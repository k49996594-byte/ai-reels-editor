importScripts('guard.js?v=16','ffmpeg-core.js')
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
    // A visual boundary is not an audio edit. Merge in source coordinates,
    // then allocate samples and frames from cumulative output timestamps.
    const runs=[]
    let elapsed=0
    for(const p of parts){
      const run=runs.at(-1)
      p.frameStart=Math.round(elapsed*30)
      p.sampleStart=Math.round(elapsed*48000)
      elapsed+=p.len
      p.frameCount=Math.round(elapsed*30)-p.frameStart
      if(run&&run.sourceId===p.sourceId&&run.rate===p.rate&&Math.abs(run.end-p.start)<1e-7){
        run.end=p.end
        run.smoothEnd=p.smooth
      }else runs.push({...p,smoothEnd:p.smooth})
      runs.at(-1).sampleEnd=Math.round(elapsed*48000)
    }
    const pcm=fs.open('speech.raw','w')
    for(const [i,r] of runs.entries()){
      postMessage({status:'Непрерывный звук · участок '+(i+1)+' из '+runs.length})
      fs.writeFile('source',new Uint8Array(await r.file.arrayBuffer()))
      ff.reset()
      ff.ffprobe('-v','error','-select_streams','a:0','-show_entries','stream=index','-of','csv=p=0','-o','audio','source')
      const hasAudio=fs.readFile('audio',{encoding:'utf8'}).trim()
      const count=r.sampleEnd-r.sampleStart
      if(hasAudio){
        const af=['aresample=48000','atrim=end_sample='+Math.round((r.end-r.start)*48000),'asetpts=N/SR/TB']
        if(r.rate!==1)af.push('atempo='+r.rate)
        af.push('apad=whole_len='+count,'atrim=end_sample='+count)
        if(r.smooth)af.push('afade=t=in:ns=384')
        if(r.smoothEnd)af.push('afade=t=out:ss='+Math.max(0,count-384)+':ns=384')
        run('-ss',r.start,'-i','source','-map','0:a:0','-vn','-af',af.join(','),'-ar','48000','-ac','2','-f','s16le','run.raw')
        const data=fs.readFile('run.raw')
        fs.write(pcm,data,0,Math.min(count*4,data.length),r.sampleStart*4)
        fs.unlink('run.raw')
      }
      fs.unlink('source')
      fs.unlink('audio')
    }
    fs.close(pcm)
    fs.truncate('speech.raw',Math.round(elapsed*48000)*4)
    let list=''
    for(const [i,p] of parts.entries()){
      if(!p.frameCount)continue
      guardPart(p,limitsOf(limits,p.bans))
      postMessage({status:'Экспорт фрагмента '+(i+1)+' из '+parts.length+'…'})
      fs.writeFile('source',new Uint8Array(await p.file.arrayBuffer()))
      fs.writeFile('text.png',new Uint8Array(await p.png.arrayBuffer()))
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
      const filters=['crop='+[w,h,x,y].join(':'),'setpts=(PTS-STARTPTS)/'+rate,'fps=30','tpad=stop_mode=clone:stop_duration=0.2','scale=1080:1920','setsar=1']
      if(p.curve&&(p.curve.from!==1||p.curve.to!==1)){
        const {lo=0,hi=1}=p.curve
        const f='('+lo+'+'+(hi-lo)+'*min(1,on/'+Math.max(1,p.frameCount-1)+'))'
        const ease='('+f+'*'+f+'*(3-2*'+f+'))'
        const factor=p.move==='jump'?'gte('+f+',0.5)':ease
        const zoom=p.curve.from+'+('+(p.curve.to-p.curve.from)+')*'+factor
        // Full chroma resolution avoids two-pixel crop alignment jumps.
        filters.push('format=yuv444p',"zoompan=z='"+zoom+"':x='round((iw-floor(iw/zoom))/2)':y='round((ih-floor(ih/zoom))/2)':d=1:s=1080x1920:fps=30")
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
      run('-ss',p.start,'-i','source','-i','text.png',...extra,
        '-filter_complex',graph+'[out]','-map','[out]','-an','-frames:v',p.frameCount,
        '-c:v','libx264','-preset','ultrafast','-crf','20','-pix_fmt','yuv420p',i+'.mp4')
      ff.setProgress(()=>{})
      list+='file '+i+'.mp4\nduration '+(p.frameCount/30).toFixed(9)+'\n'
      for(const name of ['source','text.png',...files])fs.unlink(name)
    }
    fs.writeFile('list',list)
    const {music,sfx,hit,volume,duck}=backing
    const length=Math.round(elapsed*30)/30
    const args=['-f','concat','-i','list','-f','s16le','-ar','48000','-ac','2','-i','speech.raw']
    let filter='',tracks='[1:a]',count=1
    if(music||sfx){
      postMessage({status:'Сведение музыки и голоса…'})
      if(music){
        fs.writeFile('music',new Uint8Array(await music.arrayBuffer()))
        args.push('-stream_loop','-1','-i','music')
        const d=Math.min(1,length/3)
        filter+='[2:a]atrim=duration='+length+',volume='+volume+',afade=t=in:d='+d+',afade=t=out:st='+(length-d)+':d='+d+'[bg];'
        if(duck){
          filter+='[1:a]asplit[voice][key];[bg][key]sidechaincompress=threshold=0.025:ratio=6:attack=15:release=400[quiet];'
          tracks='[voice][quiet]'
        }else tracks+='[bg]'
        count++
      }
      if(sfx){
        fs.writeFile('effect',new Uint8Array(await sfx.arrayBuffer()))
        args.push('-i','effect')
        filter+='['+(count+1)+':a]adelay='+Math.round(hit*1000)+':all=1,volume=0.6[fx];'
        tracks+='[fx]'
        count++
      }
      filter+=tracks+'amix=inputs='+count+':duration=first:normalize=0,alimiter=limit=0.96:latency=1[mix]'
      args.push('-filter_complex',filter)
    }
    run(...args,'-map','0:v','-map',filter?'[mix]':'1:a','-c:v','copy','-c:a','aac','-b:a','192k','-ar','48000','-ac','2','-movflags','+faststart','result.mp4')
    const bytes=fs.readFile('result.mp4')
    postMessage(bytes,[bytes.buffer])
  }catch(e){console.error(e);postMessage({error:true})}
}
