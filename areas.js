// Turns Claude's outlines of a house photo into a label map (0 = leave alone, 1.. = surface), then moves the borders onto real edges in the photo.
const AREAS=(()=>{
const R=6; // how far a border may move, in pixels of the working image (about 1264 wide)
function polygon(L,W,H,p,v){ // even-odd scanline fill
 const n=p.length/2;let y0=H,y1=0;for(let i=0;i<n;i++){y0=Math.min(y0,p[i*2+1]);y1=Math.max(y1,p[i*2+1])}
 for(let y=Math.max(0,Math.floor(y0));y<=Math.min(H-1,Math.ceil(y1));y++){const Y=y+.5,xs=[];
  for(let i=0,j=n-1;i<n;j=i++){const ay=p[i*2+1],by=p[j*2+1];if(ay>Y!==by>Y)xs.push(p[i*2]+(Y-ay)/(by-ay)*(p[j*2]-p[i*2]))}
  xs.sort((a,b)=>a-b);
  for(let k=0;k+1<xs.length;k+=2)for(let x=Math.max(0,Math.ceil(xs[k]-.5));x<=Math.min(W-1,Math.floor(xs[k+1]-.5));x++)L[y*W+x]=v}}
function line(L,W,H,p,w,v){for(let i=0;i+3<p.length;i+=2){
 let[ax,ay,bx,by]=p.slice(i,i+4);const d=Math.hypot(bx-ax,by-ay)||1,nx=-(by-ay)/d*w/2,ny=(bx-ax)/d*w/2;
 polygon(L,W,H,[ax+nx,ay+ny,bx+nx,by+ny,bx-nx,by-ny,ax-nx,ay-ny],v)}}
function raster(areas,ids,W,H){const L=new Uint8Array(W*H);
 for(const a of areas||[]){const v=a?.s==='none'?0:ids.indexOf(a?.s)+1;if(!v&&a?.s!=='none')continue;
  const c=q=>Array.isArray(q)?q.flat(2).map(Number):[],p=c(a.p),l=c(a.l);
  if(p.length>=6&&p.length%2===0&&p.every(isFinite))polygon(L,W,H,p,v);
  else if(l.length>=4&&l.length%2===0&&l.every(isFinite))line(L,W,H,l,Math.min(60,Math.max(2,+a.w||4)),v)}
 return L}
// Sum over a (2r+1) square around each pixel
function box(A,W,H,r){const B=new Float32Array(W*H),C=new Float32Array(W*H);
 for(let y=0;y<H;y++){let s=0,o=y*W;for(let x=0;x<Math.min(r,W);x++)s+=A[o+x];for(let x=0;x<W;x++){if(x+r<W)s+=A[o+x+r];if(x>r)s-=A[o+x-r-1];B[o+x]=s}}
 const S=new Float32Array(W);for(let y=0;y<Math.min(r,H);y++)for(let x=0;x<W;x++)S[x]+=B[y*W+x];
 for(let y=0;y<H;y++)for(let x=0;x<W;x++){if(y+r<H)S[x]+=B[(y+r)*W+x];if(y>r)S[x]-=B[(y-r-1)*W+x];C[y*W+x]=S[x]}
 return C}
// Pixels near a border join the neighbouring area whose colour they match best. Everything further in stays as outlined,
// and so does the area numbered lock (window frames, too thin and too close to the wall colour to judge)
function tighten(L,D,W,H,lock=0,r=R){const N=W*H,win=30,lam=.5,sm=1;let cur=L;
 for(let it=0;it<2;it++){
  const best=new Float32Array(N).fill(1e9),out=Uint8Array.from(L);
  for(const v of new Set(L)){const m=new Float32Array(N),m0=new Float32Array(N);for(let i=0;i<N;i++){m[i]=cur[i]===v?1:0;m0[i]=L[i]===v?1:0}
   const n=box(m,W,H,win),near=box(m0,W,H,r),cost=new Float32Array(N),q=(2*r+1)**2;let vr=new Float32Array(N);
   for(let c=0;c<3;c++){const a=new Float32Array(N),b=new Float32Array(N);for(let i=0;i<N;i++)if(m[i]){const x=D[i*4+c];a[i]=x;b[i]=x*x}
    const A=box(a,W,H,win),B=box(b,W,H,win);for(let i=0;i<N;i++)if(n[i]>3){const u=A[i]/n[i];cost[i]+=(D[i*4+c]-u)**2;vr[i]+=Math.max(0,B[i]/n[i]-u*u)}}
   for(let i=0;i<N;i++)cost[i]=n[i]>3&&near[i]>.5?Math.min(9,cost[i]/(vr[i]+300))+Math.log(1+vr[i]/300)*.5-lam*9*near[i]/q:99;
   const C=sm?box(cost,W,H,sm):cost;for(let i=0;i<N;i++)if(v!==lock&&L[i]!==lock&&near[i]>.5&&C[i]<best[i]){best[i]=C[i];out[i]=v}}
  cur=out}
 return cur}
// Label map <-> short text: a letter for the surface, then how many pixels in a row
const pack=L=>{let s='';for(let i=0;i<L.length;){let j=i+1;while(j<L.length&&L[j]===L[i])j++;s+=String.fromCharCode(65+L[i])+(j-i).toString(36);i=j}return s};
const unpack=(s,n)=>{const L=new Uint8Array(n);let i=0;for(const[,c,k]of s.matchAll(/([A-Z])([0-9a-z]+)/g)){const e=Math.min(n,i+parseInt(k,36));L.fill(c.charCodeAt(0)-65,i,e);i=e}return L};
const lum=(D,i)=>.299*D[i*4]+.587*D[i*4+1]+.114*D[i*4+2];
// How each surface is lit in this photo (ref: sunlit brightness, g: shadow contrast) and its colour today
function measure(L,D,ids){const p={},now={};
 ids.forEach((id,k)=>{const h=new Uint32Array(256);let n=0;for(let i=0;i<L.length;i++)if(L[i]===k+1){h[lum(D,i)|0]++;n++}
  if(n<40)return;const at=q=>{let s=0;for(let v=0;v<256;v++)if((s+=h[v])>=n*q)return v;return 255};
  const lo=at(.6),hi=Math.max(lo,at(.9)),ref=Math.max(40,at(.8)),li=v=>(v/255)**2.2,r=li(Math.max(4,at(.1)))/li(ref),t=[0,0,0];let m=0;
  for(let i=0;i<L.length;i++)if(L[i]===k+1){const v=lum(D,i)|0;if(v>=lo&&v<=hi){m++;for(let c=0;c<3;c++)t[c]+=D[i*4+c]}}
  p[id]={ref,g:+Math.min(1,Math.max(.5,r<.99?Math.log(.2)/Math.log(r):1)).toFixed(2),k:id==='frame'?.85:1};
  now[id]='#'+t.map(v=>Math.round(v/m).toString(16).padStart(2,'0')).join('')});
 return{p,now}}
// Every pixel joined to (x,y) whose colour is within tol of it, with pinholes closed
function flood(D,W,H,x,y,tol){const N=W*H,F=new Uint8Array(N),s=[0,0,0];let n=0;
 for(let b=Math.max(0,y-2);b<=Math.min(H-1,y+2);b++)for(let a=Math.max(0,x-2);a<=Math.min(W-1,x+2);a++){n++;for(let c=0;c<3;c++)s[c]+=D[(b*W+a)*4+c]}
 const ok=i=>{let d=0;for(let c=0;c<3;c++)d+=(D[i*4+c]-s[c]/n)**2;return d<=tol*tol},q=[y*W+x];F[q[0]]=1;
 while(q.length){const i=q.pop(),X=i%W;for(const j of[X?i-1:-1,X<W-1?i+1:-1,i-W,i+W])if(j>=0&&j<N&&!F[j]&&ok(j)){F[j]=1;q.push(j)}}
 const O=Uint8Array.from(F),R=box(F,W,H,2);for(let i=0;i<N;i++)if(!F[i]&&R[i]>=13)O[i]=1;
 return O}
return{raster,polygon,tighten,pack,unpack,measure,flood}})();
if(typeof module!=='undefined')module.exports=AREAS;
