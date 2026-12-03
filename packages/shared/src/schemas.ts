import { z } from "zod";
import { ASPECTS, CANVAS_MAX_SECONDS, PROJECT_STATUSES } from "./constants";
import { TimelineSchema } from "./timeline";

// Input checks shared by the API server and the MCP server. Messages are plain English.
const name = (what: string) => z.string({ required_error: `Give the ${what} a name.` }).trim().min(1, `Give the ${what} a name.`).max(200, `That ${what} name is too long.`);
const id = z.string().min(1).max(80);

export const CreateFolderInput = z.object({ name: name("project") });
export const RenameFolderInput = z.object({ name: name("project") });

/** A reference attached to an edit: a style, a gallery recipe or a reference video. The user's AI reads it; Rendrr
 *  never applies it. */
export const REFERENCE_KINDS = ["style", "recipe", "video"] as const;
export const ReferenceInput = z.object({ kind: z.enum(REFERENCE_KINDS), id });
export type ReferenceRef = z.infer<typeof ReferenceInput> & { name: string };

export const CreateProjectInput = z.object({
  videoId: z.string().min(1, "Pick footage first.").max(80).optional(),
  /** Several videos in order (a video filmed in parts): the first is the edit's footage, the others follow it. */
  videoIds: z.array(z.string().min(1).max(80)).min(1, "Pick footage first.").max(20, "An edit starts from up to 20 videos; add more in the editor.").optional(),
  styleId: id.optional().nullable(), // attached as a style reference (the connector's create_project), not applied
  reference: ReferenceInput.optional().nullable(),
  name: z.string().max(200).optional().nullable(),
  folderId: id.optional().nullable(),
  cut: z.array(z.string().max(40)).max(50_000).optional(),
  aspect: z.enum(ASPECTS).optional(),
  /** From scratch: no footage, a blank canvas of that length and colour (graphics, text and music go on top). */
  blank: z.object({ seconds: z.number().min(1, "At least 1 second.").max(CANVAS_MAX_SECONDS, "Up to an hour."), color: z.string().regex(/^#[0-9a-fA-F]{6}$/, "A colour like #0B0B10.").optional() }).optional(),
  /** Recreate: the editor opens at once and the edit waits for its footage; the first video the user adds becomes it. */
  waiting: z.literal(true).optional(),
}).refine((x) => !!x.videoId || !!x.videoIds?.length || !!x.blank || !!x.waiting, { message: "Pick footage first.", path: ["videoId"] });

/** The footage of an edit that was waiting for it (Recreate): one video, or several in order. */
export const UseFootageInput = z.object({ videoIds: z.array(z.string().min(1).max(80)).min(1, "Pick a video.").max(20, "Up to 20 videos at once.") });

export const UpdateProjectInput = z.object({
  name: z.string().trim().min(1).max(200).optional(),
  styleId: id.optional().nullable(),
  reference: ReferenceInput.optional().nullable(), // null takes the reference off
  aspect: z.enum(ASPECTS).optional(),
  status: z.enum(PROJECT_STATUSES).optional(),
  timeline: TimelineSchema.optional(),
  baseVersion: z.number().int().min(0).optional(),
  /** When the editor last had the edit (its `updated`, ms): an AI change folded into the same version since is not
   *  overwritten by an autosave. */
  baseAt: z.number().int().min(0).optional(),
});

const kind = z.enum(["footage", "reference"]).optional(); // reference: a video whose style to copy
/** A library folder the new videos go in (videos of one kind kept together); null or left out: loose in the library. */
const libraryFolderId = id.nullable().optional();
export const DriveAddInput = z.object({ fileIds: z.array(z.string().min(1).max(200)).min(1, "Pick at least one video.").max(50), kind, libraryFolderId });
/** A whole Drive folder into the Library: a library folder named after it (inside libraryFolderId if given), its
 *  videos linked, its folders made the same way down (subfolders false: only its own videos). */
export const DriveFolderImportInput = z.object({
  folderId: z.string().min(1, "Open a folder in Drive first.").max(200), driveId: z.string().max(200).optional(), name: z.string().max(200).optional(),
  kind, libraryFolderId, subfolders: z.boolean().optional(),
});
export const ReconnectInput = z.object({ fileId: z.string().min(1, "Pick the file in Drive to reconnect it.").max(200) });

export const LocalFilesInput = z.object({
  // folder: the folders the file sat in inside a folder picked whole ("Course/Module 1"): the Library makes the same ones.
  files: z.array(z.object({ name: z.string().min(1).max(300), size: z.number().int().min(1).max(200e9), type: z.string().max(100).optional(), folder: z.string().max(500).optional() })).min(1, "Pick a video file first.").max(200, "Add up to 200 videos at once."),
  kind, libraryFolderId,
});
export const SampleAddInput = z.object({ kind, libraryFolderId }).default({});
export const VideoPatchInput = z.object({ kind: z.enum(["footage", "reference"]).optional(), name: z.string().trim().min(1, "Give the video a name.").max(200).optional(), libraryFolderId });

// Library folders: videos of one kind kept together, and a whole folder sent to a new edit.
export const LIBRARY_FOLDER_MAX_VIDEOS = 20; // an edit starts from up to 20 videos (CreateProjectInput)
export const LIBRARY_FOLDER_MAX_DEPTH = 6; // a folder, and up to 5 levels of subfolders inside it
const folderName = z.string().trim().min(1, "Give the folder a name.").max(80, "Keep the folder name under 80 characters.").refine((n) => !n.includes("/"), "A folder name cannot have a / in it.");
/** parentId: the folder it goes inside (a subfolder); left out or null: at the top of the library. */
export const LibraryFolderInput = z.object({ name: folderName, parentId: id.nullable().optional() });
/** Rename, or move inside another folder (parentId null: to the top of the library). */
export const LibraryFolderPatchInput = z.object({ name: folderName.optional(), parentId: id.nullable().optional() }).refine((b) => b.name !== undefined || b.parentId !== undefined, "Send a new name or where to move the folder.");
export const MoveVideosInput = z.object({ videoIds: z.array(id).min(1, "Pick at least one video.").max(200), libraryFolderId: id.nullable() });
export const FolderProjectInput = z.object({ name: z.string().max(200).optional().nullable(), folderId: id.optional().nullable(), aspect: z.enum(["16:9", "9:16", "1:1", "4:5", "16:10"]).optional() });
export const LocalProgressInput = z.object({ status: z.enum(["previewing", "uploading", "paused", "failed"]), progress: z.number().min(0).max(100).optional(), error: z.string().max(300).optional() });
export const LocalCompleteInput = z.object({
  seconds: z.number().min(0.1).max(24 * 3600),
  width: z.number().int().min(16).max(8192),
  height: z.number().int().min(16).max(8192),
  fps: z.number().min(1).max(240).optional(),
  /** Who made the preview copy on this computer: the Rendrr app's FFmpeg ("app") or the page's ffmpeg.wasm ("browser"),
   *  and that computer's name (the app's), for the usage page. */
  by: z.enum(["app", "browser"]).optional(),
  device: z.string().max(200).optional(),
  proxySize: z.number().int().min(1),
  audioSize: z.number().int().min(1),
});

export const OriginalUploadInput = z.object({ name: z.string().min(1).max(300), size: z.number().int().min(1).max(200e9), seconds: z.number().positive().max(1e6).optional() });
export const OriginalCompleteInput = z.object({ uploadId: z.string().min(1).max(400), parts: z.array(z.object({ PartNumber: z.number().int().min(1).max(10000), ETag: z.string().min(1).max(200) })).min(1).max(10000) });

export const CreateReviewInput = z.object({
  projectId: id.optional().nullable(),
  folderId: id.optional().nullable(),
  version: z.coerce.number().int().min(1).max(10_000).optional(),
  password: z.string().max(100).optional().nullable(),
  expires: z.string().max(40).optional().nullable(),
  expiresDays: z.number().int().min(1).max(365).optional(),
  allowDownload: z.boolean().optional(),
  showLogo: z.boolean().optional(),
});
/** A pin's spot on the picture: shares of the frame, 0-1 from the top left. */
export const PinCoord = z.number().finite().min(0).max(1);
export const ProjectCommentInput = z.object({ time: z.number().min(0).max(24 * 3600), text: z.string().trim().min(1, "Write a comment first.").max(2000, "That comment is too long."), x: PinCoord.optional(), y: PinCoord.optional() });
/** Who wrote a comment on a review link: the full name each viewer types in before their first comment. */
export const ReviewerName = z.string().trim().max(80, "That name is too long.").optional().nullable();
export const ReviewCommentInput = ProjectCommentInput.extend({ name: ReviewerName });
export const PlanInput = z.object({ plan: z.enum(["Free", "Pro", "Studio"], { errorMap: () => ({ message: "Pick Free, Pro or Studio." }) }) });
export const ReviewPasswordInput = z.object({ password: z.string().max(100) });
export const RequestChangesInput = z.object({ note: z.string().max(4000).optional().nullable(), name: ReviewerName });
export const ResolveCommentInput = z.object({ resolved: z.boolean().default(true) });

export const PublishInput = z.object({
  projectId: z.string({ required_error: "Pick a project to publish." }).min(1, "Pick a project to publish.").max(80),
  title: z.string().max(200).optional().nullable(),
  platforms: z.array(z.enum(["instagram", "tiktok", "youtube", "linkedin"])).max(4).optional(),
  allowRecreate: z.boolean().optional(),
  /** Any price the creator wants, in cents; 0 (or left out) makes it free. */
  priceCents: z.number().int().min(0).max(1_000_000, "The highest price is $10,000.").optional(),
});

export const ProfilePatch = z.object({
  name: z.string().trim().min(1, "Enter your name.").max(120).optional(),
  email: z.string().trim().email("That email does not look right.").max(200).optional(),
  photo: z.string().max(4_000_000, "That photo is too big. Pick one under 3 MB.").nullable().optional(),
});
export const LogoInput = z.object({ dataUrl: z.string().max(4_000_000, "That logo is too big. Pick one under 3 MB.").nullable() });
/** First sign-up onboarding: who they are, where they heard of Rendrr (a friend's referral code), the AI they connect, the app. */
export const ONBOARDING_ROLES = ["influencer", "editor", "agency", "business"] as const;
export const ONBOARDING_HEARD = ["instagram", "youtube", "ads", "friend", "other"] as const;
export const OnboardingPatch = z.object({
  role: z.enum(ONBOARDING_ROLES).optional(),
  heard: z.enum(ONBOARDING_HEARD).optional(),
  referral: z.string().trim().max(40).regex(/^[A-Za-z0-9_-]*$/, "A referral code is letters and numbers.").nullable().optional(),
  ai: z.enum(["claude", "chatgpt", "gemini"]).optional(),
  aiOpened: z.boolean().optional(),
  app: z.enum(["mac", "windows"]).optional(),
  done: z.literal(true).optional(),
});
export const SettingsPatch = z.object({ autoDelete: z.boolean().optional(), theme: z.enum(["system", "light", "dark"]).optional() });

export const CreateGraphicInput = z.object({
  name: z.string().max(120).optional(),
  code: z.string().min(1).max(1_000_000, "That graphic code is too long (1 MB max)."),
  durationSec: z.number().min(0.5).max(4 * 3600, "Graphics can be 4 hours long at most."),
  width: z.number().int().min(64).max(1920),
  height: z.number().int().min(64).max(1920),
  transparent: z.boolean().default(true),
  /** Default values the code reads from window.params; each placement (add_graphic params) can change them. */
  params: z.record(z.string().regex(/^[A-Za-z_$][\w$]{0,39}$/, "Param names are like JavaScript names (letters, digits, _), up to 40 characters."), z.unknown()).default({})
    .refine((p) => Object.keys(p).length <= 30, "30 params at most.")
    .refine((p) => JSON.stringify(p).length <= 8000, "Params are 8 KB of JSON at most."),
}).refine((g) => Math.min(g.width, g.height) <= 1080, "Graphics can be 1080x1920 at most.");

/** add_font: a font file by https url or base64 data, kept under a family name (one weight and style per file). */
export const AddFontInput = z.object({
  family: z.string().trim().min(1).max(60).regex(/^[A-Za-z0-9][A-Za-z0-9 _-]*$/, "A font family name is letters, digits, spaces, - and _."),
  weight: z.number().int().min(100).max(900).refine((w) => w % 100 === 0, "Weights are 100, 200 … 900.").default(400),
  style: z.enum(["normal", "italic"]).default("normal"),
  url: z.string().url().max(2000).optional(),
  data: z.string().max(3_000_000, "Font files are 2 MB at most.").optional(),
}).refine((f) => !!f.url !== !!f.data, "Send the font as url (https) or as data (base64), one of the two.");

/** add_lut: a .cube LUT by link, a file in the user's Google Drive, its text, or an upload link (one of the four). */
export const AddLutInput = z.object({
  name: z.string().trim().min(1).max(120).optional(),
  url: z.string().url().max(2000).optional(),
  driveFileId: z.string().trim().regex(/^[\w-]{10,200}$/, "That is not a Google Drive file id.").optional(),
  text: z.string().min(10).max(19 * 1024 * 1024, "LUT files are 19 MB at most.").optional(),
  upload: z.boolean().optional(),
}).refine((l) => [l.url, l.driveFileId, l.text, l.upload].filter(Boolean).length === 1, "Send the LUT as url, driveFileId, text or upload: true, one of the four.");

export const LoginInput = z.object({ email: z.string().trim().min(1, "Enter your email to continue.").max(200), password: z.string().min(1, "Enter your password.").max(200) });
export const SignupInput = z.object({ name: z.string().max(120).optional().nullable(), email: z.string().trim().min(1, "Enter your email to continue.").email("That email does not look right.").max(200), password: z.string().min(8, "Use at least 8 characters for your password.").max(200) });
