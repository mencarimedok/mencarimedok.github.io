const fs = require('fs'), vm = require('vm'), assert = require('assert');
const file = 'assets/js/flipbook.js', manifest = JSON.parse(fs.readFileSync('assets/publications/pasar-atom/manifest.json','utf8'));
const src = fs.readFileSync(file,'utf8');
class Element {
 constructor(tag='div'){this.tagName=tag.toUpperCase();this.children=[];this.dataset={};this.attrs={};this.listeners={};this.style={setProperty:(k,v)=>this.style[k]=v};this.classList={set:new Set(),toggle:(k,v)=>v?this.classList.set.add(k):this.classList.set.delete(k),contains:k=>this.classList.set.has(k),add:k=>this.classList.set.add(k),remove:k=>this.classList.set.delete(k)};this.clientWidth=1200;this.clientHeight=800;this.scrollWidth=1200;this.value='1';}
 append(...els){this.children.push(...els)}
 replaceChildren(...els){this.children=els}
 setAttribute(k,v){this.attrs[k]=String(v)}
 removeAttribute(k){delete this.attrs[k]}
 addEventListener(k,v){(this.listeners[k] ||= []).push(v)}
 dispatchEvent(e){(this.listeners[e.type]||[]).forEach(v=>v(e))}
 querySelector(){return this._close ||=new Element('button')}
 querySelectorAll(){return []}
 showModal(){this.open=true}close(){this.open=false}
 blur(){}
 async click(){await Promise.all((this.listeners.click||[]).map(fn=>fn({target:this})))}
}
async function harness(isDesktop,initial,gaId=""){
 let location = new URL('https://mencarimedok.github.io/publikasi/pasar-atom/'+initial);
 const root=new Element(), els=new Map(), events=[];
 root.dataset={manifest:'/assets/publications/pasar-atom/manifest.json',gaId};
 root.querySelector=k=>{if(!els.has(k))els.set(k,new Element(k.includes('input')?'input':'div'));return els.get(k)};
 root.querySelectorAll=()=>[];
 root.addEventListener('zine:analytics',e=>events.push(e.detail));
 const head=new Element('head');
 const document={querySelector:()=>root,createElement:t=>new Element(t),head,activeElement:new Element('body'),addEventListener:()=>{},fullscreenElement:null};
 const win={addEventListener:()=>{}};
 const ctx={document,window:win,URL,URLSearchParams,Map,Set,console,location,navigator:{},history:{state:null,replaceState:(_a,_b,u)=>{location.href=u.href}},fetch:async()=>({ok:true,json:async()=>manifest}),getComputedStyle:()=>({paddingLeft:'16',paddingTop:'14'}),matchMedia:q=>({matches:q.includes('reduced')?true:isDesktop,addEventListener:()=>{}}),Image:class{set src(_){queueMicrotask(()=>this.onload?.())}},CustomEvent:class{constructor(type,opt){this.type=type;this.detail=opt.detail}},ResizeObserver:class{observe(){}},setTimeout,clearTimeout};
 vm.runInNewContext(src,ctx);
 const el=k=>root.querySelector(k), action=k=>el('[data-action="'+k+'"]'), pages=()=>el('[data-book]').children.map(e=>Number(e.dataset.page));
 await new Promise(r=>setTimeout(r,20));
 return {pages,location,events,action,el,win,head};
}
(async()=>{
 let d=await harness(true,'');
 assert.deepEqual(d.pages(),[1]); assert(d.action('previous').disabled); await d.action('next').click();assert.deepEqual(d.pages(),[2,3]);assert.equal(d.location.search,'?page=2');await d.action('next').click();assert.deepEqual(d.pages(),[4,5]); await d.action('previous').click();assert.deepEqual(d.pages(),[2,3]);
 let link=await harness(true,'?page=13&utm_source=qr'); assert.deepEqual(link.pages(),[12,13]);assert.equal(link.el('[data-page-input]').value,13);assert(link.events.some(e=>e.event==='zine_open'&&e.entry_page===13&&e.entry_source==='qr'));assert.equal(link.events.filter(e=>e.event==='zine_page_view').length,2);
 assert(link.events.some(e=>e.event==='zine_open'&&e.entry_section_id==='kartiko-jajan-pasar'&&e.entry_type==='page'&&e.entry_link_id==='page-13'));
 assert(!link.win.dataLayer && link.head.children.length===0);
 const ga=await harness(true,'?section=bubur-ikan&utm_source=qr&utm_medium=print&utm_campaign=pasar_atom&utm_content=qr_bubur&ga_debug=1&unrelated=omit-me','G-TEST123');
 assert.deepEqual(ga.pages(),[14,15]);
 const calls=()=>ga.win.dataLayer.map(a=>Array.from(a));
 const event=(name)=>calls().filter(a=>a[0]==='event'&&a[1]===name).map(a=>a[2]);
 assert.equal(ga.head.children.length,1);
 assert.equal(calls().filter(a=>a[0]==='config').length,1);
 assert.equal(event('page_view').length,1);
 assert.equal(event('zine_open').length,1);
 assert.equal(event('zine_open')[0].entry_page,15);
 assert.equal(event('zine_open')[0].entry_section_id,'bubur-ikan');
 assert.equal(event('zine_open')[0].entry_type,'section');
 assert.equal(event('zine_open')[0].entry_link_id,'qr_bubur');
 assert.equal(event('zine_open')[0].entry_source,'qr');
 assert.equal(event('zine_open')[0].debug_mode,true);
 assert.equal(event('zine_open')[0].send_to,'G-TEST123');
 assert(!event('zine_open')[0].page_location.includes('unrelated'));
 assert.equal(event('zine_page_view').length,2);
 assert.deepEqual(event('zine_page_view').map(e=>new URL(e.page_location).searchParams.get('page')),['14','15']);
 await ga.action('next').click();
 assert.equal(event('page_view').length,1);
 assert.equal(event('zine_open').length,1);
 assert.equal(event('zine_page_view').length,4);
 assert(event('zine_page_view').every(e=>e.entry_page===15&&e.entry_link_id==='qr_bubur'));
 let m=await harness(false,'?section=bubur-ikan');assert.deepEqual(m.pages(),[15]);assert.equal(m.location.search,'?page=15');await m.action('next').click();assert.deepEqual(m.pages(),[16]);await m.action('zoom-in').click();assert.equal(m.el('[data-zoom-label]').textContent,'125%');
 await m.action('contents').click();assert(m.el('[data-contents-dialog]').open);
 const end=await harness(false,'?page=32');assert.deepEqual(end.pages(),[32]);assert(end.action('next').disabled);
 console.log('Logic checks passed: cover, desktop spread next/back, exact page link, QR attribution, page-view events, chapter link, mobile navigation, zoom, contents, end boundary, GA4 event queue, entry-link attribution, exact sheet URL, debug mode, no extra standard page_view.');
})().catch(e=>{console.error(e);process.exit(1)});
