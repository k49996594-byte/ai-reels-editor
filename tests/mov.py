"""Импорт MOV, поворот по матрице, проверка скачанного MP4 и звуковых меток."""
import array, json, os, subprocess as sp, tempfile
from playwright.sync_api import sync_playwright

def make(*args):
    sp.run(['ffmpeg','-loglevel','error',*args],check=True)

with tempfile.TemporaryDirectory() as folder, sync_playwright() as p:
    os.chdir(folder)
    names=['avc.MOV','hevc.mov','prores.mov']
    for name,codec in zip(names,[
        ['libx264'],['libx265','-x265-params','pools=none:log-level=error','-tag:v','hvc1','-pix_fmt','yuv420p10le'],
        ['prores_ks','-pix_fmt','yuv422p10le']]):
        make('-f','lavfi','-i','color=red:s=1280x720:r=30:d=1,drawbox=x=640:w=640:h=720:color=blue:t=fill',
             '-f','lavfi','-i','aevalsrc=0.3*sin(2*PI*440*t)*between(t\\,0.3\\,0.7):d=1',
             '-c:v',*codec,'-c:a','pcm_s16le' if name=='prores.mov' else 'aac','raw'+name)
        make('-display_rotation','90','-i','raw'+name,'-c','copy',name)
    b=p.chromium.launch(executable_path='/usr/bin/chromium',args=['--disable-gpu'])
    t=b.new_page()
    t.on('pageerror',lambda e:print(e))
    t.goto(os.getenv('KADR_URL','http://localhost:8000/docs/'))
    t.set_input_files('#files',[dict(name=n,mimeType=m,buffer=open(n,'rb').read()) for n,m in
        zip(names,['video/quicktime','application/octet-stream',''])])
    t.wait_for_function("!$('desk').disabled",timeout=120000)
    print(t.inner_text('#status'),t.inner_text('#list'))
    print(t.evaluate('clips.map(c=>[c.v.videoWidth,c.v.videoHeight])'))
    assert t.evaluate('clips.length===3 && clips.every(c=>c.v.videoWidth*16===c.v.videoHeight*9)')
    assert t.evaluate("clips[2].file.type==='video/mp4'")
    assert t.evaluate('''!clips[0].original && clips[2].proxy && clips[2].v.videoHeight===640 &&
        clips[2].sourceSize.videoWidth===720 && clips[2].sourceSize.videoHeight===1280''')
    t.evaluate('''()=>{
      const post=Worker.prototype.postMessage
      Worker.prototype.postMessage=function(data,...rest){
        if(data.parts)window.originalUsed=data.parts.every((p,i)=>p.file===(clips[i].original||clips[i].file)
          &&p.crop[2]===720&&p.crop[3]===1280)
        return post.call(this,data,...rest)
      }
    }''')
    t.click('#save')
    t.wait_for_function("document.querySelector('#cancel').hidden",timeout=180000)
    print(t.inner_text('#status'))
    assert t.evaluate('window.originalUsed')
    with t.expect_download() as d:
        t.click('a[download]')
    d.value.save_as('out.mp4')
    t.set_input_files('#files',dict(name='broken.mov',mimeType='video/quicktime',buffer=b'broken'))
    t.wait_for_function("!$('desk').disabled")
    assert t.evaluate("clips.length===3 && $('status').textContent.includes('broken.mov')")
    # Принудительно проверяем перепаковку совместимого MOV в обход прямого открытия.
    assert t.evaluate('''async()=>{
      const c=await convertVideo(clips[0].file,new AbortController().signal)
      URL.revokeObjectURL(c.v.src)
      return !c.proxy && c.v.videoHeight===1280
    }''')
    t.set_input_files('#files',['prores.mov','avc.MOV'])
    t.wait_for_function("$('importText').textContent.includes('Лёгкая копия')")
    t.click('#cancelImport')
    assert t.evaluate("!$('desk').disabled && clips.length===3 && $('importInfo').textContent.includes('остановлен')")
    b.close()
    v,a=json.loads(sp.check_output(['ffprobe','-v','error','-show_streams','-of','json','out.mp4']))['streams']
    print(v['codec_name'],v['width'],v['height'],v['duration'],a['codec_name'],a['duration'])
    assert (v['codec_name'],v['width'],v['height'],a['codec_name'])==('h264',1080,1920,'aac')
    assert all(abs(float(s['duration'])-3)<.1 for s in [v,a])
    pcm=array.array('f',sp.check_output(['ffmpeg','-v','error','-i','out.mp4','-ac','1','-ar','8000','-f','f32le','-']))
    for i in range(3):
        frame=sp.check_output(['ffmpeg','-v','error','-ss',str(i+.5),'-i','out.mp4','-frames:v','1','-vf','scale=2:4','-pix_fmt','rgb24','-f','rawvideo','-'])
        assert frame[2]>180 and frame[-3]>180
        for j in [1,5,8]:
            start=i*8000+j*800
            assert (max(map(abs,pcm[start:start+400]))>.05)==(j==5)
