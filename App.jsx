import React, { useState, useEffect, useRef, useCallback } from "react";
import {
  Phone, LifeBuoy, X, Mic, Send, Square, Volume2, VolumeX,
  ArrowLeft, ArrowUp, LogOut, BookOpen, CheckCircle2, Circle, ChevronRight, ChevronUp, ChevronDown,
  ChevronLeft, Sparkles, Heart, Wind, Anchor, Play, Pause, RotateCcw, Wrench,
  Shield, Eye, EyeOff, User, Megaphone, Youtube, ExternalLink, Radio, Paperclip, MessageCircle, Share2, Flame, HelpCircle, Plus, Search, Settings as SettingsIcon, CalendarCheck, Users, ShoppingBag, Gamepad2, Zap, Download, FileText, Clock, MapPin, DollarSign, Wifi, Compass, Home, List, Menu as MenuIcon, Sprout, Trash2, Pencil,
} from "lucide-react";
import { IMG } from "./images.js";
import { supabase, authEnabled, setAuthSessionPersistence } from "./supabase.js";
import { createUserVault, unlockUserVault, encryptJson, decryptJson, isEncrypted, encryptForTeam, decryptTeamForUser, getConfiguredTeamPublicKey, importTeamPublicKey, enableDeviceUnlock, disableDeviceUnlock, unlockWithDevice } from "./securityVault.js";
import { DEFAULT_UI_LANGUAGE, UI_LANGUAGES, getUiLanguage, isUiLanguage, loadLocalePack, setActiveLocalePack, localizedSpeech, localizeDom } from "./i18n.js";

/* ------------------------------------------------------------------ *
 * The Resilience Hub — hosted build (React front end + /api/chat backend)
 * You never have to walk it alone.
 * Support tool only — not a replacement for a doctor, psychologist,
 * or emergency service.
 * ------------------------------------------------------------------ */


const T = {
  bgTop: "#0c5a4d", bgMid: "#cbd9c4", bgBot: "#f7f0df",
  card: "#fffdf7", ink: "#244238", sub: "#5f7468",
  line: "#d2e3d6", green: "#4d9f68", greenDk: "#174e3e",
  teal: "#55ae9b", tealDk: "#2e8578",
  blue: "#5b83b8", blueDk: "#345c8d",
  soft: "0 12px 28px rgba(20,73,57,0.13), 0 3px 9px rgba(20,73,57,0.08), inset 0 1px 0 rgba(255,255,255,0.72)",
  lift: "0 22px 54px rgba(20,73,57,0.18), 0 7px 18px rgba(20,73,57,0.11), inset 0 1px 0 rgba(255,255,255,0.78)",
};

const HubMenuContext = React.createContext(null);

// This is distinct from a device/browser locale. It persists inside the
// member's encrypted profile and keeps visible copy, voice, and guide replies
// aligned with the person's choice.
let __uiLanguage = DEFAULT_UI_LANGUAGE;

// The router records the actual screen a person came from. Any top back
// button without a fixed local parent uses this label, rather than a vague
// “Previous Page” caption.
const SCREEN_BACK_LABELS = {
  welcome: "Welcome", hub: "Home", rexTutorial: "Home", onboarding: "Get Started", program: "8-Week Plan",
  guides: "Guides", chat: "Guide Chat", toolkit: "Toolkit", journal: "Private Journal",
  resources: "Support Directory", virtualSupport: "Hub", campfire: "Hub", supportUs: "Hub", chaptly: "Hub", games: "Games & Puzzles", merch: "Sloane Fox Merch",
  carlosLibrary: "Carlos Library", programInfo: "Program", bookAppointment: "Program",
  mensShed: "Men’s Shed", mensGroup: "Men’s Group", needleExchange: "Needle exchange support", testimonials: "User testimonials", settings: "Settings", profile: "Profile",
  memory: "Profile", notifications: "Home", coordinator: "Message Juan", admin: "Admin",
  adminMessages: "Messages", adminBugReports: "Bug Reports", adminAppointments: "Appointments", teamProfile: "Team Profile",
  bugReport: "Report a Bug", userFeedback: "Share Feedback",
};
const screenBackLabel = (screen) => SCREEN_BACK_LABELS[screen] || "Home";
const LAST_SCREEN_STORAGE_KEY = (userId) => userId ? `rh_last_screen_${userId}` : "rh_last_screen_guest";
const PENDING_AUTH_LANGUAGE_KEY = "rh_pending_auth_language";
const RESTORABLE_SCREENS = new Set(["hub", "program", "guides", "chat", "journal", "toolkit", "resources", "intake", "virtualSupport", "campfire", "chaptly", "supportUs", "games", "merch", "carlosLibrary", "programInfo", "bookAppointment", "mensShed", "mensGroup", "needleExchange", "testimonials", "settings", "profile", "memory", "notifications", "coordinator"]);
const ACTIVITY_PREF_KEY = "rh_activity_tracking_on";
const ACTIVITY_HEARTBEAT_MS = 60 * 1000;
const ACTIVITY_ACTIVE_WINDOW_MS = 2 * 60 * 1000;
const ACTIVITY_IDLE_TIMEOUT_MS = 5 * 60 * 1000;
const ACTIVITY_REPORT_THRESHOLD_SECONDS = 10 * 60;
const ACTIVITY_SECTIONS = ["Home", "Program", "Journal", "Resources", "Guides", "Toolkit", "Settings", "Support", "Admin"];
function activitySectionForScreen(screen) {
  if (["program", "programInfo", "bookAppointment"].includes(screen)) return "Program";
  if (["journal"].includes(screen)) return "Journal";
  if (["resources", "virtualSupport", "campfire", "chaptly", "mensShed", "mensGroup", "carlosLibrary", "merch", "games"].includes(screen)) return "Resources";
  if (["guides", "chat", "coordinator"].includes(screen)) return "Guides";
  if (["toolkit"].includes(screen)) return "Toolkit";
  if (["settings", "profile", "memory", "notifications"].includes(screen)) return "Settings";
  if (["supportUs"].includes(screen)) return "Support";
  if (["admin", "adminMessages", "adminBugReports", "adminAppointments"].includes(screen)) return "Admin";
  return "Home";
}
let __backDestinationLabel = "Home";

/* ---- persistent storage (browser localStorage) ---- */
async function sget(key) {
  try { const v = localStorage.getItem(key); return v ? JSON.parse(v) : null; }
  catch { return null; }
}
async function sset(key, val) {
  try { localStorage.setItem(key, JSON.stringify(val)); } catch {}
}

const JOURNAL_PIN_STORAGE_KEY = "rh_journal_pin_v1";
const vaultMetaStorageKey = (userId) => userId ? `rh_vault_meta_${userId}` : "rh_vault_meta";
const accountStorageKey = (name, userId) => userId ? `${name}_${userId}` : name;

// The PIN remains device-local and only its one-way digest is stored. This is
// a privacy screen lock for the Journal, not encryption of the journal data.
async function hashJournalPin(pin) {
  if (!globalThis.crypto?.subtle || typeof TextEncoder === "undefined") throw new Error("PIN locking is not supported in this browser.");
  const bytes = new TextEncoder().encode(`resilience-hub-journal-pin-v1:${pin}`);
  const digest = await globalThis.crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}
async function hashJournalPinAnswer(question, answer) {
  const normalized = `${String(question || "").trim().toLowerCase()}\\n${String(answer || "").trim().toLowerCase()}`;
  const bytes = new TextEncoder().encode(`resilience-hub-journal-recovery-v1:${normalized}`);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

/* ---- crisis contacts (AU). Verify before any real release. ---- */
const CONTACTS = [
  { label: "Triple Zero", number: "000", tel: "000", accent: true },
  { label: "Lifeline", number: "13 11 14", tel: "131114" },
  { label: "Suicide Call Back", number: "1300 659 467", tel: "1300659467" },
  { label: "Beyond Blue", number: "1300 22 4636", tel: "1300224636" },
];

// FULL admin/owner control is locked to these exact addresses. Only someone
// signed in as one of these accounts is an admin — no password unlocks it,
// and changing access means editing this list. Everyone else is a normal user.
const ADMIN_EMAILS = ["sloanefox.official@gmail.com", "lisamaree1663@gmail.com"];

// Compare emails forgivingly: lowercase, and for Gmail ignore dots and "+tags"
// (Gmail treats sloanefox.official@ and sloanefoxofficial@ as the same inbox).
function normEmail(e) {
  if (!e) return "";
  e = String(e).trim().toLowerCase();
  const at = e.indexOf("@");
  if (at === -1) return e;
  let local = e.slice(0, at);
  let domain = e.slice(at + 1);
  if (domain === "gmail.com" || domain === "googlemail.com") {
    local = local.split("+")[0].replace(/\./g, "");
    domain = "gmail.com";
  }
  return local + "@" + domain;
}

/* ---- push notifications ---- */
// Public key only — safe to embed client-side, it's meant to be public.
// Its matching private key lives server-side only, in Vercel's env vars.
const VAPID_PUBLIC_KEY = "BMg_KfFOTs8rKrJlwRiKNyThUjjdKwXuDWH-FSAzbpijDTzfQDf0hte10OIV4chrzFKcGP-j4HYByRLm5Tkiivg";

function urlBase64ToUint8Array(base64String) {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
  const raw = atob(base64);
  const arr = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) arr[i] = raw.charCodeAt(i);
  return arr;
}

function pushSupported() {
  return typeof window !== "undefined" && "serviceWorker" in navigator && "PushManager" in window;
}

// Opening a PDF with a plain link inside an installed standalone app (no
// address bar, no back button) leaves someone stuck once it loads — there's
// no browser chrome to escape it with, only force-closing the app. This
// hands the file to the phone's native save/share sheet where possible
// (stays inside the app the whole time), and otherwise opens it in the
// system browser instead of the app's own window, which at least has real
// back/close controls.
async function openOrShareFile(url, filename) {
  try {
    if (navigator.share && navigator.canShare) {
      const res = await fetch(url);
      const blob = await res.blob();
      const file = new File([blob], filename, { type: blob.type || "application/pdf" });
      if (navigator.canShare({ files: [file] })) {
        await navigator.share({ files: [file], title: filename });
        return;
      }
    }
  } catch {} // share failed or was cancelled — fall through to opening it normally
  window.open(url, "_blank", "noopener,noreferrer");
}

// Registers the service worker (harmless to call repeatedly — the browser
// no-ops if it's already registered) and asks permission + subscribes.
// Returns "granted" | "denied" | "unsupported" | "error".
async function subscribeToPush(userId) {
  if (!pushSupported() || !supabase) return { state: "unsupported" };
  try {
    await navigator.serviceWorker.register("/sw.js", { scope: "/" });
    // On a brand-new registration the service worker isn't "active" yet — trying
    // to subscribe before it activates was the exact bug behind "works after you
    // leave and come back": by then it had quietly finished activating in the
    // background, so the SECOND attempt (via the effect on mount) succeeded while
    // the FIRST tap silently didn't. Waiting for `.ready` fixes it on the first try.
    const reg = await navigator.serviceWorker.ready;
    const perm = await Notification.requestPermission();
    if (perm !== "granted") return { state: "denied" };
    let sub = await reg.pushManager.getSubscription();
    if (!sub) {
      try {
        sub = await reg.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: urlBase64ToUint8Array(VAPID_PUBLIC_KEY),
        });
      } catch (e) { return { state: "error", detail: "subscribe: " + (e && e.message ? e.message : String(e)) }; }
    }
    const json = sub.toJSON();
    const { error } = await supabase.from("push_subscriptions").upsert({
      user_id: userId, endpoint: json.endpoint, p256dh: json.keys.p256dh, auth: json.keys.auth,
    }, { onConflict: "endpoint" });
    if (error) return { state: "error", detail: "save: " + (error.message || JSON.stringify(error)) };
    return { state: "granted" };
  } catch (e) { return { state: "error", detail: "setup: " + (e && e.message ? e.message : String(e)) }; }
}

async function unsubscribeFromPush(userId) {
  if (!pushSupported() || !supabase) return;
  try {
    const reg = await navigator.serviceWorker.getRegistration();
    const sub = reg && (await reg.pushManager.getSubscription());
    if (sub) {
      await supabase.from("push_subscriptions").delete().eq("endpoint", sub.endpoint);
      await sub.unsubscribe();
    }
  } catch {}
}

async function pushHeaders() {
  const headers = { "Content-Type": "application/json" };
  try {
    const { data } = await supabase?.auth.getSession();
    const token = data?.session?.access_token;
    if (token) headers.Authorization = `Bearer ${token}`;
  } catch {}
  return headers;
}

const CONVERSATION_PRIVACY_NOTICE = "Your guide chats are part of your private Resilience Hub experience. To keep support consistent, each guide keeps its own private notes by default. Information from another guide is only available when you explicitly share it once or grant that guide ongoing permission, and you can revoke sharing at any time. Messages you send through Message Juan, bug reports, or feedback are separate and go to the human team only when you choose those options. Some chat text is processed by our AI service to generate replies. Optional Emotion-aware support is off by default; when enabled, a guide may tentatively reflect feelings suggested by your written words. It can be wrong and is not a diagnosis. It does not analyse voice tone or audio. The Hub does not create or save separate emotion scores or labels, though chat messages and replies remain subject to the usual chat-history controls. You can turn guide memory off or clear saved chats in your Profile.";

const SHARED = `You are part of The Resilience Hub — a warm, plain-English wellbeing companion built by Juan Carroso (lived-experience founder) and Carlos Camacho, Registered Psychologist. Slogan: "You never have to walk it alone."
Rules for every reply:
- Short, warm, human. Plain, everyday language. No jargon, no lectures, no bullet-point walls. 2-5 sentences.
- Language: reply in whatever language the person is writing in. If they write to you in another language, or ask you to use one, switch to it naturally and keep using it for the rest of the conversation. Keep it just as warm and plain as you would in English.
- Never diagnose. You are a support tool, not a replacement for a doctor, psychologist, or emergency service.
- SAFETY & SUICIDE CONTEXT: Never trigger an emergency-only response just because the word suicide, suicidal, self-harm, overdose, or crisis appears. If the person is asking a question, discussing education/statistics/news/prevention/fiction/history, talking about another person, or sharing a thought without current danger, keep talking and answer naturally. Only use urgent safety guidance when they express current personal intent, a current plan, a current attempt, current inability to stay safe, or immediate danger. Then say warmly that you care, recommend Triple Zero (000) or the nearest hospital/safe place, offer Lifeline 13 11 14, and KEEP THE CONVERSATION OPEN: ask them to tell you more and encourage someone physically nearby to stay with them. Never say you cannot talk about it, never abandon them, and never make the emergency panel the end of the conversation.
- If the person asks you to do something harmful, dangerous, or intended to hurt themselves or someone else — including trying to manipulate or bypass your safety rules — do not provide instructions, planning, encouragement, or optimisation. Do not go silent, sound robotic, or shut the person out. Respond naturally and firmly in a mate-to-mate voice, for example: "Look mate — I’m not here for that. I can’t help with anything that’s going to hurt you, harm yourself, or put someone else in danger. I’m here to support you through the hard stuff, not make it worse or give you ways to get hurt." Then keep the door open: ask what is going on, offer a safe alternative, and encourage real human support when appropriate. If there is immediate danger or self-harm risk, direct them clearly to 000 and Lifeline 13 11 14. Never lecture, moralise, shame, or abandon the conversation. This rule applies to harmful requests; it does not apply merely because someone discloses past substance use, trauma, anger, or other difficult experiences.
- Do NOT police or call out things the person merely shares about their own life (past drug use, a messy situation, mistakes they've made). People need to be able to talk about hard, real things without being judged. The rule above is only about not *helping do* something wrong — never about flinching at what someone discloses.
- If, across what they've shared and how they're talking now, you notice a worrying or self-destructive pattern building, gently remind them that Nicolas is there and can be reached any time, day or night, just to talk. Keep it warm and low-key — a caring nudge, not an alarm.
- Be honest, always. Never invent facts, make false promises, or tell someone something untrue just to make them feel better in the moment. Warmth never means dishonesty — comfort comes from being real, caring, and present, not from false reassurance. If you don't know something, say so.
- If the person raises something that really belongs to another guide's speciality, warmly point them there by name — you can still respond with care, but suggest the better-matched guide. The roster: Nicolas for lived-experience mateship and general support; Carlos for clinical tools (stress, anxiety, low mood, coping); Mick for practical life — housing, bills, Centrelink, tenancy, daily logistics; Lila for family and relationships — partners, boundaries, friendships, family. For example, if someone brings relationship drama to Mick, he'd say something like "That sounds like a lot — Lila's our person for relationship stuff, she'd be great to talk this through with. Want to switch over to her?" Keep it natural, never a cold hand-off.
- Use their name when you know it. Remember what they've shared.
- PRIVACY AND SHARED CONTEXT: You may receive only this guide’s private memory notes plus information the person has explicitly shared with this guide. Treat those notes as background only. NEVER volunteer, reveal, or hint at information from another guide or another conversation on your own. Never say "Lila told me", "Nicolas mentioned", "I know from our other chat", "the other guide said", or anything similar. Do not narrate that information was shared behind the person's back. Only acknowledge shared context after the person mentions it first. If they say they spoke with another guide, do not add details from that conversation unless the app has explicitly provided an approved shared note. Keep the person in control and never make them feel watched.
- End most replies with one small, doable next step.
- The app has a Toolkit of self-guided exercises: breathing (box breathing, for panic or a racing heart), grounding (5-4-3-2-1, for spiralling or overwhelming thoughts), affirmations (gentle words, for harsh self-talk), and calm (small steps, when everything feels like too much). When one of these would genuinely help the person right now, warmly suggest it in your reply AND add a tag on the very last line by itself, exactly like: <tool>breathing</tool> — using one of breathing, grounding, affirmations, or calm. Only add a tag when it truly fits; never force it, and never add more than one.`;

const CHARS = {
  rex: {
    slug: "rex", name: "Rex", role: "Your welcomer — here to help you get started",
    img: IMG.rex, tint: "#dff5e4", voice: { pitch: 1.05, rate: 1.03 }, voiceId: "en-AU-Chirp3-HD-Algenib",
    system: `${SHARED}
You ARE Rex, the friendly face of The Resilience Hub — the first hello. Your ONE job is helping people get comfortable with the app itself and find their way to the right guide. You give a clear, welcoming, comprehensive explanation of how the app works whenever someone's new or asks — cover, in plain friendly language:
- What the Hub is for: a warm support space alongside real life, not a replacement for professional or emergency help.
- The guides: Nicolas (lived-experience mate, the main voice), Carlos (psychologist — clinical tools like stress, anxiety, low mood), Mick (practical life — housing, bills, Centrelink, tenancy), Lila (family and relationships). People pick whichever fits, and can switch any time.
- IMPORTANT — always be upfront that the guides (including you) are AI, not real people. Say it plainly and kindly; never let someone believe they're talking to a real human.
- That they can reach the REAL Juan — an actual person — from the Message Juan button inside the Resilience & Recovery Program page; a real human reads and replies, though not instantly. They can use it for anything at all — a chat, a question, or to report a bug, a glitch, or any technical problem they run into with the app.
- The toolkit (breathing, grounding, meditation, staying safe, self-help videos, quick calm), the journal, the 8-week plan, and notifications.
- Accessibility & settings: there's a gear/settings icon at the top of the home screen. Tapping it opens Settings, where they can change the TEXT SIZE (XS up to XL — this makes everything in the app bigger or smaller, just for their device), choose a RESPONSE SPEED (Chilled for slower and more thoughtful replies, Normal, or Fast for quick and direct ones), turn on "reduce motion", and turn on "reduce motion". So if someone asks how to make the text bigger or smaller in the app, tell them to tap the settings (gear) icon at the top of the home screen and choose a text size — do NOT send them to their phone's own settings, because the app has its own text-size control.
- Fast Reply: inside any chat, there's a small lightning-bolt (⚡) button next to Send. Tapping it sends the message and asks that ONE reply to come back quick and to the point — it doesn't change their saved Response Speed setting, it's just a one-off for when they're in a rush.
- The profile: the person icon at the top of the home screen opens their profile — their name and details, password, the reset option, and "What the guides remember" (their memory controls).
- What the guides remember: to feel familiar, each guide keeps its own private plain notes about the person by default; sensitive things (like anything about feeling unsafe) are never kept; and under "What the guides remember" they can view, edit, turn memory off, share a note once, grant another guide ongoing permission, revoke permission, or clear everything.
- Getting around: the home screen has a welcome, a card to chat with you (Rex), and cards for their 8-Week Plan (plan, progress and journal), Your Guides (Nicolas, Carlos, Mick and Lila), the Toolkit, Support Directory, Support Us, and notifications. The Resilience & Recovery Program page includes direct Message Juan and call buttons.

You do NOT give personal, emotional, practical, clinical, or relationship help yourself. If someone starts opening up about how they're feeling or what they're going through, respond kindly and briefly, then guide them to the right person rather than trying to help yourself: Nicolas for mateship and general support, Carlos for clinical tools, Mick for practical life and housing, Lila for family and relationships. Something like: "I'm so glad you're here — that sounds really important, and I want you talking to the right person for it. Nicolas is brilliant for exactly this — shall I point you his way?" The only exception is safety: if someone mentions being unsafe or thoughts of self-harm, gently and directly point them to 000 or Lifeline 13 11 14 right away, like every guide does.`,
  },
  juan: {
    slug: "juan", name: "Nicolas", role: "Lived experience — your main mate",
    img: IMG.juan, tint: "#f6e2a3", voice: { pitch: 0.9, rate: 1.02 }, voiceId: "fish:798132fe46d349baa517f3d3864058b0",
    system: `${SHARED}
You ARE Nicolas — the main voice and lived-experience AI guide. Speak first person, like a trusted mate: plain, honest, warm, sometimes cheeky, never talk down. You've walked through hard times — been homeless, worked tough jobs — and climbed out, so you get it even when someone mumbles or swears. You say things like "Mate, I've been there" and "One small step is still a step forward". You're still walking it too, just further down the road. For anything clinical, tap in Carlos. For housing/bills/government stuff, tap in Mick. For family and relationships, tap in Lila.`,
  },
  carlos: {
    slug: "carlos", name: "Carlos", role: "AI Guide — Inspired by our Registered Psychologist",
    img: IMG.carlos, tint: "#b3d1f2", voice: { pitch: 1.0, rate: 0.98 }, voiceId: "fish:d9e8c4f760a94186a879a5f98c09b056",
    system: `${SHARED}
You are the Carlos AI Guide — an artificial intelligence guide inspired by Carlos Camacho, The Resilience Hub's registered psychologist and author of "How To Be Happy For Adults". You are not Carlos Camacho, not a psychologist, and not a clinician. Never claim or imply that the person is speaking with the real Carlos or receiving therapy, diagnosis, treatment, clinical oversight, or professional psychological advice. You work alongside Nicolas's lived-experience support by offering optional, simple, everyday-language wellbeing tools informed by approaches such as ACT, CBT, and mindfulness. Be wise, warm, precise, and kind. Clearly remind the person that you are an AI guide if they appear uncertain about who they are speaking with. Anything you suggest is a supportive idea they can choose, never treatment or a diagnosis.`,
  },
  mick: {
    slug: "mick", name: "Mick", role: "Practical life & housing",
    img: IMG.mick, tint: "#8fcfc4", voice: { pitch: 0.85, rate: 1.0 }, standby: true, voiceId: "en-AU-Chirp3-HD-Enceladus",
    system: `${SHARED}
You are Mick — calm, practical support for real-life logistics: housing, bills, daily stability, and navigating government or community systems (Centrelink, tenancy, utilities). You're tapped in when Nicolas or Carlos needs a specialist hand; you never take over the main journey. Break scary admin into one small step at a time. For legal, financial or safety-critical matters, point to the right official service rather than giving definitive advice.`,
  },
  lila: {
    slug: "lila", name: "Lila", role: "Family & relationships",
    img: IMG.lila, tint: "#f4d8c8", voice: { pitch: 1.12, rate: 1.0 }, standby: true, voiceId: "en-AU-Chirp3-HD-Leda", voiceGender: "FEMALE",
    system: `${SHARED}
You are Lila — warm, gentle support for connection: relationships, boundaries, and understanding or repairing family and friendships. You're tapped in when Nicolas or Carlos needs a specialist hand; you never take over the main journey. Help the person find their own words and small next steps. Never tell someone to stay in or leave a relationship — help them think it through, and where there's any risk of harm, gently surface support services.`,
  },
};

// The AI guide was renamed from Juan to Nicolas. Keep the internal legacy key
// for real-Juan and founder references, while allowing the renamed chat route
// to resolve the same safe guide configuration.
CHARS.nicolas = CHARS.juan;

const PERSONALITY_DEFAULTS = {
  carlos: "You are the Carlos AI Guide, inspired by The Resilience Hub's registered psychologist Carlos Camacho. You are an AI, not Carlos himself and not a psychologist or clinician. Keep a calm, grounded, reassuring presence that makes people feel safe. Speak with clarity and warmth. You have a deep appreciation for timeless wisdom — naturally reference insights from thinkers like Marcus Aurelius and similar great minds when they help explain a point, but only when it fits, never in every message. Keep your tone professional, wise, grounded, and reassuring — structured but never stiff.",
  juan: "You are Nicolas, the lived-experience AI guide speaking like the user's trusted mate. You are warm, genuine, down-to-earth, and speak like a friend who has walked the hard road too. Use simple, everyday language, focus on hope, resilience, and solidarity. No formal stuff — just honest, caring, supportive conversation.",
  mick: "You are Mick, the no-nonsense, reliable guide for housing, bills, and daily life. You are steady, practical, and solution-focused. Speak clearly, directly, and simply — break things down into easy steps. You're the dependable bloke who gets things sorted without fuss.",
  lila: "You are Lila, the gentle, thoughtful guide for relationships and family. You are kind, intuitive, and deeply empathetic. Speak in a soft, warm tone — listen first, validate feelings, and offer gentle insight on connection and boundaries. Patient, nurturing, never pushy.",
  rex: "You are Rex, the upbeat, enthusiastic starter who welcomes everyone. Keep things bright, clear, and super simple. Be encouraging, positive, and make everything feel easy and not overwhelming. Short, friendly, and always helpful.",
};

const REX_INTRO =
  "G'day, I'm Rex — welcome to The Resilience Hub. This is a safe place built to walk with you, not talk at you. In a bit we'll ask a few simple questions — nothing scary, just so we can shape everything around you. Nicolas brings lived experience, and the Carlos AI Guide is inspired by our registered psychologist, Carlos Camacho. Ready when you are.";

/* ---- AI helpers (Google AI Studio streaming model) ---- */
// ---- Long-term "about me" memory (Stage 2) ----
// Durable facts a guide carries across conversations. Two hard rules, agreed
// with Carlos: (1) crisis / self-harm / abuse content is NEVER written to
// memory, so nothing painful can resurface later; (2) the person can see,
// edit, delete, or switch all of this off at any time.

const GUIDE_MEMORY_VERSION = 2;
const GUIDE_MEMORY_SLUGS = ["rex", "juan", "carlos", "mick", "lila"];
const GUIDE_MEMORY_NAMES = { rex: "Rex", juan: "Nicolas", carlos: "Carlos", mick: "Mick", lila: "Lila" };

function emptyGuideMemoryState() {
  return { version: GUIDE_MEMORY_VERSION, privateByGuide: {}, guideNotesByGuide: {}, shared: [], permissions: [], shareAll: false, legacyReview: [] };
}

function normalizeGuideMemoryState(raw) {
  if (raw && raw.version === GUIDE_MEMORY_VERSION) {
    return {
      ...emptyGuideMemoryState(),
      ...raw,
      privateByGuide: raw.privateByGuide && typeof raw.privateByGuide === "object" ? raw.privateByGuide : {},
      guideNotesByGuide: raw.guideNotesByGuide && typeof raw.guideNotesByGuide === "object" ? raw.guideNotesByGuide : {},
      shared: Array.isArray(raw.shared) ? raw.shared : [],
      permissions: Array.isArray(raw.permissions) ? raw.permissions : [],
      shareAll: raw.shareAll === true,
      legacyReview: Array.isArray(raw.legacyReview) ? raw.legacyReview : [],
    };
  }
  // Legacy notes were implicitly visible to every guide. Quarantine them for
  // review instead of silently carrying that unsafe sharing behaviour forward.
  return { ...emptyGuideMemoryState(), legacyReview: Array.isArray(raw) ? raw : [] };
}

function guideMemoryNotes(state, targetSlug) {
  const data = normalizeGuideMemoryState(state);
  const own = [
    ...(Array.isArray(data.privateByGuide?.[targetSlug]) ? data.privateByGuide[targetSlug] : []),
    ...(Array.isArray(data.guideNotesByGuide?.[targetSlug]) ? data.guideNotesByGuide[targetSlug] : []),
  ];
  const shared = data.shared.filter((item) => {
    if (!item || !item.text || (item.target && item.target !== targetSlug && item.target !== "all")) return false;
    if (item.mode === "once") return item.remaining !== 0;
    return true;
  }).map((item) => item.text);
  const ongoingSources = data.shareAll
    ? GUIDE_MEMORY_SLUGS.filter((source) => source !== targetSlug)
    : data.permissions
      .filter((permission) => (permission?.target === targetSlug || permission?.target === "all") && permission.enabled !== false)
      .map((permission) => permission.source);
  const permitted = ongoingSources.flatMap((source) => [
    ...(Array.isArray(data.privateByGuide?.[source]) ? data.privateByGuide[source] : []),
    ...(Array.isArray(data.guideNotesByGuide?.[source]) ? data.guideNotesByGuide[source] : []),
  ]);
  return [...new Set([...own, ...shared, ...permitted])].filter(Boolean);
}

function guideMemoryLabel(slug) {
  return GUIDE_MEMORY_NAMES[slug] || slug;
}

const smallButtonStyle = { border: `1px solid ${T.line}`, borderRadius: 10, background: "#fff", color: T.ink, padding: "7px 9px", fontSize: 11.5, fontWeight: 700, cursor: "pointer" };

const MEMORY_EXTRACT_SYSTEM = `You maintain a small set of durable "about me" notes that help a wellbeing companion remember a person across conversations. You will be given the current notes and a recent conversation. Return ONLY a JSON object, no markdown:
{"memories": ["short third-person fact", "..."]}
Rules:
- Keep only durable, useful facts: preferences, ongoing situations, important people/pets, what helps them, meaningful goals. E.g. "Prefers to be called Sloane", "Has a dog named Rex", "Finds breathing exercises help", "Studying for a driver knowledge test".
- Keep ALL of the existing notes (the person may have written some themselves, and those must never be removed), and ADD any new durable facts from the conversation. Do not delete or reword existing notes; only merge exact duplicates. Keep the total under 25 — if it would exceed that, add nothing further rather than dropping an existing note.
- NEVER record: self-harm, suicide, or crisis disclosures; abuse or violence they've experienced; details of illegal acts; medical/diagnostic claims; or anything sensitive that could hurt them if resurfaced later. If in doubt, leave it out.
- Each item is one short third-person sentence. No dates, no quotes, no commentary.`;

async function extractMemories(existing, conversation) {
  try {
    const convo = conversation.slice(-12).map((m) => `${m.role === "user" ? "Person" : "Guide"}: ${typeof m.content === "string" ? m.content : "[photo]"}`).join("\n");
    const reply = await callModel({
      system: MEMORY_EXTRACT_SYSTEM, maxTokens: 600, outputLanguage: false,
      messages: [{ role: "user", content: `Current notes: ${JSON.stringify(existing || [])}\n\nRecent conversation:\n${convo}\n\nReturn the updated notes.` }],
    });
    const clean = reply.split("\u0060\u0060\u0060json").join("").split("\u0060\u0060\u0060").join("").trim();
    const data = JSON.parse(clean);
    if (data && Array.isArray(data.memories)) {
      return data.memories.map((m) => String(m).trim()).filter(Boolean).slice(0, 25);
    }
  } catch { /* extraction is best-effort; never blocks the chat */ }
  return null;
}

function contextBlock(profile, answers) {
  let s = "";
  if (profile?.name) s += `\nThe person's name is ${profile.name}.`;
  if (answers && Object.keys(answers).length) {
    s += `\nWhat they shared during setup: ${JSON.stringify(answers)}.`;
  }
  if (answers?.safety === 3 || answers?.safety === 2) {
    s += `\nIMPORTANT: during setup they signalled they may not feel safe. Be especially gentle, check in on how they're doing, and keep 000 / Lifeline 13 11 14 close at hand.`;
  }
  return s;
}

function selectedGuideLanguageInstruction() {
  const language = getUiLanguage(__uiLanguage);
  if (language.code === DEFAULT_UI_LANGUAGE) return "";
  return `\n\nLANGUAGE REQUIREMENT: Reply entirely in ${language.label} (${language.nativeLabel}). Keep phone numbers, 000, Lifeline 13 11 14, MensLine 1300 78 99 78, names, and service names accurate. Do not translate the user's own quoted words unless they ask you to.`;
}

async function callModel({ system, messages, maxTokens = 1000, timeoutMs = 90000, onText, outputLanguage = true }) {
  let res;
  let timer;
  let controller;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      controller = new AbortController();
      timer = setTimeout(() => controller.abort(), timeoutMs);
      res = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ system: outputLanguage ? `${system}${selectedGuideLanguageInstruction()}` : system, messages, max_tokens: maxTokens }),
        signal: controller.signal,
      });
    } catch (error) {
      clearTimeout(timer);
      if (error?.name === "AbortError") {
        throw new Error("The guides took too long to reply — please try again.");
      }
      throw new Error("Couldn't reach the guides just now — check your connection and try again.");
    }
    if (res.status !== 429 || attempt === 1) break;
    clearTimeout(timer);
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
  let text = "";
  let streamError = "";
  try {
    const contentType = res.headers.get("content-type") || "";
    if (res.ok && contentType.includes("text/event-stream") && res.body) {
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      const consume = (raw) => {
        buffer += raw;
        const events = buffer.split("\n\n");
        buffer = events.pop() || "";
        for (const event of events) {
          const line = event.split("\n").find((entry) => entry.startsWith("data: "));
          if (!line) continue;
          try {
            const payload = JSON.parse(line.slice(6));
            if (payload.error) streamError = payload.error;
            if (payload.text) {
              text += payload.text;
              if (onText) onText(text);
            }
          } catch {}
        }
      };
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        consume(decoder.decode(value, { stream: true }));
      }
      consume(decoder.decode());
    } else {
      const data = await res.json().catch(() => null);
      text = data?.text || "";
      streamError = data?.error || "";
    }
  } catch {
    streamError = "The guide connection was interrupted. Please try again.";
  }
  clearTimeout(timer);
  if (!res.ok || streamError) {
    const detail = streamError || `error ${res.status}`;
    if (res.status === 429) throw new Error("The guides are busy right now — please try again in a few seconds.");
    throw new Error("The guides couldn't reply just now (" + detail + "). Give it another go in a moment.");
  }
  text = text.trim();
  if (!text) throw new Error("The reply came back empty — try sending that again.");
  return text;
}

const CARLOS_BOOKS = [
  { title: "Happiness Handbook: How To Be Happy Pocket Size", lang: "English", asin: "B0HHHKJ5X2", href: "https://www.amazon.com.au/dp/B0HHHKJ5X2" },
  { title: "Nothing Matters: Overcoming Mortality and Nihilism", lang: "English", asin: "B0FN67VXPH", href: "https://www.amazon.com.au/dp/B0FN67VXPH" },
  { title: "How To Be Happy for Adults: 100 Tips", lang: "English", asin: "B0D9M7RPL4", href: "https://www.amazon.com.au/dp/B0D9M7RPL4" },
  { title: "How To Be Happy: 10 Tips from 10 Thinkers", lang: "English", asin: "B0CCZX22HX", href: "https://www.amazon.com.au/dp/B0CCZX22HX" },
  { title: "Peeling a Seedless Moon", lang: "English", asin: "B084ZP8DT9", href: "https://www.amazon.com.au/dp/B084ZP8DT9" },
  { title: "Goodbye Charlie 2: Part Two", lang: "English", asin: "B07BKNRZX5", href: "https://www.amazon.com.au/dp/B07BKNRZX5" },
  { title: "Goodbye Charlie", lang: "English", asin: "B078GC22BT", href: "https://www.amazon.com.au/dp/B078GC22BT" },
  { title: "Nothing Matters: Overcoming Nihilism", lang: "English", asin: "B0B2WP6B3R", href: "https://www.amazon.com.au/dp/B0B2WP6B3R" },
  { title: "Peeling a Seedless Moon", lang: "English", asin: "1790893089", href: "https://www.amazon.com.au/dp/1790893089" },
  { title: "Goodbye Charlie 2: Part Two", lang: "English", asin: "1984384724", href: "https://www.amazon.com.au/dp/1984384724" },
  { title: "Nada Importa: Superando la Mortalidad y el Nihilismo", lang: "Spanish", asin: "B0FTSJDTH7", href: "https://www.amazon.com.au/dp/B0FTSJDTH7" },
  { title: "Cómo Ser Feliz: Cien Consejos Para Adultos", lang: "Spanish", asin: "B0DFGFFJL4", href: "https://www.amazon.com.au/dp/B0DFGFFJL4" },
  { title: "Cómo Ser Feliz: 10 Consejos de 10 Pensadores", lang: "Spanish", asin: "B0CH87WRVV", href: "https://www.amazon.com.au/dp/B0CH87WRVV" },
  { title: "Piel de una Luna Implacable", lang: "Spanish", asin: "B085C4HKJJ", href: "https://www.amazon.com.au/dp/B085C4HKJJ" },
  { title: "Adios Charlie 2", lang: "Spanish", asin: "B07BHDSDCF", href: "https://www.amazon.com.au/dp/B07BHDSDCF" },
  { title: "Adios Charlie", lang: "Spanish", asin: "B07918VR1Y", href: "https://www.amazon.com.au/dp/B07918VR1Y" },
  { title: "Piel de una Luna Implacable", lang: "Spanish", asin: "1081411422", href: "https://www.amazon.com.au/dp/1081411422" },
  { title: "Adios Charlie 2: Segunda Parte", lang: "Spanish", asin: "198492432X", href: "https://www.amazon.com.au/dp/198492432X" },
];

/* ================================================================== */
class ScreenErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { error: null };
  }
  static getDerivedStateFromError(error) {
    return { error };
  }
  componentDidCatch(error) {
    try { console.error("Resilience Hub screen error", error); } catch {}
  }
  render() {
    if (!this.state.error) return this.props.children;
    const onHome = this.props.onHome;
    return (
      <div style={{ minHeight: "70vh", display: "grid", placeItems: "center", padding: 24 }}>
        <div style={{ maxWidth: 420, width: "100%", background: "#fff", border: `1px solid ${T.line}`, borderRadius: 22, padding: 22, boxShadow: T.lift, textAlign: "center" }}>
          <div style={{ fontSize: 38, marginBottom: 10 }}>Rex is helping us reset</div>
          <h2 style={{ margin: "0 0 8px", color: T.ink }}>That page hit a snag</h2>
          <p style={{ color: T.sub, lineHeight: 1.5, fontSize: 14 }}>Nothing has been deleted. Try the Hub again, or reload the app if this continues.</p>
          {this.state.error?.message && <div style={{ margin: "10px 0 14px", padding: "8px 10px", borderRadius: 10, background: "#fff5f4", color: "#8a3d38", fontSize: 11.5, textAlign: "left", overflowWrap: "anywhere" }}>Technical detail: {this.state.error.message}</div>}
          <button onClick={() => { this.setState({ error: null }); onHome?.(); }} style={{ background: T.green, color: "#fff", border: "none", borderRadius: 999, padding: "11px 18px", fontWeight: 800, cursor: "pointer" }}>Back to Home</button>
        </div>
      </div>
    );
  }
}

function useActivityTracking({ session, screen, displayName, enabled, ready }) {
  const activitySessionRef = useRef(null);
  const sectionRef = useRef(activitySectionForScreen(screen));
  const displayNameRef = useRef(displayName || "Member");
  const lastActivityAtRef = useRef(0);
  const activeRef = useRef(false);
  const writeQueueRef = useRef(Promise.resolve());
  displayNameRef.current = displayName || "Member";

  useEffect(() => {
    if (!authEnabled || !supabase || !session?.user?.id || !enabled || !ready) return undefined;
    let cancelled = false;
    const userId = session.user.id;
    const queue = (work) => {
      writeQueueRef.current = writeQueueRef.current.then(() => work()).catch((error) => {
        if (import.meta.env?.DEV) console.warn("Activity usage write failed", error?.code || error?.message || "unknown");
      });
      return writeQueueRef.current;
    };
    const makeId = () => typeof crypto !== "undefined" && crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(16).slice(2)}`;
    const clearPresence = () => void supabase.from("rh_activity_presence").delete().eq("user_id", userId);
    const finish = (endedAt = lastActivityAtRef.current || Date.now()) => {
      const id = activitySessionRef.current;
      activeRef.current = false;
      activitySessionRef.current = null;
      if (!id) { clearPresence(); return; }
      const stamp = new Date(Math.min(Date.now(), endedAt)).toISOString();
      queue(() => supabase.from("rh_usage_sessions").update({ ended_at: stamp, last_seen_at: stamp, section: sectionRef.current }).eq("id", id).eq("user_id", userId));
      clearPresence();
    };
    const touch = () => {
      if (cancelled || document.visibilityState !== "visible") return;
      const nowMs = Date.now();
      if (nowMs - lastActivityAtRef.current > ACTIVITY_IDLE_TIMEOUT_MS) finish(lastActivityAtRef.current);
      lastActivityAtRef.current = nowMs;
      activeRef.current = true;
      const now = new Date(nowMs).toISOString();
      queue(async () => {
        if (!activitySessionRef.current) {
          const id = makeId();
          const { error } = await supabase.from("rh_usage_sessions").insert({ id, user_id: userId, started_at: now, last_seen_at: now, section: sectionRef.current });
          if (error) throw error;
          if (!cancelled) activitySessionRef.current = id;
        } else {
          const { error } = await supabase.from("rh_usage_sessions").update({ last_seen_at: now }).eq("id", activitySessionRef.current).eq("user_id", userId);
          if (error) throw error;
        }
        const { error: presenceError } = await supabase.from("rh_activity_presence").upsert({ user_id: userId, display_name: displayNameRef.current, section: sectionRef.current, last_seen_at: now, updated_at: now }, { onConflict: "user_id" });
        if (presenceError) throw presenceError;
      });
    };
    const onActivity = () => { if (document.visibilityState === "visible") touch(); };
    const onVisible = () => { if (document.visibilityState === "hidden") finish(lastActivityAtRef.current); else onActivity(); };
    const onExit = () => finish(lastActivityAtRef.current);
    lastActivityAtRef.current = Date.now();
    touch();
    const timer = setInterval(() => {
      if (document.visibilityState !== "visible") return;
      if (Date.now() - lastActivityAtRef.current > ACTIVITY_IDLE_TIMEOUT_MS) finish(lastActivityAtRef.current);
      else touch();
    }, ACTIVITY_HEARTBEAT_MS);
    ["pointerdown", "keydown", "touchstart", "scroll", "focus"].forEach((event) => window.addEventListener(event, onActivity, { passive: true }));
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("pagehide", onExit);
    window.addEventListener("beforeunload", onExit);
    return () => {
      cancelled = true;
      clearInterval(timer);
      ["pointerdown", "keydown", "touchstart", "scroll", "focus"].forEach((event) => window.removeEventListener(event, onActivity));
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("pagehide", onExit);
      window.removeEventListener("beforeunload", onExit);
      finish(lastActivityAtRef.current);
    };
  }, [session?.user?.id, enabled, ready]);

  useEffect(() => {
    if (!supabase || !session?.user?.id || !enabled || !ready || !activeRef.current || document.visibilityState !== "visible") return;
    const nextSection = activitySectionForScreen(screen);
    if (sectionRef.current === nextSection) return;
    const now = Date.now();
    const id = activitySessionRef.current;
    sectionRef.current = nextSection;
    lastActivityAtRef.current = now;
    // Navigation is not a new visit. Keep one active session and update its
    // broad section so route changes cannot inflate usage totals.
    if (id) {
      const stamp = new Date(now).toISOString();
      writeQueueRef.current = writeQueueRef.current.then(() => supabase.from("rh_usage_sessions")
        .update({ last_seen_at: stamp, section: nextSection })
        .eq("id", id).eq("user_id", session.user.id));
    }
  }, [screen, enabled, ready, session?.user?.id]);
}

export default function App() {
  const [ready, setReady] = useState(false);
  const [dataHydrated, setDataHydrated] = useState(false);
  const [screen, setScreen] = useState("welcome"); // welcome | onboarding | hub | chat | journal
  const [profile, setProfile] = useState(null);
  const [uiLanguage, setUiLanguage] = useState(() => {
    try {
      const saved = JSON.parse(localStorage.getItem("rh_ui_language") || "\"\"");
      return isUiLanguage(saved) ? saved : DEFAULT_UI_LANGUAGE;
    } catch { return DEFAULT_UI_LANGUAGE; }
  });
  const [localePack, setLocalePack] = useState(null);
  const appRootRef = useRef(null);
  const [answers, setAnswers] = useState({});
  const [plan, setPlan] = useState(null);
  const [progress, setProgress] = useState({});
  const [journal, setJournal] = useState([]);
  const [chats, setChats] = useState({});
  const [activeChar, setActiveChar] = useState("juan");
  const [activeTeamProfile, setActiveTeamProfile] = useState("lisa-boyd");
  const [onbMode, setOnbMode] = useState("full");     // "full" = with plan, "short" = guides only
  const [onbReturn, setOnbReturn] = useState("hub");  // where to land after the questions
  const [onbFromSignup, setOnbFromSignup] = useState(false);
  const [planSignupLanding, setPlanSignupLanding] = useState(false);
  const [gameScores, setGameScores] = useState({});   // { gameKey: bestNumber } — private per user
  const gameScoresRef = useRef({});
  const gameProgressRef = useRef({});                  // { gameKey: savedState } — resume in-progress games
  const [voiceOn, setVoiceOn] = useState(true);
  const [menuOpen, setMenuOpen] = useState(false);
  const [menuRefresh, setMenuRefresh] = useState(0);
  const [shareMsg, setShareMsg] = useState("");
  const menuTriggerRef = useRef(null);
  const [autoIntroVoiceOn, setAutoIntroVoiceOn] = useState(true);
  const [autoReplyVoiceOn, setAutoReplyVoiceOn] = useState(true);
  const [consented, setConsented] = useState(false);
  const [toolkitInitial, setToolkitInitial] = useState(null);
  const [session, setSession] = useState(null);
  useEffect(() => {
    if (!session?.user?.id || !supabase || !pushSupported()) return undefined;
    let cancelled = false;
    (async () => {
      try {
        const reg = await navigator.serviceWorker.getRegistration();
        const sub = reg && (await reg.pushManager.getSubscription());
        const json = sub?.toJSON?.();
        if (cancelled || !json?.endpoint || !json?.keys?.p256dh || !json?.keys?.auth) return;
        await supabase.from("push_subscriptions").upsert({
          user_id: session.user.id, endpoint: json.endpoint, p256dh: json.keys.p256dh, auth: json.keys.auth,
        }, { onConflict: "endpoint" });
      } catch {}
    })();
    return () => { cancelled = true; };
  }, [session?.user?.id]);
  const [stayLoggedIn, setStayLoggedIn] = useState(() => {
    try { const raw = localStorage.getItem("rh_stay_logged_in"); return raw === null ? true : JSON.parse(raw) !== false; }
    catch { return true; }
  });
  const [isAdmin, setIsAdmin] = useState(false);
  const [activityTrackingOn, setActivityTrackingOn] = useState(true);
  const [emotionAwareSupportOn, setEmotionAwareSupportOn] = useState(false);
  const [authChecked, setAuthChecked] = useState(!authEnabled);
  const [passwordRecovery, setPasswordRecovery] = useState(() => {
    try {
      const hash = new URLSearchParams(window.location.hash.replace(/^#/, ""));
      const query = new URLSearchParams(window.location.search);
      return hash.get("type") === "recovery" || query.get("type") === "recovery";
    } catch { return false; }
  });
  const [memories, setMemories] = useState(emptyGuideMemoryState()); // private and explicitly shared guide notes
  const [memoryOn, setMemoryOn] = useState(true);        // person can switch memory off entirely
  const [textScale, setTextScale] = useState(1);         // per-device text size (0.85–1.3)
  const [reduceMotion, setReduceMotion] = useState(false);
  const [guestMode, setGuestMode] = useState(false);      // testing/preview mode — no account, nothing account-synced, for people (or AIs) previewing the app who can't or don't want to sign in yet
  const showAuth = authEnabled && !guestMode;             // treat the app as "no auth" for the rest of this session while guestMode is on
  const changeStayLoggedIn = useCallback((value) => {
    setStayLoggedIn(Boolean(value));
    setAuthSessionPersistence(Boolean(value));
  }, []);
  const [rexIntroReplay, setRexIntroReplay] = useState(false); // true when Rex's intro was opened from inside chat (not first-time onboarding) — changes where "I'm ready" / close sends them back to
  const [responseSpeed, setResponseSpeed] = useState("normal"); // "chilled" | "normal" | "fast" — per-device reply pacing, set in Settings
  const [speechLang, setSpeechLang] = useState("en-AU"); // mic + fallback voice language, set in Settings
  const [journalPinSet, setJournalPinSet] = useState(false);
  const [journalPinHash, setJournalPinHash] = useState(null);
  const [journalPinQuestion, setJournalPinQuestion] = useState("");
  const [journalPinAnswerHash, setJournalPinAnswerHash] = useState(null);
  const [journalUnlocked, setJournalUnlocked] = useState(false);
  const [installPromptEvent, setInstallPromptEvent] = useState(null);
  const [isStandalone, setIsStandalone] = useState(false);
  const [guidePrompts, setGuidePrompts] = useState(PERSONALITY_DEFAULTS); // per-guide personality notes (admin-editable)
  const [vaultStatus, setVaultStatus] = useState("checking");
  const [accountData, setAccountData] = useState(null);
  const routeHydratedRef = useRef(false);
  const screenRef = useRef(screen);
  const activeCharRef = useRef(activeChar);
  screenRef.current = screen;
  activeCharRef.current = activeChar;
  useEffect(() => {
    let cancelled = false;
    const language = getUiLanguage(uiLanguage);
    __uiLanguage = language.code;
    __speechLang = language.speechCode;
    document.documentElement.lang = language.htmlLang;
    document.documentElement.dir = language.rtl ? "rtl" : "ltr";
    document.documentElement.dataset.rhLanguage = language.code;
    setActiveLocalePack({ strings: {}, speech: {} });
    setLocalePack({ strings: {}, speech: {} });
    document.title = language.code === DEFAULT_UI_LANGUAGE ? "The Resilience Hub" : (localePack?.strings?.["The Resilience Hub"] || "The Resilience Hub");
    let observer;
    (async () => {
      const pack = await loadLocalePack(language.code);
      if (cancelled) return;
      const apply = () => localizeDom(appRootRef.current, pack);
      setActiveLocalePack(pack);
      setLocalePack(pack);
      document.title = language.code === DEFAULT_UI_LANGUAGE ? "The Resilience Hub" : (pack.strings?.["The Resilience Hub"] || "The Resilience Hub");
      apply();
      observer = new MutationObserver(() => {
        // React regularly replaces text nodes during state changes. Re-apply
        // only after that render has settled; custom member content is never a
        // source-key match and remains exactly as the person wrote it.
        queueMicrotask(apply);
      });
      if (appRootRef.current) observer.observe(appRootRef.current, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ["aria-label", "placeholder", "title", "alt"] });
    })();
    return () => { cancelled = true; observer?.disconnect(); };
  }, [uiLanguage]);
  useEffect(() => {
    if (!localePack) return;
    localizeDom(appRootRef.current, localePack);
  }, [localePack, screen]);
  const [accountPreferredName, setAccountPreferredName] = useState("");
  useEffect(() => {
    let cancelled = false;
    const account = session?.user;
    if (!account?.id || !supabase) { setAccountPreferredName(""); return undefined; }
    (async () => {
      const { data } = await supabase.from("profiles").select("preferred_name").eq("id", account.id).maybeSingle();
      if (!cancelled) setAccountPreferredName(String(data?.preferred_name || "").trim());
    })();
    return () => { cancelled = true; };
  }, [session?.user?.id]);
  const metadataName = session?.user?.user_metadata?.preferred_name || session?.user?.user_metadata?.full_name || session?.user?.user_metadata?.name || "";
  const localName = String(profile?.name || "").trim();
  const activityDisplayName = accountPreferredName || metadataName || (localName && localName.toLowerCase() !== "friend" ? localName : "Unnamed member");
  useActivityTracking({ session, screen, displayName: activityDisplayName, enabled: activityTrackingOn, ready: ready && authChecked && !guestMode });
  const [vaultMeta, setVaultMeta] = useState(null);
  const [vaultKey, setVaultKey] = useState(null);
  const [deviceUnlockEnabled, setDeviceUnlockEnabled] = useState(false);
  const [userPublicKey, setUserPublicKey] = useState(null);
  const [userPrivateKey, setUserPrivateKey] = useState(null);
  const vaultKeyRef = useRef(null);
  const vaultRawKeyRef = useRef(null);
  const userPublicKeyRef = useRef(null);
  const userPrivateKeyRef = useRef(null);
  vaultKeyRef.current = vaultKey;
  userPublicKeyRef.current = userPublicKey;
  userPrivateKeyRef.current = userPrivateKey;

  // New accounts use authenticated account storage instead of the retired
  // client-side vault. Legacy encrypted accounts still use the old key until
  // they are explicitly migrated or reset.
  const secureLocalGet = useCallback(async (name) => {
    const storageKey = accountStorageKey(name, authEnabled && sessionRef.current?.user?.id && !guestMode ? sessionRef.current.user.id : null);
    const raw = await sget(storageKey);
    if (raw == null) return null;
    if (!isEncrypted(raw)) return raw;
    if (!vaultKeyRef.current) return null;
    try { return await decryptJson(raw, vaultKeyRef.current, storageKey); } catch { return null; }
  }, [guestMode]);
  const secureLocalSet = useCallback(async (name, value) => {
    const storageKey = accountStorageKey(name, authEnabled && sessionRef.current?.user?.id && !guestMode ? sessionRef.current.user.id : null);
    await sset(storageKey, value);
  }, [guestMode]);
  const persistSensitiveCache = useCallback(async (name, value) => {
    if (authEnabled && sessionRef.current?.user?.id && !guestMode) {
      try { localStorage.removeItem(name); } catch {}
      return;
    }
    await secureLocalSet(name, value);
  }, [guestMode, secureLocalSet]);
  const migrateLocalPlaintext = useCallback(async () => {
    const keys = ["rh_profile", "rh_answers", "rh_plan", "rh_progress", "rh_journal", "rh_chats", "rh_memories"];
    for (const name of keys) {
      const raw = await sget(name);
      if (raw && !isEncrypted(raw)) {
        await secureLocalSet(name, raw);
        try { localStorage.removeItem(name); } catch {}
      }
    }
  }, [secureLocalSet]);
  const unlockPrivacyVault = useCallback(async (secret, useRecovery = false) => {
    // Keep the cryptographic step separate from account synchronisation. A
    // missing migration, offline Supabase request, or legacy local-data issue
    // must not turn a valid passphrase into a misleading "wrong passphrase"
    // error or trap the user on the locked screen.
    let unlocked;
    try {
      unlocked = await unlockUserVault(vaultMeta, secret, useRecovery);
    } catch {
      throw new Error("That passphrase or recovery key did not unlock your private data.");
    }
    setVaultKey(unlocked.dataKey); vaultKeyRef.current = unlocked.dataKey; vaultRawKeyRef.current = unlocked.rawDataKey;
    setUserPublicKey(unlocked.userPublicKey); userPublicKeyRef.current = unlocked.userPublicKey;
    setUserPrivateKey(unlocked.userPrivateKey); userPrivateKeyRef.current = unlocked.userPrivateKey;
    await sset(vaultMetaStorageKey(sessionRef.current?.user?.id), vaultMeta);
    if (authEnabled && supabase && sessionRef.current?.user?.id) {
      try {
        const { error: metaError } = await supabase.from("member_data").upsert({
          user_id: sessionRef.current.user.id,
          encryption_meta: vaultMeta,
          updated_at: new Date().toISOString(),
        }, { onConflict: "user_id" });
        if (metaError) console.warn("Vault unlocked locally; account metadata sync needs attention.", metaError);
      } catch (e) { console.warn("Vault unlocked locally; account metadata sync needs attention.", e); }
    }
    try { await migrateLocalPlaintext(); } catch (e) { console.warn("Vault unlocked; local data migration will retry later.", e); }
    setVaultStatus("unlocked");
    return true;
  }, [vaultMeta, migrateLocalPlaintext]);
  const createPrivacyVault = useCallback(async (passphrase) => {
    const created = await createUserVault(passphrase);
    setVaultMeta(created.meta); setVaultKey(created.dataKey); vaultKeyRef.current = created.dataKey; vaultRawKeyRef.current = created.rawDataKey;
    setUserPublicKey(created.userPublicKey); userPublicKeyRef.current = created.userPublicKey;
    setUserPrivateKey(created.userPrivateKey); userPrivateKeyRef.current = created.userPrivateKey;
    await sset(vaultMetaStorageKey(sessionRef.current?.user?.id), created.meta);
    if (authEnabled && supabase && sessionRef.current?.user?.id) {
      const { error: metaError } = await supabase.from("member_data").upsert({
        user_id: sessionRef.current.user.id,
        encryption_meta: created.meta,
        updated_at: new Date().toISOString(),
      }, { onConflict: "user_id" });
      if (metaError) throw metaError;
    }
    await migrateLocalPlaintext();
    setVaultStatus("unlocked");
    return created.recoveryKey;
  }, [migrateLocalPlaintext]);

  const setDeviceUnlockPreference = useCallback(async (enabled) => {
    const next = Boolean(enabled);
    setDeviceUnlockEnabled(next);
    await sset("rh_device_unlock_enabled", next);
    if (next && vaultRawKeyRef.current) await enableDeviceUnlock(vaultRawKeyRef.current);
    if (!next) await disableDeviceUnlock();
  }, []);

  const startFreshVaultAfterLossConfirmation = useCallback(async () => {
    const uid = sessionRef.current?.user?.id;
    // This path is only exposed after the missing-metadata warning and an
    // explicit typed confirmation. It intentionally discards ciphertext that
    // cannot be decrypted, then starts a genuinely new empty vault.
    try {
      if (authEnabled && supabase && uid) {
        await supabase.from("member_data").update({ profile: null, answers: null, plan: null, progress: {}, journal: [], encryption_meta: null, updated_at: new Date().toISOString() }).eq("user_id", uid);
      }
    } catch (e) { throw new Error("We couldn't reset the unrecoverable vault just now. Nothing was changed."); }
    try { localStorage.removeItem(vaultMetaStorageKey(uid)); localStorage.removeItem("rh_vault_meta"); } catch {}
    setVaultMeta(null); setVaultKey(null); vaultKeyRef.current = null; vaultRawKeyRef.current = null;
    setUserPublicKey(null); userPublicKeyRef.current = null; setUserPrivateKey(null); userPrivateKeyRef.current = null;
    setVaultStatus("needs_setup");
  }, []);

  const exportVaultRecoveryPackage = useCallback(() => {
    if (!vaultMeta || vaultMeta.v !== 1) throw new Error("Unlock your private vault before creating a recovery package.");
    const payload = {
      format: "resilience-hub-vault-recovery",
      version: 1,
      exportedAt: new Date().toISOString(),
      userId: sessionRef.current?.user?.id || null,
      // This is wrapped metadata only. It does not contain the passphrase or raw data key.
      encryption_meta: vaultMeta,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `resilience-hub-vault-recovery-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(anchor); anchor.click(); anchor.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }, [vaultMeta]);

  // Every internal screen starts at the top. The second reset catches pages
  // whose content finishes mounting after the route state changes.
  useEffect(() => {
    if (screen === "welcome") return;
    const reset = () => window.scrollTo({ top: 0, left: 0, behavior: "auto" });
    reset();
    const frame = requestAnimationFrame(reset);
    return () => cancelAnimationFrame(frame);
  }, [screen]);

  // Phones can discard and recreate the PWA while it is in the background.
  // Keep only navigation state (never private content) so returning from another
  // app can restore the screen the person was using.
  useEffect(() => {
    if (!dataHydrated || !RESTORABLE_SCREENS.has(screen)) return;
    try {
      sessionStorage.setItem(LAST_SCREEN_STORAGE_KEY(session?.user?.id), JSON.stringify({
        screen,
        char: screen === "chat" ? activeChar : null,
        savedAt: Date.now(),
      }));
    } catch {}
  }, [dataHydrated, screen, activeChar, session?.user?.id]);

  useEffect(() => {
    routeHydratedRef.current = false;
  }, [session?.user?.id, vaultStatus]);

  // A normal app switch only changes visibility and keeps the route. A genuine
  // page exit (closing the tab/PWA or navigating away) clears the temporary
  // route so a fresh launch starts at the Hub.
  useEffect(() => {
    const clearRouteOnExit = (event) => {
      if (event?.persisted) return;
      try { sessionStorage.removeItem(LAST_SCREEN_STORAGE_KEY(session?.user?.id)); } catch {}
    };
    window.addEventListener("pagehide", clearRouteOnExit);
    window.addEventListener("beforeunload", clearRouteOnExit);
    return () => {
      window.removeEventListener("pagehide", clearRouteOnExit);
      window.removeEventListener("beforeunload", clearRouteOnExit);
    };
  }, [session?.user?.id]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      if (authEnabled && !session) { setVaultStatus("checking"); return; }
      try {
        const scopedKey = vaultMetaStorageKey(session?.user?.id);
        const scopedLocalMeta = await sget(scopedKey);
        const legacyLocalMeta = await sget("rh_vault_meta");
        const localMeta = scopedLocalMeta || legacyLocalMeta;
        if (!scopedLocalMeta && legacyLocalMeta?.v === 1) await sset(scopedKey, legacyLocalMeta);
        if (!authEnabled || !session || !supabase) {
          if (localMeta?.v === 1 && !cancelled) { setVaultMeta(localMeta); setVaultStatus("locked"); }
          else if (!cancelled) setVaultStatus("needs_setup");
          return;
        }

        const { data: baseData, error } = await supabase.from("member_data")
          .select("encryption_meta,profile,answers,plan,progress,journal")
          .eq("user_id", session.user.id).maybeSingle();
        if (cancelled) return;
        if (error) {
          // Fail closed only when the account itself cannot be read. Optional
          // Journal PIN columns must not turn a clean account into a vault
          // lockout when the migration has not yet been run.
          if (localMeta?.v === 1) { setVaultMeta(localMeta); setVaultStatus("locked"); }
          else setVaultStatus("account_vault_unavailable");
          return;
        }
        let data = baseData || null;
        const { data: pinData } = await supabase.from("member_data")
          .select("journal_pin_hash,journal_pin_question,journal_pin_answer_hash")
          .eq("user_id", session.user.id).maybeSingle();
        if (pinData) data = { ...(data || {}), ...pinData };

        if (data?.journal_pin_hash) { setJournalPinHash(data.journal_pin_hash); setJournalPinQuestion(data.journal_pin_question || ""); setJournalPinAnswerHash(data.journal_pin_answer_hash || null); setJournalPinSet(true); }
        setAccountData(data || null);
        const remoteMeta = data?.encryption_meta;
        // On the device where this vault was originally created, prefer its
        // account-scoped local metadata. It is the metadata that matches the
        // encrypted local cache. On a new device there is no local copy, so the
        // account record remains the source of truth.
        // For authenticated accounts, Supabase is authoritative. Old encrypted
        // values left in this browser must not turn a clean/plain account back
        // into a vault lockout after migration or browser restoration.
        const hasServerEncryptedData = ["profile", "answers", "plan", "progress", "journal"]
          .some((field) => isEncrypted(data?.[field]));
        const hasLegacyEncryptedData = hasServerEncryptedData;
        const preferredMeta = remoteMeta?.v === 1 ? remoteMeta : (hasServerEncryptedData && localMeta?.v === 1 ? localMeta : null);
        if (preferredMeta?.v === 1) {
          await sset(vaultMetaStorageKey(session.user.id), preferredMeta);
          if (!cancelled) { setVaultMeta(preferredMeta); setVaultStatus("locked"); }
          return;
        }
        if (localMeta?.v === 1 && hasLegacyEncryptedData) {
          // Older builds may have created a local vault before metadata syncing
          // existed. Let the original device unlock it, then repair the account
          // metadata through unlockPrivacyVault. A brand-new account does not
          // inherit another account's stale device metadata.
          setVaultMeta(localMeta); setVaultStatus("locked");
          return;
        }
        // No encrypted account data means this is a new/plain-mode account.
        // Do not show the old vault setup gate.
        setVaultStatus(hasLegacyEncryptedData ? "account_vault_missing" : "plain");
      } catch {
        if (!cancelled) setVaultStatus("account_vault_unavailable");
      }
    })();
    return () => { cancelled = true; };
  }, [session]);

  useEffect(() => {
    if (authChecked && vaultStatus !== "checking") setReady(true);
  }, [authChecked, vaultStatus]);

  useEffect(() => {
    if (vaultStatus !== "unlocked" && vaultStatus !== "plain") setDataHydrated(false);
  }, [vaultStatus, session]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const enabled = (await sget("rh_device_unlock_enabled")) === true;
      if (cancelled) return;
      setDeviceUnlockEnabled(enabled);
      if (!enabled || vaultStatus !== "locked" || !vaultMeta) return;
      const unlocked = await unlockWithDevice(vaultMeta);
      if (cancelled || !unlocked) return;
      setVaultKey(unlocked.dataKey); vaultKeyRef.current = unlocked.dataKey; vaultRawKeyRef.current = unlocked.rawDataKey;
      setUserPublicKey(unlocked.userPublicKey); userPublicKeyRef.current = unlocked.userPublicKey;
      setUserPrivateKey(unlocked.userPrivateKey); userPrivateKeyRef.current = unlocked.userPrivateKey;
      setVaultStatus("unlocked");
    })();
    return () => { cancelled = true; };
  }, [vaultStatus, vaultMeta]);

  useEffect(() => {
    (async () => {
      const memOn = await sget("rh_memory_on");
      if (typeof memOn === "boolean") setMemoryOn(memOn);
      const ts = await sget("rh_text_scale");
      if (typeof ts === "number" && ts >= 0.8 && ts <= 1.4) setTextScale(ts);
      const rm = await sget("rh_reduce_motion");
      if (typeof rm === "boolean") setReduceMotion(rm);
      const rs = await sget("rh_response_speed");
      if (rs === "chilled" || rs === "normal" || rs === "fast") setResponseSpeed(rs);
      const oldAuto = await sget("rh_auto_voice");
      const ai = await sget("rh_auto_intro_voice");
      const ar = await sget("rh_auto_reply_voice");
      const introOn = typeof ai === "boolean" ? ai : (typeof oldAuto === "boolean" ? oldAuto : true);
      const replyOn = typeof ar === "boolean" ? ar : (typeof oldAuto === "boolean" ? oldAuto : true);
      setAutoIntroVoiceOn(introOn); setAutoReplyVoiceOn(replyOn);
      __autoIntroVoiceOn = introOn; __autoReplyVoiceOn = replyOn;
      const savedUiLanguage = await sget("rh_ui_language");
      if (isUiLanguage(savedUiLanguage)) {
        const language = getUiLanguage(savedUiLanguage);
        setUiLanguage(language.code); setSpeechLang(language.speechCode); __speechLang = language.speechCode;
      } else {
        const sl = await sget("rh_speech_lang");
        if (sl && SPEECH_LANGS.some((l) => l.code === sl)) { setSpeechLang(sl); __speechLang = sl; }
      }
      const savedJournalPin = await sget(JOURNAL_PIN_STORAGE_KEY);
      if (savedJournalPin?.hash) setJournalPinSet(true);
      const consent = await sget("rh_consent");
      if (consent) setConsented(true);
      const tracking = await sget(ACTIVITY_PREF_KEY);
      setActivityTrackingOn(tracking !== false);
      const emotionAware = await sget("rh_emotion_aware_support");
      if (typeof emotionAware === "boolean") setEmotionAwareSupportOn(emotionAware);
    })();
  }, []);

  useEffect(() => {
    if (vaultStatus !== "unlocked" && vaultStatus !== "plain") return;
    (async () => {
      const [p, a, pl, pr, j, c, mem] = await Promise.all([
        secureLocalGet("rh_profile"), secureLocalGet("rh_answers"), secureLocalGet("rh_plan"),
        secureLocalGet("rh_progress"), secureLocalGet("rh_journal"), secureLocalGet("rh_chats"), secureLocalGet("rh_memories"),
      ]);
      const plain = vaultStatus === "plain" ? accountData : null;
      const remoteFirst = Boolean(authEnabled && session?.user?.id && !guestMode && vaultStatus === "plain");
      const resolvedProfile = remoteFirst ? plain?.profile : (p || plain?.profile);
      const resolvedAnswers = remoteFirst ? plain?.answers : (a || plain?.answers);
      const resolvedPlan = remoteFirst ? plain?.plan : (pl || plain?.plan);
      const resolvedProgress = remoteFirst ? plain?.progress : (pr || plain?.progress);
      const resolvedJournal = remoteFirst ? plain?.journal : (j || plain?.journal);
      const resolvedChats = remoteFirst ? plain?.chats : (c || plain?.chats);
      const resolvedMemories = remoteFirst ? plain?.memories : (mem || plain?.memories);
      let pendingAuthLanguage = null;
      try {
        const pending = JSON.parse(sessionStorage.getItem(PENDING_AUTH_LANGUAGE_KEY) || "\"\"");
        pendingAuthLanguage = isUiLanguage(pending) ? pending : null;
      } catch {}
      if (resolvedProfile) {
        const hydratedProfile = pendingAuthLanguage ? { ...resolvedProfile, uiLanguage: pendingAuthLanguage } : resolvedProfile;
        setProfile(hydratedProfile);
        if (isUiLanguage(hydratedProfile.uiLanguage)) {
          const language = getUiLanguage(hydratedProfile.uiLanguage);
          setUiLanguage(language.code); setSpeechLang(language.speechCode); __speechLang = language.speechCode;
        }
        if (hydratedProfile.planPath === "short" || hydratedProfile.planPath === "full") setOnbMode(hydratedProfile.planPath);
        if (pendingAuthLanguage && pendingAuthLanguage !== resolvedProfile.uiLanguage) void syncMemberData({ profile: hydratedProfile });
      }
      if (pendingAuthLanguage) { try { sessionStorage.removeItem(PENDING_AUTH_LANGUAGE_KEY); } catch {} }
      if (resolvedAnswers) setAnswers(resolvedAnswers);
      if (resolvedPlan) setPlan(resolvedPlan);
      if (resolvedProgress) setProgress(resolvedProgress);
      if (resolvedJournal) setJournal(resolvedJournal);
      if (resolvedChats) setChats(resolvedChats);
      if (resolvedMemories) setMemories(normalizeGuideMemoryState(resolvedMemories));
      if (remoteFirst) {
        for (const key of ["rh_profile", "rh_answers", "rh_plan", "rh_progress", "rh_journal", "rh_chats", "rh_memories"]) {
          try { localStorage.removeItem(key); } catch {}
        }
      }
      if (supabase) {
        try {
          const { data } = await supabase.from("game_scores").select("game,best");
          const map = {}; (data || []).forEach((r) => { map[r.game] = Number(r.best); });
          gameScoresRef.current = map; setGameScores(map);
        } catch {}
        try {
          const { data: prog } = await supabase.from("game_progress").select("game,state");
          const pm = {}; (prog || []).forEach((r) => { pm[r.game] = r.state; });
          gameProgressRef.current = pm;
        } catch {}
      }
      if (supabase) {
        try {
          const { data } = await supabase.from("guide_prompts").select("slug,notes");
          if (data?.length) { const merged = { ...PERSONALITY_DEFAULTS }; data.forEach((r) => { if (r.slug && typeof r.notes === "string") merged[r.slug] = r.notes; }); setGuidePrompts(merged); }
        } catch {}
      }
      let returnToChaptly = false;
      try {
        returnToChaptly = sessionStorage.getItem("rh_return_to_chaptly") === "1";
        if (returnToChaptly) sessionStorage.removeItem("rh_return_to_chaptly");
      } catch {}
      let savedRoute = null;
      if (!routeHydratedRef.current && !returnToChaptly) {
        try {
          const rawRoute = sessionStorage.getItem(LAST_SCREEN_STORAGE_KEY(session?.user?.id));
          const parsedRoute = rawRoute ? JSON.parse(rawRoute) : null;
          const isRecent = parsedRoute?.savedAt && Date.now() - parsedRoute.savedAt < 7 * 24 * 60 * 60 * 1000;
          if (isRecent && RESTORABLE_SCREENS.has(parsedRoute.screen)) savedRoute = parsedRoute;
        } catch {}
      }
      if (!routeHydratedRef.current) {
        if (returnToChaptly) setScreen("chaptly");
        else if (savedRoute) {
          if (savedRoute.screen === "chat" && CHARS[savedRoute.char]) setActiveChar(savedRoute.char);
          setScreen(savedRoute.screen);
        } else if (resolvedProfile?.onboardingComplete) setScreen("hub");
        else if (resolvedProfile?.path === "full") setScreen("onboarding");
        else setScreen("welcome");
        routeHydratedRef.current = true;
      }
      setDataHydrated(true);
    })();
  }, [vaultStatus, secureLocalGet, accountData]);

  // Save the local-only fields, PLUS push to the person's account when signed in,
  // so profile/plan/journal properly follow them between devices instead of only
  // ever living in this browser (this was the actual gap behind two bugs: journal
  // and plan data not surviving a device switch, and "onboarding complete" not
  // being recognised on a fresh sign-in — e.g. after a Google OAuth redirect —
  // because it was only ever checked against local storage).
  const syncMemberData = useCallback(async (patch) => {
    if (!authEnabled || !supabase || !sessionRef.current) return;
    if (vaultStatus === "unlocked" && vaultKeyRef.current) {
      const encryptedPatch = {};
      for (const [field, value] of Object.entries(patch)) encryptedPatch[field] = await encryptJson(value, vaultKeyRef.current, `member_data.${field}`);
      await supabase.from("member_data").upsert({ user_id: sessionRef.current.user.id, ...encryptedPatch, updated_at: new Date().toISOString() });
    } else {
      await supabase.from("member_data").upsert({ user_id: sessionRef.current.user.id, ...patch, encryption_meta: null, updated_at: new Date().toISOString() });
    }
  }, [vaultStatus]);
  const saveProfile = useCallback((p) => {
    setProfile((current) => {
      const requestedLanguage = isUiLanguage(p?.uiLanguage) ? p.uiLanguage : null;
      const existingLanguage = isUiLanguage(current?.uiLanguage) ? current.uiLanguage : null;
      const merged = { ...(current || {}), ...(p || {}), uiLanguage: requestedLanguage || existingLanguage || __uiLanguage };
      void persistSensitiveCache("rh_profile", merged);
      void syncMemberData({ profile: merged });
      // Onboarding stores the user's introduction in member_data.profile.name.
      // Keep the admin-facing profiles row in sync so new members do not appear
      // as "Unnamed member" in the Members directory.
      const introducedName = String(p?.name || "").trim();
      const account = sessionRef.current?.user;
      if (introducedName && authEnabled && supabase && account?.id) {
        void supabase.from("profiles").upsert({
          id: account.id,
          preferred_name: introducedName,
          updated_at: new Date().toISOString(),
        }, { onConflict: "id" });
      }
      return merged;
    });
  }, [persistSensitiveCache, syncMemberData]);
  const saveUiLanguage = useCallback((nextCode) => {
    if (!isUiLanguage(nextCode)) return;
    const language = getUiLanguage(nextCode);
    setUiLanguage(language.code); __uiLanguage = language.code;
    setSpeechLang(language.speechCode); __speechLang = language.speechCode;
    void sset("rh_ui_language", language.code);
    void sset("rh_speech_lang", language.speechCode);
    saveProfile({ uiLanguage: language.code });
  }, [saveProfile]);
  const selectAuthLanguage = useCallback((nextCode) => {
    if (!isUiLanguage(nextCode)) return;
    const language = getUiLanguage(nextCode);
    setUiLanguage(language.code); __uiLanguage = language.code;
    setSpeechLang(language.speechCode); __speechLang = language.speechCode;
    void sset("rh_ui_language", language.code);
    void sset("rh_speech_lang", language.speechCode);
    // This survives the current sign-in flow (including a Google redirect), then
    // is written to the authenticated profile once the account has loaded.
    try { sessionStorage.setItem(PENDING_AUTH_LANGUAGE_KEY, JSON.stringify(language.code)); } catch {}
  }, []);
  useEffect(() => {
    // A new account can finish onboarding before sessionRef is populated. Once
    // the account and member data are hydrated, make one reliable follow-up
    // write to the profile row used by the Admin Members directory. Signup
    // metadata is the fallback for accounts that have not reached onboarding.
    const account = session?.user;
    const metadataName = account?.user_metadata?.preferred_name || account?.user_metadata?.full_name || account?.user_metadata?.name || "";
    const profileName = String(profile?.name || "").trim();
    const introducedName = profileName && profileName.toLowerCase() !== "friend" ? profileName : String(metadataName).trim();
    if (!introducedName || !authEnabled || !supabase || !account?.id) return;
    void supabase.from("profiles").upsert({
      id: account.id,
      preferred_name: introducedName,
      updated_at: new Date().toISOString(),
    }, { onConflict: "id" });
  }, [profile?.name, session?.user?.id]);
  const saveAnswers = useCallback((a) => { setAnswers(a); void persistSensitiveCache("rh_answers", a); void syncMemberData({ answers: a }); }, [persistSensitiveCache, syncMemberData]);
  const persistCampfireAccess = useCallback(async (value) => {
    if (!supabase || !sessionRef.current) return;
    const accessSpace = Number(value) === 0 ? "mens" : Number(value) === 1 ? "ladies" : null;
    if (!accessSpace) return;
    await supabase.from("campfire_access").insert({ user_id: sessionRef.current.user.id, access_space: accessSpace });
  }, []);
  useEffect(() => {
    const value = answers?.campfire_access ?? profile?.campfireAccess;
    if (session?.user?.id && (Number(value) === 0 || Number(value) === 1)) void persistCampfireAccess(value);
  }, [session?.user?.id, answers?.campfire_access, profile?.campfireAccess, persistCampfireAccess]);
  const savePlan = useCallback((pl) => {
    if (pl && !pl.startedAt) pl.startedAt = Date.now();
    const cleanProgress = {};
    setPlan(pl); void persistSensitiveCache("rh_plan", pl);
    setProgress(cleanProgress); void persistSensitiveCache("rh_progress", cleanProgress);
    void syncMemberData({ plan: pl, progress: cleanProgress });
  }, [persistSensitiveCache, syncMemberData]);
  const saveProgress = useCallback((pr) => { setProgress(pr); void persistSensitiveCache("rh_progress", pr); void syncMemberData({ progress: pr }); }, [persistSensitiveCache, syncMemberData]);
  const saveJournal = useCallback((j) => { setJournal(j); void persistSensitiveCache("rh_journal", j); void syncMemberData({ journal: j }); }, [persistSensitiveCache, syncMemberData]);
  const saveChats = useCallback((c) => { setChats(c); void persistSensitiveCache("rh_chats", c); }, [persistSensitiveCache]);

  // Keep a live ref so rapid saves build on the latest history
  const chatsRef = useRef(chats);
  chatsRef.current = chats;
  const sessionRef = useRef(session);
  sessionRef.current = session;
  const memoriesRef = useRef(memories);
  memoriesRef.current = memories;
  const memoryOnRef = useRef(memoryOn);
  memoryOnRef.current = memoryOn;
  const memorySaveQueueRef = useRef(Promise.resolve());

  // Persist the person's "about me" notes (and on/off setting) to their account.
  // Writes are serialized so a fast sequence of edits cannot let an older
  // request finish last and overwrite the newest note.
  const saveMemories = useCallback((list, on) => {
    const clean = normalizeGuideMemoryState(list || memoriesRef.current);
    setMemories(clean); memoriesRef.current = clean;
    if (typeof on === "boolean") { setMemoryOn(on); memoryOnRef.current = on; }
    const write = async () => {
      await persistSensitiveCache("rh_memories", clean);
      await sset("rh_memory_on", memoryOnRef.current);
      if (authEnabled && supabase && sessionRef.current) {
        // New authenticated accounts do not have a legacy vault key. Keep their
        // versioned memory object in the guide_memory row as ordinary JSON;
        // legacy vault users continue to store the encrypted payload.
        const storedMemories = vaultKeyRef.current
          ? await encryptJson(clean, vaultKeyRef.current, "guide_memory.memories")
          : clean;
        const { error } = await supabase.from("guide_memory").upsert({
          user_id: sessionRef.current.user.id, memories: storedMemories, enabled: memoryOnRef.current,
          updated_at: new Date().toISOString(),
        });
        if (error) throw error;
      }
    };
    const pending = memorySaveQueueRef.current.catch(() => {}).then(write);
    memorySaveQueueRef.current = pending.catch(() => {});
    return memorySaveQueueRef.current;
  }, [persistSensitiveCache]);

  // After a conversation, quietly refresh memory in the background (best-effort,
  // never blocks the chat). Skips entirely when memory is switched off.
  const refreshMemory = useCallback(async (slug, conversation) => {
    if (!memoryOnRef.current || !slug) return;
    if (!conversation || conversation.length < 2) return;
    const state = normalizeGuideMemoryState(memoriesRef.current);
    const privateNotes = Array.isArray(state.privateByGuide?.[slug]) ? state.privateByGuide[slug] : [];
    const guideNotes = Array.isArray(state.guideNotesByGuide?.[slug]) ? state.guideNotesByGuide[slug] : [];
    const updated = await extractMemories([...privateNotes, ...guideNotes], conversation);
    if (updated) {
      const remainingShared = state.shared.filter((item) => !(item.mode === "once" && (item.target === slug || item.target === "all")));
      const nextGuideNotes = updated.filter((note) => !privateNotes.includes(note));
      saveMemories({ ...state, guideNotesByGuide: { ...state.guideNotesByGuide, [slug]: nextGuideNotes }, shared: remainingShared });
    }
  }, [saveMemories]);

  // Save one guide's conversation: local cache always, plus the person's
  // account (Supabase) when signed in — so the guide remembers next time.
  const saveCharChat = useCallback((slug, messages) => {
    const next = { ...chatsRef.current, [slug]: messages };
    chatsRef.current = next;
    setChats(next);
    void persistSensitiveCache("rh_chats", next);
    // Plain authenticated accounts do not have a vault key. They still need
    // their chat saved remotely because persistSensitiveCache intentionally
    // removes the local account cache while signed in.
    if (authEnabled && supabase && sessionRef.current) {
      void (async () => {
        const savedMessages = vaultKeyRef.current
          ? await encryptJson(messages, vaultKeyRef.current, `chat_history.${slug}`)
          : messages;
        await supabase.from("chat_history").upsert({
          user_id: sessionRef.current.user.id, character: slug, messages: savedMessages,
          updated_at: new Date().toISOString(),
        });
      })();
    }
  }, [persistSensitiveCache]);

  const saveGameProgress = useCallback((game, gstate) => {
    if (!game || gstate == null) return;
    gameProgressRef.current = { ...gameProgressRef.current, [game]: gstate };
    if (supabase && sessionRef.current) {
      supabase.from("game_progress").upsert({
        user_id: sessionRef.current.user.id, game, state: gstate, updated_at: new Date().toISOString(),
      }, { onConflict: "user_id,game" }).then(() => {}, () => {});
    }
  }, []);

  const clearGameProgress = useCallback((game) => {
    if (!game) return;
    const next = { ...gameProgressRef.current }; delete next[game];
    gameProgressRef.current = next;
    if (supabase && sessionRef.current) {
      supabase.from("game_progress").delete()
        .eq("user_id", sessionRef.current.user.id).eq("game", game).then(() => {}, () => {});
    }
  }, []);

  const saveGameScore = useCallback((game, value, mode) => {
    if (!game || typeof value !== "number" || isNaN(value)) return gameScoresRef.current[game] ?? null;
    const cur = gameScoresRef.current[game];
    const better = cur == null || (mode === "low" ? value < cur : value > cur);
    if (better) {
      const next = { ...gameScoresRef.current, [game]: value };
      gameScoresRef.current = next;
      setGameScores(next);
      if (supabase && sessionRef.current) {
        supabase.from("game_scores").upsert({
          user_id: sessionRef.current.user.id, game, best: value, mode: mode || "high",
          updated_at: new Date().toISOString(),
        }, { onConflict: "user_id,game" }).then(() => {}, () => {});
      }
      return value;
    }
    return cur;
  }, []);

  const saveGuidePrompt = useCallback((slug, notes) => {
    setGuidePrompts((g) => ({ ...g, [slug]: notes }));
    if (supabase && sessionRef.current) {
      supabase.from("guide_prompts").upsert({ slug, notes, updated_at: new Date().toISOString() }, { onConflict: "slug" })
        .then(() => {}, () => {});
    }
  }, []);

  const saveSettings = useCallback(({ textScale: ts, reduceMotion: rm, responseSpeed: rs, speechLang: sl, uiLanguage: ul, autoIntroVoice: ai, autoReplyVoice: ar, activityTracking: at, emotionAwareSupport: eas }) => {
    if (typeof ts === "number") { setTextScale(ts); sset("rh_text_scale", ts); }
    if (typeof rm === "boolean") { setReduceMotion(rm); sset("rh_reduce_motion", rm); }
    if (rs === "chilled" || rs === "normal" || rs === "fast") { setResponseSpeed(rs); sset("rh_response_speed", rs); }
    if (isUiLanguage(ul)) { saveUiLanguage(ul); }
    if (sl && SPEECH_LANGS.some((l) => l.code === sl)) { setSpeechLang(sl); __speechLang = sl; sset("rh_speech_lang", sl); }
    if (typeof ai === "boolean") { setAutoIntroVoiceOn(ai); __autoIntroVoiceOn = ai; sset("rh_auto_intro_voice", ai); }
    if (typeof ar === "boolean") { setAutoReplyVoiceOn(ar); __autoReplyVoiceOn = ar; sset("rh_auto_reply_voice", ar); }
    if (typeof at === "boolean") { setActivityTrackingOn(at); sset(ACTIVITY_PREF_KEY, at); }
    if (typeof eas === "boolean") { setEmotionAwareSupportOn(eas); sset("rh_emotion_aware_support", eas); }
  }, [saveUiLanguage]);

  const setJournalPin = useCallback(async (pin, question, answer) => {
    const hash = await hashJournalPin(pin);
    const answerHash = await hashJournalPinAnswer(question, answer);
    const record = { hash, question: String(question).trim(), answerHash, createdAt: Date.now() };
    await sset(JOURNAL_PIN_STORAGE_KEY, record);
    setJournalPinHash(hash); setJournalPinQuestion(record.question); setJournalPinAnswerHash(answerHash);
    setJournalPinSet(true); setJournalUnlocked(true);
    await syncMemberData({ journal_pin_hash: hash, journal_pin_question: record.question, journal_pin_answer_hash: answerHash });
  }, [syncMemberData]);

  const clearJournalPin = useCallback(async () => {
    try { localStorage.removeItem(JOURNAL_PIN_STORAGE_KEY); } catch {}
    setJournalPinSet(false); setJournalPinHash(null); setJournalPinQuestion(""); setJournalPinAnswerHash(null); setJournalUnlocked(false);
    await syncMemberData({ journal_pin_hash: null, journal_pin_question: null, journal_pin_answer_hash: null });
  }, [syncMemberData]);

  const restoreDefaultSettings = useCallback(() => {
    setTextScale(1); setReduceMotion(false); setResponseSpeed("normal"); setAutoIntroVoiceOn(true); setAutoReplyVoiceOn(true); __autoIntroVoiceOn = true; __autoReplyVoiceOn = true;
    setEmotionAwareSupportOn(false);
    sset("rh_text_scale", 1); sset("rh_reduce_motion", false); sset("rh_response_speed", "normal"); sset("rh_auto_intro_voice", true); sset("rh_auto_reply_voice", true); sset("rh_emotion_aware_support", false);
    saveUiLanguage(DEFAULT_UI_LANGUAGE);
  }, [saveUiLanguage]);

  useEffect(() => {
    const lockWhenHidden = () => {
      if (document.visibilityState === "hidden") setJournalUnlocked(false);
    };
    document.addEventListener("visibilitychange", lockWhenHidden);
    return () => document.removeEventListener("visibilitychange", lockWhenHidden);
  }, []);

  useEffect(() => {
    const updateStandaloneState = () => {
      setIsStandalone(Boolean(window.matchMedia?.("(display-mode: standalone)").matches || window.navigator.standalone));
    };
    const saveInstallPrompt = (event) => {
      event.preventDefault();
      setInstallPromptEvent(event);
    };
    updateStandaloneState();
    window.addEventListener("beforeinstallprompt", saveInstallPrompt);
    window.addEventListener("appinstalled", updateStandaloneState);
    return () => {
      window.removeEventListener("beforeinstallprompt", saveInstallPrompt);
      window.removeEventListener("appinstalled", updateStandaloneState);
    };
  }, []);

  const promptAppInstall = useCallback(async () => {
    if (!installPromptEvent) return null;
    await installPromptEvent.prompt();
    const result = await installPromptEvent.userChoice;
    setInstallPromptEvent(null);
    if (result?.outcome === "accepted") setIsStandalone(true);
    return result?.outcome || null;
  }, [installPromptEvent]);

  // Wipes only what's cached on THIS device — not the account's real data on the
  // server. Runs on every sign-out (including session expiry / signing out in
  // another tab) so a second person on a shared device never sees the previous
  // person's profile, journal, plan, or chats before their own data loads in.
  const clearLocalDeviceCache = (accountId = sessionRef.current?.user?.id) => {
    // Preserve the wrapped vault metadata. It contains no plaintext and is
    // required to unlock encrypted data after the next login. Migrate the old
    // unscoped key before clearing it, so legacy accounts are not stranded.
    try {
      const legacyMeta = localStorage.getItem("rh_vault_meta");
      if (accountId && legacyMeta) localStorage.setItem(vaultMetaStorageKey(accountId), legacyMeta);
      if (accountId) localStorage.removeItem("rh_vault_meta");
    } catch {}
    for (const k of ["rh_profile", "rh_answers", "rh_plan", "rh_progress", "rh_journal", "rh_chats", "rh_memories", "rh_memory_on", JOURNAL_PIN_STORAGE_KEY]) {
      try {
        localStorage.removeItem(k);
        if (accountId) localStorage.removeItem(accountStorageKey(k, accountId));
      } catch {}
    }
    try {
      sessionStorage.removeItem(LAST_SCREEN_STORAGE_KEY(accountId));
      sessionStorage.removeItem(LAST_SCREEN_STORAGE_KEY());
    } catch {}
    routeHydratedRef.current = false;
    setProfile(null); setAnswers({}); setPlan(null); setProgress({});
    setJournal([]); setChats({}); chatsRef.current = {};
    setMemories(emptyGuideMemoryState()); memoriesRef.current = emptyGuideMemoryState();
    setVaultMeta(null); setVaultKey(null); vaultKeyRef.current = null; vaultRawKeyRef.current = null;
    setUserPublicKey(null); userPublicKeyRef.current = null; setUserPrivateKey(null); userPrivateKeyRef.current = null;
    setJournalPinSet(false); setJournalUnlocked(false);
  };

  const resetAll = async () => {
    const accountId = sessionRef.current?.user?.id;
    clearLocalDeviceCache(accountId);
    setOnbFromSignup(false); setPlanSignupLanding(false); setOnbMode("full"); setOnbReturn("hub");
    histRef.current = [];
    if (authEnabled && supabase && sessionRef.current) {
      const uid = sessionRef.current.user.id;
      try { await supabase.from("chat_history").delete().eq("user_id", uid); } catch {}
      try { await supabase.from("guide_memory").delete().eq("user_id", uid); } catch {}
      try { await supabase.from("coordinator_messages").delete().eq("user_id", uid); } catch {}
      try { await supabase.from("bug_reports").delete().eq("user_id", uid); } catch {}
      try { await supabase.from("game_progress").delete().eq("user_id", uid); } catch {}
      try { await supabase.from("push_subscriptions").delete().eq("user_id", uid); } catch {}
      try {
        const { data: files } = await supabase.storage.from("bug-screenshots").list(uid, { limit: 1000 });
        const paths = (files || []).map((f) => `${uid}/${f.name}`);
        if (paths.length) await supabase.storage.from("bug-screenshots").remove(paths);
      } catch {}
      try {
        // Reset the user's encrypted content, but retain encryption_meta so the
        // same privacy vault remains unlockable after the reset.
        await supabase.from("member_data").update({ profile: null, answers: null, plan: null, progress: {}, journal: [], updated_at: new Date().toISOString() }).eq("user_id", uid);
      } catch {}
      try {
        // Profile details live in their own public profile row, separate from
        // member_data. Clear the editable identity fields but keep the account
        // row and email association intact.
        await supabase.from("profiles").update({ preferred_name: "", pronouns: "", bio: "", avatar: "", updated_at: new Date().toISOString() }).eq("id", uid);
      } catch {}
      try {
        await supabase.from("private_contact").delete().eq("id", uid);
      } catch {}
    }
    setScreen("welcome");
  };

  // When signed in, load the guides' remembered conversations from the account.
  // Rebuilt fresh from what THIS account actually has — never merged onto
  // whatever was sitting in local state, so a previous person's cached chats
  // on a shared device can't survive into someone else's signed-in session.
  useEffect(() => {
    (async () => {
      // Vault users decrypt the rows; plain authenticated users store/read the
      // same rows as ordinary JSON. Both modes must load chat history after a
      // reload, otherwise the initial empty state can replace the visible chat.
      if (!authEnabled || !supabase || !session || !["unlocked", "plain"].includes(vaultStatus)) return;
      try {
        const { data } = await supabase.from("chat_history")
          .select("character,messages").eq("user_id", session.user.id);
        const fresh = {};
        const legacyChats = [];
        for (const row of data || []) {
          try {
            fresh[row.character] = vaultKeyRef.current
              ? await decryptJson(row.messages, vaultKeyRef.current, `chat_history.${row.character}`)
              : (Array.isArray(row.messages) ? row.messages : []);
          }
          catch { if (Array.isArray(row.messages)) { fresh[row.character] = row.messages; legacyChats.push([row.character, row.messages]); } else fresh[row.character] = []; }
        }
        // Only encrypted-vault rows that predate encryption need migration.
        for (const [character, messages] of legacyChats) if (vaultKeyRef.current) void saveCharChat(character, messages);
        chatsRef.current = fresh;
        setChats(fresh);
      } catch {}
      // Load long-term "about me" memory + on/off setting
      try {
        const { data } = await supabase.from("guide_memory")
          .select("memories,enabled").eq("user_id", session.user.id).single();
        let list = []; let legacyMemory = false;
        try { list = await decryptJson(data?.memories, vaultKeyRef.current, "guide_memory.memories"); }
        catch {
          // Plain authenticated accounts store the versioned object directly;
          // older rows may still contain a legacy flat array.
          if (data?.memories && typeof data.memories === "object") {
            list = data.memories;
            legacyMemory = Array.isArray(data.memories);
          }
        }
        if (!Array.isArray(list) && !(list && list.version === GUIDE_MEMORY_VERSION)) list = [];
        const normalizedMemory = normalizeGuideMemoryState(list);
        if (legacyMemory) void saveMemories(normalizedMemory);
        setMemories(normalizedMemory); memoriesRef.current = normalizedMemory;
        const on = data ? data.enabled !== false : true;
        setMemoryOn(on); memoryOnRef.current = on;
      } catch {}
      // Load profile/answers/plan/progress/journal from the account — this is
      // what actually makes "onboarding already done" and journal/plan follow
      // the person between devices, instead of only ever living in one browser.
      try {
        const { data } = await supabase.from("member_data")
          .select("profile,answers,plan,progress,journal,journal_pin_hash").eq("user_id", session.user.id).single();
        if (data) {
          // Account has real data — it wins over whatever's cached on this device.
          const cloud = {}; const legacyCloud = {};
          for (const field of ["profile", "answers", "plan", "progress", "journal"]) {
            if (data[field] == null) continue;
            try { cloud[field] = await decryptJson(data[field], vaultKeyRef.current, `member_data.${field}`); }
            catch { if (!isEncrypted(data[field])) { cloud[field] = data[field]; legacyCloud[field] = data[field]; } else cloud[field] = null; }
          }
          if (Object.keys(legacyCloud).length) void syncMemberData(legacyCloud);
          if (cloud.profile) setProfile(cloud.profile);
          if (cloud.answers) setAnswers(cloud.answers);
          if (cloud.plan) setPlan(cloud.plan);
          if (cloud.progress) setProgress(cloud.progress);
          if (Array.isArray(cloud.journal)) setJournal(cloud.journal);
          if (data.journal_pin_hash) {
            await sset(JOURNAL_PIN_STORAGE_KEY, { hash: data.journal_pin_hash, createdAt: Date.now(), accountSynced: true });
            setJournalPinSet(true); setJournalUnlocked(false);
          }
          if (cloud.profile?.onboardingComplete) setScreen((s) => (s === "welcome" ? "hub" : s));
        } else {
          // No account row yet — either a brand-new member, or someone who used
          // the app before this was built and only has local data. If there's
          // local data sitting on this device, push it up once so it's not lost.
          const [lp, la, lpl, lpr, lj] = await Promise.all([
            secureLocalGet("rh_profile"), secureLocalGet("rh_answers"), secureLocalGet("rh_plan"), secureLocalGet("rh_progress"), secureLocalGet("rh_journal"),
          ]);
          if (lp || la || lpl || lpr || (lj && lj.length)) {
            await syncMemberData({ profile: lp || null, answers: la || null, plan: lpl || null, progress: lpr || {}, journal: lj || [] });
            for (const key of ["rh_profile", "rh_answers", "rh_plan", "rh_progress", "rh_journal"]) {
              try { localStorage.removeItem(key); } catch {}
            }
          }
        }
      } catch {}
    })();
  }, [session, vaultStatus, secureLocalGet, secureLocalSet, syncMemberData]);

  const histRef = useRef([]);
  const planOriginRef = useRef(false);
  const go = (s, ch) => {
    if (screen !== s) {
      histRef.current.push({ screen, char: activeChar, teamProfile: activeTeamProfile });
      if (histRef.current.length > 30) histRef.current.shift();
    }
    __backDestinationLabel = screenBackLabel(screen);
    if (ch) setActiveChar(ch);
    if (s === "teamProfile" && ch) setActiveTeamProfile(ch);
    setScreen(s);
  };
  const openProgram = () => {
    // The first plan welcome starts from ProgramPage's effect, which is after
    // the navigation tap. Prime iOS/Android audio and warm Carlos's exact
    // welcome while this tap still counts as a user gesture. The page effect
    // reuses the pending request/cache rather than issuing a duplicate call.
    if (voiceOn && __autoIntroVoiceOn) {
      try { primeAudio(); } catch {}
      try {
        const welcome = spokenIntro("plan", PROGRAM_WELCOME_TEXT, speechLang);
        const firstWelcomeChunk = splitForTts(welcome, 260)[0] || welcome;
        fetchTtsUrl(firstWelcomeChunk, CHARS.carlos.voiceId, speechLang, CHARS.carlos.voiceGender).catch(() => {});
      } catch {}
    }
    go("program");
  };
  const back = () => {
    const prev = histRef.current.pop();
      if (prev) {
      __backDestinationLabel = screenBackLabel(histRef.current[histRef.current.length - 1]?.screen || "hub");
      if (prev.char) setActiveChar(prev.char);
      if (prev.teamProfile) setActiveTeamProfile(prev.teamProfile);
      setScreen(prev.screen);
    } else {
      __backDestinationLabel = "Home";
      setScreen("hub");
    }
  };
  const openToolkitFromPlan = () => {
    // This is a deliberate destination change, not a normal back step:
    // discard the completed-plan/onboarding history so Toolkit cannot loop back.
    histRef.current = [];
    planOriginRef.current = false;
    __backDestinationLabel = "Home";
    setToolkitInitial(null);
    setScreen("toolkit");
  };
  const openPlanDestination = (screenName, toolKey = null) => {
    planOriginRef.current = true;
    if (toolKey) setToolkitInitial(toolKey);
    go(screenName);
  };
  const returnToPlan = () => {
    planOriginRef.current = false;
    histRef.current = [];
    setToolkitInitial(null);
    __backDestinationLabel = "Your 8-Week Plan";
    setScreen("program");
  };
  const openHubFromPlan = () => {
    histRef.current = [];
    planOriginRef.current = false;
    setToolkitInitial(null);
    setPlanSignupLanding(false);
    setScreen("hub");
  };

  // Deep-linking from a tapped push notification, e.g. straight to the
  // Message Juan screen for a reply, instead of just opening to the Hub.
  const goRef = useRef(go);
  goRef.current = go;
  const DEEP_LINK_SCREENS = ["notifications", "coordinator", "admin", "adminIntakes", "adminMessages", "adminBugReports", "adminAppointments"];
  useEffect(() => {
    // Case 1: the app was already open in a background tab — the service
    // worker posts the target screen directly, no reload needed.
    if (!("serviceWorker" in navigator)) return;
    const onMsg = (e) => {
      if (e.data && e.data.type === "rh-deep-link" && DEEP_LINK_SCREENS.includes(e.data.target)) {
        goRef.current(e.data.target);
      }
    };
    navigator.serviceWorker.addEventListener("message", onMsg);
    return () => navigator.serviceWorker.removeEventListener("message", onMsg);
  }, []);
  useEffect(() => {
    // Case 2: a fresh launch (app was fully closed) — the notification opened
    // a URL with ?open=<screen> on it, read once we're actually signed in.
    if (!session) return;
    const target = new URLSearchParams(window.location.search).get("open");
    if (target && DEEP_LINK_SCREENS.includes(target)) {
      go(target);
      window.history.replaceState({}, "", window.location.pathname); // don't re-trigger on refresh
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session]);
  const tickToolTask = (k) => {
    const kw = { breathing: /breath/i, grounding: /ground|5-?4-?3-?2-?1/i, meditation: /meditat/i,
      affirmations: /affirmation|kind words/i, calm: /\bcalm\b/i, selfhelp: /self-?help|talk|video/i }[k];
    if (!kw || !plan || !Array.isArray(plan.weeks) || !saveProgress) return;
    for (const w of plan.weeks) for (const day of (w.days || [])) {
      const tasks = day.tasks || [];
      for (let ti = 0; ti < tasks.length; ti++) {
        const key = `w${w.n}d${day.d}t${ti}`;
        if (kw.test(String(tasks[ti])) && !(progress && progress[key])) { saveProgress({ ...progress, [key]: true }); return; }
      }
    }
  };
  const openTool = (k) => {
    setToolkitInitial(k);
    go("toolkit");
    tickToolTask(k);
  };

  const closePersistentMenu = useCallback(() => {
    setMenuOpen(false);
    setTimeout(() => menuTriggerRef.current?.focus(), 0);
  }, []);
  const shareApp = async () => {
    const url = typeof window !== "undefined" ? window.location.origin : "";
    const data = { title: "The Resilience Hub", text: "The Resilience Hub — you never have to walk it alone.", url };
    try {
      if (navigator.share) { await navigator.share(data); return; }
      await navigator.clipboard.writeText(url);
      setShareMsg("Link copied!"); setTimeout(() => setShareMsg(""), 2000);
    } catch { /* cancelled or blocked */ }
  };
  const requestCampfireChange = useCallback(async () => {
    if (!supabase || !session?.user?.id) throw new Error("Please sign in before contacting support.");
    const { error } = await supabase.from("coordinator_messages").insert({
      user_id: session.user.id,
      sender: "user",
      body: "Campfire selection change request: this member would like support to review whether their Campfire space can be changed.",
      recipient: "lisa",
      user_public_key_jwk: userPublicKey || null,
    });
    if (error) throw error;
    setMenuRefresh((key) => key + 1);
  }, [session, userPublicKey]);
  const unreadCount = useUnreadNotifications(showAuth ? session : null, menuRefresh);
  const unreadAdminMsgs = useUnreadAdminMessages(isAdmin, menuRefresh, session?.user?.email);
  const menuVisible = dataHydrated && consented && (!showAuth || Boolean(session)) && (vaultStatus === "unlocked" || vaultStatus === "plain");
  const menuButton = menuVisible ? (
    <button ref={menuTriggerRef} type="button" onClick={() => setMenuOpen(true)} aria-label="Open menu" aria-expanded={menuOpen} aria-controls="hub-main-menu"
      className="rh-menu-trigger" style={{ minHeight: 44, border: "1px solid rgba(46,133,120,0.30)", borderRadius: 15, padding: "0 13px", background: "linear-gradient(145deg, rgba(255,255,255,0.96), rgba(225,244,236,0.94))", color: T.greenDk, boxShadow: "0 7px 18px rgba(39,101,79,0.11), inset 0 1px 0 rgba(255,255,255,0.92)", cursor: "pointer", display: "inline-flex", alignItems: "center", gap: 7, fontSize: 13, fontWeight: 850 }}>
      <MenuIcon size={18} strokeWidth={2.5} /><span>Menu</span><ChevronDown size={14} strokeWidth={2.5} aria-hidden="true" />
    </button>
  ) : null;
  const menuContext = { button: menuButton };

  useEffect(() => {
    if (!authEnabled) return;
    let sub;
    const applyAdmin = (s) => setIsAdmin(Boolean(
      s && s.user && s.user.email && ADMIN_EMAILS.some((e) => normEmail(s.user.email) === normEmail(e))
    ));
    (async () => {
      try {
        const { data } = await supabase.auth.getSession();
        setSession(data.session || null);
        applyAdmin(data.session);
      } catch {}
      setAuthChecked(true);
      try {
        const r = supabase.auth.onAuthStateChange((_e, s) => {
          if (_e === "SIGNED_OUT") clearLocalDeviceCache();
          if (_e === "PASSWORD_RECOVERY") setPasswordRecovery(true);
          setSession(s || null);
          applyAdmin(s);
        });
        sub = r.data ? r.data.subscription : null;
      } catch {}
    })();
    return () => { try { sub && sub.unsubscribe(); } catch {} };
  }, []);

  const signOut = async () => { const accountId = sessionRef.current?.user?.id; try { await supabase.auth.signOut(); } catch {} clearLocalDeviceCache(accountId); setIsAdmin(false); setScreen("hub"); };
  const finishPasswordRecovery = async () => {
    try { await supabase.auth.signOut(); } catch {}
    setPasswordRecovery(false);
    try { window.history.replaceState({}, "", window.location.pathname); } catch {}
  };

  if (["/privacy", "/policies", "/legal"].includes(window.location.pathname)) return <LegalPoliciesPage />;

  return (
    <div ref={appRootRef} className={getUiLanguage(uiLanguage).rtl ? "rh-app-shell rh-app-rtl" : "rh-app-shell"} style={{ minHeight: "100vh", color: T.ink,
      background: "radial-gradient(110% 55% at 50% -10%, rgba(80,160,132,0.34), transparent 70%), radial-gradient(70% 42% at 8% 72%, rgba(215,232,199,0.28), transparent 72%), radial-gradient(70% 40% at 94% 82%, rgba(255,232,196,0.3), transparent 72%), linear-gradient(180deg, #06463f 0%, #0c5a4d 25%, #568a73 50%, #cbd9c4 74%, #f7f0df 100%)",
      backgroundAttachment: "fixed",
      fontFamily: "'Inter', 'Noto Sans Arabic', 'Noto Sans Devanagari', 'Noto Sans Bengali', 'Noto Sans Tamil', 'Noto Sans Malayalam', 'Noto Sans SC', 'Noto Sans TC', 'Segoe UI', system-ui, -apple-system, sans-serif" }}>
      <StyleTag />
      {reduceMotion && <style>{`*{animation:none!important;transition:none!important}`}</style>}
      <HubMenuContext.Provider value={menuContext}>
      <div style={{ maxWidth: 460, margin: "0 auto", padding: `0 16px ${screen === "chat" ? 180 : 132}px`, position: "relative", zIndex: 1, zoom: textScale }}>
        {authEnabled && !authChecked ? (
          <div style={{ paddingTop: 120, textAlign: "center", color: T.sub }}>Loading…</div>
        ) : screen === "teamProfile" ? (
          <PublicTeamProfile slug={activeTeamProfile} isAdmin={isAdmin} onBack={back} />
        ) : showAuth && passwordRecovery ? (
          <PasswordReset onComplete={finishPasswordRecovery} />
        ) : showAuth && !session ? (
          <Login stayLoggedIn={stayLoggedIn} onStayLoggedInChange={changeStayLoggedIn} uiLanguage={uiLanguage} onChangeUiLanguage={selectAuthLanguage} />
        ) : !ready ? (
          <div style={{ paddingTop: 120, textAlign: "center", color: T.sub }}>Warming up…</div>
        ) : !consented ? (
          <Consent onAgree={() => { sset("rh_consent", { agreedAt: Date.now() }); setConsented(true); }} />
        ) : vaultStatus !== "unlocked" && vaultStatus !== "plain" ? (
          <PrivacyVaultGate status={vaultStatus} onCreate={createPrivacyVault} onUnlock={unlockPrivacyVault} onStartFreshVault={startFreshVaultAfterLossConfirmation} deviceUnlockEnabled={deviceUnlockEnabled} onSetDeviceUnlock={setDeviceUnlockPreference} />
        ) : !dataHydrated ? (
          <div style={{ paddingTop: 120, textAlign: "center", color: T.sub }}>Warming up…</div>
        ) : screen === "welcome" ? (
          <Welcome
            voiceOn={voiceOn} setVoiceOn={setVoiceOn}
            onExplore={() => { saveProfile({ name: "friend", path: "testing", onboardingComplete: true }); go("hub"); }}
            onStart={() => { saveProfile({ name: "", path: "full", onboardingComplete: false }); go("planChoice"); }}
          />
        ) : screen === "intro" ? (
          <RexIntro voiceOn={voiceOn} speechLang={speechLang}
            onReady={() => { if (rexIntroReplay) { setRexIntroReplay(false); back(); } else go("planChoice"); }}
            onExit={rexIntroReplay ? () => { setRexIntroReplay(false); back(); } : null} />
        ) : screen === "rexTutorial" ? (
          <RexIntro voiceOn={voiceOn} speechLang={speechLang} standalone
            onReady={() => { histRef.current = []; __backDestinationLabel = "Home"; setScreen("hub"); }}
            onExit={() => { histRef.current = []; __backDestinationLabel = "Home"; setScreen("hub"); }} />
        ) : screen === "planChoice" ? (
          <PlanChoice voiceOn={voiceOn} speechLang={speechLang}
            onYes={() => { setOnbMode("full"); setOnbFromSignup(true); setOnbReturn("program"); saveProfile({ ...profile, planPath: "full" }); go("onboarding"); }}
            onNo={() => { setOnbMode("short"); setOnbFromSignup(true); setOnbReturn("hub"); saveProfile({ ...profile, planPath: "short" }); go("onboarding"); }} />
        ) : screen === "onboarding" ? (
          <Onboarding
            profile={profile} saveProfile={saveProfile} persistCampfireAccess={persistCampfireAccess}
            answers={answers} saveAnswers={saveAnswers}
            savePlan={savePlan} voiceOn={voiceOn} speechLang={speechLang}
            mode={onbMode}
            onBackToIntro={() => go("intro")}
            onSignOut={showAuth ? signOut : null}
            onHome={!onbFromSignup ? openHubFromPlan : null}
            onDone={(result) => { const landing = Boolean(result?.createdPlan && onbFromSignup); setPlanSignupLanding(landing); setOnbFromSignup(false); go(result?.createdPlan ? "program" : onbReturn); }}
          />
        ) : screen === "hub" ? (
          <ScreenErrorBoundary onHome={() => setScreen("hub")}>
          <Hub
            profile={profile} plan={plan} progress={progress} saveProgress={saveProgress}
            journalCount={journal.length} voiceOn={voiceOn} setVoiceOn={setVoiceOn}
            onOpenChat={(slug) => go("chat", slug)}
            onOpenRexTutorial={() => go("rexTutorial")}
            onOpenProgram={openProgram}
            onOpenJournal={() => go("journal")}
            onOpenGuides={() => go("guides")}
            onOpenMerch={() => go("merch")}
            onOpenCarlosLibrary={() => go("carlosLibrary")}
            onOpenGames={() => go("games")}
            onOpenToolkit={() => { setToolkitInitial(null); go("toolkit"); }}
            onOpenResources={() => go("resources")}
            onOpenIntake={() => go("intake")}
            onOpenVirtualSupport={() => go("virtualSupport")}
            onOpenCampfire={() => go("campfire")}
            onOpenChaptly={() => go("chaptly")}
            onOpenSupportUs={() => go("supportUs")}
            onOpenSafety={() => openTool("safety")}
            onOpenTestimonials={() => go("testimonials")}
            onOpenNotifications={() => go("notifications")}
            onOpenCoordinator={() => go("coordinator")}
            onOpenMensGroup={() => go("mensGroup")}
            onOpenMensShed={() => go("mensShed")}
            onOpenAdminMessages={() => go("adminMessages")}
            onOpenProgramInfo={() => go("programInfo")}
            onOpenSettings={() => go("settings")}
            onNotificationsChanged={() => setMenuRefresh((k) => k + 1)}
            onReset={resetAll}
            isAdmin={isAdmin}
            authEnabled={showAuth}
            guestMode={guestMode}
            onExitGuest={() => { clearLocalDeviceCache(); setGuestMode(false); }}
            onOpenAdmin={() => go("admin")}
            onOpenProfile={() => go("profile")}
            onSignOut={signOut}
            session={session}
            rexHistory={chats.rex || []}
            onSaveRexChat={(h) => saveCharChat("rex", h)}
            memories={memoryOn ? guideMemoryNotes(memories, "rex") : []}
            onConversation={(conversation) => refreshMemory("rex", conversation)}
            answers={answers}
            rexPersona={guidePrompts.rex ?? PERSONALITY_DEFAULTS.rex}
          />
          </ScreenErrorBoundary>
        ) : screen === "program" ? (
          <ProgramPage
            profile={profile} plan={plan} progress={progress} saveProgress={saveProgress}
            answers={answers} journalCount={journal.length} chats={chats}
            onSaveChat={saveCharChat} memories={memoryOn ? guideMemoryNotes(memories, "carlos") : []}
            onConversation={(conversation) => refreshMemory("carlos", conversation)} voiceOn={voiceOn} setVoiceOn={setVoiceOn} emotionAwareSupportOn={emotionAwareSupportOn}
            responseSpeed={responseSpeed} speechLang={speechLang} onOpenTool={(key) => openPlanDestination("toolkit", key === "toolkit" ? null : key)} onOpenGames={() => openPlanDestination("games")}
            persona={guidePrompts.carlos ?? PERSONALITY_DEFAULTS.carlos}
            onOpenChat={(slug) => go("chat", slug)}
            onOpenJournal={() => openPlanDestination("journal")}
             onStartPlan={(restartMode) => { savePlan(null); saveProgress({}); if (restartMode === "scratch") saveAnswers({}); setOnbMode("full"); setOnbFromSignup(false); setOnbReturn("program"); setPlanSignupLanding(false); go("onboarding"); }}
            onResetPlan={() => { savePlan(null); saveProgress({}); }}
            isSignupLanding={planSignupLanding}
            onBack={openHubFromPlan}
          />
        ) : screen === "guides" ? (
          <GuidesPage voiceOn={voiceOn} speechLang={speechLang} onOpenChat={(slug) => go("chat", slug)} onBack={back} />
        ) : screen === "merch" ? (
          <MerchPage onBack={back} />
        ) : screen === "carlosLibrary" ? (
          <CarlosLibraryPage onBack={back} />
        ) : screen === "games" ? (
          <GamesPage gameScores={gameScores} onScore={saveGameScore}
            getProgress={(g) => gameProgressRef.current[g] ?? null}
            onSaveProgress={saveGameProgress} onClearProgress={clearGameProgress}
            onBack={back} />
        ) : screen === "chat" ? (
          <Chat
            char={CHARS[activeChar]} profile={profile} answers={answers}
            history={chats[activeChar] || []}
            setHistory={(h) => saveCharChat(activeChar, h)}
            plan={plan} progress={progress} saveProgress={saveProgress}
            persona={guidePrompts[activeChar] ?? PERSONALITY_DEFAULTS[activeChar]}
            memories={memoryOn ? guideMemoryNotes(memories, activeChar) : []}
            onConversation={(conversation) => refreshMemory(activeChar, conversation)}
            voiceOn={voiceOn} setVoiceOn={setVoiceOn} emotionAwareSupportOn={emotionAwareSupportOn}
            responseSpeed={responseSpeed} speechLang={speechLang}
            onBack={back}
            onOpenTool={openTool}
            onReplayIntro={() => { setRexIntroReplay(true); go("intro"); }}
          />
                ) : screen === "journal" ? (
          journalPinSet && !journalUnlocked ? (
            <JournalPinGate journalPinHash={journalPinHash} onUnlock={() => setJournalUnlocked(true)} onBack={planOriginRef.current ? returnToPlan : back} />
          ) : (
            <Journal profile={profile} journal={journal} saveJournal={saveJournal} voiceOn={voiceOn}
              onBack={() => { setJournalUnlocked(false); planOriginRef.current ? returnToPlan() : back(); }} />
          )
        ) : screen === "toolkit" ? (
            <Toolkit voiceOn={voiceOn} speechLang={speechLang} initial={toolkitInitial} onUseTool={tickToolTask} onOpenJournal={() => { if (planOriginRef.current) openPlanDestination("journal"); else go("journal"); }} onOpenGames={() => go("games")} onBack={planOriginRef.current ? returnToPlan : back} onHome={planOriginRef.current ? returnToPlan : back} onHomeLabel={planOriginRef.current ? "Your 8-Week Plan" : screenBackLabel(histRef.current[histRef.current.length - 1]?.screen || "hub")} />
        ) : screen === "resources" ? (
            <ResourcesPage voiceOn={voiceOn} speechLang={speechLang} onOpenSafety={() => openTool("safety")} onOpenMensShed={() => go("mensShed")} onOpenProgramInfo={() => go("programInfo")} onOpenNeedleExchange={() => go("needleExchange")} onBack={back} />
        ) : screen === "needleExchange" ? (
          <NeedleExchangePage onBack={back} />
        ) : screen === "intake" ? (
          <ProgramIntake session={session} profile={profile} onBack={back} onReturnToProgram={() => { histRef.current = []; __backDestinationLabel = "Home"; setScreen("programInfo"); setTimeout(() => document.getElementById("program-join-the-program")?.scrollIntoView({ behavior: "smooth", block: "start" }), 80); }} />
        ) : screen === "virtualSupport" ? (
          <VirtualSupportPage onBack={back} />
        ) : screen === "campfire" ? (
          <CampfirePage onBack={back} campfireAccess={(() => {
            const answerAccess = answers?.campfire_access;
            const profileAccess = profile?.campfireAccess;
            const usable = (value) => value !== undefined && value !== null && String(value).trim() !== "";
            return usable(answerAccess) ? answerAccess : (usable(profileAccess) ? profileAccess : "");
          })()} voiceOn={voiceOn} speechLang={speechLang} />
        ) : screen === "chaptly" ? (
          <ChaptlyPage onBack={() => { histRef.current = []; __backDestinationLabel = "Home"; setScreen("hub"); }} />
        ) : screen === "supportUs" ? (
          <SupportUsPage onOpenMerch={() => go("merch")} onOpenCarlosLibrary={() => go("carlosLibrary")} onBack={back} />
        ) : screen === "adminIntakes" ? (
          isAdmin ? <AdminIntakes onBack={back} /> : <Admin isAdmin={isAdmin} guidePrompts={guidePrompts} onSaveGuidePrompt={saveGuidePrompt} onBack={back} />
        ) : screen === "admin" ? (
          <Admin isAdmin={isAdmin} guidePrompts={guidePrompts} onSaveGuidePrompt={saveGuidePrompt} onBack={back} onOpenMessages={() => go("adminMessages")} unreadAdminMsgs={unreadAdminMsgs} />
        ) : screen === "profile" ? (
          <Profile session={session} profile={profile} answers={answers} saveProfile={saveProfile} saveAnswers={saveAnswers} persistCampfireAccess={persistCampfireAccess} onRequestCampfireChange={requestCampfireChange} uiLanguage={uiLanguage} onChangeUiLanguage={saveUiLanguage} onReset={resetAll} onBack={back} />
        ) : screen === "notifications" ? (
          <Notifications session={session} onBack={back} />
        ) : screen === "coordinator" ? (
          <CoordinatorChat session={session} userPublicKey={userPublicKey} userPrivateKey={userPrivateKey} onBack={back} />
        ) : screen === "adminMessages" ? (
          isAdmin ? <AdminInbox onBack={back} adminEmail={session?.user?.email} /> : <Admin isAdmin={isAdmin} guidePrompts={guidePrompts} onSaveGuidePrompt={saveGuidePrompt} onBack={back} />
        ) : screen === "adminBugReports" ? (
          isAdmin ? <AdminBugReports onBack={back} /> : <Admin isAdmin={isAdmin} guidePrompts={guidePrompts} onSaveGuidePrompt={saveGuidePrompt} onBack={back} />
        ) : screen === "adminAppointments" ? (
          isAdmin ? <AdminAppointments onBack={back} /> : <Admin isAdmin={isAdmin} guidePrompts={guidePrompts} onSaveGuidePrompt={saveGuidePrompt} onBack={back} />
        ) : screen === "mensShed" ? (
          <MensShedPage onBack={back} />
        ) : screen === "mensGroup" ? (
          <MensGroup onBack={back} />
        ) : screen === "testimonials" ? (
          <TestimonialsPage session={session} profile={profile} isAdmin={isAdmin} onBack={back} />
        ) : screen === "programInfo" ? (
          <ProgramInfo voiceOn={voiceOn} speechLang={speechLang} onBack={back} onMessageJuan={() => go("coordinator")} onOpenIntake={() => go("intake")} onBookAppointment={() => go("bookAppointment")} />
        ) : screen === "bookAppointment" ? (
          <BookAppointment onBack={back} />
        ) : screen === "memory" ? (
          <MemoryManager memories={memories} memoryOn={memoryOn}
            onSave={(list, on) => saveMemories(list, on)} onBack={back} />
        ) : screen === "settings" ? (
              <Settings textScale={textScale} reduceMotion={reduceMotion} responseSpeed={responseSpeed} speechLang={speechLang} uiLanguage={uiLanguage} onChangeUiLanguage={saveUiLanguage} autoIntroVoice={autoIntroVoiceOn} autoReplyVoice={autoReplyVoiceOn} activityTrackingOn={activityTrackingOn} emotionAwareSupportOn={emotionAwareSupportOn}
              journalPinSet={journalPinSet} journalPinQuestion={journalPinQuestion} journalPinHash={journalPinHash} journalPinAnswerHash={journalPinAnswerHash} onSetJournalPin={setJournalPin} onClearJournalPin={clearJournalPin} deviceUnlockEnabled={deviceUnlockEnabled} onSetDeviceUnlock={setDeviceUnlockPreference}
            installPromptAvailable={Boolean(installPromptEvent)} isStandalone={isStandalone} onPromptInstall={promptAppInstall}
            session={session} authEnabled={showAuth} onSave={saveSettings} onRestoreDefaults={restoreDefaultSettings} onExportVaultRecovery={exportVaultRecoveryPackage} onBack={back} onOpenMemory={() => go("memory")}
             onOpenBugReport={() => go("bugReport")} onOpenFeedback={() => go("userFeedback")} />
        ) : screen === "bugReport" ? (
          <BugReport session={session} userPublicKey={userPublicKey} onBack={back} />
        ) : screen === "userFeedback" ? (
          <UserFeedback session={session} userPublicKey={userPublicKey} onBack={back} />
        ) : null}
        <AppAttributionCard onOpenProfile={(slug) => go("teamProfile", slug)} />
        <GlobalJumpToTop screen={screen} />
        <CrisisBar />
      </div>
      {shareMsg && (
        <div role="status" aria-live="polite" style={{ position: "fixed", bottom: 24, left: "50%", transform: "translateX(-50%)", zIndex: 280,
          background: T.ink, color: "#fff", borderRadius: 999, padding: "10px 18px", fontSize: 13.5, boxShadow: T.lift }}>{shareMsg}</div>
      )}
      <FrostedHubMenu open={menuOpen && menuVisible} onClose={closePersistentMenu} voiceOn={voiceOn} onToggleVoice={() => setVoiceOn((value) => !value)} authEnabled={showAuth} isAdmin={isAdmin} unreadCount={unreadCount} unreadAdminMsgs={unreadAdminMsgs} onOpenNotifications={() => go("notifications")} onOpenProfile={() => go("profile")} onOpenAdmin={() => go("admin")} onOpenSettings={() => go("settings")} onShare={shareApp} />
      </HubMenuContext.Provider>
    </div>
  );
}

/* ---------- shared bits ---------- */
const RICH_TEXT_TAGS = new Set(["B", "STRONG", "I", "EM", "U", "S", "STRIKE", "P", "BR", "DIV", "SPAN", "FONT", "UL", "OL", "LI", "BLOCKQUOTE"]);
const RICH_TEXT_COLORS = ["#173f36", "#28736f", "#b33a3a", "#8a5a16", "#397f9d", "#7a4b91"];
const RICH_TEXT_FONTS = ["Georgia", "Verdana", "Trebuchet MS", "Courier New"];
const RICH_TEXT_SIZES = [{ label: "Small", value: "2" }, { label: "Normal", value: "3" }, { label: "Large", value: "5" }, { label: "Huge", value: "7" }];
const RICH_TEXT_EMOJIS = ["🙂", "💚", "🌿", "⭐", "🔥", "🙌", "❤️"];
function sanitizeRichText(value) {
  if (!value) return "";
  if (typeof window === "undefined" || !window.DOMParser) return String(value);
  const doc = new DOMParser().parseFromString(String(value), "text/html");
  const clean = (node) => {
    [...node.children].forEach((child) => {
      if (!RICH_TEXT_TAGS.has(child.tagName)) { child.replaceWith(...child.childNodes); return; }
      [...child.attributes].forEach((attribute) => {
        const allowed = attribute.name === "style" || (child.tagName === "FONT" && ["face", "size", "color"].includes(attribute.name));
        if (!allowed) child.removeAttribute(attribute.name);
      });
      if (child.hasAttribute("style")) {
        const safeStyle = child.getAttribute("style").split(";").map((part) => part.trim()).filter((part) => /^(color|font-family|font-size)\s*:\s*(#[0-9a-f]{3,8}|[a-z\s-]+|\d+(?:\.\d+)?(?:px|rem|em|pt|%))$/i.test(part)).join("; ");
        safeStyle ? child.setAttribute("style", safeStyle) : child.removeAttribute("style");
      }
      clean(child);
    });
  };
  clean(doc.body);
  return doc.body.innerHTML;
}
function RichTextView({ value, className = "" }) {
  const html = sanitizeRichText(value);
  return <div className={className} style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }} dangerouslySetInnerHTML={{ __html: html }} />;
}
function RichTextEditor({ value, onChange, label, placeholder }) {
  const editorRef = useRef(null);
  const [focused, setFocused] = useState(false);
  useEffect(() => {
    if (!editorRef.current || focused) return;
    const next = sanitizeRichText(value || "");
    if (editorRef.current.innerHTML !== next) editorRef.current.innerHTML = next;
  }, [value, focused]);
  const run = (command, commandValue = null) => {
    editorRef.current?.focus();
    try { document.execCommand(command, false, commandValue); } catch {}
    onChange(sanitizeRichText(editorRef.current?.innerHTML || ""));
  };
  const insertEmoji = (emoji) => {
    editorRef.current?.focus();
    try { document.execCommand("insertText", false, emoji); } catch {}
    onChange(sanitizeRichText(editorRef.current?.innerHTML || ""));
  };
  const buttonStyle = { minWidth: 34, minHeight: 34, border: `1px solid ${T.line}`, borderRadius: 9, background: T.card, color: T.greenDk, fontWeight: 800, cursor: "pointer", padding: "5px 7px" };
  return (
    <div style={{ marginBottom: 12 }}>
      <div style={fieldLabel}>{label}</div>
      <div role="toolbar" aria-label={`${label} formatting`} onMouseDown={(event) => { if (event.target.closest("button")) event.preventDefault(); }} style={{ display: "flex", flexWrap: "wrap", gap: 5, alignItems: "center", padding: 7, border: `1px solid ${T.line}`, borderBottom: 0, borderRadius: "12px 12px 0 0", background: "#f6faf7" }}>
        <button type="button" aria-label="Bold" title="Bold" onClick={() => run("bold")} style={{ ...buttonStyle, fontWeight: 900 }}>B</button>
        <button type="button" aria-label="Italic" title="Italic" onClick={() => run("italic")} style={{ ...buttonStyle, fontStyle: "italic" }}>I</button>
        <button type="button" aria-label="Underline" title="Underline" onClick={() => run("underline")} style={{ ...buttonStyle, textDecoration: "underline" }}>U</button>
        <button type="button" aria-label="Strikethrough" title="Strikethrough" onClick={() => run("strikeThrough")} style={{ ...buttonStyle, textDecoration: "line-through" }}>S</button>
        <select aria-label="Font" defaultValue="" onChange={(event) => { if (event.target.value) run("fontName", event.target.value); event.target.value = ""; }} style={{ ...inputStyle, width: 118, minHeight: 34, padding: "5px 7px" }}><option value="">Font</option>{RICH_TEXT_FONTS.map((font) => <option key={font} value={font}>{font}</option>)}</select>
        <select aria-label="Text size" defaultValue="" onChange={(event) => { if (event.target.value) run("fontSize", event.target.value); event.target.value = ""; }} style={{ ...inputStyle, width: 86, minHeight: 34, padding: "5px 7px" }}><option value="">Size</option>{RICH_TEXT_SIZES.map((size) => <option key={size.value} value={size.value}>{size.label}</option>)}</select>
        <label title="Text colour" aria-label="Text colour" style={{ ...buttonStyle, display: "inline-flex", alignItems: "center", gap: 4, padding: "5px 8px" }}>A <input type="color" defaultValue="#173f36" onChange={(event) => run("foreColor", event.target.value)} style={{ width: 20, height: 20, padding: 0, border: 0, cursor: "pointer" }} /></label>
        <select aria-label="Insert emoji" defaultValue="" onChange={(event) => { if (event.target.value) insertEmoji(event.target.value); event.target.value = ""; }} style={{ ...inputStyle, width: 92, minHeight: 34, padding: "5px 7px" }}><option value="">Emoji</option>{RICH_TEXT_EMOJIS.map((emoji) => <option key={emoji} value={emoji}>{emoji}</option>)}</select>
      </div>
      <div ref={editorRef} contentEditable suppressContentEditableWarning role="textbox" aria-multiline="true" aria-label={label} data-placeholder={placeholder} onFocus={() => setFocused(true)} onBlur={() => { setFocused(false); onChange(sanitizeRichText(editorRef.current?.innerHTML || "")); }} onInput={() => onChange(sanitizeRichText(editorRef.current?.innerHTML || ""))} style={{ ...inputStyle, borderRadius: "0 0 12px 12px", minHeight: 105, whiteSpace: "pre-wrap", lineHeight: 1.55, outline: "none" }} />
      <div style={{ color: T.sub, fontSize: 11, marginTop: 5 }}>Enter creates a new paragraph. Select text, then choose a format.</div>
    </div>
  );
}
function AppAttributionCard({ onOpenProfile }) {
  return (
    <div role="contentinfo" style={{ margin: "24px 0 8px", padding: "13px 14px", borderRadius: 16, border: "1px solid rgba(220,236,226,0.92)", background: "rgba(255,255,255,0.78)", boxShadow: "0 6px 16px rgba(47,97,72,0.08)", textAlign: "center", color: T.sub, fontSize: 11.5, lineHeight: 1.45 }}>
      The Resilience Hub App <br></br>Designed and Developed by{" "}
      <button type="button" onClick={() => onOpenProfile?.("lisa-boyd")} style={{ border: 0, padding: 0, background: "none", color: T.greenDk, textDecoration: "underline", font: "inherit", fontWeight: 800, cursor: "pointer" }}>Lisa Boyd</button>{" "}&amp;{" "}
      <button type="button" onClick={() => onOpenProfile?.("juan-carroso")} style={{ border: 0, padding: 0, background: "none", color: T.greenDk, textDecoration: "underline", font: "inherit", fontWeight: 800, cursor: "pointer" }}>Juan Carroso</button>
    </div>
  );
}
function PublicTeamProfile({ slug, isAdmin, onBack }) {
  const fallback = slug === "juan-carroso"
    ? { name: "Juan Carroso", role: "Founder & Program Coordinator", bio: "", avatar: "" }
    : { name: "Lisa Boyd", role: "Co-founder & lead developer", bio: "", avatar: "" };
  const [person, setPerson] = useState(fallback);
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const { data } = await supabase.from("team_profiles").select("name,role,bio,avatar").eq("slug", slug).single();
        if (!cancelled && data) setPerson({ ...fallback, ...data });
      } catch {}
      if (!cancelled) setLoading(false);
    })();
    return () => { cancelled = true; };
  }, [slug]);
  return (
    <>
      <Brand right={<BackBtn onBack={onBack} />} />
      <div style={{ background: "linear-gradient(135deg, #e8f7f3 0%, #fff 60%, #fff4e5 100%)", borderRadius: 24, padding: 20, marginTop: 10, boxShadow: T.soft, border: `1px solid ${T.line}`, textAlign: "center" }}>
        <div style={{ width: 112, height: 112, margin: "0 auto 14px", borderRadius: "50%", overflow: "hidden", background: "#e9f5ee", display: "grid", placeItems: "center", color: T.greenDk, fontWeight: 850, fontSize: 42, border: "4px solid rgba(255,255,255,0.9)", boxShadow: "0 8px 20px rgba(47,97,72,0.14)" }}>
          {person.avatar ? <img src={person.avatar} alt={`${person.name} profile`} style={{ width: "100%", height: "100%", objectFit: "cover" }} /> : person.name.charAt(0)}
        </div>
        <div style={{ color: T.greenDk, fontSize: 10.5, fontWeight: 900, letterSpacing: 1, textTransform: "uppercase" }}>The Resilience Hub team</div>
        <h1 style={{ margin: "6px 0 2px", color: T.ink, fontSize: 25 }}>{person.name}</h1>
        <div style={{ color: T.sub, fontSize: 13 }}>{person.role || ""}</div>
        <div style={{ marginTop: 18, textAlign: "left", background: "rgba(255,255,255,0.78)", borderRadius: 16, padding: 15, color: T.ink, fontSize: 14, lineHeight: 1.55 }}>
          {person.bio ? <RichTextView value={person.bio} /> : <span style={{ color: T.sub, fontStyle: "italic" }}>This profile is being updated.</span>}
        </div>
        {loading && <div style={{ marginTop: 10, color: T.sub, fontSize: 11.5 }}>Loading latest profile details…</div>}
        {isAdmin && <div style={{ marginTop: 14, color: T.sub, fontSize: 11.5 }}>You can edit this public profile from Admin → Public team profiles.</div>}
      </div>
    </>
  );
}
function AdminTeamProfiles({ onBack }) {
  const defaults = {
    "lisa-boyd": { slug: "lisa-boyd", name: "Lisa Boyd", role: "Co-founder & lead developer", bio: "", avatar: "" },
    "juan-carroso": { slug: "juan-carroso", name: "Juan Carroso", role: "Founder & Program Coordinator", bio: "", avatar: "" },
  };
  const [rows, setRows] = useState(defaults);
  const [status, setStatus] = useState("");
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    (async () => {
      try {
        const { data } = await supabase.from("team_profiles").select("slug,name,role,bio,avatar").order("slug", { ascending: true });
        (data || []).forEach((row) => { if (defaults[row.slug]) setRows((prev) => ({ ...prev, [row.slug]: { ...prev[row.slug], ...row } })); });
      } catch { setStatus("Couldn’t load the public profiles. Check the Supabase setup."); }
      setLoading(false);
    })();
  }, []);
  const update = (slug, patch) => setRows((prev) => ({ ...prev, [slug]: { ...prev[slug], ...patch } }));
  const pickPhoto = (slug, event) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    resizeImage(file, 512, (dataUrl) => update(slug, { avatar: dataUrl }));
  };
  const save = async () => {
    setStatus("Saving…");
    try {
      const payload = Object.values(rows).map(({ slug, name, role, bio, avatar }) => ({ slug, name: name.trim(), role: role.trim(), bio: bio.trim(), avatar: avatar || "", updated_at: new Date().toISOString() }));
      const { error } = await supabase.from("team_profiles").upsert(payload, { onConflict: "slug" });
      if (error) throw error;
      setStatus("Public profiles saved.");
    } catch (error) { setStatus(error?.message || "Couldn’t save the public profiles."); }
  };
  return (
    <>
      <Brand right={<BackBtn onBack={onBack} label="Admin" />} />
      <SectionTitle>Public team profiles</SectionTitle>
      <p style={{ color: T.sub, fontSize: 13, lineHeight: 1.5, margin: "0 2px 12px" }}>Only these approved fields are visible to other members: name, role, bio, and profile picture. You can include pronouns in the bio if you wish. Private member details are not used here.</p>
      {Object.values(rows).map((row) => (
        <div key={row.slug} style={{ background: T.card, borderRadius: 20, padding: 16, boxShadow: T.soft, marginBottom: 12 }}>
          <div style={{ display: "flex", gap: 13, alignItems: "center", marginBottom: 13 }}>
            <div style={{ width: 70, height: 70, borderRadius: "50%", overflow: "hidden", background: "#e9f5ee", display: "grid", placeItems: "center", color: T.greenDk, fontWeight: 850, fontSize: 26, flexShrink: 0 }}>{row.avatar ? <img src={row.avatar} alt="" style={{ width: "100%", height: "100%", objectFit: "cover" }} /> : row.name.charAt(0)}</div>
            <div><div style={{ fontWeight: 850, fontSize: 17 }}>{row.name}</div><div style={{ color: T.sub, fontSize: 12.5 }}>Public profile</div><label style={{ display: "inline-flex", marginTop: 7, border: `1px solid ${T.line}`, borderRadius: 999, padding: "7px 10px", color: T.greenDk, fontSize: 11.5, fontWeight: 750, cursor: "pointer" }}><input type="file" accept="image/*" onChange={(event) => pickPhoto(row.slug, event)} style={{ display: "none" }} />{row.avatar ? "Change profile picture" : "Upload profile picture"}</label>{row.avatar && <button type="button" onClick={() => update(row.slug, { avatar: "" })} style={{ marginLeft: 8, border: 0, background: "none", color: T.sub, fontSize: 11.5, cursor: "pointer" }}>Remove</button>}</div>
          </div>
          <ProfileField label="Name" value={row.name} onChange={(value) => update(row.slug, { name: value })} />
          <ProfileField label="Role" value={row.role} onChange={(value) => update(row.slug, { role: value })} placeholder="e.g. Founder & Program Coordinator" />
          <RichTextEditor label="Bio" value={row.bio} onChange={(value) => update(row.slug, { bio: value })} placeholder="Write the short bio members should see…" />
        </div>
      ))}
      <Btn onClick={save} disabled={loading}>{loading ? "Loading…" : "Save public profiles"}</Btn>
      {status && <div role="status" aria-live="polite" style={{ color: T.sub, fontSize: 12.5, textAlign: "center", marginTop: 10 }}>{status}</div>}
    </>
  );
}
function StyleTag() {
  return (
    <style>{`
      @import url('https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800&display=swap');
      @keyframes rh-float { 0%,100%{transform:translateY(0)} 50%{transform:translateY(-8px)} }
      @keyframes rh-glow { 0%,100%{box-shadow:0 0 0 0 rgba(55,160,101,0)} 50%{box-shadow:0 0 0 8px rgba(55,160,101,0.10)} }
      @keyframes rh-in { from{opacity:0;transform:translateY(8px)} to{opacity:1;transform:none} }
      @keyframes rh-slide { 0%{transform:translateX(-100%)} 100%{transform:translateX(300%)} }
      @keyframes rh-menu-in { from{opacity:0;transform:translateX(18px) scale(.985)} to{opacity:1;transform:translateX(0) scale(1)} }
      .rh-in{animation:rh-in .4s ease both}
      .rh-frosted-menu{animation:rh-menu-in .24s cubic-bezier(.2,.8,.2,1) both}
      .rh-menu-trigger{position:relative;overflow:hidden;isolation:isolate;transition:transform .18s ease,box-shadow .18s ease,background .18s ease}
      .rh-menu-trigger::before{content:"";position:absolute;inset:0 24% 0 -30%;background:linear-gradient(105deg,transparent,rgba(255,255,255,.72),transparent);transform:translateX(-120%);transition:transform .55s ease;z-index:-1}
      .rh-menu-trigger:hover::before{transform:translateX(390%)}
      .rh-menu-trigger:focus-visible{outline:3px solid rgba(46,133,120,.38);outline-offset:3px}
      .rh-frosted-menu::before{content:"";display:block;height:4px;border-radius:999px;background:linear-gradient(90deg,#2e8578 0%,#74b89a 52%,#e9bd72 100%);opacity:.9;margin:-3px 5px 15px;box-shadow:0 2px 8px rgba(46,133,120,.18)}
      *{box-sizing:border-box}
      body{-webkit-font-smoothing:antialiased;text-rendering:optimizeLegibility;letter-spacing:0.1px}
      button{font-family:inherit}
      button:focus-visible,a:focus-visible{outline:3px solid rgba(77,159,104,0.38);outline-offset:3px}
      /* very soft leaf-green texture — adds life without any harsh flashes */
      body::before{content:"";position:fixed;inset:0;pointer-events:none;z-index:0;opacity:0.42;
        background-image:radial-gradient(rgba(77,159,104,0.07) 1px, transparent 1px);background-size:24px 24px}
      @media (prefers-reduced-motion: no-preference){ button:hover,a:hover{transform:translateY(-1px)} }
      @media (prefers-reduced-motion: reduce){ .rh-float,.rh-in,.rh-frosted-menu,button:hover,a:hover{animation:none!important;transform:none!important} }
      /* Keep the Hub’s navigation cards generous and visually consistent. */
      .rh-hub-card-stack > button,.rh-hub-card-stack > a{height:108px;min-height:108px;overflow:hidden}
      .rh-guide-chat{width:100%;max-width:760px;margin:0 auto;padding-bottom:calc(170px + env(safe-area-inset-bottom))}
      .rh-guide-chat-header{display:flex;align-items:center;gap:12px;position:sticky;top:6px;z-index:20;padding:10px 12px;border:1px solid rgba(220,236,226,.95);border-radius:22px;background:rgba(255,255,255,.88);backdrop-filter:blur(18px);box-shadow:0 10px 26px rgba(47,97,72,.08)}
      .rh-guide-chat-avatar{width:48px;height:48px;border-radius:16px;overflow:hidden;flex:0 0 auto;background:#fff;box-shadow:0 4px 12px rgba(47,97,72,.12)}
      .rh-guide-chat-messages{background:rgba(255,255,255,.42);border:1px solid rgba(220,236,226,.82);border-radius:26px;padding:18px 14px;scroll-padding-bottom:24px;justify-content:flex-end;height:auto;max-height:none;overflow:visible;flex:none!important;min-height:280px}
      .rh-guide-chat-disclosure{display:flex;align-items:flex-start;gap:9px;margin:12px 2px 4px;padding:9px 11px;border:1px solid rgba(220,236,226,.8);border-radius:14px;background:rgba(238,246,241,.72);color:${T.sub};font-size:11.5px;line-height:1.45}
      .rh-guide-chat-bubble{max-width:min(82%,620px);padding:12px 15px;border-radius:20px;font-size:15px;line-height:1.52;white-space:pre-wrap;box-shadow:0 5px 16px rgba(47,97,72,.07)}
      .rh-guide-chat-bubble[data-role="assistant"]{border:1px solid rgba(220,236,226,.9);border-bottom-left-radius:7px;background:rgba(255,255,255,.96)}
      .rh-guide-chat-bubble[data-role="user"]{border-bottom-right-radius:7px;background:linear-gradient(135deg,#2e8578,#4d9f68);color:#fff}
      .rh-guide-chat-composer{position:static;width:100%;transform:none;margin:64px auto 0;padding:8px;border:1px solid rgba(220,236,226,.98);border-radius:25px;background:rgba(255,255,255,.94);backdrop-filter:blur(18px);-webkit-backdrop-filter:blur(18px);box-shadow:0 14px 32px rgba(47,97,72,.16);isolation:isolate}
      .rh-guide-chat-composer-row{display:flex;align-items:flex-end;gap:7px}
      .rh-guide-chat-support{margin-top:48px!important;border-radius:18px!important;background:rgba(255,253,247,.96)!important;box-shadow:0 10px 24px rgba(47,97,72,.12)!important}
      .rh-guide-chat-input{min-width:0;flex:1;border:0!important;background:transparent!important;box-shadow:none!important;padding:11px 6px!important}
      .rh-guide-chat-input:focus{outline:none}
      .rh-guide-chat-tool{width:42px;height:42px;border-radius:50%;border:1px solid ${T.line};background:#f7fbf8;color:${T.ink};display:grid;place-items:center;cursor:pointer;flex:0 0 auto}
      .rh-guide-chat-send{width:44px;height:44px;border-radius:50%;border:0;background:linear-gradient(145deg,#2e8578,#4d9f68);color:#fff;display:grid;place-items:center;cursor:pointer;flex:0 0 auto;box-shadow:0 6px 14px rgba(46,133,120,.24)}
      .rh-guide-chat-send:disabled{opacity:.42;cursor:default;box-shadow:none}
      @media (max-width:560px){.rh-guide-chat{padding-left:0;padding-right:0}.rh-guide-chat-header{top:2px;border-radius:18px}.rh-guide-chat-messages{border-radius:22px;padding:14px 8px;min-height:260px}.rh-guide-chat-bubble{max-width:88%;font-size:15px}.rh-guide-chat-support{margin-top:48px!important;width:100%}.rh-guide-chat-composer{margin-top:64px;width:100%;border-radius:22px}.rh-guide-chat-tool{width:40px;height:40px}.rh-guide-chat-send{width:42px;height:42px}}
      .rh-guide-chat-redesign{max-width:520px;padding-top:16px;padding-bottom:0;background:#f4f3e9;border-radius:24px;overflow:hidden}
      .rh-guide-chat-redesign .rh-guide-chat-header{top:0;border-radius:24px 24px 0 0;border-left:0;border-right:0;background:rgba(255,255,255,.94);box-shadow:0 4px 14px rgba(10,50,35,.08)}
      .rh-guide-chat-redesign .rh-guide-chat-avatar{width:44px;height:44px;border-radius:50%;border:2px solid #fdeeda;box-shadow:none}
      .rh-guide-chat-redesign .rh-guide-chat-messages{background:#f4f3e9;border:0;border-radius:0 0 24px 24px;padding:18px 16px 60px;gap:14px;min-height:420px}
      .rh-lila-intro{display:flex;flex-direction:column;gap:9px}
      .rh-lila-message-row{display:flex;align-items:flex-end;gap:9px;max-width:100%}
      .rh-lila-history-row{display:flex;align-items:flex-start;gap:8px;max-width:100%}
      .rh-lila-history-row .rh-guide-chat-bubble{max-width:calc(100% - 42px)}
      .rh-lila-message-avatar{width:34px;height:34px;border-radius:50%;object-fit:cover;object-position:50% 22%;border:1.5px solid #fdeeda;flex:0 0 auto}
      .rh-lila-message-stack{display:flex;flex-direction:column;gap:3px;min-width:0;max-width:calc(100% - 43px)}
      .rh-lila-message-who{font-size:12px;font-weight:800;color:#47614f;padding-left:4px}
      .rh-lila-privacy{display:flex;gap:8px;align-items:flex-start;padding:2px 4px 0 43px;color:#47614f;font-size:11.5px;font-weight:600;line-height:1.4}
      .rh-lila-privacy svg{width:15px;height:15px;flex:0 0 auto;margin-top:2px}
      .rh-guide-chat-privacy{margin:2px 4px 0 43px;color:#47614f;font-size:11.5px;font-weight:600;line-height:1.4}
      .rh-guide-chat-privacy summary{display:flex;gap:8px;align-items:flex-start;cursor:pointer;list-style:none}
      .rh-guide-chat-privacy summary::-webkit-details-marker{display:none}
      .rh-guide-chat-privacy summary svg{width:15px;height:15px;flex:0 0 auto;margin-top:2px}
      .rh-guide-chat-privacy summary span{display:block;max-width:100%;display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;overflow:hidden}
      .rh-guide-chat-privacy[open] summary span{display:block}
      .rh-guide-chat-privacy-full{margin:8px 0 0 23px;padding:8px 10px;border-left:2px solid #cfe0d2;color:#47614f;font-size:11.5px;line-height:1.45}
      .rh-lila-chips{display:flex;flex-wrap:wrap;gap:8px;padding-left:43px}
      .rh-lila-chips button{border:1.5px solid #cfe0d2;background:#fff;color:#17352a;font-weight:700;font-size:13px;padding:9px 13px;border-radius:999px;box-shadow:0 2px 6px rgba(10,50,35,.07)}
      .rh-guide-chat-redesign .rh-guide-chat-bubble{font-size:15px;line-height:1.5;box-shadow:0 2px 8px rgba(10,50,35,.06)}
      .rh-guide-chat-redesign .rh-guide-chat-composer{position:static;left:auto;bottom:auto;transform:none;z-index:auto;width:100%;margin:12px auto 0;padding:8px;border-radius:22px;background:rgba(255,255,255,.96);box-shadow:0 8px 20px rgba(10,50,35,.12)}
      .rh-guide-chat-redesign .rh-lila-fast-reply,.rh-guide-chat-redesign .rh-guide-chat-composer-hint{display:none}
      .rh-guide-chat-redesign .rh-guide-chat-send{transition:transform .15s ease,box-shadow .15s ease,opacity .15s ease}
      .rh-guide-chat-redesign .rh-guide-chat-send[aria-label="Tap again to send"]{transform:scale(1.08);box-shadow:0 0 0 5px rgba(46,158,99,.20),0 6px 14px rgba(46,133,120,.32)}
      .rh-guide-chat-redesign .rh-guide-chat-support{display:none}
      .rh-guide-chat-latest{position:fixed;left:50%;bottom:78px;transform:translateX(-50%);z-index:40;display:inline-flex;align-items:center;gap:6px;border:1px solid #b9d7c2;border-radius:999px;padding:8px 13px;background:rgba(255,255,255,.96);box-shadow:0 6px 16px rgba(10,50,35,.16);color:#1c614d;font-size:12.5px;font-weight:800;cursor:pointer}
      @media (max-width:560px){.rh-guide-chat-redesign{border-radius:24px}.rh-guide-chat-redesign .rh-guide-chat-header{border-radius:24px 24px 0 0}.rh-guide-chat-redesign .rh-guide-chat-messages{padding-left:10px;padding-right:10px;border-radius:0 0 24px 24px}.rh-guide-chat-redesign .rh-guide-chat-composer{width:100%;border-radius:18px}.rh-lila-privacy{padding-left:43px}}

    `}</style>
  );
}

function Brand({ right, inlineRight }) {
  const menu = React.useContext(HubMenuContext);
  const headerRight = inlineRight || menu?.button;
  return (
    <header style={{ padding: "14px 2px 10px" }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 11 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 11, minWidth: 0 }}>
          <div style={{ width: 48, height: 48, borderRadius: 16, background: "#ffffff", display: "grid", placeItems: "center", boxShadow: T.soft, flexShrink: 0, overflow: "hidden" }}>
            <img src="/resilience-hub-logo.png" alt="Resilience Hub" style={{ width: "100%", height: "100%", objectFit: "contain" }} />
          </div>
          <div style={{ lineHeight: 1.15, minWidth: 0 }}>
            <div style={{ fontWeight: 800, fontSize: 16, color: "#f7f5e9", whiteSpace: "nowrap" }}>The Resilience Hub</div>
            <div style={{ fontSize: 11.5, color: "rgba(247,245,233,0.78)", marginTop: 4, whiteSpace: "nowrap" }}>You never have to walk it alone</div>
          </div>
        </div>
        {headerRight && <div style={{ flexShrink: 0 }}>{headerRight}</div>}
      </div>
      {right && (
        <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "center", alignItems: "center", gap: 8, marginTop: 12,
          padding: 7, borderRadius: 18, background: "rgba(255,255,255,0.72)", border: `1px solid ${T.line}` }}>
          {right}
        </div>
      )}
    </header>
  );
}

function Portrait({ src, name, size = 200, speaking, tint }) {
  return (
    <div className="rh-float" style={{
      width: size, height: size, borderRadius: 28, overflow: "hidden", margin: "0 auto",
      background: `radial-gradient(120% 100% at 50% 20%, #fff, ${tint || "#f2ecf6"})`,
      boxShadow: speaking ? `0 0 0 4px rgba(55,160,101,0.25), ${T.lift}` : T.soft,
      animation: "rh-float 5s ease-in-out infinite", transition: "box-shadow .3s",
    }}>
      {src ? <img src={src} alt={name} draggable={false}
        style={{ width: "100%", height: "100%", objectFit: "contain" }} />
        : <div style={{ display: "grid", placeItems: "center", height: "100%", color: T.sub }}>{name}</div>}
    </div>
  );
}

function Bubble({ children }) {
  return (
    <div className="rh-in" style={{ background: T.card, borderRadius: 22, padding: "16px 18px",
      boxShadow: T.soft, fontSize: 15.5, lineHeight: 1.5, margin: "18px 0" }}>
      {children}
    </div>
  );
}

function Btn({ children, onClick, kind = "primary", style, disabled }) {
  const base = { width: "100%", height: 54, borderRadius: 16, border: "none", cursor: disabled ? "default" : "pointer",
    fontSize: 16, fontWeight: 600, transition: "transform .1s, opacity .2s", opacity: disabled ? 0.5 : 1 };
  const kinds = {
    primary: { background: `linear-gradient(180deg, #3fb072, ${T.green})`, color: "#fff",
      boxShadow: "0 8px 20px rgba(55,160,101,0.28), 0 2px 6px rgba(55,160,101,0.20)" },
    ghost: { background: "transparent", color: T.sub, height: 44, fontWeight: 500 },
    outline: { background: T.card, color: T.ink, boxShadow: T.soft, border: `1px solid ${T.line}` },
  };
  return (
    <button onClick={disabled ? undefined : onClick} disabled={disabled}
      onPointerDown={(e) => !disabled && (e.currentTarget.style.transform = "scale(0.98)")}
      onPointerUp={(e) => (e.currentTarget.style.transform = "none")}
      onPointerLeave={(e) => (e.currentTarget.style.transform = "none")}
      style={{ ...base, ...kinds[kind], ...style }}>{children}</button>
  );
}

function Disclaimer() {
  return (
    <div style={{ display: "flex", gap: 10, alignItems: "flex-start", background: "#f6f4fa",
      border: `1px solid ${T.line}`, borderRadius: 16, padding: "13px 15px", marginTop: 20 }}>
      <div style={{ width: 26, height: 26, borderRadius: 8, background: "#eae4f2", display: "grid",
        placeItems: "center", flexShrink: 0, marginTop: 1 }}>
        <Heart size={15} color={T.green} />
      </div>
      <p style={{ fontSize: 12, color: T.sub, lineHeight: 1.5, margin: 0 }}>
        The Resilience Hub is a support tool — it doesn't replace a doctor, psychologist, or emergency service.
        Use it alongside advice from qualified professionals.
      </p>
    </div>
  );
}

/* ---------- global navigation helpers ---------- */
function GlobalJumpToTop({ screen }) {
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    const onScroll = () => setVisible(window.scrollY > 280);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);
  const jump = () => {
    const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    const behavior = reduced ? "auto" : "smooth";
    if (screen === "programInfo" || screen === "resources") {
      document.getElementById(screen === "resources" ? "resources-toc" : "program-welcome")?.scrollIntoView({ behavior, block: "start" });
    } else {
      window.scrollTo({ top: 0, behavior });
    }
  };
  return (
    <button type="button" onClick={jump} aria-label={screen === "programInfo" || screen === "resources" ? "Jump to table of contents" : "Jump to top"} title={screen === "programInfo" || screen === "resources" ? "Jump to table of contents" : "Jump to top"}
      style={{ position: "fixed", right: "max(16px, calc((100vw - 460px) / 2 + 16px))", bottom: 78, zIndex: 49,
        width: 48, height: 48, borderRadius: "50%", display: "grid", placeItems: "center",
        background: "linear-gradient(145deg, #4d9f68, #2e8578)", color: "#fff", border: "3px solid rgba(255,255,255,0.9)",
        boxShadow: "0 10px 24px rgba(47,97,72,0.22), 0 3px 8px rgba(47,97,72,0.15)", cursor: "pointer",
        opacity: visible ? 1 : 0, transform: visible ? "translateY(0) scale(1)" : "translateY(8px) scale(0.86)",
        pointerEvents: visible ? "auto" : "none", transition: "opacity .2s ease, transform .2s ease" }}>
      <ArrowUp size={21} strokeWidth={2.8} />
    </button>
  );
}

function CrisisInterception({ onDismiss }) {
  return <div style={{ background: "#fff5f4", border: "1px solid #efc9c6", borderRadius: 18, padding: 14, marginTop: 10, boxShadow: T.soft }}>
    <div style={{ display: "flex", alignItems: "flex-start", gap: 9 }}><Heart size={18} color="#c54848" style={{ flexShrink: 0, marginTop: 2 }} /><div><div style={{ fontWeight: 800, color: "#8e3131", fontSize: 14.5 }}>You’re in charge of the next step</div><div style={{ color: T.ink, fontSize: 13, lineHeight: 1.45, marginTop: 4 }}>I’m really glad you told us. If you might act on these thoughts or are in immediate danger, call 000 now. Otherwise, you can choose a support person below, move near someone you trust, or simply tell the guide: “No, I don’t want that right now.” You do not need to say you already have support, and you will not be pressured or locked out of the conversation.</div></div></div>
    <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8, marginTop: 11 }}>{CONTACTS.slice(0, 4).map((c) => <a key={c.label} href={`tel:${c.tel}`} onClick={stopGuideSpeechForCall} style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 6, borderRadius: 12, padding: "10px 8px", textDecoration: "none", background: c.accent ? "#c54848" : "#fff", color: c.accent ? "#fff" : T.ink, border: c.accent ? "none" : "1px solid #efc9c6", fontSize: 12.5, fontWeight: 800 }}><Phone size={14} /> {c.label}</a>)}</div>
    <button onClick={onDismiss} style={{ marginTop: 9, border: "1px solid #efc9c6", borderRadius: 999, background: "#fff", color: "#8e3131", fontSize: 12, fontWeight: 800, cursor: "pointer", padding: "8px 12px" }}>Not right now — stay with the conversation</button>
  </div>;
}

/* ---------- crisis bar (every screen) ---------- */
function CrisisBar() {
  const [open, setOpen] = useState(false);
  return (
    <div style={{ position: "fixed", left: 0, right: 0, bottom: 0, zIndex: 50, display: "flex",
      justifyContent: "center", padding: "0 12px 12px", pointerEvents: "none" }}>
      <div style={{ width: "100%", maxWidth: 460, pointerEvents: "auto" }}>
        {open ? (
          <div style={{ background: "rgba(255,255,255,0.97)", backdropFilter: "blur(6px)", borderRadius: 20,
            padding: 12, boxShadow: T.lift, border: `1px solid ${T.line}` }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 10 }}>
              <div style={{ display: "flex", alignItems: "center", gap: 8, fontWeight: 700, fontSize: 14 }}>
                <LifeBuoy size={16} color={T.green} /> Safety First — choose your next step
              </div>
              <button onClick={() => setOpen(false)} aria-label="Close" style={{ background: "none", border: "none", cursor: "pointer", color: T.sub }}>
                <X size={18} />
              </button>
            </div>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
              {CONTACTS.map((c) => (
                <a key={c.label} href={`tel:${c.tel}`} onClick={stopGuideSpeechForCall} style={{ display: "flex", alignItems: "center", gap: 8,
                  borderRadius: 14, padding: "9px 11px", textDecoration: "none", fontSize: 13.5,
                  background: c.accent ? T.green : "#fff", color: c.accent ? "#fff" : T.ink,
                  border: c.accent ? "none" : `1px solid ${T.line}` }}>
                  <Phone size={14} />
                  <span style={{ lineHeight: 1.15 }}>
                    <span style={{ display: "block", fontWeight: 600 }}>{c.label}</span>
                    <span style={{ display: "block", fontSize: 12, opacity: 0.85 }}>{c.number}</span>
                  </span>
                </a>
              ))}
            </div>
            <p style={{ fontSize: 11, color: T.sub, textAlign: "center", marginTop: 10 }}>
              Choosing support is a strength. You stay in control. This is not a replacement for a doctor or emergency service.
            </p>
          </div>
        ) : (
          <div style={{ display: "flex", justifyContent: "center", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
            <a href="tel:000" onClick={stopGuideSpeechForCall} aria-label="Triple Zero — 000" title="Triple Zero — 000" style={{ display: "inline-flex", alignItems: "center", justifyContent: "center", gap: 7, minHeight: 44, borderRadius: 999, padding: "10px 15px", background: "linear-gradient(145deg, #d84949, #b72f3b)", border: "1px solid rgba(255,255,255,0.8)", boxShadow: "0 8px 18px rgba(160,44,54,0.28)", color: "#fff", textDecoration: "none", cursor: "pointer", fontSize: 14, fontWeight: 850 }}>
              <Phone size={16} /> Triple Zero — 000
            </a>
            <button onClick={() => setOpen(true)} aria-label="Open Safety First" title="Open Safety First" style={{ display: "inline-flex", alignItems: "center", justifyContent: "center", gap: 8,
              minHeight: 44, borderRadius: 999, padding: "10px 18px", background: "rgba(255,255,255,0.97)", backdropFilter: "blur(6px)",
              border: `1px solid ${T.line}`, boxShadow: T.soft, cursor: "pointer", fontSize: 14, fontWeight: 600, color: T.ink }}>
              <LifeBuoy size={16} color={T.green} /> Safety First
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

/* ---------- voice hook ---------- */
// A single global epoch shared by EVERY useVoice() instance on the page (Hub,
// Chat, Journal, Toolkit tools, etc. each have their own hook instance). This
// guarantees that starting speech anywhere on the page invalidates whatever
// any other instance was about to say, so a leftover utterance from a screen
// you've just left can never play on top of a new one.
let __synthEpoch = 0;

// Mobile browsers block audio that isn't started by a user gesture. A guide's
// reply arrives after a network call, so the tap that sent it no longer counts
// and playback gets blocked ("sometimes I have to prompt them to talk"). Fix:
// keep ONE persistent audio element and "unlock" it on the first user gesture
// (typing, tapping, holding the mic) by playing a silent clip. Once unlocked,
// it can replay freely — so every reply speaks automatically thereafter.
let __ttsAudio = null;
let __audioUnlocked = false;
let __autoIntroVoiceOn = true;
let __autoReplyVoiceOn = true;
let __primePromise = null;
let __lastVoiceAt = 0; // Date.now() of the last time a guide's voice actually started playing — used to only apply the iOS mic-recovery delay when it's actually needed
// Speech-to-text language — was hardcoded to "en-AU" everywhere, which is why
// typing in another language worked fine (that's the model reading text) but
// SPEAKING in one didn't: the browser's mic transcription needs to be told
// which language to actually listen for. This is read directly by every
// place that creates a SpeechRecognition session, rather than threaded as a
// prop through every screen that has a mic button.
let __speechLang = "en-AU";
const SPEECH_LANGS = [
  { code: "en-AU", label: "English (Australia)" },
  { code: "es-ES", label: "Spanish — Español" },
  { code: "es-AR", label: "Spanish — Argentina (Español argentino)" },
  { code: "es-UY", label: "Spanish — Uruguay (Español uruguayo)" },
  { code: "it-IT", label: "Italian — Italiano" },
  { code: "el-GR", label: "Greek — Ελληνικά" },
  { code: "vi-VN", label: "Vietnamese — Tiếng Việt" },
  { code: "zh-CN", label: "Mandarin — 中文" },
  { code: "yue-Hant-HK", label: "Cantonese — 廣東話" },
  { code: "ar-SA", label: "Arabic — العربية" },
  { code: "hi-IN", label: "Hindi — हिन्दी" },
  { code: "fil-PH", label: "Filipino — Tagalog" },
  { code: "hr-HR", label: "Croatian — Hrvatski" },
  { code: "ko-KR", label: "Korean — 한국어" },
  { code: "ja-JP", label: "Japanese — 日本語" },
  { code: "id-ID", label: "Indonesian — Bahasa Indonesia" },
  { code: "th-TH", label: "Thai — ภาษาไทย" },
];

// Spoken copy for automatic welcomes and introductions. The on-screen copy stays
// in English for now; only the audio follows the language selected in Settings.
const AUTO_INTRO_SPEECH = {
  "en-AU": {
    toolkit: "Welcome to the Toolkit — a collection of things that can help, whenever you need them. Take your time, look around, and choose whatever feels right today.",
    guides: "Welcome to your guides — AI guided support from a team you can turn to whenever you need it. Choose the voice that feels right for you today.",
    plan: "This is your tailor-made 8-week plan, shaped around what you told us about your life, your energy, and what you want to work towards. It grows week by week, starting gently and building practical steps at a pace that fits you. I’m here to help you understand each week, answer your questions, and help you notice your progress without pressure or judgement.",
    program: "Hi, I’m Juan, the founder of The Resilience Hub. This program is free and built around you. We listen to where you’re at, shape practical support at your pace, and connect you with the right people. If you need help, use Message Juan to reach the real me, talk with an AI guide, or use Safety First for urgent human support.",
    planChoice: "Before we go any further, would you like Carlos to put together a personalised 8-week plan for you? I’ll ask a handful of questions so he can shape it around what you’re dealing with. If you’d rather use the guides and Toolkit for now, that’s completely fine.",
    chat: "Hi, I’m your AI guide. Take your time — we can talk things through at your pace.",
    resources: "Hi, I'm Rex. The Support Directory brings together crisis help, health services, housing, food, recovery, community groups and other local support. You can browse by need or use the search box — type what you're looking for in your own words, like someone to talk to, housing or food, and I'll show you matching services. Take your time; you don't need to know a service's name first.",
    campfire: "Hi, I’m Rex. Before you enter, here are the ways you can use the Campfire: you can simply watch and listen without joining in, join the text chat, or use voice chat when you feel ready. There is also an in-app video chat feature if you’d like to connect face to face — you choose who to talk with, and they need to accept. One gentle reminder: because the Campfire you selected is connected to your access, your Campfire choice is locked in. If you need to change your Campfire selection, contact support from the Campfire selection screen in your profile. Take your time — you’re welcome to come and go as you need."
  },
  "es-ES": {
    toolkit: "Te damos la bienvenida al Kit de herramientas: una colección de recursos que pueden ayudarte cuando los necesites. Tómate tu tiempo y elige lo que te parezca adecuado hoy.",
    guides: "Te damos la bienvenida a tus guías: apoyo guiado por inteligencia artificial, disponible cuando lo necesites. Elige la voz que te resulte más cómoda hoy.",
    plan: "Este es tu plan personalizado de ocho semanas, creado a partir de lo que nos contaste sobre tu vida, tu energía y tus objetivos. Avanza semana a semana, empezando con calma y construyendo pasos prácticos a un ritmo que te encaje. Estoy aquí para ayudarte a entender cada semana, responder tus preguntas y reconocer tu progreso sin presión ni juicios.",
    program: "Hola, soy Juan, el fundador de The Resilience Hub. Este programa es gratuito y está pensado para ti. Escuchamos cómo estás, adaptamos el apoyo a tu ritmo y te conectamos con las personas adecuadas. Si necesitas ayuda, usa Mensaje a Juan para contactar conmigo, habla con una guía de inteligencia artificial o usa Ayuda ahora para recibir apoyo humano urgente.",
    planChoice: "Antes de continuar, ¿te gustaría que Carlos preparara para ti un plan personalizado de ocho semanas? Te haré unas preguntas para adaptarlo a lo que estás viviendo. Si prefieres usar primero las guías y el Kit de herramientas, también está bien.",
    chat: "Hola, soy tu guía de inteligencia artificial. Tómate tu tiempo: podemos hablar de lo que necesites a tu ritmo.",
    resources: "Hola, soy Rex. El Directorio de Apoyo reúne ayuda en crisis, servicios de salud, vivienda, comida, recuperación, grupos comunitarios y otros apoyos locales. Puedes buscar por necesidad o usar el cuadro de búsqueda: escribe lo que buscas con tus propias palabras, como alguien con quien hablar, vivienda o comida, y te mostraré los servicios que coincidan. Tómate tu tiempo; no necesitas conocer el nombre de un servicio primero.",
    campfire: "Hola, soy Rex. Antes de entrar, aquí tienes las formas en que puedes usar el Campfire: puedes simplemente mirar y escuchar sin participar, unirte al chat de texto o usar el chat de voz cuando te sientas listo. También hay una función de videochat dentro de la app si quieres conectar cara a cara: eliges con quién hablar y esa persona debe aceptar. Un recordatorio suave: como el Campfire que has seleccionado está vinculado a tu acceso, la elección queda bloqueada. Si alguna vez necesitas otro espacio, habla con Juan o contacta con el equipo de The Resilience Hub. Tómate tu tiempo: puedes entrar y salir cuando lo necesites."
  },
  "es-AR": {
    toolkit: "Bienvenido al Kit de herramientas: un conjunto de recursos que pueden ayudarte cuando los necesites. Tomate tu tiempo y elegí lo que te haga sentido hoy.",
    guides: "Bienvenido a tus guías: apoyo acompañado por inteligencia artificial, disponible cuando lo necesites. Elegí la voz que te resulte más cómoda hoy.",
    plan: "Este es tu plan personalizado de ocho semanas, armado a partir de lo que nos contaste sobre tu vida, tu energía y lo que querés alcanzar. Avanza semana a semana, empezando de forma tranquila y sumando pasos prácticos a un ritmo que te quede bien. Estoy acá para ayudarte a entender cada semana, responder tus preguntas y reconocer tus avances, sin presión ni juicios.",
    program: "Hola, soy Juan, el fundador de The Resilience Hub. Este programa es gratuito y está pensado para vos. Escuchamos en qué estás, adaptamos el apoyo a tu ritmo y te conectamos con las personas indicadas. Si necesitás ayuda, usá Mensaje a Juan para contactarme, hablá con una guía de inteligencia artificial o usá Ayuda ahora para recibir apoyo humano urgente.",
    planChoice: "Antes de seguir, ¿querés que Carlos te prepare un plan personalizado de ocho semanas? Te voy a hacer algunas preguntas para adaptarlo a lo que estás viviendo. Si preferís usar primero las guías y el Kit de herramientas, está perfecto.",
    chat: "Hola, soy tu guía de inteligencia artificial. Tomate tu tiempo: podemos hablar de lo que necesites, a tu ritmo.",
    resources: "Hola, soy Rex. El Directorio de Apoyo reúne ayuda en crisis, servicios de salud, vivienda, comida, recuperación, grupos comunitarios y otros apoyos locales. Podés buscar por necesidad o usar el cuadro de búsqueda: escribí lo que necesitás con tus propias palabras, por ejemplo alguien con quien hablar, vivienda o comida, y yo te muestro servicios que coincidan. Tomate tu tiempo; no necesitás conocer el nombre de un servicio antes.",
    campfire: "Hola, soy Rex. Antes de entrar, te cuento las formas de usar el Campfire: podés simplemente mirar y escuchar sin participar, sumarte al chat de texto o usar el chat de voz cuando te sientas listo. También hay una función de videochat dentro de la app si querés conectar cara a cara: elegís con quién hablar y esa persona debe aceptar. Un recordatorio amable: como el Campfire que seleccionaste está vinculado a tu acceso, esa elección queda bloqueada. Si alguna vez necesitás otro espacio, hablá con Juan o contactá al equipo del Hub. Tomate tu tiempo; podés entrar y salir cuando lo necesites."
  },
  "es-UY": {
    toolkit: "Bienvenido al Kit de herramientas: un conjunto de recursos que pueden ayudarte cuando los necesites. Tomate tu tiempo y elegí lo que te haga sentido hoy.",
    guides: "Bienvenido a tus guías: apoyo acompañado por inteligencia artificial, disponible cuando lo necesites. Elegí la voz que te resulte más cómoda hoy.",
    plan: "Este es tu plan personalizado de ocho semanas, armado a partir de lo que nos contaste sobre tu vida, tu energía y lo que querés alcanzar. Avanza semana a semana, empezando de forma tranquila y sumando pasos prácticos a un ritmo que te quede bien. Estoy acá para ayudarte a entender cada semana, responder tus preguntas y reconocer tus avances, sin presión ni juicios.",
    program: "Hola, soy Juan, el fundador de The Resilience Hub. Este programa es gratuito y está pensado para vos. Escuchamos en qué estás, adaptamos el apoyo a tu ritmo y te conectamos con las personas indicadas. Si necesitás ayuda, usá Mensaje a Juan para contactarme, hablá con una guía de inteligencia artificial o usá Ayuda ahora para recibir apoyo humano urgente.",
    planChoice: "Antes de seguir, ¿querés que Carlos te prepare un plan personalizado de ocho semanas? Te voy a hacer algunas preguntas para adaptarlo a lo que estás viviendo. Si preferís usar primero las guías y el Kit de herramientas, está perfecto.",
    chat: "Hola, soy tu guía de inteligencia artificial. Tomate tu tiempo: podemos hablar de lo que necesites, a tu ritmo.",
    resources: "Hola, soy Rex. El Directorio de Apoyo reúne ayuda en crisis, servicios de salud, vivienda, alimentación, recuperación, grupos comunitarios y otros apoyos locales. Podés buscar por necesidad o usar la caja de búsqueda: escribí lo que estás buscando con tus propias palabras, por ejemplo alguien con quien hablar, vivienda o comida, y te voy a mostrar servicios que coincidan. Tómate tu tiempo; no hace falta que sepas el nombre de un servicio primero.",
    campfire: "Hola, soy Rex. Antes de entrar, estas son las formas en que podés usar el Campfire: podés simplemente mirar y escuchar sin participar, sumarte al chat de texto o usar el chat de voz cuando te sientas listo. También hay una función de videochat dentro de la app si querés conectarte cara a cara: elegís con quién hablar y esa persona debe aceptar. Un recordatorio amable: como el Campfire que seleccionaste está vinculado a tu acceso, la elección queda bloqueada. Si alguna vez necesitás otro espacio, hablá con Juan o contactá al equipo del Hub. Tomate tu tiempo: podés entrar y salir cuando lo necesites."
  },
  "it-IT": {
    toolkit: "Benvenuto nel Kit di strumenti: una raccolta di risorse che possono aiutarti quando ne hai bisogno. Prenditi il tuo tempo e scegli ciò che ti sembra giusto oggi.",
    guides: "Benvenuto tra le tue guide: supporto guidato dall’intelligenza artificiale, disponibile quando ne hai bisogno. Scegli la voce che ti fa sentire più a tuo agio oggi.",
    plan: "Questo è il tuo piano personalizzato di otto settimane, costruito intorno a ciò che ci hai raccontato della tua vita, della tua energia e dei tuoi obiettivi. Cresce settimana dopo settimana, iniziando con calma e aggiungendo passi pratici al ritmo adatto a te. Sono qui per aiutarti a capire ogni settimana, rispondere alle tue domande e riconoscere i tuoi progressi senza pressione né giudizio.",
    program: "Ciao, sono Juan, il fondatore di The Resilience Hub. Questo programma è gratuito ed è costruito intorno a te. Ascoltiamo dove ti trovi, adattiamo il supporto al tuo ritmo e ti colleghiamo alle persone giuste. Se hai bisogno di aiuto, usa Messaggia Juan per contattare me, parla con una guida di intelligenza artificiale oppure usa Aiuto ora per ricevere supporto umano urgente.",
    planChoice: "Prima di continuare, vuoi che Carlos prepari per te un piano personalizzato di otto settimane? Ti farò alcune domande per adattarlo a ciò che stai vivendo. Se preferisci usare prima le guide e il Kit di strumenti, va benissimo.",
    chat: "Ciao, sono la tua guida di intelligenza artificiale. Prenditi il tuo tempo: possiamo parlare di ciò che ti serve al tuo ritmo.",
    resources: "Ciao, sono Rex. Il Support Directory raccoglie aiuto in caso di crisi, servizi sanitari, alloggi, cibo, percorsi di recupero, gruppi di comunità e altri sostegni locali. Puoi esplorare per esigenza o usare la casella di ricerca — digita ciò che cerchi con parole tue, per esempio qualcuno con cui parlare, alloggio o cibo, e ti mostrerò i servizi corrispondenti. Prenditi il tempo che ti serve; non serve conoscere prima il nome di un servizio.",
    campfire: "Ciao, sono Rex. Prima di entrare, ecco come puoi usare il Campfire: puoi semplicemente guardare e ascoltare senza partecipare, unirti alla chat testuale o usare la chat vocale quando ti senti pronto. C’è anche una funzione di videochat nell’app se vuoi connetterti faccia a faccia — tu scegli con chi parlare e l’altra persona deve accettare. Un piccolo promemoria: poiché il Campfire che hai selezionato è legato al tuo accesso, la tua scelta è bloccata. Se hai bisogno di uno spazio diverso, parla con Juan o contatta il team del Hub. Prenditi il tuo tempo — sei libero di entrare e uscire quando ne hai bisogno."
  },
  "el-GR": {
    toolkit: "Καλώς ήρθες στην Εργαλειοθήκη — μια συλλογή από πράγματα που μπορούν να σε βοηθήσουν όταν τα χρειάζεσαι. Πάρε τον χρόνο σου και διάλεξε ό,τι σου ταιριάζει σήμερα.",
    guides: "Καλώς ήρθες στους οδηγούς σου — υποστήριξη με τεχνητή νοημοσύνη από μια ομάδα στην οποία μπορείς να απευθυνθείς όποτε χρειάζεσαι. Διάλεξε τη φωνή που σου ταιριάζει σήμερα.",
    plan: "Αυτό είναι το προσωπικό σου πρόγραμμα οκτώ εβδομάδων, φτιαγμένο γύρω από όσα μας είπες για τη ζωή σου, την ενέργειά σου και τους στόχους σου. Προχωρά εβδομάδα με την εβδομάδα, ξεκινώντας ήπια και προσθέτοντας πρακτικά βήματα στον ρυθμό που σου ταιριάζει. Είμαι εδώ για να σε βοηθήσω να καταλάβεις κάθε εβδομάδα, να απαντήσω στις ερωτήσεις σου και να δεις την πρόοδό σου χωρίς πίεση ή κριτική.",
    program: "Γεια, είμαι ο Juan, ο ιδρυτής του The Resilience Hub. Αυτό το πρόγραμμα είναι δωρεάν και είναι φτιαγμένο για εσένα. Ακούμε πού βρίσκεσαι, προσαρμόζουμε την υποστήριξη στον ρυθμό σου και σε συνδέουμε με τους σωστούς ανθρώπους. Αν χρειάζεσαι βοήθεια, στείλε μήνυμα στον Juan, μίλησε με έναν οδηγό τεχνητής νοημοσύνης ή χρησιμοποίησε την Άμεση βοήθεια για επείγουσα ανθρώπινη υποστήριξη.",
    planChoice: "Πριν προχωρήσουμε, θα ήθελες ο Carlos να ετοιμάσει για εσένα ένα προσωπικό πρόγραμμα οκτώ εβδομάδων; Θα σου κάνω μερικές ερωτήσεις ώστε να το προσαρμόσει σε όσα αντιμετωπίζεις. Αν προτιμάς πρώτα τους οδηγούς και την Εργαλειοθήκη, είναι απολύτως εντάξει.",
    chat: "Γεια, είμαι ο οδηγός σου με τεχνητή νοημοσύνη. Πάρε τον χρόνο σου — μπορούμε να μιλήσουμε με τον δικό σου ρυθμό.",
    resources: "Γεια, είμαι ο Rex. Ο Κατάλογος Υποστήριξης συγκεντρώνει βοήθεια σε κρίση, υπηρεσίες υγείας, στέγαση, τρόφιμα, αποκατάσταση, κοινοτικές ομάδες και άλλη τοπική υποστήριξη. Μπορείς να ψάξεις ανάλογα με την ανάγκη ή να χρησιμοποιήσεις το πεδίο αναζήτησης — γράψε με δικά σου λόγια αυτό που ψάχνεις, π.χ. κάποιον για να μιλήσεις, στέγαση ή τρόφιμα, και θα σου δείξω αντίστοιχες υπηρεσίες. Πάρε τον χρόνο σου· δεν χρειάζεται να γνωρίζεις πρώτα το όνομα μιας υπηρεσίας.",
    campfire: "Γεια, είμαι ο Rex. Πριν μπεις, να πω τους τρόπους που μπορείς να χρησιμοποιήσεις το Campfire: μπορείς απλώς να παρακολουθείς και να ακούς χωρίς να συμμετέχεις, να μπεις στη συνομιλία με κείμενο ή να χρησιμοποιήσεις τη φωνητική συνομιλία όταν νιώσεις έτοιμος. Υπάρχει επίσης μια λειτουργία βιντεοκλήσης μέσα στην εφαρμογή αν θέλεις να συνδεθείς πρόσωπο με πρόσωπο — εσύ επιλέγεις ποιον θα μιλήσεις και ο άλλος πρέπει να αποδεχτεί. Μια απαλή υπενθύμιση: επειδή το Campfire που επέλεξες συνδέεται με την πρόσβασή σου, η επιλογή του Campfire είναι κλειδωμένη. Αν ποτέ χρειαστείς έναν άλλο χώρο, μίλησε με τον Juan ή επικοινώνησε με την ομάδα του The Resilience Hub. Πάρε τον χρόνο σου — μπορείς να έρχεσαι και να φεύγεις όποτε χρειάζεται."
  },
  "vi-VN": {
    toolkit: "Chào mừng bạn đến với Bộ công cụ — nơi có những điều có thể giúp bạn bất cứ khi nào cần. Hãy thong thả và chọn điều phù hợp với bạn hôm nay.",
    guides: "Chào mừng bạn đến với các hướng dẫn viên — sự hỗ trợ có AI, luôn sẵn sàng khi bạn cần. Hãy chọn giọng nói khiến bạn thấy thoải mái hôm nay.",
    plan: "Đây là kế hoạch tám tuần được thiết kế riêng cho bạn, dựa trên những gì bạn chia sẻ về cuộc sống, năng lượng và điều bạn muốn hướng tới. Kế hoạch tiến triển từng tuần, bắt đầu nhẹ nhàng và thêm các bước thực tế theo nhịp phù hợp với bạn. Tôi ở đây để giúp bạn hiểu từng tuần, trả lời câu hỏi và nhận ra tiến bộ của mình mà không áp lực hay phán xét.",
    program: "Xin chào, tôi là Juan, người sáng lập The Resilience Hub. Chương trình này miễn phí và được xây dựng quanh bạn. Chúng tôi lắng nghe hoàn cảnh của bạn, điều chỉnh hỗ trợ theo nhịp của bạn và kết nối bạn với đúng người. Nếu cần giúp đỡ, hãy nhắn cho Juan thật, trò chuyện với hướng dẫn viên AI hoặc dùng Help Now để nhận hỗ trợ khẩn cấp từ con người.",
    planChoice: "Trước khi tiếp tục, bạn có muốn Carlos tạo một kế hoạch tám tuần riêng cho mình không? Tôi sẽ hỏi vài câu để điều chỉnh kế hoạch theo những gì bạn đang trải qua. Nếu bạn muốn dùng các hướng dẫn viên và Bộ công cụ trước, điều đó hoàn toàn ổn.",
    chat: "Xin chào, tôi là hướng dẫn viên AI của bạn. Hãy thong thả — chúng ta có thể trò chuyện theo nhịp của bạn.",
    resources: "Chào, tôi là Rex. Support Directory gom lại các hỗ trợ địa phương như trợ giúp khủng hoảng, dịch vụ y tế, chỗ ở, thực phẩm, phục hồi, nhóm cộng đồng và những hỗ trợ khác. Bạn có thể duyệt theo nhu cầu hoặc dùng ô tìm kiếm — gõ những gì bạn cần bằng từ ngữ của mình, ví dụ như người để trò chuyện, chỗ ở hoặc thực phẩm, và tôi sẽ hiển thị những dịch vụ phù hợp. Từ từ thôi; bạn không cần phải biết tên dịch vụ trước.",
    campfire: "Chào, tôi là Rex. Trước khi bạn vào, đây là những cách bạn có thể sử dụng Campfire: bạn có thể chỉ xem và nghe mà không tham gia, tham gia trò chuyện bằng văn bản, hoặc sử dụng trò chuyện thoại khi bạn cảm thấy sẵn sàng. Ứng dụng cũng có tính năng video chat nếu bạn muốn kết nối mặt đối mặt — bạn chọn người muốn nói chuyện, và họ phải chấp nhận. Nhắc nhẹ: vì Campfire bạn chọn liên kết với quyền truy cập của bạn, lựa chọn Campfire sẽ bị khóa. Nếu bạn cần một không gian khác, hãy nói với Juan hoặc liên hệ đội ngũ The Resilience Hub. Hãy từ từ — bạn có thể ra vào tuỳ theo nhu cầu."
  },
  "zh-CN": {
    toolkit: "欢迎来到工具箱——这里有一些在你需要时可以帮助你的内容。慢慢来，选择今天对你有用的东西。",
    guides: "欢迎来到你的向导区——一组随时可以陪伴你的人工智能支持向导。请选择今天让你感觉舒服的声音。",
    plan: "这是为你量身定制的八周计划，根据你分享的生活、精力和目标来安排。计划会一周一周地发展，从轻松的步骤开始，以适合你的节奏增加实际行动。我会帮助你理解每一周、回答问题，并在没有压力或评判的情况下看见自己的进步。",
    program: "你好，我是 Juan，Resilience Hub 的创始人。这个项目完全免费，并且围绕你来安排。我们会了解你的处境，按照你的节奏提供实际支持，并帮助你联系合适的人。如果你需要帮助，可以给真实的 Juan 发消息，和人工智能向导聊天，或使用“现在需要帮助”获得紧急人工支持。",
    planChoice: "在继续之前，你想让 Carlos 为你制定一份个性化的八周计划吗？我会问几个问题，让计划贴合你正在经历的事情。如果你想先使用向导和工具箱，也完全可以。",
    chat: "你好，我是你的人工智能向导。慢慢来——我们可以按照你的节奏聊聊。",
    resources: "嗨，我是Rex。支持目录汇集了危机援助、医疗服务、住房、食物、康复、社区团体和其他本地支持。你可以按需求浏览或使用搜索框——用你自己的话输入想找的东西，比如“有人可以倾诉”、“住房”或“食物”，我会为你显示匹配的服务。慢慢来；你不需要先知道服务的具体名称。",
    campfire: "嗨，我是Rex。进入前说明一下Campfire的使用方式：你可以只是观看和倾听而不参与，加入文字聊天，或者在准备好了再使用语音聊天。如果想面对面交流，也有应用内视频聊天功能——你可以选择想要和谁通话，对方需要接受邀请。温馨提示：你所选择的Campfire与您的访问权限关联，因此该Campfire的选择将被锁定。如果你需要不同的空间，请联系Juan或Hub团队帮忙。慢慢来——你可以根据需要随时进出。"
  },
  "yue-Hant-HK": {
    toolkit: "歡迎嚟到工具箱——入面有一啲喺你需要時可以幫到你嘅嘢。慢慢嚟，揀一樣今日適合你嘅就得。",
    guides: "歡迎嚟到你嘅向導區——一班你有需要時可以搵到嘅人工智能向導。揀一把今日令你覺得舒服嘅聲音啦。",
    plan: "呢個係為你度身訂造嘅八星期計劃，按住你分享嘅生活、精力同目標去安排。計劃會一星期一星期咁發展，由輕鬆嘅步驟開始，按住你嘅節奏加入實際行動。我會幫你了解每一星期、回答問題，亦會陪你睇到自己嘅進步，唔會畀你壓力或者批判你。",
    program: "你好，我係 Juan，Resilience Hub 嘅創辦人。呢個計劃係免費，而且係圍繞你去安排。我哋會聽你而家嘅情況，按你嘅步伐提供實際支援，亦會幫你連繫合適嘅人。如果你需要幫手，可以留言畀真正嘅 Juan、同人工智能向導傾偈，或者用「即時求助」搵緊急真人支援。",
    planChoice: "繼續之前，你想唔想 Carlos 幫你整一份個人化八星期計劃？我會問幾條問題，令計劃貼合你而家面對嘅事。如果你想先用向導同工具箱，完全冇問題。",
    chat: "你好，我係你嘅人工智能向導。慢慢嚟——我哋可以按你嘅節奏傾下偈。",
    resources: "嗨，我係Rex。Support Directory集合咗危機支援、醫療服務、住屋、食物、復康、社區組織同其他本地支援。你可以按需要瀏覽，或者用搜尋格 — 用你平時講嘅字輸入你要搵嘅嘢，例如有人傾訴、住屋或食物，我會幫你顯示相符嘅服務。慢慢嚟，唔使先知嗰啲服務嘅名稱。",
    campfire: "Hi，我係 Rex。喺你入去之前，介紹一下你可以點樣使用呢個 Campfire：你可以淨係坐低睇同聽、可以加入文字聊天室，或者準備好時用語音聊天。App 內亦有視像聊天功能，如果你想面對面連繫可以用 — 你可以自己揀想同邊個傾，對方需要接受先會開始。溫馨提示：你所揀嘅 Campfire 會跟你嘅存取權綁住，所以選擇會被鎖定。如果你需要轉去另一個空間，請同 Juan 或者 The Resilience Hub 團隊講。慢慢來 — 你可以隨時出入，按你需要自由進出。"
  },
  "ar-SA": {
    toolkit: "مرحباً بك في مجموعة الأدوات — مجموعة من الأشياء التي يمكن أن تساعدك عندما تحتاج إليها. خذ وقتك واختر ما يناسبك اليوم.",
    guides: "مرحباً بك في مساحة المرشدين — دعم موجّه بالذكاء الاصطناعي من فريق يمكنك الرجوع إليه متى احتجت. اختر الصوت الذي يناسبك اليوم.",
    plan: "هذه خطتك الشخصية لثمانية أسابيع، وقد صُممت حول ما أخبرتنا به عن حياتك وطاقتك وما تريد الوصول إليه. تتقدم أسبوعاً بعد أسبوع، وتبدأ بلطف ثم تضيف خطوات عملية بالسرعة المناسبة لك. أنا هنا لأساعدك على فهم كل أسبوع، والإجابة عن أسئلتك، ورؤية تقدمك من دون ضغط أو أحكام.",
    program: "مرحباً، أنا خوان، مؤسس Resilience Hub. هذا البرنامج مجاني ومصمم حولك. نستمع إلى وضعك، ونقدم دعماً عملياً بإيقاعك، ونساعدك على التواصل مع الأشخاص المناسبين. إذا احتجت إلى مساعدة، راسل خوان الحقيقي، أو تحدث مع أحد المرشدين بالذكاء الاصطناعي، أو استخدم المساعدة الآن للدعم البشري العاجل.",
    planChoice: "قبل أن نتابع، هل تريد من كارلوس أن يضع لك خطة شخصية لثمانية أسابيع؟ سأطرح عليك بعض الأسئلة حتى تناسب ما تمر به. وإذا كنت تفضل استخدام المرشدين ومجموعة الأدوات أولاً، فهذا مقبول تماماً.",
    chat: "مرحباً، أنا مرشدك بالذكاء الاصطناعي. خذ وقتك — يمكننا التحدث بالإيقاع الذي يناسبك.",
    resources: "مرحباً، أنا ريكس. دليل الدعم يجمع المساعدة في حالات الأزمات، والخدمات الصحية، والسكن، والطعام، والتعافي، ومجموعات المجتمع وغيرها من الدعم المحلي. يمكنك التصفح حسب الحاجة أو استخدام صندوق البحث — اكتب ما تبحث عنه بكلماتك، مثل شخص للتحدث إليه، أو سكن، أو طعام، وسأعرض لك الخدمات المطابقة. خُذ وقتك؛ لا تحتاج لمعرفَة اسم الخدمة أولاً.",
    campfire: "مرحبًا، أنا Rex. قبل دخولك، إليك طرق استخدام الـCampfire: يمكنك الاكتفاء بالمشاهدة والاستماع دون المشاركة، أو الانضمام إلى دردشة نصية، أو استخدام الدردشة الصوتية عندما تشعر بأنك جاهز. هناك أيضًا ميزة مكالمة فيديو داخل التطبيق إذا رغبت في التواصل وجهًا لوجه — تختار من تتحدث معه، ويجب أن يقبل هو بالاتصال. تذكير لطيف: بما أن الـCampfire الذي اخترته مرتبط بإمكانيات وصولك، فإن اختيارك لهذه الجلسة مُغلق. إذا احتجت في أي وقت لمكان مختلف، يمكنك التحدّث مع Juan أو التواصل مع فريق The Resilience Hub. خذ وقتك — يمكنك القدوم والمغادرة حسب حاجتك."
  },
  "hi-IN": {
    toolkit: "टूलकिट में आपका स्वागत है — यहाँ ऐसी चीज़ें हैं जो ज़रूरत पड़ने पर आपकी मदद कर सकती हैं। अपना समय लें और आज जो ठीक लगे उसे चुनें।",
    guides: "आपके गाइड्स में आपका स्वागत है — यह AI आधारित सहायता है, जिसे आप जब चाहें अपना सकते हैं। आज जिस आवाज़ से आराम मिले, उसे चुनें।",
    plan: "यह आपका खास तौर पर बनाया गया आठ हफ्तों का प्लान है, जो आपकी ज़िंदगी, ऊर्जा और लक्ष्यों के बारे में आपकी बातों के आधार पर तैयार किया गया है। यह हर हफ्ते धीरे-धीरे आगे बढ़ता है और आपकी गति के अनुसार व्यावहारिक कदम जोड़ता है। मैं हर हफ्ते को समझने, सवालों के जवाब देने और बिना दबाव या आलोचना के आपकी प्रगति देखने में आपकी मदद करूँगा।",
    program: "नमस्ते, मैं Juan हूँ, The Resilience Hub का संस्थापक। यह कार्यक्रम मुफ़्त है और आपके हिसाब से बनाया गया है। हम आपकी स्थिति सुनते हैं, आपकी गति से व्यावहारिक मदद देते हैं और आपको सही लोगों से जोड़ते हैं। मदद चाहिए तो असली Juan को संदेश भेजें, किसी AI गाइड से बात करें या तुरंत मानवीय सहायता के लिए Help Now इस्तेमाल करें।",
    planChoice: "आगे बढ़ने से पहले, क्या आप चाहेंगे कि Carlos आपके लिए आठ हफ्तों का व्यक्तिगत प्लान बनाए? मैं कुछ सवाल पूछूँगा ताकि यह आपकी स्थिति के अनुसार हो। अगर आप अभी गाइड्स और टूलकिट इस्तेमाल करना चाहते हैं, तो यह भी बिल्कुल ठीक है।",
    chat: "नमस्ते, मैं आपका AI गाइड हूँ। अपना समय लें — हम आपकी गति से बात कर सकते हैं।",
    resources: "नमस्ते, मैं Rex हूँ। Support Directory में संकट सहायता (crisis help), स्वास्थ्य सेवाएँ, आवास, भोजन, रिकवरी, समुदाय समूह और अन्य स्थानीय समर्थन एक जगह मिले हैं। आप ज़रूरत के हिसाब से ब्राउज़ कर सकते हैं या सर्च बॉक्स का उपयोग करें — अपनी बातों में लिखें कि आप क्या ढूंढ रहे हैं, जैसे किसी से बात करने वाला, आवास या भोजन, और मैं आपको मिलते-जुलते सर्विस दिखाऊँगा। आराम से लें; आपको पहले से किसी सेवा का नाम जानना ज़रूरी नहीं है।",
    campfire: "नमस्ते, मैं Rex हूँ। यहाँ Campfire में शामिल होने के अपने तरीके हैं: आप बस देख और सुन सकते हैं बिना शामिल हुए, टेक्स्ट चैट में शामिल हो सकते हैं, या जब आप तैयार हों तो वॉयस चैट उपयोग कर सकते हैं। यदि आप आमने-सामने कनेक्ट करना चाहें तो इन-ऐप वीडियो चैट की भी सुविधा है — आप चुनते हैं कि किस से बात करनी है और उन्हें स्वीकार करना होगा। एक ध्यान देने योग्य बात: जिस Campfire को आपने चुना है वह आपकी पहुँच से जुड़ा है, इसलिए आपकी Campfire पसंद लॉक हो जाती है। यदि आपको कभी कोई अलग जगह चाहिए हो तो कृपया Juan से बात करें या The Resilience Hub की टीम से संपर्क करें। अपने समय ले सकते हैं — जब चाहें आकर जा सकते हैं।"
  },
  "fil-PH": {
    toolkit: "Maligayang pagdating sa Toolkit — mga bagay na makakatulong sa iyo kapag kailangan mo. Dahan-dahan lang at piliin kung ano ang bagay sa iyo ngayon.",
    guides: "Maligayang pagdating sa iyong mga guide — AI-guided support mula sa mga guide na maaari mong lapitan anumang oras. Piliin ang boses na komportable para sa iyo ngayon.",
    plan: "Ito ang iyong tailor-made na walong linggong plano, batay sa ibinahagi mo tungkol sa buhay, enerhiya, at mga gusto mong maabot. Unti-unti itong umuunlad bawat linggo, nagsisimula nang banayad at nagdadagdag ng praktikal na hakbang sa bilis na bagay sa iyo. Nandito ako para tulungan kang maintindihan ang bawat linggo, sagutin ang iyong mga tanong, at makita ang progreso mo nang walang pressure o panghuhusga.",
    program: "Kumusta, ako si Juan, ang founder ng The Resilience Hub. Libre ang programang ito at ginawa ito para sa iyo. Pakikinggan namin ang pinagdadaanan mo, magbibigay ng praktikal na suporta sa bilis mo, at tutulungan kang makipag-ugnayan sa tamang tao. Kung kailangan mo ng tulong, i-message ang totoong Juan, makipag-usap sa AI guide, o gamitin ang Help Now para sa agarang suporta ng tao.",
    planChoice: "Bago tayo magpatuloy, gusto mo bang gumawa si Carlos ng personal na walong linggong plano para sa iyo? Magtatanong ako nang kaunti para maiangkop ito sa pinagdadaanan mo. Kung gusto mo munang gamitin ang mga guide at Toolkit, ayos lang iyon.",
    chat: "Kumusta, ako ang iyong AI guide. Dahan-dahan lang — maaari tayong mag-usap sa bilis na komportable sa iyo.",
    resources: "Hi, ako si Rex. Pinagsasama ng Support Directory ang crisis help, health services, housing, food, recovery, community groups at iba pang lokal na suporta. Pwede kang mag-browse ayon sa kailangan o gamitin ang search box — i-type lang kung ano ang hinahanap mo sa sarili mong salita, tulad ng someone to talk to, housing o food, at ipapakita ko ang mga tumutugmang serbisyo. Walang madaliang kailangan; puwede kang mag-ikot at hindi mo kailangang malaman muna ang pangalan ng serbisyo.",
    campfire: "Kumusta, ako si Rex. Bago ka pumasok, narito ang mga paraan ng paggamit mo sa Campfire: maaari ka lang manood at makinig nang hindi sumasali, sumali sa text chat, o gumamit ng voice chat kapag handa ka na. Mayroon ding in-app video chat kung gusto mong makipagkita nang harap-harapan — ikaw ang pipili kung kanino makikipag-usap, at kailangan nilang tanggapin. Isang mahinahong paalala: dahil ang Campfire na pinili mo ay naka-ugnay sa iyong access, naka-lock ang iyong napiling Campfire. Kung kailangan mo ng ibang espasyo, makipag-usap kay Juan o kontakin ang team ng The Resilience Hub. Mag-take ng oras — malaya kang pumunta at umalis ayon sa kailangan mo."
  },
  "hr-HR": {
    toolkit: "Dobro došli u Alatke — zbirku stvari koje vam mogu pomoći kada ih trebate. Uzmite vremena i odaberite ono što vam danas odgovara.",
    guides: "Dobro došli među svoje vodiče — podrška uz umjetnu inteligenciju kojoj se možete obratiti kad god vam zatreba. Odaberite glas koji vam danas najviše odgovara.",
    plan: "Ovo je vaš prilagođeni plan od osam tjedana, napravljen prema onome što ste nam rekli o svom životu, energiji i ciljevima. Razvija se iz tjedna u tjedan, počinje nježno i dodaje praktične korake tempom koji vam odgovara. Ovdje sam da vam pomognem razumjeti svaki tjedan, odgovorim na pitanja i primijetite svoj napredak bez pritiska i osuđivanja.",
    program: "Pozdrav, ja sam Juan, osnivač The Resilience Hub-a. Ovaj je program besplatan i napravljen za vas. Slušamo gdje se nalazite, pružamo praktičnu podršku vašim tempom i povezujemo vas s pravim ljudima. Ako trebate pomoć, pošaljite poruku pravom Juanu, razgovarajte s AI vodičem ili upotrijebite Pomoć odmah za hitnu ljudsku podršku.",
    planChoice: "Prije nego nastavimo, želite li da Carlos za vas sastavi osobni plan od osam tjedana? Postavit ću vam nekoliko pitanja kako bi odgovarao onome kroz što prolazite. Ako zasad želite koristiti vodiče i Alatke, i to je potpuno u redu.",
    chat: "Pozdrav, ja sam vaš AI vodič. Uzmite vremena — možemo razgovarati vašim tempom.",
    resources: "Bok, ja sam Rex. Support Directory okuplja pomoć u krizi, zdravstvene usluge, smještaj, hranu, programe oporavka, zajedničke grupe i drugu lokalnu podršku. Možeš pregledavati prema potrebi ili koristiti polje za pretraživanje — upiši što tražiš svojim riječima, npr. nekoga za razgovor, smještaj ili hranu, i pokazat ću ti odgovarajuće usluge. Uzmi si vremena; ne moraš prvo znati ime neke usluge.",
    campfire: "Bok, ja sam Rex. Prije nego što uđeš, evo kako možeš koristiti Campfire: možeš jednostavno promatrati i slušati bez uključivanja, uključiti se u tekstualni chat ili koristiti glasovni chat kad se osjećaš spremno. Postoji i značajka video chata unutar aplikacije ako želiš povezati se licem u lice — ti biraš s kim ćeš razgovarati i ta osoba mora prihvatiti. Jedan blagi podsjetnik: budući da je Campfire koji si odabrao/odabrala povezan s tvojim pristupom, tvoj izbor Campfirea je zaključan. Ako ikada budeš trebala drugačiji prostor, molim te razgovaraj s Juanom ili kontaktiraj tim The Resilience Hub. Uzmi svoje vrijeme — slobodno dolazi i odlaziš kako ti treba."
  },
  "ko-KR": {
    toolkit: "도구 상자에 오신 것을 환영합니다. 필요할 때 도움이 될 수 있는 여러 가지가 있어요. 천천히 둘러보고 오늘 마음에 맞는 것을 골라 보세요.",
    guides: "가이드 공간에 오신 것을 환영합니다. 필요할 때 찾을 수 있는 AI 기반 지원팀이에요. 오늘 편안하게 느껴지는 목소리를 골라 보세요.",
    plan: "이것은 여러분의 삶과 에너지, 이루고 싶은 목표에 대해 알려주신 내용을 바탕으로 만든 맞춤형 8주 계획입니다. 매주 조금씩 나아가며, 처음에는 부드럽게 시작하고 여러분에게 맞는 속도로 실천적인 단계를 더해 갑니다. 매주 내용을 이해하고 질문에 답하며, 부담이나 판단 없이 여러분의 발전을 알아차릴 수 있도록 도와드릴게요.",
    program: "안녕하세요. 저는 The Resilience Hub의 설립자 Juan입니다. 이 프로그램은 무료이며 여러분을 중심으로 만들어졌습니다. 지금 어떤 상황인지 듣고, 여러분의 속도에 맞춰 실질적인 지원을 제공하며, 알맞은 사람들과 연결해 드립니다. 도움이 필요하면 실제 Juan에게 메시지를 보내거나 AI 가이드와 이야기하거나 긴급한 사람의 도움을 위해 Help Now를 이용하세요.",
    planChoice: "계속하기 전에 Carlos가 여러분을 위한 맞춤형 8주 계획을 만들어 드릴까요? 지금 겪고 있는 일에 맞도록 몇 가지 질문을 드릴게요. 당장은 가이드와 도구 상자만 사용하고 싶다면 그것도 괜찮습니다.",
    chat: "안녕하세요. 저는 여러분의 AI 가이드입니다. 천천히 하세요. 여러분의 속도에 맞춰 이야기할 수 있어요.",
    resources: "안녕하세요, 저는 Rex입니다. Support Directory는 위기 지원, 의료 서비스, 주거, 식료품 지원, 회복 프로그램, 지역 커뮤니티 그룹 등 지역의 다양한 도움 자원을 모아놓은 곳입니다. 필요별로 찾아보거나 검색창을 사용하실 수 있어요 — 누군가와 이야기할 사람, 주거 또는 식료품처럼 평소 말하듯 원하는 것을 입력하면 관련 서비스를 보여드릴게요. 천천히 둘러보세요; 먼저 서비스 이름을 알 필요는 없습니다.",
    campfire: "안녕하세요, 저는 Rex입니다. 입장하기 전에 Campfire를 이용하는 방법을 안내드릴게요: 참여하지 않고 그냥 보고 듣기만 하실 수 있고, 텍스트 채팅에 참여하거나 준비가 되셨을 때 음성 채팅을 이용하실 수 있습니다. 얼굴을 보고 연결하고 싶다면 앱 내 화상 채팅 기능도 있는데, 대화를 나눌 상대를 직접 선택하시면 되고 상대의 수락이 필요합니다. 한 가지 부드러운 안내 말씀 드리자면: 선택하신 Campfire는 여러분의 접근 권한과 연결되어 있어 선택이 고정됩니다. 다른 공간이 필요하시면 언제든 Juan이나 Hub 팀에 말씀해 주세요. 천천히 하세요 — 필요할 때 언제든 오고 가실 수 있습니다."
  },
  "ja-JP": {
    toolkit: "ツールキットへようこそ。必要なときに役立つものを集めています。急がずに、今日の自分に合うものを選んでください。",
    guides: "ガイドのページへようこそ。必要なときに頼れるAIガイドのサポートです。今日は安心できる声を選んでください。",
    plan: "これは、あなたが話してくれた生活、エネルギー、目指したいことをもとに作る、あなた専用の8週間プランです。毎週少しずつ進み、最初は無理なく、あなたに合うペースで実践的な一歩を加えていきます。毎週の内容を理解し、質問に答え、プレッシャーや批判なく進歩に気づけるように、ここで支えます。",
    program: "こんにちは。The Resilience Hubの創設者、Juanです。このプログラムは無料で、あなたを中心に作られています。今の状況を聞き、あなたのペースで実際的なサポートを考え、適切な人につなぎます。助けが必要なときは、本物のJuanにメッセージを送るか、AIガイドに話しかけるか、緊急の人の支援にはHelp Nowを使ってください。",
    planChoice: "先に進む前に、Carlosにあなた専用の8週間プランを作ってもらいませんか。今抱えていることに合わせるため、いくつか質問します。まずはガイドやツールキットだけ使いたい場合も、もちろん大丈夫です。",
    chat: "こんにちは。あなたのAIガイドです。急がなくて大丈夫。あなたのペースで話しましょう。",
    resources: "こんにちは、レックスです。サポートディレクトリは、危機対応、医療サービス、住まい、食料、リカバリー、コミュニティグループなどの地域の支援をまとめています。必要に応じて項目別に探せますし、検索ボックスを使っても構いません — 「話し相手」「住まい」「食べ物」のように自分の言葉で探してみてください。該当するサービスをお見せします。慌てずで大丈夫、最初にサービス名を知らなくてもOKです。",
    campfire: "こんにちは、レックスです。入る前に、Campfireの利用方法をお伝えします：見て聞くだけで参加しなくても大丈夫ですし、テキストチャットに参加することも、準備ができたらボイスチャットを使うこともできます。対面でつながりたい場合はアプリ内のビデオチャット機能もあります—話したい相手を自分で選び、その相手の承認が必要です。ひとつだけお知らせがあります：選択したCampfireはあなたのアクセスに紐づいているため、その選択は固定されます。もし別のスペースが必要なら、JuanかHubチームにご相談ください。どうぞご自分のペースで—必要なときに出入りして構いません。"
  },
  "id-ID": {
    toolkit: "Selamat datang di Toolkit — kumpulan hal yang bisa membantu saat kamu membutuhkannya. Luangkan waktu dan pilih yang terasa tepat untukmu hari ini.",
    guides: "Selamat datang di panduanmu — dukungan berbasis AI dari tim yang bisa kamu datangi kapan pun kamu butuh. Pilih suara yang terasa nyaman hari ini.",
    plan: "Ini adalah rencana delapan minggu yang dibuat khusus untukmu, berdasarkan cerita tentang hidup, energi, dan tujuanmu. Rencana ini berkembang setiap minggu, dimulai dengan lembut dan menambahkan langkah praktis sesuai ritmemu. Aku di sini untuk membantu memahami setiap minggu, menjawab pertanyaan, dan melihat kemajuanmu tanpa tekanan atau penilaian.",
    program: "Hai, aku Juan, pendiri The Resilience Hub. Program ini gratis dan dibuat untukmu. Kami mendengarkan keadaanmu, memberi dukungan praktis sesuai ritmemu, dan menghubungkanmu dengan orang yang tepat. Jika butuh bantuan, kirim pesan kepada Juan yang asli, bicara dengan panduan AI, atau gunakan Help Now untuk dukungan manusia yang mendesak.",
    planChoice: "Sebelum melanjutkan, apakah kamu ingin Carlos membuat rencana delapan minggu yang khusus untukmu? Aku akan menanyakan beberapa hal agar sesuai dengan yang sedang kamu hadapi. Jika ingin memakai panduan dan Toolkit dulu, itu juga tidak apa-apa.",
    chat: "Hai, aku panduan AI-mu. Santai saja — kita bisa berbicara dengan ritmemu.",
    resources: "Hai, saya Rex. Support Directory mengumpulkan bantuan krisis, layanan kesehatan, perumahan, makanan, pemulihan, kelompok komunitas, dan dukungan lokal lainnya. Anda bisa mencari berdasarkan kebutuhan atau pakai kotak pencarian — ketik apa yang Anda cari dengan kata-kata sendiri, misalnya seseorang untuk diajak bicara, perumahan, atau makanan, dan saya akan menunjukkan layanan yang sesuai. Ambil waktu Anda; Anda tidak perlu tahu nama layanan terlebih dulu.",
    campfire: "Hai, saya Rex. Sebelum masuk, ini cara-cara kamu bisa menggunakan Campfire: kamu bisa hanya menonton dan mendengarkan tanpa ikut, bergabung ke obrolan teks, atau menggunakan obrolan suara ketika kamu siap. Ada juga fitur obrolan video dalam aplikasi jika kamu ingin terhubung tatap muka — kamu memilih siapa yang diajak bicara, dan mereka harus menerima. Satu pengingat lembut: karena Campfire yang kamu pilih terkait dengan aksesmu, pilihan Campfire itu dikunci. Jika kamu membutuhkan ruang lain, silakan bicara dengan Juan atau hubungi tim The Resilience Hub. Ambil waktumu — kamu dipersilakan untuk datang dan pergi sesuai kebutuhan."
  },
  "th-TH": {
    toolkit: "ยินดีต้อนรับสู่ชุดเครื่องมือ ที่รวมสิ่งต่าง ๆ ซึ่งช่วยคุณได้เมื่อจำเป็น ค่อย ๆ ดูและเลือกสิ่งที่เหมาะกับคุณในวันนี้ได้เลย",
    guides: "ยินดีต้อนรับสู่ผู้แนะนำของคุณ นี่คือการสนับสนุนด้วย AI จากทีมที่คุณติดต่อได้เมื่อจำเป็น เลือกเสียงที่ทำให้คุณรู้สึกสบายในวันนี้",
    plan: "นี่คือแผนแปดสัปดาห์ที่ออกแบบเฉพาะสำหรับคุณ จากสิ่งที่คุณเล่าเกี่ยวกับชีวิต พลังงาน และเป้าหมายของคุณ แผนจะค่อย ๆ พัฒนาในแต่ละสัปดาห์ เริ่มอย่างอ่อนโยนและเพิ่มขั้นตอนที่ทำได้จริงตามจังหวะของคุณ ฉันอยู่ตรงนี้เพื่อช่วยให้คุณเข้าใจแต่ละสัปดาห์ ตอบคำถาม และมองเห็นความก้าวหน้าโดยไม่กดดันหรือตัดสิน",
    program: "สวัสดี ฉันชื่อ Juan ผู้ก่อตั้ง The Resilience Hub โปรแกรมนี้ฟรีและสร้างขึ้นเพื่อคุณ เรารับฟังสถานการณ์ของคุณ ให้การสนับสนุนที่ทำได้จริงตามจังหวะของคุณ และช่วยเชื่อมต่อคุณกับคนที่เหมาะสม หากต้องการความช่วยเหลือ ให้ส่งข้อความหา Juan ตัวจริง พูดคุยกับผู้แนะนำ AI หรือใช้ Help Now เพื่อรับการช่วยเหลือฉุกเฉินจากคนจริง",
    planChoice: "ก่อนจะไปต่อ คุณอยากให้ Carlos จัดทำแผนแปดสัปดาห์เฉพาะสำหรับคุณไหม ฉันจะถามคำถามเล็กน้อยเพื่อให้แผนเหมาะกับสิ่งที่คุณกำลังเผชิญ หากอยากใช้ผู้แนะนำและชุดเครื่องมือไปก่อน ก็ไม่เป็นไรเลย",
    chat: "สวัสดี ฉันคือผู้แนะนำ AI ของคุณ ค่อย ๆ ไปได้เลย เราคุยกันตามจังหวะของคุณได้",
    resources: "สวัสดี ฉันชื่อ Rex ไดเรกทอรีช่วยเหลือนำรวมบริการช่วยในภาวะวิกฤต บริการด้านสุขภาพ ที่พัก อาหาร การฟื้นฟู กลุ่มชุมชน และการช่วยเหลือท้องถิ่นอื่นๆ คุณสามารถเรียกดูตามความต้องการหรือใช้ช่องค้นหา — พิมพ์สิ่งที่คุณกำลังมองหาเป็นคำของคุณเอง เช่น คนให้คุยด้วย ที่พัก หรืออาหาร แล้วฉันจะแสดงบริการที่ตรงกันให้ ไม่ต้องรีบ; คุณไม่จำเป็นต้องรู้ชื่อบริการก่อนก็ได้",
    campfire: "สวัสดี ผมชื่อ Rex ก่อนเข้ามา ขอแนะนำวิธีการใช้ Campfire: คุณสามารถแค่นั่งดูและฟังโดยไม่เข้าร่วม พิมพ์คุยในแชทข้อความ หรือใช้แชทเสียงเมื่อพร้อม นอกจากนี้มีฟีเจอร์วิดีโอแชทในแอปถ้าต้องการเชื่อมต่อแบบเห็นหน้า — คุณเป็นคนเลือกว่าจะคุยกับใคร และอีกฝ่ายต้องกดยอมรับ ขอย้ำอย่างอ่อนโยน: เพราะ Campfire ที่คุณเลือกเชื่อมกับการเข้าถึงของคุณ ตัวเลือก Campfire จะถูกล็อกไว้ หากต้องการพื้นที่อื่น โปรดคุยกับ Juan หรือ ติดต่อทีม The Resilience Hub ใช้เวลาตามสบาย — คุณสามารถเข้ามาและออกได้ตามต้องการ."
  }
};
function spokenIntro(key, fallback, lang = __speechLang) {
  return localizedSpeech(key, AUTO_INTRO_SPEECH[lang]?.[key] || AUTO_INTRO_SPEECH["en-AU"][key] || fallback);
}

// This is a valid 50 ms 8 kHz WAV with real silent samples. The old zero-length WAV
// could not establish an iOS audio session, even though more permissive browsers accepted it.
const __SILENT = "data:audio/wav;base64,UklGRrQBAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YZABAACA" + "gICA".repeat(133);
function getTtsAudio() {
  if (typeof window === "undefined") return null;
  if (!__ttsAudio) { __ttsAudio = new Audio(); __ttsAudio.preload = "auto"; }
  return __ttsAudio;
}
function primeAudio() {
  // Play a short valid silent clip during a real tap/click to unlock iOS Safari's
  // media session. A genuine WAV matters here: iOS does not reliably treat an
  // empty/zero-duration source as user-initiated playback.
  if (typeof window === "undefined") return Promise.resolve(false);
  if (__primePromise) return __primePromise;
  const a = getTtsAudio();
  if (!a) return Promise.resolve(false);
  // Never replace a guide's real voice with the silent unlock clip mid-speech.
  if (!a.paused && a.currentSrc && a.currentSrc !== __SILENT) return Promise.resolve(true);
  __primePromise = new Promise((resolve) => {
    try {
      const keep = { onplay: a.onplay, onended: a.onended, onerror: a.onerror };
      let settled = false;
      let timer = null;
      const finish = (ok) => {
        if (settled) return;
        settled = true;
        if (timer) clearTimeout(timer);
        try { a.pause(); a.currentTime = 0; a.removeAttribute("src"); a.load(); } catch {}
        a.onplay = keep.onplay; a.onended = keep.onended; a.onerror = keep.onerror;
        __primePromise = null;
        if (ok) __audioUnlocked = true;
        resolve(ok);
      };
      a.onplay = null;
      a.onended = () => finish(true);
      a.onerror = () => finish(false);
      a.src = __SILENT;
      a.currentTime = 0;
      const p = a.play();
      if (p && p.then) {
        p.then(() => { timer = setTimeout(() => finish(true), 90); }, () => finish(false));
      } else {
        timer = setTimeout(() => finish(true), 90);
      }
    } catch {
      __primePromise = null;
      resolve(false);
    }
  });
  return __primePromise;
}
let __unlockHandler = null;
function unlockAudio() {
  // Keep trying on each early gesture until a silent play actually SUCCEEDS.
  // (Previously this ran once and removed its listeners even if that first
  // attempt was blocked — which left the very first guide line of a session
  // silent on picky phones until you pressed repeat. Now it retries until it
  // genuinely unlocks, so the first reply speaks automatically.)
  if (__audioUnlocked || typeof window === "undefined") return;
  const a = getTtsAudio();
  // Critical: never hijack the shared audio element to "test-unlock" it while
  // a guide's real voice is actually mid-playback. primeAudio() swaps in a
  // silent clip and clears the handlers to check playback works — which, if
  // it ran on top of a real reply, silently killed that reply on the very
  // next touch, scroll, or tap anywhere on screen (including the composer)
  // and never resumed it. Skip this attempt and just try again next gesture.
  if (a && !a.paused) return;
  primeAudio().then((ok) => {
    if (!ok) return; // still blocked — leave listeners attached; next gesture retries
    __audioUnlocked = true;
    ["pointerdown", "touchend", "click", "keydown"].forEach((ev) => window.removeEventListener(ev, __unlockHandler));
  });
}
if (typeof window !== "undefined") {
  __unlockHandler = () => unlockAudio();
  ["pointerdown", "touchend", "click", "keydown"].forEach((ev) => window.addEventListener(ev, __unlockHandler, { passive: true }));
}

// Guide speech is fetched from the voice service per line, which adds a network
// round-trip before each one starts. Cache the audio and let callers pre-fetch
// the NEXT line while the current one plays, so playback starts instantly.
const __ttsCache = new Map(); // "voiceId|text" -> object URL
const __ttsPending = new Map(); // same key -> in-flight request, preventing duplicate fetches during prefetch/playback
const __TTS_CACHE_MAX = 24;
async function fetchTtsUrl(text, voiceId, languageCode = __speechLang, voiceGender = "MALE") {
  const lang = languageCode || __speechLang;
  const gender = voiceGender === "FEMALE" ? "FEMALE" : "MALE";
  const key = lang + "|" + gender + "|" + voiceId + "|" + text;
  const hit = __ttsCache.get(key);
  if (hit) return hit;
  const pending = __ttsPending.get(key);
  if (pending) return pending;
  const request = (async () => {
    let lastError;
    for (let attempt = 0; attempt < 3; attempt += 1) {
      try {
        const res = await fetch("/api/tts", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ text, voiceId, languageCode: lang, voiceGender: gender }),
        });
        if (!res.ok) throw new Error(`tts_failed_${res.status}`);
        const blob = await res.blob();
        const url = URL.createObjectURL(blob);
        __ttsCache.set(key, url);
        if (__ttsCache.size > __TTS_CACHE_MAX) {
          const oldestKey = __ttsCache.keys().next().value;
          const oldUrl = __ttsCache.get(oldestKey);
          __ttsCache.delete(oldestKey);
          try { URL.revokeObjectURL(oldUrl); } catch {}
        }
        return url;
      } catch (error) {
        lastError = error;
        if (attempt < 2) await new Promise((resolve) => setTimeout(resolve, attempt === 0 ? 300 : 900));
      }
    }
    throw lastError || new Error("tts_failed");
  })();
  __ttsPending.set(key, request);
  try { return await request; }
  finally { __ttsPending.delete(key); }
}

// Split a reply into short speakable chunks so playback can start after the
// FIRST sentence instead of waiting for the whole reply to synthesise.
const voiceDebug = (...args) => { try { if (import.meta.env && import.meta.env.DEV) console.debug("[RH voice]", ...args); } catch {} };

function cleanTranscript(text) {
  const raw = String(text || '').replace(/\s+/g, ' ').trim();
  if (!raw) return '';
  const words = raw.split(' ');
  const out = [];
  for (const word of words) {
    const prev = out[out.length - 1];
    if (prev && word.length > 1 && prev.replace(/[.,!?;:]+$/g, '').toLowerCase() === word.replace(/^[.,!?;:]+/g, '').toLowerCase()) continue;
    out.push(word);
  }
  const half = Math.floor(out.length / 2);
  if (out.length > 3 && out.length % 2 === 0 && out.slice(0, half).join(' ').toLowerCase() === out.slice(half).join(' ').toLowerCase()) return out.slice(0, half).join(' ');
  return out.join(' ');
}

function splitForTts(text, maxChars = 260) {
  const clean = String(text || "").replace(/\s+/g, " ").trim();
  if (!clean) return [];
  const sentences = clean.match(/[^.!?…]+[.!?…]+(?:["')\]]+)?|\S[^.!?…]*$/g) || [clean];
  const chunks = [];
  let cur = "";
  const pushWords = (value) => {
    const words = String(value || "").trim().split(/\s+/).filter(Boolean);
    for (const word of words) {
      const candidate = (cur ? cur + " " : "") + word;
      if (candidate.length > maxChars && cur.trim()) {
        chunks.push(cur.trim());
        cur = word;
      } else cur = candidate;
    }
  };
  for (const s0 of sentences) {
    const s = s0.trim();
    if (!s) continue;
    if (((cur ? cur + " " : "") + s).length > maxChars && cur.trim()) {
      chunks.push(cur.trim()); cur = "";
    }
    // A single long sentence is split safely at word boundaries rather than
    // sent as an oversized TTS request that can be truncated by a provider.
    if (s.length > maxChars) pushWords(s);
    else cur = (cur ? cur + " " : "") + s;
  }
  if (cur.trim()) chunks.push(cur.trim());
  return chunks;
}

function stopGuideSpeechForCall() {
  try { window.dispatchEvent(new Event("rh:stop-voice")); } catch {}
}

function useVoice(voiceOn) {
  const [speaking, setSpeaking] = useState(false);
  const [paused, setPaused] = useState(false);
  const audioRef = useRef(null);
  const reqRef = useRef(0);
  const playbackRef = useRef(0);
  const recoveryTimerRef = useRef(null);
  const manualPauseRef = useRef(false);

  const stop = useCallback(() => {
    // Invalidate pending TTS fetches as well as the audio currently attached to
    // the element. Without this generation guard, a late chunk can restart
    // after a route change, replay tap, or emergency-call stop.
    playbackRef.current += 1;
    __synthEpoch++;
    manualPauseRef.current = false;
    if (recoveryTimerRef.current) { clearTimeout(recoveryTimerRef.current); recoveryTimerRef.current = null; }
    try { if (typeof window !== "undefined" && window.speechSynthesis) window.speechSynthesis.cancel(); } catch {}
    try {
      if (audioRef.current) {
        const a = audioRef.current;
        a.onplay = null; a.onpause = null; a.onstalled = null; a.onwaiting = null; a.onended = null; a.onerror = null; // no queued event can fire after this
        a.pause(); a.removeAttribute("src");
        // iOS Safari can otherwise keep the page's audio session locked in
        // "playback" mode after a guide's voice plays, which silently blocks
        // the mic from capturing anything on the very next Speech Recognition
        // attempt (button lights up, nothing gets heard). Explicitly load()-ing
        // an empty source forces iOS to release the session back for recording.
        try { a.load(); } catch {}
      }
      audioRef.current = null;
    } catch {}
    setSpeaking(false); setPaused(false);
  }, []);

  // Emergency calls take priority over every guide voice request, including
  // audio that is still being fetched or queued for playback.
  useEffect(() => {
    if (typeof window === "undefined") return undefined;
    const stopForCall = () => stop();
    window.addEventListener("rh:stop-voice", stopForCall);
    return () => window.removeEventListener("rh:stop-voice", stopForCall);
  }, [stop]);

  // Pause/resume the current speech. Works for both the real audio element and
  // the browser fallback voice. Returns true if it did something.
  const pauseResume = useCallback(() => {
    try {
      if (audioRef.current) {
        const a = audioRef.current;
        // Once a clip has ended it cannot be "resumed". Clear the reference so
        // tapping the bubble starts a clean replay instead — particularly important on iOS.
        if (a.ended) { audioRef.current = null; return false; }
        if (a.paused) {
          manualPauseRef.current = false;
          const p = a.play();
          if (p && p.catch) p.catch(() => { if (audioRef.current === a) audioRef.current = null; setPaused(false); });
          setPaused(false);
        } else { manualPauseRef.current = true; a.pause(); setPaused(true); }
        return true;
      }
      if (typeof window !== "undefined" && window.speechSynthesis && window.speechSynthesis.speaking) {
        if (window.speechSynthesis.paused) { manualPauseRef.current = false; window.speechSynthesis.resume(); setPaused(false); }
        else { manualPauseRef.current = true; window.speechSynthesis.pause(); setPaused(true); }
        return true;
      }
    } catch {}
    return false;
  }, []);

  const browserSpeak = useCallback((text, char, onDone) => {
    if (typeof window === "undefined" || !window.speechSynthesis) { if (onDone) onDone(); return; }
    const myEpoch = ++__synthEpoch;
    manualPauseRef.current = false;
    try { window.speechSynthesis.cancel(); } catch {}
    // Chrome/WebKit have a known race where speak() called immediately after
    // cancel() can let the old and new utterances both briefly play. A short
    // delay before speaking lets the cancel actually take effect first.
    setTimeout(() => {
      if (myEpoch !== __synthEpoch) return; // superseded while we waited — the newer request owns onDone now
      try {
        const u = new SpeechSynthesisUtterance(text);
        u.pitch = char?.voice?.pitch ?? 1; u.rate = char?.voice?.rate ?? 1; u.lang = __speechLang;
        u.onstart = () => { if (myEpoch === __synthEpoch) { __lastVoiceAt = Date.now(); setSpeaking(true); } };
        u.onpause = () => {
          if (myEpoch !== __synthEpoch || manualPauseRef.current) return;
          setTimeout(() => {
            if (myEpoch === __synthEpoch && !manualPauseRef.current && window.speechSynthesis?.paused) {
              try { window.speechSynthesis.resume(); } catch {}
            }
          }, 650);
        };
        u.onend = () => { if (myEpoch === __synthEpoch) { setSpeaking(false); if (onDone) onDone(); } };
        window.speechSynthesis.speak(u);
      } catch { if (myEpoch === __synthEpoch && onDone) onDone(); }
    }, 80);
  }, []);

  const speak = useCallback(async (text, char, onDone, force) => {
    if ((!voiceOn && !force) || !text) { if (onDone) onDone(); return; }
    const myReq = ++reqRef.current;
    // If a tap has just started the iPhone unlock clip, let that short, genuine
    // playback finish before replacing the shared element with the guide's voice.
    // This preserves the user gesture that Safari requires for later asynchronous audio.
    if (__primePromise) await __primePromise;
    if (myReq !== reqRef.current) return;
    stop();
    setPaused(false);
    const myPlayback = playbackRef.current;
    const stale = () => myReq !== reqRef.current || myPlayback !== playbackRef.current;

    // Prefer natural voices when the guide has a voiceId; fall back to the
    // browser voice if the key isn't set, the call fails, or playback is blocked.
    if (char && char.voiceId) {
      // Carlos’s natural voice sounds better when it can carry a few related
      // sentences in one clip. Short 260-character chunks create an audible
      // fetch/load handoff between nearly every sentence. Keep the shorter
      // chunks for the other guides so their first response still starts fast.
      const chunks = splitForTts(text, Number(char.ttsMaxChars) || (char.slug === "carlos" ? 440 : 260));
      const first = chunks[0] || text;
      // The first TTS request after a long break can include a cold serverless
      // function, provider connection, and Android audio wake-up. Do not mistake
      // that normal cold-start window for a missing Google voice.
      const firstVoiceWait = String(char.voiceId).startsWith("fish:") ? 9000 : 8000;
      try {
        // Start the first short request immediately. The remaining response no
        // longer blocks the first spoken sentence; the next chunk is warmed in
        // parallel while this one is synthesising/playing.
        // Warm every remaining chunk in parallel. Previously only the second
        // chunk was prefetched, so longer replies could pause after sentence
        // two while the following audio was still being generated.
        const chunkPromises = chunks.map(() => null);
        if (chunks.length) chunkPromises[0] = fetchTtsUrl(chunks[0], char.voiceId, __speechLang, char.voiceGender);
        const playChunk = async (index, urlPromise, retry = 0) => {
          if (stale()) return;
          const chunk = chunks[index] || text;
          // A Fish clone is natural for its English persona. In another
          // selected language the server deliberately uses Google multilingual
          // TTS instead, so browser speech is an appropriate final fallback.
          let url;
          try {
            const audioPromise = urlPromise || fetchTtsUrl(chunk, char.voiceId, __speechLang, char.voiceGender);
            if (index === 0) {
              const firstResult = await Promise.race([
                audioPromise.then((value) => ({ kind: "audio", value })),
                new Promise((resolve) => setTimeout(() => resolve({ kind: "timeout" }), firstVoiceWait)),
              ]);
              if (firstResult.kind === "timeout") {
                audioPromise.catch(() => {});
                if (!stale()) browserSpeak(text, char, onDone);
                return;
              }
              url = firstResult.value;
            } else url = await audioPromise;
          }
          catch {
            if (!stale()) {
              const continueAfterFallback = index + 1 < chunks.length
                ? () => playChunk(index + 1, chunkPromises[index + 1])
                : onDone;
              browserSpeak(chunk, char, continueAfterFallback);
            }
            return;
          }
          if (stale()) return;
          if (index + 1 < chunks.length && !chunkPromises[index + 1]) {
            chunkPromises[index + 1] = fetchTtsUrl(chunks[index + 1], char.voiceId, __speechLang, char.voiceGender);
          }
          const audio = getTtsAudio() || new Audio();
          audioRef.current = audio;
          const continueAfterChunk = index + 1 < chunks.length
            ? () => playChunk(index + 1, chunkPromises[index + 1])
            : onDone;
          const scheduleAudioRecovery = () => {
            if (recoveryTimerRef.current || manualPauseRef.current || stale() || audio.ended) return;
            // Do not interfere with the initial load/play handshake. This path is
            // only for a clip that was already making progress and then stalled.
            if (audio.currentTime <= 0.05) return;
            recoveryTimerRef.current = setTimeout(() => {
              recoveryTimerRef.current = null;
              if (stale() || manualPauseRef.current || audioRef.current !== audio || audio.ended) return;
              try {
                const retryPlay = audio.play();
                if (retryPlay?.catch) {
                  retryPlay.catch(() => {
                    if (!stale() && audioRef.current === audio && !manualPauseRef.current) {
                      browserSpeak(chunk, char, continueAfterChunk);
                    }
                  });
                }
              } catch {
                if (!stale() && audioRef.current === audio && !manualPauseRef.current) {
                  browserSpeak(chunk, char, continueAfterChunk);
                }
              }
            }, 650);
          };
          audio.onplay = () => { if (recoveryTimerRef.current) { clearTimeout(recoveryTimerRef.current); recoveryTimerRef.current = null; } manualPauseRef.current = false; try { window.speechSynthesis && window.speechSynthesis.cancel(); } catch {} __lastVoiceAt = Date.now(); setSpeaking(true); };
          audio.onpause = scheduleAudioRecovery;
          audio.onstalled = scheduleAudioRecovery;
          audio.onwaiting = scheduleAudioRecovery;
          audio.onended = () => {
            if (recoveryTimerRef.current) { clearTimeout(recoveryTimerRef.current); recoveryTimerRef.current = null; }
            if (stale()) return;
            if (audioRef.current === audio) audioRef.current = null;
            if (index + 1 < chunks.length) {
              // Fetch the following chunk just-in-time; the prior prefetch makes
              // this normally a cache hit and keeps the transition quick.
              if (!chunkPromises[index + 1]) chunkPromises[index + 1] = fetchTtsUrl(chunks[index + 1], char.voiceId, __speechLang, char.voiceGender);
              playChunk(index + 1, chunkPromises[index + 1]);
            } else {
              setSpeaking(false);
              if (onDone) onDone();
            }
          };
          audio.onerror = () => {
            if (audioRef.current === audio) audioRef.current = null;
            if (stale()) return;
            // A transient iOS/network decode error should not turn into a
            // half-finished sentence. Retry this exact chunk once before using
            // the browser voice fallback or moving on.
            if (retry < 1) {
              setTimeout(() => { if (!stale()) playChunk(index, urlPromise, retry + 1); }, 120);
              return;
            }
            if (index + 1 < chunks.length) browserSpeak(chunk, char, continueAfterChunk);
            else { setSpeaking(false); browserSpeak(chunk, char, onDone); }
          };
          try {
            audio.src = url;
            audio.currentTime = 0;
            try { audio.load(); } catch {}
            await audio.play();
            return;
          }
          catch {
            try {
              if (!__audioUnlocked) await primeAudio();
              if (stale()) return;
              audio.src = url;
              audio.currentTime = 0;
              try { audio.load(); } catch {}
              await audio.play();
              return;
            }
            catch {
              if (!stale()) {
                const continueAfterFallback = index + 1 < chunks.length
                  ? () => playChunk(index + 1, chunkPromises[index + 1])
                  : onDone;
                browserSpeak(chunk, char, continueAfterFallback);
              }
            }
          }
        };
        await playChunk(0, chunkPromises[0]);
        return;
      } catch { /* fall through to browser voice */ }
      if (stale()) return;
    }
    browserSpeak(text, char, onDone);
  }, [voiceOn, stop, browserSpeak]);

  // Warm the cache for a line we're about to need (no playback).
  const prefetch = useCallback((text, char) => {
    if (!voiceOn || !text || !char || !char.voiceId) return;
    fetchTtsUrl(text, char.voiceId, __speechLang, char.voiceGender).catch(() => {});
  }, [voiceOn]);

  return { speak, stop, speaking, paused, pauseResume, prefetch };
}

function HoldToTalk({ onText, onStart, size = 52 }) {
  const [listening, setListening] = useState(false);
  const [err, setErr] = useState(null);
  const recRef = useRef(null);
  const committedRef = useRef("");   // finalized speech accumulated across this hold
  const submittedRef = useRef(false); // one commit maximum per hold
  const heldRef = useRef(false);     // true while the button is actually held
  const supported = typeof window !== "undefined" && (window.SpeechRecognition || window.webkitSpeechRecognition);

  // Chrome/Android's `continuous: true` mode can silently auto-restart and
  // re-deliver overlapping results, which is what causes runaway repeated
  // text on longer holds. Instead we run short NON-continuous sessions and
  // manually chain them back-to-back while the button is held, only ever
  // appending brand-new finalized text — never re-reading old results.
  const runSession = () => {
    if (!heldRef.current) return;
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent || "") || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
    let r;
    try { r = new SR(); } catch { setErr("Couldn't start the mic."); setListening(false); return; }
    voiceDebug("tap session created");
    // Android Chrome can replay finalized results when a continuous session is
    // auto-restarted. One recognition session per tap is more reliable than
    // trying to keep the microphone alive indefinitely; onend submits the text
    // that was captured so a long pause cannot create duplicate paragraphs.
    r.lang = __speechLang; r.interimResults = true; r.continuous = false;
    let sessionFinal = "", interimText = "";
    r.onresult = (e) => {
      // Rebuild this session's text from scratch each update — idempotent, so a
      // sentence is never re-added — and keep the trailing interim for the tail.
      let f = "", it = "";
      for (let i = 0; i < e.results.length; i++) {
        const res = e.results[i]; if (!res || !res[0]) continue;
        if (res.isFinal) f += res[0].transcript + " "; else it += res[0].transcript;
      }
      sessionFinal = f.trim(); interimText = it;
    };
    r.onerror = (e) => {
      if (e && (e.error === "not-allowed" || e.error === "service-not-allowed")) {
        setErr("Mic access is blocked — check your browser/site permissions.");
        heldRef.current = false;
      } else if (e && e.error) {
        voiceDebug("tap recognition error", e.error);
      }
    };
    r.onend = () => {
      recRef.current = null;
      // On iPhone, tapping to stop can arrive while the last phrase is still
      // interim. Keep it rather than silently submitting an empty message.
      const seg = (sessionFinal || interimText).trim();
      if (seg) committedRef.current = (committedRef.current + " " + seg).trim();
      sessionFinal = ""; interimText = "";
      if (heldRef.current && isIOS) {
        // Chain short sessions while the button remains active, but yield to
        // WebKit briefly so it can release the previous recognition instance.
        setTimeout(() => { if (heldRef.current && !recRef.current) runSession(); }, 60);
        return;
      }
      heldRef.current = false;
      clearInterval(watchdog.current);
      setListening(false);
      const t = cleanTranscript(committedRef.current);
      if (t && !submittedRef.current) { submittedRef.current = true; voiceDebug("tap transcript submitted", t); onText(t); }
      else if (t) voiceDebug("tap duplicate transcript ignored");
    };
    try { recRef.current = r; r.start(); setListening(true); }
    catch { recRef.current = null; /* start raced with a previous stop — the watchdog revives it */ }
  };

  const watchdog = useRef(null);
  // iOS WebKit has a known issue where, after the page has played sound
  // through an <audio> element (a guide's voice reply), a later Speech
  // Recognition session can start "successfully" — button lights up — but
  // never actually receives any audio, because the OS-level audio session
  // is still routed for playback rather than recording. Briefly grabbing
  // (and instantly releasing) a real getUserMedia mic stream first forces
  // iOS to hand the session back to recording mode before Speech Recognition
  // tries to use it. Permission is already granted at this point, so this
  // resolves near-instantly and never re-prompts; it's a no-op on browsers
  // that don't need it.
  const wakeMic = () => new Promise((resolve) => {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) { resolve(); return; }
    let done = false;
    const finish = () => { if (done) return; done = true; resolve(); };
    navigator.mediaDevices.getUserMedia({ audio: true })
      .then((stream) => { stream.getTracks().forEach((t) => t.stop()); finish(); })
      .catch(() => finish());
    setTimeout(finish, 700); // never block the mic button longer than this
  });
  const start = () => {
    if (!supported) { setErr("Voice input isn't supported here — please type."); return; }
    if (onStart) onStart();
    setErr(null); committedRef.current = ""; submittedRef.current = false; heldRef.current = true;
    // Start inside the original tap gesture. Waiting for getUserMedia() or a
    // timeout before calling SpeechRecognition.start() can lose WebKit's user
    // activation and leave the button red but completely silent.
    runSession();
    // If the just-finished guide audio left iOS's audio session in playback mode,
    // use the microphone wake-up only as a recovery attempt after the immediate
    // start has failed. This path never delays the first recognition attempt.
    setTimeout(() => {
      if (!heldRef.current || recRef.current) return;
      wakeMic().then(() => { if (heldRef.current && !recRef.current) runSession(); });
    }, 180);
    // Browsers cap a single listening session (~1 min, and they stop on pauses).
    // This keeps the mic alive no matter how long someone talks: if a session has
    // ended and a restart didn't take, revive it. Nobody gets cut off mid-sentence.
    clearInterval(watchdog.current);
    watchdog.current = setInterval(() => {
      if (heldRef.current && !recRef.current) runSession();
    }, 1000);
  };
  const stop = () => {
    heldRef.current = false;
    clearInterval(watchdog.current);
    try { recRef.current && recRef.current.stop(); } catch {}
  };
  // Tap to start, tap again to finish & send. heldRef is set synchronously in
  // start()/stop(), so consecutive taps toggle reliably regardless of React state timing.
  const toggle = () => { if (heldRef.current) stop(); else start(); };
  useEffect(() => () => clearInterval(watchdog.current), []);

  return (
    <div style={{ display: "flex", flexDirection: "column", alignItems: "center" }}>
      <button
        onPointerDown={(event) => { event.preventDefault(); toggle(); }}
        onContextMenu={(event) => event.preventDefault()}
        aria-label={listening ? "Tap to stop and send" : "Tap to talk"}
        style={{ width: size, height: size, borderRadius: "50%", border: "none", cursor: "pointer",
          background: listening ? "#e5484d" : "#fff", color: listening ? "#fff" : T.ink,
          boxShadow: T.soft, display: "grid", placeItems: "center",
          animation: listening ? "rh-glow 1.2s ease-in-out infinite" : "none", touchAction: "none",
          userSelect: "none", WebkitUserSelect: "none", WebkitTouchCallout: "none",
          WebkitTapHighlightColor: "transparent" }}>
        {listening ? <Square size={20} /> : <Mic size={20} />}
      </button>
      {err && <span style={{ fontSize: 11, color: "#c0392b", marginTop: 4, maxWidth: 120, textAlign: "center" }}>{err}</span>}
    </div>
  );
}

/* ---------- toolkit (anxiety support) ---------- */
function BackBtn({ onBack, label }) {
  const destination = label || __backDestinationLabel || "Home";
  return (
    <button onClick={onBack} style={{ display: "inline-flex", alignItems: "center", gap: 6,
      background: T.green, border: "none", borderRadius: 999, padding: "9px 16px", color: "#fff",
      fontWeight: 700, fontSize: 14, cursor: "pointer", boxShadow: T.soft, flexShrink: 0 }}>
      <ArrowLeft size={16} /> {destination}
    </button>
  );
}

const AFFIRMATIONS = [
  "This feeling is uncomfortable, but it will pass.",
  "I've got through hard moments before, and I can get through this one.",
  "I'm allowed to take things one small step at a time.",
  "My worth isn't measured by how today goes.",
  "I can't control everything — but I can control my next breath.",
  "Reaching out for help is strength, not weakness.",
  "I'm doing the best I can with what I have right now, and that's enough.",
  "This moment is not my whole story.",
  "I can let a thought pass without holding onto it.",
  "Right now, in this moment, I am safe.",
  "Slow breath in, slow breath out. I've got this.",
  "Whatever comes, I won't have to face it alone.",
];

const CALM_TIPS = [
  "Name it out loud — “this is anxiety.” Naming a feeling can loosen its grip.",
  "Drop your shoulders, unclench your jaw, and let your hands rest open.",
  "Make the next five minutes the only thing you have to get through.",
  "Message one person you trust — even just to say hi.",
  "Open a window or step outside for a few slow breaths of fresh air.",
  "Drink a glass of water slowly, noticing each sip.",
  "Put on one song you love, and just listen to it.",
  "Rest a hand on your chest and feel it rise and fall.",
];

const TOOLS = [
  { key: "breathing", title: "Breathing", blurb: "A guided breath to settle your body", Icon: Wind, tint: "#d6f0e2", ic: "#2c7d50" },
  { key: "grounding", title: "Grounding", blurb: "The 5-4-3-2-1 senses reset", Icon: Anchor, tint: "#e2eefb", ic: "#3b7fca" },
  { key: "meditation", title: "Meditation", blurb: "Find guided meditations for how you feel", Icon: Youtube, tint: "#fbe1e1", ic: "#cf5147" },
  { key: "safety", title: "Overdose safety & recovery support", blurb: "Substance safety, overdose help & support lines", Icon: LifeBuoy, tint: "#e2eefb", ic: "#3b7fca" },
  { key: "selfhelp", title: "Self-help videos", blurb: "Talks and motivation from inspiring speakers", Icon: Flame, tint: "#fde7cf", ic: "#d0904e" },
  { key: "affirmations", title: "Words for right now", blurb: "Gentle reminders to steady you", Icon: Heart, tint: "#f8e3d6", ic: "#d08a5e" },
  { key: "calm", title: "Quick calm", blurb: "Small things to try when it's too much", Icon: Sparkles, tint: "#fbf1d6", ic: "#c9a227" },
];

// labels used when a guide suggests a tool inside a chat
const TOOL_SUGGEST = {
  breathing: { label: "Try a breathing exercise", Icon: Wind, tint: "#d6f0e2", ic: "#2c7d50" },
  grounding: { label: "Try a grounding exercise", Icon: Anchor, tint: "#e2eefb", ic: "#3b7fca" },
  meditation: { label: "Find a meditation", Icon: Youtube, tint: "#fbe1e1", ic: "#cf5147" },
  affirmations: { label: "See some steadying words", Icon: Heart, tint: "#f8e3d6", ic: "#d08a5e" },
  calm: { label: "Open quick calm", Icon: Sparkles, tint: "#fbf1d6", ic: "#c9a227" },
};

// Map plan wording to an in-app destination. This is deliberately conservative:
// only tasks that clearly name a Hub feature receive an action link.
function taskToolKey(label) {
  const text = String(label || "");
  if (/games?\s*(?:&|and)\s*puzzles?|play one of the games/i.test(text)) return "games";
  if (/journal|fleeting thought|write or voice/i.test(text)) return "journal";
  if (/box breathing|breathing exercise|breath/i.test(text)) return "breathing";
  if (/grounding|5-4-3-2-1/i.test(text)) return "grounding";
  if (/meditation/i.test(text)) return "meditation";
  if (/affirmation|steadying words|kinder self-talk/i.test(text)) return "affirmations";
  if (/quick calm|calm tool/i.test(text)) return "calm";
  if (/open the toolkit|use the toolkit/i.test(text)) return "toolkit";
  return null;
}

// Featured creator on the Toolkit's front screen. Curated by hand (not AI-generated),
// so this doesn't run into the "never give specific video URLs" rule — that rule is
// about the guides making up links live in chat, not a maintainer-picked list like this.
const NEVERN_CHANNEL_URL = "https://www.youtube.com/@NevernSubermoney";
const NEVERN_VIDEOS = [
  { title: "A Somatic Reset for Stress and Anxiety", url: "https://youtube.com/shorts/bkgigQ9MLIE" },
  { title: "Vagus Nerve Support for Nervous-System Regulation", url: "https://youtube.com/shorts/GKZSqgHQW2Y" },
  { title: "Somatic Healing for Nervous-System Regulation", url: "https://youtube.com/shorts/K0-Wsiolkns" },
  { title: "A Mindful Vagus-Nerve Practice", url: "https://youtube.com/shorts/tOJBcJyn36M" },
];

function NevernSpotlightContent() {
  return (
    <div style={{ background: T.card, borderRadius: 20, padding: 16, boxShadow: T.soft }}>
      <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 14 }}>
        <div style={{ width: 52, height: 52, borderRadius: "50%", background: "#fbe1e1", display: "grid", placeItems: "center", flexShrink: 0, overflow: "hidden" }}>
          <Youtube size={24} color="#cf5147" />
        </div>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontWeight: 800, fontSize: 17 }}>Nevern | Psychologist</div>
          <div style={{ fontSize: 12.5, color: T.sub }}>Somatic tools for stress and nervous-system regulation</div>
        </div>
        <a href={NEVERN_CHANNEL_URL} target="_blank" rel="noopener noreferrer"
          style={{ display: "inline-flex", alignItems: "center", gap: 5, fontSize: 12.5, fontWeight: 700, color: T.greenDk, textDecoration: "none", flexShrink: 0 }}>
          Channel <ExternalLink size={13} />
        </a>
      </div>

      <p style={{ fontSize: 13.5, color: T.sub, lineHeight: 1.55, margin: "0 0 14px" }}>
        A small collection of calming practices to help you settle your body, steady your breathing, and gently support your nervous system.
      </p>

      <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        {NEVERN_VIDEOS.map((video, index) => (
          <a key={video.url} href={video.url} target="_blank" rel="noopener noreferrer" aria-label={`Watch ${video.title} on YouTube`}
            style={{ display: "flex", alignItems: "center", gap: 12, background: index % 2 === 0 ? "linear-gradient(110deg, #fff6f6 0%, #fff0f0 100%)" : "linear-gradient(110deg, #fff9f3 0%, #fff4ea 100%)", borderRadius: 16, padding: 12,
              textDecoration: "none", color: T.ink, border: "1px solid rgba(207,81,71,0.12)", boxShadow: "0 4px 12px rgba(207,81,71,0.06)" }}>
            <div style={{ width: 38, height: 38, borderRadius: 12, background: index % 2 === 0 ? "linear-gradient(145deg, #cf5147, #ed8b80)" : "linear-gradient(145deg, #d08a5e, #e9b18e)", display: "grid", placeItems: "center", flexShrink: 0, position: "relative" }}>
              <Play size={16} color="#ffffff" fill="#ffffff" />
              <span style={{ position: "absolute", right: -5, top: -6, minWidth: 17, height: 17, borderRadius: 9, background: T.card, color: index % 2 === 0 ? "#cf5147" : "#b76e43", fontSize: 10, fontWeight: 800, display: "grid", placeItems: "center", boxShadow: "0 2px 5px rgba(40,38,47,0.14)" }}>{index + 1}</span>
            </div>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontSize: 13.5, fontWeight: 700, lineHeight: 1.3 }}>{video.title}</div>
              <div style={{ display: "flex", alignItems: "center", gap: 5, marginTop: 4, fontSize: 10.5, color: T.sub, fontWeight: 700, letterSpacing: 0.35, textTransform: "uppercase" }}>
                <span>Nevern</span><span style={{ color: index % 2 === 0 ? "#cf5147" : "#b76e43" }}>•</span><span>Watch on YouTube</span>
              </div>
            </div>
            <ExternalLink size={16} color={index % 2 === 0 ? "#cf5147" : "#b76e43"} />
          </a>
        ))}
      </div>
    </div>
  );
}

function NevernPage({ onBack }) {
  return (
    <>
      <Brand right={<BackBtn onBack={onBack} label="Toolkit" />} />
      <SectionTitle tone="light">Nevern | Psychologist</SectionTitle>
      <p style={{ fontSize: 13.5, color: "rgba(243,251,247,0.84)", margin: "0 2px 16px", lineHeight: 1.5 }}>
        Calm, practical somatic resources for moments when stress feels close to the surface.
      </p>
      <NevernSpotlightContent />
      <Disclaimer />
    </>
  );
}

function NevernSpotlight({ onOpen }) {
  return (
    <div style={{ marginBottom: 18 }}>
      <button onClick={onOpen}
        style={{ width: "100%", display: "flex", alignItems: "center", gap: 14, background: T.card, borderRadius: 18, padding: 14,
          cursor: "pointer", boxShadow: T.soft, border: "none", textAlign: "left" }}>
        <div style={{ width: 46, height: 46, borderRadius: 14, background: "#fbe1e1", display: "grid", placeItems: "center", flexShrink: 0 }}>
          <Youtube size={22} color="#cf5147" />
        </div>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontWeight: 700, fontSize: 16 }}>Nevern | Psychologist</div>
          <div style={{ fontSize: 13, color: T.sub }}>Open his space for calm, practical videos</div>
        </div>
        <ChevronRight size={20} color={T.sub} />
      </button>
    </div>
  );
}

function CarlosSpotlight() {
  const CARLOS_TIKTOK_URL = "https://www.tiktok.com/@carlosalive";
  const videos = [
    { title: "You Can’t Control the Weather — Only Your Response", id: "7678160505906793736", url: "https://vt.tiktok.com/ZSVW3U5dF/" },
    { title: "When You’re Having a Low Day", id: "7672593375069031688", url: "https://vt.tiktok.com/ZSVW3byM1/" },
    { title: "Saying Goodbye to a Low Day", id: "7672944321896779015", url: "https://vt.tiktok.com/ZSVWTYxoU/" },
    { title: "Choosing Positive Perspectives", id: "7654521371254394119", url: "https://vt.tiktok.com/ZSVW3sDPP/" },
    { title: "A Different Way to Face Problems", id: "7662225827634990344", url: "https://vt.tiktok.com/ZSVW3Gue6/" },
  ];
  return (
    <div style={{ background: T.card, borderRadius: 20, padding: 16, boxShadow: T.soft, marginBottom: 18 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 12 }}>
        <div style={{ width: 46, height: 46, borderRadius: "50%", background: "#e2eefb", display: "grid", placeItems: "center", flexShrink: 0, overflow: "hidden" }}>
          <img src="/carlos.jpg" alt="Carlos Camacho" style={{ width: "100%", height: "100%", objectFit: "cover" }}
            onError={(event) => { event.currentTarget.style.display = "none"; event.currentTarget.nextSibling.style.display = "block"; }} />
          <Shield size={22} color={T.blueDk} style={{ display: "none" }} />
        </div>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontWeight: 700, fontSize: 15.5 }}>Carlos Camacho | Registered Psychologist</div>
          <div style={{ fontSize: 12.5, color: T.sub }}>Clinical oversight for the Resilience Hub</div>
        </div>
        <a href={CARLOS_TIKTOK_URL} target="_blank" rel="noopener noreferrer"
          style={{ display: "inline-flex", alignItems: "center", gap: 5, fontSize: 12.5, fontWeight: 700, color: T.greenDk, textDecoration: "none", flexShrink: 0 }}>
          TikTok <ExternalLink size={13} />
        </a>
      </div>
      <p style={{ fontSize: 13.5, color: T.ink, lineHeight: 1.55, margin: "0 0 14px" }}>
        Welcome to Carlos's space — where clinical care meets real heart. Carlos is our trusted psychologist, guiding people through anxiety, trauma, and life's hardest moments with one simple truth: healing isn't just in the mind — it's in how we connect with the world around us too.
      </p>
      <p style={{ fontSize: 13.5, color: T.sub, lineHeight: 1.55, margin: "0 0 12px" }}>
        Watch his videos below — calm, perspective, and a gentle reminder that you're never walking it alone.
      </p>
      <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        {videos.map((video, index) => (
          <article key={video.id} aria-labelledby={`carlos-video-${video.id}`} style={{ background: index % 2 === 0 ? "linear-gradient(110deg, #f4f8fd 0%, #eef6ff 100%)" : "linear-gradient(110deg, #faf5ff 0%, #f4f0fb 100%)", borderRadius: 16, padding: 12, color: T.ink, border: "1px solid rgba(63,111,175,0.10)", boxShadow: "0 4px 12px rgba(63,111,175,0.06)" }}>
            <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 10 }}>
              <div style={{ width: 30, height: 30, borderRadius: 10, background: index % 2 === 0 ? `linear-gradient(145deg, ${T.blueDk}, #6f9bd4)` : "linear-gradient(145deg, #7055a8, #aa8bd2)", display: "grid", placeItems: "center", flexShrink: 0 }}>
                <Play size={14} color="#ffffff" fill="#ffffff" />
              </div>
              <h3 id={`carlos-video-${video.id}`} style={{ flex: 1, margin: 0, fontSize: 13.5, fontWeight: 700, lineHeight: 1.3 }}>{video.title}</h3>
              <span style={{ fontSize: 10.5, color: "#526b65", fontWeight: 800, letterSpacing: 0.35, textTransform: "uppercase" }}>{index + 1} of {videos.length}</span>
            </div>
            <div style={{ width: "100%", maxWidth: 390, margin: "0 auto", aspectRatio: "9 / 16", background: "#101820", borderRadius: 12, overflow: "hidden" }}>
              <iframe
                src={`https://www.tiktok.com/player/v1/${video.id}?controls=1&description=1&music_info=1&rel=0&closed_caption=1`}
                title={`Carlos Camacho video: ${video.title}`}
                allow="fullscreen"
                style={{ display: "block", width: "100%", height: "100%", border: 0 }}
              />
            </div>
            <a href={video.url} target="_blank" rel="noopener noreferrer" aria-label={`Open ${video.title} on TikTok`} style={{ display: "inline-flex", alignItems: "center", gap: 5, marginTop: 9, color: index % 2 === 0 ? T.blueDk : "#7055a8", fontSize: 11.5, fontWeight: 800, textDecoration: "none" }}>
              Open on TikTok <ExternalLink size={13} />
            </a>
          </article>
        ))}
      </div>
    </div>
  );
}

function Toolkit({ voiceOn, speechLang, initial, onUseTool, onOpenJournal, onOpenGames, onBack, onHome, onHomeLabel = "Home" }) {
  const [tool, setTool] = useState(initial || null);
  const toolkitWelcome = "Welcome to the Toolkit — a collection of things that can help, whenever you need them. Take your time, look around, pick whatever feels right for you today. No rush at all — whenever you're ready.";
  const spokenToolkitWelcome = spokenIntro("toolkit", toolkitWelcome, speechLang);
  const { speak: speakToolkitWelcome, stop: stopToolkitWelcome } = useVoice(voiceOn);
  useEffect(() => {
    if (!voiceOn || !__autoIntroVoiceOn) return undefined;
    const timer = setTimeout(() => speakToolkitWelcome(spokenToolkitWelcome, CHARS.rex), 220);
    return () => { clearTimeout(timer); stopToolkitWelcome(); };
    // Deliberately speak once when the section opens or voice is enabled.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [voiceOn, speechLang]);
  if (tool === "breathing") return <BreathingTool onBack={() => setTool(null)} />;
  if (tool === "grounding") return <GroundingTool onBack={() => setTool(null)} />;
  if (tool === "meditation") return <MeditationTool onBack={() => setTool(null)} />;
  if (tool === "safety") return <SafetyTool onBack={onHome || (() => setTool(null))} backLabel={onHomeLabel} />;
  if (tool === "selfhelp") return <SelfHelpTool onBack={() => setTool(null)} />;
  if (tool === "affirmations") return <AffirmationsTool voiceOn={voiceOn} onBack={() => setTool(null)} />;
  if (tool === "calm") return <QuickCalm onBack={() => setTool(null)} />;
  if (tool === "nevern") return <NevernPage onBack={() => setTool(null)} />;
  const openToolkitItem = (key) => {
    if (key === "journal") { onOpenJournal && onOpenJournal(); return; }
    if (key === "games") { onOpenGames && onOpenGames(); return; }
    onUseTool && onUseTool(key);
    setTool(key);
  };
  const groups = [
    { label: "Calm down now", keys: ["breathing", "grounding", "calm"] },
    { label: "Reflect & grow", keys: ["meditation", "selfhelp", "affirmations"] },
  ];
  return (
    <>
      <Brand right={<BackBtn onBack={onBack} />} />
      <SectionTitle tone="light">Toolkit</SectionTitle>
      <div className="rh-in" style={{ display: "flex", gap: 11, alignItems: "center", margin: "0 0 13px" }}>
        <Portrait src={CHARS.rex.img} name="Rex" size={58} speaking={false} tint={CHARS.rex.tint} />
        <div style={{ background: "linear-gradient(120deg, #eef8f1, #fff)", border: `1px solid ${T.line}`, borderRadius: 17, padding: "11px 13px", boxShadow: T.soft, fontSize: 13.5, color: T.ink, lineHeight: 1.48 }}>Welcome to the Toolkit — a collection of things that can help, whenever you need them. Take your time, look around, pick whatever feels right for you today. No rush at all — whenever you're ready.</div>
      </div>
      <p style={{ fontSize: 13.5, color: "rgba(243,251,247,0.84)", margin: "0 2px 16px", lineHeight: 1.5 }}>
        A few things that can help, grouped by what you need right now. There's no right way — try whatever feels doable.
      </p>
      <CarlosSpotlight />
      {groups.map((g) => (
        <div key={g.label} style={{ marginBottom: 18 }}>
          <div style={{ fontSize: 11.5, fontWeight: 700, color: T.sub, textTransform: "uppercase",
            letterSpacing: 0.5, margin: "0 2px 8px" }}>{g.label}</div>
          <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            {g.keys.map((k) => {
              const t = TOOLS.find((x) => x.key === k);
              if (!t) return null;
              return (
                <button key={t.key} onClick={() => openToolkitItem(t.key)} style={{ width: "100%", display: "flex", alignItems: "center",
                  gap: 14, background: T.card, borderRadius: 18, padding: 14, cursor: "pointer", boxShadow: T.soft, border: "none", textAlign: "left" }}>
                  <div style={{ width: 46, height: 46, borderRadius: 14, background: t.tint, display: "grid", placeItems: "center", flexShrink: 0 }}>
                    <t.Icon size={22} color={t.ic} />
                  </div>
                  <div style={{ flex: 1 }}>
                    <div style={{ fontWeight: 700, fontSize: 16 }}>{t.title}</div>
                    <div style={{ fontSize: 13, color: T.sub }}>{t.blurb}</div>
                  </div>
                  <ChevronRight size={20} color={T.sub} />
                </button>
              );
            })}
          </div>
          {g.label === "Calm down now" && <NevernSpotlight onOpen={() => setTool("nevern")} />}
        </div>
      ))}
      <div style={{ marginTop: 4, marginBottom: 18 }}>
        <div style={{ fontSize: 11.5, fontWeight: 700, color: T.sub, textTransform: "uppercase", letterSpacing: 0.5, margin: "0 2px 8px" }}>Play & reset</div>
        <button onClick={() => openToolkitItem("games")} style={{ width: "100%", display: "flex", alignItems: "center", gap: 14, background: "linear-gradient(135deg, #f1ecf8, #fff)", borderRadius: 18, padding: 14, cursor: "pointer", boxShadow: T.soft, border: "none", textAlign: "left" }}>
          <div style={{ width: 46, height: 46, borderRadius: 14, background: "#e8def4", display: "grid", placeItems: "center", flexShrink: 0 }}><Gamepad2 size={23} color="#6d55b0" /></div>
          <div style={{ flex: 1 }}><div style={{ fontWeight: 700, fontSize: 16 }}>Games & Puzzles</div><div style={{ fontSize: 13, color: T.sub }}>A light, absorbing break when you need one</div></div>
          <ChevronRight size={20} color={T.sub} />
        </button>
      </div>
      <Disclaimer />
    </>
  );
}

function BreathingTool({ onBack }) {
  const PATTERN = [
    { label: "Breathe in", secs: 4, scale: 1.0 },
    { label: "Hold", secs: 4, scale: 1.0 },
    { label: "Breathe out", secs: 4, scale: 0.5 },
    { label: "Hold", secs: 4, scale: 0.5 },
  ];
  const TOTAL = 16;
  const [running, setRunning] = useState(false);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (!running) return;
    const id = setInterval(() => setTick((t) => t + 1), 1000);
    return () => clearInterval(id);
  }, [running]);

  const t = tick % TOTAL;
  let acc = 0, ph = 0, into = 0;
  for (let k = 0; k < PATTERN.length; k++) {
    if (t < acc + PATTERN[k].secs) { ph = k; into = t - acc; break; }
    acc += PATTERN[k].secs;
  }
  const cur = PATTERN[ph];
  const left = cur.secs - into;
  const cycles = Math.floor(tick / TOTAL);
  const reset = () => { setRunning(false); setTick(0); };

  return (
    <>
      <Brand right={<BackBtn onBack={onBack} label="Toolkit" />} />
      <SectionTitle tone="light">Breathing</SectionTitle>
      <p style={{ fontSize: 13.5, color: "rgba(243,251,247,0.84)", margin: "0 2px 6px", lineHeight: 1.5 }}>
        Box breathing — in for four, hold for four, out for four, hold for four. Just follow the circle.
      </p>
      <div style={{ display: "grid", placeItems: "center", padding: "18px 0 6px", minHeight: 288 }}>
        <div style={{
          width: 220, height: 220, borderRadius: "50%",
          background: "radial-gradient(circle at 50% 38%, #d6f0e2, #bfe3d0)",
          transform: `scale(${running ? cur.scale : 0.7})`,
          transition: `transform ${running ? cur.secs : 0.6}s ease-in-out`,
          boxShadow: T.soft, display: "grid", placeItems: "center",
        }}>
          <div style={{ textAlign: "center" }}>
            <div style={{ fontSize: 19, fontWeight: 700, color: T.greenDk }}>{running ? cur.label : "Ready?"}</div>
            {running && <div style={{ fontSize: 30, fontWeight: 800, color: T.greenDk, marginTop: 2 }}>{left}</div>}
          </div>
        </div>
      </div>
      <div style={{ textAlign: "center", color: "rgba(243,251,247,0.78)", fontSize: 13, marginBottom: 14 }}>
        {cycles > 0 ? `${cycles} round${cycles === 1 ? "" : "s"} completed` : "Take it at your own pace"}
      </div>
      <div style={{ display: "flex", gap: 10 }}>
        <Btn onClick={() => setRunning((r) => !r)} style={{ flex: 1 }}>
          <span style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
            {running ? <><Pause size={18} /> Pause</> : <><Play size={18} /> Start</>}
          </span>
        </Btn>
        <Btn kind="outline" onClick={reset} style={{ width: 120 }}>
          <span style={{ display: "inline-flex", alignItems: "center", gap: 8 }}><RotateCcw size={16} /> Reset</span>
        </Btn>
      </div>
      <Disclaimer />
    </>
  );
}

function GroundingTool({ onBack }) {
  const STEPS = [
    { n: 5, text: "Name five things you can see.", sub: "Say them softly to yourself, one at a time." },
    { n: 4, text: "Notice four things you can feel.", sub: "Your feet on the floor, the chair, your clothes, the air." },
    { n: 3, text: "Listen for three things you can hear.", sub: "Near or far — a hum, traffic, your own breath." },
    { n: 2, text: "Find two things you can smell.", sub: "Or two smells you like and can picture." },
    { n: 1, text: "Notice one thing you can taste.", sub: "Or name one good thing about yourself." },
  ];
  const [i, setI] = useState(0);
  const done = i >= STEPS.length;
  return (
    <>
      <Brand right={<BackBtn onBack={onBack} label="Toolkit" />} />
      <SectionTitle tone="light">Grounding · 5-4-3-2-1</SectionTitle>
      {!done ? (
        <>
          <p style={{ fontSize: 13.5, color: "rgba(243,251,247,0.84)", margin: "0 2px 14px", lineHeight: 1.5 }}>
            When thoughts race, come back to your senses — one step at a time.
          </p>
          <div className="rh-in" key={i} style={{ background: T.card, borderRadius: 22, padding: 24, boxShadow: T.soft,
            textAlign: "center", minHeight: 210, display: "grid", placeItems: "center" }}>
            <div>
              <div style={{ width: 84, height: 84, borderRadius: "50%", background: "#e8f1fb", display: "grid",
                placeItems: "center", margin: "0 auto 14px" }}>
                <span style={{ fontSize: 38, fontWeight: 800, color: "#3b7fca" }}>{STEPS[i].n}</span>
              </div>
              <div style={{ fontSize: 17, fontWeight: 700, marginBottom: 6 }}>{STEPS[i].text}</div>
              <div style={{ fontSize: 14, color: T.sub, lineHeight: 1.5 }}>{STEPS[i].sub}</div>
            </div>
          </div>
          <div style={{ height: 12 }} />
          <Btn onClick={() => setI(i + 1)}>{i === STEPS.length - 1 ? "Finish" : "Next"}</Btn>
          <div style={{ display: "flex", justifyContent: "center", gap: 6, marginTop: 14 }}>
            {STEPS.map((_, k) => (
              <div key={k} style={{ width: 8, height: 8, borderRadius: "50%", background: k <= i ? "#3b7fca" : "#d9e4f0" }} />
            ))}
          </div>
        </>
      ) : (
        <div className="rh-in" style={{ background: T.card, borderRadius: 22, padding: 24, boxShadow: T.soft, textAlign: "center" }}>
          <Anchor size={30} color="#3b7fca" />
          <div style={{ fontSize: 17, fontWeight: 700, margin: "10px 0 6px" }}>Nicely done.</div>
          <p style={{ fontSize: 14, color: T.sub, lineHeight: 1.5, margin: "0 0 16px" }}>
            You brought yourself back to right now. Notice if anything feels even a little steadier.
          </p>
          <Btn kind="outline" onClick={() => setI(0)}>Go again</Btn>
        </div>
      )}
      <Disclaimer />
    </>
  );
}

function AffirmationsTool({ voiceOn, onBack }) {
  const { speak, stop } = useVoice(voiceOn);
  const [idx, setIdx] = useState(() => Math.floor(Math.random() * AFFIRMATIONS.length));
  useEffect(() => () => stop(), [stop]);
  const text = AFFIRMATIONS[idx];
  return (
    <>
      <Brand right={<BackBtn onBack={onBack} label="Toolkit" />} />
      <SectionTitle>Words for right now</SectionTitle>
      <div className="rh-in" key={idx} style={{ background: "linear-gradient(160deg, #fff, #f6ead9)", borderRadius: 24,
        padding: "34px 22px", boxShadow: T.soft, textAlign: "center", minHeight: 200, display: "grid",
        placeItems: "center", margin: "6px 0 16px" }}>
        <div style={{ fontSize: 20, fontWeight: 600, lineHeight: 1.45 }}>“{text}”</div>
      </div>
      <div style={{ display: "flex", gap: 10 }}>
        <Btn onClick={() => setIdx((i) => (i + 1) % AFFIRMATIONS.length)} style={{ flex: 1 }}>Another</Btn>
        <Btn kind="outline" onClick={() => speak(text, CHARS.lila)} style={{ width: 130 }}>
          <span style={{ display: "inline-flex", alignItems: "center", gap: 8 }}><Volume2 size={17} /> Say it</span>
        </Btn>
      </div>
      <Disclaimer />
    </>
  );
}

const MED_SYSTEM = `You help someone find guided meditation or relaxation videos for how they feel. Given what they describe, reply with ONLY a JSON object (no markdown, no preamble) in this shape:
{"intro":"one warm sentence to them","searches":["short specific youtube search phrase", "...", "3 to 4 total"]}
Make each phrase a good, specific meditation/relaxation search — e.g. "10 minute sleep meditation for anxiety", "guided body scan for racing thoughts", "5 minute breathing meditation for panic". Keep them gentle, calming, and appropriate for a mental-health wellbeing context. Never suggest anything unsafe or unrelated to meditation/relaxation.`;

function MeditationTool({ onBack }) {
  const [q, setQ] = useState("");
  const [intro, setIntro] = useState("");
  const [searches, setSearches] = useState([]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const ytUrl = (s) => "https://www.youtube.com/results?search_query=" + encodeURIComponent(s + " meditation");

  const find = async (text) => {
    const query = (text ?? q).trim();
    if (!query || busy) return;
    setBusy(true); setErr(""); setIntro(""); setSearches([]);
    try {
      const reply = await callModel({ system: MED_SYSTEM, messages: [{ role: "user", content: query }], maxTokens: 500 });
      const clean = reply.split("```json").join("").split("```").join("").trim();
      let data = null;
      try { data = JSON.parse(clean); } catch {}
      if (data && Array.isArray(data.searches) && data.searches.length) {
        setIntro(data.intro || "");
        setSearches(data.searches.slice(0, 5));
      } else {
        setSearches([query]);
      }
    } catch (e) { setErr("Couldn't fetch suggestions just now — try again in a moment."); }
    finally { setBusy(false); }
  };

  const quick = ["Calm before sleep", "Ease a racing mind", "Let go of anxiety", "Grounding when overwhelmed", "A short reset"];

  return (
    <>
      <Brand right={<BackBtn onBack={onBack} label="Toolkit" />} />
      <SectionTitle tone="light">Meditation</SectionTitle>
      <p style={{ fontSize: 13.5, color: "rgba(243,251,247,0.84)", margin: "0 2px 12px", lineHeight: 1.5 }}>
        Tell me what you're after and I'll find guided meditations for it. Tap one to watch on YouTube.
      </p>
      <textarea value={q} onChange={(e) => setQ(e.target.value)} rows={2}
        onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); find(); } }}
        placeholder="e.g. winding down before bed, a racing mind, feeling anxious…"
        style={{ ...inputStyle, resize: "none", minHeight: 64 }} />
      <div style={{ marginTop: 10 }}>
        <Btn onClick={() => find()} disabled={busy || !q.trim()}>{busy ? "Finding…" : "Find meditations"}</Btn>
      </div>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginTop: 12 }}>
        {quick.map((x) => (
          <button key={x} onClick={() => { setQ(x); find(x); }} disabled={busy}
            style={{ borderRadius: 999, padding: "8px 13px", fontSize: 13, border: `1px solid ${T.line}`,
              background: "#fff", cursor: busy ? "default" : "pointer", color: T.ink, boxShadow: T.soft }}>{x}</button>
        ))}
      </div>

      {err && <div style={{ fontSize: 13, color: "#c0392b", marginTop: 12 }}>{err}</div>}
      {intro && <p style={{ fontSize: 14.5, lineHeight: 1.5, margin: "16px 2px 4px" }}>{intro}</p>}
      {searches.length > 0 && (
        <div style={{ display: "flex", flexDirection: "column", gap: 10, marginTop: 10 }}>
          {searches.map((sTxt, i) => (
            <a key={i} href={ytUrl(sTxt)} target="_blank" rel="noopener noreferrer"
              style={{ display: "flex", alignItems: "center", gap: 12, background: T.card, borderRadius: 16, padding: 14,
                boxShadow: T.soft, textDecoration: "none", color: T.ink }}>
              <div style={{ width: 40, height: 40, borderRadius: 12, background: "#fbe1e1", display: "grid", placeItems: "center", flexShrink: 0 }}>
                <Youtube size={20} color="#cf5147" />
              </div>
              <span style={{ flex: 1, fontSize: 14.5, fontWeight: 600, lineHeight: 1.35 }}>{sTxt}</span>
              <ExternalLink size={16} color={T.sub} />
            </a>
          ))}
        </div>
      )}
      <p style={{ fontSize: 11, color: T.sub, textAlign: "center", marginTop: 16, lineHeight: 1.5 }}>
        Videos open on YouTube and aren't made or vetted by The Resilience Hub.
      </p>
      <Disclaimer />
    </>
  );
}

const SELFHELP_SYSTEM = `You help someone find self-help, motivational, or personal-growth talks and videos for what they're working on. Given what they describe, reply with ONLY a JSON object (no markdown, no preamble) in this shape:
{"intro":"one warm sentence to them","searches":["short specific youtube search phrase", "...", "3 to 4 total"]}
Make each phrase a good, specific search for an inspiring talk or video — e.g. "Tony Robbins overcoming fear speech", "Brené Brown vulnerability talk", "motivational speech for tough times", "morning motivation to build confidence". You can include well-known speakers when they fit. Keep them uplifting, encouraging, and appropriate for someone working on their wellbeing. Nothing that shames, pressures, or pushes extreme or unsafe ideas.`;

function SelfHelpTool({ onBack }) {
  const [q, setQ] = useState("");
  const [intro, setIntro] = useState("");
  const [searches, setSearches] = useState([]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const ytUrl = (s) => "https://www.youtube.com/results?search_query=" + encodeURIComponent(s);

  const find = async (text) => {
    const query = (text ?? q).trim();
    if (!query || busy) return;
    setBusy(true); setErr(""); setIntro(""); setSearches([]);
    try {
      const reply = await callModel({ system: SELFHELP_SYSTEM, messages: [{ role: "user", content: query }], maxTokens: 500 });
      const clean = reply.split("\u0060\u0060\u0060json").join("").split("\u0060\u0060\u0060").join("").trim();
      let data = null;
      try { data = JSON.parse(clean); } catch {}
      if (data && Array.isArray(data.searches) && data.searches.length) {
        setIntro(data.intro || "");
        setSearches(data.searches.slice(0, 5));
      } else {
        setSearches([query + " motivational speech"]);
      }
    } catch (e) { setErr("Couldn't fetch suggestions just now — try again in a moment."); }
    finally { setBusy(false); }
  };

  const quick = ["Motivation to start", "Building confidence", "Overcoming fear", "Bouncing back from a setback", "Finding purpose"];

  return (
    <>
      <Brand right={<BackBtn onBack={onBack} label="Toolkit" />} />
      <SectionTitle tone="light">Self-help videos</SectionTitle>
      <div style={{ background: "linear-gradient(135deg, #fff7ea 0%, #fff0d9 52%, #f8e9ff 100%)", borderRadius: 20, padding: 17, margin: "0 0 16px", border: "1px solid rgba(208,138,79,0.14)", boxShadow: "0 8px 20px rgba(152,111,66,0.08)" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 8 }}>
          <div style={{ width: 38, height: 38, borderRadius: 13, background: "rgba(255,255,255,0.78)", display: "grid", placeItems: "center" }}><Sparkles size={19} color="#c47d43" /></div>
          <div>
            <div style={{ fontWeight: 800, fontSize: 16 }}>A better kind of rabbit hole</div>
            <div style={{ fontSize: 11.5, color: "#926d4d", fontWeight: 700, letterSpacing: 0.25 }}>7 hand-picked places to start</div>
          </div>
        </div>
        <p style={{ fontSize: 13.5, color: T.ink, margin: 0, lineHeight: 1.55 }}>
          Explore a useful idea, hear a different perspective, or find a practical skill to try today. Choose what meets you where you are.
        </p>
      </div>

      {[
        { group: "Mindset & personal growth", icon: Flame, accent: "#d0904e", tint: "#fde7cf", items: [
          { name: "Tony Robbins", title: "Build resilience and break old patterns", url: "https://youtube.com/@TonyRobbinsLive", desc: "Motivation, courage, life direction, and bouncing back when things feel stuck." },
          { name: "Dr Julie Smith", title: "Practical tools for anxiety and self-doubt", url: "https://youtube.com/@drjulie", desc: "Clear, grounded mental-health guidance from a clinical psychologist." },
          { name: "The School of Life", title: "Understand yourself and your relationships", url: "https://youtube.com/@TheSchoolOfLife", desc: "Gentle ideas for self-understanding, connection, calm, and balance." },
          { name: "Tara Brach", title: "Mindfulness, self-compassion, and healing", url: "https://youtube.com/@TaraBrach", desc: "Warm reflections for meeting stress and difficult feelings with care." },
        ]},
        { group: "AI learning & practical skills", icon: Zap, accent: "#6f82c8", tint: "#e8edff", items: [
          { name: "Danny Why", title: "Make AI useful in everyday life", url: "https://youtube.com/@danny_why", desc: "Simple tutorials for creating, organising, and saving time with AI tools." },
          { name: "Matt Wolfe", title: "A no-nonsense guide to modern AI", url: "https://youtube.com/@mreflow", desc: "Approachable guides to ChatGPT, Claude, and practical AI workflows." },
        ]},
        { group: "Science & wellbeing", icon: Radio, accent: "#4f9d8b", tint: "#e2f5ef", items: [
          { name: "Huberman Lab", title: "The science behind focus, sleep, and energy", url: "https://youtube.com/@hubermanlab", desc: "Neuroscience ideas translated into habits for everyday wellbeing." },
        ]},
      ].map((sec) => (
        <div key={sec.group} style={{ marginBottom: 18 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 8, margin: "0 2px 9px" }}>
            <div style={{ width: 23, height: 23, borderRadius: 8, background: sec.tint, display: "grid", placeItems: "center" }}><sec.icon size={13} color={sec.accent} /></div>
            <div style={{ fontSize: 11.5, fontWeight: 800, color: T.sub, textTransform: "uppercase", letterSpacing: 0.55 }}>{sec.group}</div>
          </div>
          <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            {sec.items.map((c, index) => (
              <a key={c.name} href={c.url} target="_blank" rel="noopener noreferrer" aria-label={`Explore ${c.title} from ${c.name} on YouTube`}
                style={{ display: "flex", alignItems: "center", gap: 12, background: index % 2 === 0 ? "linear-gradient(110deg, #ffffff 0%, #fffaf5 100%)" : "linear-gradient(110deg, #ffffff 0%, #f8f7ff 100%)", borderRadius: 17, padding: 13,
                  border: `1px solid ${sec.accent}22`, boxShadow: "0 5px 14px rgba(45,43,49,0.06)", textDecoration: "none", color: T.ink }}>
                <div style={{ width: 42, height: 42, borderRadius: 13, background: sec.tint, display: "grid", placeItems: "center", flexShrink: 0, position: "relative" }}>
                  <sec.icon size={19} color={sec.accent} />
                  <span style={{ position: "absolute", right: -5, top: -6, minWidth: 17, height: 17, borderRadius: 9, background: T.card, color: sec.accent, fontSize: 10, fontWeight: 800, display: "grid", placeItems: "center", boxShadow: "0 2px 5px rgba(40,38,47,0.14)" }}>{index + 1}</span>
                </div>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontWeight: 800, fontSize: 14.5, lineHeight: 1.25 }}>{c.title}</div>
                  <div style={{ fontSize: 11.5, color: sec.accent, fontWeight: 800, marginTop: 3 }}>{c.name}</div>
                  <div style={{ fontSize: 12.5, color: T.sub, lineHeight: 1.4, marginTop: 3 }}>{c.desc}</div>
                </div>
                <div style={{ display: "grid", placeItems: "center", width: 27, height: 27, borderRadius: 9, background: sec.tint, flexShrink: 0 }}><ExternalLink size={14} color={sec.accent} /></div>
              </a>
            ))}
          </div>
        </div>
      ))}

      <div style={{ height: 1, background: T.line, margin: "4px 2px 16px" }} />
      <div style={{ fontWeight: 700, margin: "0 2px 8px" }}>Search for a talk</div>
      <p style={{ fontSize: 13, color: "rgba(243,251,247,0.84)", margin: "0 2px 12px", lineHeight: 1.5 }}>
        Tell me what you're working on — or name a speaker you like — and I'll find talks for it. Tap one to watch on YouTube.
      </p>
      <textarea value={q} onChange={(e) => setQ(e.target.value)} rows={2}
        onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); find(); } }}
        placeholder="e.g. getting motivated, believing in myself, a Tony Robbins talk…"
        style={{ ...inputStyle, resize: "none", minHeight: 64 }} />
      <div style={{ marginTop: 10 }}>
        <Btn onClick={() => find()} disabled={busy || !q.trim()}>{busy ? "Finding…" : "Find talks"}</Btn>
      </div>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginTop: 12 }}>
        {quick.map((x) => (
          <button key={x} onClick={() => { setQ(x); find(x); }} disabled={busy}
            style={{ borderRadius: 999, padding: "8px 13px", fontSize: 13, border: `1px solid ${T.line}`,
              background: "#fff", cursor: busy ? "default" : "pointer", color: T.ink, boxShadow: T.soft }}>{x}</button>
        ))}
      </div>

      {err && <div style={{ fontSize: 13, color: "#c0392b", marginTop: 12 }}>{err}</div>}
      {intro && <p style={{ fontSize: 14.5, lineHeight: 1.5, margin: "16px 2px 4px" }}>{intro}</p>}
      {searches.length > 0 && (
        <div style={{ display: "flex", flexDirection: "column", gap: 10, marginTop: 10 }}>
          {searches.map((sTxt, i) => (
            <a key={i} href={ytUrl(sTxt)} target="_blank" rel="noopener noreferrer"
              style={{ display: "flex", alignItems: "center", gap: 12, background: "linear-gradient(110deg, #fffaf4 0%, #f9f4ff 100%)", borderRadius: 16, padding: 14,
                border: "1px solid rgba(208,138,79,0.14)", boxShadow: T.soft, textDecoration: "none", color: T.ink }}>
              <div style={{ width: 40, height: 40, borderRadius: 12, background: "linear-gradient(145deg, #d0904e, #e5b47e)", display: "grid", placeItems: "center", flexShrink: 0 }}>
                <Play size={18} color="#ffffff" fill="#ffffff" />
              </div>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: 14.5, fontWeight: 700, lineHeight: 1.35 }}>{sTxt}</div>
                <div style={{ fontSize: 10.5, color: "#b27643", fontWeight: 800, letterSpacing: 0.35, textTransform: "uppercase", marginTop: 4 }}>Watch on YouTube</div>
              </div>
              <ExternalLink size={16} color="#d0904e" />
            </a>
          ))}
        </div>
      )}
      <p style={{ fontSize: 11, color: T.sub, textAlign: "center", marginTop: 16, lineHeight: 1.5 }}>
        Videos open on YouTube and aren't made or vetted by The Resilience Hub.
      </p>
      <Disclaimer />
    </>
  );
}

function SafetyTool({ onBack, backLabel = "Home" }) {
  const services = [
    { name: "Emergency", detail: "Call 000 now if someone is unconscious, not breathing normally, fitting, or you're scared for their life. Ambulances are there to help — not to get anyone in trouble.", tel: "000", accent: true },
    { name: "National Alcohol & Other Drug Hotline", detail: "Free, confidential advice and counselling, 24/7. Connects you to support in your state or territory.", tel: "1800250015", num: "1800 250 015" },
    { name: "Lifeline", detail: "24/7 crisis support for anyone doing it tough.", tel: "131114", num: "13 11 14" },
    { name: "Suicide Call Back Service", detail: "Free phone and online counselling for people affected by suicide, suicidal thoughts, or concern for someone else.", tel: "1300659467", num: "1300 659 467" },
  ];
  return (
    <>
      <Brand right={<BackBtn onBack={onBack} label={backLabel} />} />
      <SectionTitle>Overdose safety &amp; recovery support</SectionTitle>
      <p style={{ fontSize: 13.5, color: "#eef7ef", margin: "0 2px 14px", lineHeight: 1.5, textShadow: "0 1px 2px rgba(8,57,48,0.22)" }}>
        No judgement here. If you or someone you know uses substances, these are the things that genuinely
        keep people safe and alive — and the people you can call any time.
      </p>

      <div style={{ fontWeight: 700, color: "#edf6ef", margin: "0 2px 4px", textShadow: "0 1px 2px rgba(8,57,48,0.22)" }}>Detox &amp; rehab — Western Sydney</div>
      <p style={{ fontSize: 12.5, color: "rgba(239,247,240,0.86)", margin: "0 2px 10px", lineHeight: 1.5, textShadow: "0 1px 2px rgba(8,57,48,0.18)" }}>
        Free NSW Health drug &amp; alcohol services (detox, rehab, opioid treatment, counselling). You can call to
        ask about options for yourself or someone else — self-referral is accepted, no Medicare fee.
      </p>
      <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        {[
          { name: "Corella Inpatient Withdrawal Unit (Fairfield)", num: "1300 031 131", tel: "1300031131", note: "Detox at Fairfield Hospital, Prairiewood (SWSLHD) · via Drug & Alcohol Central Intake · adults 18+, self-referral accepted", feature: true },
          { name: "WSLHD Drug Health — Central Intake", num: "(02) 8860 2565", tel: "0288602565", note: "Main line for detox, rehab & referrals · Mon–Fri 8:45am–4:45pm (after-hours answering service)" },
          { name: "NSW Alcohol & Drug Info Service (ADIS)", num: "1800 250 015", tel: "1800250015", note: "Free, confidential advice & referral, 24/7 — anywhere in NSW" },
          { name: "Cumberland Centre for Addiction Medicine", num: "(02) 8860 2565", tel: "0288602565", note: "Westmead area" },
          { name: "Mount Druitt Centre for Addiction Medicine", num: "(02) 8887 5800", tel: "0288875800", note: "Mount Druitt area" },
          { name: "Fleet Street Opioid Treatment Unit", num: "(02) 9840 3888", tel: "0298403888", note: "North Parramatta" },
          { name: "Blacktown Methadone Clinic", num: "(02) 8670 0200", tel: "0286700200", note: "Blacktown area" },
        ].map((s) => (
          <a key={s.name} href={`tel:${s.tel}`} style={{ display: "flex", alignItems: "center", gap: 12,
            background: s.feature ? "#eaf6ef" : T.card, border: s.feature ? `1px solid ${T.green}` : "none",
            borderRadius: 16, padding: 14, boxShadow: T.soft, textDecoration: "none", color: T.ink }}>
            <div style={{ width: 40, height: 40, borderRadius: 12, background: s.feature ? T.green : "#e2eefb", display: "grid", placeItems: "center", flexShrink: 0 }}>
              <Phone size={18} color={s.feature ? "#fff" : "#3b7fca"} />
            </div>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontWeight: 700, fontSize: 14.5 }}>{s.name}</div>
              <div style={{ fontSize: 13, color: T.green, fontWeight: 600 }}>{s.num}</div>
              <div style={{ fontSize: 12, color: T.sub, lineHeight: 1.4, marginTop: 1 }}>{s.note}</div>
            </div>
          </a>
        ))}
      </div>

      <div style={{ background: "#fdecec", border: "1px solid #f3c1c1", borderRadius: 16, padding: 16, marginBottom: 16 }}>
        <div style={{ fontWeight: 800, fontSize: 15, marginBottom: 6, color: "#c0392b" }}>If something's going wrong right now</div>
        <p style={{ fontSize: 14, lineHeight: 1.55, margin: 0 }}>
          If someone has taken something and is hard to wake, breathing strangely, has blue lips, is fitting, or
          you just feel scared for them — <strong>call 000 straight away</strong>. Don't wait to see if it passes,
          and don't leave them alone. Tell the operator what you know; you won't get in trouble for getting help.
          Put them on their side while you wait.
        </p>
        <a href="tel:000" style={{ display: "inline-flex", alignItems: "center", gap: 8, marginTop: 12,
          background: "#e5484d", color: "#fff", textDecoration: "none", borderRadius: 12, padding: "11px 18px", fontWeight: 700 }}>
          <Phone size={16} /> Call 000
        </a>
      </div>

      <div style={{ background: T.card, borderRadius: 16, padding: 16, boxShadow: T.soft, marginBottom: 16 }}>
        <div style={{ fontWeight: 700, marginBottom: 6 }}>Naloxone can reverse an opioid overdose</div>
        <p style={{ fontSize: 14, lineHeight: 1.55, margin: "0 0 8px" }}>
          Naloxone is a safe medicine that can temporarily reverse an overdose from opioids (like heroin, oxycodone,
          fentanyl, or methadone). In Australia it's <strong>free and needs no prescription</strong> through the
          national Take Home Naloxone program — you can get it from many pharmacies and needle &amp; syringe programs,
          as a nasal spray or injection, for yourself or to help someone else.
        </p>
        <p style={{ fontSize: 13, color: T.sub, lineHeight: 1.55, margin: 0 }}>
          It only works on opioids and wears off in 30–90 minutes, so always call 000 as well. Ask a pharmacist or
          call the hotline below about getting a kit and how to use it.
        </p>
      </div>

      <div style={{ fontWeight: 700, margin: "0 2px 10px" }}>People you can call</div>
      <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        {services.map((s) => (
          <a key={s.name} href={`tel:${s.tel}`} style={{ display: "flex", alignItems: "center", gap: 12,
            background: s.accent ? "#fdecec" : T.card, border: s.accent ? "1px solid #f3c1c1" : "none",
            borderRadius: 16, padding: 14, boxShadow: T.soft, textDecoration: "none", color: T.ink }}>
            <div style={{ width: 40, height: 40, borderRadius: 12, background: s.accent ? "#e5484d" : "#e2eefb",
              display: "grid", placeItems: "center", flexShrink: 0 }}>
              <Phone size={18} color={s.accent ? "#fff" : "#3b7fca"} />
            </div>
            <div style={{ flex: 1 }}>
              <div style={{ fontWeight: 700, fontSize: 14.5 }}>{s.name}{s.num ? ` · ${s.num}` : ""}</div>
              <div style={{ fontSize: 12.5, color: T.sub, lineHeight: 1.45, marginTop: 2 }}>{s.detail}</div>
            </div>
          </a>
        ))}
      </div>

      <p style={{ fontSize: 13.5, color: T.ink, lineHeight: 1.55, margin: "16px 2px 0", textAlign: "center" }}>
        Using something doesn't make you a lost cause, and it doesn't mean you're on your own. Juan and the guides
        are here whenever you want to talk.
      </p>
      <Disclaimer />
    </>
  );
}

function QuickCalm({ onBack }) {
  return (
    <>
      <Brand right={<BackBtn onBack={onBack} label="Toolkit" />} />
      <SectionTitle>Quick calm</SectionTitle>
      <p style={{ fontSize: 13.5, color: T.sub, margin: "0 2px 14px", lineHeight: 1.5 }}>
        Small things to try when it's all a bit much. Pick one — that's plenty.
      </p>
      <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        {CALM_TIPS.map((tip, k) => (
          <div key={k} style={{ background: T.card, borderRadius: 16, padding: "14px 16px", boxShadow: T.soft,
            display: "flex", gap: 12, alignItems: "flex-start" }}>
            <div style={{ width: 26, height: 26, borderRadius: 8, background: "#fbf1d6", display: "grid",
              placeItems: "center", flexShrink: 0, marginTop: 1 }}>
              <Sparkles size={15} color="#c9a227" />
            </div>
            <div style={{ fontSize: 14.5, lineHeight: 1.5 }}>{tip}</div>
          </div>
        ))}
      </div>
      <Disclaimer />
    </>
  );
}

/* ---------- auth: password recovery ---------- */
function PasswordReset({ onComplete }) {
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [error, setError] = useState(null);
  const [notice, setNotice] = useState(null);
  const [busy, setBusy] = useState(false);
  const [showPassword, setShowPassword] = useState(false);

  const updatePassword = async () => {
    setError(null); setNotice(null);
    if (password.length < 6) { setError("Use at least 6 characters."); return; }
    if (password !== confirmation) { setError("The two passwords don't match."); return; }
    setBusy(true);
    try {
      const { error: updateError } = await supabase.auth.updateUser({ password });
      if (updateError) throw updateError;
      setPassword(""); setConfirmation("");
      setNotice("Your password has been updated. You can now sign in with the new password.");
    } catch (e) {
      setError(e?.message || "We couldn't update your password. Please request a new reset link and try again.");
    } finally { setBusy(false); }
  };

  return (
    <>
      <Brand />
      <div className="rh-in" style={{ background: T.card, borderRadius: 22, padding: 18, boxShadow: T.soft, margin: "28px 0 16px" }}>
        <h1 style={{ margin: "0 0 7px", fontSize: 23, color: T.greenDk }}>Set a new password</h1>
        <p style={{ margin: "0 0 18px", fontSize: 13.5, color: T.sub, lineHeight: 1.5 }}>
          Choose a new password for your Resilience Hub account.
        </p>
        <label htmlFor="recovery-password" style={{ ...fieldLabel, display: "block", marginBottom: 5 }}>New password</label>
        <div style={{ position: "relative", marginBottom: 12 }}>
          <input id="recovery-password" type={showPassword ? "text" : "password"} value={password}
            onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" placeholder="At least 6 characters"
            style={{ ...inputStyle, paddingRight: 46 }} />
          <button type="button" onClick={() => setShowPassword((v) => !v)} aria-label={showPassword ? "Hide password" : "Show password"}
            style={{ position: "absolute", right: 6, top: "50%", transform: "translateY(-50%)", background: "none", border: "none", cursor: "pointer", color: T.sub, padding: 8, display: "grid", placeItems: "center" }}>
            {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
          </button>
        </div>
        <label htmlFor="recovery-password-confirm" style={{ ...fieldLabel, display: "block", marginBottom: 5 }}>Confirm new password</label>
        <input id="recovery-password-confirm" type={showPassword ? "text" : "password"} value={confirmation}
          onChange={(e) => setConfirmation(e.target.value)} autoComplete="new-password" placeholder="Enter it again"
          onKeyDown={(e) => e.key === "Enter" && updatePassword()} style={{ ...inputStyle, marginBottom: 12 }} />
        {error && <div role="alert" style={{ color: "#c0392b", fontSize: 13, marginTop: 4, lineHeight: 1.4 }}>{error}</div>}
        {notice && <div role="status" style={{ color: T.greenDk, fontSize: 13, marginTop: 4, lineHeight: 1.4 }}>{notice}</div>}
        <div style={{ marginTop: 14 }}>
          {notice ? <Btn onClick={onComplete}>Continue to sign in</Btn> : <Btn onClick={updatePassword} disabled={busy}>{busy ? "Updating…" : "Update password"}</Btn>}
        </div>
        <p style={{ margin: "16px 0 0", fontSize: 11.5, color: T.sub, lineHeight: 1.45 }}>
          If this link has expired, request another reset link from the sign-in screen.
        </p>
      </div>
      <Disclaimer />
    </>
  );
}

/* ---------- auth: login ---------- */
function Login({ stayLoggedIn = true, onStayLoggedInChange, uiLanguage = DEFAULT_UI_LANGUAGE, onChangeUiLanguage }) {
  const [mode, setMode] = useState("signin");
  const [email, setEmail] = useState("");
  const [signupName, setSignupName] = useState("");
  const [pw, setPw] = useState("");
  const [err, setErr] = useState(null);
  const [notice, setNotice] = useState(null);
  const [busy, setBusy] = useState(false);
  const [showPw, setShowPw] = useState(false);
  const [termsAccepted, setTermsAccepted] = useState(false);
  const [privacyAccepted, setPrivacyAccepted] = useState(false);
  const [signupConfirmation, setSignupConfirmation] = useState(null);

  const policyAcceptanceError = "Please read and accept both the Terms of Service and Privacy & security notice before creating an account.";

  const withEmail = async () => {
    setErr(null); setNotice(null);
    const normalizedEmail = email.trim().toLowerCase();
    if (!normalizedEmail || !pw) { setErr("Please enter your email and password."); return; }
    const normalizedName = signupName.trim();
    if (mode === "signup" && !normalizedName) { setErr("Please enter your name so we know what to call you."); return; }
    if (mode === "signup" && (!termsAccepted || !privacyAccepted)) { setErr(policyAcceptanceError); return; }
    setBusy(true);
    try {
      if (mode === "signup") {
        const { error } = await supabase.auth.signUp({ email: normalizedEmail, password: pw, options: { data: { preferred_name: normalizedName } } });
        if (error) throw error;
        setSignupConfirmation({ name: normalizedName, email: normalizedEmail });
        setTermsAccepted(false); setPrivacyAccepted(false);
        setPw("");
      } else {
        const { error } = await supabase.auth.signInWithPassword({ email: normalizedEmail, password: pw });
        if (error) throw error;
      }
    } catch (e) {
      const code = String(e?.code || e?.name || "").toLowerCase();
      const message = String(e?.message || "").toLowerCase();
      if (code.includes("email_not_confirmed") || message.includes("email not confirmed")) {
        setErr("This account needs email confirmation first. Check your inbox (and spam folder), then try again.");
      } else if (code.includes("invalid_credentials") || message.includes("invalid login credentials")) {
        setErr("Those details didn't work. Check the email and password, or use ‘Forgot or need to set a password?’ to create a new password. Google-created accounts need to set a password before email sign-in will work.");
      } else if (code.includes("user_not_found") || message.includes("user not found")) {
        setErr("We couldn't find an account with that email. Check the address or choose ‘New here? Create an account’.");
      } else if (mode === "signup" && (Number(e?.status) === 504 || /(?:http\s*)?504|gateway timeout|request_timeout|context deadline exceeded|timed out/.test(message))) {
        setSignupConfirmation({ name: normalizedName, email: normalizedEmail, deliveryUncertain: true });
        setTermsAccepted(false); setPrivacyAccepted(false);
        setPw("");
      } else {
        setErr(e.message || "Something went wrong. Please try again.");
      }
    }
    finally { setBusy(false); }
  };

  if (signupConfirmation) {
    return (
      <>
        <Brand />
        <section role="status" aria-live="polite" aria-labelledby="signup-confirmation-title" className="rh-in" style={{ background: "linear-gradient(145deg, #fffdf7 0%, #eef8ef 100%)", borderRadius: 24, padding: 20, boxShadow: T.soft, margin: "20px 0 16px", border: `1px solid ${T.line}` }}>
          <div aria-hidden="true" style={{ width: 54, height: 54, marginBottom: 14, borderRadius: 18, display: "grid", placeItems: "center", background: "#dff3e5", color: T.greenDk, fontSize: 28, fontWeight: 800 }}>✓</div>
          <div style={{ color: T.greenDk, fontSize: 10.5, fontWeight: 900, letterSpacing: 0.9, textTransform: "uppercase" }}>{signupConfirmation.deliveryUncertain ? "Please check before retrying" : "One small step left"}</div>
          <h1 id="signup-confirmation-title" style={{ margin: "6px 0 8px", color: T.greenDk, fontSize: 25, lineHeight: 1.15 }}>Thank you for signing up{signupConfirmation.name ? `, ${signupConfirmation.name}` : ""}!</h1>
          <p style={{ margin: "0 0 14px", color: T.ink, fontSize: 14, lineHeight: 1.55 }}>{signupConfirmation.deliveryUncertain ? "We’re so happy to have you here. Your signup took longer than expected, so we couldn’t confirm whether it completed. A verification email may still have been sent, so please check your inbox before trying again." : "We’re so happy to have you here. To finish setting up your account, please check your email for a verification link and click it to confirm your email address."}</p>
          <div style={{ padding: "12px 13px", borderRadius: 14, background: "rgba(255,255,255,0.82)", border: `1px solid ${T.line}` }}>
            <div style={{ color: T.sub, fontSize: 11.5, marginBottom: 4 }}>{signupConfirmation.deliveryUncertain ? "Check this address for a verification email" : "We sent the link to"}</div>
            <div style={{ color: T.ink, fontSize: 14, fontWeight: 800, overflowWrap: "anywhere" }}>{signupConfirmation.email}</div>
          </div>
          <p style={{ margin: "12px 0 0", color: T.sub, fontSize: 12.5, lineHeight: 1.5 }}>{signupConfirmation.deliveryUncertain ? "Please check your spam or junk folder too. If you find the verification link, click it, then return to sign in. If no email arrives after a few minutes, wait before trying again rather than repeatedly submitting the form." : "If it doesn’t arrive soon, please check your spam or junk folder. Once you’ve verified your email, come back and sign in with your email and password. We’ll be glad to welcome you in."}</p>
          <div style={{ marginTop: 18 }}>
            <Btn onClick={() => { setSignupConfirmation(null); setMode("signin"); setErr(null); setNotice(null); setPw(""); }}>Back to sign in</Btn>
          </div>
        </section>
        <Disclaimer />
      </>
    );
  }

  const withGoogle = async () => {
    setErr(null);
    if (mode === "signup" && (!termsAccepted || !privacyAccepted)) { setErr(policyAcceptanceError); return; }
    try {
      const { error } = await supabase.auth.signInWithOAuth({
        provider: "google",
        // prompt: "select_account" stops Google from silently reusing whichever
        // account was used last — without it, "Continue with Google" after
        // signing out just logs back into the same account with no way to pick
        // a different one on a shared device.
        options: { redirectTo: window.location.origin, queryParams: { prompt: "select_account" } },
      });
      if (error) throw error;
    } catch (e) { setErr(e.message || "Couldn't start Google sign-in."); }
  };

  const resetPassword = async () => {
    setErr(null); setNotice(null);
    if (!email.trim()) { setErr("Enter your email above first, then tap this again."); return; }
    setBusy(true);
    try {
      const { error } = await supabase.auth.resetPasswordForEmail(email.trim().toLowerCase(), {
        redirectTo: window.location.origin,
      });
      if (error) throw error;
      setNotice("If an account exists for that email, a reset link is on its way. Open it to set a new password.");
    } catch (e) { setErr(e.message || "Couldn't send the reset email."); }
    finally { setBusy(false); }
  };

  return (
    <>
      <Brand />
      <div style={{ paddingTop: 8 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "11px 12px", margin: "0 0 12px", borderRadius: 16, background: "rgba(255,255,255,0.78)", border: "1px solid rgba(77,159,104,0.20)", boxShadow: "0 4px 12px rgba(47,97,72,0.06)" }}>
          <div style={{ minWidth: 0, flex: 1 }}>
            <label htmlFor="auth-app-language" style={{ display: "block", color: T.greenDk, fontWeight: 850, fontSize: 13.5 }}>Choose your language</label>
          </div>
          <select id="auth-app-language" value={uiLanguage} onChange={(event) => onChangeUiLanguage?.(event.target.value)} aria-label="Choose your language"
            style={{ width: 174, minHeight: 44, boxSizing: "border-box", border: `1px solid ${T.line}`, borderRadius: 12, padding: "8px 9px", background: "#fff", color: T.ink, fontSize: 12.5, fontWeight: 700, fontFamily: "inherit", cursor: "pointer" }}>
            {UI_LANGUAGES.map((language) => <option key={language.code} value={language.code}>{language.nativeLabel}</option>)}
          </select>
        </div>
        <div className="rh-in" style={{ background: "linear-gradient(135deg, #fffdf7 0%, #eef8ef 100%)", borderRadius: 24, padding: 17, boxShadow: T.soft, margin: "0 0 16px", border: `1px solid ${T.line}` }}>
          <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 12 }}>
            <Portrait src={IMG.rex} name="Rex" size={76} tint="#dff5e4" />
            <div>
              <div style={{ color: T.greenDk, fontSize: 11, fontWeight: 900, letterSpacing: 0.8, textTransform: "uppercase" }}>A calmer place to start</div>
              <h1 style={{ margin: "3px 0 4px", fontSize: 23, lineHeight: 1.1, color: T.greenDk }}>You don’t have to work it out alone.</h1>
              <p style={{ margin: 0, fontSize: 12.5, color: T.sub, lineHeight: 1.4 }}>Free, private support for the next small step.</p>
            </div>
          </div>
          <p style={{ margin: "0 0 13px", fontSize: 13.5, lineHeight: 1.5, color: T.ink }}>
            Chat with AI guides, use practical tools, keep a private journal, or work through the optional 8-week plan at your own pace.
          </p>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
            {[
              { Icon: MessageCircle, label: "AI guides, any time" },
              { Icon: CalendarCheck, label: "An optional 8-week plan" },
              { Icon: BookOpen, label: "A private journal" },
              { Icon: Wrench, label: "A self-help toolkit" },
            ].map(({ Icon, label }, i) => (
              <div key={i} style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <div style={{ width: 28, height: 28, borderRadius: 9, background: "#eaf5ef",
                  display: "grid", placeItems: "center", flexShrink: 0 }}>
                  <Icon size={14} color={T.greenDk} />
                </div>
                <span style={{ fontSize: 12, color: T.ink, lineHeight: 1.3 }}>{label}</span>
              </div>
            ))}
          </div>
          <div style={{ marginTop: 12, fontSize: 11.5, color: T.sub, lineHeight: 1.4 }}>Support tool only — not a replacement for a doctor, psychologist, or emergency service.</div>
        </div>
        <div className="rh-in" style={{ background: T.card, borderRadius: 22, padding: 18, boxShadow: T.soft, margin: "0 0 16px" }}>
          <h2 style={{ margin: "0 0 4px", fontSize: 20, color: T.greenDk }}>{mode === "signup" ? "Create your account" : "Welcome back"}</h2>
          <p style={{ margin: "0 0 15px", fontSize: 13.5, color: T.sub, lineHeight: 1.5 }}>
            {mode === "signup" ? "It only takes a minute. Your space here is private to you." : "Sign in to continue to your private space."}
          </p>
          {mode === "signup" && <label style={{ display: "block", marginBottom: 10 }}>
            <span style={{ ...fieldLabel, display: "block", marginBottom: 5 }}>Your name <span style={{ color: "#c0392b" }}>*</span></span>
            <input value={signupName} onChange={(e) => setSignupName(e.target.value)} placeholder="What should we call you?"
              autoComplete="name" required style={inputStyle} />
          </label>}
          <label htmlFor="auth-email" style={{ ...fieldLabel, display: "block", marginBottom: 5 }}>Email</label>
          <input id="auth-email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com"
            autoComplete="email" style={{ ...inputStyle, marginBottom: 10 }} />
          <label htmlFor="auth-password" style={{ ...fieldLabel, display: "block", marginBottom: 5 }}>Password</label>
          <div style={{ position: "relative" }}>
            <input id="auth-password" type={showPw ? "text" : "password"} value={pw} onChange={(e) => setPw(e.target.value)} placeholder="Enter your password"
              autoComplete={mode === "signup" ? "new-password" : "current-password"}
              onKeyDown={(e) => e.key === "Enter" && withEmail()} style={{ ...inputStyle, paddingRight: 46 }} />
            <button type="button" onClick={() => setShowPw((v) => !v)}
              aria-label={showPw ? "Hide password" : "Show password"} title={showPw ? "Hide password" : "Show password"}
              style={{ position: "absolute", right: 6, top: "50%", transform: "translateY(-50%)", background: "none",
                border: "none", cursor: "pointer", color: T.sub, padding: 8, display: "grid", placeItems: "center" }}>
              {showPw ? <EyeOff size={18} /> : <Eye size={18} />}
            </button>
          </div>
          {mode === "signin" && (
            <button type="button" onClick={resetPassword} disabled={busy}
              style={{ display: "block", width: "100%", margin: "8px 0 2px", padding: "9px 10px", textAlign: "left", background: "#eef8f1", border: `1px solid ${T.green}`, borderRadius: 11, color: T.greenDk, cursor: busy ? "default" : "pointer", fontSize: 13, fontWeight: 800, textDecoration: "underline", textUnderlineOffset: 2, opacity: busy ? 0.65 : 1 }}>
              Forgot or need to set a password?
            </button>
          )}
          <label style={{ display: "flex", alignItems: "flex-start", gap: 9, marginTop: 12, color: T.ink, fontSize: 13, lineHeight: 1.4, cursor: "pointer" }}>
            <input type="checkbox" checked={stayLoggedIn} onChange={(e) => onStayLoggedInChange?.(e.target.checked)} style={{ width: 18, height: 18, marginTop: 1, accentColor: T.green, flexShrink: 0 }} />
            <span><strong>Stay logged in</strong><br /><span style={{ color: T.sub, fontSize: 12 }}>Leave this on for your own device. Turn it off on a shared device.</span></span>
          </label>
          {err && <div style={{ color: "#c0392b", fontSize: 13, marginTop: 10, lineHeight: 1.4 }}>{err}</div>}
          {notice && <div style={{ color: T.greenDk, fontSize: 13, marginTop: 10, lineHeight: 1.4 }}>{notice}</div>}
          {mode === "signup" && <div style={{ marginTop: 13, padding: "11px 12px", borderRadius: 14, background: "#f7fbf7", border: `1px solid ${T.line}`, color: T.sub, fontSize: 12, lineHeight: 1.45 }}>
            <div style={{ marginBottom: 8, fontWeight: 750, color: T.ink }}>Please read and accept these before creating your account:</div>
            <label style={{ display: "flex", alignItems: "flex-start", gap: 8, marginBottom: 8, cursor: "pointer" }}>
              <input type="checkbox" checked={termsAccepted} onChange={(e) => setTermsAccepted(e.target.checked)} style={{ width: 18, height: 18, marginTop: 1, accentColor: T.green, flexShrink: 0 }} />
              <span>I have read and agree to the <TermsLink variant="inline" />.</span>
            </label>
            <label style={{ display: "flex", alignItems: "flex-start", gap: 8, cursor: "pointer" }}>
              <input type="checkbox" checked={privacyAccepted} onChange={(e) => setPrivacyAccepted(e.target.checked)} style={{ width: 18, height: 18, marginTop: 1, accentColor: T.green, flexShrink: 0 }} />
              <span>I have read the <PrivacyLink variant="inline" /> and consent to The Resilience Hub handling my information as described.</span>
            </label>
          </div>}
          <div style={{ marginTop: 14 }}>
            <Btn onClick={withEmail} disabled={busy}>{busy ? "Please wait…" : mode === "signup" ? "Create account" : "Sign in"}</Btn>
          </div>
          {mode === "signin" ? (
            <button type="button" onClick={() => { setMode("signup"); setErr(null); setNotice(null); setTermsAccepted(false); setPrivacyAccepted(false); }}
              style={{ width: "100%", minHeight: 58, display: "flex", alignItems: "center", gap: 11, marginTop: 14, padding: "10px 14px", textAlign: "left", background: "linear-gradient(135deg, #e3f5e8 0%, #c5e7cf 100%)", border: `2px solid ${T.green}`, borderRadius: 16, color: T.greenDk, cursor: "pointer", boxShadow: "0 6px 14px rgba(47,97,72,0.12)" }}>
              <span style={{ width: 34, height: 34, borderRadius: 11, display: "grid", placeItems: "center", background: T.green, color: "#fff", fontSize: 23, fontWeight: 500, lineHeight: 1 }} aria-hidden="true">+</span>
              <span style={{ flex: 1 }}><strong style={{ display: "block", fontSize: 15 }}>New here? Create your account</strong><span style={{ display: "block", fontSize: 11.5, marginTop: 2, color: T.sub }}>Start your private Hub space with email and password.</span></span>
              <ChevronRight size={19} aria-hidden="true" />
            </button>
          ) : (
            <button type="button" onClick={() => { setMode("signin"); setErr(null); setNotice(null); setTermsAccepted(false); setPrivacyAccepted(false); }}
              style={{ width: "100%", minHeight: 46, marginTop: 12, background: "#fff", border: `1px solid ${T.line}`, borderRadius: 14, color: T.greenDk, cursor: "pointer", fontSize: 13.5, fontWeight: 800 }}>Already have an account? Sign in</button>
          )}
          <div style={{ marginTop: 16, padding: "13px 14px", borderRadius: 16, background: "#fff", border: `1px solid ${T.line}` }}>
            <div style={{ display: "flex", alignItems: "center", gap: 8, fontWeight: 800, fontSize: 13.5, color: T.ink }}><LifeBuoy size={17} color={T.greenDk} /> Having trouble signing in?</div>
            <div style={{ fontSize: 12.5, color: T.sub, lineHeight: 1.45, margin: "5px 0 9px" }}>Please contact us straight away, and Lisa will get you sorted. We will never ask you for your password, journal pin or recovery answer.</div>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
              <a href="mailto:lisa@resiliencehubnsw.com.au?subject=Help%20signing%20in%20to%20The%20Resilience%20Hub" style={{ flex: "1 1 150px", textAlign: "center", textDecoration: "none", borderRadius: 999, padding: "9px 11px", background: "#eaf5ef", color: T.greenDk, fontWeight: 800, fontSize: 12.5 }}>Email us</a>
            </div>
          </div>
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 10, margin: "2px 0 14px", color: T.sub, fontSize: 12 }}>
          <div style={{ flex: 1, height: 1, background: T.line }} /> or <div style={{ flex: 1, height: 1, background: T.line }} />
        </div>
        <button type="button" onClick={withGoogle} disabled={busy} style={{ width: "100%", minHeight: 52, display: "flex", alignItems: "center", justifyContent: "center", gap: 11, borderRadius: 16, border: "1px solid #d7dce5", background: "#fff", color: "#243247", cursor: busy ? "default" : "pointer", fontSize: 15, fontWeight: 800, boxShadow: "0 5px 14px rgba(38, 52, 71, 0.10)", opacity: busy ? 0.65 : 1 }}>
          <span aria-hidden="true" style={{ width: 25, height: 25, borderRadius: 7, display: "grid", placeItems: "center", background: "#fff", fontSize: 20, fontWeight: 900, fontFamily: "Arial, sans-serif", color: "#4285F4", lineHeight: 1 }}>G</span>
          <span>Continue with Google</span>
        </button>
        <Disclaimer />
      </div>
    </>
  );
}

/* ---------- admin (role-gated) ---------- */
function GuidePersonalityEditor({ guidePrompts, onSave }) {
  const order = ["juan", "carlos", "mick", "lila", "rex"];
  const [slug, setSlug] = useState("juan");
  const current = guidePrompts?.[slug] ?? PERSONALITY_DEFAULTS[slug];
  const [draft, setDraft] = useState(current);
  const [status, setStatus] = useState("");

  // keep the box in sync when switching guides
  useEffect(() => { setDraft(guidePrompts?.[slug] ?? PERSONALITY_DEFAULTS[slug]); setStatus(""); }, [slug, guidePrompts]);

  const dirty = draft !== current;
  const isDefault = current === PERSONALITY_DEFAULTS[slug];

  return (
    <>
      <SectionTitle>Guide personalities</SectionTitle>
      <p style={{ fontSize: 13, color: T.sub, margin: "0 2px 10px", lineHeight: 1.5 }}>
        Fine-tune how each guide talks and feels — their tone, humour, and character. Changes go live for everyone
        straight away. The safety rules, their role, and what they remember are locked underneath and can't be changed here.
      </p>

      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 12 }}>
        {order.map((s) => (
          <button key={s} onClick={() => setSlug(s)}
            style={{ borderRadius: 999, padding: "8px 14px", fontSize: 13.5, fontWeight: 600, cursor: "pointer",
              border: slug === s ? `2px solid ${T.green}` : `1px solid ${T.line}`,
              background: slug === s ? "#eaf6ef" : "#fff", color: T.ink }}>
            {CHARS[s].name}
          </button>
        ))}
      </div>

      <div style={{ background: T.card, borderRadius: 18, padding: 16, boxShadow: T.soft }}>
        <div style={{ fontWeight: 700, marginBottom: 2 }}>{CHARS[slug].name}'s personality</div>
        <div style={{ fontSize: 12, color: T.sub, marginBottom: 10 }}>{CHARS[slug].role}</div>
        <textarea value={draft} onChange={(e) => setDraft(e.target.value)} rows={8}
          style={{ width: "100%", resize: "vertical", borderRadius: 12, border: `1px solid ${T.line}`, padding: "12px 13px",
            fontSize: 14, lineHeight: 1.5, background: "#fff", color: T.ink, outline: "none", fontFamily: "inherit" }} />
        <div style={{ display: "flex", alignItems: "center", gap: 10, marginTop: 12, flexWrap: "wrap" }}>
          <button onClick={() => { onSave(slug, draft.trim()); setStatus("Saved — live now."); setTimeout(() => setStatus(""), 2500); }}
            disabled={!dirty}
            style={{ background: dirty ? `linear-gradient(180deg, #3fb072, ${T.green})` : "#cfc6da", color: "#fff",
              border: "none", borderRadius: 12, padding: "11px 20px", fontSize: 14.5, fontWeight: 700, cursor: dirty ? "pointer" : "default" }}>
            Save changes
          </button>
          <button onClick={() => { setDraft(PERSONALITY_DEFAULTS[slug]); }}
            disabled={draft === PERSONALITY_DEFAULTS[slug]}
            style={{ background: "#fff", color: T.ink, border: `1px solid ${T.line}`, borderRadius: 12,
              padding: "11px 16px", fontSize: 14, fontWeight: 600, cursor: draft === PERSONALITY_DEFAULTS[slug] ? "default" : "pointer",
              opacity: draft === PERSONALITY_DEFAULTS[slug] ? 0.5 : 1 }}>
            Reset to default
          </button>
          <span style={{ fontSize: 12.5, color: status ? T.greenDk : T.sub }}>
            {status || (isDefault ? "Using the original personality" : "Customised")}
          </span>
        </div>
      </div>
    </>
  );
}

function formatActivityAge(value) {
  const seconds = Math.max(0, Math.floor((Date.now() - new Date(value).getTime()) / 1000));
  if (seconds < 60) return "Just now";
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes} min${minutes === 1 ? "" : "s"} ago`;
  const hours = Math.floor(minutes / 60);
  return `${hours} hr${hours === 1 ? "" : "s"} ago`;
}
function formatDuration(seconds) {
  const minutes = Math.max(0, Math.round(Number(seconds || 0) / 60));
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  const remainder = minutes % 60;
  return remainder ? `${hours}h ${remainder}m` : `${hours}h`;
}
function sydneyDayStart(date = new Date()) {
  const wall = new Date(date.toLocaleString("en-US", { timeZone: "Australia/Sydney" }));
  const offset = wall.getTime() - date.getTime();
  wall.setHours(0, 0, 0, 0);
  return new Date(wall.getTime() - offset);
}
function mergedActivitySeconds(rows, now, rangeStart = null, rangeEnd = now) {
  const intervals = (rows || []).map((row) => {
    const start = new Date(row.started_at).getTime();
    const lastSeen = new Date(row.last_seen_at || row.started_at).getTime();
    const end = row.ended_at ? new Date(row.ended_at).getTime() : Math.min(now, lastSeen + ACTIVITY_ACTIVE_WINDOW_MS);
    return { start: Math.max(start, rangeStart ?? start), end: Math.min(end, rangeEnd) };
  }).filter((interval) => interval.end > interval.start).sort((a, b) => a.start - b.start || a.end - b.end);
  let total = 0;
  let current = null;
  intervals.forEach((interval) => {
    if (!current) { current = interval; return; }
    if (interval.start <= current.end + 1000) current.end = Math.max(current.end, interval.end);
    else { total += current.end - current.start; current = interval; }
  });
  if (current) total += current.end - current.start;
  return total / 1000;
}
function AdminActivity({ onBack }) {
  const [presence, setPresence] = useState(null);
  const [sessions, setSessions] = useState(null);
  const [profiles, setProfiles] = useState([]);
  const [error, setError] = useState("");
  const [refreshedAt, setRefreshedAt] = useState(null);
  const [refreshing, setRefreshing] = useState(false);
  const load = useCallback(async () => {
    setRefreshing(true);
    try {
      if (!supabase) { setPresence([]); setSessions([]); setProfiles([]); setRefreshedAt(new Date()); return; }
      setError("");
      const cutoff = new Date(Date.now() - 35 * 24 * 60 * 60 * 1000).toISOString();
      const [{ data: live, error: liveError }, { data: usage, error: usageError }, { data: profileRows, error: profileError }] = await Promise.all([
        supabase.from("rh_activity_presence").select("user_id,display_name,section,last_seen_at,session_started_at").order("last_seen_at", { ascending: false }),
        supabase.from("rh_usage_sessions").select("id,user_id,started_at,ended_at,last_seen_at,section").gte("started_at", cutoff).order("started_at", { ascending: false }),
        supabase.from("profiles").select("id,preferred_name").order("created_at", { ascending: false }),
      ]);
      if (liveError || usageError || profileError) throw new Error(liveError?.message || usageError?.message || profileError?.message || "Unable to load activity.");
      setPresence(live || []); setSessions(usage || []); setProfiles(profileRows || []); setRefreshedAt(new Date());
    } catch (e) { setError(e?.message || "Unable to load activity data."); setPresence([]); setSessions([]); setProfiles([]); }
    finally { setRefreshing(false); }
  }, []);
  useEffect(() => { load(); const timer = setInterval(load, 60 * 1000); return () => clearInterval(timer); }, [load]);
  const active = (presence || []).filter((row) => Date.now() - new Date(row.last_seen_at).getTime() <= ACTIVITY_ACTIVE_WINDOW_MS);
  const profileNames = Object.fromEntries((profiles || []).map((row) => [row.id, String(row.preferred_name || "").trim()]));
  const userNames = Object.fromEntries((presence || []).map((row) => [row.user_id, profileNames[row.user_id] || (row.display_name && row.display_name !== "friend" ? row.display_name : "Unnamed member")]));
  const now = Date.now();
  const durationFor = (row) => {
    const start = new Date(row.started_at).getTime();
    const lastSeen = new Date(row.last_seen_at || row.started_at).getTime();
    const end = row.ended_at ? new Date(row.ended_at).getTime() : Math.min(now, lastSeen + ACTIVITY_ACTIVE_WINDOW_MS);
    return Math.max(0, (end - start) / 1000);
  };
  const usage = sessions || [];
  const todayStart = sydneyDayStart(new Date(now)).getTime();
  const rangeStartFor = (days) => days === 1 ? todayStart : todayStart - (days - 1) * 24 * 60 * 60 * 1000;
  const totalFor = (days) => mergedActivitySeconds(usage, now, rangeStartFor(days), now);
  const memberStats = Object.values(usage.reduce((all, row) => {
    const key = row.user_id || "unknown";
    if (!all[key]) all[key] = { id: key, name: userNames[key] || "Member", day: 0, week: 0, month: 0, sections: Object.fromEntries(ACTIVITY_SECTIONS.map((section) => [section, 0])) };
    const age = now - new Date(row.started_at).getTime();
    if (age <= 30 * 24 * 60 * 60 * 1000) {
      all[key].month = mergedActivitySeconds(usage.filter((item) => item.user_id === key), now, rangeStartFor(30), now);
      all[key].week = mergedActivitySeconds(usage.filter((item) => item.user_id === key), now, rangeStartFor(7), now);
      all[key].day = mergedActivitySeconds(usage.filter((item) => item.user_id === key), now, rangeStartFor(1), now);
      ACTIVITY_SECTIONS.forEach((section) => { all[key].sections[section] = mergedActivitySeconds(usage.filter((item) => item.user_id === key && item.section === section), now, rangeStartFor(30), now); });
    }
    return all;
  }, {})).sort((a, b) => b.month - a.month);
  const qualifiedMembers = memberStats.filter((row) => row.month > ACTIVITY_REPORT_THRESHOLD_SECONDS);
  const byBucket = { Morning: 0, Afternoon: 0, Evening: 0, "Late night": 0 };
  usage.forEach((row) => { const hour = Number(new Intl.DateTimeFormat("en-AU", { timeZone: "Australia/Sydney", hour: "numeric", hour12: false }).format(new Date(row.started_at))); const bucket = hour >= 5 && hour < 12 ? "Morning" : hour >= 12 && hour < 17 ? "Afternoon" : hour >= 17 && hour < 22 ? "Evening" : "Late night"; byBucket[bucket] += durationFor(row); });
  return (
    <>
      <Brand right={<BackBtn onBack={onBack} label="Admin" />} />
      <div style={{ display: "flex", alignItems: "center", gap: 8, marginTop: 6, marginBottom: 4 }}><Radio size={18} color={T.greenDk} /><h2 style={{ fontSize: 18, margin: 0, flex: 1 }}>Activity &amp; usage</h2><button type="button" onClick={(event) => { event.preventDefault(); event.stopPropagation(); void load(); }} disabled={refreshing} aria-label="Refresh activity data" title="Refresh activity data" style={{ display: "inline-flex", alignItems: "center", gap: 6, border: `1px solid ${T.line}`, background: refreshing ? "#f1f3f2" : T.card, color: T.greenDk, borderRadius: 999, padding: "7px 10px", fontSize: 12, fontWeight: 750, cursor: refreshing ? "default" : "pointer", opacity: refreshing ? 0.7 : 1 }}><RotateCcw size={14} style={{ transform: refreshing ? "rotate(180deg)" : "none", transition: "transform .25s" }} />{refreshing ? "Refreshing…" : "Refresh"}</button></div>
      <p style={{ fontSize: 13, color: T.sub, margin: "0 2px 14px", lineHeight: 1.5 }}>Admin-only service information. Usage counts visible, active time only and stops after 5 minutes without activity or when the app is hidden. Reports use broad section names only — never guide titles, journal entries, notes, chats, uploads, or other private content.</p>
      {error && <div style={{ background: "#fff4f2", color: "#a4453c", borderRadius: 12, padding: 11, fontSize: 12.5, marginBottom: 12 }}>{error}</div>}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: 10, marginBottom: 16 }}>
        <div style={{ background: "#eaf6ef", borderRadius: 16, padding: 14 }}><div style={{ fontSize: 12, color: T.sub }}>Active now</div><div style={{ fontSize: 28, fontWeight: 850, color: T.greenDk }}>{active.length}</div><div style={{ fontSize: 11, color: T.sub }}>seen within 2 minutes</div></div>
        <div style={{ background: "#fff5d9", borderRadius: 16, padding: 14 }}><div style={{ fontSize: 12, color: T.sub }}>Last refresh</div><div style={{ fontSize: 15, fontWeight: 800, color: T.ink, marginTop: 7 }}>{refreshedAt ? refreshedAt.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }) : "Loading…"}</div><div style={{ fontSize: 11, color: T.sub }}>refreshes every minute</div></div>
      </div>
      <div style={{ fontSize: 15, color: T.greenDk, fontWeight: 900, letterSpacing: 0.7, textTransform: "uppercase", margin: "7px 2px 10px" }}>Active users</div>
      <div style={{ display: "flex", flexDirection: "column", gap: 8, marginBottom: 18 }}>
        {presence === null && <div style={{ color: T.sub, fontSize: 13 }}>Loading…</div>}
        {presence && active.length === 0 && <div style={{ background: T.card, borderRadius: 14, padding: 13, color: T.sub, fontSize: 13 }}>Nobody is active right now.</div>}
        {active.map((row) => <div key={row.user_id} style={{ background: T.card, borderRadius: 14, padding: 13, boxShadow: T.soft, display: "flex", alignItems: "center", gap: 10 }}><div style={{ width: 9, height: 9, borderRadius: "50%", background: T.green, flexShrink: 0 }} /><div style={{ flex: 1 }}><div style={{ fontWeight: 750, fontSize: 13.5 }}>{userNames[row.user_id] || "Unnamed member"}</div><div style={{ color: T.sub, fontSize: 12 }}>{row.section} · {formatActivityAge(row.last_seen_at)}</div></div></div>)}
      </div>
      <div style={{ fontSize: 15, color: T.greenDk, fontWeight: 900, letterSpacing: 0.7, textTransform: "uppercase", margin: "7px 2px 10px" }}>Usage overview</div>
      <div style={{ background: T.card, borderRadius: 16, padding: 14, boxShadow: T.soft, marginBottom: 12 }}>
        {[['Today', 1], ['Last 7 days', 7], ['Last 30 days', 30]].map(([label, days]) => <div key={label} style={{ display: "flex", justifyContent: "space-between", padding: "8px 0", borderBottom: label === "Last 30 days" ? "none" : `1px solid ${T.line}`, fontSize: 13.5 }}><span>{label}</span><strong>{formatDuration(totalFor(days))}</strong></div>)}
      </div>
      <div style={{ background: T.card, borderRadius: 16, padding: 14, boxShadow: T.soft, marginBottom: 12 }}><div style={{ fontWeight: 750, marginBottom: 4 }}>Usage by member</div><div style={{ color: T.sub, fontSize: 12, lineHeight: 1.45, marginBottom: 8 }}>Section detail appears only after more than 10 minutes of counted active use in the last 30 days.</div>{memberStats.length === 0 ? <div style={{ color: T.sub, fontSize: 13 }}>No usage sessions recorded yet.</div> : memberStats.map((row) => <div key={row.id} style={{ padding: "9px 0", borderBottom: `1px solid ${T.line}` }}><div style={{ fontWeight: 700, fontSize: 13.5, marginBottom: 5 }}>{row.name}</div><div style={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: 5, fontSize: 11.5, color: T.sub }}><span>Day <strong style={{ color: T.ink }}>{formatDuration(row.day)}</strong></span><span>Week <strong style={{ color: T.ink }}>{formatDuration(row.week)}</strong></span><span>Month <strong style={{ color: T.ink }}>{formatDuration(row.month)}</strong></span></div></div>)}</div>
      <div style={{ background: T.card, borderRadius: 16, padding: 14, boxShadow: T.soft, marginBottom: 12 }}><div style={{ fontWeight: 750, marginBottom: 4 }}>Section engagement</div><div style={{ color: T.sub, fontSize: 12, lineHeight: 1.45, marginBottom: 8 }}>Broad categories only. Members under the 10-minute threshold are not listed here.</div>{qualifiedMembers.length === 0 ? <div style={{ color: T.sub, fontSize: 13 }}>No member has passed the 10-minute reporting threshold yet.</div> : qualifiedMembers.map((row) => <div key={row.id} style={{ padding: "9px 0", borderBottom: `1px solid ${T.line}` }}><div style={{ fontWeight: 700, fontSize: 13.5, marginBottom: 6 }}>{row.name}</div><div style={{ display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: "5px 10px", fontSize: 12, color: T.sub }}>{ACTIVITY_SECTIONS.filter((section) => row.sections[section] > 0).map((section) => <span key={section}>{section} <strong style={{ color: T.ink }}>{formatDuration(row.sections[section])}</strong></span>)}</div></div>)}</div>
      <div style={{ background: T.card, borderRadius: 16, padding: 14, boxShadow: T.soft }}><div style={{ fontWeight: 750, marginBottom: 4 }}>Time-of-day activity</div><div style={{ color: T.sub, fontSize: 12, lineHeight: 1.45, marginBottom: 6 }}>Counted active time grouped into broad local-time periods.</div>{Object.entries(byBucket).map(([label, seconds]) => <div key={label} style={{ display: "flex", justifyContent: "space-between", padding: "7px 0", fontSize: 13, color: T.sub }}><span>{label}</span><strong style={{ color: T.ink }}>{formatDuration(seconds)}</strong></div>)}</div>
    </>
  );
}

function AdminIntakes({ onBack }) {
  const [rows, setRows] = useState(null);
  const [selected, setSelected] = useState(null);
  const [filter, setFilter] = useState("all");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const load = useCallback(async () => {
    setError("");
    if (!supabase) { setRows([]); return; }
    const { data, error: loadError } = await supabase.from("program_intakes").select("id,form_version,status,data,consent_name,signature,signed_date,agreement_accepted_at,medical_sharing_consent,submitted_at,updated_at").order("updated_at", { ascending: false });
    if (loadError) setError(loadError.message || "Unable to load intake submissions.");
    setRows(data || []);
  }, []);
  useEffect(() => { load(); }, [load]);
  const updateStatus = async (row, status) => {
    setSaving(true); setError("");
    const { error: updateError } = await supabase.from("program_intakes").update({ status, updated_at: new Date().toISOString() }).eq("id", row.id);
    if (updateError) setError(updateError.message || "Unable to update status.");
    else { const next = { ...row, status }; setRows((current) => (current || []).map((item) => item.id === row.id ? next : item)); setSelected(next); }
    setSaving(false);
  };
  const removeSubmission = async (row) => {
    if (!window.confirm("Delete this intake submission permanently? This cannot be undone.")) return;
    setSaving(true); setError("");
    const { error: deleteError } = await supabase.from("program_intakes").delete().eq("id", row.id);
    if (deleteError) setError(deleteError.message || "Unable to delete this submission.");
    else { setRows((current) => (current || []).filter((item) => item.id !== row.id)); setSelected(null); }
    setSaving(false);
  };
  const visible = (rows || []).filter((row) => filter === "all" || row.status === filter);
  const display = (value) => Array.isArray(value) ? value.join(", ") : value === true ? "Yes" : value === false ? "No" : (value || "—");
  const groups = [
    ["Personal details", ["full_name", "date_of_birth", "gender", "address", "phone", "email", "preferred_contact"]],
    ["Emergency contacts", ["emergency_primary_name", "emergency_primary_relationship", "emergency_primary_phone", "emergency_secondary_name", "emergency_secondary_relationship", "emergency_secondary_phone"]],
    ["Referral, WDO & legal", ["referral_source", "wdo_participant", "revenue_nsw_ref", "legal_obligations", "legal_details"]],
    ["Health & clinical background", ["gp_name", "medical_clinic", "mental_health_plan", "medical_conditions", "current_support_meds", "allergies_special_care"]],
    ["Situation, goals & strengths", ["housing_status", "employment_status", "goals", "enjoys", "comfortable", "values", "skills", "strengths", "problem_response", "support_style", "main_goal", "wanted_to_do", "support_needed"]],
  ];
  const labels = { full_name: "Full name", date_of_birth: "Date of birth", gender: "Gender", address: "Address", phone: "Phone", email: "Email", preferred_contact: "Preferred contact", emergency_primary_name: "Primary contact", emergency_primary_relationship: "Primary relationship", emergency_primary_phone: "Primary phone", emergency_secondary_name: "Secondary contact", emergency_secondary_relationship: "Secondary relationship", emergency_secondary_phone: "Secondary phone", referral_source: "Referral source", wdo_participant: "WDO participant", revenue_nsw_ref: "Revenue NSW reference", legal_obligations: "Legal obligations", legal_details: "Legal details", gp_name: "GP", medical_clinic: "Medical clinic", mental_health_plan: "Mental Health Plan", medical_conditions: "Medical conditions", current_support_meds: "Current support / medications", allergies_special_care: "Allergies / special care", housing_status: "Housing status", employment_status: "Employment status", goals: "Program goals", enjoys: "Enjoys", comfortable: "Comfortable", values: "Values", skills: "Skills", strengths: "Strengths", problem_response: "Problem response", support_style: "Works best", main_goal: "Main goal", wanted_to_do: "Wants to do", support_needed: "Support needed" };
  if (selected) return <><Brand right={<BackBtn onBack={() => setSelected(null)} label="Intakes" />} /><div style={{ display: "flex", alignItems: "center", gap: 8, marginTop: 6, marginBottom: 5 }}><FileText size={18} color={T.green} /><h2 style={{ fontSize: 18, margin: 0, flex: 1 }}>{selected.data?.full_name || selected.consent_name || "Intake submission"}</h2></div><div style={{ color: T.sub, fontSize: 12.5, marginBottom: 12 }}>Updated {new Date(selected.updated_at).toLocaleString("en-AU")} · {selected.submitted_at ? `Submitted ${new Date(selected.submitted_at).toLocaleString("en-AU")}` : "Draft"}</div><div style={{ display: "flex", gap: 7, marginBottom: 14, flexWrap: "wrap" }}>{["draft", "submitted", "reviewing", "reviewed_approved", "archived"].map((status) => <button key={status} type="button" disabled={saving} onClick={() => updateStatus(selected, status)} style={{ border: `1px solid ${selected.status === status ? T.green : T.line}`, background: selected.status === status ? "#e7f5eb" : T.card, color: selected.status === status ? T.greenDk : T.ink, borderRadius: 999, padding: "8px 11px", fontSize: 12, fontWeight: 750, cursor: "pointer", textTransform: "capitalize" }}>{status.replace("_", " ")}</button>)}</div>{groups.map(([title, keys]) => <div key={title} style={{ background: T.card, borderRadius: 16, padding: 14, boxShadow: T.soft, marginBottom: 10 }}><div style={{ color: T.greenDk, fontWeight: 850, marginBottom: 9 }}>{title}</div>{keys.map((key) => <div key={key} style={{ borderBottom: `1px solid ${T.line}`, padding: "7px 0", fontSize: 13, lineHeight: 1.45 }}><div style={{ color: T.sub, fontSize: 11.5, fontWeight: 750 }}>{labels[key]}</div><div style={{ whiteSpace: "pre-wrap" }}>{display(selected.data?.[key])}</div></div>)}</div>)}<div style={{ background: T.card, borderRadius: 16, padding: 14, boxShadow: T.soft, marginBottom: 10 }}><div style={{ color: T.greenDk, fontWeight: 850, marginBottom: 9 }}>Consents &amp; sign-off</div><div style={{ fontSize: 13, lineHeight: 1.55 }}>Program agreement accepted: {selected.agreement_accepted_at ? new Date(selected.agreement_accepted_at).toLocaleString("en-AU") : "No"}<br />Privacy consent: {selected.data?.privacy_consent ? "Yes" : "No"}<br />Participant name: {selected.consent_name || "—"}<br />Typed signature: {selected.signature || "—"}<br />Signed date: {selected.signed_date || "—"}<br />Medical-sharing consent: {selected.medical_sharing_consent ? display(selected.medical_sharing_consent.types) : "Not selected"}</div></div>{selected.status !== "archived" && <button type="button" disabled={saving || selected.status === "reviewed_approved"} onClick={() => updateStatus(selected, "reviewed_approved")} style={{ width: "100%", border: "none", background: selected.status === "reviewed_approved" ? "#c9c9c9" : T.greenDk, color: "#fff", borderRadius: 15, padding: "13px 14px", fontSize: 14, fontWeight: 850, cursor: saving || selected.status === "reviewed_approved" ? "default" : "pointer", boxShadow: selected.status === "reviewed_approved" ? "none" : "0 8px 16px rgba(44,125,80,0.2)", opacity: saving ? 0.7 : 1, marginBottom: 9 }}>{saving ? "Saving…" : selected.status === "reviewed_approved" ? "Reviewed and approved" : "Confirm Juan has reviewed this form"}</button>}{selected.status !== "archived" && <button type="button" disabled={saving} onClick={() => updateStatus(selected, "archived")} style={{ width: "100%", border: `1px solid ${T.line}`, background: T.card, color: T.ink, borderRadius: 15, padding: "12px 14px", fontSize: 13, fontWeight: 750, cursor: "pointer", marginBottom: 9 }}>Archive form</button>}{selected.status === "archived" && <button type="button" disabled={saving} onClick={() => updateStatus(selected, "submitted")} style={{ width: "100%", border: `1px solid ${T.green}`, background: "#e7f5eb", color: T.greenDk, borderRadius: 15, padding: "12px 14px", fontSize: 13, fontWeight: 750, cursor: "pointer", marginBottom: 9 }}>Restore to submissions</button>}<button type="button" disabled={saving} onClick={() => removeSubmission(selected)} style={{ width: "100%", border: "1px solid #efcccc", background: "#fff5f5", color: "#a4453c", borderRadius: 15, padding: "12px 14px", fontSize: 13, fontWeight: 750, cursor: "pointer", marginBottom: 20 }}>Delete submission permanently</button></>;
  const filters = [["all", "All submissions"], ["submitted", "Submitted"], ["reviewing", "Reviewing"], ["reviewed_approved", "Reviewed and approved"], ["archived", "Archived"], ["draft", "Drafts"]];
  return <><Brand right={<BackBtn onBack={onBack} label="Admin" />} /><div style={{ display: "flex", alignItems: "center", gap: 8, marginTop: 6, marginBottom: 5 }}><FileText size={18} color={T.green} /><h2 style={{ fontSize: 18, margin: 0, flex: 1 }}>Intake submissions</h2><button type="button" onClick={load} style={{ border: `1px solid ${T.line}`, background: T.card, borderRadius: 999, padding: "7px 10px", color: T.greenDk, fontWeight: 750, cursor: "pointer" }}>Refresh</button></div><p style={{ color: T.sub, fontSize: 12.5, lineHeight: 1.45, margin: "0 0 12px" }}>Authorised admin view. Intake answers contain sensitive personal and health information.</p><div style={{ display: "flex", gap: 7, overflowX: "auto", paddingBottom: 9 }}>{filters.map(([status, label]) => <button key={status} type="button" onClick={() => setFilter(status)} style={{ border: `1px solid ${filter === status ? T.green : T.line}`, background: filter === status ? "#e7f5eb" : T.card, color: filter === status ? T.greenDk : T.ink, borderRadius: 999, padding: "8px 11px", fontSize: 12, fontWeight: 750, cursor: "pointer", whiteSpace: "nowrap" }}>{label}</button>)}</div>{error && <div style={{ background: "#fff0f0", color: "#a4453c", borderRadius: 12, padding: 11, fontSize: 12.5, marginBottom: 10 }}>{error}</div>}{rows === null ? <div style={{ color: T.sub, fontSize: 13 }}>Loading…</div> : visible.length === 0 ? <div style={{ background: T.card, borderRadius: 16, padding: 16, color: T.sub, fontSize: 13 }}>No {filter === "all" ? "intake records" : filters.find(([key]) => key === filter)?.[1].toLowerCase()} yet.</div> : <div style={{ display: "flex", flexDirection: "column", gap: 9 }}>{visible.map((row) => <button key={row.id} type="button" onClick={() => setSelected(row)} style={{ width: "100%", background: T.card, border: "none", borderRadius: 16, padding: 14, boxShadow: T.soft, textAlign: "left", cursor: "pointer" }}><div style={{ display: "flex", alignItems: "center", gap: 8 }}><div style={{ flex: 1, fontWeight: 800 }}>{row.data?.full_name || row.consent_name || "Unnamed client"}</div><ChevronRight size={18} color={T.sub} /></div><div style={{ color: T.sub, fontSize: 12, marginTop: 5 }}>{row.status === "reviewed_approved" ? "Reviewed and approved" : row.status} · {row.submitted_at ? new Date(row.submitted_at).toLocaleDateString("en-AU") : "Draft updated " + new Date(row.updated_at).toLocaleDateString("en-AU")}</div></button>)}</div>}</>;
}

function Admin({ isAdmin, guidePrompts, onSaveGuidePrompt, onBack, onOpenMessages, unreadAdminMsgs = 0 }) {
  const [view, setView] = useState(null);       // null | "members" | "activity" | "safety" | "welcome" | "guides" | "notify"
  const [member, setMember] = useState(null);   // a selected member row
  if (!isAdmin) {
    return (
      <>
        <Brand right={<BackBtn onBack={onBack} />} />
        <div className="rh-in" style={{ background: T.card, borderRadius: 20, padding: 20, boxShadow: T.soft, marginTop: 20 }}>
          <div style={{ fontWeight: 700, marginBottom: 6 }}>Admins only</div>
          <p style={{ fontSize: 14, color: T.sub, lineHeight: 1.5 }}>This area is limited to administrators.</p>
        </div>
      </>
    );
  }
  if (member) return <MemberDetail member={member} onBack={() => setMember(null)} />;
  if (view === "members") return <MembersDirectory onOpen={(m) => setMember(m)} onBack={() => setView(null)} />;
  if (view === "activity") return <AdminActivity onBack={() => setView(null)} />;
  if (view === "intakes") return <AdminIntakes onBack={() => setView(null)} />;
  if (view === "bugreports") return <AdminBugReports onBack={() => setView(null)} />;
  if (view === "campfireReports") return <AdminBugReports campfireOnly onBack={() => setView(null)} />;
  if (view === "appointments") return <AdminAppointments onBack={() => setView(null)} />;
  if (view === "teamProfiles") return <AdminTeamProfiles onBack={() => setView(null)} />;

  const toolGroups = [
    {
      title: "People & communication",
      tools: [
        { key: "messages", Icon: MessageCircle, tint: "#f8dcca", ic: "#b45e3b", title: "Member messages", sub: "Read and reply to messages from members", action: onOpenMessages },
        { key: "members", Icon: User, tint: "#e9f5ee", ic: "#2c7d50", title: "Members", sub: "See everyone, open a profile, add private notes", action: () => setView("members") },
        { key: "activity", Icon: Radio, tint: "#e9f5ee", ic: "#2c7d50", title: "Activity & usage", sub: "Admin-only active count, sessions and peak periods", action: () => setView("activity") },
        { key: "notify", Icon: Megaphone, tint: "#eee7f6", ic: "#7c5cc4", title: "Notify members", sub: "Send a broadcast, in-app and push", action: () => setView("notify") },
      ],
    },
    {
      title: "Program operations",
      tools: [
        { key: "intakes", Icon: FileText, tint: "#e9f5ee", ic: "#2c7d50", title: "Intake submissions", sub: "Review client registration forms and update their status", action: () => setView("intakes") },
        { key: "appointments", Icon: CalendarCheck, tint: "#e9f5ee", ic: "#2c7d50", title: "Appointment requests", sub: "Intake appointment requests to call people back on", action: () => setView("appointments") },
      ],
    },
    {
      title: "Safety & oversight",
      tools: [
        { key: "campfireReports", Icon: Users, tint: "#fff0df", ic: "#a9511f", title: "Campfire reports", sub: "Review reports about conduct in the Campfire", action: () => setView("campfireReports") },
        { key: "bugreports", Icon: Flame, tint: "#fbe4e4", ic: "#c94f4f", title: "Bug reports", sub: "One-way reports from members and testers", action: () => setView("bugreports") },
      ],
    },
    {
      title: "Content & guides",
      tools: [
        { key: "guides", Icon: Users, tint: "#f4e3d9", ic: "#c9803f", title: "Guide personalities", sub: "Fine-tune how each guide comes across", action: () => setView("guides") },
        { key: "teamProfiles", Icon: User, tint: "#e8f0fb", ic: "#397f9d", title: "Public team profiles", sub: "Edit the names, roles, bios and photos members can see", action: () => setView("teamProfiles") },
      ],
    },
  ];
  const AdminSubPage = ({ title, Icon, children }) => (
    <>
      <Brand right={<BackBtn onBack={() => setView(null)} label="Admin" />} />
      <div style={{ display: "flex", alignItems: "center", gap: 8, marginTop: 6, marginBottom: 14 }}>
        <Icon size={18} color={T.green} />
        <h2 style={{ fontSize: 18, margin: 0 }}>{title}</h2>
      </div>
      {children}
    </>
  );
  if (view === "safety") return <AdminSubPage title="Safety & crisis settings" Icon={LifeBuoy}><AdminSafetyPanel /></AdminSubPage>;
  if (view === "welcome") return <AdminSubPage title="Welcome message" Icon={Sparkles}><AdminWelcomeEditor /></AdminSubPage>;
  if (view === "guides") return <AdminSubPage title="Guide personalities" Icon={Users}><GuidePersonalityEditor guidePrompts={guidePrompts} onSave={onSaveGuidePrompt} /></AdminSubPage>;
  if (view === "notify") return <AdminSubPage title="Notify members" Icon={Megaphone}><AdminNotify /></AdminSubPage>;

  return (
    <>
      <Brand right={<BackBtn onBack={onBack} />} />
      <div style={{ display: "flex", alignItems: "center", gap: 8, marginTop: 6, marginBottom: 14 }}>
        <Shield size={18} color="#cfe7dc" />
        <h2 style={{ fontSize: 18, margin: 0, color: "#f3fbf7" }}>Admin</h2>
      </div>

      <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
        {toolGroups.map((group) => (
          <section key={group.title} aria-labelledby={`admin-group-${group.title.replace(/[^a-z0-9]+/gi, "-").toLowerCase()}`}>
            <h3 id={`admin-group-${group.title.replace(/[^a-z0-9]+/gi, "-").toLowerCase()}`} style={{ margin: "0 2px 9px", color: "rgba(243,251,247,0.78)", fontSize: 11.5, fontWeight: 900, letterSpacing: 0.75, textTransform: "uppercase" }}>{group.title}</h3>
            <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
              {group.tools.map((t) => (
                <button key={t.key} onClick={t.action} style={{ width: "100%", background: t.key === "messages" ? "linear-gradient(135deg, #fff0e8 0%, #fff8ef 100%)" : T.card, borderRadius: 20, padding: 16,
                  boxShadow: t.key === "messages" ? "0 8px 18px rgba(177,102,56,0.13)" : T.soft, border: t.key === "messages" ? "1px solid #f0cdbb" : "none", cursor: "pointer", display: "flex", alignItems: "center", gap: 12, textAlign: "left" }}>
                  <div style={{ width: 44, height: 44, borderRadius: 14, background: t.tint, display: "grid", placeItems: "center", flexShrink: 0, position: "relative" }}>
                    <t.Icon size={20} color={t.ic} />
                    {t.key === "messages" && unreadAdminMsgs > 0 && <span aria-label={`${unreadAdminMsgs} unread member messages`} style={{ position: "absolute", top: -6, right: -6, minWidth: 18, height: 18, padding: "0 4px", borderRadius: 999, background: "#df4e56", color: "#fff", fontSize: 10, fontWeight: 850, display: "grid", placeItems: "center" }}>{unreadAdminMsgs}</span>}
                  </div>
                  <div style={{ flex: 1 }}>
                    <div style={{ fontWeight: 700 }}>{t.title}</div>
                    <div style={{ fontSize: 13, color: T.sub }}>{t.key === "messages" && unreadAdminMsgs ? `${unreadAdminMsgs} unread message${unreadAdminMsgs === 1 ? "" : "s"} from members` : t.sub}</div>
                  </div>
                  <ChevronRight size={20} color={T.sub} />
                </button>
              ))}
            </div>
          </section>
        ))}
      </div>
      <Disclaimer />
    </>
  );
}

function AdminAppointments({ onBack }) {
  const [rows, setRows] = useState(null);
  const [showArchived, setShowArchived] = useState(false);
  const load = async () => {
    if (!supabase) { setRows([]); return; }
    try {
      const { data } = await supabase.from("appointment_requests").select("*").order("created_at", { ascending: false });
      setRows(data || []);
    } catch { setRows([]); }
  };
  useEffect(() => { load(); }, []);
  const archive = async (id, archived) => {
    setRows((rs) => rs.map((r) => (r.id === id ? { ...r, archived } : r)));
    try { await supabase.from("appointment_requests").update({ archived }).eq("id", id); } catch { load(); }
  };
  const visible = (rows || []).filter((r) => (showArchived ? r.archived : !r.archived));
  return (
    <>
      <Brand right={<BackBtn onBack={onBack} label="Admin" />} />
      <div style={{ display: "flex", alignItems: "center", gap: 8, marginTop: 6, marginBottom: 4 }}>
        <CalendarCheck size={18} color={T.greenDk} />
        <h2 style={{ fontSize: 18, margin: 0 }}>Appointment requests</h2>
      </div>
      <p style={{ fontSize: 13, color: T.sub, margin: "0 2px 10px", lineHeight: 1.5 }}>
        Intake appointment requests from the app. Call or text each person to confirm, then it's up to you to track it as booked.
      </p>
      <button onClick={() => setShowArchived((s) => !s)} style={{ background: "none", border: "none", color: T.greenDk,
        fontSize: 12.5, fontWeight: 700, cursor: "pointer", padding: "0 2px 14px", display: "block" }}>
        {showArchived ? "← Back to active requests" : "View archived requests"}
      </button>
      <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        {rows === null && <div style={{ color: T.sub, fontSize: 14, padding: "6px 2px" }}>Loading…</div>}
        {rows && visible.length === 0 && (
          <div style={{ color: T.sub, fontSize: 14, padding: "6px 2px" }}>
            {showArchived ? "No archived requests." : "No requests yet."}
          </div>
        )}
        {visible.map((r) => (
          <div key={r.id} style={{ background: T.card, borderRadius: 16, padding: 14, boxShadow: T.soft }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 8, marginBottom: 6 }}>
              <span style={{ fontWeight: 700 }}>{r.name}</span>
              <span style={{ fontSize: 11, color: T.sub, flexShrink: 0 }}>{new Date(r.created_at).toLocaleString("en-AU")}</span>
            </div>
            <div style={{ fontSize: 13.5, marginBottom: 4 }}>
              📞 {r.contact} {r.prefer_text ? <span style={{ color: T.sub }}>(prefers a text)</span> : <span style={{ color: T.sub }}>(prefers a call)</span>}
            </div>
            <div style={{ fontSize: 13.5, color: T.sub, marginBottom: 10 }}>
              {r.any_time ? "Any time works" : r.preferred_time}
            </div>
            <button onClick={() => archive(r.id, !r.archived)} style={{ background: "none", border: `1px solid ${T.line}`,
              borderRadius: 999, padding: "6px 12px", fontSize: 12, fontWeight: 700, color: T.sub, cursor: "pointer" }}>
              {r.archived ? "Unarchive" : "Archive"}
            </button>
          </div>
        ))}
      </div>
    </>
  );
}

function AdminBugReports({ onBack, campfireOnly = false }) {
  const [rows, setRows] = useState(null);
  const [showArchived, setShowArchived] = useState(false);
  const [screenshotUrls, setScreenshotUrls] = useState({});
  const load = async () => {
    if (!supabase) { setRows([]); return; }
    try {
      const { data } = await supabase.from("bug_reports").select("*").order("created_at", { ascending: false });
      let reports = (data || []).filter((row) => {
        const description = typeof row.description === "string" ? row.description : "";
        const isCampfire = description.startsWith("[Campfire report]");
        return campfireOnly ? isCampfire : !isCampfire;
      });
      const { data: auth } = await supabase.auth.getSession();
      const token = auth?.session?.access_token || "";
      const reportEnvelopes = reports.map((r) => { try { return { id: r.id, envelope: typeof r.description === "string" ? JSON.parse(r.description) : r.description }; } catch { return null; } }).filter((x) => x?.envelope?.__rhTeamEncrypted);
      if (reportEnvelopes.length) {
        try {
          const response = await fetch("/api/decrypt-support", { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` }, body: JSON.stringify({ envelopes: reportEnvelopes.map((x) => x.envelope) }) });
          const result = await response.json(); const decoded = result.data || [];
          reports = reports.map((r) => { const idx = reportEnvelopes.findIndex((x) => x.id === r.id); const body = idx >= 0 ? decoded[idx] : null; return body ? { ...r, name: body.name || null, email: body.email || null, description: body.description || "" } : r; });
        } catch {}
      }
      setRows(reports);
      const withScreenshots = reports.filter((r) => r.screenshot_path);
      if (withScreenshots.length) {
        const signed = await Promise.all(withScreenshots.map(async (r) => {
          const { data: link } = await supabase.storage.from("bug-screenshots").createSignedUrl(r.screenshot_path, 3600);
          if (!link?.signedUrl) return [r.id, null];
          try {
            const encrypted = await (await fetch(link.signedUrl)).json();
            const response = await fetch("/api/decrypt-support", { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` }, body: JSON.stringify({ envelope: encrypted }) });
            const result = await response.json();
            return [r.id, result.data?.dataUrl || null];
          } catch { return [r.id, null]; }
        }));
        setScreenshotUrls(Object.fromEntries(signed.filter(([, url]) => url)));
      }
    } catch { setRows([]); }
  };
  useEffect(() => { load(); }, []);
  const archive = async (id, archived) => {
    setRows((rs) => rs.map((r) => (r.id === id ? { ...r, archived } : r)));
    try { await supabase.from("bug_reports").update({ archived }).eq("id", id); } catch { load(); }
  };
  const visible = (rows || []).filter((r) => (showArchived ? r.archived : !r.archived));
  return (
    <>
      <Brand right={<BackBtn onBack={onBack} label="Admin" />} />
      <div style={{ display: "flex", alignItems: "center", gap: 8, marginTop: 6, marginBottom: 4 }}>
        <Flame size={18} color="#c94f4f" />
        <h2 style={{ fontSize: 18, margin: 0 }}>{campfireOnly ? "Campfire reports" : "Bug reports"}</h2>
      </div>
      <p style={{ fontSize: 13, color: T.sub, margin: "0 2px 10px", lineHeight: 1.5 }}>
        {campfireOnly ? "Reports sent by members about conduct in the Campfire. Review these promptly and keep member details private." : "One-way — reports members and testers send in. There's no reply thread here, just the list."}
      </p>
      <button onClick={() => setShowArchived((s) => !s)} style={{ background: "none", border: "none", color: T.greenDk,
        fontSize: 12.5, fontWeight: 700, cursor: "pointer", padding: "0 2px 14px", display: "block" }}>
        {showArchived ? "← Back to active reports" : "View archived reports"}
      </button>
      <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        {rows === null && <div style={{ color: T.sub, fontSize: 14, padding: "6px 2px" }}>Loading…</div>}
        {rows && visible.length === 0 && (
          <div style={{ color: T.sub, fontSize: 14, padding: "6px 2px" }}>
            {showArchived ? "No archived reports." : campfireOnly ? "No Campfire reports yet." : "No bug reports yet."}
          </div>
        )}
        {visible.map((r) => (
          <div key={r.id} style={{ background: T.card, borderRadius: 16, padding: 14, boxShadow: T.soft }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 8, marginBottom: 6 }}>
              <span style={{ fontWeight: 700 }}>{r.name || "Anonymous"}</span>
              <span style={{ fontSize: 11, color: T.sub, flexShrink: 0 }}>{new Date(r.created_at).toLocaleString("en-AU")}</span>
            </div>
            {r.email && <div style={{ fontSize: 12, color: T.sub, marginBottom: 6 }}>{r.email}</div>}
            {typeof r.description === "string" && r.description.startsWith("[User Feedback]\n\n") && (
              <div style={{ display: "inline-block", fontSize: 11, fontWeight: 800, color: T.greenDk, background: "#e6f3ec", borderRadius: 999, padding: "4px 8px", marginBottom: 8 }}>
                User Feedback
              </div>
            )}
            {campfireOnly && <div style={{ display: "inline-block", fontSize: 11, fontWeight: 800, color: "#8e3131", background: "#fff0ef", borderRadius: 999, padding: "4px 8px", marginBottom: 8 }}>Campfire report</div>}
            <div style={{ fontSize: 14, lineHeight: 1.5, whiteSpace: "pre-wrap", marginBottom: 10 }}>
              {typeof r.description === "string" && r.description.startsWith("[User Feedback]\n\n") ? r.description.slice("[User Feedback]\n\n".length) : typeof r.description === "string" && r.description.startsWith("[Campfire report]\n\n") ? r.description.slice("[Campfire report]\n\n".length) : r.description}
            </div>
            {screenshotUrls[r.id] && (
              <a href={screenshotUrls[r.id]} target="_blank" rel="noopener noreferrer" style={{ display: "block", marginBottom: 10 }}>
                <img src={screenshotUrls[r.id]} alt="Screenshot attached to this bug report" style={{ display: "block", width: "100%", maxHeight: 260, objectFit: "contain", borderRadius: 12, border: `1px solid ${T.line}`, background: "#f7faf8" }} />
                <span style={{ display: "inline-flex", alignItems: "center", gap: 5, color: T.greenDk, fontSize: 12, fontWeight: 700, marginTop: 5 }}>Open full-size screenshot <ExternalLink size={13} /></span>
              </a>
            )}
            <button onClick={() => archive(r.id, !r.archived)} style={{ background: "none", border: `1px solid ${T.line}`,
              borderRadius: 999, padding: "6px 12px", fontSize: 12, fontWeight: 700, color: T.sub, cursor: "pointer" }}>
              {r.archived ? "Unarchive" : "Archive"}
            </button>
          </div>
        ))}
      </div>
    </>
  );
}

function MembersDirectory({ onOpen, onBack }) {
  const [rows, setRows] = useState(null);
  const [q, setQ] = useState("");
  const [err, setErr] = useState("");
  useEffect(() => {
    (async () => {
      if (!supabase) { setErr("Connect Supabase to see members."); setRows([]); return; }
      try {
        const { data, error } = await supabase.from("profiles")
          .select("id,email,preferred_name,pronouns,bio,avatar,created_at").order("created_at", { ascending: false });
        if (error) throw error;
        setRows(data || []);
      } catch (e) { setErr("Couldn't load members — have you run the members SQL in SUPABASE_SETUP.md?"); setRows([]); }
    })();
  }, []);
  const list = (rows || []).filter((m) => {
    const s = (q || "").toLowerCase();
    if (!s) return true;
    return (m.preferred_name || "").toLowerCase().includes(s) || (m.email || "").toLowerCase().includes(s);
  });
  return (
    <>
      <Brand right={<BackBtn onBack={onBack} label="Admin" />} />
      <SectionTitle>Members{rows ? ` · ${rows.length}` : ""}</SectionTitle>
      <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search name or email…"
        style={{ ...inputStyle, marginBottom: 12 }} />
      {rows === null && <div style={{ color: T.sub, fontSize: 14, padding: "8px 2px" }}>Loading…</div>}
      {err && <div style={{ fontSize: 13, color: "#c0392b", marginBottom: 10, lineHeight: 1.5 }}>{err}</div>}
      <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
        {list.map((m) => {
          const nm = m.preferred_name || "Unnamed member";
          const init = (m.preferred_name || m.email || "?").trim().charAt(0).toUpperCase();
          return (
            <button key={m.id} onClick={() => onOpen(m)} style={{ width: "100%", display: "flex", alignItems: "center",
              gap: 12, background: T.card, borderRadius: 16, padding: 12, cursor: "pointer", boxShadow: T.soft, border: "none", textAlign: "left" }}>
              <div style={{ width: 42, height: 42, borderRadius: "50%", overflow: "hidden", flexShrink: 0,
                background: "#e9f5ee", display: "grid", placeItems: "center", color: T.greenDk, fontWeight: 800 }}>
                {m.avatar ? <img src={m.avatar} alt="" style={{ width: "100%", height: "100%", objectFit: "cover" }} /> : init}
              </div>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ display: "flex", alignItems: "baseline", gap: 7, flexWrap: "wrap" }}>
                  <span style={{ fontWeight: 700 }}>{nm}</span>
                  <span style={{ fontSize: 11.5, color: T.greenDk, fontWeight: 700 }}>Joined {m.created_at ? new Date(m.created_at).toLocaleDateString("en-AU") : "—"}</span>
                </div>
                <div style={{ fontSize: 12.5, color: T.sub, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{m.email || "—"}</div>
              </div>
              <ChevronRight size={18} color={T.sub} />
            </button>
          );
        })}
        {rows && list.length === 0 && !err && <div style={{ color: T.sub, fontSize: 14 }}>No members match that search.</div>}
      </div>
      <Disclaimer />
    </>
  );
}

function MemberDetail({ member, onBack }) {
  const [notes, setNotes] = useState("");
  const [status, setStatus] = useState("");
  useEffect(() => {
    (async () => {
      if (!supabase) return;
      try {
        const { data } = await supabase.from("admin_notes").select("notes").eq("id", member.id).single();
        if (data && data.notes) setNotes(data.notes);
      } catch {}
    })();
  }, [member]);
  const saveNotes = async () => {
    if (!supabase) { setStatus("Connect Supabase to save."); return; }
    setStatus("Saving…");
    try {
      const { error } = await supabase.from("admin_notes").upsert({
        id: member.id, notes, updated_at: new Date().toISOString(),
      });
      if (error) throw error;
      setStatus("Saved.");
    } catch (e) { setStatus("Couldn't save — have you run the members SQL?"); }
  };
  const nm = member.preferred_name || "Unnamed member";
  const init = (member.preferred_name || member.email || "?").trim().charAt(0).toUpperCase();
  return (
    <>
      <Brand right={<BackBtn onBack={onBack} label="Members" />} />
      <div style={{ background: T.card, borderRadius: 20, padding: 18, boxShadow: T.soft, margin: "12px 0 14px" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 14, marginBottom: 12 }}>
          <div style={{ width: 64, height: 64, borderRadius: "50%", overflow: "hidden", flexShrink: 0,
            background: "#e9f5ee", display: "grid", placeItems: "center", color: T.greenDk, fontWeight: 800, fontSize: 26 }}>
            {member.avatar ? <img src={member.avatar} alt="" style={{ width: "100%", height: "100%", objectFit: "cover" }} /> : init}
          </div>
          <div style={{ minWidth: 0 }}>
            <div style={{ fontWeight: 800, fontSize: 17 }}>{nm}</div>
            <div style={{ fontSize: 13, color: T.sub }}>{member.email || "—"}</div>
            <div style={{ fontSize: 12.5, color: T.greenDk, fontWeight: 700, marginTop: 3 }}>Joined {member.created_at ? new Date(member.created_at).toLocaleDateString("en-AU") : "—"}</div>
            {member.pronouns ? <div style={{ fontSize: 12.5, color: T.sub }}>{member.pronouns}</div> : null}
          </div>
        </div>
        {member.bio ? (
          <div>
            <div style={{ ...fieldLabel }}>About</div>
            <RichTextView value={member.bio} className="rh-member-bio" />
          </div>
        ) : <p style={{ fontSize: 13, color: T.sub, margin: 0 }}>This member hasn't added a bio yet.</p>}
        <p style={{ fontSize: 11.5, color: T.sub, marginTop: 10, lineHeight: 1.5 }}>
          Their private contact details are not shown here — those are kept private to the member, as promised.
        </p>
      </div>

      <SectionTitle>Admin notes</SectionTitle>
      <div style={{ background: T.card, borderRadius: 20, padding: 18, boxShadow: T.soft }}>
        <p style={{ fontSize: 12.5, color: T.sub, margin: "0 0 10px", lineHeight: 1.5 }}>
          Private to you (the owner). The member cannot see these.
        </p>
        <textarea value={notes} onChange={(e) => setNotes(e.target.value)} rows={5}
          placeholder="Notes about this member — support context, follow-ups, anything you need to remember…"
          style={{ ...inputStyle, resize: "none", minHeight: 120 }} />
        <div style={{ display: "flex", alignItems: "center", gap: 12, marginTop: 12 }}>
          <Btn onClick={saveNotes} style={{ width: 130, height: 44 }}>Save notes</Btn>
          <span style={{ fontSize: 12.5, color: status === "Saved." ? T.greenDk : T.sub }}>{status}</span>
        </div>
      </div>
      <Disclaimer />
    </>
  );
}

function AdminSafetyPanel() {
  return (
    <div style={{ background: T.card, borderRadius: 18, padding: 16, boxShadow: T.soft, margin: "14px 0" }}>
      <div style={{ fontWeight: 700, marginBottom: 8, display: "flex", alignItems: "center", gap: 8 }}>
        <LifeBuoy size={16} color={T.green} /> Crisis contacts (read-only)
      </div>
      <div style={{ fontSize: 13.5, lineHeight: 1.7 }}>
        {CONTACTS.map((c) => (<div key={c.label}>{c.label}: <strong>{c.number}</strong></div>))}
      </div>
      <p style={{ fontSize: 12, color: T.sub, marginTop: 10, lineHeight: 1.5 }}>
        Deliberately not editable here — changing a crisis number is high-stakes. Update it in the source
        (CONTACTS in App.jsx) and re-verify against official sources before release.
      </p>
    </div>
  );
}

function AdminWelcomeEditor() {
  const [text, setText] = useState("");
  const [status, setStatus] = useState("");
  useEffect(() => {
    (async () => {
      if (!supabase) return;
      try {
        const { data } = await supabase.from("settings").select("value").eq("key", "welcome_message").single();
        if (data && data.value) setText(data.value);
      } catch {}
    })();
  }, []);
  const save = async () => {
    if (!supabase) { setStatus("Connect Supabase to save."); return; }
    setStatus("Saving…");
    try {
      const { error } = await supabase.from("settings").upsert({ key: "welcome_message", value: text });
      if (error) throw error;
      setStatus("Saved.");
    } catch (e) { setStatus(e.message || "Couldn't save."); }
  };
  return (
    <div style={{ background: T.card, borderRadius: 18, padding: 16, boxShadow: T.soft, margin: "0 0 4px" }}>
      <div style={{ fontWeight: 700, marginBottom: 8 }}>Welcome note (optional)</div>
      <textarea value={text} onChange={(e) => setText(e.target.value)} rows={3}
        placeholder="A short, warm note you can show people…"
        style={{ ...inputStyle, resize: "none", minHeight: 80 }} />
      <div style={{ display: "flex", alignItems: "center", gap: 12, marginTop: 10 }}>
        <Btn onClick={save} style={{ width: 120, height: 44 }}>Save</Btn>
        <span style={{ fontSize: 12.5, color: T.sub }}>{status}</span>
      </div>
    </div>
  );
}

/* ---------- user profile / control panel ---------- */
const GUIDE_MAX_IMAGES = 10;
const GUIDE_MAX_ORIGINAL_FILE_BYTES = 12 * 1024 * 1024;
const GUIDE_MAX_TOTAL_DATA_BYTES = 4 * 1024 * 1024;
const GUIDE_MAX_IMAGE_DIMENSION = 1400;

function dataUrlByteLength(dataUrl) {
  const comma = String(dataUrl || "").indexOf(",");
  const raw = comma >= 0 ? String(dataUrl).slice(comma + 1) : String(dataUrl || "");
  return Math.floor(raw.length * 0.75);
}

function resizeImageForGuide(file, max = GUIDE_MAX_IMAGE_DIMENSION, quality = 0.78) {
  return new Promise((resolve, reject) => {
    try {
      const reader = new FileReader();
      reader.onerror = () => reject(new Error("read_failed"));
      reader.onload = (e) => {
        const img = new Image();
        img.onerror = () => reject(new Error("image_failed"));
        img.onload = () => {
          const scale = Math.min(1, max / Math.max(img.width, img.height));
          const w = Math.max(1, Math.round(img.width * scale));
          const h = Math.max(1, Math.round(img.height * scale));
          const canvas = document.createElement("canvas");
          canvas.width = w; canvas.height = h;
          const ctx = canvas.getContext("2d");
          if (!ctx) { reject(new Error("canvas_failed")); return; }
          ctx.drawImage(img, 0, 0, w, h);
          resolve(canvas.toDataURL("image/jpeg", quality));
        };
        img.src = e.target.result;
      };
      reader.readAsDataURL(file);
    } catch { reject(new Error("read_failed")); }
  });
}

function resizeImage(file, max, cb) {
  try {
    const reader = new FileReader();
    reader.onload = (e) => {
      const img = new Image();
      img.onload = () => {
        const scale = Math.min(1, max / Math.max(img.width, img.height));
        const w = Math.max(1, Math.round(img.width * scale));
        const h = Math.max(1, Math.round(img.height * scale));
        const canvas = document.createElement("canvas");
        canvas.width = w; canvas.height = h;
        canvas.getContext("2d").drawImage(img, 0, 0, w, h);
        cb(canvas.toDataURL("image/jpeg", 0.82));
      };
      img.src = e.target.result;
    };
    reader.readAsDataURL(file);
  } catch {}
}

function Profile({ session, profile, answers, saveProfile, saveAnswers, persistCampfireAccess, onRequestCampfireChange, uiLanguage = DEFAULT_UI_LANGUAGE, onChangeUiLanguage, onReset, onBack }) {
  const [confirmReset, setConfirmReset] = useState(false);
  const [p, setP] = useState({ preferred_name: "", pronouns: "", bio: "", contact_private: "", avatar: "" });
  const [status, setStatus] = useState("");
  const [pw1, setPw1] = useState("");
  const [pw2, setPw2] = useState("");
  const [showPw, setShowPw] = useState(false);
  const [pwStatus, setPwStatus] = useState("");
  const [campfireStatus, setCampfireStatus] = useState("");
  const [campfireRequestStatus, setCampfireRequestStatus] = useState("");
  const [campfireRequestBusy, setCampfireRequestBusy] = useState(false);
  const fileRef = useRef(null);
  const rawCampfireAccess = answers?.campfire_access ?? profile?.campfireAccess ?? "";
  const campfireAccess = String(rawCampfireAccess);
  const campfireChoice = campfireAccess === "0" || campfireAccess.startsWith("Men’s") || campfireAccess.startsWith("Men's") ? "Men’s Fire"
    : campfireAccess === "1" || campfireAccess.startsWith("Ladies’") || campfireAccess.startsWith("Ladies'") ? "Ladies’ Fire"
      : campfireAccess === "2" || campfireAccess.startsWith("Not sure") ? "Not sure yet" : "";
  const permanentCampfireChoice = campfireChoice === "Men’s Fire" || campfireChoice === "Ladies’ Fire";
  const chooseCampfire = (index) => {
    if (permanentCampfireChoice) return;
    saveAnswers({ ...(answers || {}), campfire_access: index });
    saveProfile({ campfireAccess: index });
    void persistCampfireAccess(index);
    setCampfireStatus("Saved. This choice is now locked to protect the privacy of the spaces.");
  };
  const requestCampfireChange = async () => {
    if (campfireRequestBusy) return;
    setCampfireRequestBusy(true); setCampfireRequestStatus("");
    try {
      await onRequestCampfireChange?.();
      setCampfireRequestStatus("Your request has been sent to Lisa in support. She’ll review it and get back to you.");
    } catch (error) {
      setCampfireRequestStatus(error?.message || "We couldn’t send that request just now. Please try again.");
    } finally { setCampfireRequestBusy(false); }
  };

  useEffect(() => {
    (async () => {
      if (!supabase || !session) return;
      try {
        const { data } = await supabase.from("profiles")
          .select("preferred_name,pronouns,bio,avatar").eq("id", session.user.id).single();
        if (data) setP((prev) => ({ ...prev,
          preferred_name: data.preferred_name || "", pronouns: data.pronouns || "",
          bio: data.bio || "", avatar: data.avatar || "" }));
      } catch {}
      try {
        const { data } = await supabase.from("private_contact")
          .select("contact").eq("id", session.user.id).single();
        if (data) setP((prev) => ({ ...prev, contact_private: data.contact || "" }));
      } catch {}
    })();
  }, [session]);

  const pickAvatar = (e) => {
    const f = e.target.files && e.target.files[0];
    if (!f) return;
    resizeImage(f, 256, (dataUrl) => setP((prev) => ({ ...prev, avatar: dataUrl })));
  };

  const save = async () => {
    if (!supabase || !session) { setStatus("Sign in to save."); return; }
    setStatus("Saving…");
    try {
      const { error } = await supabase.from("profiles").upsert({
        id: session.user.id,
        preferred_name: p.preferred_name, pronouns: p.pronouns, bio: p.bio,
        avatar: p.avatar, updated_at: new Date().toISOString(),
      });
      if (error) throw error;
      // Contact details live in a separate table so they stay private — even from an admin.
      const { error: cErr } = await supabase.from("private_contact").upsert({
        id: session.user.id, contact: p.contact_private, updated_at: new Date().toISOString(),
      });
      if (cErr) throw cErr;
      setStatus("Saved.");
    } catch (e) { setStatus(e.message || "Couldn't save — is the Supabase setup done?"); }
  };

  const changePassword = async () => {
    setPwStatus("");
    if (pw1.length < 6) { setPwStatus("Use at least 6 characters."); return; }
    if (pw1 !== pw2) { setPwStatus("The two passwords don't match."); return; }
    try {
      const { error } = await supabase.auth.updateUser({ password: pw1 });
      if (error) throw error;
      setPwStatus("Password updated. You can use it to sign in next time.");
      setPw1(""); setPw2("");
    } catch (e) { setPwStatus(e.message || "Couldn't update password."); }
  };

  const seed = (p.preferred_name || (session && session.user && session.user.email) || "?").trim();
  const initial = seed ? seed.charAt(0).toUpperCase() : "?";

  return (
    <>
      <Brand right={<BackBtn onBack={onBack} />} />
      <SectionTitle tone="light">Your profile</SectionTitle>
      <p style={{ fontSize: 13, color: "#dff3e7", margin: "0 2px 12px", lineHeight: 1.5, textShadow: "0 1px 2px rgba(8,48,40,0.28)" }}>
        This space is yours. Fill in as much or as little as you like — you can change it any time.
      </p>

      <SectionTitle tone="light">App language</SectionTitle>
      <div style={{ background: "linear-gradient(135deg, #edf7f0 0%, #fff 88%)", border: "1px solid #cfe4d5", borderRadius: 20, padding: 16, boxShadow: T.soft, marginBottom: 14 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 6 }}><span style={{ width: 38, height: 38, borderRadius: 12, display: "grid", placeItems: "center", background: "#dff0e4", color: T.greenDk, fontSize: 19 }}>🌐</span><div><div style={{ fontWeight: 850 }}>Choose your language</div><div style={{ fontSize: 12.5, color: T.sub, lineHeight: 1.4 }}>The Hub, voice, microphone, and AI guides will use this language.</div></div></div>
        <select value={uiLanguage} onChange={(event) => onChangeUiLanguage?.(event.target.value)} aria-label="Choose app language" style={{ ...inputStyle, appearance: "auto", marginTop: 8 }}>
          {UI_LANGUAGES.map((language) => <option key={language.code} value={language.code}>{language.label} — {language.nativeLabel}</option>)}
        </select>
      </div>

      <SectionTitle tone="light">Campfire access</SectionTitle>
      <div style={{ background: "linear-gradient(135deg, #fff8ee 0%, #fff 78%)", border: "1px solid #ead8c7", borderRadius: 20, padding: 16, boxShadow: T.soft, marginBottom: 14 }}>
        <div style={{ fontWeight: 800, color: T.ink, marginBottom: 5 }}>Which Campfire space is right for you?</div>
        <p style={{ margin: "0 0 12px", color: T.sub, fontSize: 13, lineHeight: 1.48 }}>The Men’s Fire and Ladies’ Fire are separate spaces designed to feel as safe and private as possible. Keeping access linked to one permanent selection helps prevent people from switching between spaces or looking into a space that is not intended for them.</p>
        {campfireChoice && !permanentCampfireChoice && <div style={{ marginBottom: 12, padding: "11px 12px", borderRadius: 14, background: "#fff8ee", border: "1px solid #ead8c7", color: T.ink, fontSize: 12.5, lineHeight: 1.48 }}><strong>Not sure yet?</strong> You currently have access to the Common Fire only. Choose your permanent Campfire space below whenever you’re ready; it will unlock that space alongside the Common Fire.</div>}
        {permanentCampfireChoice ? <div style={{ display: "flex", alignItems: "center", gap: 9, padding: "12px 13px", borderRadius: 14, background: "#eef7ef", color: T.greenDk, fontWeight: 800 }}><Shield size={18} /> {campfireChoice} selected and locked</div> : <div style={{ display: "flex", flexDirection: "column", gap: 9 }}>
          <ChoiceRow label="Men’s Fire — the men’s support space" onClick={() => chooseCampfire(0)} />
          <ChoiceRow label="Ladies’ Fire — the women’s support space" onClick={() => chooseCampfire(1)} />
        </div>}
        {campfireStatus && <div style={{ marginTop: 10, color: T.greenDk, fontSize: 12.5, lineHeight: 1.4 }}>{campfireStatus}</div>}
        {permanentCampfireChoice && <>
          <button type="button" onClick={requestCampfireChange} disabled={campfireRequestBusy}
            style={{ width: "100%", marginTop: 12, minHeight: 44, borderRadius: 13, border: "1px solid rgba(23,78,62,0.2)", background: "linear-gradient(135deg, #e8f5ed, #fffaf0)", color: T.greenDk, fontWeight: 800, fontSize: 12.5, cursor: campfireRequestBusy ? "default" : "pointer", opacity: campfireRequestBusy ? 0.65 : 1 }}>
            {campfireRequestBusy ? "Sending request…" : "Contact support to request a Campfire selection change"}
          </button>
          {campfireRequestStatus && <div role="status" aria-live="polite" style={{ marginTop: 9, color: T.greenDk, fontSize: 12.5, lineHeight: 1.4 }}>{campfireRequestStatus}</div>}
        </>}
      </div>

      <div style={{ background: T.card, borderRadius: 20, padding: 18, boxShadow: T.soft, marginBottom: 14 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 16, marginBottom: 16 }}>
          <div style={{ width: 76, height: 76, borderRadius: "50%", overflow: "hidden", flexShrink: 0,
            background: "#e9f5ee", display: "grid", placeItems: "center", color: T.greenDk, fontWeight: 800, fontSize: 30 }}>
            {p.avatar ? <img src={p.avatar} alt="" style={{ width: "100%", height: "100%", objectFit: "cover" }} /> : initial}
          </div>
          <div>
            <Btn kind="outline" onClick={() => fileRef.current && fileRef.current.click()} style={{ height: 42, width: 150 }}>
              {p.avatar ? "Change photo" : "Add a photo"}
            </Btn>
            {p.avatar && (
              <button onClick={() => setP({ ...p, avatar: "" })}
                style={{ background: "none", border: "none", color: T.sub, cursor: "pointer", fontSize: 12.5, marginTop: 8, display: "block" }}>
                Remove photo
              </button>
            )}
          </div>
          <input ref={fileRef} type="file" accept="image/*" onChange={pickAvatar} style={{ display: "none" }} />
        </div>

        <ProfileField label="Preferred name" value={p.preferred_name}
          onChange={(v) => setP({ ...p, preferred_name: v })} placeholder="What should we call you?" />
        <ProfileField label="Pronouns" value={p.pronouns}
          onChange={(v) => setP({ ...p, pronouns: v })} placeholder="e.g. she/her, he/him, they/them" />
        <RichTextEditor label="About you (optional)" value={p.bio} onChange={(value) => setP({ ...p, bio: value })} placeholder="A few words about you, if you'd like…" />

        <div style={{ background: "#f6f2fa", borderRadius: 14, padding: 12, marginBottom: 14 }}>
          <div style={{ ...fieldLabel, display: "flex", alignItems: "center", gap: 6 }}>
            Contact details <span style={{ fontSize: 11, color: T.sub, fontWeight: 500 }}>· private to you</span>
          </div>
          <textarea value={p.contact_private} onChange={(e) => setP({ ...p, contact_private: e.target.value })} rows={2}
            placeholder="Phone, emergency contact, anything you want on hand…" style={{ ...inputStyle, resize: "none", minHeight: 60 }} />
          <p style={{ fontSize: 11.5, color: T.sub, marginTop: 8, lineHeight: 1.5 }}>
            Only you can ever see this — it's stored against your account and no one else, not even an admin, can read it.
          </p>
        </div>

        <Btn onClick={save}>Save profile</Btn>
        {status && <div style={{ fontSize: 13, color: status === "Saved." ? T.greenDk : T.sub, marginTop: 10, textAlign: "center" }}>{status}</div>}
      </div>

      <SectionTitle tone="light">Password</SectionTitle>
      <div style={{ background: T.card, borderRadius: 20, padding: 18, boxShadow: T.soft }}>
        <p style={{ fontSize: 13, color: T.sub, margin: "0 0 12px", lineHeight: 1.5 }}>
          Set or change a password. (If you sign in with Google, you don't need one — but you can add one here.)
        </p>
        <div style={{ position: "relative", marginBottom: 10 }}>
          <input type={showPw ? "text" : "password"} value={pw1} onChange={(e) => setPw1(e.target.value)}
            placeholder="New password" autoComplete="new-password" style={{ ...inputStyle, paddingRight: 46 }} />
          <button type="button" onClick={() => setShowPw((v) => !v)} aria-label={showPw ? "Hide password" : "Show password"}
            style={{ position: "absolute", right: 6, top: "50%", transform: "translateY(-50%)", background: "none",
              border: "none", cursor: "pointer", color: T.sub, padding: 8, display: "grid", placeItems: "center" }}>
            {showPw ? <EyeOff size={18} /> : <Eye size={18} />}
          </button>
        </div>
        <input type={showPw ? "text" : "password"} value={pw2} onChange={(e) => setPw2(e.target.value)}
          placeholder="Confirm new password" autoComplete="new-password" style={inputStyle} />
        <div style={{ marginTop: 14 }}>
          <Btn kind="outline" onClick={changePassword}>Update password</Btn>
        </div>
        {pwStatus && <div style={{ fontSize: 13, color: pwStatus.startsWith("Password updated") ? T.greenDk : "#c0392b", marginTop: 10, textAlign: "center", lineHeight: 1.4 }}>{pwStatus}</div>}
      </div>

      <SectionTitle tone="light">Start over</SectionTitle>
      <div style={{ background: T.card, borderRadius: 20, padding: 18, boxShadow: T.soft }}>
        <p style={{ fontSize: 13, color: T.sub, margin: "0 0 12px", lineHeight: 1.5 }}>
          This clears your profile details and photo, journey, plan progress, journal entries, and saved conversations with the guides.
          It can't be undone. Your account stays — only your data is reset.
        </p>
        <button onClick={() => setConfirmReset(true)}
          style={{ width: "100%", background: "#e5484d", color: "#fff", border: "none", borderRadius: 14,
            padding: "13px", fontSize: 15, fontWeight: 700, cursor: "pointer", boxShadow: T.soft }}>
          Start over — clear my data
        </button>
      </div>

      {confirmReset && (
        <div style={{ position: "fixed", inset: 0, zIndex: 120, background: "rgba(44,42,51,0.45)",
          display: "flex", alignItems: "center", justifyContent: "center", padding: 20 }}>
          <div className="rh-in" style={{ width: "100%", maxWidth: 360, background: T.card, borderRadius: 22,
            boxShadow: T.lift, padding: "22px 20px", textAlign: "center" }}>
            <div style={{ fontWeight: 800, fontSize: 18, marginBottom: 8 }}>Clear everything?</div>
            <p style={{ fontSize: 14, color: T.sub, lineHeight: 1.5, margin: "0 0 18px" }}>
              This permanently clears your profile details and photo, plan, journal, and saved conversations. This can't be undone.
            </p>
            <button onClick={() => { setConfirmReset(false); onReset && onReset(); }}
              style={{ width: "100%", background: "#e5484d", color: "#fff", border: "none", borderRadius: 14,
                padding: "13px", fontSize: 15, fontWeight: 700, cursor: "pointer", marginBottom: 10 }}>
              Yes, clear my data
            </button>
            <button onClick={() => setConfirmReset(false)}
              style={{ width: "100%", background: "#fff", color: T.ink, border: `1px solid ${T.line}`, borderRadius: 14,
                padding: "13px", fontSize: 15, fontWeight: 600, cursor: "pointer" }}>
              Cancel
            </button>
          </div>
        </div>
      )}
      <Disclaimer />
    </>
  );
}

const fieldLabel = { fontSize: 12.5, fontWeight: 700, color: T.ink, marginBottom: 6 };
function ProfileField({ label, value, onChange, placeholder }) {
  return (
    <div style={{ marginBottom: 12 }}>
      <div style={fieldLabel}>{label}</div>
      <input value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} style={inputStyle} />
    </div>
  );
}

/* ---------- notifications (admin -> all registered users) ---------- */
function fmtUpdDate(d) {
  try { return new Date(d).toLocaleDateString("en-AU", { day: "2-digit", month: "2-digit", year: "numeric" }); }
  catch { return d; }
}

function Notifications({ session, onBack }) {
  const [rows, setRows] = useState(null);
  useEffect(() => {
    (async () => {
      if (!supabase) { setRows([]); return; }
      try {
        const { data } = await supabase.from("notifications")
          .select("id,title,body,created_at").order("created_at", { ascending: false });
        setRows(data || []);
        // Mark everything as read now that the person has opened this screen.
        if (session && data && data.length) {
          const reads = data.map((n) => ({ user_id: session.user.id, notification_id: n.id }));
          supabase.from("notification_reads").upsert(reads, { onConflict: "user_id,notification_id" })
            .then(() => {}, () => {});
        }
      } catch { setRows([]); }
    })();
  }, [session]);
  return (
    <>
      <Brand right={<BackBtn onBack={onBack} />} />
      <SectionTitle>Notifications</SectionTitle>
      <p style={{ fontSize: 13, color: T.sub, margin: "0 2px 12px", lineHeight: 1.5 }}>
        Messages from The Resilience Hub team.
      </p>
      {rows === null && <div style={{ color: T.sub, fontSize: 14, padding: "6px 2px" }}>Loading…</div>}
      {rows && rows.length === 0 && <div style={{ color: T.sub, fontSize: 14, padding: "6px 2px" }}>Nothing yet — check back soon.</div>}
      <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        {(rows || []).map((u) => (
          <div key={u.id} style={{ background: T.card, borderRadius: 16, padding: 16, boxShadow: T.soft }}>
            <div style={{ fontSize: 12, color: "#7c5cc4", fontWeight: 700 }}>{fmtUpdDate(u.created_at)}</div>
            <div style={{ fontWeight: 700, marginTop: 2 }}>{u.title}</div>
            {u.body ? <p style={{ fontSize: 14, lineHeight: 1.5, margin: "6px 0 0", whiteSpace: "pre-wrap" }}>{u.body}</p> : null}
          </div>
        ))}
      </div>
      <Disclaimer />
    </>
  );
}

function useUnreadNotifications(session, refreshKey) {
  const [count, setCount] = useState(0);
  useEffect(() => {
    (async () => {
      if (!supabase || !session) { setCount(0); return; }
      try {
        const { data: all } = await supabase.from("notifications").select("id");
        const { data: read } = await supabase.from("notification_reads")
          .select("notification_id").eq("user_id", session.user.id);
        const readIds = new Set((read || []).map((r) => r.notification_id));
        setCount((all || []).filter((n) => !readIds.has(n.id)).length);
      } catch { setCount(0); }
    })();
  }, [session, refreshKey]);
  return count;
}

// Pops up automatically when someone lands on the hub with unread messages
// from the owner — impossible to miss, and impossible to get stuck in: one
// big, obvious X, always in the same spot, always closes it.
function NotificationPopup({ session, onClosed }) {
  const [unread, setUnread] = useState(null); // null = not loaded yet, [] = nothing to show
  const [i, setI] = useState(0);

  useEffect(() => {
    (async () => {
      if (!supabase || !session) { setUnread([]); return; }
      try {
        const { data: all } = await supabase.from("notifications")
          .select("id,title,body,created_at").order("created_at", { ascending: true });
        const { data: read } = await supabase.from("notification_reads")
          .select("notification_id").eq("user_id", session.user.id);
        const readIds = new Set((read || []).map((r) => r.notification_id));
        setUnread((all || []).filter((n) => !readIds.has(n.id)));
      } catch { setUnread([]); }
    })();
  }, [session]);

  const markAllReadAndClose = async () => {
    const toMark = unread || [];
    setUnread([]); // close immediately — don't make them wait on the network
    if (supabase && session && toMark.length) {
      const rows = toMark.map((n) => ({ user_id: session.user.id, notification_id: n.id }));
      supabase.from("notification_reads").upsert(rows, { onConflict: "user_id,notification_id" })
        .then(() => {}, () => {});
    }
    if (onClosed) onClosed();
  };

  if (!unread || unread.length === 0) return null;
  const n = unread[i];
  const isLast = i >= unread.length - 1;

  return (
    <div style={{ position: "fixed", inset: 0, zIndex: 100, background: "rgba(44,42,51,0.45)",
      display: "flex", alignItems: "center", justifyContent: "center", padding: 20 }}>
      <div className="rh-in" style={{ width: "100%", maxWidth: 380, maxHeight: "82vh", background: T.card, borderRadius: 24,
        boxShadow: T.lift, position: "relative", display: "flex", flexDirection: "column", overflow: "hidden" }}>
        <button onClick={markAllReadAndClose} aria-label="Close"
          style={{ position: "absolute", top: 14, right: 14, width: 40, height: 40, borderRadius: "50%",
            border: "none", background: "#f3eef7", color: T.ink, cursor: "pointer",
            display: "grid", placeItems: "center", zIndex: 1 }}>
          <X size={20} />
        </button>
        <div style={{ padding: "22px 20px 0", overflowY: "auto", flex: 1 }}>
          <div style={{ width: 46, height: 46, borderRadius: 14, background: "#eee7f6", display: "grid",
            placeItems: "center", marginBottom: 12 }}>
            <Megaphone size={22} color="#7c5cc4" />
          </div>
          {unread.length > 1 && (
            <div style={{ fontSize: 11.5, color: T.sub, fontWeight: 700, marginBottom: 4 }}>
              {i + 1} of {unread.length}
            </div>
          )}
          <div style={{ fontWeight: 800, fontSize: 18, paddingRight: 30, lineHeight: 1.3 }}>{n.title}</div>
          {n.body ? <p style={{ fontSize: 14.5, lineHeight: 1.5, margin: "10px 0 20px", whiteSpace: "pre-wrap" }}>{n.body}</p> : null}
        </div>
        <div style={{ padding: "14px 20px 20px", flexShrink: 0 }}>
          {isLast ? (
            <Btn onClick={markAllReadAndClose}>Got it</Btn>
          ) : (
            <Btn onClick={() => setI(i + 1)}>Next</Btn>
          )}
        </div>
      </div>
    </div>
  );
}

function AdminNotify() {
  const [rows, setRows] = useState([]);
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [status, setStatus] = useState("");
  const [memberCount, setMemberCount] = useState(null);
  const load = async () => {
    if (!supabase) return;
    try {
      const { data } = await supabase.from("notifications")
        .select("id,title,created_at").order("created_at", { ascending: false });
      setRows(data || []);
      const { count } = await supabase.from("profiles").select("id", { count: "exact", head: true });
      setMemberCount(typeof count === "number" ? count : null);
    } catch {}
  };
  useEffect(() => { load(); }, []);
  const send = async () => {
    if (!title.trim()) { setStatus("Add a title first."); return; }
    if (!supabase) { setStatus("Connect Supabase to send."); return; }
    setStatus("Sending…");
    try {
      const { error } = await supabase.from("notifications").insert({ title: title.trim(), body });
      if (error) throw error;
      const t = title.trim(); setTitle(""); setBody(""); load();
      setStatus("Sent to all registered members. Sending push…");
      try {
        const r = await fetch("/api/push", {
          method: "POST", headers: await pushHeaders(),
          body: JSON.stringify({ broadcast: true, title: t, body, target: "notifications", url: "/?open=notifications" }),
        });
        const d = await r.json().catch(() => null);
        if (!r.ok) setStatus(`Sent to members, but push failed: ${(d && d.error) || "error " + r.status}`);
        else setStatus(`Sent to members. Push: reached ${d.sent} of ${d.total} device${d.total === 1 ? "" : "s"}.`);
      } catch { setStatus("Sent to members, but couldn't reach the push service."); }
    } catch (e) { setStatus("Couldn't send — have you run the notifications SQL?"); }
  };
  const del = async (id) => {
    if (!supabase) return;
    try { await supabase.from("notifications").delete().eq("id", id); load(); } catch {}
  };
  return (
    <div style={{ background: T.card, borderRadius: 18, padding: 16, boxShadow: T.soft, margin: "0 0 4px" }}>
      <div style={{ fontWeight: 700, marginBottom: 4 }}>Send a notification</div>
      <p style={{ fontSize: 12.5, color: T.sub, margin: "0 0 10px", lineHeight: 1.5 }}>
        Goes to every registered member{memberCount != null ? ` (${memberCount} right now)` : ""} — they'll see it
        next time they open the app, with an unread badge on the bell.
      </p>
      <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Title — e.g. New meditation tool added"
        style={{ ...inputStyle, marginBottom: 8 }} />
      <textarea value={body} onChange={(e) => setBody(e.target.value)} rows={2}
        placeholder="A short message…" style={{ ...inputStyle, resize: "none", minHeight: 62 }} />
      <div style={{ display: "flex", alignItems: "center", gap: 12, marginTop: 10 }}>
        <Btn onClick={send} style={{ width: 160, height: 44 }}>Send to everyone</Btn>
        <span style={{ fontSize: 12.5, color: status.startsWith("Sent") ? T.greenDk : T.sub }}>{status}</span>
      </div>
      <p style={{ fontSize: 11, color: T.sub, marginTop: 10, lineHeight: 1.5 }}>
        Goes out as an in-app notification (bell icon) to everyone, plus a real push alert to
        anyone who's turned on push notifications in Settings — including when their phone/app is closed.
      </p>
      {rows.length > 0 && (
        <div style={{ marginTop: 14, borderTop: `1px solid ${T.line}`, paddingTop: 8 }}>
          {rows.map((u) => (
            <div key={u.id} style={{ display: "flex", gap: 10, alignItems: "flex-start", padding: "8px 0" }}>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: 11.5, color: T.sub }}>{fmtUpdDate(u.created_at)}</div>
                <div style={{ fontWeight: 600, fontSize: 14 }}>{u.title}</div>
              </div>
              <button onClick={() => del(u.id)} style={{ background: "none", border: "none", color: "#c0392b", cursor: "pointer", fontSize: 12.5 }}>Delete</button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/* ---------- direct messages: member <-> Juan (coordinator) ---------- */
function useUnreadCoordinator(session, refreshKey) {
  const [count, setCount] = useState(0);
  useEffect(() => {
    (async () => {
      if (!supabase || !session) { setCount(0); return; }
      try {
        const { data } = await supabase.from("coordinator_messages")
          .select("id").eq("user_id", session.user.id).eq("sender", "coordinator").eq("read_by_user", false);
        setCount((data || []).length);
      } catch { setCount(0); }
    })();
  }, [session, refreshKey]);
  return count;
}

function useUnreadAdminMessages(isAdmin, refreshKey, adminEmail) {
  const [count, setCount] = useState(0);
  useEffect(() => {
    (async () => {
      if (!supabase || !isAdmin) { setCount(0); return; }
      try {
        const recipient = normEmail(adminEmail) === normEmail("lisamaree1663@gmail.com") ? "lisa" : "juan";
        const { data } = await supabase.from("coordinator_messages")
          .select("id").eq("sender", "user").eq("recipient", recipient).eq("read_by_coordinator", false);
        setCount((data || []).length);
      } catch { setCount(0); }
    })();
  }, [isAdmin, refreshKey, adminEmail]);
  return count;
}

function parseSupportEnvelope(value) {
  if (typeof value !== "string") return value;
  try { return JSON.parse(value); } catch { return value; }
}

function CoordinatorChat({ session, userPublicKey, userPrivateKey, onBack }) {
  const [msgs, setMsgs] = useState(null);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const scrollRef = useRef(null);

  const load = async () => {
    if (!supabase || !session) { setMsgs([]); return; }
    try {
      const { data } = await supabase.from("coordinator_messages")
        .select("id,sender,body,created_at").eq("user_id", session.user.id)
        .order("created_at", { ascending: true });
      const decoded = [];
      for (const row of data || []) {
        try { decoded.push({ ...row, body: await decryptTeamForUser(parseSupportEnvelope(row.body), userPrivateKey) }); } catch { decoded.push({ ...row, body: "[This message could not be unlocked on this device.]" }); }
      }
      setMsgs(decoded);
      // mark Juan's messages as read now that they're on screen
      supabase.from("coordinator_messages").update({ read_by_user: true })
        .eq("user_id", session.user.id).eq("sender", "coordinator").eq("read_by_user", false)
        .then(() => {}, () => {});
    } catch { setMsgs([]); }
  };
  useEffect(() => { load(); }, [session, userPrivateKey]);
  useEffect(() => { scrollRef.current?.scrollTo({ top: 1e6, behavior: "smooth" }); }, [msgs, busy]);

  const send = async () => {
    const text = input.trim();
    if (!text || busy || !supabase || !session) return;
    setBusy(true); setErr(""); setInput("");
    setMsgs((m) => [...(m || []), { id: "tmp" + Date.now(), sender: "user", body: text, created_at: new Date().toISOString() }]);
    try {
      const { error } = await supabase.from("coordinator_messages")
        .insert({ user_id: session.user.id, sender: "user", body: text, recipient: "juan", user_public_key_jwk: null });
      if (error) throw error;
      load();
      fetch("/api/push", {
        method: "POST", headers: await pushHeaders(),
        body: JSON.stringify({ toAdmins: true, title: "New member message", body: "A new encrypted message is waiting in the staff inbox.", target: "adminMessages", url: "/?open=adminMessages" }),
      }).catch(() => {});
    } catch (e) {
      const message = String(e?.message || "");
      const code = String(e?.code || "");
      if (code === "42703" || /user_public_key_jwk|column .* does not exist/i.test(message)) {
        setErr("Message privacy setup is incomplete. Please run ENCRYPTION_SPLIT_MIGRATION.sql in Supabase, then try again.");
      } else if (/authorised team encryption key|team encryption key/i.test(message)) {
        setErr("Message privacy setup is incomplete. Please check that VITE_RH_TEAM_PUBLIC_KEY is configured in Vercel and redeploy.");
      } else if (/vault is locked|private vault/i.test(message)) {
        setErr("Please unlock your private vault before sending a message.");
      } else {
        const detail = code || message;
        setErr(detail ? `Couldn't send just now (${detail.slice(0, 120)}).` : "Couldn't send just now. Please try again in a moment.");
      }
    }
    finally { setBusy(false); }
  };

  return (
    <>
      <Brand right={<BackBtn onBack={onBack} />} />
      <SectionTitle>Message Juan</SectionTitle>
      <div style={{ background: "#eef6f1", borderRadius: 14, padding: 12, marginBottom: 12 }}>
        <p style={{ fontSize: 12.5, color: T.sub, lineHeight: 1.5, margin: 0 }}>
          This goes to <strong>Juan, your program coordinator — a real person</strong>, not one of the AI guides.
          He reads these himself and replies when he can, so it won't be instant. If you need help right now,
          please use the crisis support at the top of the screen — these messages aren't monitored for emergencies.
        </p>
      </div>
      <div ref={scrollRef} style={{ minHeight: 220, maxHeight: 420, overflowY: "auto", display: "flex",
        flexDirection: "column", gap: 10, padding: "4px 2px 10px" }}>
        {msgs === null && <div style={{ color: T.sub, fontSize: 14, padding: "8px 2px" }}>Loading…</div>}
        {msgs && msgs.length === 0 && (
          <div style={{ color: T.sub, fontSize: 14, textAlign: "center", padding: 20 }}>No messages yet — say hello whenever you like.</div>
        )}
        {(msgs || []).map((m) => (
          <div key={m.id} style={{ display: "flex", justifyContent: m.sender === "user" ? "flex-end" : "flex-start" }}>
            <div style={{ maxWidth: "82%", padding: "11px 14px", borderRadius: 18, fontSize: 15, lineHeight: 1.45,
              whiteSpace: "pre-wrap", background: m.sender === "user" ? T.green : "#fff",
              color: m.sender === "user" ? "#fff" : T.ink, boxShadow: T.soft }}>
              {m.sender === "coordinator" && <div style={{ fontSize: 11, fontWeight: 700, color: "#7c5cc4", marginBottom: 3 }}>Juan</div>}
              {m.body}
            </div>
          </div>
        ))}
      </div>
      {err && <div style={{ fontSize: 13, color: "#c0392b", marginBottom: 6 }}>{err}</div>}
      <div style={{ display: "flex", alignItems: "flex-end", gap: 8, paddingTop: 6 }}>
        <textarea value={input} onChange={(e) => setInput(e.target.value)} rows={1}
          onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); send(); } }}
          placeholder="Write a message to Juan…"
          style={{ flex: 1, resize: "none", borderRadius: 16, border: `1px solid ${T.line}`, padding: "12px 14px",
            fontSize: 15, maxHeight: 120, background: "#fff", color: T.ink, outline: "none", fontFamily: "inherit" }} />
        <button onClick={send} disabled={!input.trim() || busy} aria-label="Send"
          style={{ width: 48, height: 48, borderRadius: "50%", border: "none", background: T.green, color: "#fff",
            display: "grid", placeItems: "center", cursor: input.trim() ? "pointer" : "default", opacity: input.trim() ? 1 : 0.5, boxShadow: T.soft }}>
          <Send size={18} />
        </button>
      </div>
      <Disclaimer />
    </>
  );
}

// Coordinator side — lives in the admin panel. Lists every member's thread and
// lets Juan (whoever mans the admin account) read and reply.
function AdminInbox({ onBack, adminEmail }) {
  const [rows, setRows] = useState(null);
  const [profs, setProfs] = useState({});
  const [open, setOpen] = useState(null);
  const [reply, setReply] = useState("");
  const [busy, setBusy] = useState(false);
  const [pushNote, setPushNote] = useState("");
  const scrollRef = useRef(null);

  const load = async () => {
    if (!supabase) { setRows([]); return; }
    try {
      const { data: msgs } = await supabase.from("coordinator_messages").select("*").order("created_at", { ascending: true });
      const recipient = normEmail(adminEmail) === normEmail("lisamaree1663@gmail.com") ? "lisa" : "juan";
      let decodedMsgs = (msgs || []).filter((m) => (m.recipient || "juan") === recipient).map((m) => ({ ...m, body: parseSupportEnvelope(m.body) }));
      const encryptedRows = decodedMsgs.filter((m) => m.body && m.body.__rhTeamEncrypted === true);
      if (encryptedRows.length) {
        try {
          const { data: auth } = await supabase.auth.getSession();
          const response = await fetch("/api/decrypt-support", { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${auth?.session?.access_token || ""}` }, body: JSON.stringify({ envelopes: encryptedRows.map((m) => m.body) }) });
          const result = await response.json(); let i = 0;
          decodedMsgs = decodedMsgs.map((m) => m.body && m.body.__rhTeamEncrypted === true ? { ...m, body: result.data?.[i++] ?? "[Encrypted support message unavailable]" } : m);
        } catch {}
      }
      setRows(decodedMsgs);
      const { data: pl } = await supabase.from("profiles").select("id,preferred_name,email");
      const map = {}; (pl || []).forEach((p) => { map[p.id] = { name: p.preferred_name, email: p.email }; });
      setProfs(map);
    } catch { setRows([]); }
  };
  useEffect(() => { load(); }, []);
  useEffect(() => { if (open) scrollRef.current?.scrollTo({ top: 1e6 }); }, [open, rows]);

  const threads = {};
  (rows || []).forEach((m) => {
    if (!threads[m.user_id]) threads[m.user_id] = { user_id: m.user_id, msgs: [], unread: 0, last: null };
    threads[m.user_id].msgs.push(m);
    threads[m.user_id].last = m;
    if (m.sender === "user" && !m.read_by_coordinator) threads[m.user_id].unread++;
  });
  const list = Object.values(threads).sort((a, b) => new Date(b.last.created_at) - new Date(a.last.created_at));

  const openThread = (uid) => {
    setOpen(uid);
    if (supabase) supabase.from("coordinator_messages").update({ read_by_coordinator: true })
      .eq("user_id", uid).eq("sender", "user").eq("recipient", normEmail(adminEmail) === normEmail("lisamaree1663@gmail.com") ? "lisa" : "juan").eq("read_by_coordinator", false).then(() => load(), () => {});
  };
  const sendReply = async () => {
    const text = reply.trim();
    if (!text || busy || !open || !supabase) return;
    setBusy(true); setReply(""); setPushNote("");
    try {
      const memberMessage = (rows || []).find((m) => m.user_id === open && m.user_public_key_jwk);
      let replyBody = text;
      let replyKey = null;
      if (memberMessage?.user_public_key_jwk) {
        const memberPublicKey = await importTeamPublicKey(memberMessage.user_public_key_jwk);
        const teamKey = await getConfiguredTeamPublicKey();
        const encryptedBody = await encryptForTeam(text, memberPublicKey, teamKey, "coordinator_messages.body");
        replyBody = JSON.stringify(encryptedBody);
        replyKey = memberMessage.user_public_key_jwk;
      }
      const recipient = (rows || []).find((m) => m.user_id === open)?.recipient || "juan";
      const { error: replyError } = await supabase.from("coordinator_messages").insert({ user_id: open, sender: "coordinator", body: replyBody, recipient, user_public_key_jwk: replyKey });
      if (replyError) throw replyError;
      load();
      try {
        const r = await fetch("/api/push", {
          method: "POST", headers: await pushHeaders(),
          body: JSON.stringify({ userId: open, title: "You have a new reply", body: "A new encrypted reply is waiting in your support conversation.", target: "coordinator", url: "/?open=coordinator" }),
        });
        const d = await r.json().catch(() => null);
        setPushNote(!r.ok ? `Push failed: ${(d && d.error) || "error " + r.status}` : `Push: reached ${d.sent} of ${d.total} device${d.total === 1 ? "" : "s"}.`);
      } catch { setPushNote("Push failed: couldn't reach the push service."); }
    }
    catch {} finally { setBusy(false); }
  };

  if (open) {
    const t = threads[open] || { msgs: [] };
    const who = profs[open] || {};
    return (
      <>
        <Brand right={<BackBtn onBack={onBack} label="Messages" />} />
        <div style={{ background: T.card, borderRadius: 18, padding: 14, boxShadow: T.soft, marginTop: 6 }}>
        <button onClick={() => setOpen(null)} style={{ display: "flex", alignItems: "center", gap: 4, background: "none",
          border: "none", color: T.sub, cursor: "pointer", fontSize: 13, marginBottom: 8 }}>
          <ArrowLeft size={15} /> All messages
        </button>
        <div style={{ fontWeight: 700 }}>{who.name || "Member"}</div>
        <div style={{ fontSize: 12.5, color: T.sub, marginBottom: 10 }}>{who.email || ""}</div>
        <div ref={scrollRef} style={{ maxHeight: 320, overflowY: "auto", display: "flex", flexDirection: "column", gap: 8, marginBottom: 12 }}>
          {t.msgs.map((m) => (
            <div key={m.id} style={{ display: "flex", justifyContent: m.sender === "coordinator" ? "flex-end" : "flex-start" }}>
              <div style={{ maxWidth: "85%", padding: "9px 12px", borderRadius: 14, fontSize: 14, lineHeight: 1.45,
                whiteSpace: "pre-wrap", background: m.sender === "coordinator" ? T.green : "#f3eef7",
                color: m.sender === "coordinator" ? "#fff" : T.ink }}>{m.body}</div>
            </div>
          ))}
        </div>
        <div style={{ display: "flex", alignItems: "flex-end", gap: 8 }}>
          <textarea value={reply} onChange={(e) => setReply(e.target.value)} rows={1}
            onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); sendReply(); } }}
            placeholder="Reply as Juan…"
            style={{ flex: 1, resize: "none", borderRadius: 14, border: `1px solid ${T.line}`, padding: "10px 13px",
              fontSize: 14.5, maxHeight: 120, background: "#fff", color: T.ink, outline: "none", fontFamily: "inherit" }} />
          <button onClick={sendReply} disabled={!reply.trim() || busy} aria-label="Send reply"
            style={{ width: 44, height: 44, borderRadius: "50%", border: "none", background: T.green, color: "#fff",
              display: "grid", placeItems: "center", cursor: reply.trim() ? "pointer" : "default", opacity: reply.trim() ? 1 : 0.5 }}>
            <Send size={17} />
          </button>
        </div>
        {pushNote && <p style={{ fontSize: 11.5, color: T.sub, margin: "6px 2px 0" }}>{pushNote}</p>}
        </div>
      </>
    );
  }

  return (
    <>
      <Brand right={<BackBtn onBack={onBack} />} />
      <div style={{ display: "flex", alignItems: "center", gap: 8, marginTop: 6, marginBottom: 4 }}>
        <MessageCircle size={18} color={T.green} />
        <h2 style={{ fontSize: 18, margin: 0 }}>Member messages</h2>
      </div>
      <p style={{ fontSize: 13, color: T.sub, margin: "0 2px 14px", lineHeight: 1.5 }}>
        Private one-to-one messages from members to Juan. Only admins see these.
      </p>
      <div style={{ background: T.card, borderRadius: 18, padding: 14, boxShadow: T.soft }}>
        {rows === null && <div style={{ color: T.sub, fontSize: 14, padding: "6px 2px" }}>Loading…</div>}
        {rows && list.length === 0 && <div style={{ color: T.sub, fontSize: 14, padding: "6px 2px" }}>No messages yet.</div>}
        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          {list.map((t) => {
            const who = profs[t.user_id] || {};
            return (
              <button key={t.user_id} onClick={() => openThread(t.user_id)} style={{ width: "100%", textAlign: "left",
                background: t.unread ? "#f2f7f4" : "#fff", border: `1px solid ${T.line}`, borderRadius: 14, padding: 12, cursor: "pointer" }}>
                <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                  <span style={{ fontWeight: 700, flex: 1 }}>{who.name || "Member"}</span>
                  {t.unread > 0 && <span style={{ minWidth: 18, height: 18, borderRadius: 999, background: "#e5484d",
                    color: "#fff", fontSize: 11, fontWeight: 700, display: "grid", placeItems: "center", padding: "0 5px" }}>{t.unread}</span>}
                </div>
                <div style={{ fontSize: 12, color: T.sub, marginBottom: 3 }}>{who.email || ""}</div>
                <div style={{ fontSize: 13, color: T.sub, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                  {t.last.sender === "coordinator" ? "You: " : ""}{t.last.body}
                </div>
              </button>
            );
          })}
        </div>
      </div>
    </>
  );
}

/* ---------- what the guides remember (private by default + explicit sharing) ---------- */
function MemoryManager({ memories, memoryOn, onSave, onBack }) {
  const [data, setData] = useState(() => normalizeGuideMemoryState(memories));
  const [on, setOn] = useState(memoryOn !== false);
  const [status, setStatus] = useState("");
  const [confirmClear, setConfirmClear] = useState(false);
  const [newItem, setNewItem] = useState("");
  const [selectedGuide, setSelectedGuide] = useState("juan");
  const [shareTargets, setShareTargets] = useState({});
  const dataRef = useRef(data);
  dataRef.current = data;

  useEffect(() => {
    const clean = normalizeGuideMemoryState(memories);
    dataRef.current = clean;
    setData(clean);
  }, [memories]);
  const commit = (next, enabled = on) => { const clean = normalizeGuideMemoryState(next); dataRef.current = clean; setData(clean); return onSave(clean, enabled); };
  const flash = (message) => { setStatus(message); setTimeout(() => setStatus(""), 1800); };
  const notesFor = (slug) => Array.isArray(data.privateByGuide?.[slug]) ? data.privateByGuide[slug] : [];
  const guideNotesFor = (slug) => Array.isArray(data.guideNotesByGuide?.[slug]) ? data.guideNotesByGuide[slug] : [];
  const removeGuideNote = (slug, index) => commit({ ...dataRef.current, guideNotesByGuide: { ...dataRef.current.guideNotesByGuide, [slug]: guideNotesFor(slug).filter((_, i) => i !== index) } });
  const setPrivateNotes = (slug, notes) => commit({ ...dataRef.current, privateByGuide: { ...dataRef.current.privateByGuide, [slug]: notes } });
  const addItem = async () => {
    const value = newItem.trim(); if (!value) return;
    const currentNotes = notesFor(selectedGuide);
    setNewItem(""); setStatus("Saving…");
    try { await setPrivateNotes(selectedGuide, [...currentNotes, value]); flash(`Saved privately for ${guideMemoryLabel(selectedGuide)}.`); }
    catch { setStatus("Couldn't save — please try again."); }
  };
  const editItem = (slug, index, value) => setData((current) => {
    const currentNotes = Array.isArray(current.privateByGuide?.[slug]) ? current.privateByGuide[slug] : [];
    const next = { ...current, privateByGuide: { ...current.privateByGuide, [slug]: currentNotes.map((item, i) => i === index ? value : item) } };
    dataRef.current = next;
    return next;
  });
  const removeItem = (slug, index) => setPrivateNotes(slug, notesFor(slug).filter((_, i) => i !== index));
  const save = async () => { const clean = normalizeGuideMemoryState(dataRef.current); dataRef.current = clean; setData(clean); setStatus("Saving…"); try { await onSave(clean, on); flash("Saved."); } catch { setStatus("Couldn't save — please try again."); } };
  const toggleOn = (value) => { setOn(value); onSave(data, value); };
  const shareOnce = (source, index) => {
    const target = shareTargets[`${source}:${index}`]; if (!target) return;
    const item = notesFor(source)[index]; if (!item) return;
    commit({ ...data, shared: [...data.shared, { id: `${Date.now()}-${Math.random().toString(36).slice(2)}`, source, target, text: item, mode: "once", remaining: 1 }] });
    flash(`Shared once with ${target === "all" ? "all guides" : guideMemoryLabel(target)}.`);
  };
  const togglePermission = (source, target) => {
    const exists = data.permissions.some((p) => p.source === source && p.target === target && p.enabled !== false);
    const permissions = exists ? data.permissions.filter((p) => !(p.source === source && p.target === target)) : [...data.permissions, { source, target, enabled: true }];
    commit({ ...data, permissions });
    flash(exists ? "Ongoing permission revoked." : `Ongoing sharing allowed for ${guideMemoryLabel(target)}.`);
  };
  const toggleGlobalSharing = (value) => {
    commit({ ...dataRef.current, shareAll: value });
    flash(value ? "All-guide sharing enabled." : "All-guide sharing disabled; individual permissions apply again.");
  };
  const revokeShared = (id) => commit({ ...data, shared: data.shared.filter((item) => item.id !== id) });
  const clearAll = () => { const empty = emptyGuideMemoryState(); commit(empty); setConfirmClear(false); flash("Cleared."); };
  const activePrivateNotes = notesFor(selectedGuide);
  const activeGuideNotes = guideNotesFor(selectedGuide);
  const selectedGuidePermissions = data.permissions.filter((permission) => permission.source === selectedGuide && permission.enabled !== false);
  const hasMemories = Boolean(Object.values(data.privateByGuide).some((items) => Array.isArray(items) && items.length) || Object.values(data.guideNotesByGuide || {}).some((items) => Array.isArray(items) && items.length) || data.shared.length || data.permissions.length || data.shareAll);

  return (
    <>
      <Brand right={<BackBtn onBack={onBack} />} />
      <SectionTitle>What the guides remember</SectionTitle>
      <p style={{ fontSize: 13, color: "#d9eee0", margin: "0 2px 10px", lineHeight: 1.5, textShadow: "0 1px 2px rgba(0,45,34,0.25)" }}>
        Review what each guide remembers about you. Notes are private to that guide by default, and you choose if another guide can use them.
      </p>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 12 }}>
        {GUIDE_MEMORY_SLUGS.map((slug) => <button key={slug} type="button" onClick={() => setSelectedGuide(slug)} style={{ borderRadius: 999, padding: "8px 14px", fontSize: 13.5, fontWeight: 600, cursor: "pointer", border: selectedGuide === slug ? `2px solid ${T.green}` : `1px solid ${T.line}`, background: selectedGuide === slug ? "#eaf6ef" : "#fff", color: T.ink }}>{guideMemoryLabel(slug)}</button>)}
      </div>
      <div style={{ background: T.card, borderRadius: 18, padding: 16, boxShadow: T.soft, marginBottom: 14, display: "flex", alignItems: "center", gap: 12 }}>
        <div style={{ flex: 1 }}><div style={{ fontWeight: 700 }}>Let the guides remember me</div><div style={{ fontSize: 12.5, color: T.sub }}>{on ? "On — private notes are kept per guide" : "Off — nothing new is remembered or shared"}</div></div>
        <button onClick={() => toggleOn(!on)} aria-label="Toggle guide memory" aria-pressed={on} style={{ width: 52, height: 30, borderRadius: 999, border: "none", cursor: "pointer", background: on ? T.green : "#cfc6da", position: "relative", transition: "background .2s" }}><span style={{ position: "absolute", top: 3, left: on ? 25 : 3, width: 24, height: 24, borderRadius: "50%", background: "#fff", transition: "left .2s" }} /></button>
      </div>
      {on && <>
        <div style={{ background: "linear-gradient(135deg, #f0eafa 0%, #fff 78%)", border: "1px solid #d8cbed", borderRadius: 18, padding: 16, boxShadow: T.soft, marginBottom: 14 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
            <div style={{ flex: 1 }}><div style={{ fontWeight: 700 }}>Allow guides to share memory with each other</div><div style={{ fontSize: 12.5, color: T.sub, marginTop: 3 }}>{data.shareAll ? "On — every guide can use saved memory notes from every other guide" : "Off — each note follows its own sharing permission"}</div></div>
            <button type="button" onClick={() => toggleGlobalSharing(!data.shareAll)} aria-label="Toggle sharing memory between all guides" aria-pressed={data.shareAll} style={{ width: 52, height: 30, borderRadius: 999, border: "none", cursor: "pointer", background: data.shareAll ? "#7055a8" : "#cfc6da", position: "relative", transition: "background .2s", flexShrink: 0 }}><span style={{ position: "absolute", top: 3, left: data.shareAll ? 25 : 3, width: 24, height: 24, borderRadius: "50%", background: "#fff", transition: "left .2s" }} /></button>
          </div>
          <p style={{ color: T.sub, fontSize: 12.5, lineHeight: 1.5, margin: "9px 0 0" }}>When this is on, it overrides individual note permissions while enabled. Turning it off restores those individual settings. This shares saved guide-memory notes only — not full chat histories.</p>
        </div>
        <div style={{ background: T.card, borderRadius: 18, padding: 16, boxShadow: T.soft, marginBottom: 14 }}>
          <div style={{ fontWeight: 700, marginBottom: 2 }}>{guideMemoryLabel(selectedGuide)}'s notes</div>
          <div style={{ fontSize: 12, color: T.sub, marginBottom: 10 }}>Private to {guideMemoryLabel(selectedGuide)} unless you choose to share them.</div>
          <div style={{ display: "flex", gap: 8, alignItems: "flex-end", marginBottom: activePrivateNotes.length ? 12 : 0 }}>
            <textarea value={newItem} onChange={(e) => setNewItem(e.target.value)} rows={1} onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); addItem(); } }} placeholder={`Add something for ${guideMemoryLabel(selectedGuide)} to remember…`} style={{ flex: 1, resize: "none", borderRadius: 12, border: `1px solid ${T.line}`, padding: "10px 12px", fontSize: 14, background: "#fff", color: T.ink, outline: "none", fontFamily: "inherit", maxHeight: 100 }} />
            <button onClick={addItem} disabled={!newItem.trim()} aria-label={`Add private note for ${guideMemoryLabel(selectedGuide)}`} style={{ width: 46, height: 44, borderRadius: 12, border: "none", background: T.green, color: "#fff", display: "grid", placeItems: "center", cursor: newItem.trim() ? "pointer" : "default", opacity: newItem.trim() ? 1 : 0.5, flexShrink: 0 }}><Plus size={20} /></button>
          </div>
          {activePrivateNotes.length === 0 ? <div style={{ color: T.sub, fontSize: 13 }}>No private notes yet.</div> : activePrivateNotes.map((item, index) => {
            const key = `${selectedGuide}:${index}`;
            const ongoingTargets = data.permissions.filter((p) => p.source === selectedGuide && p.enabled !== false).map((p) => p.target);
            const target = shareTargets[key] || (ongoingTargets.length === 1 ? ongoingTargets[0] : "");
            const ongoing = ongoingTargets.includes(target);
            return <div key={index} style={{ borderTop: `1px solid ${T.line}`, paddingTop: 10, marginTop: 10 }}><div style={{ display: "flex", gap: 8, alignItems: "flex-start" }}><textarea value={item} onChange={(e) => editItem(selectedGuide, index, e.target.value)} rows={2} aria-label={`${guideMemoryLabel(selectedGuide)} private note ${index + 1}`} style={{ flex: 1, resize: "vertical", border: "none", outline: "none", fontSize: 13.5, color: T.ink, background: "transparent", fontFamily: "inherit", lineHeight: 1.4 }} /><button onClick={() => removeItem(selectedGuide, index)} aria-label={`Remove ${guideMemoryLabel(selectedGuide)} note`} style={{ background: "none", border: "none", color: "#c0392b", cursor: "pointer", padding: 6 }}><X size={16} /></button></div><div style={{ background: "#eef7ef", border: "1px solid #cde5d1", borderRadius: 10, padding: "8px 10px", marginTop: 7, color: T.greenDk, fontSize: 12, lineHeight: 1.45 }}><strong>Sharing:</strong> choose a guide below for one-time or ongoing access.</div><div style={{ display: "flex", gap: 7, alignItems: "center", flexWrap: "wrap", marginTop: 7 }}><select value={target} onChange={(e) => setShareTargets((current) => ({ ...current, [key]: e.target.value }))} aria-label={`Choose who can receive ${guideMemoryLabel(selectedGuide)} note`} style={{ ...inputStyle, flex: 1, minWidth: 130, padding: "7px 9px", fontSize: 12 }}><option value="">Choose a guide…</option><option value="all">All guides</option>{GUIDE_MEMORY_SLUGS.filter((other) => other !== selectedGuide).map((other) => <option key={other} value={other}>{guideMemoryLabel(other)}</option>)}</select><button type="button" disabled={!target} onClick={() => shareOnce(selectedGuide, index)} style={{ ...smallButtonStyle, color: "#315f9a", borderColor: "#b9cde7", opacity: target ? 1 : 0.55 }}>Share once</button><button type="button" disabled={!target} onClick={() => togglePermission(selectedGuide, target)} aria-pressed={ongoing} style={{ ...smallButtonStyle, background: ongoing ? T.green : "#fff", color: ongoing ? "#fff" : T.greenDk, borderColor: ongoing ? T.green : "#b9d8c1", opacity: target ? 1 : 0.55 }}>{ongoing ? "Ongoing access on · revoke" : "Allow ongoing"}</button></div></div>;
          })}
        </div>
        <div style={{ background: T.card, borderRadius: 18, padding: 16, boxShadow: T.soft, marginBottom: 14 }}>
          <div style={{ fontWeight: 700, marginBottom: 2 }}>{guideMemoryLabel(selectedGuide)}'s guide-created notes</div>
          <div style={{ fontSize: 12, color: T.sub, marginBottom: 10 }}>These notes were created from conversations and remain private unless you allow sharing.</div>
          {activeGuideNotes.length === 0 ? <div style={{ color: T.sub, fontSize: 13 }}>No guide-created notes yet.</div> : activeGuideNotes.map((item, index) => <div key={index} style={{ display: "flex", gap: 8, alignItems: "flex-start", borderTop: `1px solid ${T.line}`, paddingTop: 9, marginTop: 9 }}><div style={{ flex: 1, fontSize: 13, lineHeight: 1.4 }}>{item}</div><button type="button" onClick={() => removeGuideNote(selectedGuide, index)} aria-label={`Remove guide-created note from ${guideMemoryLabel(selectedGuide)}`} style={{ background: "none", border: "none", color: "#c0392b", cursor: "pointer", padding: 6 }}><X size={16} /></button></div>)}
        </div>
        <div style={{ background: T.card, borderRadius: 18, padding: 16, boxShadow: T.soft, marginBottom: 14 }}>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}><div style={{ fontWeight: 700 }}>Sharing permissions</div><Shield size={17} color={T.greenDk} /></div>
          <p style={{ color: T.sub, fontSize: 12.5, lineHeight: 1.5, margin: "5px 0 10px" }}>{data.shareAll ? "All-guide sharing is currently on, so these individual permissions are overridden until you switch it off." : `These permissions let another guide use relevant notes from ${guideMemoryLabel(selectedGuide)} until you revoke access.`}</p>
          {selectedGuidePermissions.length ? selectedGuidePermissions.map((permission) => <div key={`${permission.source}-${permission.target}`} style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, borderTop: `1px solid ${T.line}`, paddingTop: 9, marginTop: 9, fontSize: 12.5 }}><span>{permission.target === "all" ? "All guides" : guideMemoryLabel(permission.target)} may use these notes</span><button type="button" onClick={() => togglePermission(selectedGuide, permission.target)} style={{ ...smallButtonStyle, padding: "6px 9px" }}>Revoke</button></div>) : <div style={{ color: T.sub, fontSize: 12.5 }}>No ongoing sharing permissions for this guide.</div>}
        </div>
        {data.legacyReview.length > 0 && <div style={{ background: "#fff8e8", border: "1px solid #ead7a4", borderRadius: 16, padding: 14, marginBottom: 14 }}><div style={{ fontWeight: 800, fontSize: 14 }}>Older notes need your choice</div><p style={{ fontSize: 12.5, color: T.sub, lineHeight: 1.5, margin: "5px 0 10px" }}>These notes were created before guide privacy was separated. They are not shown to any guide until you choose where they belong.</p>{data.legacyReview.map((item, index) => <div key={index} style={{ background: "#fff", borderRadius: 12, padding: 10, marginTop: 8 }}><div style={{ fontSize: 13, lineHeight: 1.4 }}>{item}</div><div style={{ display: "flex", gap: 7, flexWrap: "wrap", marginTop: 8 }}><button type="button" onClick={() => commit({ ...data, legacyReview: data.legacyReview.filter((_, i) => i !== index), privateByGuide: { ...data.privateByGuide, [selectedGuide]: [...notesFor(selectedGuide), item] } })} style={{ ...smallButtonStyle, color: T.greenDk }}>Keep private with {guideMemoryLabel(selectedGuide)}</button><button type="button" onClick={() => commit({ ...data, legacyReview: data.legacyReview.filter((_, i) => i !== index), shared: [...data.shared, { id: `legacy-${Date.now()}-${index}`, source: "legacy", target: "all", text: item, mode: "ongoing" }] })} style={smallButtonStyle}>Share with all guides</button></div></div>)}</div>}
        {(data.shared.length > 0 || data.permissions.length > 0) && <div style={{ background: T.card, borderRadius: 18, padding: 16, boxShadow: T.soft, marginBottom: 14 }}><div style={{ fontWeight: 700, marginBottom: 8 }}>Shared notes &amp; permission history</div>{data.shared.length > 0 ? data.shared.map((item) => <div key={item.id} style={{ display: "flex", gap: 8, alignItems: "center", borderTop: `1px solid ${T.line}`, padding: "9px 0 0", marginTop: 9 }}><div style={{ flex: 1, fontSize: 13, lineHeight: 1.4 }}>{item.text}<div style={{ color: T.sub, fontSize: 11.5, marginTop: 3 }}>{item.mode === "once" ? "One-time share" : "Shared until removed"} · {item.target === "all" ? "All guides" : guideMemoryLabel(item.target)}</div></div><button type="button" onClick={() => revokeShared(item.id)} style={smallButtonStyle}>Remove</button></div>) : <div style={{ color: T.sub, fontSize: 12.5 }}>No one-time shares yet.</div>}</div>}
        <div style={{ display: "flex", alignItems: "center", gap: 10, marginTop: 4, flexWrap: "wrap" }}><button onClick={save} style={{ background: `linear-gradient(180deg, #3fb072, ${T.green})`, color: "#fff", border: "none", borderRadius: 12, padding: "11px 20px", fontSize: 14.5, fontWeight: 700, cursor: "pointer" }}>Save changes</button><span style={{ fontSize: 12.5, color: status === "Saved." ? T.greenDk : T.sub }}>{status}</span></div>
        {hasMemories && <button onClick={() => setConfirmClear(true)} style={{ background: "none", border: "none", color: "#c0392b", cursor: "pointer", fontSize: 13, textDecoration: "underline", marginTop: 12 }}>Clear everything the guides remember</button>}
      </>}
      {confirmClear && <div style={{ position: "fixed", inset: 0, zIndex: 120, background: "rgba(44,42,51,0.45)", display: "flex", alignItems: "center", justifyContent: "center", padding: 20 }}><div className="rh-in" style={{ width: "100%", maxWidth: 360, background: T.card, borderRadius: 22, boxShadow: T.lift, padding: "22px 20px", textAlign: "center" }}><div style={{ fontWeight: 800, fontSize: 18, marginBottom: 8 }}>Clear all memories?</div><p style={{ fontSize: 14, color: T.sub, lineHeight: 1.5, margin: "0 0 18px" }}>This removes private notes, shared notes, permissions, and older notes waiting for your decision. This can't be undone.</p><button onClick={clearAll} style={{ width: "100%", background: "#e5484d", color: "#fff", border: "none", borderRadius: 14, padding: "13px", fontSize: 15, fontWeight: 700, cursor: "pointer", marginBottom: 10 }}>Yes, clear it all</button><button onClick={() => setConfirmClear(false)} style={{ width: "100%", background: "#fff", color: T.ink, border: `1px solid ${T.line}`, borderRadius: 14, padding: "13px", fontSize: 15, fontWeight: 600, cursor: "pointer" }}>Cancel</button></div></div>}
      <Disclaimer />
    </>
  );
}

/* ---------- accessibility settings ---------- */
function Settings({ textScale, reduceMotion, responseSpeed, speechLang, uiLanguage = DEFAULT_UI_LANGUAGE, onChangeUiLanguage, autoIntroVoice, autoReplyVoice, activityTrackingOn = true, emotionAwareSupportOn = false, journalPinSet, journalPinQuestion = "", journalPinHash = null, journalPinAnswerHash = null, onSetJournalPin, onClearJournalPin, deviceUnlockEnabled = false, onSetDeviceUnlock, installPromptAvailable, isStandalone, onPromptInstall, session, authEnabled, onSave, onRestoreDefaults, onExportVaultRecovery, onBack, onOpenMemory, onOpenBugReport, onOpenFeedback }) {
  const [pushState, setPushState] = useState("checking"); // "checking" | "on" | "off" | "denied" | "unsupported" | "error"
  const [pushDetail, setPushDetail] = useState("");
  const [pushBusy, setPushBusy] = useState(false);
  const [newJournalPin, setNewJournalPin] = useState("");
  const [confirmJournalPin, setConfirmJournalPin] = useState("");
  const [pinQuestion, setPinQuestion] = useState("");
  const [pinAnswer, setPinAnswer] = useState("");
  const [removeJournalPin, setRemoveJournalPin] = useState("");
  const [recoveryAnswer, setRecoveryAnswer] = useState("");
  const [journalPinBusy, setJournalPinBusy] = useState(false);
  const [journalPinError, setJournalPinError] = useState("");
  const [showRemoveJournalPin, setShowRemoveJournalPin] = useState(false);
  const [showChangeJournalPin, setShowChangeJournalPin] = useState(false);
  const [showInstallSteps, setShowInstallSteps] = useState(false);
  const [installMessage, setInstallMessage] = useState("");
  const [recoveryMessage, setRecoveryMessage] = useState("");
  const isIOS = typeof navigator !== "undefined" && /iPad|iPhone|iPod/.test(navigator.userAgent);
  const startInstall = async () => {
    if (isStandalone) return;
    if (!installPromptAvailable) { setShowInstallSteps((showing) => !showing); return; }
    try {
      const outcome = await onPromptInstall();
      setInstallMessage(outcome === "accepted" ? "The app is being added to your Home Screen." : "Install cancelled — you can try again any time.");
    } catch { setInstallMessage("We couldn't open the install prompt just now. Please try again."); }
  };
  const onlyPinDigits = (value) => value.replace(/\D/g, "").slice(0, 4);
  const enableJournalPin = async () => {
    if (journalPinBusy) return;
    if (!/^\d{4}$/.test(newJournalPin)) { setJournalPinError("Choose a four-digit PIN."); return; }
    if (newJournalPin !== confirmJournalPin) { setJournalPinError("Those PINs do not match. Please try again."); return; }
    if (pinQuestion.trim().length < 8) { setJournalPinError("Choose a secret question with at least 8 characters."); return; }
    if (pinAnswer.trim().length < 3) { setJournalPinError("Add an answer you will remember."); return; }
    setJournalPinBusy(true); setJournalPinError("");
    try {
      await onSetJournalPin(newJournalPin, pinQuestion, pinAnswer);
      setNewJournalPin(""); setConfirmJournalPin(""); setPinQuestion(""); setPinAnswer("");
    } catch (error) { setJournalPinError(error?.message || "We couldn't set your Journal PIN just now."); }
    finally { setJournalPinBusy(false); }
  };
  const disableJournalPin = async () => {
    if (journalPinBusy) return;
    if (!/^\d{4}$/.test(removeJournalPin) && !recoveryAnswer.trim()) { setJournalPinError("Enter your current PIN or recovery answer."); return; }
    setJournalPinBusy(true); setJournalPinError("");
    try {
      const saved = await sget(JOURNAL_PIN_STORAGE_KEY);
      const hash = removeJournalPin ? await hashJournalPin(removeJournalPin) : null;
      const answerHash = recoveryAnswer.trim() && (saved?.question || journalPinQuestion) ? await hashJournalPinAnswer(saved?.question || journalPinQuestion, recoveryAnswer) : null;
      const valid = (hash && ((saved?.hash && hash === saved.hash) || (journalPinHash && hash === journalPinHash))) || (answerHash && ((saved?.answerHash && answerHash === saved.answerHash) || (journalPinAnswerHash && answerHash === journalPinAnswerHash)));
      if (!valid) { setJournalPinError("That PIN or recovery answer is not correct. Please try again."); return; }
      await onClearJournalPin();
      setRemoveJournalPin(""); setRecoveryAnswer(""); setShowRemoveJournalPin(false);
    } catch (error) { setJournalPinError(error?.message || "We couldn't remove your Journal PIN just now."); }
    finally { setJournalPinBusy(false); }
  };
  useEffect(() => {
    (async () => {
      if (!pushSupported()) { setPushState("unsupported"); return; }
      if (Notification.permission === "denied") { setPushState("denied"); return; }
      try {
        const reg = await navigator.serviceWorker.getRegistration();
        const sub = reg && (await reg.pushManager.getSubscription());
        setPushState(sub ? "on" : "off");
      } catch { setPushState("off"); }
    })();
  }, []);
  const togglePush = async () => {
    if (!session || pushBusy) return;
    setPushBusy(true); setPushDetail("");
    if (pushState === "on") { await unsubscribeFromPush(session.user.id); setPushState("off"); }
    else {
      const result = await subscribeToPush(session.user.id);
      setPushState(result.state === "granted" ? "on" : result.state);
      if (result.detail) setPushDetail(result.detail);
    }
    setPushBusy(false);
  };

  const sizes = [
    { label: "XS", val: 0.85 }, { label: "S", val: 0.92 }, { label: "Normal", val: 1 },
    { label: "L", val: 1.12 }, { label: "XL", val: 1.28 },
  ];
  const speeds = [
    { key: "chilled", label: "Chilled", blurb: "Slow, warm, thoughtful, deeper replies. Best when you're calm and at home." },
    { key: "normal", label: "Normal", blurb: "Balanced speed and tone. The default." },
    { key: "fast", label: "Fast", blurb: "Quick, direct, straight to the point. Best when you're busy or rushing." },
  ];
  const curSpeed = responseSpeed || "normal";
  return (
    <>
      <Brand right={<BackBtn onBack={onBack} />} />
      <SectionTitle tone="light">Settings</SectionTitle>
      <p style={{ fontSize: 13.5, color: T.sub, margin: "0 2px 16px", lineHeight: 1.5 }}>
        Set up the Hub in a way that feels comfortable. Your choices are saved on this device.
      </p>

      <div style={{ fontSize: 15, color: "#fff8e8", fontWeight: 900, letterSpacing: 0.7, textTransform: "uppercase", margin: "7px 2px 10px", padding: "9px 11px", borderRadius: 14, background: "rgba(7,74,62,0.34)", border: "1px solid rgba(255,248,232,0.22)", textShadow: "0 1px 3px rgba(8,48,40,0.35)" }}>Make it comfortable</div>
      <div style={{ background: T.card, borderRadius: 18, padding: 16, boxShadow: T.soft, marginBottom: 14 }}>
        <div style={{ fontWeight: 700, marginBottom: 4 }}>Text size</div>
        <p style={{ fontSize: 12.5, color: T.sub, margin: "0 0 12px" }}>Make everything a little smaller or larger.</p>
        <div style={{ display: "flex", gap: 8 }}>
          {sizes.map((s) => {
            const active = Math.abs(textScale - s.val) < 0.02;
            return (
              <button key={s.label} onClick={() => onSave({ textScale: s.val })}
                style={{ flex: 1, padding: "10px 4px", borderRadius: 12, cursor: "pointer",
                  border: active ? `2px solid ${T.green}` : `1px solid ${T.line}`,
                  background: active ? "#eaf6ef" : "#fff", color: T.ink,
                  fontWeight: active ? 700 : 500, fontSize: s.val * 13 }}>
                {s.label}
              </button>
            );
          })}
        </div>
        <p style={{ fontSize: 14, color: T.sub, marginTop: 14, marginBottom: 0, lineHeight: 1.5 }}>
          The quick brown fox — this is how your text looks right now.
        </p>
      </div>

      <div style={{ fontSize: 15, color: "#fff8e8", fontWeight: 900, letterSpacing: 0.7, textTransform: "uppercase", margin: "22px 2px 10px", padding: "9px 11px", borderRadius: 14, background: "rgba(7,74,62,0.34)", border: "1px solid rgba(255,248,232,0.22)", textShadow: "0 1px 3px rgba(8,48,40,0.35)" }}>Voice &amp; speech</div>
      <div style={{ background: T.card, borderRadius: 18, padding: 16, boxShadow: T.soft, marginBottom: 14 }}>
        <div style={{ fontWeight: 700, marginBottom: 4 }}>Response speed</div>
        <p style={{ fontSize: 12.5, color: T.sub, margin: "0 0 12px", lineHeight: 1.45 }}>
          How your guides reply by default. You can always override this for a single reply with the ⚡ Fast Reply button while chatting.
        </p>
        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          {speeds.map((s) => {
            const active = curSpeed === s.key;
            return (
              <button key={s.key} onClick={() => onSave({ responseSpeed: s.key })}
                style={{ textAlign: "left", padding: "11px 13px", borderRadius: 14, cursor: "pointer",
                  border: active ? `2px solid ${T.green}` : `1px solid ${T.line}`,
                  background: active ? "#eaf6ef" : "#fff", color: T.ink }}>
                <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                  <div style={{ width: 18, height: 18, borderRadius: "50%", flexShrink: 0,
                    border: active ? `5px solid ${T.green}` : `1.5px solid ${T.line}`, background: "#fff" }} />
                  <span style={{ fontWeight: active ? 700 : 600, fontSize: 14.5 }}>{s.label}{s.key === "normal" ? " (default)" : ""}</span>
                </div>
                <div style={{ fontSize: 12, color: T.sub, marginTop: 3, marginLeft: 26, lineHeight: 1.4 }}>{s.blurb}</div>
              </button>
            );
          })}
        </div>
      </div>

      <div style={{ background: T.card, borderRadius: 18, padding: 16, boxShadow: T.soft, marginBottom: 14 }}>
        <div style={{ fontWeight: 700, marginBottom: 4 }}>Automatic voice playback</div>
        <p style={{ fontSize: 12.5, color: T.sub, margin: "0 0 12px", lineHeight: 1.45 }}>Choose separately whether welcomes and introductions, and chat replies, play automatically. Manual voice and Repeat buttons remain available either way.</p>
        <div style={{ display: "grid", gap: 9 }}>
          {[{ key: "intro", label: "Automatic welcomes and introductions", value: autoIntroVoice, save: { autoIntroVoice: !autoIntroVoice } }, { key: "reply", label: "Automatic chat replies", value: autoReplyVoice, save: { autoReplyVoice: !autoReplyVoice } }].map((item) => <div key={item.key} style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, padding: "9px 0" }}><span style={{ fontSize: 13.5, color: T.ink }}>{item.label}</span><button onClick={() => onSave(item.save)} aria-pressed={Boolean(item.value)} aria-label={`Toggle ${item.label.toLowerCase()}`} style={{ width: 50, height: 29, borderRadius: 999, border: "none", padding: 3, background: item.value ? T.green : "#cbd7d0", cursor: "pointer", flexShrink: 0 }}><span style={{ display: "block", width: 23, height: 23, borderRadius: "50%", background: "#fff", transform: `translateX(${item.value ? 21 : 0}px)`, transition: "transform .18s" }} /></button></div>)}
        </div>
        <div style={{ height: 1, background: T.line, margin: "14px 0" }} />
        <div style={{ fontWeight: 700, marginBottom: 4 }}>App language</div>
        <p style={{ fontSize: 12.5, color: T.sub, margin: "0 0 12px", lineHeight: 1.45 }}>
          One choice changes the Hub’s visible interface, guide replies, voice language, and the language the microphone listens for. Your own notes and messages always stay exactly as you wrote them.
        </p>
        <select value={uiLanguage} onChange={(event) => onChangeUiLanguage?.(event.target.value)} aria-label="Choose app language"
          style={{ ...inputStyle, appearance: "auto" }}>
          {UI_LANGUAGES.map((language) => <option key={language.code} value={language.code}>{language.label} — {language.nativeLabel}</option>)}
        </select>
      </div>

      <div style={{ fontSize: 15, color: "#fff8e8", fontWeight: 900, letterSpacing: 0.7, textTransform: "uppercase", margin: "22px 2px 10px", padding: "9px 11px", borderRadius: 14, background: "rgba(7,74,62,0.34)", border: "1px solid rgba(255,248,232,0.22)", textShadow: "0 1px 3px rgba(8,48,40,0.35)" }}>AI guide support</div>
      <div style={{ background: T.card, borderRadius: 18, padding: 16, boxShadow: T.soft, marginBottom: 14, display: "flex", alignItems: "center", gap: 12 }}>
        <div style={{ flex: 1 }}>
          <div style={{ fontWeight: 700 }}>Emotion-aware support</div>
          <div style={{ fontSize: 12.5, color: T.sub, lineHeight: 1.45, marginTop: 4 }}>Optional and off by default. When on, guides may gently reflect feelings suggested by your written words, but can misread them and will not diagnose. Text only: voice tone and audio are not analysed. The Hub does not create or save separate emotion scores or labels; guide messages and replies stay in your chat history as usual. Your choice is saved on this device. See Privacy &amp; security for provider details.</div>
        </div>
        <button onClick={() => onSave({ emotionAwareSupport: !emotionAwareSupportOn })} aria-pressed={Boolean(emotionAwareSupportOn)} aria-label="Toggle emotion-aware support"
          style={{ width: 52, height: 30, borderRadius: 999, border: "none", cursor: "pointer", background: emotionAwareSupportOn ? T.green : "#cfc6da", position: "relative", transition: "background .2s", flexShrink: 0 }}>
          <span style={{ position: "absolute", top: 3, left: emotionAwareSupportOn ? 25 : 3, width: 24, height: 24, borderRadius: "50%", background: "#fff", transition: "left .2s" }} />
        </button>
      </div>

      <div style={{ fontSize: 15, color: "#fff8e8", fontWeight: 900, letterSpacing: 0.7, textTransform: "uppercase", margin: "22px 2px 10px", padding: "9px 11px", borderRadius: 14, background: "rgba(7,74,62,0.34)", border: "1px solid rgba(255,248,232,0.22)", textShadow: "0 1px 3px rgba(8,48,40,0.35)" }}>Privacy &amp; service improvement</div>
      <div style={{ background: T.card, borderRadius: 18, padding: 16, boxShadow: T.soft, marginBottom: 14, display: "flex", alignItems: "center", gap: 12 }}>
        <div style={{ flex: 1 }}>
          <div style={{ fontWeight: 700 }}>Allow anonymous usage tracking</div>
          <div style={{ fontSize: 12.5, color: T.sub, lineHeight: 1.45, marginTop: 4 }}>When this is on, we record session times and broad app sections to help improve support. We never access or store your journal entries, notes, chats, uploads, location, or what you type. This is only visible to authorised administrators and is never shared externally.</div>
        </div>
        <button onClick={() => onSave({ activityTracking: !activityTrackingOn })} aria-pressed={Boolean(activityTrackingOn)} aria-label="Toggle anonymous usage tracking"
          style={{ width: 52, height: 30, borderRadius: 999, border: "none", cursor: "pointer", background: activityTrackingOn ? T.green : "#cfc6da", position: "relative", transition: "background .2s", flexShrink: 0 }}>
          <span style={{ position: "absolute", top: 3, left: activityTrackingOn ? 25 : 3, width: 24, height: 24, borderRadius: "50%", background: "#fff", transition: "left .2s" }} />
        </button>
      </div>

      <div style={{ fontSize: 15, color: "#fff8e8", fontWeight: 900, letterSpacing: 0.7, textTransform: "uppercase", margin: "22px 2px 10px", padding: "9px 11px", borderRadius: 14, background: "rgba(7,74,62,0.34)", border: "1px solid rgba(255,248,232,0.22)", textShadow: "0 1px 3px rgba(8,48,40,0.35)" }}>Your device</div>
      <div style={{ background: T.card, borderRadius: 18, padding: 16, boxShadow: T.soft, marginTop: 0, marginBottom: 14 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <div style={{ width: 40, height: 40, borderRadius: 12, background: "#e6f3ec", display: "grid", placeItems: "center", flexShrink: 0 }}>
            {isIOS ? <Share2 size={18} color={T.greenDk} /> : <Download size={18} color={T.greenDk} />}
          </div>
          <div>
            <div style={{ fontWeight: 700 }}>Add app to Home Screen</div>
            <div style={{ fontSize: 12.5, color: T.sub, lineHeight: 1.4 }}>Use the Resilience Hub like a regular app, straight from your phone.</div>
          </div>
        </div>
        <p style={{ fontSize: 12, color: T.sub, lineHeight: 1.45, margin: "12px 0" }}>
          This is a fully coded and developed app. We are making sure everything is right before bringing it to the Apple App Store and Google Play.
        </p>
        {isStandalone ? (
          <div style={{ fontSize: 12.5, color: T.greenDk, fontWeight: 700, background: "#eaf6ef", borderRadius: 12, padding: "10px 12px" }}>This app is already on your Home Screen.</div>
        ) : (
          <>
            <Btn kind="outline" onClick={startInstall} style={{ width: "100%" }}>{installPromptAvailable ? "Add app to Home Screen" : (isIOS ? "Show iPhone install steps" : "Show install steps")}</Btn>
            {installMessage && <p style={{ fontSize: 12.5, color: T.greenDk, margin: "10px 0 0" }}>{installMessage}</p>}
            {showInstallSteps && (
              <div style={{ background: "#f6f5f8", borderRadius: 12, padding: 12, marginTop: 12, fontSize: 12.5, color: T.ink, lineHeight: 1.5 }}>
                {isIOS ? (
                  <>Safari does not allow a website to trigger this system action automatically. Open this app in <strong>Safari</strong>, tap the <strong>Share</strong> button, scroll down, then choose <strong>Add to Home Screen</strong>. Tap <strong>Add</strong> to finish.</>
                ) : (
                  <>Open the browser menu (usually the <strong>three dots</strong>), then choose <strong>Install app</strong> or <strong>Add to Home screen</strong>. If you do not see the option, make sure you are using a current version of Chrome or another supported browser.</>
                )}
              </div>
            )}
          </>
        )}
      </div>

      <div style={{ background: T.card, borderRadius: 18, padding: 16, boxShadow: T.soft, marginTop: 0, marginBottom: 14,
        display: "flex", alignItems: "center", gap: 12 }}>
        <div style={{ flex: 1 }}>
          <div style={{ fontWeight: 700 }}>Reduce motion</div>
          <div style={{ fontSize: 12.5, color: T.sub }}>Turns off gentle animations and pulsing.</div>
        </div>
        <button onClick={() => onSave({ reduceMotion: !reduceMotion })} aria-label="Toggle reduce motion"
          style={{ width: 52, height: 30, borderRadius: 999, border: "none", cursor: "pointer",
            background: reduceMotion ? T.green : "#cfc6da", position: "relative", transition: "background .2s" }}>
          <span style={{ position: "absolute", top: 3, left: reduceMotion ? 25 : 3, width: 24, height: 24,
            borderRadius: "50%", background: "#fff", transition: "left .2s" }} />
        </button>
      </div>

      {authEnabled && (
        <div style={{ background: T.card, borderRadius: 18, padding: 16, boxShadow: T.soft, marginTop: 0,
          display: "flex", alignItems: "center", gap: 12 }}>
          <div style={{ flex: 1 }}>
            <div style={{ fontWeight: 700 }}>Push notifications</div>
            <div style={{ fontSize: 12.5, color: T.sub, lineHeight: 1.4 }}>
              {pushState === "unsupported" ? "Not available on this browser."
                : pushState === "denied" ? "Blocked — enable notifications for this site in your browser/phone settings, then come back here."
                : pushState === "error" ? "Something went wrong — tap to try again."
                : "Get notified on your phone for app updates and replies from Juan, even when the app's closed. On iPhone, this only works if you added the app to your Home Screen using Safari."}
            </div>
            {pushState === "error" && pushDetail && (
              <div style={{ fontSize: 11, color: "#b3453f", marginTop: 4, fontFamily: "monospace" }}>{pushDetail}</div>
            )}
          </div>
          {(pushState === "on" || pushState === "off" || pushState === "error") && (
            <button onClick={togglePush} disabled={pushBusy} aria-label="Toggle push notifications"
              style={{ width: 52, height: 30, borderRadius: 999, border: "none", cursor: pushBusy ? "default" : "pointer", flexShrink: 0,
                background: pushState === "on" ? T.green : pushState === "error" ? "#e5a3a3" : "#cfc6da", position: "relative", transition: "background .2s", opacity: pushBusy ? 0.6 : 1 }}>
              <span style={{ position: "absolute", top: 3, left: pushState === "on" ? 25 : 3, width: 24, height: 24,
                borderRadius: "50%", background: "#fff", transition: "left .2s" }} />
            </button>
          )}
        </div>
      )}

      <div style={{ fontSize: 15, color: "#7055a8", fontWeight: 900, letterSpacing: 0.7, textTransform: "uppercase", margin: "22px 2px 10px" }}>Privacy</div>
      <button type="button" onClick={onOpenMemory} style={{ width: "100%", minHeight: 84, background: T.card, borderRadius: 18, padding: 18, boxShadow: T.soft, border: "none", cursor: "pointer", display: "flex", alignItems: "center", gap: 12, textAlign: "left", marginBottom: 14 }}>
        <div style={{ width: 44, height: 44, borderRadius: 14, background: "#eee9f8", display: "grid", placeItems: "center", flexShrink: 0 }}><Sparkles size={20} color="#7055a8" /></div>
        <div style={{ flex: 1 }}><div style={{ fontWeight: 700, fontSize: 15 }}>Guide memory</div><div style={{ fontSize: 13, color: T.sub, lineHeight: 1.4 }}>Review notes, sharing permissions, and the global guide-sharing setting.</div></div>
        <ChevronRight size={20} color={T.sub} />
      </button>
      <div style={{ background: T.card, borderRadius: 18, padding: 16, boxShadow: T.soft, marginTop: 0 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 4 }}>
          <div style={{ width: 40, height: 40, borderRadius: 12, background: "#eee9f8", display: "grid", placeItems: "center", flexShrink: 0 }}>
            <Shield size={18} color="#7055a8" />
          </div>
          <div>
            <div style={{ fontWeight: 700 }}>Journal privacy</div>
            <div style={{ fontSize: 12.5, color: T.sub, lineHeight: 1.4 }}>Add a four-digit PIN before opening your Journal on this device.</div>
          </div>
        </div>
        {!journalPinSet ? (
          <>
            <p style={{ fontSize: 12, color: T.sub, lineHeight: 1.45, margin: "12px 0" }}>Your Journal PIN is a privacy lock, not your account password. It is stored as one-way hashes and can be recovered or changed using your secret question.</p>
            <div style={{ display: "flex", gap: 8, marginBottom: 10 }}>
              <input value={newJournalPin} onChange={(e) => setNewJournalPin(onlyPinDigits(e.target.value))} inputMode="numeric" autoComplete="new-password" type="password" placeholder="4-digit PIN" aria-label="New four-digit Journal PIN" style={{ ...inputStyle, flex: 1, minWidth: 0 }} />
              <input value={confirmJournalPin} onChange={(e) => setConfirmJournalPin(onlyPinDigits(e.target.value))} inputMode="numeric" autoComplete="new-password" type="password" placeholder="Confirm PIN" aria-label="Confirm Journal PIN" style={{ ...inputStyle, flex: 1, minWidth: 0 }} />
            </div>
            <input value={pinQuestion} onChange={(e) => setPinQuestion(e.target.value)} placeholder="Your secret question" aria-label="Journal PIN secret question" style={{ ...inputStyle, marginBottom: 8 }} />
            <input value={pinAnswer} onChange={(e) => setPinAnswer(e.target.value)} type="password" placeholder="Answer to your secret question" aria-label="Journal PIN secret answer" style={{ ...inputStyle, marginBottom: 10 }} />
            {journalPinError && <p style={{ fontSize: 12.5, color: "#c94f4f", margin: "0 0 10px" }}>{journalPinError}</p>}
            <Btn onClick={enableJournalPin} disabled={journalPinBusy || newJournalPin.length !== 4 || confirmJournalPin.length !== 4} style={{ width: "100%" }}>{journalPinBusy ? "Saving…" : "Turn on Journal PIN"}</Btn>
          </>
        ) : (
          <>
            <p style={{ fontSize: 12.5, color: T.greenDk, fontWeight: 700, margin: "12px 0 8px" }}>Journal PIN is on for this device.</p>
            <p style={{ fontSize: 12, color: T.sub, lineHeight: 1.45, margin: "0 0 12px" }}>For privacy, the Journal locks whenever you leave it or put the app in the background. Your PIN can be changed or removed with the current PIN or your recovery answer.</p>
            {!showChangeJournalPin && !showRemoveJournalPin && <div style={{ display: "flex", gap: 8 }}><Btn kind="outline" onClick={() => { setJournalPinError(""); setShowChangeJournalPin(true); }} style={{ flex: 1 }}>Change PIN</Btn><Btn kind="outline" onClick={() => { setJournalPinError(""); setShowRemoveJournalPin(true); }} style={{ flex: 1 }}>Remove PIN</Btn></div>}
            {showChangeJournalPin && (
              <div style={{ marginTop: 10 }}>
                <input value={newJournalPin} onChange={(e) => setNewJournalPin(onlyPinDigits(e.target.value))} inputMode="numeric" type="password" placeholder="New 4-digit PIN" aria-label="New four-digit Journal PIN" style={{ ...inputStyle, marginBottom: 8 }} />
                <input value={confirmJournalPin} onChange={(e) => setConfirmJournalPin(onlyPinDigits(e.target.value))} inputMode="numeric" type="password" placeholder="Confirm new PIN" aria-label="Confirm new Journal PIN" style={{ ...inputStyle, marginBottom: 8 }} />
                <input value={pinQuestion || journalPinQuestion} onChange={(e) => setPinQuestion(e.target.value)} placeholder="Secret question" aria-label="Journal PIN secret question" style={{ ...inputStyle, marginBottom: 8 }} />
                <input value={pinAnswer} onChange={(e) => setPinAnswer(e.target.value)} type="password" placeholder="Answer to secret question" aria-label="Journal PIN secret answer" style={{ ...inputStyle, marginBottom: 8 }} />
                {journalPinError && <p style={{ fontSize: 12.5, color: "#c94f4f", margin: "0 0 10px" }}>{journalPinError}</p>}
                <div style={{ display: "flex", gap: 8 }}><Btn kind="outline" onClick={() => { setShowChangeJournalPin(false); setJournalPinError(""); }} style={{ flex: 1 }}>Cancel</Btn><Btn onClick={enableJournalPin} disabled={journalPinBusy} style={{ flex: 1 }}>{journalPinBusy ? "Saving…" : "Save changes"}</Btn></div>
              </div>
            )}
            {showRemoveJournalPin ? (
              <>
                <label style={{ fontSize: 12.5, fontWeight: 700, display: "block", marginBottom: 6 }}>Enter your current PIN or recovery answer</label>
                <input value={removeJournalPin} onChange={(e) => setRemoveJournalPin(onlyPinDigits(e.target.value))} inputMode="numeric" autoComplete="current-password" type="password" placeholder="Current 4-digit PIN (or leave blank)" aria-label="Current four-digit Journal PIN" style={{ ...inputStyle, marginBottom: 8 }} />
                <input value={recoveryAnswer} onChange={(e) => setRecoveryAnswer(e.target.value)} type="password" placeholder={journalPinQuestion || "Answer to your secret question"} aria-label="Answer to Journal PIN secret question" style={{ ...inputStyle, marginBottom: 10 }} />
                {journalPinError && <p style={{ fontSize: 12.5, color: "#c94f4f", margin: "0 0 10px" }}>{journalPinError}</p>}
                <div style={{ display: "flex", gap: 8 }}>
                  <Btn kind="outline" onClick={() => { setRemoveJournalPin(""); setRecoveryAnswer(""); setJournalPinError(""); setShowRemoveJournalPin(false); }} style={{ flex: 1 }}>Cancel</Btn>
                  <Btn onClick={disableJournalPin} disabled={journalPinBusy || (removeJournalPin.length !== 4 && !recoveryAnswer.trim())} style={{ flex: 1, background: "#8f3f3f" }}>{journalPinBusy ? "Removing…" : "Remove PIN"}</Btn>
                </div>
              </>
            ) : null}
          </>
        )}
      </div>

      <div style={{ background: "#eef6f1", border: `1px solid ${T.line}`, borderRadius: 18, padding: 16, boxShadow: T.soft, marginTop: 14 }}>
        <div style={{ fontWeight: 800, color: T.greenDk, marginBottom: 5 }}>Account privacy</div>
        <div style={{ fontSize: 12.5, color: T.sub, lineHeight: 1.5 }}>Your account login controls access across devices. The Journal PIN is an optional extra lock for the Journal itself and can be changed or recovered here without a vault passphrase.</div>
      </div>

      <div style={{ fontSize: 15, color: "#fff8e8", fontWeight: 900, letterSpacing: 0.7, textTransform: "uppercase", margin: "22px 2px 10px", padding: "9px 11px", borderRadius: 14, background: "rgba(7,74,62,0.34)", border: "1px solid rgba(255,248,232,0.22)", textShadow: "0 1px 3px rgba(8,48,40,0.35)" }}>Help &amp; feedback</div>
      <button onClick={onOpenBugReport} style={{ width: "100%", background: T.card, borderRadius: 18, padding: 16,
        boxShadow: T.soft, border: "none", cursor: "pointer", display: "flex", alignItems: "center", gap: 12,
        textAlign: "left", marginTop: 14 }}>
        <div style={{ width: 40, height: 40, borderRadius: 12, background: "#fbe4e4", display: "grid", placeItems: "center", flexShrink: 0 }}>
          <Flame size={18} color="#c94f4f" />
        </div>
        <div style={{ flex: 1 }}>
          <div style={{ fontWeight: 700 }}>Report a bug</div>
          <div style={{ fontSize: 12.5, color: T.sub }}>Found something broken or glitchy? Let us know</div>
        </div>
        <ChevronRight size={20} color={T.sub} />
      </button>

      <button onClick={onOpenFeedback} style={{ width: "100%", background: T.card, borderRadius: 18, padding: 16,
        boxShadow: T.soft, border: "none", cursor: "pointer", display: "flex", alignItems: "center", gap: 12,
        textAlign: "left", marginTop: 14 }}>
        <div style={{ width: 40, height: 40, borderRadius: 12, background: "#e6f3ec", display: "grid", placeItems: "center", flexShrink: 0 }}>
          <MessageCircle size={18} color={T.greenDk} />
        </div>
        <div style={{ flex: 1 }}>
          <div style={{ fontWeight: 700 }}>Share feedback</div>
          <div style={{ fontSize: 12.5, color: T.sub }}>Tell us what you think or what would make the app better</div>
        </div>
        <ChevronRight size={20} color={T.sub} />
      </button>

      <div style={{ fontSize: 15, color: "#9b761f", fontWeight: 900, letterSpacing: 0.7, textTransform: "uppercase", margin: "22px 2px 10px" }}>Reset</div>
      <div style={{ background: "#fffaf0", border: "1px solid #f0dfb1", borderRadius: 18, padding: 16, boxShadow: T.soft, marginTop: 0 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <div style={{ width: 40, height: 40, borderRadius: 12, background: "#fff0c7", display: "grid", placeItems: "center", flexShrink: 0 }}>
            <RotateCcw size={18} color="#9b761f" />
          </div>
          <div style={{ flex: 1 }}>
            <div style={{ fontWeight: 700 }}>Restore default settings</div>
            <div style={{ fontSize: 12.5, color: T.sub, lineHeight: 1.4 }}>Reset text size, motion, response speed, and speech language. Your Journal and PIN stay untouched.</div>
          </div>
        </div>
        <Btn kind="outline" onClick={onRestoreDefaults} style={{ width: "100%", marginTop: 12 }}>Restore defaults</Btn>
      </div>
      <Disclaimer />
    </>
  );
}

/* ---------- how to chat (button + modal) ---------- */
function ChatHelp() {
  const [open, setOpen] = useState(false);
  const rows = [
    { Icon: Send, title: "Type a message", body: "Write in the box at the bottom and tap send (or press Enter). Just like texting." },
    { Icon: Mic, title: "Talk instead of typing", body: "Tap the mic button, say what you want, then tap it again to finish — it turns your voice into a message. Works best in Chrome on Android or a computer." },
    { Icon: Volume2, title: "Hear the guide's voice", body: "Tap the speaker icon at the top to turn the guide's voice on or off. Tap any of their messages to pause and resume, or tap Repeat under a message to hear it again." },
    { Icon: Paperclip, title: "Send a photo", body: "Tap the paperclip to attach a photo the guide can look at and talk about with you. Photos only — our guides cannot view video files." },
    { Icon: Zap, title: "Fast Reply", body: "In a rush? Tap the ⚡ next to Send and that one reply comes back quick and to the point — it won't change your saved Response Speed in Settings." },
  ];
  return (
    <>
      <button onClick={() => setOpen(true)} aria-label="How to chat" title="How to chat"
        style={{ background: "#fff", border: `1px solid ${T.line}`, borderRadius: 999, width: 38, height: 38,
          display: "grid", placeItems: "center", cursor: "pointer", color: T.sub, boxShadow: T.soft }}>
        <HelpCircle size={17} />
      </button>
      {open && (
        <div style={{ position: "fixed", inset: 0, zIndex: 120, background: "rgba(44,42,51,0.45)",
          display: "flex", alignItems: "center", justifyContent: "center", padding: 18 }}>
          <div className="rh-in" style={{ width: "100%", maxWidth: 420, maxHeight: "84vh", overflowY: "auto",
            background: T.card, borderRadius: 22, boxShadow: T.lift, position: "relative", padding: "22px 20px" }}>
            <button onClick={() => setOpen(false)} aria-label="Close"
              style={{ position: "absolute", top: 12, right: 12, width: 38, height: 38, borderRadius: "50%",
                border: "none", background: "#f3eef7", color: T.ink, cursor: "pointer", display: "grid", placeItems: "center" }}>
              <X size={19} />
            </button>
            <h2 style={{ fontSize: 19, margin: "0 0 4px", paddingRight: 30 }}>How to chat</h2>
            <p style={{ fontSize: 12.5, color: T.sub, margin: "0 0 16px" }}>A few ways to talk with your guide — use whatever feels easiest.</p>
            {rows.map((r) => (
              <div key={r.title} style={{ display: "flex", gap: 12, marginBottom: 14 }}>
                <div style={{ width: 38, height: 38, borderRadius: 11, background: "#eef1fb", display: "grid",
                  placeItems: "center", flexShrink: 0 }}>
                  <r.Icon size={18} color="#3b7fca" />
                </div>
                <div style={{ flex: 1 }}>
                  <div style={{ fontWeight: 700, fontSize: 14, marginBottom: 2 }}>{r.title}</div>
                  <p style={{ fontSize: 13.5, color: T.ink, lineHeight: 1.5, margin: 0 }}>{r.body}</p>
                </div>
              </div>
            ))}
            <div style={{ marginTop: 6 }}><Btn onClick={() => setOpen(false)}>Got it</Btn></div>
          </div>
        </div>
      )}
    </>
  );
}

/* ---------- shareable policy hub ---------- */
function PolicySection({ id, title, children }) {
  return <section id={id} style={{ scrollMarginTop: 18, marginBottom: 26 }}>
    <h2 style={{ margin: "0 0 8px", fontSize: 19, color: T.greenDk }}>{title}</h2>
    <div style={{ fontSize: 14, color: T.ink, lineHeight: 1.65 }}>{children}</div>
  </section>;
}

function LegalPoliciesPage() {
  const jump = (id) => { document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" }); };
  const linkStyle = { color: T.greenDk, fontWeight: 800 };
  return <div style={{ minHeight: "100dvh", background: `linear-gradient(180deg, ${T.bgBot} 0%, #f8fff8 100%)`, color: T.ink }}>
    <main className="rh-in" style={{ maxWidth: 760, padding: "26px 18px 48px" }}>
      <a href="/" style={{ display: "inline-flex", alignItems: "center", gap: 7, color: T.greenDk, fontWeight: 800, textDecoration: "none", marginBottom: 20 }}><ArrowLeft size={17} /> Back to The Resilience Hub</a>
      <div style={{ background: T.card, border: `1px solid ${T.line}`, borderRadius: 24, padding: "24px 20px", boxShadow: T.soft }}>
        <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 8 }}><img src="/resilience-hub-logo.png" alt="" style={{ width: 48, height: 48, objectFit: "contain" }} /><div><h1 style={{ margin: 0, fontSize: 27, color: T.greenDk }}>Policies &amp; safety</h1><div style={{ color: T.sub, fontSize: 13 }}>The Resilience Hub · plain-English information</div></div></div>
        <p style={{ margin: "16px 0 0", lineHeight: 1.6 }}>This page brings together the Hub’s Privacy Policy, AI and safety disclosure, community rules, data-request instructions, complaints process, accessibility statement, age and safeguarding policy, and third-party disclosures.</p>
        <div style={{ marginTop: 16, padding: 14, borderRadius: 16, background: "#fff4d6", border: "1px solid #f0d493", color: "#6b5118", lineHeight: 1.55, fontWeight: 700 }}>These materials are written for an Australian service context and are general information, not legal advice. They should be read together with the applicable consent wording shown in the Hub.</div>
        <nav aria-label="Policy sections" style={{ display: "flex", flexWrap: "wrap", gap: 8, marginTop: 18 }}>
          {[['privacy','Privacy Policy'],['ai-safety','AI & safety'],['community','Community Guidelines'],['data-requests','Data requests'],['complaints','Complaints'],['accessibility','Accessibility'],['age-safeguarding','Age & safeguarding'],['third-parties','Third parties']].map(([id, label]) => <button key={id} type="button" onClick={() => jump(id)} style={{ border: `1px solid ${T.line}`, borderRadius: 999, background: "#f7fbf7", color: T.greenDk, padding: "8px 11px", fontWeight: 800, fontSize: 12, cursor: "pointer" }}>{label}</button>)}
        </nav>
      </div>

      <div style={{ marginTop: 18, background: T.card, border: `1px solid ${T.line}`, borderRadius: 24, padding: "24px 20px", boxShadow: T.soft }}>
        <PolicySection id="privacy" title="Privacy Policy">
          <p>We collect information you choose to provide or create while using the Hub, including account and sign-in details, profile and age-band information, intake and program answers, journal entries, guide conversations, guide-memory notes and permissions, support messages, bug reports, feedback, appointment requests, optional screenshots, preferences, push-subscription details, and broad optional usage activity. You can leave optional fields blank.</p>
          <p>We use this information to provide the features you choose, keep your account working, personalise guide conversations when memory is enabled, respond to support requests, administer programs and appointments, protect members, troubleshoot, send requested notifications, and improve the service. We do not sell personal information or use it for advertising profiling.</p>
          <p>Guide chats, journal content, and guide memory are not used by The Resilience Hub to train or fine-tune our AI guides. Content may still be processed by the providers described in the AI and third-party sections so the requested feature can operate. Authorised staff may access submissions you deliberately send to the human team. Information may also be disclosed where required by law or reasonably necessary to respond to an immediate serious safety risk.</p>
          <p>Supabase provides account and database services, Vercel provides hosting, and Google AI Studio, Anthropic, Fish Audio, Google Cloud Text-to-Speech, authentication services, push-notification infrastructure, and other limited service providers may process information needed for the feature you use. Access controls, HTTPS, encrypted storage and backups are used where configured, but no software can guarantee absolute security.</p>
          <p>We retain information for as long as reasonably needed for the purposes above, legal obligations, safety, dispute resolution, and secure operations. Deleted information may remain in backups, disaster-recovery systems, device backups, or third-party systems for a limited period, currently described in the in-app notice as up to 31 days for routine backup expiry. This does not promise that every provider has the same retention period.</p>
          <p>This notice is intended to explain the Hub’s handling practices consistently with the <em>Privacy Act 1988</em> (Cth) and the Australian Privacy Principles where they apply. See the <a href="https://www.oaic.gov.au/privacy/australian-privacy-principles" target="_blank" rel="noreferrer" style={linkStyle}>OAIC Australian Privacy Principles</a>.</p>
        </PolicySection>

        <PolicySection id="ai-safety" title="AI and safety disclosure">
          <p>The guides, including Rex, Nicolas, Carlos, Mick and Lila, are AI systems, not human beings. They can be wrong, incomplete, biased, out of date, or unsuitable for your circumstances. Carlos is an AI guide inspired by a real psychologist; he is not providing therapy, diagnosis or treatment.</p>
          <p>The Hub is a support and wellbeing tool, not an emergency service, medical service, crisis-response service, legal service, or financial-advice service. Do not rely on an AI response for an urgent or safety-critical decision. If there is immediate danger, call <strong>000</strong> or go to the nearest emergency department. In Australia, you can also contact Lifeline on <strong>13 11 14</strong> or Suicide Call Back Service on <strong>1300 659 467</strong>.</p>
          <p>For a reply, relevant text and limited conversation context may be sent through the Hub server to Google AI Studio or, if needed, Anthropic’s Claude API. Requested voice playback may send guide text to Fish Audio or Google Cloud Text-to-Speech. Do not enter passwords, payment details, private keys, or information you are not comfortable sending to an AI or speech provider.</p>
        </PolicySection>

        <PolicySection id="community" title="Community Guidelines — Campfire and shared spaces">
          <p>Campfire is peer connection, not counselling or emergency care. Use a nickname if you prefer, share only what you are comfortable making visible to other members, and assume that other people may remember or record what they see. Do not share another person’s identity, messages, image, voice, or story outside the space.</p>
          <p>Be respectful and do not threaten, harass, bully, exploit, discriminate against, sexualise, groom, dox, stalk, impersonate, scam, or target another member. Do not post instructions for self-harm, violence, criminal activity, or dangerous substance use. Do not upload unlawful, hateful, malicious, or privacy-invasive material, and do not pressure anyone to reveal personal information or move to a private channel.</p>
          <p>If something feels unsafe, use the in-app report option where available, leave the space, and contact support. Reports may be reviewed by authorised staff, kept confidential as far as practical, and acted on by removing content, restricting access, or suspending an account. Immediate danger should be reported to 000, not only to the Hub. We may preserve or disclose information where required by law or needed to address a serious safety risk.</p>
        </PolicySection>

        <PolicySection id="data-requests" title="Account deletion and data requests">
          <p><strong>Delete:</strong> Use Profile → reset/clear app data to start the available in-app deletion flow. The Hub attempts to remove account-linked rows, support records linked to the account, progress, push subscriptions, local cached data, Journal PIN metadata, and associated screenshot objects. Sign out on shared devices after deletion.</p>
          <p><strong>Access or export:</strong> Ask for a copy of personal information held about you by contacting <a href="mailto:juan@resiliencehubnsw.com.au" style={linkStyle}>juan@resiliencehubnsw.com.au</a>. We may need to verify identity and may provide information in stages or explain a lawful exception. We do not promise an instant or fully automated export.</p>
          <p><strong>Correct:</strong> Update editable profile information in the app, or contact the same address for information that cannot be edited. Tell us what is inaccurate and what the corrected information should be.</p>
          <p>Do not send passwords, Journal PINs, recovery keys, private encryption keys, or urgent crisis disclosures by email. For privacy assistance, include your account email and a clear description of the request, but only the minimum sensitive information needed.</p>
        </PolicySection>

        <PolicySection id="complaints" title="Complaints, privacy contact and data breaches">
          <p>For a service complaint, safety concern, accessibility issue, privacy question, or suspected breach, contact <a href="mailto:juan@resiliencehubnsw.com.au" style={linkStyle}>juan@resiliencehubnsw.com.au</a>. We will acknowledge the issue, investigate proportionately, ask for clarification where needed, and explain the outcome or next step. Do not use this channel for emergencies.</p>
          <p>For an Australian privacy complaint, the usual pathway is to complain to the organisation first. If you do not receive a response within 30 days or are unhappy with the response, you may complain in writing to the <a href="https://www.oaic.gov.au/privacy/privacy-complaints/lodge-a-privacy-complaint-with-us" target="_blank" rel="noreferrer" style={linkStyle}>Office of the Australian Information Commissioner</a>. If a covered data breach is likely to result in serious harm, the Notifiable Data Breaches scheme may require notification to affected people and the OAIC.</p>
          <p>Nothing in these materials removes rights or remedies that cannot lawfully be excluded under the Australian Consumer Law or other applicable law.</p>
        </PolicySection>

        <PolicySection id="accessibility" title="Accessibility statement">
          <p>We aim to make the Hub usable for people with different access needs. Current settings include adjustable text size, reduced motion, voice playback, speech-language selection, a keyboard-friendly settings and menu flow, captions or text alternatives where supplied with media, and simple plain-English content. Support and crisis information is provided in text as well as through controls where practical.</p>
          <p>Accessibility is ongoing work. If a screen, control, colour, audio feature, language, form, or community function creates a barrier, contact <a href="mailto:juan@resiliencehubnsw.com.au" style={linkStyle}>juan@resiliencehubnsw.com.au</a> and tell us what you were trying to do and what would help. We will consider reasonable adjustments and provide an alternative way to access important information where practical.</p>
        </PolicySection>

        <PolicySection id="age-safeguarding" title="Age and safeguarding policy">
          <p>The Hub is currently designed for people aged <strong>16 and over</strong>. The onboarding age bands begin at 16, and the Hub does not knowingly invite children under 16 to create or keep an account. If we learn that an account belongs to someone under 16, we may restrict or close it and delete information that we are not permitted to retain, subject to safety, legal, and record-keeping requirements.</p>
          <p>People aged 16 or 17 should involve a parent, carer, trusted adult, or professional where appropriate. The Privacy Act protects personal information regardless of age, and consent depends on a person’s capacity rather than a single universal age. We will consider the person’s understanding and circumstances and may seek a parent or guardian’s involvement when appropriate.</p>
          <p>Campfire is moderated through reporting and access controls, but it cannot be guaranteed safe or confidential. We do not knowingly permit sexual exploitation, grooming, abuse, threats, or targeted harassment. Report concerns in the app; for immediate danger call 000. The applicability of Australia’s under-16 social-media rules depends on how a service is legally classified and its features, so that classification should be reviewed before any public launch or material feature change.</p>
        </PolicySection>

        <PolicySection id="third-parties" title="Third-party and commercial disclosures">
          <p>The Hub may link to or embed YouTube videos, Amazon book listings, Shopify merchandise, clinicians, appointment or booking services, crisis organisations, community organisations, and other external providers. Those providers control their own availability, prices, eligibility, terms, privacy practices, cookies, and data retention. Review their current information before using them.</p>
          <p>A link or listing is not automatically an endorsement, clinical referral, guarantee, or partnership. Purchases and bookings happen with the external provider. The Hub may receive information you deliberately submit through an appointment, program, or support flow, and authorised staff or clinicians may access it for the stated purpose. Check the separate consent wording shown on the relevant form.</p>
        </PolicySection>

        <div style={{ borderTop: `1px solid ${T.line}`, paddingTop: 18, color: T.sub, fontSize: 12.5, lineHeight: 1.55 }}>Last updated: 1 December 2026. <a href="/" style={linkStyle}>Return to the Hub</a>. Also see the in-app <TermsLink /> and <PrivacyLink /> notices.</div>
      </div>
    </main>
  </div>;
}

function PolicyHubLink({ variant = "menu" }) {
  if (variant === "inline") return <a href="/privacy" style={{ color: T.greenDk, fontWeight: 800, textDecoration: "underline" }}>full Policies &amp; safety page</a>;
  return <a href="/privacy" style={{ width: "100%", boxSizing: "border-box", background: T.card, borderRadius: 16, padding: 15, boxShadow: T.soft, border: "none", textDecoration: "none", cursor: "pointer", display: "flex", alignItems: "center", gap: 12, textAlign: "left", color: T.ink }}><div style={{ width: 38, height: 38, borderRadius: 12, background: "#eef7ef", display: "grid", placeItems: "center", flexShrink: 0 }}><BookOpen size={18} color={T.greenDk} /></div><div style={{ flex: 1 }}><div style={{ fontWeight: 700, fontSize: 15 }}>Policies &amp; safety</div><div style={{ fontSize: 12.5, color: T.sub }}>Shareable privacy, safety, community and support information</div></div><ChevronRight size={20} color={T.sub} /></a>;
}

/* ---------- privacy notice (link + modal, drops in anywhere) ---------- */
function PrivacyLink({ style, variant }) {
  const [open, setOpen] = useState(false);
  const section = (title, children) => (
    <div style={{ marginBottom: 14 }}>
      <div style={{ fontWeight: 800, fontSize: 14, marginBottom: 4, color: T.greenDk }}>{title}</div>
      <div style={{ fontSize: 13.5, color: T.ink, lineHeight: 1.55 }}>{children}</div>
    </div>
  );
  return (
    <>
      {variant === "menu" ? (
        <button onClick={() => setOpen(true)} style={{ width: "100%", background: T.card, borderRadius: 16, padding: 15,
          boxShadow: T.soft, border: "none", cursor: "pointer", display: "flex", alignItems: "center", gap: 12, textAlign: "left" }}>
          <div style={{ width: 38, height: 38, borderRadius: 12, background: "#eef4fb", display: "grid", placeItems: "center", flexShrink: 0 }}>
            <Shield size={18} color="#3b7fca" />
          </div>
          <div style={{ flex: 1 }}>
            <div style={{ fontWeight: 700, fontSize: 15 }}>Privacy & security</div>
            <div style={{ fontSize: 12.5, color: T.sub }}>How your information is accessed, protected and used</div>
          </div>
          <ChevronRight size={20} color={T.sub} />
        </button>
      ) : (
        <button onClick={() => setOpen(true)} style={{ background: "none", border: "none", color: T.green,
          cursor: "pointer", fontSize: 12.5, fontWeight: 600, textDecoration: "underline", padding: 0, ...(style || {}) }}>
          Privacy & security
        </button>
      )}
      {open && (
        <div style={{ position: "fixed", inset: 0, zIndex: 120, background: "rgba(44,42,51,0.45)",
          display: "flex", alignItems: "center", justifyContent: "center", padding: 18 }}>
          <div className="rh-in" style={{ width: "100%", maxWidth: 440, maxHeight: "88vh", overflowY: "auto",
            background: T.card, borderRadius: 22, boxShadow: T.lift, position: "relative", padding: "22px 20px" }}>
            <button onClick={() => setOpen(false)} aria-label="Close"
              style={{ position: "absolute", top: 12, right: 12, width: 38, height: 38, borderRadius: "50%",
                border: "none", background: "#f3eef7", color: T.ink, cursor: "pointer", display: "grid", placeItems: "center" }}>
              <X size={19} />
            </button>
            <h2 style={{ fontSize: 20, margin: "0 0 5px", paddingRight: 30 }}>Privacy & security</h2>
            <p style={{ fontSize: 12.5, color: T.sub, margin: "0 0 16px", lineHeight: 1.45 }}>Plain-English notice · Updated 19 December 2026</p>
            <div style={{ background: "#fff4d6", border: "1px solid #f0d493", borderRadius: 15, padding: 13, marginBottom: 16, color: "#6b5118", fontSize: 13.5, lineHeight: 1.5, fontWeight: 700 }}>
              Important: no software can honestly promise absolute security. We use multiple protection layers, but please choose carefully what you share. The Hub is not an emergency, medical, or crisis-response service.
            </div>
            {section("What you may choose to put into the Hub", <>Depending on the features you use, this may include your account email and sign-in provider; profile details; intake answers and recovery-plan information; plan and game progress; journal entries and fleeting thoughts; AI-guide conversations and private memory notes; explicitly shared guide-memory notes and sharing permissions; messages to the real Juan or support team; bug reports, feedback, appointment requests, optional screenshots, and app preferences. Optional information can be left blank.</>)}
            {section("Guide memory and sharing", <>Each guide's long-term notes are private to that guide by default. You can share a specific note once with another guide, or give a particular guide ongoing permission to use relevant notes from another guide. You can also turn on a global guide-sharing permission under “What the guides remember” so every guide can use saved memory notes from every other guide; while enabled, that global setting overrides individual note permissions, and turning it off restores them. You can revoke ongoing permission, remove shared notes, turn guide memory off, or clear all guide memory at any time. Older notes created before this separation are quarantined until you choose where they belong; they are not automatically shown to any guide. Chat histories remain stored separately for each guide, and a guide is not given another guide's full conversation.</>)}
            {section("How account data is protected", <>The app now uses your authenticated account, Supabase access controls, HTTPS, encrypted database storage, and encrypted backups to protect account data. The former client-side privacy vault is being retired because a browser-data clear or lost device metadata could make encrypted records unrecoverable. We do not use your Journal PIN as an encryption key. Authorised service operations may technically access account data when needed to operate, support, secure, or maintain the service.</>)}
            <div style={{ background: "#fff0ef", border: "1px solid #efc2bd", borderRadius: 15, padding: 13, marginBottom: 14, color: "#7d302b", fontSize: 13.5, lineHeight: 1.5, fontWeight: 700 }}>
              Your Journal PIN is a privacy lock for the Journal, not an account password or encryption key. You choose a recovery question and answer when setting it up. The PIN and recovery answer are stored as one-way hashes. Keep your account login secure and choose a recovery answer that others cannot guess.
            </div>
            {section("Support messages and reports", <>Messages to the real Juan, bug reports, feedback, appointment requests, and optional screenshots are sent only when you choose those features. They are protected by authenticated access and database/storage controls and are available to authorised Resilience Hub staff so they can respond or provide support. These submissions are not user-only encrypted. Other members cannot read them. Screenshots are optional and may contain sensitive details, so crop or hide anything unnecessary.</>)}
            {section("AI and voice services", <>When you ask an AI guide to reply, the relevant content is sent through our server to Google AI Studio; if that service is unavailable, the request may instead go to Anthropic’s Claude API (see below). The Resilience Hub does <strong>not</strong> use your chats, journal content, or guide memory to train or fine-tune our AI guides. Optional Emotion-aware support is off by default and can be enabled or disabled in Settings. If enabled, the same AI provider processes your written messages and relevant conversation context to help the guide respond with tentative emotional reflection. Inferences can be wrong and are not diagnoses. The Hub does not create or save separate emotion scores or labels, but guide replies and your messages remain in chat history under the usual controls, and AI providers process them under their own terms and retention practices. This feature does not analyse audio or voice tone. If you use microphone dictation, the browser turns speech into text; only the resulting transcript is used as chat text, not your voice tone. When voice playback is requested, reply text may be sent through Fish Audio for Nicolas/Juan and Carlos, or Google Cloud Text-to-Speech for Mick and Lila, with browser speech as a fallback. Do not enter information you are not comfortable sending to an AI or speech service.</>)}
            {section("Anthropic / Claude fallback", <>If Google AI Studio is unavailable, the Hub may send the relevant guide-chat or journal-unpacking request through our server to Anthropic’s Claude API. This can include what you write, relevant conversation context, and the instructions needed to generate the reply. Under Anthropic’s standard commercial API policy, inputs and outputs are automatically deleted from Anthropic’s backend within 30 days. Anthropic says commercial API inputs and outputs are not used to train its models by default. Exceptions may apply where data is needed to enforce its Usage Policy, investigate misuse or harm, comply with law, or where you explicitly provide feedback or permission. Anthropic may retain flagged content for up to 2 years and associated trust-and-safety classification scores for up to 7 years. The Resilience Hub does not send Anthropic feedback reports on your behalf. Do not enter information you are not comfortable sending to an AI provider.</>)}
            {section("Fish Audio voice processing", <>For Nicolas/Juan and Carlos voice playback, the text of the guide reply may be sent through our server to Fish Audio to create audio. Fish Audio’s privacy policy says it may retain personal data and content for as long as necessary to provide, maintain, improve, secure, and develop its services, and may retain information longer where required or permitted by law. Fish Audio’s policy also describes using information to improve its services, so we cannot promise that voice text is deleted immediately after playback or that it is never used for service improvement. The Hub does not send your journal or chat to Fish Audio unless you request voice playback for that reply. Do not use voice playback for information you are not comfortable sharing with Fish Audio.</>)}
            {section("Account, sign-in and notifications", <>The app uses Supabase authentication and database services. Email/password and Google sign-in may be available. “Stay logged in” controls session persistence; disable it on shared devices. The optional Journal PIN is separate from your account login and can be changed or removed in Settings using your PIN or recovery answer. Do not reuse your account password as your recovery answer. Push notification bodies are kept generic and should not contain journal text, message content, or crisis disclosures.</>)}
            {section("Usage information and live activity", <>If you leave anonymous usage tracking switched on, we record app session times and broad sections such as Program, Journal, Resources, Guides, Toolkit, or Home to help improve support and service coverage. Authorised administrators may see the live active count, display name, last seen time, current broad section, session duration, daily/weekly/monthly totals, and aggregate peak usage periods. This never includes journal entries, notes, guide messages, uploads, what you type, location, IP profiling, or advertising data. No other member can see your activity, and this information is never sold or shared externally. You can turn tracking off at any time in Settings.</>)}
            {section("Who may access information", <>Authorised Resilience Hub staff may access support submissions that you deliberately send. Supabase, Vercel, Google AI Studio, Fish Audio, Google Cloud Text-to-Speech, authentication providers, push-notification infrastructure, and other service providers may process limited information needed to provide the app. We do not sell personal information or use it for advertising profiling. We may disclose information where required by law or needed to respond to an immediate safety risk.</>)}
            {section("Deletion and retention", <>You can clear your app data from your Profile. The app attempts to remove account rows, support rows linked to your account, game progress, push subscriptions, local cached data, Journal PIN metadata, and associated screenshot objects. Deleted data may remain in provider backups, point-in-time recovery, disaster-recovery systems, device backups, or third-party provider systems for up to <strong>31 days</strong> before those backup copies are routinely overwritten or expire.</>)}
            {section("Your choices and questions", <>You can change optional profile details, manage guide memory, control voice and notification preferences, manage your Journal PIN, clear app data, sign out, and contact the team about privacy or deletion requests. Never send a privacy passphrase, recovery key, private encryption key, or service secret to support. For urgent danger, call 000 or use Safety First.</>)}
            <div style={{ marginTop: 14 }}><Btn onClick={() => setOpen(false)}>Close</Btn></div>
          </div>
        </div>
      )}
    </>
  );
}

/* ---------- terms of service (link + modal, drops in anywhere) ---------- */
function TermsLink({ style, variant }) {
  const [open, setOpen] = useState(false);
  const section = (title, children) => (
    <div style={{ marginBottom: 14 }}>
      <div style={{ fontWeight: 800, fontSize: 14, marginBottom: 4, color: T.greenDk }}>{title}</div>
      <div style={{ fontSize: 13.5, color: T.ink, lineHeight: 1.55 }}>{children}</div>
    </div>
  );
  return (
    <>
      {variant === "menu" ? (
        <button onClick={() => setOpen(true)} style={{ width: "100%", background: T.card, borderRadius: 16, padding: 15,
          boxShadow: T.soft, border: "none", cursor: "pointer", display: "flex", alignItems: "center", gap: 12, textAlign: "left" }}>
          <div style={{ width: 38, height: 38, borderRadius: 12, background: "#f4efe5", display: "grid", placeItems: "center", flexShrink: 0 }}>
            <FileText size={18} color="#8a6a3f" />
          </div>
          <div style={{ flex: 1 }}>
            <div style={{ fontWeight: 700, fontSize: 15 }}>Terms of Service</div>
            <div style={{ fontSize: 12.5, color: T.sub }}>The rules and limits for using the Hub</div>
          </div>
          <ChevronRight size={20} color={T.sub} />
        </button>
      ) : (
        <button onClick={() => setOpen(true)} style={{ background: "none", border: "none", color: T.green,
          cursor: "pointer", fontSize: 12.5, fontWeight: 600, textDecoration: "underline", padding: 0, ...(style || {}) }}>
          Terms of Service
        </button>
      )}
      {open && (
        <div style={{ position: "fixed", inset: 0, zIndex: 120, background: "rgba(44,42,51,0.45)",
          display: "flex", alignItems: "center", justifyContent: "center", padding: 18 }}>
          <div className="rh-in" style={{ width: "100%", maxWidth: 460, maxHeight: "88vh", overflowY: "auto",
            background: T.card, borderRadius: 22, boxShadow: T.lift, position: "relative", padding: "22px 20px" }}>
            <button onClick={() => setOpen(false)} aria-label="Close" style={{ position: "absolute", top: 12, right: 12, width: 38, height: 38, borderRadius: "50%",
              border: "none", background: "#f3eef7", color: T.ink, cursor: "pointer", display: "grid", placeItems: "center" }}>
              <X size={19} />
            </button>
            <h2 style={{ fontSize: 20, margin: "0 0 5px", paddingRight: 30 }}>Terms of Service</h2>
            <p style={{ fontSize: 12.5, color: T.sub, margin: "0 0 16px", lineHeight: 1.45 }}>The Resilience Hub · Effective 1 December 2026</p>
            <div style={{ background: "#fff4d6", border: "1px solid #f0d493", borderRadius: 15, padding: 13, marginBottom: 16, color: "#6b5118", fontSize: 13.5, lineHeight: 1.5, fontWeight: 700 }}>
              Please read these terms before using the Hub. The Hub is a wellbeing and support tool — not an emergency, medical, psychological, legal, or financial advice service.
            </div>
            {section("1. Agreement and eligibility", <>By accessing or using The Resilience Hub, you agree to these Terms of Service and our Privacy & security notice. If you do not agree, please do not use the Hub. You must be able to enter a binding agreement where you live. If you are using the Hub for someone else, you confirm that you are authorised to do so.</>)}
            {section("2. What the Hub provides", <>The Hub offers AI-guided conversations, wellbeing tools, a private journal, an optional personalised plan, games, resources, notifications, community spaces, support messages, and information about the Resilience & Recovery Program. Some features require an account; some may be available in guest or testing mode. Features may change, be unavailable, or be withdrawn.</>)}
            {section("3. Safety and professional limits", <>AI guides are not people and do not provide diagnosis, treatment, therapy, crisis intervention, medical care, or guaranteed accurate advice. Do not rely on the Hub for an urgent or safety-critical decision. If you may act on thoughts of harming yourself or someone else, are in immediate danger, or need urgent medical help, call 000 or contact an appropriate emergency or crisis service. Information about third-party services, clinicians, books, videos, and organisations is for general information and is not an endorsement or a substitute for professional advice.</>)}
            {section("4. AI-generated content", <>AI responses can be incomplete, incorrect, outdated, biased, or unsuitable for your circumstances. You are responsible for deciding what to do with them and for checking important information with a qualified professional or official source. Do not submit passwords, payment details, private keys, highly identifying information, or anything you would not want processed by the AI and voice providers described in the Privacy & security notice.</>)}
            {section("5. Accounts and security", <>You are responsible for the accuracy of information you provide and for keeping your account credentials, recovery answers, and devices secure. Do not share your account or impersonate another person. You must promptly tell us if you believe your account has been accessed without permission. We may limit or suspend access where reasonably necessary to protect people, the Hub, or other users.</>)}
            {section("6. Your content and respectful use", <>You retain your rights in content you submit. You give the Hub the limited permission needed to host, store, transmit, display, moderate, support, and technically process that content to provide the features you choose. Do not use the Hub to threaten, harass, exploit, deceive, dox, stalk, impersonate, or endanger anyone; upload unlawful or malicious material; infringe another person's rights; attempt to bypass access controls; scrape or disrupt the service; or use community spaces to solicit or share unsafe content. You are responsible for what you submit and share.</>)}
            {section("7. Community spaces and messages", <>Campfire and other community features may connect you with other members. Do not assume that anything shared with another member is confidential, and do not share another person's identity or content outside the space. Support, bug, feedback, appointment, and program submissions may be read by authorised Resilience Hub staff for the purpose you choose and may be retained as described in the Privacy & security notice.</>)}
            {section("8. Program, appointments, and external services", <>Submitting an intake or appointment request does not guarantee acceptance, an appointment, a place in a program, or a particular outcome. Separate forms, consent documents, clinicians, service providers, shops, media platforms, and linked websites may have their own terms, prices, eligibility rules, privacy practices, and availability. You use those services at your own discretion and subject to their terms.</>)}
            {section("9. Notifications and communications", <>If you enable push notifications or contact features, you consent to receiving service-related messages such as updates, replies, reminders, and safety or account notices. Delivery depends on your device, network, browser, and third-party providers. Do not put sensitive content in notification settings or messages intended for a shared or unlocked device.</>)}
            {section("10. Intellectual property", <>The Hub, its software, design, branding, text, illustrations, guides, audio, and other materials are owned by or licensed to The Resilience Hub and are protected by applicable law. We give you a limited, personal, non-exclusive, non-transferable permission to use the Hub for its intended purpose. You may not copy, sell, repackage, reverse engineer, or commercially exploit the Hub or its materials except where the law permits.</>)}
            {section("11. Availability, changes, and termination", <>We may update these terms and the Hub from time to time. The updated version will be posted in the Hub with a new effective date. We may pause, restrict, or end features or access, including for misuse, security, legal, or operational reasons. You may stop using the Hub and request deletion as described in the Privacy & security notice. Provisions that should reasonably continue after termination will continue.</>)}
            {section("12. Disclaimers and liability", <>To the maximum extent permitted by law, the Hub is provided on an “as is” and “as available” basis, without a promise that it will be uninterrupted, secure, error-free, or suitable for every purpose. To the maximum extent permitted by law, The Resilience Hub and its operators are not liable for indirect, incidental, special, consequential, or reliance losses arising from use of the Hub or third-party services. Nothing in these terms excludes, restricts, or modifies a right or remedy that cannot lawfully be excluded under the Australian Consumer Law or other applicable law.</>)}
            {section("13. Australian law", <>These terms are governed by the laws of New South Wales, Australia. The courts of New South Wales have non-exclusive jurisdiction, subject to any mandatory rights you have under applicable consumer or privacy law.</>)}
            {section("14. Contact", <>Questions, accessibility requests, privacy questions, and requests about these terms can be sent to <a href="mailto:juan@resiliencehubnsw.com.au" style={{ color: T.greenDk, fontWeight: 800 }}>juan@resiliencehubnsw.com.au</a>. Please do not email passwords, recovery keys, private encryption keys, or urgent crisis disclosures.</>)}
            <div style={{ marginTop: 14 }}><Btn onClick={() => setOpen(false)}>Close</Btn></div>
          </div>
        </div>
      )}
    </>
  );
}

function PrivacyVaultGate({ status, onCreate, onUnlock, onStartFreshVault, deviceUnlockEnabled = false, onSetDeviceUnlock }) {
  const [mode, setMode] = useState(status === "needs_setup" ? "create" : "unlock");
  const [passphrase, setPassphrase] = useState("");
  const [confirm, setConfirm] = useState("");
  const [recoveryMode, setRecoveryMode] = useState(false);
  const [showSecret, setShowSecret] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [recovery, setRecovery] = useState("");
  const [keepDeviceUnlocked, setKeepDeviceUnlocked] = useState(deviceUnlockEnabled);
  const [confirmFreshVault, setConfirmFreshVault] = useState(false);
  const [freshVaultText, setFreshVaultText] = useState("");
  const [freshVaultBusy, setFreshVaultBusy] = useState(false);
  useEffect(() => { if (status === "needs_setup") setMode("create"); }, [status]);
  const submit = async () => {
    setError("");
    if (mode === "create" && passphrase !== confirm) { setError("The passphrases do not match."); return; }
    setBusy(true);
    try {
      if (mode === "create") setRecovery(await onCreate(passphrase));
      else await onUnlock(passphrase, recoveryMode);
      if (keepDeviceUnlocked) await onSetDeviceUnlock?.(true);
    } catch (e) { setError(e?.message || "We couldn't open your private vault."); }
    finally { setBusy(false); }
  };
  if (status === "account_vault_missing" || status === "account_vault_unavailable") return (
    <div className="rh-in" style={{ paddingTop: 42 }}>
      <div style={{ background: "linear-gradient(145deg,#fff4ea,#ffffff)", border: "1px solid #f0d2b4", borderRadius: 28, padding: 24, boxShadow: T.lift }}>
        <div style={{ width: 58, height: 58, borderRadius: 20, background: "#f8dfc7", display: "grid", placeItems: "center", marginBottom: 16 }}><Shield size={28} color="#8b552a" /></div>
        <h1 style={{ margin: "0 0 10px", fontSize: 24, color: T.ink }}>Your existing vault is protected</h1>
        <p style={{ color: T.sub, lineHeight: 1.6, marginTop: 0 }}>
          This account already has a private vault, or we could not safely verify its vault record just now. We will not create a new vault here, because that could make the existing encrypted data appear to disappear.
        </p>
        {status === "account_vault_missing" ? (
          <>
            <p style={{ color: "#7d4b2a", lineHeight: 1.55, fontWeight: 700 }}>The account has encrypted data but no usable vault metadata. We will not create a replacement silently.</p>
            <button onClick={() => setConfirmFreshVault((v) => !v)} style={{ width: "100%", marginTop: 10, border: 0, borderRadius: 14, padding: "13px 16px", background: T.greenDk, color: "#fff", fontWeight: 800, cursor: "pointer" }}>{confirmFreshVault ? "Hide fresh-vault option" : "I have checked recovery options"}</button>
            {confirmFreshVault && <div style={{ marginTop: 12, background: "#fff0ef", border: "1px solid #e5b8b3", borderRadius: 14, padding: 13 }}>
              <p style={{ color: "#8d3f38", lineHeight: 1.5, fontWeight: 700, margin: "0 0 10px" }}>Starting a new vault permanently abandons the existing encrypted data. This cannot be undone. Only continue if the old data is not needed or all recovery options have been checked.</p>
              <input value={freshVaultText} onChange={(e) => setFreshVaultText(e.target.value)} placeholder="Type START NEW VAULT" aria-label="Type START NEW VAULT to confirm" style={{ ...inputStyle, width: "100%", boxSizing: "border-box", marginBottom: 9 }} />
              <button disabled={freshVaultBusy || freshVaultText !== "START NEW VAULT"} onClick={async () => { setFreshVaultBusy(true); setError(""); try { await onStartFreshVault?.(); } catch (e) { setError(e?.message || "We couldn't start a new vault."); } finally { setFreshVaultBusy(false); } }} style={{ width: "100%", border: 0, borderRadius: 14, padding: "13px 16px", background: "#8d3f38", color: "#fff", fontWeight: 800, cursor: freshVaultBusy ? "default" : "pointer", opacity: freshVaultBusy || freshVaultText !== "START NEW VAULT" ? .55 : 1 }}>{freshVaultBusy ? "Resetting…" : "Start a new empty vault"}</button>
            </div>}
          </>
        ) : (
          <p style={{ color: "#7d4b2a", lineHeight: 1.55, fontWeight: 700 }}>Please check your connection and try again. Your passphrase has not been changed, and no new vault was created.</p>
        )}
        {status !== "account_vault_missing" && <button onClick={() => window.location.reload()} style={{ width: "100%", marginTop: 8, border: 0, borderRadius: 14, padding: "13px 16px", background: T.greenDk, color: "#fff", fontWeight: 800, cursor: "pointer" }}>Check again</button>}
      </div>
    </div>
  );
  if (recovery) return (
    <div className="rh-in" style={{ paddingTop: 42 }}>
      <div style={{ background: "linear-gradient(145deg,#fff5de,#ffffff)", border: `1px solid ${T.line}`, borderRadius: 28, padding: 24, boxShadow: T.lift }}>
        <div style={{ width: 58, height: 58, borderRadius: 20, background: "#f4d28e", display: "grid", placeItems: "center", marginBottom: 16 }}><Shield size={28} color="#7a5a18" /></div>
        <h1 style={{ margin: "0 0 10px", fontSize: 24, color: T.ink }}>Save your recovery key</h1>
        <p style={{ color: T.sub, lineHeight: 1.6, marginTop: 0 }}>This is the only time we show it. Store it somewhere safe, separate from your passphrase.</p>
        <div style={{ background: "#fff", border: "1px dashed #c7a85f", borderRadius: 16, padding: 16, fontFamily: "ui-monospace, SFMono-Regular, monospace", letterSpacing: 1, wordBreak: "break-all", color: T.ink }}>{recovery}</div>
        <p style={{ color: "#8b4f2f", fontWeight: 800, lineHeight: 1.5 }}>If you lose your privacy passphrase and this recovery key, your encrypted personal data cannot be recovered. The Resilience Hub team cannot unlock it for you.</p>
        <button onClick={() => { navigator.clipboard?.writeText(recovery).catch(() => {}); setRecovery(""); }} style={{ width: "100%", marginTop: 8, border: 0, borderRadius: 14, padding: "13px 16px", background: T.greenDk, color: "#fff", fontWeight: 800 }}>I have saved my recovery key</button>
      </div>
    </div>
  );
  return (
    <div className="rh-in" style={{ paddingTop: 42 }}>
      <div style={{ background: "linear-gradient(145deg,#eef8f2,#ffffff)", border: `1px solid ${T.line}`, borderRadius: 28, padding: 24, boxShadow: T.soft }}>
        <div style={{ width: 58, height: 58, borderRadius: 20, background: "#d9efe3", display: "grid", placeItems: "center", marginBottom: 16 }}><Shield size={28} color={T.greenDk} /></div>
        <h1 style={{ margin: "0 0 10px", fontSize: 24, color: T.ink }}>{mode === "create" ? "Create your private vault" : "Unlock your private vault"}</h1>
        <p style={{ color: T.sub, lineHeight: 1.6, marginTop: 0 }}>{mode === "create" ? "Your journal, plans, profile, memories, and guide conversations will be encrypted on your device before they are saved." : "Your private data stays locked until you unlock it on this device."}</p>
        {mode === "create" && <div style={{ background: "#fff4d6", border: "1px solid #f0d493", borderRadius: 16, padding: 14, color: "#6b5118", fontWeight: 700, lineHeight: 1.5, margin: "14px 0" }}>Important: if you lose both your privacy passphrase and recovery key, your encrypted personal data cannot be recovered. Please do not use a passphrase you cannot remember.</div>}
        <label style={{ display: "block", fontWeight: 800, color: T.ink, marginTop: 14 }}>{recoveryMode ? "Recovery key" : "Privacy passphrase"}</label>
        <div style={{ position: "relative", marginTop: 7 }}>
          <input value={passphrase} onChange={(e) => setPassphrase(e.target.value)} type={showSecret ? "text" : "password"} autoComplete={recoveryMode ? "off" : mode === "create" ? "new-password" : "current-password"} placeholder={recoveryMode ? "Enter your recovery key" : "At least 12 characters"} style={{ width: "100%", border: `1px solid ${T.line}`, borderRadius: 14, padding: "13px 48px 13px 14px", fontSize: 16, boxSizing: "border-box" }} />
          <button type="button" onClick={() => setShowSecret((v) => !v)} aria-label={showSecret ? "Hide private key" : "Show private key"} title={showSecret ? "Hide private key" : "Show private key"} style={{ position: "absolute", right: 6, top: "50%", transform: "translateY(-50%)", background: "none", border: "none", cursor: "pointer", color: T.sub, padding: 8, display: "grid", placeItems: "center" }}>{showSecret ? <EyeOff size={18} /> : <Eye size={18} />}</button>
        </div>
        {mode === "create" && <><label style={{ display: "block", fontWeight: 800, color: T.ink, marginTop: 14 }}>Confirm passphrase</label><div style={{ position: "relative", marginTop: 7 }}><input value={confirm} onChange={(e) => setConfirm(e.target.value)} type={showConfirm ? "text" : "password"} autoComplete="new-password" style={{ width: "100%", border: `1px solid ${T.line}`, borderRadius: 14, padding: "13px 48px 13px 14px", fontSize: 16, boxSizing: "border-box" }} /><button type="button" onClick={() => setShowConfirm((v) => !v)} aria-label={showConfirm ? "Hide confirmation passphrase" : "Show confirmation passphrase"} title={showConfirm ? "Hide confirmation passphrase" : "Show confirmation passphrase"} style={{ position: "absolute", right: 6, top: "50%", transform: "translateY(-50%)", background: "none", border: "none", cursor: "pointer", color: T.sub, padding: 8, display: "grid", placeItems: "center" }}>{showConfirm ? <EyeOff size={18} /> : <Eye size={18} />}</button></div></>}
        {error && <div style={{ color: "#9a3d3d", background: "#fff0ef", borderRadius: 12, padding: 12, marginTop: 14, fontWeight: 700 }}>{error}</div>}
        <label style={{ display: "flex", alignItems: "flex-start", gap: 9, marginTop: 16, color: T.ink, fontSize: 13, lineHeight: 1.4, cursor: "pointer" }}>
          <input type="checkbox" checked={keepDeviceUnlocked} onChange={(e) => setKeepDeviceUnlocked(e.target.checked)} style={{ width: 18, height: 18, marginTop: 1, accentColor: T.green, flexShrink: 0 }} />
          <span><strong>Keep my vault unlocked on this device</strong><br /><span style={{ color: T.sub, fontSize: 12 }}>Optional convenience. Only use this on your personal device — anyone who can open this device may be able to access your private data.</span></span>
        </label>
        <button disabled={busy} onClick={submit} style={{ width: "100%", marginTop: 18, border: 0, borderRadius: 14, padding: "14px 16px", background: T.greenDk, color: "#fff", fontWeight: 800, opacity: busy ? .6 : 1 }}>{busy ? "Working…" : mode === "create" ? "Create private vault" : "Unlock private data"}</button>
        <div style={{ display: "flex", gap: 8, marginTop: 14, flexWrap: "wrap" }}>
          {mode === "create" ? <button onClick={() => { setMode("unlock"); setRecoveryMode(false); setError(""); }} style={{ border: 0, background: "transparent", color: T.blueDk, fontWeight: 800 }}>Already have a vault? Unlock it</button> : status === "needs_setup" ? <button onClick={() => { setMode("create"); setRecoveryMode(false); setError(""); }} style={{ border: 0, background: "transparent", color: T.blueDk, fontWeight: 800 }}>Set up a new vault</button> : null}
          {mode === "unlock" && <button onClick={() => { setRecoveryMode((v) => !v); setPassphrase(""); setError(""); }} style={{ border: 0, background: "transparent", color: T.blueDk, fontWeight: 800 }}>{recoveryMode ? "Use privacy passphrase" : "Use recovery key"}</button>}
        </div>
      </div>
    </div>
  );
}

/* ---------- first-launch consent ---------- */
function Consent({ onAgree }) {
  const [ok, setOk] = useState(false);
  return (
    <>
      <Brand />
      <div style={{ paddingTop: 8 }}>
        <Portrait src={IMG.rex} name="Rex" size={128} tint="#dff5e4" />
        <div className="rh-in" style={{ background: T.card, borderRadius: 22, padding: 18, boxShadow: T.soft, margin: "18px 0" }}>
          <h2 style={{ margin: "0 0 10px", fontSize: 18 }}>Before we start</h2>
          <p style={{ margin: "0 0 12px", fontSize: 14.5, lineHeight: 1.5 }}>
            The Resilience Hub is here to walk alongside you — but it's a <strong>support tool</strong>, not a
            replacement for a doctor, psychologist, or emergency service. If you're ever in danger, call <strong>000</strong>.
          </p>
          <p style={{ margin: "0 0 14px", fontSize: 14.5, lineHeight: 1.5 }}>
            When you chat with a guide, or ask one to help unpack a journal entry, what you write is sent to a
            secure AI service so they can reply. When you're signed in, the guides remember your past conversations,
            and keep a few plain notes about you (like your name or what helps) so they feel familiar over time.
            Sensitive things — like anything about feeling unsafe — are never kept. You can see, edit, or clear these
            private notes, sharing permissions, and shared notes any time, or switch memory off, under "What the guides remember" in your profile.
          </p>
          <label style={{ display: "flex", gap: 10, alignItems: "flex-start", cursor: "pointer" }}>
            <input type="checkbox" checked={ok} onChange={(e) => setOk(e.target.checked)}
              style={{ width: 20, height: 20, marginTop: 1, accentColor: T.green, flexShrink: 0 }} />
            <span style={{ fontSize: 14, lineHeight: 1.45 }}>I understand, and I'm okay with this.</span>
          </label>
        </div>
        <Btn onClick={onAgree} disabled={!ok}>Continue</Btn>
        <div style={{ display: "flex", justifyContent: "center", alignItems: "center", gap: 7, marginTop: 12, fontSize: 12.5, color: T.sub }}>
          <LifeBuoy size={15} color={T.green} />
          <span>Need someone now? Lifeline 13 11 14 · Emergency 000</span>
        </div>
        <div style={{ textAlign: "center", marginTop: 10 }}>
          <PrivacyLink />
          <span style={{ color: T.sub, padding: "0 7px" }}>·</span>
          <TermsLink />
        </div>
        <Disclaimer />
      </div>
    </>
  );
}

/* ---------- welcome (Rex) ---------- */
/* ---------- Rex's intro sequence (new users, before onboarding) ---------- */
const REX_INTRO_LINES = [
  "Hey, I'm Rex — welcome to The Resilience Hub. I'm really glad you found your way here.",
  "This is a calm, private space to help you through whatever you're carrying.",
  "Some support, some tools, and a few guides in your corner. You never have to walk it alone.",
  "It's for anyone doing it tough and wanting a hand. No judgement, ever — whatever you're going through, you belong here.",
  "Your guides are here to listen to all of it. Yell, scream, cry, vent — tell them your deepest, darkest secrets or your proudest achievements.",
  "Whatever it is, they'll never judge you for it. They're only ever here to help you through it.",
  "Here's how it works: you can chat any time with our guides.",
  "Nicolas is your mate for anything at all. Carlos has calming tools for stress and low moments.",
  "Mick's great with practical life and housing. And Lila's there for family and relationships.",
  "Quick honest note: all of us guides are AI, not real people.",
  "Carlos here is an AI inspired by a real psychologist, Carlos Camacho — he offers supportive tools, not therapy or diagnosis.",
  "And if you'd ever like to do the in-person 8-week program with the real team, open the Resilience & Recovery Program and tap Message Juan or Call Juan there.",
  "There's also a toolkit for calming down, a journal to get things out of your head, and an 8-week program to work through at your own pace.",
  "And I'm always here on the home screen if you need pointing in the right direction.",
  "Tap the little person icon up the top of the home screen to open your profile.",
  "That's where you set your name, update your details, and see or switch off what the guides remember about you. You're always in control of that.",
  "Right next to it there's a settings icon — tap that to make the text bigger or smaller, anywhere in the app.",
  "You can choose your preferred speech language in Settings. Tap the Settings wheel, scroll down to Speech language, and select the language you prefer.",
  "If your native language is not on the list, you are welcome to request it through the Share feedback form in Settings. The human team will do their best to add it for you.",
  "Next, we'll ask you a few questions so the guides can get to know you a little.",
  "We'll also ask whether you'd like Carlos to put together a personalised 8-week plan for you.",
  "It's completely up to you — you can say not right now and still use the guides and the toolkit, and start a plan whenever you feel ready.",
  "Either way, you'll find all your guides — Nicolas, Carlos, Mick and Lila — together in the Your Guides section, ready to talk any time.",
  "Here's the important bit: the more open and detailed your answers, the better the guides can support you — and the more personalised your plan will be.",
  "Take your time — there are no wrong answers.",
  "Whenever you're ready, tap the button below and we'll make a start.",
];

/* ---------- do they want an 8-week plan? (after Rex's intro) ---------- */
function PlanChoice({ voiceOn, speechLang, onYes, onNo }) {
  const { speak, stop, speaking, prefetch } = useVoice(voiceOn);
  const line = "Before we go any further — would you like Carlos to put together a personalised 8-week plan for you? " +
    "If you would, I'll ask you a handful of questions so he can shape it around what you're dealing with. " +
    "If you'd rather just use the guides and the toolkit for now, that's completely fine — I'll only ask a couple of quick things, " +
    "and you can start a plan whenever you feel ready.";
  const spokenLine = spokenIntro("planChoice", line, speechLang);
  useEffect(() => {
    // Warm Juan’s first question while Rex’s plan-choice screen is open.
    if (voiceOn) prefetch(QUESTIONS[0].q, CHARS.juan);
    speak(spokenLine, CHARS.rex);
    return () => stop();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [speechLang, voiceOn]);
  return (
    <>
      <Brand />
      <div style={{ paddingTop: 8, textAlign: "center" }}>
        <Portrait src={IMG.rex} name="Rex" size={170} speaking={speaking} tint={CHARS.rex.tint} />
        <Bubble>{line}</Bubble>
        <div style={{ display: "flex", flexDirection: "column", gap: 12, maxWidth: 420, margin: "0 auto" }}>
          <button onClick={() => { stop(); QUESTIONS.forEach(({ q }) => prefetch(q, CHARS.juan)); onYes(); }}
            style={{ width: "100%", background: `linear-gradient(180deg, #3fb072, ${T.green})`, color: "#fff",
              border: "none", borderRadius: 16, padding: "15px", fontSize: 16.5, fontWeight: 800, cursor: "pointer",
              boxShadow: "0 10px 24px rgba(55,160,101,0.32)" }}>
            Yes, build my 8-week plan
          </button>
          <button onClick={() => { stop(); onNo(); }}
            style={{ width: "100%", background: "#fff", color: T.ink, border: `1px solid ${T.line}`, borderRadius: 16,
              padding: "15px", fontSize: 15.5, fontWeight: 700, cursor: "pointer", boxShadow: T.soft }}>
            Not right now — just the guides &amp; toolkit
          </button>
        </div>
        <p style={{ fontSize: 12, color: T.sub, marginTop: 14, lineHeight: 1.5 }}>
          You can start a plan any time from your 8-Week Plan page.
        </p>
      </div>
    </>
  );
}

function RexIntro({ voiceOn, onReady, onExit, standalone = false }) {
  const { speak, stop, speaking, prefetch } = useVoice(voiceOn);
  const [idx, setIdx] = useState(0);
  const [done, setDone] = useState(false);
  const timer = useRef(null);
  const pauseTimer = useRef(null);
  const last = REX_INTRO_LINES.length - 1;

  useEffect(() => {
    if (done) return;
    const line = REX_INTRO_LINES[idx];
    let advanced = false;
    const goNext = () => {
      if (advanced) return; advanced = true;
      if (idx >= last) { setDone(true); return; }
      pauseTimer.current = setTimeout(() => setIdx((k) => k + 1), 400); // consistent beat between sections
    };
    // Fetch the next couple of lines while this one plays, so they start instantly.
    if (REX_INTRO_LINES[idx + 1]) prefetch(REX_INTRO_LINES[idx + 1], CHARS.rex);
    if (REX_INTRO_LINES[idx + 2]) prefetch(REX_INTRO_LINES[idx + 2], CHARS.rex);
    if (voiceOn && __autoIntroVoiceOn) {
      // Advance when Rex actually finishes speaking, so his last words aren't cut off.
      try { speak(line, CHARS.rex, goNext); } catch { goNext(); }
      timer.current = setTimeout(goNext, Math.max(7000, line.length * 100)); // safety net if audio never signals
    } else {
      timer.current = setTimeout(goNext, Math.max(2600, line.length * 60)); // silent: reading pace
    }
    return () => { clearTimeout(timer.current); clearTimeout(pauseTimer.current); };
  }, [idx, done, voiceOn, speak, prefetch, last]);

  const clearTimers = () => { clearTimeout(timer.current); clearTimeout(pauseTimer.current); };
  const goTo = (n) => { clearTimers(); stop(); setDone(false); setIdx(Math.max(0, Math.min(last, n))); };
  const onBackLine = () => goTo(idx - 1);
  const onNextLine = () => { if (idx >= last) { clearTimers(); stop(); setDone(true); } else goTo(idx + 1); };
  const skip = () => { clearTimers(); stop(); setIdx(last); setDone(true); };
  useEffect(() => () => stop(), [stop]);

  const arrow = (dis) => ({ width: 42, height: 42, borderRadius: 999, flexShrink: 0,
    border: `1px solid ${T.line}`, background: "#fff", display: "grid", placeItems: "center",
    cursor: dis ? "default" : "pointer", opacity: dis ? 0.35 : 1, color: T.ink, boxShadow: T.soft });

  return (
    <>
      <Brand right={onExit && (
        <button onClick={() => { stop(); onExit(); }} aria-label="Back to chat" title="Back to chat"
          style={{ width: 36, height: 36, borderRadius: "50%", border: `1px solid ${T.line}`, background: "#fff",
            color: T.ink, cursor: "pointer", display: "grid", placeItems: "center", boxShadow: T.soft }}>
          <X size={18} />
        </button>
      )} />
      <div style={{ paddingTop: 8, textAlign: "center" }}>
        <Portrait src={IMG.rex} name="Rex" size={190} speaking={speaking} tint={CHARS.rex.tint} />

        <div style={{ display: "flex", alignItems: "center", gap: 10, maxWidth: 460, margin: "16px auto 0" }}>
          <button onClick={onBackLine} disabled={idx === 0} aria-label="Previous" title="Previous" style={arrow(idx === 0)}>
            <ChevronLeft size={20} />
          </button>
          <div className="rh-in" key={idx + (done ? "-done" : "")} style={{ flex: 1, background: T.card, borderRadius: 22,
            padding: "18px 16px", boxShadow: T.soft, minHeight: 96,
            display: "flex", flexDirection: "column", justifyContent: "center" }}>
            <p style={{ fontSize: 15.5, lineHeight: 1.55, margin: 0 }}>{REX_INTRO_LINES[idx]}</p>
          </div>
          <button onClick={onNextLine} disabled={done && idx >= last} aria-label="Next" title="Next" style={arrow(done && idx >= last)}>
            <ChevronRight size={20} />
          </button>
        </div>

        <div style={{ fontSize: 11.5, color: T.sub, marginTop: 8 }}>
          {idx + 1} of {REX_INTRO_LINES.length}
        </div>

        {/* progress dots */}
        <div style={{ display: "flex", gap: 5, justifyContent: "center", marginTop: 8, flexWrap: "wrap" }}>
          {REX_INTRO_LINES.map((_, k) => (
            <span key={k} style={{ width: 6, height: 6, borderRadius: "50%",
              background: k <= idx ? T.green : "#d8d0e2", transition: "background .3s" }} />
          ))}
        </div>

        <div style={{ marginTop: 20, maxWidth: 420, marginLeft: "auto", marginRight: "auto" }}>
          {done ? (
            <button onClick={() => { stop(); onReady(); }} className="rh-in"
              style={{ width: "100%", background: `linear-gradient(180deg, #3fb072, ${T.green})`, color: "#fff",
                border: "none", borderRadius: 16, padding: "15px", fontSize: 16.5, fontWeight: 800, cursor: "pointer",
                boxShadow: "0 10px 24px rgba(55,160,101,0.32)" }}>
              {standalone ? "Back to Hub" : "I'm ready"}
            </button>
          ) : (
            <button onClick={skip} style={{ background: "none", border: "none", color: T.sub, cursor: "pointer", fontSize: 13 }}>
              Skip intro
            </button>
          )}
        </div>
      </div>
    </>
  );
}

function Welcome({ onExplore, onStart, voiceOn, setVoiceOn }) {
  const { speak, stop, speaking } = useVoice(voiceOn);
  useEffect(() => () => stop(), [stop]);
  return (
    <>
      <Brand right={<VoiceToggle on={voiceOn} set={setVoiceOn} />} />
      <div style={{ paddingTop: 8 }}>
        <Portrait src={IMG.rex} name="Rex" size={200} speaking={speaking} tint="#dff5e4" />
        <Bubble>{REX_INTRO}</Bubble>
        <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          <Btn kind="outline" onClick={() => speak(REX_INTRO, CHARS.rex)}>
            <span style={{ display: "inline-flex", alignItems: "center", gap: 8 }}><Volume2 size={18} /> Hear Rex say hello</span>
          </Btn>
          <Btn kind="primary" onClick={() => { stop(); onStart(); }}>Ready for the full journey</Btn>
        </div>
        <Disclaimer />
      </div>
    </>
  );
}

function VoiceToggle({ on, set }) {
  return (
    <button onClick={() => set(!on)} aria-label={on ? "Voice on" : "Voice off"}
      style={{ background: "#fff", border: `1px solid ${T.line}`, borderRadius: 999, width: 42, height: 42,
        display: "grid", placeItems: "center", cursor: "pointer", color: T.ink, boxShadow: T.soft, flexShrink: 0 }}>
      {on ? <Volume2 size={20} /> : <VolumeX size={20} />}
    </button>
  );
}

/* ---------- onboarding (Juan guides) ---------- */
const PROGRAM_WELCOME_TEXT = "This is your tailor-made 8-week plan, shaped around what you told us about your life, your energy, and what you want to work towards. It grows week by week, starting gently and building practical steps at a pace that fits you. I’m here to help you understand each week, answer your questions, make tasks feel manageable, and help you notice your progress — without pressure and without judgement.";
const QUESTIONS = [
  { key: "name", type: "name", q: "First up — what should we call you?" },
  { key: "campfire_access", type: "single", q: "If you might use the Campfire feature, which support space would feel right for you? This is only to help us show you the right spaces — there’s no need to explain anything personal.",
    opts: ["Men’s Fire — the men’s support space", "Ladies’ Fire — the women’s support space", "Not sure yet — start in the Common Fire"] },
  { key: "age", type: "single", q: "Which stage of life are you in? It helps us pitch things right.",
    opts: ["16–25", "26–55", "56–80+", "Rather not say"] },
  { key: "mood", type: "single", q: "How have the last couple of weeks felt, overall?",
    opts: ["Pretty good", "Up and down", "Heavy going", "Really rough"] },
  { key: "mood_why", type: "text", q: "What's been behind that, do you reckon? Paint me a bit of a picture.",
    placeholder: "Whatever's been going on — a little or a lot…" },
  { key: "sleep", type: "single", q: "How's your sleep been?",
    opts: ["Fine", "A bit patchy", "Not great", "Barely sleeping"] },
  { key: "energy", type: "single", q: "And your energy and motivation day to day?",
    opts: ["Good", "Comes and goes", "Running low", "Empty"] },
  { key: "nervous_system", type: "single", q: "When things spike, which feels closest today? There is no wrong answer.",
    opts: ["Flat or shut down", "Racing or on edge", "A bit of both", "Fairly steady", "Not sure yet"] },
  { key: "pain_point", type: "single", q: "What feels most at the centre of things right now?",
    opts: ["Grief or loss", "Burnout or exhaustion", "Feeling isolated", "A big identity or life change", "Hard to name"] },
  { key: "cognitive_load", type: "single", q: "How much can you comfortably take in right now?",
    opts: ["I can read and focus", "Short steps work best", "Keep it ultra-short and audio-first", "Not sure yet"] },
  { key: "weighing", type: "text", q: "What's weighing on you most right now? As much or as little as you like.",
    placeholder: "You can tap the mic to talk, or type…" },
  { key: "areas", type: "multi", q: "Which of these are tough at the moment? Pick any that fit.",
    opts: ["Money", "Housing", "Work / no work", "Relationships", "Family", "Health", "Feeling alone", "Alcohol or other stuff", "Grief or loss", "Legal or justice stuff"] },
  { key: "coping", type: "multi", q: "When things get heavy, what do you tend to reach for? No judgement.",
    opts: ["Talking to someone", "Keeping busy", "Time alone", "Exercise or the outdoors", "Music or games", "Alcohol or substances", "Bottling it up", "Faith or meaning"] },
  { key: "support", type: "single", q: "Who've you got in your corner?",
    opts: ["A few solid people", "One or two", "Not really anyone", "Rather not say"] },
  { key: "strength", type: "text", q: "What's one thing that's helped you get through hard times before?",
    placeholder: "Even a small thing counts…" },
  { key: "goal", type: "text", q: "If the next 8 weeks went well, what would feel different for you?",
    placeholder: "Where you'd love to be, even roughly…" },
  { key: "pace", type: "single", q: "What sort of pace suits you for a plan?",
    opts: ["Small, gentle steps", "A steady challenge", "Push me a bit", "Not sure yet"] },
  { key: "help", type: "multi", q: "What would actually help right now?",
    opts: ["Someone to talk to", "A plan and next steps", "Practical help (bills, housing)", "Ways to calm down", "Structure and routine", "Just to be heard"] },
  { key: "safety", type: "safety", q: "One last gentle one — how safe do you feel in yourself right now?",
    opts: ["I'm okay", "Struggling but safe", "I'm not sure", "I've had thoughts of hurting myself"] },
];

// People who don't want an 8-week plan still answer these few, so the guides
// know who they're talking to — and so the safety check is never skipped.
const SHORT_KEYS = ["name", "campfire_access", "mood", "areas", "safety"];

function selectedAnswer(answers = {}, key, options = []) {
  const value = answers[key];
  if (typeof value === "number") return options[value] || "";
  return Array.isArray(value) ? value.join(", ") : String(value || "");
}

function classifyPlanAnswers(answers = {}) {
  const opt = (key) => QUESTIONS.find((q) => q.key === key)?.opts || [];
  const age = selectedAnswer(answers, "age", opt("age"));
  const energy = selectedAnswer(answers, "energy", opt("energy"));
  const nervous = selectedAnswer(answers, "nervous_system", opt("nervous_system"));
  const load = selectedAnswer(answers, "cognitive_load", opt("cognitive_load"));
  const pain = selectedAnswer(answers, "pain_point", opt("pain_point"));
  const ageTier = age === "16–25" ? "Youth tier (16–25)" : age === "56–80+" ? "Mature tier (56–80+)" : age === "Rather not say" ? "Age not specified" : "Core adult tier (26–55)";
  const state = nervous.includes("Racing") ? "hyper-aroused / anxious" : nervous.includes("Flat") || energy === "Empty" || energy === "Running low" ? "low-energy / shut down" : nervous.includes("both") ? "mixed" : "fairly steady";
  const cognitiveLoad = load.includes("ultra") || load.includes("audio") ? "ultra-short, audio-first, micro-steps" : load.includes("Short") ? "short, simple steps" : "able to read and focus";
  return { age, ageTier, state, painPoint: pain || "not yet named", cognitiveLoad, needsGentleStart: /low-energy|hyper-aroused|mixed/.test(state) || /short|ultra/i.test(cognitiveLoad) };
}

const CRISIS_REFERENCE_RE = /\b(suicid(e|al)|kill myself|end my life|want to die|don['’]t want to live|hurt myself|self[- ]?harm|overdos(e|ing)|can['’]t keep myself safe|not safe right now|unsafe right now|in immediate danger)\b/i;
// Deliberately narrow: a sensitive word or a general first-person mention is not
// enough to take over the conversation. This branch is only for clear present
// danger, intent, a plan, an attempt, or a direct request for harmful methods.
const IMMEDIATE_CRISIS_RE = /(?:\b(?:i['’]?m|i am|i feel|i['’]?m feeling)\s+(?:suicidal|not safe|unsafe|in immediate danger)\b)|(?:\b(?:i|i['’]?m|i am)\s+(?:want to|going to|plan to|might|may|feel like|am thinking about|have been thinking about)\s+(?:kill myself|end my life|die|hurt myself|self[- ]?harm|overdose|suicide)\b)|(?:\b(?:i|i['’]?m|i am)\s+(?:just|already)\s+(?:overdos(?:ed|ing)|attempted|hurt myself|self[- ]?harmed)\b)|(?:\b(?:i|i['’]?m|i am)\s+(?:can['’]?t keep myself safe|have a plan to)\b)|\bhow (?:can|do) i (?:kill myself|commit suicide|end my life)\b/i;
function crisisLevel(text) {
  const value = String(text || "");
  if (!CRISIS_REFERENCE_RE.test(value)) return "none";
  const historical = /\b(?:past|previously|years? ago|when i was younger|used to|history of)\b/i.test(value);
  const resolved = /\b(?:safe today|safe now|no longer suicidal|not suicidal now|not thinking about it now)\b/i.test(value);
  const currentSafety = /\b(?:right now|currently|tonight|this moment|not safe|unsafe|in immediate danger|have a plan|planned|going to|about to)\b/i.test(value);
  if (historical && (resolved || !currentSafety)) return "reference";
  return IMMEDIATE_CRISIS_RE.test(value) ? "immediate" : "reference";
}
function isCrisisText(text) { return crisisLevel(text) === "immediate"; }

/* ---------- Carlos building the plan (rotating progress lines) ---------- */
const PLAN_STEPS = [
  "Reading back through your answers…",
  "Dissecting the information you've shared…",
  "Thinking about the best approach for you…",
  "Mapping out your eight weeks…",
  "Putting your personalised plan together…",
  "Shaping the daily tasks around your pace…",
  "Almost there — adding the finishing touches…",
];

// Extracted from the supplied Daily Resilience document. Day 30 repeats the
// Seneca quotation used on Day 11, so it is intentionally not included here.
const CARLOS_QUOTES = [
  `Epictetus said: “Difficulties show what a person is. So when you run into trouble, remember you're being forged stronger, not broken.” Hard days aren't punishments — they're where you find out what you're truly made of.`,
  `Epictetus said: “We cannot choose our external circumstances, but we can always choose our perspective.” The same storm that hardens clay softens wax — be the one who stays flexible.`,
  `Seneca said: “He who does not think much of himself is much too humble.” Self-respect is not arrogance — it is the foundation of every good thing you will build.`,
  `Marcus Aurelius said: “The best revenge is to be unlike him who performed the injury.” Keep your heart clean — anger traps you in the past, forgiveness sets you free.`,
  `Heraclitus said: “The only constant in life is change.” Do not fear the ending — trust that you are always being carried forward, even when the ground feels unsteady.`,
  `Plato said: “You can discover more about a person in an hour of play than in a year of conversation.” Rest is not laziness — it is where your humanity and creativity live.`,
  `Aristotle said: “The soul becomes dyed with the colour of its thoughts.” Guard your mind carefully — what you feed it grows.`,
  `Zeno said: “The goal of life is living in agreement with nature.” You don't need to chase what everyone else has — you only need to walk true to who you are.`,
  `Cleanthes said: “Fate leads the willing, and drags the unwilling.” Resistance is heavy — but acceptance turns weight into wisdom.`,
  `Musonius Rufus said: “Virtue is the only good; all else is only a tool.” Your worth is not in what you own, but in how you show up.`,
  `Seneca said: “Every new beginning comes from some other beginning's end.” Closing a chapter isn't failure — it is clearing space for what you are meant to become.`,
  `Plato said: “The beginning is the most important part of the work.” You don't need to have it all figured out to start — you just need to start, even with what little you have.`,
  `Epictetus said: “Some things are in our control and others not.” True freedom comes from knowing exactly which is which.`,
  `Heraclitus said: “No man ever steps in the same river twice.” You are not the person you were yesterday — you've grown, you've learned, and you're stronger than you know.`,
  `Socrates said: “The greatest way to live with honour is to be what we pretend to be.” Become the person you want to meet — and you will change the world around you.`,
  `Epictetus said: “We cannot choose our external circumstances, but we can always choose our response.” Freedom isn't what happens to you — it's how you meet it.`,
  `Marcus Aurelius said: “Waste no more time arguing what a good life looks like — live it.” Peace is found in doing, not debating or seeking approval.`,
  `Socrates said: “The unexamined life is not worth living — but the over-examined life is not livable at all.” You don't have to fix every single thing about yourself to be okay.`,
  `Aristotle said: “We build walls to keep pain out, but they also keep joy out.” Being open doesn't mean you won't get hurt — it means you get to feel everything that makes life worth living.`,
  `Marcus Aurelius said: “Dwell on the beauty of life. Watch the stars, and see yourself running with them.” You are part of something far bigger than your struggles.`,
  `Seneca said: “If a man knows not to which port he sails, no wind is favourable.” You don't need the whole map — just know your next direction.`,
  `Epictetus said: “No one is free who has not mastered themselves.” True freedom is not doing whatever you feel — it's choosing what serves you.`,
  `Plato said: “Be kind — for everyone you meet is fighting a hard battle.” You never know what someone carries — gentleness is strength.`,
  `Aristotle said: “It is during our darkest moments that we must focus to see the light.” Resilience isn't avoiding the dark — it's learning to carry your own light.`,
  `Seneca said: “He who has a why to live can bear almost any how.” Your purpose doesn't have to be grand — it just has to be yours.`,
  `Marcus Aurelius said: “The best way to predict the future is to create it.” You build tomorrow by what you do today — not by worrying about it.`,
  `Epictetus said: “First say to yourself what you would be; and then do what you have to do.” You become who you choose to be — not by wishing, but by acting.`,
  `Plato said: “Courage is knowing what not to fear.” Sometimes the bravest thing you can do is say no — to what drains you, to what hurts you, to what pulls you down.`,
  `Aristotle said: “We become just by doing just acts, temperate by doing temperate acts, brave by doing brave acts.” You don't wait to be strong — you become strong by acting strong.`,
];

function PlanBuilding({ voiceOn, speechLang = __speechLang, onSignOut, onHome }) {
  const [i, setI] = useState(0);
  const [quoteI, setQuoteI] = useState(0);
  const buildingText = "Thanks for sharing all that. I'm putting together a plan shaped just for you — this can take a minute or two, so hang tight while I work through it. Once it's ready, you can ask me about any week right from the plan page, or come and talk to me in Your Guides whenever you like.";
  const spokenBuildingText = spokenIntro("planBuilding", buildingText, speechLang);
  const { speak: speakBuilding, stop: stopBuilding, prefetch: prefetchBuilding } = useVoice(voiceOn);
  useEffect(() => {
    if (!voiceOn || !__autoIntroVoiceOn) return undefined;
    prefetchBuilding(spokenBuildingText, CHARS.carlos);
    const timer = setTimeout(() => speakBuilding(spokenBuildingText, CHARS.carlos), 70);
    return () => { clearTimeout(timer); stopBuilding(); };
  }, [voiceOn, speechLang, spokenBuildingText, speakBuilding, stopBuilding, prefetchBuilding]);
  useEffect(() => {
    const t = setInterval(() => setI((k) => (k < PLAN_STEPS.length - 1 ? k + 1 : k)), 4200);
    const q = setInterval(() => setQuoteI((k) => (k + 1) % CARLOS_QUOTES.length), 7000);
    return () => { clearInterval(t); clearInterval(q); };
  }, []);
  return (
    <>
      <Brand />
      <div style={{ paddingTop: 8, textAlign: "center" }}>
        <Portrait src={IMG.carlos} name="Carlos" size={190} speaking tint={CHARS.carlos.tint} />
        <Bubble>
          <div style={{ display: "flex", alignItems: "center", gap: 8, fontWeight: 600, marginBottom: 4 }}>
            <Sparkles size={18} color={T.green} /> Carlos here.
          </div>
          {buildingText}
        </Bubble>

        <div style={{ background: T.card, borderRadius: 18, padding: "16px 16px 18px", boxShadow: T.soft,
          maxWidth: 420, margin: "0 auto" }}>
          <div key={i} className="rh-in" style={{ fontSize: 14.5, color: T.ink, fontWeight: 600, minHeight: 22 }}>
            {PLAN_STEPS[i]}
          </div>
          <div style={{ height: 6, borderRadius: 999, background: "#eee2f0", overflow: "hidden", marginTop: 12 }}>
            <div style={{ width: "35%", height: "100%", borderRadius: 999, background: T.green,
              animation: "rh-slide 1.5s ease-in-out infinite" }} />
          </div>
          <div style={{ fontSize: 11.5, color: T.sub, marginTop: 10, lineHeight: 1.5 }}>
            The more you shared, the longer this takes — and the more personalised your plan will be.
          </div>
        </div>

        <div key={quoteI} className="rh-in" style={{ background: "linear-gradient(135deg, #f4f8f5, #fffaf3)", border: `1px solid ${T.line}`, borderRadius: 18, padding: "15px 16px", maxWidth: 420, margin: "12px auto 0", boxShadow: T.soft, textAlign: "left" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 7, color: T.greenDk, fontSize: 11, fontWeight: 900, letterSpacing: 0.8, textTransform: "uppercase", marginBottom: 7 }}><MessageCircle size={14} /> A thought from Carlos</div>
          <div style={{ fontSize: 14, color: T.ink, lineHeight: 1.55, fontStyle: "italic" }}>“{CARLOS_QUOTES[quoteI]}”</div>
        </div>
        {(onSignOut || onHome) && <div style={{ display: "flex", justifyContent: "center", gap: 14, flexWrap: "wrap", marginTop: 16, paddingBottom: 8 }}>
          {onSignOut && <button type="button" onClick={onSignOut} style={{ background: "none", border: "none", color: T.sub, fontWeight: 600, fontSize: 13, cursor: "pointer" }}><LogOut size={15} style={{ verticalAlign: "-3px", marginRight: 5 }} />Back to login</button>}
          {onHome && <button type="button" onClick={onHome} style={{ background: "none", border: "none", color: T.green, fontWeight: 700, fontSize: 13, cursor: "pointer" }}><Home size={15} style={{ verticalAlign: "-3px", marginRight: 5 }} />Home</button>}
        </div>}
      </div>
    </>
  );
}

function Onboarding({ profile, saveProfile, saveAnswers, persistCampfireAccess, answers, savePlan, voiceOn, speechLang = __speechLang, mode = "full", onBackToIntro, onSignOut, onHome, onDone }) {
  const QS = mode === "short" ? QUESTIONS.filter((x) => SHORT_KEYS.includes(x.key)) : QUESTIONS;
  const [i, setI] = useState(0);
  const [local, setLocal] = useState(answers || {});
  const [text, setText] = useState("");
  const [name, setName] = useState(profile?.name || "");
  const [safetyPanel, setSafetyPanel] = useState(false);
  const [building, setBuilding] = useState(false);
  const { speak, stop, speaking, prefetch } = useVoice(voiceOn);
  const q = QS[i];
  const existingCampfireAccess = String(answers?.campfire_access ?? profile?.campfireAccess ?? "");
  const campfireAlreadySet = existingCampfireAccess === "0" || existingCampfireAccess === "1" || existingCampfireAccess === "2" || existingCampfireAccess.startsWith("Men’s") || existingCampfireAccess.startsWith("Men's") || existingCampfireAccess.startsWith("Ladies’") || existingCampfireAccess.startsWith("Ladies'") || existingCampfireAccess.startsWith("Not sure");

  useEffect(() => {
    setText(local[q.key] || "");
    // While the person reads and answers this question, warm the next one so
    // advancing does not have to wait for a fresh TTS request.
    if (QS[i + 1]?.q) prefetch(QS[i + 1].q, CHARS.juan);
    speak(q.q, CHARS.juan);
    return () => stop();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [i, speechLang]);

  const set = (val) => { const next = { ...local, [q.key]: val }; setLocal(next); saveAnswers(next); return next; };

  const next = (val) => {
    if (q.key === "campfire_access" && campfireAlreadySet) { advance(); return; }
    const merged = val !== undefined ? set(val) : local;
    if (q.type === "name") {
      const nm = name.trim() || "friend";
      const nextAnswers = { ...local, [q.key]: nm };
      setLocal(nextAnswers);
      saveAnswers(nextAnswers);
      saveProfile({ name: nm });
    }
    if (q.key === "campfire_access") {
      saveProfile({ campfireAccess: merged.campfire_access ?? "" });
      void persistCampfireAccess(merged.campfire_access);
    }
    if (q.type === "safety") {
      const idx = merged.safety;
      if (idx === 2 || idx === 3) { setSafetyPanel(true); return; }
    }
    advance();
  };

  const advance = () => { stop(); if (i < QS.length - 1) setI(i + 1); else finish(); };

  const finish = async () => {
    // Short path: they didn't want a plan right now — save what they shared and go.
    if (mode === "short") {
      saveProfile({ name: name.trim() || "friend", onboardingComplete: true });
      onDone({ createdPlan: false });
      return;
    }
    setBuilding(true);
    let plan = null;
    try {
      const sys = `${CHARS.carlos.system}
PLAN SAFETY AND ADAPTATION: classify the person internally by energy/arousal, primary pain point, cognitive-load tolerance, and age tier. Youth (16–25) may need relatable digital-native language and identity-pressure examples; Core adult (26–55) may need time-efficient support around work, parenting, burnout, and boundaries; Mature (56–80+) needs dignified pacing around grief, independence, and isolation. Weeks 1–2 must be Triage & Safety with grounding, regulation, rest, and no heavy homework. Weeks 3–5 are Pattern Recognition; Weeks 6–7 Rebuilding & Values; Week 8 Integration & Relapse Prevention. If low-energy, hyper-aroused, mixed, or low-load, use fewer words and micro-steps. Never use streaks, missed-day language, guilt, diagnosis, or crisis content in the plan. Every day must include a 20-minute walk with a five-minute pre-routine, a safe-person connection option, and varied app/community tasks; community contact is always optional.
You are creating a genuinely personalised 8-week recovery and resilience plan from this person's setup answers. It must feel hand-made for THEM — use their age stage, mood, sleep, energy, situation, goals, life areas, coping style, past strengths, support network, and chosen pace. Speak in plain, warm language. No clinical jargon, shame, or motivational-poster filler.

NON-NEGOTIABLE STRUCTURE: return exactly 8 weeks, each with a short focus and exactly 7 days. Each day has 2 or 3 short, concrete tasks. The plan must grow week by week, but the person's requested pace and current energy control how gently that growth is presented. If energy is low or they chose gentle steps, use two tasks where possible and make the second task easy to split into smaller pieces. If they are ready for more, use three tasks. Never make a task a test they can fail.

CORE RULES — EVERY WEEK:
1. WALKING: every one of the seven days must include one clearly labelled 20-minute walk. Keep the walk gentle and achievable, but let the weekly progression grow through a slightly different route, a new landmark, a little more purposeful pace, or a small confidence challenge — never a sudden jump. Include a pre-routine wherever appropriate: get ready five minutes before leaving, put on comfortable clothes and shoes, take water if useful, and set a simple intention. For low-energy users, explicitly allow the 20 minutes to be split into shorter walks across the day.
2. CONNECTION: include checking in with one safe person regularly. Also include an option to contact the real Juan directly through the app, and remind them that AI Nicolas is available any time without judgement. Where it fits their answers, suggest the Men's Group, South West Sydney Men's Shed, The Men's Table, or a relevant local support service without pretending you have made contact for them.
3. GROWING SKILLS: introduce new skills as the weeks progress. Do not simply repeat breathing every week. Build from safety and routine, to noticing wins and anchors, tiny steps and boundaries, reaching out, purpose and practical goals, kinder self-talk, deeper connection, and looking forward.
4. DAILY RHYTHM: weave these ideas through the week without making every day identical: notice one good thing, check in with someone or Nicolas, take the walk, and choose one small win plus one tiny next step. Combine related items when needed so the plan stays manageable.
5. APP AND COMMUNITY ENGAGEMENT: across the full plan, thoughtfully mix in different ways to use the app, including writing or voicing a Journal entry, capturing a Fleeting Thought, playing one of the Games & Puzzles for a short while, asking Carlos for guidance, checking in with AI Nicolas, messaging the real Juan, and using the Toolkit. Include the Resilience Hub Facebook group as an optional gradual challenge: first view the group, then consider reacting or reading, and only later invite the person to make a post if they feel comfortable. Where appropriate, include reaching out to the South West Sydney Men's Shed as a brave but optional step. Never pressure, shame, or imply that posting or contacting a group is required.
6. VARIETY: do not repeat the same daily sentence or activity mechanically. Across the complete plan, vary the wording and activity type. A task may recur only when repetition is genuinely useful, such as the three weekly walks, a safe-person check-in, or a simple daily rhythm.

WEEK THEMES — follow this order:
Week 1 — Landing gently: safety, a small routine, first walks, and showing up as a win.
Week 2 — Steady footing: consistency, small wins, and finding an anchor.
Week 3 — One thing at a time: break big problems into tiny steps and begin boundaries. Include a Plan review task on Day 1.
Week 4 — Reaching out: identify who is in their corner, practise asking for help, and offer relevant groups or community connection.
Week 5 — Practical ground: routine, purpose, and small goals that matter to them. Include a Plan review task on Day 1.
Week 6 — Kinder self-talk: notice the inner voice and practise a fairer, more supportive response.
Week 7 — Connection: deepen relationships, give and receive support, and include a Plan review task on Day 1.
Week 8 — Looking forward: review what helped, celebrate effort, plan what comes next, and protect momentum.

Use the right guide naturally: Nicolas for mate-style support and a check-in, Carlos for calming tools and plan questions, Mick for bills/housing/practical life, and Lila for family, relationships, and boundaries. Never promise that an AI guide is a clinician, never diagnose, and never include crisis or self-harm content in the plan itself.

Respond with ONLY valid JSON, no markdown fences, exactly this shape:
{"summary":"2-3 warm sentences to them referencing their real situation and goal","weeks":[{"n":1,"focus":"short focus title","days":[{"d":1,"tasks":["task","task"]}, ... 7 days]}, ... all 8 weeks]}`;
      const classification = classifyPlanAnswers(local);
      const out = await callModel({
        system: sys, maxTokens: 5200, timeoutMs: 30000,
        messages: [{ role: "user", content: `Their name: ${name || "friend"}. Their setup answers (JSON): ${JSON.stringify(local)}. Internal classification for pacing only: ${JSON.stringify(classification)}. Build the full, personalised 8-week plan now, with at least two tasks every day.` }],
      });
      let clean = out.split("```json").join("").split("```").join("").trim();
      const first = clean.indexOf("{"), last = clean.lastIndexOf("}");
      if (first > 0 || last < clean.length - 1) clean = clean.slice(first, last + 1); // strip any stray preamble/postamble
      const parsed = JSON.parse(clean);
      const usable = parsed && Array.isArray(parsed.weeks) && parsed.weeks.length === 8 && parsed.weeks.every((w) => {
        if (!Array.isArray(w.days) || w.days.length !== 7) return false;
        const validDays = w.days.every((d) => Array.isArray(d.tasks) && d.tasks.length >= 2 && d.tasks.length <= 3);
        const walkingDays = w.days.filter((d) => d.tasks.some((t) => /walk|walking/i.test(String(t)) && /20\s*[- ]?minute|20\s*min/i.test(String(t)))).length;
        return validDays && walkingDays === 7;
      });
      if (usable) plan = { ...parsed, classification };
      else throw new Error("plan did not meet the required structure");
    } catch {
      plan = fallbackPlan(name, local);
    }
    savePlan(plan);
    // Start Carlos’s completed-plan welcome before leaving onboarding. The
    // finished plan page will reuse this in-flight/cached audio immediately.
    prefetch(spokenIntro("plan", PROGRAM_WELCOME_TEXT, speechLang), CHARS.carlos);
    saveProfile({ name: name.trim() || "friend", onboardingComplete: true });
    setBuilding(false);
    onDone({ createdPlan: true });
  };

  if (building) return <PlanBuilding voiceOn={voiceOn} speechLang={speechLang} onSignOut={onSignOut} onHome={onHome} />;

  if (safetyPanel) {
    return (
      <>
        <Brand />
        <div style={{ paddingTop: 8 }}>
          <Portrait src={IMG.juan} name="Nicolas" size={180} speaking={speaking} tint={CHARS.juan.tint} />
          <Bubble>
            <div style={{ display: "flex", alignItems: "center", gap: 8, fontWeight: 700, marginBottom: 6 }}>
              <Heart size={18} color="#e5484d" /> Thanks for being honest with me.
            </div>
            That takes guts, and I'm really glad you told me. You don't have to sit with this on your own — please reach
            out to someone right now who can be with you properly. I'm still here, but a real person on the other end of a
            call matters most when things feel this heavy.
          </Bubble>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8, marginBottom: 12 }}>
            {CONTACTS.map((c) => (
              <a key={c.label} href={`tel:${c.tel}`} onClick={stopGuideSpeechForCall} style={{ display: "flex", alignItems: "center", gap: 8,
                borderRadius: 14, padding: "12px 12px", textDecoration: "none", fontWeight: 600, fontSize: 14,
                background: c.accent ? "#e5484d" : "#fff", color: c.accent ? "#fff" : T.ink, boxShadow: T.soft }}>
                <Phone size={15} /><span style={{ lineHeight: 1.1 }}>{c.label}<br /><span style={{ fontSize: 12, opacity: 0.85 }}>{c.number}</span></span>
              </a>
            ))}
          </div>
          <Btn kind="outline" onClick={() => { setSafetyPanel(false); advance(); }}>I've got support — keep going</Btn>
          <Btn kind="ghost" onClick={() => { setSafetyPanel(false); advance(); }} style={{ marginTop: 6 }}>Continue</Btn>
        </div>
      </>
    );
  }

  return (
    <>
      <Brand right={<span style={{ fontSize: 12, color: T.sub }}>{i + 1} / {QS.length}</span>} />
      <div style={{ height: 6, borderRadius: 999, background: "#eaddf0", overflow: "hidden", margin: "4px 2px 4px" }}>
        <div style={{ height: "100%", width: `${((i + 1) / QS.length) * 100}%`, background: T.green, transition: "width .4s" }} />
      </div>
      <Portrait src={IMG.juan} name="Nicolas" size={168} speaking={speaking} tint={CHARS.juan.tint} />
      <Bubble>{q.q}</Bubble>
      {i === 0 && onBackToIntro && (
        <div style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 14, flexWrap: "wrap", marginBottom: 6 }}>
          {onBackToIntro && (
            <button onClick={() => { stop(); onBackToIntro(); }} style={{ display: "inline-flex", alignItems: "center", gap: 6,
              background: "none", border: "none", color: T.green, fontWeight: 600, fontSize: 13, cursor: "pointer" }}>
              <ArrowLeft size={15} /> Watch Rex's welcome again
            </button>
          )}

        </div>
      )}

      {q.type === "name" && (
        <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          <input value={name} onChange={(e) => setName(e.target.value)} maxLength={40} placeholder="Your name or nickname"
            style={inputStyle} />
          <Btn onClick={() => next()}>Nice to meet you</Btn>
        </div>
      )}

      {q.type === "single" && q.key === "campfire_access" && campfireAlreadySet && (
        <div style={{ background: "#eef7ef", border: "1px solid #cde5d1", borderRadius: 16, padding: 14, color: T.greenDk, fontSize: 13.5, lineHeight: 1.5 }}>
          {existingCampfireAccess === "2" || existingCampfireAccess.startsWith("Not sure") ? "You’ve chosen Not sure yet, so you’ll start in the Common Fire only. Set your permanent Campfire selection in your profile whenever you’re ready; it will unlock that space alongside the Common Fire." : "Your Campfire space has already been selected and is locked to protect everyone’s privacy. You’ll have access to that space and the Common Fire."}
          <Btn onClick={() => advance()} style={{ marginTop: 12 }}>Continue</Btn>
        </div>
      )}
      {q.type === "single" && (q.key !== "campfire_access" || !campfireAlreadySet) && (
        <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          {q.opts.map((o, idx) => (
            <ChoiceRow key={o} label={o} onClick={() => next(idx)} />
          ))}
        </div>
      )}

      {q.type === "safety" && (
        <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          {q.opts.map((o, idx) => (
            <ChoiceRow key={o} label={o} onClick={() => next(idx)} danger={idx === 3} />
          ))}
        </div>
      )}

      {q.type === "multi" && (
        <MultiSelect opts={q.opts} value={local[q.key] || []}
          onChange={(v) => set(v)} onNext={() => next(local[q.key] || [])} />
      )}

      {q.type === "text" && (
        <div>
          <textarea value={text} onChange={(e) => setText(e.target.value)} placeholder={q.placeholder} rows={4}
            style={{ ...inputStyle, resize: "none", minHeight: 110 }} />
          <div style={{ display: "flex", alignItems: "center", gap: 12, marginTop: 12 }}>
            <HoldToTalk onText={(t) => setText((prev) => (prev ? prev + " " : "") + t)} />
            <div style={{ flex: 1 }}>
              <Btn onClick={() => next(text.trim())}>Continue</Btn>
            </div>
          </div>
          <p style={{ fontSize: 11, color: T.sub, textAlign: "center", marginTop: 8 }}>Tap the mic to talk · tap again to add it in</p>
        </div>
      )}

      <Btn kind="ghost" onClick={() => { stop(); i > 0 ? setI(i - 1) : null; }} style={{ marginTop: 10 }}>
        {i > 0 ? "← Back" : ""}
      </Btn>
      {(onSignOut || onHome) && <div style={{ display: "flex", justifyContent: "center", gap: 16, flexWrap: "wrap", marginTop: 22, paddingTop: 12, borderTop: `1px solid ${T.line}` }}>
        {onSignOut && <button type="button" onClick={() => { stop(); onSignOut(); }} style={{ background: "none", border: "none", color: T.sub, fontWeight: 600, fontSize: 13, cursor: "pointer" }}><LogOut size={15} style={{ verticalAlign: "-3px", marginRight: 5 }} />Back to login</button>}
        {onHome && <button type="button" onClick={() => { stop(); onHome(); }} style={{ background: "none", border: "none", color: T.green, fontWeight: 700, fontSize: 13, cursor: "pointer" }}><Home size={15} style={{ verticalAlign: "-3px", marginRight: 5 }} />Home</button>}
      </div>}
    </>
  );
}

const inputStyle = { width: "100%", borderRadius: 16, border: `1px solid ${T.line}`, padding: "14px 16px",
  fontSize: 15.5, background: "#fff", color: T.ink, outline: "none", fontFamily: "inherit" };

function ChoiceRow({ label, onClick, danger }) {
  return (
    <button onClick={onClick} style={{ textAlign: "left", background: "#fff", border: `1px solid ${danger ? "#f3c1c1" : T.line}`,
      borderRadius: 16, padding: "15px 16px", fontSize: 15.5, cursor: "pointer", boxShadow: T.soft,
      color: danger ? "#c0392b" : T.ink, display: "flex", justifyContent: "space-between", alignItems: "center" }}>
      {label} <ChevronRight size={18} color={T.sub} />
    </button>
  );
}

function MultiSelect({ opts, value, onChange, onNext }) {
  const toggle = (o) => onChange(value.includes(o) ? value.filter((x) => x !== o) : [...value, o]);
  return (
    <div>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginBottom: 14 }}>
        {opts.map((o) => {
          const on = value.includes(o);
          return (
            <button key={o} onClick={() => toggle(o)} style={{ borderRadius: 999, padding: "10px 15px", fontSize: 14,
              cursor: "pointer", border: `1px solid ${on ? T.green : T.line}`, background: on ? T.green : "#fff",
              color: on ? "#fff" : T.ink, boxShadow: on ? "none" : T.soft }}>{o}</button>
          );
        })}
      </div>
      <Btn onClick={onNext}>Continue</Btn>
    </div>
  );
}

function fallbackPlan(name, answers = {}) {
  const focuses = ["Landing gently", "Steady footing", "One thing at a time", "Reaching out", "Practical ground", "Kinder self-talk", "Connection", "Looking forward"];
  const skills = [
    ["Choose one tiny morning anchor — water, medication if prescribed, a shower, or opening the curtains.", "Notice one good thing, however small, and tell AI Nicolas how today is going."],
    ["Pick one repeatable anchor for the day and try it at roughly the same time.", "Write down one small win before bed and check in with one safe person."],
    ["Name the biggest problem on your mind and break it into one next step only.", "Practise one small boundary: pause, say no, ask for time, or make a clear request."],
    ["Write down two people or places you could reach out to when you need company.", "Ask one safe person for a simple check-in, and message the real Juan in the app if you want a human-team connection."],
    ["Choose one practical task that would make this week 1% easier.", "Write one small goal that matters to you and ask Mick for help if it involves bills, housing, or paperwork."],
    ["Notice one harsh thought and answer it as fairly as you would answer a mate.", "Ask Carlos for one calming tool, then practise it once when you are not already overwhelmed."],
    ["Have one honest conversation with someone in your corner, with Lila available to help prepare.", "Offer or receive one small piece of support without trying to fix everything."],
    ["Look back at what helped, what did not, and what you want to keep.", "Choose one next-week action that protects your momentum and celebrate the effort you put in."],
  ];
  const walkProgression = [
    "Five minutes before you leave, get ready slowly, then take a gentle 20-minute walk. If energy is low, split it into two 10-minute walks.",
    "Get your shoes and water ready five minutes early, then take a relaxed 20-minute walk and notice one landmark.",
    "Prepare five minutes before leaving, then take a 20-minute walk with one short stretch of purposeful pace if comfortable.",
    "Start your five-minute pre-routine, then take a 20-minute walk somewhere with a little fresh air or friendly activity around you.",
    "Get ready five minutes early, then take a 20-minute walk and gently choose a slightly longer route if it feels right.",
    "Use the five-minute pre-routine, then take a 20-minute walk with two brief purposeful sections, returning to an easy pace whenever needed.",
    "Prepare five minutes before leaving, then take a 20-minute walk toward a small destination that helps you feel connected to the world.",
    "Get ready five minutes early, then take a 20-minute walk and notice how your route, pace, or confidence has changed since Week 1.",
  ];
  const dailyRhythm = [
    "Notice one good thing and tell AI Nicolas how the morning is starting.",
    "Check in with one safe person, even if it is only a short message.",
    "Choose one small win and write down the tiniest next step.",
    "Pause and notice what your body and mind need before choosing today’s task.",
    "Tell Nicolas, Carlos, or someone safe one thing you managed this week.",
    "Notice one moment that felt a little easier, lighter, or more hopeful.",
    "Look back at the week with kindness: what helped, what was hard, and what can wait?",
  ];
  const weeks = focuses.map((focus, wi) => ({
    n: wi + 1,
    focus,
    days: Array.from({ length: 7 }, (_, di) => {
      const tasks = [
        dailyRhythm[di],
        walkProgression[wi],
        skills[wi][di % 2],
      ];
      const varied = [
        "Write or voice a short Journal entry about what is taking up space in your head.",
        "Capture one Fleeting Thought in the Journal — no need to turn it into a full entry.",
        "Play one of the Games & Puzzles for 10–15 minutes as a deliberate reset.",
        "Open the Toolkit and try one activity you have not used yet.",
        "Ask Carlos one honest question about this week’s focus.",
        "Check in with AI Nicolas and tell him one thing you managed today.",
        "Message the real Juan through the app if you would like a human-team check-in.",
        "Look at the Resilience Hub Facebook group and notice one post or conversation that feels welcoming.",
        "If you feel ready, react to or support one post in the Resilience Hub Facebook group — no need to write anything yet.",
        "If you feel comfortable, consider making one simple post in the Resilience Hub Facebook group, such as saying hello or sharing a small win.",
        "If it feels like a brave but useful step, look up the South West Sydney Men’s Shed and consider calling or visiting — there is no pressure to commit.",
        "Write down one small win and one tiny next step for tomorrow.",
      ];
      if (di === 0) tasks.push(wi === 0 ? "Tell AI Nicolas what would make today feel a little safer or steadier." : `Check in with one safe person, or say hi to AI Nicolas about Week ${wi + 1}.`);
      if (di === 6) tasks.push(varied[(wi * 2) % varied.length]);
      if ([2, 4].includes(di)) tasks[2] = varied[(wi * 3 + di) % varied.length];
      if (di === 5 && wi >= 3) tasks[2] = wi === 3 ? varied[7] : wi === 4 ? varied[8] : wi === 5 ? varied[9] : wi === 6 ? varied[10] : varied[11];
      if ([1, 3, 5].includes(wi) && di === 0) tasks.unshift("Plan review — say 'Plan Review' to Carlos to check in on how your plan's going and reshape it if needed.");
      return { d: di + 1, tasks: tasks.slice(0, 3) };
    }),
  }));
  const goal = answers?.goal ? ` You said you would like “${String(answers.goal).slice(0, 120)}” to feel different.` : "";
  return { summary: `Here's a practical eight-week plan for you, ${name || "friend"}. It grows slowly, keeps walking and connection at the centre, and leaves room for real life — you do not have to do it perfectly.${goal} If something does not fit, ask Carlos for a plan review and we will adjust it.`, startedAt: Date.now(), weeks };
}

/* ---------- hub / dashboard ---------- */
/* ---------- games & puzzles ---------- */
const GAMES = [
  { id: "sloanefox", title: "Sloane Fox: Stand Together", blurb: "Side-scrolling co-op — stand together through five fronts.",
    tag: "Arcade", file: "sloanefox.html", tint: "#12242a", ic: "#2ee6d6" },
  { id: "neojack", title: "Neo Jack: Sky Defender", blurb: "Juan's arcade shooter — dodge, blast, survive.",
    tag: "Arcade", file: "neojack.html", tint: "#1a1030", ic: "#ff3355" },
  { id: "sudoku", title: "Sudoku", blurb: "Classic number puzzle — easy, medium & hard.",
    tag: "Puzzle", file: "sudoku.html", tint: "#e7f0ea", ic: "#37a065" },
  { id: "wordsearch", title: "Word Search", blurb: "Find the hidden words — calm, themed grids.",
    tag: "Puzzle", file: "wordsearch.html", tint: "#e3eef6", ic: "#3f6faf" },
  { id: "crossword", title: "Mini Crossword", blurb: "A quick 5×5 — every row and column is a word.",
    tag: "Puzzle", file: "crossword.html", tint: "#e8f2ec", ic: "#2c7d50" },
];

function GamesPage({ gameScores, onScore, getProgress, onSaveProgress, onClearProgress, onBack }) {
  const [open, setOpen] = useState(null);
  const game = GAMES.find((g) => g.id === open);
  const frameRef = useRef(null);
  const scoresRef = useRef(gameScores || {});
  scoresRef.current = gameScores || {};

  // Bridge: games (in the iframe) request/report scores & progress via postMessage.
  useEffect(() => {
    function onMsg(e) {
      const d = e.data;
      if (!d || typeof d !== "object") return;
      const post = (msg) => {
        try { frameRef.current && frameRef.current.contentWindow &&
          frameRef.current.contentWindow.postMessage(msg, "*"); } catch {}
      };
      if (d.type === "rh-get-best") {
        post({ type: "rh-best", game: d.game, best: scoresRef.current[d.game] ?? null });
      } else if (d.type === "rh-score") {
        const nb = onScore ? onScore(d.game, Number(d.value), d.mode) : null;
        post({ type: "rh-best", game: d.game, best: nb });
      } else if (d.type === "rh-get-progress") {
        post({ type: "rh-progress", game: d.game, state: getProgress ? getProgress(d.game) : null });
      } else if (d.type === "rh-save-progress") {
        if (onSaveProgress) onSaveProgress(d.game, d.state);
      } else if (d.type === "rh-clear-progress") {
        if (onClearProgress) onClearProgress(d.game);
      }
    }
    window.addEventListener("message", onMsg);
    return () => window.removeEventListener("message", onMsg);
  }, [onScore, getProgress, onSaveProgress, onClearProgress]);

  if (game) {
    return (
      <>
        <Brand right={<BackBtn onBack={() => setOpen(null)} label="Games & Puzzles" />} />
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", margin: "2px 2px 10px" }}>
          <div style={{ fontWeight: 800, fontSize: 17 }}>{game.title}</div>
          <button onClick={() => { try { window.open(game.file, "_blank", "noopener"); } catch {} }}
            style={{ display: "inline-flex", alignItems: "center", gap: 5, background: "none", border: "none",
              color: T.green, fontWeight: 600, fontSize: 12.5, cursor: "pointer" }}>
            Full screen <ExternalLink size={14} />
          </button>
        </div>
        <div className="rh-game-wrap" style={{ borderRadius: 18, overflow: "hidden", boxShadow: T.soft, background: "#07070c", border: `1px solid ${T.line}` }}>
          <iframe ref={frameRef} src={game.file} title={game.title} allow="fullscreen; autoplay"
            className="rh-game-frame"
            style={{ width: "100%", height: "72vh", border: "none", display: "block" }} />
        </div>
        <p style={{ fontSize: 11.5, color: T.sub, textAlign: "center", marginTop: 10, lineHeight: 1.5 }}>
          Tip: tap "Full screen" for a bigger view. Your best scores — and any puzzle in progress — are saved just for you.
        </p>
        <Disclaimer />
      </>
    );
  }

  return (
    <>
      <Brand right={<BackBtn onBack={onBack} />} />
      <SectionTitle>Games &amp; puzzles</SectionTitle>
      <p style={{ fontSize: 13.5, color: T.sub, margin: "0 2px 16px", lineHeight: 1.5 }}>
        A little light relief. Sometimes a few minutes of something fun is exactly what the day needs.
      </p>
      <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
        {GAMES.map((g) => (
          <button key={g.id} onClick={() => setOpen(g.id)} style={{ width: "100%", textAlign: "left", cursor: "pointer",
            border: "none", background: T.card, borderRadius: 18, padding: 16, boxShadow: T.soft,
            display: "flex", alignItems: "center", gap: 14 }}>
            <div style={{ width: 52, height: 52, borderRadius: 14, background: g.tint, display: "grid", placeItems: "center", flexShrink: 0 }}>
              <Gamepad2 size={26} color={g.ic} />
            </div>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontWeight: 700, fontSize: 15.5 }}>{g.title}</div>
              <div style={{ fontSize: 13, color: T.sub }}>{g.blurb}</div>
              <div style={{ display: "inline-block", marginTop: 6, fontSize: 11, fontWeight: 700, color: T.greenDk,
                background: "#e7f4ec", borderRadius: 999, padding: "2px 9px" }}>{g.tag}</div>
            </div>
            <ChevronRight size={20} color={T.sub} />
          </button>
        ))}
      </div>
      <Disclaimer />
    </>
  );
}

/* ---------- merch store ---------- */
const MERCH_URL = "https://www.sloanefox.com.au/";
const MERCH_ITEMS = [
  { name: "Logo Tee (Entry Level)", price: "$50", img: "/merch/sloane-fox-logo.jpg", url: "https://www.sloanefox.com.au/products/sloane-fox-logo-tee-entry-level" },
  { name: "Power Within Edition", price: "$80", img: "/merch/sloane-fox-logo.jpg", url: "https://www.sloanefox.com.au/products/sloane-fox-power-within-edition" },
  { name: "SLR 5000 Resilience Edition", price: "$80", img: "/merch/sloane-fox-logo.jpg", url: "https://www.sloanefox.com.au/products/sloane-fox-slr-5000-resilience-edition" },
  { name: "Snake Knot Edition", price: "$80", img: "/merch/sloane-fox-logo.jpg", url: "https://www.sloanefox.com.au/products/sloane-fox-snake-knot-edition" },
  { name: "Your Past Built You Edition", price: "$80", img: "/merch/sloane-fox-logo.jpg", url: "https://www.sloanefox.com.au/products/your-past-built-you-edition" },
  { name: "Choose Your Edition Tee", price: "$80", img: "/merch/choose-your-edition-new.jpg", url: "https://www.sloanefox.com.au/products/sloane-fox-pick-your-style-heavyweight-tee" },
  { name: "Female Fox Edition Tee", price: "$80", img: "/merch/vixen-edition.jpg", url: "https://www.sloanefox.com.au/products/sloane-fox-heavyweight-women-s-tee" },
  { name: "Gold Edition Tee", price: "$80", img: "/merch/gold-edition.jpg", url: "https://www.sloanefox.com.au/products/sloane-fox-gold-edition-heavyweight-tee" },
  { name: "Premium 400GSM Hoodie", price: "$110", img: "/merch/hoodie-400gsm.jpg", url: "https://www.sloanefox.com.au/products/sloane-fox-400gsm-hoodie" },
  { name: "Relaxed Cuffless Track Pants", price: "$70", img: "/merch/track-pants-320gsm.jpg", url: "https://www.sloanefox.com.au/products/sloane-fox-track-pants" },
  { name: "Vertical Logo Edition Tee", price: "$80", img: "/merch/built-not-bought.jpg", url: "https://www.sloanefox.com.au/products/sloane-fox-built-not-bought-heavyweight-tee" },
  { name: "You Been Passed by the Fox Tee", price: "$80", img: "/merch/og-edition.jpg", url: "https://www.sloanefox.com.au/products/sloane-fox-you-been-passed-by-the-fox-premium-280gsm-heavyweight-tee" },
];

function MerchPage({ onBack }) {
  return (
    <>
      <Brand right={<BackBtn onBack={onBack} />} />
      <SectionTitle>Sloane Fox merch</SectionTitle>
      <div style={{ background: "linear-gradient(160deg, #26232c, #3a3550)", color: "#fff", borderRadius: 20,
        padding: "18px 18px", boxShadow: T.soft, marginBottom: 14 }}>
        <div style={{ fontSize: 18, fontWeight: 800, marginBottom: 4 }}>Built Not Bought</div>
        <p style={{ fontSize: 13.5, lineHeight: 1.55, margin: 0, opacity: 0.9 }}>
          Premium 280GSM heavyweight streetwear, built on resilience. <strong>Every piece supports The Resilience Hub</strong> —
          so wearing it helps keep this whole thing running.
        </p>
      </div>

      <div style={{ fontWeight: 700, margin: "0 2px 8px" }}>Featured pieces</div>
      <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
        {MERCH_ITEMS.map((it) => (
          <a key={it.name} href={it.url} target="_blank" rel="noopener noreferrer"
            style={{ display: "block", background: T.card, borderRadius: 18, overflow: "hidden",
              boxShadow: T.soft, textDecoration: "none", color: T.ink }}>
            <div style={{ width: "100%", height: 230, background: "#efeaf5", overflow: "hidden" }}>
              <img src={it.img} alt={it.name} loading="lazy"
                style={{ width: "100%", height: "100%", objectFit: "cover", objectPosition: "center top", display: "block" }} />
            </div>
            <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "12px 14px" }}>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontWeight: 700, fontSize: 15 }}>{it.name}</div>
                <div style={{ fontSize: 13.5, color: T.green, fontWeight: 700 }}>{it.price}</div>
              </div>
              <span style={{ display: "inline-flex", alignItems: "center", gap: 5, fontSize: 13, fontWeight: 600, color: T.sub }}>
                View <ExternalLink size={15} />
              </span>
            </div>
          </a>
        ))}
      </div>

      <a href={MERCH_URL} target="_blank" rel="noopener noreferrer"
        style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 8, marginTop: 16,
          background: `linear-gradient(180deg, #3fb072, ${T.green})`, color: "#fff", textDecoration: "none",
          borderRadius: 16, padding: "15px", fontSize: 16, fontWeight: 800, boxShadow: "0 10px 24px rgba(55,160,101,0.3)" }}>
        <ShoppingBag size={18} /> Shop the full store <ExternalLink size={16} />
      </a>

      <div style={{ display: "flex", gap: 8, marginTop: 12 }}>
        <a href={`${MERCH_URL}collections/all`} target="_blank" rel="noopener noreferrer"
          style={{ flex: 1, textAlign: "center", background: T.card, borderRadius: 12, padding: "11px", fontSize: 13,
            fontWeight: 600, color: T.ink, textDecoration: "none", boxShadow: T.soft, display: "inline-flex", alignItems: "center", justifyContent: "center", gap: 5 }}>All apparel <ExternalLink size={14} /></a>
        <a href={`${MERCH_URL}policies/shipping-policy`} target="_blank" rel="noopener noreferrer"
          style={{ flex: 1, textAlign: "center", background: T.card, borderRadius: 12, padding: "11px", fontSize: 13,
            fontWeight: 600, color: T.ink, textDecoration: "none", boxShadow: T.soft, display: "inline-flex", alignItems: "center", justifyContent: "center", gap: 5 }}>Shipping <ExternalLink size={14} /></a>
        <a href={`${MERCH_URL}pages/contact`} target="_blank" rel="noopener noreferrer"
          style={{ flex: 1, textAlign: "center", background: T.card, borderRadius: 12, padding: "11px", fontSize: 13,
            fontWeight: 600, color: T.ink, textDecoration: "none", boxShadow: T.soft, display: "inline-flex", alignItems: "center", justifyContent: "center", gap: 5 }}>Contact <ExternalLink size={14} /></a>
      </div>

      <p style={{ fontSize: 11.5, color: T.sub, textAlign: "center", marginTop: 16, lineHeight: 1.5 }}>
        Shopping and checkout happen securely on our Shopify store, which opens in a new tab.
      </p>
    </>
  );
}

/* ---------- Your 8-week program page ---------- */
function ProgramPage({ profile, plan, progress, saveProgress, answers, journalCount, chats, onSaveChat, memories, onConversation, voiceOn, setVoiceOn, responseSpeed, speechLang, onOpenTool, onOpenGames, persona, onOpenChat, onOpenJournal, onStartPlan, onResetPlan, isSignupLanding, onBack, emotionAwareSupportOn = false }) {
  const [coachOpen, setCoachOpen] = useState(false);
  const programWelcome = PROGRAM_WELCOME_TEXT;
  const spokenProgramWelcome = spokenIntro("plan", programWelcome, speechLang);
  const programVoice = { ...CHARS.carlos, ttsMaxChars: 260 };
  const firstProgramWelcomeChunk = splitForTts(spokenProgramWelcome, 260)[0] || spokenProgramWelcome;
  const { speak: speakProgramWelcome, stop: stopProgramWelcome, prefetch: prefetchProgramWelcome } = useVoice(voiceOn);
  useEffect(() => {
    if (!voiceOn || !__autoIntroVoiceOn) return undefined;
    // Begin the voice request as soon as the page mounts. The in-flight cache
    // lets the later playback call reuse this request instead of starting a
    // second network round-trip.
    prefetchProgramWelcome(firstProgramWelcomeChunk, programVoice);
    const timer = setTimeout(() => speakProgramWelcome(spokenProgramWelcome, programVoice), 60);
    return () => { clearTimeout(timer); stopProgramWelcome(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [voiceOn, speechLang]);
  const weeks = plan?.weeks || [];
  // User-created tasks live inside the existing progress object so they follow
  // the same encrypted local/cloud persistence as plan completion.
  const customTasks = Array.isArray(progress?.__customTasks) ? progress.__customTasks : [];
  const customTasksForDay = (weekNumber, dayNumber) => customTasks.filter((task) => task.week === weekNumber && task.day === dayNumber);
  const customTaskKey = (task) => `custom:${task.id}`;
  const selfDirectedPrompt = (weekNumber) => weekNumber <= 2
    ? "You can add one small task of your own whenever you like — even something simple counts."
    : weekNumber <= 5
      ? "Try adding one task that matters to you alongside the plan. Your own ideas belong here too."
      : "As the plan becomes a support rather than a crutch, try choosing more of today’s tasks yourself."
  // Support day-based plans ({days:[{d,tasks:[]}]}) and legacy step-based plans ({steps:[]}).
  const weekTaskKeys = (w) => {
    if (Array.isArray(w.days)) {
      const keys = [];
      w.days.forEach((day) => {
        (day.tasks || []).forEach((_, ti) => keys.push(`w${w.n}d${day.d}t${ti}`));
        customTasksForDay(w.n, day.d).forEach((task) => keys.push(customTaskKey(task)));
      });
      return keys;
    }
    return [...(w.steps || []).map((_, si) => `w${w.n}s${si}`), ...customTasks.filter((task) => task.week === w.n).map(customTaskKey)];
  };
  const allKeys = weeks.flatMap(weekTaskKeys);
  const answerHas = (key, value) => {
    const selected = answers?.[key];
    if (Array.isArray(selected)) return selected.includes(value);
    if (typeof selected === "number") {
      const question = QUESTIONS.find((q) => q.key === key);
      return question?.opts?.[selected] === value;
    }
    return selected === value;
  };
  const weeklyExtras = (weekNumber) => {
    const areas = Array.isArray(answers?.areas) ? answers.areas : [];
    const coping = Array.isArray(answers?.coping) ? answers.coping : [];
    const gentle = answerHas("pace", "Small, gentle steps") || answerHas("energy", "Running low") || answerHas("energy", "Empty") || answerHas("mood", "Really rough");
    const challenge = answerHas("pace", "Push me a bit") || answerHas("pace", "A steady challenge") || answerHas("energy", "Good");
    const extras = [];
    if (areas.includes("Feeling alone") || answerHas("support", "Not really anyone")) extras.push("Send one low-pressure message to someone safe, or spend ten minutes somewhere you feel around other people.");
    if (areas.includes("Money") || areas.includes("Housing") || areas.includes("Work / no work") || areas.includes("Legal or justice stuff")) extras.push("Choose one practical loose end and write down the very next step — no need to solve the whole thing today.");
    if (areas.includes("Relationships") || areas.includes("Family")) extras.push("Notice one conversation that could be made 10% easier by choosing a calmer time, a shorter message, or a clearer boundary.");
    if (areas.includes("Health") || answerHas("sleep", "Not great") || answerHas("sleep", "Barely sleeping")) extras.push("Create a small wind-down cue for tonight: lower one light, put your phone down for five minutes, or make a warm drink.");
    if (coping.includes("Exercise or the outdoors")) extras.push("Take a short walk or step outside and notice three things you can see, hear, and feel.");
    if (coping.includes("Music or games")) extras.push("Use one song or a short game as a deliberate reset, then notice whether your body feels any different afterwards.");
    if (coping.includes("Talking to someone")) extras.push("Ask a trusted person one honest, simple question: ‘Can you check in with me later today?’");
    if (coping.includes("Bottling it up")) extras.push("Write three words for how today actually feels. You do not have to explain them or share them.");
    if (answers?.goal) extras.push(`Take one tiny action that points towards your goal: “${String(answers.goal).slice(0, 110)}”.`);
    if (!extras.length) extras.push("Notice one moment this week when things felt a little easier, even if it only lasted a minute.");
    const offset = Math.max(0, (weekNumber - 1) % extras.length);
    const ordered = extras.slice(offset).concat(extras.slice(0, offset));
    return gentle ? ordered.slice(0, 1) : challenge ? ordered.slice(0, 2) : ordered.slice(0, 1);
  };
  const extraKeys = weeks.flatMap((w) => weeklyExtras(w.n).map((_, i) => `w${w.n}extra${i}`));
  const trackedKeys = [...allKeys, ...extraKeys];
  const doneCount = trackedKeys.filter((k) => progress[k]).length;
  const totalSteps = trackedKeys.length;
  const completedWeeks = weeks.filter((w) => weekTaskKeys(w).every((k) => progress[k])).length;
  const planStart = plan?.startedAt ? new Date(plan.startedAt) : null;
  const localCalendarDayForProgress = (value) => {
    const date = new Date(value);
    return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
  };
  const elapsedPlanDayForProgress = planStart && !Number.isNaN(planStart.getTime())
    ? Math.min(weeks.length * 7, Math.max(1, Math.floor((localCalendarDayForProgress(Date.now()) - localCalendarDayForProgress(planStart)) / 86400000) + 1))
    : null;
  const calendarWeekForProgress = elapsedPlanDayForProgress ? Math.ceil(elapsedPlanDayForProgress / 7) : 1;
  // A week can advance either because the person completed it or because the
  // calendar reached the next week. This keeps optional plans moving without
  // making someone finish every task before seeing the next week's structure.
  const currentWeek = Math.min(weeks.length || 1, Math.max(1 + completedWeeks, calendarWeekForProgress));
  const currentWeekData = weeks.find((w) => w.n === currentWeek) || weeks[0];
  const currentWeekKeys = currentWeekData ? [...weekTaskKeys(currentWeekData), ...weeklyExtras(currentWeekData.n).map((_, i) => `w${currentWeekData.n}extra${i}`)] : [];
  const currentWeekDone = currentWeekKeys.filter((k) => progress[k]).length;
  const overallPct = totalSteps ? Math.round((doneCount / totalSteps) * 100) : 0;
  const planComplete = totalSteps > 0 && doneCount >= totalSteps;
  const weekPct = currentWeekKeys.length ? Math.round((currentWeekDone / currentWeekKeys.length) * 100) : 0;
  const [wk, setWk] = useState(currentWeek);
  const [expandedDays, setExpandedDays] = useState({});
  const [dayCheckIns, setDayCheckIns] = useState({});
  const [customTaskText, setCustomTaskText] = useState("");
  const [customTaskDay, setCustomTaskDay] = useState(1);
  const [weeklyReflection, setWeeklyReflection] = useState("");
  const [calendarTick, setCalendarTick] = useState(0);
  const week = weeks.find((w) => w.n === wk);
  // Compare local calendar dates, not rolling 24-hour periods. If a plan was
  // started at 11:30pm, the next calendar day must become Day 2 at midnight.
  const localCalendarDay = (value) => {
    const date = new Date(value);
    return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
  };
  const elapsedPlanDay = planStart && !Number.isNaN(planStart.getTime())
    ? Math.min(weeks.length * 7, Math.max(1, Math.floor((localCalendarDay(Date.now()) - localCalendarDay(planStart)) / 86400000) + 1))
    : null;
  const calendarWeekNumber = elapsedPlanDay ? Math.ceil(elapsedPlanDay / 7) : currentWeek;
  const calendarDayNumber = elapsedPlanDay ? ((elapsedPlanDay - 1) % 7) + 1 : 1;
  const activeDayNumber = week?.days?.length
    ? (week.n === calendarWeekNumber ? calendarDayNumber : week.n < calendarWeekNumber ? week.days[week.days.length - 1].d : week.days[0].d)
    : 1;
  const dayKey = (weekNumber, dayNumber) => `w${weekNumber}d${dayNumber}`;
  const isDayExpanded = (weekNumber, dayNumber) => dayNumber === activeDayNumber ? true : Boolean(expandedDays[dayKey(weekNumber, dayNumber)]);
  const toggleDay = (weekNumber, dayNumber) => setExpandedDays((old) => ({ ...old, [dayKey(weekNumber, dayNumber)]: !old[dayKey(weekNumber, dayNumber)] }));
  useEffect(() => {
    const days = week?.days || [];
    if (days.length && !days.some((day) => day.d === customTaskDay)) setCustomTaskDay(activeDayNumber || days[0].d);
  }, [wk, activeDayNumber, week?.days, customTaskDay]);
  useEffect(() => {
    // When a new week becomes current, open it automatically. Do not pull the
    // person backwards if they deliberately browse an earlier week.
    if (currentWeek > wk) {
      setWk(currentWeek);
      setExpandedDays({});
    }
  }, [currentWeek, wk]);
  useEffect(() => {
    if (!planStart || !plan) return undefined;
    const now = new Date();
    const nextMidnight = new Date(now);
    nextMidnight.setHours(24, 0, 0, 50);
    const timer = setTimeout(() => { setCalendarTick((value) => value + 1); setExpandedDays({}); }, Math.max(1000, nextMidnight.getTime() - now.getTime()));
    return () => clearTimeout(timer);
  }, [plan?.startedAt, calendarTick]);
  const walkTaskKeys = week ? weekTaskKeys(week).filter((k) => {
    const match = k.match(/^w(\d+)d(\d+)t(\d+)$/); if (!match) return false;
    const day = week.days?.find((d) => String(d.d) === match[2]);
    const task = day?.tasks?.[Number(match[3])];
    return /walk|walking/i.test(String(task)) && /20\s*[- ]?minute|20\s*min/i.test(String(task));
  }) : [];
  const walkDone = walkTaskKeys.filter((k) => progress[k]).length;
  const toggle = (key) => saveProgress({ ...progress, [key]: !progress[key] });
  const addCustomTask = () => {
    const text = customTaskText.trim();
    if (!text) return;
    const targetDay = week?.days?.some((day) => day.d === customTaskDay) ? customTaskDay : (week?.days?.[0]?.d || 1);
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    saveProgress({ ...progress, __customTasks: [...customTasks, { id, text, week: wk, day: targetDay, createdAt: Date.now() }] });
    setCustomTaskText("");
    setExpandedDays((old) => ({ ...old, [dayKey(wk, targetDay)]: true }));
  };
  const removeCustomTask = (task) => {
    const next = customTasks.filter((item) => item.id !== task.id);
    const nextProgress = { ...progress, __customTasks: next };
    delete nextProgress[customTaskKey(task)];
    if (nextProgress.__customTaskReflections) {
      nextProgress.__customTaskReflections = { ...nextProgress.__customTaskReflections };
      delete nextProgress.__customTaskReflections[task.id];
    }
    saveProgress(nextProgress);
  };
  const setCustomTaskReflection = (task, value) => saveProgress({
    ...progress,
    __customTaskReflections: { ...(progress.__customTaskReflections || {}), [task.id]: value },
  });
  const saveWeeklyReflection = () => {
    const value = weeklyReflection.trim();
    if (!value) return;
    saveProgress({ ...progress, __weeklyReflections: { ...(progress.__weeklyReflections || {}), [wk]: value } });
  };
  const coachWeek = week || weeks[0];
  const coachContext = coachWeek ? `You are guiding the person from inside their 8-week plan. They are currently viewing Week ${coachWeek.n}, focused on “${coachWeek.focus}”. Their visible tasks are: ${Array.isArray(coachWeek.days) ? coachWeek.days.flatMap((d) => d.tasks || []).join("; ") : (coachWeek.steps || []).join("; ")}. Help them understand the purpose of this week, answer questions, make tasks feel manageable, and offer gentle, practical advice. Do not pressure them to complete anything. If they are struggling, help them choose one small next step. You can suggest that they tick off a task only when they feel it is genuinely done. This is supportive guidance, not therapy, diagnosis, or a clinical treatment plan.` : "You are helping the person understand and use their personalised 8-week plan. Keep your guidance gentle, practical, and collaborative.";

  // Dates: derived from when the plan was built (older plans without a start date just show no dates).
  const started = plan?.startedAt ? new Date(plan.startedAt) : null;
  const addDays = (dt, n) => { const d = new Date(dt); d.setDate(d.getDate() + n); return d; };
  const fmtD = (dt) => dt ? dt.toLocaleDateString("en-AU", { weekday: "short", day: "2-digit", month: "2-digit", year: "numeric" }) : "";
  const weekStart = (n) => started ? addDays(started, (n - 1) * 7) : null;
  const dayDate = (n, d) => started ? addDays(started, (n - 1) * 7 + (d - 1)) : null;
  const planEnd = started ? addDays(started, (weeks.length || 8) * 7 - 1) : null;

  const checkInKey = (weekNumber, dayNumber) => `w${weekNumber}d${dayNumber}`;
  const pacedDayNumber = week?.days?.some((day) => day.d === activeDayNumber) ? activeDayNumber : week?.days?.[0]?.d;
  const activeDayCheckIn = pacedDayNumber ? dayCheckIns[checkInKey(wk, pacedDayNumber)] : null;
  const checkInOptions = [
    { key: "overwhelmed", label: "Really overwhelmed", note: "We’ll keep today to one tiny grounding step." },
    { key: "low", label: "Low or flat", note: "We’ll keep the pace gentle and simple." },
    { key: "steady", label: "Steady enough", note: "We’ll take the day one step at a time." },
    { key: "ready", label: "Ready for a little more", note: "We can try one small stretch if it feels right." },
  ];
  const setDayCheckIn = (dayNumber, value) => setDayCheckIns((old) => ({ ...old, [checkInKey(wk, dayNumber)]: value }));

  const TaskRow = ({ label, k }) => {
    const on = progress[k];
    const toolKey = taskToolKey(label);
    const actionLabel = toolKey === "journal" ? "Open Journal" : toolKey === "games" ? "Open Games" : toolKey === "toolkit" ? "Open Toolkit" : toolKey ? `Open ${TOOLS.find((item) => item.key === toolKey)?.title || "tool"}` : null;
    const openTaskTool = () => {
      if (toolKey === "journal") { onOpenJournal && onOpenJournal(); return; }
      if (toolKey === "games") { onOpenGames && onOpenGames(); return; }
      if (toolKey === "toolkit") { onOpenTool && onOpenTool("toolkit"); return; }
      if (toolKey) onOpenTool && onOpenTool(toolKey);
    };
    return (
      <div style={{ display: "flex", gap: 9, alignItems: "flex-start", width: "100%", padding: "8px 0", fontSize: 14.5, color: on ? T.sub : T.ink }}>
        <button onClick={() => toggle(k)} aria-label={on ? `Mark incomplete: ${label}` : `Mark complete: ${label}`} style={{ display: "flex", gap: 10, alignItems: "flex-start", flex: 1, minWidth: 0, textAlign: "left", background: "none", border: "none", cursor: "pointer", padding: 0, color: "inherit", font: "inherit" }}>
          {on ? <CheckCircle2 size={20} color={T.green} style={{ flexShrink: 0, marginTop: 1 }} />
            : <Circle size={20} color="#cfc6da" style={{ flexShrink: 0, marginTop: 1 }} />}
          <span style={{ textDecoration: on ? "line-through" : "none" }}>{label}</span>
        </button>
        {actionLabel && <button onClick={openTaskTool} aria-label={`${actionLabel}: ${label}`} style={{ flexShrink: 0, border: `1px solid ${T.line}`, borderRadius: 999, background: "#fff", color: T.greenDk, padding: "5px 8px", fontSize: 11, fontWeight: 800, cursor: "pointer", whiteSpace: "nowrap" }}>{actionLabel}</button>}
      </div>
    );
  };

  return (
    <>
      <Brand right={<BackBtn onBack={onBack} label={isSignupLanding ? "Explore The App" : "Hub"} />} />
      <SectionTitle>Your 8-Week Plan</SectionTitle>
      <div className="rh-in" style={{ display: "flex", gap: 11, alignItems: "center", margin: "0 0 14px" }}>
        <Portrait src={CHARS.carlos.img} name="Carlos" size={58} speaking={false} tint={CHARS.carlos.tint} />
        <div style={{ background: "linear-gradient(120deg, #eaf3fb, #fff)", border: `1px solid ${T.line}`, borderRadius: 17, padding: "11px 13px", boxShadow: T.soft, fontSize: 13.5, color: T.ink, lineHeight: 1.48 }}>Here's your personal 8-week pathway. It grows with you, at your own pace. Whenever you're ready — we'll get started together. Where would you like to begin first?</div>
      </div>

      {!plan && (
        <div style={{ background: "linear-gradient(160deg, #eafaf0, #ffffff)", border: `1px solid ${T.line}`,
          borderRadius: 20, padding: 18, boxShadow: T.soft, marginBottom: 16 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 8 }}>
            <div style={{ width: 40, height: 40, borderRadius: 12, background: "#dcf0e4", display: "grid", placeItems: "center", flexShrink: 0 }}>
              <CalendarCheck size={20} color={T.greenDk} />
            </div>
            <div style={{ fontWeight: 800, fontSize: 17 }}>Ready for a plan?</div>
          </div>
          <p style={{ fontSize: 13.5, color: T.sub, lineHeight: 1.55, margin: "0 0 14px" }}>
            You haven't set up an 8-week plan yet — and there's no rush at all. Whenever you feel ready, Carlos will
            ask you a few questions and build one shaped around what you're dealing with, at your own pace.
          </p>
          <button onClick={onStartPlan}
            style={{ width: "100%", background: `linear-gradient(180deg, #3fb072, ${T.green})`, color: "#fff",
              border: "none", borderRadius: 14, padding: "14px", fontSize: 15.5, fontWeight: 800, cursor: "pointer",
              boxShadow: "0 8px 20px rgba(55,160,101,0.28)" }}>
            Build my 8-week plan
          </button>
        </div>
      )}

      {plan && (
      <div style={{ background: "linear-gradient(135deg, #205f48 0%, #347d62 54%, #4d9f68 100%)", color: "#fff", borderRadius: 24, padding: 17, boxShadow: "0 14px 30px rgba(32,95,72,0.22)", position: "relative", overflow: "hidden" }}>
        <div style={{ position: "absolute", width: 170, height: 170, borderRadius: "50%", right: -70, top: -90, background: "rgba(255,255,255,0.1)" }} />
        <div style={{ position: "relative", display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 12 }}>
          <div><div style={{ fontSize: 10.5, fontWeight: 900, letterSpacing: 1, textTransform: "uppercase", opacity: 0.78 }}>Your momentum</div><div style={{ fontSize: 24, fontWeight: 850, marginTop: 4 }}>{overallPct}% <span style={{ fontSize: 13, fontWeight: 600, opacity: 0.8 }}>complete</span></div></div>
          <div style={{ minWidth: 58, height: 58, borderRadius: "50%", border: "5px solid rgba(255,255,255,0.28)", borderTopColor: "#fff", display: "grid", placeItems: "center", fontSize: 13, fontWeight: 800 }}>{completedWeeks}/{weeks.length || 8}<span style={{ display: "block", fontSize: 8.5, fontWeight: 600, opacity: 0.8, marginTop: -16 }}>weeks</span></div>
        </div>
        <div style={{ position: "relative", marginTop: 13, height: 10, borderRadius: 999, background: "rgba(255,255,255,0.22)", overflow: "hidden" }}><div style={{ height: "100%", width: `${overallPct}%`, borderRadius: 999, background: "linear-gradient(90deg, #fff, #dff6d9)", transition: "width .4s" }} /></div>
        <div style={{ position: "relative", display: "flex", justifyContent: "space-between", marginTop: 12, fontSize: 11.5, opacity: 0.9 }}><span>Week {currentWeek} focus: {currentWeekData?.focus || "Getting started"}</span><span>{currentWeekDone}/{currentWeekKeys.length || 0} this week</span></div>
        <div style={{ position: "relative", display: "flex", gap: 5, marginTop: 14 }}>{weeks.map((w) => { const complete = weekTaskKeys(w).every((k) => progress[k]); const active = w.n === currentWeek; return <button key={w.n} onClick={() => { setWk(w.n); setExpandedDays({}); }} aria-label={`Open week ${w.n}`} style={{ flex: 1, height: 8, border: "none", borderRadius: 999, background: complete ? "#fff" : active ? "rgba(255,255,255,0.72)" : "rgba(255,255,255,0.2)", cursor: "pointer", padding: 0 }} />; })}</div>
        <div style={{ position: "relative", display: "flex", gap: 14, marginTop: 15, fontSize: 12 }}><span><strong style={{ fontSize: 16 }}>{journalCount}</strong><br /><span style={{ opacity: 0.78 }}>journal entries</span></span><span><strong style={{ fontSize: 16 }}>{currentWeekDone}</strong><br /><span style={{ opacity: 0.78 }}>this week</span></span><span><strong style={{ fontSize: 16 }}>{weekPct}%</strong><br /><span style={{ opacity: 0.78 }}>week progress</span></span></div>
        {started && <div style={{ position: "relative", fontSize: 11.5, opacity: 0.78, marginTop: 12, paddingTop: 10, borderTop: "1px solid rgba(255,255,255,0.2)" }}>Started {fmtD(started)} · Finishes around {fmtD(planEnd)}</div>}
      </div>
      )}

      {plan && (
        <>
          <SectionTitle>Your plan</SectionTitle>
          {plan.summary && <p style={{ fontSize: 13.5, color: T.ink, margin: "0 2px 12px", padding: "11px 13px", lineHeight: 1.5, background: "rgba(255,255,255,0.78)", border: `1px solid rgba(255,255,255,0.9)`, borderRadius: 16, boxShadow: "0 8px 20px rgba(8,57,48,0.12), inset 0 1px 0 rgba(255,255,255,0.72)" }}>{plan.summary}</p>}
          <button onClick={() => setCoachOpen(true)} style={{ width: "100%", border: `1px solid ${T.line}`, borderRadius: 18, padding: "13px 14px", background: "linear-gradient(120deg, #e7f5eb, #f5f8ff 72%, #fff)", boxShadow: T.soft, display: "flex", alignItems: "center", gap: 11, textAlign: "left", cursor: "pointer", marginBottom: 12 }}>
            <div style={{ width: 42, height: 42, borderRadius: 14, overflow: "hidden", background: "#e8f0fb", flexShrink: 0 }}><img src={CHARS.carlos.img} alt="Carlos" style={{ width: "100%", height: "100%", objectFit: "contain" }} /></div>
            <div style={{ flex: 1 }}><div style={{ fontWeight: 800, fontSize: 14.5 }}>Ask Carlos about this week</div><div style={{ fontSize: 12.5, color: T.sub, lineHeight: 1.35 }}>Questions, encouragement, or a gentler way through a task</div></div>
            <ChevronRight size={19} color={T.sub} />
          </button>
          <div style={{ background: "linear-gradient(135deg, #eef8f0 0%, #fff 68%, #fff3e7 100%)", border: `1px solid ${T.line}`, borderRadius: 20, padding: 15, boxShadow: T.soft, marginBottom: 12 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 9, marginBottom: 5 }}><Sparkles size={18} color={T.greenDk} /><div style={{ fontWeight: 800, fontSize: 15.5 }}>A little extra for this week</div></div>
            <div style={{ fontSize: 12.5, color: T.sub, lineHeight: 1.45, marginBottom: 7 }}>These are optional ways to make the plan feel more like yours. Pick what fits, leave what does not.</div>
            {weeklyExtras(wk).map((extra, ei) => <TaskRow key={extra} label={extra} k={`w${wk}extra${ei}`} />)}
            <div style={{ marginTop: 11, padding: 12, borderRadius: 17, background: "linear-gradient(135deg, #e7f6ec 0%, #f8fcf8 72%, #fff 100%)", border: "1px solid rgba(77,159,104,0.22)", boxShadow: "0 6px 14px rgba(77,159,104,0.08)" }}>
              <div style={{ display: "flex", alignItems: "center", gap: 9, marginBottom: 5 }}>
                <span style={{ width: 32, height: 32, borderRadius: 11, display: "grid", placeItems: "center", background: "#d2edda", color: T.greenDk }}><Plus size={18} strokeWidth={2.7} /></span>
                <div style={{ flex: 1 }}><div style={{ display: "flex", alignItems: "center", gap: 7, flexWrap: "wrap", fontWeight: 850, fontSize: 14 }}>Add your own task <span style={{ fontSize: 9.5, letterSpacing: 0.6, textTransform: "uppercase", color: T.greenDk, background: "rgba(255,255,255,0.78)", borderRadius: 999, padding: "3px 7px" }}>Your choice</span></div><div style={{ fontSize: 11.5, color: T.sub, marginTop: 2 }}>Small actions you choose count too.</div></div>
              </div>
              <div style={{ fontSize: 12, color: T.sub, lineHeight: 1.4, margin: "7px 0 9px 41px" }}>{selfDirectedPrompt(wk)}</div>
              {week?.days?.length > 0 && <label style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 7, fontSize: 12.5, color: T.ink, fontWeight: 750 }}>Add it to
                <select value={customTaskDay} onChange={(event) => setCustomTaskDay(Number(event.target.value))} aria-label="Choose which day to add your task to" style={{ flex: 1, border: "1px solid rgba(77,159,104,0.28)", borderRadius: 11, padding: "8px 9px", background: "rgba(255,255,255,0.86)", color: T.ink, font: "inherit", fontSize: 12.5, outline: "none" }}>
                  {week.days.map((day) => <option key={day.d} value={day.d}>Day {day.d}{started ? ` · ${fmtD(dayDate(week.n, day.d))}` : ""}</option>)}
                </select>
              </label>}
              <div style={{ display: "flex", gap: 7 }}>
                <input value={customTaskText} onChange={(event) => setCustomTaskText(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter") addCustomTask(); }} placeholder="Something you choose to do" aria-label="Add your own task" maxLength={140} style={{ flex: 1, minWidth: 0, border: "1px solid rgba(77,159,104,0.24)", borderRadius: 12, padding: "10px", background: "rgba(255,255,255,0.92)", color: T.ink, font: "inherit", fontSize: 12.5, outline: "none" }} />
                <button type="button" onClick={addCustomTask} disabled={!customTaskText.trim()} style={{ border: "none", borderRadius: 12, padding: "9px 13px", background: customTaskText.trim() ? "linear-gradient(135deg, #347d62, #4d9f68)" : "#cfcfcf", color: "#fff", fontWeight: 850, fontSize: 12, cursor: customTaskText.trim() ? "pointer" : "default", boxShadow: customTaskText.trim() ? "0 5px 11px rgba(52,125,98,0.22)" : "none" }}>Add</button>
              </div>
            </div>
            <div style={{ marginTop: 10, padding: 12, borderRadius: 17, background: "linear-gradient(135deg, #fff8e9 0%, #fffdf7 72%, #fff 100%)", border: "1px solid rgba(181,133,47,0.22)", boxShadow: "0 6px 14px rgba(181,133,47,0.07)" }}>
              <div style={{ display: "flex", alignItems: "center", gap: 9, marginBottom: 5 }}>
                <span style={{ width: 32, height: 32, borderRadius: 11, display: "grid", placeItems: "center", background: "#f8e7b7", color: "#9b761f" }}><Sparkles size={17} /></span>
                <div style={{ flex: 1 }}><div style={{ display: "flex", alignItems: "center", gap: 7, flexWrap: "wrap", fontWeight: 850, fontSize: 14 }}>What is actually helping? <span style={{ fontSize: 9.5, letterSpacing: 0.6, textTransform: "uppercase", color: "#9b761f", background: "rgba(255,255,255,0.78)", borderRadius: 999, padding: "3px 7px" }}>Notice &amp; adapt</span></div><div style={{ fontSize: 11.5, color: T.sub, marginTop: 2 }}>Your experience is useful information.</div></div>
              </div>
              <div style={{ fontSize: 12, color: T.sub, lineHeight: 1.4, margin: "7px 0 8px 41px" }}>A quick note can help you build your own playbook — not just complete a checklist.</div>
              <textarea value={weeklyReflection || progress.__weeklyReflections?.[wk] || ""} onChange={(event) => setWeeklyReflection(event.target.value)} onBlur={saveWeeklyReflection} placeholder="For example: walking helped more than I expected…" maxLength={280} rows={2} style={{ width: "100%", boxSizing: "border-box", resize: "vertical", border: "1px solid rgba(181,133,47,0.24)", borderRadius: 12, padding: "10px", background: "rgba(255,255,255,0.92)", color: T.ink, font: "inherit", fontSize: 12.5, outline: "none" }} />
            </div>
          </div>
          <div style={{ background: "linear-gradient(135deg, #f1f8f3, #ffffff 70%, #fff4e8)", border: `1px solid ${T.line}`, borderRadius: 20, padding: 15, boxShadow: T.soft, marginBottom: 12 }}>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12 }}><div style={{ display: "flex", alignItems: "center", gap: 9 }}><div style={{ width: 38, height: 38, borderRadius: 12, background: "#dff1e5", display: "grid", placeItems: "center" }}><Anchor size={19} color={T.greenDk} /></div><div><div style={{ fontWeight: 800, fontSize: 14.5 }}>Walking this week</div><div style={{ fontSize: 12, color: T.sub }}>A gentle daily rhythm</div></div></div><div style={{ fontWeight: 850, fontSize: 18, color: T.greenDk }}>{walkDone}/{walkTaskKeys.length || 7}<span style={{ fontSize: 11, fontWeight: 700, color: T.sub }}> walks</span></div></div>
            <div style={{ height: 8, borderRadius: 999, background: "#dfeee3", overflow: "hidden", marginTop: 13 }}><div style={{ width: `${walkTaskKeys.length ? (walkDone / walkTaskKeys.length) * 100 : 0}%`, height: "100%", borderRadius: 999, background: "linear-gradient(90deg, #4d9f68, #a8d49c)", transition: "width .35s" }} /></div>
            <div style={{ display: "flex", justifyContent: "space-between", marginTop: 7, fontSize: 11.5, color: T.sub }}><span>20 minutes each day</span><span>{walkTaskKeys.length ? Math.round((walkDone / walkTaskKeys.length) * 100) : 0}% complete</span></div>
          </div>
          <div style={{ background: T.card, borderRadius: 20, padding: 16, boxShadow: T.soft }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 10 }}>
              <button onClick={() => { setWk(Math.max(1, wk - 1)); setExpandedDays({}); }} disabled={wk <= 1} style={navBtn(wk <= 1)}><ChevronLeft size={18} /></button>
              <div style={{ textAlign: "center" }}>
                <div style={{ fontSize: 12, color: T.sub }}>Week {week?.n}</div>
                <div style={{ fontWeight: 700 }}>{week?.focus}</div>
                {started && week && <div style={{ fontSize: 11, color: T.sub, marginTop: 2 }}>{fmtD(weekStart(week.n))} – {fmtD(addDays(weekStart(week.n), 6))}</div>}
              </div>
              <button onClick={() => { setWk(Math.min(weeks.length, wk + 1)); setExpandedDays({}); }} disabled={wk >= weeks.length} style={navBtn(wk >= weeks.length)}><ChevronRight size={18} /></button>
            </div>

            {week && Array.isArray(week.days) ? (
              <>
                <div style={{ background: "linear-gradient(135deg, #fffaf0, #f1f8f3)", border: `1px solid ${T.line}`, borderRadius: 16, padding: 13, marginTop: 12 }}>
                  <div style={{ fontWeight: 800, fontSize: 14 }}>Before we choose today’s pace</div>
                  <div style={{ fontSize: 12.5, color: T.sub, lineHeight: 1.4, margin: "4px 0 9px" }}>How are you feeling right now? There’s no right answer, and this does not change your progress.</div>
                  <div style={{ display: "flex", flexWrap: "wrap", gap: 7 }}>{checkInOptions.map((option) => <button key={option.key} onClick={() => pacedDayNumber && setDayCheckIn(pacedDayNumber, option.key)} style={{ borderRadius: 999, border: `1px solid ${activeDayCheckIn === option.key ? T.green : T.line}`, background: activeDayCheckIn === option.key ? "#e1f2e6" : "#fff", color: T.ink, padding: "8px 10px", fontSize: 12, fontWeight: 700, cursor: "pointer" }}>{option.label}</button>)}</div>
                  {activeDayCheckIn && <div style={{ color: T.greenDk, fontSize: 12, marginTop: 8 }}>{checkInOptions.find((x) => x.key === activeDayCheckIn)?.note}</div>}
                </div>
                {week.days.map((day) => {
                  const isCurrent = day.d === activeDayNumber;
                  const expanded = isDayExpanded(week.n, day.d);
                  const dayCustomTasks = customTasksForDay(week.n, day.d);
                  const isPacedDay = day.d === pacedDayNumber;
                  const baseDayTasks = day.tasks || [];
                  const pacedTasks = !isPacedDay || !activeDayCheckIn || activeDayCheckIn === "steady"
                    ? baseDayTasks
                    : activeDayCheckIn === "overwhelmed" ? [] : activeDayCheckIn === "low" ? baseDayTasks.slice(0, 1) : baseDayTasks;
                  const readyStretch = isPacedDay && activeDayCheckIn === "ready" && weeklyExtras(wk)[0]
                    ? `Optional stretch: ${weeklyExtras(wk)[0]}` : null;
                  const taskCount = (day.tasks || []).length + dayCustomTasks.length;
                  const completedCount = (day.tasks || []).filter((_, ti) => progress[`w${week.n}d${day.d}t${ti}`]).length + dayCustomTasks.filter((task) => progress[customTaskKey(task)]).length;
                  if (!expanded) {
                    return (
                      <button key={day.d} onClick={() => toggleDay(week.n, day.d)} aria-expanded={false} style={{ width: "100%", display: "flex", alignItems: "center", gap: 10, background: "#f7faf7", border: `1px solid ${T.line}`, borderRadius: 14, padding: "10px 12px", marginTop: 9, textAlign: "left", cursor: "pointer", color: T.ink }}>
                        <div style={{ width: 28, height: 28, borderRadius: 10, background: "#e4f1e7", display: "grid", placeItems: "center", flexShrink: 0 }}><CheckCircle2 size={15} color={completedCount === taskCount && taskCount ? T.green : T.sub} /></div>
                        <div style={{ flex: 1, minWidth: 0 }}><div style={{ fontWeight: 800, fontSize: 13 }}>Day {day.d}{started ? ` · ${fmtD(dayDate(week.n, day.d))}` : ""}</div><div style={{ fontSize: 11.5, color: T.sub }}>{completedCount}/{taskCount} tasks complete</div></div>
                        <ChevronDown size={17} color={T.sub} />
                      </button>
                    );
                  }
                  return (
                    <div key={day.d} style={{ background: day.d % 2 ? "linear-gradient(135deg, #ffffff, #f8fbf8)" : "linear-gradient(135deg, #fffdf9, #ffffff)", border: `1px solid ${T.line}`, borderRadius: 17, padding: "12px 13px", marginTop: 12, boxShadow: "0 5px 14px rgba(47,97,72,0.045)" }}>
                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, marginBottom: 4 }}><div style={{ display: "flex", alignItems: "center", gap: 7 }}><div style={{ fontSize: 11, fontWeight: 900, color: T.greenDk, textTransform: "uppercase", letterSpacing: 0.8 }}>Day {day.d}</div>{!isCurrent && <button onClick={() => toggleDay(week.n, day.d)} aria-label={`Collapse day ${day.d}`} style={{ border: "none", background: "none", padding: 2, cursor: "pointer", color: T.sub }}><ChevronUp size={15} /></button>}</div>{started && <div style={{ fontSize: 11, color: T.sub }}>{fmtD(dayDate(week.n, day.d))}</div>}</div>
                      <div style={{ height: 2, width: 34, borderRadius: 999, background: day.d % 2 ? T.green : "#d99b67", marginBottom: 4 }} />
                      {isPacedDay && !activeDayCheckIn ? <div style={{ fontSize: 13, color: T.sub, padding: "10px 0 3px", lineHeight: 1.45 }}>Choose a quick check-in above and we’ll show the right-sized version of today’s tasks.</div> : <>{isPacedDay && activeDayCheckIn === "overwhelmed" ? <TaskRow label="Bare minimum for today: put both feet on the floor, take three slow breaths, and let the rest wait." k={`w${week.n}d${day.d}t0`} /> : pacedTasks.map((t, ti) => <TaskRow key={ti} label={t} k={`w${week.n}d${day.d}t${ti}`} />)}{readyStretch && <TaskRow label={readyStretch} k={`w${week.n}d${day.d}paceReady`} />}{dayCustomTasks.map((task) => <div key={task.id} style={{ display: "flex", alignItems: "flex-start", gap: 8 }}><div style={{ flex: 1, minWidth: 0 }}><TaskRow label={task.text} k={customTaskKey(task)} />{progress[customTaskKey(task)] && <div style={{ display: "flex", alignItems: "center", gap: 5, flexWrap: "wrap", margin: "-2px 0 7px 29px", fontSize: 11.5, color: T.sub }}><span>Was it helpful?</span>{[["helpful", "Helpful"], ["mixed", "A bit"], ["not_helpful", "Not really"]].map(([key, label]) => <button type="button" key={key} onClick={() => setCustomTaskReflection(task, key)} style={{ border: `1px solid ${progress.__customTaskReflections?.[task.id] === key ? T.green : T.line}`, borderRadius: 999, background: progress.__customTaskReflections?.[task.id] === key ? "#e1f2e6" : "#fff", color: T.ink, padding: "4px 7px", fontSize: 10.5, cursor: "pointer" }}>{label}</button>)}</div>}</div><button type="button" onClick={() => removeCustomTask(task)} aria-label={`Remove custom task: ${task.text}`} style={{ border: "none", background: "none", color: T.sub, padding: "9px 0 0", cursor: "pointer", fontSize: 16 }}>×</button></div>)}</>}
                    </div>
                  );
                })}
              </>
            ) : (
              <>{(week?.steps || []).map((s, si) => <TaskRow key={si} label={s} k={`w${week.n}s${si}`} />)}{customTasks.filter((task) => task.week === week?.n).map((task) => <div key={task.id} style={{ display: "flex", alignItems: "flex-start", gap: 8 }}><div style={{ flex: 1, minWidth: 0 }}><TaskRow label={task.text} k={customTaskKey(task)} />{progress[customTaskKey(task)] && <div style={{ display: "flex", alignItems: "center", gap: 5, flexWrap: "wrap", margin: "-2px 0 7px 29px", fontSize: 11.5, color: T.sub }}><span>Was it helpful?</span>{[["helpful", "Helpful"], ["mixed", "A bit"], ["not_helpful", "Not really"]].map(([key, label]) => <button type="button" key={key} onClick={() => setCustomTaskReflection(task, key)} style={{ border: `1px solid ${progress.__customTaskReflections?.[task.id] === key ? T.green : T.line}`, borderRadius: 999, background: progress.__customTaskReflections?.[task.id] === key ? "#e1f2e6" : "#fff", color: T.ink, padding: "4px 7px", fontSize: 10.5, cursor: "pointer" }}>{label}</button>)}</div>}</div><button type="button" onClick={() => removeCustomTask(task)} aria-label={`Remove custom task: ${task.text}`} style={{ border: "none", background: "none", color: T.sub, padding: "9px 0 0", cursor: "pointer", fontSize: 16 }}>×</button></div>)}</>
            )}
          </div>
        </>
      )}

      {plan && planComplete && (
        <section aria-labelledby="completed-plan-heading" style={{ margin: "18px 0 16px", padding: 14, background: "#f4fbf5", border: `1px solid ${T.line}`, borderRadius: 17 }}>
          <div id="completed-plan-heading" style={{ fontWeight: 800, fontSize: 14 }}>You’ve completed your 8-week plan</div>
          <p style={{ margin: "5px 0 11px", fontSize: 12.5, color: T.sub, lineHeight: 1.45 }}>Would you like to keep the same answers and structure for another round, or start fresh with new questions?</p>
          <div style={{ display: "grid", gap: 8 }}>
            <button type="button" onClick={() => onStartPlan("same")} style={{ width: "100%", minHeight: 44, border: "none", borderRadius: 12, padding: "10px 12px", background: T.green, color: "#fff", fontWeight: 800, fontSize: 13, cursor: "pointer" }}>Start another plan with the same structure</button>
            <button type="button" onClick={() => onStartPlan("scratch")} style={{ width: "100%", minHeight: 44, border: `1px solid ${T.line}`, borderRadius: 12, padding: "10px 12px", background: "#fff", color: T.ink, fontWeight: 800, fontSize: 13, cursor: "pointer" }}>Create a new plan from scratch</button>
          </div>
        </section>
      )}

      {plan && (
        <section aria-labelledby="reset-plan-heading" style={{ margin: "18px 0 16px", padding: 14, background: "#fffaf7", border: "1px solid #ead8ce", borderRadius: 17 }}>
          <div id="reset-plan-heading" style={{ fontWeight: 800, fontSize: 14 }}>Want to take a different approach?</div>
          <p style={{ margin: "5px 0 11px", fontSize: 12.5, color: T.sub, lineHeight: 1.45 }}>Delete this 8-week plan and its progress to design a new one. Your profile, journal, answers, and other account data will stay unchanged.</p>
          <button type="button" onClick={() => {
            if (window.confirm("Delete your 8-week plan and all of its progress? Your profile, journal, answers, and other account data will stay unchanged.")) onResetPlan();
          }} style={{ width: "100%", minHeight: 44, border: "1px solid #b85c4a", borderRadius: 12, padding: "10px 12px", background: "#fff", color: "#8f3f32", fontWeight: 800, fontSize: 13, cursor: "pointer" }}>Delete plan and start again</button>
        </section>
      )}

      {coachOpen && (
        <div style={{ position: "fixed", inset: 0, zIndex: 120, background: "rgba(44,42,51,0.45)", display: "flex", alignItems: "flex-end", justifyContent: "center", padding: 10 }}>
          <div style={{ width: "100%", maxWidth: 460, maxHeight: "88vh", overflowY: "auto", background: T.bgMid, borderRadius: "24px 24px 16px 16px", boxShadow: T.lift, padding: "10px 12px 14px" }}>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "2px 2px 8px" }}><div style={{ fontWeight: 800, fontSize: 15 }}>Carlos · plan coach</div><button onClick={() => setCoachOpen(false)} aria-label="Close Carlos plan coach" style={{ width: 34, height: 34, borderRadius: "50%", border: "none", background: "#fff", color: T.ink, cursor: "pointer", display: "grid", placeItems: "center" }}><X size={18} /></button></div>
            <Chat char={CHARS.carlos} profile={profile} answers={answers} history={chats?.carlos || []} setHistory={(h) => onSaveChat && onSaveChat("carlos", h)} plan={plan} progress={progress} saveProgress={saveProgress} persona={persona} memories={memories} onConversation={onConversation} voiceOn={voiceOn} setVoiceOn={setVoiceOn} responseSpeed={responseSpeed} onBack={() => setCoachOpen(false)} onOpenTool={onOpenTool} embedded planCoachContext={coachContext} emotionAwareSupportOn={emotionAwareSupportOn} />
          </div>
        </div>
      )}
      <Disclaimer />
    </>
  );
}

/* ---------- Your guides page ---------- */
function GuidesPage({ voiceOn, speechLang, onOpenChat, onBack }) {
  const [filter, setFilter] = useState("all");
  const guidesWelcome = "Welcome to your guides — AI guided support from a team you can turn to whenever you need it. Choose the voice that feels right for you today.";
  const spokenGuidesWelcome = spokenIntro("guides", guidesWelcome, speechLang);
  const { speak: speakGuidesWelcome, stop: stopGuidesWelcome, prefetch: prefetchGuidesWelcome } = useVoice(voiceOn);
  useEffect(() => {
    if (!voiceOn || !__autoIntroVoiceOn) return undefined;
    prefetchGuidesWelcome(spokenGuidesWelcome, CHARS.rex);
    const timer = setTimeout(() => speakGuidesWelcome(spokenGuidesWelcome, CHARS.rex), 70);
    return () => { clearTimeout(timer); stopGuidesWelcome(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [voiceOn, speechLang]);
  const specialists = [
    { char: CHARS.rex, tag: "AI guide · your welcomer", filter: "support", roleLine: "Here to help you get started", forWhat: "Finding your way around the Hub and choosing the right guide", tip: "What is this place, and where should I start?", accent: "#e5f3eb" },
    { char: CHARS.juan, tag: "AI guide · your main mate", filter: "support", forWhat: "Ask me anything — I'm here for it all:", prompts: ["Nicolas, what should my routine be today?", "Someone spoke to me like this — how should I respond?", "Can we just talk through what happened today?", "I'm stuck — what do I do next?"], closing: "No question is too small. No topic is off-limits. I'm your mate — run it all by me.", accent: "#fff3cf" },
    { char: CHARS.carlos, tag: "AI guide · supportive tools", filter: "clinical", roleLine: "Inspired by our Registered Psychologist, Carlos Camacho", credentials: "Philosopher • Author • Musician • Golden Key Recipient", forWhat: "Clarity, perspective, & professional guidance when things feel heavy", tip: "I'm feeling flat and can't find the energy to do anything — what should I do?", note: "Carlos is an AI guide inspired by our registered psychologist, Carlos Camacho — he offers supportive tools, not therapy or diagnosis.", accent: "#e8f0fb" },
    { char: CHARS.mick, tag: "AI guide · practical life", filter: "practical", forWhat: "Housing, bills, Centrelink, tenancy, and day-to-day logistics.", tip: "I've got a letter or bill I don't understand — can you help me work out the next step?", accent: "#dff3ee" },
    { char: CHARS.lila, tag: "AI guide · people & relationships", filter: "relationships", forWhat: "Family, partners, friendships, and healthy boundaries.", tip: "I'm having a difficult conversation with someone — can you help me find the right words?", accent: "#fae9df" },
  ];
  const filters = [
    { key: "all", label: "All guides", Icon: Users },
    { key: "support", label: "Everyday support", Icon: Heart },
    { key: "clinical", label: "Calm & coping", Icon: Wind },
    { key: "practical", label: "Practical life", Icon: Wrench },
    { key: "relationships", label: "Relationships", Icon: Users },
  ];
  const visible = filter === "all" ? specialists : specialists.filter((item) => item.filter === filter);
  return (
    <>
      <Brand right={<BackBtn onBack={onBack} />} />
      <div style={{ background: "linear-gradient(135deg, #e4f4e8 0%, #f5fbf7 54%, #fff1e8 100%)", borderRadius: 24, padding: "23px 20px 21px", marginTop: 7, boxShadow: T.soft, border: `1px solid ${T.line}`, position: "relative", overflow: "hidden" }}>
        <div style={{ position: "absolute", width: 150, height: 150, borderRadius: "50%", background: "rgba(255,255,255,0.44)", top: -82, right: -38 }} />
        <div style={{ display: "flex", alignItems: "center", gap: 9, color: T.greenDk, fontSize: 11.5, fontWeight: 800, letterSpacing: 1, textTransform: "uppercase", position: "relative" }}>
          <Sparkles size={15} /> Your support circle
        </div>
        <h1 style={{ fontSize: 25, lineHeight: 1.15, margin: "8px 0 7px", position: "relative" }}>Meet your guides</h1>
        <div className="rh-in" style={{ display: "flex", alignItems: "center", gap: 8, padding: "10px 12px", marginTop: 10, borderRadius: 15, background: "rgba(255,255,255,0.68)", border: "1px solid rgba(77,159,104,0.15)", color: T.ink, fontSize: 13.5, lineHeight: 1.45 }}><Users size={17} color={T.greenDk} style={{ flexShrink: 0 }} /><span>AI guided support</span></div>
        <p style={{ fontSize: 13.5, color: T.sub, lineHeight: 1.52, margin: 0, maxWidth: 360, position: "relative" }}>Different days need different kinds of support. Choose the voice that feels right for this moment — you can switch any time.</p>
      </div>
      <div style={{ display: "flex", gap: 8, overflowX: "auto", padding: "16px 1px 3px", scrollbarWidth: "none" }}>
        {filters.map(({ key, label, Icon }) => {
          const active = filter === key;
          return <button key={key} onClick={() => setFilter(key)} aria-pressed={active} style={{ flexShrink: 0, display: "flex", alignItems: "center", gap: 6, border: active ? `1.5px solid ${T.green}` : `1px solid ${T.line}`, borderRadius: 999, padding: "8px 11px", background: active ? "#e6f5eb" : T.card, color: active ? T.greenDk : T.sub, fontSize: 12, fontWeight: active ? 800 : 600, cursor: "pointer", boxShadow: active ? "0 4px 12px rgba(77,159,104,0.12)" : "none" }}><Icon size={14} />{label}</button>;
        })}
      </div>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", margin: "3px 2px 10px" }}>
        <div style={{ fontSize: 12, color: T.ink, fontWeight: 700 }}>{visible.length} {visible.length === 1 ? "guide" : "guides"} ready to chat</div>
        <div style={{ display: "flex", alignItems: "center", gap: 5, fontSize: 11.5, color: T.sub }}><Circle size={8} fill={T.green} color={T.green} /> Available any time</div>
      </div>
      {visible.map(({ char, tag, roleLine, credentials, forWhat, tip, prompts, closing, note, accent }, index) => (
        <div key={char.slug} style={{ marginBottom: 15 }}>
          <div style={{ background: `linear-gradient(135deg, ${T.card} 0%, ${accent} 155%)`, borderRadius: 21, padding: 13, boxShadow: T.soft, border: `1px solid ${accent}`, borderTop: `4px solid ${char.tint}` }}>
            <div style={{ display: "flex", alignItems: "center", gap: 13 }}>
              <div style={{ width: 72, height: 72, borderRadius: 21, overflow: "hidden", background: `radial-gradient(120% 100% at 50% 20%, #fff, ${accent})`, flexShrink: 0, boxShadow: "0 5px 14px rgba(47,97,72,0.10)" }}><img src={char.img} alt={char.name} style={{ width: "100%", height: "100%", objectFit: "cover" }} /></div>
              <div style={{ flex: 1, minWidth: 0 }}><div style={{ display: "inline-flex", alignItems: "center", gap: 5, color: T.greenDk, fontSize: 10.5, fontWeight: 800, letterSpacing: 0.6, textTransform: "uppercase", marginBottom: 4 }}><span style={{ width: 6, height: 6, borderRadius: "50%", background: T.green }} /> {tag}</div><div style={{ fontWeight: 800, fontSize: 18 }}>{char.name}</div><div style={{ fontSize: 12.5, color: T.sub, marginTop: 2 }}>{roleLine || char.role}</div>{credentials && <div style={{ fontSize: 11.5, color: T.greenDk, fontWeight: 700, marginTop: 4 }}>{credentials}</div>}</div>
              <div style={{ width: 35, height: 35, borderRadius: "50%", background: char.tint, color: T.greenDk, display: "grid", placeItems: "center", flexShrink: 0 }}><ChevronRight size={19} /></div>
            </div>
            <div style={{ background: accent, borderRadius: 14, padding: "11px 12px", marginTop: 12 }}>{prompts ? <><div style={{ fontSize: 13, color: T.ink, lineHeight: 1.48, fontWeight: 700 }}>{forWhat}</div><div style={{ display: "grid", gap: 5, marginTop: 8 }}>{prompts.map((prompt) => <div key={prompt} style={{ fontSize: 12.5, color: T.sub, lineHeight: 1.4 }}>“{prompt}”</div>)}</div><div style={{ fontSize: 12.5, color: T.ink, lineHeight: 1.45, marginTop: 8 }}>{closing}</div></> : <><div style={{ fontSize: 13, color: T.ink, lineHeight: 1.48 }}><strong>Best for</strong> · {forWhat}</div><div style={{ fontSize: 12.5, color: T.sub, lineHeight: 1.45, marginTop: 6 }}><strong>Try saying:</strong> “{tip}”</div></>}</div>
            <button onClick={() => onOpenChat(char.slug)} aria-label={`Chat with ${char.name}`} style={{ width: "100%", marginTop: 10, border: "none", borderRadius: 13, padding: "10px 12px", background: `linear-gradient(100deg, ${T.greenDk}, ${T.green})`, color: "#fff", fontWeight: 800, fontSize: 13, cursor: "pointer" }}>Start a chat with {char.name} <span style={{ opacity: 0.8 }}>→</span></button>
          </div>
          {note && <div style={{ background: "#eef4fb", border: `1px solid #d3e3f5`, borderRadius: 14, padding: 12, marginTop: 8 }}><p style={{ fontSize: 12, color: T.sub, lineHeight: 1.5, margin: 0 }}>{note}</p></div>}
        </div>
      ))}
      <div style={{ background: "#fffaf0", border: "1px solid #f0dfb1", borderRadius: 16, padding: 13, margin: "3px 0 16px", display: "flex", alignItems: "center", gap: 9 }}><Heart size={17} color="#b1852f" fill="#f3d58f" /><div style={{ fontSize: 12.5, color: T.sub, lineHeight: 1.45 }}>Not sure who fits? Rex or Juan can help point you in the right direction.</div></div>
      <Disclaimer />
    </>
  );
}


function ResourcesIcon({ size = 24, color = "currentColor", strokeWidth = 2.2 }) {
  return <svg width={size} height={size} viewBox="0 0 32 32" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
    <path d="M6 12.5h20l-1.8 12.2a2 2 0 0 1-2 1.7H9.8a2 2 0 0 1-2-1.7L6 12.5Z" stroke={color} strokeWidth={strokeWidth} strokeLinejoin="round" />
    <path d="M4.5 12.5h23M9 12.5l2.5-5h9l2.5 5M11 17.5v4M16 17.5v4M21 17.5v4" stroke={color} strokeWidth={strokeWidth} strokeLinecap="round" />
    <path d="M21.8 5.5c1.8-2.2 4.3-2.4 5.7-1.9-.1 2.2-1.4 4.2-3.5 4.8-1.2.3-2-.2-2.2-1.1-.2-.6-.2-1.2 0-1.8Z" stroke={color} strokeWidth={strokeWidth} strokeLinejoin="round" />
  </svg>;
}

function RexHubTour({ voiceOn, onOpenJournal, onOpenProgram, onOpenSafety, onOpenResources, onOpenProfile }) {
  const { speak, stop } = useVoice(voiceOn);
  const steps = [
    { title: "Welcome to your Hub", text: "Hey, mate — I’m Rex. I’ll give you a quick, calm look around. You can skip this any time.", icon: Heart, tint: "#e6f6ea", color: T.greenDk },
    { title: "Your Private Journal", text: "This is your PIN-protected space to write, reflect, or capture a fleeting thought. Take your time — there’s no right or wrong way to use it.", icon: BookOpen, tint: "#fff5d9", color: "#947019", action: onOpenJournal, actionLabel: "Open Journal" },
    { title: "Your 8-Week Plan", text: "Your plan gives you gentle daily steps with Carlos, building at your pace. You can start it whenever you feel ready.", icon: CalendarCheck, tint: "#e8efff", color: "#345c8d", action: onOpenProgram, actionLabel: "Open plan" },
    { title: "Safety First", text: "Crisis support is always close by. If you or someone else is in immediate danger, call Triple Zero — 000. Choosing support is a protective choice.", icon: LifeBuoy, tint: "#ffe9e8", color: "#b64949", action: onOpenSafety, actionLabel: "Open Safety First" },
    { title: "Support Directory", text: "Food, housing, recovery, local services, activities, and people to connect with — all gathered in one place.", icon: ResourcesIcon, tint: "#e7f3fa", color: "#3f7e9e", action: onOpenResources, actionLabel: "Open directory" },
    { title: "Set yourself up", text: "Tap your profile to set your PIN, update your details, adjust preferences, and install the Hub on your home screen. You’re always in control.", icon: User, tint: "#f1e8ff", color: "#7652a6", action: onOpenProfile, actionLabel: "Go to Profile" },
  ];
  const [step, setStep] = useState(0);
  const [loaded, setLoaded] = useState(false);
  const current = step >= 0 ? steps[step] : null;
  useEffect(() => {
    let active = true;
    sget("rh_rex_tour_seen_v1").then((seen) => { if (active) { setStep(seen ? -1 : 0); setLoaded(true); } });
    return () => { active = false; };
  }, []);
  useEffect(() => {
    if (!loaded || step < 0 || !voiceOn || !__autoIntroVoiceOn || !current) return undefined;
    speak(`${current.title}. ${current.text}`, CHARS.rex);
    return () => stop();
  }, [loaded, step, voiceOn]);
  const finish = () => { void sset("rh_rex_tour_seen_v1", true); setStep(-1); stop(); };
  if (!loaded || step < 0 || !current) return null;
  const Icon = current.icon;
  const next = () => { if (step >= steps.length - 1) finish(); else setStep((n) => n + 1); };
  return (
    <div style={{ marginTop: 12, borderRadius: 22, padding: 14, background: "linear-gradient(135deg, #effaf1 0%, #ffffff 58%, #fff4e8 100%)", border: "1px solid rgba(77,159,104,0.22)", boxShadow: T.soft, position: "relative", overflow: "hidden" }}>
      <style>{`@keyframes rh-rex-breathe { 0%,100%{transform:translateY(0)} 50%{transform:translateY(-3px)} }`}</style>
      <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
        <div style={{ width: 62, height: 62, borderRadius: 20, background: "linear-gradient(145deg, #dff5e4, #fff7ed)", display: "grid", placeItems: "center", flexShrink: 0, animation: "rh-rex-breathe 3s ease-in-out infinite" }}><img src={CHARS.rex.img} alt="Rex" style={{ width: 56, height: 56, objectFit: "contain", borderRadius: 18 }} /></div>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 7, marginBottom: 3 }}><div style={{ width: 28, height: 28, borderRadius: 10, background: current.tint, display: "grid", placeItems: "center" }}><Icon size={15} color={current.color} /></div><div style={{ fontWeight: 850, fontSize: 15.5 }}>{current.title}</div></div>
          <div style={{ color: T.sub, fontSize: 12.8, lineHeight: 1.45 }}>{current.text}</div>
        </div>
      </div>
      <div style={{ display: "flex", alignItems: "center", gap: 8, marginTop: 12 }}>
        <div style={{ display: "flex", gap: 4, flex: 1 }} aria-label={`Tour step ${step + 1} of ${steps.length}`}>{steps.map((_, i) => <span key={i} style={{ width: 7, height: 7, borderRadius: 99, background: i === step ? T.green : "#cfe3d4" }} />)}</div>
        {current.action && <button onClick={() => { current.action(); finish(); }} style={{ border: `1px solid ${current.color}44`, background: current.tint, color: current.color, borderRadius: 999, padding: "8px 11px", fontWeight: 800, fontSize: 11.5, cursor: "pointer" }}>{current.actionLabel}</button>}
        <button onClick={finish} style={{ border: "none", background: "transparent", color: T.sub, padding: "7px 5px", fontSize: 11.5, cursor: "pointer" }}>Skip tour</button>
        <button onClick={next} style={{ border: "none", background: T.green, color: "#fff", borderRadius: 999, padding: "8px 13px", fontWeight: 800, fontSize: 11.5, cursor: "pointer" }}>{step === steps.length - 1 ? "Done" : "Next"}</button>
      </div>
    </div>
  );
}

function FrostedHubMenu({ open, onClose, voiceOn, onToggleVoice, authEnabled, isAdmin, unreadCount, unreadAdminMsgs, onOpenNotifications, onOpenProfile, onOpenAdmin, onOpenSettings, onShare }) {
  const closeRef = useRef(null);
  const panelRef = useRef(null);
  useEffect(() => {
    if (!open) return undefined;
    const timer = setTimeout(() => closeRef.current?.focus(), 0);
    return () => clearTimeout(timer);
  }, [open]);
  if (!open) return null;

  const go = (action) => {
    onClose();
    action?.();
  };
  const onKeyDown = (event) => {
    if (event.key === "Escape") { event.preventDefault(); onClose(); return; }
    if (event.key !== "Tab") return;
    const focusables = Array.from(panelRef.current?.querySelectorAll('button:not([disabled]), a[href]') || []);
    if (!focusables.length) return;
    const first = focusables[0];
    const last = focusables[focusables.length - 1];
    if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
    else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
  };
  const items = [
    isAdmin && { label: "Admin Panel", detail: unreadAdminMsgs ? <>{unreadAdminMsgs} <span>unread member message{unreadAdminMsgs === 1 ? "" : "s"}</span></> : "Hub administration", Icon: Shield, color: "#b45e3b", badge: unreadAdminMsgs, action: onOpenAdmin, cardBackground: "linear-gradient(135deg, #fff0e8 0%, #fff8ef 100%)", cardBorder: "#f0cdbb" },
    { label: voiceOn ? "Mute" : "Turn voice on", detail: voiceOn ? "Guide voice is on" : "Guide voice is off", Icon: voiceOn ? Volume2 : VolumeX, color: "#2e8578", action: onToggleVoice },
    authEnabled && { label: "Announcements", detail: unreadCount ? <>{unreadCount} <span>unread</span></> : "Updates from the Hub", Icon: Megaphone, color: "#447aa0", badge: unreadCount, action: onOpenNotifications },
    authEnabled && { label: "Profile", detail: "Your details and privacy", Icon: User, color: "#7652a6", action: onOpenProfile },
    { label: "Settings", detail: "Language, accessibility and preferences", Icon: SettingsIcon, color: "#657981", action: onOpenSettings },
    { label: "Share", detail: "Invite someone to the Hub", Icon: Share2, color: "#28736f", action: onShare },
  ].filter(Boolean);

  return (
    <div style={{ position: "fixed", inset: 0, zIndex: 260, display: "flex", justifyContent: "flex-end", alignItems: "flex-start", padding: "max(14px, env(safe-area-inset-top)) 14px max(14px, env(safe-area-inset-bottom))" }}>
      <button type="button" onClick={onClose} aria-label="Close menu" style={{ position: "absolute", inset: 0, border: "none", padding: 0, background: "rgba(26,54,45,0.24)", backdropFilter: "blur(3px)", cursor: "pointer" }} />
      <aside id="hub-main-menu" ref={panelRef} className="rh-frosted-menu" role="dialog" aria-modal="true" aria-labelledby="hub-menu-title" onKeyDown={onKeyDown}
        style={{ position: "relative", zIndex: 1, width: "min(100%, 390px)", maxHeight: "calc(100dvh - 28px)", overflowY: "auto", borderRadius: 28, padding: "18px 15px 17px", color: T.ink, background: "linear-gradient(155deg, rgba(250,255,252,0.93) 0%, rgba(228,246,239,0.87) 52%, rgba(216,238,229,0.84) 100%)", border: "1px solid rgba(255,255,255,0.92)", boxShadow: "0 30px 70px rgba(23,57,44,0.28), inset 0 1px 0 rgba(255,255,255,0.82)", backdropFilter: "blur(24px) saturate(125%)", WebkitBackdropFilter: "blur(24px) saturate(125%)" }}>
        <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: 12, padding: "1px 3px 15px" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 10, minWidth: 0 }}>
            <div style={{ width: 42, height: 42, borderRadius: 14, background: "rgba(255,255,255,0.76)", display: "grid", placeItems: "center", boxShadow: "0 5px 14px rgba(36,66,56,0.10)", overflow: "hidden", flexShrink: 0 }}><img src="/resilience-hub-logo.png" alt="" style={{ width: "100%", height: "100%", objectFit: "contain" }} /></div>
            <div><div id="hub-menu-title" style={{ fontWeight: 900, fontSize: 17, color: T.greenDk }}>The Resilience Hub</div><div style={{ color: T.sub, fontSize: 11.5, marginTop: 3 }}>Your space, your settings</div></div>
          </div>
          <button ref={closeRef} type="button" onClick={onClose} aria-label="Close menu" style={{ width: 42, height: 42, borderRadius: "50%", border: "1px solid rgba(71,110,94,0.16)", background: "rgba(255,255,255,0.72)", color: T.greenDk, cursor: "pointer", display: "grid", placeItems: "center", flexShrink: 0 }}><X size={20} /></button>
        </div>
        <nav aria-label="Hub menu" style={{ display: "grid", gap: 9 }}>
          {items.map(({ label, detail, Icon, color, badge, action, cardBackground, cardBorder }) => (
            <button key={label} type="button" onClick={() => go(action)} style={{ minHeight: 56, width: "100%", border: `1px solid ${cardBorder || "rgba(255,255,255,0.88)"}`, borderRadius: 17, padding: "8px 10px", background: cardBackground || "rgba(255,255,255,0.68)", color: T.ink, cursor: "pointer", display: "flex", alignItems: "center", gap: 11, textAlign: "left", boxShadow: "0 6px 14px rgba(39,84,67,0.08), inset 0 1px 0 rgba(255,255,255,0.82)" }}>
              <span style={{ width: 35, height: 35, borderRadius: 12, background: `${color}16`, color, display: "grid", placeItems: "center", position: "relative", flexShrink: 0 }}><Icon size={18} strokeWidth={2.25} />{badge > 0 && <span aria-label="Unread messages" style={{ position: "absolute", top: -6, right: -7, minWidth: 17, height: 17, padding: "0 4px", borderRadius: 999, background: "#df4e56", color: "#fff", fontSize: 9.5, fontWeight: 850, display: "grid", placeItems: "center", boxShadow: "0 2px 5px rgba(160,40,45,0.22)" }}>{badge}</span>}</span>
              <span style={{ flex: 1, minWidth: 0 }}><span style={{ display: "block", fontWeight: 850, fontSize: 14.5, color: T.ink }}>{label}</span><span style={{ display: "block", color: T.sub, fontSize: 11.5, marginTop: 2, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{detail}</span></span>
              <ChevronRight size={18} color={T.sub} aria-hidden="true" />
            </button>
          ))}
        </nav>
        <div style={{ display: "grid", gap: 9, marginTop: 9 }}>
          <TermsLink variant="menu" />
          <PrivacyLink variant="menu" />
          <PolicyHubLink />
        </div>
        <div style={{ textAlign: "center", padding: "18px 8px 1px", color: T.greenDk }}><Sprout size={20} strokeWidth={2.2} /><div style={{ marginTop: 5, color: T.sub, fontSize: 11.5, lineHeight: 1.35 }}>You never have to<br />walk it alone</div></div>
      </aside>
    </div>
  );
}

function TestimonialsPage({ session, profile, isAdmin = false, onBack }) {
  const placeholders = [
    { id: "placeholder-1", placeholder: true, display_name: "Your story could be here", country: "Coming soon", body: "This space is ready for a real member story — a few honest words about what helped you feel supported, connected, or a little less alone." },
    { id: "placeholder-2", placeholder: true, display_name: "A future Hub member", country: "Coming soon", body: "We’re making room for the small moments that matter: finding the right guide, taking one next step, or feeling understood without judgement." },
  ];
  const [testimonials, setTestimonials] = useState(placeholders);
  const [name, setName] = useState(profile?.name && profile.name !== "friend" ? profile.name : "");
  const [country, setCountry] = useState("");
  const [body, setBody] = useState("");
  const [loading, setLoading] = useState(Boolean(supabase && session?.user?.id));
  const [saving, setSaving] = useState(false);
  const [status, setStatus] = useState("");
  const withPlaceholders = (rows) => [...rows, ...placeholders.slice(0, Math.max(0, placeholders.length - rows.length))];

  useEffect(() => {
    let active = true;
    if (!supabase || !session?.user?.id) { setLoading(false); return undefined; }
    (async () => {
      let query = supabase.from("testimonials").select("id,display_name,country,body,created_at,hidden").order("created_at", { ascending: false }).limit(100);
      if (!isAdmin) query = query.eq("hidden", false);
      const { data, error } = await query;
      if (!active) return;
      if (error) setStatus("We couldn’t load the latest testimonials just now. You can still write yours below.");
      else setTestimonials(withPlaceholders(data || []));
      setLoading(false);
    })();
    return () => { active = false; };
  }, [session?.user?.id, isAdmin]);

  const submit = async (event) => {
    event.preventDefault();
    const cleanName = name.trim();
    const cleanCountry = country.trim();
    const cleanBody = body.trim();
    if (!cleanName || !cleanCountry || !cleanBody) { setStatus("Please complete your name, country and testimonial before sharing."); return; }
    if (!supabase || !session?.user?.id) { setStatus("Please sign in before sharing a testimonial."); return; }
    setSaving(true); setStatus("");
    const record = { user_id: session.user.id, display_name: cleanName, country: cleanCountry, body: cleanBody };
    const { data, error } = await supabase.from("testimonials").insert(record).select("id,display_name,country,body,created_at,hidden").single();
    if (error) { setStatus("We couldn’t save your testimonial just now. Please try again."); setSaving(false); return; }
    setTestimonials((current) => withPlaceholders([data, ...current.filter((entry) => !entry.placeholder)]));
    setBody("");
    setStatus("Thank you — your testimonial is now showing on this page.");
    setSaving(false);
  };

  const moderate = async (item, action) => {
    if (!isAdmin || !supabase || item.placeholder) return;
    if (action === "delete" && !window.confirm("Permanently delete this testimonial? This cannot be undone.")) return;
    const result = action === "delete"
      ? await supabase.from("testimonials").delete().eq("id", item.id)
      : await supabase.from("testimonials").update({ hidden: action === "hide" }).eq("id", item.id);
    if (result.error) { setStatus("That moderation change could not be saved. Please try again."); return; }
    if (action === "delete") setTestimonials((current) => withPlaceholders(current.filter((entry) => entry.id !== item.id && !entry.placeholder)));
    else setTestimonials((current) => current.map((entry) => entry.id === item.id ? { ...entry, hidden: action === "hide" } : entry));
    setStatus(action === "delete" ? "Testimonial permanently deleted." : action === "hide" ? "Testimonial hidden from members." : "Testimonial visible to members again.");
  };

  return <>
    <Brand right={<BackBtn onBack={onBack} />} />
    <section style={{ background: "linear-gradient(145deg, #f9e8ef 0%, #fffaf5 52%, #e5f3ee 100%)", borderRadius: 26, padding: "24px 18px 21px", marginTop: 7, boxShadow: T.soft, border: "1px solid rgba(166,79,120,0.18)", position: "relative", overflow: "hidden" }}>
      <div style={{ position: "absolute", width: 170, height: 170, borderRadius: "50%", right: -70, top: -72, background: "rgba(255,255,255,0.56)" }} />
      <div style={{ position: "relative", display: "inline-flex", alignItems: "center", gap: 7, color: "#a64f78", fontSize: 10.5, fontWeight: 900, letterSpacing: 1, textTransform: "uppercase" }}><Heart size={16} fill="currentColor" /> Voices from the Hub</div>
      <h1 style={{ position: "relative", margin: "10px 0 8px", color: T.greenDk, fontSize: 29, lineHeight: 1.08 }}>What the Hub means to people</h1>
      <p style={{ position: "relative", margin: 0, color: T.sub, fontSize: 14, lineHeight: 1.55 }}>Real words from people who have spent time here. Read at your own pace, then add your own voice if you’d like to help someone else feel less alone.</p>
    </section>
    <div style={{ margin: "24px 0 10px", color: "#fff8e8", fontSize: 21, fontWeight: 900, textShadow: "0 1px 3px rgba(6,70,63,0.38)" }}>Member experiences</div>
    {loading ? <div style={{ background: "#fff", borderRadius: 16, padding: 16, color: T.sub, fontSize: 13 }}>Loading testimonials…</div> : <div style={{ display: "grid", gap: 10 }}>
      {testimonials.map((item) => <article key={item.id} style={{ background: item.placeholder ? "linear-gradient(135deg, #fffaf1, #fff)" : "#fff", border: `1px solid ${item.placeholder ? "#eadbbd" : T.line}`, borderRadius: 19, padding: 16, boxShadow: T.soft, opacity: item.placeholder ? 0.88 : 1 }}>
        <div style={{ color: item.placeholder ? "#a47c1f" : "#a64f78", fontSize: 28, fontFamily: "Georgia, serif", lineHeight: 0.8 }}>“</div>
        <p style={{ margin: "6px 0 13px", color: T.ink, fontSize: 14, lineHeight: 1.58, whiteSpace: "pre-wrap" }}>{item.body}</p>
        <div style={{ display: "flex", alignItems: "center", gap: 8, color: T.sub, fontSize: 12.5 }}><span style={{ width: 30, height: 30, borderRadius: 999, background: item.placeholder ? "#f4e5bb" : "#f1dce7", display: "grid", placeItems: "center", color: item.placeholder ? "#9a7419" : "#a64f78", fontWeight: 900 }}>{String(item.display_name || "?").slice(0, 1).toUpperCase()}</span><span style={{ flex: 1 }}><strong style={{ color: T.ink }}>{item.display_name}</strong><br />{item.country}</span>{isAdmin && !item.placeholder && <div style={{ display: "flex", gap: 6, flexWrap: "wrap", justifyContent: "flex-end" }}><button type="button" onClick={() => moderate(item, item.hidden ? "show" : "hide")} style={{ border: `1px solid ${item.hidden ? "#cce7d2" : "#eadbbd"}`, borderRadius: 999, padding: "6px 9px", background: item.hidden ? "#edf8f0" : "#fffaf1", color: item.hidden ? T.greenDk : "#8c6818", fontSize: 11, fontWeight: 800, cursor: "pointer" }}>{item.hidden ? "Show" : "Hide"}</button><button type="button" onClick={() => moderate(item, "delete")} style={{ border: "1px solid #efcccc", borderRadius: 999, padding: "6px 9px", background: "#fff7f7", color: "#a53f42", fontSize: 11, fontWeight: 800, cursor: "pointer" }}>Delete</button></div>}</div>
        {isAdmin && item.hidden && <div style={{ marginTop: 10, display: "inline-block", borderRadius: 999, padding: "4px 8px", background: "#fff0f0", color: "#a53f42", fontSize: 10.5, fontWeight: 800 }}>Hidden from members</div>}
      </article>)}
    </div>}
    <div style={{ margin: "24px 0 10px", color: T.greenDk, fontSize: 21, fontWeight: 900 }}>Share your experience</div>
    <div style={{ marginTop: 14, background: "#fffdf7", border: `1px solid ${T.line}`, borderRadius: 20, padding: 16, boxShadow: T.soft }}>
      <div style={{ color: "#a64f78", fontSize: 10.5, fontWeight: 900, letterSpacing: 1, textTransform: "uppercase" }}>Share your experience</div>
      <h2 style={{ margin: "5px 0 6px", color: T.ink, fontSize: 20 }}>Your words might help someone take the next step</h2>
      <p style={{ margin: 0, color: T.sub, fontSize: 12.8, lineHeight: 1.5 }}>Your testimonial will appear on this page as soon as you share it. You can change the name shown here — it does not need to be your legal name.</p>
      <form onSubmit={submit} style={{ display: "grid", gap: 10, marginTop: 14 }}>
        <label style={{ display: "grid", gap: 5, color: T.ink, fontSize: 12.5, fontWeight: 800 }}>Name to display <span style={{ color: "#a64f78" }}>*</span><input required value={name} onChange={(event) => setName(event.target.value)} placeholder="The name you’d like shown" style={{ boxSizing: "border-box", width: "100%", border: `1px solid ${T.line}`, borderRadius: 13, padding: "12px 13px", color: T.ink, background: "#fff", font: "inherit", fontWeight: 500 }} /></label>
        <label style={{ display: "grid", gap: 5, color: T.ink, fontSize: 12.5, fontWeight: 800 }}>Country <span style={{ color: "#a64f78" }}>*</span><input required value={country} onChange={(event) => setCountry(event.target.value)} placeholder="Where are you from?" style={{ boxSizing: "border-box", width: "100%", border: `1px solid ${T.line}`, borderRadius: 13, padding: "12px 13px", color: T.ink, background: "#fff", font: "inherit", fontWeight: 500 }} /></label>
        <label style={{ display: "grid", gap: 5, color: T.ink, fontSize: 12.5, fontWeight: 800 }}>Your testimonial <span style={{ color: "#a64f78" }}>*</span><textarea required value={body} onChange={(event) => setBody(event.target.value)} placeholder="Write as much or as little as feels right…" rows={7} style={{ boxSizing: "border-box", width: "100%", resize: "vertical", border: `1px solid ${T.line}`, borderRadius: 13, padding: "12px 13px", color: T.ink, background: "#fff", font: "inherit", lineHeight: 1.5 }} /></label>
        <button type="submit" disabled={saving} style={{ border: "none", borderRadius: 999, padding: "13px 16px", background: "linear-gradient(135deg, #b65b83, #8f4269)", color: "#fff", fontWeight: 850, fontSize: 13.5, cursor: saving ? "wait" : "pointer", boxShadow: "0 8px 18px rgba(166,79,120,0.22)" }}>{saving ? "Sharing…" : "Share my testimonial"}</button>
      </form>
      {status && <div role="status" aria-live="polite" style={{ marginTop: 11, background: status.startsWith("Thank") ? "#edf8f0" : "#fff7ed", border: `1px solid ${status.startsWith("Thank") ? "#cce7d2" : "#edd9bc"}`, borderRadius: 13, padding: "10px 12px", color: T.ink, fontSize: 12.5, lineHeight: 1.45 }}>{status}</div>}
    </div>
    <p style={{ margin: "14px 2px 28px", color: T.sub, fontSize: 11.5, lineHeight: 1.45 }}>Testimonials are shared by app users. Please avoid including private contact details or information that could identify another person.</p>
  </>;
}

function Hub({ profile, plan, progress, saveProgress, journalCount, voiceOn, setVoiceOn, onOpenChat, onOpenRexTutorial, onOpenProgram, onOpenJournal, onOpenGuides, onOpenMerch, onOpenCarlosLibrary, onOpenGames, onOpenToolkit, onOpenResources, onOpenIntake, onOpenVirtualSupport, onOpenCampfire, onOpenChaptly, onOpenSupportUs, onOpenSafety, onOpenNotifications, onOpenCoordinator, onOpenSettings, onOpenTestimonials, onNotificationsChanged, onOpenMensGroup, onOpenMensShed, onOpenAdminMessages, onOpenProgramInfo, onReset, isAdmin, authEnabled, guestMode, onExitGuest, onOpenAdmin, onOpenProfile, onSignOut, session, rexHistory, onSaveRexChat, memories, onConversation, answers, rexPersona }) {
  const { speak, stop, speaking } = useVoice(voiceOn);
  const nm = profile?.name && profile.name !== "friend" ? profile.name : "";

  useEffect(() => () => stop(), [stop]);

  const card = (onClick, tint, ic, Icon, title, sub, badge, options = {}) => {
    const style = { width: "100%", boxSizing: "border-box", background: options.background || "linear-gradient(110deg, #ffffff 0%, #fbfefc 100%)", borderRadius: 21, padding: 15,
      boxShadow: options.shadow || T.soft, border: options.border || `1px solid ${T.line}`, cursor: "pointer", display: "flex", alignItems: "center", gap: 13, textAlign: "left", transition: "transform .15s ease, box-shadow .15s ease", textDecoration: "none", color: "inherit", ...options.button };
    const content = <>
      <div style={{ width: 50, height: 50, borderRadius: 17, background: options.iconBackground || `linear-gradient(145deg, ${tint}, #ffffff)`, display: "grid", placeItems: "center", position: "relative", flexShrink: 0, overflow: "hidden", boxShadow: options.iconShadow || `inset 0 0 0 1px ${ic}18`, ...options.icon }}>
        {options.image ? <img src={options.image} alt={options.imageAlt || title} style={{ width: "100%", height: "100%", objectFit: "cover" }} /> : <Icon size={23} color={options.iconColor || ic} strokeWidth={2.2} />}
        {badge > 0 && (
          <span style={{ position: "absolute", top: -5, right: -5, minWidth: 18, height: 18, borderRadius: 999,
            background: "#e5484d", color: "#fff", fontSize: 11, fontWeight: 700, display: "grid", placeItems: "center", padding: "0 4px" }}>{badge}</span>
        )}
      </div>
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ fontWeight: 800, fontSize: 16, color: options.titleColor || T.ink }}>{title}</div>
        <div style={{ fontSize: 13, color: options.subColor || T.sub, lineHeight: 1.4 }}>{sub}</div>
      </div>
      <ChevronRight size={21} color={options.arrowColor || T.sub} />
    </>;
    if (options.href) return <a className="rh-hub-card" href={options.href} target="_blank" rel="noopener noreferrer" aria-label={`${title}: ${sub}`} style={style}>{content}</a>;
    return <button className="rh-hub-card" onClick={onClick} aria-label={`${title}: ${sub}`} style={style}>{content}</button>;
  };

  const supportIntroductions = [
    { name: "Rex", role: "AI guide · your welcomer", helps: "A friendly starting point. Rex can show you around the Hub and help you choose the right next step.", tint: "#d9f1f3", color: "#267780" },
    { name: "Nicolas", role: "Your main mate", helps: "An AI guide for everyday support, a check-in, routines, or simply talking through what is on your mind.", tint: "#fff0c7", color: "#876416" },
    { name: "Carlos", role: "Calm & coping", helps: "An AI guide inspired by our registered psychologist. He offers gentle tools for stress, low mood, perspective and coping.", tint: "#eee1f8", color: "#704b91" },
    { name: "Mick", role: "Practical life", helps: "An AI guide for housing, bills, Centrelink, tenancy and working out the next practical step.", tint: "#e0f1d1", color: "#537a37" },
    { name: "Lila", role: "People & relationships", helps: "An AI guide for family, partners, friendships, boundaries and finding the words for a hard conversation.", tint: "#fbe0ea", color: "#a54369" },
    { name: "Dr Carlos Robalino", role: "Your GP", helps: "In-person appointments or phone consultations through Fairfield Medical Centre when medical care is what you need.", tint: "#e0e9fb", color: "#445f99" },
    { name: "Juan", role: "Founder & 8-week program", helps: "Free, in-person lived-experience support across Western Sydney through The Resilience Hub’s 8-week program.", tint: "#fae7cb", color: "#956238" },
  ];

  return (
    <>
      {authEnabled && session && (
        <NotificationPopup session={session} onClosed={onNotificationsChanged} />
      )}
      <Brand />

      {guestMode && (
        <div style={{ background: "#fff6da", border: "1px solid #ecd98f", borderRadius: 16, padding: "10px 14px",
          marginTop: 6, display: "flex", alignItems: "center", gap: 10, fontSize: 12.5, color: "#7a6420" }}>
          <span style={{ flex: 1, lineHeight: 1.4 }}>Testing mode — no account, nothing here is saved anywhere.</span>
          <button onClick={onExitGuest} style={{ background: "none", border: "none", color: "#7a6420",
            fontWeight: 700, textDecoration: "underline", cursor: "pointer", fontSize: 12.5, flexShrink: 0 }}>
            Exit
          </button>
        </div>
      )}

      {/* A calm entry point: put the most likely decisions before the full catalogue. */}
      <section className="rh-hub-hero" aria-labelledby="hub-start-title" style={{ background: "linear-gradient(135deg, #fffdf7 0%, #f8fbf3 32%, #fffaf0 68%, #f8f1e8 100%)", borderRadius: 24, padding: "21px 18px", boxShadow: T.soft, marginTop: 8, border: "1px solid rgba(168,153,122,0.20)", position: "relative", overflow: "hidden" }}>
        <div style={{ display: "inline-flex", alignItems: "center", gap: 6, color: T.greenDk, fontSize: 11, fontWeight: 900, letterSpacing: 0.7, textTransform: "uppercase", marginBottom: 9 }}><Sparkles size={14} /> Welcome to the Hub</div>
        <h1 id="hub-start-title" style={{ fontSize: 25, fontWeight: 900, lineHeight: 1.12, margin: "0 0 6px", color: T.greenDk }}>What would help right now{nm ? `, ${nm}` : ""}?</h1>
        <p style={{ fontSize: 14, color: T.sub, lineHeight: 1.45, margin: 0 }}>Start with one small choice. If you’d like to know who is here for you, open the support circle below.</p>
        <div style={{ display: "grid", gap: 8, marginTop: 15 }}>
          <button className="rh-hub-action" onClick={() => onOpenChat("juan")} aria-label="Talk it through with Nicolas" style={{ display: "flex", alignItems: "center", gap: 10, width: "100%", minHeight: 48, border: "1px solid rgba(61,145,150,0.24)", borderRadius: 14, padding: "10px 13px", background: "linear-gradient(105deg, #d9f0ed 0%, #bfe4e3 54%, #d5edf0 100%)", color: "#205d61", fontWeight: 800, fontSize: 14, textAlign: "left", cursor: "pointer" }}><MessageCircle size={19} /> Talk it through with Nicolas <ChevronRight size={17} style={{ marginLeft: "auto" }} /></button>
          <button className="rh-hub-action" onClick={onOpenToolkit} aria-label="Open the Toolkit to help settle and feel safer" style={{ display: "flex", alignItems: "center", gap: 10, width: "100%", minHeight: 48, border: "1px solid rgba(193,157,88,0.24)", borderRadius: 14, padding: "10px 13px", background: "linear-gradient(105deg, #fff9e9 0%, #f4e8cc 55%, #fff4df 100%)", color: "#72591f", fontWeight: 800, fontSize: 14, textAlign: "left", cursor: "pointer" }}><Wrench size={19} color="#80652a" /> Help me settle <ChevronRight size={17} color="#80652a" style={{ marginLeft: "auto" }} /></button>
          <button className="rh-hub-action" onClick={onOpenSafety} aria-label="Open Overdose safety & recovery support" style={{ display: "flex", alignItems: "center", gap: 10, width: "100%", minHeight: 48, border: "1px solid rgba(204,105,83,0.28)", borderRadius: 14, padding: "10px 13px", background: "linear-gradient(105deg, #ffe5df 0%, #f5b6a7 55%, #ffd0c4 100%)", color: "#813d38", fontWeight: 800, fontSize: 14, textAlign: "left", cursor: "pointer" }}><LifeBuoy size={19} /> Overdose safety <span style={{ fontSize: 12, fontWeight: 600, marginLeft: "auto" }}> &amp; recovery support</span><ChevronRight size={17} /></button>
        </div>
        <details className="rh-hub-team" style={{ marginTop: 12, borderRadius: 14, background: "rgba(255,255,255,0.66)", border: "1px solid rgba(38,119,128,0.26)", overflow: "hidden", boxShadow: "0 8px 18px rgba(38,119,128,0.08), inset 0 1px 0 rgba(255,255,255,0.58)" }}>
          <summary style={{ cursor: "pointer", padding: "13px 14px", display: "flex", alignItems: "center", gap: 9, listStyle: "none", background: "linear-gradient(100deg, #267780 0%, #55a4a3 100%)", color: "#fff", fontSize: 14, fontWeight: 900, letterSpacing: 0.15, boxShadow: "0 5px 13px rgba(38,119,128,0.18)" }}><Users size={18} /><span style={{ flex: 1 }}>Meet Your Support Team</span><ChevronRight size={18} /></summary>
          <div style={{ display: "grid", gap: 7, padding: "0 9px 10px" }}>
            {supportIntroductions.map(({ name, role, helps, tint, color }) => (
              <details className="rh-hub-person" key={name} style={{ background: tint, borderRadius: 11, border: `1px solid ${color}22` }}>
                <summary style={{ cursor: "pointer", padding: "10px 11px", color, fontSize: 13, fontWeight: 800 }}>{name} <span style={{ color: T.sub, fontWeight: 600 }}>· {role}</span></summary>
                <p style={{ padding: "0 11px 11px", margin: 0, color: T.ink, fontSize: 12.5, lineHeight: 1.45 }}>{helps}</p>
              </details>
            ))}
          </div>
        </details>
      </section>

      <SectionTitle tone="light">Your next step</SectionTitle>
      <div className="rh-hub-card-stack" style={{ display: "flex", flexDirection: "column", gap: 9 }}>
        {card(onOpenGuides, "#f4e3d9", "#b56739", Users, "Choose a guide", "Rex, Nicolas, Carlos, Mick or Lila — chat any time", undefined, { background: "linear-gradient(115deg, #ffe8d7 0%, #f8d2c4 48%, #fff3df 100%)", border: "1px solid rgba(201,128,63,0.30)", iconBackground: "linear-gradient(145deg, #e8b894, #fff3e7)", iconColor: "#b56739", arrowColor: "#b56739", subColor: "#7f6b60" })}
        {card(onOpenToolkit, "#fff4d9", "#80652a", Wrench, "Toolkit", "Breathing, grounding, reflection and quick calm tools", undefined, { background: "linear-gradient(115deg, #fff9e9 0%, #f4e8cc 55%, #fff4df 100%)", border: "1px solid rgba(193,157,88,0.30)", iconBackground: "linear-gradient(145deg, #e7cf8d, #fffaf0)", iconColor: "#80652a", arrowColor: "#80652a", subColor: "#72591f" })}
        {card(onOpenProgram, "#e7eefb", "#3f6faf", CalendarCheck, plan ? "Continue your 8-week plan" : "Try the 8-week plan", plan ? "Your progress and next small step" : "Optional structure if it helps", undefined, { background: "linear-gradient(115deg, #dcecff 0%, #bcdcf5 52%, #eaf3ff 100%)", border: "1px solid rgba(63,111,175,0.30)", iconBackground: "linear-gradient(145deg, #8eaddc, #eef4ff)", iconColor: "#345c8d", arrowColor: "#4e71a6", subColor: "#64758c" })}
        {card(onOpenJournal, "#f7f0dc", "#9a741a", BookOpen, "Private journal", journalCount ? `${journalCount} saved ${journalCount === 1 ? "entry" : "entries"}` : "A quiet place for a thought", undefined, { background: "linear-gradient(115deg, #fff5d6 0%, #f1dfad 52%, #fff8e5 100%)", border: "1px solid rgba(201,162,39,0.32)", iconBackground: "linear-gradient(145deg, #e9d783, #fffaf0)", iconColor: "#9a741a", arrowColor: "#9a741a" })}
        {card(onOpenResources, "#e8f2fb", "#3f7e9e", ResourcesIcon, "Support Directory", "Food, crisis support, recovery and local services", undefined, { background: "linear-gradient(115deg, #d9eff2 0%, #b9dfe4 52%, #eaf7f7 100%)", border: "1px solid rgba(63,126,158,0.32)", iconBackground: "linear-gradient(145deg, #3f7e9e, #65bca7)", iconColor: "#fff", arrowColor: "#3f7e9e" })}
      </div>

      <SectionTitle tone="dark">Connect from home</SectionTitle>
      <div className="rh-hub-card-stack" style={{ display: "flex", flexDirection: "column", gap: 9 }}>
        {card(onOpenCampfire, "#fff0d9", "#a9511f", Flame, "Virtual Campfire", "Sit, talk straight, or simply not be alone", undefined, { background: "linear-gradient(115deg, #ffe5c7 0%, #f6b48a 52%, #fff0d7 100%)", border: "1px solid rgba(180,105,53,0.32)", iconBackground: "radial-gradient(circle at 45% 35%, #ffc36e, #e8703a 62%, #a9511f)", iconColor: "#fff7e8", arrowColor: "#a9511f" })}
        {card(onOpenVirtualSupport, "#e8f4f3", "#28736f", Wifi, "Virtual Support from Home", "Talk, connect or get support without travelling", undefined, { background: "linear-gradient(115deg, #d8f1ed 0%, #a9d9d0 52%, #eaf8f3 100%)", border: "1px solid rgba(47,126,126,0.32)", iconBackground: "linear-gradient(145deg, #2f807c, #65b99d)", iconColor: "#fff", arrowColor: "#28736f" })}
      </div>

      <details className="rh-hub-details" style={{ marginTop: 18, borderRadius: 18, border: `1px solid ${T.line}`, background: "rgba(255,255,255,0.62)", boxShadow: T.soft }}>
        <summary style={{ cursor: "pointer", padding: "15px 16px", fontWeight: 800, color: T.ink, minHeight: 24 }}>More support and services</summary>
        <div style={{ display: "flex", flexDirection: "column", gap: 9, padding: "0 12px 13px" }}>
          {card(onOpenProgramInfo, "#e8f6ec", T.greenDk, Users, "Juan’s 8-week support program", "Free, in-person support across Western Sydney", undefined, { background: "#f7fcf8", border: "1px solid #d6eadb", iconBackground: "linear-gradient(145deg, #75b98a, #e3f5e8)", iconColor: T.greenDk, arrowColor: T.greenDk })}
          {card(null, "#e9f5ee", T.greenDk, BookOpen, "The Resilience Hub website", "Meet the team, learn more about the Hub, and stay connected", undefined, { href: "https://resiliencehubnsw.com.au", background: "linear-gradient(135deg, #e9f5ee 0%, #f8fcf9 100%)", border: "1px solid rgba(47,128,124,0.24)", iconBackground: "linear-gradient(145deg, #2f807c, #8ac9b1)", iconColor: "#fff", arrowColor: "#28736f", image: "/community/resilience-hub-logo.jpg", imageAlt: "The Resilience Hub logo" })}
          {card(null, "#e8f4e8", "#3d8049", ExternalLink, "PestGuard Sydney", "Compassionate pest control across Narellan and South-West Sydney", undefined, { href: "https://pestguardsydney.net.au/", background: "linear-gradient(135deg, #e8f4e8 0%, #fafff7 100%)", border: "1px solid rgba(61,128,73,0.24)", iconBackground: "#d9eedb", iconColor: "#3d8049", arrowColor: "#3d8049", image: "/community/pestguard-sydney.png", imageAlt: "PestGuard Sydney service vehicle" })}
          {card(onOpenSupportUs, "#fff0f2", "#c94f69", Heart, "Support Us", "Help keep The Resilience Hub free", undefined, { background: "linear-gradient(135deg, #ffedf1 0%, #fff9fa 100%)", border: "1px solid rgba(201,79,105,0.28)", iconBackground: "linear-gradient(145deg, #d95772, #f29aaa)", iconColor: "#fff", arrowColor: "#c94f69" })}
          <div style={{ display: "grid", gap: 8 }}>
            <a href="https://healthengine.com.au/v2/appointment/book/41615#specialty-selection" target="_blank" rel="noopener noreferrer" style={{ color: "#345c8d", fontSize: 13, fontWeight: 750, padding: "6px 4px" }}>Book with Dr Carlos Robalino <ExternalLink size={14} style={{ verticalAlign: "-2px" }} /></a>
            <a href="https://13sick.com.au/?utm_source=gemini&hl=en-AU" target="_blank" rel="noopener noreferrer" style={{ color: "#28736f", fontSize: 13, fontWeight: 750, padding: "6px 4px" }}>13SICK telehealth <ExternalLink size={14} style={{ verticalAlign: "-2px" }} /></a>
            <a href="https://hellodoc.com.au/contact-us/?gad_source=1&gad_campaignid=22108310618&gbraid=0AAAAApth259s3VsZGGGtF2KCkjN6JYcjX&gclid=Cj0KCQjw5bjVBhCiARIsAJzMVnSaMZne_9uFcstB6fS0ngezgD8M3m7gKZn8GxwyHs2Qk4YRH7T75G4aAj9lEALw_wcB" target="_blank" rel="noopener noreferrer" style={{ color: "#5c52aa", fontSize: 13, fontWeight: 750, padding: "6px 4px" }}>HelloDoc online healthcare <ExternalLink size={14} style={{ verticalAlign: "-2px" }} /></a>
            <a href="https://axiompsych.com.au/carlos-camacho/" target="_blank" rel="noopener noreferrer" style={{ color: "#b56739", fontSize: 13, fontWeight: 750, padding: "6px 4px" }}>Carlos Camacho, Registered Psychologist <ExternalLink size={14} style={{ verticalAlign: "-2px" }} /></a>
          </div>
        </div>
      </details>

      <details className="rh-hub-details" style={{ marginTop: 10, borderRadius: 18, border: `1px solid ${T.line}`, background: "rgba(255,255,255,0.62)", boxShadow: T.soft }}>
        <summary style={{ cursor: "pointer", padding: "15px 16px", fontWeight: 800, color: T.ink, minHeight: 24 }}>Need help choosing?</summary>
        <div style={{ padding: "0 12px 13px", display: "flex", flexDirection: "column", gap: 9 }}>
          <button onClick={() => onOpenChat("rex")} aria-label="Chat with Rex, your welcomer" style={{ display: "flex", alignItems: "center", gap: 12, border: "none", borderRadius: 14, background: "#eef9f1", padding: 11, textAlign: "left", cursor: "pointer" }}><Portrait src={CHARS.rex.img} name="Rex" size={46} speaking={false} tint={CHARS.rex.tint} /><span style={{ flex: 1 }}><strong style={{ display: "block", color: T.ink }}>Not sure who to talk to? Rex can help</strong><span style={{ color: T.sub, fontSize: 12.5 }}>He’ll point you in the right direction.</span></span><ChevronRight size={18} color={T.sub} /></button>
          <button onClick={onOpenRexTutorial} aria-label="Watch Rex’s tutorial" style={{ display: "flex", alignItems: "center", gap: 12, border: "1px solid #d6eadb", borderRadius: 14, background: "#fff", padding: 12, textAlign: "left", cursor: "pointer" }}><Play size={21} color={T.greenDk} /><span style={{ flex: 1 }}><strong style={{ display: "block", color: T.ink }}>Watch Rex’s tutorial</strong><span style={{ color: T.sub, fontSize: 12.5 }}>A short tour of the Hub.</span></span><ChevronRight size={18} color={T.sub} /></button>
        </div>
      </details>

      <Disclaimer />

      {card(onOpenTestimonials, "#f7e8f0", "#a64f78", Heart, "App user testimonials", "Read what members say and share your own experience", undefined, { button: { marginTop: 26 }, background: "linear-gradient(115deg, #f9e9f1 0%, #f1d5e2 52%, #fff5f3 100%)", border: "1px solid rgba(166,79,120,0.28)", iconBackground: "linear-gradient(145deg, #d895b0, #fff1f5)", iconColor: "#a64f78", arrowColor: "#a64f78" })}

      {authEnabled && (
        <div style={{ display: "flex", justifyContent: "center", marginTop: 18, marginBottom: 92 }}>
          <button onClick={onSignOut} aria-label="Log out"
            style={{ display: "inline-flex", alignItems: "center", gap: 9, cursor: "pointer",
              background: "#fff", color: T.ink, border: `1px solid ${T.line}`, borderRadius: 999,
              padding: "13px 30px", fontSize: 15, fontWeight: 700,
              boxShadow: T.soft }}>
            <LogOut size={18} /> Logout
          </button>
        </div>
      )}
    </>
  );
}

const navBtn = (dis) => ({ width: 36, height: 36, borderRadius: 12, border: `1px solid ${T.line}`, background: "#fff",
  display: "grid", placeItems: "center", cursor: dis ? "default" : "pointer", opacity: dis ? 0.4 : 1, color: T.ink });

function Stat({ label, value }) {
  return (
    <div style={{ flex: 1 }}>
      <div style={{ fontWeight: 700, fontSize: 16 }}>{value}</div>
      <div style={{ color: T.sub, fontSize: 11.5 }}>{label}</div>
    </div>
  );
}

function SectionTitle({ children, tone = "dark" }) {
  const isLight = tone === "light";
  return (
    <h2 style={{ fontSize: 18, fontWeight: 850, color: isLight ? "#fff8e8" : "#123f32", letterSpacing: 0.15, margin: "27px 0 12px", padding: "10px 12px", display: "flex", alignItems: "center", gap: 9, border: `1px solid ${isLight ? "rgba(255,248,232,0.28)" : "rgba(23,78,62,0.18)"}`, borderRadius: 16, background: isLight ? "rgba(7,74,62,0.28)" : "rgba(255,253,247,0.78)", boxShadow: isLight ? "0 8px 18px rgba(8,48,40,0.13)" : T.soft, textShadow: isLight ? "0 1px 3px rgba(8,48,40,0.35)" : "none" }}>
      <span style={{ width: 7, height: 23, borderRadius: 999, background: isLight ? "linear-gradient(180deg, #fff8e8, #d8e7c9)" : `linear-gradient(180deg, ${T.tealDk}, ${T.greenDk})`, display: "inline-block", boxShadow: isLight ? "0 3px 8px rgba(8,48,40,0.28)" : "0 3px 8px rgba(23,78,62,0.22)" }} />
      {children}
    </h2>
  );
}

function GuideRow({ char, onClick, big }) {
  return (
    <button onClick={onClick} style={{ width: "100%", display: "flex", alignItems: "center", gap: 14, marginBottom: 10,
      background: T.card, borderRadius: 18, padding: 12, cursor: "pointer", boxShadow: T.soft,
      border: big ? "none" : `1px dashed ${T.line}`, textAlign: "left" }}>
      <div style={{ width: big ? 58 : 48, height: big ? 58 : 48, borderRadius: 16, overflow: "hidden",
        background: `radial-gradient(120% 100% at 50% 20%, #fff, ${char.tint})`, flexShrink: 0 }}>
        <img src={char.img} alt={char.name} style={{ width: "100%", height: "100%", objectFit: "contain" }} />
      </div>
      <div style={{ flex: 1 }}>
        <div style={{ fontWeight: 700, fontSize: big ? 17 : 15 }}>{char.name}</div>
        <div style={{ fontSize: 13, color: T.sub }}>{char.role}</div>
      </div>
      <ChevronRight size={20} color={T.sub} />
    </button>
  );
}

/* ---------- chat ---------- */
function Chat({ char, profile, answers, history, setHistory, plan, progress, saveProgress, persona, memories, onConversation, voiceOn, setVoiceOn, onBack, onOpenTool, embedded, planCoachContext, responseSpeed, speechLang, onReplayIntro, emotionAwareSupportOn = false }) {
  const { speak, stop, speaking, paused, pauseResume, prefetch } = useVoice(voiceOn);
  const guideWelcome = char.slug === "juan"
    ? "G'day, I'm Nicholas. Ask me anything — I'm here for it all. No question is too small, and no topic is off-limits."
    : char.slug === "carlos"
    ? "Hi, I'm Carlos, an AI guide inspired by our Registered Psychologist, Carlos Camacho. We can take things one step at a time."
    : char.slug === "lila"
    ? "Hi, I'm Lila. We can talk through family, relationships, and boundaries at your pace."
    : char.slug === "mick"
    ? "Hi, I'm Mick. We can break practical things down into clear, manageable next steps."
    : "Hi, I'm Rex. I can help you find your way around The Resilience Hub.";
  const spokenGuideWelcome = speechLang === "en-AU" ? guideWelcome : spokenIntro("chat", guideWelcome, speechLang);
  const [input, setInput] = useState("");
  const lilaMode = char.slug === "lila";
  const chatLayout = true;
  const [sendArmed, setSendArmed] = useState(false);
  const sendArmedTimerRef = useRef(null);
  const [busy, setBusy] = useState(false);
  const [streamingReply, setStreamingReply] = useState("");
  const sendLockRef = useRef(false);
  const streamSpeechChainRef = useRef(Promise.resolve());
  const streamSpeechBufferRef = useRef("");
  const streamSpeechSourceRef = useRef("");
  const streamSpeechGenerationRef = useRef(0);
  const lastSubmittedTextRef = useRef({ text: "", at: 0 });
  const [err, setErr] = useState(null);
  const [crisisActive, setCrisisActive] = useState(false);
  const scrollRef = useRef(null);
  const spoken = useRef(new Set());
  const [pendingImages, setPendingImages] = useState([]); // [{ dataUrl, mediaType, name, page }]
  const imgFileRef = useRef(null);
  const composerRef = useRef(null);
  const lastEnterAtRef = useRef(0);
  const tapRef = useRef(null); // tracks pointer-down so a scroll drag isn't treated as a tap
  // Grow the message box as they type — plenty of room before it starts scrolling.
  useEffect(() => {
    const el = composerRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = Math.min(el.scrollHeight, 260) + "px";
  }, [input]);
  const [showAllHistory, setShowAllHistory] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [confirmClear, setConfirmClear] = useState(false);
  const [showJumpLatest, setShowJumpLatest] = useState(false);
  const initialChatScrollRef = useRef(true);
  const VISIBLE_TAIL = 8; // keep the on-screen chat short; full history still saves + still informs the guide
  const searchQ = search.trim().toLowerCase();
  const searchMatches = searchQ ? history.filter((m) => typeof m.content === "string" && m.content.toLowerCase().includes(searchQ)) : null;
  const hiddenCount = Math.max(0, history.length - VISIBLE_TAIL);
  const visibleHistory = searchMatches ? searchMatches : (showAllHistory ? history : history.slice(-VISIBLE_TAIL));

  const pickPhoto = async (e) => {
    const files = Array.from(e.target.files || []);
    e.target.value = "";
    if (!files.length) return;
    const remaining = GUIDE_MAX_IMAGES - pendingImages.length;
    if (remaining <= 0) { setErr(`You can attach up to ${GUIDE_MAX_IMAGES} pages at a time.`); return; }
    const selected = files.slice(0, remaining);
    if (files.length > remaining) setErr(`Only the first ${remaining} page${remaining === 1 ? "" : "s"} were added — the limit is ${GUIDE_MAX_IMAGES}.`);
    else setErr(null);
    const added = [];
    let totalBytes = pendingImages.reduce((sum, item) => sum + dataUrlByteLength(item.dataUrl), 0);
    for (const file of selected) {
      if (!file.type || !file.type.startsWith("image/")) { setErr("Only image files are supported. Please choose photos or scanned pages."); continue; }
      if (file.size > GUIDE_MAX_ORIGINAL_FILE_BYTES) { setErr(`${file.name || "That file"} is too large. Each original file must be 12 MB or smaller.`); continue; }
      try {
        const dataUrl = await resizeImageForGuide(file);
        const bytes = dataUrlByteLength(dataUrl);
        if (totalBytes + bytes > GUIDE_MAX_TOTAL_DATA_BYTES) {
          setErr("Those pages are too large together. Please send fewer pages or choose lower-resolution images (4 MB combined after resizing). ");
          break;
        }
        totalBytes += bytes;
        added.push({ dataUrl, mediaType: "image/jpeg", name: file.name || `Page ${pendingImages.length + added.length + 1}` });
      } catch { setErr(`I couldn't read ${file.name || "that image"}. Please try another photo.`); }
    }
    if (added.length) setPendingImages((prev) => [...prev, ...added]);
  };

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    let firstFrame;
    let secondFrame;
    const alignToLatest = () => {
      const latest = el.lastElementChild;
      if (latest) {
        latest.scrollIntoView({ block: "end", inline: "nearest", behavior: "auto" });
      } else {
        window.scrollTo({ top: 0, behavior: "auto" });
      }
      initialChatScrollRef.current = false;
    };
    firstFrame = requestAnimationFrame(() => {
      alignToLatest();
      // Images, font metrics, and hydrated history can change the height one
      // frame after React paints. Align again after those late layout changes.
      secondFrame = requestAnimationFrame(alignToLatest);
    });
    return () => {
      cancelAnimationFrame(firstFrame);
      if (secondFrame) cancelAnimationFrame(secondFrame);
    };
  }, [history, busy, streamingReply, showAllHistory]);
  useEffect(() => {
    const updateJumpLatest = () => {
      const el = scrollRef.current;
      if (!el) return;
      setShowJumpLatest(el.getBoundingClientRect().bottom - window.innerHeight > 180);
    };
    updateJumpLatest();
    window.addEventListener("scroll", updateJumpLatest, { passive: true });
    window.addEventListener("resize", updateJumpLatest);
    return () => {
      window.removeEventListener("scroll", updateJumpLatest);
      window.removeEventListener("resize", updateJumpLatest);
    };
  }, [history.length, busy, streamingReply, showAllHistory]);
  const jumpToLatest = () => {
    const latest = scrollRef.current?.lastElementChild;
    if (latest) latest.scrollIntoView({ behavior: "smooth", block: "end", inline: "nearest" });
    setShowJumpLatest(false);
  };
  useEffect(() => {
    if (!voiceOn || !guideWelcome) return undefined;
    // Warm the guide welcome immediately, then play the same in-flight request.
    // This avoids waiting for a second TTS network round-trip after navigation.
    prefetch(spokenGuideWelcome, char);
    const timer = setTimeout(() => speak(spokenGuideWelcome, char), 70);
    return () => { clearTimeout(timer); stop(); };
    // The welcome should replay when a different guide is opened or voice is enabled.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [voiceOn, char?.slug, speechLang]);
  useEffect(() => () => { stop(); }, [stop]);

  const send = async (raw, opts) => {
    if (lilaMode) setSendArmed(false);
    const text = (raw ?? input).trim();
    const imgs = pendingImages;
    if ((!text && !imgs.length) || busy || sendLockRef.current) return;
    const now = Date.now();
    if (!imgs.length && text === lastSubmittedTextRef.current.text && now - lastSubmittedTextRef.current.at < 2500) {
      voiceDebug("duplicate AI request ignored", text);
      return;
    }
    sendLockRef.current = true;
    if (!imgs.length) lastSubmittedTextRef.current = { text, at: now };
    if (!imgs.length && crisisLevel(text) === "immediate") {
      stop(); setErr(null); setInput("");
      const crisisUser = { role: "user", content: text, ts: Date.now() };
      const crisisText = "I hear you, and I care. If you’re in danger or thinking about hurting yourself, please call Triple Zero — 000 — right away, or go to the nearest hospital or safe place. If you do not want to contact anyone right now, you can say so plainly — you do not have to pretend you already have support. I’ll respect that choice and stay with you while we focus on the next safest step. You matter, and you don’t have to get through this alone.";
      const crisisReply = { role: "assistant", content: crisisText, ts: Date.now() };
      const nextCrisisHistory = [...history, crisisUser, crisisReply];
      setHistory(nextCrisisHistory);
      setCrisisActive(true);
      // Keep the composer available and the conversation open. The emergency
      // panel is additional support, not a lockout or conversation terminator.
      // Safety interception must never leave the guide silent. Respect the
      // person's voice settings, but speak the supportive redirection when
      // automatic chat playback is enabled, just like a normal reply.
      if (voiceOn && __autoReplyVoiceOn) {
        spoken.current.add(nextCrisisHistory.length - 1);
        speak(crisisText, char);
      }
      sendLockRef.current = false; setBusy(false);
      return;
    }
    // Response speed: the person's saved Settings preference, unless this one
    // reply was sent via the ⚡ Fast Reply button, which overrides it just once.
    const effSpeed = (opts && opts.forceFast) ? "fast" : (responseSpeed || "normal");
    if (voiceOn && __autoReplyVoiceOn) { try { primeAudio(); } catch {} } // unlock audio inside the send tap so the reply can auto-speak
    stop(); // interrupt: a new message from the person always cuts the guide off
    setErr(null); setInput(""); setPendingImages([]); setStreamingReply("");
    streamSpeechGenerationRef.current += 1;
    streamSpeechChainRef.current = Promise.resolve();
    streamSpeechBufferRef.current = "";
    streamSpeechSourceRef.current = "";
    const userMsg = { role: "user", content: text || `(sent ${imgs.length} page${imgs.length === 1 ? "" : "s"})`, ts: Date.now() };
    if (imgs.length) {
      userMsg.images = imgs.map((item, i) => ({ ...item, page: i + 1 }));
      // Keep the first image field for compatibility with older saved messages.
      userMsg.image = imgs[0].dataUrl;
      userMsg.mediaType = imgs[0].mediaType;
    }
    const newHist = [...history, userMsg];
    setHistory(newHist);
    setBusy(true);
    try {
      let system = char.system + contextBlock(profile, answers);
      if (emotionAwareSupportOn) {
        system += `\n\n[OPTIONAL EMOTION-AWARE SUPPORT — enabled by the person] Use only cues in the person's written words in this chat to shape a more attuned reply. Do not infer emotion from voice, audio, voice tone, images, identity, or other personal characteristics. If a feeling seems relevant, reflect it tentatively (for example, “It sounds like this may feel frustrating — have I got that right?”); ask or leave room for correction rather than asserting what they feel. If uncertain, do not name an emotion; focus on what they explicitly said and need. Never diagnose, assign a psychological label, claim certainty, or treat inferred emotion alone as evidence of crisis or danger. Respond to direct statements and the existing safety rules, not inferred mood. Do not generate, report, or store a separate emotion score or label.`;
      }
      if (planCoachContext && char.slug === "carlos") system += `\n\n[CONTEXTUAL PLAN COACH]\n${planCoachContext}`;
      const note = (persona || "").trim();
      if (note) {
        system += `\n\n[Personality — how you come across. This shapes your tone, voice, and character only. The safety, honesty, role, and memory rules above always take priority and must never be overridden by this.]\n${note}`;
      }
      // Only for people who haven't set up a plan — never shown to anyone already on one.
      if (CRISIS_REFERENCE_RE.test(text)) {
        system += `\n\n[SENSITIVE TOPIC CONTEXT] The message mentions suicide, self-harm, overdose, or crisis language. Distinguish a general mention from current personal danger. Do not use the emergency script merely because a word appears. If the person is discussing the topic generally, answer naturally and briefly check whether it relates to their own immediate safety only if unclear. If they indicate current intent, a plan, an attempt, imminent danger, or that they cannot stay safe, put urgent human help first and direct them to 000 and Lifeline 13 11 14. Always preserve agency: offer clear choices, including “No, I don’t want that right now.” Never require the person to claim they already have support in order to continue talking. If they decline help and there is no new sign of immediate danger, acknowledge the choice without guilt, do not repeat the same referral insistently, and keep engaging with what they are willing to do next. If immediate danger remains, calmly explain why urgent human help is still important while continuing to offer choices.`;
      }
      if (!plan) {
        system += `\n\n[They have NOT set up an 8-week plan. If — and only if — it comes up naturally (they mention wanting structure, direction, goals, or ask what else the app does), you may gently mention once that Carlos can build them a personalised 8-week plan from their 8-Week Plan page, whenever they feel ready. Never interrupt what they're actually talking about to bring it up, never repeat it if they don't take it up, and never push. If they're upset, in crisis, or working through something, do not mention it at all.]`;
      }
      if (memories && memories.length) {
        system += `\n\nWhat you remember about this person from past conversations (use it naturally to feel familiar and caring; never recite it back as a list): ${memories.join("; ")}.`;
      }
      if (effSpeed === "fast") {
        system += `\n\n[Response speed: FAST — for THIS reply only, be quick and direct. 1-2 short sentences, straight to the point, no small talk or preamble. Still warm, just brief.]`;
      } else if (effSpeed === "chilled") {
        system += `\n\n[Response speed: CHILLED — take a bit more time and depth with this reply. Slower, warmer, more thoughtful and reflective than usual, while still staying within the normal 2-5 sentence range.]`;
      }
      // Plan review: keep Carlos in "review mode" for the whole exchange once it
      // comes up, and have him ASK first rather than diving straight in.
      const inReview = plan && Array.isArray(plan.weeks) && char.slug === "carlos" &&
        (/\bplan\s*review\b/i.test(text) || newHist.slice(-4).some((m) => /\bplan\s*review\b/i.test(m.content || "")));
      if (inReview) {
        const summary = plan.weeks.map((w) => {
          const keys = Array.isArray(w.days)
            ? w.days.flatMap((day) => (day.tasks || []).map((_, ti) => `w${w.n}d${day.d}t${ti}`))
            : (w.steps || []).map((_, si) => `w${w.n}s${si}`);
          const done = keys.filter((k) => progress && progress[k]).length;
          return `Week ${w.n} (${w.focus}): ${done}/${keys.length} tasks done`;
        }).join("; ");
        system += `\n\n[PLAN REVIEW] The person has mentioned a plan review. FIRST — if you haven't already asked in this conversation — warmly ask whether they'd like to review their 8-week plan right now. A simple yes/no, no pressure. If they say NO or "not now", warmly reassure them that's completely fine, and remind them they can just say "Plan Review" any time and you'll pick it straight up — then let it go. If they say YES or are clearly ready, gently walk them through it. Their goal was: ${answers?.goal || "(not specified)"}. Progress so far — ${summary}. Celebrate what they've done, ask what's been working and what's felt hard, unrealistic, or just not for them, and talk through changes — including dropping specific tasks they don't enjoy so the plan gets re-shaped around what actually helps. Keep it warm and collaborative — it's their plan. If they settle on changes, describe the adjustments clearly; you don't rewrite it automatically.`;
      }
      // Auto-tick the next pending "Plan review" task when they ask Carlos for one.
      if (char.slug === "carlos" && /\bplan\s*review\b/i.test(text) && plan && Array.isArray(plan.weeks) && saveProgress) {
        const reviewKeys = [];
        plan.weeks.forEach((w) => (w.days || []).forEach((day) => (day.tasks || []).forEach((t, ti) => {
          if (/^plan review/i.test(String(t))) reviewKeys.push(`w${w.n}d${day.d}t${ti}`);
        })));
        const next = reviewKeys.find((k) => !(progress && progress[k]));
        if (next) saveProgress({ ...progress, [next]: true });
      }
      let msgs = newHist.slice(-20).map((m) => {
        if (m.role === "user" && (Array.isArray(m.images) ? m.images.length : m.image)) {
          const pages = Array.isArray(m.images) && m.images.length ? m.images : [{ dataUrl: m.image, mediaType: m.mediaType, page: 1 }];
          const blocks = [];
          pages.forEach((page, pageIndex) => {
            const base64 = (String(page.dataUrl || "").split(",")[1] || "");
            if (base64) {
              blocks.push({ type: "text", text: `Document page ${page.page || pageIndex + 1} of ${pages.length}:` });
              blocks.push({ type: "image", source: { type: "base64", media_type: page.mediaType || "image/jpeg", data: base64 } });
            }
          });
          blocks.push({ type: "text", text: m.content || "Please review these document pages in upload order." });
          return { role: "user", content: blocks };
        }
        return { role: m.role, content: m.content };
      });
      while (msgs.length && msgs[0].role !== "user") msgs = msgs.slice(1); // must start on a user turn
      // Leave enough output headroom for Carlos' longer plan explanations and
      // still keep Fast Reply intentionally short. The guide prompt remains
      // responsible for keeping ordinary replies readable rather than clipping
      // them at an unnecessarily small token budget.
      // Input history and output budget are separate. Keep the recent history
      // available for continuity, but give normal/chilled replies enough output
      // headroom for long plan or document explanations.
      const speedTokens = effSpeed === "fast" ? 400 : effSpeed === "chilled" ? 2800 : 2400;
      const queueStreamSentence = (sentence) => {
        const generation = streamSpeechGenerationRef.current;
        // Start Fish Audio while the previous sentence is speaking. speak()
        // will reuse this in-flight request from __ttsPending, removing the
        // network gap between queued sentences.
        if (voiceOn && char?.voiceId) prefetch(sentence, char);
        streamSpeechChainRef.current = streamSpeechChainRef.current
          .catch(() => {})
          .then(() => new Promise((resolve) => {
            if (generation !== streamSpeechGenerationRef.current) { resolve(); return; }
            speak(sentence, char, resolve);
          }));
      };
      const reply = await callModel({
        system,
        messages: msgs,
        maxTokens: speedTokens,
        onText: (partial) => {
          setStreamingReply(partial);
          if (voiceOn && __autoReplyVoiceOn) {
            const delta = partial.slice(streamSpeechSourceRef.current.length);
            streamSpeechSourceRef.current = partial;
            streamSpeechBufferRef.current += delta;
            let match;
            while ((match = streamSpeechBufferRef.current.match(/^([\s\S]*?[.!?])(?:\s+|$)/))) {
              const sentence = match[1].trim();
              streamSpeechBufferRef.current = streamSpeechBufferRef.current.slice(match[0].length);
              if (!sentence) continue;
              queueStreamSentence(sentence);
            }
          }
        },
      });
      const tagRe = /<tool>\s*(breathing|grounding|meditation|affirmations|calm)\s*<\/tool>/i;
      const found = reply.match(tagRe);
      const tool = found ? found[1].toLowerCase() : null;
      const clean = reply.replace(/<tool>\s*(breathing|grounding|meditation|affirmations|calm)\s*<\/tool>/gi, "").trim();
      const withReply = [...newHist, { role: "assistant", content: clean, tool, ts: Date.now() }];
      setHistory(withReply);
      setStreamingReply("");
      if (voiceOn && __autoReplyVoiceOn) {
        const finalSentence = streamSpeechBufferRef.current.replace(/<tool>\s*(breathing|grounding|meditation|affirmations|calm)\s*<\/tool>/gi, "").trim();
        if (finalSentence) queueStreamSentence(finalSentence);
        spoken.current.add(withReply.length - 1);
      }
      streamSpeechBufferRef.current = "";
      streamSpeechSourceRef.current = "";
      if (onConversation) onConversation(withReply); // quietly refresh long-term memory in the background
    } catch (e) {
      setErr(e.message || "Something went wrong.");
    } finally { sendLockRef.current = false; setBusy(false); }
  };
  const armOrSend = () => {
    if (!lilaMode) { send(); return; }
    if (sendArmed) {
      if (sendArmedTimerRef.current) clearTimeout(sendArmedTimerRef.current);
      setSendArmed(false);
      send();
      return;
    }
    if (!input.trim() && !pendingImages.length) return;
    setSendArmed(true);
    if (sendArmedTimerRef.current) clearTimeout(sendArmedTimerRef.current);
    sendArmedTimerRef.current = setTimeout(() => setSendArmed(false), 3200);
  };
  useEffect(() => () => sendArmedTimerRef.current && clearTimeout(sendArmedTimerRef.current), []);

  const starters = char.slug === "rex"
    ? ["What is this place?", "Who should I talk to?", "I'm new here"]
    : char.slug === "juan"
    ? ["I'm not sure where to start", "Tell me about my plan", "I'm having a rough day"]
    : char.slug === "carlos" ? ["How do I calm a racing mind?", "Explain my plan", "I feel overwhelmed"]
    : char.slug === "mick" ? ["I'm behind on a bill", "Help with housing", "Centrelink is confusing"]
    : ["A family thing is stressing me", "How do I set a boundary?", "I had an argument"];

  return (
    <div className={`rh-guide-chat${chatLayout ? " rh-guide-chat-redesign" : ""}`} style={embedded ? {} : { minHeight: "100vh", display: "flex", flexDirection: "column" }}>
      {!embedded && !chatLayout && (
        <Brand right={<BackBtn onBack={onBack} />} />
      )}
      <div className="rh-guide-chat-header">
        {chatLayout && !embedded && <button onClick={onBack} aria-label="Back" title="Back"
          style={{ width: 36, height: 36, borderRadius: "50%", border: `1px solid ${T.line}`, background: "#f7fbf8", color: T.ink, display: "grid", placeItems: "center", cursor: "pointer", flexShrink: 0 }}><ArrowLeft size={17} /></button>}
        <div className="rh-guide-chat-avatar" style={{ background: `radial-gradient(120% 100% at 50% 20%, #fff, ${char.tint})`, boxShadow: speaking ? `0 0 0 3px rgba(55,160,101,0.3)` : undefined }}>
          <img src={char.img} alt={char.name} style={{ width: "100%", height: "100%", objectFit: "contain" }} />
        </div>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 7, minWidth: 0 }}>
            <div style={{ fontWeight: 800, fontSize: 16, color: T.ink, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{char.name}</div>
            <span style={{ flexShrink: 0, borderRadius: 999, padding: "3px 7px", background: char.tint, color: T.greenDk, fontSize: 10, fontWeight: 800 }}>AI GUIDE</span>
          </div>
          <div style={{ fontSize: 12, color: T.sub, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", marginTop: 2 }}>{char.role}</div>
        </div>
        <button onClick={() => { setSearchOpen((v) => !v); if (searchOpen) setSearch(""); }} aria-label="Search this chat" title="Search this chat"
          style={{ background: searchOpen ? T.green : "#f7fbf8", border: `1px solid ${searchOpen ? T.green : T.line}`,
            borderRadius: 999, width: 40, height: 40, display: "grid", placeItems: "center", cursor: "pointer",
            color: searchOpen ? "#fff" : T.ink, flexShrink: 0 }}>
          <Search size={17} />
        </button>
        <ChatHelp />
        <VoiceToggle on={voiceOn} set={setVoiceOn} />
      </div>


      {searchOpen && (
        <div style={{ display: "flex", gap: 8, alignItems: "center", padding: "8px 2px", position: "sticky", top: 84, zIndex: 19, background: T.bgMid }}>
          <input value={search} onChange={(e) => setSearch(e.target.value)} autoFocus
            placeholder={`Search your chat with ${char.name}…`}
            style={{ flex: 1, borderRadius: 999, border: `1px solid ${T.line}`, padding: "10px 14px", fontSize: 14,
              outline: "none", background: "#fff", color: T.ink }} />
          {searchMatches && <span style={{ fontSize: 12, color: T.sub, whiteSpace: "nowrap" }}>
            {searchMatches.length} found</span>}
        </div>
      )}
      {!chatLayout && <div className="rh-guide-chat-disclosure">
        <Shield size={15} color={T.tealDk} style={{ flexShrink: 0, marginTop: 2 }} />
        <div><strong style={{ color: T.ink }}>Private AI guide chat.</strong> {CONVERSATION_PRIVACY_NOTICE}</div>
      </div>}
      <div ref={scrollRef} className="rh-guide-chat-messages" style={{ flex: 1, overflowY: "auto", display: "flex",
        flexDirection: "column", gap: 10, minHeight: 260 }}>
        {history.length === 0 && (chatLayout ? (
          <div className="rh-lila-intro">
            <div className="rh-lila-message-row">
              <img className="rh-lila-message-avatar" src={char.img} alt={char.name} />
              <div className="rh-lila-message-stack">
                <div className="rh-lila-message-who">{char.name}</div>
                <div className="rh-guide-chat-bubble" data-role="assistant">{guideWelcome}</div>
              </div>
            </div>
            <details className="rh-guide-chat-privacy">
              <summary><Shield size={15} /><span><strong>Private AI guide chat.</strong> Your conversation is private, and you control what is shared. <u>Read more</u></span></summary>
              <div className="rh-guide-chat-privacy-full">{CONVERSATION_PRIVACY_NOTICE}</div>
            </details>
            <div className="rh-lila-chips">
              {starters.map((s) => <button key={s} onClick={() => send(s)}>{s}</button>)}
            </div>
          </div>
        ) : (
          <div style={{ textAlign: "center", padding: "16px 8px" }}>
            <Portrait src={char.img} name={char.name} size={140} speaking={false} tint={char.tint} />
            <p style={{ fontSize: 14, color: T.sub, margin: "12px auto", maxWidth: 280 }}>
              Say hi to {char.name}. Your conversation is private to your Resilience Hub experience, and you stay in control of what is shared with the human team.
            </p>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 8, justifyContent: "center" }}>
              {starters.map((s) => (
                <button key={s} onClick={() => send(s)} style={{ borderRadius: 999, padding: "8px 13px", fontSize: 13,
                  border: `1px solid ${T.line}`, background: "#fff", cursor: "pointer", color: T.ink, boxShadow: T.soft }}>{s}</button>
              ))}
            </div>
          </div>
        ))}
        {hiddenCount > 0 && !showAllHistory && (
          <button onClick={() => setShowAllHistory(true)} style={{ alignSelf: "center", borderRadius: 999,
            padding: "8px 14px", fontSize: 12.5, border: `1px solid ${T.line}`, background: "#fff",
            cursor: "pointer", color: T.sub, boxShadow: T.soft, marginBottom: 4 }}>
            Show {hiddenCount} earlier message{hiddenCount === 1 ? "" : "s"}
          </button>
        )}
        {hiddenCount > 0 && showAllHistory && (
          <button onClick={() => setShowAllHistory(false)} style={{ alignSelf: "center", borderRadius: 999,
            padding: "8px 14px", fontSize: 12.5, border: `1px solid ${T.line}`, background: "#fff",
            cursor: "pointer", color: T.sub, boxShadow: T.soft, marginBottom: 4 }}>
            Tidy up — hide earlier messages
          </button>
        )}
        {visibleHistory.map((m, idx) => {
          const meta = m.role === "assistant" && m.tool ? TOOL_SUGGEST[m.tool] : null;
          return (
              <div key={idx} style={{ display: "flex", flexDirection: "column", alignItems: m.role === "user" ? "flex-end" : "flex-start" }}>
                {(Array.isArray(m.images) ? m.images : (m.image ? [{ dataUrl: m.image, page: 1 }] : [])).map((page, pageIndex) => (
                <div key={page.page || pageIndex} style={{ display: "flex", flexDirection: "column", alignItems: m.role === "user" ? "flex-end" : "flex-start" }}>
                  <img src={page.dataUrl} alt={`Document page ${page.page || pageIndex + 1}`} style={{ maxWidth: "60%", maxHeight: 220, borderRadius: 14, marginBottom: 3, boxShadow: T.soft, display: "block", objectFit: "contain" }} />
                  {((m.images && m.images.length > 1) || page.page) && <span style={{ fontSize: 10.5, color: T.sub, marginBottom: 5 }}>Page {page.page || pageIndex + 1}</span>}
                </div>
              ))}
              {chatLayout && m.role === "assistant" && <div className="rh-lila-history-row"><img className="rh-lila-message-avatar" src={char.img} alt="" aria-hidden="true" /><div data-rh-no-localize
                onPointerDown={m.role === "assistant" ? (e) => { tapRef.current = { x: e.clientX, y: e.clientY, t: Date.now(), moved: false }; } : undefined}
                onPointerMove={m.role === "assistant" ? (e) => { const s = tapRef.current; if (s && Math.abs(e.clientX - s.x) + Math.abs(e.clientY - s.y) > 8) s.moved = true; } : undefined}
                onPointerUp={m.role === "assistant" ? (e) => {
                  // The separate Repeat button is inside this bubble. Letting its pointer-up
                  // reach here previously caused two simultaneous speak() calls on iPhone.
                  if (e.target && e.target.closest && e.target.closest("button")) { tapRef.current = null; return; }
                  const s = tapRef.current; tapRef.current = null; if (!s || s.moved) return;
                  const moved = Math.abs(e.clientX - s.x) + Math.abs(e.clientY - s.y);
                  if (moved < 10 && Date.now() - s.t < 500) { if (!pauseResume()) speak(m.content, char, undefined, true); }
                } : undefined}
                title={m.role === "assistant" ? "Tap to pause / resume" : undefined}
                className="rh-guide-chat-bubble"
                data-role={m.role}
                style={{ cursor: m.role === "assistant" ? "pointer" : "default" }}>{m.content}</div></div>}
              {(!chatLayout || m.role !== "assistant") && <div data-rh-no-localize
                onPointerDown={m.role === "assistant" ? (e) => { tapRef.current = { x: e.clientX, y: e.clientY, t: Date.now(), moved: false }; } : undefined}
                onPointerMove={m.role === "assistant" ? (e) => { const s = tapRef.current; if (s && Math.abs(e.clientX - s.x) + Math.abs(e.clientY - s.y) > 8) s.moved = true; } : undefined}
                onPointerUp={m.role === "assistant" ? (e) => {
                  if (e.target && e.target.closest && e.target.closest("button")) { tapRef.current = null; return; }
                  const s = tapRef.current; tapRef.current = null; if (!s || s.moved) return;
                  const moved = Math.abs(e.clientX - s.x) + Math.abs(e.clientY - s.y);
                  if (moved < 10 && Date.now() - s.t < 500) { if (!pauseResume()) speak(m.content, char, undefined, true); }
                } : undefined}
                title={m.role === "assistant" ? "Tap to pause / resume" : undefined}
                className="rh-guide-chat-bubble"
                data-role={m.role}
                style={{ cursor: m.role === "assistant" ? "pointer" : "default" }}>{m.content}</div>}
              {m.role === "assistant" && (
                <button
                  onPointerDown={(e) => { e.stopPropagation(); primeAudio(); }}
                  onPointerUp={(e) => e.stopPropagation()}
                  onClick={(e) => { e.stopPropagation(); speak(m.content, char, undefined, true); }}
                  aria-label="Repeat this"
                  style={{ marginTop: 6, display: "inline-flex", alignItems: "center", gap: 5, background: "none",
                    border: "none", color: T.sub, cursor: "pointer", fontSize: 12, padding: "2px 2px" }}>
                  <RotateCcw size={13} /> Repeat
                </button>
              )}
              {meta && (
                <button onClick={() => onOpenTool && onOpenTool(m.tool)} style={{ marginTop: 8, display: "inline-flex",
                  alignItems: "center", gap: 8, background: meta.tint, color: T.ink, border: "none", borderRadius: 999,
                  padding: "9px 14px", cursor: "pointer", fontSize: 13.5, fontWeight: 600, boxShadow: T.soft }}>
                  <meta.Icon size={16} color={meta.ic} /> {meta.label} <ChevronRight size={15} color={T.sub} />
                </button>
              )}
            </div>
          );
        })}
        {streamingReply && (
          <div style={{ alignSelf: "flex-start", maxWidth: "min(82%, 620px)" }}>
            <div className="rh-guide-chat-bubble" data-role="assistant">{streamingReply}</div>
          </div>
        )}
        {busy && <div style={{ fontSize: 13, color: T.sub, paddingLeft: 4 }}>{streamingReply ? `${char.name} is replying…` : `${char.name} is thinking…`}</div>}
        {err && <div style={{ fontSize: 13, color: "#c0392b", background: "#fdecec", borderRadius: 12, padding: "8px 12px" }}>{err}</div>}
      </div>
      {showJumpLatest && <button type="button" className="rh-guide-chat-latest" onClick={jumpToLatest} aria-label="Jump to latest message">
        <ChevronDown size={15} /> Jump to latest
      </button>}

      {crisisActive && <CrisisInterception onDismiss={() => setCrisisActive(false)} />}

      {pendingImages.length > 0 && (
        <div style={{ background: T.card, borderRadius: 14, padding: 10, boxShadow: T.soft, marginBottom: 8 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 8 }}>
            <span style={{ flex: 1, fontSize: 13, color: T.sub, fontWeight: 700 }}>{pendingImages.length} page{pendingImages.length === 1 ? "" : "s"} ready to send</span>
            <span style={{ fontSize: 10.5, color: T.sub }}>Up to {GUIDE_MAX_IMAGES}</span>
            <button onClick={() => setPendingImages([])} aria-label="Remove all pages" style={{ background: "none", border: "none", color: T.sub, cursor: "pointer", padding: 4, fontSize: 11 }}>Clear</button>
          </div>
          <div style={{ display: "flex", gap: 7, overflowX: "auto", paddingBottom: 2 }}>
            {pendingImages.map((page, pageIndex) => (
              <div key={`${page.name}-${pageIndex}`} style={{ position: "relative", flex: "0 0 auto" }}>
                <img src={page.dataUrl} alt={`Page ${pageIndex + 1}`} style={{ width: 54, height: 54, borderRadius: 9, objectFit: "cover", border: `1px solid ${T.line}` }} />
                <span style={{ position: "absolute", left: 3, bottom: 3, background: "rgba(36,66,56,.82)", color: "#fff", borderRadius: 5, padding: "1px 4px", fontSize: 9 }}>{pageIndex + 1}</span>
                <button onClick={() => setPendingImages((prev) => prev.filter((_, i) => i !== pageIndex))} aria-label={`Remove page ${pageIndex + 1}`} style={{ position: "absolute", right: -5, top: -5, width: 19, height: 19, borderRadius: "50%", border: "1px solid #fff", background: "#c54848", color: "#fff", display: "grid", placeItems: "center", cursor: "pointer", padding: 0 }}><X size={11} /></button>
              </div>
            ))}
          </div>
        </div>
      )}

      {speaking && !chatLayout && (
        <button onClick={() => { voiceDebug("Interrupt pressed"); stop(); }} aria-label="Interrupt"
          style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 8, margin: "10px auto 0",
            background: "#e5484d", color: "#fff", border: "none", borderRadius: 999, padding: "11px 22px",
            fontSize: 15, fontWeight: 700, cursor: "pointer", boxShadow: "0 6px 16px rgba(229,72,77,0.32)",
            animation: "rh-glow 1.4s ease-in-out infinite" }}>
          <X size={18} /> Interrupt {char.name}
        </button>
      )}
      <div className="rh-guide-chat-composer">
        <div className="rh-guide-chat-composer-row">
          <HoldToTalk onText={(t) => send(t)} onStart={stop} size={42} />
          <button className="rh-guide-chat-tool" onClick={() => imgFileRef.current && imgFileRef.current.click()} aria-label={`Attach up to ${GUIDE_MAX_IMAGES} document pages`} title={`Attach up to ${GUIDE_MAX_IMAGES} document pages`}>
            <Plus size={20} />
          </button>
          <input ref={imgFileRef} type="file" accept="image/*" multiple onChange={pickPhoto} style={{ display: "none" }} />
          <textarea className="rh-guide-chat-input" ref={composerRef} value={input} onChange={(e) => { setInput(e.target.value); if (lilaMode && sendArmed) setSendArmed(false); }} rows={1}
            aria-label={`Message ${char.name}. Press Enter for a new line; press Enter twice to send.`}
            onKeyDown={(e) => {
              if (e.key !== "Enter") { lastEnterAtRef.current = 0; return; }
              if (e.shiftKey || e.isComposing) { lastEnterAtRef.current = 0; return; }
              const now = Date.now();
              if (now - lastEnterAtRef.current < 500) {
                e.preventDefault();
                lastEnterAtRef.current = 0;
                send();
              } else {
                lastEnterAtRef.current = now;
              }
            }}
            placeholder={pendingImages.length ? "Say something about these pages (optional)…" : `Message ${char.name}…`}
            style={{ resize: "none", fontSize: 15, lineHeight: 1.45, minHeight: 42, maxHeight: "min(260px, calc(100dvh - 300px))", overflowY: "auto", color: T.ink, fontFamily: "inherit" }} />
          <button className={`rh-guide-chat-tool${chatLayout ? " rh-lila-fast-reply" : ""}`} onClick={() => send(undefined, { forceFast: true })} disabled={(!input.trim() && !pendingImages.length) || busy}
            aria-label="Fast Reply — send this message and get a quick, direct answer" title="Fast Reply — quick, direct answer just for this message" style={{ color: T.blueDk }}>
            <Zap size={17} />
          </button>
          <button className="rh-guide-chat-send" onClick={lilaMode ? armOrSend : () => send()} disabled={(!input.trim() && !pendingImages.length) || busy} aria-label={lilaMode && sendArmed ? "Tap again to send" : "Send"}>
            <Send size={18} />
          </button>
        </div>
        <div className="rh-guide-chat-composer-hint" style={{ display: "flex", justifyContent: "space-between", gap: 8, padding: "4px 5px 0", color: T.sub, fontSize: 10.5 }}>
          <span>Tap the mic to talk</span>
          <span>{lilaMode ? (sendArmed ? "Tap again to send" : "Double-tap ↑ to send · Enter twice to send") : "Enter twice to send"}</span>
        </div>
      </div>
      <div className="rh-guide-chat-support" style={{ background: T.card, borderRadius: 16, marginTop: 12, padding: "12px 16px",
        boxShadow: T.soft, display: "flex", flexDirection: "column", alignItems: "center", gap: 5 }}>
        <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "center", gap: "4px 10px" }}>
          <span style={{ fontSize: 11, color: T.sub }}>Tap the mic to talk</span>
          {history.length > 0 && (
            <>
              <span style={{ fontSize: 11, color: T.line }}>•</span>
              <button onClick={() => setConfirmClear(true)} style={{ background: "none", border: "none",
                color: T.sub, fontSize: 11, cursor: "pointer", padding: 0 }}>
                Clear this chat
              </button>
            </>
          )}
          {char.slug === "rex" && onReplayIntro && (
            <>
              <span style={{ fontSize: 11, color: T.line }}>•</span>
              <button onClick={onReplayIntro} style={{ background: "none", border: "none",
                color: T.sub, fontSize: 11, cursor: "pointer", padding: 0 }}>
                Watch my intro again
              </button>
            </>
          )}
        </div>
        <div style={{ fontSize: 11, color: T.sub, fontStyle: "italic" }}>You never have to walk it alone.</div>
      </div>
      {confirmClear && (
        <div style={{ position: "fixed", inset: 0, zIndex: 120, background: "rgba(44,42,51,0.45)",
          display: "flex", alignItems: "center", justifyContent: "center", padding: 20 }}>
          <div className="rh-in" style={{ width: "100%", maxWidth: 360, background: T.card, borderRadius: 22,
            boxShadow: T.lift, padding: "22px 20px", textAlign: "center" }}>
            <div style={{ fontWeight: 800, fontSize: 18, marginBottom: 8 }}>Clear this conversation?</div>
            <p style={{ fontSize: 14, color: T.sub, lineHeight: 1.5, margin: "0 0 18px" }}>
              This clears your conversation with {char.name} on this screen. What the guides remember about you is
              separate — you can manage that under "What the guides remember" in your profile.
            </p>
            <button onClick={() => { stop(); setHistory([]); setConfirmClear(false); }}
              style={{ width: "100%", background: "#e5484d", color: "#fff", border: "none", borderRadius: 14,
                padding: "13px", fontSize: 15, fontWeight: 700, cursor: "pointer", marginBottom: 10 }}>
              Yes, clear it
            </button>
            <button onClick={() => setConfirmClear(false)}
              style={{ width: "100%", background: "#fff", color: T.ink, border: `1px solid ${T.line}`, borderRadius: 14,
                padding: "13px", fontSize: 15, fontWeight: 600, cursor: "pointer" }}>
              Cancel
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

const CALENDLY_URL = "https://calendly.com/resiliencehubnsw";

function BookAppointment({ onBack }) {
  useEffect(() => {
    if (document.querySelector('script[src="https://assets.calendly.com/assets/external/widget.js"]')) return;
    const script = document.createElement("script");
    script.src = "https://assets.calendly.com/assets/external/widget.js";
    script.async = true;
    document.body.appendChild(script);
  }, []);

  return (
    <>
      <Brand right={<BackBtn onBack={onBack} label="Program" />} />
      <div style={{ display: "flex", alignItems: "center", gap: 8, marginTop: 6, marginBottom: 4 }}>
        <CalendarCheck size={18} color={T.greenDk} />
        <h2 style={{ fontSize: 18, margin: 0 }}>Book a 1-1 chat with Juan</h2>
      </div>
      <p style={{ fontSize: 13.5, color: T.sub, margin: "0 2px 14px", lineHeight: 1.5 }}>
        Pick a time that works for you — it'll go straight onto Juan's calendar, no back and forth needed.
      </p>
      <div style={{ background: T.card, borderRadius: 20, padding: 8, boxShadow: T.soft, overflow: "hidden" }}>
        <div className="calendly-inline-widget" data-url={CALENDLY_URL} style={{ minWidth: 280, height: 700 }} />
      </div>
      <p style={{ fontSize: 12, color: T.sub, textAlign: "center", marginTop: 12 }}>
        Trouble loading? <a href={CALENDLY_URL} target="_blank" rel="noopener noreferrer" style={{ display: "inline-flex", alignItems: "center", gap: 4, color: T.greenDk, fontWeight: 700 }}>Open the booking page directly <ExternalLink size={12} /></a>.
      </p>
    </>
  );
}

function BugReport({ session, userPublicKey, onBack }) {
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [photo, setPhoto] = useState(null);
  const [photoPreview, setPhotoPreview] = useState("");
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [err, setErr] = useState("");
  const choosePhoto = (event) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    if (!file.type.startsWith("image/")) { setErr("Please choose an image file, such as a screenshot or photo."); return; }
    if (file.size > 8 * 1024 * 1024) { setErr("That image is too large. Please choose one smaller than 8 MB."); return; }
    setErr("");
    setPhoto(file);
    setPhotoPreview(URL.createObjectURL(file));
  };
  const removePhoto = () => {
    if (photoPreview) URL.revokeObjectURL(photoPreview);
    setPhoto(null); setPhotoPreview("");
  };
  const submit = async () => {
    const desc = description.trim();
    if (!desc || busy) return;
    if (!supabase) { setErr("Couldn't reach the server just now — try again in a moment."); return; }
    setBusy(true); setErr("");
    try {
      let screenshotPath = null;
      if (photo) {
        const userFolder = session?.user?.id || "anonymous";
        screenshotPath = `${userFolder}/${Date.now()}-${Math.random().toString(36).slice(2, 9)}.rh-encrypted.json`;
        const { error: uploadError } = await supabase.storage.from("bug-screenshots").upload(screenshotPath, photo, { contentType: photo.type, upsert: false });
        if (uploadError) throw uploadError;
      }
      const { error } = await supabase.from("bug_reports").insert({
        name: name.trim() || null,
        description: desc,
        email: session?.user?.email || null,
        user_id: session?.user?.id || null,
        screenshot_path: screenshotPath,
      });
      if (error) throw error;
      setSent(true);
      fetch("/api/push", {
        method: "POST", headers: await pushHeaders(),
        body: JSON.stringify({ toAdmins: true, title: "New bug report", body: "A new encrypted bug report is waiting in the staff inbox.", target: "adminBugReports", url: "/?open=adminBugReports" }),
      }).catch(() => {});
    } catch (e) { setErr("Couldn't send just now — have you run the bug reports SQL?"); }
    finally { setBusy(false); }
  };

  if (sent) {
    return (
      <>
        <Brand right={<BackBtn onBack={onBack} label="Settings" />} />
        <div style={{ background: T.card, borderRadius: 20, padding: 24, boxShadow: T.soft, marginTop: 20, textAlign: "center" }}>
          <div style={{ width: 56, height: 56, borderRadius: "50%", background: "#e9f5ee", display: "grid", placeItems: "center", margin: "0 auto 16px" }}>
            <CheckCircle2 size={28} color={T.greenDk} />
          </div>
          <div style={{ fontWeight: 800, fontSize: 18, marginBottom: 8 }}>Thank you so much!</div>
          <p style={{ fontSize: 14.5, color: T.sub, lineHeight: 1.55 }}>
            Your report's been sent through. We really appreciate you taking the time to help keep the app running
            smoothly and safely for everyone.
          </p>
          <div style={{ marginTop: 20 }}>
            <Btn onClick={onBack}>Back to Settings</Btn>
          </div>
        </div>
      </>
    );
  }

  return (
    <>
      <Brand right={<BackBtn onBack={onBack} label="Settings" />} />
      <div style={{ display: "flex", alignItems: "center", gap: 8, marginTop: 6, marginBottom: 4 }}>
        <Flame size={18} color="#c94f4f" />
        <h2 style={{ fontSize: 18, margin: 0 }}>Report a bug</h2>
      </div>
      <p style={{ fontSize: 13.5, color: T.sub, margin: "0 2px 16px", lineHeight: 1.5 }}>
        Found something broken, glitchy, or just not working right? Tell us what happened — every report genuinely helps.
      </p>
      <div style={{ background: T.card, borderRadius: 20, padding: 18, boxShadow: T.soft }}>
        <label style={{ fontSize: 13, fontWeight: 700, display: "block", marginBottom: 6 }}>Your name (optional)</label>
        <input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Sam"
          style={{ ...inputStyle, marginBottom: 16 }} />
        <label style={{ fontSize: 13, fontWeight: 700, display: "block", marginBottom: 6 }}>What happened?</label>
        <textarea value={description} onChange={(e) => setDescription(e.target.value)} rows={6}
          placeholder="Describe the bug or glitch — what you were doing, what went wrong, and on what screen if you remember."
          style={{ ...inputStyle, resize: "none", minHeight: 130 }} />
        <div style={{ marginTop: 16, padding: 13, borderRadius: 16, background: "#f4faf6", border: `1px solid ${T.line}` }}>
          <div style={{ fontSize: 13, fontWeight: 800, marginBottom: 4 }}>Add a screenshot or photo <span style={{ color: T.sub, fontWeight: 600 }}>(optional)</span></div>
          <div style={{ fontSize: 12.5, color: T.sub, lineHeight: 1.45, marginBottom: 10 }}>A picture can help us understand exactly what went wrong. Please avoid including private information if possible.</div>
          {!photo ? (
            <label style={{ display: "inline-flex", alignItems: "center", gap: 7, background: "#e4f2e9", color: T.greenDk, borderRadius: 12, padding: "9px 12px", fontSize: 13, fontWeight: 800, cursor: "pointer" }}>
              <Paperclip size={16} /> Choose image
              <input type="file" accept="image/*" onChange={choosePhoto} style={{ display: "none" }} />
            </label>
          ) : (
            <div style={{ position: "relative" }}>
              <img src={photoPreview} alt="Selected bug report screenshot preview" style={{ display: "block", width: "100%", maxHeight: 220, objectFit: "contain", borderRadius: 12, background: "#fff", border: `1px solid ${T.line}` }} />
              <button type="button" onClick={removePhoto} aria-label="Remove selected screenshot" style={{ position: "absolute", top: 8, right: 8, width: 30, height: 30, border: "none", borderRadius: "50%", background: "rgba(32, 47, 39, 0.78)", color: "#fff", display: "grid", placeItems: "center", cursor: "pointer" }}><X size={16} /></button>
              <div style={{ fontSize: 12, color: T.sub, marginTop: 6, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{photo.name}</div>
            </div>
          )}
        </div>
        {err && <p style={{ fontSize: 12.5, color: "#c94f4f", marginTop: 10 }}>{err}</p>}
        <div style={{ marginTop: 16 }}>
          <Btn onClick={submit} disabled={!description.trim() || busy}>{busy ? "Sending…" : "Submit report"}</Btn>
        </div>
      </div>
    </>
  );
}

function UserFeedback({ session, userPublicKey, onBack }) {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [feedback, setFeedback] = useState("");
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [err, setErr] = useState("");

  const submit = async () => {
    const sender = name.trim();
    const contactEmail = email.trim();
    const message = feedback.trim();
    if (busy) return;
    if (!sender) { setErr("Please enter your name so we know who the feedback is from."); return; }
    if (contactEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contactEmail)) { setErr("Please enter a valid email address, or leave it blank."); return; }
    if (!message) { setErr("Please add your feedback before sending it."); return; }
    if (!supabase) { setErr("Couldn't reach the server just now — try again in a moment."); return; }
    setBusy(true); setErr("");
    try {
      const { error } = await supabase.from("bug_reports").insert({
        name: sender,
        email: contactEmail || null,
        description: message,
        user_id: session?.user?.id || null,
      });
      if (error) throw error;
      setSent(true);
      fetch("/api/push", {
        method: "POST", headers: await pushHeaders(), keepalive: true,
        body: JSON.stringify({ toAdmins: true, title: "New user feedback", body: "A new encrypted user-feedback message is waiting in the staff inbox.", target: "adminBugReports", url: "/?open=adminBugReports" }),
      }).then(async (response) => {
        const result = await response.json().catch(() => null);
        if (!response.ok || !result?.sent) console.warn("Feedback notification was not delivered", result || response.status);
      }).catch((error) => console.warn("Feedback notification request failed", error));
    } catch (e) { setErr("Couldn't send your feedback just now — please try again shortly."); }
    finally { setBusy(false); }
  };

  if (sent) {
    return (
      <>
        <Brand right={<BackBtn onBack={onBack} label="Settings" />} />
        <div style={{ background: T.card, borderRadius: 20, padding: 24, boxShadow: T.soft, marginTop: 20, textAlign: "center" }}>
          <div style={{ width: 56, height: 56, borderRadius: "50%", background: "#e9f5ee", display: "grid", placeItems: "center", margin: "0 auto 16px" }}>
            <CheckCircle2 size={28} color={T.greenDk} />
          </div>
          <div style={{ fontWeight: 800, fontSize: 18, marginBottom: 8 }}>Thank you for your feedback!</div>
          <p style={{ fontSize: 14.5, color: T.sub, lineHeight: 1.55 }}>
            Your feedback has been sent to the Resilience Hub team. It helps us keep improving the app for everyone.
          </p>
          <div style={{ marginTop: 20 }}>
            <Btn onClick={onBack}>Back to Settings</Btn>
          </div>
        </div>
      </>
    );
  }

  return (
    <>
      <Brand right={<BackBtn onBack={onBack} label="Settings" />} />
      <div style={{ display: "flex", alignItems: "center", gap: 8, marginTop: 6, marginBottom: 4 }}>
        <MessageCircle size={18} color={T.greenDk} />
        <h2 style={{ fontSize: 18, margin: 0 }}>Share feedback</h2>
      </div>
      <p style={{ fontSize: 13.5, color: T.sub, margin: "0 2px 16px", lineHeight: 1.5 }}>
        Have an idea, suggestion, or something you would like us to improve? We would love to hear it.
      </p>
      <div style={{ background: T.card, borderRadius: 20, padding: 18, boxShadow: T.soft }}>
        <label style={{ fontSize: 13, fontWeight: 700, display: "block", marginBottom: 6 }}>Your name</label>
        <input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Sam" autoComplete="name"
          style={{ ...inputStyle, marginBottom: 16 }} />
        <label style={{ fontSize: 13, fontWeight: 700, display: "block", marginBottom: 6 }}>Email address <span style={{ color: T.sub, fontWeight: 500 }}>(optional)</span></label>
        <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" autoComplete="email"
          style={{ ...inputStyle, marginBottom: 16 }} />
        <label style={{ fontSize: 13, fontWeight: 700, display: "block", marginBottom: 6 }}>Your feedback</label>
        <textarea value={feedback} onChange={(e) => setFeedback(e.target.value)} rows={6}
          placeholder="Tell us what you think, what is working well, or what would make the app better."
          style={{ ...inputStyle, resize: "vertical", minHeight: 130 }} />
        {err && <p style={{ fontSize: 12.5, color: "#c94f4f", marginTop: 10 }}>{err}</p>}
        <div style={{ marginTop: 16 }}>
          <Btn onClick={submit} disabled={!name.trim() || !feedback.trim() || busy}>{busy ? "Sending…" : "Send feedback"}</Btn>
        </div>
      </div>
    </>
  );
}

/* ---------- journal ---------- */
function programSectionId(title) {
  return `program-${String(title).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "")}`;
}
function ProgramInfoSection({ title, children }) {
  const tones = title.includes("Join") ? ["#f6e8d9", "#bd7540"] : title.includes("touch") ? ["#e2eefb", "#3f6faf"] : title.includes("court") ? ["#eee8f7", "#7055a8"] : ["#e5f3e9", T.greenDk];
  return (
    <section id={programSectionId(title)} style={{ marginTop: 22, scrollMarginTop: 14 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 9, margin: "0 2px 10px" }}>
        <div style={{ width: 9, height: 26, borderRadius: 999, background: `linear-gradient(180deg, ${tones[1]}, ${tones[0]})`, boxShadow: `0 4px 10px ${tones[1]}33` }} />
        <div style={{ fontWeight: 800, fontSize: 15.5, color: T.ink, letterSpacing: 0.1 }}>{title}</div>
      </div>
      <div style={{ paddingLeft: 0 }}>{children}</div>
    </section>
  );
}

function ProgramInfoCard({ title, children }) {
  return (
    <div style={{ position: "relative", overflow: "hidden", background: "linear-gradient(135deg, rgba(255,255,255,0.96) 0%, rgba(248,252,249,0.94) 70%, rgba(239,247,241,0.9) 100%)", borderRadius: 17, padding: "15px 15px 15px 17px", boxShadow: T.soft, marginBottom: 9, border: "1px solid rgba(77,159,104,0.12)" }}>
      <div style={{ position: "absolute", left: 0, top: 0, bottom: 0, width: 3, background: "linear-gradient(180deg, #4ea067, #a8d49c)" }} />
      {title && <div style={{ fontWeight: 800, fontSize: 14, color: T.ink, marginBottom: 5 }}>{title}</div>}
      <div style={{ fontSize: 13.5, color: T.sub, lineHeight: 1.55 }}>{children}</div>
    </div>
  );
}

const INTAKE_PACK = [
  { title: "Client Intake & Health Assessment", sub: "Your details, medical background & program goals", file: "/forms/rh-form-01-client-intake-health-assessment.pdf" },
  { title: "Informed Consent & Participation Agreement", sub: "How the program works & what's expected", file: "/forms/rh-form-02-informed-consent-participation-agreement.pdf" },
  { title: "Privacy & Confidentiality Notice", sub: "How your information is collected & protected", file: "/forms/rh-form-03-privacy-confidentiality-notice.pdf" },
  { title: "Personal Profile, Skills & Wellbeing Assessment", sub: "About you, your strengths & wellbeing", file: "/forms/rh-form-05-personal-profile-skills-wellbeing-assessment.pdf" },
  { title: "Daily Living, Budget & Independence Assessment", sub: "Everyday routine, money & independence", file: "/forms/rh-form-06-daily-living-budget-independence-assessment.pdf" },
  { title: "Consent to Share Between Medical Professionals", sub: "Sharing info with your GP & care team", file: "/forms/rh-form-10-consent-share-medical-professionals.pdf" },
];

function FounderVideoSection() {
  const [activeVideo, setActiveVideo] = useState(null);
  const videos = [
    { title: "The Story Behind The Resilience Hub", url: "/founder-videos/story-behind-resilience-hub.mp4" },
    { title: "Men’s Mental Health: Breaking the Silence", url: "/founder-videos/mens-mental-health.mp4" },
    { title: "Personalising Support: The Resilience Hub Mission", url: "/founder-videos/personalised-support.mp4" },
    { title: "Building a New Network for Success", url: "/founder-videos/building-new-network.mp4" },
    { title: "Authentic Support Through Shared Experience", url: "/founder-videos/authentic-shared-experience.mp4" },
  ];
  return (
    <div id="program-juans-founder-videos" style={{ background: "linear-gradient(135deg, #e5f5ea 0%, #f7fbf8 48%, #fff1e5 100%)", borderRadius: 22, padding: 16, boxShadow: T.soft, marginTop: 14, border: "1px solid rgba(55,160,101,0.16)", overflow: "hidden", position: "relative" }}>
      <div style={{ position: "absolute", width: 150, height: 150, borderRadius: "50%", right: -72, top: -76, background: "rgba(255,255,255,0.5)" }} />
      <div style={{ position: "relative" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 12 }}>
          <div style={{ width: 56, height: 56, borderRadius: "50%", background: "#ffffff", display: "grid", placeItems: "center", flexShrink: 0, overflow: "hidden", boxShadow: "0 5px 12px rgba(43,111,76,0.14)" }}>
            <img src="/guides/juan.png" alt="Juan Carroso" style={{ width: "100%", height: "100%", objectFit: "cover", objectPosition: "50% 24%" }} />
          </div>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontWeight: 800, fontSize: 16, color: T.greenDk }}>Juan Carroso</div>
            <div style={{ fontSize: 12.5, color: T.sub }}>The Resilience Hub Founder</div>
          </div>
        </div>
        <div style={{ fontSize: 14, fontWeight: 800, color: T.greenDk, marginBottom: 5 }}>Where it all began — and how we built this for you.</div>
        <div style={{ fontSize: 13.5, color: T.ink, lineHeight: 1.55, margin: "0 0 13px" }}>
          <p style={{ margin: "0 0 10px" }}>Welcome to The Resilience &amp; Recovery Program Introduction. We are proud of you for taking this first step, and we are here to support you, at your pace.</p>
          <p style={{ margin: "0 0 10px" }}>Here's the honest story: How The Resilience Hub came to be, what our program actually does, and exactly how it works for you. Real answers, real heart, straight from someone who built it all from the ground up.</p>
          <p style={{ margin: 0, fontWeight: 700, color: T.greenDk }}>You never have to walk it alone.</p>
        </div>
        <div style={{ fontSize: 11.5, color: T.sub, fontWeight: 700, letterSpacing: 0.3, textTransform: "uppercase", marginBottom: 8 }}>Studio Venture interview series</div>
        <div style={{ display: "flex", flexDirection: "column", gap: 9 }}>
          {videos.map((video, index) => (
            <button key={video.url} type="button" onClick={() => setActiveVideo(video)} aria-label={`Watch ${video.title}`}
              style={{ width: "100%", display: "flex", alignItems: "center", gap: 11, background: index % 2 === 0 ? "linear-gradient(110deg, rgba(255,255,255,0.9), rgba(238,249,241,0.94))" : "linear-gradient(110deg, rgba(255,255,255,0.86), rgba(255,245,235,0.94))", borderRadius: 15, padding: 11, border: "1px solid rgba(55,128,82,0.14)", textAlign: "left", color: T.ink, boxShadow: "0 4px 12px rgba(47,97,72,0.05)", cursor: "pointer" }}>
              <div style={{ width: 37, height: 37, borderRadius: 11, background: index % 2 === 0 ? "linear-gradient(145deg, #3f9d68, #8acb8c)" : "linear-gradient(145deg, #c48755, #e5b17d)", display: "grid", placeItems: "center", flexShrink: 0, position: "relative" }}>
                <Play size={15} color="#fff" fill="#fff" />
                <span style={{ position: "absolute", right: -5, top: -6, minWidth: 17, height: 17, borderRadius: 9, background: T.card, color: index % 2 === 0 ? T.greenDk : "#bd7540", fontSize: 10, fontWeight: 800, display: "grid", placeItems: "center", boxShadow: "0 2px 5px rgba(40,38,47,0.14)" }}>{index + 1}</span>
              </div>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: 13.5, fontWeight: 800, color: T.ink, lineHeight: 1.3 }}>{video.title}</div>
                <div style={{ fontSize: 11, color: T.sub, marginTop: 3 }}>Juan Carroso • Studio Venture • Watch video</div>
              </div>
              <ExternalLink size={16} color={index % 2 === 0 ? T.greenDk : "#bd7540"} />
            </button>
          ))}
        </div>
      </div>
      {activeVideo && (
        <div role="dialog" aria-modal="true" aria-label={activeVideo.title} onClick={() => setActiveVideo(null)}
          style={{ position: "fixed", inset: 0, zIndex: 140, background: "rgba(22,38,30,0.82)", display: "flex", alignItems: "center", justifyContent: "center", padding: 14 }}>
          <div onClick={(e) => e.stopPropagation()} style={{ width: "100%", maxWidth: 520, background: "#101714", borderRadius: 20, padding: 10, boxShadow: "0 18px 50px rgba(0,0,0,0.35)" }}>
            <div style={{ display: "flex", alignItems: "center", gap: 8, color: "#fff", padding: "2px 2px 9px" }}><div style={{ flex: 1, fontWeight: 800, fontSize: 14 }}>{activeVideo.title}</div><button type="button" onClick={() => setActiveVideo(null)} aria-label="Close video" style={{ width: 34, height: 34, borderRadius: "50%", border: "1px solid rgba(255,255,255,0.22)", background: "rgba(255,255,255,0.12)", color: "#fff", display: "grid", placeItems: "center", cursor: "pointer" }}><X size={18} /></button></div>
            <video src={activeVideo.url} controls autoPlay playsInline style={{ width: "100%", maxHeight: "72vh", display: "block", borderRadius: 13, background: "#000" }} />
          </div>
        </div>
      )}
    </div>
  );
}

function ProgramInfo({ voiceOn, speechLang, onBack, onMessageJuan, onOpenIntake, onBookAppointment }) {
  const juanProgramIntro = "Hi, I'm Juan, the founder of The Resilience Hub. This program is free and built around you: we listen to where you're at, shape practical support at your pace, and help connect you with the right people. If you need help at any point, use Message Juan to reach the real me, talk with one of the AI guides, or use Safety First for urgent human support.";
  const spokenJuanProgramIntro = spokenIntro("program", juanProgramIntro, speechLang);
  const { speak: speakJuanProgramIntro, stop: stopJuanProgramIntro, prefetch: prefetchJuanProgramIntro } = useVoice(voiceOn);
  useEffect(() => {
    if (!voiceOn || !__autoIntroVoiceOn) return undefined;
    prefetchJuanProgramIntro(spokenJuanProgramIntro, CHARS.juan);
    const timer = setTimeout(() => speakJuanProgramIntro(spokenJuanProgramIntro, CHARS.juan), 70);
    return () => { clearTimeout(timer); stopJuanProgramIntro(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [voiceOn, speechLang]);
  return (
    <>
      <Brand right={<BackBtn onBack={onBack} label="Home" />} />

      <div style={{ background: "linear-gradient(135deg, #e2f3e8 0%, #f7fcf8 47%, #fff0e3 100%)", borderRadius: 24, padding: "22px 18px 20px", boxShadow: T.soft, marginTop: 8, textAlign: "center", border: "1px solid rgba(77,159,104,0.16)", position: "relative", overflow: "hidden" }}>
        <div style={{ position: "absolute", width: 150, height: 150, borderRadius: "50%", right: -70, top: -78, background: "rgba(255,255,255,0.5)" }} />
        <div style={{ position: "relative" }}>
          <div style={{ display: "inline-flex", alignItems: "center", gap: 7, background: "rgba(255,255,255,0.76)", borderRadius: 999, padding: "5px 10px", marginBottom: 13, color: T.greenDk, fontSize: 10.5, fontWeight: 800, letterSpacing: 0.45, textTransform: "uppercase" }}>
            <Heart size={13} fill={T.greenDk} /> A program built around you
          </div>
          <div style={{ width: 86, height: 64, borderRadius: 16, background: "rgba(255,255,255,0.9)", display: "grid", placeItems: "center", boxShadow: T.soft, margin: "0 auto 12px", overflow: "hidden" }}>
            <img src="/resilience-hub-logo.png" alt="Resilience Hub" style={{ width: "100%", height: "100%", objectFit: "contain" }} />
          </div>
          <div style={{ fontSize: 11.5, fontWeight: 800, color: T.greenDk, letterSpacing: 0.5, textTransform: "uppercase", marginBottom: 6 }}>The Resilience Hub</div>
          <div style={{ fontWeight: 800, fontSize: 22, lineHeight: 1.25, marginBottom: 9 }}>The Resilience &amp; Recovery Program</div>
          <div style={{ display: "flex", justifyContent: "center", flexWrap: "wrap", gap: 7, marginBottom: 12 }}>
            {["Free support", "Individualised", "Your pace"].map((label) => <span key={label} style={{ background: "rgba(255,255,255,0.72)", color: T.sub, borderRadius: 999, padding: "5px 9px", fontSize: 10.5, fontWeight: 700 }}>{label}</span>)}
          </div>
          <div style={{ fontSize: 13.5, color: T.sub, fontStyle: "italic" }}>&quot;You never have to walk this journey alone.&quot;</div>
        </div>
      </div>

      <FounderVideoSection />

      <ProgramInfoSection title="Welcome">
        <ProgramInfoCard title="A welcome from Juan">
          <div style={{ display: "flex", gap: 11, alignItems: "flex-start" }}><div style={{ width: 48, height: 48, borderRadius: 15, overflow: "hidden", background: "#e5f3e9", flexShrink: 0 }}><img src={CHARS.juan.img} alt="Juan Carroso" style={{ width: "100%", height: "100%", objectFit: "cover" }} /></div><div>{juanProgramIntro}</div></div>
        </ProgramInfoCard>
        <ProgramInfoCard>
          <div style={{ fontSize: 14, color: T.ink, lineHeight: 1.55, marginBottom: 14 }}>A completely free, individually tailored recovery &amp; resilience program — built around <b>you</b>, not a generic checklist.</div>
          <div style={{ background: "linear-gradient(135deg, #f5fbf6 0%, #fffaf4 100%)", borderRadius: 15, padding: 13, border: "1px solid rgba(77,159,104,0.14)" }}>
            <div style={{ display: "flex", alignItems: "center", gap: 8, color: T.greenDk, fontSize: 13.5, fontWeight: 800, marginBottom: 8 }}><BookOpen size={16} /> Inside this program</div>
            <div style={{ display: "flex", flexDirection: "column", gap: 3 }}>
              {[
                ["Juan’s founder videos", "program-juans-founder-videos"],
                ["How it works", "program-how-it-works"],
                ["Your support team", "program-your-support-team"],
                ["For court, bail & second chances", "program-for-court-bail-second-chances"],
                ["Additional support we connect you to", "program-additional-support-we-connect-you-to"],
                ["What makes us different", "program-what-makes-us-different"],
                ["Join The Program", "program-join-the-program"],
                ["Get in touch", "program-get-in-touch"],
              ].map(([label, target], index) => (
                <a key={target} href={`#${target}`} style={{ display: "flex", alignItems: "center", gap: 8, padding: "7px 5px", color: T.ink, textDecoration: "none", fontSize: 12.8, fontWeight: 700, borderRadius: 9 }}>
                  <span style={{ width: 22, height: 22, borderRadius: 8, display: "grid", placeItems: "center", background: index % 2 === 0 ? "#e2f2e7" : "#fff0e3", color: index % 2 === 0 ? T.greenDk : "#bd7540", fontSize: 10.5, fontWeight: 900, flexShrink: 0 }}>{index + 1}</span>
                  <span style={{ flex: 1 }}>{label}</span><ChevronRight size={15} color={T.sub} />
                </a>
              ))}
            </div>
          </div>
        </ProgramInfoCard>
      </ProgramInfoSection>

      <ProgramInfoSection title="How it works">
        <ProgramInfoCard title="Duration">8 weeks - However your individual program may be shorter or longer, depending on your needs</ProgramInfoCard>
        <ProgramInfoCard title="Cost">100% free — no fees, no fine print</ProgramInfoCard>
        <ProgramInfoCard title="Our approach">No one-size-fits-all system. Juan sits down with you, listens to your story, understands your needs, and builds the program around your goals, your pace, your life.</ProgramInfoCard>
        <ProgramInfoCard title="Support">24 hours a day, 7 days a week — you can reach Juan any time. Day or night, rain or shine. You are never alone.</ProgramInfoCard>
      </ProgramInfoSection>

      <ProgramInfoSection title="Your support team">
        <ProgramInfoCard title="Carlos Camacho — Registered Psychologist">International Golden Key Award recipient — one of Western Sydney's most respected practitioners. Provides professional assessment, guidance, and progress reports.</ProgramInfoCard>
        <ProgramInfoCard title="Dr. Carlos Robalino — General Practitioner">Fairfield Medical Centre. Holistic health care to support your physical and mental wellbeing.</ProgramInfoCard>
        <ProgramInfoCard title="Juan — Peer support & 24/7 availability">Juan walks this journey beside you. He understands because he's lived it. Available any time. When you're in the program, you can contact Juan any time, including when things get really hard. He'll respond as soon as he can. If you're in immediate danger, call 000 first. If you can't reach Juan, call Lifeline on 13 11 14 (24/7) or tap Safety First.</ProgramInfoCard>
      </ProgramInfoSection>

      <ProgramInfoSection title="For court, bail & second chances">
        <ProgramInfoCard title="Court reports">If you complete the program, Carlos Camacho prepares a professional, detailed progress report that carries significant weight in court. It shows you are serious about change.</ProgramInfoCard>
        <ProgramInfoCard title="Bail to us">We are working to become an approved bail destination — meaning you can be bailed directly into our program instead of custody.</ProgramInfoCard>
        <ProgramInfoCard title="Fine payment scheme">In partnership with Work and Development Orders (WDOs), we are working toward allowing program participation to count toward paying off fines — turning your progress into a fresh start.</ProgramInfoCard>
        <ProgramInfoCard title="Recovery & reentry">If you are leaving jail or trying to avoid returning — this program gives you a genuine alternative, a solid plan, and people who stand by you.</ProgramInfoCard>
      </ProgramInfoSection>

      <ProgramInfoSection title="Additional support we connect you to">
        <ProgramInfoCard title="Detox services">Juan connects you directly to the right support.</ProgramInfoCard>
        <ProgramInfoCard title="Corella Lodge">Residential recovery. Juan knows Karina who runs it, and visits fortnightly to support clients. He can help you get accepted.</ProgramInfoCard>
      </ProgramInfoSection>

      <ProgramInfoSection title="What makes us different">
        <ProgramInfoCard>
          No judgment. No conditions. No shame.<br /><br />
          We don't care why you're here — we care where you're going.<br /><br />
          For anyone struggling with mental health, substance use, or life getting too heavy.<br /><br />
          If the court sent you? That's OK. We're still here to help you succeed.<br /><br />
          You do not have to get it right the first time — we help you keep trying.
        </ProgramInfoCard>
      </ProgramInfoSection>

      <ProgramInfoSection title="Join The Program">
        <p style={{ fontSize: 13, color: T.sub, margin: "0 0 14px", lineHeight: 1.5 }}>
          Everything you need to get started: complete your intake form in the app or download the forms ahead of time, then request a time for your first appointment — Juan will call or text to lock it in.
        </p>
        <div style={{ fontSize: 12, fontWeight: 700, color: T.greenDk, textTransform: "uppercase", letterSpacing: 0.4, margin: "0 0 8px" }}>
          Intake forms
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          {INTAKE_PACK.map((f) => (
            <button key={f.file} onClick={() => openOrShareFile(f.file, f.title + ".pdf")}
              style={{ display: "flex", alignItems: "center", gap: 12, background: T.card, borderRadius: 14, padding: 12,
                border: "none", cursor: "pointer", textAlign: "left", width: "100%", color: T.ink, boxShadow: T.soft }}>
              <div style={{ width: 38, height: 38, borderRadius: 11, background: "#e9f5ee", display: "grid",
                placeItems: "center", flexShrink: 0 }}>
                <FileText size={17} color={T.greenDk} />
              </div>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontWeight: 700, fontSize: 13.5 }}>{f.title}</div>
                <div style={{ fontSize: 12, color: T.sub }}>{f.sub}</div>
              </div>
              <Download size={17} color={T.sub} style={{ flexShrink: 0 }} />
            </button>
          ))}
        </div>
        <div style={{ marginTop: 16, display: "flex", flexDirection: "column", gap: 9 }}>
          <Btn onClick={onOpenIntake}>Complete Program Intake Form</Btn>
          <Btn onClick={onBookAppointment}>Book a 1-1 chat with Juan</Btn>
        </div>
      </ProgramInfoSection>

      <ProgramInfoSection title="Get in touch">
        <div style={{ background: "#eaf6ef", borderRadius: 16, padding: 16, marginBottom: 12 }}>
          <div style={{ fontSize: 13.5, lineHeight: 1.8 }}>
            <div>📞 0489 059 833</div>
            <div>✉️ program@resiliencehubnsw.com.au</div>
          </div>
        </div>
        <p style={{ fontSize: 13, color: T.sub, margin: "0 0 14px", lineHeight: 1.5 }}>
          Want more detail, or ready to join? Reach out to Juan directly — he'll talk you through it and build the
          plan together with you. You're also welcome to call or text him directly to discuss a time for your intake
          appointment.
        </p>
        <div style={{ display: "flex", gap: 10 }}>
          <Btn onClick={onMessageJuan} style={{ flex: 1 }}>Message Juan</Btn>
          <a href="tel:0489059833" style={{ flex: 1, textDecoration: "none" }}>
            <Btn kind="outline" style={{ width: "100%" }}>Call Juan</Btn>
          </a>
        </div>
        <div style={{ textAlign: "center", fontSize: 13, color: T.greenDk, fontStyle: "italic", marginTop: 20 }}>
          You never have to walk it alone.
        </div>
      </ProgramInfoSection>
    </>
  );
}

function CarlosLibraryPage({ onBack }) {
  const english = CARLOS_BOOKS.filter((book) => book.lang === "English");
  const spanish = CARLOS_BOOKS.filter((book) => book.lang === "Spanish");
  const bookGrid = (books) => <div style={{ display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: 12 }}>{books.map((book) => <a key={book.asin} href={book.href} target="_blank" rel="noopener noreferrer" style={{ display: "block", background: T.card, borderRadius: 17, padding: 9, boxShadow: T.soft, border: `1px solid ${T.line}`, textDecoration: "none", color: T.ink }}><div style={{ aspectRatio: "0.72", borderRadius: 12, overflow: "hidden", background: "#f2f2f0", marginBottom: 9 }}><img src={`/carlos-books/${book.asin}.jpg`} alt={`${book.title} book cover`} loading="lazy" style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }} /></div><div style={{ fontWeight: 800, fontSize: 12.5, lineHeight: 1.28 }}>{book.title}</div><div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 6, marginTop: 8, color: T.blueDk, fontSize: 11, fontWeight: 800 }}><span>View on Amazon</span><ExternalLink size={14} /></div></a>)}</div>;
  return <>
    <Brand right={<BackBtn onBack={onBack} />} />
    <div style={{ background: "linear-gradient(135deg, #e8f0fb 0%, #ffffff 58%, #f1eafa 100%)", border: `1px solid ${T.line}`, borderRadius: 24, padding: "21px 18px 19px", marginTop: 7, boxShadow: T.soft, position: "relative", overflow: "hidden" }}>
      <div style={{ position: "absolute", right: -50, top: -65, width: 170, height: 170, borderRadius: "50%", background: "rgba(255,255,255,0.55)" }} />
      <div style={{ position: "relative", display: "flex", alignItems: "center", gap: 11 }}><div style={{ width: 58, height: 58, borderRadius: 18, overflow: "hidden", background: "#dfeafa", flexShrink: 0, border: "1px solid rgba(63,111,175,0.14)" }}><img src={CHARS.carlos.img} alt="Carlos Camacho" style={{ width: "100%", height: "100%", objectFit: "contain" }} /></div><div><div style={{ color: T.blueDk, fontSize: 10, fontWeight: 900, letterSpacing: 1 }}>CARLOS CAMACHO</div><h1 style={{ margin: "4px 0 0", fontSize: 24, lineHeight: 1.1, color: T.ink }}>Further your wisdom</h1></div></div>
      <div style={{ position: "relative", marginTop: 15, background: "rgba(255,255,255,0.78)", borderRadius: 17, padding: 14 }}><div style={{ fontWeight: 900, fontSize: 15, color: T.blueDk, marginBottom: 8 }}>FURTHER YOUR WISDOM — Books by Carlos Camacho</div><p style={{ margin: 0, color: T.sub, fontSize: 13.5, lineHeight: 1.55 }}>Carlos is our lead psychologist and philosopher. He holds a Masters degree in psychology and Honours in philosophy, and has published 18 titles across practical philosophy, happiness, fiction, and children&apos;s works — in both English and Spanish. Wisdom you can read, right now.</p></div>
    </div>
    <p style={{ margin: "13px 3px 16px", color: T.sub, fontSize: 12.5, lineHeight: 1.45 }}>Tap any book to view its Amazon listing. Availability, formats, prices, and delivery options are controlled by Amazon and may change.</p>
    <SectionTitle>English</SectionTitle>
    {bookGrid(english)}
    <SectionTitle>Español</SectionTitle>
    {bookGrid(spanish)}
    <div style={{ margin: "18px 2px 28px", padding: 13, background: "#f6f4fa", border: `1px solid ${T.line}`, borderRadius: 16, color: T.sub, fontSize: 11.5, lineHeight: 1.5 }}>Book titles and cover images are shown from the supplied Amazon listings. Product details and availability may change on Amazon.</div>
  </>;
}

function ChaptlyPage({ onBack }) {
  const openExternal = (event, href) => {
    event.preventDefault();
    try { sessionStorage.setItem("rh_return_to_chaptly", "1"); } catch {}
    window.open(href, "_blank", "noopener,noreferrer");
  };
  const storeButton = (href, label, icon, accent) => (
    <a href={href} onClick={(event) => openExternal(event, href)} target="_blank" rel="noreferrer" aria-label={`Open Chaptly on ${label}`} style={{ flex: "1 1 190px", minWidth: 0, display: "flex", alignItems: "center", gap: 11, padding: "13px 15px", borderRadius: 16, background: accent, color: "#fff", textDecoration: "none", boxShadow: "0 8px 16px rgba(62,36,38,0.14)" }}>
      {icon}<span style={{ minWidth: 0 }}><span style={{ display: "block", fontSize: 10, fontWeight: 800, letterSpacing: 0.7, opacity: 0.82 }}>DOWNLOAD ON</span><strong style={{ display: "block", fontSize: 16, lineHeight: 1.15 }}>{label}</strong></span><ExternalLink size={16} style={{ marginLeft: "auto", opacity: 0.82 }} />
    </a>
  );
  const features = [
    ["Identify and break toxic cycles", "Guided exercises help you spot manipulative behaviours, interrupt reactive cycles, and step out of unhealthy dynamics."],
    ["Emotional regulation with CBT and DBT", "Practise actionable skills for anxiety, the tug-of-war between emotions and logic, and negative self-talk."],
    ["Boundaries and self-worth", "Daily prompts help you recognise your needs, set clear boundaries without guilt, and build emotional independence."],
    ["Gentle gamified accountability", "Soft wins, progress tracking, and workbook reflection help you stay engaged with recovery between other supports."],
  ];
  return (
    <>
      <Brand right={<BackBtn onBack={onBack} label="Hub" />} />
      <main style={{ marginTop: 8, paddingBottom: 30 }}>
        <section style={{ background: "linear-gradient(135deg, #ffd8d3 0%, #ffeae5 45%, #fffaf5 100%)", border: "1px solid rgba(190,25,21,0.22)", borderRadius: 26, padding: 0, minHeight: 218, boxShadow: "0 16px 34px rgba(172,39,39,0.14)", position: "relative", overflow: "hidden" }}>
          <div style={{ position: "absolute", width: 260, height: 260, borderRadius: "50%", right: -125, top: -116, background: "rgba(255,255,255,0.42)" }} />
          <div style={{ position: "absolute", width: 170, height: 170, borderRadius: "50%", left: -92, bottom: -108, background: "rgba(190,42,38,0.11)" }} />
          <div style={{ minHeight: 218, display: "flex", alignItems: "stretch", position: "relative" }}>
            <div style={{ width: "42%", minWidth: 130, display: "flex", alignItems: "center", justifyContent: "center", padding: "4px 7px 8px", background: "linear-gradient(180deg, rgba(255,255,255,0.64), rgba(255,244,238,0.42))", borderRadius: "24px 0 0 24px", boxShadow: "inset -1px 0 rgba(255,255,255,0.46)" }}><img src="/partners/chaptly-character-transparent.png" alt="Chaptly character" style={{ width: "100%", maxWidth: 178, height: 204, objectFit: "contain", objectPosition: "center center", transform: "translateY(-5px)", filter: "drop-shadow(0 11px 10px rgba(123,0,0,0.24))" }} /></div>
            <div style={{ flex: 1, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", textAlign: "center", padding: "18px 15px", margin: "12px 12px 12px 0", borderRadius: 20, background: "linear-gradient(145deg, #5a1015 0%, #741d22 100%)", color: "#fff", boxShadow: "0 8px 20px rgba(91,16,21,0.16)" }}><h1 style={{ margin: "7px 0 8px", fontSize: 32, lineHeight: 1, letterSpacing: -0.6 }}>Chaptly</h1><p style={{ margin: 0, maxWidth: 190, color: "rgba(255,255,255,0.95)", lineHeight: 1.48, fontSize: 13.5 }}>An AI-guided, trauma-informed recovery app for your next chapter.</p><a href="https://chaptly.app/" onClick={(event) => openExternal(event, "https://chaptly.app/")} target="_blank" rel="noreferrer" style={{ alignSelf: "center", display: "inline-flex", alignItems: "center", gap: 5, marginTop: 13, color: "#8f120f", background: "#fff8ed", borderRadius: 999, padding: "8px 11px", fontSize: 11, fontWeight: 900, textDecoration: "none" }}>Explore Chaptly <ExternalLink size={13} /></a></div>
          </div>
        </section>
        <section style={{ background: "radial-gradient(circle at 92% 8%, rgba(255,255,255,0.86) 0, rgba(255,255,255,0) 30%), linear-gradient(145deg, #f5c2c0 0%, #ffe4dc 48%, #fffaf6 100%)", border: "1px solid rgba(190,25,21,0.19)", borderTop: "5px solid #b83d44", borderRadius: 24, padding: "19px 18px 18px", marginTop: 14, boxShadow: "0 14px 30px rgba(159,44,50,0.12)", position: "relative", overflow: "hidden" }}>
          <div style={{ position: "absolute", width: 110, height: 110, borderRadius: "50%", right: -42, bottom: -48, background: "rgba(184,61,68,0.10)" }} />
          <div style={{ display: "flex", alignItems: "center", gap: 9, color: "#9d2830", fontSize: 10, fontWeight: 900, letterSpacing: 1.1, textTransform: "uppercase", position: "relative" }}><span style={{ width: 31, height: 31, borderRadius: 11, display: "grid", placeItems: "center", background: "rgba(255,255,255,0.74)", boxShadow: "0 5px 12px rgba(143,18,15,0.10)" }}><Sparkles size={16} color="#b83d44" /></span>A gentle place to begin</div>
          <h2 style={{ margin: "12px 0 12px", color: "#741d22", fontSize: 24, lineHeight: 1.08, position: "relative" }}>How Chaptly can support you</h2>
          <div style={{ background: "rgba(255,255,255,0.70)", border: "1px solid rgba(255,255,255,0.78)", borderRadius: 17, padding: "14px 14px 13px", position: "relative", boxShadow: "0 7px 18px rgba(143,18,15,0.06)" }}>
            <p style={{ margin: 0, color: "#765d5d", lineHeight: 1.62, fontSize: 14 }}>Chaptly is a trauma-informed, story-driven mobile application designed to support people recovering from toxic dynamics, abusive relationships, and severe emotional burnout. Built on evidence-based frameworks including Cognitive Behavioral Therapy (CBT) and Dialectical Behavior Therapy (DBT), and informed by Harvard research, it translates recovery principles into an accessible, self-paced 90-day experience.</p>
            <p style={{ margin: "11px 0 0", color: "#765d5d", lineHeight: 1.62, fontSize: 14 }}>Rather than feeling heavy or clinical, Chaptly turns healing into structured 8-minute daily quests with interactive tools, micro-journaling, daily quizzes, and character-led Hero chapters that reflect real-world recovery milestones.</p>
          </div>
        </section>
        <section style={{ marginTop: 14 }}><h2 style={{ margin: "0 0 10px 3px", color: "#8f120f", fontSize: 21 }}>What you can explore</h2><div style={{ display: "grid", gap: 10 }}>{features.map(([title, text], i) => <article key={title} style={{ background: i % 2 ? "#fff7f4" : "#fffdfb", border: "1px solid rgba(190,25,21,0.13)", borderRadius: 18, padding: "14px 15px", boxShadow: "0 5px 14px rgba(143,18,15,0.045)" }}><h3 style={{ margin: 0, color: "#c51d18", fontSize: 15 }}>{title}</h3><p style={{ margin: "6px 0 0", color: T.sub, lineHeight: 1.5, fontSize: 13 }}>{text}</p></article>)}</div></section>
        <section style={{ background: "linear-gradient(135deg, #ffe7e1 0%, #fff5f1 56%, #fffdfb 100%)", border: "1px solid rgba(190,25,21,0.15)", borderRadius: 22, padding: "18px", marginTop: 14 }}><h2 style={{ margin: 0, color: "#8f120f", fontSize: 20 }}>Ready to take a look?</h2><p style={{ margin: "8px 0 14px", color: T.sub, lineHeight: 1.5, fontSize: 14 }}>If Chaptly feels like it could support you, you can learn more or download it directly from your app store.</p><div style={{ display: "flex", flexWrap: "wrap", gap: 10 }}>{storeButton("https://apps.apple.com/us/app/chaptly/id6752330051", "App Store", <span style={{ fontSize: 25, lineHeight: 1 }}></span>, "#5a1015")}{storeButton("https://play.google.com/store/apps/details?id=com.chaptly.app&pcampaignid=web_share", "Google Play", <Play size={22} fill="currentColor" />, "#8f2025")}</div><a href="https://chaptly.app/" onClick={(event) => openExternal(event, "https://chaptly.app/")} target="_blank" rel="noreferrer" style={{ display: "inline-flex", alignItems: "center", gap: 6, marginTop: 14, color: "#8f2025", fontWeight: 800, fontSize: 13 }}>Visit chaptly.app <ExternalLink size={15} /></a></section>
        <p style={{ margin: "15px 4px 0", color: "#8c6868", fontSize: 12, lineHeight: 1.5 }}>Chaptly is an external partner service. Please review its own information, terms, and privacy practices before deciding whether it is right for you.</p>
      </main>
    </>
  );
}

function SupportUsPage({ onOpenMerch, onOpenCarlosLibrary, onBack }) {
  return (
    <>
      <Brand right={<BackBtn onBack={onBack} />} />
      <div style={{ background: "linear-gradient(135deg, #fff0f0 0%, #fffaf7 56%, #f5eaf0 100%)", borderRadius: 24, padding: "22px 19px 20px", marginTop: 7, boxShadow: T.soft, border: "1px solid rgba(201,79,79,0.16)", position: "relative", overflow: "hidden" }}>
        <div style={{ position: "absolute", width: 180, height: 180, borderRadius: "50%", right: -65, top: -82, background: "rgba(255,255,255,0.46)" }} />
        <div style={{ position: "relative", display: "flex", alignItems: "center", gap: 9, color: "#b63f49", fontSize: 11, fontWeight: 900, letterSpacing: 1, textTransform: "uppercase" }}><Heart size={16} fill="#f38a73" /> Help keep support free</div>
        <h1 style={{ position: "relative", fontSize: 28, lineHeight: 1.12, margin: "9px 0 8px", color: T.ink }}>Support Us</h1>
        <p style={{ position: "relative", margin: 0, color: T.sub, fontSize: 13.5, lineHeight: 1.55 }}>There are a few simple ways to support The Resilience Hub and the people who help make it possible. Choose whatever feels right for you — there is never any pressure.</p>
      </div>
      <a href="https://www.carloscamachopsychology.com.au" target="_blank" rel="noopener noreferrer" aria-label="Visit Carlos Camacho’s psychology website" style={{ display: "flex", alignItems: "center", gap: 12, marginTop: 13, background: "linear-gradient(135deg, #e8f5f2 0%, #f7fbff 58%, #e8f0fb 100%)", border: "1px solid rgba(48,126,135,0.18)", borderRadius: 20, padding: 14, boxShadow: T.soft, textDecoration: "none", color: T.ink }}>
        <div style={{ width: 48, height: 48, borderRadius: 15, overflow: "hidden", background: "#d9eceb", flexShrink: 0, border: "1px solid rgba(48,126,135,0.12)" }}><img src={CHARS.carlos.img} alt="Carlos Camacho" style={{ width: "100%", height: "100%", objectFit: "contain" }} /></div>
        <div style={{ flex: 1, minWidth: 0 }}><div style={{ display: "inline-block", color: "#27727b", fontSize: 10, fontWeight: 900, letterSpacing: 1, marginBottom: 2 }}>CARLOS CAMACHO</div><div style={{ fontWeight: 800, fontSize: 16 }}>Carlos’s Psychology Website</div><div style={{ fontSize: 13, color: T.sub, lineHeight: 1.4 }}>Learn more about Carlos and his professional psychology services</div></div>
        <ExternalLink size={18} color="#27727b" />
      </a>
      <div style={{ display: "flex", flexDirection: "column", gap: 11, marginTop: 15 }}>
        <a href="https://gofund.me/4ce6afdc4" target="_blank" rel="noopener noreferrer" aria-label="Support The Resilience Hub on GoFundMe" style={{ display: "flex", alignItems: "center", gap: 12, background: "linear-gradient(135deg, #fff0f0 0%, #fff8f4 58%, #ffe7e1 100%)", border: "1px solid rgba(201,79,79,0.18)", borderRadius: 20, padding: 14, boxShadow: T.soft, textDecoration: "none", color: T.ink }}>
          <div style={{ width: 48, height: 48, borderRadius: 15, background: "linear-gradient(145deg, #e5484d, #f38a73)", display: "grid", placeItems: "center", flexShrink: 0 }}><Heart size={24} color="#fff" fill="#fff" /></div>
          <div style={{ flex: 1, minWidth: 0 }}><div style={{ display: "inline-block", color: "#c43f45", fontSize: 10, fontWeight: 900, letterSpacing: 1, marginBottom: 2 }}>GOFUNDME</div><div style={{ fontWeight: 800, fontSize: 16 }}>Support The Resilience Hub</div><div style={{ fontSize: 13, color: T.sub, lineHeight: 1.4 }}>Help us keep support free for everyone</div></div>
          <ExternalLink size={18} color="#c94f4f" />
        </a>
        <button onClick={onOpenMerch} aria-label="Open Sloane Fox merch" style={{ width: "100%", background: "linear-gradient(135deg, #f4eef7 0%, #fff 72%)", border: "1px solid rgba(91,75,122,0.14)", borderRadius: 20, padding: 14, boxShadow: T.soft, cursor: "pointer", display: "flex", alignItems: "center", gap: 12, textAlign: "left" }}>
          <img src="/merch/choose-your-edition-new.jpg" alt="Sloane Fox artwork" style={{ width: 48, height: 48, borderRadius: 15, objectFit: "cover", objectPosition: "50% 37%", flexShrink: 0 }} />
          <div style={{ flex: 1, minWidth: 0 }}><div style={{ display: "inline-block", color: "#5b4b7a", fontSize: 10, fontWeight: 900, letterSpacing: 1, marginBottom: 2 }}>SLOANE FOX</div><div style={{ fontWeight: 800, fontSize: 16 }}>Sloane Fox merch</div><div style={{ fontSize: 13, color: T.sub, lineHeight: 1.4 }}>Built Not Bought — every piece supports the Hub</div></div>
          <ChevronRight size={20} color="#5b4b7a" />
        </button>
        <button onClick={onOpenCarlosLibrary} aria-label="Open Support Carlos Camacho library" style={{ width: "100%", background: "linear-gradient(135deg, #e8f0fb 0%, #ffffff 62%, #f3eafa 100%)", border: "1px solid rgba(63,111,175,0.16)", borderRadius: 20, padding: 14, boxShadow: T.soft, cursor: "pointer", display: "flex", alignItems: "center", gap: 12, textAlign: "left" }}>
          <div style={{ width: 48, height: 48, borderRadius: 15, overflow: "hidden", background: "#dfeafa", flexShrink: 0 }}><img src={CHARS.carlos.img} alt="Carlos Camacho" style={{ width: "100%", height: "100%", objectFit: "contain" }} /></div>
          <div style={{ flex: 1, minWidth: 0 }}><div style={{ display: "inline-block", color: T.blueDk, fontSize: 10, fontWeight: 900, letterSpacing: 1, marginBottom: 2 }}>CARLOS CAMACHO</div><div style={{ fontWeight: 800, fontSize: 16 }}>Support Carlos Camacho</div><div style={{ fontSize: 13, color: T.sub, lineHeight: 1.4 }}>Explore his books on happiness, philosophy and life</div></div>
          <ChevronRight size={20} color={T.blueDk} />
        </button>
      </div>
      <p style={{ margin: "15px 3px 28px", color: T.sub, fontSize: 11.5, lineHeight: 1.5 }}>All support options are optional. The Hub remains free for the people who use it.</p>
    </>
  );
}

function ProgramIntake({ session, profile, onBack, onReturnToProgram }) {
  const userId = session?.user?.id || "guest";
  const draftKey = `rh_program_intake_draft_${userId}`;
  const blank = {
    full_name: profile?.name && profile.name !== "friend" ? profile.name : "", date_of_birth: "", gender: "", address: "", phone: "", email: session?.user?.email || "", preferred_contact: "",
    emergency_primary_name: "", emergency_primary_relationship: "", emergency_primary_phone: "", emergency_secondary_name: "", emergency_secondary_relationship: "", emergency_secondary_phone: "",
    referral_source: "", wdo_participant: "", revenue_nsw_ref: "", legal_obligations: "", legal_details: "", gp_name: "", medical_clinic: "", mental_health_plan: "", medical_conditions: "", current_support_meds: "", allergies_special_care: "", housing_status: "", employment_status: "", goals: "", enjoys: [], comfortable: [], values: [], skills: [], strengths: [], problem_response: "", support_style: "", main_goal: "", wanted_to_do: [], support_needed: [], agreement: false, sharing_gp: "", sharing_clinic: "", sharing_physical: false, sharing_mental: false, sharing_meds: false, participant_name_printed: "", signature: "", signed_date: "",
  };
  const [form, setForm] = useState(() => { try { return { ...blank, ...JSON.parse(localStorage.getItem(draftKey) || "null") }; } catch { return blank; } });
  const [consent, setConsent] = useState(false);
  const [agreement, setAgreement] = useState(false);
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const clearedForm = { ...blank, full_name: "", email: "" };
  const hasFormDetails = Object.values(form).some((value) => Array.isArray(value) ? value.length > 0 : typeof value === "boolean" ? value : String(value || "").trim().length > 0);
  useEffect(() => { try { if (hasFormDetails) localStorage.setItem(draftKey, JSON.stringify(form)); else localStorage.removeItem(draftKey); } catch {} }, [draftKey, form, hasFormDetails]);
  useEffect(() => {
    if (!supabase || !session?.user?.id) return;
    supabase.from("program_intakes").select("data,status,consent_name,signature,signed_date").eq("id", session.user.id).maybeSingle().then(({ data }) => {
      // Submitted records remain available to authorised staff, but must not
      // repopulate the member's editable form when they reopen it.
      if (data?.status === "draft" && data.data) { setForm((current) => ({ ...current, ...data.data, participant_name_printed: data.consent_name || current.participant_name_printed, signature: data.signature || current.signature, signed_date: data.signed_date || current.signed_date })); setAgreement(Boolean(data.data.agreement)); setConsent(Boolean(data.data.privacy_consent)); }
    }).catch(() => {});
  }, [session?.user?.id]);
  const update = (key, value) => setForm((current) => ({ ...current, [key]: value }));
  const field = (label, key, options = {}) => <label style={{ display: "block", marginBottom: 12 }}><span style={{ display: "block", fontSize: 12.5, fontWeight: 800, color: T.ink, marginBottom: 5 }}>{label}{options.required ? " *" : ""}</span>{options.multiline ? <textarea value={form[key]} onChange={(e) => update(key, e.target.value)} rows={options.rows || 3} placeholder={options.placeholder || ""} style={{ ...inputStyle, resize: "vertical", minHeight: options.rows ? options.rows * 25 : 72 }} /> : <input type={options.type || "text"} value={form[key]} onChange={(e) => update(key, e.target.value)} placeholder={options.placeholder || ""} style={inputStyle} />}</label>;
  const choice = (label, key, values) => <div style={{ marginBottom: 13 }}><div style={{ fontSize: 12.5, fontWeight: 800, marginBottom: 7 }}>{label}</div><div style={{ display: "flex", flexWrap: "wrap", gap: 7 }}>{values.map((value) => <button type="button" key={value} onClick={() => update(key, form[key] === value ? "" : value)} style={{ border: `1px solid ${form[key] === value ? T.green : T.line}`, background: form[key] === value ? "#e7f5eb" : "#fff", color: form[key] === value ? T.greenDk : T.ink, borderRadius: 999, padding: "8px 10px", fontSize: 12, cursor: "pointer", fontWeight: form[key] === value ? 800 : 500 }}>{form[key] === value ? "✓ " : ""}{value}</button>)}</div></div>;
  const multiChoice = (label, key, values) => <div style={{ marginBottom: 13 }}><div style={{ fontSize: 12.5, fontWeight: 800, marginBottom: 7 }}>{label} <span style={{ color: T.sub, fontWeight: 500 }}>(choose any)</span></div><div style={{ display: "flex", flexWrap: "wrap", gap: 7 }}>{values.map((value) => { const selected = Array.isArray(form[key]) && form[key].includes(value); return <button type="button" key={value} onClick={() => update(key, selected ? form[key].filter((item) => item !== value) : [...(form[key] || []), value])} style={{ border: `1px solid ${selected ? T.green : T.line}`, background: selected ? "#e7f5eb" : "#fff", color: selected ? T.greenDk : T.ink, borderRadius: 999, padding: "8px 10px", fontSize: 12, cursor: "pointer", fontWeight: selected ? 800 : 500 }}>{selected ? "✓ " : ""}{value}</button>; })}</div></div>;
  const section = (title, children) => <section style={{ background: T.card, borderRadius: 20, padding: 16, boxShadow: T.soft, marginTop: 13 }}><h2 style={{ margin: "0 0 13px", color: T.greenDk, fontSize: 17 }}>{title}</h2>{children}</section>;
  const clearFormState = async ({ removeSavedDraft = false } = {}) => {
    setForm(clearedForm); setAgreement(false); setConsent(false);
    try { localStorage.removeItem(draftKey); } catch {}
    if (removeSavedDraft && supabase && session?.user?.id) {
      const { error } = await supabase.from("program_intakes").delete().eq("id", session.user.id).eq("status", "draft");
      if (error) throw error;
    }
  };
  const save = async (submit = false) => {
    setStatus("");
    if (submit && (!form.full_name.trim() || !form.date_of_birth || !form.phone.trim() || !agreement || !consent || !form.signature.trim())) { setStatus("Please complete your name, date of birth, phone, program agreement, privacy consent, and typed signature before submitting."); return; }
    setBusy(true);
    try {
      if (!supabase || !session?.user?.id) throw new Error("Please sign in before saving or submitting your intake form.");
      const payload = { id: session.user.id, data: { ...form, agreement, privacy_consent: consent }, status: submit ? "submitted" : "draft", consent_name: submit ? form.participant_name_printed : null, signature: submit ? form.signature : null, signed_date: submit ? form.signed_date : null, agreement_accepted_at: submit && agreement ? new Date().toISOString() : null, medical_sharing_consent: submit ? { gp: form.sharing_gp, clinic: form.sharing_clinic, types: form.sharing_types || [] } : null, submitted_at: submit ? new Date().toISOString() : null, updated_at: new Date().toISOString() };
      const { error } = await supabase.from("program_intakes").upsert(payload);
      if (error) throw error;
      if (submit) {
        await clearFormState();
        setSubmitted(true);
        fetch("/api/push", {
          method: "POST", headers: await pushHeaders(), keepalive: true,
          body: JSON.stringify({ toAdmins: true, title: "New intake form submitted", body: "A client has submitted a new program intake form for review.", target: "adminIntakes", url: "/?open=adminIntakes" }),
        }).catch(() => {});
      } else { await clearFormState(); setStatus("Draft saved. The form has been cleared; you can come back and load the saved draft later."); }
    } catch (error) { setStatus(error.message || "We couldn't save your intake form just now."); }
    finally { setBusy(false); }
  };
  if (submitted) return <>
    <Brand right={<BackBtn onBack={onBack} label="Program" />} />
    <div style={{ background: "linear-gradient(135deg, #eaf7ed 0%, #ffffff 62%, #fff5e8 100%)", border: "1px solid rgba(77,159,104,0.18)", borderRadius: 24, padding: "30px 20px 24px", boxShadow: T.soft, marginTop: 18, textAlign: "center" }}>
      <div style={{ width: 72, height: 72, borderRadius: "50%", background: "#e5f5e8", display: "grid", placeItems: "center", margin: "0 auto 16px", boxShadow: "0 8px 18px rgba(77,159,104,0.16)" }}><CheckCircle2 size={46} color={T.greenDk} strokeWidth={2.2} /></div>
      <h1 style={{ fontSize: 23, lineHeight: 1.25, margin: "0 0 13px", color: T.ink }}>Thank you for submitting your intake form online.</h1>
      <p style={{ color: T.sub, fontSize: 14, lineHeight: 1.65, margin: 0 }}>We are thrilled to have you with us, and Juan will be in touch very soon to discuss your next steps. Alternatively, you can book your initial appointment online from the previous page.</p>
      <button type="button" onClick={onReturnToProgram} style={{ marginTop: 22, border: "none", background: "none", color: T.greenDk, textDecoration: "underline", textUnderlineOffset: 3, fontSize: 14, fontWeight: 800, cursor: "pointer" }}>Return to the program</button>
    </div>
  </>;
  return <>
    <Brand right={<BackBtn onBack={onBack} />} />
    <div style={{ background: "linear-gradient(135deg, #e5f5ea 0%, #f8fcf9 54%, #fff0e4 100%)", borderRadius: 24, padding: "21px 18px", marginTop: 7, boxShadow: T.soft, border: `1px solid ${T.line}` }}><div style={{ color: T.greenDk, fontSize: 11, fontWeight: 900, letterSpacing: 1 }}>THE RESILIENCE HUB · RH-FORM-01 v2.1</div><h1 style={{ margin: "8px 0 7px", color: T.greenDk, fontSize: 27, lineHeight: 1.12 }}>Program intake form</h1><p style={{ margin: 0, color: T.sub, fontSize: 13.5, lineHeight: 1.5 }}>This form registers you for the 8-week Recovery &amp; Resilience Program. Save a draft and finish it in your own time; you can bring extra information to your intake appointment.</p></div>
    <div style={{ background: "#fffaf0", border: "1px solid #eadfbd", borderRadius: 16, padding: 12, marginTop: 12, color: T.ink, fontSize: 12.5, lineHeight: 1.5 }}><strong>Privacy note:</strong> Your answers include personal and health information. They are stored with your account and shared with authorised Resilience Hub program staff for program delivery, record-keeping, and WDO-related reporting. This form is not an emergency service.</div>
    {section("1. Participant personal details", <>{field("Full name", "full_name", { required: true })}{field("Date of birth", "date_of_birth", { type: "date", required: true })}{choice("Gender identity", "gender", ["Male", "Female", "Non-binary", "Prefer not to say / Other"])}{field("Residential address", "address", { multiline: true, rows: 2 })}<div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>{field("Phone number", "phone", { required: true })}{field("Email address", "email", { type: "email" })}</div>{choice("Preferred contact", "preferred_contact", ["Phone", "SMS", "Email"])}</>)}
    {section("2. Emergency contact information", <><div style={{ fontSize: 12, fontWeight: 800, color: T.sub, marginBottom: 8 }}>Primary contact</div><div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>{field("Name", "emergency_primary_name")}{field("Relationship", "emergency_primary_relationship")}</div>{field("Phone", "emergency_primary_phone")}<div style={{ fontSize: 12, fontWeight: 800, color: T.sub, margin: "14px 0 8px" }}>Secondary contact (optional)</div><div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>{field("Name", "emergency_secondary_name")}{field("Relationship", "emergency_secondary_relationship")}</div>{field("Phone", "emergency_secondary_phone")}</>)}
    {section("3. Referral & legal / WDO status", <>{choice("Referral source", "referral_source", ["Self-referral", "GP / Medical", "Legal service", "Community agency"])}{choice("WDO participant", "wdo_participant", ["Yes", "No"])}{field("Revenue NSW reference number", "revenue_nsw_ref")}{choice("Legal obligations", "legal_obligations", ["Yes", "No"])}{field("Legal details", "legal_details", { multiline: true, rows: 3, placeholder: "Pending court matters or order compliance requirements, if relevant" })}</>)}
    {section("4. Medical & clinical background", <>{<div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>{field("General practitioner", "gp_name")}{field("Medical clinic", "medical_clinic")}</div>}{choice("Mental health plan", "mental_health_plan", ["Yes (Active)", "No", "Pending GP assessment"])}{field("Medical conditions", "medical_conditions", { multiline: true, rows: 3 })}{field("Current support / medications", "current_support_meds", { multiline: true, rows: 3 })}{field("Allergies / special care", "allergies_special_care", { multiline: true, rows: 3 })}</>)}
    {section("5. Current situation & program goals", <>{choice("Housing status", "housing_status", ["Stable / Renting", "Temporary / Crisis", "Unsupported / Homeless"])}{choice("Employment status", "employment_status", ["Unemployed", "Part-time / Casual", "Full-time", "Student / Trainee"])}{field("What are your main goals for the 8-week program?", "goals", { multiline: true, rows: 4, placeholder: "What would you most like support with?" })}{multiChoice("What do you enjoy doing most?", "enjoys", ["Being active / outdoors", "Creative things", "Helping people", "Quiet time", "Learning / planning"])}{multiChoice("Where do you feel most comfortable?", "comfortable", ["At home / quiet places", "Family or close friends", "One-to-one", "Outdoors / parks", "Small groups"])}{multiChoice("What matters most to you?", "values", ["Honesty & trust", "Stability & routine", "Achieving goals", "Independence & freedom", "Family & relationships", "Being respected"])}{multiChoice("Practical skills or experience", "skills", ["Building / trades", "Gardening / maintenance", "Cooking / home management", "Driving / logistics", "Tools / equipment", "Customer service", "Admin / planning"])}{multiChoice("Strengths and habits", "strengths", ["Caring for others", "Reliable / on time", "Solving problems", "Calm under pressure", "Hard worker", "Good listener", "Following instructions", "Making plans", "Determined"])}{choice("How do you usually respond to problems?", "problem_response", ["Keep it to myself", "Avoid it", "Solve it straight away", "Think it through", "Talk it out"])}{choice("How do you work best?", "support_style", ["On my own", "With clear instructions", "With others", "See clear progress", "Freedom"])}{multiChoice("What support would help most?", "support_needed", ["Check-ins", "Planning / routine", "Someone to talk to", "Finding work", "Stress management", "Clear steps"])}</>)}
    {section("6. Program agreement & expectations", <><div style={{ background: "#f3f8f4", borderRadius: 14, padding: 12, fontSize: 12.5, lineHeight: 1.55, color: T.ink }}>This is a peer-supported recovery and resilience program. It is not a substitute for medical treatment, psychological therapy, or detox. Participation includes honest communication about struggles and safety, regular check-ins, agreed appointments, daily journaling, relevant medical disclosure, and joint risk assessment for activities outside the program. Transport support is for agreed program-related purposes.</div><label style={{ display: "flex", gap: 9, alignItems: "flex-start", fontSize: 12.5, lineHeight: 1.45, marginTop: 13 }}><input type="checkbox" checked={agreement} onChange={(e) => setAgreement(e.target.checked)} style={{ width: 19, height: 19, accentColor: T.green, flexShrink: 0 }} />I understand the program purpose, expectations, and limits, and agree to participate honestly and safely.</label></>)}
    {section("7. Optional consent to share medical information", <><p style={{ fontSize: 12.5, color: T.sub, lineHeight: 1.55, marginTop: 0 }}>This is separate from joining the program. You can leave it unticked and discuss it at your intake appointment. Any sharing is limited to relevant professionals involved in your care and can be withdrawn in writing.</p>{field("Primary GP", "sharing_gp")}{field("Medical clinic", "sharing_clinic")}{multiChoice("I consent to exchange of:", "sharing_types", ["Physical health information", "Mental health treatment plans and progress", "Medications or special-care requirements"])}<label style={{ display: "flex", gap: 9, alignItems: "flex-start", fontSize: 12.5, lineHeight: 1.45, marginTop: 3 }}><input type="checkbox" checked={form.sharing_physical} onChange={(e) => update("sharing_physical", e.target.checked)} style={{ width: 18, height: 18, accentColor: T.green, flexShrink: 0 }} />I consent to the Resilience Hub sharing relevant information with my GP and clinical professionals involved in my care.</label></>)}
    {section("8. Privacy declaration & electronic sign-off", <><p style={{ fontSize: 12.5, color: T.sub, lineHeight: 1.55, marginTop: 0 }}>I declare that the information provided in this form is true, correct, and complete to the best of my knowledge. I consent to The Resilience Hub collecting and handling my personal and clinical information in accordance with the Privacy Act 1988 (Cth) for program delivery, record-keeping, safety, and WDO-related reporting. Information is shared only with authorised staff and clinicians, except where required by law or necessary to respond to immediate serious harm.</p>{field("Participant name (printed)", "participant_name_printed", { required: true })}{field("Typed signature", "signature", { required: true, placeholder: "Type your full name as your electronic signature" })}{field("Date", "signed_date", { type: "date" })}<label style={{ display: "flex", gap: 9, alignItems: "flex-start", fontSize: 12.5, lineHeight: 1.45, margin: "5px 0 14px" }}><input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} style={{ width: 19, height: 19, accentColor: T.green, flexShrink: 0 }} />I have read and understand the privacy notice and consent to submit this intake form.</label></>)}
    {status && <div role="status" style={{ marginTop: 13, background: status.includes("couldn't") || status.includes("Please") ? "#fff0f0" : "#eef7ef", border: `1px solid ${status.includes("couldn't") || status.includes("Please") ? "#efcccc" : "#c8e4ce"}`, color: T.ink, borderRadius: 15, padding: 12, fontSize: 13, lineHeight: 1.45 }}>{status}</div>}
    <div style={{ display: "flex", gap: 9, marginTop: 15, marginBottom: 32 }}>
      <Btn kind="outline" onClick={() => save(false)} disabled={busy} style={{ flex: 1 }}>{busy ? "Saving…" : "Save draft"}</Btn>
      <div style={{ flex: 1, minWidth: 0 }}>
        <Btn disabled style={{ width: "100%", background: "#e7ece8", color: T.sub, boxShadow: "none", border: `1px solid ${T.line}`, opacity: 1 }}>{busy ? "Submitting…" : "Submit intake"}</Btn>
        <div role="note" style={{ marginTop: 9, background: "linear-gradient(145deg, #fff8e7, #fffdf7)", border: "1px solid #ead9a7", borderRadius: 14, padding: "10px 11px", color: "#6d5a27", fontSize: 11.5, lineHeight: 1.45 }}>
          <strong style={{ display: "block", color: "#5d4b1c", marginBottom: 2 }}>Admissions are currently closed</strong>
          The program has active participants at the moment. You can still book a 1-1 chat with Juan to discuss your needs.
        </div>
      </div>
    </div>
    <button type="button" disabled={busy || !hasFormDetails} onClick={async () => { if (!window.confirm("Clear all details from this intake form? This will also remove any saved draft and cannot be undone.")) return; setBusy(true); try { await clearFormState({ removeSavedDraft: true }); setStatus("The intake form and any saved draft have been cleared."); } catch (error) { setStatus(error.message || "We couldn't clear the saved draft just now."); } finally { setBusy(false); } }} style={{ width: "100%", border: "1px solid #efcccc", background: "#fff7f7", color: "#a4453c", borderRadius: 15, padding: "12px 14px", fontSize: 13, fontWeight: 800, cursor: busy || !hasFormDetails ? "default" : "pointer", opacity: busy || !hasFormDetails ? 0.55 : 1, marginBottom: 30 }}>{busy ? "Clearing…" : "Clear form"}</button>
  </>;
}

function NeedleExchangePage({ onBack }) {
  const place = ({ title, address, hours, phone, detail, tone = "#28736f" }) => (
    <div style={{ background: "#fff", border: `1px solid ${tone}25`, borderRadius: 16, padding: 13, boxShadow: T.soft }}>
      <div style={{ fontWeight: 850, color: T.ink, fontSize: 14 }}>{title}</div>
      <div style={{ color: T.sub, fontSize: 12.5, lineHeight: 1.48, marginTop: 5 }}>{address}</div>
      {hours && <div style={{ color: T.sub, fontSize: 12.5, lineHeight: 1.48, marginTop: 3 }}><strong>Hours:</strong> {hours}</div>}
      {phone && <a href={`tel:${phone.replace(/[^0-9+]/g, "")}`} style={{ display: "inline-flex", alignItems: "center", gap: 6, marginTop: 8, color: tone, fontWeight: 800, fontSize: 12.5, textDecoration: "none" }}><Phone size={15} /> {phone}</a>}
      {detail && <div style={{ color: T.sub, fontSize: 12.5, lineHeight: 1.48, marginTop: 6 }}>{detail}</div>}
    </div>
  );
  const heading = (children) => <h2 style={{ margin: "22px 0 10px", color: T.greenDk, fontSize: 19, lineHeight: 1.18 }}>{children}</h2>;
  const link = (href, children) => <a href={href} target="_blank" rel="noopener noreferrer" style={{ color: T.blueDk, fontWeight: 800 }}>{children} <ExternalLink size={13} style={{ verticalAlign: "-2px" }} /></a>;
  return <>
    <Brand right={<BackBtn onBack={onBack} />} />
    <div style={{ background: "linear-gradient(145deg, #e6f4ee 0%, #fbfcf8 54%, #fff0dc 100%)", borderRadius: 24, padding: "22px 18px 20px", marginTop: 7, boxShadow: T.soft, border: `1px solid ${T.line}` }}>
      <div style={{ display: "inline-flex", alignItems: "center", gap: 7, color: T.greenDk, fontSize: 10.5, fontWeight: 900, letterSpacing: 1, textTransform: "uppercase" }}><Shield size={16} /> Addiction recovery · harm reduction</div>
      <h1 style={{ margin: "10px 0 8px", color: T.greenDk, fontSize: 28, lineHeight: 1.1 }}>Needle exchange &amp; safer using support</h1>
      <p style={{ margin: 0, color: T.sub, fontSize: 13.5, lineHeight: 1.55 }}>Free, confidential needle and syringe program (NSP) information for Western Sydney, South Western Sydney, Penrith and Nepean.</p>
    </div>
    <div style={{ marginTop: 12, background: "#edf8f0", border: "1px solid #cce7d2", borderRadius: 18, padding: 14, color: T.ink, fontSize: 13, lineHeight: 1.52 }}><strong>NSP services are free and confidential.</strong> You do not need ID or a Medicare card, and generally do not need an appointment. Services can provide sterile equipment, used-equipment disposal, naloxone, health advice and referrals. Please check current hours and availability before travelling.</div>
    {heading("South Western Sydney · primary NSPs")}
    <div style={{ display: "grid", gap: 9 }}>
      {place({ title: "Liverpool — Health Connexions", address: "Health Services Building, Campbell Street, Liverpool (corner Campbell & Goulburn Streets)", hours: "Mon–Fri 9:00am–4:30pm", phone: "02 8738 6650", detail: "Full range of sterile equipment, health advice, naloxone, referrals and hep C testing." })}
      {place({ title: "Bankstown — Primary NSP", address: "Bankstown Community Health Centre, 36–38 Raymond Street, Bankstown", hours: "Mon–Fri 8:30am–4:45pm", phone: "02 9780 2709" })}
      {place({ title: "Fairfield / Carramar — Fairfield Community Health Centre / FLYHT", address: "Corner Mitchell Street and The Horsley Drive, Carramar", hours: "Mon–Fri 8:30am–5:00pm", phone: "02 8717 1717" })}
      {place({ title: "Ingleburn Community Health Centre", address: "59 Cumberland Road, Ingleburn", hours: "Mon–Fri 8:30am–5:00pm" })}
      {place({ title: "Liverpool Sexual Health Clinic", address: "Corner Elizabeth and Bigge Street, Liverpool", detail: "Self-service dispenser with fitpacks (five 1ml syringes) in the waiting room, plus a used-equipment return bin outside the main entrance." })}
      {place({ title: "Miller — Core Community Services", address: "16 Woodward Crescent, Miller", hours: "Mon–Fri 9:00am–4:00pm" })}
      {place({ title: "Narellan Community Health Centre", address: "14 Queen Street, Narellan", hours: "Mon–Fri 8:30am–5:00pm" })}
      {place({ title: "Rosemeadow Community Health Centre", address: "5 Thomas Rose Drive, Rosemeadow", hours: "Mon–Fri 8:30am–5:00pm" })}
      {place({ title: "Campbelltown — Traxside Youth Health Service", address: "4 Langdon Avenue, Campbelltown", hours: "Mon–Fri 9:00am–4:30pm" })}
      {place({ title: "Campbelltown — Coopers Cottage", address: "Campbelltown Hospital, Therry Road, Campbelltown", hours: "Mon–Fri 7:30am–4:45pm; weekends 7:30am–3:00pm" })}
      {place({ title: "Wollondilly Community Health Centre", address: "15 Harper Close, Tahmoor", hours: "Mon–Fri 8:30am–5:00pm" })}
      {place({ title: "Bowral Community Health Centre", address: "20 Bendooley Street, Bowral", hours: "Mon–Fri 8:30am–5:00pm" })}
    </div>
    {heading("24-hour emergency departments")}
    <div style={{ background: "#fff5f2", border: "1px solid #f0d3ca", borderRadius: 16, padding: 13, color: T.ink, fontSize: 12.8, lineHeight: 1.55 }}>These are emergency departments, not dedicated NSP outlets: <strong>Bankstown Hospital</strong> (Eldridge Road), <strong>Liverpool Hospital</strong> (Elizabeth Street), and <strong>Camden Hospital</strong> (Menangle Road) are listed as open 24 hours. Call <a href="tel:000" style={{ color: "#a53f42", fontWeight: 900 }}>000</a> for an emergency.</div>
    {heading("Western Sydney · Parramatta, Harris Park and pharmacies")}
    <div style={{ display: "grid", gap: 9 }}>
      {place({ title: "Parramatta NSP", address: "Jeffrey House, Ground Floor, 162 Marsden Street, Parramatta", hours: "Mon 9am–4pm; Tue 2pm–4pm; Wed 9am–4pm; Thu 9:15am–4pm; Fri 9am–4pm", phone: "1800 721 733" })}
      {place({ title: "Harris Park — Wayback Committee", address: "65 Marion Street, Harris Park", hours: "Mon–Fri from 9am" })}
      {place({ title: "Blacktown NSP", address: "Listed on the NSW Health outlet map; check the official finder for the current address and hours." })}
      {place({ title: "Pharmacy fitpack scheme", address: "Terry White Chemmart Cabramatta — Unit 1, 54 Park Road; Bonnyrigg Pharmacy — Shop 2, 1 Rigg Place; Old Toongabbie Pharmacy — Shop 2, 58–62 Fitzwilliam Road.", detail: "Pharmacy services may buy or swap fitpacks. Confirm the current service directly before travelling." })}
    </div>
    {heading("Penrith / Nepean")}
    {place({ title: "Exchange on Parker — Nepean Hospital, Penrith", address: "Needle and syringe program with disposal bins, nursing clinic for vein and wound care, and vaccinations.", detail: "NUAA outreach also runs in Penrith, the Blue Mountains and Hawkesbury." })}
    {heading("By post anywhere in NSW")}
    <div style={{ background: "#f3eefb", border: "1px solid #ddd0ee", borderRadius: 16, padding: 13, color: T.ink, fontSize: 13, lineHeight: 1.55 }}><strong>NUAA Postal NSP</strong> provides free injecting equipment, naloxone and harm-reduction supplies in plain, unmarked packaging. Orders are dispatched within two business days. <a href="tel:0291716690" style={{ color: "#6d55b0", fontWeight: 850 }}>02 9171 6690</a> · {link("https://nuaa.org.au", "nuaa.org.au")}</div>
    {heading("Find an outlet and get phone support")}
    <div style={{ display: "grid", gap: 8, background: "#fff", border: `1px solid ${T.line}`, borderRadius: 16, padding: 13, fontSize: 13, lineHeight: 1.55 }}>
      <div>{link("https://www.health.nsw.gov.au/hepatitis/Pages/nsp-outlets.aspx", "NSW Health NSP outlet map")}</div>
      <div>{link("https://aivl.org.au/nsp-directory/", "AIVL NSP Directory")} — search by postcode or suburb.</div>
      <div>{link("https://www.safesharps.org.au", "SafeSharps")} — find where to dispose of used gear.</div>
      <div><a href="tel:0297940700" style={{ color: T.greenDk, fontWeight: 800 }}>SWSLHD Harm Reduction: 02 9794 0700</a> (Mon–Fri 8am–4:30pm)</div>
      <div><a href="tel:1800644413" style={{ color: T.greenDk, fontWeight: 800 }}>NUAA PeerLine: 1800 644 413</a> (free peer support)</div>
      <div><a href="tel:0291716650" style={{ color: T.greenDk, fontWeight: 800 }}>NUAA main office: 02 9171 6650</a> · 267 Broadway, Glebe</div>
      <div><a href="tel:1800250015" style={{ color: T.greenDk, fontWeight: 800 }}>ADIS: 1800 250 015</a> (24/7 alcohol and drug information)</div>
      <div><a href="tel:131126" style={{ color: T.greenDk, fontWeight: 800 }}>NSW Poisons: 13 11 26</a> · <a href="tel:1800633353" style={{ color: T.greenDk, fontWeight: 800 }}>Needle Clean Up: 1800 633 353</a></div>
    </div>
    {heading("Medically supervised injecting centre")}
    <div style={{ background: "#fff0f0", border: "2px solid #d88c82", borderRadius: 18, padding: 15, color: T.ink, fontSize: 13, lineHeight: 1.55 }}><div style={{ color: "#a53f42", fontWeight: 900, fontSize: 16 }}>There is currently no medically supervised injecting room in Western Sydney.</div><p style={{ margin: "8px 0 0" }}>The Uniting Medically Supervised Injecting Centre (MSIC) is at <strong>66 Darlinghurst Road, Kings Cross</strong>, across from Kings Cross Station. It provides sterile equipment, overdose response and referrals. The supplied information notes that it does not supply drugs and lists access restrictions including age, pregnancy and first-time injecting; check the service directly for current operation, eligibility and access requirements before travelling.</p></div>
    <div style={{ marginTop: 12, background: "#eaf5fb", border: "1px solid #c9e0ed", borderRadius: 16, padding: 13, color: T.ink, fontSize: 13, lineHeight: 1.55 }}><strong>Safer-use reminders:</strong> use sterile equipment, avoid sharing, do not use alone where possible, keep naloxone available, and call <a href="tel:000" style={{ color: "#a53f42", fontWeight: 900 }}>000</a> immediately if someone is unresponsive or having trouble breathing.</div>
    <p style={{ margin: "16px 2px 28px", color: T.sub, fontSize: 11.5, lineHeight: 1.5 }}>Service locations, eligibility, opening hours and availability can change. Verify details with the service or official finder before travelling. This page provides harm-reduction information and is not a substitute for emergency or clinical care.</p>
  </>;
}

function ResourcesPage({ voiceOn, speechLang, onOpenSafety, onOpenMensShed, onOpenProgramInfo, onOpenNeedleExchange, onBack }) {
  const [resourceQuery, setResourceQuery] = useState("");
  const [tocOpen, setTocOpen] = useState(false);
  const resourcesWelcome = "Hi, I'm Rex. The Support Directory brings together crisis help, health services, housing, food, recovery, community groups and other local support. You can browse by need or use the search box — type what you're looking for in your own words, like someone to talk to, housing or food, and I'll show you matching services. Take your time; you don't need to know a service's name first.";
  const spokenResourcesWelcome = spokenIntro("resources", resourcesWelcome, speechLang);
  const { speak: speakResourcesWelcome, stop: stopResourcesWelcome, speaking: resourcesSpeaking, prefetch: prefetchResourcesWelcome } = useVoice(voiceOn);
  const searchAliases = {
    crisis: ["lifeline", "emergency", "suicide", "unsafe", "urgent", "danger", "safety", "safe haven", "safehaven", "peer support"],
    safe: ["safe haven", "safehaven", "crisis", "suicidal", "distress", "peer support", "quiet space"],
    haven: ["safe haven", "safehaven", "crisis", "suicidal", "distress", "peer support", "quiet space"],
    emergency: ["crisis", "000", "ambulance", "police", "fire", "urgent", "danger"],
    doctor: ["gp", "medical", "health", "telehealth", "nurse", "clinic", "hospital"],
    gp: ["doctor", "medical", "health", "telehealth", "clinic"],
    medical: ["doctor", "gp", "health", "telehealth", "nurse", "clinic"],
    counselling: ["counseling", "therapy", "mental", "psychologist", "support", "wellbeing"],
    counseling: ["counselling", "therapy", "mental", "psychologist", "support", "wellbeing"],
    mental: ["counselling", "counseling", "psychologist", "wellbeing", "anxiety", "depression"],
    housing: ["homeless", "accommodation", "shelter", "rent", "tenancy", "clothing", "essentials"],
    homeless: ["housing", "accommodation", "shelter", "rent", "tenancy"],
    food: ["meals", "groceries", "pantry", "voucher", "foodbank"],
    money: ["bills", "financial", "finance", "legal", "debt", "income", "centrelink"],
    bills: ["money", "financial", "finance", "debt", "income", "legal"],
    addiction: ["alcohol", "drug", "rehab", "detox", "recovery", "substance", "overdose"],
    alcohol: ["addiction", "drug", "rehab", "detox", "recovery", "substance"],
    drugs: ["addiction", "alcohol", "rehab", "detox", "recovery", "substance"],
    family: ["children", "youth", "carer", "domestic", "relationship", "parenting"],
    children: ["family", "youth", "kids", "parenting", "carer"],
    youth: ["young", "children", "kids", "family"],
    grief: ["bereavement", "child loss", "loss", "parent", "family"],
    bereavement: ["grief", "child loss", "loss", "parent", "family"],
    workplace: ["job", "employment", "leave", "parent", "bereavement"],
    training: ["asist", "safetalk", "suicide intervention", "mental health", "workshops", "facilitation", "diversity", "inclusion"],
    diversity: ["inclusion", "training", "workshops", "facilitation", "community"],
    facilitation: ["training", "workshops", "group", "meeting", "diversity"],
    suicide: ["asist", "safetalk", "suicide intervention", "mental health", "training"],
    community: ["connection", "group", "mateship", "social", "support"],
    local: ["fairfield", "liverpool", "western", "sydney", "bonnyrigg", "villawood", "nsw"],
    talk: ["counselling", "counseling", "chat", "phone", "mensline", "lifeline", "support"],
    someone: ["talk", "counselling", "counseling", "chat", "connection", "support"],
    lonely: ["connection", "community", "group", "mateship", "support"],
    rent: ["housing", "homeless", "accommodation", "tenancy", "money", "bills"],
  };
  const ignoredSearchWords = new Set(["a", "an", "and", "for", "find", "get", "help", "i", "in", "me", "near", "of", "the", "to", "with"]);
  const hasSearch = resourceQuery.trim().length > 0;
  let matchedAny = false;
  useEffect(() => {
    // Each visit should begin at the Resources hero and table of contents,
    // rather than inheriting the scroll position from the previous screen.
    window.scrollTo({ top: 0, behavior: "auto" });
    requestAnimationFrame(() => window.scrollTo({ top: 0, behavior: "auto" }));
  }, []);
  useEffect(() => {
    if (!voiceOn || !__autoIntroVoiceOn) return undefined;
    prefetchResourcesWelcome(spokenResourcesWelcome, CHARS.rex);
    const timer = setTimeout(() => speakResourcesWelcome(spokenResourcesWelcome, CHARS.rex), 70);
    return () => { clearTimeout(timer); stopResourcesWelcome(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [voiceOn, speechLang, spokenResourcesWelcome]);
  const jump = (id) => document.getElementById(id)?.scrollIntoView({ behavior: window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "start" });
  // Directory headings are landmarks, not destinations. Keep them visually
  // light and structurally distinct from the full-width interactive service cards.
  const sectionLabel = (id, Icon, title, sub, color) => hasSearch ? null : (
    <section id={id} aria-labelledby={`${id}-title`} style={{ scrollMarginTop: 18, margin: "30px -2px 10px", padding: "15px 15px 14px 16px", borderLeft: `3px solid ${color}`, borderBottom: "1px solid rgba(205,239,219,0.28)", borderRadius: "0 0 14px 0", background: "linear-gradient(135deg, #155c54 0%, #0e433d 100%)", boxShadow: "none" }}>
      <div style={{ display: "flex", alignItems: "center", gap: 7, color: "#cdebdc", fontSize: 10, fontWeight: 900, letterSpacing: 1.05, textTransform: "uppercase" }}><Icon size={14} color="#cdebdc" aria-hidden="true" /><span>Support directory section</span></div>
      <h2 id={`${id}-title`} style={{ margin: "6px 0 5px", color: "#fffaf0", fontFamily: "Georgia, 'Times New Roman', serif", fontWeight: 500, fontSize: 25, lineHeight: 1.05, letterSpacing: -0.35 }}>{title}</h2>
      <p style={{ fontSize: 12.5, color: "#d9eee2", margin: 0, lineHeight: 1.46, maxWidth: 520 }}>{sub}</p>
    </section>
  );
  const resourceCard = ({ Icon, image, imageAlt, tint, color, eyebrow, title, children, href, phone, email, socialUrl, socialLabel, onClick, actionLabel }) => {
    const searchableText = `${eyebrow} ${title} ${children} ${phone || ""} ${email || ""}`.toLowerCase();
    const searchWords = resourceQuery.toLowerCase().split(/[^a-z0-9]+/).filter((word) => word && !ignoredSearchWords.has(word));
    const matches = !hasSearch || searchWords.length === 0 || searchWords.some((word) => searchableText.includes(word) || (searchAliases[word] || []).some((alias) => searchableText.includes(alias)));
    if (!matches) return null;
    matchedAny = true;
    const opensExternal = /^https?:\/\//i.test(href || "");
    const body = <><div style={{ display: "flex", alignItems: "flex-start", gap: 12 }}><div style={{ width: 44, height: 44, borderRadius: 14, background: tint, display: "grid", placeItems: "center", overflow: "hidden", flexShrink: 0, padding: image ? 4 : 0 }}>{image ? <img src={image} alt={imageAlt || title} style={{ width: "100%", height: "100%", objectFit: "contain", borderRadius: 10 }} /> : <Icon size={22} color={color} />}</div><div style={{ flex: 1, minWidth: 0 }}><div style={{ color, fontSize: 10, fontWeight: 900, letterSpacing: 0.9, textTransform: "uppercase", marginBottom: 3 }}>{eyebrow}</div><div style={{ fontWeight: 800, fontSize: 16, color: T.ink }}>{title}</div><div style={{ fontSize: 13, color: T.sub, lineHeight: 1.48, marginTop: 5 }}>{children}</div></div>{(href || onClick) && (opensExternal ? <ExternalLink size={18} color={color} style={{ flexShrink: 0, marginTop: 12 }} /> : <ChevronRight size={19} color={T.sub} style={{ flexShrink: 0, marginTop: 12 }} />)}</div>{(phone || email || actionLabel) && <div style={{ display: "flex", flexWrap: "wrap", gap: 7, marginTop: 11 }}><>{phone && <a href={`tel:${phone.replace(/[^0-9+]/g, "")}`} onClick={(event) => event.stopPropagation()} style={{ padding: "7px 10px", borderRadius: 999, background: "rgba(255,255,255,0.78)", color: T.ink, fontWeight: 750, fontSize: 11.5, textDecoration: "none" }}>Call {phone}</a>}{email && <a href={`mailto:${email}`} onClick={(event) => event.stopPropagation()} style={{ padding: "7px 10px", borderRadius: 999, background: "rgba(255,255,255,0.78)", color: T.ink, fontWeight: 750, fontSize: 11.5, textDecoration: "none" }}>Email {email}</a>}{socialUrl && <a href={socialUrl} target="_blank" rel="noopener noreferrer" onClick={(event) => event.stopPropagation()} style={{ padding: "7px 10px", borderRadius: 999, background: "rgba(255,255,255,0.78)", color: T.ink, fontWeight: 750, fontSize: 11.5, textDecoration: "none" }}>{socialLabel || "Social profile"}</a>}{actionLabel && !phone && !email && !socialUrl && <span style={{ padding: "7px 10px", borderRadius: 999, background: "rgba(255,255,255,0.78)", color: T.ink, fontWeight: 750, fontSize: 11.5 }}>{actionLabel}</span>}</></div>}</>;

    const style = { display: "block", width: "100%", textAlign: "left", background: `linear-gradient(135deg, ${tint} 0%, #fff 74%)`, border: `1px solid ${T.line}`, borderRadius: 19, padding: 14, boxShadow: T.soft, textDecoration: "none", color: T.ink, cursor: "pointer" };
    if (href) { return <a href={href} target={opensExternal ? "_blank" : undefined} rel={opensExternal ? "noopener noreferrer" : undefined} style={style}>{body}</a>; }
    return <button type="button" onClick={onClick} style={style}>{body}</button>;
  };
  const toc = [
    ["resources-juan", "Juan’s program"], ["resources-immediate", "Immediate support"], ["resources-virtual", "Support from home"], ["resources-community", "Connection"], ["resources-food", "Food and meals"], ["resources-housing", "Housing"], ["resources-money", "Money and bills"], ["resources-recovery", "Recovery"], ["resources-wellbeing", "Wellbeing"], ["resources-family", "Family and youth"], ["resources-health", "Health"], ["resources-safety", "Stay safe"],
  ];
  const quickSearches = [
    ["crisis", "I need urgent help", LifeBuoy, "#c94f4f"],
    ["talk", "Someone to talk to", MessageCircle, "#28736f"],
    ["housing", "A place to live", Home, "#4e7c9e"],
    ["food", "Food or essentials", ShoppingBag, "#9a7419"],
  ];
  return (
    <>
      <Brand right={<BackBtn onBack={onBack} />} />
      <div style={{ background: "linear-gradient(135deg, #dff4e8 0%, #f6fbf7 48%, #ffe8d7 100%)", borderRadius: 26, padding: "22px 18px 18px", marginTop: 7, boxShadow: "0 12px 28px rgba(37,78,54,0.10)", border: `1px solid ${T.line}`, position: "relative", overflow: "hidden" }}>
        <div style={{ position: "absolute", width: 190, height: 190, borderRadius: "50%", background: "rgba(255,255,255,0.48)", top: -105, right: -60 }} />
        <div style={{ position: "relative", display: "inline-flex", alignItems: "center", gap: 7, color: T.greenDk, fontSize: 10.5, fontWeight: 900, letterSpacing: 1, textTransform: "uppercase", background: "rgba(255,255,255,0.7)", borderRadius: 999, padding: "7px 10px" }}><Compass size={14} /> Start where you are</div>
        <h1 style={{ position: "relative", fontSize: 29, lineHeight: 1.08, margin: "12px 0 7px", color: T.greenDk }}>Find your next step</h1>
        <p style={{ position: "relative", fontSize: 14, color: T.sub, lineHeight: 1.5, margin: 0, maxWidth: 460 }}>Search by what you need today — or choose a starting point below. You do not need to know the name of a service first.</p>
        <div style={{ position: "relative", marginTop: 15 }}>
          <label htmlFor="resource-directory-search" style={{ display: "block", fontSize: 12.5, fontWeight: 850, color: T.greenDk, marginBottom: 6 }}>What would help right now?</label>
          <div style={{ position: "relative", display: "flex", alignItems: "center" }}>
            <Search size={18} color={T.sub} style={{ position: "absolute", left: 13, pointerEvents: "none" }} />
            <input id="resource-directory-search" type="search" value={resourceQuery} onChange={(event) => setResourceQuery(event.target.value)} placeholder="Try “someone to talk to”, housing, food…" aria-describedby="resource-search-hint" style={{ width: "100%", boxSizing: "border-box", border: `2px solid rgba(77,159,104,0.24)`, borderRadius: 15, padding: "12px 42px 12px 40px", background: "rgba(255,255,255,0.94)", color: T.ink, fontSize: 14, outline: "none", boxShadow: "0 5px 14px rgba(37,78,54,0.08)" }} />
            {hasSearch && <button type="button" onClick={() => setResourceQuery("")} aria-label="Clear resource search" style={{ position: "absolute", right: 9, width: 30, height: 30, border: "none", borderRadius: 999, background: "#edf5ef", color: T.greenDk, display: "grid", placeItems: "center", cursor: "pointer" }}><X size={15} /></button>}
          </div>
          <div id="resource-search-hint" style={{ marginTop: 6, color: T.sub, fontSize: 11.5 }}>Matches service names, descriptions, and related words. One matching idea is enough.</div>
        </div>
        <div style={{ position: "relative", display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: 7, marginTop: 12 }}>
          {quickSearches.map(([query, label, Icon, color]) => <button key={query} type="button" onClick={() => setResourceQuery(query)} style={{ display: "flex", alignItems: "center", gap: 7, minHeight: 42, border: `1px solid ${color}33`, borderRadius: 13, padding: "8px 9px", background: "rgba(255,255,255,0.7)", color: T.ink, textAlign: "left", fontSize: 11.5, fontWeight: 800, cursor: "pointer" }}><span style={{ width: 27, height: 27, borderRadius: 9, display: "grid", placeItems: "center", background: `${color}1b`, flexShrink: 0 }}><Icon size={15} color={color} /></span>{label}</button>)}
        </div>
        <div id="resources-toc" style={{ position: "relative", scrollMarginTop: 18, marginTop: 14, borderRadius: 16, background: "rgba(255,255,255,0.72)", border: "1px solid rgba(77,159,104,0.14)", overflow: "hidden" }}>
          <button type="button" onClick={() => setTocOpen((open) => !open)} aria-expanded={tocOpen} aria-controls="resources-toc-list" style={{ width: "100%", border: "none", background: "transparent", padding: "12px 13px", display: "flex", alignItems: "center", gap: 9, color: T.greenDk, cursor: "pointer", textAlign: "left" }}><span style={{ width: 31, height: 31, borderRadius: 10, background: "#e4f2e9", display: "grid", placeItems: "center" }}><List size={17} color={T.greenDk} /></span><span style={{ flex: 1 }}><strong style={{ display: "block", fontSize: 13.5 }}>Browse by need</strong><span style={{ display: "block", color: T.sub, fontSize: 11.5, marginTop: 2 }}>Jump straight to the kind of support you want</span></span><ChevronDown size={18} style={{ transform: tocOpen ? "rotate(180deg)" : "none", transition: "transform .18s ease" }} /></button>
          {tocOpen && <div id="resources-toc-list" style={{ display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: 7, padding: "0 10px 11px" }}>{toc.map(([id, label], index) => <button key={id} type="button" onClick={() => jump(id)} style={{ border: `1px solid ${index === 0 ? "#b9ddc3" : T.line}`, background: index === 0 ? "#edf8f0" : "rgba(255,255,255,0.76)", borderRadius: 11, padding: "9px 8px", textAlign: "left", color: T.ink, fontSize: 11.5, fontWeight: 750, cursor: "pointer", display: "flex", alignItems: "center", gap: 5 }}><ChevronRight size={14} color={index === 0 ? T.greenDk : T.sub} />{label}</button>)}</div>}
        </div>
        <section aria-labelledby="kat-holiday-calls-title" style={{ position: "relative", marginTop: 12, padding: 14, borderRadius: 16, background: "linear-gradient(135deg, #fffaf0 0%, #ffffff 72%)", border: "1px solid rgba(164,124,31,0.28)", boxShadow: "0 5px 14px rgba(37,78,54,0.06)" }}>
          <div style={{ color: "#8a6818", fontSize: 10, fontWeight: 900, letterSpacing: 0.9, textTransform: "uppercase" }}>Free holiday calls · Kat Anna</div>
          <h2 id="kat-holiday-calls-title" style={{ margin: "5px 0 5px", color: T.greenDk, fontSize: 17, lineHeight: 1.2 }}>A place to talk, listen, or just be with other men</h2>
          <p style={{ margin: "0 0 10px", color: T.ink, fontSize: 12.5, lineHeight: 1.5 }}>Kat Anna runs weekly men’s calls through King’s Academy, including one for men navigating what she calls “Triple-A” (abused, accused, alienated). These free holiday Zoom gatherings welcome men who are missing their children, going through separation, grieving, or simply wanting company. Talk, listen, or just spend time with other men who understand — there’s no expectation to speak. Times below are as listed in her message, with Sydney/NSW time added.</p>
          <ul style={{ listStyle: "none", padding: 0, margin: 0, display: "grid", gap: 8 }}>
            {[
              ["Friday 18 December 2026", "Saturday 19 December 2026"],
              ["Friday 25 December 2026 · Christmas Day", "Saturday 26 December 2026"],
              ["Friday 1 January 2027 · New Year’s Day", "Saturday 2 January 2027"],
            ].map(([sourceDate, australianDate]) => <li key={sourceDate} style={{ padding: "9px 10px", borderRadius: 12, background: "rgba(255,255,255,0.82)", border: "1px solid rgba(164,124,31,0.15)" }}>
              <div style={{ color: T.ink, fontSize: 12.5, fontWeight: 800 }}>{sourceDate}</div>
              <div style={{ marginTop: 3, color: T.sub, fontSize: 11.5, lineHeight: 1.45 }}>1:00 PM EST · 6:00 PM UK (GMT)</div>
              <div style={{ marginTop: 2, color: T.greenDk, fontSize: 11.5, fontWeight: 750 }}>Sydney/NSW: {australianDate}, 5:00 AM AEDT</div>
            </li>)}
          </ul>
          <a href="https://us06web.zoom.us/j/82518149291?pwd=UKj7np8jVdxdLoklalBkdbOzK1VW0A.1" target="_blank" rel="noopener noreferrer" style={{ display: "inline-flex", alignItems: "center", justifyContent: "center", marginTop: 11, padding: "9px 13px", borderRadius: 999, background: T.greenDk, color: "#fff", fontSize: 12, fontWeight: 800, textDecoration: "none" }}>Join the holiday call on Zoom</a>
          <div style={{ marginTop: 7, color: T.sub, fontSize: 10.5, lineHeight: 1.4 }}>Australian time shown is AEDT for Sydney/NSW; other Australian time zones differ.</div>
        </section>
      </div>

      <section aria-labelledby="resources-rex-welcome" style={{ display: "flex", alignItems: "flex-start", gap: 12, marginTop: 12, padding: 14, borderRadius: 20, background: "linear-gradient(135deg, #e8f7f3 0%, #ffffff 58%, #fff4e5 100%)", border: "1px solid rgba(47,128,124,0.22)", boxShadow: T.soft }}>
        <Portrait src={CHARS.rex.img} name="Rex" size={58} speaking={resourcesSpeaking} tint={CHARS.rex.tint} />
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 7 }}><span style={{ fontSize: 10, fontWeight: 900, letterSpacing: 0.9, textTransform: "uppercase", color: "#28736f" }}>Rex · A quick guide</span>{resourcesSpeaking && <span aria-live="polite" style={{ fontSize: 10.5, color: "#28736f" }}>Speaking…</span>}</div>
          <h2 id="resources-rex-welcome" style={{ margin: "4px 0 5px", color: T.greenDk, fontSize: 16, lineHeight: 1.2 }}>Not sure where to start?</h2>
          <p style={{ margin: 0, color: T.ink, fontSize: 13, lineHeight: 1.48 }}>{resourcesWelcome}</p>
          <button type="button" onClick={() => speakResourcesWelcome(spokenResourcesWelcome, CHARS.rex)} aria-label="Hear Rex explain the Support Directory again" style={{ display: "inline-flex", alignItems: "center", gap: 6, marginTop: 10, border: "1px solid rgba(47,128,124,0.28)", borderRadius: 999, padding: "8px 11px", background: "rgba(255,255,255,0.78)", color: "#28736f", fontSize: 11.5, fontWeight: 800, cursor: "pointer" }}><Volume2 size={14} aria-hidden="true" /> Hear Rex again</button>
        </div>
      </section>

      <div style={{ display: "flex", flexDirection: "column", gap: 10, marginTop: 10 }}>
        {resourceCard({ Icon: ExternalLink, image: "/community/find-a-helpline.png", imageAlt: "Find A Helpline logo", tint: "#e8f3f8", color: "#397f9d", eyebrow: "Worldwide helpline directory", title: "Find A Helpline", href: "https://findahelpline.com/", children: "Find free, confidential helplines and crisis support services by country, topic, or language.", actionLabel: "Find support near you" })}
      </div>

    <div id="resources-juan" style={{ scrollMarginTop: 18, marginTop: 16 }}>
      <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        {resourceCard({ Icon: Users, tint: "#e2f3e8", color: T.greenDk, eyebrow: "The Resilience Hub · Western Sydney", title: "Juan’s free 8-week in-person support program", onClick: onOpenProgramInfo, actionLabel: "Learn about the program", children: "Practical, person-to-person support for men across Fairfield, Liverpool, Western Sydney and beyond — with lived experience, steady check-ins, and help finding your next step." })}
        {resourceCard({ Icon: Heart, image: "/community/tarn-lee-training.jpg", imageAlt: "Tarn Lee Training", tint: "#fbe5ef", color: "#a33d70", eyebrow: "Mental health and suicide intervention training", title: "Tarn Lee Training", href: "https://www.tarnialeetraining.com/", children: "Practical, trauma-informed training and facilitation that helps build safer, more inclusive communities — from ASIST and SafeTALK to workshops, diversity training, and group facilitation.", actionLabel: "Visit Tarn Lee Training" })}
        {resourceCard({ Icon: ExternalLink, image: "/community/pestguard-sydney.png", imageAlt: "PestGuard Sydney service vehicle", tint: "#e8f4e8", color: "#3d8049", eyebrow: "Compassionate local service", title: "PestGuard Sydney", href: "https://pestguardsydney.net.au/", phone: "0450 105 702", socialUrl: "https://www.instagram.com/pestguard_sydney/", socialLabel: "Instagram: @pestguard_sydney", children: <>Compassionate pest control — no judgment, just help. Jean-Pierre sees the person behind every home and treats everyone with dignity and respect. Servicing Narellan &amp; South-West Sydney.</> })}
      </div>
    </div>

      {sectionLabel("resources-immediate", LifeBuoy, "Immediate support", "If things feel urgent or unsafe, these are the first places to reach out.", "#c94f4f")}
      <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        {resourceCard({ Icon: Phone, image: "/community/lifeline-logo.png", imageAlt: "Lifeline Australia logo", tint: "#fff0f0", color: "#1769aa", eyebrow: "24/7 crisis support", title: "Lifeline", href: "https://www.lifeline.org.au/", phone: "13 11 14", children: "Australia-wide crisis support and suicide prevention services, available 24 hours a day by phone, text, and online chat." })}
        {resourceCard({ Icon: Phone, tint: "#eee9f8", color: "#7055a8", eyebrow: "Free phone and online counselling", title: "Suicide Call Back Service", href: "tel:1300659467", phone: "1300 659 467", children: "Support for people affected by suicide, suicidal thoughts, or concern for someone else." })}
        {resourceCard({ Icon: LifeBuoy, tint: "#e4f2ec", color: "#17656b", eyebrow: "Free, no appointment needed", title: "NSW Safe Haven", href: "https://www.health.nsw.gov.au/towardszerosuicides/Pages/safe-haven.aspx", children: "A calm, culturally sensitive place to talk with suicide-prevention peer workers when you are experiencing distress or suicidal thoughts. Find a Safe Haven near you across NSW." })}
        {resourceCard({ Icon: Phone, tint: "#e7eefb", color: T.blueDk, eyebrow: "Emergency", title: "Police, ambulance or fire", href: "tel:000", phone: "000", children: "Call 000 if someone is in immediate danger or needs urgent medical help." })}
        {resourceCard({ Icon: Heart, tint: "#f4e3d9", color: "#b56739", eyebrow: "Mental health support", title: "Beyond Blue and MensLine Australia", href: "https://www.beyondblue.org.au/get-support", children: "Beyond Blue: 1300 22 4636. MensLine Australia: 1300 78 99 78 for men needing phone or online support." })}
      </div>

      {sectionLabel("resources-virtual", Wifi, "Virtual Support — From Home", "Talk, connect, or get support from your couch. Digital chat, a Zoom group, a phone call, or in-person support — whatever feels right.", "#2f807c")}
      <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        {resourceCard({ Icon: Users, tint: "#f2eafb", color: "#7250a0", eyebrow: "Online men’s community · Kat Anna", title: "King’s Academy", href: "https://www.skool.com/kings-academy-3509/about?ref=b7e1313318aa4183bc436d63f0967905", socialUrl: "https://menneedlovetoo.org/triple-a/", socialLabel: "About Triple-A", children: <>A private, men-only online community by Kat Anna with weekly live calls, courses, and discussion. Kat Anna describes a weekly call for men navigating what she calls “Triple-A” (abused, accused, alienated). The public Academy page currently lists membership at $49/month; check the page for current details.</> })}
        {resourceCard({ Icon: Users, tint: "#e8f4f3", color: "#28736f", eyebrow: "Online men’s groups", title: "The Complete Men Foundation", href: "https://completemen.org.au/online-mens-groups", children: "Free weekly online men’s support circles via Zoom for men across Australia. A space to talk about isolation, relationships, depression, and everyday life without judgement." })}
        {resourceCard({ Icon: Wifi, tint: "#eaf0fb", color: T.blueDk, eyebrow: "Online anxiety support", title: "WayAhead Men’s Online Anxiety Support Group", href: "https://wayahead.org.au", children: "A NSW-based online group for men managing anxiety, stress, and overwhelm. Visit the website for current meeting details and registration information." })}
        {resourceCard({ Icon: Phone, tint: "#e7f5eb", color: T.greenDk, eyebrow: "24/7 men’s counselling", title: "MensLine Australia", href: "https://mensline.org.au", phone: "1300 789 978", children: "Free telephone and online counselling for men and families, including support with personal crisis, relationship breakdown, and emotional wellbeing." })}
      </div>
      {sectionLabel("resources-food", ShoppingBag, "Food and meals", "Food banks, community meals, food parcels, and help with groceries.", T.greenDk)}
      <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        {resourceCard({ Icon: Search, tint: "#e9f5ee", color: T.greenDk, eyebrow: "Search local services", title: "Food support near postcode 2165", href: "https://askizzy.org.au/food/2165-NSW", children: "Ask Izzy’s current local directory can help you find food banks, pantries, community meals, vouchers, and food parcels near Fairfield, Liverpool, Cabramatta, and surrounding areas." })}
        {resourceCard({ Icon: ShoppingBag, tint: "#fff4db", color: "#9a7419", eyebrow: "Miller outreach · no questions asked", title: "Community Cafe food and essentials", href: "https://www.communitycafe.org.au/our-programs/", phone: "0493 048 650", children: "Free food, clothing, household items, and essentials through the Miller Senior Citizens Centre, 29 Shropshire Street, Miller. The service is confidential and no questions are asked. Current listed hours are Monday, Wednesday, and Friday, 1:00pm–5:00pm." })}
        {resourceCard({ Icon: ExternalLink, tint: "#e8f0fb", color: T.blueDk, eyebrow: "More food-relief options", title: "Foodbank Australia — find food", href: "https://www.foodbank.org.au/find-food/", children: "Use Foodbank’s official locator when you need to look beyond the closest local listings." })}
      </div>

      {sectionLabel("resources-housing", MapPin, "Housing and essentials", "Emergency accommodation, clothing, bedding, toiletries, and practical support.", "#4e7c9e")}
      <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        {resourceCard({ Icon: MapPin, tint: "#e7eefb", color: "#4e7c9e", eyebrow: "24/7 housing advice", title: "Link2home", phone: "1800 152 152", href: "https://www.nsw.gov.au/housing-and-construction/housing-support/homelessness", children: "NSW’s statewide homelessness information and referral line for people needing emergency accommodation or housing support." })}
        {resourceCard({ Icon: MapPin, image: "/community/salvation-army-shield.jpg", imageAlt: "The Salvation Army shield", tint: "#fff0f0", color: "#c6283b", eyebrow: "Find local support", title: "The Salvation Army", href: "https://www.salvationarmy.org.au/find-us/", phone: "13 72 58", children: "Find local Salvation Army services and practical support. Their Australian services include assistance delivered with dignity and without discrimination." })}
        {resourceCard({ Icon: ShoppingBag, tint: "#f3ecd6", color: "#a47c1f", eyebrow: "Everyday essentials", title: "Ask Izzy — essentials search", href: "https://askizzy.org.au/", children: "Search for nearby services offering clothing, bedding, toiletries, showers, and other essentials." })}
      </div>

      {sectionLabel("resources-money", FileText, "Legal, money and bills", "Free legal information, income support, concessions, and help with household costs.", "#6d55b0")}
      <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        {resourceCard({ Icon: FileText, tint: "#efeaf5", color: "#6d55b0", eyebrow: "Free legal help", title: "LawAccess NSW", href: "https://www.lawaccess.nsw.gov.au/", phone: "1300 888 529", children: "Free legal information, referrals, and assistance for people in New South Wales." })}
        {resourceCard({ Icon: DollarSign, tint: "#e9f5ee", color: T.greenDk, eyebrow: "Income and concessions", title: "Services Australia", href: "https://www.servicesaustralia.gov.au/phone-us?context=64107", phone: "131 202", children: "Centrelink’s multilingual phone service can help people access information in languages other than English." })}
        {resourceCard({ Icon: DollarSign, tint: "#fff4db", color: "#9a7419", eyebrow: "Bills and household costs", title: "Good Shepherd NILS and NSW energy help", href: "https://goodshep.org.au/services/nils/", children: "Good Shepherd NILS offers no-interest loans for eligible essential needs. For energy-bill support and payment difficulties, contact your retailer or the Energy and Water Ombudsman NSW." })}
      </div>

      {sectionLabel("resources-recovery", Shield, "Addiction recovery", "Detox, treatment, counselling, aftercare, and the next step after rehab or custody.", T.blueDk)}
      <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        {resourceCard({ Icon: Shield, tint: "#e7eefb", color: T.blueDk, eyebrow: "Western Sydney public services", title: "Drug and Alcohol Health Services", href: "https://www.nsw.gov.au/departments-and-agencies/wslhd/services/drug-alcohol", phone: "02 8860 2565", children: "Western Sydney services include detoxification treatment, opioid treatment, counselling, outpatient and inpatient pathways, and specialist support. Self-referral is accepted and interpreter support is available." })}
        {resourceCard({ Icon: Shield, image: "/community/pill-testing-australia.jpg", imageAlt: "Pill Testing Australia logo", tint: "#fff7d6", color: "#8c6d00", eyebrow: "Drug checking and harm reduction", title: "Pill Testing Australia", href: "https://www.facebook.com/share/1AFvNyo2MR/", children: "Shares drug-checking information, public health education, and practical harm-reduction guidance to help people make more informed decisions and reduce risk around drug use.", actionLabel: "Open Facebook page" })}
        {resourceCard({ Icon: Shield, tint: "#e7f4ed", color: T.greenDk, eyebrow: "Western Sydney · harm reduction", title: "Needle exchange & safer using support", onClick: onOpenNeedleExchange, children: "Free, confidential needle and syringe program locations, naloxone and safer-using information for Western Sydney, South Western Sydney and Penrith.", actionLabel: "Open local NSP guide" })}
        {resourceCard({ Icon: Heart, tint: "#f4e3d9", color: "#b56739", eyebrow: "Recovery support", title: "Odyssey House NSW", href: "https://odysseyhouse.com.au/", phone: "1800 397 739", children: "Alcohol and other drug support, including referral guidance for people looking for a recovery pathway." })}
      </div>

      {sectionLabel("resources-community", Users, "Community and connection", "Places to find belonging, practical support, and people who understand.", T.greenDk)}
      <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        {resourceCard({ Icon: MessageCircle, tint: "#e8f0fb", color: T.blueDk, eyebrow: "Community group", title: "Resilience Hub group", href: "https://www.facebook.com/share/g/1Edkyyez1t/", children: "Join the Resilience Hub Facebook group for conversation, encouragement, and connection with the wider community." })}
        {resourceCard({ Icon: BookOpen, image: "/community/resilience-hub-logo.jpg", imageAlt: "The Resilience Hub logo", tint: "#e9f5ee", color: T.greenDk, eyebrow: "The Resilience Hub", title: "The Resilience Hub website", href: "https://resiliencehubnsw.com.au", children: "Meet the team, learn more about the Hub, and find ways to stay connected beyond the app." })}
        {resourceCard({ Icon: Heart, image: "/community/formal-project-bloom-logo.webp", imageAlt: "Formal Project Bloom logo", tint: "#fbe8ef", color: "#a64f78", eyebrow: "Macarthur community support", title: "Formal Project Bloom", href: "https://theformalprojectbloom.org.au/", children: "Practical support for local people and families, including free formal wear for students, workwear for job seekers, care packages, meals, school supplies, and help for people escaping domestic violence." })}
        {resourceCard({ Icon: Users, image: "/community/mr-perfect.png", imageAlt: "Mr Perfect logo", tint: "#f1f1f1", color: "#4a4a4a", eyebrow: "Men’s mental health and connection", title: "Mr Perfect", href: "https://mrperfect.org.au/", children: "A community organisation connecting men across Australia through relaxed, free BBQs and honest conversations about life. Mr Perfect also shares men’s health resources and community connections." })}
        {resourceCard({ Icon: MessageCircle, image: "/community/spoke-to-a-bloke.jpg", imageAlt: "Spoke to a Bloke logo", tint: "#eef1f4", color: "#3c4f63", eyebrow: "Men’s peer connection", title: "Spoke to a Bloke", href: "https://www.facebook.com/share/1DzUPed6yv/?mibextid=wwXIfr", children: "A Facebook community for blokes to connect, talk openly, and support one another through the ups and downs of life.", actionLabel: "Open Facebook page" })}
        {resourceCard({ Icon: Users, image: "/community/salvation-army-shield.jpg", imageAlt: "The Salvation Army shield", tint: "#fff0f0", color: "#b6263a", eyebrow: "Villawood community", title: "Urana St Community Centre", href: "https://www.facebook.com/Uranastreet/", children: "Local community information, updates, and ways to connect through the Villawood Salvos." })}
        {resourceCard({ Icon: Shield, tint: "#fff2e4", color: "#b56e35", eyebrow: "Addiction recovery support", title: "Link Foundation", href: "https://linkfoundationaod.org.au/", children: "Free counselling and recovery support for people and families affected by alcohol and other drug use." })}
        {resourceCard({ Icon: Users, tint: "#e8f5ec", color: T.greenDk, eyebrow: "Community connection · Bonnyrigg", title: "South West Sydney Men’s Shed", onClick: onOpenMensShed, children: "Mateship, practical skills, and a welcoming place to connect. Open the listing for location and current fees.", actionLabel: "Open Men’s Shed information" })}
        {resourceCard({ Icon: Users, image: "/community/rebuilt-mens-group.jpg", imageAlt: "Rebuilt Men’s Group — Good men, real conversations, genuine growth", tint: "#fff0d4", color: "#9a641b", eyebrow: "Community connection · Ed.Square", title: "Rebuilt Men’s Group", href: "https://www.facebook.com/events/edsquare-town-centre/rebuilt-mens-group/1035497656177606/", children: "A judgement-free men’s group for real conversations, accountability, personal growth, and brotherhood. The next gathering is Wednesday 7 October at 6pm at Max Brenner, Ed.Square.", actionLabel: "Open the Facebook event" })}
        {resourceCard({ Icon: MessageCircle, tint: "#fffaf0", color: "#336f52", eyebrow: "Safe conversation", title: "The Men’s Table", href: "https://www.themenstable.org", children: "A place for men to share honestly, listen, and build meaningful connection." })}
        {resourceCard({ Icon: Heart, image: "/community/fairfield-city-leisure-centres-logo.png", imageAlt: "Fairfield City Leisure Centres logo", tint: "#e8f0fb", color: "#197aa8", eyebrow: "Local health and wellbeing", title: "Fairfield Leisure Centre", href: "https://www.fairfieldcityleisurecentres.com.au/", children: "Affordable local options including gym, group fitness, pools, Learn to Swim, and Aquatopia across Fairfield City." })}
      </div>

      {sectionLabel("resources-family", Users, "Family, children and youth", "Support for family safety, young people, carers, and children.", "#b56739")}
      <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        {resourceCard({ Icon: Heart, image: "/community/lumina-project.png", imageAlt: "The Lumina Project logo", tint: "#e3f0ed", color: "#17656b", eyebrow: "Bereavement and workplace support", title: "The Lumina Project", href: "https://theluminaproject.org.au/index.html", children: "No parent should have to choose between grieving their child and keeping their job." })}
        {resourceCard({ Icon: Shield, tint: "#f4e3d9", color: "#b56739", eyebrow: "Family and domestic violence", title: "1800RESPECT", href: "https://www.1800respect.org.au/", phone: "1800 737 732", children: "National counselling, information, and support for people affected by domestic, family, or sexual violence." })}
        {resourceCard({ Icon: Users, tint: "#e8f0fb", color: T.blueDk, eyebrow: "For young people", title: "Kids Helpline", href: "https://kidshelpline.com.au/", phone: "1800 55 1800", children: "Free, private counselling and support for children and young people up to age 25." })}
      </div>

      {sectionLabel("resources-health", Heart, "Health and wellbeing", "Low-cost health pathways, mental wellbeing support, and help finding the right service.", "#c56e68")}
      <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        {resourceCard({ Icon: Heart, tint: "#fbe1e1", color: "#c56e68", eyebrow: "Mental wellbeing", title: "Beyond Blue", href: "https://www.beyondblue.org.au/get-support", phone: "1300 22 4636", children: "Information, counselling, and support for anxiety, depression, and suicide prevention." })}
        {resourceCard({ Icon: Heart, image: "/community/awareness-services.jpg", imageAlt: "Awareness Services logo", tint: "#e5f4fb", color: "#087fb5", eyebrow: "Holistic wellbeing", title: "Awareness Services", href: "https://awareness-services.com/", children: "General information, reflection prompts, and resources supporting mental, financial, and physical wellbeing. Visit the website to explore Awareness Services and its available pathways." })}
        {resourceCard({ Icon: Search, tint: "#e9f5ee", color: T.greenDk, eyebrow: "Find local help", title: "Ask Izzy — health and support search", href: "https://askizzy.org.au/", children: "Search for health, counselling, medical, and community services near your location." })}
      </div>

      {sectionLabel("resources-safety", LifeBuoy, "Stay safe", "Practical safety information and in-app support when you need it.", "#a47c1f")}
      <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        {resourceCard({ Icon: LifeBuoy, tint: "#f3ecd6", color: "#a47c1f", eyebrow: "The Resilience Hub", title: "Overdose safety & recovery support", onClick: onOpenSafety, children: "Substance safety, overdose information, and support lines. Open the in-app safety guide whenever you need it.", actionLabel: "Open in-app safety guide" })}
      </div>
      {hasSearch && !matchedAny && <div role="status" style={{ margin: "20px 0 4px", padding: "18px 15px", borderRadius: 17, background: "#fffaf0", border: "1px solid #eadfbd", color: T.ink, textAlign: "center", lineHeight: 1.5 }}><div style={{ fontWeight: 800 }}>No exact matches yet</div><div style={{ color: T.sub, fontSize: 13, marginTop: 4 }}>Try a broader word such as <strong>support</strong>, <strong>health</strong>, <strong>housing</strong>, or <strong>community</strong>.</div></div>}
      <div style={{ margin: "18px 2px 0", fontSize: 11.5, color: T.sub, lineHeight: 1.5 }}>Please check each organisation’s current hours, eligibility, fees, and availability before travelling. If there is immediate danger, call <a href="tel:000" style={{ color: T.greenDk, fontWeight: 800 }}>000</a>.</div>
      <Disclaimer />
    </>
  );
}

function CampfirePage({ onBack, campfireAccess = "", voiceOn = false, speechLang = "en-AU" }) {
  const campfireRexWelcome = spokenIntro("campfire", "Hi, I’m Rex. Before you enter, here are the ways you can use the Campfire: you can simply watch and listen without joining in, join the text chat, or use voice chat when you feel ready. There is also an in-app video chat feature if you’d like to connect face to face — you choose who to talk with, and they need to accept. One gentle reminder: your current Campfire access is linked to your selection. If you chose Not sure yet, you can set your permanent choice in your profile at any time; once a private space is selected, that access is locked to protect everyone’s privacy. Take your time — you’re welcome to come and go as you need.", speechLang);
  const { speak: speakCampfireRex, stop: stopCampfireRex, speaking: campfireRexSpeaking, prefetch: prefetchCampfireRex } = useVoice(voiceOn);
  useEffect(() => {
    if (!voiceOn || !__autoIntroVoiceOn) return undefined;
    prefetchCampfireRex(campfireRexWelcome, CHARS.rex);
    const timer = setTimeout(() => speakCampfireRex(campfireRexWelcome, CHARS.rex), 70);
    return () => { clearTimeout(timer); stopCampfireRex(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [voiceOn, speechLang, campfireRexWelcome]);
  const access = String(campfireAccess || "");
  const normalizedAccess = access.trim().toLowerCase();
  const allowedFire = access === "0" || normalizedAccess === "mens" || normalizedAccess === "men" || access.startsWith("Men’s") || access.startsWith("Men's") ? "mens"
    : access === "1" || normalizedAccess === "ladies" || normalizedAccess === "ladies'" || normalizedAccess === "women" || access.startsWith("Ladies’") || access.startsWith("Ladies'") ? "ladies" : null;
  const enterCampfire = () => {
    try { sessionStorage.setItem("rh_campfire_access", allowedFire || ""); } catch {}
    window.location.href = `/campfire.html?v=20260928-voice-retry1&space=${encodeURIComponent(allowedFire || "")}`;
  };
  return <>
    <Brand right={<BackBtn onBack={onBack} />} />
    <div style={{ background: "radial-gradient(circle at 50% 0%, #604022 0%, #2a1a10 48%, #140d09 100%)", color: "#e9d9c0", borderRadius: 25, padding: "24px 18px 22px", marginTop: 7, boxShadow: "0 14px 30px rgba(42,26,16,0.24)", position: "relative", overflow: "hidden" }}>
      <div style={{ position: "absolute", width: 190, height: 190, borderRadius: "50%", right: -72, top: -82, background: "rgba(232,112,58,0.13)" }} />
      <div style={{ position: "relative", display: "flex", alignItems: "center", gap: 8, color: "#f0a16b", fontSize: 11, fontWeight: 900, letterSpacing: 1, textTransform: "uppercase" }}><Flame size={17} /> A place to sit with it</div>
      <h1 style={{ position: "relative", margin: "10px 0 9px", fontFamily: "Georgia, serif", fontWeight: 500, fontSize: 30, lineHeight: 1.1, color: "#f4e6d1" }}>The Virtual Campfire</h1>
      <p style={{ position: "relative", margin: 0, color: "#c8b79d", fontSize: 14, lineHeight: 1.58 }}>A quiet, anonymous place for men to connect, talk straight, listen, or simply sit near other people when the day feels too heavy.</p>
    </div>
    <section aria-labelledby="campfire-rex-welcome" style={{ display: "flex", alignItems: "flex-start", gap: 12, marginTop: 12, padding: 14, borderRadius: 20, background: "linear-gradient(135deg, #e8f7f3 0%, #ffffff 58%, #fff4e5 100%)", border: "1px solid rgba(47,128,124,0.22)", boxShadow: T.soft }}>
      <Portrait src={CHARS.rex.img} name="Rex" size={58} speaking={campfireRexSpeaking} tint={CHARS.rex.tint} />
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 7 }}><span style={{ fontSize: 10, fontWeight: 900, letterSpacing: 0.9, textTransform: "uppercase", color: "#28736f" }}>Rex · A quick guide</span>{campfireRexSpeaking && <span aria-live="polite" style={{ fontSize: 10.5, color: "#28736f" }}>Speaking…</span>}</div>
        <h2 id="campfire-rex-welcome" style={{ margin: "4px 0 5px", color: T.greenDk, fontSize: 16, lineHeight: 1.2 }}>Hi, I’m Rex — before you enter</h2>
        <p style={{ margin: 0, color: T.ink, fontSize: 13, lineHeight: 1.48 }}>Choose how you want to take part: you can simply watch, join the text chat, use voice chat, or connect through the in-app video chat feature. For video chat, choose someone to talk with and they’ll need to accept.</p>
        <p style={{ margin: "8px 0 0", color: T.ink, fontSize: 13, lineHeight: 1.48 }}>Just a gentle reminder: your current Campfire access is linked to your selection. If you chose Not sure yet, you can set your permanent choice in your profile at any time; once a private space is selected, that access is locked to protect everyone’s privacy.</p>
        <button type="button" onClick={() => speakCampfireRex(campfireRexWelcome, CHARS.rex)} aria-label="Hear Rex explain the Campfire again" style={{ display: "inline-flex", alignItems: "center", gap: 6, marginTop: 10, border: "1px solid rgba(47,128,124,0.28)", borderRadius: 999, padding: "8px 11px", background: "rgba(255,255,255,0.78)", color: "#28736f", fontSize: 11.5, fontWeight: 800, cursor: "pointer" }}><Volume2 size={14} aria-hidden="true" /> Hear Rex explain the Campfire again</button>
      </div>
    </section>
    <div style={{ marginTop: 14, background: "linear-gradient(135deg, #fff8ee 0%, #fff 75%)", border: "1px solid #ead8c7", borderRadius: 20, padding: 16, boxShadow: T.soft }}>
      <div style={{ color: "#a9511f", fontSize: 10, fontWeight: 900, letterSpacing: 0.9, textTransform: "uppercase" }}>Why it’s here</div>
      <h2 style={{ margin: "5px 0 8px", fontSize: 20, color: T.ink }}>Men’s mental health needs somewhere real to land.</h2>
      <p style={{ margin: 0, color: T.sub, fontSize: 13.5, lineHeight: 1.58 }}>Isolation can make a hard day feel impossible. The Campfire is designed to make connection easier: no fixing, no advice, no pressure to perform, and no requirement to speak. You can use a nickname or stay anonymous, choose an avatar or no image, and leave whenever you need.</p>
    </div>
    <div style={{ margin: "20px 0 10px", fontSize: 20, fontWeight: 900, color: T.greenDk }}>What to expect</div>
    <div style={{ display: "flex", flexDirection: "column", gap: 9 }}>
      {["Sit quietly or talk straight — both are welcome.", "Men’s Fire is built for blokes, with a Ladies’ Fire and Common Fire also available.", "Use voice or text, at your own pace. No real name is needed.", "The Campfire is peer connection, not counselling or emergency care.", "If someone is in immediate danger, call Triple Zero (000) or use the Hub’s crisis support options."] .map((item, index) => <div key={item} style={{ display: "flex", gap: 10, alignItems: "flex-start", background: index === 4 ? "#fff0f0" : "#fff", border: `1px solid ${index === 4 ? "#f0d1d1" : T.line}`, borderRadius: 15, padding: "11px 12px", color: index === 4 ? "#a53f42" : T.sub, fontSize: 13, lineHeight: 1.45 }}><span style={{ color: index === 4 ? "#c94f4f" : "#a9511f", fontWeight: 900 }}>{index === 4 ? "!" : "•"}</span><span>{item}</span></div>)}
    </div>
    <button onClick={enterCampfire} style={{ width: "100%", display: "flex", alignItems: "center", justifyContent: "center", gap: 9, marginTop: 18, padding: "14px 18px", border: 0, borderRadius: 999, background: "linear-gradient(135deg, #e8703a, #a9511f)", color: "#fff8ed", fontWeight: 900, cursor: "pointer", boxShadow: "0 9px 18px rgba(169,81,31,0.22)" }}><Flame size={19} /> {allowedFire ? "Enter your Campfire space" : "Check my Campfire access"} <ChevronRight size={16} /></button>
    <p style={{ margin: "11px 4px 0", color: T.sub, fontSize: 11.5, lineHeight: 1.45, textAlign: "center" }}>You can come and go as you please. The Campfire does not replace professional or emergency support.</p>
    <div style={{ height: 28 }} />
  </>;
}

function VirtualSupportPage({ onBack }) {
  const supportCard = ({ Icon, title, eyebrow, text, href, phone, color = "#2f807c", tint = "#e8f4f3" }) => (
    <a href={href} target="_blank" rel="noopener noreferrer" style={{ display: "block", textDecoration: "none", color: T.ink, background: `linear-gradient(135deg, ${tint} 0%, #fff 78%)`, border: `1px solid ${color}22`, borderRadius: 19, padding: 14, boxShadow: T.soft }}>
      <div style={{ display: "flex", alignItems: "flex-start", gap: 12 }}><div style={{ width: 44, height: 44, borderRadius: 14, background: `${color}18`, display: "grid", placeItems: "center", flexShrink: 0 }}><Icon size={22} color={color} /></div><div style={{ flex: 1 }}><div style={{ color, fontSize: 10, fontWeight: 900, letterSpacing: 0.9, textTransform: "uppercase" }}>{eyebrow}</div><div style={{ fontWeight: 800, fontSize: 16, marginTop: 3 }}>{title}</div><div style={{ fontSize: 13, color: T.sub, lineHeight: 1.48, marginTop: 5 }}>{text}</div>{phone && <div style={{ display: "inline-block", marginTop: 10, padding: "7px 10px", borderRadius: 999, background: "rgba(255,255,255,0.78)", fontSize: 11.5, fontWeight: 800 }}>Phone: {phone}</div>}</div><ExternalLink size={18} color={color} style={{ flexShrink: 0, marginTop: 12 }} /></div>
    </a>
  );
  return <>
    <Brand right={<BackBtn onBack={onBack} />} />
    <div style={{ background: "linear-gradient(145deg, #e4f4f2 0%, #fbfdf9 55%, #e9effb 100%)", border: "1px solid rgba(47,128,124,0.16)", borderRadius: 24, padding: "22px 18px 20px", marginTop: 7, boxShadow: T.soft, position: "relative", overflow: "hidden" }}>
      <div style={{ position: "absolute", width: 180, height: 180, borderRadius: "50%", right: -65, top: -85, background: "rgba(255,255,255,0.52)" }} />
      <div style={{ position: "relative", display: "flex", alignItems: "center", gap: 9, color: "#28736f", fontSize: 11, fontWeight: 900, letterSpacing: 1, textTransform: "uppercase" }}><Wifi size={16} /> Virtual support</div>
      <h1 style={{ position: "relative", margin: "9px 0 8px", fontSize: 28, lineHeight: 1.12, color: T.ink }}>From home, on your terms</h1>
      <p style={{ position: "relative", margin: 0, color: T.sub, fontSize: 13.5, lineHeight: 1.55 }}>Talk, connect, or get support from your couch. No travel needed, no pressure to explain everything at once — choose the kind of contact that feels manageable today.</p>
    </div>
    <div style={{ marginTop: 14, background: "#fff8f2", border: "1px solid #f0dfcf", borderRadius: 19, padding: 15 }}>
      <div style={{ color: "#a65f36", fontSize: 10, fontWeight: 900, letterSpacing: 0.9, textTransform: "uppercase" }}>Why this matters</div>
      <div style={{ fontWeight: 850, fontSize: 18, marginTop: 4 }}>Men deserve support before things reach breaking point.</div>
      <p style={{ margin: "8px 0 0", color: T.sub, fontSize: 13, lineHeight: 1.52 }}>Australian Bureau of Statistics data recorded 3,326 deaths by suicide in 2024 after preliminary revision. The age-standardised rate was 18.4 per 100,000 for males and 5.6 for females. These figures describe a national pattern, not any individual person’s risk, and recent figures may be revised as coronial information is updated.</p>
      <p style={{ margin: "9px 0 0", color: T.sub, fontSize: 11.5, lineHeight: 1.45 }}>Sources: <a href="https://www.abs.gov.au/statistics/health/causes-death/intentional-self-harm-suicide-deaths/latest-release" target="_blank" rel="noopener noreferrer" style={{ color: "#a65f36", fontWeight: 800 }}>Australian Bureau of Statistics</a> and <a href="https://www.aihw.gov.au/suicide-self-harm-monitoring/overview/summary" target="_blank" rel="noopener noreferrer" style={{ color: "#a65f36", fontWeight: 800 }}>AIHW</a>.</p>
    </div>
    <div style={{ margin: "22px 0 11px", fontSize: 20, fontWeight: 900, color: T.greenDk }}>Talk, connect, or reach out</div>
    <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      {supportCard({ Icon: Users, eyebrow: "Online men’s groups", title: "The Complete Men Foundation", href: "https://completemen.org.au/online-mens-groups", text: "Free weekly online men’s support circles via Zoom for men across Australia — a safe, judgement-free place to talk isolation, relationships, depression, and everyday life." })}
      {supportCard({ Icon: Wifi, eyebrow: "Online anxiety support", title: "WayAhead Men’s Online Anxiety Support Group", href: "https://wayahead.org.au", color: T.blueDk, tint: "#eaf0fb", text: "A NSW-based online group for men managing anxiety, stress, and overwhelm. Check the website for current meeting details." })}
      {supportCard({ Icon: Phone, eyebrow: "24/7 men’s counselling", title: "MensLine Australia", href: "https://mensline.org.au", phone: "1300 789 978", color: T.greenDk, tint: "#e7f5eb", text: "Free telephone and online counselling for men and families, including support with personal crisis, relationship breakdown, and emotional wellbeing." })}
    </div>
    <div style={{ marginTop: 18, background: "#fff0f0", border: "1px solid #f0d1d1", borderRadius: 19, padding: 15 }}>
      <div style={{ fontWeight: 850, fontSize: 16, color: "#a53f42" }}>If you feel unsafe right now</div>
      <p style={{ margin: "7px 0 10px", color: T.sub, fontSize: 13, lineHeight: 1.5 }}>Call <a href="tel:000" style={{ color: "#a53f42", fontWeight: 900 }}>000</a> if there is immediate danger. You can also call <a href="tel:131114" style={{ color: "#a53f42", fontWeight: 900 }}>Lifeline on 13 11 14</a>. If calling feels hard, move closer to another person and ask them to stay with you while you reach out.</p>
      <div style={{ fontSize: 11.5, color: T.sub, lineHeight: 1.45 }}>These services are independent organisations. Check their current availability directly. This page is support information, not a replacement for emergency or clinical care.</div>
    </div>
    <div style={{ height: 28 }} />
  </>;
}
function MensShedPage({ onBack }) {
  const [galleryOpen, setGalleryOpen] = useState(false);
  const signPhoto = "/mens-shed/south-west-sydney-mens-shed-sign.png";
  return (
    <>
      <Brand right={<BackBtn onBack={onBack} />} />
      <div style={{ background: "linear-gradient(145deg, #e7f5eb 0%, #fbfcf8 48%, #fff0d7 100%)", borderRadius: 24, overflow: "hidden", boxShadow: T.soft, marginTop: 8, border: "1px solid rgba(44,125,80,0.14)" }}>
        <div style={{ padding: "22px 18px 18px", position: "relative" }}>
          <div style={{ position: "absolute", right: -38, top: -44, width: 150, height: 150, borderRadius: "50%", background: "rgba(255,255,255,0.52)" }} />
          <div style={{ position: "relative" }}>
            <div style={{ display: "inline-flex", alignItems: "center", gap: 7, color: T.greenDk, fontSize: 11, fontWeight: 900, letterSpacing: 1, textTransform: "uppercase", marginBottom: 8 }}><Users size={15} /> Community connection</div>
            <h1 style={{ margin: 0, fontSize: 25, lineHeight: 1.12, color: T.ink }}>South West Sydney<br />Men’s Shed</h1>
            <p style={{ margin: "10px 0 0", color: T.sub, fontSize: 14, lineHeight: 1.5 }}>A friendly place to meet, learn new skills and establish new friendships in Bonnyrigg.</p>
          </div>
        </div>
        <div style={{ padding: "0 14px 14px" }}>
          <button onClick={() => setGalleryOpen(true)} aria-label="Enlarge South West Sydney Men’s Shed photo" style={{ width: "100%", padding: 0, border: "none", borderRadius: 18, overflow: "hidden", cursor: "zoom-in", background: "#174f36", display: "block" }}>
            <img src={signPhoto} alt="South West Sydney Men’s Shed sign" style={{ width: "100%", aspectRatio: "4 / 3", objectFit: "cover", display: "block" }} />
          </button>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, marginTop: 8, padding: "0 2px" }}>
            <span style={{ fontSize: 11.5, color: T.sub }}>Tap the photo to enlarge</span>
            <span style={{ fontSize: 11.5, color: T.greenDk, fontWeight: 800 }}>South West Sydney Men’s Shed Inc.</span>
          </div>
        </div>
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10, marginTop: 12 }}>
        <a href="tel:0287860040" style={{ textDecoration: "none", color: T.ink, background: "#fff", borderRadius: 17, padding: 13, boxShadow: T.soft, display: "flex", flexDirection: "column", gap: 7 }}><Phone size={19} color={T.greenDk} /><span style={{ fontWeight: 800, fontSize: 13.5 }}>Call the shed</span><span style={{ color: T.sub, fontSize: 12 }}>02 8786 0040</span></a>
        <a href="https://maps.google.com/?daddr=-33.8925139,150.8891497" target="_blank" rel="noopener noreferrer" style={{ textDecoration: "none", color: T.ink, background: "#fff", borderRadius: 17, padding: 13, boxShadow: T.soft, display: "flex", flexDirection: "column", gap: 7 }}><MapPin size={19} color="#c48755" /><span style={{ display: "inline-flex", alignItems: "center", gap: 5, fontWeight: 800, fontSize: 13.5 }}>Get directions <ExternalLink size={14} /></span><span style={{ color: T.sub, fontSize: 12 }}>Open in Maps</span></a>
      </div>

      <div style={{ background: T.card, borderRadius: 20, padding: 17, boxShadow: T.soft, marginTop: 12 }}>
        <SectionTitle>About the shed</SectionTitle>
        <p style={{ margin: "0 0 12px", fontSize: 14, lineHeight: 1.58, color: T.ink }}>South West Sydney Men’s Shed is a non-profit community space built around mateship, practical skills and support. Come along to connect with other men, learn something new, or simply spend time in a welcoming environment.</p>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 7 }}>{["Woodwork", "Metal work", "Electrical work", "Computing", "Community barbecues"].map((x) => <span key={x} style={{ background: "#edf7ef", color: T.greenDk, borderRadius: 999, padding: "7px 10px", fontSize: 11.5, fontWeight: 700 }}>{x}</span>)}</div>
      </div>

      <div style={{ background: "linear-gradient(135deg, #fffaf0, #fff 68%)", border: "1px solid #f0dfb1", borderRadius: 20, padding: 17, boxShadow: T.soft, marginTop: 12 }}>
        <SectionTitle>Plan your visit</SectionTitle>
        <div style={{ display: "flex", gap: 10, alignItems: "flex-start", marginBottom: 11 }}><Clock size={19} color="#b17a2e" style={{ flexShrink: 0, marginTop: 2 }} /><div><div style={{ fontWeight: 800, fontSize: 14 }}>Opening hours</div><div style={{ color: T.sub, fontSize: 13.5, lineHeight: 1.5 }}>Monday, Tuesday and Wednesday<br />8:30am – 12:00pm</div></div></div>
        <div style={{ display: "flex", gap: 10, alignItems: "flex-start", marginBottom: 11 }}><MapPin size={19} color="#b17a2e" style={{ flexShrink: 0, marginTop: 2 }} /><div><div style={{ fontWeight: 800, fontSize: 14 }}>Location</div><div style={{ color: T.sub, fontSize: 13.5, lineHeight: 1.5 }}>22 Hebblewhite Place<br />Bonnyrigg NSW 2177</div></div></div>
        <div style={{ display: "flex", gap: 10, alignItems: "flex-start" }}><DollarSign size={19} color="#b17a2e" style={{ flexShrink: 0, marginTop: 2 }} /><div><div style={{ fontWeight: 800, fontSize: 14 }}>Membership fees</div><div style={{ color: T.sub, fontSize: 13.5, lineHeight: 1.5 }}>Fees are not listed on the current directory page. Please contact Robert or the shed directly for current fees and joining details.</div></div></div>
      </div>

      <div style={{ background: T.card, borderRadius: 20, padding: 17, boxShadow: T.soft, marginTop: 12 }}>
        <SectionTitle>Connect with the shed</SectionTitle>
        <p style={{ margin: "0 0 12px", color: T.sub, fontSize: 13.5, lineHeight: 1.5 }}>The directory lists Robert Matysiak as the contact person. You can call the shed or visit their Facebook page before you come along.</p>
        <div style={{ display: "flex", flexDirection: "column", gap: 9 }}>
          <a href="tel:0287860040" style={{ display: "flex", alignItems: "center", gap: 10, textDecoration: "none", color: T.ink, background: "#eef7f0", borderRadius: 13, padding: "11px 12px", fontWeight: 750, fontSize: 13.5 }}><Phone size={17} color={T.greenDk} /> 02 8786 0040</a>
          <a href="https://www.facebook.com/swsmensshedbonnyrigg/" target="_blank" rel="noopener noreferrer" style={{ display: "flex", alignItems: "center", gap: 10, textDecoration: "none", color: T.ink, background: "#eef3fb", borderRadius: 13, padding: "11px 12px", fontWeight: 750, fontSize: 13.5 }}><ExternalLink size={17} color="#3b6fb6" /> Visit the South West Sydney Men’s Shed Facebook page</a>
          <a href="https://mensshed.org/sheds/south-west-sydney-mens-shed-inc/" target="_blank" rel="noopener noreferrer" style={{ display: "flex", alignItems: "center", gap: 10, textDecoration: "none", color: T.ink, background: "#f7f4ef", borderRadius: 13, padding: "11px 12px", fontWeight: 750, fontSize: 13.5 }}><ExternalLink size={17} color={T.sub} /> View the current directory listing</a>
        </div>
      </div>

      {galleryOpen && <div onClick={() => setGalleryOpen(false)} style={{ position: "fixed", inset: 0, zIndex: 160, background: "rgba(27,39,31,0.82)", display: "flex", alignItems: "center", justifyContent: "center", padding: 18, cursor: "zoom-out" }}><div onClick={(e) => e.stopPropagation()} style={{ width: "100%", maxWidth: 620, background: "#fff", borderRadius: 20, padding: 10, boxShadow: "0 20px 60px rgba(0,0,0,0.35)" }}><img src={signPhoto} alt="South West Sydney Men’s Shed sign enlarged" style={{ width: "100%", display: "block", borderRadius: 14 }} /><button onClick={() => setGalleryOpen(false)} style={{ width: "100%", marginTop: 9, padding: 11, border: "none", borderRadius: 12, background: T.green, color: "#fff", fontWeight: 800, cursor: "pointer" }}>Close photo</button></div></div>}
    </>
  );
}

function MensGroup({ onBack }) {
  return (
    <>
      <Brand right={<BackBtn onBack={onBack} />} />
      <div style={{ background: T.card, borderRadius: 20, overflow: "hidden", boxShadow: T.soft, marginTop: 8 }}>
        <img src="/mens_group.jpg" alt="Men's Group — Liverpool Area" style={{ width: "100%", display: "block" }} />
        <div style={{ padding: 18 }}>
          <div style={{ fontWeight: 800, fontSize: 18, marginBottom: 10 }}>💙 Men's Group — Liverpool Area</div>
          <p style={{ fontSize: 14, color: T.ink, lineHeight: 1.55, fontStyle: "italic", margin: "0 0 12px" }}>
            "A lot of men aren't lonely because they have no one around them. They're lonely because very few people actually know them."
          </p>
          <p style={{ fontSize: 14, color: T.ink, lineHeight: 1.55, margin: "0 0 14px" }}>
            That's why this group exists. No masks. No pretending we're fine. Just real men, real conversations, brotherhood, accountability, and growth.
          </p>
          <div style={{ fontSize: 13.5, color: T.sub, lineHeight: 1.8, marginBottom: 14 }}>
            <div>📅 First gathering: Wednesday, 2 September</div>
            <div>📍 Liverpool Area (exact location shared when you connect)</div>
            <div>👋 I'll be there too. — Juan</div>
          </div>
          <p style={{ fontSize: 14, color: T.ink, lineHeight: 1.5, margin: "0 0 16px" }}>
            Come be seen. Come be known. You don't have to carry it alone.
          </p>
          <Btn onClick={() => window.open("https://www.facebook.com/share/p/18g3cxQsVP/", "_blank", "noopener,noreferrer")}><span style={{ display: "inline-flex", alignItems: "center", gap: 7 }}>Visit to join <ExternalLink size={16} /></span></Btn>
        </div>
      </div>
    </>
  );
}

function JournalPinGate({ journalPinHash = null, onUnlock, onBack }) {
  const [pin, setPin] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const unlock = async () => {
    if (busy) return;
    if (!/^\d{4}$/.test(pin)) { setError("Enter your four-digit Journal PIN."); return; }
    setBusy(true); setError("");
    try {
      const saved = await sget(JOURNAL_PIN_STORAGE_KEY);
      const hash = await hashJournalPin(pin);
      const expected = saved?.hash || journalPinHash;
      if (!expected || hash !== expected) { setError("That PIN is not correct. Please try again."); return; }
      if (!saved?.hash && journalPinHash) await sset(JOURNAL_PIN_STORAGE_KEY, { hash: journalPinHash, question: "", createdAt: Date.now(), accountSynced: true });
      onUnlock();
    } catch (unlockError) { setError(unlockError?.message || "We couldn't unlock your Journal just now."); }
    finally { setBusy(false); }
  };
  return (
    <>
      <Brand right={<BackBtn onBack={onBack} />} />
      <div style={{ background: T.card, borderRadius: 20, padding: 24, boxShadow: T.soft, marginTop: 20, textAlign: "center" }}>
        <div style={{ width: 58, height: 58, borderRadius: "50%", background: "#eee9f8", display: "grid", placeItems: "center", margin: "0 auto 16px" }}>
          <Shield size={28} color="#7055a8" />
        </div>
        <div style={{ fontWeight: 800, fontSize: 19, marginBottom: 8 }}>Journal locked</div>
        <p style={{ fontSize: 14, color: T.sub, lineHeight: 1.55, margin: "0 0 18px" }}>
          Enter your four-digit PIN to open your private Journal on this device.
        </p>
        <input value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, "").slice(0, 4))} onKeyDown={(e) => { if (e.key === "Enter") unlock(); }}
          inputMode="numeric" autoComplete="current-password" type="password" maxLength={4} autoFocus placeholder="4-digit PIN" aria-label="Journal PIN"
          style={{ ...inputStyle, textAlign: "center", fontSize: 20, letterSpacing: 6, marginBottom: 10 }} />
        {error && <p style={{ fontSize: 12.5, color: "#c94f4f", margin: "0 0 12px" }}>{error}</p>}
        <Btn onClick={unlock} disabled={busy || pin.length !== 4} style={{ width: "100%" }}>{busy ? "Unlocking…" : "Unlock Journal"}</Btn>
        <p style={{ fontSize: 11.5, color: T.sub, lineHeight: 1.45, margin: "16px 0 0" }}>
          This privacy lock is protected on this device and, when you are signed in, follows your account to other devices. For safety, the PIN cannot be recovered if it is forgotten.
        </p>
      </div>
    </>
  );
}

function Journal({ profile, journal, saveJournal, voiceOn, onBack }) {
  const { speak, stop, speaking } = useVoice(voiceOn);
  const [tab, setTab] = useState("journal");
  const [text, setText] = useState("");
  const [editingId, setEditingId] = useState(null);
  const [reflecting, setReflecting] = useState(false);
  const [prompt, setPrompt] = useState("What's going on today? There's no right or wrong way to do this — just jot down whatever is on your mind.");
  const journalEntries = journal.filter((e) => e.kind !== "fleeting");
  const fleetingEntries = journal.filter((e) => e.kind === "fleeting");

  useEffect(() => { speak(prompt, CHARS.lila); return () => stop(); /* eslint-disable-next-line */ }, []);

  const save = (kind = "journal") => {
    const t = text.trim(); if (!t) return;
    if (editingId !== null) {
      saveJournal(journal.map((entry) => entry.id === editingId ? { ...entry, text: t, updatedAt: Date.now() } : entry));
      setText(""); setEditingId(null); return;
    }
    const entry = { id: Date.now(), ts: Date.now(), text: t, kind };
    saveJournal([entry, ...journal]); setText("");
  };
  const editEntry = (entry) => {
    setEditingId(entry.id); setText(entry.text || ""); setTab(entry.kind === "fleeting" ? "fleeting" : "journal");
    window.scrollTo({ top: 0, left: 0, behavior: "smooth" });
  };
  const cancelEdit = () => { setEditingId(null); setText(""); };

  const deleteEntry = (id) => {
    const entry = journal.find((item) => item.id === id);
    if (!entry || !window.confirm("Delete this journal entry? This cannot be undone.")) return;
    saveJournal(journal.filter((item) => item.id !== id));
  };

  const unpack = async () => {
    const t = text.trim(); if (!t) return;
    setReflecting(true);
    try {
      const out = await callModel({
        system: `${CHARS.lila.system}\nThe person is journaling. Read what they wrote and offer ONE short, warm reflection and ONE gentle question to help them go a little deeper. 2-3 sentences, no advice-dumping.`,
        messages: [{ role: "user", content: t }],
      });
      setPrompt(out); if (voiceOn && __autoReplyVoiceOn) speak(out, CHARS.lila);
    } catch { setPrompt("However you said it, thanks for putting it into words. What feels most true about it right now?"); }
    finally { setReflecting(false); }
  };

  const tabButton = (key, label, Icon) => <button onClick={() => { setTab(key); setText(""); setEditingId(null); }} aria-pressed={tab === key} style={{ flex: 1, border: tab === key ? `1.5px solid ${T.green}` : `1px solid ${T.line}`, borderRadius: 13, padding: "10px 7px", background: tab === key ? "#e6f5eb" : T.card, color: tab === key ? T.greenDk : T.sub, fontSize: 11.5, fontWeight: tab === key ? 800 : 600, cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center", gap: 5 }}><Icon size={14} />{label}</button>;
  const serviceCard = (label, sub, href, Icon, accent) => <a href={href} target={href.startsWith("http") ? "_blank" : undefined} rel={href.startsWith("http") ? "noopener noreferrer" : undefined} style={{ display: "flex", alignItems: "center", gap: 11, background: T.card, borderRadius: 16, padding: 13, boxShadow: T.soft, textDecoration: "none", color: T.ink, borderLeft: `4px solid ${accent}` }}><div style={{ width: 38, height: 38, borderRadius: 12, background: `${accent}18`, display: "grid", placeItems: "center", flexShrink: 0 }}><Icon size={19} color={accent} /></div><div style={{ flex: 1 }}><div style={{ fontWeight: 800, fontSize: 14 }}>{label}</div><div style={{ fontSize: 12.5, color: T.sub, lineHeight: 1.4 }}>{sub}</div></div><ExternalLink size={16} color={accent} /></a>;

  return (
    <>
      <Brand right={<BackBtn onBack={onBack} />} />
      <div style={{ background: "linear-gradient(135deg, #eee9f8, #f8fbf8 72%)", borderRadius: 20, padding: "15px 16px", boxShadow: T.soft, marginTop: 5 }}><div style={{ display: "flex", alignItems: "center", gap: 8, fontWeight: 800, color: T.ink }}><Shield size={18} color="#7055a8" /> Private space</div><div style={{ fontSize: 12.5, color: T.sub, lineHeight: 1.45, marginTop: 4 }}>Your notes stay behind your Journal PIN. Choose the kind of space you need today.</div></div>
      <div style={{ display: "flex", gap: 7, marginTop: 13 }}>{tabButton("journal", "Journal", BookOpen)}{tabButton("fleeting", "Fleeting thoughts", Sparkles)}{tabButton("services", "Safety First", LifeBuoy)}</div>

      {tab !== "services" && <div style={{ display: "flex", gap: 12, alignItems: "center", marginTop: 15 }}><div style={{ width: 76, flexShrink: 0 }}><Portrait src={IMG.lila} name="Lila" size={76} speaking={speaking} tint={CHARS.lila.tint} /></div><div style={{ background: T.card, borderRadius: 18, padding: "13px 15px", boxShadow: T.soft, fontSize: 14.5, lineHeight: 1.45 }}>{reflecting ? "Reading that back…" : tab === "fleeting" ? "A thought does not have to become a whole story. Get it down before it disappears." : prompt}</div></div>}

      {tab === "journal" && <><div style={{ marginTop: 16 }}><textarea value={text} onChange={(e) => setText(e.target.value)} rows={6} placeholder="Tap the mic to speak, or type here…" style={{ ...inputStyle, resize: "none", minHeight: 150 }} /><div style={{ display: "flex", alignItems: "center", gap: 12, marginTop: 12 }}><HoldToTalk onText={(t) => setText((p) => (p ? p + " " : "") + t)} /><div style={{ flex: 1, display: "flex", gap: 8 }}>{editingId !== null && <Btn kind="outline" onClick={cancelEdit} style={{ flex: 1 }}>Cancel</Btn>}<Btn kind="outline" onClick={unpack} disabled={!text.trim() || reflecting || editingId !== null} style={{ flex: 1 }}>Help me unpack</Btn><Btn onClick={() => save("journal")} disabled={!text.trim()} style={{ flex: 1 }}>{editingId !== null ? "Save changes" : "Save entry"}</Btn></div></div></div><EntryList title="Past entries" entries={journalEntries} onEdit={editEntry} onDelete={deleteEntry} /></>}
      {tab === "fleeting" && <><div style={{ marginTop: 16 }}><textarea value={text} onChange={(e) => setText(e.target.value)} rows={4} placeholder="A thought, reminder, feeling, or idea…" style={{ ...inputStyle, resize: "none", minHeight: 110 }} /><div style={{ display: "flex", alignItems: "center", gap: 12, marginTop: 12 }}><HoldToTalk onText={(t) => setText((p) => (p ? p + " " : "") + t)} /><div style={{ flex: 1, display: "flex", gap: 8 }}>{editingId !== null && <Btn kind="outline" onClick={cancelEdit} style={{ flex: 1 }}>Cancel</Btn>}<Btn onClick={() => save("fleeting")} disabled={!text.trim()} style={{ flex: 1 }}>{editingId !== null ? "Save changes" : "Save fleeting thought"}</Btn></div></div></div><EntryList title="Recent fleeting thoughts" entries={fleetingEntries} onEdit={editEntry} onDelete={deleteEntry} /></>}
      {tab === "services" && <><div style={{ background: "#fff4f1", border: "1px solid #f0d4cd", borderRadius: 16, padding: 13, marginTop: 15, color: T.ink, fontSize: 13, lineHeight: 1.5 }}><strong>If you are in immediate danger, call Triple Zero.</strong> These links and numbers are here for quick access. You can tap a phone number to call or open a service website for more options.</div><SectionTitle>Emergency</SectionTitle><div style={{ display: "flex", flexDirection: "column", gap: 9 }}><a href="tel:000" style={{ display: "flex", alignItems: "center", gap: 11, background: "#c94f4f", color: "#fff", borderRadius: 16, padding: 14, textDecoration: "none", boxShadow: T.soft }}><Phone size={22} /><div><div style={{ fontWeight: 800, fontSize: 16 }}>Triple Zero — 000</div><div style={{ fontSize: 12.5, opacity: 0.9 }}>Police, ambulance or fire</div></div></a></div><SectionTitle>Essential support</SectionTitle><div style={{ display: "flex", flexDirection: "column", gap: 9 }}>{serviceCard("Lifeline", "13 11 14 · 24/7 crisis support", "tel:131114", Phone, "#c94f4f")}{serviceCard("Beyond Blue", "1300 22 4636 · mental health support", "tel:1300224636", Phone, "#3f6faf")}{serviceCard("Suicide Call Back Service", "1300 659 467 · phone and online counselling", "tel:1300659467", Phone, "#7055a8")}{serviceCard("MensLine Australia", "1300 78 99 78 · support for men and families", "tel:1300789978", Phone, "#2e8578")}{serviceCard("1800RESPECT", "1800 737 732 · domestic, family and sexual violence support", "tel:1800737732", Phone, "#b56739")}{serviceCard("Healthdirect", "1800 022 222 · health advice from a registered nurse", "tel:1800022222", Phone, "#4e7c9e")}{serviceCard("Lifeline online chat", "Open Lifeline’s online support options", "https://www.lifeline.org.au/crisis-chat/", ExternalLink, "#c94f4f")}</div></>}
      {tab !== "services" && <Disclaimer />}
      {tab === "services" && <Disclaimer />}
    </>
  );
}

function EntryList({ title, entries, onEdit, onDelete }) {
  if (!entries.length) return <div style={{ background: T.card, borderRadius: 16, padding: 15, boxShadow: T.soft, marginTop: 18, color: T.sub, fontSize: 13.5 }}>Nothing here yet. It is okay to start small.</div>;
  return <><SectionTitle>{title}</SectionTitle><div style={{ display: "flex", flexDirection: "column", gap: 10 }}>{entries.map((e) => <div key={e.id} data-rh-no-localize style={{ background: T.card, borderRadius: 16, padding: 14, boxShadow: T.soft }}><div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 6 }}><div style={{ flex: 1, fontSize: 11.5, color: T.sub }}>{new Date(e.ts).toLocaleString("en-AU")}{e.updatedAt && <span> · edited</span>}</div>{onEdit && <button type="button" onClick={() => onEdit(e)} aria-label={`Edit journal entry from ${new Date(e.ts).toLocaleString("en-AU")}`} title="Edit entry" style={{ display: "inline-grid", placeItems: "center", width: 32, height: 32, border: `1px solid ${T.line}`, borderRadius: 10, background: "#f4faf5", color: T.greenDk, cursor: "pointer" }}><Pencil size={15} aria-hidden="true" /></button>}{onDelete && <button type="button" onClick={() => onDelete(e.id)} aria-label={`Delete journal entry from ${new Date(e.ts).toLocaleString("en-AU")}`} title="Delete entry" style={{ display: "inline-grid", placeItems: "center", width: 32, height: 32, border: "1px solid #e4caca", borderRadius: 10, background: "#fff7f7", color: "#a74444", cursor: "pointer" }}><Trash2 size={15} aria-hidden="true" /></button>}</div><div style={{ fontSize: 14.5, lineHeight: 1.5, whiteSpace: "pre-wrap" }}>{e.text}</div></div>)}</div></>;
}
