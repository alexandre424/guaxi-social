const KEY = "aurora_social_v1";
const ADMIN = "aurora_admin_session_v1";
const SESSION = "aurora_session_v1";
const DEVICE = "aurora_device_key_v1";
const ADMIN_EMAIL = "GUAXINIMADMIN@GMAIL.COM";
const ADMIN_PASS = "XANDAO@020410AA";
const STORY_TTL_MS = 60 * 60 * 1000;
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const now = () => new Date().toISOString();
const uid = () => Math.random().toString(36).slice(2, 10);
const fmt = iso => new Date(iso).toLocaleString("pt-BR", { day:"2-digit", month:"short", hour:"2-digit", minute:"2-digit" });
const esc = (value = "") => String(value).replace(/[&<>"']/g, c => ({ "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;" }[c]));
let applyingRemoteState = false;
let stateSyncTimer = null;

function storyIsActive(story) {
  const createdAt = new Date(story?.createdAt || 0).getTime();
  return Boolean(
    story?.userId &&
    !story.hidden &&
    (story.mediaUrl || story.mediaRef) &&
    Number.isFinite(createdAt) &&
    Date.now() - createdAt <= STORY_TTL_MS
  );
}

function deviceKey() {
  let key = localStorage.getItem(DEVICE);
  if (!key) {
    key = `dev_${uid()}_${Date.now().toString(36)}`;
    localStorage.setItem(DEVICE, key);
  }
  return key;
}
const normalizeData = data => {
  data = data && typeof data === "object" ? data : {};
  data.users = Array.isArray(data.users) ? data.users : [];
  data.posts = Array.isArray(data.posts) ? data.posts : [];
  data.messages = Array.isArray(data.messages) ? data.messages : [];
  data.orders = Array.isArray(data.orders) ? data.orders : [];
  data.reports = Array.isArray(data.reports) ? data.reports : [];
  data.activity = Array.isArray(data.activity) ? data.activity : [];
  data.notifications = Array.isArray(data.notifications) ? data.notifications : [];
  data.stories = Array.isArray(data.stories) ? data.stories : [];
  data.bannedDevices = Array.isArray(data.bannedDevices) ? data.bannedDevices : [];
  data.users.forEach(user => {
    user.followers = Array.isArray(user.followers) ? user.followers : [];
    user.following = Array.isArray(user.following) ? user.following : [];
    user.saved = Array.isArray(user.saved) ? user.saved : [];
    user.photo ||= "";
    user.cover ||= "";
    user.deviceId ||= "";
    user.lastDeviceId ||= "";
    user.createdAt ||= now();
  });
  const activeUser = data.users.find(user => user.id === localStorage.getItem(SESSION) || user.id === sessionStorage.getItem(SESSION));
  if (activeUser) {
    activeUser.deviceId ||= deviceKey();
    activeUser.lastDeviceId = deviceKey();
  }
  data.posts.forEach(post => {
    post.likes = Array.isArray(post.likes) ? post.likes : [];
    post.comments = Array.isArray(post.comments) ? post.comments : [];
    post.mediaType ||= post.type || "image";
    post.mediaUrl ||= post.image || "";
    post.mediaRef ||= "";
    post.fileName ||= "";
    post.createdAt ||= now();
    post.audience ||= post.profileOnly ? "profile" : "public";
    post.mentions = Array.isArray(post.mentions) ? post.mentions : [];
  });
  data.stories.forEach(story => {
    story.mediaUrl ||= "";
    story.mediaRef ||= "";
    story.createdAt ||= now();
    story.hidden = Boolean(story.hidden);
  });
  data.stories = data.stories.filter(storyIsActive);
  data.orders.forEach(order => {
    order.status ||= "pending";
    order.createdAt ||= now();
  });
  return data;
};
const db = () => {
  try {
    return normalizeData(JSON.parse(localStorage.getItem(KEY) || "{}"));
  } catch {
    return normalizeData({});
  }
};
const save = data => {
  localStorage.setItem(KEY, JSON.stringify(data));
  syncNetlifyState(data);
  renderAdmin();
};
const badge = user => user?.verified ? '<span class="badge">&#10003;</span>' : "";
const avatar = user => user?.photo ? `<span class="avatar photo-avatar" style="background-image:url('${esc(user.photo)}')"></span>` : `<span class="avatar">${user?.avatar || "AU"}</span>`;

ensureDatabase();
initNetlifyState();

$("#adminForm").addEventListener("submit", e => {
  e.preventDefault();
  if ($("#adminEmail").value.trim().toUpperCase() === ADMIN_EMAIL && $("#adminPass").value === ADMIN_PASS) {
    sessionStorage.setItem(ADMIN, "ok");
    enter();
  } else alert("Credenciais invalidas.");
});
$("#adminLogout").addEventListener("click", () => { sessionStorage.removeItem(ADMIN); location.reload(); });
$("#adminSearch").addEventListener("input", renderAdmin);
$$("[data-admin-view]").forEach(button => button.addEventListener("click", () => showAdmin(button.dataset.adminView)));
sessionStorage.removeItem(ADMIN);

function ensureDatabase() {
  if (!localStorage.getItem(KEY)) {
    const createdAt = now();
    localStorage.setItem(KEY, JSON.stringify({
      users:[
        { id:"u1", name:"Leodogolf MK4", username:"leodogolf_mk4", email:"luna@aurora.app", pass:"123456", bio:"Golf MK4, garagem e vida baixa.", avatar:"LG", photo:"", verified:true, banned:false, followers:["u2","u3"], following:["u2"], saved:[], unread:0, createdAt },
        { id:"u2", name:"Madara Oficial", username:"madara_uchilha_dev", email:"kai@aurora.app", pass:"123456", bio:"Developer e criador de conteudo.", avatar:"MO", photo:"", verified:false, banned:false, followers:["u1"], following:["u1","u3"], saved:[], unread:0, createdAt },
        { id:"u3", name:"Deivison Santos", username:"deivison.santos", email:"maya@aurora.app", pass:"123456", bio:"Sugestoes, carros e tecnologia.", avatar:"DS", photo:"", verified:true, banned:false, followers:["u2"], following:["u1"], saved:[], unread:0, createdAt }
      ],
      posts:[
        { id:"p1", userId:"u1", caption:"Golf MK4 na garagem. Luz baixa e noite perfeita.", image:"", mediaUrl:"", mediaType:"image", type:"image", color:"car", likes:["u2","u3"], comments:[], createdAt, hidden:false, allowDownload:false, mentions:[], downloads:0, shares:0 }
      ],
      messages:[], orders:[], reports:[], activity:[], notifications:[]
    }));
  }
  const data = db();
  data.notifications ||= [];
  data.messages ||= [];
  data.orders ||= [];
  data.activity ||= [];
  data.bannedDevices ||= [];
  data.users.forEach(user => {
    user.followers ||= [];
    user.following ||= [];
    user.saved ||= [];
    user.photo ||= "";
    user.deviceId ||= "";
    user.lastDeviceId ||= "";
    user.createdAt ||= now();
  });
  data.posts.forEach(post => {
    post.mediaType ||= post.type || "image";
    post.type ||= post.mediaType;
    post.mediaUrl ||= post.image || "";
    post.mentions ||= [];
    post.downloads ||= 0;
    post.shares ||= 0;
    post.allowDownload = post.allowDownload ?? post.mediaType === "video";
  });
  localStorage.setItem(KEY, JSON.stringify(data));
}

async function initNetlifyState() {
  try {
    const response = await fetch("/api/state", { headers: { "Accept": "application/json" } });
    if (!response.ok) return;
    const remote = await response.json();
    if (!remote?.data?.users) {
      syncNetlifyState(db());
      return;
    }
    applyingRemoteState = true;
    localStorage.setItem(KEY, JSON.stringify(normalizeData(remote.data)));
    applyingRemoteState = false;
    if (!$("#adminPanel").classList.contains("hidden")) renderAdmin();
  } catch (error) {
    console.warn("Banco Netlify indisponivel no painel.", error);
  }
}

function syncNetlifyState(data) {
  if (applyingRemoteState) return;
  clearTimeout(stateSyncTimer);
  stateSyncTimer = setTimeout(async () => {
    try {
      await fetch("/api/state", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ data: normalizeData(data) })
      });
    } catch (error) {
      console.warn("Falha ao salvar dados no banco Netlify.", error);
    }
  }, 350);
}

