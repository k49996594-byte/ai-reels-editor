// All filters run on the 16 kHz analysis copy. Never touch the export track.
const size=512, hop=size/2
const windowFn=Float32Array.from({length:size},(_,i)=>Math.sin(Math.PI*i/size))

function fft(re,im,sign){
  for(let i=1,j=0;i<size;i++){
    let k=hop
    while(j&k){j^=k;k>>=1}
    j|=k
    if(i<j){
      const r=re[i],v=im[i]
      re[i]=re[j];im[i]=im[j];re[j]=r;im[j]=v
    }
  }
  for(let step=1;step<size;step*=2){
    const c=Math.cos(Math.PI/step),s=sign*Math.sin(Math.PI/step)
    for(let i=0;i<size;i+=step*2){
      let x=1,y=0
      for(let j=i;j<i+step;j++){
        const k=j+step,r=re[k]*x-im[k]*y,v=re[k]*y+im[k]*x
        re[k]=re[j]-r;im[k]=im[j]-v;re[j]+=r;im[j]+=v
        const next=x*c-y*s
        y=x*s+y*c;x=next
      }
    }
  }
}

function suppress(a){
  const re=new Float32Array(size),im=new Float32Array(size)
  function frame(start){
    im.fill(0)
    for(let j=0;j<size;j++)re[j]=(a[start+j]||0)*windowFn[j]
    fft(re,im,-1)
  }
  // Estimate stationary background from the lower quartile of local power
  // in each frequency bin. Limit attenuation to avoid erasing consonants.
  const out=new Float32Array(a.length),gain=new Float32Array(hop+1).fill(1)
  const noise=new Float32Array(hop+1),powers=new Float32Array(48)
  for(let start=-hop;start<a.length;start+=hop){
    if((start+hop)%(hop*128)===0){
      const low=Math.max(0,start-16000),high=Math.min(a.length-size,start+48000)
      const spectra=[]
      for(let i=0;i<powers.length;i++){
        frame(Math.round(low+(high-low)*i/powers.length))
        spectra.push(Float32Array.from(noise,(_,k)=>re[k]**2+im[k]**2))
      }
      for(let k=0;k<=hop;k++){
        for(let i=0;i<powers.length;i++)powers[i]=spectra[i][k]
        noise[k]=powers.sort()[12]
      }
    }
    frame(start)
    for(let k=0;k<=hop;k++){
      const power=re[k]**2+im[k]**2
      const mask=Math.max(.2,1-1.6*noise[k]/(power+1e-12))
      gain[k]+=(mask-gain[k])*(mask>gain[k] ? .85 : .35)
      const g=gain[k]*(k<3 ? .2 : 1)
      re[k]*=g;im[k]*=g
      if(k&&k<hop){re[size-k]*=g;im[size-k]*=g}
    }
    fft(re,im,1)
    for(let j=Math.max(0,-start);j<size&&start+j<a.length;j++)
      out[start+j]+=re[j]*windowFn[j]/size
  }
  return out
}

export function prepareVoice(input,cleanup){
  const a=cleanup?suppress(input):input
  let peak=0,power=0
  for(const x of a){peak=Math.max(peak,Math.abs(x));power+=x*x}
  const rms=Math.sqrt(power/a.length)
  if(rms>.0005){
    const gain=Math.min(12,.95/peak,.1/rms)
    for(let i=0;i<a.length;i++)a[i]*=gain
  }
  return a
}
