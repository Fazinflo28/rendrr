/* ===================== public profiles (/u/:handle) ===================== */
// Higgsfield style: a cover, the person on the left (picture, name, handle, numbers, Follow or Edit profile, bio,
// badges, member since, links) and their works on the right in tabs. /profile opens your own.
import { useRouter } from "next/navigation";
import { useState, useEffect, useRef, html, Icon, Btn, Modal, Field, EmptyState, ErrorState, useToast, useNav, useApp, useAsync } from "./ui";
import { Avatar, Verified, FollowBtn, WorkTile, fmtK, washOf, socialUrl, SOCIAL_KEYS, SOCIAL_LABEL } from "./community-ui";
import { PostCard } from "./community";
import { api } from "./api";
import { RI } from "./rendrrIcons";

const BADGES = {
  "early": ["rocket", "Early editor", "Joined in Rendrr's first year", "var(--g-purple-card)"],
  "first-edit": ["trophy", "First edit", "Finished a first edit in Rendrr", "var(--g-lime-card)"],
  "top-creator": ["medal", "Top creator", "In the top 10 this month", "linear-gradient(135deg,#eef0f2,#80858d)"],
  "crowd-favourite": ["star", "Crowd favourite", "1,000 likes on one video", "var(--g-lime-card)"],
  "helper": ["chats", "Helper", "Answers questions in chat", "var(--g-purple-card)"],
  "on-a-roll": ["fire", "On a roll", "Posted 7 days in a row", "var(--g-purple-card)"],
  "community-builder": ["usersThree", "Community builder", "100 followers", "var(--g-lime-card)"],
  "template-seller": ["gem", "Template seller", "Templates others use", "linear-gradient(135deg,#eef0f2,#80858d)"],
  "verified": ["verified", "Verified", "Checked by the Rendrr team", "var(--g-lime-card)"],
};
const badgeOf = (k) => BADGES[k] || ["star", String(k).replace(/[-_]+/g, " ").replace(/^\w/, (c) => c.toUpperCase()), "", "linear-gradient(135deg,#eef0f2,#80858d)"];
const SOCIAL_ICON = { instagram: "instagram", youtube: "youtube", x: "xLogo", tiktok: "tiktok", website: "website" };
const TABS = [["all", "All works"], ["portfolio", "Portfolio"], ["projects", "Projects"], ["shorts", "Shorts"], ["posts", "Posts"], ["achievements", "Achievements"]];

/** /profile: your own page (logged out, the app asks to log in first). */
export function MyProfilePage() {
  const router = useRouter(); const [error, setError] = useState(null);
  const load = () => { setError(null); api.getMyCommunityProfile().then((p) => router.replace("/u/" + encodeURIComponent(p.handle))).catch(setError); };
  useEffect(load, []);
  return html`<div class="page">${error ? html`<${ErrorState} error=${error} onRetry=${load} />` : html`<div class="cm-pp-sk" aria-busy="true"><div class="skeleton" style="width:132px;height:132px;border-radius:50%" /><div class="skeleton sk-line" style="width:200px" /></div>`}</div>`;
}

