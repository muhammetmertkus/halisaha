import { takimYerlesimi, baglantiListesi, baglantiYolu, UYUM_RENKLERI } from './saha.js?v=0.19';

const W=600, H=1450, PX=30, PY=212, PW=540, PH=PW*2.12;
const isimler=['Atletico Yavuztürk','Real Yavuztürk'];
function tuval(w=W,h=H) { const c=document.createElement('canvas');c.width=w;c.height=h;return c; }
function yuvarlak(c,x,y,w,h,r=12) { c.beginPath();c.roundRect(x,y,w,h,r); }
function yazi(c,ad,x,y,boy,max,renk='#f0f4ee',aile='"Sofia Sans",sans-serif',agirlik='700') {
  c.fillStyle=renk;c.font=`${agirlik} ${boy}px ${aile}`;
  while(c.measureText(ad).width>max && boy>8) c.font=`${agirlik} ${--boy}px ${aile}`;
  c.fillText(ad,x,y);
}
const renk=(p)=>UYUM_RENKLERI[p.uyum]??'#91bac0';

async function sahneHazirla(veri,signal,olcek=1.4) {
  await document.fonts.ready;
  const fotolar=new Map();
  await Promise.all(Object.entries(veri.fotograflar).map(async([id,src])=>{const im=new Image();im.src=src;await im.decode();fotolar.set(Number(id),im);}));
  signal?.throwIfAborted();
  const wPx=Math.round(W*olcek), hPx=Math.round(H*olcek);
  const ust=takimYerlesimi(veri.takimlar.a,true),alt=takimYerlesimi(veri.takimlar.b,false);
  const oyuncular=[...ust,...alt];
  const baglar=[...baglantiListesi(ust),...baglantiListesi(alt)].map(([a,b])=>{
    const uyum=[a.uyum,b.uyum].filter(v=>v!=null);
    return {yol:new Path2D(baglantiYolu(a,b)),renk:uyum.length?UYUM_RENKLERI[Math.min(...uyum)]:'#91bac0'};
  });
  const zemin=tuval(wPx,hPx),c=zemin.getContext('2d');
  c.setTransform(olcek,0,0,olcek,0,0);
  c.imageSmoothingEnabled=true;c.imageSmoothingQuality='high';
  c.fillStyle='#0b151d';c.fillRect(0,0,W,H);
  const varak=c.createLinearGradient(30,20,570,150);
  [[0,'#765023'],[.27,'#f7e2ad'],[.5,'#aa803a'],[.75,'#e7ca87'],[1,'#805c2b']].forEach(([p,r])=>varak.addColorStop(p,r));
  const panel=c.createLinearGradient(30,20,500,150);panel.addColorStop(0,'#242622');panel.addColorStop(1,'#111e25');
  yuvarlak(c,30,20,540,122,16);c.fillStyle=panel;c.fill();c.strokeStyle=varak;c.lineWidth=1.5;c.stroke();
  yuvarlak(c,35,25,530,112,12);c.strokeStyle='#dbc18835';c.lineWidth=.7;c.stroke();
  c.save();c.shadowColor='rgba(0,0,0,0.75)';c.shadowOffsetY=2;c.shadowBlur=6;
  yazi(c,'YAVUZTÜRK UNDERGROUND',49,75,35,410,varak,'"Barlow Condensed","Sofia Forma",sans-serif','900');
  c.restore();
  c.textAlign='right';c.fillStyle='#dfc58d';c.font='700 14px "Sofia Sans",sans-serif';c.fillText(`${veri.hafta}. HAFTA`,548,54);
  c.fillStyle='#9ba89f';c.font='500 12px "Sofia Sans",sans-serif';c.fillText(veri.tarih.split('-').reverse().join('.'),548,74);c.textAlign='left';
  c.strokeStyle='#c8a15c30';c.beginPath();c.moveTo(48,96);c.lineTo(550,96);c.stroke();
  c.fillStyle='#d5c295';c.font='600 12px "Sofia Sans",sans-serif';c.fillText('HAK ETMEYENİN BU SAHADA YERİ YOK',49,122);
  const takimBasligi=(index,y,puan)=>{
    const takimRengi=index===0?'#ffcd85':'#77e3f4';
    c.textAlign='left';yazi(c,isimler[index],30,y,26,420,takimRengi);
    yuvarlak(c,480,y-25,90,35,9);c.fillStyle=index===0?'#3a2d1e':'#17333d';c.fill();c.strokeStyle=takimRengi+'88';c.lineWidth=1;c.stroke();
    c.textAlign='center';yazi(c,puan==null?'—':Number(puan).toLocaleString('tr-TR',{minimumFractionDigits:2,maximumFractionDigits:2}),525,y,23,76,takimRengi);c.textAlign='left';
  };
  takimBasligi(0,188,veri.ortalamalar?.a);
  takimBasligi(1,PY+PH+40,veri.ortalamalar?.b);
  c.save();yuvarlak(c,PX,PY,PW,PH,20);c.clip();
  for(let i=0;i<10;i++){c.fillStyle=i%2?'#103528':'#143d30';c.fillRect(PX,PY+i*PH/10,PW,PH/10+1);}
  const vignette=c.createRadialGradient(W/2,PY+PH/2,60,W/2,PY+PH/2,PH/1.6);
  vignette.addColorStop(0,'#00100b00');vignette.addColorStop(1,'#02121ac9');c.fillStyle=vignette;c.fillRect(PX,PY,PW,PH);
  c.translate(PX,PY);c.scale(PW/100,PH/190);c.strokeStyle='#bce6d33b';c.lineWidth=.45;
  c.strokeRect(3,3,94,184);const markings=new Path2D('M3 95h94M24 3v25h52V3M24 187v-25h52v25M38 3v10h24V3M38 187v-10h24v10M42 3V.5h16V3M42 187v2.5h16V187');c.stroke(markings);
  c.beginPath();c.arc(50,95,13,0,Math.PI*2);c.stroke();c.restore();
  c.strokeStyle='#72c69b66';c.lineWidth=1;yuvarlak(c,PX,PY,PW,PH,20);c.stroke();
  c.fillStyle='#708f8d';c.font='500 12px "Sofia Sans",sans-serif';c.textAlign='center';c.fillText(veri.kilitli?'Takımlar bu maç için kilitli':'Yavuztürk Underground · Maç kadrosu',300,1435);
  const kartlar=tuval(wPx,hPx),k=kartlar.getContext('2d');
  k.setTransform(olcek,0,0,olcek,0,0);
  k.imageSmoothingEnabled=true;k.imageSmoothingQuality='high';
  for(const p of oyuncular){
    const x=PX+p.x*PW/100,y=PY+p.y*PH/100,w=88,h=104;
    const takim=ust.includes(p)?'#ffcd85':'#77e3f4';
    k.save();k.translate(x,y);k.shadowColor='#001210';k.shadowBlur=12;k.shadowOffsetY=5;
    yuvarlak(k,-w/2,-h/2,w,h,12);k.fillStyle='#10252a';k.fill();k.shadowBlur=0;k.shadowOffsetY=0;
    k.save();yuvarlak(k,-w/2+2,-h/2+2,w-4,h-4,10);k.clip();
    const img=fotolar.get(p.o.id);
    if(img){const r=Math.max(w/img.naturalWidth,(h-17)/img.naturalHeight),iw=img.naturalWidth*r,ih=img.naturalHeight*r;k.drawImage(img,-iw/2,-h/2+Math.min(0,(h-17-ih)*.15),iw,ih);}
    else{k.fillStyle=takim+'70';k.beginPath();k.arc(0,-18,17,0,Math.PI*2);k.fill();k.beginPath();k.ellipse(0,30,31,29,0,0,Math.PI*2);k.fill();}
    const fade=k.createLinearGradient(0,-6,0,h/2);fade.addColorStop(0,'#07191d00');fade.addColorStop(.75,'#07191df5');fade.addColorStop(1,'#07191d');k.fillStyle=fade;k.fillRect(-w/2,-h/2,w,h);
    k.restore();k.strokeStyle=takim;k.lineWidth=1.5;yuvarlak(k,-w/2,-h/2,w,h,12);k.stroke();
    k.textAlign='center';yazi(k,p.o.ad,0,26,15,w-8);
    k.fillStyle='#112923';yuvarlak(k,-25,33,50,23,6);k.fill();k.strokeStyle=renk(p);k.lineWidth=1;k.stroke();
    k.fillStyle=renk(p);k.shadowColor=renk(p);k.shadowBlur=5;k.beginPath();k.arc(-14,44,2.7,0,Math.PI*2);k.fill();k.shadowBlur=0;
    yazi(k,p.o.gorev,6,49,14,30);
    k.fillStyle='#152d2a';yuvarlak(k,-w/2-5,-h/2-4,27,23,5);k.fill();k.strokeStyle=takim;k.stroke();
    yazi(k,String(p.o.puan??'—'),-w/2+8,-h/2+13,17,25,takim);k.restore();
  }
  const canvas=tuval(wPx,hPx),ctx=canvas.getContext('2d',{willReadFrequently:true});
  ctx.imageSmoothingEnabled=true;ctx.imageSmoothingQuality='high';
  return {canvas,draw(phase=0,piksel=true){
    ctx.setTransform(1,0,0,1,0,0);ctx.drawImage(zemin,0,0);
    ctx.setTransform(olcek,0,0,olcek,0,0);
    for(const p of oyuncular){const x=PX+p.x*PW/100,y=PY+p.y*PH/100;const aura=ctx.createRadialGradient(x,y+25,10,x,y+25,85);aura.addColorStop(0,renk(p)+'28');aura.addColorStop(1,renk(p)+'00');ctx.globalAlpha=.5+.1*Math.sin(phase*2*Math.PI);ctx.fillStyle=aura;ctx.fillRect(x-90,y-70,180,180);}
    ctx.globalAlpha=1;ctx.save();ctx.translate(PX,PY);ctx.scale(PW/100,PW/100);ctx.lineCap='round';ctx.lineJoin='round';
    for(const [i,bag] of baglar.entries()){
      ctx.strokeStyle=bag.renk;ctx.shadowColor=bag.renk;ctx.shadowBlur=5;ctx.globalAlpha=.22;ctx.lineWidth=1.4;ctx.stroke(bag.yol);
      ctx.globalAlpha=.8;ctx.lineWidth=.35;ctx.stroke(bag.yol);
      ctx.strokeStyle='#f1fff7';ctx.lineWidth=.45;ctx.setLineDash([1.2,14]);ctx.lineDashOffset=-30.4*phase-i*2;ctx.stroke(bag.yol);ctx.setLineDash([]);
    }
    ctx.restore();
    ctx.setTransform(1,0,0,1,0,0);ctx.drawImage(kartlar,0,0);
    return piksel?ctx.getImageData(0,0,canvas.width,canvas.height):null;
  }};
}