function enter() {
  $("#adminLogin").classList.add("hidden");
  $("#adminPanel").classList.remove("hidden");
  renderAdmin();
}

function showAdmin(name) {
  $$("[data-admin-view]").forEach(button => button.classList.toggle("active", button.dataset.adminView === name));
  $$(".admin-view").forEach(view => view.classList.add("hidden"));
  $(`#${name}Admin`).classList.remove("hidden");
  renderAdmin();
}

function currentView() {
  return $("[data-admin-view].active")?.dataset.adminView || "dash";
}

function renderAdmin() {
  const data = db();
  const q = ($("#adminSearch")?.value || "").toLowerCase();
  renderDash(data);
  renderUsers(data, q);
  renderPosts(data, q);
  renderOrders(data, q);
}

function renderDash(data) {
  const videos = data.posts.filter(post => post.mediaType === "video");
  const images = data.posts.filter(post => post.mediaType !== "video");
  const downloads = data.posts.reduce((sum, post) => sum + (post.downloads || 0), 0);
  const unread = data.notifications.filter(note => !note.read).length;
  $("#dashAdmin").innerHTML = `
    <section class="admin-hero">
      <div>
        <span class="eyebrow">Guaxi Command</span>
        <h2>Operacao da rede social</h2>
        <p>Controle contas, videos, fotos, posts, verificados, notificacoes e moderacao em tempo real local.</p>
      </div>
      <a class="primary admin-open-site" href="index.html">Abrir site</a>
    </section>
    <div class="admin-grid">
      ${statCard("Contas", data.users.length, "Perfis salvos")}
      ${statCard("Fotos", images.length, "Postagens visuais")}
      ${statCard("Videos", videos.length, "Rodando no feed")}
      ${statCard("Downloads", downloads, "Videos baixados")}
      ${statCard("Mensagens", data.messages.length, "Tempo real local")}
      ${statCard("Notificacoes", unread, "Nao lidas")}
      ${statCard("Verificados", data.users.filter(user => user.verified).length, "Selos ativos")}
      ${statCard("Pendentes", data.orders.filter(o => o.status === "pending").length, "Aguardando admin")}
      ${statCard("Bloqueios", data.bannedDevices.length, "IP/local banido")}
      ${statCard("Receita", `R$ ${data.orders.reduce((s,o)=>s+(o.status==="paid"?o.amount:0),0).toFixed(2)}`, "Aprovada")}
    </div>
    <section class="admin-card admin-wide">
      <div class="section-head"><div><h2>Atividade recente</h2><p>Eventos principais do sistema.</p></div></div>
      <div class="activity-stream">${data.activity.slice(0, 8).map(item => `<p><b>${fmt(item.at)}</b><br>${esc(item.text)}</p>`).join("") || "<p>Nada registrado ainda.</p>"}</div>
    </section>`;
}

