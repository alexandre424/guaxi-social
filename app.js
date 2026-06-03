const KEY = "aurora_social_v1";
const SESSION = "aurora_session_v1";
const REMEMBER = "aurora_saved_login_v1";
const DEVICE = "aurora_device_key_v1";
const MEDIA_DB = "guaxi_media_v1";
const MEDIA_STORE = "files";
const MAX_MEDIA_FILE = 500 * 1024 * 1024;
const STORY_TTL_MS = 60 * 60 * 1000;
const STORY_CLEANUP_INTERVAL_MS = 60 * 1000;
const GOOGLE_CLIENT_ID = window.AURORA_CONFIG?.googleClientId || "COLE_AQUI_SEU_CLIENT_ID_DO_AURORA.apps.googleusercontent.com";
const channel = "BroadcastChannel" in window ? new BroadcastChannel("aurora-live") : null;
let cloudEnabled = false;
let cloudReady = false;
let cloudRef = null;
let cloudStorage = null;
let applyingCloud = false;
let applyingRemoteState = false;
let stateSyncTimer = null;

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const uid = () => Math.random().toString(36).slice(2, 10);
const now = () => new Date().toISOString();
const fmt = (iso) => new Date(iso).toLocaleString("pt-BR", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" });
function deviceKey() {
  let key = localStorage.getItem(DEVICE);
  if (!key) {
    key = `dev_${uid()}_${Date.now().toString(36)}`;
    localStorage.setItem(DEVICE, key);
  }
  return key;
}
function isDeviceBanned(data = db()) { return (data.bannedDevices || []).includes(deviceKey()); }
function attachDevice(data, user) {
  if (!user) return;
  user.deviceId ||= deviceKey();
  user.lastDeviceId = deviceKey();
}

function seed() {
  if (localStorage.getItem(KEY)) return;
  const users = [
    { id:"u1", name:"Luna Vale", username:"luna", email:"luna@aurora.app", pass:"123456", bio:"Criadora digital, neon e fotografia urbana.", avatar:"LV", verified:true, banned:false, followers:["u2","u3"], following:["u2"], saved:[], unread:0 },
    { id:"u2", name:"Kai Rocha", username:"kai", email:"kai@aurora.app", pass:"123456", bio:"Design, musica e viagens.", avatar:"KR", verified:false, banned:false, followers:["u1"], following:["u1","u3"], saved:[], unread:0 },
    { id:"u3", name:"Maya Flux", username:"maya", email:"maya@aurora.app", pass:"123456", bio:"Arte generativa e cultura visual.", avatar:"MF", verified:true, banned:false, followers:["u2"], following:["u1"], saved:[], unread:0 }
  ];
  const posts = [
    { id:"p1", userId:"u1", caption:"A cidade fica melhor quando a luz parece ter vindo do futuro. #neon", image:"", color:"aurora", likes:["u2","u3"], comments:[{id:uid(),userId:"u2",text:"Essa energia ficou absurda.",at:now()}], createdAt:now(), hidden:false },
    { id:"p2", userId:"u3", caption:"Estudo visual para uma campanha imersiva.", image:"", color:"violet", likes:["u1"], comments:[], createdAt:now(), hidden:false },
    { id:"p3", userId:"u2", caption:"Preview do set de hoje. Quem vem?", image:"", color:"ember", likes:["u1"], comments:[], createdAt:now(), hidden:false }
  ];
  localStorage.setItem(KEY, JSON.stringify({ users, posts, messages:[], orders:[], reports:[], activity:[], notifications:[], stories:[] }));
}
function emptyData() {
  return { users:[], posts:[], messages:[], orders:[], reports:[], activity:[], notifications:[], stories:[] };
}

function storyHasMedia(story) {
  return Boolean(story?.mediaUrl || story?.mediaRef);
}

function storyIsActive(story) {
  const createdAt = new Date(story?.createdAt || 0).getTime();
  return Boolean(
    story?.userId &&
    !story.hidden &&
    storyHasMedia(story) &&
    Number.isFinite(createdAt) &&
    Date.now() - createdAt <= STORY_TTL_MS
  );
}

function cleanupExpiredStories({ renderAfter = false } = {}) {
  let data;
  try {
    data = JSON.parse(localStorage.getItem(KEY) || "null");
  } catch {
    return false;
  }
  if (!data || !Array.isArray(data.stories) || !data.stories.length) return false;

  const activeStories = data.stories.filter(storyIsActive);
  if (activeStories.length === data.stories.length) return false;

  data.stories = activeStories;
  localStorage.setItem(KEY, JSON.stringify(data));
  channel?.postMessage("stories-cleanup");
  syncCloud(data);
  syncNetlifyState(data);

  if ($("#storyViewer")?.open) {
    const activeUser = $("#storyViewerContent")?.dataset.storyUser;
    if (!activeUser || !activeStories.some(story => story.userId === activeUser)) $("#storyViewer").close();
  }

  if (renderAfter && !$("#app")?.classList.contains("hidden")) render();
  return true;
}

function normalizeData(data) {
  if (!data || typeof data !== "object") data = emptyData();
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
    user.id ||= uid();
    user.name ||= user.username || "Novo perfil";
    user.username ||= (user.name || "usuario").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9_]+/g, "_").replace(/^_+|_+$/g, "") || `usuario_${uid()}`;
    user.email ||= `${user.username}@aurora.local`;
    user.pass ||= "";
    user.bio ||= "Novo perfil no Guaxi.";
    user.avatar ||= (user.name || user.username).slice(0, 2).toUpperCase();
    user.photo ||= "";
    user.cover ||= "";
    user.photoRef ||= "";
    user.coverRef ||= "";
    user.deviceId ||= "";
    user.lastDeviceId ||= "";
    user.verified = Boolean(user.verified);
    user.banned = Boolean(user.banned);
    user.followers = Array.isArray(user.followers) ? user.followers : [];
    user.following = Array.isArray(user.following) ? user.following : [];
    user.saved = Array.isArray(user.saved) ? user.saved : [];
    user.hiddenChats = Array.isArray(user.hiddenChats) ? user.hiddenChats : [];
    user.createdAt ||= now();
    user.notificationsReadAt ||= "";
  });

  data.posts.forEach(post => {
    post.id ||= uid();
    post.userId ||= data.users[0]?.id || "";
    post.caption ||= "";
    post.image ||= "";
    post.mediaUrl ||= post.image || "";
    post.mediaRef ||= "";
    post.fileName ||= "";
    post.type ||= post.mediaType || "image";
    post.mediaType ||= post.type || "image";
    post.color ||= "aurora";
    post.likes = Array.isArray(post.likes) ? post.likes : [];
    post.comments = Array.isArray(post.comments) ? post.comments : [];
    post.comments.forEach(comment => {
      comment.id ||= uid();
      comment.userId ||= post.userId;
      comment.text ||= "";
      comment.at ||= now();
    });
    post.createdAt ||= now();
    post.hidden = Boolean(post.hidden);
    post.allowDownload = post.allowDownload ?? post.mediaType === "video";
    post.mentions = Array.isArray(post.mentions) ? post.mentions : [];
    post.downloads ||= 0;
    post.shares ||= 0;
    post.audience ||= post.profileOnly ? "profile" : "public";
  });

  data.messages.forEach(message => {
    message.id ||= uid();
    message.from ||= "";
    message.to ||= "";
    message.text ||= "";
    message.at ||= now();
    message.read = Boolean(message.read);
  });

  data.orders.forEach(order => {
    order.id ||= uid();
    order.userId ||= "";
    order.status ||= "pending";
    order.amount ||= 29.9;
    order.createdAt ||= now();
  });

  data.notifications.forEach(notification => {
    notification.id ||= uid();
    notification.userId ||= "";
    notification.text ||= "";
    notification.createdAt ||= notification.at || now();
    notification.read = Boolean(notification.read);
  });

  data.stories.forEach(story => {
    story.id ||= uid();
    story.userId ||= data.users[0]?.id || "";
    story.mediaUrl ||= "";
    story.mediaRef ||= "";
    story.fileName ||= "";
    story.mediaType ||= story.type || "image";
    story.audience ||= "public";
    story.createdAt ||= now();
    story.hidden = Boolean(story.hidden);
  });
  data.stories = data.stories.filter(storyIsActive);

  return data;
}

