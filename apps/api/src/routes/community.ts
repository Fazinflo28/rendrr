// The community's API (the shared contract): profiles and follows, the feed, chat channels and DMs with a live stream,
// Creators and the Academy. Profiles, posts, Creators and the Academy are open to everyone; the rest needs a login.
import { AcademyAdd, ChatEdit, ChatInput, CommunityProfilePatch, DmOpen, PostInput, ReactInput, UploadRequest } from "@rendrr/shared";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { authenticate } from "../auth";
import { listen, openSse } from "../live";
import {
  LIVE_CHANNEL, academy, addAcademyVideo, channelMessages, channelsList, createPost, creators, deleteAcademyVideo, deleteMessage, deletePost,
  dmMessages, editMessage, feed, follow, followList, getPost, likePost, myProfile, openDm, patchProfile, personalize, postToChannel, postToDm,
  publicProfile, react, startUpload, suggestions, trending, userPosts, userWorks,
} from "../services/community";

/** Public pages: a valid login adds what the user sees as themselves (likes, follows); a bad one is just logged out. */
async function optionalAuth(req: FastifyRequest, reply: FastifyReply) {
  if (!req.headers.authorization && !req.headers["x-internal-secret"]) return;
  try { await authenticate(req, reply); } catch { req.user = undefined; }
}

const param = (req: { params: unknown }, k: string) => String((req.params as Record<string, unknown>)[k] ?? "");
const query = (req: { query: unknown }, k: string) => {
  const v = (req.query as Record<string, unknown> | undefined)?.[k];
  return typeof v === "string" && v ? v.slice(0, 500) : undefined;
};

export default async function community(app: FastifyInstance) {
  // ---------------- open to everyone
  app.register(async (pub) => {
    pub.addHook("preHandler", optionalAuth);
    const me = (req: FastifyRequest) => req.user?.id || "";
    pub.get("/u/:handle", async (req) => publicProfile(param(req, "handle"), me(req)));
    pub.get("/u/:handle/works", async (req) => userWorks(param(req, "handle"), me(req), false));
    pub.get("/u/:handle/shorts", async (req) => userWorks(param(req, "handle"), me(req), true));
    pub.get("/u/:handle/posts", async (req) => userPosts(param(req, "handle"), query(req, "cursor"), me(req)));
    pub.get("/u/:handle/followers", async (req) => followList(param(req, "handle"), "followers", me(req)));
    pub.get("/u/:handle/following", async (req) => followList(param(req, "handle"), "following", me(req)));
    pub.get("/feed", async (req) => feed(query(req, "tab") === "following" ? "following" : "foryou", query(req, "cursor"), me(req)));
    pub.get("/posts/:id", async (req) => getPost(param(req, "id"), me(req)));
    pub.get("/community/trending", async (req) => trending(me(req)));
    pub.get("/creators", async (req) => {
      const sort = query(req, "sort");
      return creators(sort === "new" || sort === "rising" ? sort : "top", query(req, "q"), me(req));
    });
    pub.get("/academy", async () => academy());
  });

  // ---------------- needs a login
  app.register(async (a) => {
    a.addHook("preHandler", authenticate);
    const me = (req: FastifyRequest) => req.user!.id;
    const upload = { config: { rateLimit: { max: 30, timeWindow: "1 minute" } } };

    a.get("/community/me", async (req) => myProfile(me(req)));
    a.patch("/community/me", async (req) => patchProfile(me(req), CommunityProfilePatch.parse(req.body ?? {})));
    a.post("/community/me/cover-upload", upload, async (req) => startUpload(me(req), "cover", UploadRequest.parse(req.body ?? {})));
    a.get("/community/suggestions", async (req) => suggestions(me(req)));
    a.post("/u/:handle/follow", async (req) => follow(me(req), param(req, "handle"), true));
    a.delete("/u/:handle/follow", async (req) => follow(me(req), param(req, "handle"), false));

    a.post("/posts", async (req) => createPost(me(req), PostInput.parse(req.body ?? {})));
    a.post("/posts/video-upload", upload, async (req) => startUpload(me(req), "video", UploadRequest.parse(req.body ?? {})));
    a.delete("/posts/:id", async (req) => deletePost(param(req, "id"), me(req)));
    a.post("/posts/:id/like", async (req) => likePost(param(req, "id"), me(req), true));
    a.delete("/posts/:id/like", async (req) => likePost(param(req, "id"), me(req), false));

    a.get("/channels", async (req) => channelsList(me(req)));
    a.get("/channels/:slug/messages", async (req) => channelMessages(param(req, "slug"), query(req, "before"), me(req)));
    a.post("/channels/:slug/messages", async (req) => postToChannel(me(req), param(req, "slug"), ChatInput.parse(req.body ?? {})));
    a.post("/chat/attachment-upload", upload, async (req) => startUpload(me(req), "attachment", UploadRequest.parse(req.body ?? {})));
    a.post("/messages/:id/react", async (req) => react(me(req), param(req, "id"), ReactInput.parse(req.body ?? {}).emoji));
    a.patch("/messages/:id", async (req) => editMessage(me(req), param(req, "id"), ChatEdit.parse(req.body ?? {}).text));
    a.delete("/messages/:id", async (req) => deleteMessage(me(req), param(req, "id")));
    a.post("/dms", async (req) => openDm(me(req), DmOpen.parse(req.body ?? {}).handle));
    a.get("/dms/:id/messages", async (req) => dmMessages(param(req, "id"), query(req, "before"), me(req)));
    a.post("/dms/:id/messages", async (req) => postToDm(me(req), param(req, "id"), ChatInput.parse(req.body ?? {})));

    // Live chat: every event is sent as a plain "message" event whose data carries its type (see the contract).
    a.get("/chat/live", async (req, reply) => {
      const user = me(req);
      const s = openSse(req, reply);
      if (s.isClosed()) return;
      s.onClose(await listen(LIVE_CHANNEL, (msg) => {
        const evt = personalize(msg, user);
        if (evt) s.send("message", evt);
      }));
    });

    // The Academy, for Rendrr's team (the service checks the role).
    a.post("/admin/academy", async (req) => addAcademyVideo(me(req), AcademyAdd.parse(req.body ?? {})));
    a.delete("/admin/academy/:id", async (req) => deleteAcademyVideo(me(req), param(req, "id")));
  });
}