/** The edit dialog: name, handle (says when it is taken), bio, links and a cover picture. */
function EditProfileModal({ p, onClose, onSaved }) {
  const toast = useToast();
  const [name, setName] = useState(p.name || ""); const [handle, setHandle] = useState(p.handle || ""); const [bio, setBio] = useState(p.bio || "");
  const [links, setLinks] = useState(() => Object.fromEntries(SOCIAL_KEYS.map((k) => [k, p.links?.[k] || ""])));
  const [busy, setBusy] = useState(false); const [handleErr, setHandleErr] = useState(""); const [cover, setCover] = useState(p.cover || null); const [coverPct, setCoverPct] = useState(null);
  const fileRef = useRef(null);
  const h = handle.trim().toLowerCase().replace(/^@/, "");
  const fmtErr = h && !/^[a-z0-9_]{3,24}$/.test(h) ? "Use 3 to 24 lowercase letters, numbers or _." : "";
  const pickCover = async (file) => {
    if (!file) return;
    if (!/^image\/(png|jpeg|webp|gif)$/.test(file.type)) { toast("Pick a JPG, PNG, WebP or GIF picture."); return; }
    if (file.size > 10 * 1024 * 1024) { toast("That picture is over 10 MB. Pick a smaller one."); return; }
    const local = URL.createObjectURL(file); setCover(local); setCoverPct(0);
    try { const np = await api.uploadProfileCover(file, setCoverPct); onSaved(np, true); toast("Cover updated", { icon: "check", tone: "brand" }); }
    catch (er) { setCover(p.cover || null); toast(er.message); } finally { setCoverPct(null); }
  };
  const save = async (e) => {
    e?.preventDefault(); if (busy || fmtErr) return;
    if (!name.trim()) { toast("Enter a name."); return; }
    setBusy(true); setHandleErr("");
    try {
      const body = { name: name.trim(), bio, links: Object.fromEntries(Object.entries(links).map(([k, v]) => [k, v.trim()])) };
      if (h !== p.handle) body.handle = h;
      const np = await api.updateMyCommunityProfile(body);
      onSaved(np); onClose(); toast("Profile saved", { icon: "check", tone: "brand" });
    } catch (er) {
      if (er.code === "handle-taken" || er.status === 409) setHandleErr("That handle is taken. Try another one.");
      else if (/handle/i.test(er.message || "")) setHandleErr(er.message);
      else toast(er.message);
    } finally { setBusy(false); }
  };
  return html`<${Modal} title="Edit profile" onClose=${onClose} footer=${html`<${Btn} kind="secondary" onClick=${onClose}>Cancel<//><${Btn} id="profile-save" disabled=${busy || !!fmtErr} onClick=${save}>${busy ? "Saving…" : "Save"}<//>`}>
    <form class="col cm-edit" style="gap:14px" onSubmit=${save}>
      <div class="cm-edit-cover" style=${{ background: washOf(p.handle) }}>
        ${cover && html`<img src=${cover} alt="" />`}
        <button type="button" class="btn secondary sm" id="cover-pick" onClick=${() => fileRef.current?.click()}><${Icon} name="camera" size="16" />${coverPct != null ? "Uploading " + coverPct + "%" : cover ? "Change cover" : "Add a cover"}</button>
        <input ref=${fileRef} type="file" hidden id="cover-file" accept="image/png,image/jpeg,image/webp,image/gif" onChange=${(e) => { pickCover(e.target.files?.[0]); e.target.value = ""; }} />
      </div>
      <${Field} label="Name" id="pf-name"><input id="pf-name" class="input" maxLength="80" value=${name} onInput=${(e) => setName(e.target.value)} /><//>
      <${Field} label="Handle" id="pf-handle" hint=${handleErr || fmtErr ? null : "Your page is rendrr.live/u/" + (h || "handle")}>
        <div class="cm-handle-in"><span>@</span><input id="pf-handle" class="input" maxLength="25" autoComplete="off" value=${handle} aria-invalid=${!!(handleErr || fmtErr)} onInput=${(e) => { setHandle(e.target.value); setHandleErr(""); }} /></div>
        ${(handleErr || fmtErr) && html`<span class="cm-err" id="handle-error" role="alert">${handleErr || fmtErr}</span>`}
      <//>
      <${Field} label="Bio" id="pf-bio" hint=${280 - bio.length + " characters left"}><textarea id="pf-bio" class="input" rows="3" maxLength="280" value=${bio} onInput=${(e) => setBio(e.target.value)} placeholder="What you edit, who for" /><//>
      <div class="cm-edit-links">${SOCIAL_KEYS.map((k) => html`<label key=${k} class="cm-link-in"><${Icon} name=${SOCIAL_ICON[k]} size="17" /><input class="input sm" id=${"pf-" + k} placeholder=${k === "website" ? "yoursite.com" : SOCIAL_LABEL[k] + " link or @handle"} aria-label=${SOCIAL_LABEL[k]} maxLength="200" value=${links[k]} onInput=${(e) => setLinks((l) => ({ ...l, [k]: e.target.value }))} /></label>`)}</div>
      <button type="submit" hidden />
    </form>
  <//>`;
}