function db() {
  let data;
  try {
    data = JSON.parse(localStorage.getItem(KEY) || "null");
  } catch (error) {
    console.warn("Banco local invalido. Recriando estrutura.", error);
    data = null;
  }
  return normalizeData(data);
}
function save(data, event = "sync") {
  try {
    localStorage.setItem(KEY, JSON.stringify(data));
  } catch (error) {
    console.warn("Nao foi possivel salvar localmente.", error);
    alert("Nao foi possivel salvar no navegador. A imagem pode estar grande demais.");
    return false;
  }
  channel?.postMessage(event);
  syncCloud(data);
  syncNetlifyState(data);
  render();
  return true;
}
function sessionId() { return localStorage.getItem(SESSION) || sessionStorage.getItem(SESSION); }
function setSession(id) { localStorage.setItem(SESSION, id); sessionStorage.setItem(SESSION, id); }
function clearSession() { localStorage.removeItem(SESSION); sessionStorage.removeItem(SESSION); }
function me() { const id = sessionId(); return id ? db().users.find(u => u.id === id) || null : null; }
function badge(u) { return u?.verified ? '<span class="badge" title="Verificado">&#10003;</span>' : ""; }
function avatar(u) {
  if (u?.photo) return `<span class="avatar photo-avatar" style="background-image:url('${esc(u.photo)}')"></span>`;
  if (u?.photoRef) return `<span class="avatar photo-avatar" data-media-ref="${esc(u.photoRef)}"></span>`;
  return `<span class="avatar">${u?.avatar || "AU"}</span>`;
}
function addActivity(data, text) { data.activity.unshift({ id:uid(), text, at:now() }); data.activity = data.activity.slice(0, 12); }
function esc(value = "") { return String(value).replace(/[&<>"']/g, c => ({ "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;" }[c])); }
function ensureArrays(user) { user.followers ||= []; user.following ||= []; user.saved ||= []; user.notificationsReadAt ||= ""; return user; }

function validFirebaseConfig(config = {}) {
  return Boolean(config.apiKey && config.projectId && config.databaseURL);
}

function initCloudSync() {
  const cloud = window.GUAXI_CLOUD;
  if (!cloud?.enabled || !validFirebaseConfig(cloud.firebaseConfig) || !window.firebase?.initializeApp) return;
  try {
    firebase.initializeApp(cloud.firebaseConfig);
    cloudRef = firebase.database().ref("guaxiSocial/sharedState");
    cloudStorage = cloud.firebaseConfig.storageBucket ? firebase.storage() : null;
    cloudEnabled = true;
    cloudRef.on("value", snapshot => {
      const remote = snapshot.val();
      if (!remote?.users) {
        cloudReady = true;
        syncCloud(db());
        return;
      }
      applyingCloud = true;
      localStorage.setItem(KEY, JSON.stringify(normalizeData(remote)));
      applyingCloud = false;
      cloudReady = true;
      render();
    });
  } catch (error) {
    console.warn("Guaxi cloud desativado.", error);
  }
}

function cloudSafeData(data) {
  const clean = JSON.parse(JSON.stringify(normalizeData(data)));
  clean.posts.forEach(post => {
    if (post.mediaRef && !post.mediaUrl) post.localOnlyMedia = true;
  });
  clean.stories.forEach(story => {
    if (story.mediaRef && !story.mediaUrl) story.localOnlyMedia = true;
  });
  clean.users.forEach(user => {
    if (user.photoRef && !user.photo) user.localOnlyPhoto = true;
    if (user.coverRef && !user.cover) user.localOnlyCover = true;
  });
  return clean;
}

function syncCloud(data) {
  if (!cloudEnabled || !cloudRef || applyingCloud) return;
  cloudRef.set(cloudSafeData(data)).catch(error => console.warn("Falha ao sincronizar Guaxi Cloud.", error));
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
    cleanupExpiredStories({ renderAfter: false });
    if (!$("#app").classList.contains("hidden")) render();
  } catch (error) {
    console.warn("Banco Netlify indisponivel no momento.", error);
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
        body: JSON.stringify({ data: cloudSafeData(data) })
      });
    } catch (error) {
      console.warn("Falha ao salvar dados no banco Netlify.", error);
    }
  }, 350);
}

async function uploadNetlifyMedia(file) {
  try {
    const form = new FormData();
    form.append("file", file);
    form.append("ownerId", sessionId() || "");
    const response = await fetch("/api/media", { method: "POST", body: form });
    if (!response.ok) return null;
    const media = await response.json();
    return { url: media.url, name: media.name, size: media.size, type: media.type, id: media.id };
  } catch (error) {
    console.warn("Falha ao enviar midia para Netlify.", error);
    return null;
  }
}

async function uploadCloudMedia(file, folder) {
  if (!file) return null;
  const netlifyMedia = await uploadNetlifyMedia(file);
  if (netlifyMedia) return netlifyMedia;
  if (!cloudEnabled || !cloudStorage) return null;
  try {
    const safeName = file.name.replace(/[^a-z0-9._-]/gi, "_");
    const path = `${folder}/${Date.now()}_${uid()}_${safeName}`;
    const ref = cloudStorage.ref(path);
    const snapshot = await ref.put(file);
    const url = await snapshot.ref.getDownloadURL();
    return { url, name: file.name, size: file.size, type: file.type };
  } catch (error) {
    console.warn("Falha ao enviar midia para storage.", error);
    return null;
  }
}

seed();
migrateVisuals();
cleanupExpiredStories({ renderAfter: false });
initNetlifyState();
bindAuth();
initGoogleAuth();
loadSavedLogin();
clearSession();
showAuth();
initCloudSync();
setInterval(() => cleanupExpiredStories({ renderAfter: true }), STORY_CLEANUP_INTERVAL_MS);

function loadSavedLogin() {
  const saved = JSON.parse(localStorage.getItem(REMEMBER) || "null");
  if (!saved) return;
  $("#loginEmail").value = saved.email || "";
  $("#loginPassword").value = saved.pass || "";
  $("#rememberLogin").checked = true;
}

function migrateVisuals() {
  const data = db();
  data.notifications ||= [];
  data.stories ||= [];
  data.messages ||= [];
  data.orders ||= [];
  data.activity ||= [];
  data.users.forEach(user => {
    ensureArrays(user);
    user.photo ||= "";
    user.cover ||= "";
    user.createdAt ||= now();
    user.unread = data.messages.filter(m => m.to === user.id && !m.read).length;
  });
  data.posts.forEach(post => {
    post.type ||= post.mediaType || "image";
    post.mediaType ||= post.type;
    post.mediaUrl ||= post.image || "";
    post.allowDownload = post.allowDownload ?? post.mediaType === "video";
    post.mentions ||= [];
    post.downloads ||= 0;
    post.shares ||= 0;
    post.hidden ||= false;
    post.audience ||= post.profileOnly ? "profile" : "public";
  });
  data.stories.forEach(story => {
    story.mediaType ||= story.type || "image";
    story.createdAt ||= now();
  });
  if (data.visualVersion === "aurora-social-v2") {
    localStorage.setItem(KEY, JSON.stringify(data));
    return;
  }
  const profiles = [
    ["u1", "Leodogolf MK4", "leodogolf_mk4", "Golf MK4, garagem e vida baixa.", "LG"],
    ["u2", "Madara Oficial", "madara_uchilha_dev", "Developer e criador de conteudo.", "MO"],
    ["u3", "Deivison Santos", "deivison.santos", "Sugestoes, carros e tecnologia.", "DS"]
  ];
  profiles.forEach(([id, name, username, bio, avatarText]) => {
    const user = data.users.find(u => u.id === id);
    if (user) Object.assign(user, { name, username, bio, avatar: avatarText });
  });
  const firstPost = data.posts.find(p => p.id === "p1");
  if (firstPost) {
    firstPost.caption = "Golf MK4 na garagem. Luz baixa e noite perfeita.";
    firstPost.color = "car";
    firstPost.mediaType = "image";
    firstPost.type = "image";
    if (firstPost.likes.length < 2) firstPost.likes = ["u2", "u3"];
  }
  if (!data.posts.some(p => p.id === "v1")) {
    data.posts.unshift({
      id: "v1",
      userId: "u2",
      caption: "Video demo do Guaxi Clips marcando @leodogolf_mk4. O feed toca automaticamente para todos.",
      image: "",
      mediaUrl: "",
      mediaType: "video",
      type: "video",
      color: "mint",
      likes: ["u1"],
      comments: [],
      createdAt: now(),
      hidden: false,
      allowDownload: true,
      audience: "public",
      mentions: ["u1"],
      downloads: 0,
      shares: 0
    });
    data.notifications.unshift({
      id: uid(),
      userId: "u1",
      fromId: "u2",
      type: "mention",
      postId: "v1",
      text: "@madara_uchilha_dev marcou voce em um video.",
      read: false,
      createdAt: now()
    });
  }
  data.visualVersion = "aurora-social-v2";
  localStorage.setItem(KEY, JSON.stringify(data));
}

