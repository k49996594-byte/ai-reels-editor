"""Decoded audio, camera and caption regression. Public synthetic speech and test chart."""
import os, tempfile, subprocess as sp
from urllib.request import urlretrieve
import numpy as np
from scipy.signal import chirp, correlate
from playwright.sync_api import sync_playwright

folder=tempfile.TemporaryDirectory()
os.chdir(folder.name)
urlretrieve('https://raw.githubusercontent.com/rhasspy/piper-samples/b178e4f14f31fe1a40ab1884b0253cd707e30e8f/samples/ru/ru_RU/irina/medium/speaker_0.mp3','irina.mp3')
fs=48000
t=np.arange(fs*8)/fs
signal=.18*chirp(t,330,8,3300)+.045*np.random.default_rng(91).normal(size=len(t))
signal.astype('f4').tofile('pilot.raw')
sp.run(['ffmpeg','-loglevel','error','-y','-f','lavfi','-i','color=black:s=540x960:r=30:d=8,drawbox=x=88:y=100:w=364:h=300:color=white:t=fill','-i','irina.mp3','-ar','48000','-f','f32le','-i','pilot.raw','-filter_complex','[1:a]aresample=48000,aformat=channel_layouts=mono[l];[l][2:a]join=inputs=2:channel_layout=stereo[a]','-map','0:v','-map','[a]','-t','8','-c:v','libx264','-c:a','aac','-b:a','192k','check.mp4'],check=True)

def audio(path):
    data=sp.check_output(['ffmpeg','-loglevel','error','-i',path,'-ar','48000','-ac','2','-f','f32le','-'])
    return np.frombuffer(data,'<f4').reshape(-1,2)

def compare(ref,out):
    assert len(out)==len(ref)==384000
    for i in (0,1):
        lags,scores=[],[]
        for n in range(0,len(ref)-4800,960):
            src=ref[n:n+4800,i].astype('float64')
            if np.std(src)<.004:continue
            lo=max(n-960,0)
            area=out[lo:n+18000,i].astype('float64')
            sums=np.cumsum(np.r_[0,area**2])
            corr=correlate(area,src,'valid')/np.sqrt((src@src)*np.maximum(sums[4800:]-sums[:-4800],1e-10))
            lags.append(np.argmax(corr)+lo-n)
            scores.append(max(corr))
        print('speech' if not i else 'pilot',len(lags),min(lags),max(lags),min(scores))
        assert len(lags)>290 and max(map(abs,lags))<=2 and min(scores)>.93

def frames(filter):
    return np.frombuffer(sp.check_output(['ffmpeg','-loglevel','error','-i','render.mp4','-vf',filter,'-fps_mode','passthrough','-pix_fmt','rgb24','-f','rawvideo','-']),np.uint8)