function WorksGrid({ items, vertical, empty }) {
  if (!items) return html`<div class=${"cm-pp-grid" + (vertical ? " v" : "")} aria-busy="true">${[0, 1, 2].map((i) => html`<div key=${i} class="skeleton" style=${{ aspectRatio: vertical ? "9 / 16" : "16 / 10", borderRadius: "16px" }} />`)}</div>`;
  if (!items.length) return html`<${EmptyState} icon="film" title=${empty} text="Published edits show here." />`;
  return html`<div class=${"cm-pp-grid" + (vertical ? " v" : "")}>${items.map((g) => html`<${WorkTile} key=${g.id} g=${g} aspect=${vertical ? "9 / 16" : "16 / 10"} />`)}</div>`;
}

function PostsTab({ handle }) {
  const toast = useToast();
  const [posts, setPosts] = useState(null); const [next, setNext] = useState(null); const [busy, setBusy] = useState(false);
  useEffect(() => { setPosts(null); api.listUserPosts(handle).then((r) => { setPosts(r.posts || []); setNext(r.next || null); }).catch((e) => { toast(e.message); setPosts([]); }); }, [handle]);
  const more = async () => { setBusy(true); try { const r = await api.listUserPosts(handle, next); setPosts((l) => [...l, ...(r.posts || [])]); setNext(r.next || null); } catch (e) { toast(e.message); } finally { setBusy(false); } };
  if (!posts) return html`<div class="skeleton" style="height:120px;border-radius:16px" />`;
  if (!posts.length) return html`<${EmptyState} icon="feed" title="No posts yet" text="Posts in the feed show here." />`;
  return html`<div class="cm-pp-posts">${posts.map((p) => html`<${PostCard} key=${p.id} post=${p} onChange=${(np) => setPosts((l) => l.map((x) => (x.id === np.id ? np : x)))} onDelete=${(d) => setPosts((l) => l.filter((x) => x.id !== d.id))} />`)}
    ${next && html`<div class="cm-more"><${Btn} kind="secondary" size="sm" disabled=${busy} onClick=${more}>${busy ? "Loading…" : "Show more"}<//></div>`}</div>`;
}