function dosyaKaydet(blob,ad) {
  const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=ad;
  document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),60000);
}

export async function kadroIndir(veri,format,ilerleme=()=>{},signal) {
  ilerleme(0);const sahne=await sahneHazirla(veri,signal,format==='png'?2.5:1.4);
  const ad=`atletico-yavuzturk-real-yavuzturk-hafta-${veri.hafta}`;
  if(format==='png'){
    sahne.draw(.2,false);const blob=await new Promise(resolve=>sahne.canvas.toBlob(resolve,'image/png'));
    signal?.throwIfAborted();if(!blob)throw new Error('Kadro görseli hazırlanamadı.');dosyaKaydet(blob,ad+'.png');return;
  }
  const worker=new Worker(new URL('./gif-worker.js?v=0.19',import.meta.url),{type:'module'});
  let pending;
  const request=(data,transfer=[])=>new Promise((resolve,reject)=>{pending={resolve,reject};worker.postMessage(data,transfer);});
  const abort=()=>{worker.terminate();pending?.reject(new DOMException('İndirme iptal edildi.','AbortError'));};
  worker.onmessage=({data})=>data.type==='error'?pending?.reject(new Error(data.message)):pending?.resolve(data);
  worker.onerror=()=>pending?.reject(new Error('GIF hazırlanamadı. PNG biçimini deneyebilirsin.'));
  signal?.addEventListener('abort',abort,{once:true});
  try{
    signal?.throwIfAborted();await request({type:'init',width:sahne.canvas.width,height:sahne.canvas.height});
    for(let i=0;i<24;i++){
      signal?.throwIfAborted();const frame=sahne.draw(i/24);
      await request({type:'frame',pixels:frame.data.buffer},[frame.data.buffer]);ilerleme(Math.round((i+1)/24*100));
    }
    const {bytes}=await request({type:'finish'});signal?.throwIfAborted();dosyaKaydet(new Blob([bytes],{type:'image/gif'}),ad+'.gif');
  }finally{signal?.removeEventListener('abort',abort);worker.terminate();}
}