with sync_playwright() as p:
    b=p.chromium.launch(executable_path='/usr/bin/chromium',args=['--disable-gpu'])
    page=b.new_page()
    errors=[]
    page.on('pageerror',lambda e:errors.append(str(e)))
    page.on('console',lambda m:print(m.text[:700]) if m.type=='error' else None)
    page.goto(os.getenv('KADR_URL','http://localhost:8000/docs/'))
    page.set_input_files('#files','check.mp4')
    page.wait_for_function('!!current')
    # Deliberately fractional boundaries, alternating zoom direction.
    page.evaluate("""()=>{
      const c=current,edges=[0,1.304,2.596,3.905,5.2,6.504,8]
      clips.splice(0,1,...edges.slice(1).map((end,i)=>{
        const start=edges[i]
        const words=['День','Свет','Кадр'].map((text,j)=>({text,start:start+.1+j*.36,end:start+.46+j*.36}))
        return {...c,start,end,words,move:i===5?'jump':i%2?'out':'in',travel:.16}
      }))
      select(clips[0])
    }""")
    modes=['fade','words','highlight','pulse','groups','static']
    for i,mode in enumerate(modes):
        page.evaluate('i=>select(clips[i])',i)
        page.select_option('#textMotion',mode)
        page.locator('#accent').fill('#ff2222')
    # Sample the actual preview canvas via the same seek and draw path as the viewer.
    views=page.evaluate("""async()=>{
      const output=[]
      for(let i=0;i<clips.length;i++){
        const c=clips[i]
        select(c)
        const samples=[]
        for(const n of [0,3,8,12,18,32,37]){
          await new Promise(resolve=>{
            c.v.addEventListener('seeked',resolve,{once:true})
            c.v.currentTime=c.start+(n+.15)/30
          })
          const d=ctx.getImageData(0,1180,1080,260).data
          let sum=0,red=0
          for(let j=0;j<d.length;j+=4){sum+=d[j];if(d[j]>150&&d[j+1]<90)red++}
          samples.push([sum,red])
        }
        output.push(samples)
      }
      return output
    }""")
    print('preview',views)
    for i,row in enumerate(views):
        assert row[0][0]==row[-1][0]==0
        if i==2:assert row[2][1]>150
        elif i==5:assert row[1][0]==row[4][0]
        else:assert row[2][0]>row[1][0]*1.03
    page.evaluate('()=>select(clips[0])')
    page.wait_for_function('!current.v.seeking')
    page.evaluate("()=>{window.seeks=0;current.v.addEventListener('seeking',()=>seeks++)}")
    page.click('#play')
    page.wait_for_function('!playing',timeout=30000)
    print('seeks',page.evaluate('seeks'))
    assert page.evaluate('seeks')==0
    page.click('#save')
    page.wait_for_function("$('cancel').hidden",timeout=360000)
    print(page.inner_text('#status'),errors)
    assert page.is_visible('a[download]') and not errors
    with page.expect_download() as d:page.click('a[download]')
    d.value.save_as('render.mp4')
    b.close()

compare(audio('check.mp4'),audio('render.mp4'))
pixels=frames('crop=1080:2:0:400').reshape(-1,2,1080,3)[:,0,:,0]>120
width=pixels.sum(axis=1)
centers=width/2+np.argmax(pixels,axis=1)
print('frames, center spread',len(width),np.ptp(centers))
assert len(width)==240 and np.ptp(centers)<=1.5
for i in range(5):
    w=width[i*39:(i+1)*39]
    delta=np.diff(w)*(1 if i%2==0 else -1)
    assert min(delta)>=-1 and max(delta)<9 and sum(delta)>100
    if i<4:assert abs(int(w[-1])-int(width[(i+1)*39]))<=1
assert np.count_nonzero(np.abs(np.diff(width[195:]))>50)==1
rgb=frames('crop=1080:260:0:1180,scale=540:130').reshape(-1,130,540,3)
for i,mode in enumerate(modes):
    strip=rgb[i*39:(i+1)*39]
    sums=strip[:,:,:,0].astype(float).sum(axis=(1,2))
    active=np.flatnonzero(sums>20000)
    print(mode,active[0],active[-1],np.round(sums[::3]/1000))
    assert abs(active[0]-3)<=1 and abs(active[-1]-35)<=1
    if mode=='static':assert np.ptp(sums[6:33])/np.mean(sums[6:33])<.03
    if mode=='fade':assert sums[11]>3*sums[3]
    if mode=='words':assert sums[33]>1.25*sums[22]>1.6*sums[11]
    if mode=='highlight':
        x=[np.where((f[:,:,0]>160)&(f[:,:,1]<100))[1].mean() for f in strip[[10,20,31]]]
        assert min(np.diff(x))>50
    if mode=='pulse':assert sums[8]>sums[3]*1.04 and sums[8]>sums[13]*1.04
    if mode=='groups':
        y=[np.where(f[:,:,0]>25)[0].mean() for f in strip[[4,13]]]
        assert y[0]>y[1]+8 and sums[13]>sums[4]*2