function bindAuth() {
  $$("[data-auth-tab]").forEach(btn => btn.addEventListener("click", () => {
    $$("[data-auth-tab]").forEach(b => b.classList.remove("active"));
    btn.classList.add("active");
    $("#loginForm").classList.toggle("hidden", btn.dataset.authTab !== "login");
    $("#registerForm").classList.toggle("hidden", btn.dataset.authTab !== "register");
  }));
  $("#loginForm").addEventListener("submit", e => {
    e.preventDefault();
    const data = db();
    if (isDeviceBanned(data)) return alert("Acesso bloqueado pelo admin neste dispositivo.");
    const user = data.users.find(u => u.email.toLowerCase() === $("#loginEmail").value.trim().toLowerCase() && u.pass === $("#loginPassword").value);
    if (!user) return alert("Email ou senha invalidos.");
    if (user.banned) return alert("Conta banida pelo admin.");
    attachDevice(data, user);
    localStorage.setItem(KEY, JSON.stringify(data));
    syncCloud(data);
    if ($("#rememberLogin").checked) localStorage.setItem(REMEMBER, JSON.stringify({ email:user.email, pass:user.pass }));
    else localStorage.removeItem(REMEMBER);
    setSession(user.id);
    enterApp();
  });
  $("#registerForm").addEventListener("submit", e => {
    e.preventDefault();
    const data = db();
    if (isDeviceBanned(data)) return alert("Cadastro bloqueado pelo admin neste dispositivo.");
    const username = $("#regUsername").value.trim().toLowerCase().replace(/[^a-z0-9_]/g, "");
    if (!username) return alert("Digite um usuario valido.");
    if ($("#regPassword").value.length < 6) return alert("A senha precisa ter pelo menos 6 caracteres.");
    const email = $("#regEmail").value.trim().toLowerCase();
    if (data.users.some(u => u.username === username || u.email.toLowerCase() === email)) return alert("Usuario ou email ja existe.");
    const user = { id:uid(), name:$("#regName").value.trim(), username, email, pass:$("#regPassword").value, bio:"Novo perfil no Guaxi.", avatar:($("#regName").value.trim().match(/\b\w/g)||["A"]).slice(0,2).join("").toUpperCase(), photo:"", verified:false, banned:false, followers:[], following:[], saved:[], unread:0, deviceId:deviceKey(), lastDeviceId:deviceKey(), createdAt:now() };
    data.users.push(user); addActivity(data, `@${user.username} criou uma conta.`);
    localStorage.setItem(KEY, JSON.stringify(data));
    syncCloud(data);
    setSession(user.id);
    enterApp();
  });
  $("#googleLogin").classList.add("hidden");
  $("#googleRegister").classList.add("hidden");
}

function initGoogleAuth() {
  const configured = GOOGLE_CLIENT_ID && !GOOGLE_CLIENT_ID.startsWith("COLE_AQUI");
  const fileMode = location.protocol === "file:";
  if (!configured || fileMode) {
    const message = fileMode
      ? "Abrindo por arquivo: use email e senha. Google real exige site hospedado."
      : "Configure seu Client ID do Guaxi em google-config.js.";
    ["googleLoginButton", "googleRegisterButton"].forEach(id => {
      const target = document.getElementById(id);
      if (target) target.innerHTML = `<p class="google-note">${message}</p>`;
    });
    return;
  }
  const start = () => {
    if (!window.google?.accounts?.id) return;
    google.accounts.id.initialize({
      client_id: GOOGLE_CLIENT_ID,
      callback: handleGoogleCredential,
      auto_select: false,
      cancel_on_tap_outside: true
    });
    ["googleLoginButton", "googleRegisterButton"].forEach(id => {
      const target = document.getElementById(id);
      if (target) google.accounts.id.renderButton(target, {
        theme: "filled_black",
        size: "large",
        shape: "pill",
        text: id === "googleRegisterButton" ? "signup_with" : "signin_with",
        width: 360
      });
    });
  };
  loadGoogleScript(start);
}

function loadGoogleScript(callback) {
  if (window.google?.accounts?.id) return callback();
  const script = document.createElement("script");
  script.src = "https://accounts.google.com/gsi/client";
  script.async = true;
  script.defer = true;
  script.onload = callback;
  script.onerror = () => {
    ["googleLoginButton", "googleRegisterButton"].forEach(id => {
      const target = document.getElementById(id);
      if (target) target.innerHTML = `<p class="google-note">Google nao carregou. Use email e senha.</p>`;
    });
  };
  document.head.appendChild(script);
}

function handleGoogleCredential(response) {
  if (!response?.credential) return alert("Google nao retornou credencial.");
  const profile = decodeJwt(response.credential);
  if (!profile?.email) return alert("Nao foi possivel ler o email do Google.");
  const data = db();
  if (isDeviceBanned(data)) return alert("Login com Google bloqueado pelo admin neste dispositivo.");
  let user = data.users.find(u => u.email === profile.email);
  if (!user) {
    const baseUsername = (profile.email.split("@")[0] || "google").toLowerCase().replace(/[^a-z0-9_]/g, "_");
    let username = baseUsername;
    while (data.users.some(u => u.username === username)) username = `${baseUsername}_${uid().slice(0, 3)}`;
    user = {
      id: uid(),
      name: profile.name || profile.given_name || "Google User",
      username,
      email: profile.email,
      pass: "google-oauth",
      bio: "Conta criada com Login do Google.",
      avatar: ((profile.name || profile.email).match(/\b\w/g) || ["G"]).slice(0, 2).join("").toUpperCase(),
      photo: profile.picture || "",
      verified: Boolean(profile.email_verified),
      banned: false,
      followers: [],
      following: [],
      saved: [],
      unread: 0,
      deviceId: deviceKey(),
      lastDeviceId: deviceKey()
    };
    data.users.push(user);
    addActivity(data, `@${user.username} entrou com Google.`);
    localStorage.setItem(KEY, JSON.stringify(data));
    syncCloud(data);
  }
  if (user.banned) return alert("Conta banida pelo admin.");
  attachDevice(data, user);
  localStorage.setItem(KEY, JSON.stringify(data));
  syncCloud(data);
  setSession(user.id);
  enterApp();
}

function decodeJwt(token) {
  const part = token.split(".")[1];
  const normalized = part.replace(/-/g, "+").replace(/_/g, "/");
  const json = decodeURIComponent(atob(normalized).split("").map(c => `%${(`00${c.charCodeAt(0).toString(16)}`).slice(-2)}`).join(""));
  return JSON.parse(json);
}

function enterApp() {
  const data = db();
  const user = me();
  if (!user) return showAuth();
  if (user.banned || isDeviceBanned(data)) {
    clearSession();
    $("#app").classList.add("hidden");
    $("#auth").classList.remove("hidden");
    return alert("Acesso bloqueado pelo admin.");
  }
  attachDevice(data, user);
  localStorage.setItem(KEY, JSON.stringify(data));
  syncCloud(data);
  $("#auth").classList.add("hidden"); $("#app").classList.remove("hidden");
  bindApp();
  showView("feed");
  render();
}

function showAuth() {
  clearSession();
  $("#app").classList.add("hidden");
  $("#auth").classList.remove("hidden");
}

let appBound = false;
let profileEditOpen = false;
function bindApp() {
  if (appBound) return; appBound = true;
  $$("[data-view]").forEach(btn => btn.addEventListener("click", () => showView(btn.dataset.view)));
  $("#logout").addEventListener("click", showAuth);
  $("#topLogout").addEventListener("click", showAuth);
  $("#newPostBtn").addEventListener("click", () => $("#postModal").showModal());
  $("#topNewPost").addEventListener("click", () => $("#postModal").showModal());
  $$("[data-close]").forEach(b => b.addEventListener("click", () => b.closest("dialog").close()));
  $("#postForm").addEventListener("submit", createPost);
  $("#storyFileInput").addEventListener("change", createStory);
  $("#storyViewer").addEventListener("close", () => { document.onkeydown = null; });
  $("#checkoutForm").addEventListener("submit", buyVerified);
  $("#globalSearch").addEventListener("input", renderExplore);
  $("#topSearch").addEventListener("input", () => { $("#globalSearch").value = $("#topSearch").value; showView("explore"); });
  window.addEventListener("storage", render);
  channel && (channel.onmessage = render);
}

function showView(name) {
  const current = me();
  if (!current) return showAuth();
  $$(".nav[data-view]").forEach(b => b.classList.toggle("active", b.dataset.view === name));
  $$(".top-nav[data-view]").forEach(b => b.classList.toggle("active", b.dataset.view === name));
  $$(".view").forEach(v => v.classList.add("hidden"));
  $(`#${name}View`).classList.remove("hidden");
  if (name === "explore") renderExplore();
  if (name === "messages") renderMessages();
  if (name === "notifications") renderNotifications();
  if (name === "profile") renderProfile(current.id);
  if (name === "verified") renderVerified();
}