function statCard(label, value, helper) {
  return `<div class="admin-card metric-card"><span>${label}</span><b>${value}</b><small>${helper}</small></div>`;
}

function renderUsers(data, q) {
  const users = data.users.filter(user => `${user.name} ${user.username} ${user.email}`.toLowerCase().includes(q));
  $("#usersAdmin").innerHTML = `<div class="section-head"><div><h2>Contas</h2><p>${users.length} contas encontradas.</p></div><button class="primary" id="createDemoUser">Criar conta demo</button></div>
    <div class="admin-list">${users.map(user => userRow(user, data)).join("") || empty("Nenhuma conta encontrada.")}</div>`;
  $("#createDemoUser").onclick = createDemoUser;
  $$("[data-ban]").forEach(button => button.onclick = () => mutateUser(button.dataset.ban, "ban"));
  $$("[data-verify]").forEach(button => button.onclick = () => mutateUser(button.dataset.verify, "verify"));
  $$("[data-delete-user]").forEach(button => button.onclick = () => deleteUser(button.dataset.deleteUser));
}

function userRow(user, data) {
  const posts = data.posts.filter(post => post.userId === user.id).length;
  const videos = data.posts.filter(post => post.userId === user.id && post.mediaType === "video").length;
  const deviceBlocked = user.deviceId && data.bannedDevices.includes(user.deviceId);
  return `<article class="admin-row account-row">
    <div class="admin-main-cell">${avatar(user)}<div><h3>${esc(user.name)} ${badge(user)}</h3><p>@${esc(user.username)} · ${esc(user.email)}</p><small>${esc(user.bio || "Sem bio")}</small></div></div>
    <div class="admin-meta"><span class="pill ${user.banned ? "red" : "green"}">${user.banned ? "banida" : "ativa"}</span><span class="pill ${deviceBlocked ? "red" : user.deviceId ? "green" : ""}">${deviceBlocked ? "IP/local bloqueado" : user.deviceId ? "IP/local salvo" : "sem IP/local"}</span><span class="pill gold">${user.followers.length} seguidores</span><span class="pill">${posts} posts</span><span class="pill">${videos} videos</span></div>
    <div class="row-actions"><button data-ban="${user.id}">${user.banned ? "Desbanir" : "Banir"}</button><button data-verify="${user.id}">${user.verified ? "Remover selo" : "Dar verificado"}</button><button data-delete-user="${user.id}">Excluir</button></div>
  </article>`;
}

