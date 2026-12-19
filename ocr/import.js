/* Screenshot team import (beta). Reads SuperCoach app team screenshots in the browser with Tesseract.js
   (self-hosted in /ocr/), finds the black name bars, reads name + club + price, matches players. */
(function(){
const BASE=new URL("ocr/",location.href).href;
let W8=null,SHOT=null;
const SECW={DE:"Defenders",MI:"Midfielders",RU:"Rucks",FO:"Forwards",FLEX:"Flex"};
function loadJs(src){return new Promise((ok,no)=>{const s=document.createElement("script");s.src=src;s.onload=ok;s.onerror=()=>no(new Error("Couldn't load the text reader."));document.head.appendChild(s)})}
async function worker(){if(W8)return W8;if(!window.Tesseract)await loadJs(BASE+"tesseract.min.js");
  W8=await Tesseract.createWorker("eng",1,{workerPath:BASE+"worker.min.js",corePath:BASE,langPath:BASE,gzip:true});
  await W8.setParameters({tessedit_pageseg_mode:"6",preserve_interword_spaces:"1"});return W8}
function fileImg(f){return new Promise((ok,no)=>{const u=URL.createObjectURL(f),im=new Image();im.onload=()=>{const c=document.createElement("canvas");c.width=im.naturalWidth;c.height=im.naturalHeight;const x=c.getContext("2d");x.drawImage(im,0,0);URL.revokeObjectURL(u);ok({c,img:x.getImageData(0,0,c.width,c.height)})};im.onerror=()=>no(new Error("That file isn't an image."));im.src=u})}

/* find name bars (black, or blue/orange/purple for C/VC/E on the website) and green section pills */
function boxes(img,isPix,minRun){const{width:W,height:H,data:D}=img;const open=[],done=[],tol=W*0.025,vgap=Math.max(4,Math.round(W*0.026));
  for(let y=0;y<H;y++){let s=-1;const runs=[];const row=y*W*4;
    for(let x=0;x<=W;x++){const i=row+x*4,d=x<W&&isPix(D[i],D[i+1],D[i+2]);if(d&&s<0)s=x;else if(!d&&s>=0){if(x-s>=minRun)runs.push([s,x-1]);s=-1}}
    for(const[a,b]of runs){const o=open.find(o=>y-o.y1<=vgap&&Math.abs(o.x1-b)<tol&&a>=o.x0-tol);
      if(o){o.y1=y}else open.push({x0:a,x1:b,y0:y,y1:y})}
    for(let i=open.length-1;i>=0;i--)if(y-open[i].y1>vgap)done.push(open.splice(i,1)[0])}
  return done.concat(open).map(b=>Object.assign(b,{w:b.x1-b.x0+1,h:b.y1-b.y0+1}))}
const barPix=(r,g,b)=>(r<55&&g<55&&b<55)||(b>150&&r<40&&g>70&&g<160)||(r>215&&g>120&&g<205&&b<90)||(r>85&&r<170&&g<80&&b>150);
const pillPix=(r,g,b)=>g>115&&g<180&&r<70&&b>30&&b<110;
function scan(img){const W=img.width;
  let bars=boxes(img,barPix,Math.round(W*0.12)).filter(b=>b.w>=W*0.13&&b.w<=W*0.6&&b.h>=W*0.014&&b.h<=W*0.09);
  bars=bars.filter((b,i)=>!bars.some((c,j)=>j!==i&&c.w*c.h>b.w*b.h&&b.x0>=c.x0-4&&b.x1<=c.x1+4&&b.y0>=c.y0-4&&b.y1<=c.y1+4));
  bars.forEach(b=>b.bench=b.x0>W*0.6);
  const heads=boxes(img,pillPix,Math.round(W*0.06)).filter(b=>b.w>=W*0.08&&b.w<=W*0.45&&b.h>=W*0.014&&b.h<=W*0.09);
  bars.sort((a,b)=>a.y0-b.y0||a.x0-b.x0);heads.sort((a,b)=>b.w-a.w);
  const hs=[];for(const h of heads)if(!hs.some(k=>h.y0<=k.y1&&h.y1>=k.y0))hs.push(h);hs.sort((a,b)=>a.y0-b.y0);return{bars,heads:hs}}
/* where the club/price text starts: first clear column after the club disc */
function textStart(img,b,y0,y1){const{width:W,data:D}=img;const clear=x=>{for(let y=y0;y<=y1;y++){const i=(y*W+x)*4,r=D[i],g=D[i+1],bb=D[i+2];if(0.3*r+0.59*g+0.11*bb<195||g-bb>55)return false}return true};
  let seen=false;for(let x=Math.round(b.x0+b.w*0.1);x<b.x0+b.w*0.32;x++){if(!clear(x))seen=true;else if(seen)return x}return b.x0+b.w*0.21}
/* bottom of a tile's info area: walk down the bar's right edge while it stays light */
function infoBottom(img,b){const{width:W,height:H,data:D}=img;let y=b.y1+2;const lim=Math.min(H-1,b.y1+b.h*3.2);
  const off=(x,y)=>{const i=(y*W+x)*4,r=D[i],g=D[i+1],bb=D[i+2];return g-bb>50&&g-r>10};
  for(;y<lim;y++){let n=0,t=0;for(let x=b.x0;x<=b.x1;x+=2){t++;if(off(x,y))n++}if(n>t*0.6)break}return y-1}
/* crop a region, scale it up smoothly, then binarise: ink(r,g,b) true = text */
function crop(src,x0,y0,x1,y1,ink,scale){x0=Math.max(0,Math.round(x0));y0=Math.max(0,Math.round(y0));x1=Math.min(src.width-1,Math.round(x1));y1=Math.min(src.height-1,Math.round(y1));
  const w=x1-x0+1,h=y1-y0+1;if(w<4||h<4)return null;scale=scale||1;const c=document.createElement("canvas");c.width=Math.round(w*scale);c.height=Math.round(h*scale);
  const x=c.getContext("2d");x.imageSmoothingEnabled=true;x.imageSmoothingQuality="high";x.drawImage(src,x0,y0,w,h,0,0,c.width,c.height);
  const o=x.getImageData(0,0,c.width,c.height),D=o.data;for(let i=0;i<D.length;i+=4){const v=ink(D[i],D[i+1],D[i+2])?0:255;D[i]=D[i+1]=D[i+2]=v;D[i+3]=255}
  x.putImageData(o,0,0);return c}
/* stack crops in one tall image, OCR once, give each crop its text */
async function readStack(crops,wl){const pad=24,wd=Math.max(...crops.map(c=>c?c.width:0))+pad*2;let y=pad;const pos=crops.map(c=>{const p=[y,y+(c?c.height:0)];y+=(c?c.height:0)+pad;return p});
  const s=document.createElement("canvas");s.width=wd;s.height=y;const x=s.getContext("2d");x.fillStyle="#fff";x.fillRect(0,0,wd,y);crops.forEach((c,i)=>{if(c)x.drawImage(c,pad,pos[i][0])});
  const wk=await worker();await wk.setParameters({tessedit_char_whitelist:wl||""});const r=await wk.recognize(s,{},{blocks:true}),out=crops.map(()=>[]);
  for(const b of r.data.blocks||[])for(const p of b.paragraphs)for(const l of p.lines){const cy=(l.bbox.y0+l.bbox.y1)/2,k=pos.findIndex(p=>cy>=p[0]-pad/2&&cy<=p[1]+pad/2);if(k>=0&&l.text.trim())out[k].push(l.text.trim())}
  return out.map(a=>a.join("\n"))}

const lum=(r,g,b)=>0.3*r+0.59*g+0.11*b;
async function readShot(img,prog,src){const{bars,heads}=scan(img);if(!bars.length)return{tiles:[],heads:[]};
  if(!src){src=document.createElement("canvas");src.width=img.width;src.height=img.height;src.getContext("2d").putImageData(img,0,0)}
  const W=img.width,crops=[],infos=[];
  const sc=b=>Math.max(1,Math.min(4,60/b.h));const white=(r,g,b)=>Math.min(r,g,b)>150;
  for(const b of bars){crops.push(crop(src,b.x0+2,b.y0+1,b.x1-b.h*0.15,b.y1-1,white,sc(b)))}
  for(const h of heads){crops.push(crop(src,h.x0+2,h.y0+1,h.x1-2,h.y1-1,white,sc(h)))}
  for(const b of bars){const yb=infoBottom(img,b),sx=textStart(img,b,b.y1+2,yb);infos.push(crop(src,sx,b.y1+2,b.x1-2,yb,(r,g,bb)=>lum(r,g,bb)<140,sc(b)))}
  prog&&prog();const tx=await readStack(crops,"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz.-' "),ti=await readStack(infos,"ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789$,.| ");const nb=bars.length;
  bars.forEach((b,i)=>{b.name=tx[i];b.info=ti[i]});heads.forEach((h,i)=>{h.label=tx[nb+i]});
  return{tiles:bars,heads,W}}

/* ---------- matching ---------- */
const ABB={};Object.entries(CLUB).forEach(([k,v])=>ABB[v[0]]=k);
function lev(a,b){const m=a.length,n=b.length;if(!m)return n;if(!n)return m;let p=Array.from({length:n+1},(_,i)=>i);for(let i=1;i<=m;i++){const c=[i];for(let j=1;j<=n;j++)c[j]=Math.min(p[j]+1,c[j-1]+1,p[j-1]+(a[i-1]===b[j-1]?0:1));p=c}return p[n]}
const letters=s=>s.toLowerCase().normalize("NFD").replace(/[^a-z]/g,"");
function clubOf(t){const up=(t||"").toUpperCase().replace(/[^A-Z\n ]/g," ");const words=up.split(/\s+/).filter(w=>w.length>=2&&w.length<=4);
  for(const w of words)if(ABB[w])return w;const f3=(up.trim().split(/\s+/)[0]||"").slice(0,3);if(ABB[f3])return f3;let best=null,bd=2;for(const w of words.filter(w=>w.length===3))for(const a in ABB){const d=lev(w,a);if(d<bd){bd=d;best=a}}return best}
function priceOf(t){const m=(t||"").replace(/[Oo]/g,"0").replace(/[Il|]/g,"1").match(/(\d{2,3})\s?[,.]\s?(\d{3})/)||(t||"").match(/\$\s?(\d{2,3})(\d{3})(?!\d)/);return m?+(m[1]+m[2]):null}
function parseName(t){const s=(t||"").split("\n")[0].replace(/[|_“”"`~]/g," ").trim();const m=s.match(/[A-Z][a-z][A-Za-z'-]+(?:\s[A-Z][a-z][A-Za-z'-]+)*/);if(!m)return null;
  const pre=s.slice(0,m.index).trim(),im=pre.match(/^([A-Z])\s?[.,:;]?$/);return{ini:im?im[1]:null,sur:m[0].replace(/[.-]+$/,"")}}
function matchTile(t){const nm=parseName(t.name),club=clubOf(t.info),price=priceOf(t.info);t.club=club;t.price=price;t.label=(nm?(nm.ini?nm.ini+". ":"")+nm.sur:(t.name||"?").split("\n")[0])+(club?" · "+club:"");
  if(!nm)return null;const sur=letters(nm.sur),team=club&&ABB[club];
  let best=null,bs=1e9;
  for(const p of P){const parts=p.name.split(" "),ps=letters(parts.slice(1).join(""));if(!ps)continue;
    let d=sur.length>=6&&ps.startsWith(sur)?0:lev(sur,ps);const tail=letters(parts[parts.length-1]);d=Math.min(d,lev(sur,tail)+1);
    if(d>Math.max(1,Math.floor(sur.length/3)))continue;if(team&&p.team!==team&&!(nm.ini&&p.name[0]===nm.ini&&d===0))continue;
    let s=d*10+(nm.ini?(p.name[0]===nm.ini?0:8):4)+(team?(p.team===team?0:12):3);
    if(price!=null)s+=Math.min(6,Math.abs(p.price-price)/20000);
    if(s<bs){bs=s;best=p}}
  return best&&bs<22?best.id:null}

/* ---------- build team from one or more screenshots ---------- */
function secOf(label){const t=(label||"").toLowerCase();if(/def/.test(t))return"DE";if(/mid/.test(t))return"MI";if(/ruc|uck/.test(t))return"RU";if(/forw|orwa/.test(t))return"FO";if(/fl|fex|util/.test(t))return"FLEX";return null}
const ORDER=["DE","MI","RU","FO","FLEX"];
function build(shots){const tiles=[];let sec=null;
  for(const s of shots){const hs=s.heads.map(h=>({y:h.y0,sec:secOf(h.label)}));let prev=sec;hs.forEach(h=>{if(!h.sec)h.sec=prev?ORDER[ORDER.indexOf(prev)+1]||prev:null;prev=h.sec});
    const startSec=sec;
    for(const t of s.tiles){let h=null;for(const x of hs)if(x.y<=t.y0+t.h*0.5)h=x;t.sec=h?h.sec:startSec;tiles.push(t)}
    if(hs.length)sec=hs[hs.length-1].sec}
  /* unknown sections (first shot starts mid-way): vote by matched players' positions */
  tiles.forEach(t=>{t.id=matchTile(t)});
  const un=tiles.filter(t=>!t.sec);if(un.length){const v={};un.forEach(t=>{const p=t.id&&byId(t.id);if(p)p.pos.forEach(x=>v[x]=(v[x]||0)+1)});const top=Object.keys(v).sort((a,b)=>v[b]-v[a])[0]||"DE";un.forEach(t=>t.sec=top)}
  const seen=new Set(),out={};ORDER.forEach(l=>out[l]={f:[],b:[]});
  for(const t of tiles){if(t.id&&seen.has(t.id))continue;if(t.id)seen.add(t.id);(t.bench?out[t.sec].b:out[t.sec].f).push(t)}
  return out}

/* ---------- modal ---------- */
function slotsFor(out){const r={};for(const[l]of LINES){const f=T.rules[l][0],n=size(l),o=out[l]||{f:[],b:[]};const a=o.f.slice(0,f);while(a.length<f)a.push(null);const b=(l==="FLEX"?[]:o.b).slice(0,n-f);while(b.length<n-f)b.push(null);r[l]=a.concat(b);r[l].extra=o.f.length>f||o.b.length>n-f}return r}
let SL=null;
function show(){const box=$("#siRes");if(!SL){box.innerHTML="";$("#siGo").disabled=true;return}
  let n=0,tot=0;const used=new Set();
  const html=LINES.map(([l,t])=>{const f=T.rules[l][0];return '<div class="sil"><h4>'+esc(t)+'</h4>'+SL[l].map((x,i)=>{tot++;const p=x&&x.id&&byId(x.id);if(p){n++;used.add(p.id)}
    return '<label class="sis'+(p?"":" bad")+'"><span class="sib">'+(l!=="FLEX"&&i>=f?"Bench":"")+'</span><input list="siList" data-sl="'+l+'" data-si="'+i+'" value="'+(p?esc(p.name+" ("+CLUB[p.team][0]+")"):"")+'" placeholder="'+(x?esc("Not matched: "+x.label):"Empty: type a name")+'"></label>'}).join("")+(SL[l].extra?'<p class="bad">More players than spots here; extras left off.</p>':'')+'</div>'}).join("");
  box.innerHTML='<p class="'+(n===tot?"ok":"bad")+'">Matched '+n+' of '+tot+' spots.'+(n<tot?' Fix any red ones by typing a name, or add another screenshot.':'')+'</p><div class="silines">'+html+'</div><p>This replaces your current team on My team'+(SFX==="27beta"?" (beta: saved separately from your live team)":"")+'. Your trade and bye plans stay as they are. Set your captain after importing.</p>';
  $("#siGo").disabled=!n}
function nameToId(v){const m=v.match(/^(.*) \(([A-Z]{3})\)$/);if(!m)return null;const p=P.find(p=>p.name===m[1]&&CLUB[p.team][0]===m[2]);return p?p.id:null}
async function run(files){const st=$("#siStat"),btn=$("#siPick");btn.disabled=true;SHOT=SHOT||[];
  try{let k=0;for(const f of files){k++;st.textContent="Reading screenshot "+k+" of "+files.length+"… (first time loads the reader, about 5 MB)";const{img}=await fileImg(f);const r=await readShot(img);SHOT.push(r);if(!r.tiles.length)st.textContent="No player tiles found in "+f.name+". Use a screenshot of the SuperCoach app team screen."}
    SL=slotsFor(build(SHOT));if(SHOT.some(s=>s.tiles.length))st.textContent=SHOT.length+" screenshot"+(SHOT.length>1?"s":"")+" read. Add more if players are cut off.";show()}
  catch(e){st.textContent="Sorry, that didn't work: "+e.message}finally{btn.disabled=false}}
function open_(){$("#siModal").hidden=false}
function close_(){$("#siModal").hidden=true;SHOT=null;SL=null;$("#siStat").textContent="";show()}
function init(){
  if(/claude/.test(location.hostname)){const b=$("#siBtn");if(b)b.hidden=true;return}
  const dl=document.createElement("datalist");dl.id="siList";document.body.appendChild(dl);
  const fill=()=>{if(dl.childElementCount||!P.length)return;dl.innerHTML=P.map(p=>'<option value="'+esc(p.name+" ("+CLUB[p.team][0]+")")+'">').join("")};
  document.addEventListener("click",e=>{if(e.target.closest("#siBtn")){fill();open_()}if(e.target.closest("[data-siclose]")||e.target.id==="siModal")close_()});
  $("#siWelcome").addEventListener("click",e=>{if(e.target.closest("[data-swclose]"))welcomeDone();if(e.target.closest("#swGo")){welcomeDone();fill();open_()}});
  $("#siPick").addEventListener("click",()=>$("#siFile").click());
  const pasted=e=>{if($("#siModal").hidden)return;const fs=[...(e.clipboardData&&e.clipboardData.items||[])].filter(i=>i.type.startsWith("image/")).map(i=>i.getAsFile()).filter(Boolean);
    e.preventDefault();const pb=$("#siPaste");pb.textContent="";if(fs.length)run(fs);else $("#siStat").textContent="No picture on the clipboard. Copy a screenshot first, then paste."};
  document.addEventListener("paste",pasted);
  $("#siPaste").addEventListener("input",e=>{e.target.textContent=""});
  $("#siFile").addEventListener("change",e=>{const f=[...e.target.files];e.target.value="";if(f.length)run(f)});
  $("#siRes").addEventListener("change",e=>{const i=e.target.closest("input[data-sl]");if(!i)return;const id=nameToId(i.value.trim());const l=i.dataset.sl,k=+i.dataset.si;
    if(id){SL[l][k]=Object.assign({},SL[l][k]||{},{id})}else if(!i.value.trim())SL[l][k]=null;else{i.closest(".sis").classList.add("bad");return}show()});
  $("#siGo").addEventListener("click",()=>{if(!SL)return;LINES.forEach(([l])=>{T.lines[l]=SL[l].map(x=>x&&x.id||null)});const ids=new Set(allIds());if(!ids.has(T.cap))T.cap=null;if(!ids.has(T.vc))T.vc=null;T.emergencies=[];T.source="screenshot";T.onboarded=true;T.synced=new Date().toISOString().slice(0,10);close_();changed();location.hash="#my-team"});
}
/* first sign-in welcome: empty team and not seen yet (flag saved with the team, so it follows the account) */
function welcomeDone(){if(!T.onboarded){T.onboarded=true;persist()}$("#siWelcome").hidden=true}
window.SIWELCOME=function(){if(T.onboarded||allIds().length)return;const show=()=>{const pw=$("#pw");if(pw&&!pw.hidden){setTimeout(show,800);return}$("#siWelcome").hidden=false;location.hash="#my-team"};show()};
window.SHOTIMP={scan,readShot,build,slotsFor,run};
if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",init);else init();
})();
