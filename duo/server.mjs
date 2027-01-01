import http from 'node:http'; import fs from 'node:fs';
const page = v => `<!doctype html><html><head><meta charset=utf-8><title>P${v}</title>
<meta name="viewport" content="width=device-width, initial-scale=1${v==='n'?'':', viewport-fit=cover'}">
${v==='t'?'<meta name="apple-mobile-web-app-status-bar-style" content="black-translucent"><meta name="apple-mobile-web-app-capable" content="yes">':''}
<link rel=manifest href="/m-${v}.json"><style>html{background:#fde}body{margin:0;font:14px system-ui;background:linear-gradient(90deg,#bdf,#fdb)}
.r{position:fixed;right:18px;width:48px;height:48px;background:#06c;color:#fff;border:0;border-radius:24px}#bar{position:fixed;left:0;right:0;bottom:0;height:30px;background:#0a08}pre{padding:60px 8px;white-space:pre-wrap;height:2500px}</style></head>
<body><pre id=o></pre><div id=bar></div><button class=r id=b1 style="top:180px">A</button><button class=r id=b2 style="top:300px">B</button><button class=r id=b3 style="bottom:92px">C</button><button id=in style="position:fixed;left:20px;bottom:92px;width:80px;height:48px">IN</button>
<div id=p style="position:fixed;left:0;top:0;width:0;height:0;visibility:hidden;padding:env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left)"></div>
<script>const V='${v}';let log=[];function m(w){const s=getComputedStyle(p),vv=visualViewport;const r={v:V,w,sa:navigator.standalone,inner:[innerWidth,innerHeight],cw:document.documentElement.clientWidth,ch:document.documentElement.clientHeight,vv:[vv.width,vv.height,vv.offsetLeft,vv.scale],scr:[screen.width,screen.height],ins:[s.paddingTop,s.paddingRight,s.paddingBottom,s.paddingLeft],sx:scrollX,sy:scrollY,bar:bar.getBoundingClientRect().width,meta:document.querySelector('meta[name=viewport]').content};log.push(JSON.stringify(r));o.textContent=log.slice(-6).join('\\n\\n');fetch('/log',{method:'POST',body:JSON.stringify(r)})}
m('start');setTimeout(()=>m('1s'),1000);addEventListener('resize',()=>m('resize'));
for(const t of ['touchstart','touchend','click'])addEventListener(t,e=>{const q=e.changedTouches?e.changedTouches[0]:e;m(t+' '+(e.target.id||e.target.tagName)+' '+Math.round(q.clientX)+','+Math.round(q.clientY))},true);
if(V==='p')setTimeout(()=>{document.querySelector('meta[name=viewport]').content='width='+screen.width+', height='+screen.height+', initial-scale=1, viewport-fit=cover';setTimeout(()=>m('pinned'),800)},1500);
</script></body></html>`;
http.createServer((q,s)=>{const u=new URL(q.url,'http://x');
 if(u.pathname==='/log'){let b='';q.on('data',c=>b+=c);q.on('end',()=>{fs.appendFileSync('/tmp/duo/log.txt',b+'\n');s.end()});return}
 const man=/^\/m-(.)\.json/.exec(u.pathname);if(man){s.setHeader('content-type','application/manifest+json');return s.end(JSON.stringify({name:'P'+man[1],short_name:'P'+man[1],start_url:'/'+man[1],display:man[1]==='f'?'fullscreen':'standalone'}))}
 s.setHeader('content-type','text/html');s.end(page(u.pathname[1]||'c'))}).listen(8090);