function renderPosts(data, q) {
  const posts = data.posts.filter(post => {
    const owner = data.users.find(user => user.id === post.userId);
    return `${post.caption} ${owner?.username || ""} ${post.mediaType}`.toLowerCase().includes(q);
  });
  $("#postsAdmin").innerHTML = `<div class="section-head"><div><h2>Postagens e midias</h2><p>Modere fotos, videos, marcacoes e downloads.</p></div></div>
    <div class="admin-list">${posts.map(post => postRow(post, data)).join("") || empty("Nenhum post encontrado.")}</div>`;
  $$("[data-hide]").forEach(button => button.onclick = () => togglePost(button.dataset.hide));
  $$("[data-delete-post]").forEach(button => button.onclick = () => deletePost(button.dataset.deletePost));
  $$("[data-toggle-download]").forEach(button => button.onclick = () => toggleDownload(button.dataset.toggleDownload));
}

function postRow(post, data) {
  const owner = data.users.find(user => user.id === post.userId);
  const mentions = (post.mentions || []).map(id => data.users.find(user => user.id === id)?.username).filter(Boolean);
  return `<article class="admin-row media-row">
    <div class="media-preview ${post.mediaType === "video" ? "video-tile" : ""} grad-${post.color}" ${post.mediaUrl && post.mediaType !== "video" ? `style="background-image:url('${esc(post.mediaUrl)}')"` : ""}>${post.mediaType === "video" ? "VIDEO" : ""}</div>
    <div class="admin-main-cell"><div><h3>@${esc(owner?.username || "apagado")} · ${post.mediaType === "video" ? "Video" : "Foto/Post"}</h3><p>${esc(post.caption)}</p><small>${fmt(post.createdAt)} · ${post.likes.length} likes · ${post.comments.length} comentarios · ${post.downloads || 0} downloads</small>${mentions.length ? `<small>Marcados: ${mentions.map(name => `@${esc(name)}`).join(", ")}</small>` : ""}</div></div>
    <div class="admin-meta"><span class="pill ${post.hidden ? "red" : "green"}">${post.hidden ? "oculto" : "publico"}</span><span class="pill ${post.allowDownload ? "green" : ""}">${post.allowDownload ? "download liberado" : "sem download"}</span></div>
    <div class="row-actions"><button data-hide="${post.id}">${post.hidden ? "Restaurar" : "Ocultar"}</button><button data-toggle-download="${post.id}">${post.allowDownload ? "Bloquear download" : "Liberar download"}</button><button data-delete-post="${post.id}">Excluir</button></div>
  </article>`;
}