function render() {
  const user = me();
  if (!user) return showAuth();
  try {
    $("#sideAvatar").textContent = user.avatar;
    $("#topMe").innerHTML = `${avatar(user)} <span>${esc(user.name.split(" ")[0] || user.username)}</span>`;
    $("#meCard").innerHTML = `${avatar(user)}<h3>${user.name} ${badge(user)}</h3><p class="muted">@${user.username}</p><p>${user.bio}</p><div class="stats"><b>${user.followers.length}</b> seguidores <b>${user.following.length}</b> seguindo</div>`;
    const data = db();
    const unreadMessages = data.messages.filter(m => m.to === user.id && !m.read).length;
    $("#unreadBadge").textContent = unreadMessages ? unreadMessages : "";
    const unreadNotifications = data.notifications.filter(n => n.userId === user.id && !n.read).length;
    $("#notifyBadge").textContent = unreadNotifications ? unreadNotifications : "";
    renderFeed(); renderSuggestions(); renderActivity();
    if (!$("#exploreView").classList.contains("hidden")) renderExplore();
    if (!$("#messagesView").classList.contains("hidden")) renderMessages();
    if (!$("#notificationsView").classList.contains("hidden")) renderNotifications();
    if (!$("#profileView").classList.contains("hidden")) renderProfile(user.id);
    if (!$("#verifiedView").classList.contains("hidden")) renderVerified();
    hydrateMedia(document);
  } catch (error) {
    console.error("Erro ao renderizar Guaxi.", error);
    $("#feedView").innerHTML = `<div class="panel"><h2>Atualizando seus dados</h2><p class="muted">O Guaxi corrigiu dados antigos salvos no navegador. Aperte F5 novamente se a tela nao atualizar automaticamente.</p></div>`;
  }
}

function renderFeed() {
  const data = db(), user = me();
  const visible = data.posts
    .filter(p => !p.hidden && p.audience !== "profile" && data.users.some(owner => owner.id === p.userId))
    .sort((a,b) => feedScore(b, user) - feedScore(a, user));
  $("#feedView").innerHTML = `
    <div class="stories"><button class="story icon-btn story-card add-story-card" id="addStoryBtn">${avatar(user)}<b>+</b><span>Adicionar story</span></button>${renderStories(data, user)}</div>
    <div class="composer-card">${avatar(user)}<button id="composerOpen">No que voce esta pensando, ${esc(user.name.split(" ")[0] || user.username)}?</button><div><button id="composerPhoto">Foto/video</button><button id="composerTag">Marcar amigos</button><button id="composerMood">Sentimento/atividade</button></div></div>
    ${visible.length ? visible.map(postHTML).join("") : `<div class="panel"><h2>Seu feed esta quieto</h2><p class="muted">Siga perfis em Explorar ou publique seu primeiro post.</p></div>`}`;
  bindPostActions($("#feedView"));
  hydrateMedia($("#feedView"));
  $$("[data-story-user]", $("#feedView")).forEach(button => button.onclick = () => openStoryViewer(button.dataset.storyUser, 0));
  $("#addStoryBtn").onclick = () => $("#storyFileInput").click();
  $("#composerOpen").onclick = () => $("#postModal").showModal();
  $("#composerPhoto").onclick = () => $("#postModal").showModal();
  $("#composerTag").onclick = () => $("#postModal").showModal();
  $("#composerMood").onclick = () => $("#postModal").showModal();
}

function renderStories(data, user) {
  const activeStories = data.stories
    .filter(s => storyIsActive(s) && (s.userId === user.id || user.following.includes(s.userId) || s.audience === "public"))
    .sort((a,b)=>b.createdAt.localeCompare(a.createdAt));
  const grouped = activeStories.reduce((list, story) => {
    let group = list.find(item => item.userId === story.userId);
    if (!group) {
      group = { userId: story.userId, stories: [] };
      list.push(group);
    }
    group.stories.push(story);
    return list;
  }, []).slice(0, 8);
  const stories = grouped.map(group => ({ ...group.stories[0], count: group.stories.length, grouped:true }));
  return stories.map((story, i) => {
    const owner = data.users.find(u => u.id === story.userId) || { id:story.userId, name: story.name, username: story.username, avatar:"AU" };
    const hasMedia = story.mediaUrl || story.mediaRef;
    const bg = story.mediaUrl && story.mediaType !== "video" ? `style="background-image:url('${esc(story.mediaUrl)}')"` : "";
    const mediaRef = story.mediaRef ? `data-media-ref="${esc(story.mediaRef)}"` : "";
    const video = story.mediaType === "video" && hasMedia ? `<video ${story.mediaUrl ? `src="${esc(story.mediaUrl)}"` : mediaRef} autoplay muted loop playsinline></video>` : "";
    const imageRef = story.mediaRef && story.mediaType !== "video" ? mediaRef : "";
    const target = story.grouped ? `data-story-user="${owner.id || story.userId}"` : `data-profile="${owner.id || story.userId}"`;
    return `<button class="story icon-btn story-card story-${i % 5} ${story.mediaType === "video" ? "story-video" : ""}" ${target} ${bg} ${imageRef}>${video}${avatar(owner)}${story.mediaType === "video" ? "<b>▶</b>" : ""}<span>${esc(owner.name || owner.username)}</span>${story.count > 1 ? `<em>${story.count}</em>` : ""}</button>`;
  }).join("");
}

async function createStory(e) {
  const file = e.target.files?.[0];
  if (!file) return;
  try {
    const data = db(), user = me();
    if (!user) return alert("Entre na sua conta antes de adicionar story.");
    const mediaType = file.type.startsWith("video/") ? "video" : "image";
    const cloudMedia = await uploadCloudMedia(file, "stories");
    let media = null;
    let localImage = "";
    if (!cloudMedia) media = await saveLargeMedia(file);
    if (!cloudMedia && !media && mediaType === "image") localImage = await imageFileToDataURL(file, 1400, 0.78);
    if (!cloudMedia && !localImage && !media) return;
    data.stories ||= [];
    data.stories.unshift({
      id: uid(),
      userId: user.id,
      mediaUrl: cloudMedia?.url || localImage || "",
      mediaRef: media?.id || "",
      fileName: cloudMedia?.name || media?.name || file.name || "",
      mediaType,
      audience: "public",
      createdAt: now(),
      hidden: false
    });
    addActivity(data, `@${user.username} adicionou um story.`);
    if (save(data, "story") && media && !cloudMedia) alert("Story publicado neste navegador. Para outras pessoas verem videos grandes, ative o Firebase Storage.");
  } catch (error) {
    console.error("Erro ao criar story.", error);
    alert("Nao foi possivel adicionar este story. Tente uma imagem menor ou uma URL publica.");
  } finally {
    e.target.value = "";
  }
}

function feedScore(post, user) {
  const recency = new Date(post.createdAt).getTime() / 100000;
  const social = (post.likes?.length || 0) * 900 + (post.comments?.length || 0) * 1200;
  const relation = post.userId === user.id ? 4000 : (user.following || []).includes(post.userId) ? 2500 : 0;
  const videoBoost = post.mediaType === "video" ? 1800 : 0;
  return recency + social + relation + videoBoost;
}