export function ProfilePage({ handle }) {
  const { user, requireUser } = useApp(); const { go } = useNav(); const toast = useToast();
  const h = String(handle || "").toLowerCase();
  const pq = useAsync(() => api.getPublicProfile(h), [h, user?.id]);
  const wq = useAsync(() => api.listUserWorks(h), [h]);
  const [tab, setTab] = useState("all"); const [shorts, setShorts] = useState(null); const [edit, setEdit] = useState(false);
  const [iFollow, setIFollow] = useState(null); const [dmBusy, setDmBusy] = useState(false);
  const p = pq.data;
  // The contract's Profile uses `following` for how many people they follow; whether I follow them is followedByMe
  // (the API's name for the card's boolean). When nothing says, my own following list answers.
  useEffect(() => {
    setIFollow(null);
    if (!p || p.isMe) return;
    if (typeof p.followedByMe === "boolean") { setIFollow(p.followedByMe); return; }
    if (typeof p.isFollowing === "boolean") { setIFollow(p.isFollowing); return; }
    if (typeof p.following === "boolean") { setIFollow(p.following); return; }
    if (!user) { setIFollow(false); return; }
    api.getMyCommunityProfile().then((me) => api.listFollowing(me.handle)).then((l) => setIFollow((l || []).some((u) => u.handle === p.handle))).catch(() => setIFollow(false));
  }, [p?.handle, user?.id]);
  useEffect(() => { if (tab === "shorts" && shorts === null) api.listUserShorts(h).then(setShorts).catch(() => setShorts([])); }, [tab, h]);
  if (pq.status === "loading") return html`<div class="cm-pp"><div class="cm-pp-cover" /><div class="cm-pp-in"><aside class="cm-pp-l"><div class="skeleton" style="width:132px;height:132px;border-radius:50%" /><div class="skeleton sk-line" style="width:60%;margin-top:24px" /><div class="skeleton sk-line" style="width:40%" /></aside></div></div>`;
  if (pq.status === "error") return html`<div class="page"><${ErrorState} error=${pq.error} title=${pq.error?.status === 404 ? "No one has that handle" : null} back=${{ label: "Back to Feed", onClick: () => go("/feed") }} onRetry=${pq.error?.status === 404 ? null : pq.reload} /></div>`;
  const followersN = p.followersCount ?? p.followers ?? 0;
  const followingN = typeof p.following === "number" ? p.following : p.followingCount ?? 0;
  const works = wq.data || null;
  const featured = works && works.length ? [...works].sort((a, b) => (b.likes || 0) - (a.likes || 0))[0] : null;
  const badges = p.badges || [];
  const viewsN = p.views != null ? p.views : works ? works.reduce((n, g) => n + (g.views || 0), 0) : null;
  const pfUrl = "rendrr.live/p/" + p.handle;
  const rest = works && featured ? works.filter((g) => g.id !== featured.id) : works || [];
  const recent = works ? [...works].sort((a, b) => String(b.createdAt || b.publishedAt || "").localeCompare(String(a.createdAt || a.publishedAt || ""))) : null;
  const links = SOCIAL_KEYS.map((k) => [k, socialUrl(k, p.links?.[k])]).filter(([, u]) => u);
  const since = p.memberSince ? new Date(p.memberSince).toLocaleDateString([], { month: "long", year: "numeric" }) : null;
  const setFollow = (r) => { setIFollow(r.following); pq.setData((d) => ({ ...d, followersCount: r.followers, followers: r.followers })); };
  const message = () => requireUser(async () => { setDmBusy(true); try { const d = await api.openDm(p.handle); go("/feed/dm/" + encodeURIComponent(d.id)); } catch (er) { toast(er.message); setDmBusy(false); } });
  const share = async () => { const url = window.location.origin + "/u/" + p.handle; try { await navigator.clipboard.writeText(url); toast("Profile link copied", { icon: "check", tone: "brand" }); } catch { toast(url); } };
  return html`<div class="cm-pp" id="profile-page" data-handle=${p.handle}>
    <div class="cm-pp-cover" style=${{ background: washOf(p.handle) }}>${p.cover && html`<img src=${p.cover} alt="" />`}</div>
    <div class="cm-pp-in">
      ${!p.isMe && html`<button type="button" class="cm-pp-back" id="back-to-feed" onClick=${() => go("/feed")}><${Icon} name="back" size="16" />Back to Feed</button>`}
      <aside class="cm-pp-l">
        <div class="cm-pp-av"><${Avatar} user=${p} size=${124} /></div>
        <h1>${p.name || p.handle}</h1>
        <div class="cm-pp-hd">@${p.handle}<${Verified} on=${p.verified} size=${18} />${p.followingMe && !p.isMe && html`<span class="cm-chip">Follows you</span>`}</div>
        <div class="cm-pp-st"><div><b id="pp-followers" title=${Number(followersN).toLocaleString()}>${fmtK(followersN)}</b><span>Followers</span></div><div><b>${fmtK(followingN)}</b><span>Following</span></div>${viewsN != null && html`<div><b id="pp-views">${fmtK(viewsN)}</b><span>Views</span></div>`}<div><b>${fmtK(p.likes || 0)}</b><span>Likes</span></div></div>
        ${p.isMe ? html`<div class="cm-pp-acts"><${Btn} kind="white" icon="edit" id="edit-profile" onClick=${() => setEdit(true)}>Edit profile<//><${Btn} kind="secondary" icon="share" aria-label="Copy profile link" title="Copy profile link" onClick=${share} /></div>`
          : html`<div class="cm-pp-acts">${iFollow === null ? html`<div class="skeleton" style="flex:1;height:44px;border-radius:12px" />` : html`<${FollowBtn} user=${{ ...p, followers: followersN }} on=${iFollow} size="lg" id="profile-follow" onChange=${setFollow} />`}<${Btn} kind="secondary" icon="chats" aria-label="Send a message" title="Send a message" id="profile-message" disabled=${dmBusy} onClick=${message} /></div>`}
        <a class="pp-pf" id="your-portfolio" href=${"/p/" + p.handle} onClick=${(e) => { e.preventDefault(); go("/p/" + p.handle); }}><span class="pp-pf-ic">${RI({ n: "vid" })}</span><span class="t"><b>${p.isMe ? "Your portfolio" : "Portfolio"}</b><small>${pfUrl}</small></span>${RI({ n: "chev" })}</a>
        ${p.bio && html`<div class="cm-pp-div" /><p class="cm-pp-bio">${p.bio}</p>`}
        ${badges.length > 0 && html`<div class="cm-pp-div" /><div class="cm-pp-bdg">${badges.slice(0, 3).map((k) => { const [ic, label, , bg] = badgeOf(k); return html`<span key=${k} class="b" style=${{ background: bg }} title=${label} aria-label=${label}><${Icon} name=${ic} size="22" /></span>`; })}${badges.length > 3 ? html`<button type="button" class="more" onClick=${() => setTab("achievements")}>+${badges.length - 3}<${Icon} name="chev" size="13" /></button>` : html`<button type="button" class="more" onClick=${() => setTab("achievements")}>See all<${Icon} name="chev" size="13" /></button>`}</div>`}
        ${since && html`<div class="cm-pp-div" /><div class="cm-pp-mem"><span class="lg">R</span>Member since ${since}</div>`}
        ${links.length > 0 && html`<div class="cm-pp-div" /><div class="cm-pp-soc">${links.map(([k, u]) => html`<a key=${k} href=${u} target="_blank" rel="noopener noreferrer nofollow" aria-label=${SOCIAL_LABEL[k]} title=${SOCIAL_LABEL[k]}><${Icon} name=${SOCIAL_ICON[k]} size="19" /></a>`)}</div>`}
      </aside>
      <section class="cm-pp-r">
        <div class="cm-pp-tabs" role="tablist">${TABS.map(([k, l]) => html`<button key=${k} type="button" role="tab" aria-selected=${tab === k} class=${tab === k ? "on" : ""} data-pptab=${k} onClick=${() => setTab(k)}>${l}</button>`)}</div>
        ${tab === "all" && html`<div>
          <div class="cm-pp-sh">Projects <span>${works ? works.length : ""}</span></div>
          ${featured && html`<div class="cm-pp-feat"><${WorkTile} g=${featured} big /><span class="star">${RI({ n: "spark" })}</span><div class="ov"><h2>${featured.title}</h2>${featured.description && html`<p>${featured.description}</p>`}<div class="stx"><span><${Icon} name="heart" size="16" />${fmtK(featured.likes)}</span><span><${Icon} name="eye" size="16" />${fmtK(featured.views)}</span></div><${Btn} kind="white" icon="spark" onClick=${() => go("/explore?side=community&v=" + encodeURIComponent(featured.id))}>Recreate this style<//></div></div>`}
          ${rest.length > 0 && html`<div class="cm-pp-grid">${rest.slice(0, 3).map((g) => html`<${WorkTile} key=${g.id} g=${g} aspect="16 / 10" />`)}</div>`}
          <div class="cm-pp-sh" style="margin-top:28px">Recent works <span>${recent ? recent.length : ""}</span></div>
          <${WorksGrid} items=${recent} empty=${p.isMe ? "You have not published an edit yet" : "No published works yet"} />
        </div>`}
        ${tab === "portfolio" && html`<${PortfolioTab} p=${p} works=${works} url=${pfUrl} />`}
        ${tab === "projects" && html`<div><div class="cm-pp-sh">Projects <span>${works ? works.filter((g) => g.ori !== "9:16").length : ""}</span></div><${WorksGrid} items=${works && works.filter((g) => g.ori !== "9:16")} empty="No projects yet" /></div>`}
        ${tab === "shorts" && html`<div><div class="cm-pp-sh">Shorts <span>${shorts ? shorts.length : ""}</span></div><${WorksGrid} items=${shorts} vertical empty="No shorts yet" /></div>`}
        ${tab === "posts" && html`<div><div class="cm-pp-sh">Posts</div><${PostsTab} handle=${p.handle} /></div>`}
        ${tab === "achievements" && html`<div><div class="cm-pp-sh">Achievements <span>${badges.length} of ${Math.max(badges.length, Object.keys(BADGES).length)}</span></div>
          <div class="cm-ach">${[...badges, ...Object.keys(BADGES).filter((k) => !badges.includes(k))].map((k) => { const got = badges.includes(k); const [ic, label, desc, bg] = badgeOf(k); return html`<div key=${k} class=${"cm-ach-c" + (got ? "" : " lock")}><span class="b" style=${got ? { background: bg } : null}><${Icon} name=${got ? ic : "lock"} size="22" /></span><div><b>${label}</b>${desc && html`<small>${desc}</small>`}</div></div>`; })}</div></div>`}
      </section>
    </div>
    ${edit && html`<${EditProfileModal} p=${p} onClose=${() => setEdit(false)} onSaved=${(np, stay) => { if (np.handle && np.handle !== p.handle && !stay) go("/u/" + np.handle); else pq.setData((d) => ({ ...d, ...np })); }} />`}
  </div>`;
}

