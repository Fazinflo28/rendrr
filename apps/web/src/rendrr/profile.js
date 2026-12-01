/* ===================== public profiles (/u/:handle) ===================== */
// Higgsfield style: a cover, the person on the left (picture, name, handle, numbers, Follow or Edit profile, bio,
// badges, member since, links) and their works on the right in tabs. /profile opens your own.
import { useRouter } from "next/navigation";
import { useState, useEffect, useRef, html, Icon, Btn, Modal, Field, EmptyState, ErrorState, useToast, useNav, useApp, useAsync } from "./ui";
import { Avatar, Verified, FollowBtn, WorkTile, fmtK, washOf, socialUrl, SOCIAL_KEYS, SOCIAL_LABEL } from "./community-ui";
import { PostCard } from "./community";
import { api } from "./api";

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
const TABS = [["all", "All works"], ["projects", "Projects"], ["shorts", "Shorts"], ["posts", "Posts"], ["achievements", "Achievements"]];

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
        <div class="cm-pp-st"><div><b id="pp-followers" title=${Number(followersN).toLocaleString()}>${fmtK(followersN)}</b><span>Followers</span></div><div><b>${fmtK(followingN)}</b><span>Following</span></div><div><b>${fmtK(p.likes || 0)}</b><span>Likes</span></div></div>
        ${p.isMe ? html`<div class="cm-pp-acts"><${Btn} kind="white" icon="edit" id="edit-profile" onClick=${() => setEdit(true)}>Edit profile<//><${Btn} kind="secondary" icon="share" aria-label="Copy profile link" title="Copy profile link" onClick=${share} /></div>`
          : html`<div class="cm-pp-acts">${iFollow === null ? html`<div class="skeleton" style="flex:1;height:44px;border-radius:12px" />` : html`<${FollowBtn} user=${{ ...p, followers: followersN }} on=${iFollow} size="lg" id="profile-follow" onChange=${setFollow} />`}<${Btn} kind="secondary" icon="chats" aria-label="Send a message" title="Send a message" id="profile-message" disabled=${dmBusy} onClick=${message} /></div>`}
        ${p.bio && html`<div class="cm-pp-div" /><p class="cm-pp-bio">${p.bio}</p>`}
        ${badges.length > 0 && html`<div class="cm-pp-div" /><div class="cm-pp-bdg">${badges.slice(0, 3).map((k) => { const [ic, label, , bg] = badgeOf(k); return html`<span key=${k} class="b" style=${{ background: bg }} title=${label} aria-label=${label}><${Icon} name=${ic} size="22" /></span>`; })}${badges.length > 3 ? html`<button type="button" class="more" onClick=${() => setTab("achievements")}>+${badges.length - 3}<${Icon} name="chev" size="13" /></button>` : html`<button type="button" class="more" onClick=${() => setTab("achievements")}>See all<${Icon} name="chev" size="13" /></button>`}</div>`}
        ${since && html`<div class="cm-pp-div" /><div class="cm-pp-mem"><span class="lg">R</span>Member since ${since}</div>`}
        ${links.length > 0 && html`<div class="cm-pp-div" /><div class="cm-pp-soc">${links.map(([k, u]) => html`<a key=${k} href=${u} target="_blank" rel="noopener noreferrer nofollow" aria-label=${SOCIAL_LABEL[k]} title=${SOCIAL_LABEL[k]}><${Icon} name=${SOCIAL_ICON[k]} size="19" /></a>`)}</div>`}
      </aside>
      <section class="cm-pp-r">
        <div class="cm-pp-tabs" role="tablist">${TABS.map(([k, l]) => html`<button key=${k} type="button" role="tab" aria-selected=${tab === k} class=${tab === k ? "on" : ""} data-pptab=${k} onClick=${() => setTab(k)}>${l}</button>`)}</div>
        ${tab === "all" && html`<div>
          ${featured && html`<div class="cm-pp-feat"><${WorkTile} g=${featured} big /><div class="ov"><span class="cm-chip">Featured</span><h2>${featured.title}</h2><div class="stx"><span><${Icon} name="heart" size="16" />${fmtK(featured.likes)}</span><span><${Icon} name="eye" size="16" />${fmtK(featured.views)}</span></div><${Btn} kind="white" icon="spark" onClick=${() => go("/explore?side=community&v=" + encodeURIComponent(featured.id))}>Use this style<//></div></div>`}
          <div class="cm-pp-sh">All works <span>${works ? works.length : ""}</span></div>
          <${WorksGrid} items=${works} empty=${p.isMe ? "You have not published an edit yet" : "No published works yet"} />
        </div>`}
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