function postHTML(p) {
  const data = db(), u = data.users.find(x => x.id === p.userId) || { id:p.userId, name:"Usuario", username:"usuario", avatar:"AU", verified:false }, user = me();
  p.likes = Array.isArray(p.likes) ? p.likes : [];
  p.comments = Array.isArray(p.comments) ? p.comments : [];
  const liked = p.likes.includes(user.id), saved = (user.saved || []).includes(p.id);
  const mediaUrl = p.mediaUrl || p.image || "";
  const mediaRef = p.mediaRef ? `data-media-ref="${esc(p.mediaRef)}"` : "";
  const hasMedia = mediaUrl || p.mediaRef;
  const media = mediaUrl && p.mediaType !== "video" ? `style="background-image:url('${esc(mediaUrl)}')"` : "";
  const mediaHTML = p.mediaType === "video"
    ? (hasMedia
      ? `<video class="post-video" ${mediaUrl ? `src="${esc(mediaUrl)}"` : mediaRef} controls autoplay muted loop playsinline></video>`
      : `<div class="post-video demo-video grad-${p.color}"><span>VIDEO</span><i></i><b></b></div>`)
    : `<div class="post-media grad-${p.color}" ${media} ${!mediaUrl && p.mediaRef ? mediaRef : ""}></div>`;
  const mentions = (p.mentions || []).map(id => data.users.find(u => u.id === id)).filter(Boolean);
  return `<article class="post" data-post="${p.id}">
    <div class="post-head">${avatar(u)}<div><strong>@${u.username} ${badge(u)}</strong><small class="muted">${fmt(p.createdAt)}</small></div></div>
    ${mediaHTML}
    <div class="post-body">
      <p><b>@${u.username}</b> ${linkMentions(esc(p.caption), data.users)}</p>
      <small class="audience-label">${p.audience === "profile" ? "Publicado apenas no perfil" : "Publicado no feed de todos"}</small>
      ${mentions.length ? `<div class="mentions">Marcados: ${mentions.map(m => `<button data-profile="${m.id}">@${m.username}</button>`).join("")}</div>` : ""}
      <div class="actions">
        <button class="icon-btn ${liked?"on":""}" data-like="${p.id}"><span class="action-ico">👍</span> Curtir <b>${p.likes.length}</b></button>
        <button class="icon-btn" data-focus-comment="${p.id}"><span class="action-ico">💬</span> Comentar <b>${p.comments.length}</b></button>
        <button class="icon-btn ${saved?"on":""}" data-save="${p.id}"><span class="action-ico">🔖</span> Salvar</button>
        ${p.mediaType === "video" && p.allowDownload && hasMedia ? `<button class="icon-btn" data-download="${p.id}"><span class="action-ico">⬇</span> Baixar</button>` : `<button class="icon-btn" data-profile="${u.id}"><span class="action-ico">👤</span> Perfil</button>`}
      </div>
      <div class="comments">${p.comments.slice(-3).map(c=>{const cu=data.users.find(x=>x.id===c.userId);return `<span><b>@${cu?.username}</b> ${c.text}</span>`}).join("")}</div>
      <form class="comment-row" data-comment="${p.id}"><input placeholder="Adicionar comentario"><button class="icon-btn">Enviar</button></form>
    </div>
  </article>`;
}

function linkMentions(text, users) {
  return text.replace(/@([a-z0-9_\\.]+)/gi, (full, name) => {
    const user = users.find(u => u.username.toLowerCase() === name.toLowerCase());
    return user ? `<button class="mention-link" data-profile="${user.id}">@${esc(user.username)}</button>` : full;
  });
}

function bindPostActions(root) {
  $$("[data-like]", root).forEach(b => b.onclick = () => toggleLike(b.dataset.like));
  $$("[data-save]", root).forEach(b => b.onclick = () => toggleSave(b.dataset.save));
  $$("[data-download]", root).forEach(b => b.onclick = () => downloadPostMedia(b.dataset.download));
  $$("[data-profile]", root).forEach(b => b.onclick = () => { showView("profile"); renderProfile(b.dataset.profile); });
  $$("[data-focus-comment]", root).forEach(b => $(`[data-comment="${b.dataset.focusComment}"] input`)?.focus());
  $$("[data-comment]", root).forEach(f => f.onsubmit = e => addComment(e, f.dataset.comment));
}

async function downloadPostMedia(id) {
  const data = db(), p = data.posts.find(x => x.id === id);
  let url = p?.mediaUrl || p?.image;
  if (!url && p?.mediaRef) {
    const record = await getLargeMedia(p.mediaRef);
    if (record?.blob) url = URL.createObjectURL(record.blob);
  }
  if (!url || !p.allowDownload) return alert("Este video nao esta liberado para download.");
  p.downloads = (p.downloads || 0) + 1;
  save(data, "download");
  const a = document.createElement("a");
  a.href = url;
  a.download = p.fileName || `guaxi-video-${p.id}.mp4`;
  a.target = "_blank";
  document.body.appendChild(a);
  a.click();
  a.remove();
  render();
}

async function createPost(e) {
  e.preventDefault();
  const submit = e.submitter || $(".primary", e.currentTarget);
  const originalText = submit?.textContent || "Publicar";
  try {
    if (submit) {
      submit.disabled = true;
      submit.textContent = "Publicando...";
    }
    const data = db(), user = me();
    if (!user) return alert("Entre na sua conta antes de publicar.");
    const caption = $("#postCaption").value.trim();
    const file = $("#postFile")?.files?.[0];
    const selectedType = $("#postMediaType").value;
    const mediaType = file?.type?.startsWith("video/") ? "video" : (file?.type?.startsWith("image/") ? "image" : selectedType);
    let cloudMedia = null;
    let storedMedia = null;
    let localImage = "";

    if (file) {
      cloudMedia = await uploadCloudMedia(file, "posts");
      if (!cloudMedia) storedMedia = await saveLargeMedia(file);
      if (!cloudMedia && !storedMedia && mediaType === "image") localImage = await imageFileToDataURL(file, 1400, 0.78);
      if (!cloudMedia && !localImage && !storedMedia) return;
    }

    const typedUrl = $("#postImage").value.trim();
    const mediaUrl = cloudMedia?.url || localImage || (storedMedia ? "" : typedUrl);
    const mentions = parseMentions(caption, data.users).filter(id => id !== user.id);
    const post = {
      id: uid(),
      userId: user.id,
      caption,
      image: mediaType === "image" ? mediaUrl : "",
      mediaUrl,
      mediaRef: storedMedia?.id || "",
      fileName: cloudMedia?.name || storedMedia?.name || file?.name || "",
      mediaType,
      type: mediaType,
      color: $("#postColor").value,
      likes: [],
      comments: [],
      createdAt: now(),
      hidden: false,
      allowDownload: $("#allowDownload").checked,
      audience: $("#postAudience").value,
      mentions,
      downloads: 0,
      shares: 0
    };
    data.posts.unshift(post);
    mentions.forEach(id => notify(data, id, user.id, "mention", `@${user.username} marcou voce em ${mediaType === "video" ? "um video" : "um post"}.`, post.id));
    addActivity(data, `@${user.username} publicou ${mediaType === "video" ? "um video" : "um post"}.`);
    const saved = save(data, "post");
    if (!saved) return;
    $("#postForm").reset();
    $("#postModal").close();
    if (storedMedia && !cloudMedia) alert("Post publicado neste navegador. Para outras pessoas verem o arquivo grande, ative o Firebase Storage ou use uma URL publica do video.");
  } catch (error) {
    console.error("Erro ao publicar post.", error);
    alert("Nao foi possivel publicar agora. Tente outro arquivo ou recarregue a pagina.");
  } finally {
    if (submit) {
      submit.disabled = false;
      submit.textContent = originalText;
    }
  }
}
function toggleLike(id) { const data=db(), p=data.posts.find(x=>x.id===id), u=me(); p.likes = p.likes.includes(u.id) ? p.likes.filter(x=>x!==u.id) : [...p.likes,u.id]; save(data,"like"); }
function toggleSave(id) { const data=db(), u=data.users.find(x=>x.id===me().id); u.saved = u.saved.includes(id) ? u.saved.filter(x=>x!==id) : [...u.saved,id]; save(data,"save"); }
function addComment(e,id) {
  e.preventDefault();
  const input=$("input",e.currentTarget);
  if(!input.value.trim()) return;
  const data=db(), p=data.posts.find(x=>x.id===id), author=me(), owner=data.users.find(u=>u.id===p.userId);
  p.comments.push({id:uid(),userId:author.id,text:input.value.trim(),at:now()});
  if (owner && owner.id !== author.id) notify(data, owner.id, author.id, "comment", `@${author.username} comentou no seu post.`, p.id);
  parseMentions(input.value, data.users).filter(uid => uid !== author.id).forEach(uid => notify(data, uid, author.id, "mention", `@${author.username} marcou voce em um comentario.`, p.id));
  addActivity(data, `@${author.username} comentou em um post.`);
  input.value="";
  save(data,"comment");
}

function storiesForUser(userId) {
  const data = db(), current = me();
  return data.stories
    .filter(story => storyIsActive(story) && story.userId === userId && (story.userId === current.id || (current.following || []).includes(story.userId) || story.audience === "public"))
    .sort((a,b) => a.createdAt.localeCompare(b.createdAt));
}

function openStoryViewer(userId, index = 0) {
  renderStoryViewer(userId, index);
  $("#storyViewer").showModal();
  document.onkeydown = e => {
    if (!$("#storyViewer").open) return;
    if (e.key === "ArrowRight") $("#storyViewerContent [data-story-step='1']")?.click();
    if (e.key === "ArrowLeft") $("#storyViewerContent [data-story-step='-1']")?.click();
    if (e.key === "Escape") $("#storyViewer").close();
  };
}