/** Sections for a portfolio: the person's published works, long ones and tall ones apart. */
function pfSections(works, shorts) {
  const all = [...(works || [])];
  const seen = new Set(all.map((g) => g.id));
  (shorts || []).forEach((g) => { if (!seen.has(g.id)) all.push({ ...g, ori: g.ori || "9:16" }); });
  const tall = (g) => g.ori === "9:16" || g.ori === "vertical";
  return [["Long form", all.filter((g) => !tall(g)), false], ["Short form", all.filter(tall), true]].filter(([, l]) => l.length);
}
const fmtDur = (s) => { s = Math.round(+s || 0); return s ? Math.floor(s / 60) + ":" + String(s % 60).padStart(2, "0") : ""; };

function PortfolioTab({ p, works, url }) {
  const { go } = useNav(); const toast = useToast();
  const secs = works ? pfSections(works) : null;
  const n = secs ? secs.reduce((a, [, l]) => a + l.length, 0) : 0;
  const copy = async () => { try { await navigator.clipboard.writeText("https://" + url); toast("Portfolio link copied", { icon: "check", tone: "brand" }); } catch { toast("https://" + url); } };
  return html`<div class="pfe">
    <div class="pfe-head"><div><div class="cm-pp-sh" style="margin:0">Portfolio <span>${secs ? secs.length + (secs.length === 1 ? " section · " : " sections · ") + n + (n === 1 ? " video" : " videos") : ""}</span></div>
      <p class="pfe-sub">Your published edits, sorted into long form and short form, on one link you can send to any client.</p></div>
      <div class="pfe-acts"><div class="pfe-link">${RI({ n: "globe" })}<span>${url}</span><button type="button" id="pf-copy" onClick=${copy}>${RI({ n: "copy" })}Copy link</button></div>
      <${Btn} kind="white" icon="eye" id="pf-preview" onClick=${() => go("/p/" + p.handle)}>Preview as a client<//></div></div>
    ${!secs ? html`<div class="skeleton" style="height:220px;border-radius:20px" />` : !secs.length ? html`<${EmptyState} icon="film" title=${p.isMe ? "Publish an edit to start your portfolio" : "No works yet"} text="Published edits show here, sorted into sections." />`
      : secs.map(([name, list, tall]) => html`<div key=${name} class="pfe-sec"><div class="pfe-sh"><h3>${name}</h3><span class="n">${list.length} ${list.length === 1 ? "video" : "videos"}</span></div>
        <div class="pfe-grid">${list.map((g) => html`<div key=${g.id} class=${"pfe-v" + (tall ? " v" : "")}><${WorkTile} g=${g} aspect=${tall ? "9 / 16" : "16 / 9"} /></div>`)}</div></div>`)}
  </div>`;
}

