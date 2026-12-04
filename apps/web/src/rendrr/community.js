/* ===================== community: feed + chat hub, Creators, Academy ===================== */
// /feed (For you | Following), /feed/c/:slug and /feed/dm/:id share one page: channels and DMs on the left (a drawer on
// phones), the feed or the chat in the middle, trending and who to follow on the right. /creators and /academy too.
// Logged out the feed, Creators and Academy are readable; posting, following and chat ask to log in.
import { useState, useEffect, useRef, useCallback, useMemo, html, Icon, Btn, Seg, Modal, EmptyState, ErrorState, useToast, useNav, useApp, useAsync } from "./ui";
import { Avatar, Verified, RichText, FollowBtn, InViewVideo, WorkTile, ProfileLink, fmtK, ago, washOf, videoOri, SOCIAL_KEYS } from "./community-ui";
import { ChatPane, NewDmModal } from "./chat";
import { StyleVideo } from "./screens";
import { api } from "./api";
import { RI } from "./rendrrIcons";

/* ---------- posts ---------- */
export function PostCard({ post, onChange, onDelete, onTag, compact = false }) {
  const { requireUser, user } = useApp(); const { go } = useNav(); const toast = useToast();
  const [open, setOpen] = useState(false); const [burst, setBurst] = useState(0); const [thread, setThread] = useState(null); const [reply, setReply] = useState(""); const [sending, setSending] = useState(false); const [confirm, setConfirm] = useState(false);
  const p = post; const a = p.author || {};
  const like = (e) => {
    e.stopPropagation();
    requireUser(async () => {
      const want = !p.liked; onChange({ ...p, liked: want, likes: p.likes + (want ? 1 : -1) }); if (want) setBurst((n) => n + 1);
      try { const r = await api.likePost(p.id, want); onChange({ ...p, ...r }); } catch (er) { onChange(p); toast(er.message); }
    });
  };
  const toggleThread = async () => {
    const next = !open; setOpen(next);
    if (next && !thread) { try { const r = await api.getPost(p.id); setThread(r.replies || []); } catch (er) { toast(er.message); setThread([]); } }
  };
  const sendReply = () => requireUser(async () => {
    const t = reply.trim(); if (!t || sending) return; setSending(true);
    try { const r = await api.createPost({ text: t, parentId: p.id }); if (!thread) { try { const full = await api.getPost(p.id); setThread(full.replies || [r]); } catch { setThread([r]); } } else setThread((l) => [...(l || []), r]); setOpen(true); setReply(""); onChange({ ...p, replies: (p.replies || 0) + 1 }); }
    catch (er) { toast(er.message); } finally { setSending(false); }
  });
  const del = async () => { setConfirm(false); try { await api.deletePost(p.id); onDelete?.(p); toast("Post deleted"); } catch (er) { toast(er.message); } };
  const mine = p.mine || (user && a.isMe);
  return html`<article class=${"cm-post" + (compact ? " compact" : "")} data-post=${p.id}>
    <div class="cm-post-h">
      <${ProfileLink} handle=${a.handle} className="cm-post-av"><${Avatar} user=${a} size=${compact ? 32 : 44} /><//>
      <div class="who"><${ProfileLink} handle=${a.handle} className="nm">${a.name || a.handle}<${Verified} on=${a.verified} /><//><small>@${a.handle} · ${ago(p.at)}</small></div>
      ${!mine && !compact && html`<${FollowBtn} user=${a} on=${a.following} onChange=${(r) => onChange({ ...p, author: { ...a, following: r.following, followers: r.followers } }, a.handle)} />`}
      ${mine && html`<button type="button" class="cm-ib cm-post-del" aria-label="Delete post" data-delete-post=${p.id} onClick=${() => setConfirm(true)}><${Icon} name="trash" size="17" /></button>`}
    </div>
    ${p.text && html`<p class="cm-post-tx"><${RichText} text=${p.text} onTag=${onTag} /></p>`}
    ${p.video && html`<div class=${"cm-post-md " + (p.video.ori === "vertical" ? "v" : "h")}><${InViewVideo} src=${p.video.url} poster=${p.video.poster} ori=${p.video.ori === "vertical" ? "vertical" : "horizontal"} /></div>`}
    ${p.template && html`<div class=${"cm-post-md tpl " + (p.template.ori === "9:16" || p.template.ori === "vertical" ? "v" : "h")}>
      <button type="button" class="cm-tpl-media" aria-label=${"Open " + p.template.title + " on Explore"} onClick=${() => go("/explore?side=community&v=" + encodeURIComponent(p.template.id))} style=${{ aspectRatio: p.template.ori === "9:16" || p.template.ori === "vertical" ? "9 / 16" : "16 / 9", background: washOf(p.template.id) }}>${p.template.poster && html`<img src=${p.template.poster} alt="" loading="lazy" />`}</button>
      <div class="cm-tpl-cap"><b>${p.template.title}</b><${Btn} size="sm" icon="spark" data-use-template=${p.template.id} onClick=${() => go("/explore?side=community&v=" + encodeURIComponent(p.template.id))}>Recreate<//></div>
    </div>`}
    <div class="cm-post-ac">
      <button type="button" key=${"lk" + burst} class=${"lk" + (p.liked ? " on" : "") + (burst && p.liked ? " burst" : "")} aria-pressed=${!!p.liked} aria-label=${p.liked ? "Unlike" : "Like"} data-like=${p.id} onClick=${like}><${Icon} name=${p.liked ? "heartFill" : "heart"} size="20" />${fmtK(p.likes)}<i class="ringb" aria-hidden="true" />${[0, 60, 120, 180, 240, 300].map((a) => html`<i key=${a} class="dotb" style=${{ "--a": a + "deg" }} aria-hidden="true" />`)}</button>
      ${!p.parentId && html`<button type="button" aria-expanded=${open} aria-label="Replies" data-replies=${p.id} onClick=${toggleThread}><${Icon} name="bubble" size="20" />${fmtK(p.replies || 0)}</button>`}
    </div>
    ${!p.parentId && !compact && !open && html`<div class="cm-cmts">${(p.replies || 0) > 0 && html`<button type="button" class="cm-vall" data-view-comments=${p.id} onClick=${toggleThread}>View all ${fmtK(p.replies)} ${p.replies === 1 ? "comment" : "comments"}</button>`}
      <div class="cm-reply-in"><input class="input sm" placeholder=${user ? "Add a comment" : "Log in to comment"} aria-label="Add a comment" maxLength="1000" value=${reply} onFocus=${() => !user && requireUser(() => {})} onInput=${(e) => setReply(e.target.value)} onKeyDown=${(e) => e.key === "Enter" && sendReply()} /><${Btn} size="sm" kind="secondary" data-send-comment=${p.id} disabled=${sending || !reply.trim()} onClick=${sendReply}>Post<//></div></div>`}
    ${open && html`<div class="cm-thread">
      ${thread === null ? html`<div class="skeleton sk-line" style="width:50%" />` : thread.map((r) => html`<div key=${r.id} class="cm-reply" data-reply-id=${r.id}><${ProfileLink} handle=${r.author?.handle}><${Avatar} user=${r.author} size=${28} /><//><div><div class="cm-reply-h"><${ProfileLink} handle=${r.author?.handle} className="nm">${r.author?.name || r.author?.handle}<//><small>${ago(r.at)}</small></div><p><${RichText} text=${r.text} onTag=${onTag} /></p></div></div>`)}
      <div class="cm-reply-in"><input class="input sm" placeholder=${user ? "Write a reply" : "Log in to reply"} aria-label="Write a reply" maxLength="1000" value=${reply} onFocus=${() => !user && requireUser(() => {})} onInput=${(e) => setReply(e.target.value)} onKeyDown=${(e) => e.key === "Enter" && sendReply()} /><${Btn} size="sm" kind="secondary" data-send-reply=${p.id} disabled=${sending || !reply.trim()} onClick=${sendReply}>Reply<//></div>
    </div>`}
    ${confirm && html`<${Modal} title="Delete this post?" sub="It goes from the feed and your profile, with its replies." onClose=${() => setConfirm(false)} footer=${html`<${Btn} kind="secondary" onClick=${() => setConfirm(false)}>Keep it<//><${Btn} id="post-delete-yes" onClick=${del}>Delete<//>`}><p class="cm-quote">${p.text || "A video post"}</p><//>`}
  </article>`;
}

/** Pick one of your own Explore videos to share in a post. */
function ShareExploreModal({ onClose, onPick }) {
  const { go } = useNav();
  const q = useAsync(() => api.listGallery().then((l) => (l || []).filter((g) => g.mine)), []);
  return html`<${Modal} title="Share an Explore video" sub="Pick one of the videos you published." onClose=${onClose} wide>
    ${q.status === "loading" ? html`<div class="skeleton" style="height:160px;border-radius:14px" />`
    : !q.data?.length ? html`<${EmptyState} icon="globe" title="You have not published a video yet" text="Publish a finished edit on Explore, then share it here." action=${html`<${Btn} size="sm" onClick=${() => { onClose(); go("/explore?side=community"); }}>Go to Explore<//>`} />`
    : html`<div class="cm-pick-grid">${q.data.map((g) => html`<button key=${g.id} type="button" class="cm-pick" data-pick=${g.id} onClick=${() => onPick(g)}><span class="m" style=${{ aspectRatio: g.ori === "9:16" ? "9 / 16" : "16 / 9" }}>${g.poster ? html`<img src=${g.poster} alt="" />` : g.style ? html`<${StyleVideo} s=${g.style} ori=${g.ori} className="fill" />` : null}</span><b>${g.title}</b></button>`)}</div>`}
  <//>`;
}

/** The box at the top of the feed: text, a video from your computer or one of your Explore videos. */
function PostComposer({ me, onPosted }) {
  const { user, requireUser } = useApp(); const toast = useToast();
  const [text, setText] = useState(""); const [vid, setVid] = useState(null); const [tpl, setTpl] = useState(null); const [pick, setPick] = useState(false); const [busy, setBusy] = useState(false);
  const fileRef = useRef(null); const ta = useRef(null);
  useEffect(() => { const f = () => ta.current?.focus(); window.addEventListener("rendrr:new-post", f); return () => window.removeEventListener("rendrr:new-post", f); }, []);
  const chooseVideo = async (file) => {
    if (!file) return;
    if (!/^video\/(mp4|quicktime|webm)$/.test(file.type)) { toast("Pick an MP4, MOV or WebM video."); return; }
    if (file.size > 500 * 1024 * 1024) { toast("That video is over 500 MB. Pick a shorter one."); return; }
    setTpl(null);
    const ori = await videoOri(file); const preview = URL.createObjectURL(file);
    setVid({ name: file.name, ori, preview, pct: 0, key: null });
    try { const key = await api.uploadPostVideo(file, (pct) => setVid((v) => (v ? { ...v, pct } : v))); setVid((v) => (v ? { ...v, key, pct: 100 } : v)); }
    catch (er) { setVid(null); toast(er.message); }
  };
  const post = () => requireUser(async () => {
    const t = text.trim(); if (busy || (!t && !vid && !tpl)) return;
    if (vid && !vid.key) { toast("One moment, the video is still uploading."); return; }
    setBusy(true);
    try {
      const p = await api.createPost({ text: t, ...(vid ? { videoKey: vid.key, ori: vid.ori } : {}), ...(tpl ? { galleryItemId: tpl.id } : {}) });
      setText(""); setVid(null); setTpl(null); if (ta.current) ta.current.style.height = "";
      onPosted(p); toast("Posted", { icon: "check", tone: "brand" });
    } catch (er) { toast(er.message); } finally { setBusy(false); }
  });
  const left = 1000 - text.length;
  return html`<div class="cm-cmp2" id="post-composer">
    <${Avatar} user=${me || (user ? { name: user.name } : null)} size=${44} />
    <div class="t">
      <textarea ref=${ta} id="post-input" placeholder=${user ? "What are you editing today?" : "Log in to post"} aria-label="New post" maxLength="1000" value=${text} onFocus=${() => !user && requireUser(() => {})} onInput=${(e) => { setText(e.target.value); e.target.style.height = "auto"; e.target.style.height = Math.min(e.target.scrollHeight, 320) + "px"; }} />
      ${vid && html`<div class="cm-cmp-att"><span class=${"pv " + vid.ori}><video src=${vid.preview} muted playsInline preload="metadata" /></span><span class="an"><b>${vid.name}</b><small>${vid.key ? (vid.ori === "vertical" ? "Vertical video" : "Horizontal video") : "Uploading " + vid.pct + "%"}</small></span><button type="button" class="cm-ib" aria-label="Remove video" onClick=${() => setVid(null)}><${Icon} name="x" size="15" /></button></div>`}
      ${tpl && html`<div class="cm-cmp-att"><span class=${"pv " + (tpl.ori === "9:16" ? "vertical" : "horizontal")}>${tpl.poster ? html`<img src=${tpl.poster} alt="" />` : tpl.style ? html`<${StyleVideo} s=${tpl.style} ori=${tpl.ori} className="fill" />` : null}</span><span class="an"><b>${tpl.title}</b><small>From your Explore videos</small></span><button type="button" class="cm-ib" aria-label="Remove video" onClick=${() => setTpl(null)}><${Icon} name="x" size="15" /></button></div>`}
      <div class="row2">
        <button type="button" class="cm-ib" aria-label="Add a video" title="Add a video" id="post-video" onClick=${() => requireUser(() => fileRef.current?.click())}><${Icon} name="rMulticam" size="19" /></button>
        <input ref=${fileRef} type="file" hidden id="post-file" accept="video/mp4,video/quicktime,video/webm" onChange=${(e) => { chooseVideo(e.target.files?.[0]); e.target.value = ""; }} />
        <button type="button" class="cm-ib" aria-label="Share one of your Explore videos" title="Share one of your Explore videos" id="post-explore" onClick=${() => requireUser(() => setPick(true))}><${Icon} name="globe" size="19" /></button>
        ${left < 150 && html`<small class=${"cm-left" + (left < 0 ? " over" : "")}>${left}</small>`}
        <${Btn} size="sm" id="post-send" disabled=${busy || (!text.trim() && !vid && !tpl) || (vid && !vid.key)} onClick=${post}>${busy ? "Posting…" : "Post"}<//>
      </div>
    </div>
    ${pick && html`<${ShareExploreModal} onClose=${() => setPick(false)} onPick=${(g) => { setVid(null); setTpl(g); setPick(false); }} />`}
  </div>`;
}

/** The feed: For you, Following or your own posts; optionally only posts with a #tag. */
function Feed({ tab, setTab, me, tag, setTag }) {
  const { user, requireUser } = useApp(); const toast = useToast();
  const [posts, setPosts] = useState(null); const [next, setNext] = useState(null); const [error, setError] = useState(null); const [more, setMore] = useState(false);
  const fetchPage = (cursor) => (tab === "mine" ? api.listUserPosts(me?.handle, cursor) : api.getFeed(tab, cursor));
  const load = () => {
    if (tab === "mine" && !me?.handle) return;
    setPosts(null); setError(null);
    fetchPage(null).then((r) => { setPosts(r.posts || []); setNext(r.next || null); }).catch(setError);
  };
  useEffect(() => { if (tab !== "foryou" && !user) { setTab("foryou"); return; } load(); }, [tab, user?.id, me?.handle]);
  const loadMore = async () => { if (!next || more) return; setMore(true); try { const r = await fetchPage(next); setPosts((l) => [...(l || []), ...(r.posts || []).filter((p) => !(l || []).some((x) => x.id === p.id))]); setNext(r.next || null); } catch (er) { toast(er.message); } finally { setMore(false); } };
  // More come in as the end of the list scrolls into view.
  const end = useRef(null);
  useEffect(() => { const el = end.current; if (!el || !next || typeof IntersectionObserver === "undefined") return; const io = new IntersectionObserver(([e]) => e.isIntersecting && loadMore(), { rootMargin: "400px" }); io.observe(el); return () => io.disconnect(); }, [next, posts]);
  // A follow changes that person on every post of theirs.
  const change = (p, followHandle) => setPosts((l) => l.map((x) => (x.id === p.id ? p : followHandle && x.author?.handle === followHandle ? { ...x, author: { ...x.author, following: p.author.following, followers: p.author.followers } } : x)));
  const shown = (posts || []).filter((p) => !tag || new RegExp("(^|[^\\p{L}\\p{N}_])#" + tag.replace(/[^\p{L}\p{N}_]/gu, "") + "(?![\\p{L}\\p{N}_])", "iu").test(p.text || ""));
  return html`<div class="cm-feed">
    <${PostComposer} me=${me} onPosted=${(p) => { if (tab === "following" || tab === "mine" || tab === "foryou") setPosts((l) => [p, ...(l || [])]); }} />
    <div class="cm-tabs" role="tablist">
      ${[["foryou", "For you"], ["following", "Following"]].map(([k, l]) => html`<button key=${k} type="button" role="tab" aria-selected=${tab === k} class=${tab === k ? "on" : ""} data-tab=${k} onClick=${() => (k === "following" ? requireUser(() => setTab(k)) : setTab(k))}>${l}</button>`)}
    </div>
    ${tag && html`<div class="cm-tagbar">Posts with <b>#${tag}</b><button type="button" class="cm-ib" aria-label="Show all posts" id="clear-tag" onClick=${() => setTag(null)}><${Icon} name="x" size="15" /></button></div>`}
    ${error ? html`<${ErrorState} error=${error} onRetry=${load} />`
    : posts === null ? html`<div class="cm-post-sk" aria-busy="true">${[0, 1, 2].map((i) => html`<div key=${i} class="cm-post"><div class="row" style="gap:12px"><div class="skeleton" style="width:44px;height:44px;border-radius:50%" /><div class="col" style="flex:1;gap:6px"><div class="skeleton sk-line" style="width:30%" /><div class="skeleton sk-line" style="width:18%" /></div></div><div class="skeleton" style="height:${i === 1 ? 260 : 60}px;border-radius:16px;margin-top:14px" /></div>`)}</div>`
    : shown.length === 0 ? html`<${EmptyState} icon=${tab === "following" ? "shared" : tag ? "search" : "feed"} title=${tag ? "No posts with #" + tag + " yet" : tab === "following" ? "Follow people to fill this" : tab === "mine" ? "You have not posted yet" : "No posts yet"} text=${tag ? "Be the first to use it." : tab === "following" ? "Find editors on the Creators page." : "Say hi. Share what you are editing."} />`
    : html`<div id="feed-posts">${shown.map((p) => html`<${PostCard} key=${p.id} post=${p} onChange=${change} onDelete=${(d) => setPosts((l) => l.filter((x) => x.id !== d.id))} onTag=${setTag} />`)}</div>`}
    ${next && !tag && html`<div ref=${end} class="cm-more"><${Btn} kind="secondary" size="sm" id="feed-more" disabled=${more} onClick=${loadMore}>${more ? "Loading…" : "Show more"}<//></div>`}
  </div>`;
}

/* ---------- right rail ---------- */
function RightRail({ chat, people, onTag, channels, dmOther, me }) {
  const { user } = useApp(); const { go } = useNav();
  const tq = useAsync(() => api.getTrending(), []);
  const sq = useAsync(() => (user ? api.getFollowSuggestions() : Promise.resolve(null)), [user?.id]);
  const [fol, setFol] = useState({});
  const who = (sq.data || tq.data?.creators || []).filter((u) => !u.isMe).slice(0, 4);
  if (chat) return html`<aside class="cm-r" aria-label="People">
    <section><h4>${dmOther ? "In this chat" : "People here"}</h4>
      ${(dmOther ? [me, dmOther].filter(Boolean) : people).slice(0, 14).map((u) => html`<${ProfileLink} key=${u.handle} handle=${u.handle} className="cm-mem"><${Avatar} user=${u} size=${28} /><span>${u.handle}</span>${u.isMe && html`<small>You</small>`}<//>`)}
      ${!dmOther && people.length === 0 && html`<p class="muted t-small">No one has written here yet.</p>`}
    </section>
  </aside>`;
  return html`<aside class="cm-r" aria-label="Trending and who to follow">
    <section><h4>Trending</h4>
      ${tq.status === "loading" ? html`<div class="skeleton sk-line" style="width:70%" />` : (tq.data?.tags || []).length === 0 ? html`<p class="muted t-small">Hashtags people use this week show here.</p>`
        : tq.data.tags.slice(0, 5).map((t) => html`<button key=${t.tag} type="button" class="cm-tr" data-trend=${t.tag} onClick=${() => onTag(t.tag)}><b>#${t.tag}</b><small>${fmtK(t.posts)} ${t.posts === 1 ? "post" : "posts"}</small></button>`)}
    </section>
    <section><h4>Follow suggestions</h4>
      ${who.length === 0 ? html`<p class="muted t-small">You follow everyone we would suggest. Nice.</p>` : who.map((u) => {
        const f = fol[u.handle] ?? { following: u.following, followers: u.followers };
        return html`<div key=${u.handle} class="cm-sug"><${ProfileLink} handle=${u.handle}><${Avatar} user=${u} size=${40} /><//><div class="t"><${ProfileLink} handle=${u.handle} className="nm">${u.handle}<${Verified} on=${u.verified} size=${13} /><//><small>${u.bio || u.name}</small></div><${FollowBtn} user=${{ ...u, ...f }} on=${f.following} onChange=${(r) => setFol((m) => ({ ...m, [u.handle]: r }))} /></div>`;
      })}
      <button type="button" class="cm-link" onClick=${() => go("/creators")}>See all creators<${Icon} name="chev" size="14" /></button>
    </section>
    ${user && channels?.length > 0 && html`<section><h4>Popular channels</h4>${channels.filter((c) => c.kind !== "announce").slice(0, 3).map((c) => html`<div key=${c.slug} class="cm-sug"><span class="cm-chi"><${Icon} name="hash" size="18" /></span><div class="t"><b>#${c.name}</b><small>${c.topic}</small></div><button type="button" class="cm-fol sm" onClick=${() => go("/feed/c/" + c.slug)}>Open</button></div>`)}</section>`}
  </aside>`;
}

/* ---------- left column: feed tabs, channels, DMs ---------- */
function HubNav({ tab, chatting, current, lists, onPick, onNewPost, onNewDm }) {
  const { user, openLogin } = useApp(); const { go } = useNav();
  const nav = (k, label, icon) => html`<button key=${k} type="button" class=${!chatting && tab === k ? "on" : ""} data-nav=${k} onClick=${() => onPick({ tab: k })}><${Icon} name=${icon} size="20" />${label}</button>`;
  return html`<div class="cm-l-in">
    <div class="cm-nav">${nav("foryou", "For you", "home")}${user && nav("following", "Following", "shared")}${user && nav("mine", "My posts", "edit")}<button type="button" data-nav="profile" onClick=${() => { onPick({}); go("/profile"); }}><${Icon} name="user" size="20" />Your profile</button></div>
    <${Btn} className="cm-new" id="new-post" onClick=${onNewPost}>New post<//>
    ${!user ? html`<div class="cm-chat-cta"><b>Chat with editors</b><p>Channels for showcase, feedback and help. Messages with anyone.</p><${Btn} size="sm" kind="secondary" id="chat-login" onClick=${() => openLogin()}>Log in to chat<//></div>`
    : html`
      <div class="cm-ch-h">Channels</div>
      <div class="cm-ch-l" id="channel-list">${!lists ? html`<div class="skeleton sk-line" style="width:70%;margin:8px 12px" />` : lists.channels.map((c) => html`<button key=${c.slug} type="button" data-channel=${c.slug} class=${(current === "channel:" + c.slug ? "on " : "") + (c.unread ? "unread" : "")} onClick=${() => onPick({ to: "/feed/c/" + c.slug })}><${Icon} name=${c.kind === "announce" ? "megaphone" : "hash"} size="17" /><span class="n">${c.name}</span>${c.unread > 0 && current !== "channel:" + c.slug && html`<span class="un" aria-label=${c.unread + " unread"}>${c.unread > 99 ? "99+" : c.unread}</span>`}</button>`)}</div>
      <div class="cm-ch-h">Direct messages<button type="button" class="cm-ib" aria-label="New message" id="new-dm" onClick=${onNewDm}><${Icon} name="plus" size="15" /></button></div>
      <div class="cm-ch-l" id="dm-list">${!lists ? null : lists.dms.length === 0 ? html`<button type="button" class="cm-dm-empty" onClick=${onNewDm}><${Icon} name="chats" size="17" />Start a conversation</button>` : lists.dms.map((d) => html`<button key=${d.id} type="button" data-dm=${d.id} class=${(current === "dm:" + d.id ? "on " : "") + (d.unread ? "unread" : "")} onClick=${() => onPick({ to: "/feed/dm/" + d.id })}><${Avatar} user=${d.other} size=${24} /><span class="n">${d.other?.handle}</span>${d.unread > 0 && current !== "dm:" + d.id && html`<span class="un">${d.unread}</span>`}</button>`)}</div>`}
  </div>`;
}

/** /feed, /feed/c/:slug and /feed/dm/:id. */
export function FeedPage({ channel, dm }) {
  const { user, openLogin } = useApp(); const { go } = useNav();
  const [tab, setTab] = useState("foryou");
  const [tag, setTag0] = useState(() => { try { const t = new URLSearchParams(window.location.search).get("tag"); return t && /^[\p{L}\p{N}_]{1,50}$/u.test(t) ? t.toLowerCase() : null; } catch { return null; } });
  const [drawer, setDrawer] = useState(false); const [newDm, setNewDm] = useState(false);
  const [lists, setLists] = useState(null); const [me, setMe] = useState(null); const [people, setPeople] = useState([]);
  const chatting = !!(channel || dm);
  const current = channel ? "channel:" + channel : dm ? "dm:" + dm : null;
  const curRef = useRef(current); curRef.current = current;
  const setTag = (t) => { setTag0(t); if (chatting) go("/feed"); try { const u = new URL(window.location.href); if (t) u.searchParams.set("tag", t); else u.searchParams.delete("tag"); window.history.replaceState(window.history.state, "", u); } catch { /* fine */ } };

  // My handle (for mentions and "mine"), the channel list and the live stream: only when logged in.
  useEffect(() => { if (!user) { setMe(null); setLists(null); return; } api.getMyCommunityProfile().then(setMe).catch(() => {}); }, [user?.id]);
  const loadLists = useCallback(() => api.listChannels().then((r) => setLists({ channels: [...(r.channels || [])].sort((a, b) => (a.position ?? 0) - (b.position ?? 0)), dms: r.dms || [] })).catch(() => setLists((l) => l || { channels: [], dms: [] })), []);
  useEffect(() => { if (user) loadLists(); }, [user?.id]);
  const subs = useRef(new Set());
  const subscribe = useCallback((fn) => { subs.current.add(fn); return () => subs.current.delete(fn); }, []);
  useEffect(() => {
    if (!user) return;
    const ac = new AbortController();
    api.readChatLive((e) => {
      if (e.type === "message" && e.where && e.where !== curRef.current) {
        const [kind, id] = [e.where.slice(0, e.where.indexOf(":")), e.where.slice(e.where.indexOf(":") + 1)];
        const mine = e.message?.mine || (e.message?.author?.isMe);
        setLists((l) => {
          if (!l) return l;
          if (kind === "channel") return { ...l, channels: l.channels.map((c) => (c.slug === id && !mine ? { ...c, unread: (c.unread || 0) + 1 } : c)) };
          const d = l.dms.find((x) => x.id === id);
          if (!d) { loadLists(); return l; }
          const nd = { ...d, unread: mine ? d.unread : (d.unread || 0) + 1, last: { text: e.message?.text || "", at: e.message?.at || Date.now(), mine: !!mine } };
          return { ...l, dms: [nd, ...l.dms.filter((x) => x.id !== id)] };
        });
      }
      subs.current.forEach((f) => { try { f(e); } catch { /* one pane */ } });
    }, ac.signal);
    return () => ac.abort();
  }, [user?.id]);
  const seen = useCallback(() => setLists((l) => {
    const c = curRef.current; if (!l || !c) return l;
    const id = c.slice(c.indexOf(":") + 1);
    return c.startsWith("channel:") ? { ...l, channels: l.channels.map((x) => (x.slug === id && x.unread ? { ...x, unread: 0 } : x)) } : { ...l, dms: l.dms.map((x) => (x.id === id && x.unread ? { ...x, unread: 0 } : x)) };
  }), []);
  useEffect(() => { setPeople([]); setDrawer(false); }, [current]);
  useEffect(() => { if (!drawer) return; const k = (e) => e.key === "Escape" && setDrawer(false); window.addEventListener("keydown", k); return () => window.removeEventListener("keydown", k); }, [drawer]);

  const pick = ({ tab: t, to }) => { setDrawer(false); if (t) { setTab(t); if (chatting) go("/feed"); } else if (to) go(to); };
  const newPost = () => { setDrawer(false); if (!user) { openLogin(); return; } setTab((t) => (t === "mine" ? t : "foryou")); if (chatting) go("/feed"); setTimeout(() => window.dispatchEvent(new Event("rendrr:new-post")), 80); };
  const ch = lists?.channels.find((c) => c.slug === channel);
  const dmRow = lists?.dms.find((d) => d.id === dm);
  const pool = useMemo(() => [...people, ...(lists?.dms || []).map((d) => d.other)].filter(Boolean), [people, lists]);
  const nav = html`<${HubNav} tab=${tab} chatting=${chatting} current=${current} lists=${lists} onPick=${pick} onNewPost=${newPost} onNewDm=${() => { setDrawer(false); setNewDm(true); }} />`;

  let center;
  if (!chatting) center = html`<div class="cm-c-scroll"><div class="cm-phone-bar"><button type="button" class="cm-drawer-open" id="open-drawer" onClick=${() => setDrawer(true)}><${Icon} name="menu" size="18" />Channels and messages</button></div><${Feed} tab=${tab} setTab=${setTab} me=${me} tag=${tag} setTag=${setTag} /></div>`;
  else if (!user) center = html`<div class="cm-c-scroll"><${EmptyState} icon="chats" title="Log in to chat" text="Talk shop with other editors, share cuts and ask for notes." action=${html`<${Btn} id="chat-gate-login" onClick=${() => openLogin()}>Log in<//>`} /></div>`;
  else if (lists && channel && !ch) center = html`<div class="cm-c-scroll"><${EmptyState} icon="hash" title="That channel does not exist" text="Pick one from the list." action=${html`<${Btn} size="sm" kind="secondary" onClick=${() => go("/feed")}>Back to Feed<//>`} /></div>`;
  else center = html`<${ChatPane} key=${current} kind=${dm ? "dm" : "channel"} id=${channel || dm} channel=${ch || { slug: channel, name: channel, topic: "", kind: "text" }} dm=${dmRow} me=${me} isAdmin=${!!user?.admin} subscribe=${subscribe} onOpenDrawer=${() => setDrawer(true)} pool=${pool} onSeen=${seen} onPeople=${setPeople} />`;

  return html`<div class=${"cm-hub" + (chatting ? " chatting" : "")} id="community-hub">
    <aside class="cm-l" aria-label="Feed and chat">${nav}</aside>
    ${drawer && html`<div class="cm-drawer-scrim" onClick=${() => setDrawer(false)} /><aside class="cm-drawer" role="dialog" aria-modal="true" aria-label="Channels and messages"><div class="cm-drawer-h"><b>Community</b><button type="button" class="cm-ib" aria-label="Close" onClick=${() => setDrawer(false)}><${Icon} name="x" size="18" /></button></div>${nav}</aside>`}
    <main class="cm-c">${center}</main>
    <${RightRail} chat=${chatting && !!user} people=${people} onTag=${setTag} channels=${lists?.channels} dmOther=${dmRow?.other} me=${me} />
    ${newDm && html`<${NewDmModal} onClose=${() => setNewDm(false)} onOpened=${() => loadLists()} />`}
  </div>`;
}

/* ---------- /creators ---------- */
export function CreatorsPage() {
  const { go } = useNav(); const { user } = useApp();
  const [sort, setSort] = useState("top"); const [q, setQ] = useState(""); const [dq, setDq] = useState("");
  useEffect(() => { const t = setTimeout(() => setDq(q), 250); return () => clearTimeout(t); }, [q]);
  const cq = useAsync(() => api.listCreators(sort, dq), [sort, dq]);
  const [fol, setFol] = useState({}); const [me, setMe] = useState(null);
  useEffect(() => { if (user) api.getMyCommunityProfile().then(setMe).catch(() => {}); }, [user?.id]);
  // How complete your public profile is: picture, cover, bio, a link and a published edit.
  const pct = me ? Math.round(([me.photo || me.avatar, me.cover, me.bio, SOCIAL_KEYS.some((k) => me.links?.[k]), (me.worksCount ?? me.works ?? 0) > 0 || (cq.data || []).some((u) => u.handle === me.handle)].filter(Boolean).length / 5) * 100) : null;
  return html`<div class="page mkp cr-page" id="creators-page"><div class="mk-page">
    <div class="cr-h"><h1>Creative editors.<br /><span>Worth following.</span></h1></div>
    <div class="cr-bar">
      ${me && pct < 100 ? html`<a class="cpl" id="complete-profile" href=${"/u/" + me.handle} onClick=${(e) => { e.preventDefault(); go("/u/" + me.handle); }}>Complete profile ${pct}%<span class="rg" style=${{ "--p": pct + "%" }} /></a>` : html`<span style="margin-right:auto" />`}
      <${Cdd} id="creator-sort" label="Sort" value=${sort} onChange=${setSort} options=${[["top", "Top"], ["new", "Newest"], ["rising", "Rising"]]} />
      <label class="fsearch2">${RI({ n: "search" })}<input id="creator-search" placeholder="Search creators" aria-label="Search creators" value=${q} onInput=${(e) => setQ(e.target.value)} /></label>
    </div>
    ${cq.status === "loading" ? html`<div aria-busy="true">${[0, 1, 2].map((i) => html`<div key=${i} class="crw"><div class="who"><div class="skeleton" style="width:70px;height:70px;border-radius:50%" /><div class="col" style="flex:1;gap:8px"><div class="skeleton sk-line" style="width:50%" /><div class="skeleton sk-line" style="width:70%" /></div></div><div class="skeleton" style="height:170px;border-radius:12px" /></div>`)}</div>`
    : cq.status === "error" ? html`<${ErrorState} error=${cq.error} onRetry=${cq.reload} />`
    : !cq.data?.length ? html`<${EmptyState} icon="search" title=${dq ? "No creators match" : "No creators yet"} text=${dq ? "Try another name or handle." : "Publish an edit on Explore to be the first."} />`
    : html`<div id="creator-list">${cq.data.map((u) => {
      const f = fol[u.handle] ?? { following: u.following, followers: u.followers };
      return html`<div key=${u.handle} class="crw" data-creator=${u.handle}>
        <div class="who">
          <${ProfileLink} handle=${u.handle} className="cring"><${Avatar} user=${u} size=${64} /><//>
          <div style="min-width:0">
            <div class="nm3"><${ProfileLink} handle=${u.handle}>${u.handle}<//><${Verified} on=${u.verified} /></div>
            <div class="role2">${u.bio || u.name}${" · " + fmtK(f.followers) + " followers"}</div>
            <div class="bt"><${FollowBtn} user=${{ ...u, ...f }} on=${f.following} size="md" onChange=${(r) => setFol((m) => ({ ...m, [u.handle]: r }))} /><${Btn} size="sm" kind="secondary" onClick=${() => go("/u/" + u.handle)}>Profile<//></div>
          </div>
        </div>
        <div class="cstrip">${(u.topWorks || []).length === 0 ? html`<span class="none">No public works yet</span>` : u.topWorks.map((w) => html`<button key=${w.id} type="button" class=${"vc " + (w.ori === "9:16" || w.ori === "vertical" ? "v" : "h")} style=${{ background: washOf(w.id) }} aria-label="Open on Explore" onClick=${() => go("/explore?side=community&v=" + encodeURIComponent(w.id))}>${w.poster && html`<img class="ph" src=${w.poster} alt="" loading="lazy" />`}<span class="prog" /></button>`)}</div>
      </div>`;
    })}</div>`}
  </div></div>`;
}

/* ---------- /academy ---------- */
const YT_ID = /^[A-Za-z0-9_-]{6,20}$/;
function LessonThumb({ v, big }) {
  const [ok, setOk] = useState(false);
  const words = v.title.split(/\s+/).slice(0, 3).join(" ");
  return html`<span class="th" style=${{ background: washOf(v.youtubeId) }}>
    ${YT_ID.test(v.youtubeId) && html`<img src=${"https://i.ytimg.com/vi/" + v.youtubeId + "/hqdefault.jpg"} alt="" loading="lazy" style=${{ opacity: ok ? 1 : 0 }} onLoad=${(e) => setOk(e.currentTarget.naturalWidth >= 200)} onError=${() => setOk(false)} />`}
    ${!ok && html`<span class="big">${big || words}</span>`}
    <span class="ytl" aria-hidden="true"><${Icon} name="youtube" size="16" /></span>
    ${v.minutes ? html`<span class="du">${v.minutes} min</span>` : null}<span class="prog" />
  </span>`;
}
/** The mock's custom dropdown: a button, and a panel that opens with cddIn and closes with cddOut. */
function Cdd({ value, options, onChange, label, id }) {
  const [open, setOpen] = useState(false); const [closing, setClosing] = useState(false); const [pos, setPos] = useState(null);
  const ref = useRef(null);
  const close = () => { if (!open) return; setClosing(true); setTimeout(() => { setOpen(false); setClosing(false); }, 140); };
  const toggle = () => { if (open) { close(); return; } const r = ref.current.getBoundingClientRect(); setPos({ left: r.left, top: r.bottom + 6, minWidth: Math.max(180, r.width) }); setOpen(true); };
  useEffect(() => { if (!open) return; const off = (e) => { if (!ref.current?.parentNode.contains(e.target)) close(); }; const k = (e) => e.key === "Escape" && close(); addEventListener("pointerdown", off); addEventListener("keydown", k); addEventListener("scroll", close, true); return () => { removeEventListener("pointerdown", off); removeEventListener("keydown", k); removeEventListener("scroll", close, true); }; }, [open]);
  const cur = options.find(([k]) => k === value) || options[0];
  return html`<div class="sel2 cx"><button ref=${ref} type="button" class="cdd-b" id=${id} aria-haspopup="listbox" aria-expanded=${open && !closing} aria-label=${label} onClick=${toggle}><span>${cur[1]}</span></button>${RI({ n: "chevd" })}
    ${open && html`<div class=${"cdd-m" + (closing ? " out" : "")} role="listbox" aria-label=${label} style=${pos}>${options.map(([k, l]) => html`<button key=${k} type="button" role="option" aria-selected=${k === value} class=${k === value ? "on" : ""} onClick=${() => { onChange(k); close(); }}><em>${RI({ n: "check" })}</em><span>${l}</span></button>`)}</div>`}</div>`;
}
const AC_SORTS = [["new", "Newest"], ["old", "Oldest"], ["short", "Shortest"], ["long", "Longest"]];
export function AcademyPage() {
  const { user } = useApp(); const toast = useToast();
  const aq = useAsync(() => api.getAcademy(), []);
  const [cat, setCat] = useState("all"); const [sort, setSort] = useState("new"); const [q, setQ] = useState(""); const [open, setOpen] = useState(null); const [adding, setAdding] = useState(false); const [url, setUrl] = useState(""); const [newCat, setNewCat] = useState(""); const [busy, setBusy] = useState(false); const [rm, setRm] = useState(null);
  const admin = !!user?.admin;
  const videos = aq.data?.videos || []; const cats = aq.data?.categories || [...new Set(videos.map((v) => v.category))];
  const qq = q.trim().toLowerCase();
  const shown = videos.filter((v) => (cat === "all" || v.category === cat) && (!qq || (v.title + " " + v.category).toLowerCase().includes(qq)))
    .sort(sort === "old" ? (a, b) => a.position - b.position : sort === "short" ? (a, b) => (a.minutes || 1e9) - (b.minutes || 1e9) : sort === "long" ? (a, b) => (b.minutes || 0) - (a.minutes || 0) : (a, b) => b.position - a.position);
  const add = async (e) => {
    e.preventDefault(); if (busy) return;
    if (!url.trim()) { toast("Paste a YouTube link."); return; }
    setBusy(true);
    try { const v = await api.addAcademyVideo(url.trim(), newCat.trim() || cats[0] || "Getting started"); aq.setData((d) => ({ videos: [...(d?.videos || []), v], categories: (d?.categories || []).includes(v.category) ? d.categories : [...(d?.categories || []), v.category] })); setUrl(""); toast("Lesson added", { icon: "check", tone: "brand" }); }
    catch (er) { toast(er.message); } finally { setBusy(false); }
  };
  const remove = async (v) => { setRm(null); try { await api.removeAcademyVideo(v.id); aq.setData((d) => ({ ...d, videos: (d?.videos || []).filter((x) => x.id !== v.id) })); toast("Lesson removed"); } catch (er) { toast(er.message); } };
  const big = (t) => { const stop = /^(how|to|the|a|an|of|in|on|at|with|and|or|your|my|i|that|for|into|from|is|it|by|any|every|only|make|get)$/i; const all = t.replace(/[^\p{L}\p{N}\s-]/gu, "").split(/\s+/).filter(Boolean); const k = all.filter((x) => !stop.test(x)); const w = (k.length >= 2 ? k : all).slice(0, 2); return html`${w[0] || ""} <em>${w[1] || ""}</em>`; };
  return html`<div class="page mkp ac-page" id="academy-page"><div class="mk-page" style="max-width:1560px">
    <div class="ex-h"><div><h1>Academy</h1><p>Free lessons from editors who use Rendrr every day.</p></div></div>
    <div class="ac-bar">
      ${admin ? html`<button class="btn sm pub2" type="button" id="academy-add" aria-expanded=${adding} onClick=${() => setAdding((a) => !a)}>${RI({ n: "plus" })}Submit a video</button>` : html`<span style="margin-right:auto" />`}
      <${Cdd} id="acTopic" label="Topic" value=${cat} onChange=${setCat} options=${[["all", "All topics"], ...cats.map((c) => [c, c])]} />
      <${Cdd} id="acSort" label="Sort" value=${sort} onChange=${setSort} options=${AC_SORTS} />
      <label class="fsearch2">${RI({ n: "search" })}<input id="acQ" placeholder="Search" aria-label="Search lessons" value=${q} onInput=${(e) => setQ(e.target.value)} /></label>
    </div>
    ${admin && adding && html`<form class="cm-ac-add" onSubmit=${add} id="academy-form">
      <input class="input sm" id="academy-url" placeholder="YouTube link" aria-label="YouTube link" value=${url} onInput=${(e) => setUrl(e.target.value)} />
      <input class="input sm" id="academy-cat" placeholder="Topic" aria-label="Topic" list="academy-cats" value=${newCat} onInput=${(e) => setNewCat(e.target.value)} />
      <datalist id="academy-cats">${cats.map((c) => html`<option key=${c} value=${c} />`)}</datalist>
      <${Btn} size="sm" type="submit" id="academy-save" disabled=${busy}>${busy ? "Adding…" : "Add"}<//>
    </form>`}
    ${aq.status === "loading" ? html`<div class="ac-grid" aria-busy="true">${[0, 1, 2, 3].map((i) => html`<div key=${i}><div class="skeleton" style="aspect-ratio:16/9;border-radius:14px" /><div class="skeleton sk-line" style="width:80%;margin-top:12px" /></div>`)}</div>`
    : aq.status === "error" ? html`<${ErrorState} error=${aq.error} onRetry=${aq.reload} />`
    : videos.length === 0 ? html`<${EmptyState} icon="academy" title="No lessons yet" text=${admin ? "Add the first YouTube lesson with Submit a video." : "Lessons from editors who use Rendrr land here soon."} />`
    : html`<div class="ac-grid" id="academy-grid">${shown.length === 0 ? html`<p class="ac-none">No lessons match. Try another topic or word.</p>` : shown.map((v) => html`<div key=${v.id} class="yt" data-lesson=${v.id}>
        <button type="button" class="open" aria-label=${"Watch " + v.title} onClick=${() => setOpen(v)}><${LessonThumb} v=${v} big=${big(v.title)} /><h3>${v.title}</h3></button>
        <div class="m"><span class="av">${RI({ n: "vid" })}</span><span class="cn">${v.category}</span>${v.minutes ? html`<span>${v.minutes} min</span>` : null}${admin && html`<button type="button" class="cm-ib" aria-label=${"Remove " + v.title} data-remove-lesson=${v.id} onClick=${() => setRm(v)}><${Icon} name="trash" size="16" /></button>`}</div>
      </div>`)}</div>`}
    ${open && html`<${Modal} title=${open.title} sub=${open.category} wide onClose=${() => setOpen(null)}>
      <div class="cm-yt-frame">${YT_ID.test(open.youtubeId) ? html`<iframe src=${"https://www.youtube-nocookie.com/embed/" + open.youtubeId + "?autoplay=1&rel=0&modestbranding=1"} title=${open.title} allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowFullScreen=${true} referrerPolicy="strict-origin-when-cross-origin" />` : html`<p class="muted">This lesson cannot be played.</p>`}</div>
    <//>`}
    ${rm && html`<${Modal} title="Remove this lesson?" sub=${rm.title} onClose=${() => setRm(null)} footer=${html`<${Btn} kind="secondary" onClick=${() => setRm(null)}>Keep it<//><${Btn} id="lesson-remove-yes" onClick=${() => remove(rm)}>Remove<//>`}><p class="muted">It goes from the Academy for everyone. The video stays on YouTube.</p><//>`}
  </div></div>`;
}