function renderStoryViewer(userId, index = 0) {
  const data = db();
  const owner = data.users.find(user => user.id === userId);
  const stories = storiesForUser(userId);
  if (!owner || !stories.length) return;
  const currentIndex = Math.max(0, Math.min(index, stories.length - 1));
  const story = stories[currentIndex];
  const hasMedia = story.mediaUrl || story.mediaRef;
  const mediaRef = story.mediaRef ? `data-media-ref="${esc(story.mediaRef)}"` : "";
  const media = story.mediaType === "video"
    ? `<video class="story-viewer-media" ${story.mediaUrl ? `src="${esc(story.mediaUrl)}"` : mediaRef} controls autoplay playsinline></video>`
    : hasMedia
      ? `<div class="story-viewer-media story-viewer-image" ${story.mediaUrl ? `style="background-image:url('${esc(story.mediaUrl)}')"` : mediaRef}></div>`
      : `<div class="story-viewer-media story-viewer-image grad-${story.color || "aurora"}"></div>`;
  $("#storyViewerContent").dataset.storyUser = userId;
  $("#storyViewerContent").innerHTML = `
    <div class="story-viewer-head">
      ${avatar(owner)}
      <div><strong>@${esc(owner.username)} ${badge(owner)}</strong><small>${fmt(story.createdAt)}</small></div>
    </div>
    <div class="story-progress">${stories.map((_, i) => `<span class="${i <= currentIndex ? "on" : ""}"></span>`).join("")}</div>
    <div class="story-viewer-frame">
      ${media}
      <button type="button" class="story-jump story-prev" ${currentIndex === 0 ? "disabled" : ""} data-story-step="-1" title="Story anterior">‹</button>
      <button type="button" class="story-jump story-next" ${currentIndex === stories.length - 1 ? "disabled" : ""} data-story-step="1" title="Proximo story">›</button>
    </div>
    <div class="story-viewer-foot"><b>${currentIndex + 1}/${stories.length}</b><button class="icon-btn" data-profile="${owner.id}">Ver perfil</button></div>`;
  hydrateMedia($("#storyViewerContent"));
  $$("[data-story-step]", $("#storyViewerContent")).forEach(button => button.onclick = () => renderStoryViewer(userId, currentIndex + Number(button.dataset.storyStep)));
  $$("[data-profile]", $("#storyViewerContent")).forEach(button => button.onclick = () => {
    $("#storyViewer").close();
    showView("profile");
    renderProfile(button.dataset.profile);
  });
}

function openMediaDb() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(MEDIA_DB, 1);
    request.onupgradeneeded = () => {
      const database = request.result;
      if (!database.objectStoreNames.contains(MEDIA_STORE)) database.createObjectStore(MEDIA_STORE, { keyPath: "id" });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function saveLargeMedia(file) {
  if (!file) return null;
  if (file.size > MAX_MEDIA_FILE) {
    alert("Arquivo maior que 500 MB. Escolha um arquivo menor para salvar no Guaxi Social.");
    return null;
  }
  try {
    const database = await openMediaDb();
    const record = { id: `media_${uid()}_${Date.now().toString(36)}`, blob: file, type: file.type, name: file.name, size: file.size, createdAt: now() };
    return await new Promise(resolve => {
      const transaction = database.transaction(MEDIA_STORE, "readwrite");
      transaction.objectStore(MEDIA_STORE).put(record);
      transaction.oncomplete = () => resolve(record);
      transaction.onerror = () => {
        alert("Nao foi possivel salvar este arquivo. O navegador pode estar sem espaco disponivel.");
        resolve(null);
      };
    });
  } catch (error) {
    console.warn("IndexedDB indisponivel para midia.", error);
    return null;
  }
}

function imageFileToDataURL(file, maxWidth = 1400, quality = 0.84) {
  if (!file) return Promise.resolve("");
  if (!file.type.startsWith("image/")) {
    alert("Escolha uma imagem valida.");
    return Promise.resolve("");
  }
  return new Promise(resolve => {
    const reader = new FileReader();
    reader.onerror = () => resolve("");
    reader.onload = () => {
      const image = new Image();
      image.onerror = () => resolve("");
      image.onload = () => {
        const scale = Math.min(1, maxWidth / image.width);
        const canvas = document.createElement("canvas");
        canvas.width = Math.max(1, Math.round(image.width * scale));
        canvas.height = Math.max(1, Math.round(image.height * scale));
        const context = canvas.getContext("2d");
        context.drawImage(image, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL("image/jpeg", quality));
      };
      image.src = reader.result;
    };
    reader.readAsDataURL(file);
  });
}

async function getLargeMedia(id) {
  if (!id) return null;
  const database = await openMediaDb();
  return new Promise(resolve => {
    const transaction = database.transaction(MEDIA_STORE, "readonly");
    const request = transaction.objectStore(MEDIA_STORE).get(id);
    request.onsuccess = () => resolve(request.result || null);
    request.onerror = () => resolve(null);
  });
}

async function hydrateMedia(root = document) {
  const targets = $$("[data-media-ref]", root);
  await Promise.all(targets.map(async element => {
    if (element.dataset.loadedMedia === "1") return;
    const record = await getLargeMedia(element.dataset.mediaRef);
    if (!record?.blob) return;
    const url = URL.createObjectURL(record.blob);
    element.dataset.loadedMedia = "1";
    if (element.tagName === "VIDEO") {
      element.src = url;
      element.dataset.loadedMedia = "1";
      element.load();
      return;
    }
    element.style.setProperty("background-image", `linear-gradient(180deg,rgba(0,0,0,.08),rgba(0,0,0,.55)), url('${url}')`, "important");
    element.style.setProperty("background-size", "cover", "important");
    element.style.setProperty("background-position", "center", "important");
    element.classList.add("media-loaded");
  }));
}

function fileToDataURL(file) {
  const max = 4.8 * 1024 * 1024;
  if (file.size > max) {
    alert("Arquivo grande demais para salvar neste prototipo local. Use uma URL de video/foto ou um arquivo menor que 4.8 MB.");
    return Promise.resolve("");
  }
  return new Promise(resolve => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => resolve("");
    reader.readAsDataURL(file);
  });
}

function parseMentions(text, users) {
  const names = [...text.matchAll(/@([a-z0-9_\\.]+)/gi)].map(match => match[1].toLowerCase());
  return [...new Set(names.map(name => users.find(u => u.username.toLowerCase() === name)?.id).filter(Boolean))];
}

function notify(data, userId, fromId, type, text, postId = "") {
  data.notifications ||= [];
  data.notifications.unshift({ id: uid(), userId, fromId, type, postId, text, read: false, createdAt: now() });
  data.notifications = data.notifications.slice(0, 80);
}

function renderSuggestions() {
  const data=db(), u=me();
  if (!u) return;
  $("#suggestions").innerHTML = data.users.filter(x=>x.id!==u.id && !(u.following || []).includes(x.id) && !x.banned).slice(0,4).map(x=>`<div class="user-row">${avatar(x)}<div class="grow"><b>@${x.username}</b> ${badge(x)}<br><small>${x.name}</small></div><button class="follow" data-follow="${x.id}">Seguir</button></div>`).join("") || `<p class="muted">Sem novas sugestoes.</p>`;
  $$("[data-follow]").forEach(b => b.onclick = () => follow(b.dataset.follow));
}
function follow(id) {
  const data=db(), u=data.users.find(x=>x.id===me().id), t=data.users.find(x=>x.id===id);
  if (!u || !t) return;
  u.following ||= [];
  t.followers ||= [];
  const on = u.following.includes(id);
  u.following = on ? u.following.filter(x=>x!==id) : [...u.following,id];
  t.followers = on ? t.followers.filter(x=>x!==u.id) : [...t.followers,u.id];
  if (!on) notify(data, t.id, u.id, "follow", `@${u.username} comecou a seguir voce.`);
  addActivity(data, `@${u.username} ${on ? "deixou de seguir" : "seguiu"} @${t.username}.`);
  save(data,"follow");
}
function renderActivity() { $("#activity").innerHTML = db().activity.slice(0,6).map(a=>`<p><b>${fmt(a.at)}</b><br>${a.text}</p>`).join("") || `<p class="muted">Nada ainda.</p>`; }

function renderNotifications() {
  const data = db(), user = me();
  const notes = data.notifications.filter(n => n.userId === user.id).sort((a,b)=>b.createdAt.localeCompare(a.createdAt));
  $("#notificationsView").innerHTML = `<div class="panel notifications-panel">
    <div class="section-head"><div><h2>Notificacoes</h2><p class="muted">Marcacoes, novos seguidores, mensagens e comentarios.</p></div><button class="icon-btn" id="markAllRead">Marcar lidas</button></div>
    <div class="notification-list">${notes.map(n => notificationHTML(n, data)).join("") || `<p class="muted">Nenhuma notificacao ainda.</p>`}</div>
  </div>`;
  $("#markAllRead").onclick = () => {
    const d = db();
    d.notifications.forEach(n => { if (n.userId === user.id) n.read = true; });
    save(d, "notifications");
  };
  $$("[data-open-note-post]").forEach(b => b.onclick = () => {
    const id = b.dataset.openNotePost;
    showView("feed");
    setTimeout(()=>document.querySelector(`[data-post="${id}"]`)?.scrollIntoView({behavior:"smooth", block:"center"}),50);
  });
  $$("[data-profile]").forEach(b => b.onclick = () => { showView("profile"); renderProfile(b.dataset.profile); });
  const d = db();
  d.notifications.forEach(n => { if (n.userId === user.id) n.read = true; });
  localStorage.setItem(KEY, JSON.stringify(d));
  syncCloud(d);
}