function renderOrders(data, q) {
  const orders = data.orders.filter(order => {
    const user = data.users.find(u => u.id === order.userId);
    return `${user?.username || ""} ${order.name || ""} ${order.method || ""}`.toLowerCase().includes(q);
  });
  $("#ordersAdmin").innerHTML = `<div class="section-head"><div><h2>Solicitacoes de verificado</h2><p>Aprove ou recuse pedidos apos a compra.</p></div></div>
    <div class="admin-list">${orders.map(order => orderRow(order, data)).join("") || empty("Nenhuma compra encontrada.")}</div>`;
  $$("[data-order-approve]").forEach(button => button.onclick = () => orderAction(button.dataset.orderApprove, true));
  $$("[data-order-cancel]").forEach(button => button.onclick = () => orderAction(button.dataset.orderCancel, false));
}

function orderRow(order, data) {
  const user = data.users.find(u => u.id === order.userId);
  return `<article class="admin-row">
    <div class="admin-main-cell">${avatar(user)}<div><h3>@${esc(user?.username || "usuario")} ${badge(user)}</h3><p>${esc(order.method || "Metodo")} · ${fmt(order.createdAt)}</p></div></div>
    <div class="admin-meta"><span class="pill ${order.status === "paid" ? "green" : order.status === "pending" ? "gold" : "red"}">${esc(order.status)}</span><span class="pill gold">R$ ${Number(order.amount || 0).toFixed(2)}</span></div>
    <div class="row-actions"><button data-order-approve="${order.id}">Aprovar selo</button><button data-order-cancel="${order.id}">Recusar</button></div>
  </article>`;
}

function mutateUser(id, mode) {
  const data = db(), user = data.users.find(u => u.id === id);
  if (!user) return;
  if (mode === "ban") {
    user.banned = !user.banned;
    const userDevice = user.deviceId || user.lastDeviceId || "";
    if (user.banned && userDevice && !data.bannedDevices.includes(userDevice)) data.bannedDevices.push(userDevice);
    if (!user.banned && userDevice) data.bannedDevices = data.bannedDevices.filter(device => device !== userDevice);
  }
  if (mode === "verify") user.verified = !user.verified;
  data.activity.unshift({ id: uid(), text: `Admin alterou @${user.username}: ${mode}.`, at: now() });
  save(data);
}

function createDemoUser() {
  const data = db();
  const count = data.users.length + 1;
  const user = { id: uid(), name:`Guaxi Creator ${count}`, username:`creator_${count}`, email:`creator${count}@guaxi.app`, pass:"123456", bio:"Conta demo criada no painel admin.", avatar:`C${count}`, photo:"", verified:false, banned:false, followers:[], following:[], saved:[], unread:0, createdAt:now() };
  data.users.push(user);
  data.activity.unshift({ id: uid(), text:`Admin criou @${user.username}.`, at: now() });
  save(data);
}

function deleteUser(id) {
  if (!confirm("Excluir conta, posts e mensagens deste usuario?")) return;
  const data = db();
  data.users = data.users.filter(user => user.id !== id);
  data.posts = data.posts.filter(post => post.userId !== id);
  data.messages = data.messages.filter(message => message.from !== id && message.to !== id);
  data.notifications = data.notifications.filter(note => note.userId !== id && note.fromId !== id);
  save(data);
}

function togglePost(id) {
  const data = db(), post = data.posts.find(p => p.id === id);
  if (!post) return;
  post.hidden = !post.hidden;
  save(data);
}

function toggleDownload(id) {
  const data = db(), post = data.posts.find(p => p.id === id);
  if (!post) return;
  post.allowDownload = !post.allowDownload;
  save(data);
}

function deletePost(id) {
  if (!confirm("Excluir esta postagem?")) return;
  const data = db();
  data.posts = data.posts.filter(post => post.id !== id);
  data.notifications = data.notifications.filter(note => note.postId !== id);
  save(data);
}

function orderAction(id, approve) {
  const data = db(), order = data.orders.find(o => o.id === id);
  if (!order) return;
  const user = data.users.find(u => u.id === order.userId);
  order.status = approve ? "paid" : "rejected";
  order.approvedAt = approve ? now() : "";
  order.rejectedAt = approve ? "" : now();
  if (user) user.verified = approve;
  data.activity.unshift({ id: uid(), text: `Admin ${approve ? "aprovou" : "recusou"} verificado de @${user?.username || "usuario"}.`, at: now() });
  save(data);
}

function empty(text) {
  return `<div class="admin-card empty-state">${text}</div>`;
}
