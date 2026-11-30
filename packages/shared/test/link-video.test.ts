// References from a link: only one video's page on YouTube, TikTok or Instagram is taken (no other host, no channel,
// profile or playlist page), cleaned of tracking; what yt-dlp says becomes a message the user can act on.
import { describe, expect, it } from "vitest";
import { linkErrorText, linkExpiry, LINK_KEEP_DAYS, socialLink } from "../src/linkVideo";

describe("socialLink", () => {
  it("takes one video's page on each site, cleaned", () => {
    expect(socialLink("https://www.youtube.com/watch?v=dQw4w9WgXcQ&list=PL123&si=abc")).toEqual({ site: "youtube", url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ" });
    expect(socialLink("https://m.youtube.com/watch?v=dQw4w9WgXcQ&t=42s")).toEqual({ site: "youtube", url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=42s" });
    expect(socialLink("https://youtu.be/dQw4w9WgXcQ?si=xyz")).toEqual({ site: "youtube", url: "https://youtu.be/dQw4w9WgXcQ" });
    expect(socialLink("https://youtube.com/shorts/aqz-KE-bpKQ?feature=share")?.url).toBe("https://youtube.com/shorts/aqz-KE-bpKQ");
    expect(socialLink("https://www.tiktok.com/@scout2015/video/6718335390845095173?lang=en")).toEqual({ site: "tiktok", url: "https://www.tiktok.com/@scout2015/video/6718335390845095173" });
    expect(socialLink("https://vm.tiktok.com/ZMabcdEF/")?.site).toBe("tiktok");
    expect(socialLink("https://www.instagram.com/reel/C1abcDEF23x/?igsh=xyz")).toEqual({ site: "instagram", url: "https://www.instagram.com/reel/C1abcDEF23x/" });
    expect(socialLink("https://instagram.com/p/C1abcDEF23x")?.site).toBe("instagram");
  });
  it("refuses other hosts, look-alikes, channels, profiles and odd addresses", () => {
    for (const u of [
      "https://evil.com/watch?v=dQw4w9WgXcQ", "https://youtube.com.evil.com/watch?v=dQw4w9WgXcQ", "https://notyoutube.com/watch?v=dQw4w9WgXcQ",
      "https://www.youtube.com/@mrbeast", "https://www.youtube.com/channel/UC123", "https://www.youtube.com/playlist?list=PL1", "https://www.youtube.com/watch",
      "https://www.tiktok.com/@scout2015", "https://www.instagram.com/natgeo/", "ftp://youtube.com/watch?v=dQw4w9WgXcQ",
      "https://user:pw@www.youtube.com/watch?v=dQw4w9WgXcQ", "https://www.youtube.com:8443/watch?v=dQw4w9WgXcQ", "http://127.0.0.1/watch?v=x", "not a link", "",
    ]) expect(socialLink(u), u).toBeNull();
  });
  it("expires after LINK_KEEP_DAYS", () => {
    expect(linkExpiry(0).getTime()).toBe(LINK_KEEP_DAYS * 86_400_000);
  });
});

describe("linkErrorText", () => {
  it("names the cause the site gave, never the raw log", () => {
    expect(linkErrorText("youtube", "ERROR: [youtube] abc: Sign in to confirm you’re not a bot.")).toMatch(/^YouTube blocked Rendrr's server/);
    expect(linkErrorText("instagram", "ERROR: [Instagram] x: Requested content is not available, rate-limit reached or login required")).toMatch(/^Instagram blocked Rendrr's server/);
    expect(linkErrorText("instagram", "ERROR: login required")).toMatch(/signed-in people/);
    expect(linkErrorText("instagram", "ERROR: [Instagram] C2rs: Instagram sent an empty media response. Check if this post is accessible in your browser without being logged-in. use --cookies")).toMatch(/^Instagram blocked Rendrr's server/);
    expect(linkErrorText("youtube", "ERROR: Private video. Sign in if you've been granted access")).toMatch(/is private/);
    expect(linkErrorText("youtube", "ERROR: [youtube] x: Video unavailable. This video has been removed by the uploader")).toMatch(/not there any more/);
    expect(linkErrorText("tiktok", "ERROR: timed out (time limit)")).toMatch(/too slow/);
    expect(linkErrorText("tiktok", "something odd")).toMatch(/could not download this TikTok video/);
    for (const s of ["youtube", "tiktok", "instagram"] as const) expect(linkErrorText(s, "x")).not.toMatch(/ERROR|\[/);
  });
});
