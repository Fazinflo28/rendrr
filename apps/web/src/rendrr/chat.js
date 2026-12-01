/* ===================== community chat (Discord style) ===================== */
// The chat side of /feed: a channel (/feed/c/:slug) or a direct message (/feed/dm/:id). Messages, replies, reactions,
// @mentions, files, edit and delete; live updates come from the hub's /chat/live stream (community.js).
import { useState, useEffect, useRef, useMemo, html, Icon, Btn, Modal, EmptyState, useToast, useNav } from "./ui";
import { Avatar, Verified, RichText, InViewVideo, ProfileLink, chatTime, fmtK } from "./community-ui";
import { api } from "./api";

export const EMOJIS = ["👍", "❤️", "😂", "🔥", "🎉", "👀", "🙌", "💀", "😍", "🙏"];
const safeUrl = (u) => (typeof u === "string" && /^(https:|http:|blob:)/i.test(u) ? u : null);
const fmtSize = (b) => { const n = Number(b) || 0; if (n >= 1e6) return (n / 1e6).toFixed(1) + " MB"; if (n >= 1e3) return Math.round(n / 1e3) + " KB"; return n + " B"; };
const sameDay = (a, b) => new Date(a).toDateString() === new Date(b).toDateString();
const dayLabel = (t) => { const d = new Date(t), now = new Date(); const y = new Date(); y.setDate(now.getDate() - 1); return d.toDateString() === now.toDateString() ? "Today" : d.toDateString() === y.toDateString() ? "Yesterday" : d.toLocaleDateString([], { weekday: "long", month: "short", day: "numeric" }); };

/** A small emoji row that opens next to a button. */
function EmojiPop({ onPick, onClose, up = true }) {
  const ref = useRef(null);
  useEffect(() => {
    const k = (e) => { if (!ref.current?.contains(e.target)) onClose(); };
    const esc = (e) => e.key === "Escape" && onClose();
    setTimeout(() => window.addEventListener("pointerdown", k), 0); window.addEventListener("keydown", esc);
    return () => { window.removeEventListener("pointerdown", k); window.removeEventListener("keydown", esc); };
  }, []);
  return html`<div ref=${ref} class=${"cm-emo" + (up ? " up" : "")} role="menu" aria-label="Pick a reaction">${EMOJIS.map((e) => html`<button key=${e} type="button" role="menuitem" data-emoji=${e} onClick=${(ev) => { ev.stopPropagation(); onPick(e); onClose(); }}>${e}</button>`)}</div>`;
}

function Attachment({ a }) {
  const url = safeUrl(a?.url); if (!url) return null;
  if (a.kind === "image") return html`<a class="cm-att img" href=${url} target="_blank" rel="noopener noreferrer"><img src=${url} alt=${a.name || "Picture"} loading="lazy" /></a>`;
  if (a.kind === "video") return html`<div class="cm-att vid"><${InViewVideo} src=${url} ori="auto" /></div>`;
  return html`<a class="cm-att file" href=${url} target="_blank" rel="noopener noreferrer" download=${a.name || true}><span class="cm-fi"><${Icon} name="file" size="20" /></span><span class="fn"><b>${a.name || "File"}</b><small>${fmtSize(a.size)}</small></span><${Icon} name="download" size="18" /></a>`;
}

