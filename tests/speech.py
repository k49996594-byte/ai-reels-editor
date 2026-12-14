import json, tempfile, os
from subprocess import run,check_output
from urllib.request import urlretrieve

folder=tempfile.TemporaryDirectory()
os.chdir(folder.name)
urlretrieve('https://raw.githubusercontent.com/rhasspy/piper-samples/b178e4f14f31fe1a40ab1884b0253cd707e30e8f/samples/ru/ru_RU/irina/medium/speaker_0.mp3','irina.mp3')
urlretrieve('https://raw.githubusercontent.com/openai/whisper/main/tests/jfk.flac','jfk.flac')
for src,out,opts in [('irina.mp3','demo.mp4',['-af','apad=pad_dur=2','-shortest']),('jfk.flac','jfk.mp4',['-t','11'])]:
 run(['ffmpeg','-loglevel','error','-i',src,'-f','lavfi','-i','color=navy:s=360x640:r=30',*opts,'-c:v','libx264','-c:a','aac',out],check=True)
from playwright.sync_api import sync_playwright
with sync_playwright() as p:
 b=p.chromium.launch(executable_path='/usr/bin/chromium',args=['--no-sandbox','--disable-gpu'])
 t=b.new_page()
 t.on('console',lambda m: print(m.text[:350]) if m.type=='error' else None)
 t.on('pageerror',lambda e:print(e))
 t.goto('http://localhost:8000/docs/')
 t.set_input_files('#files','demo.mp4')
 t.fill('#goal','11')
 t.click('#findMoments')
 t.wait_for_selector('#busy',state='hidden',timeout=180000)
 assert t.locator('#picks article').count()==1
 t.locator('#picks article button').last.click()
 assert t.evaluate('current.words.length>=5 && current.words.at(-1).text.endsWith(".")')
 t.click('#undo')
 assert t.evaluate('!current.words')
 t.click('#transcribe')
 t.wait_for_selector('#busy',state='hidden',timeout=120000)
 print(t.inner_text('#notice'))
 print(t.evaluate('current.words?.slice(0,4)'))
 t.fill('#brief','Выдели слово радуга\nУбери паузы\nСделай красиво')
 t.click('#plan')
 t.wait_for_selector('#busy',state='hidden')
 print(t.inner_text('#notice'),t.inner_text('#changes'))
 t.click('#apply')
 print(t.inner_text('#notice'))
 t.click('#save')
 t.wait_for_function("document.querySelector('#cancel').hidden",timeout=150000)
 print(t.inner_text('#status'))
 if t.is_visible('a[download]'):
  with t.expect_download() as d:t.click('a[download]')
  d.value.save_as('out.mp4')
 t.click('#undo')
 print(t.inner_text('#target'))
 assert t.evaluate("current.words[0].text.toLowerCase().includes('радуга')")
 v,a=json.loads(check_output(['ffprobe','-v','error','-show_streams','-of','json','out.mp4']))['streams']
 assert v['width']==1080 and v['height']==1920 and a['codec_name']=='aac'
 assert 11<float(v['duration'])<13
 rgb=check_output(['ffmpeg','-v','error','-ss','0.6','-i','out.mp4','-frames:v','1','-vf','crop=1080:220:0:1190','-pix_fmt','rgb24','-f','rawvideo','-'])
 assert sum(g>180 and g-r>50 for r,g in zip(rgb[::3],rgb[1::3]))>200
from playwright.sync_api import sync_playwright
with sync_playwright() as p:
 b=p.chromium.launch(executable_path='/usr/bin/chromium',args=['--no-sandbox','--disable-gpu'])
 t=b.new_page()
 t.on('console',lambda m: print(m.text[:350]) if m.type=='error' else None)
 t.on('pageerror',lambda e:print(e))
 t.goto('http://localhost:8000/docs/')
 t.set_input_files('#files','jfk.mp4')
 t.select_option('#language','en')
 t.click('#transcribe')
 t.click('#abort')
 assert t.inner_text('#notice').startswith('Обработка остановлена')
 t.fill('#brief','Добавь субтитры\nУвеличь масштаб до 120%')
 t.click('#plan')
 t.wait_for_selector('#busy',state='hidden',timeout=120000)
 print(t.inner_text('#changes'),t.inner_text('#notice'))
 assert t.evaluate('!current.words')
 t.click('#apply')
 print(t.evaluate('current.words.slice(0,5)'))
 assert t.evaluate('current.zoom===1.2&&current.words.length>8')
 for i,w in enumerate(['um','hello','hello']):
  field=t.locator('#words>div').nth(i).locator('input').last
  field.fill(w)
  field.press('Tab')
 t.check('#automatic')
 t.fill('#brief','Приблизь камеру\nУбери повторы\nУдали слова-паразиты')
 t.click('#plan')
 t.wait_for_selector('#busy',state='hidden')
 assert t.is_visible('#review')
 assert t.locator('#changes input:not(:checked)').count()==2
 assert t.locator('#changes input:checked').count()==1
 assert t.evaluate('!current.move')
 t.click('#dismiss')
 t.uncheck('#automatic')
 t.fill('#brief','Убери повторы\nУдали слова-паразиты')
 t.click('#plan')
 print(t.inner_text('#changes'))
 assert t.locator('#changes input').count()==2
 assert not t.locator('#changes input:checked').count()
 t.locator('#changes input').last.check()
 t.click('#apply')
 assert t.evaluate('clips.length===2')
 t.click('#undo')
 assert t.evaluate('clips.length===1')
 t.set_viewport_size({'width':375,'height':800})
 print(t.evaluate('[innerWidth,document.documentElement.scrollWidth]'))