function notificationHTML(n, data) {
  const from = data.users.find(u => u.id === n.fromId);
  const icon = { mention:"@", comment:"C", follow:"+", message:"M" }[n.type] || "!";
  return `<div class="notification ${n.read ? "" : "unread"}">
    <span class="note-icon">${icon}</span>
    ${avatar(from)}
    <div class="grow"><b>${from ? `@${from.username}` : "Sistema"}</b><p>${esc(n.text)}</p><small>${fmt(n.createdAt)}</small></div>
    ${n.postId ? `<button class="icon-btn" data-open-note-post="${n.postId}">Abrir</button>` : from ? `<button class="icon-btn" data-profile="${from.id}">Perfil</button>` : ""}
  </div>`;
}

function renderExplore() {
  const q = ($("#globalSearch").value || "").trim().toLowerCase();
  const data=db(), current=me();
  const users=data.users
    .filter(u=>!u.banned && u.id !== current.id && (!q || `${u.name} ${u.username} ${u.bio} ${u.email}`.toLowerCase().includes(q)))
    .slice(0, 24);
  const posts=data.posts.filter(p=>!p.hidden && (!q || p.caption.toLowerCase().includes(q)));
  $("#exploreView").innerHTML = `<div class="panel explore-panel">
    <h2>Explorar</h2>
    <div class="explore-search">
      <input id="exploreSearchInput" value="${esc($("#globalSearch").value || "")}" placeholder="Buscar pessoas, usuarios ou posts">
      <button class="primary" id="exploreSearchBtn">Buscar</button>
    </div>
    <div class="explore-results-head"><b>Pessoas</b><span>${users.length} resultado(s)</span></div>
    <div class="people-results">${users.map(userRow).join("") || `<p class="muted">Nenhuma pessoa encontrada.</p>`}</div>
  </div>
  <div class="explore-results-head posts-title"><b>Posts</b><span>${posts.length} resultado(s)</span></div>
  <div class="grid">${posts.map(tileHTML).join("") || `<p class="muted">Nenhum post encontrado.</p>`}</div>`;
  $("#exploreSearchInput").oninput = e => { $("#globalSearch").value = e.target.value; $("#topSearch").value = e.target.value; renderExplore(); };
  $("#exploreSearchInput").onkeydown = e => { if (e.key === "Enter") renderExplore(); };
  $("#exploreSearchBtn").onclick = renderExplore;
  hydrateMedia($("#exploreView"));
  $$("[data-follow]").forEach(b => b.onclick = () => follow(b.dataset.follow));
  $$("[data-profile]").forEach(b => b.onclick = () => { showView("profile"); renderProfile(b.dataset.profile); });
  $$("[data-open-post]").forEach(b => b.onclick = () => { showView("feed"); setTimeout(()=>document.querySelector(`[data-post="${b.dataset.openPost}"]`)?.scrollIntoView({behavior:"smooth"}),50); });
  hydrateMedia($("#profileView"));
}
function userRow(u) { const m=me(), on=m.following.includes(u.id); return `<div class="user-row">${avatar(u)}<div class="grow"><b>@${u.username}</b> ${badge(u)}<br><small>${u.bio}</small></div><button class="follow ${on?"on":""}" data-follow="${u.id}">${on?"Seguindo":"Seguir"}</button><button class="icon-btn" data-profile="${u.id}">Perfil</button></div>`; }
function tileHTML(p) {
  const url = p.mediaUrl || p.image || "";
  const bg = url && p.mediaType !== "video" ? `style="background-image:url('${esc(url)}')"` : "";
  const ref = !url && p.mediaRef && p.mediaType !== "video" ? `data-media-ref="${esc(p.mediaRef)}"` : "";
  return `<button class="tile grad-${p.color} ${p.mediaType === "video" ? "video-tile" : ""}" data-open-post="${p.id}" ${bg} ${ref}>${p.mediaType === "video" ? "<span>VIDEO</span>" : ""}</button>`;
}

function renderProfile(id) {
  const data=db(), current=me(), u=data.users.find(x=>x.id===id);
  if (!current) return showAuth();
  if (!u) {
    $("#profileView").innerHTML = `<div class="panel"><h2>Perfil nao encontrado</h2><p class="muted">Essa conta nao existe mais ou foi removida.</p></div>`;
    return;
  }
  const mine=u.id===current.id, on=(current.following || []).includes(u.id);
  const ownPosts = data.posts.filter(p=>p.userId===u.id&&!p.hidden);
  const savedPosts = mine ? data.posts.filter(p => u.saved.includes(p.id) && !p.hidden) : [];
  const cover = u.cover ? `style="background-image:url('${esc(u.cover)}')"` : "";
  const coverRef = !u.cover && u.coverRef ? `data-media-ref="${esc(u.coverRef)}"` : "";
  $("#profileView").innerHTML = `<div class="profile-head">
    <div class="profile-cover" ${cover} ${coverRef}></div>
    ${avatar(u)}
    <div class="profile-info"><h2>${esc(u.name)} ${badge(u)}</h2><p class="muted">@${esc(u.username)}</p><p>${esc(u.bio)}</p><div class="stats"><span><b>${ownPosts.length}</b> posts</span><span><b>${u.followers.length}</b> seguidores</span><span><b>${u.following.length}</b> seguindo</span><span><b>${u.saved.length}</b> salvos</span></div><div class="actions">${mine?`<button class="primary" id="editBio">${profileEditOpen ? "Fechar edicao" : "Editar perfil"}</button>`:`<button class="follow ${on?"on":""}" data-follow="${u.id}">${on?"Seguindo":"Seguir"}</button><button class="icon-btn" data-dm="${u.id}">Mensagem</button>`}</div></div>
  </div>
  ${mine && profileEditOpen ? profileEditorHTML(u) : ""}
  <div class="profile-section-title">Publicacoes</div><div class="grid">${ownPosts.map(tileHTML).join("") || `<p class="muted">Nenhuma publicacao ainda.</p>`}</div>${mine ? `<div class="profile-section-title">Salvos</div><div class="grid">${savedPosts.map(tileHTML).join("") || `<p class="muted">Nenhum post salvo ainda.</p>`}</div>` : ""}`;
  $$("[data-follow]").forEach(b => b.onclick = () => follow(b.dataset.follow));
  $$("[data-dm]").forEach(b => b.onclick = () => { showView("messages"); renderMessages(b.dataset.dm); });
  $("#editBio")?.addEventListener("click", () => { profileEditOpen = !profileEditOpen; renderProfile(u.id); });
  $("#profileEditForm")?.addEventListener("submit", saveProfileFromForm);
  $("#cancelProfileEdit")?.addEventListener("click", () => { profileEditOpen = false; renderProfile(u.id); });
  $$("[data-open-post]").forEach(b => b.onclick = () => { showView("feed"); setTimeout(()=>document.querySelector(`[data-post="${b.dataset.openPost}"]`)?.scrollIntoView({behavior:"smooth"}),50); });
  hydrateMedia($("#profileView"));
}

function profileEditorHTML(user) {
  return `<form id="profileEditForm" class="profile-edit-card">
    <div class="section-head"><div><h2>Editar perfil</h2><p class="muted">Altere seus dados quando quiser. Foto e capa ficam salvas no perfil.</p></div></div>
    <div class="profile-edit-grid">
      <label>Nome<input id="editName" value="${esc(user.name)}" required></label>
      <label>Usuario<input id="editUsername" value="${esc(user.username)}" required></label>
      <label>Email de login<input id="editEmail" type="email" value="${esc(user.email)}" required></label>
      <label>Senha<input id="editPassword" type="password" value="${esc(user.pass || "")}" required></label>
      <label class="wide">Bio<textarea id="editBioText">${esc(user.bio || "")}</textarea></label>
      <label>Escolher foto do perfil<input id="editPhotoFile" type="file" accept="image/*"></label>
      <label>Escolher capa<input id="editCoverFile" type="file" accept="image/*"></label>
      <label>Foto do perfil por URL<input id="editPhoto" value="${esc(user.photo || "")}" placeholder="https://..."></label>
      <label>Capa por URL<input id="editCover" value="${esc(user.cover || "")}" placeholder="https://..."></label>
    </div>
    <div class="profile-edit-actions"><button class="primary" type="submit">Salvar alteracoes</button><button class="icon-btn" id="cancelProfileEdit" type="button">Cancelar</button></div>
  </form>`;
}

