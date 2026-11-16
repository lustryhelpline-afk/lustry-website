const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const http = require('node:http');
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');
const { createHash } = require('node:crypto');
const conceptCollections={
 tshirts:['rn-cotton','rn-dry','rn-eco','rn-ultra','polo-dry','polo-eco','polo-ultra','polo-men','polo-emb','os-tee','rn-ivory-combed','rn-sage-bio','rn-rust-matty','rn-sky-interlock','rn-wine-pc','rn-charcoal-heavy','polo-teal-pique','polo-burgundy-pc','polo-royal-double','polo-white-tipped','polo-dustypink-pique','os-stone-heavy','os-lilac-bio','os-olive-interlock','os-black-drop','os-coral-pc','df-cobalt-knit','df-forest-dotnet','df-orange-performance','df-white-sarina'],
 hoodies:['hd-custom','hd-eco','hd-emb','sw-crew','jk-eco','jk-embeco','hd-ultra','jk-high','hd-black-fleece','hd-wine-fleece','hd-mustard-fleece','hd-sage-terry','hd-teal-brushed','hd-lavender-blend','hd-royal-fleece','hd-ivory-terry','hd-sunshine-tiedye','hd-coral-tiedye','hz-purple-washed','hz-black-fleece','hz-ash-brushed','hz-navy-blend','hz-forest-terry','hz-stone-fleece','sw-charcoal-brushed','sw-dustyblue-blend','sw-rust-terry','sw-plum-fleece','sw-olive-terry','sw-offwhite-brushed'],
 jerseys:['js-v1','js-v2','js-polo','js-rn'],
 accessories:['cap','rainsuit','raincoat','umb-fold','umb-long'],
 gifts:['sipper','photoprint','frame'],
 print:['vcard','vcard-shape','booklet','sticker','label','mailer']
};
const conceptIds=Object.values(conceptCollections).flat();
const conceptPath=id=>'assets/products/'+id+'.webp';
const newApparelIds=[...conceptCollections.tshirts.slice(10),...conceptCollections.hoodies.slice(8)];
let BASE = process.env.LUSTRY_TEST_BASE;
let server;
async function startLocalServer() {
 if (BASE) return;
 const directory=path.resolve(__dirname,'../dist');
 if(!fs.existsSync(path.join(directory,'index.html')))throw Error('Missing dist/index.html. Run npm run build:preview before browser tests.');
 const types={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.svg':'image/svg+xml','.png':'image/png','.jpg':'image/jpeg','.jpeg':'image/jpeg','.webp':'image/webp','.txt':'text/plain; charset=utf-8','.xml':'application/xml'};
 server=http.createServer(async(request,response)=>{
  try {
   const pathname=decodeURIComponent(new URL(request.url,'http://localhost').pathname);
   const filename=path.resolve(directory,'.'+(pathname.endsWith('/')?pathname+'index.html':pathname));
   if(!filename.startsWith(directory+path.sep)){response.writeHead(403);response.end();return;}
   try {const data=await fsp.readFile(filename);response.writeHead(200,{'Content-Type':types[path.extname(filename)]||'application/octet-stream'});response.end(data);}
   catch {const missing=await fsp.readFile(path.join(directory,'404.html'));if(!response.headersSent){response.writeHead(404,{'Content-Type':'text/html; charset=utf-8'});response.end(missing);}}
  }catch {if(!response.headersSent&&!response.destroyed){response.writeHead(500);response.end();}else if(!response.destroyed)response.destroy();}
 });
 await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve)});
 BASE='http://127.0.0.1:'+server.address().port;
}
const results = [];
let browser;
async function fixture(options={}) {
 const context = await browser.newContext({ viewport:{width:1440,height:1000}, serviceWorkers:'block' });
 const page = await context.newPage();
 page.setDefaultTimeout(12000);page.setDefaultNavigationTimeout(15000);
 const state = { prices:[{product_type:'T-shirts',fabric:'Cotton',gsm:'180',base_price:100,branding_cost:10}], priceStatus:200,
  order:{status:201,body:{success:true,reference:'LOCAL-MOCK-ONLY',estimatedTotal:2500,discountPercent:0}},
  callback:{status:201,body:{success:true,reference:'CALLBACK-MOCK-ONLY'}}, requests:[], errors:[], ...options };
 page.on('pageerror',error=>state.errors.push(error.message));
 await page.route('**/*', async route=>{
  const request=route.request(), url=new URL(request.url());
  if(url.origin === new URL(BASE).origin) return route.continue();
  if(url.hostname.endsWith('.supabase.co')) {
   state.requests.push({url:request.url(),method:request.method(),body:request.postDataJSON?.()});
   if(url.pathname==='/rest/v1/product_prices')return route.fulfill({status:state.priceStatus,json:state.prices});
   if(url.pathname.endsWith('/submit-order'))return route.fulfill({status:state.order.status,json:state.order.body});
   if(url.pathname.endsWith('/callback-request')){if(state.callbackGate)await state.callbackGate;return route.fulfill({status:state.callback.status,json:state.callback.body});}
   return route.fulfill({status:503,json:{error:'Mocked unavailable optional service'}});
  }
  // All external requests are blocked. These tests never reach a live backend.
  return route.abort('blockedbyclient');
 });
 return {context,page,state};
}
async function run(name,fn) {
 let f;
 try { f=await fixture();await fn(f);assert.deepEqual(f.state.errors,[],'uncaught browser error');results.push({test:name,status:'PASS'}); }
 catch(e) {results.push({test:name,status:'FAIL',error:e.message});}
 finally {if(f)await f.context.close();}
 console.log(JSON.stringify(results.at(-1)));
}
async function gotoPricing(page) {
 const [response]=await Promise.all([page.waitForResponse(r=>r.url().includes('/rest/v1/product_prices?')),page.goto(BASE+'/custom.html')]);
 await response.finished();
 await page.evaluate(()=>new Promise(requestAnimationFrame));
}
async function fillEnquiry(page) {
 await page.locator('#custom-form [name=name]').fill('Local Mock Test');
 await page.locator('#custom-form [name=email]').fill('mock-only@example.com');
 await page.locator('#q-consent').check();
}
(async()=>{
 await startLocalServer();
 const executablePath=process.env.LUSTRY_CHROMIUM_PATH||['/usr/bin/chromium','/usr/bin/chromium-browser'].find(file=>fs.existsSync(file));
 browser=await chromium.launch({...(executablePath?{executablePath}:{}),headless:true,args:['--no-sandbox']});
 await run('mobile storefront balances visual categories, campaigns and visible product photography',async({page})=>{
  for(const width of [320,390]){
   await page.setViewportSize({width,height:780});await page.goto(BASE+'/index.html');
   const categories=page.getByRole('navigation',{name:'Product categories'});
   assert.equal(await categories.locator('[data-home-cat]').count(),8);
   assert.equal(await categories.locator('[data-home-cat="tshirts"]').isVisible(),true);
   const header=await page.locator('#site-header').boundingBox();assert.ok(header.height<=130,'compact header on '+width);
   const tiles=page.locator('.c-category-tile');assert.equal(await tiles.count(),4);
   const tileBounds=await tiles.last().boundingBox();assert.ok(tileBounds.y+tileBounds.height<400,'category shortcuts are near the top on '+width);
   assert.equal(await page.locator('.c-campaigns').isVisible(),true);
   const first=await page.locator('#featured-grid .product-photo').first().boundingBox();
   assert.ok(first.y<650&&first.y+Math.min(first.height,120)<780,'first product photography is visible without scrolling on '+width);
   const photos=page.locator('#featured-grid .product-photo img');
   await photos.first().evaluate(img=>img.decode());
   assert.equal(await photos.first().getAttribute('src'),conceptPath('rn-cotton'),'first card uses its own local product concept');
   assert.match(await photos.first().getAttribute('alt'),/AI-generated concept/i);
   assert.doesNotMatch(await page.locator('#featured-grid .product-card').first().innerText(),/\bAI CONCEPT\b/i,'product image has no visible generated-image badge');
   assert.equal(await photos.first().evaluate(img=>img.naturalWidth>0),true);
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
  }
  for(const width of [768,1024,1100,1440]){
   await page.setViewportSize({width,height:1000});await page.goto(BASE+'/index.html');
   for(const campaign of await page.locator('.c-campaign').all()){
    const card=await campaign.boundingBox(),button=await campaign.locator('.c-button').boundingBox();
    assert.ok(button.x>=card.x&&button.y>=card.y&&button.x+button.width<=card.x+card.width&&button.y+button.height<=card.y+card.height,'campaign action is not clipped at '+width);
   }
  }
 });
 await run('image categories and campaign links lead to the matching product collections',async({page,state})=>{
  await page.goto(BASE+'/index.html');
  const tiles=page.locator('.c-category-tile');assert.equal(await tiles.count(),4);
  const categories=await tiles.evaluateAll(nodes=>nodes.map(a=>new URL(a.href).searchParams.get('cat')));
  assert.deepEqual(categories,['tshirts','hoodies','bags','accessories']);
  await tiles.filter({hasText:'T-Shirts'}).click();await page.waitForLoadState('load');
  assert.equal(new URL(page.url()).searchParams.get('cat'),'tshirts');
  assert.equal(await page.locator('#tshirt-subfilters').isVisible(),true);
  assert.ok(await page.locator('#shop-grid .product-card').count()>=4);
  await page.goto(BASE+'/index.html');await page.locator('.c-campaign-bags').getByRole('link',{name:'Explore bags'}).click();await page.waitForLoadState('load');
  assert.equal(new URL(page.url()).searchParams.get('cat'),'bags');
  assert.equal(await page.locator('#shop-grid .product-card').count(),102);
  assert.equal(state.requests.filter(r=>r.method==='POST').length,0);
 });
 await run('curated apparel and bags remain distinct and discovery returns after clearing a filter',async({page})=>{
  await page.goto(BASE+'/index.html');
  const productCategories=selector=>page.locator(selector+' .product-photo').evaluateAll(links=>links.map(a=>window.LUSTRY_CATALOG.find(p=>p.id===new URL(a.href).searchParams.get('id'))?.cat));
  const apparel=await productCategories('#featured-grid');assert.equal(apparel.length,4);assert.ok(apparel.every(cat=>['tshirts','hoodies'].includes(cat)));
  assert.deepEqual(await productCategories('#bags-edit-grid'),['bags','bags','bags','bags']);
  await page.locator('[data-home-cat="bags"]').click();
  assert.equal(await page.locator('#featured-grid .product-card').count(),102);
  assert.equal(await page.locator('[data-home-discovery]').evaluateAll(nodes=>nodes.every(el=>el.hidden)),true);
  await page.locator('[data-home-cat=""]').click();
  assert.equal(await page.locator('#featured-grid .product-card').count(),4);
  assert.equal(await page.locator('.c-campaigns').isVisible(),true);
  assert.equal(await page.locator('.c-bags-section').isVisible(),true);
  assert.equal(await page.locator('.c-season').isVisible(),true);
  await page.goto(BASE+'/index.html?cat=bags');
  assert.equal(await page.locator('.c-season').isVisible(),false);
  await page.locator('.c-offer-strip').click();
  await page.waitForURL('**/index.html#season-title');await page.waitForLoadState('load');
  assert.equal(new URL(page.url()).searchParams.has('cat'),false);
  assert.equal(await page.locator('.c-season').isVisible(),true,'seasonal link restores its destination when a category filter is active');
  assert.equal(await page.locator('#featured-grid .product-card').count(),4);
 });
 await run('business and Studio cards preserve quotation and local-editor paths',async({page,state})=>{
  await page.goto(BASE+'/index.html');await page.locator('.c-corporate-card').click();await page.waitForLoadState('load');
  assert.equal(await page.locator('#q-category').inputValue(),'merch');
  assert.equal(await page.locator('#q-qty').inputValue(),'25');
  await page.goto(BASE+'/index.html');await page.locator('.c-manufacture-card').click();await page.waitForLoadState('load');
  assert.equal(new URL(page.url()).pathname,new URL(BASE+'/custom.html').pathname);
  assert.equal(await page.locator('#q-qty').getAttribute('min'),'25');
  await page.goto(BASE+'/index.html');await page.locator('.c-studio-card').click();await page.waitForLoadState('load');
  assert.equal(new URL(page.url()).pathname,new URL(BASE+'/design.html').pathname);
  assert.equal(await page.locator('#studio-product').isVisible(),true);
  assert.equal(state.requests.filter(r=>r.method==='POST').length,0,'discovery must not submit enquiries');
 });
 await run('desktop catalogue search is visible and submits the entered query',async({page})=>{
  await page.setViewportSize({width:1440,height:1000});await page.goto(BASE+'/index.html');
  const search=page.locator('.l-search-inline');assert.equal(await search.isVisible(),true);
  await search.locator('#inline-shop-search').fill('cotton');
  await search.getByRole('button',{name:'Submit catalogue search'}).click();
  await page.waitForURL('**/shop.html?q=cotton');await page.waitForLoadState('load');
  assert.equal(await page.locator('#shop-search').inputValue(),'cotton');
  const names=await page.locator('#shop-grid .product-card').allTextContents();
  assert.ok(names.length>0&&names.every(name=>/cotton/i.test(name)));
 });
 await run('home categories and T-shirt subcategories filter in place and survive reload',async({page})=>{
  await page.goto(BASE+'/index.html');
  const count=await page.locator('#featured-grid .product-card').count();assert.ok(count>=4);
  await page.locator('[data-home-cat="bags"]').click();
  assert.equal(await page.locator('#featured-grid .product-card').count(),102);
  assert.equal(await page.locator('#collection-title').innerText(),'Bags & Backpacks');
  assert.equal(new URL(page.url()).pathname,new URL(BASE+'/index.html').pathname);
  assert.equal(new URL(page.url()).searchParams.get('cat'),'bags');
  await page.locator('[data-home-cat="tshirts"]').click();
  assert.equal(await page.locator('#home-style-filters').isVisible(),true);
  await page.locator('[data-home-style="polo"]').click();
  assert.equal(await page.locator('#featured-grid .product-card').count(),10);
  await page.reload();
  assert.equal(await page.locator('[data-home-style="polo"]').getAttribute('aria-pressed'),'true');
  assert.equal(await page.locator('#featured-grid .product-card').count(),10);
  await page.locator('[data-home-style="dryfit"]').click();
  assert.ok((await page.locator('#featured-grid').innerText()).includes('Dry-fit'));
  for(const id of ['df-cobalt-knit','df-forest-dotnet','df-orange-performance','df-white-sarina'])assert.equal(await page.locator('#featured-grid .product-photo[href="product.html?id='+id+'"]').count(),1,'structured Dry-Fit home style '+id);
  await page.goto(BASE+'/index.html?cat=merch');
  assert.equal(await page.locator('#featured-grid .product-card').count(),0);
  await page.getByRole('link',{name:'Build a merchandise brief'}).click();
  await page.waitForLoadState('load');
  assert.equal(new URL(page.url()).searchParams.get('category'),'merch');
  assert.equal(await page.locator('#q-category').inputValue(),'merch');
 });
 await run('compact navigation keeps search, phone, WhatsApp and quick view accessible',async({page})=>{
  await page.setViewportSize({width:390,height:780});await page.goto(BASE+'/index.html');
  await page.getByRole('button',{name:'Open menu',exact:true}).click();
  assert.equal(await page.locator('#l-menu-panel').isVisible(),true);
  assert.equal(await page.locator('#l-menu-panel a[href="tel:+919267373084"]').count(),1);
  assert.equal(await page.locator('#l-menu-panel a[href="https://wa.me/919119076674"]').count(),1);
  await page.keyboard.press('Escape');assert.equal(await page.locator('.l-menu-toggle').getAttribute('aria-expanded'),'false');
  await page.getByRole('button',{name:'Search products',exact:true}).click();
  await page.locator('#top-shop-search').fill('cotton');await page.locator('#top-shop-search').press('Enter');
  await page.waitForURL('**/shop.html?q=cotton');
  assert.equal(await page.locator('#shop-search').inputValue(),'cotton');
  await page.goto(BASE+'/index.html');
  await page.locator('#featured-grid .v7-qv').first().click();
  assert.equal(await page.getByRole('dialog',{name:'Quick view',exact:true}).isVisible(),true);
  await page.locator('.v7-x').click();
  await page.locator('[data-open-bulk-popup]').click();
  assert.equal(await page.locator('.v8-act a[href="tel:+919267373084"]').count(),1);
 });
 await run('browsing stays uninterrupted and FAQ support opens only on request',async({page})=>{
  await page.clock.install();await page.goto(BASE+'/index.html');await page.clock.runFor(25000);
  assert.equal(await page.locator('dialog[open]').count(),0);
  assert.equal(await page.locator('.v7-mbar,.v7-fab,.v7-top,.v8-open').count(),0);
  assert.equal(await page.locator('#v8-chat-window').getAttribute('aria-hidden'),'true');
  const trigger=page.locator('[data-open-lustry-chat]');await trigger.click();
  assert.equal(await trigger.getAttribute('aria-expanded'),'true');
  await page.getByRole('button',{name:'Minimum order?',exact:true}).click();
  await page.waitForFunction(()=>document.querySelector('#v8m').textContent.includes('25 pieces'));
  assert.ok((await page.locator('#v8s').innerText()).includes('Quick answers'));
  await page.getByRole('button',{name:'Close chat',exact:true}).click();
  assert.equal(await trigger.getAttribute('aria-expanded'),'false');
  assert.equal(await trigger.evaluate(el=>document.activeElement===el),true);
  for(const viewport of [{width:320,height:480},{width:1280,height:560}]){
   await page.setViewportSize(viewport);await trigger.click();
   const close=page.getByRole('button',{name:'Close chat',exact:true}),bounds=await close.boundingBox();
   assert.ok(bounds.x>=0&&bounds.y>=0&&bounds.x+bounds.width<=viewport.width&&bounds.y+bounds.height<=viewport.height,'FAQ close remains in viewport '+viewport.width);
   await close.click();assert.equal(await trigger.getAttribute('aria-expanded'),'false');
  }
 });
 await run('seasonal promotion uses approved bulk tiers and honours reduced motion',async({page})=>{
  await page.emulateMedia({reducedMotion:'reduce'});await page.goto(BASE+'/index.html');
  const offer=await page.locator('.l-season-offer').innerText();
  for(const text of ['100–199','200–499','500+','5%','20%','25%','final quotation'])assert.ok(offer.includes(text),'missing bulk term '+text);
  const catalogueNote=await page.locator('.l-catalogue-note').innerText();
  assert.match(catalogueNote,/indicative/i);assert.match(catalogueNote,/confirm/i);assert.match(catalogueNote,/Lustry/i);
  assert.equal(await page.locator('.c-campaign-apparel').evaluate(el=>getComputedStyle(el,'::before').animationName),'none');
  assert.equal(await page.locator('.c-season').evaluate(el=>getComputedStyle(el,'::before').animationName),'none');
 });
 await run('shop uses the shared category navigation with persistent URL and selected state',async({page})=>{
  await page.setViewportSize({width:390,height:780});await page.goto(BASE+'/shop.html');
  const categories=page.getByRole('navigation',{name:'Product categories'});
  assert.equal(await categories.locator('[data-cat]').count(),8);
  await categories.locator('[data-cat="bags"]').click();
  assert.equal(new URL(page.url()).searchParams.get('cat'),'bags');
  assert.equal(await page.locator('#shop-grid .product-card').count(),102);
  assert.equal(await categories.locator('[data-cat="bags"]').getAttribute('aria-current'),'true');
  assert.equal(await categories.locator('[aria-current]').count(),1);
  await categories.locator('[data-cat="tshirts"]').click();
  assert.equal(await page.locator('#tshirt-subfilters').isVisible(),true);
  await page.locator('[data-style="polo"]').click();
  assert.equal(new URL(page.url()).searchParams.get('style'),'polo');
  assert.equal(await page.locator('#shop-grid .product-card').count(),10);
  await page.reload();
  assert.equal(await categories.locator('[data-cat="tshirts"]').getAttribute('aria-current'),'true');
  assert.equal(await page.locator('[data-style="polo"]').getAttribute('aria-pressed'),'true');
  assert.equal(await page.locator('#shop-grid .product-card').count(),10);
  await categories.locator('[data-cat=""]').click();
  assert.equal(new URL(page.url()).searchParams.has('cat'),false);
  assert.equal(new URL(page.url()).searchParams.has('style'),false);
  assert.equal(await page.locator('#tshirt-subfilters').isVisible(),false);
  assert.equal(await categories.locator('[data-cat=""]').getAttribute('aria-current'),'true');
  assert.ok(await page.locator('#shop-grid .product-card').count()>2);
 });
 await run('category and subcategory filters',async({page})=>{
  await page.goto(BASE+'/shop.html?cat=tshirts');
  const all=await page.locator('.product-card').count();assert.ok(all>=4);
  await page.locator('[data-style=polo]').click();assert.ok(await page.locator('.product-card').count()>=1);assert.ok(await page.locator('.product-card').count()<all);
  await page.locator('[data-style=dryfit]').click();assert.ok(await page.locator('.product-card').count()>=1);
  for(const id of ['df-cobalt-knit','df-forest-dotnet','df-orange-performance','df-white-sarina'])assert.equal(await page.locator('#shop-grid .product-photo[href="product.html?id='+id+'"]').count(),1,'structured Dry-Fit shop style '+id);
  await page.locator('#shop-search').fill('no-match-<img src=x onerror=alert(1)>');
  assert.equal(await page.locator('.product-card').count(),0);
  assert.ok(await page.locator('#shop-grid').innerText().then(t=>t.includes('No matches')));
 });
 await run('new category filters expose their complete uploaded collections on home and shop',async({page})=>{
  const expected={tshirts:30,hoodies:30,jerseys:4,bags:102,accessories:5,gifts:3,print:6};
  for(const [route,grid,attribute]of [['/index.html','#featured-grid','data-home-cat'],['/shop.html','#shop-grid','data-cat']]){
   await page.goto(BASE+route);
   for(const [category,count]of Object.entries(expected)){
    await page.locator('['+attribute+'="'+category+'"]').click();
    assert.equal(await page.locator(grid+' .product-card').count(),count,route+' complete '+category);
    const ids=await page.locator(grid+' .product-photo').evaluateAll(nodes=>nodes.map(a=>new URL(a.href).searchParams.get('id')));
    assert.equal(new Set(ids).size,count,'no duplicate product links');
    if(conceptCollections[category]){
     assert.deepEqual([...ids].sort(),[...conceptCollections[category]].sort(),route+' product identities in '+category);
     const images=await page.locator(grid+' .product-card').evaluateAll(cards=>cards.map(card=>{
      const link=card.querySelector('.product-photo'),img=link.querySelector('img');
      return {id:new URL(link.href).searchParams.get('id'),src:img.getAttribute('src'),alt:img.alt,ai:img.classList.contains('ai-product-image'),fit:getComputedStyle(img).objectFit,text:card.innerText};
     }));
     for(const image of images){
      assert.equal(image.src,conceptPath(image.id),route+' individual '+image.id+' image mapping');
      assert.match(image.alt,/AI-generated concept image/i,route+' honest image alt for '+image.id);
      assert.doesNotMatch(image.text,/\bAI CONCEPT\b/i,route+' no visible generated-image badge for '+image.id);
      assert.equal(image.ai,true);assert.equal(image.fit,'contain',route+' entire product is visible for '+image.id);
     }
    }
    if(category==='bags')for(const id of ['bag-001','bag-050','bag-101','tote'])assert.ok(ids.includes(id),'missing '+id);
    assert.ok(!ids.includes('rn-sarina')&&!ids.includes('bag-nw'),'legacy references stay out of new browsing');
   }
  }
 });
 await run('uploaded bag photography is included in the public build and product detail',async({page})=>{
  const responses=await Promise.all(Array.from({length:101},(_,i)=>page.request.get(BASE+'/assets/bags/bag-'+String(i+1).padStart(3,'0')+'.jpg')));
  for(let i=0;i<responses.length;i++){
   const response=responses[i];assert.equal(response.status(),200,'bag photo '+(i+1));
   assert.ok(response.headers()['content-type'].startsWith('image/jpeg'));
   const bytes=await response.body();assert.ok(bytes.length>512);assert.equal(bytes[0],255);assert.equal(bytes[1],216);
  }
  await page.goto(BASE+'/product.html?id=bag-101');
  assert.ok((await page.locator('#product-detail h1').innerText()).includes('101'));
  const image=page.locator('#product-detail .detail-image img');await image.evaluate(img=>img.decode());
  assert.ok((await image.getAttribute('src')).endsWith('/bag-101.jpg'));
  assert.equal(await image.evaluate(img=>img.naturalWidth>0),true);
 });
 await run('all 180 visible products have distinct delivered image paths and bytes',async({page})=>{
  await page.goto(BASE+'/shop.html');
  const images=await page.locator('#shop-grid .product-photo').evaluateAll(links=>links.map(link=>({id:new URL(link.href).searchParams.get('id'),src:link.querySelector('img').getAttribute('src')})));
  assert.equal(images.length,180,'complete visible catalogue');
  assert.equal(new Set(images.map(image=>image.id)).size,180);
  assert.equal(new Set(images.map(image=>image.src)).size,180,'a different product must never reuse the same image path');
  assert.deepEqual(images.filter(image=>conceptIds.includes(image.id)).map(image=>image.id).sort(),[...conceptIds].sort());
  const hashes=new Map();
  for(let offset=0;offset<images.length;offset+=12){
   const batch=images.slice(offset,offset+12);
   const delivered=await Promise.all(batch.map(async image=>{
    const response=await page.request.get(BASE+'/'+image.src);assert.equal(response.status(),200,'public image '+image.id);
    assert.match(response.headers()['content-type'],/^image\//,'image MIME for '+image.id);
    const bytes=await response.body();assert.ok(bytes.length>512,'nonempty product image '+image.id);
    if(conceptIds.includes(image.id)){
     assert.equal(image.src,conceptPath(image.id));
     assert.match(response.headers()['content-type'],/^image\/webp/);
     assert.equal(bytes.toString('ascii',0,4),'RIFF');assert.equal(bytes.toString('ascii',8,12),'WEBP');
    }
    return {id:image.id,hash:createHash('sha256').update(bytes).digest('hex')};
   }));
   for(const image of delivered){assert.ok(!hashes.has(image.hash),'image bytes repeated between '+image.id+' and '+hashes.get(image.hash));hashes.set(image.hash,image.id);}
  }
  assert.equal(hashes.size,180,'unique artwork across the complete catalogue');
  const dimensions=await page.evaluate(async paths=>Promise.all(paths.map(async src=>{const image=new Image();image.src=src;await image.decode();return {src,width:image.naturalWidth,height:image.naturalHeight};})),conceptIds.map(conceptPath));
  for(const image of dimensions)assert.ok(image.width>=480&&image.height>=480,'adequate decodable resolution for '+image.src);
 });
 await run('every generated product detail uses its own honest concept preview',async({page})=>{
  for(const id of conceptIds){
   await page.goto(BASE+'/product.html?id='+encodeURIComponent(id));
   const image=page.locator('#product-detail .detail-image img');
   assert.equal(await image.getAttribute('src'),conceptPath(id),'detail image '+id);
   assert.match(await image.getAttribute('alt'),/AI-generated concept image/i);
   assert.equal(await image.evaluate(img=>getComputedStyle(img).objectFit),'contain','complete detail product '+id);
   assert.doesNotMatch(await page.locator('#product-detail').innerText(),/\bAI CONCEPT\b/i,'detail has no visible generated-image badge for '+id);
   assert.match(await page.locator('#product-detail .notice').innerText(),/AI-generated concept.*not a verified production photograph/i,'honest detail disclosure '+id);
   assert.match(await page.locator('.detail-price').innerText(),/demo|not final|request price/i,'unconfirmed pricing '+id);
   assert.ok(!/\bin stock\b|same[- ]day delivery/i.test(await page.locator('#product-detail').innerText()),'no invented fulfilment '+id);
  }
 });
 await run('quick view keeps all 78 product concepts distinct without image badges',async({page})=>{
  const dialog=page.getByRole('dialog',{name:'Quick view',exact:true});
  for(const [category,ids]of Object.entries(conceptCollections)){
   await page.goto(BASE+'/shop.html?cat='+category);
   for(const id of ids){
    const card=page.locator('#shop-grid .product-card').filter({has:page.locator('.product-photo[href="product.html?id='+id+'"]')});
    await card.locator('.v7-qv').click();
    assert.equal(await dialog.isVisible(),true);
    assert.equal(await dialog.locator('img').getAttribute('src'),conceptPath(id),'quick view image '+id);
    assert.match(await dialog.locator('img').getAttribute('alt'),/AI-generated concept image/i);
    const text=await dialog.innerText();
    assert.doesNotMatch(text,/\bAI CONCEPT\b/i,'quick view has no visible generated-image badge for '+id);
    assert.match(text,/AI-generated concept, not a verified production photograph/i);
    assert.match(text,/demo reference|enquire for price/i);
    assert.ok(!/\bin stock\b|same[- ]day delivery/i.test(text),'no invented quick view fulfilment '+id);
    await dialog.getByRole('button',{name:'Close',exact:true}).click();
   }
  }
 });
 await run('unconfirmed stock, delivery and prices are not published as verified offers',async({page})=>{
  for(const route of ['/index.html','/shop.html?cat=bags','/product.html?id=rn-cotton']){
   await page.goto(BASE+route);
   const body=await page.locator('body').innerText();
   assert.ok(!/\b[13][- ]day delivery\b|1 day on T-shirts|in stock/i.test(body),'unverified claim in '+route);
   const schema=(await page.locator('script[type="application/ld+json"]').allTextContents()).join(' ');
   assert.ok(!/schema\.org\/InStock|"@type"\s*:\s*"Offer"/.test(schema),'unverified structured offer in '+route);
   if(route.includes('product.html'))assert.match(await page.locator('.detail-price').innerText(),/demo|indicative|not final/i);
   else assert.match(await page.locator('.product-card').first().innerText(),/demo|indicative|reference/i);
  }
  assert.equal((await page.request.get(BASE+'/google-merchant-feed.tsv')).status(),404,'unverified merchant feed stays unpublished');
 });
 await run('legacy links remain usable while Oversized remains a current T-shirt style',async({page})=>{
  await page.goto(BASE+'/product.html?id=rn-sarina');
  assert.ok((await page.locator('#product-detail h1').innerText()).includes('Essential'));
  assert.equal(await page.locator('#product-qty').getAttribute('min'),'1');
  await page.goto(BASE+'/shop.html?cat=tshirts');
  assert.equal(await page.locator('#shop-grid .product-photo[href*="rn-sarina"]').count(),0);
  await page.locator('[data-style="oversized"]').click();
  assert.equal(await page.locator('#shop-grid .product-photo[href*="os-tee"]').count(),1);
  await page.evaluate(()=>localStorage.setItem('lustry_demo_cart_v3',JSON.stringify([{id:'rn-sarina',color:'Ivory',size:'M',quantity:1},{id:'polo-dry',color:'Forest',size:'M',quantity:1}])));
  await page.goto(BASE+'/cart.html');
  assert.equal(await page.locator('.cart-row').count(),1,'compatible legacy selection survives the catalogue update');
  assert.match(await page.locator('#catalogue-cart-notice').innerText(),/updated catalogue.*omitted/i);
 });
 await run('new apparel White swatches and pack quantities use the correct unit',async({page})=>{
  await page.goto(BASE+'/product.html?id=rn-cotton');
  const white=page.locator('[data-colour="White"]');
  assert.equal(await white.locator('span').evaluate(el=>getComputedStyle(el).backgroundColor),'rgb(255, 255, 255)');
  await page.locator('#product-qty').fill('2');await white.click();assert.equal(await page.locator('#product-qty').inputValue(),'2');
  await page.goto(BASE+'/product.html?id=js-v1');
  assert.match(await page.locator('.detail-price').innerText(),/per set of 11 pieces/i);
  assert.equal(await page.locator('#product-qty').getAttribute('min'),'1');
  assert.match(await page.locator('#product-detail').innerText(),/(?:set|pack)[^\n]{0,25}11|11[^\n]{0,25}(?:set|pack|pieces)/i);
  await page.locator('#product-qty').fill('2');await page.locator('#add-demo-cart').click();await page.goto(BASE+'/cart.html');
  const text=await page.locator('.cart-row .product-price').innerText();
  assert.equal(Number(text.match(/₹\s*([\d,]+)/)[1].replaceAll(',','')),15652,'two packs multiply the pack price once');
  assert.equal(await page.getByRole('button',{name:'Checkout not yet available'}).isDisabled(),true);
 });
 await run('new catalogue enquiries keep their reference and correct backend category',async({page,state})=>{
  for(const [id,category,quantity]of [['js-v1','merch',33],['cap','merch',25],['jk-eco','merch',25],['sipper','merch',25],['vcard','merch',100],['bag-001','bags',25]]){
   await page.goto(BASE+'/custom.html?product='+id);
   assert.equal(await page.locator('#q-category').inputValue(),category,'quotation category '+id);
   assert.equal(Number(await page.locator('#q-qty').inputValue()),quantity,'MOQ/pack quantity '+id);
   const brief=await page.locator('#custom-form [name=design]').inputValue();
   assert.ok(/Catalogue reference/i.test(brief));
   if(id==='sipper'){
    assert.ok(brief.includes('Sublimation Sipper Bottle'));
    await fillEnquiry(page);await page.locator('#custom-submit').click();
    await page.waitForFunction(()=>document.querySelector('#enquiry-response').textContent.includes('LOCAL-MOCK-ONLY'));
    const sent=state.requests.filter(r=>r.url.includes('/submit-order')).at(-1);
    assert.equal(sent.body.order.product,'merch');assert.ok(sent.body.order.design.includes('Sublimation Sipper Bottle'));
   }
  }
 });
 await run('new apparel remains quote-only and distinct requested colours render accurately',async({page})=>{
  await page.goto(BASE+'/shop.html');
  const products=await page.evaluate(ids=>ids.map(id=>window.LUSTRY_CATALOG.find(p=>p.id===id)),newApparelIds);
  assert.equal(products.length,42);
  assert.equal(new Set(products.map(p=>[p.style,p.fabric,p.gsm,...p.colors].join('|'))).size,42,'each new colour/style/material reference is distinct');
  for(const product of products){
   assert.equal(product.demo_price,null,'no fabricated price '+product.id);
   assert.equal(product.inventory_confirmed,false,'no fabricated stock '+product.id);
   assert.equal(product.specifications_confirmed,false,'fabric/GSM are requested specifications '+product.id);
   assert.equal(product.minq,1,'single-piece reference unit does not become a 25-piece pack '+product.id);
   assert.ok(Number.isInteger(product.gsm)&&product.gsm>=90&&product.gsm<=400,'sensible target GSM '+product.id);
   assert.equal(product.colors.length,1,'each product image depicts its selected colour '+product.id);
   assert.match(product.spec,/GSM target.*requested specification.*confirmed with quotation/i);
  }
  const cards=await page.locator('#shop-grid .product-card').evaluateAll((cards,ids)=>cards.filter(card=>ids.includes(new URL(card.querySelector('.product-photo').href).searchParams.get('id'))).map(card=>card.innerText),newApparelIds);
  assert.equal(cards.length,42);for(const text of cards){assert.match(text,/Request price/i);assert.doesNotMatch(text,/₹|\bAI CONCEPT\b|\bin stock\b/i);}
  for(const [id,colour,rgb]of [['rn-sage-bio','Sage','rgb(167, 182, 155)'],['polo-dustypink-pique','Dusty Pink','rgb(202, 156, 166)'],['os-lilac-bio','Lilac','rgb(178, 161, 201)'],['hz-purple-washed','Washed Purple','rgb(129, 115, 141)'],['hz-ash-brushed','Ash Grey','rgb(169, 173, 176)'],['hd-coral-tiedye','Coral / White','rgb(220, 150, 140)']]){
   await page.goto(BASE+'/product.html?id='+id);
   assert.equal(await page.locator('[data-colour="'+colour+'"] span').evaluate(el=>getComputedStyle(el).backgroundColor),rgb,'actual swatch colour '+id);
   assert.equal(await page.locator('#add-demo-cart').count(),0,'quote-only product cannot be added as a priced retail item '+id);
   assert.match(await page.locator('.detail-price').innerText(),/Request price/i);
   assert.match(await page.locator('#product-quote').innerText(),/Request quotation.*25/i);
   assert.match(await page.locator('#product-detail .notice').innerText(),/fabric, GSM, colour, sizes, price and stock are not confirmed/i);
  }
  await page.evaluate(()=>localStorage.setItem('lustry_demo_cart_v3',JSON.stringify([{id:'rn-sage-bio',color:'Sage',size:'M',quantity:1},{id:'rn-cotton',color:'White',size:'M',quantity:1}])));
  await page.goto(BASE+'/cart.html');
  assert.equal(await page.locator('.cart-row').count(),1,'saved visitor data cannot turn quote-only products into priced cart items');
  assert.match(await page.locator('.cart-row h3').innerText(),/Premium Cotton Round Neck/i);
  assert.equal(await page.getByRole('button',{name:'Checkout not yet available'}).isDisabled(),true);
 });
 await run('fabric colour and GSM filters persist reset and fit narrow layouts',async({page})=>{
  const ids=()=>page.locator('#shop-grid .product-photo').evaluateAll(nodes=>nodes.map(a=>new URL(a.href).searchParams.get('id')));
  await page.goto(BASE+'/shop.html?cat=tshirts');
  await page.locator('#catalogue-filters summary').click();
  await page.locator('#shop-fabric').selectOption('Combed Cotton');
  await page.locator('#shop-color').selectOption('Ivory');
  await page.locator('#shop-gsm').selectOption('180');
  assert.deepEqual(await ids(),['rn-ivory-combed']);
  for(const [key,value]of [['cat','tshirts'],['fabric','Combed Cotton'],['color','Ivory'],['gsm','180']])assert.equal(new URL(page.url()).searchParams.get(key),value);
  assert.match(await page.locator('#result-count').innerText(),/^1 PIECES/);
  await page.reload();
  assert.equal(await page.locator('#catalogue-filters').evaluate(el=>el.open),true);
  assert.equal(await page.locator('#shop-fabric').inputValue(),'Combed Cotton');
  assert.equal(await page.locator('#shop-color').inputValue(),'Ivory');
  assert.equal(await page.locator('#shop-gsm').inputValue(),'180');
  assert.deepEqual(await ids(),['rn-ivory-combed']);
  await page.locator('#shop-search').fill('nonexistent-<img src=x onerror=alert(1)>');
  assert.equal((await ids()).length,0);assert.equal(await page.locator('#shop-grid img[src=x]').count(),0);
  await page.locator('#shop-grid [data-clear-catalogue]').click();
  assert.equal((await ids()).length,30);assert.equal(await page.locator('#shop-search').inputValue(),'');
  for(const key of ['q','fabric','color','gsm','style'])assert.equal(new URL(page.url()).searchParams.has(key),false);
  assert.equal(new URL(page.url()).searchParams.get('cat'),'tshirts','clearing refinements preserves current category');
  await page.locator('#shop-search').fill('Sage');assert.deepEqual(await ids(),['rn-sage-bio'],'colour words are searchable');
  await page.locator('#shop-clear-filters').click();
  await page.locator('#shop-fabric').selectOption('Combed Cotton');await page.locator('#shop-color').selectOption('Ivory');await page.locator('#shop-gsm').selectOption('180');
  await page.locator('[data-cat="hoodies"]').click();
  assert.equal((await ids()).length,30,'category switch clears stale refinements');
  for(const key of ['fabric','color','gsm'])assert.equal(new URL(page.url()).searchParams.has(key),false);
  await page.locator('#shop-search').fill('340 GSM');assert.equal((await ids()).length,7,'target GSM is searchable');
  await page.locator('#shop-clear-filters').click();
  await page.goto(BASE+'/shop.html?cat=tshirts&fabric=unknown&color=unknown&gsm=999');
  assert.equal((await ids()).length,30,'unsupported URL filter values cannot hide the catalogue');
  for(const key of ['fabric','color','gsm'])assert.equal(new URL(page.url()).searchParams.has(key),false);
  for(const width of [320,390]){
   await page.setViewportSize({width,height:780});await page.goto(BASE+'/shop.html?cat=hoodies&fabric=Cotton+Fleece&color=Plum&gsm=340');
   assert.deepEqual(await ids(),['sw-plum-fleece']);
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false,'expanded refinements fit '+width);
   for(const control of ['#shop-fabric','#shop-color','#shop-gsm','#shop-clear-filters']){
    const bounds=await page.locator(control).boundingBox();assert.ok(bounds.x>=0&&bounds.x+bounds.width<=width,'filter control fits '+control+' at '+width);
   }
   await page.locator('#shop-clear-filters').click();assert.equal((await ids()).length,30);
  }
 });
 await run('apparel quotation handoff preserves zip crew fabric GSM colour and manufacturing MOQ',async({page,state})=>{
  for(const [id,category,key,style,fabric,gsm,colour]of [['hz-purple-washed','hoodies','hoodie','Zip-up Hoodie','French Terry','320','Washed Purple'],['sw-plum-fleece','hoodies','hoodie','Crewneck Sweatshirt','Cotton Fleece','340','Plum'],['rn-sage-bio','apparel','tee','Round Neck T-Shirt','Bio-washed Cotton','180','Sage']]){
   await page.goto(BASE+'/product.html?id='+id);
   await page.locator('[data-colour="'+colour+'"]').click();await page.locator('[data-size="L"]').click();
   await page.locator('#product-qty').fill('1');
   const href=await page.locator('#product-quote').getAttribute('href');
   assert.equal(new URL(href,BASE).searchParams.get('color'),colour);assert.equal(new URL(href,BASE).searchParams.get('size'),'L');
   await page.locator('#product-quote').click();await page.waitForLoadState('load');
   assert.equal(await page.locator('#q-category').inputValue(),category);assert.equal(await page.locator('#q-style').inputValue(),style);
   assert.equal(await page.locator('#q-fabric').inputValue(),fabric);assert.equal(await page.locator('#q-gsm').inputValue(),gsm);
   assert.equal(await page.locator('#custom-form [name=color]').inputValue(),colour);
   assert.equal(await page.locator('#q-qty').inputValue(),'25','single-piece catalogue quantity becomes manufacturing MOQ');
   assert.equal(await page.locator('#q-qty').getAttribute('min'),'25');
   const brief=await page.locator('#custom-form [name=design]').inputValue();
   for(const text of [id,style,fabric,colour,'Target GSM: '+gsm,'Preferred size: L'])assert.ok(brief.includes(text),'requested specification survives '+text);
   await fillEnquiry(page);const before=state.requests.filter(r=>r.url.includes('/submit-order')).length;
   await page.locator('#q-qty').fill('24');await page.locator('#custom-submit').click();
   assert.equal(state.requests.filter(r=>r.url.includes('/submit-order')).length,before,'under-MOQ quantity never submits');
   await page.locator('#q-qty').fill('25');await page.locator('#custom-submit').click();
   await page.waitForFunction(()=>document.querySelector('#enquiry-response').textContent.includes('LOCAL-MOCK-ONLY'));
   const sent=state.requests.filter(r=>r.url.includes('/submit-order')).at(-1).body.order;
   assert.equal(sent.product,key);assert.equal(sent.style,style);assert.equal(sent.fabric,fabric);assert.equal(sent.gsm,gsm);assert.equal(sent.color,colour);assert.equal(sent.quantity,25);
   assert.ok(sent.design.includes(id));
  }
 });
 await run('Studio links are restricted to matching T-shirt and bag templates',async({page})=>{
  await page.goto(BASE+'/product.html?id=tote');
  assert.equal(await page.locator('a[href="design.html?product=tote"]').count(),1);
  await page.goto(BASE+'/product.html?id=rn-cotton');
  assert.equal(await page.locator('a[href="design.html?product=tee"]').count(),1);
  await page.goto(BASE+'/product.html?id=bag-001');
  assert.equal(await page.locator('#product-detail a[href^="design.html?product="]').count(),0,'unverified bag type is not assumed to be a backpack');
 });
 await run('malformed cart storage does not crash pages',async({page})=>{
  await page.goto(BASE+'/index.html');
  await page.evaluate(()=>localStorage.setItem('lustry_demo_cart_v3',JSON.stringify([null,{},false,{id:'unknown',quantity:1},{id:'rn-sarina',color:'Ivory',size:'M',quantity:'2'},{id:'rn-sarina',color:'Ivory',size:'L',quantity:999999},{id:'rn-sarina',color:'<img src=x onerror=alert(1)>',size:'M',quantity:1},{id:'rn-sarina',color:'Ivory',size:'S',quantity:true}])));
  await page.goto(BASE+'/cart.html');
  const qty=await page.locator('[data-q]').evaluateAll(nodes=>nodes.map(n=>Number(n.value)));
  assert.ok(qty.every(n=>Number.isInteger(n)&&n>=1&&n<=500),'cart quantities sanitized');
  assert.equal(await page.locator('.cart-row').count(),1,'only the valid numeric quantity survives');
  assert.equal(await page.locator('[data-cart-count]').first().innerText(),'2');
  assert.equal(await page.locator('[data-cart-count]').first().innerText().then(Number).then(Number.isFinite),true);
  assert.equal(await page.locator('#cart-items img[src=x]').count(),0);
 });
 await run('demo cart add/update/remove and disabled checkout',async({page})=>{
  await page.goto(BASE+'/product.html?id=rn-sarina');
  await page.locator('#product-qty').fill('2');await page.locator('#add-demo-cart').click();
  await page.goto(BASE+'/cart.html');assert.equal(await page.locator('.cart-row').count(),1);
  assert.equal(await page.getByRole('button',{name:'Checkout not yet available'}).isDisabled(),true);
  await page.locator('[data-q]').fill('3');await page.locator('[data-q]').press('Tab');
  assert.equal(await page.locator('[data-cart-count]').first().innerText(),'3');
  await page.locator('[data-remove]').click();assert.equal(await page.locator('.cart-row').count(),0);
 });
 await run('product quantity survives colour and size changes',async({page})=>{
  await page.goto(BASE+'/product.html?id=rn-sarina');
  await page.locator('#product-qty').fill('4');
  await page.locator('[data-colour="Ivory"]').click();
  assert.equal(await page.locator('#product-qty').inputValue(),'4');
  await page.locator('[data-size="L"]').click();
  assert.equal(await page.locator('#product-qty').inputValue(),'4');
  assert.equal(await page.locator('[data-colour="Ivory"]').getAttribute('aria-pressed'),'true');
 });
 await run('corporate merchandise uses honest quotation-only path',async({page})=>{
  await page.goto(BASE+'/shop.html?cat=merch');
  assert.equal(await page.locator('.product-card').count(),0);
  await page.getByRole('link',{name:'Build a merchandise brief'}).click();
  await page.waitForLoadState('load');
  assert.equal(await page.locator('#q-category').inputValue(),'merch');
  assert.ok((await page.locator('#q-style').innerText()).includes('Pens'));
 });
 await run('bulk discount boundary estimates',async({page})=>{
  await page.goto(BASE+'/custom.html');await page.waitForFunction(()=>document.querySelector('#sum-estimate').textContent.startsWith('₹'));
  for(const [quantity,discount] of [[25,0],[99,0],[100,5],[199,5],[200,20],[499,20],[500,25]]) {
   await page.locator('#q-qty').fill(String(quantity));
   assert.equal(await page.locator('#sum-discount').innerText(),discount+'%');
   const total=Number((await page.locator('#sum-estimate').innerText()).replace(/[^\d.]/g,''));
   assert.equal(total,Math.round(100*quantity*(1-discount/100)));
  }
 });
 await run('null/empty/negative/invalid public prices are rejected',async({page,state})=>{
  for(const bad of [null,'',-5,'not-a-number']) {
   state.prices=[{base_price:bad,branding_cost:10}];
   await gotoPricing(page);
   assert.ok(!(await page.locator('#sum-estimate').innerText()).startsWith('₹'),'invalid price shown: '+JSON.stringify(bad));
  }
 });
 await run('minimum quantity and consent prevent submissions',async({page,state})=>{
  await page.goto(BASE+'/custom.html');await fillEnquiry(page);
  await page.locator('#q-qty').fill('24');await page.locator('#custom-submit').click();
  assert.equal(state.requests.filter(r=>r.url.includes('/submit-order')).length,0);
  await page.locator('#q-qty').fill('25');await page.locator('#q-consent').uncheck();await page.locator('#custom-submit').click();
  assert.equal(state.requests.filter(r=>r.url.includes('/submit-order')).length,0);
 });
 await run('confirmed enquiry preserves backend payload and reference',async({page,state})=>{
  await page.goto(BASE+'/custom.html');await fillEnquiry(page);await page.locator('#custom-submit').click();
  await page.waitForFunction(()=>document.querySelector('#enquiry-response').textContent.includes('LOCAL-MOCK-ONLY'));
  const sent=state.requests.find(r=>r.url.includes('/submit-order'));assert.ok(sent);assert.equal(sent.body.order.quantity,25);assert.equal(sent.body.order.product,'tee');assert.equal(sent.body.consent,true);
 });
 await run('unconfirmed and error enquiries never claim saved',async({page,state})=>{
  for(const response of [{status:201,body:{success:true}},{status:502,body:{error:'Mock server rejected'}}]) {
   state.order=response;await page.goto(BASE+'/custom.html');await fillEnquiry(page);await page.locator('#custom-submit').click();
   await page.waitForFunction(()=>document.querySelector('#enquiry-response').classList.contains('error'));
   assert.ok((await page.locator('#enquiry-response').innerText()).includes('NOT confirmed'));
   assert.equal(await page.locator('#custom-submit').isEnabled(),true);
  }
 });
 await run('callback form success and failure keep working controls',async({page,state})=>{
  for(const [status,body,ok] of [[201,{success:true,reference:'CALLBACK-MOCK-ONLY'},true],[502,{error:'Mock callback error'},false]]) {
   state.callback={status,body};await page.goto(BASE+'/index.html');await page.locator('[data-open-bulk-popup]').click();
   await page.locator('#v8n').fill('Local Mock Test');await page.locator('#v8p').fill('9119076674');await page.locator('#v8c').check();await page.locator('#v8b').click();
   await page.waitForFunction(()=>/Thank you|could not|couldn.t/i.test(document.querySelector('#v8o').textContent));
   assert.equal(await page.locator('#v8o').evaluate(n=>n.classList.contains('ok')),ok);
   assert.equal(await page.locator('#v8b').isEnabled(),true);
   assert.equal(await page.locator('.v8-act a[href^="tel:"]').count(),1);
  }
 });
 await run('callback validates quantity and prevents duplicate requests',async({page,state})=>{
  await page.goto(BASE+'/index.html');await page.locator('[data-open-bulk-popup]').click();
  await page.locator('#v8n').fill('Local Mock Test');await page.locator('#v8p').fill('9119076674');await page.locator('#v8c').check();
  await page.locator('#v8q').fill('2.5');await page.locator('#v8b').click();
  assert.ok((await page.locator('#v8o').innerText()).includes('whole quantity'));
  assert.equal(state.requests.filter(r=>r.url.includes('/callback-request')).length,0);
  await page.locator('#v8q').fill('25');
  let release;state.callbackGate=new Promise(resolve=>{release=resolve});
  const requested=page.waitForRequest(r=>r.url().includes('/callback-request'));
  await page.evaluate(()=>{const form=document.querySelector('#v8f');form.requestSubmit();form.requestSubmit()});
  await requested;
  assert.equal(await page.locator('#v8b').isDisabled(),true);
  assert.equal(state.requests.filter(r=>r.url.includes('/callback-request')).length,1);
  release();await page.waitForFunction(()=>document.querySelector('#v8o').classList.contains('ok'));
 });
 await run('callback requires saved reference and reuses request ID after an error',async({page,state})=>{
  state.callback={status:201,body:{success:true}};
  await page.goto(BASE+'/index.html');await page.locator('[data-open-bulk-popup]').click();
  await page.locator('#v8n').fill('Local Mock Test');await page.locator('#v8p').fill('9119076674');await page.locator('#v8c').check();
  await page.locator('#v8b').click();await page.waitForFunction(()=>document.querySelector('#v8o').classList.contains('er'));
  assert.equal(await page.locator('#v8o').evaluate(n=>n.classList.contains('ok')),false);
  const first=state.requests.find(r=>r.url.includes('/callback-request')).body.requestId;
  assert.match(first,/^[0-9a-f-]{36}$/);
  const reference='5f6c0302-732d-4ae5-ae76-3ab701536cf9';state.callback={status:201,body:{success:true,reference}};
  await page.locator('#v8b').click();await page.waitForFunction(()=>document.querySelector('#v8o').classList.contains('ok'));
  const requests=state.requests.filter(r=>r.url.includes('/callback-request'));
  assert.equal(requests.length,2);assert.equal(requests[1].body.requestId,first);
  assert.ok((await page.locator('#v8o').innerText()).includes(reference));
 });
 await run('callback changed details get a new request ID',async({page,state})=>{
  state.callback={status:502,body:{error:'Mock save error'}};
  await page.goto(BASE+'/index.html');await page.locator('[data-open-bulk-popup]').click();
  await page.locator('#v8n').fill('Local Mock Test');await page.locator('#v8p').fill('9119076674');await page.locator('#v8c').check();
  await page.locator('#v8b').click();await page.waitForFunction(()=>document.querySelector('#v8o').classList.contains('er'));
  await page.locator('#v8n').fill('Changed Local Mock Test');await page.locator('#v8b').click();
  await page.waitForFunction(()=>document.querySelector('#v8o').classList.contains('er'));
  const requests=state.requests.filter(r=>r.url.includes('/callback-request'));
  assert.equal(requests.length,2);assert.notEqual(requests[0].body.requestId,requests[1].body.requestId);
 });
 await run('callback close remains reachable on short narrow and enlarged layouts',async({page})=>{
  for(const viewport of [{width:320,height:480},{width:1280,height:560}]){
   await page.setViewportSize(viewport);await page.goto(BASE+'/custom.html?source=studio');
   await page.evaluate(()=>document.documentElement.style.fontSize='125%');
   await page.locator('[data-open-bulk-popup]').click();
   await page.locator('.v8-pb').evaluate(el=>el.scrollTop=el.scrollHeight);
   const close=await page.locator('.v8-x2').boundingBox();
   assert.ok(close.y>=0&&close.y+close.height<=viewport.height);assert.ok(close.width>=44&&close.height>=44);
   await page.locator('.v8-x2').click();assert.equal(await page.locator('.v8-pop').evaluate(el=>el.open),false);
  }
 });
 await run('local Studio artwork edits and real quote handoff',async({page,state})=>{
  await page.goto(BASE+'/design.html');
  await page.locator('#studio-product').selectOption('tote');
  await page.locator('#studio-text').fill('TEAM LUSTRY');
  assert.equal(await page.locator('#studio-text-preview').textContent(),'TEAM LUSTRY');
  await page.locator('#studio-logo').setInputFiles({name:'unsafe.svg',mimeType:'image/svg+xml',buffer:Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>')});
  await page.waitForFunction(()=>document.querySelector('#studio-upload-status').textContent.includes('Choose a PNG'));
  const png=Buffer.from(await page.evaluate(()=>{const canvas=document.createElement('canvas');canvas.width=canvas.height=2;return canvas.toDataURL('image/png').split(',')[1]}),'base64');
  await page.locator('#studio-logo').setInputFiles({name:'local-logo.png',mimeType:'image/png',buffer:png});
  await page.waitForFunction(()=>document.querySelector('#studio-upload-status').textContent.includes('No upload has taken place'));
  assert.equal(state.requests.length,0,'editing must not call a remote service');
  await page.locator('#studio-side').selectOption('back');
  const prompt='Canvas bags for our team. '.repeat(25);
  await page.locator('#studio-prompt').fill(prompt);
  await page.getByRole('button',{name:'Continue to quotation'}).click();
  await page.waitForURL('**/custom.html?source=studio');
  await page.waitForLoadState('load');
  assert.equal(await page.locator('#q-category').inputValue(),'bags');
  assert.equal(await page.locator('#q-style').inputValue(),'Cotton Tote Bag');
  const saved=await page.evaluate(()=>sessionStorage.getItem('lustry_studio_brief_v1'));
  assert.ok(saved.includes('local-logo.png'));assert.ok(!saved.includes('data:image'));assert.ok(!saved.includes('blob:'));
  assert.equal(JSON.parse(saved).artworkUploaded,false);
  assert.ok((await page.locator('#custom-form [name=design]').inputValue()).includes(prompt.trim()),'entire permitted prompt survives quotation handoff');
  assert.ok((await page.locator('#studio-brief-notice').innerText()).includes('not attached'));
 });
 await run('Studio metadata transfers safely without an attached artwork claim',async({page})=>{
  await page.goto(BASE+'/index.html');
  await page.evaluate(()=>sessionStorage.setItem('lustry_studio_brief_v1',JSON.stringify({version:1,createdAt:new Date().toISOString(),category:'apparel',style:'Dry-Fit T-Shirt',fabric:'Dry Fit',gsm:'180',color:'Navy',placement:'Front centre',design:'Local concept <img src=x onerror=alert(1)>; no upload.'})));
  await page.goto(BASE+'/custom.html?source=studio');
  assert.equal(await page.locator('#q-style').inputValue(),'Dry-Fit T-Shirt');
  assert.equal(await page.locator('#q-fabric').inputValue(),'Dry Fit');
  assert.equal(await page.locator('#custom-form [name=color]').inputValue(),'Navy');
  assert.ok((await page.locator('#studio-brief-notice').innerText()).includes('not attached'));
  assert.equal(await page.locator('img[src=x]').count(),0);
  assert.ok((await page.locator('#custom-form [name=design]').inputValue()).includes('<img'));
 });
 await run('expired Studio draft does not overwrite enquiry fields',async({page})=>{
  await page.goto(BASE+'/index.html');
  await page.evaluate(()=>sessionStorage.setItem('lustry_studio_brief_v1',JSON.stringify({version:1,createdAt:'2000-01-01T00:00:00Z',category:'apparel',color:'Stale colour'})));
  await page.goto(BASE+'/custom.html?source=studio');
  assert.equal(await page.locator('#studio-brief-notice').count(),0);
  assert.notEqual(await page.locator('#custom-form [name=color]').inputValue(),'Stale colour');
 });
 await run('optional size breakdown must match the requested quantity',async({page,state})=>{
  await page.goto(BASE+'/custom.html');await fillEnquiry(page);
  await page.locator('#custom-form [name=sizes]').fill('S: 10, M: 10');await page.locator('#custom-submit').click();
  assert.equal(state.requests.filter(r=>r.url.includes('/submit-order')).length,0);
  await page.locator('#custom-form [name=sizes]').fill('S: 10, M: 15');await page.locator('#custom-submit').click();
  await page.waitForFunction(()=>document.querySelector('#enquiry-response').textContent.includes('LOCAL-MOCK-ONLY'));
  const sent=state.requests.find(r=>r.url.includes('/submit-order'));
  assert.deepEqual(sent.body.order.sizes,{S:10,M:15});
 });
 await run('key pages fit mobile, tablet and desktop widths',async({page})=>{
  for(const width of [320,390,768,1024,1440]) {
   await page.setViewportSize({width,height:900});
   for(const route of ['/index.html','/shop.html','/custom.html','/product.html?id=rn-sarina','/design.html']) {
    await page.goto(BASE+route);assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false,'overflow '+width+' '+route);
   }
  }
  await page.setViewportSize({width:320,height:900});await page.goto(BASE+'/product.html?id=rn-sarina');
  await page.addStyleTag({content:':root{--sans:"DejaVu Sans",sans-serif!important}'});
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false,'legacy detail fits a wider fallback font at 320px');
 });
 await browser.close();browser=null;if(server){await new Promise(resolve=>server.close(resolve));server=null;}
 console.log(JSON.stringify({passed:results.filter(r=>r.status==='PASS').length,failed:results.filter(r=>r.status==='FAIL').length,results},null,2));
 process.exitCode=results.some(r=>r.status==='FAIL')?1:0;
})().catch(async e=>{console.error(e);if(browser)await browser.close();if(server)await new Promise(resolve=>server.close(resolve));process.exitCode=1});
