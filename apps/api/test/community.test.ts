// The community (the shared contract): profiles with handles made from the display name, follows, posts with replies,
// likes, hashtags and the feed tabs, chat channels with unread marks, reactions, edits and the admin-only announce
// channel, DMs, the Creators list and the Academy (YouTube titles from oEmbed, stubbed here). Needs a database and Redis.
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";

process.env.INTERNAL_API_SECRET ||= "test-internal-secret";
process.env.LOG_LEVEL = process.env.TEST_LOG || "silent";
const ready = !!process.env.DATABASE_URL && !!process.env.REDIS_URL;
const run = Math.random().toString(36).slice(2, 8);

describe("community", { skip: !ready && "needs a database and Redis" }, async () => {
  const { prisma } = await import("@rendrr/db");
  const { redis } = await import("@rendrr/core");
  const { buildServer } = await import("../src/server");
  const { personalize, handleCandidate } = await import("../src/services/community");
  const { DEFAULT_STYLE_ID, parseHashtags, parseMentions, slugHandle, youtubeId } = await import("@rendrr/shared");
  let app: Awaited<ReturnType<typeof buildServer>>;
  const ids: Record<string, string> = {};
  const as = (clerk: string) => ({ "x-internal-secret": process.env.INTERNAL_API_SECRET!, "x-rendrr-clerk-id": clerk });
  const H = { maya: as(`cm_maya_${run}`), ben: as(`cm_ben_${run}`), zed: as(`cm_zed_${run}`), boss: as(`cm_boss_${run}`), nova: as(`cm_nova_${run}`), fast: as(`cm_fast_${run}`) };
  const handle: Record<string, string> = {};
  const academyIds: string[] = [];
  type Req = { method: "GET" | "POST" | "PATCH" | "DELETE"; url: string; headers?: Record<string, string>; payload?: object };
  const call = async (o: Req) => { const r = await app.inject(o as never); return { status: r.statusCode, body: r.body, json: () => r.json() }; };
  const realFetch = globalThis.fetch;

  before(async () => {
    app = await buildServer();
    const mk = (key: string, name: string, extra: Record<string, unknown> = {}) => prisma.user.create({ data: { clerkId: `cm_${key}_${run}`, email: `cm-${key}-${run}@test.rendrr.dev`, name, ...extra } });
    ids.maya = (await mk("maya", `Maya ${run}`)).id;
    ids.ben = (await mk("ben", `Bén O'Neil ${run}`)).id;
    // An account made with no name gets the email's first half as its name: the handle must not come from it.
    ids.zed = (await mk("zed", `cm-zed-${run}`)).id;
    ids.boss = (await mk("boss", "Admin", { role: "admin" })).id;
    ids.fast = (await mk("fast", `Fast ${run}`)).id;
  });
  after(async () => {
    globalThis.fetch = realFetch;
    await prisma.academyVideo.deleteMany({ where: { id: { in: academyIds } } });
    await prisma.user.deleteMany({ where: { id: { in: Object.values(ids) } } });
    await app.close(); await redis().quit().catch(() => {});
  });

  it("parses handles, hashtags, mentions and YouTube links", () => {
    assert.equal(slugHandle("Bén O'Neil"), "ben_o_neil");
    assert.equal(slugHandle("  !!  "), "");
    assert.equal(handleCandidate("maya", 0), "maya");
    assert.match(handleCandidate("maya", 1), /^maya\d{2}$/);
    assert.match(handleCandidate("", 0), /^creator\d{4}$/);
    assert.match(handleCandidate("admin", 0), /^creator\d{4}$/);
    assert.deepEqual(parseHashtags("New cut #Reels and #reels, #1 a#b #Color_Grade"), ["reels", "color_grade"]);
    assert.deepEqual(parseMentions("hey @Maya_1 and @ben, mail me at a@b.com"), ["maya_1", "ben"]);
    assert.equal(youtubeId("https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=10"), "dQw4w9WgXcQ");
    assert.equal(youtubeId("https://youtu.be/dQw4w9WgXcQ?si=x"), "dQw4w9WgXcQ");
    assert.equal(youtubeId("https://youtube.com/shorts/dQw4w9WgXcQ"), "dQw4w9WgXcQ");
    assert.equal(youtubeId("https://vimeo.com/123"), null);
  });

  describe("profiles", () => {
    it("makes a profile with a handle from the display name on the first call", async () => {
      const r = await call({ method: "GET", url: "/community/me", headers: H.maya });
      assert.equal(r.status, 200, r.body);
      const p = r.json();
      assert.equal(p.handle, `maya_${run}`);
      assert.equal(p.isMe, true);
      assert.equal(p.followers, 0); assert.equal(p.followersCount, 0); assert.equal(p.following, 0);
      assert.equal(p.verified, false); assert.deepEqual(p.badges, []); assert.deepEqual(p.links, {});
      assert.equal(typeof p.memberSince, "number");
      handle.maya = p.handle;
      const b = (await call({ method: "GET", url: "/community/me", headers: H.ben })).json();
      assert.equal(b.handle, `ben_o_neil_${run}`.slice(0, 20).replace(/_+$/, ""));
      handle.ben = b.handle;
      // The same profile on the next call.
      assert.equal((await call({ method: "GET", url: "/community/me", headers: H.maya })).json().id, ids.maya);
    });

    it("never takes a handle from the email, and never a reserved word", async () => {
      const z = (await call({ method: "GET", url: "/community/me", headers: H.zed })).json();
      assert.match(z.handle, /^creator\d{4}$/);
      assert.ok(!z.handle.includes("zed"));
      handle.zed = z.handle;
      const boss = (await call({ method: "GET", url: "/community/me", headers: H.boss })).json();
      assert.match(boss.handle, /^creator\d{4}$/);
      handle.boss = boss.handle;
    });

    it("edits the profile and refuses a taken, reserved or badly formed handle", async () => {
      const r = await call({ method: "PATCH", url: "/community/me", headers: H.zed, payload: { handle: `Zed_${run}`, name: "Zed", bio: "I cut reels.", links: { instagram: "@zed", website: "zed.example" } } });
      assert.equal(r.status, 200, r.body);
      const p = r.json();
      assert.equal(p.handle, `zed_${run}`);
      assert.equal(p.name, "Zed");
      assert.equal(p.bio, "I cut reels.");
      assert.deepEqual(p.links, { instagram: "@zed", website: "https://zed.example" });
      handle.zed = p.handle;
      const taken = await call({ method: "PATCH", url: "/community/me", headers: H.zed, payload: { handle: handle.maya } });
      assert.equal(taken.status, 409, taken.body);
      assert.equal(taken.json().error.code, "handle-taken");
      const reserved = await call({ method: "PATCH", url: "/community/me", headers: H.zed, payload: { handle: "admin" } });
      assert.equal(reserved.status, 400);
      assert.equal(reserved.json().error.code, "handle-reserved");
      assert.equal((await call({ method: "PATCH", url: "/community/me", headers: H.zed, payload: { handle: "no spaces!" } })).status, 400);
      assert.equal((await call({ method: "PATCH", url: "/community/me", headers: H.zed, payload: { bio: "x".repeat(281) } })).status, 400);
      // A cover must be the user's own upload.
      assert.equal((await call({ method: "PATCH", url: "/community/me", headers: H.zed, payload: { coverKey: `community/covers/${ids.maya}/x.jpg` } })).status, 400);
      const up = await call({ method: "POST", url: "/community/me/cover-upload", headers: H.zed, payload: { contentType: "image/jpeg", bytes: 2000 } });
      assert.equal(up.status, 200, up.body);
      assert.match(up.json().uploadUrl, /^https?:\/\//);
      const withCover = await call({ method: "PATCH", url: "/community/me", headers: H.zed, payload: { coverKey: up.json().key } });
      assert.equal(withCover.status, 200, withCover.body);
      assert.match(withCover.json().cover, /^https?:\/\//);
      assert.equal((await call({ method: "POST", url: "/community/me/cover-upload", headers: H.zed, payload: { contentType: "application/pdf", bytes: 2000 } })).status, 400);
    });

    it("shows a profile to everyone and 404s an unknown handle", async () => {
      const r = await call({ method: "GET", url: `/u/${handle.maya}` });
      assert.equal(r.status, 200, r.body);
      assert.equal(r.json().isMe, false);
      assert.equal(r.json().following, 0);
      assert.equal((await call({ method: "GET", url: `/u/nobody_${run}` })).status, 404);
      assert.equal((await call({ method: "GET", url: "/community/me" })).status, 401);
    });
  });

  describe("follows", () => {
    it("follows and unfollows with counts", async () => {
      const f = await call({ method: "POST", url: `/u/${handle.maya}/follow`, headers: H.ben });
      assert.equal(f.status, 200, f.body);
      assert.deepEqual(f.json(), { following: true, followers: 1 });
      assert.deepEqual((await call({ method: "POST", url: `/u/${handle.maya}/follow`, headers: H.ben })).json(), { following: true, followers: 1 });
      await call({ method: "POST", url: `/u/${handle.maya}/follow`, headers: H.zed });
      const seen = (await call({ method: "GET", url: `/u/${handle.maya}`, headers: H.ben })).json();
      assert.equal(seen.followersCount, 2); assert.equal(seen.followers, 2); assert.equal(seen.followedByMe, true);
      const benSeenByMaya = (await call({ method: "GET", url: `/u/${handle.ben}`, headers: H.maya })).json();
      assert.equal(benSeenByMaya.followingMe, true);
      assert.equal(benSeenByMaya.following, 1);
      const list = (await call({ method: "GET", url: `/u/${handle.maya}/followers` })).json();
      assert.deepEqual(list.users.map((u: { id: string }) => u.id).sort(), [ids.ben, ids.zed].sort());
      const following = (await call({ method: "GET", url: `/u/${handle.ben}/following`, headers: H.ben })).json();
      assert.equal(following.users[0].id, ids.maya); assert.equal(following.users[0].following, true);
      const un = await call({ method: "DELETE", url: `/u/${handle.maya}/follow`, headers: H.zed });
      assert.deepEqual(un.json(), { following: false, followers: 1 });
      assert.equal((await call({ method: "POST", url: `/u/${handle.maya}/follow`, headers: H.maya })).status, 400);
      assert.equal((await call({ method: "POST", url: `/u/${handle.maya}/follow` })).status, 401);
    });
  });

  describe("posts", () => {
    let top = "", reply = "";
    it("creates a post with hashtags and mentions, and a reply", async () => {
      const r = await call({ method: "POST", url: "/posts", headers: H.maya, payload: { text: `First cut! #Reels${run} with @${handle.ben} and @nobody_${run}` } });
      assert.equal(r.status, 200, r.body);
      const p = r.json();
      top = p.id;
      assert.equal(p.author.handle, handle.maya);
      assert.equal(p.mine, true); assert.equal(p.likes, 0); assert.equal(p.liked, false); assert.equal(p.replies, 0);
      assert.equal(p.parentId, null); assert.equal(p.video, null); assert.equal(p.template, null);
      const row = await prisma.post.findUniqueOrThrow({ where: { id: top } });
      assert.deepEqual(row.tags, [`reels${run}`]);
      assert.deepEqual(row.mentions, [handle.ben]);
      const rp = await call({ method: "POST", url: "/posts", headers: H.ben, payload: { text: "Love it", parentId: top } });
      assert.equal(rp.status, 200, rp.body);
      reply = rp.json().id;
      assert.equal(rp.json().parentId, top);
      const thread = (await call({ method: "GET", url: `/posts/${top}` })).json();
      assert.equal(thread.post.replies, 1);
      assert.deepEqual(thread.replies.map((x: { id: string }) => x.id), [reply]);
      assert.equal((await call({ method: "POST", url: "/posts", headers: H.maya, payload: { text: "   " } })).status, 400);
      assert.equal((await call({ method: "POST", url: "/posts", headers: H.maya, payload: { text: "x".repeat(1001) } })).status, 400);
    });

    it("toggles a like", async () => {
      const l = await call({ method: "POST", url: `/posts/${top}/like`, headers: H.ben });
      assert.deepEqual(l.json(), { likes: 1, liked: true });
      assert.deepEqual((await call({ method: "POST", url: `/posts/${top}/like`, headers: H.ben })).json(), { likes: 1, liked: true });
      assert.equal((await call({ method: "GET", url: `/posts/${top}`, headers: H.ben })).json().post.liked, true);
      assert.deepEqual((await call({ method: "DELETE", url: `/posts/${top}/like`, headers: H.ben })).json(), { likes: 0, liked: false });
      await call({ method: "POST", url: `/posts/${top}/like`, headers: H.zed });
    });

    it("shares an Explore item and an uploaded video", async () => {
      const g = await prisma.galleryItem.create({ data: { userId: ids.maya, author: "Maya", title: `Short ${run}`, styleId: DEFAULT_STYLE_ID, ori: "9:16", platforms: [], likes: 50, views: 900 } });
      const t = await call({ method: "POST", url: "/posts", headers: H.maya, payload: { text: "", galleryItemId: g.id } });
      assert.equal(t.status, 200, t.body);
      assert.deepEqual({ ...t.json().template, poster: null }, { id: g.id, title: `Short ${run}`, poster: null, ori: "vertical" });
      assert.equal((await call({ method: "POST", url: "/posts/video-upload", headers: H.maya, payload: { contentType: "image/png", bytes: 10 } })).status, 400);
      assert.equal((await call({ method: "POST", url: "/posts/video-upload", headers: H.maya, payload: { contentType: "video/mp4", bytes: 501 * 1024 * 1024 } })).status, 400);
      const up = await call({ method: "POST", url: "/posts/video-upload", headers: H.maya, payload: { contentType: "video/mp4", bytes: 1_000_000 } });
      assert.equal(up.status, 200, up.body);
      // Someone else's upload key is refused.
      assert.equal((await call({ method: "POST", url: "/posts", headers: H.ben, payload: { text: "mine?", videoKey: up.json().key } })).status, 400);
      const v = await call({ method: "POST", url: "/posts", headers: H.maya, payload: { text: "Watch", videoKey: up.json().key, ori: "horizontal" } });
      assert.equal(v.status, 200, v.body);
      assert.match(v.json().video.url, /^https?:\/\//);
      assert.equal(v.json().video.ori, "horizontal");
    });

    it("shows top-level posts on both feed tabs", async () => {
      const fy = await call({ method: "GET", url: "/feed?tab=foryou" });
      assert.equal(fy.status, 200, fy.body);
      const fyIds = fy.json().posts.map((p: { id: string }) => p.id);
      assert.ok(fyIds.includes(top));
      assert.ok(!fyIds.includes(reply), "replies stay off the feed");
      assert.ok("next" in fy.json());
      const fol = (await call({ method: "GET", url: "/feed?tab=following", headers: H.ben })).json();
      assert.ok(fol.posts.some((p: { id: string }) => p.id === top));
      assert.ok(fol.posts.every((p: { author: { id: string } }) => [ids.ben, ids.maya].includes(p.author.id)));
      const zedFeed = (await call({ method: "GET", url: "/feed?tab=following", headers: H.zed })).json();
      assert.ok(!zedFeed.posts.some((p: { id: string }) => p.id === top), "zed unfollowed maya");
      assert.equal((await call({ method: "GET", url: "/feed?tab=following" })).status, 401);
      const mine = (await call({ method: "GET", url: `/u/${handle.maya}/posts` })).json();
      assert.equal(mine.posts.length, 3); assert.equal(mine.next, null);
    });

    it("pages the feed with a cursor", async () => {
      const first = (await call({ method: "GET", url: "/feed" })).json();
      if (!first.next) return; // fewer than a page of posts in this database
      const second = (await call({ method: "GET", url: `/feed?cursor=${encodeURIComponent(first.next)}` })).json();
      const a = new Set(first.posts.map((p: { id: string }) => p.id));
      assert.ok(second.posts.every((p: { id: string }) => !a.has(p.id)));
    });

    it("lists hashtags from the last 7 days in trending", async () => {
      await call({ method: "POST", url: "/posts", headers: H.ben, payload: { text: `me too #reels${run}` } });
      const t = await call({ method: "GET", url: "/community/trending" });
      assert.equal(t.status, 200, t.body);
      const tag = t.json().tags.find((x: { tag: string }) => x.tag === `reels${run}`);
      assert.deepEqual(tag, { tag: `reels${run}`, posts: 2 });
      assert.ok(Array.isArray(t.json().creators));
    });

    it("lets only the author or an admin delete a post", async () => {
      assert.equal((await call({ method: "DELETE", url: `/posts/${top}`, headers: H.ben })).status, 403);
      assert.equal((await call({ method: "DELETE", url: `/posts/${reply}`, headers: H.ben })).status, 200);
      assert.equal((await call({ method: "GET", url: `/posts/${top}` })).json().post.replies, 0);
      const other = (await call({ method: "POST", url: "/posts", headers: H.ben, payload: { text: "to be removed" } })).json().id;
      assert.equal((await call({ method: "DELETE", url: `/posts/${other}`, headers: H.boss })).status, 200);
      assert.equal((await call({ method: "GET", url: `/posts/${other}` })).status, 404);
    });

    it("limits posts to 10 a minute per person", async () => {
      for (let i = 0; i < 10; i++) assert.equal((await call({ method: "POST", url: "/posts", headers: H.fast, payload: { text: `post ${i}` } })).status, 200);
      const r = await call({ method: "POST", url: "/posts", headers: H.fast, payload: { text: "one more" } });
      assert.equal(r.status, 429, r.body);
      assert.equal(r.json().error.code, "rate-limit");
    });
  });

  describe("works and creators", () => {
    it("shows a creator's works and shorts", async () => {
      await prisma.galleryItem.create({ data: { userId: ids.maya, author: "Maya", title: `Wide ${run}`, styleId: DEFAULT_STYLE_ID, ori: "16:9", platforms: [], likes: 2 } });
      const w = (await call({ method: "GET", url: `/u/${handle.maya}/works` })).json();
      const s = (await call({ method: "GET", url: `/u/${handle.maya}/shorts` })).json();
      assert.ok(Array.isArray(w.items) && Array.isArray(s.items));
      // Explore shows only items whose style exists; the default style is seeded.
      if (w.items.length) {
        assert.ok(s.items.every((i: { ori: string }) => i.ori === "9:16"));
        assert.ok(w.items.length >= s.items.length);
      }
    });

    it("sorts creators by top, new and rising and finds them by handle", async () => {
      ids.nova = (await prisma.user.create({ data: { clerkId: `cm_nova_${run}`, email: `cm-nova-${run}@test.rendrr.dev`, name: `Nova ${run}` } })).id;
      await call({ method: "POST", url: "/posts", headers: H.nova, payload: { text: "new here" } });
      const top = (await call({ method: "GET", url: "/creators?sort=top" })).json().creators.map((c: { id: string }) => c.id);
      assert.ok(top.indexOf(ids.maya) >= 0 && top.indexOf(ids.maya) < top.indexOf(ids.nova), "maya has more likes");
      const fresh = (await call({ method: "GET", url: "/creators?sort=new" })).json().creators.map((c: { id: string }) => c.id);
      assert.ok(fresh.indexOf(ids.nova) >= 0 && fresh.indexOf(ids.nova) < fresh.indexOf(ids.maya), "nova joined last");
      assert.equal((await call({ method: "GET", url: "/creators?sort=rising" })).status, 200);
      const q = (await call({ method: "GET", url: `/creators?q=${handle.maya}` })).json().creators;
      assert.deepEqual(q.map((c: { id: string }) => c.id), [ids.maya]);
      const m = q[0];
      assert.equal(m.likes, 52 + 1); // two works (50 + 2) and a like on her post
      assert.ok(m.views >= 900);
      assert.ok(m.topWorks.length >= 1 && m.topWorks.length <= 3);
      assert.equal(m.topWorks[0].ori, "vertical");
    });

    it("suggests people to follow, not me and not already followed", async () => {
      const s = (await call({ method: "GET", url: "/community/suggestions", headers: H.ben })).json();
      const got = s.users.map((u: { id: string }) => u.id);
      assert.ok(!got.includes(ids.ben));
      assert.ok(!got.includes(ids.maya));
    });
  });

  describe("chat", () => {
    let msg = "";
    it("lists the 6 channels with unread counts", async () => {
      const r = await call({ method: "GET", url: "/channels", headers: H.ben });
      assert.equal(r.status, 200, r.body);
      const slugs = r.json().channels.map((c: { slug: string }) => c.slug);
      for (const s of ["announcements", "general", "showcase", "feedback", "templates", "help"]) assert.ok(slugs.includes(s), s);
      const ann = r.json().channels.find((c: { slug: string }) => c.slug === "announcements");
      assert.equal(ann.kind, "announce");
      assert.equal(r.json().channels.find((c: { slug: string }) => c.slug === "general").unread, 0);
    });

    it("posts in a channel, counts it unread for others and marks it read", async () => {
      const p = await call({ method: "POST", url: "/channels/general/messages", headers: H.maya, payload: { text: `hi all @${handle.ben}` } });
      assert.equal(p.status, 200, p.body);
      msg = p.json().id;
      assert.equal(p.json().mine, true); assert.equal(p.json().edited, false);
      assert.deepEqual(p.json().mentions, [handle.ben]);
      assert.deepEqual(p.json().reactions, []);
      const unread = (await call({ method: "GET", url: "/channels", headers: H.ben })).json().channels.find((c: { slug: string }) => c.slug === "general").unread;
      assert.equal(unread, 1);
      const list = await call({ method: "GET", url: "/channels/general/messages", headers: H.ben });
      assert.equal(list.status, 200, list.body);
      assert.equal(list.json().messages.at(-1).id, msg);
      assert.equal(typeof list.json().more, "boolean");
      assert.equal((await call({ method: "GET", url: "/channels", headers: H.ben })).json().channels.find((c: { slug: string }) => c.slug === "general").unread, 0);
      const rep = await call({ method: "POST", url: "/channels/general/messages", headers: H.ben, payload: { text: "hey", replyToId: msg } });
      assert.equal(rep.status, 200, rep.body);
      assert.deepEqual(rep.json().replyTo, { id: msg, author: { handle: handle.maya, name: `Maya ${run}` }, text: `hi all @${handle.ben}` });
      assert.equal((await call({ method: "POST", url: "/channels/nowhere/messages", headers: H.ben, payload: { text: "?" } })).status, 404);
      assert.equal((await call({ method: "POST", url: "/channels/general/messages", headers: H.ben, payload: { text: "" } })).status, 400);
    });

    it("sends an attachment", async () => {
      assert.equal((await call({ method: "POST", url: "/chat/attachment-upload", headers: H.ben, payload: { contentType: "image/png", bytes: 51 * 1024 * 1024, name: "big.png" } })).status, 400);
      const up = await call({ method: "POST", url: "/chat/attachment-upload", headers: H.ben, payload: { contentType: "image/png", bytes: 1234, name: "frame.png" } });
      assert.equal(up.status, 200, up.body);
      const m = await call({ method: "POST", url: "/channels/showcase/messages", headers: H.ben, payload: { text: "", attachmentKey: up.json().key, attachmentName: "frame.png" } });
      assert.equal(m.status, 200, m.body);
      assert.equal(m.json().attachment.kind, "image"); assert.equal(m.json().attachment.size, 1234); assert.equal(m.json().attachment.name, "frame.png");
    });

    it("lets only admins post in announcements", async () => {
      const no = await call({ method: "POST", url: "/channels/announcements/messages", headers: H.ben, payload: { text: "hello?" } });
      assert.equal(no.status, 403, no.body);
      const yes = await call({ method: "POST", url: "/channels/announcements/messages", headers: H.boss, payload: { text: `Rendrr news ${run}` } });
      assert.equal(yes.status, 200, yes.body);
      await prisma.chatMessage.delete({ where: { id: yes.json().id } });
    });

    it("toggles reactions", async () => {
      let r = await call({ method: "POST", url: `/messages/${msg}/react`, headers: H.ben, payload: { emoji: "🔥" } });
      assert.equal(r.status, 200, r.body);
      assert.deepEqual(r.json().reactions, [{ emoji: "🔥", count: 1, mine: true }]);
      r = await call({ method: "POST", url: `/messages/${msg}/react`, headers: H.maya, payload: { emoji: "🔥" } });
      assert.deepEqual(r.json().reactions, [{ emoji: "🔥", count: 2, mine: true }]);
      r = await call({ method: "POST", url: `/messages/${msg}/react`, headers: H.ben, payload: { emoji: "🔥" } });
      assert.deepEqual(r.json().reactions, [{ emoji: "🔥", count: 1, mine: false }]);
      assert.equal((await call({ method: "POST", url: `/messages/${msg}/react`, headers: H.ben, payload: { emoji: "" } })).status, 400);
    });

    it("edits and deletes only your own messages (an admin may delete any)", async () => {
      assert.equal((await call({ method: "PATCH", url: `/messages/${msg}`, headers: H.ben, payload: { text: "hacked" } })).status, 403);
      const e = await call({ method: "PATCH", url: `/messages/${msg}`, headers: H.maya, payload: { text: "hi everyone" } });
      assert.equal(e.status, 200, e.body);
      assert.equal(e.json().text, "hi everyone"); assert.equal(e.json().edited, true);
      assert.equal((await call({ method: "DELETE", url: `/messages/${msg}`, headers: H.ben })).status, 403);
      assert.equal((await call({ method: "DELETE", url: `/messages/${msg}`, headers: H.maya })).status, 200);
      const other = (await call({ method: "POST", url: "/channels/help/messages", headers: H.ben, payload: { text: "spam" } })).json().id;
      assert.equal((await call({ method: "DELETE", url: `/messages/${other}`, headers: H.boss })).status, 200);
    });

    it("opens, sends and lists DMs", async () => {
      const d = await call({ method: "POST", url: "/dms", headers: H.ben, payload: { handle: `@${handle.maya}` } });
      assert.equal(d.status, 200, d.body);
      const dm = d.json();
      assert.equal(dm.other.id, ids.maya); assert.equal(dm.last, null); assert.equal(dm.unread, 0);
      assert.equal((await call({ method: "POST", url: "/dms", headers: H.maya, payload: { handle: handle.ben } })).json().id, dm.id);
      const s = await call({ method: "POST", url: `/dms/${dm.id}/messages`, headers: H.ben, payload: { text: "can you look at my cut?" } });
      assert.equal(s.status, 200, s.body);
      const mayaList = (await call({ method: "GET", url: "/channels", headers: H.maya })).json().dms;
      const t = mayaList.find((x: { id: string }) => x.id === dm.id);
      assert.equal(t.unread, 1); assert.equal(t.last.text, "can you look at my cut?"); assert.equal(t.last.mine, false); assert.equal(t.other.id, ids.ben);
      const msgs = (await call({ method: "GET", url: `/dms/${dm.id}/messages`, headers: H.maya })).json();
      assert.deepEqual(msgs.messages.map((m: { text: string }) => m.text), ["can you look at my cut?"]);
      assert.equal((await call({ method: "GET", url: "/channels", headers: H.maya })).json().dms.find((x: { id: string }) => x.id === dm.id).unread, 0);
      // Nobody else can read or write in it.
      assert.equal((await call({ method: "GET", url: `/dms/${dm.id}/messages`, headers: H.zed })).status, 404);
      assert.equal((await call({ method: "POST", url: `/dms/${dm.id}/messages`, headers: H.zed, payload: { text: "hi" } })).status, 404);
      assert.equal((await call({ method: "POST", url: `/messages/${s.json().id}/react`, headers: H.zed, payload: { emoji: "👍" } })).status, 404);
      assert.equal((await call({ method: "POST", url: "/dms", headers: H.ben, payload: { handle: handle.ben } })).status, 400);
    });

    it("sends live events only to the people they are for, as each of them sees them", () => {
      const message = { id: "m1", author: { id: ids.ben, handle: "b" }, text: "x", mine: false, reactions: [{ emoji: "👍", count: 1, users: [ids.maya] }] };
      const raw = JSON.stringify({ type: "message", where: "dm:d1", message, to: [ids.ben, ids.maya] });
      assert.equal(personalize(raw, ids.zed), null);
      const forBen = personalize(raw, ids.ben) as { message: { mine: boolean; author: { isMe: boolean }; reactions: unknown[] }; to?: unknown };
      assert.equal(forBen.message.mine, true); assert.equal(forBen.message.author.isMe, true);
      assert.deepEqual(forBen.message.reactions, [{ emoji: "👍", count: 1, mine: false }]);
      assert.equal("to" in forBen, false);
      const forMaya = personalize(raw, ids.maya) as { message: { mine: boolean; reactions: unknown[] } };
      assert.equal(forMaya.message.mine, false);
      assert.deepEqual(forMaya.message.reactions, [{ emoji: "👍", count: 1, mine: true }]);
      assert.deepEqual(personalize(JSON.stringify({ type: "delete", id: "m1", to: null }), ids.zed), { type: "delete", id: "m1" });
    });
  });

  describe("academy", () => {
    it("lets admins add a YouTube lesson with its oEmbed title, and delete it", async () => {
      const seen: string[] = [];
      globalThis.fetch = (async (url: string | URL) => {
        seen.push(String(url));
        return new Response(JSON.stringify({ title: "Cutting on the beat" }), { status: 200, headers: { "content-type": "application/json" } });
      }) as typeof fetch;
      assert.equal((await call({ method: "POST", url: "/admin/academy", headers: H.ben, payload: { url: "https://youtu.be/dQw4w9WgXcQ", category: "Basics" } })).status, 403);
      const a = await call({ method: "POST", url: "/admin/academy", headers: H.boss, payload: { url: "https://www.youtube.com/shorts/dQw4w9WgXcQ", category: `Basics ${run}` } });
      assert.equal(a.status, 200, a.body);
      academyIds.push(a.json().id);
      assert.equal(a.json().youtubeId, "dQw4w9WgXcQ"); assert.equal(a.json().title, "Cutting on the beat"); assert.equal(a.json().minutes, null);
      assert.ok(seen.some((u) => u.startsWith("https://www.youtube.com/oembed?url=") && u.includes("format=json")));
      // YouTube does not answer: the title sent, else "YouTube video".
      globalThis.fetch = (async () => new Response("nope", { status: 500 })) as typeof fetch;
      const b = await call({ method: "POST", url: "/admin/academy", headers: H.boss, payload: { url: "https://www.youtube.com/watch?v=aaaaaaaaaaa", category: `Color ${run}`, title: "Grading 101" } });
      academyIds.push(b.json().id);
      assert.equal(b.json().title, "Grading 101");
      const c = await call({ method: "POST", url: "/admin/academy", headers: H.boss, payload: { url: "https://youtu.be/bbbbbbbbbbb", category: `Color ${run}` } });
      academyIds.push(c.json().id);
      assert.equal(c.json().title, "YouTube video");
      assert.ok(c.json().position > a.json().position);
      globalThis.fetch = realFetch;
      assert.equal((await call({ method: "POST", url: "/admin/academy", headers: H.boss, payload: { url: "https://vimeo.com/1", category: "x" } })).status, 400);
      const list = (await call({ method: "GET", url: "/academy" })).json();
      assert.ok(list.videos.some((v: { id: string }) => v.id === a.json().id));
      const cats = list.categories as string[];
      assert.ok(cats.indexOf(`Basics ${run}`) >= 0 && cats.indexOf(`Basics ${run}`) < cats.indexOf(`Color ${run}`));
      assert.equal(cats.filter((x) => x === `Color ${run}`).length, 1);
      assert.equal((await call({ method: "DELETE", url: `/admin/academy/${a.json().id}`, headers: H.ben })).status, 403);
      assert.equal((await call({ method: "DELETE", url: `/admin/academy/${a.json().id}`, headers: H.boss })).status, 200);
      assert.equal((await call({ method: "DELETE", url: `/admin/academy/${a.json().id}`, headers: H.boss })).status, 404);
    });
  });
});