async function saveProfileFromForm(e) {
  e.preventDefault();
  const current = me();
  const d = db(), user = d.users.find(x=>x.id===current.id);
  const cleanUsername = $("#editUsername").value.trim().toLowerCase().replace(/[^a-z0-9_]/g, "");
  const cleanEmail = $("#editEmail").value.trim().toLowerCase();
  const password = $("#editPassword").value;
  if (!cleanUsername) return alert("Usuario invalido.");
  if (password.length < 6) return alert("A senha precisa ter pelo menos 6 caracteres.");
  if (d.users.some(x => x.id !== user.id && x.username === cleanUsername)) return alert("Esse usuario ja existe.");
  if (d.users.some(x => x.id !== user.id && x.email.toLowerCase() === cleanEmail)) return alert("Esse email ja existe.");
  user.name = $("#editName").value.trim() || user.name;
  user.username = cleanUsername;
  user.email = cleanEmail;
  user.pass = password;
  user.bio = $("#editBioText").value.trim();
  const photoFile = $("#editPhotoFile")?.files?.[0];
  const coverFile = $("#editCoverFile")?.files?.[0];
  const cloudPhoto = photoFile ? await uploadCloudMedia(photoFile, "profiles") : null;
  const cloudCover = coverFile ? await uploadCloudMedia(coverFile, "covers") : null;
  const photoData = photoFile && !cloudPhoto ? await imageFileToDataURL(photoFile, 420, 0.72) : "";
  const coverData = coverFile && !cloudCover ? await imageFileToDataURL(coverFile, 960, 0.7) : "";
  if (photoFile && !cloudPhoto && !photoData) return alert("Nao foi possivel processar a foto do perfil.");
  if (coverFile && !cloudCover && !coverData) return alert("Nao foi possivel processar a capa.");
  if (cloudPhoto || photoData) {
    user.photo = cloudPhoto?.url || photoData;
    user.photoRef = "";
  } else {
    user.photo = $("#editPhoto").value.trim();
    if (user.photo) user.photoRef = "";
  }
  if (cloudCover || coverData) {
    user.cover = cloudCover?.url || coverData;
    user.coverRef = "";
  } else {
    user.cover = $("#editCover").value.trim();
    if (user.cover) user.coverRef = "";
  }
  user.avatar = (user.name.match(/\b\w/g)||["A"]).slice(0,2).join("").toUpperCase();
  profileEditOpen = false;
  if (!save(d,"profile")) return;
  alert("Perfil salvo com sucesso.");
  renderProfile(user.id);
}

function renderMessages(activeId) {
  const data=db(), u=me();
  const meInDb = data.users.find(x=>x.id===u.id);
  meInDb.hiddenChats = Array.isArray(meInDb.hiddenChats) ? meInDb.hiddenChats : [];
  const chatsWithNewMessages = data.messages.filter(m => m.to === u.id && !m.read).map(m => m.from);
  meInDb.hiddenChats = meInDb.hiddenChats.filter(id => !chatsWithNewMessages.includes(id));
  if (activeId) meInDb.hiddenChats = meInDb.hiddenChats.filter(id => id !== activeId);
  const contacts=data.users.filter(x=>x.id!==u.id && !x.banned && !meInDb.hiddenChats.includes(x.id));
  if (!activeId || meInDb.hiddenChats.includes(activeId)) activeId = contacts[0]?.id || "";
  data.messages.forEach(m => {
    if (activeId && m.to === u.id && m.from === activeId) m.read = true;
  });
  if (meInDb) meInDb.unread = data.messages.filter(m => m.to === u.id && !m.read).length;
  localStorage.setItem(KEY, JSON.stringify(data));
  const msgs=data.messages.filter(m=>(m.from===u.id&&m.to===activeId)||(m.from===activeId&&m.to===u.id));
  const active=data.users.find(x=>x.id===activeId);
  $("#messagesView").innerHTML = `<div class="chat-shell">
    <div class="chat-list">
      ${contacts.map(c=>`<div class="chat-contact-wrap ${c.id === activeId ? "active" : ""}"><button class="chat-contact" data-chat="${c.id}">${avatar(c)}<span><b>@${esc(c.username)}</b><small>${esc(c.name || "")}</small></span></button><button class="chat-close" data-close-chat="${c.id}" title="Fechar conversa" aria-label="Fechar conversa com ${esc(c.username)}">&times;</button></div>`).join("") || `<p class="muted chat-list-empty">Nenhuma conversa aberta.</p>`}
    </div>
    <div class="chat-main">
      <div class="chat-head">${active ? `${avatar(active)}<div><b>Conversa com @${esc(active.username)} ${badge(active)}</b><small>${esc(active.name || "")}</small></div><button class="chat-head-close" data-close-chat="${active.id}" title="Fechar conversa" aria-label="Fechar conversa">&times;</button>` : "<span>Mensagens</span>"}</div>
      <div class="chat-messages">${msgs.map(m=>{ const sender=data.users.find(x=>x.id===m.from); return `<div class="chat-bubble ${m.from===u.id?"me":"them"}">${m.from!==u.id ? `<b>@${esc(sender?.username || "usuario")}</b>` : ""}<span>${esc(m.text)}</span><small>${fmt(m.at)}</small></div>`; }).join("") || `<p class="chat-empty">${contacts.length ? "Escolha alguem e envie a primeira mensagem." : "Voce fechou suas conversas. Elas voltam quando alguem enviar uma nova mensagem."}</p>`}</div>
      <form class="chat-form" data-send="${activeId||""}"><input placeholder="Mensagem em tempo real" ${active ? "" : "disabled"}><button class="primary" ${active ? "" : "disabled"}>Enviar</button></form>
    </div>
  </div>`;
  hydrateMedia($("#messagesView"));
  $$("[data-chat]").forEach(b => b.onclick = () => renderMessages(b.dataset.chat));
  $$("[data-close-chat]").forEach(b => b.onclick = e => { e.stopPropagation(); const d=db(); const current=d.users.find(x=>x.id===u.id); current.hiddenChats = Array.isArray(current.hiddenChats) ? current.hiddenChats : []; if (!current.hiddenChats.includes(b.dataset.closeChat)) current.hiddenChats.push(b.dataset.closeChat); save(d,"chat-close"); renderMessages(activeId === b.dataset.closeChat ? "" : activeId); });
  $(".chat-form").onsubmit = e => { e.preventDefault(); const text=$("input",e.currentTarget).value.trim(); if(!text||!activeId)return; const d=db(); d.messages.push({id:uid(),from:u.id,to:activeId,text,at:now(),read:false}); const target=d.users.find(x=>x.id===activeId); if (target) target.unread=d.messages.filter(m => m.to === activeId && !m.read).length; notify(d, activeId, u.id, "message", `@${u.username} enviou uma mensagem para voce.`); save(d,"message"); renderMessages(activeId); };
}

function renderVerified() {
  const data=db(), u=me(), order=data.orders.find(o=>o.userId===u.id&&o.status!=="canceled");
  const statusText = u.verified ? "aprovado" : order?.status === "pending" ? "aguardando aprovacao do admin" : order?.status === "rejected" ? "recusado" : "nao solicitado";
  $("#verifiedView").innerHTML = `<div class="verify-card"><h2>Central de verificado ${badge(u)}</h2><p class="muted">Solicite o verificado depois da compra. O admin precisa aprovar para liberar o selo.</p><div class="price">${u.verified?"Conta verificada":"R$ 29,90 / mes"}</div><p>Status: <b>${statusText}</b></p><button class="primary" id="buyBtn" ${u.verified || order?.status === "pending" ? "disabled" : ""}>${u.verified?"Selo ativo":order?.status === "pending"?"Solicitacao enviada":"Solicitar verificado"}</button></div>`;
  $("#buyBtn").onclick = () => $("#checkoutModal").showModal();
}
function buyVerified(e) {
  e.preventDefault(); const data=db(), u=data.users.find(x=>x.id===me().id);
  const existing = data.orders.find(o => o.userId === u.id && o.status === "pending");
  if (existing) return alert("Voce ja tem uma solicitacao pendente.");
  data.orders.unshift({id:uid(),userId:u.id,method:$("#payMethod").value,name:$("#payName").value.trim(),amount:29.90,status:"pending",createdAt:now(),approvedAt:"",rejectedAt:""});
  addActivity(data, `@${u.username} solicitou o verificado e aguarda aprovacao.`);
  $("#checkoutModal").close(); save(data,"order"); alert("Solicitacao enviada. O selo sera liberado apenas se o admin aprovar.");
}
