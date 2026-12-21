var C="jt-v10",A=["./","index.html","config.js","manifest.webmanifest","oauth.html","icons/icon-192.png","icons/icon-512.png"];
/* Une seule copie de chaque fichier : la clé de cache ignore les paramètres (?ota=…), sinon chaque mise à jour empile une nouvelle copie de index.html. */
function key(req){var u=new URL(req.url);return new Request(u.origin+u.pathname)}
function purge(){
  return caches.keys().then(function(k){
    return Promise.all(k.filter(function(x){return x!==C}).map(function(x){return caches.delete(x)}));
  }).then(function(){
    return caches.open(C).then(function(c){
      return c.keys().then(function(ks){
        return Promise.all(ks.map(function(r){
          var u=new URL(r.url);
          if(u.search)return c.delete(r,{ignoreSearch:false});
        }));
      });
    });
  });
}
self.addEventListener("install",function(e){
  e.waitUntil(caches.open(C).then(function(c){return c.addAll(A)}));
  self.skipWaiting();
});
self.addEventListener("activate",function(e){
  e.waitUntil(purge());
  self.clients.claim();
});
self.addEventListener("message",function(e){
  if(e.data==="SKIP_WAITING")self.skipWaiting();
  if(e.data==="CLEAR_CACHE"){
    e.waitUntil(caches.keys().then(function(k){return Promise.all(k.filter(function(x){return x.indexOf("jt-")===0}).map(function(x){return caches.delete(x)}))}));
  }
});
self.addEventListener("fetch",function(e){
  var u=new URL(e.request.url);
  if(e.request.method!=="GET"||u.origin!==location.origin)return;
  if(u.pathname.endsWith("/version.json")||u.pathname==="version.json"){
    e.respondWith(fetch(e.request,{cache:"no-store"}));
    return;
  }
  var k=key(e.request);
  e.respondWith(
    fetch(e.request,{cache:"no-cache"}).then(function(r){
      if(r&&r.ok){var cp=r.clone();caches.open(C).then(function(c){c.put(k,cp)});}
      return r;
    }).catch(function(){return caches.match(k)})
  );
});