function MessageRow({ m, cont, myHandle, isAdmin, onReact, onReply, onEdit, onDelete, highlight }) {
  const [emo, setEmo] = useState(false); const [editing, setEditing] = useState(false); const [draft, setDraft] = useState(m.text);
  const mine = m.mine || (myHandle && m.author?.handle === myHandle);
  const mentionsMe = myHandle && (m.mentions || []).includes(myHandle) && !mine;
  const team = m.author?.handle === "rendrr" || m.author?.id === "team";
  const save = async () => { const t = draft.trim(); if (!t || t === m.text) { setEditing(false); return; } if (await onEdit(m, t)) setEditing(false); };
  return html`<div class=${"cm-msg" + (cont ? " cont" : "") + (mentionsMe ? " me-m" : "") + (highlight ? " hl" : "")} data-msg=${m.id} data-mine=${mine ? "1" : "0"}>
    ${cont ? html`<span class="cm-msg-gap" aria-hidden="true" />` : html`<${ProfileLink} handle=${m.author?.handle} className="cm-msg-av"><${Avatar} user=${m.author} size=${40} /><//>`}
    <div class="cm-msg-b">
      ${m.replyTo && html`<div class="cm-msg-rf"><${Icon} name="reply" size="13" /><b>${m.replyTo.author?.name || m.replyTo.author?.handle}</b><span>${m.replyTo.text}</span></div>`}
      ${!cont && html`<div class="cm-msg-h"><${ProfileLink} handle=${m.author?.handle} className="cm-msg-n">${m.author?.name || m.author?.handle}<//><${Verified} on=${m.author?.verified} size=${13} />${team && html`<span class="cm-role">Team</span>`}<small>${chatTime(m.at)}</small></div>`}
      ${editing ? html`<div class="cm-msg-edit"><textarea aria-label="Edit message" value=${draft} maxLength="2000" autoFocus onInput=${(e) => setDraft(e.target.value)} onKeyDown=${(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); save(); } if (e.key === "Escape") { setEditing(false); setDraft(m.text); } }} /><div class="row" style="gap:6px"><${Btn} size="sm" kind="secondary" onClick=${() => { setEditing(false); setDraft(m.text); }}>Cancel<//><${Btn} size="sm" id="msg-save" onClick=${save}>Save<//></div></div>`
        : m.text && html`<div class="cm-msg-t"><${RichText} text=${m.text} mentions=${m.mentions} />${m.edited && html`<small class="cm-edited">(edited)</small>`}</div>`}
      ${m.attachment && html`<${Attachment} a=${m.attachment} />`}
      ${(m.reactions || []).length > 0 && html`<div class="cm-rx">${m.reactions.map((r) => html`<button key=${r.emoji} type="button" class=${r.mine ? "on" : ""} aria-pressed=${!!r.mine} data-rx=${r.emoji} aria-label=${"React " + r.emoji + ", " + r.count} onClick=${() => onReact(m, r.emoji)}><span class="e">${r.emoji}</span>${fmtK(r.count)}</button>`)}</div>`}
    </div>
    ${!editing && html`<div class=${"cm-tools" + (emo ? " open" : "")}>
      <button type="button" aria-label="React with thumbs up" onClick=${() => onReact(m, "👍")}>👍</button>
      <button type="button" aria-label="React with fire" onClick=${() => onReact(m, "🔥")}>🔥</button>
      <button type="button" aria-label="Add a reaction" data-rxadd onClick=${() => setEmo((o) => !o)}><${Icon} name="smile" size="17" /></button>
      <button type="button" aria-label="Reply" data-reply onClick=${() => onReply(m)}><${Icon} name="reply" size="17" /></button>
      ${mine && html`<button type="button" aria-label="Edit" data-edit onClick=${() => { setDraft(m.text); setEditing(true); }}><${Icon} name="edit" size="17" /></button>`}
      ${(mine || isAdmin) && html`<button type="button" aria-label="Delete" data-del onClick=${() => onDelete(m)}><${Icon} name="trash" size="17" /></button>`}
      ${emo && html`<${EmojiPop} onPick=${(e) => onReact(m, e)} onClose=${() => setEmo(false)} up=${false} />`}
    </div>`}
  </div>`;
}

/** The message box: text with @mention suggestions, a file, a reply, Enter to send. */
function Composer({ placeholder, disabled, disabledText, replyTo, onCancelReply, onSend, pool }) {
  const toast = useToast();
  const [text, setText] = useState(""); const [att, setAtt] = useState(null); const [sending, setSending] = useState(false);
  const [ment, setMent] = useState(null); const [idx, setIdx] = useState(0); const [remote, setRemote] = useState([]); const [emo, setEmo] = useState(false);
  const ta = useRef(null); const fileRef = useRef(null);
  useEffect(() => { if (replyTo) ta.current?.focus(); }, [replyTo]);
  // The handle being typed after @, if any.
  const query = (v, pos) => { const m = v.slice(0, pos).match(/(^|\s)@([a-z0-9_]{0,24})$/i); return m ? m[2].toLowerCase() : null; };
  useEffect(() => {
    if (ment === null || ment.length < 1) { setRemote([]); return; }
    let on = true; const t = setTimeout(() => api.listCreators("top", ment).then((l) => on && setRemote(l || [])).catch(() => {}), 200);
    return () => { on = false; clearTimeout(t); };
  }, [ment]);
  const hits = useMemo(() => {
    if (ment === null) return [];
    const all = new Map(); [...pool, ...remote].forEach((u) => { if (u?.handle && !u.isMe && !all.has(u.handle)) all.set(u.handle, u); });
    return [...all.values()].filter((u) => u.handle.startsWith(ment) || (u.name || "").toLowerCase().startsWith(ment)).slice(0, 6);
  }, [ment, pool, remote]);
  const onInput = (e) => {
    const v = e.target.value; setText(v);
    e.target.style.height = "auto"; e.target.style.height = Math.min(e.target.scrollHeight, 180) + "px";
    setMent(query(v, e.target.selectionStart)); setIdx(0);
  };
  const pick = (u) => {
    const el = ta.current; const pos = el.selectionStart;
    const before = text.slice(0, pos).replace(/@([a-z0-9_]{0,24})$/i, "@" + u.handle + " ");
    const v = before + text.slice(pos); setText(v); setMent(null);
    setTimeout(() => { el.focus(); el.setSelectionRange(before.length, before.length); }, 0);
  };
  const choose = async (file) => {
    if (!file) return;
    if (file.size > 50 * 1024 * 1024) { toast("That file is over 50 MB. Pick a smaller one."); return; }
    const preview = /^image\//.test(file.type) ? URL.createObjectURL(file) : null;
    setAtt({ name: file.name, size: file.size, preview, pct: 0, key: null });
    try { const r = await api.uploadChatFile(file, (pct) => setAtt((a) => (a ? { ...a, pct } : a))); setAtt((a) => (a ? { ...a, key: r.key, pct: 100 } : a)); }
    catch (er) { setAtt(null); toast(er.message); }
  };
  const send = async () => {
    const t = text.trim();
    if (sending || (!t && !att)) return;
    if (att && !att.key) { toast("One moment, the file is still uploading."); return; }
    setSending(true);
    const ok = await onSend({ text: t, ...(replyTo ? { replyToId: replyTo.id } : {}), ...(att ? { attachmentKey: att.key, attachmentName: att.name } : {}) });
    setSending(false);
    if (ok) { setText(""); setAtt(null); if (ta.current) ta.current.style.height = ""; ta.current?.focus(); }
  };
  const onKey = (e) => {
    if (hits.length) {
      if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); setIdx((i) => (i + (e.key === "ArrowDown" ? 1 : -1) + hits.length) % hits.length); return; }
      if (e.key === "Enter" || e.key === "Tab") { e.preventDefault(); pick(hits[Math.min(idx, hits.length - 1)]); return; }
      if (e.key === "Escape") { setMent(null); return; }
    }
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); send(); }
  };
  if (disabled) return html`<div class="cm-cmp"><div class="cm-cbar off">${disabledText}</div></div>`;
  return html`<div class="cm-cmp">
    ${hits.length > 0 && html`<div class="cm-ment" role="listbox" aria-label="People"><div class="hd">People</div>${hits.map((u, i) => html`<button key=${u.handle} type="button" role="option" aria-selected=${i === idx} class=${i === idx ? "on" : ""} data-mention=${u.handle} onMouseDown=${(e) => { e.preventDefault(); pick(u); }}><${Avatar} user=${u} size=${24} /><span>${u.handle}</span><small>${u.name}</small></button>`)}</div>`}
    ${replyTo && html`<div class="cm-rbar"><${Icon} name="reply" size="15" />Replying to <b>${replyTo.author?.name || replyTo.author?.handle}</b><button type="button" aria-label="Cancel reply" onClick=${onCancelReply}><${Icon} name="x" size="15" /></button></div>`}
    <div class=${"cm-cbar" + (replyTo ? " joined" : "")}>
      <button type="button" class="cm-ib plus" aria-label="Attach a file" id="chat-attach" onClick=${() => fileRef.current?.click()}><${Icon} name="plus" size="20" /></button>
      <input ref=${fileRef} type="file" hidden id="chat-file" accept="image/*,video/*,.pdf,.zip,.txt,audio/*" onChange=${(e) => { choose(e.target.files?.[0]); e.target.value = ""; }} />
      <div class="cm-cin">
        ${att && html`<div class="cm-attp"><span class="a">${att.preview ? html`<img src=${att.preview} alt="" />` : html`<${Icon} name="file" size="18" />`}</span><span class="an"><b>${att.name}</b><small>${att.key ? fmtSize(att.size) : "Uploading " + (att.pct || 0) + "%"}</small></span><button type="button" aria-label="Remove file" onClick=${() => setAtt(null)}><${Icon} name="x" size="13" /></button></div>`}
        <textarea ref=${ta} id="chat-input" rows="1" placeholder=${placeholder} aria-label="Message" maxLength="2000" value=${text} onInput=${onInput} onKeyDown=${onKey} onBlur=${() => setTimeout(() => setMent(null), 120)} />
      </div>
      <div style="position:relative">
        <button type="button" class="cm-ib" aria-label="Emoji" onClick=${() => setEmo((o) => !o)}><${Icon} name="smile" size="20" /></button>
        ${emo && html`<${EmojiPop} onPick=${(e) => { setText((t) => t + e); ta.current?.focus(); }} onClose=${() => setEmo(false)} />`}
      </div>
      <button type="button" class="cm-ib snd" aria-label="Send" id="chat-send" disabled=${sending || (!text.trim() && !att)} onClick=${send}><${Icon} name="sendRight" size="17" /></button>
    </div>
  </div>`;
}

/** One channel or DM: its messages, live, and the box to write in. */
export function ChatPane({ kind, id, channel, dm, me, isAdmin, subscribe, onOpenDrawer, pool, onSeen, onPeople }) {
  const toast = useToast();
  const where = (kind === "dm" ? "dm:" : "channel:") + id;
  const [msgs, setMsgs] = useState(null); const [more, setMore] = useState(false); const [error, setError] = useState(null); const [older, setOlder] = useState(false);
  const [replyTo, setReplyTo] = useState(null); const [confirm, setConfirm] = useState(null);
  const box = useRef(null); const stick = useRef(true);
  const myHandle = me?.handle;
  const load = () => {
    setMsgs(null); setError(null); stick.current = true;
    (kind === "dm" ? api.listDmMessages(id) : api.listChannelMessages(id)).then((r) => { setMsgs(r.messages || []); setMore(!!r.more); onSeen?.(); }).catch(setError);
  };
  useEffect(() => { load(); setReplyTo(null); }, [where]);
  // Live: new messages here, edits, deletes and reactions anywhere in this list.
  useEffect(() => subscribe((e) => {
    if (e.type === "message" && e.where === where && e.message) { setMsgs((l) => (l && !l.some((x) => x.id === e.message.id) ? [...l, e.message] : l)); onSeen?.(); }
    if (e.type === "delete") setMsgs((l) => l && l.filter((x) => x.id !== e.id));
    // The stream is made for each reader (its `mine` is mine); an older server's without it keeps what was here.
    if (e.type === "edit" && e.message) setMsgs((l) => l && l.map((x) => (x.id === e.message.id ? { ...e.message, mine: e.message.mine ?? x.mine } : x)));
    if (e.type === "react") setMsgs((l) => l && l.map((x) => (x.id === e.id ? { ...x, reactions: (e.reactions || []).map((r) => ({ ...r, mine: typeof r.mine === "boolean" ? r.mine : (x.reactions || []).find((o) => o.emoji === r.emoji)?.mine ?? false })) } : x)));
  }), [where, subscribe]);
  // Who writes here (the right rail and @mention suggestions).
  useEffect(() => { if (!msgs) return; const seen = new Map(); [...msgs].reverse().forEach((m) => { if (m.author?.handle && !seen.has(m.author.handle)) seen.set(m.author.handle, m.author); }); onPeople?.([...seen.values()]); }, [msgs]);
  // Stay at the newest message unless the reader scrolled up.
  useEffect(() => { const el = box.current; if (el && stick.current) el.scrollTop = el.scrollHeight; }, [msgs]);
  const onScroll = () => { const el = box.current; if (el) stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80; };
  const loadOlder = async () => {
    if (!msgs?.length || older) return; setOlder(true);
    const el = box.current; const h0 = el?.scrollHeight || 0;
    try { const r = await (kind === "dm" ? api.listDmMessages(id, msgs[0].id) : api.listChannelMessages(id, msgs[0].id)); stick.current = false; setMsgs((l) => [...(r.messages || []), ...l]); setMore(!!r.more); requestAnimationFrame(() => { if (el) el.scrollTop = el.scrollHeight - h0; }); }
    catch (er) { toast(er.message); } finally { setOlder(false); }
  };
  const send = async (body) => {
    try {
      const m = await (kind === "dm" ? api.sendDmMessage(id, body) : api.sendChannelMessage(id, body));
      stick.current = true; setMsgs((l) => (l && !l.some((x) => x.id === m.id) ? [...l, m] : l)); setReplyTo(null); return true;
    } catch (er) { toast(er.message); return false; }
  };
  const react = async (m, emoji) => {
    const was = (m.reactions || []).find((r) => r.emoji === emoji);
    const guess = was ? (m.reactions || []).map((r) => (r.emoji === emoji ? { ...r, mine: !r.mine, count: r.count + (r.mine ? -1 : 1) } : r)).filter((r) => r.count > 0) : [...(m.reactions || []), { emoji, count: 1, mine: true }];
    setMsgs((l) => l.map((x) => (x.id === m.id ? { ...x, reactions: guess } : x)));
    try { const r = await api.reactToMessage(m.id, emoji); setMsgs((l) => l.map((x) => (x.id === m.id ? { ...x, reactions: r.reactions || [] } : x))); }
    catch (er) { setMsgs((l) => l.map((x) => (x.id === m.id ? { ...x, reactions: m.reactions } : x))); toast(er.message); }
  };
  const edit = async (m, text) => {
    try { const u = await api.editMessage(m.id, text); setMsgs((l) => l.map((x) => (x.id === m.id ? { ...u, mine: x.mine } : x))); return true; }
    catch (er) { toast(er.message); return false; }
  };
  const del = async (m) => {
    setConfirm(null);
    try { await api.deleteMessage(m.id); setMsgs((l) => l.filter((x) => x.id !== m.id)); toast("Message deleted"); }
    catch (er) { toast(er.message); }
  };
  const other = dm?.other;
  const title = kind === "dm" ? html`<${Avatar} user=${other} size=${26} /><span>${other?.handle || "Message"}</span>` : html`<${Icon} name=${channel?.kind === "announce" ? "megaphone" : "hash"} size="19" /><span>${channel?.name || id}</span>`;
  const topic = kind === "dm" ? (other?.name || "") : channel?.topic || "";
  const announce = channel?.kind === "announce" && !isAdmin;
  return html`<section class="cm-chat" aria-label=${kind === "dm" ? "Direct message" : "Channel " + (channel?.name || id)}>
    <div class="cm-chat-h">
      <button type="button" class="cm-ib cm-drawer-btn" aria-label="Channels and messages" onClick=${onOpenDrawer}><${Icon} name="menu" size="20" /></button>
      <span class="hn">${title}</span>${topic && html`<span class="cm-tp">${topic}</span>`}
    </div>
    <div class="cm-msgs" ref=${box} onScroll=${onScroll} id="chat-messages">
      ${error ? html`<${EmptyState} icon="alert" title=${error.status === 404 ? "This chat is not here any more" : "Chat did not load"} text=${error.message} action=${html`<${Btn} size="sm" kind="secondary" onClick=${load}>Try again<//>`} />`
      : !msgs ? html`<div class="cm-msgs-sk" aria-busy="true">${[0, 1, 2, 3].map((i) => html`<div key=${i} class="row" style="gap:12px;align-items:flex-start"><div class="skeleton" style="width:40px;height:40px;border-radius:50%" /><div class="col" style="flex:1;gap:6px"><div class="skeleton sk-line" style=${{ width: 20 + i * 7 + "%" }} /><div class="skeleton sk-line" style=${{ width: 60 - i * 8 + "%" }} /></div></div>`)}</div>`
      : html`
        ${more ? html`<div class="cm-older"><${Btn} size="sm" kind="secondary" id="chat-older" disabled=${older} onClick=${loadOlder}>${older ? "Loading…" : "Load older messages"}<//></div>`
          : html`<div class="cm-wel">${kind === "dm" ? html`<${Avatar} user=${other} size=${64} /><h2>${other?.name || other?.handle}</h2><p>This is the start of your messages with @${other?.handle}.</p>` : html`<span class="bi"><${Icon} name=${channel?.kind === "announce" ? "megaphone" : "hash"} size="28" /></span><h2>Welcome to #${channel?.name || id}</h2><p>${channel?.topic}</p>`}</div>`}
        ${msgs.map((m, i) => {
          const p = msgs[i - 1];
          const newDay = !p || !sameDay(p.at, m.at);
          const cont = !newDay && p && p.author?.handle === m.author?.handle && !m.replyTo && m.at - p.at < 5 * 60_000;
          return html`${newDay && html`<div key=${"d" + m.id} class="cm-day">${dayLabel(m.at)}</div>`}<${MessageRow} key=${m.id} m=${m} cont=${cont} myHandle=${myHandle} isAdmin=${isAdmin} onReact=${react} onReply=${setReplyTo} onEdit=${edit} onDelete=${setConfirm} />`;
        })}`}
    </div>
    <${Composer} key=${where} placeholder=${kind === "dm" ? "Message @" + (other?.handle || "") : "Message #" + (channel?.name || id)} disabled=${announce} disabledText="Only the Rendrr team posts here. Reactions are open to everyone." replyTo=${replyTo} onCancelReply=${() => setReplyTo(null)} onSend=${send} pool=${pool} />
    ${confirm && html`<${Modal} title="Delete this message?" sub="It goes for everyone and cannot be brought back." onClose=${() => setConfirm(null)} footer=${html`<${Btn} kind="secondary" onClick=${() => setConfirm(null)}>Keep it<//><${Btn} id="msg-delete-yes" onClick=${() => del(confirm)}>Delete<//>`}><p class="cm-quote">${confirm.text || confirm.attachment?.name}</p><//>`}
  </section>`;
}

/** "New message": find someone by name or handle and open a direct message with them. */
export function NewDmModal({ onClose, onOpened }) {
  const toast = useToast(); const { go } = useNav();
  const [q, setQ] = useState(""); const [list, setList] = useState(null); const [busy, setBusy] = useState(null);
  useEffect(() => { let on = true; const t = setTimeout(() => api.listCreators("top", q).then((l) => on && setList((l || []).filter((u) => !u.isMe))).catch(() => on && setList([])), q ? 200 : 0); return () => { on = false; clearTimeout(t); }; }, [q]);
  const open = async (u) => {
    setBusy(u.handle);
    try { const d = await api.openDm(u.handle); onOpened?.(d); go("/feed/dm/" + encodeURIComponent(d.id)); onClose(); }
    catch (er) { toast(er.message); setBusy(null); }
  };
  return html`<${Modal} title="New message" sub="Find someone by name or handle." onClose=${onClose}>
    <div class="col" style="gap:10px">
      <label class="cm-search"><${Icon} name="search" size="16" /><input id="dm-search" class="input" autoFocus placeholder="Search people" value=${q} onInput=${(e) => setQ(e.target.value)} aria-label="Search people" /></label>
      <div class="cm-dm-pick">${list === null ? html`<div class="skeleton sk-line" style="width:60%" />` : list.length === 0 ? html`<p class="muted t-small">No one matches "${q}".</p>`
        : list.slice(0, 8).map((u) => html`<button key=${u.handle} type="button" data-dm-to=${u.handle} disabled=${!!busy} onClick=${() => open(u)}><${Avatar} user=${u} size=${34} /><span class="t"><b>${u.handle}<${Verified} on=${u.verified} size=${13} /></b><small>${u.name}</small></span><span class="go">${busy === u.handle ? "Opening…" : "Message"}</span></button>`)}</div>
    </div>
  <//>`;
}
