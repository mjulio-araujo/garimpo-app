// Service worker do Garimpo.
// 1. Recebe o "Compartilhar" do Android (POST em ./compartilhar), guarda o que veio e abre a tela Salvar.
// 2. Guarda uma cópia das páginas do app para abrir mais rápido e sem rede.

const CACHE = "garimpo-v1";
const BANCO = "garimpo-compartilhado";

function abrirBanco() {
  return new Promise((ok, falha) => {
    const req = indexedDB.open(BANCO, 1);
    req.onupgradeneeded = () => req.result.createObjectStore("itens");
    req.onsuccess = () => ok(req.result);
    req.onerror = () => falha(req.error);
  });
}

async function guardar(valor) {
  const db = await abrirBanco();
  await new Promise((ok, falha) => {
    const tx = db.transaction("itens", "readwrite");
    tx.objectStore("itens").put(valor, "ultimo");
    tx.oncomplete = ok;
    tx.onerror = () => falha(tx.error);
  });
  db.close();
}

async function receberCompartilhamento(request) {
  try {
    const dados = await request.formData();
    const arquivos = dados.getAll("imagens").filter((f) => f && typeof f !== "string" && f.size > 0);
    await guardar({
      title: dados.get("title") || "",
      text: dados.get("text") || "",
      url: dados.get("url") || "",
      arquivos,
      em: Date.now(),
    });
  } catch (e) {
    console.error("compartilhar", e);
  }
  return Response.redirect(new URL("./#/salvar?compartilhado=1", self.registration.scope).href, 303);
}

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));

self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (e.request.method === "POST" && url.pathname.endsWith("/compartilhar")) {
    e.respondWith(receberCompartilhamento(e.request));
    return;
  }
  // Só arquivos do próprio app; a Supabase e outros sites passam direto.
  if (e.request.method !== "GET" || url.origin !== self.location.origin) return;
  e.respondWith(
    fetch(e.request)
      .then((r) => {
        if (r.ok) {
          const copia = r.clone();
          caches.open(CACHE).then((c) => c.put(e.request, copia));
        }
        return r;
      })
      .catch(() =>
        caches.match(e.request).then((r) => r || caches.match(new URL("./", self.registration.scope).href))
      ),
  );
});

// 3. Avisos: uma ideia que nasceu do que você guardou (raro, no máximo 2 por semana).
self.addEventListener("push", (e) => {
  let aviso = { titulo: "Garimpo", corpo: "", caminho: "#/ideias", tag: "garimpo" };
  try {
    aviso = { ...aviso, ...e.data.json() };
  } catch { /* aviso sem dados */ }
  e.waitUntil(self.registration.showNotification(aviso.titulo, {
    body: aviso.corpo,
    tag: aviso.tag,
    icon: new URL("./icones/icone-192.png", self.registration.scope).href,
    data: { caminho: aviso.caminho },
    actions: [{ action: "ver", title: "Ver a ideia" }, { action: "depois", title: "Depois" }],
  }));
});

self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  if (e.action === "depois") return;
  const alvo = new URL(`./${e.notification.data?.caminho ?? "#/ideias"}`, self.registration.scope).href;
  e.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((abertas) => {
      for (const c of abertas) {
        if (c.url.startsWith(self.registration.scope)) {
          c.navigate(alvo);
          return c.focus();
        }
      }
      return self.clients.openWindow(alvo);
    }),
  );
});
