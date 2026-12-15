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
        make('-f','lavfi','-i','color=red:s=320x180:r=30:d=1,drawbox=x=160:w=160:h=180:color=blue:t=fill',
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
    assert t.evaluate('clips.length===3 && clips.every(c=>c.v.videoWidth===180&&c.v.videoHeight===320)')
    assert t.evaluate("clips[2].file.type==='video/mp4'")
    t.click('#save')
    t.wait_for_function("document.querySelector('#cancel').hidden",timeout=180000)
    print(t.inner_text('#status'))
    with t.expect_download() as d:
        t.click('a[download]')
    d.value.save_as('out.mp4')
    t.set_input_files('#files',dict(name='broken.mov',mimeType='video/quicktime',buffer=b'broken'))
    t.wait_for_function("!$('desk').disabled")
    assert t.evaluate("clips.length===3 && $('status').textContent.includes('broken.mov')")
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
