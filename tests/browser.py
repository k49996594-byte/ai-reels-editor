import subprocess as sp, tempfile, os, json
folder=tempfile.TemporaryDirectory()
os.chdir(folder.name)
for name,color,size in [("a","red","640x360"),("b","blue","360x640")]:
 sp.run(["ffmpeg","-loglevel","error","-f","lavfi","-i",f"color={color}:s={size}:d=1"]+(["-f","lavfi","-i","sine=d=1"] if name=="a" else [])+["-c:v","libx264",name+".mp4"],check=True)
from playwright.sync_api import sync_playwright
with sync_playwright() as p:
 b=p.chromium.launch(executable_path='/usr/bin/chromium',args=['--no-sandbox'])
 t=b.new_page()
 t.on('console',lambda m: print(m.text[:300]))
 t.on('pageerror',lambda e:print(e))
 t.goto('http://localhost:8000/docs/')
 t.set_input_files('#files',['a.mp4','b.mp4'])
 t.fill('#caption','Привет Reels')
 t.fill('#start','0.2')
 t.click('#play')
 t.wait_for_timeout(2000)
 print(t.inner_text('#list'),t.input_value('#seek'))
 t.click('#list button')
 t.locator('#seek').evaluate("e=>{e.value=.4;e.dispatchEvent(new Event('input'))}")
 t.click('#split')
 print(t.inner_text('#list'))
 t.click('#save')
 t.wait_for_function("document.querySelector('#cancel').hidden",timeout=90000)
 print(t.inner_text('#status'))
 if t.is_visible('a[download]'):
  with t.expect_download() as d:t.click('a[download]')
  d.value.save_as('test.mp4')
streams=json.loads(sp.check_output(['ffprobe','-v','error','-show_streams','-of','json','test.mp4']))['streams']
v,a=streams
assert (v['width'],v['height'],v['codec_name'],v['nb_frames'],a['codec_name'])==(1080,1920,'h264','54','aac')