/** /p/:handle: the public portfolio a client sees. No app chrome: the editor's name, their works in sections, a player. */
export function PortfolioPage({ handle }) {
  const { requireUser } = useApp(); const { go } = useNav(); const toast = useToast();
  const h = String(handle || "").toLowerCase();
  const pq = useAsync(() => api.getPublicProfile(h), [h]);
  const wq = useAsync(() => api.listUserWorks(h), [h]);
  const [shorts, setShorts] = useState(null); const [on, setOn] = useState(0); const [lb, setLb] = useState(null);
  useEffect(() => { api.listUserShorts(h).then(setShorts).catch(() => setShorts([])); }, [h]);
  useEffect(() => { if (!lb) return; const k = (e) => { if (e.key === "Escape") setLb(null); }; addEventListener("keydown", k); return () => removeEventListener("keydown", k); }, [lb]);
  const p = pq.data;
  if (pq.status === "error") return html`<div class="pfp"><div class="page"><${ErrorState} error=${pq.error} title=${pq.error?.status === 404 ? "No one has that handle" : null} back=${{ label: "Go to Rendrr", onClick: () => go("/explore") }} onRetry=${pq.error?.status === 404 ? null : pq.reload} /></div></div>`;
  if (!p) return html`<div class="pfp"><div class="pfp-top" /><div class="pfp-hero"><div class="pfp-hin"><div class="skeleton sk-line" style="width:40%;height:80px" /></div></div></div>`;
  const secs = wq.data && shorts ? pfSections(wq.data, shorts) : null;
  const total = secs ? secs.reduce((a, [, l]) => a + l.length, 0) : 0;
  const views = p.views != null ? p.views : (wq.data || []).reduce((n, g) => n + (g.views || 0), 0);
  const first = (p.name || p.handle).split(/\s+/)[0];
  const cover = secs && secs[0] && secs[0][1][0];
  const copy = async () => { const u = location.origin + "/p/" + p.handle; try { await navigator.clipboard.writeText(u); toast("Link copied", { icon: "check", tone: "brand" }); } catch { toast(u); } };
  const hire = () => requireUser(async () => { try { const d = await api.openDm(p.handle); go("/feed/dm/" + encodeURIComponent(d.id)); } catch (er) { toast(er.message); } });
  const jump = (i) => { setOn(i); document.getElementById("pfs" + i)?.scrollIntoView({ behavior: "smooth", block: "start" }); };
  const flat = secs ? secs.flatMap(([, l, tall]) => l.map((g) => ({ g, tall }))) : [];
  const li = lb ? flat.findIndex((x) => x.g.id === lb.id) : -1;
  const cur = li >= 0 ? flat[li] : null;
  return html`<div class="pfp" id="portfolio-page">
    <header class="pfp-top"><a class="pfp-me" href=${"/u/" + p.handle} onClick=${(e) => { e.preventDefault(); go("/u/" + p.handle); }}><${Avatar} user=${p} size=${40} /><span><b>${p.name || p.handle}<${Verified} on=${p.verified} size=${16} /></b><small>@${p.handle}</small></span></a>
      <div class="pfp-ta"><button class="btn sm secondary" type="button" id="pfp-copy" onClick=${copy}>${RI({ n: "link" })}<span class="hide-s">Copy link</span></button><button class="btn sm primary" type="button" id="pfp-hire" onClick=${hire}><${Icon} name="chats" size="16" />Work with ${first}</button></div></header>
    <section class="pfp-hero">${cover && (cover.poster ? html`<img class="ph" src=${cover.poster} alt="" />` : cover.video ? html`<video class="ph" src=${cover.video + "#t=0.1"} muted playsInline preload="metadata" />` : html`<i class="ph" style=${{ background: washOf(p.handle) }} />`)}${!cover && html`<i class="ph" style=${{ background: washOf(p.handle) }} />`}
      <div class="pfp-hin"><span class="kick">Video editing portfolio</span><h1 class="caps">${p.name || p.handle}</h1>${p.bio && html`<p>${p.bio}</p>`}
        <div class="pfp-stats"><span><b>${total}</b> ${total === 1 ? "video" : "videos"}</span><span><b>${secs ? secs.length : 0}</b> ${secs && secs.length === 1 ? "section" : "sections"}</span><span><b>${fmtK(views)}</b> views on Rendrr</span></div></div></section>
    ${secs && secs.length > 1 && html`<nav class="pfp-nav">${secs.map(([name, l], i) => html`<button key=${name} type="button" class=${on === i ? "on" : ""} onClick=${() => jump(i)}>${name}<span>${l.length}</span></button>`)}</nav>`}
    ${!secs ? html`<section class="pfp-sec"><div class="pfp-grid">${[0, 1, 2].map((i) => html`<div key=${i} class="skeleton" style="aspect-ratio:16/9;border-radius:8px" />`)}</div></section>`
      : !secs.length ? html`<section class="pfp-sec"><${EmptyState} icon="film" title="No videos yet" text=${(p.name || p.handle) + " has not published an edit yet."} /></section>`
      : secs.map(([name, list, tall], i) => html`<section key=${name} class="pfp-sec" id=${"pfs" + i}><div class="pfp-sh"><h2 class="caps">${name}</h2><span>${list.length} ${list.length === 1 ? "video" : "videos"}</span></div>
        <div class=${"pfp-grid" + (tall ? " tall" : "")}>${list.map((g) => html`<${PfVideo} key=${g.id} g=${g} tall=${tall} onOpen=${() => setLb(g)} />`)}</div></section>`)}
    <footer class="pfp-foot"><span class="pfp-made">Made with <span class="pfp-r"><b>R</b>Rendrr</span></span><p>Editors use Rendrr to edit with their AI and share work like this with clients.</p><a class="btn white" href="/login" onClick=${(e) => { e.preventDefault(); go("/login"); }}>Make your portfolio free</a></footer>
    ${cur && html`<div class="pfp-lb" onClick=${(e) => { if (e.target === e.currentTarget) setLb(null); }} role="dialog" aria-modal="true" aria-label=${cur.g.title}>
      <div class=${"pfp-lbx" + (cur.tall ? " v" : "")}><button type="button" class="btn icon secondary pfp-lbc" aria-label="Close" onClick=${() => setLb(null)}><${Icon} name="x" size="18" /></button>
        <div class="pfp-lbp">${cur.g.video ? html`<video key=${cur.g.id} src=${cur.g.video} poster=${cur.g.poster || undefined} controls autoplay playsInline />` : cur.g.poster ? html`<img src=${cur.g.poster} alt="" />` : html`<i class="ph" style=${{ background: washOf(cur.g.id) }} />`}</div>
        <div class="pfp-lbi"><div><b>${cur.g.title}</b><small>${fmtK(cur.g.views)} views${cur.g.duration ? " · " + fmtDur(cur.g.duration) : ""}</small></div>
          <div class="pfp-lbn"><button type="button" class="btn icon secondary" aria-label="Previous" disabled=${li <= 0} onClick=${() => setLb(flat[li - 1].g)}>${RI({ n: "chevl" })}</button><button type="button" class="btn icon secondary" aria-label="Next" disabled=${li >= flat.length - 1} onClick=${() => setLb(flat[li + 1].g)}>${RI({ n: "chev" })}</button></div></div></div></div>`}
  </div>`;
}

function PfVideo({ g, tall, onOpen }) {
  const ref = useRef(null);
  const play = () => { const v = ref.current; if (v) { v.muted = true; v.play().catch(() => {}); } };
  const stop = () => { const v = ref.current; if (v) v.pause(); };
  return html`<button class=${"pfp-v " + (tall ? "v" : "h")} type="button" data-pfv=${g.id} onClick=${onOpen} onMouseEnter=${play} onMouseLeave=${stop} onFocus=${play} onBlur=${stop} aria-label=${"Play " + (g.title || "video")}>
    ${g.video ? html`<video class="ph" ref=${ref} src=${g.poster ? g.video : g.video + "#t=0.1"} poster=${g.poster || undefined} muted loop playsInline preload=${g.poster ? "none" : "metadata"} />` : g.poster ? html`<img class="ph" src=${g.poster} alt="" loading="lazy" />` : html`<i class="ph" style=${{ background: washOf(g.id) }} />`}
    <span class="pl">${RI({ n: "play" })}</span><span class="pfp-vt"><b>${g.title}</b>${g.duration ? html`<small>${fmtDur(g.duration)}</small>` : null}</span><span class="prog" /></button>`;
}
