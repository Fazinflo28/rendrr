// The community in the UI preview: profiles, the feed, chat (with live events), creators and the Academy, kept in this
// tab with the same shapes as the API (community-api.md). Sample people only (devon_edits, mira_cuts...); no real
// emails. Tests can read and change globalThis.__demoCommunity, and serve real clips with
// globalThis.__demoCommunityVideo = { vertical, horizontal, posterV?, posterH? } (otherwise video posts show a drawn still).

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const MIN = 60_000, HOUR = 60 * MIN, DAY = 24 * HOUR;
const err = (message, code, status) => Object.assign(new Error(message), { friendly: true, code, status });
let seq = 1000;
const newId = (p) => p + (++seq).toString(36) + Math.random().toString(36).slice(2, 6);

// A still for a demo clip: a soft two colour gradient with the title on it (no real footage in the preview).
const still = (seed, title, ori) => {
  const hue = (seed * 53) % 360, [w, h] = ori === "vertical" ? [360, 640] : [640, 360];
  const t = String(title || "").replace(/[<&>"]/g, "");
  return "data:image/svg+xml," + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="hsl(${hue},55%,52%)"/><stop offset="1" stop-color="hsl(${(hue + 50) % 360},45%,16%)"/></linearGradient></defs><rect width="${w}" height="${h}" fill="url(#g)"/><text x="${w / 2}" y="${h - 40}" fill="#fff" font-family="Inter, sans-serif" font-weight="700" font-size="${ori === "vertical" ? 30 : 34}" text-anchor="middle">${t.toUpperCase()}</text></svg>`);
};

const PEOPLE = [
  ["mira_cuts", "Mira Cole", "Talking head editor. Captions that hold attention, shared free.", 18400, true],
  ["devon_edits", "Devon Park", "Podcast editor at Loud Room. Two cameras, short clips.", 12100, true],
  ["nova_frames", "Nova Reyes", "Motion designer. Titles, stings and kinetic type.", 9300, true],
  ["rio_brainrot", "Rio Santos", "Shorts all day. Split screens and fast captions.", 22800, false],
  ["saanvi_studio", "Saanvi Rao", "UGC ads for skincare and food brands.", 6100, false],
  ["leo_docs", "Leo Marsh", "Documentary editor. Slow cuts, room tone.", 4200, false],
  ["omar_motion", "Omar Haddad", "3D and motion for product launches.", 3100, false],
  ["june_talks", "June Ellis", "Podcast host learning to edit my own clips.", 1800, false],
  ["kai_ads", "Kai Brooks", "Paid social ads. Hooks in the first second.", 2500, false],
];

export function demoCommunityApi(api) {
  const now = Date.now();
  const getProfile0 = api.getProfile, listGallery0 = api.listGallery;
  const testVideo = () => globalThis.__demoCommunityVideo || null;
  const st = globalThis.__demoCommunity = {
    me: { id: "u1", handle: "ronnii_k", name: "Ronnii K", bio: "Founder at a small video studio. I edit podcasts and ads with Rendrr.", cover: null, links: { instagram: "https://instagram.com/rendrr", website: "https://rendrr.live" }, badges: ["early", "first-edit", "helper"], memberSince: now - 210 * DAY },
    users: Object.fromEntries(PEOPLE.map(([handle, name, bio, followers, verified], i) => [handle, {
      id: "cu" + i, handle, name, bio, followers, verified, photo: null, cover: null, followingCount: 40 + i * 23, memberSince: now - (400 - i * 30) * DAY,
      links: i % 2 ? { youtube: "https://youtube.com/@rendrr" } : { instagram: "https://instagram.com/rendrr", tiktok: "https://tiktok.com/@rendrr" },
      badges: i < 3 ? ["top-creator", "crowd-favourite", "first-edit", "helper"] : ["first-edit"], likes: Math.round(followers * 0.19), views: followers * 14,
    }])),
    following: new Set(["mira_cuts", "rio_brainrot"]),
    followers: 1240,
    posts: [], channels: [], messages: {}, dms: [], academy: [], uploads: {}, listeners: new Set(), handleTaken: new Set(["rendrr", "admin", "mira"]),
  };
  const meCard = () => ({ id: st.me.id, handle: st.me.handle, name: st.me.name, photo: null, bio: st.me.bio, followers: st.followers, works: 0, verified: false, isMe: true, following: false });
  const card = (h) => {
    if (h === st.me.handle) return meCard();
    const u = st.users[h]; if (!u) return null;
    return { id: u.id, handle: u.handle, name: u.name, photo: u.photo, bio: u.bio, followers: u.followers + (st.following.has(h) ? 1 : 0), works: 6, verified: u.verified, isMe: false, following: st.following.has(h) };
  };
  const team = { id: "team", handle: "rendrr", name: "Rendrr team", photo: null, bio: "News from the Rendrr team", followers: 30000, works: 0, verified: true, isMe: false, following: false };
  const author = (h) => (h === "rendrr" ? team : card(h));

  // ---- posts ----
  const P = (h, ago, text, extra = {}) => st.posts.push({ id: newId("p"), at: now - ago, h, text, video: null, template: null, likes: 0, likedBy: new Set(), parentId: null, ...extra });
  P("mira_cuts", 3 * HOUR, "New caption style is up. Words light up on the beat, and it works on any talking head. Free for everyone, tap Use to try it. #captions", { video: { ori: "horizontal", seed: 4, title: "Big pop captions" }, likes: 410 });
  P("rio_brainrot", 5 * HOUR, "Made 30 shorts from one 2 hour stream this morning. Split screen preset plus fast captions. Rendrr did the cutting, I just picked the moments. #30DayEditChallenge", { video: { ori: "vertical", seed: 7, title: "Stream to shorts" }, likes: 982 });
  P("nova_frames", DAY, "Quick tip: put your b-roll on the exact word, not before it. Viewers feel the difference even if they cannot say why. @devon_edits you called this one.", { likes: 240 });
  P("devon_edits", DAY + 2 * HOUR, "Hiring a second podcast editor for Loud Room. Must love two camera switches. Post in #jobs or DM me.", { likes: 88 });
  P("saanvi_studio", 2 * DAY, "Hook test: same ad, two openings. The one that starts mid sentence won by 41 percent. #hooks", { template: "g4", likes: 356 });
  P("leo_docs", 3 * DAY, "Finished a 12 minute short doc about a bakery that has been open since 1962. Slow cuts, room tone, no music for the first minute.", { video: { ori: "horizontal", seed: 1, title: "The 1962 bakery" }, likes: 520 });
  P("kai_ads", 4 * DAY, "Zoom on every click, captions on every step. #30DayEditChallenge day 4 done.", { likes: 130 });
  P("ronnii_k", 6 * DAY, "First week editing all my podcast clips with Rendrr. Loud Room style, two cameras. #30DayEditChallenge", { likes: 42 });
  const top = st.posts.slice();
  st.posts.push({ id: newId("p"), at: now - 2 * HOUR, h: "devon_edits", text: "This is the one I was waiting for", video: null, template: null, likes: 3, likedBy: new Set(), parentId: top[0].id });
  st.posts.push({ id: newId("p"), at: now - 4 * HOUR, h: "kai_ads", text: "How long did the render take?", video: null, template: null, likes: 1, likedBy: new Set(), parentId: top[1].id });
  st.posts.push({ id: newId("p"), at: now - 3 * HOUR, h: "rio_brainrot", text: "About 4 minutes on my laptop", video: null, template: null, likes: 5, likedBy: new Set(), parentId: top[1].id });
  top[1].likedBy.add(st.me.handle);

  let gallery = null;
  const galleryItems = async () => (gallery ||= await listGallery0().catch(() => []));
  const videoOut = (v) => {
    if (!v) return null;
    if (v.url) return { url: v.url, poster: v.poster || null, ori: v.ori };
    const t = testVideo();
    return { url: t ? (v.ori === "vertical" ? t.vertical : t.horizontal) : "", poster: t ? (v.ori === "vertical" ? t.posterV : t.posterH) || null : still(v.seed, v.title, v.ori), ori: v.ori };
  };
  const postOut = async (p) => {
    const g = p.template ? (await galleryItems()).find((x) => x.id === p.template) : null;
    return {
      id: p.id, at: p.at, author: author(p.h), text: p.text, video: videoOut(p.video),
      template: g ? { id: g.id, title: g.title, poster: g.poster || still(g.id.length * 7 + 3, g.title, g.ori === "9:16" ? "vertical" : "horizontal"), ori: g.ori } : null,
      likes: p.likes + p.likedBy.size, liked: p.likedBy.has(st.me.handle), replies: st.posts.filter((r) => r.parentId === p.id).length, parentId: p.parentId, mine: p.h === st.me.handle,
    };
  };
  const page = async (list, cursor) => {
    const sorted = list.slice().sort((a, b) => b.at - a.at);
    const from = cursor ? sorted.findIndex((p) => p.id === cursor) + 1 : 0;
    const items = sorted.slice(from, from + 6);
    return { posts: await Promise.all(items.map(postOut)), next: from + 6 < sorted.length ? items[items.length - 1].id : null };
  };
  const needMe = async () => { const u = await getProfile0().catch(() => null); if (!u) throw err("Log in to do that.", "unauthorized", 401); st.me.name = st.me.name || u.name; return u; };

  // ---- chat ----
  const C = (slug, name, topic, kind, unread, position) => st.channels.push({ id: "ch_" + slug, slug, name, topic, kind, unread, position });
  C("announcements", "announcements", "News from the Rendrr team", "announce", 1, 0);
  C("general", "general", "Say hi and talk shop", "text", 0, 1);
  C("showcase", "showcase", "Post your best edits", "text", 4, 2);
  C("feedback", "feedback", "Ask for notes on a cut", "text", 0, 3);
  C("templates", "templates", "Share and find templates", "text", 2, 4);
  C("help", "help", "Questions about Rendrr", "text", 0, 5);
  const M = (where, h, ago, text, extra = {}) => { (st.messages[where] ||= []).push({ id: newId("m"), at: now - ago, h, text, replyTo: null, attachment: null, reactions: {}, edited: false, ...extra }); return st.messages[where][st.messages[where].length - 1]; };
  M("channel:announcements", "rendrr", 2 * HOUR, "Academy is live. Free YouTube lessons from editors who use Rendrr every day. Find it in the Community menu.", { reactions: { "🎉": new Set(["mira_cuts", "devon_edits", "kai_ads"]), "🔥": new Set(["rio_brainrot"]) } });
  M("channel:general", "mira_cuts", 70 * MIN, "Morning editors. What is everyone cutting today?", { reactions: { "👋": new Set(["devon_edits", "nova_frames"]) } });
  M("channel:general", "rio_brainrot", 68 * MIN, "30 shorts from one stream. Send help", { reactions: { "😂": new Set(["mira_cuts", "saanvi_studio", st.me.handle]) } });
  M("channel:general", "rio_brainrot", 67 * MIN, "Rendrr is doing the cutting at least");
  const q = M("channel:general", "saanvi_studio", 55 * MIN, "A skincare UGC batch. @ronnii_k did you end up trying the big pop captions on your podcast clients?");
  M("channel:general", st.me.handle, 50 * MIN, "Yes, on Loud Room. Client approved on the first version", { replyTo: q.id, reactions: { "🙌": new Set(["saanvi_studio", "devon_edits"]) } });
  M("channel:general", "devon_edits", 40 * MIN, "Same here. Speaker switches plus big pop is my default now #podcast");
  M("channel:showcase", "nova_frames", 3 * HOUR, "Kinetic type intro for a SaaS launch", { reactions: { "🔥": new Set(["mira_cuts", "kai_ads"]) } });
  M("channel:showcase", "leo_docs", 2 * HOUR, "Opening of my bakery doc. No music for the first minute");
  M("channel:feedback", "kai_ads", DAY, "Can someone look at my hook? First second feels slow.");
  M("channel:templates", "rio_brainrot", 5 * HOUR, "Split screen preset is in Templates now");
  M("channel:help", "june_talks", 30 * MIN, "My renders went to the cloud, how do I keep them on my laptop?");
  M("channel:help", "devon_edits", 25 * MIN, "Keep the Rendrr app open. It renders on your computer when the app is open.");
  st.dms.push({ id: "dm_devon", h: "devon_edits", unread: 2 }, { id: "dm_saanvi", h: "saanvi_studio", unread: 0 });
  M("dm:dm_devon", "devon_edits", 3 * HOUR, "Hey, saw your Loud Room clips. Want to trade presets?");
  M("dm:dm_devon", st.me.handle, 170 * MIN, "Sure, sending my caption style now");
  M("dm:dm_devon", "devon_edits", 160 * MIN, "Amazing, thank you");
  M("dm:dm_saanvi", "saanvi_studio", DAY, "Are you taking UGC editing work this month?");

  const handles = () => [st.me.handle, ...Object.keys(st.users)];
  const mentionsOf = (text) => [...new Set([...String(text).matchAll(/@([a-z0-9_]{3,24})/g)].map((m) => m[1]).filter((h) => handles().includes(h)))];
  const msgOut = (where, m) => {
    const list = st.messages[where] || [];
    const r = m.replyTo ? list.find((x) => x.id === m.replyTo) : null;
    return {
      id: m.id, at: m.at, author: author(m.h), text: m.text, mentions: mentionsOf(m.text),
      replyTo: r ? { id: r.id, author: { handle: author(r.h).handle, name: author(r.h).name }, text: r.text.slice(0, 140) } : null,
      attachment: m.attachment, reactions: Object.entries(m.reactions).filter(([, s]) => s.size).map(([emoji, s]) => ({ emoji, count: s.size, mine: s.has(st.me.handle) })),
      mine: m.h === st.me.handle, edited: m.edited,
    };
  };
  const emit = (e) => setTimeout(() => st.listeners.forEach((f) => { try { f(e); } catch { /* a page's handler */ } }), 30);
  const findMsg = (id) => { for (const [where, list] of Object.entries(st.messages)) { const m = list.find((x) => x.id === id); if (m) return { where, m, list }; } return null; };
  const msgPage = (where, before) => {
    const list = st.messages[where] || [];
    const end = before ? list.findIndex((m) => m.id === before) : list.length;
    const from = Math.max(0, end - 30);
    return { messages: list.slice(from, end).map((m) => msgOut(where, m)), more: from > 0 };
  };
  const dmOut = (d) => { const list = st.messages["dm:" + d.id] || []; const l = list[list.length - 1]; return { id: d.id, other: card(d.h), last: l ? { text: l.text || (l.attachment ? "Sent a file" : ""), at: l.at, mine: l.h === st.me.handle } : null, unread: d.unread }; };
  const REPLIES = ["Love that", "Same here", "Great idea", "Saving this", "Can you share the style?", "Nice one"];
  const post = (where, h, body) => {
    const text = String(body.text || "").trim();
    const up = body.attachmentKey ? st.uploads[body.attachmentKey] : null;
    if (!text && !up) throw err("Write a message first.", "invalid-input", 400);
    if (text.length > 2000) throw err("Keep a message under 2000 characters.", "invalid-input", 400);
    const m = { id: newId("m"), at: Date.now(), h, text, replyTo: body.replyToId || null, reactions: {}, edited: false,
      attachment: up ? { url: up.url, name: body.attachmentName || up.name, kind: /^image\//.test(up.type) ? "image" : /^video\//.test(up.type) ? "video" : "file", size: up.size } : null };
    (st.messages[where] ||= []).push(m);
    const out = msgOut(where, m);
    emit({ type: "message", where, message: out });
    return out;
  };
  // Someone answers a DM, or a person you @mention in a channel, a moment later (live, as the server's stream does).
  const answer = (where, text) => {
    const isDm = where.startsWith("dm:");
    const who = isDm ? st.dms.find((d) => "dm:" + d.id === where)?.h : mentionsOf(text).find((h) => h !== st.me.handle);
    if (!who || globalThis.__demoNoReplies) return;
    setTimeout(() => { const m = post(where, who, { text: REPLIES[Math.floor(Math.random() * REPLIES.length)] }); if (isDm) { const d = st.dms.find((x) => "dm:" + x.id === where); if (d) d.unread++; } void m; }, 1400);
  };

  // ---- academy ----
  st.categories = ["Getting started", "Captions", "Claude and MCP", "Shorts", "B-roll"];
  const A = (title, category, minutes, n) => st.academy.push({ id: "ac" + n, youtubeId: "rndrDemo" + String(n).padStart(3, "0"), title, category, minutes, position: n });
  A("How to make your first edit (3 ways)", "Getting started", 9, 1);
  A("Captions that pop: 5 styles that hold attention", "Captions", 11, 2);
  A("How to make faceless shorts with Claude and Rendrr", "Claude and MCP", 13, 3);
  A("One podcast into ten shorts in four minutes", "Shorts", 13, 4);
  A("B-roll on the exact word, not before it", "B-roll", 8, 5);
  A("Connect Rendrr to ChatGPT and Gemini", "Claude and MCP", 7, 6);
  A("Match the look of any photo", "Getting started", 8, 7);
  A("Split screen brainrot in one prompt", "Shorts", 8, 8);
  if (globalThis.__demoAcademyEmpty) st.academy.length = 0;

  const profileOut = (h) => {
    if (h === st.me.handle) {
      const mine = st.posts.filter((p) => p.h === h && !p.parentId);
      return { ...meCard(), cover: st.me.cover, links: st.me.links, badges: st.me.badges, memberSince: st.me.memberSince, following: st.following.size, followersCount: st.followers, likes: mine.reduce((n, p) => n + p.likes + p.likedBy.size, 0) + 96, followingMe: false };
    }
    const u = st.users[h]; if (!u) return null;
    const c = card(h);
    return { ...c, following: u.followingCount, followedByMe: c.following, cover: u.cover, links: u.links, badges: u.badges, memberSince: u.memberSince, followersCount: c.followers, likes: u.likes, followingMe: ["devon_edits", "saanvi_studio"].includes(h) };
  };
  const worksOf = async (h) => {
    const all = await galleryItems();
    if (h === st.me.handle) return all.filter((g) => g.mine).map((g) => ({ ...g, author: st.me.name }));
    const i = Object.keys(st.users).indexOf(h); if (i < 0) return [];
    const n = Object.keys(st.users).length;
    return all.filter((g, k) => !g.mine && k % n === i % n || (!g.mine && k % 4 === i % 4 && i < 3)).slice(0, 9).map((g) => ({ ...g, author: st.users[h].name }));
  };
  const keep = (file) => { const key = "demo-up/" + newId("f"); st.uploads[key] = { url: URL.createObjectURL(file), name: file.name, type: file.type, size: file.size }; return key; };

  Object.assign(api, {
    getMyCommunityProfile: async () => { await wait(120); const u = await needMe(); if (u?.name && st.me.name === "Ronnii K") st.me.name = u.name; return profileOut(st.me.handle); },
    updateMyCommunityProfile: async (b) => {
      await wait(200); await needMe();
      if (b.handle !== undefined) {
        const h = String(b.handle).trim().toLowerCase();
        if (!/^[a-z0-9_]{3,24}$/.test(h)) throw err("A handle is 3 to 24 letters, numbers or _.", "invalid-input", 400);
        if (h !== st.me.handle && (st.users[h] || st.handleTaken.has(h))) throw err("That handle is taken.", "handle-taken", 409);
        st.posts.forEach((p) => { if (p.h === st.me.handle) p.h = h; });
        Object.values(st.messages).forEach((l) => l.forEach((m) => { if (m.h === st.me.handle) m.h = h; }));
        st.me.handle = h;
      }
      if (b.name !== undefined) st.me.name = String(b.name).trim().slice(0, 60) || st.me.name;
      if (b.bio !== undefined) st.me.bio = String(b.bio).slice(0, 280);
      if (b.links) st.me.links = Object.fromEntries(Object.entries(b.links).filter(([, v]) => v));
      if (b.coverKey) st.me.cover = st.uploads[b.coverKey]?.url || null;
      return profileOut(st.me.handle);
    },
    uploadProfileCover: async (file, onProgress) => {
      if (!/^image\//.test(file.type)) throw err("Pick a picture (JPG, PNG or WebP).");
      onProgress?.(50); await wait(200); onProgress?.(100);
      return api.updateMyCommunityProfile({ coverKey: keep(file) });
    },
    getPublicProfile: async (h) => { await wait(150); const p = profileOut(String(h).toLowerCase()); if (!p) throw err("There is no one with that handle.", "not-found", 404); return p; },
    listUserWorks: async (h) => { await wait(150); return worksOf(h); },
    listUserShorts: async (h) => { await wait(150); return (await worksOf(h)).filter((g) => g.ori === "9:16"); },
    listUserPosts: async (h, cursor) => { await wait(150); return page(st.posts.filter((p) => p.h === h && !p.parentId), cursor); },
    listFollowers: async () => Object.keys(st.users).slice(0, 5).map(card),
    listFollowing: async (h) => (h === st.me.handle ? [...st.following].map(card) : Object.keys(st.users).slice(2, 6).map(card)),
    setFollow: async (h, on) => {
      await wait(120); await needMe();
      if (!st.users[h]) throw err("There is no one with that handle.", "not-found", 404);
      if (on) st.following.add(h); else st.following.delete(h);
      return { following: on, followers: card(h).followers };
    },

    getFeed: async (tab = "foryou", cursor) => {
      await wait(160);
      let list = st.posts.filter((p) => !p.parentId);
      if (tab === "following") { await needMe(); list = list.filter((p) => st.following.has(p.h) || p.h === st.me.handle); }
      return page(list, cursor);
    },
    createPost: async (b) => {
      await wait(200); await needMe();
      const text = String(b.text || "").trim();
      if (!text && !b.videoKey && !b.galleryItemId) throw err("Write something first.", "invalid-input", 400);
      if (text.length > 1000) throw err("Keep a post under 1000 characters.", "invalid-input", 400);
      const up = b.videoKey ? st.uploads[b.videoKey] : null;
      const p = { id: newId("p"), at: Date.now(), h: st.me.handle, text, video: up ? { url: up.url, poster: null, ori: b.ori === "vertical" ? "vertical" : "horizontal" } : null, template: b.galleryItemId || null, likes: 0, likedBy: new Set(), parentId: b.parentId || null };
      st.posts.push(p);
      return postOut(p);
    },
    uploadPostVideo: async (file, onProgress) => {
      if (!/^video\/(mp4|quicktime|webm)$/.test(file.type)) throw err("Pick an MP4, MOV or WebM video.");
      for (const pct of [25, 60, 100]) { await wait(120); onProgress?.(pct); }
      return keep(file);
    },
    getPost: async (id) => { await wait(120); const p = st.posts.find((x) => x.id === id); if (!p) throw err("That post is gone.", "not-found", 404); return { post: await postOut(p), replies: await Promise.all(st.posts.filter((r) => r.parentId === id).sort((a, b) => a.at - b.at).map(postOut)) }; },
    deletePost: async (id) => { await wait(120); const i = st.posts.findIndex((x) => x.id === id && x.h === st.me.handle); if (i < 0) throw err("You can only delete your own posts.", "forbidden", 403); st.posts.splice(i, 1); return { ok: true }; },
    likePost: async (id, on = true) => { await wait(80); await needMe(); const p = st.posts.find((x) => x.id === id); if (!p) throw err("That post is gone.", "not-found", 404); if (on) p.likedBy.add(st.me.handle); else p.likedBy.delete(st.me.handle); return { likes: p.likes + p.likedBy.size, liked: on }; },
    getTrending: async () => {
      await wait(120);
      const counts = {};
      st.posts.filter((p) => p.at > Date.now() - 7 * DAY).forEach((p) => (p.text.match(/#[A-Za-z0-9_]+/g) || []).forEach((t) => { counts[t.slice(1)] = (counts[t.slice(1)] || 0) + 1; }));
      return { tags: Object.entries(counts).sort((a, b) => b[1] - a[1]).slice(0, 5).map(([tag, posts]) => ({ tag, posts })), creators: Object.keys(st.users).slice(0, 3).map(card) };
    },
    getFollowSuggestions: async () => { await wait(120); return Object.keys(st.users).filter((h) => !st.following.has(h)).slice(0, 3).map(card); },

    listChannels: async () => { await wait(120); await needMe(); return { channels: st.channels.map((c) => ({ ...c })), dms: st.dms.map(dmOut).sort((a, b) => (b.last?.at || 0) - (a.last?.at || 0)) }; },
    listChannelMessages: async (slug, before) => {
      await wait(150); await needMe();
      const c = st.channels.find((x) => x.slug === slug); if (!c) throw err("That channel does not exist.", "not-found", 404);
      c.unread = 0; return msgPage("channel:" + slug, before);
    },
    sendChannelMessage: async (slug, b) => {
      await wait(120); const u = await needMe();
      const c = st.channels.find((x) => x.slug === slug); if (!c) throw err("That channel does not exist.", "not-found", 404);
      if (c.kind === "announce" && !u.admin) throw err("Only the Rendrr team posts here.", "forbidden", 403);
      const out = post("channel:" + slug, st.me.handle, b); answer("channel:" + slug, b.text); return out;
    },
    uploadChatFile: async (file, onProgress) => { if (file.size > 50 * 1024 * 1024) throw err("That file is over 50 MB. Pick a smaller one."); onProgress?.(100); await wait(120); return { key: keep(file), name: file.name }; },
    reactToMessage: async (id, emoji) => {
      await wait(60); await needMe();
      const f = findMsg(id); if (!f) throw err("That message is gone.", "not-found", 404);
      const s = (f.m.reactions[emoji] ||= new Set());
      if (s.has(st.me.handle)) s.delete(st.me.handle); else s.add(st.me.handle);
      const reactions = msgOut(f.where, f.m).reactions;
      emit({ type: "react", id, reactions });
      return { reactions };
    },
    editMessage: async (id, text) => {
      await wait(100); const f = findMsg(id);
      if (!f || f.m.h !== st.me.handle) throw err("You can only edit your own messages.", "forbidden", 403);
      if (!String(text).trim()) throw err("Write a message first.", "invalid-input", 400);
      f.m.text = String(text).trim(); f.m.edited = true;
      const out = msgOut(f.where, f.m); emit({ type: "edit", message: out }); return out;
    },
    deleteMessage: async (id) => {
      await wait(100); const u = await needMe(); const f = findMsg(id);
      if (!f || (f.m.h !== st.me.handle && !u.admin)) throw err("You can only delete your own messages.", "forbidden", 403);
      f.list.splice(f.list.indexOf(f.m), 1); emit({ type: "delete", id }); return { ok: true };
    },
    openDm: async (h) => {
      await wait(150); await needMe();
      if (!st.users[h]) throw err("There is no one with that handle.", "not-found", 404);
      let d = st.dms.find((x) => x.h === h);
      if (!d) { d = { id: "dm_" + h, h, unread: 0 }; st.dms.unshift(d); }
      return dmOut(d);
    },
    listDmMessages: async (id, before) => { await wait(150); await needMe(); const d = st.dms.find((x) => x.id === id); if (!d) throw err("That conversation is gone.", "not-found", 404); d.unread = 0; return msgPage("dm:" + id, before); },
    sendDmMessage: async (id, b) => { await wait(120); await needMe(); const out = post("dm:" + id, st.me.handle, b); answer("dm:" + id, b.text); return out; },
    readChatLive: (onEvent, signal) => new Promise((resolve) => {
      st.listeners.add(onEvent);
      const stop = () => { st.listeners.delete(onEvent); resolve(); };
      if (signal.aborted) stop(); else signal.addEventListener("abort", stop, { once: true });
    }),

    listCreators: async (sort = "top", q = "") => {
      await wait(150);
      const qq = q.trim().toLowerCase();
      let list = Object.keys(st.users).filter((h) => !qq || h.includes(qq) || st.users[h].name.toLowerCase().includes(qq) || st.users[h].bio.toLowerCase().includes(qq));
      const u = (h) => st.users[h];
      list.sort((a, b) => (sort === "new" ? u(b).memberSince - u(a).memberSince : sort === "rising" ? (u(b).likes / (u(b).followers + 1)) - (u(a).likes / (u(a).followers + 1)) + (b.length - a.length) * 0.001 : u(b).followers - u(a).followers));
      const all = await galleryItems();
      return list.map((h, i) => ({ ...card(h), likes: u(h).likes, views: u(h).views, cover: null,
        topWorks: all.filter((g, k) => k % Object.keys(st.users).length === Object.keys(st.users).indexOf(h) % Object.keys(st.users).length || (k + i) % 5 === 0).slice(0, 7).map((g, k) => ({ id: g.id, ori: g.ori, poster: g.poster || still(k * 3 + i * 11 + 2, g.title, g.ori === "9:16" ? "vertical" : "horizontal") })) }));
    },
    getAcademy: async () => { await wait(120); return { videos: st.academy.slice().sort((a, b) => a.position - b.position), categories: st.categories.slice() }; },
    addAcademyVideo: async (url, category) => {
      await wait(250); const u = await needMe(); if (!u.admin) throw err("Only Rendrr's team can add lessons.", "forbidden", 403);
      const m = String(url).match(/(?:youtu\.be\/|youtube\.com\/(?:watch\?v=|shorts\/|embed\/))([A-Za-z0-9_-]{11})/);
      if (!m) throw err("Paste a YouTube link (youtube.com or youtu.be).", "invalid-input", 400);
      const cat = String(category || "").trim() || "Getting started";
      if (!st.categories.includes(cat)) st.categories.push(cat);
      const v = { id: newId("ac"), youtubeId: m[1], title: "New lesson " + (st.academy.length + 1), category: cat, minutes: null, position: st.academy.length + 1 };
      st.academy.push(v); return v;
    },
    removeAcademyVideo: async (id) => { await wait(150); const u = await needMe(); if (!u.admin) throw err("Only Rendrr's team can remove lessons.", "forbidden", 403); st.academy = st.academy.filter((v) => v.id !== id); return { ok: true }; },
  });
}
