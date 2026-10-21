import { useState, useEffect, useRef } from "react";
import { SPINE_AI_PROXY_URL, SPINE_AI_READY, SLACK_NOTIFY_URL, INTRANET_URL } from "./lib/config";
import { listEmployees, updateMyTeam } from "./data/repositories";
import { extractPdfText, parseAnniversaries } from "./lib/pdfImport";

// ── App configuration (module scope — accessible to all components) ──────────
// Spine contract: Anthropic key never in browser — all AI routes through the proxy.
// SPINE_AI_PROXY_URL / SPINE_AI_READY / SLACK_NOTIFY_URL / INTRANET_URL are env-driven
// (see src/lib/config.ts), so no secrets or environment URLs are hardcoded here.
// HubSpot — not wired up in this integration (no key set here); every call site already
// checks HUBSPOT_API_KEY first and falls back to a preview/no-op, same as the AI/Slack
// features above. HUBSPOT_PORTAL_ID (the other half of the original pair) was genuinely
// unused — confirmed by grep — so only this one stays.
const HUBSPOT_API_KEY = "";  // private app token

// ── Global styles ─────────────────────────────────────────────────────────────
const GLOBAL_CSS = `
  @import url('https://fonts.googleapis.com/css2?family=Poppins:wght@400;500;600;700;800;900&display=swap');
  @font-face {
    font-family: 'Monument Extended';
    src: url('https://use.typekit.net/monument-extended.css');
    font-weight: 800 900;
    font-style: normal;
  }
  * { box-sizing: border-box; }
  body { margin: 0; }
  .vv-headline {
    font-family: 'Monument Extended', 'Poppins', sans-serif;
    font-weight: 800;
    letter-spacing: -0.02em;
  }
  @keyframes fall { 0% { transform: translateY(0) rotate(0deg); opacity: 1; } 100% { transform: translateY(100vh) rotate(360deg); opacity: 0; } }
  @keyframes slideIn { from { transform: translateX(100%); opacity: 0; } to { transform: translateX(0); opacity: 1; } }
  @keyframes fadeUp { from { opacity: 0; transform: translateY(12px); } to { opacity: 1; transform: translateY(0); } }
  @keyframes glow { 0%, 100% { box-shadow: 0 0 12px rgba(231,56,53,0.4); } 50% { box-shadow: 0 0 28px rgba(231,56,53,0.7), 0 0 48px rgba(231,56,53,0.2); } }
  @keyframes popIn { 0% { transform: scale(0.85); opacity: 0; } 70% { transform: scale(1.04); } 100% { transform: scale(1); opacity: 1; } }
  .vv-card { animation: fadeUp 0.3s ease both; transition: box-shadow 0.2s ease, transform 0.2s ease, border-color 0.2s ease; }
  .vv-card:hover { transform: translateY(-2px); box-shadow: 0 8px 32px rgba(0,0,0,0.09); }
  .vv-btn-primary { transition: filter 0.15s ease, transform 0.1s ease; }
  .vv-btn-primary:hover { filter: brightness(1.08); transform: translateY(-1px); }
  .vv-btn-primary:active { transform: translateY(0); }
  ::-webkit-scrollbar { width: 6px; height: 6px; }
  ::-webkit-scrollbar-track { background: transparent; }
  ::-webkit-scrollbar-thumb { background: rgba(0,0,0,0.15); border-radius: 3px; }
`;
function GlobalStyles() {
  useEffect(() => {
    const el = document.createElement("style");
    el.textContent = GLOBAL_CSS;
    document.head.appendChild(el);
    return () => document.head.removeChild(el);
  }, []);
  return null;
}

const B = {
  red: "#e73835",
  dark: "#24242d",
  teal: "#145365",
  white: "#ffffff",
  black: "#1B120B",
  redLight: "#ff6b69",
  redDark: "#c02b29",
  darkLight: "#32323e",
  cream: "#fdf8f4",
};

const THEMES = {
  default: {
    bg:"#fdf8f4", bgCard:"#ffffff", bgCardHover:"#fdf0ef", sidebar:"#24242d", sidebarDark:"#16161e",
    accent:"#e73835", accentSoft:"#ff6b68", accentBg:"rgba(231,56,53,0.07)",
    accentBorder:"rgba(231,56,53,0.22)", text:"#1B120B", textMuted:"#777",
    border:"#ebebeb", badgeBg:"#ffeeed",
    sidebarBorder:"rgba(255,255,255,0.07)", navActive:"rgba(255,255,255,0.1)",
    name:"Default", emoji:"🌋", dark:false,
  },
  pink: {
    bg:"#fff5fb", bgCard:"#fff0f8", bgCardHover:"#ffe4f4", sidebar:"#6b0043", sidebarDark:"#3d0026",
    accent:"#db2777", accentSoft:"#ec4899", accentBg:"rgba(219,39,119,0.07)",
    accentBorder:"rgba(219,39,119,0.22)", text:"#1B120B", textMuted:"#888",
    border:"#fce7f3", badgeBg:"#fce7f3",
    sidebarBorder:"rgba(255,255,255,0.1)", navActive:"rgba(255,255,255,0.12)",
    name:"Pink", emoji:"🌸", dark:false,
  },
  slack: {
    bg:"#f8f8fa", bgCard:"#ffffff", bgCardHover:"#f0eef8", sidebar:"#4A154B", sidebarDark:"#2d0a2e",
    accent:"#611f69", accentSoft:"#7c3aed", accentBg:"rgba(74,21,75,0.07)",
    accentBorder:"rgba(74,21,75,0.2)", text:"#1D1C1D", textMuted:"#616061",
    border:"#e8e8e8", badgeBg:"#ede9f5",
    sidebarBorder:"rgba(255,255,255,0.1)", navActive:"rgba(255,255,255,0.1)",
    name:"Slack", emoji:"💬", dark:false,
  },
  ocean: {
    bg:"#f0f6ff", bgCard:"#ffffff", bgCardHover:"#e4eeff", sidebar:"#0a3d6b", sidebarDark:"#061e38",
    accent:"#1264A3", accentSoft:"#2d9cf0", accentBg:"rgba(18,100,163,0.07)",
    accentBorder:"rgba(18,100,163,0.2)", text:"#1D1C1D", textMuted:"#616061",
    border:"#d4e4f7", badgeBg:"#dbeafe",
    sidebarBorder:"rgba(255,255,255,0.12)", navActive:"rgba(255,255,255,0.12)",
    name:"Ocean", emoji:"🌊", dark:false,
  },
  forest: {
    bg:"#f0faf4", bgCard:"#ffffff", bgCardHover:"#e4f5eb", sidebar:"#14532d", sidebarDark:"#0a2e18",
    accent:"#15803d", accentSoft:"#22c55e", accentBg:"rgba(21,128,61,0.07)",
    accentBorder:"rgba(21,128,61,0.2)", text:"#1D1C1D", textMuted:"#616061",
    border:"#d4ead9", badgeBg:"#dcfce7",
    sidebarBorder:"rgba(255,255,255,0.12)", navActive:"rgba(255,255,255,0.12)",
    name:"Forest", emoji:"🌿", dark:false,
  },
  midnight: {
    bg:"#13151a", bgCard:"#1c1f26", bgCardHover:"#252830", sidebar:"#0d0f14", sidebarDark:"#06080b",
    accent:"#f59e0b", accentSoft:"#fbbf24", accentBg:"rgba(245,158,11,0.1)",
    accentBorder:"rgba(245,158,11,0.25)", text:"#e2e4e9", textMuted:"#6b7280",
    border:"#2d3139", badgeBg:"rgba(245,158,11,0.13)",
    sidebarBorder:"rgba(255,255,255,0.05)", navActive:"rgba(245,158,11,0.12)",
    name:"Midnight", emoji:"🌙", dark:true,
  },
};

// Module-level theme ref — updated by main component each render
let T = THEMES.default;

const CORE_VALUES = [
  "Collaborative Communication",
  "Relentless Customer Success",
  "Courageous Attitude",
  "High Integrity",
  "Smart and Capable",
];

const BIRTHDAYS = {};

const ANNIVERSARIES = {};

const MILESTONE_CATEGORIES = [
  { emoji: "🏠", label: "New Home",        desc: "Bought or moved into a new home" },
  { emoji: "🎓", label: "Graduation",      desc: "Finished a degree, course, or certification" },
  { emoji: "👶", label: "New Baby",         desc: "Had or adopted a child" },
  { emoji: "💍", label: "Got Married",      desc: "Married or entered a civil union" },
  { emoji: "✈️", label: "Travel",           desc: "Went somewhere new or abroad" },
  { emoji: "💪", label: "Health Win",       desc: "A personal health or fitness milestone" },
  { emoji: "🎂", label: "Birthday",         desc: "A special birthday worth sharing" },
  { emoji: "🏆", label: "Personal Award",   desc: "Won or earned something outside of work" },
  { emoji: "📚", label: "Learning",         desc: "Finished a book, course, or personal goal" },
  { emoji: "🚀", label: "New Chapter",      desc: "A big life change or new beginning" },
  { emoji: "❤️", label: "Family Milestone", desc: "Something meaningful with family" },
  { emoji: "🌟", label: "Other",            desc: "Something else worth celebrating" },
];

// ── Employee roster ───────────────────────────────────────────────────────────
// SOURCE: Lava_Employees_Merged.js — hardcoded here for prototype only.
// SPINE MIGRATION: replace this array with a read from spine.roster_current.
// JOIN KEY: hubspot_contact_id is the universal business join key per the spine
// contract. In this prototype, IDs are placeholder UUIDs. In production, these
// come from the HubSpot mirror — never use name strings as join keys in the backend.
// UI: render e.name everywhere. Backend: use e.hubspot_contact_id for all joins.
//
// ID generation: deterministic from name for prototype stability.
const _toProtoId = (name) => {
  let h = 0;
  for (let i = 0; i < name.length; i++) h = Math.imul(31, h) + name.charCodeAt(i) | 0;
  const hex = Math.abs(h).toString(16).padStart(8, '0');
  return `proto-${hex}-0000-0000-0000-${hex}${hex.slice(0,4)}`;
};

// Roster is loaded from the database at runtime (registered users). Populated by
// the root component after sign-in; empty until then.
let EMPLOYEES = [];
// ^ Prototype: IDs are deterministic hashes of name.
// Production: these come from spine.roster_current where hubspot_contact_id
// is the real HubSpot contact ID — the universal join key per spine contract.
// All backend writes use e.hubspot_contact_id, never e.name.

// Lookup helpers — UI uses name, backend uses hubspot_contact_id
const getEmployeeById = (hubspot_contact_id) => EMPLOYEES.find(e => e.hubspot_contact_id === hubspot_contact_id);
const getEmployeeByName = (name) => EMPLOYEES.find(e => e.name === name);

// ── Role system ────────────────────────────────────────────────────────
// super_admin: Austin — full control, can approve/reject/delete anything
// admin: all Directors — can approve/reject nominations
// member: everyone else — can nominate, boost, comment
let ROLES = {};

function getRole(name) {
  return ROLES[name] || "member";
}

function canApprove(name) {
  const r = getRole(name);
  return r === "super_admin" || r === "admin";
}
// ──────────────────────────────────────────────────────────────────────

const SEED_ANNIVERSARIES = [];

const SEED_ERUPTIONS = [];

function getInitials(name) {
  return name.split(" ").slice(0, 2).map(n => n[0]).join("").toUpperCase();
}

function getAvatarColor(name) {
  const colors = [B.red, B.teal, "#7c3aed", "#0f766e", "#b45309", "#be185d"];
  let hash = 0;
  for (let i = 0; i < name.length; i++) hash = name.charCodeAt(i) + ((hash << 5) - hash);
  return colors[Math.abs(hash) % colors.length];
}

function timeAgo(iso) {
  const diff = Date.now() - new Date(iso).getTime();
  const m = Math.floor(diff / 60000);
  if (m < 1) return "just now";
  if (m < 60) return `${m}m ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h ago`;
  return `${Math.floor(h / 24)}d ago`;
}

function VolcanoIcon({ size = 32, erupting = false }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" fill="none" style={{ flexShrink: 0 }}>
      {erupting && (
        <>
          <ellipse cx="16" cy="6" rx="3" ry="4" fill={B.red} opacity="0.9">
            <animate attributeName="ry" values="4;6;4" dur="0.8s" repeatCount="indefinite" />
            <animate attributeName="opacity" values="0.9;0.5;0.9" dur="0.8s" repeatCount="indefinite" />
          </ellipse>
          <ellipse cx="11" cy="5" rx="2" ry="3" fill="#ff8c00" opacity="0.7">
            <animate attributeName="ry" values="3;5;3" dur="1s" repeatCount="indefinite" />
          </ellipse>
          <ellipse cx="21" cy="5" rx="2" ry="3" fill="#ff6b35" opacity="0.7">
            <animate attributeName="ry" values="3;4.5;3" dur="0.9s" repeatCount="indefinite" />
          </ellipse>
        </>
      )}
      <polygon points="16,10 8,28 24,28" fill={B.dark} />
      <polygon points="16,10 12,20 20,20" fill={B.red} />
      <ellipse cx="16" cy="10" rx="5" ry="2.5" fill={B.darkLight} />
    </svg>
  );
}

function EruptionParticles() {
  return (
    <div style={{ position: "fixed", top: 0, left: 0, width: "100%", height: "100%", pointerEvents: "none", zIndex: 9999 }}>
      {Array.from({ length: 20 }).map((_, i) => (
        <div key={i} style={{
          position: "absolute",
          left: `${Math.random() * 100}%`,
          top: "-10px",
          width: `${6 + Math.random() * 8}px`,
          height: `${6 + Math.random() * 8}px`,
          borderRadius: "50%",
          background: [B.red, "#ff6b35", "#ff8c00", B.redLight][Math.floor(Math.random() * 4)],
          animation: `fall ${1 + Math.random() * 1.5}s ease-in forwards`,
          animationDelay: `${Math.random() * 0.8}s`,
        }} />
      ))}
      <style>{`
        @keyframes fall {
          0% { transform: translateY(0) rotate(0deg); opacity: 1; }
          100% { transform: translateY(100vh) rotate(360deg); opacity: 0; }
        }
      `}</style>
    </div>
  );
}

function Avatar({ name, size = 40, photoUrl = null }) {
  const bg = getAvatarColor(name);
  if (photoUrl) {
    return (
      <img src={photoUrl} alt={name} style={{
        width: size, height: size, borderRadius: "50%",
        objectFit: "cover", flexShrink: 0,
        border: "2px solid rgba(255,255,255,0.15)",
      }} />
    );
  }
  return (
    <div style={{
      width: size, height: size, borderRadius: "50%",
      background: bg, display: "flex", alignItems: "center",
      justifyContent: "center", flexShrink: 0,
      fontSize: size * 0.35, fontWeight: 700,
      color: "#fff", fontFamily: "Poppins, sans-serif",
      letterSpacing: "0.02em",
    }}>
      {getInitials(name)}
    </div>
  );
}

function ValueBadge({ value }) {
  const valueColors = {
    "Collaborative Communication": { bg: "#e8f4fd", color: "#145365", border: "#a8d4e8" },
    "Relentless Customer Success": { bg: "#fdeaea", color: B.redDark, border: "#f5b8b8" },
    "Courageous Attitude": { bg: "#fff3e0", color: "#9c5a00", border: "#ffc966" },
    "High Integrity": { bg: "#e8f8f0", color: "#1a6b3c", border: "#94d4b4" },
    "Smart and Capable": { bg: "#f0eaff", color: "#5b21b6", border: "#c4a8f0" },
  };
  const c = valueColors[value] || { bg: "#f0f0f0", color: "#555", border: "#ccc" };
  return (
    <span style={{
      display: "inline-flex", alignItems: "center", gap: 4,
      padding: "3px 10px", borderRadius: 20,
      background: c.bg, color: c.color,
      border: `1px solid ${c.border}`,
      fontSize: 11, fontWeight: 600,
      fontFamily: "Poppins, sans-serif",
      letterSpacing: "0.02em",
      whiteSpace: "nowrap",
    }}>
      🔥 {value}
    </span>
  );
}

function CountryFlag({ country }) {
  return (
    <span style={{
      display: "inline-flex", alignItems: "center",
      padding: "2px 7px", borderRadius: 10,
      background: country === "PH" ? "#fff3e0" : "#e8f4fd",
      color: country === "PH" ? "#9c5a00" : "#145365",
      fontSize: 12, fontWeight: 600,
      fontFamily: "Poppins, sans-serif",
    }}>
      {country === "PH" ? "🇵🇭" : "🇺🇸"}
    </span>
  );
}

function TodayInLava({ eruptions, winPosts, onViewProfile, birthdaysList }) {
  const today = new Date();
  const mm = String(today.getMonth() + 1).padStart(2, "0");
  const dd = String(today.getDate()).padStart(2, "0");
  const todayStr = `${mm}-${dd}`;
  const todayISO = today.toISOString().slice(0, 10);
  const bdSource = birthdaysList || Object.entries(BIRTHDAYS).map(([name, date]) => ({ name, date }));
  const birthdays = bdSource.filter(b => b.date === todayStr).map(b => ({ name: b.name, type: "birthday" }));
  const anniversaries = Object.entries(ANNIVERSARIES).filter(([, date]) => date.slice(5) === todayStr && date.slice(0, 10) !== todayISO).map(([name, date]) => { const years = today.getFullYear() - new Date(date).getFullYear(); return { name, type: "anniversary", years }; });
  const weekAgo = Date.now() - 7 * 86400000;
  const thisWeek = eruptions.filter(e => e.status === "approved" && new Date(e.timestamp) > weekAgo);
  const topThisWeek = [...thisWeek].sort((a, b) => b.eruptions - a.eruptions)[0];
  const recentMilestone = [...(winPosts || [])].filter(p => p.type === "milestone" && new Date(p.timestamp) > weekAgo).sort((a, b) => new Date(b.timestamp) - new Date(a.timestamp))[0];
  const items = [...birthdays, ...anniversaries];
  if (!items.length && !topThisWeek && !recentMilestone) return null;
  return (
    <div style={{ background: T.bgCard, borderRadius: 16, border: `1px solid ${T.border}` }}>
      <div style={{ padding: "14px 18px 12px", borderBottom: `1px solid ${T.border}`, display: "flex", alignItems: "center", gap: 8 }}>
        <span style={{ fontSize: 16 }}>📅</span>
        <span style={{ fontFamily: "Poppins, sans-serif", fontWeight: 800, fontSize: 13, color: T.text }}>Today in Lava</span>
        <span style={{ fontFamily: "Poppins, sans-serif", fontSize: 10, color: T.textMuted, padding: "2px 8px", borderRadius: 10, background: T.bgCardHover, border: `1px solid ${T.border}` }}>{today.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" })}</span>
      </div>
      <div style={{ display: "flex", flexDirection: "column" }}>
        {items.map((item, i) => (
          <div key={item.name + item.type} onClick={() => onViewProfile(item.name)}
            style={{ display: "flex", alignItems: "center", gap: 12, padding: "14px 18px", cursor: "pointer", borderBottom: `1px solid ${T.border}`, transition: "background 0.15s" }}
            onMouseEnter={e => e.currentTarget.style.background = T.bgCardHover}
            onMouseLeave={e => e.currentTarget.style.background = T.bgCard}
          >
            <div style={{ width: 40, height: 40, borderRadius: "50%", background: item.type === "birthday" ? "#fff3e0" : "#e8f4fd", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 20, flexShrink: 0 }}>{item.type === "birthday" ? "🎂" : "🎉"}</div>
            <div style={{ minWidth: 0 }}>
              <div style={{ fontFamily: "Poppins, sans-serif", fontWeight: 700, fontSize: 13, color: T.text, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{item.name}</div>
              <div style={{ fontFamily: "Poppins, sans-serif", fontSize: 12, color: T.textMuted, marginTop: 2 }}>{item.type === "birthday" ? "🎂 Birthday today!" : `🎉 ${item.years} year${item.years !== 1 ? "s" : ""} at Lava`}</div>
            </div>
          </div>
        ))}
        {recentMilestone && (
          <div onClick={() => onViewProfile(recentMilestone.author)}
            style={{ display: "flex", alignItems: "center", gap: 12, padding: "14px 18px", cursor: "pointer", borderBottom: `1px solid ${T.border}`, transition: "background 0.15s" }}
            onMouseEnter={e => e.currentTarget.style.background = T.bgCardHover}
            onMouseLeave={e => e.currentTarget.style.background = T.bgCard}
          >
            <div style={{ width: 40, height: 40, borderRadius: "50%", background: "#fff8e7", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 20, flexShrink: 0 }}>{recentMilestone.mood}</div>
            <div style={{ minWidth: 0 }}>
              <div style={{ fontFamily: "Poppins, sans-serif", fontWeight: 700, fontSize: 13, color: T.text, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{recentMilestone.author.split(" ")[0]} · {recentMilestone.milestoneCategory}</div>
              <div style={{ fontFamily: "Poppins, sans-serif", fontSize: 12, color: "#92400e", marginTop: 2 }}>🌟 Life milestone this week</div>
            </div>
          </div>
        )}
        {topThisWeek && (
          <div style={{ display: "flex", alignItems: "center", gap: 12, padding: "14px 18px" }}>
            <div style={{ width: 40, height: 40, borderRadius: "50%", background: "#fdeaea", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 20, flexShrink: 0 }}>🔥</div>
            <div style={{ minWidth: 0 }}>
              <div style={{ fontFamily: "Poppins, sans-serif", fontWeight: 700, fontSize: 13, color: T.text, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{topThisWeek.honoree.split(" ")[0]} is on fire</div>
              <div style={{ fontFamily: "Poppins, sans-serif", fontSize: 12, color: T.textMuted, marginTop: 2 }}>Most erupted this week · {topThisWeek.eruptions} 🌋</div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

function WeeklyLeaderboard({ eruptions, onViewProfile }) {
  const [collapsed, setCollapsed] = useState(false);
  const [showInfo, setShowInfo] = useState(false);
  const [infoPos, setInfoPos] = useState(null); // {top, right} in viewport coords
  const infoBtnRef = useRef(null);
  // Anchor the scoring popover in viewport coords so the sidebar's overflow can't clip it.
  const openInfo = () => {
    const r = infoBtnRef.current?.getBoundingClientRect();
    if (r) setInfoPos({ top: r.bottom + 8, right: Math.max(16, window.innerWidth - r.right) });
    setShowInfo(true);
  };
  const weekAgo = Date.now() - 7 * 86400000;
  const thisWeek = eruptions.filter(e => e.status === "approved" && new Date(e.timestamp) > weekAgo);
  const allTime  = eruptions.filter(e => e.status === "approved");
  const source = thisWeek.length > 0 ? thisWeek : allTime;
  const isAllTime = thisWeek.length === 0;
  const scores = {};
  source.forEach(e => { scores[e.honoree] = (scores[e.honoree] || 0) + 3 + e.eruptions; scores[e.nominator] = (scores[e.nominator] || 0) + 1; });
  const ranked = Object.entries(scores).sort((a, b) => b[1] - a[1]).slice(0, 20);
  if (!ranked.length) return null;
  const medals = ["🥇", "🥈", "🥉"];
  const maxScore = ranked[0][1];
  return (
    <div style={{ background: T.bgCard, borderRadius: 16, border: `1px solid ${T.border}` }}>
      <div onClick={() => setCollapsed(c => !c)} style={{ padding: "12px 18px 10px", borderBottom: collapsed ? "none" : `1px solid ${T.border}`, display: "flex", alignItems: "center", justifyContent: "space-between", cursor: "pointer" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <span style={{ fontSize: 16 }}>🏆</span>
          <span style={{ fontFamily: "Poppins, sans-serif", fontWeight: 800, fontSize: 13, color: T.text }}>This Week's Leaderboard</span>
          <span style={{ fontFamily: "Poppins, sans-serif", fontSize: 10, color: T.textMuted, padding: "2px 8px", borderRadius: 10, background: T.bgCardHover, border: `1px solid ${T.border}` }}>{isAllTime ? "All Time" : "Resets Monday"}</span>
          {/* Info button — scoring rules */}
          <div style={{ position: "relative", display: "inline-flex" }}
            onMouseEnter={openInfo}
            onMouseLeave={() => setShowInfo(false)}
          >
            <button
              ref={infoBtnRef}
              onClick={(e) => { e.stopPropagation(); if (showInfo) { setShowInfo(false); } else { openInfo(); } }}
              aria-label="How scoring works"
              style={{ width: 17, height: 17, borderRadius: "50%", border: `1.5px solid ${T.textMuted}`, background: "transparent", color: T.textMuted, fontFamily: "Georgia, serif", fontStyle: "italic", fontWeight: 700, fontSize: 10, cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center", lineHeight: 1, padding: 0, flexShrink: 0 }}
            >i</button>
            {showInfo && infoPos && (
              <div style={{ position: "fixed", top: infoPos.top, right: infoPos.right, left: "auto", background: B.dark, color: "#fff", borderRadius: 10, padding: "10px 14px", zIndex: 1000, width: 190, maxWidth: "calc(100vw - 32px)", boxShadow: "0 8px 24px rgba(0,0,0,0.3)" }}>
                <div style={{ fontFamily: "Poppins, sans-serif", fontSize: 10, fontWeight: 800, textTransform: "uppercase", letterSpacing: "0.08em", color: "rgba(255,255,255,0.5)", marginBottom: 7 }}>How scoring works</div>
                <div style={{ display: "flex", flexDirection: "column", gap: 5 }}>
                  {[
                    { pts: "3pts", desc: "getting nominated" },
                    { pts: "+1pt", desc: "per boost received" },
                    { pts: "1pt",  desc: "for nominating someone" },
                  ].map(r => (
                    <div key={r.pts} style={{ display: "flex", alignItems: "center", gap: 8 }}>
                      <span style={{ fontFamily: "Poppins, sans-serif", fontSize: 11, fontWeight: 800, color: "#fbbf24", width: 34, flexShrink: 0 }}>{r.pts}</span>
                      <span style={{ fontFamily: "Poppins, sans-serif", fontSize: 11, color: "rgba(255,255,255,0.8)" }}>{r.desc}</span>
                    </div>
                  ))}
                </div>
                <div style={{ fontFamily: "Poppins, sans-serif", fontSize: 9, color: "rgba(255,255,255,0.4)", marginTop: 8, paddingTop: 7, borderTop: "1px solid rgba(255,255,255,0.1)" }}>{isAllTime ? "Showing all-time scores" : "Resets every Monday"}</div>
                <div style={{ position: "absolute", bottom: "100%", right: 6, width: 0, height: 0, borderLeft: "6px solid transparent", borderRight: "6px solid transparent", borderBottom: `6px solid ${B.dark}` }} />
              </div>
            )}
          </div>
        </div>
        <span style={{ fontSize: 12, color: T.textMuted }}>{collapsed ? "▾" : "▴"}</span>
      </div>
      {!collapsed && (
        <div style={{ padding: "10px 16px 14px" }}>
          <div style={{ maxHeight: 260, overflowY: "auto", display: "flex", flexDirection: "column", gap: 8, scrollbarWidth: "thin" }}>
            {ranked.map(([name, score], i) => (
              <div key={name} onClick={() => onViewProfile(name)} style={{ display: "flex", alignItems: "center", gap: 10, cursor: "pointer", padding: "6px 4px", borderRadius: 10, transition: "background 0.15s", flexShrink: 0 }} onMouseEnter={e => e.currentTarget.style.background = T.bgCardHover} onMouseLeave={e => e.currentTarget.style.background = "transparent"}>
                <span style={{ fontSize: i < 3 ? 16 : 12, flexShrink: 0, width: 24, textAlign: "center", fontFamily: "Poppins, sans-serif", fontWeight: 700, color: T.textMuted }}>
                  {i < 3 ? medals[i] : `${i + 1}`}
                </span>
                <Avatar name={name} size={28} />
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontFamily: "Poppins, sans-serif", fontWeight: 700, fontSize: 12, color: T.text, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{name}</div>
                  <div style={{ height: 4, borderRadius: 2, background: T.border, marginTop: 3, overflow: "hidden" }}>
                    <div style={{ height: "100%", width: `${(score / maxScore) * 100}%`, background: i === 0 ? "#f59e0b" : T.accent, borderRadius: 2, transition: "width 0.4s" }} />
                  </div>
                </div>
                <span style={{ fontFamily: "Poppins, sans-serif", fontWeight: 800, fontSize: 12, color: i === 0 ? "#f59e0b" : T.accent, flexShrink: 0 }}>{score}pts</span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

function ShareWinModal({ onClose, onSubmit, loggedInUser }) {
  const [track, setTrack] = useState("win");
  const [title, setTitle] = useState("");
  const [text, setText] = useState("");
  const [mood, setMood] = useState("🌋");
  const [milestoneCategory, setMilestoneCategory] = useState(null);
  const [customMilestoneLabel, setCustomMilestoneLabel] = useState("");
  const [aboutSomeone, setAboutSomeone] = useState(false);
  const [subjectSearch, setSubjectSearch] = useState("");
  const [subject, setSubject] = useState(null);
  const [attachments, setAttachments] = useState([]);
  const fileRef = useRef(null);
  const WIN_MOODS = ["🌋", "🎯", "💪", "🚀", "✅", "🔥", "⚡", "🧠"];
  const modalRef = useRef(null);
  useEffect(() => { const prev = document.activeElement; const handler = (e) => { if (e.key === "Escape") onClose(); }; document.addEventListener("keydown", handler); return () => { document.removeEventListener("keydown", handler); prev?.focus(); }; }, [onClose]);
  useEffect(() => { if (!aboutSomeone) { setSubject(null); setSubjectSearch(""); } }, [aboutSomeone]);
  const filteredSubjects = subjectSearch && !subject ? EMPLOYEES.filter(e => e.name !== loggedInUser?.name && (e.name?.toLowerCase().includes(subjectSearch.toLowerCase()) || e.department?.toLowerCase().includes(subjectSearch.toLowerCase()))).slice(0, 6) : [];
  const handleFileAdd = (files) => { Array.from(files).forEach(file => { if (file.size > 10 * 1024 * 1024) return; const reader = new FileReader(); reader.onload = (ev) => setAttachments(prev => [...prev, { id: `wf-${Date.now()}-${Math.random()}`, name: file.name, type: file.type, size: file.size, dataUrl: ev.target.result, isImage: file.type.startsWith("image/") }]); reader.readAsDataURL(file); }); };
  const isOther = milestoneCategory?.label === "Other";
  const effectiveMilestoneLabel = isOther ? (customMilestoneLabel.trim() || null) : milestoneCategory?.label || null;
  const canSubmit = text.trim() && (track === "win" || (milestoneCategory && (!isOther || customMilestoneLabel.trim()))) && (!aboutSomeone || subject);
  const handlePost = () => { if (!canSubmit) return; onSubmit({ title: title.trim() || null, text: text.trim(), mood: track === "win" ? mood : milestoneCategory.emoji, author: loggedInUser?.name, type: track, milestoneCategory: track === "milestone" ? effectiveMilestoneLabel : null, subject: aboutSomeone && subject ? subject.name : null, attachments }); onClose(); };
  const trackColor = track === "win" ? B.teal : "#f59e0b";
  const trackGradient = track === "win" ? "linear-gradient(135deg, #145365, #1e7a8f)" : "linear-gradient(135deg, #92400e, #f59e0b)";
  const borderAccent = track === "win" ? B.teal : "#f59e0b";
  const labelStyle = { fontFamily: "Poppins, sans-serif", fontSize: 11, fontWeight: 700, color: T.textMuted, textTransform: "uppercase", letterSpacing: "0.06em", marginBottom: 7, display: "block" };
  const inputStyle = { width: "100%", padding: "10px 14px", border: `1.5px solid ${T.border}`, borderRadius: 10, fontFamily: "Poppins, sans-serif", fontSize: 14, color: T.text, background: T.bg, outline: "none", boxSizing: "border-box", transition: "border-color 0.15s" };
  return (
    <div style={{ position: "fixed", inset: 0, background: "rgba(24,24,35,0.75)", zIndex: 1000, display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }} onClick={e => { if (e.target === e.currentTarget) onClose(); }}>
      <div ref={modalRef} role="dialog" aria-modal="true" style={{ background: T.bgCard, borderRadius: 22, width: "100%", maxWidth: 540, maxHeight: "94vh", display: "flex", flexDirection: "column", boxShadow: "0 24px 80px rgba(0,0,0,0.35)" }}>
        <div style={{ background: trackGradient, padding: "18px 24px", display: "flex", alignItems: "center", justifyContent: "space-between", flexShrink: 0, borderRadius: "22px 22px 0 0" }}>
          <div>
            <div style={{ fontFamily: "Poppins, sans-serif", fontWeight: 900, fontSize: 18, color: "#fff" }}>{track === "win" ? "Share a Win 🎯" : "Share a Milestone 🌟"}</div>
            <div style={{ fontFamily: "Poppins, sans-serif", fontSize: 12, color: "rgba(255,255,255,0.65)", marginTop: 2 }}>{track === "win" ? "A work win, team moment, or anything worth sharing" : "A life moment worth celebrating with the whole team"}</div>
          </div>
          <button onClick={onClose} style={{ background: "none", border: "none", color: "rgba(255,255,255,0.7)", fontSize: 22, cursor: "pointer" }}>×</button>
        </div>
        <div style={{ display: "flex", borderBottom: `1px solid ${T.border}`, flexShrink: 0 }}>
          {[{ key: "win", label: "🎯 Win Post", desc: "Work & team" }, { key: "milestone", label: "🌟 Life Milestone", desc: "Personal news" }].map(t => (
            <button key={t.key} onClick={() => { setTrack(t.key); setTitle(""); setText(""); setAttachments([]); setAboutSomeone(false); setMilestoneCategory(null); setCustomMilestoneLabel(""); }} style={{ flex: 1, padding: "12px 16px", border: "none", cursor: "pointer", background: track === t.key ? T.bgCard : T.bgCardHover, borderBottom: track === t.key ? `3px solid ${borderAccent}` : "3px solid transparent", transition: "all 0.15s" }}>
              <div style={{ fontFamily: "Poppins, sans-serif", fontWeight: 700, fontSize: 13, color: track === t.key ? borderAccent : T.textMuted }}>{t.label}</div>
              <div style={{ fontFamily: "Poppins, sans-serif", fontSize: 10, color: T.textMuted, marginTop: 1 }}>{t.desc}</div>
            </button>
          ))}
        </div>
        <div style={{ overflowY: "auto", padding: "20px 24px", flex: 1, display: "flex", flexDirection: "column", gap: 16 }}>
          <div style={{ background: T.bgCardHover, borderRadius: 12, padding: "12px 14px", border: `1px solid ${T.border}` }}>
            <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
              <button onClick={() => setAboutSomeone(v => !v)} style={{ width: 36, height: 20, borderRadius: 10, border: "none", cursor: "pointer", flexShrink: 0, position: "relative", transition: "background 0.2s", background: aboutSomeone ? borderAccent : T.border }}>
                <div style={{ position: "absolute", top: 2, left: aboutSomeone ? 18 : 2, width: 16, height: 16, borderRadius: "50%", background: "#fff", transition: "left 0.2s", boxShadow: "0 1px 4px rgba(0,0,0,0.2)" }} />
              </button>
              <div>
                <div style={{ fontFamily: "Poppins, sans-serif", fontSize: 13, fontWeight: 700, color: T.text }}>This is about someone else</div>
                <div style={{ fontFamily: "Poppins, sans-serif", fontSize: 11, color: T.textMuted }}>Celebrating a colleague's birthday, milestone, or win</div>
              </div>
            </div>
            {aboutSomeone && (
              <div style={{ marginTop: 12, position: "relative" }}>
                <label style={labelStyle}>Who is this about?</label>
                {!subject ? (
                  <>
                    <input autoFocus value={subjectSearch} onChange={e => setSubjectSearch(e.target.value)} placeholder="Search by name or department..." style={{ ...inputStyle, borderColor: subjectSearch ? borderAccent : T.border }} />
                    {filteredSubjects.length > 0 && (
                      <div style={{ position: "absolute", top: "100%", left: 0, right: 0, background: T.bgCard, border: `1.5px solid ${T.border}`, borderRadius: 10, zIndex: 50, maxHeight: 200, overflowY: "auto", boxShadow: "0 8px 24px rgba(0,0,0,0.12)", marginTop: 2 }}>
                        {filteredSubjects.map(emp => (
                          <div key={emp.name} onClick={() => { setSubject(emp); setSubjectSearch(""); }} style={{ padding: "10px 14px", cursor: "pointer", display: "flex", alignItems: "center", gap: 10, borderBottom: `1px solid ${T.border}` }} onMouseEnter={e => e.currentTarget.style.background = T.bgCardHover} onMouseLeave={e => e.currentTarget.style.background = ""}>
                            <Avatar name={emp.name} size={30} />
                            <div>
                              <div style={{ fontFamily: "Poppins, sans-serif", fontSize: 13, fontWeight: 700, color: T.text }}>{emp.name}</div>
                              <div style={{ fontFamily: "Poppins, sans-serif", fontSize: 11, color: T.textMuted }}>{emp.position} · {emp.department}</div>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </>
                ) : (
                  <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "10px 12px", background: track === "win" ? "#e0f2f1" : "#fff8e7", borderRadius: 10, border: `1px solid ${borderAccent}33` }}>
                    <Avatar name={subject.name} size={32} />
                    <div style={{ flex: 1 }}>
                      <div style={{ fontFamily: "Poppins, sans-serif", fontWeight: 700, fontSize: 13, color: T.text }}>{subject.name}</div>
                      <div style={{ fontFamily: "Poppins, sans-serif", fontSize: 11, color: T.textMuted }}>{subject.position}</div>
                    </div>
                    <button onClick={() => setSubject(null)} style={{ background: "none", border: "none", color: T.textMuted, fontSize: 16, cursor: "pointer" }}>×</button>
                  </div>
                )}
              </div>
            )}
          </div>
          {track === "win" && (
            <>
              <div>
                <label style={labelStyle}>Title <span style={{ fontWeight: 400, textTransform: "none", letterSpacing: 0 }}>(optional)</span></label>
                <input value={title} onChange={e => setTitle(e.target.value)} placeholder="e.g. Q2 record broken, Client launch day…" style={{ ...inputStyle, borderColor: title ? B.teal : T.border }} maxLength={80} />
              </div>
              <div>
                <label style={labelStyle}>Vibe</label>
                <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>{WIN_MOODS.map(m => (<button key={m} onClick={() => setMood(m)} style={{ width: 40, height: 40, borderRadius: 10, fontSize: 18, border: `2px solid ${mood === m ? B.teal : T.border}`, background: mood === m ? "#e0f2f1" : "transparent", cursor: "pointer", transition: "all 0.15s" }}>{m}</button>))}</div>
              </div>
              <div>
                <label style={labelStyle}>What happened?</label>
                <textarea value={text} onChange={e => setText(e.target.value)} autoFocus placeholder="A quick update, a client win, a team moment — keep it real." style={{ ...inputStyle, minHeight: 90, resize: "vertical", lineHeight: 1.65, borderColor: text ? B.teal : T.border }} />
              </div>
            </>
          )}
          {track === "milestone" && (
            <>
              <div>
                <label style={labelStyle}>What kind of milestone?</label>
                <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 8 }}>
                  {MILESTONE_CATEGORIES.map(cat => (
                    <button key={cat.label} onClick={() => setMilestoneCategory(milestoneCategory?.label === cat.label ? null : cat)} style={{ padding: "10px 8px", borderRadius: 12, cursor: "pointer", transition: "all 0.15s", border: `2px solid ${milestoneCategory?.label === cat.label ? "#f59e0b" : T.border}`, background: milestoneCategory?.label === cat.label ? "#fff8e7" : T.bgCardHover, textAlign: "center" }}>
                      <div style={{ fontSize: 22, marginBottom: 3 }}>{cat.emoji}</div>
                      <div style={{ fontFamily: "Poppins, sans-serif", fontSize: 11, fontWeight: 700, color: milestoneCategory?.label === cat.label ? "#92400e" : T.text, lineHeight: 1.2 }}>{cat.label}</div>
                    </button>
                  ))}
                </div>
                {milestoneCategory && <div style={{ marginTop: 8, padding: "7px 12px", background: "#fff8e7", borderRadius: 10, border: "1px solid #f59e0b33" }}><span style={{ fontFamily: "Poppins, sans-serif", fontSize: 12, color: "#92400e" }}>{milestoneCategory.emoji} {milestoneCategory.desc}</span></div>}
                {isOther && (
                  <div style={{ marginTop: 10 }}>
                    <label style={{ fontFamily: "Poppins, sans-serif", fontSize: 11, fontWeight: 700, color: T.textMuted, textTransform: "uppercase", letterSpacing: "0.06em", marginBottom: 6, display: "block" }}>Name your milestone</label>
                    <input autoFocus value={customMilestoneLabel} onChange={e => setCustomMilestoneLabel(e.target.value)} placeholder="e.g. Passed the bar, First car, Side business launch…" maxLength={40} style={{ width: "100%", padding: "10px 14px", border: `1.5px solid ${customMilestoneLabel.trim() ? "#f59e0b" : T.border}`, borderRadius: 10, fontFamily: "Poppins, sans-serif", fontSize: 14, color: T.text, background: T.bg, outline: "none", boxSizing: "border-box", transition: "border-color 0.15s" }} />
                  </div>
                )}
              </div>
              <div>
                <label style={labelStyle}>Tell the story</label>
                <textarea autoFocus value={text} onChange={e => setText(e.target.value)} placeholder={milestoneCategory ? `Tell the team about ${aboutSomeone && subject ? subject.name.split(" ")[0] + "'s" : "your"} ${milestoneCategory.label.toLowerCase()}…` : "Select a category above, then share the details here."} style={{ ...inputStyle, minHeight: 90, resize: "vertical", lineHeight: 1.65, borderColor: text ? "#f59e0b" : T.border }} />
              </div>
            </>
          )}
          <div>
            <label style={labelStyle}>Photos or files <span style={{ fontWeight: 400, textTransform: "none", letterSpacing: 0 }}>(optional)</span></label>
            <input ref={fileRef} type="file" multiple accept="image/*,.pdf,.doc,.docx,.txt,.xlsx,.csv" style={{ display: "none" }} onChange={e => { handleFileAdd(e.target.files); e.target.value = ""; }} />
            <div onClick={() => fileRef.current?.click()} onDragOver={e => e.preventDefault()} onDrop={e => { e.preventDefault(); handleFileAdd(e.dataTransfer.files); }} style={{ border: `2px dashed ${T.border}`, borderRadius: 12, padding: "14px 16px", textAlign: "center", cursor: "pointer", background: T.bgCardHover, transition: "all 0.15s" }} onMouseEnter={e => e.currentTarget.style.borderColor = borderAccent} onMouseLeave={e => e.currentTarget.style.borderColor = T.border}>
              <div style={{ fontSize: 20, marginBottom: 3 }}>📎</div>
              <div style={{ fontFamily: "Poppins, sans-serif", fontSize: 12, color: T.textMuted }}>Drop files or <span style={{ color: borderAccent, fontWeight: 700 }}>click to browse</span></div>
            </div>
            {attachments.length > 0 && (
              <div style={{ marginTop: 10, display: "flex", flexWrap: "wrap", gap: 8 }}>
                {attachments.filter(a => a.isImage).map(img => (<div key={img.id} style={{ position: "relative", width: 60, height: 60, borderRadius: 8, overflow: "hidden", border: `1.5px solid ${T.border}`, flexShrink: 0 }}><img src={img.dataUrl} alt={img.name} style={{ width: "100%", height: "100%", objectFit: "cover" }} /><button onClick={() => setAttachments(p => p.filter(f => f.id !== img.id))} style={{ position: "absolute", top: 2, right: 2, width: 16, height: 16, borderRadius: "50%", background: "rgba(0,0,0,0.6)", border: "none", color: "#fff", fontSize: 10, cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center" }}>×</button></div>))}
                {attachments.filter(a => !a.isImage).map(f => (<div key={f.id} style={{ display: "flex", alignItems: "center", gap: 8, padding: "6px 10px", background: T.accentBg, borderRadius: 8, border: `1px solid ${T.border}`, maxWidth: "100%" }}><span style={{ fontSize: 16 }}>{f.type?.includes("pdf") ? "📄" : "📝"}</span><span style={{ fontFamily: "Poppins, sans-serif", fontSize: 12, color: T.text, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", maxWidth: 160 }}>{f.name}</span><button onClick={() => setAttachments(p => p.filter(x => x.id !== f.id))} style={{ background: "none", border: "none", color: T.textMuted, fontSize: 14, cursor: "pointer", flexShrink: 0 }}>×</button></div>))}
              </div>
            )}
          </div>
          <div style={{ display: "flex", justifyContent: "flex-end", gap: 10, paddingBottom: 4 }}>
            <button onClick={onClose} style={{ padding: "10px 20px", borderRadius: 12, border: `1.5px solid ${T.border}`, background: "transparent", fontFamily: "Poppins, sans-serif", fontWeight: 600, fontSize: 13, cursor: "pointer", color: T.textMuted }}>Cancel</button>
            <button onClick={handlePost} disabled={!canSubmit} className={canSubmit ? "vv-btn-primary" : ""} style={{ padding: "10px 24px", borderRadius: 12, background: canSubmit ? trackGradient : T.border, color: "#fff", border: "none", fontFamily: "Poppins, sans-serif", fontWeight: 700, fontSize: 13, cursor: canSubmit ? "pointer" : "default", transition: "all 0.15s", boxShadow: canSubmit ? `0 4px 14px ${trackColor}44` : "none" }}>
              {track === "win" ? `${mood} Post it` : `${milestoneCategory?.emoji || "🌟"} ${effectiveMilestoneLabel ? `Celebrate: ${effectiveMilestoneLabel.slice(0, 20)}` : "Celebrate it"}`}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

function EditWinPostModal({ post, onClose, onSave }) {
  const [title, setTitle] = useState(post.title || "");
  const [text, setText] = useState(post.text || "");
  const [attachments, setAttachments] = useState(post.attachments || []);
  const fileRef = useRef(null);
  const isMilestone = post.type === "milestone";
  const accentColor = isMilestone ? "#f59e0b" : B.teal;
  const trackGradient = isMilestone ? "linear-gradient(135deg, #92400e, #f59e0b)" : "linear-gradient(135deg, #145365, #1e7a8f)";
  useEffect(() => { const prev = document.activeElement; const handler = (e) => { if (e.key === "Escape") onClose(); }; document.addEventListener("keydown", handler); return () => { document.removeEventListener("keydown", handler); prev?.focus(); }; }, [onClose]);
  const handleFileAdd = (files) => { Array.from(files).forEach(file => { if (file.size > 10 * 1024 * 1024) return; const reader = new FileReader(); reader.onload = (ev) => setAttachments(prev => [...prev, { id: `wf-${Date.now()}-${Math.random()}`, name: file.name, type: file.type, size: file.size, dataUrl: ev.target.result, isImage: file.type.startsWith("image/") }]); reader.readAsDataURL(file); }); };
  const canSave = text.trim();
  return (
    <div style={{ position: "fixed", inset: 0, background: "rgba(24,24,35,0.75)", zIndex: 2000, display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }} onClick={e => { if (e.target === e.currentTarget) onClose(); }}>
      <div role="dialog" aria-modal="true" style={{ background: T.bgCard, borderRadius: 22, width: "100%", maxWidth: 520, maxHeight: "90vh", display: "flex", flexDirection: "column", boxShadow: "0 24px 80px rgba(0,0,0,0.35)" }}>
        <div style={{ background: trackGradient, padding: "18px 24px", display: "flex", alignItems: "center", justifyContent: "space-between", borderRadius: "22px 22px 0 0", flexShrink: 0 }}>
          <div>
            <div style={{ fontFamily: "Poppins, sans-serif", fontWeight: 900, fontSize: 17, color: "#fff" }}>{isMilestone ? `${post.mood} Edit Milestone` : "✏️ Edit Post"}</div>
            <div style={{ fontFamily: "Poppins, sans-serif", fontSize: 12, color: "rgba(255,255,255,0.6)", marginTop: 2 }}>{isMilestone ? `${post.milestoneCategory}` : "Update your win post"}</div>
          </div>
          <button onClick={onClose} style={{ background: "none", border: "none", color: "rgba(255,255,255,0.7)", fontSize: 22, cursor: "pointer" }}>×</button>
        </div>
        <div style={{ overflowY: "auto", padding: "20px 24px", flex: 1, display: "flex", flexDirection: "column", gap: 14 }}>
          {!isMilestone && <div><label style={{ fontFamily: "Poppins, sans-serif", fontSize: 11, fontWeight: 700, color: T.textMuted, textTransform: "uppercase", letterSpacing: "0.06em", marginBottom: 6, display: "block" }}>Title (optional)</label><input value={title} onChange={e => setTitle(e.target.value)} maxLength={80} placeholder="Give this post a title…" style={{ width: "100%", padding: "10px 14px", border: `1.5px solid ${title ? accentColor : T.border}`, borderRadius: 10, fontFamily: "Poppins, sans-serif", fontSize: 14, color: T.text, background: T.bg, outline: "none", boxSizing: "border-box" }} /></div>}
          <div><label style={{ fontFamily: "Poppins, sans-serif", fontSize: 11, fontWeight: 700, color: T.textMuted, textTransform: "uppercase", letterSpacing: "0.06em", marginBottom: 6, display: "block" }}>{isMilestone ? "Story" : "What happened?"}</label><textarea autoFocus value={text} onChange={e => setText(e.target.value)} style={{ width: "100%", minHeight: 100, padding: "12px 14px", border: `1.5px solid ${text ? accentColor : T.border}`, borderRadius: 12, fontFamily: "Poppins, sans-serif", fontSize: 14, color: T.text, background: T.bg, outline: "none", resize: "vertical", boxSizing: "border-box", lineHeight: 1.65 }} /></div>
          <div>
            <label style={{ fontFamily: "Poppins, sans-serif", fontSize: 11, fontWeight: 700, color: T.textMuted, textTransform: "uppercase", letterSpacing: "0.06em", marginBottom: 6, display: "block" }}>Photos or files</label>
            <input ref={fileRef} type="file" multiple accept="image/*,.pdf,.doc,.docx,.txt,.xlsx,.csv" style={{ display: "none" }} onChange={e => { handleFileAdd(e.target.files); e.target.value = ""; }} />
            <div onClick={() => fileRef.current?.click()} onDragOver={e => e.preventDefault()} onDrop={e => { e.preventDefault(); handleFileAdd(e.dataTransfer.files); }} style={{ border: `2px dashed ${T.border}`, borderRadius: 12, padding: "12px 16px", textAlign: "center", cursor: "pointer", background: T.bgCardHover }} onMouseEnter={e => e.currentTarget.style.borderColor = accentColor} onMouseLeave={e => e.currentTarget.style.borderColor = T.border}><div style={{ fontFamily: "Poppins, sans-serif", fontSize: 12, color: T.textMuted }}>📎 <span style={{ color: accentColor, fontWeight: 700 }}>Add more files</span></div></div>
            {attachments.length > 0 && <div style={{ marginTop: 10, display: "flex", flexWrap: "wrap", gap: 8 }}>{attachments.filter(a => a.isImage).map(img => (<div key={img.id} style={{ position: "relative", width: 60, height: 60, borderRadius: 8, overflow: "hidden", border: `1.5px solid ${T.border}` }}><img src={img.dataUrl} alt={img.name} style={{ width: "100%", height: "100%", objectFit: "cover" }} /><button onClick={() => setAttachments(p => p.filter(f => f.id !== img.id))} style={{ position: "absolute", top: 2, right: 2, width: 16, height: 16, borderRadius: "50%", background: "rgba(0,0,0,0.6)", border: "none", color: "#fff", fontSize: 10, cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center" }}>×</button></div>))}{attachments.filter(a => !a.isImage).map(f => (<div key={f.id} style={{ display: "flex", alignItems: "center", gap: 8, padding: "6px 10px", background: T.accentBg, borderRadius: 8, border: `1px solid ${T.border}` }}><span style={{ fontSize: 16 }}>{f.type?.includes("pdf") ? "📄" : "📝"}</span><span style={{ fontFamily: "Poppins, sans-serif", fontSize: 12, color: T.text, maxWidth: 140, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{f.name}</span><button onClick={() => setAttachments(p => p.filter(x => x.id !== f.id))} style={{ background: "none", border: "none", color: T.textMuted, fontSize: 14, cursor: "pointer" }}>×</button></div>))}</div>}
          </div>
          <div style={{ display: "flex", justifyContent: "flex-end", gap: 10, paddingBottom: 4 }}>
            <button onClick={onClose} style={{ padding: "10px 20px", borderRadius: 12, border: `1.5px solid ${T.border}`, background: "transparent", fontFamily: "Poppins, sans-serif", fontWeight: 600, fontSize: 13, cursor: "pointer", color: T.textMuted }}>Cancel</button>
            <button onClick={() => canSave && onSave({ ...post, title: title.trim() || null, text: text.trim(), attachments })} disabled={!canSave} className={canSave ? "vv-btn-primary" : ""} style={{ padding: "10px 24px", borderRadius: 12, background: canSave ? trackGradient : T.border, color: "#fff", border: "none", fontFamily: "Poppins, sans-serif", fontWeight: 700, fontSize: 13, cursor: canSave ? "pointer" : "default", boxShadow: canSave ? `0 4px 14px ${accentColor}44` : "none" }}>✓ Save changes</button>
          </div>
        </div>
      </div>
    </div>
  );
}

// Facebook-style image lightbox: enlarged image on a dark overlay + the post's comments
// alongside (or a "No comments yet" placeholder). Closes on overlay click, the ×, or Escape.
function ImageLightbox({ images, startIndex = 0, comments = [], getProfilePhoto, onClose }) {
  const [idx, setIdx] = useState(startIndex);
  useEffect(() => {
    const onKey = (e) => {
      if (e.key === "Escape") onClose();
      else if (e.key === "ArrowRight") setIdx(i => Math.min(i + 1, images.length - 1));
      else if (e.key === "ArrowLeft") setIdx(i => Math.max(i - 1, 0));
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [images.length, onClose]);
  const img = images[idx];
  if (!img) return null;
  const navBtn = { position: "absolute", top: "50%", transform: "translateY(-50%)", width: 44, height: 44, borderRadius: "50%", border: "none", background: "rgba(0,0,0,0.5)", color: "#fff", fontSize: 26, cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center", lineHeight: 1 };
  return (
    <div onClick={onClose} style={{ position: "fixed", inset: 0, zIndex: 5000, background: "rgba(0,0,0,0.88)", display: "flex", alignItems: "stretch", justifyContent: "center" }}>
      <div onClick={e => e.stopPropagation()} style={{ flex: 1, display: "flex", alignItems: "center", justifyContent: "center", position: "relative", padding: 24, minWidth: 0 }}>
        <img src={img.dataUrl} alt={img.name} style={{ maxWidth: "100%", maxHeight: "92vh", objectFit: "contain", borderRadius: 8, boxShadow: "0 8px 40px rgba(0,0,0,0.5)" }} />
        {images.length > 1 && (
          <>
            <button onClick={() => setIdx(i => Math.max(i - 1, 0))} disabled={idx === 0} style={{ ...navBtn, left: 16, opacity: idx === 0 ? 0.3 : 1 }}>‹</button>
            <button onClick={() => setIdx(i => Math.min(i + 1, images.length - 1))} disabled={idx === images.length - 1} style={{ ...navBtn, right: 16, opacity: idx === images.length - 1 ? 0.3 : 1 }}>›</button>
            <div style={{ position: "absolute", bottom: 16, left: "50%", transform: "translateX(-50%)", color: "#fff", fontFamily: "Poppins, sans-serif", fontSize: 12, background: "rgba(0,0,0,0.5)", padding: "4px 12px", borderRadius: 12 }}>{idx + 1} / {images.length}</div>
          </>
        )}
      </div>
      <div onClick={e => e.stopPropagation()} style={{ width: 360, maxWidth: "92vw", background: T.bgCard, display: "flex", flexDirection: "column", boxShadow: "-8px 0 40px rgba(0,0,0,0.4)" }}>
        <div style={{ padding: "16px 20px", borderBottom: `1px solid ${T.border}`, display: "flex", alignItems: "center", justifyContent: "space-between", flexShrink: 0 }}>
          <span style={{ fontFamily: "Poppins, sans-serif", fontWeight: 800, fontSize: 15, color: T.text }}>💬 Comments{comments.length ? ` (${comments.length})` : ""}</span>
          <button onClick={onClose} style={{ background: "none", border: "none", fontSize: 24, color: T.textMuted, cursor: "pointer", lineHeight: 1 }}>×</button>
        </div>
        <div style={{ flex: 1, overflowY: "auto", padding: "16px 20px", display: "flex", flexDirection: "column", gap: 14 }}>
          {comments.length === 0 ? (
            <div style={{ textAlign: "center", color: T.textMuted, fontFamily: "Poppins, sans-serif", fontSize: 13, marginTop: 30 }}>No comments yet 💬</div>
          ) : comments.map(c => (
            <div key={c.id} style={{ display: "flex", gap: 10, alignItems: "flex-start" }}>
              <Avatar name={c.author} size={30} photoUrl={getProfilePhoto ? getProfilePhoto(c.author) : null} />
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ display: "flex", gap: 6, alignItems: "baseline", flexWrap: "wrap" }}>
                  <span style={{ fontFamily: "Poppins, sans-serif", fontWeight: 700, fontSize: 12, color: T.text }}>{c.author}</span>
                  <span style={{ fontFamily: "Poppins, sans-serif", fontSize: 10, color: T.textMuted }}>{timeAgo(c.timestamp)}</span>
                  {c.edited && <span style={{ fontFamily: "Poppins, sans-serif", fontSize: 10, color: T.textMuted, fontStyle: "italic" }}>· edited</span>}
                </div>
                {c.text && <div style={{ fontFamily: "Poppins, sans-serif", fontSize: 13, color: T.text, lineHeight: 1.5 }}>{c.text}</div>}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

function WinPostCard({ post, onBoost, alreadyBoosted, onReact, reactions = {}, onEdit, onDelete, onAddComment, onDeleteComment, onEditComment, isAdmin, currentUserName, currentUserPhoto, getProfilePhoto, onViewProfile }) {
  const [lightboxIndex, setLightboxIndex] = useState(null);
  const [editing, setEditing] = useState(false);
  const [showComments, setShowComments] = useState(false);
  const [editingCommentId, setEditingCommentId] = useState(null);
  const [editCommentText, setEditCommentText] = useState("");
  const [commentInput, setCommentInput] = useState("");
  const [erupting, setErupting] = useState(false);
  const isMilestone = post.type === "milestone";
  const isAuthor = post.author === currentUserName;
  const comments = post.comments || [];
  const accentColor = isMilestone ? "#f59e0b" : B.teal;
  const tagBg = isMilestone ? "#fff8e7" : "#e0f2f1";
  const tagColor = isMilestone ? "#92400e" : B.teal;
  const tagBorder = isMilestone ? "#f59e0b44" : `${B.teal}33`;
  const tagLabel = isMilestone ? `${post.mood} ${post.milestoneCategory || "Milestone"}` : "Win Post";
  const displaySubject = post.subject || null;
  const images = post.attachments?.filter(a => a.isImage) || [];
  const files = post.attachments?.filter(a => !a.isImage) || [];
  const handleBoost = () => { if (alreadyBoosted) return; setErupting(true); onBoost(post.id); setTimeout(() => setErupting(false), 2000); };
  const handleComment = () => { if (!commentInput.trim()) return; onAddComment(post.id, { id: `wc-${Date.now()}`, author: currentUserName, text: commentInput.trim(), timestamp: new Date().toISOString() }); setCommentInput(""); };
  const REACTION_EMOJIS = [{ emoji: "🔥", label: "On Fire" }, { emoji: "❤️", label: "Love this" }, { emoji: "💪", label: "Inspired" }, { emoji: "👏", label: "Applause" }, { emoji: "😮", label: "Wow" }];
  const totalReactions = Object.values(reactions).reduce((s, v) => s + v.size, 0);
  const myReactions = new Set(REACTION_EMOJIS.filter(r => (reactions[r.emoji] || new Set()).has(currentUserName)).map(r => r.emoji));
  return (
    <div id={`win-post-${post.id}`} className="vv-card" style={{ background: isMilestone ? `linear-gradient(135deg, ${T.bgCard} 0%, #fffbf0 100%)` : T.bgCard, borderRadius: 18, border: `1.5px solid ${isMilestone ? "#f59e0b33" : T.border}`, overflow: "hidden", position: "relative", boxShadow: isMilestone ? "0 2px 16px rgba(245,158,11,0.1)" : "0 2px 12px rgba(20,83,101,0.06)" }}>
      {erupting && <EruptionParticles />}
      <div style={{ height: 4, background: isMilestone ? "linear-gradient(90deg, #f59e0b, #fbbf24, #f59e0b)" : `linear-gradient(90deg, ${B.teal}, #2d9cf0)` }} />
      {post.status && post.status !== "approved" && (
        <div style={{ padding: "8px 18px", background: post.status === "rejected" ? "#fdecea" : "#fff8e7", borderBottom: `1px solid ${T.border}`, display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
          <span style={{ fontSize: 14 }}>{post.status === "rejected" ? "❌" : post.status === "needs_revision" ? "🔄" : "⏳"}</span>
          <span style={{ fontFamily: "Poppins, sans-serif", fontSize: 12, fontWeight: 700, color: post.status === "rejected" ? B.red : "#92400e" }}>
            {post.status === "rejected" ? "Rejected — only you can see this" : post.status === "needs_revision" ? "Returned for revision — only you can see this" : "Pending review — only you can see this until an admin approves"}
          </span>
          {post.rejectionNote && <span style={{ fontFamily: "Poppins, sans-serif", fontSize: 11, color: T.textMuted }}>· "{post.rejectionNote}"</span>}
        </div>
      )}
      <div style={{ padding: "14px 18px 0" }}>
        {isMilestone && <div style={{ display: "inline-flex", alignItems: "center", gap: 6, marginBottom: 10, padding: "4px 10px", background: "#fff8e7", borderRadius: 10, border: "1px solid #f59e0b33" }}><span style={{ fontSize: 14 }}>{post.mood}</span><span style={{ fontFamily: "Poppins, sans-serif", fontWeight: 800, fontSize: 10, color: "#92400e", textTransform: "uppercase", letterSpacing: "0.07em" }}>Life Milestone · {post.milestoneCategory}</span></div>}
        {post.title && <div style={{ fontFamily: "Poppins, sans-serif", fontWeight: 800, fontSize: 16, color: T.text, marginBottom: 8, lineHeight: 1.3 }}>{post.title}</div>}
        <div style={{ display: "flex", gap: 10, alignItems: "flex-start", marginBottom: 10 }}>
          <Avatar name={post.author} size={38} photoUrl={getProfilePhoto?.(post.author)} />
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
              <span onClick={() => onViewProfile?.(post.author)} style={{ fontFamily: "Poppins, sans-serif", fontWeight: 700, fontSize: 13, color: T.text, cursor: "pointer" }} onMouseEnter={e => e.currentTarget.style.textDecoration = "underline"} onMouseLeave={e => e.currentTarget.style.textDecoration = "none"}>{post.author}</span>
              <span style={{ fontFamily: "Poppins, sans-serif", fontSize: 11, color: T.textMuted }}>{displaySubject ? (isMilestone ? "is celebrating" : "posted about") : (isMilestone ? "is celebrating" : "shared a win")}</span>
              {displaySubject && <span onClick={() => onViewProfile?.(displaySubject)} style={{ fontFamily: "Poppins, sans-serif", fontWeight: 700, fontSize: 13, color: accentColor, cursor: "pointer" }} onMouseEnter={e => e.currentTarget.style.opacity = "0.75"} onMouseLeave={e => e.currentTarget.style.opacity = "1"}>{displaySubject}</span>}
              {!isMilestone && !displaySubject && <span style={{ fontSize: 16 }}>{post.mood}</span>}
              <span style={{ fontFamily: "Poppins, sans-serif", fontSize: 11, color: T.textMuted, marginLeft: "auto" }}>{timeAgo(post.timestamp)}</span>
            </div>
          </div>
        </div>
        {displaySubject && <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "10px 12px", background: tagBg, borderRadius: 12, border: `1px solid ${tagBorder}`, marginBottom: 10 }}><Avatar name={displaySubject} size={34} photoUrl={getProfilePhoto?.(displaySubject)} /><div><div style={{ fontFamily: "Poppins, sans-serif", fontWeight: 700, fontSize: 13, color: T.text }}>{displaySubject}</div><div style={{ fontFamily: "Poppins, sans-serif", fontSize: 11, color: T.textMuted }}>{EMPLOYEES.find(e => e.name === displaySubject)?.position || "Team member"}</div></div><span style={{ marginLeft: "auto", fontSize: 20 }}>{post.mood}</span></div>}
        <div style={{ fontFamily: "Poppins, sans-serif", fontSize: 14, color: T.text, lineHeight: 1.7, marginBottom: images.length ? 14 : 0, fontWeight: isMilestone ? 500 : 400 }}>{post.text}</div>
      </div>
      {images.length > 0 && <div style={{ display: images.length === 1 ? "block" : "grid", gridTemplateColumns: images.length === 2 ? "1fr 1fr" : images.length >= 3 ? "1fr 1fr 1fr" : undefined, gap: images.length > 1 ? 2 : 0 }}>{images.map((img, i) => (<div key={img.id} onClick={() => setLightboxIndex(i)} style={{ display: "block", cursor: "zoom-in", overflow: "hidden" }}><img src={img.dataUrl} alt={img.name} style={{ display: "block", width: "100%", height: images.length === 1 ? "auto" : "200px", objectFit: images.length === 1 ? "contain" : "cover", background: T.bgCardHover }} /></div>))}</div>}
      {lightboxIndex !== null && <ImageLightbox images={images} startIndex={lightboxIndex} comments={comments} getProfilePhoto={getProfilePhoto} onClose={() => setLightboxIndex(null)} />}
      {files.map(f => (<a key={f.id} href={f.dataUrl} download={f.name} style={{ display: "flex", alignItems: "center", gap: 8, padding: "8px 18px", background: T.accentBg, borderTop: `1px solid ${T.border}`, textDecoration: "none" }}><span style={{ fontSize: 16 }}>{f.type?.includes("pdf") ? "📄" : "📝"}</span><span style={{ fontFamily: "Poppins, sans-serif", fontSize: 12, fontWeight: 600, color: T.text, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{f.name}</span><span style={{ fontFamily: "Poppins, sans-serif", fontSize: 11, color: T.accent, marginLeft: "auto" }}>↓</span></a>))}
      <div style={{ padding: "8px 18px 6px", display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap", borderTop: `1px solid ${T.border}` }}>
        {REACTION_EMOJIS.map(r => { const count = (reactions[r.emoji] || new Set()).size; const isMine = myReactions.has(r.emoji); const whoReacted = [...(reactions[r.emoji] || new Set())]; const tooltipText = whoReacted.length === 0 ? r.label : whoReacted.length <= 3 ? `${r.label} · ${whoReacted.join(", ")}` : `${r.label} · ${whoReacted.slice(0, 2).join(", ")} +${whoReacted.length - 2} more`; return (<div key={r.emoji} style={{ position: "relative", display: "inline-flex" }}><button onClick={() => onReact?.(r.emoji)} onMouseEnter={e => { const tip = e.currentTarget.parentNode.querySelector(".reaction-tip"); if (tip) { tip.style.opacity = "1"; tip.style.transform = "translateX(-50%) translateY(-4px)"; } if (!isMine) e.currentTarget.style.background = T.bgCardHover; }} onMouseLeave={e => { const tip = e.currentTarget.parentNode.querySelector(".reaction-tip"); if (tip) { tip.style.opacity = "0"; tip.style.transform = "translateX(-50%) translateY(0px)"; } if (!isMine) e.currentTarget.style.background = "transparent"; }} style={{ display: "flex", alignItems: "center", gap: 4, padding: count > 0 ? "4px 10px" : "4px 8px", borderRadius: 20, fontSize: 14, cursor: "pointer", border: `1.5px solid ${isMine ? accentColor : T.border}`, background: isMine ? tagBg : "transparent", transition: "all 0.15s", fontFamily: "Poppins, sans-serif" }}>{r.emoji}{count > 0 && <span style={{ fontSize: 11, fontWeight: 700, color: isMine ? accentColor : T.textMuted }}>{count}</span>}</button><div className="reaction-tip" style={{ position: "absolute", bottom: "calc(100% + 8px)", left: "50%", transform: "translateX(-50%) translateY(0px)", background: B.dark, color: "#fff", fontFamily: "Poppins, sans-serif", fontSize: 11, fontWeight: 600, padding: "5px 10px", borderRadius: 8, whiteSpace: "nowrap", pointerEvents: "none", zIndex: 50, opacity: 0, transition: "opacity 0.15s, transform 0.15s", boxShadow: "0 4px 12px rgba(0,0,0,0.25)" }}>{tooltipText}<div style={{ position: "absolute", top: "100%", left: "50%", transform: "translateX(-50%)", width: 0, height: 0, borderLeft: "5px solid transparent", borderRight: "5px solid transparent", borderTop: `5px solid ${B.dark}` }} /></div></div>); })}
        {totalReactions > 0 && <span style={{ fontFamily: "Poppins, sans-serif", fontSize: 11, color: T.textMuted, marginLeft: 4 }}>{totalReactions} reaction{totalReactions !== 1 ? "s" : ""}</span>}
      </div>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "flex-end", gap: 8, padding: "10px 18px", borderTop: `1px solid ${T.border}` }}>
        <span style={{ fontFamily: "Poppins, sans-serif", fontSize: 10, fontWeight: 700, padding: "3px 10px", borderRadius: 20, background: tagBg, color: tagColor, border: `1px solid ${tagBorder}`, letterSpacing: "0.03em", marginRight: "auto" }}>{tagLabel}</span>
        {isAuthor && (<><button onClick={() => setEditing(true)} style={{ padding: "5px 12px", borderRadius: 20, border: `1.5px solid ${T.border}`, background: "transparent", color: T.textMuted, fontFamily: "Poppins, sans-serif", fontSize: 12, fontWeight: 600, cursor: "pointer", transition: "all 0.15s" }} onMouseEnter={e => { e.currentTarget.style.borderColor = accentColor; e.currentTarget.style.color = accentColor; }} onMouseLeave={e => { e.currentTarget.style.borderColor = T.border; e.currentTarget.style.color = T.textMuted; }}>✏️ Edit</button><button onClick={() => { if (window.confirm("Delete this post?")) onDelete(post.id); }} style={{ padding: "5px 10px", borderRadius: 20, border: `1.5px solid ${T.border}`, background: "transparent", color: T.textMuted, fontFamily: "Poppins, sans-serif", fontSize: 12, fontWeight: 600, cursor: "pointer", transition: "all 0.15s" }} onMouseEnter={e => { e.currentTarget.style.borderColor = B.red; e.currentTarget.style.color = B.red; }} onMouseLeave={e => { e.currentTarget.style.borderColor = T.border; e.currentTarget.style.color = T.textMuted; }}>🗑️</button></>)}
        <button onClick={() => setShowComments(s => !s)} style={{ display: "flex", alignItems: "center", gap: 5, padding: "6px 14px", borderRadius: 20, border: `1.5px solid ${T.border}`, background: showComments ? T.accentBg : "transparent", color: showComments ? T.accent : T.textMuted, fontFamily: "Poppins, sans-serif", fontSize: 12, fontWeight: 600, cursor: "pointer", transition: "all 0.15s" }}>💬 {comments.length > 0 ? `${comments.length} ` : ""}{comments.length === 1 ? "comment" : "comments"}</button>
        <button onClick={handleBoost} disabled={alreadyBoosted} className={alreadyBoosted ? "" : "vv-btn-primary"} style={{ display: "flex", alignItems: "center", gap: 6, padding: "7px 18px", borderRadius: 20, border: `1.5px solid ${alreadyBoosted ? T.border : accentColor}`, background: alreadyBoosted ? T.accentBg : accentColor, color: alreadyBoosted ? T.textMuted : "#fff", fontFamily: "Poppins, sans-serif", fontSize: 12, fontWeight: 700, cursor: alreadyBoosted ? "default" : "pointer", transition: "all 0.15s", boxShadow: alreadyBoosted ? "none" : `0 2px 12px ${accentColor}44` }}>🌋 {post.eruptions || 0} {alreadyBoosted ? "erupted" : "erupt"}</button>
      </div>
      {showComments && (
        <div style={{ borderTop: `1px solid ${T.border}`, padding: "14px 18px 16px" }}>
          {comments.length === 0 && <div style={{ fontFamily: "Poppins, sans-serif", fontSize: 13, color: T.textMuted, textAlign: "center", marginBottom: 12 }}>No comments yet — be the first 🔥</div>}
          {comments.length > 0 && <div style={{ display: "flex", flexDirection: "column", gap: 10, marginBottom: 14 }}>{comments.map(c => (<div key={c.id} style={{ display: "flex", gap: 10, alignItems: "flex-start" }}><Avatar name={c.author} size={28} photoUrl={getProfilePhoto?.(c.author)} /><div style={{ flex: 1, background: T.bgCardHover, borderRadius: 12, padding: "8px 12px", border: `1px solid ${T.border}` }}><div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 3 }}><span style={{ fontFamily: "Poppins, sans-serif", fontSize: 12, fontWeight: 700, color: T.text }}>{c.author}</span><span style={{ fontFamily: "Poppins, sans-serif", fontSize: 11, color: T.textMuted }}>{timeAgo(c.timestamp)}</span>{c.edited && <span style={{ fontFamily: "Poppins, sans-serif", fontSize: 10, color: T.textMuted, fontStyle: "italic" }}>· edited</span>}{c.author === currentUserName && onEditComment && editingCommentId !== c.id && (<button onClick={() => { setEditingCommentId(c.id); setEditCommentText(c.text || ""); }} title="Edit comment" style={{ marginLeft: "auto", background: "none", border: "none", color: T.textMuted, fontSize: 12, cursor: "pointer", lineHeight: 1, padding: "0 2px", opacity: 0.5 }} onMouseEnter={e => { e.currentTarget.style.opacity = "1"; e.currentTarget.style.color = accentColor; }} onMouseLeave={e => { e.currentTarget.style.opacity = "0.5"; e.currentTarget.style.color = T.textMuted; }}>✏️</button>)}{(c.author === currentUserName || isAdmin) && onDeleteComment && (<button onClick={() => { if (window.confirm("Delete this comment?")) onDeleteComment(c.id); }} title="Delete comment" style={{ marginLeft: (c.author === currentUserName && onEditComment) ? 0 : "auto", background: "none", border: "none", color: T.textMuted, fontSize: 13, cursor: "pointer", lineHeight: 1, padding: "0 2px", opacity: 0.5 }} onMouseEnter={e => { e.currentTarget.style.opacity = "1"; e.currentTarget.style.color = B.red; }} onMouseLeave={e => { e.currentTarget.style.opacity = "0.5"; e.currentTarget.style.color = T.textMuted; }}>🗑</button>)}</div>{editingCommentId === c.id ? (<div style={{ display: "flex", flexDirection: "column", gap: 6 }}><textarea value={editCommentText} onChange={e => setEditCommentText(e.target.value)} autoFocus rows={2} style={{ width: "100%", resize: "vertical", fontFamily: "Poppins, sans-serif", fontSize: 13, padding: "6px 8px", borderRadius: 8, border: `1px solid ${accentColor}`, outline: "none", boxSizing: "border-box" }} /><div style={{ display: "flex", gap: 6, justifyContent: "flex-end" }}><button onClick={() => { setEditingCommentId(null); setEditCommentText(""); }} style={{ background: "none", border: `1px solid ${T.border}`, color: T.textMuted, fontFamily: "Poppins, sans-serif", fontSize: 11, fontWeight: 600, padding: "4px 10px", borderRadius: 8, cursor: "pointer" }}>Cancel</button><button onClick={() => { const t = editCommentText.trim(); if (t) onEditComment(c.id, t); setEditingCommentId(null); setEditCommentText(""); }} style={{ background: accentColor, border: "none", color: "#fff", fontFamily: "Poppins, sans-serif", fontSize: 11, fontWeight: 700, padding: "4px 12px", borderRadius: 8, cursor: "pointer" }}>Save</button></div></div>) : (<div style={{ fontFamily: "Poppins, sans-serif", fontSize: 13, color: T.text, lineHeight: 1.5 }}>{c.text}</div>)}</div></div>))}</div>}
          <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
            <Avatar name={currentUserName} size={28} photoUrl={currentUserPhoto} />
            <div style={{ flex: 1, display: "flex", alignItems: "center", background: T.bgCard, border: `1.5px solid ${commentInput ? accentColor : T.border}`, borderRadius: 20, overflow: "hidden", paddingRight: 4, transition: "border-color 0.15s" }}>
              <input value={commentInput} onChange={e => setCommentInput(e.target.value)} onKeyDown={e => { if (e.key === "Enter") { e.preventDefault(); handleComment(); } }} placeholder="Leave a comment…" style={{ flex: 1, padding: "9px 12px", border: "none", outline: "none", fontFamily: "Poppins, sans-serif", fontSize: 13, color: T.text, background: "transparent" }} />
              <button onClick={handleComment} disabled={!commentInput.trim()} style={{ width: 28, height: 28, borderRadius: "50%", flexShrink: 0, background: commentInput.trim() ? accentColor : T.border, border: "none", color: "#fff", cursor: commentInput.trim() ? "pointer" : "default", display: "flex", alignItems: "center", justifyContent: "center", transition: "background 0.15s" }}><svg width="11" height="11" viewBox="0 0 13 13" fill="none"><path d="M6.5 11V2M2 6.5L6.5 2L11 6.5" stroke="white" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/></svg></button>
            </div>
          </div>
        </div>
      )}
      {editing && <EditWinPostModal post={post} onClose={() => setEditing(false)} onSave={(updated) => { onEdit(updated); setEditing(false); }} />}
    </div>
  );
}

function CrossDeptSpotlight({ eruptions, currentUserDept, onNavigate, onViewProfile }) {
  const [dismissed, setDismissed] = useState(false);
  const [seed] = useState(() => Math.floor(Math.random() * 1000));
  if (dismissed) return null;
  const others = eruptions.filter(e => e.status === "approved" && e.department !== currentUserDept);
  if (!others.length) return null;
  const pick = others[seed % others.length];
  return (
    <div style={{ background: `linear-gradient(135deg, ${T.bgCard} 0%, ${T.accentBg} 100%)`, borderRadius: 16, border: `1.5px solid ${T.accentBorder}`, padding: "14px 18px", position: "relative" }}>
      <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 10 }}>
        <span style={{ fontSize: 14 }}>🔭</span>
        <span style={{ fontFamily: "Poppins, sans-serif", fontWeight: 800, fontSize: 12, color: T.text }}>From across the company</span>
        <span style={{ fontFamily: "Poppins, sans-serif", fontSize: 10, color: T.textMuted, padding: "2px 8px", borderRadius: 10, background: T.bgCard, border: `1px solid ${T.border}` }}>{pick.department}</span>
        <button onClick={() => setDismissed(true)} style={{ marginLeft: "auto", background: "none", border: "none", color: T.textMuted, fontSize: 14, cursor: "pointer" }}>✕</button>
      </div>
      <div style={{ display: "flex", gap: 10, alignItems: "flex-start" }}>
        <Avatar name={pick.honoree} size={36} />
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 6, marginBottom: 3 }}>
            <span onClick={() => onViewProfile(pick.honoree)} style={{ fontFamily: "Poppins, sans-serif", fontWeight: 700, fontSize: 13, color: T.text, cursor: "pointer" }} onMouseEnter={e => e.currentTarget.style.textDecoration = "underline"} onMouseLeave={e => e.currentTarget.style.textDecoration = "none"}>{pick.honoree}</span>
            <ValueBadge value={pick.value} />
          </div>
          <div style={{ fontFamily: "Poppins, sans-serif", fontSize: 12, color: T.textMuted, lineHeight: 1.5, display: "-webkit-box", WebkitLineClamp: 2, WebkitBoxOrient: "vertical", overflow: "hidden", marginBottom: 8 }}>{pick.story}</div>
          <button onClick={() => onNavigate(pick.id)} style={{ fontFamily: "Poppins, sans-serif", fontSize: 12, fontWeight: 700, color: T.accent, background: "none", border: "none", cursor: "pointer", padding: 0 }}>Read the full story →</button>
        </div>
      </div>
    </div>
  );
}

function HonoreeHighlight({ name, onClose }) {
  useEffect(() => { const timer = setTimeout(onClose, 6000); return () => clearTimeout(timer); }, [onClose]);
  const emp = EMPLOYEES.find(e => e.name === name);
  return (
    <div style={{ position: "fixed", inset: 0, zIndex: 9998, display: "flex", alignItems: "center", justifyContent: "center", background: "rgba(0,0,0,0.92)", flexDirection: "column" }} onClick={onClose}>
      <EruptionParticles />
      <div style={{ textAlign: "center", zIndex: 9999, animation: "popIn 0.5s cubic-bezier(0.34,1.56,0.64,1) both", padding: "0 24px" }}>
        <div style={{ width: 100, height: 100, borderRadius: "50%", background: "linear-gradient(135deg, #e73835, #ff6b35)", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 48, margin: "0 auto 24px", boxShadow: "0 0 0 6px rgba(231,56,53,0.2), 0 0 0 14px rgba(231,56,53,0.08), 0 0 60px rgba(231,56,53,0.4)", animation: "glow 2s ease-in-out infinite" }}>🌋</div>
        <div style={{ fontFamily: "'Monument Extended', Poppins, sans-serif", fontWeight: 900, fontSize: 40, color: "#fff", letterSpacing: "-0.03em", marginBottom: 8, lineHeight: 1.1 }}>{name}</div>
        <div style={{ fontFamily: "Poppins, sans-serif", fontSize: 16, color: "rgba(255,255,255,0.55)", marginBottom: 16, fontWeight: 500 }}>{[emp?.position, emp?.department].filter(Boolean).join(" · ")}</div>
        <div style={{ display: "inline-flex", alignItems: "center", gap: 8, padding: "10px 24px", borderRadius: 30, background: "rgba(231,56,53,0.18)", border: "1px solid rgba(231,56,53,0.4)", marginBottom: 32 }}><span style={{ fontSize: 18 }}>🔥</span><span style={{ fontFamily: "Poppins, sans-serif", fontSize: 15, color: "#ff8c8a", fontWeight: 700 }}>Just got nominated</span></div>
        <div style={{ fontFamily: "Poppins, sans-serif", fontSize: 12, color: "rgba(255,255,255,0.2)", display: "block" }}>Click anywhere to continue</div>
      </div>
    </div>
  );
}



function getTenureYears(name) {
  if (!name) return null;
  const entry = SEED_ANNIVERSARIES.find(a => a.name.toLowerCase() === name.toLowerCase());
  if (!entry) return null;
  const start = new Date(entry.startDate + "T00:00:00");
  const now = new Date();
  const years = now.getFullYear() - start.getFullYear() -
    (now < new Date(now.getFullYear(), start.getMonth(), start.getDate()) ? 1 : 0);
  return years > 0 ? years : null;
}

function TenureBadge({ name, size = "md" }) {
  const years = getTenureYears(name);
  if (!years) return null;
  const MILESTONES = {
    1:  { label: "1 YR",  bg: "#e8f4fd", color: "#145365", border: "#a8d4e8", icon: "🌱" },
    2:  { label: "2 YRS", bg: "#e8f8f0", color: "#15803d", border: "#94d4b4", icon: "🌿" },
    3:  { label: "3 YRS", bg: "#fff3e0", color: "#9c5a00", border: "#ffc966", icon: "🔥" },
    4:  { label: "4 YRS", bg: "#f0eaff", color: "#7c3aed", border: "#c4a8f0", icon: "💎" },
    5:  { label: "5 YRS", bg: "#fdeaea", color: "#e73835", border: "#f5b8b8", icon: "⭐" },
    6:  { label: "6 YRS", bg: "#fff0f7", color: "#db2777", border: "#fbcfe8", icon: "🏆" },
    7:  { label: "7 YRS", bg: "#fdeaea", color: "#c02b29", border: "#f5b8b8", icon: "🥇" },
    8:  { label: "8 YRS", bg: "#e8f4fd", color: "#0a4a8a", border: "#a8d4e8", icon: "🌋" },
    9:  { label: "9 YRS", bg: "#f0eaff", color: "#5b21b6", border: "#c4a8f0", icon: "🌟" },
    10: { label: "10 YRS",bg: "#1a1a2e", color: "#f59e0b", border: "#f59e0b", icon: "👑" },
  };
  const key = Math.min(years, 10);
  const m = MILESTONES[key];
  if (!m) return null;
  const isSmall = size === "sm";
  const isLarge = size === "lg";
  return (
    <span title={`${years} year${years !== 1 ? "s" : ""} at Lava`} style={{
      display: "inline-flex", alignItems: "center", gap: isSmall ? 2 : 3,
      padding: isSmall ? "1px 5px" : isLarge ? "4px 10px" : "2px 7px",
      borderRadius: 20, background: m.bg, color: m.color, border: `1px solid ${m.border}`,
      fontSize: isSmall ? 9 : isLarge ? 12 : 10, fontWeight: 800,
      fontFamily: "Poppins, sans-serif", letterSpacing: "0.03em",
      whiteSpace: "nowrap", flexShrink: 0, cursor: "default",
    }}>
      {m.icon} {m.label}
    </span>
  );
}

function LavaLogoSVG({ color = "#fff", size = 40 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 40 40" fill="none" xmlns="http://www.w3.org/2000/svg">
      <circle cx="20" cy="4" r="2.5" fill={color}/>
      <rect x="19" y="6" width="2" height="5" fill={color}/>
      <path d="M8 14 C8 11.8 9.8 10 12 10 L28 10 C30.2 10 32 11.8 32 14 L32 28 C32 30.2 30.2 32 28 32 L12 32 C9.8 32 8 30.2 8 28 Z" fill={color}/>
      <rect x="8" y="10" width="4" height="22" rx="1" fill={color}/>
      <rect x="8" y="29" width="10" height="4" rx="1" fill={color}/>
      <path d="M32 10 L32 32 C35 32 37 30 37 27 L37 15 C37 12 35 10 32 10 Z" fill={color}/>
      <circle cx="16.5" cy="21" r="2.2" fill={color === "#fff" ? "#e73835" : "#fff"}/>
      <circle cx="23.5" cy="21" r="2.2" fill={color === "#fff" ? "#e73835" : "#fff"}/>
    </svg>
  );
}

function EruptionCard({ eruption, onBoost, alreadyBoosted, onAddComment, onDeleteComment, onEditComment, currentUserName, currentUserPhoto, getProfilePhoto, highlighted, autoOpenComments, onCommentOpened, onViewProfile, onCardAction, reactions = {}, onReact, currentUserName2, isHot, isSpotlight, isAdmin, isSuperAdmin, onToggleSpotlight, onDelete, nominator_streak }) {
  const [erupting, setErupting] = useState(false);
  const [showComments, setShowComments] = useState(false);
  const [lightboxIndex, setLightboxIndex] = useState(null);
  const [editingCommentId, setEditingCommentId] = useState(null);
  const [editCommentText, setEditCommentText] = useState("");
  const [commentInput, setCommentInput] = useState("");
  const [commentAttachments, setCommentAttachments] = useState([]);
  const commentFileRef = useRef(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef(null);

  useEffect(() => {
    if (autoOpenComments) {
      setShowComments(true);
      if (onCommentOpened) onCommentOpened();
    }
  }, [autoOpenComments]);

  useEffect(() => {
    const handler = (e) => { if (menuRef.current && !menuRef.current.contains(e.target)) setMenuOpen(false); };
    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, []);

  const comments = eruption.comments || [];

  const handleBoost = () => {
    if (alreadyBoosted) return;
    setErupting(true);
    onBoost(eruption.id);
    setTimeout(() => setErupting(false), 2000);
  };

  const handleCommentFileAdd = (files) => {
    Array.from(files).forEach(file => {
      if (file.size > 10 * 1024 * 1024) return;
      const reader = new FileReader();
      reader.onload = (ev) => {
        setCommentAttachments(prev => [...prev, {
          id: `cf-${Date.now()}-${Math.random()}`,
          name: file.name, type: file.type, size: file.size,
          dataUrl: ev.target.result,
          isImage: file.type.startsWith("image/"),
        }]);
      };
      reader.readAsDataURL(file);
    });
  };

  const handleAddComment = () => {
    if (!commentInput.trim() && commentAttachments.length === 0) return;
    onAddComment(eruption.id, {
      id: `c-${Date.now()}`,
      author: currentUserName,
      text: commentInput.trim(),
      attachments: commentAttachments,
      timestamp: new Date().toISOString(),
    });
    setCommentInput("");
    setCommentAttachments([]);
  };

  return (
    <div
      id={`eruption-${eruption.id}`}
      style={{
        background: T.bgCard, borderRadius: 16,
        border: `2px solid ${highlighted ? T.accent : T.border}`,
        // Clip corners/images normally, but allow overflow while the ⋯ menu is open
        // so its dropdown isn't cut off by the card edge.
        overflow: menuOpen ? "visible" : "hidden",
        transition: "border-color 0.4s, box-shadow 0.4s",
        boxShadow: highlighted ? `0 0 0 4px ${T.accentBg}, 0 0 20px ${T.accent}44` : "none",
        position: "relative",
      }}
    >
      {erupting && <EruptionParticles />}

      {/* Top accent bar + badges */}
      <div style={{ position: "absolute", top: 0, left: 0, width: "100%", height: 3, background: `linear-gradient(90deg, ${B.red}, ${B.redLight})` }} />
      {/* ── Header: nominator ── */}
      <div style={{ display: "flex", gap: 12, alignItems: "flex-start", padding: "16px 20px 12px" }}>
        <Avatar name={eruption.nominator} size={44} photoUrl={getProfilePhoto ? getProfilePhoto(eruption.nominator) : null} />
        <div style={{ flex: 1, minWidth: 0 }}>
          {/* Badges inline — above the name so they never overlap */}
          {(isHot || isSpotlight) && (
            <div style={{ display: "flex", gap: 5, marginBottom: 5 }}>
              {isSpotlight && <span style={{ fontSize: 9, fontWeight: 800, fontFamily: "Poppins, sans-serif", padding: "2px 7px", borderRadius: 8, background: "#f59e0b", color: "#fff", letterSpacing: "0.05em" }}>⭐ SPOTLIGHT</span>}
              {isHot && <span style={{ fontSize: 9, fontWeight: 800, fontFamily: "Poppins, sans-serif", padding: "2px 7px", borderRadius: 8, background: B.red, color: "#fff", letterSpacing: "0.05em" }}>🔥 TRENDING</span>}
            </div>
          )}

          <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
            <span
              onClick={() => onViewProfile && onViewProfile(eruption.nominator)}
              style={{ fontFamily: "Poppins, sans-serif", fontWeight: 700, fontSize: 14, color: T.text, cursor: "pointer", textDecoration: "none" }}
              onMouseEnter={e => e.currentTarget.style.textDecoration = "underline"}
              onMouseLeave={e => e.currentTarget.style.textDecoration = "none"}
            >
              {eruption.nominator}
            </span>
            {nominator_streak > 1 && (
              <span title={`${nominator_streak}-week nomination streak`} style={{ fontSize: 10, fontWeight: 800, fontFamily: "Poppins, sans-serif", padding: "1px 7px", borderRadius: 8, background: "#fff3e0", color: "#9c5a00", border: "1px solid #ffc966" }}>
                🔥×{nominator_streak}
              </span>
            )}
            <span style={{ fontFamily: "Poppins, sans-serif", fontSize: 12, color: T.textMuted }}>nominated</span>
            <span
              onClick={() => onViewProfile && onViewProfile(eruption.honoree)}
              style={{ fontFamily: "Poppins, sans-serif", fontWeight: 700, fontSize: 14, color: T.accent, cursor: "pointer" }}
              onMouseEnter={e => e.currentTarget.style.opacity = "0.75"}
              onMouseLeave={e => e.currentTarget.style.opacity = "1"}
            >
              {eruption.honoree}
            </span>
            <TenureBadge name={eruption.honoree} size="sm" />
            <CountryFlag country={eruption.country} />
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 6, marginTop: 3 }}>
            <span style={{ fontFamily: "Poppins, sans-serif", fontSize: 11, color: T.textMuted }}>{timeAgo(eruption.timestamp)}</span>
            <span style={{ color: T.textMuted, fontSize: 10 }}>·</span>
            <ValueBadge value={eruption.value} />
          </div>
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 6, flexShrink: 0 }}>
          <VolcanoIcon size={24} erupting={erupting} />
          {/* ── Card menu ── */}
          <div ref={menuRef} style={{ position: "relative" }}>
            <button
              onClick={() => setMenuOpen(o => !o)}
              style={{
                width: 30, height: 30, borderRadius: "50%", border: "none",
                background: menuOpen ? T.accentBg : "transparent",
                color: T.textMuted, cursor: "pointer",
                display: "flex", alignItems: "center", justifyContent: "center",
                fontSize: 18, fontWeight: 700, lineHeight: 1,
                transition: "background 0.15s",
              }}
              title="More options"
            >
              ···
            </button>
            {menuOpen && (
              <div style={{
                position: "absolute", top: 34, right: 0, zIndex: 200,
                background: T.bgCard, borderRadius: 12,
                border: `1px solid ${T.border}`,
                boxShadow: "0 8px 28px rgba(0,0,0,0.15)",
                minWidth: 210, overflow: "hidden",
              }}>
                {[
                  { key: "report",    icon: "🚩", label: "Report this shoutout",         desc: "Something feels off here",        color: B.red },
                  { key: "message",   icon: "💬", label: "Send anonymous message",        desc: "Reach the PH Director privately",  color: B.teal },
                  { key: "suggest",   icon: "💡", label: "Submit a suggestion",           desc: "Share an idea with leadership",    color: "#7c3aed" },
                  ...(isAdmin ? [{ key: "spotlight", icon: isSpotlight ? "⭐" : "☆", label: isSpotlight ? "Remove from spotlight" : "Add to spotlight", desc: "Feature this at the top of the wall", color: "#f59e0b" }] : []),
                  // Same super_admin-only restriction as the Approval Queue's
                  // own delete button (not just isAdmin) — deliberately kept
                  // tighter than "Add to spotlight" above.
                  ...(isSuperAdmin ? [{ key: "delete", icon: "🗑️", label: "Delete this nomination", desc: "Removes it from the wall for good", color: B.red }] : []),
                ].map((item, i, arr) => (
                  <button
                    key={item.key}
                    onClick={() => {
                      setMenuOpen(false);
                      if (item.key === "spotlight") { onToggleSpotlight && onToggleSpotlight(); }
                      else if (item.key === "delete") { if (window.confirm(`Delete this nomination for ${eruption.honoree}? This cannot be undone.`)) onDelete && onDelete(eruption.id); }
                      else { onCardAction && onCardAction(item.key, eruption); }
                    }}
                    style={{
                      width: "100%", padding: "11px 16px", border: "none",
                      background: "transparent", textAlign: "left", cursor: "pointer",
                      borderBottom: i < arr.length - 1 ? `1px solid ${T.border}` : "none",
                      display: "flex", alignItems: "center", gap: 12,
                      transition: "background 0.12s",
                    }}
                    onMouseEnter={e => e.currentTarget.style.background = T.bgCardHover}
                    onMouseLeave={e => e.currentTarget.style.background = "transparent"}
                  >
                    <div style={{ width: 32, height: 32, borderRadius: 8, background: `${item.color}18`, border: `1px solid ${item.color}33`, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 15, flexShrink: 0 }}>
                      {item.icon}
                    </div>
                    <div>
                      <div style={{ fontFamily: "Poppins, sans-serif", fontSize: 13, fontWeight: 700, color: T.text }}>{item.label}</div>
                      <div style={{ fontFamily: "Poppins, sans-serif", fontSize: 10, color: T.textMuted }}>{item.desc}</div>
                    </div>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* ── Nominee context line (only when there's something to show) ── */}
      {(eruption.position || eruption.department) && (
        <div style={{ padding: "0 20px 10px" }}>
          <span style={{ fontFamily: "Poppins, sans-serif", fontSize: 12, color: T.textMuted }}>
            {[eruption.position, eruption.department].filter(Boolean).join(" · ")}
          </span>
        </div>
      )}

      {/* ── Caption / story ── */}
      {eruption.isAnniversary && eruption.pubmatConfig ? (
        <div style={{ padding: "0 20px 8px" }}>
          <InlinePubMat eruption={eruption} />
        </div>
      ) : (
        <div style={{ padding: "0 20px 14px" }}>
          <p style={{
            fontFamily: "Poppins, sans-serif", fontSize: 14,
            color: T.text, lineHeight: 1.65, margin: 0,
          }}>
            "{eruption.story}"
          </p>
        </div>
      )}

      {/* ── Attachments: full-width, max 320px tall, natural aspect ── */}
      {eruption.attachments && eruption.attachments.length > 0 && (
        <div style={{ borderTop: `1px solid ${T.border}`, borderBottom: `1px solid ${T.border}`, overflow: "hidden", marginBottom: 0 }}>
          {eruption.attachments.filter(a => a.isImage).length > 0 && (() => {
            const imgs = eruption.attachments.filter(a => a.isImage);
            return (
              <div style={{
                display: "grid",
                gridTemplateColumns: imgs.length === 1 ? "1fr" : "1fr 1fr",
                gap: 2,
              }}>
                {imgs.map((img, i) => (
                  <div key={img.id} onClick={() => setLightboxIndex(i)}
                    style={{ display: "block", overflow: "hidden", cursor: "zoom-in", maxHeight: 280 }}>
                    <img src={img.dataUrl} alt={img.name} style={{
                      width: "100%", height: imgs.length === 1 ? "auto" : "280px",
                      maxHeight: imgs.length === 1 ? 280 : "none",
                      objectFit: imgs.length === 1 ? "contain" : "cover",
                      display: "block", background: T.bgCardHover,
                    }} />
                  </div>
                ))}
                {lightboxIndex !== null && <ImageLightbox images={imgs} startIndex={lightboxIndex} comments={eruption.comments || []} getProfilePhoto={getProfilePhoto} onClose={() => setLightboxIndex(null)} />}
              </div>
            );
          })()}
          {eruption.attachments.filter(a => !a.isImage).map(f => (
            <a key={f.id} href={f.dataUrl} download={f.name}
              style={{ display: "flex", alignItems: "center", gap: 10, padding: "10px 20px", background: T.accentBg, borderTop: `1px solid ${T.border}`, textDecoration: "none" }}>
              <span style={{ fontSize: 18 }}>{f.type?.includes("pdf") ? "📄" : f.name.endsWith(".xlsx") || f.name.endsWith(".csv") ? "📊" : "📝"}</span>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontFamily: "Poppins, sans-serif", fontSize: 12, fontWeight: 600, color: T.text, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{f.name}</div>
              </div>
              <span style={{ fontFamily: "Poppins, sans-serif", fontSize: 11, color: T.accent, fontWeight: 600 }}>↓</span>
            </a>
          ))}
        </div>
      )}

      {/* ── Reactions ── */}
      {(() => {
        const REACTION_EMOJIS = [
          { emoji: "🔥", label: "On Fire" },
          { emoji: "❤️", label: "Love this" },
          { emoji: "💪", label: "Inspired" },
          { emoji: "👏", label: "Applause" },
          { emoji: "😮", label: "Wow" },
        ];
        const totalReactions = Object.values(reactions).reduce((s, v) => s + v.size, 0);
        const myReactions = new Set(
          REACTION_EMOJIS.filter(r => (reactions[r.emoji] || new Set()).has(currentUserName2 || currentUserName)).map(r => r.emoji)
        );
        return (
          <div style={{ padding: "8px 20px 6px", display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap", borderTop: `1px solid ${T.border}` }}>
            {REACTION_EMOJIS.map(r => {
              const count = (reactions[r.emoji] || new Set()).size;
              const isMine = myReactions.has(r.emoji);
              const whoReacted = [...(reactions[r.emoji] || new Set())];
              const tooltipText = whoReacted.length === 0
                ? r.label
                : whoReacted.length <= 3
                  ? `${r.label} · ${whoReacted.join(", ")}`
                  : `${r.label} · ${whoReacted.slice(0, 2).join(", ")} +${whoReacted.length - 2} more`;
              return (
                <div key={r.emoji} style={{ position: "relative", display: "inline-flex" }}>
                  <button
                    onClick={() => onReact && onReact(r.emoji)}
                    onMouseEnter={e => {
                      const tip = e.currentTarget.parentNode.querySelector(".reaction-tip");
                      if (tip) { tip.style.opacity = "1"; tip.style.transform = "translateX(-50%) translateY(-4px)"; }
                      if (!isMine) e.currentTarget.style.background = T.bgCardHover;
                    }}
                    onMouseLeave={e => {
                      const tip = e.currentTarget.parentNode.querySelector(".reaction-tip");
                      if (tip) { tip.style.opacity = "0"; tip.style.transform = "translateX(-50%) translateY(0px)"; }
                      if (!isMine) e.currentTarget.style.background = "transparent";
                    }}
                    style={{
                      display: "flex", alignItems: "center", gap: 4,
                      padding: count > 0 ? "4px 10px" : "4px 8px",
                      borderRadius: 20, fontSize: 14, cursor: "pointer",
                      border: `1.5px solid ${isMine ? T.accent : T.border}`,
                      background: isMine ? T.accentBg : "transparent",
                      transition: "all 0.15s",
                      fontFamily: "Poppins, sans-serif",
                    }}
                  >
                    {r.emoji}
                    {count > 0 && <span style={{ fontSize: 11, fontWeight: 700, color: isMine ? T.accent : T.textMuted }}>{count}</span>}
                  </button>
                  {/* Tooltip — centered on the wrapper, not the button */}
                  <div className="reaction-tip" style={{
                    position: "absolute",
                    bottom: "calc(100% + 8px)",
                    left: "50%",
                    transform: "translateX(-50%) translateY(0px)",
                    background: B.dark, color: "#fff",
                    fontFamily: "Poppins, sans-serif", fontSize: 11, fontWeight: 600,
                    padding: "5px 10px", borderRadius: 8, whiteSpace: "nowrap",
                    pointerEvents: "none", zIndex: 50,
                    opacity: 0, transition: "opacity 0.15s, transform 0.15s",
                    boxShadow: "0 4px 12px rgba(0,0,0,0.25)",
                  }}>
                    {tooltipText}
                    <div style={{
                      position: "absolute", top: "100%", left: "50%", transform: "translateX(-50%)",
                      width: 0, height: 0,
                      borderLeft: "5px solid transparent",
                      borderRight: "5px solid transparent",
                      borderTop: `5px solid ${B.dark}`,
                    }} />
                  </div>
                </div>
              );
            })}
            {totalReactions > 0 && (
              <span style={{ fontFamily: "Poppins, sans-serif", fontSize: 11, color: T.textMuted, marginLeft: 4 }}>
                {totalReactions} reaction{totalReactions !== 1 ? "s" : ""}
              </span>
            )}
          </div>
        );
      })()}

      {/* ── Action bar ── */}
      <div style={{ display: "flex", alignItems: "center", justifyContent: "flex-end", gap: 8, padding: "12px 20px", borderTop: `1px solid ${T.border}` }}>
        <button
          onClick={() => setShowComments(s => !s)}
          style={{
            display: "flex", alignItems: "center", gap: 5,
            padding: "6px 14px", borderRadius: 20,
            border: `1.5px solid ${T.border}`,
            background: showComments ? T.accentBg : "transparent",
            color: showComments ? T.accent : T.textMuted,
            fontFamily: "Poppins, sans-serif", fontSize: 12, fontWeight: 600,
            cursor: "pointer", transition: "all 0.15s",
          }}
        >
          💬 {comments.length > 0 ? `${comments.length} ` : ""}{comments.length === 1 ? "comment" : "comments"}
        </button>
        <button
          onClick={handleBoost}
          disabled={alreadyBoosted}
          style={{
            display: "flex", alignItems: "center", gap: 6,
            padding: "6px 16px", borderRadius: 20,
            border: `1.5px solid ${alreadyBoosted ? T.border : T.accent}`,
            background: alreadyBoosted ? T.accentBg : "transparent",
            color: alreadyBoosted ? T.textMuted : T.accent,
            fontFamily: "Poppins, sans-serif", fontSize: 12, fontWeight: 700,
            cursor: alreadyBoosted ? "default" : "pointer",
            transition: "all 0.15s",
          }}
          onMouseEnter={e => { if (!alreadyBoosted) { e.currentTarget.style.background = T.accent; e.currentTarget.style.color = "#fff"; } }}
          onMouseLeave={e => { if (!alreadyBoosted) { e.currentTarget.style.background = "transparent"; e.currentTarget.style.color = T.accent; } }}
        >
          🌋 {eruption.eruptions} {alreadyBoosted ? "erupted" : "erupt"}
        </button>
      </div>

      {showComments && (
        <div style={{ borderTop: `1px solid ${T.border}`, padding: "14px 20px 16px" }}>
          {comments.length > 0 && (
            <div style={{ display: "flex", flexDirection: "column", gap: 10, marginBottom: 14 }}>
              {comments.map(c => (
                <div key={c.id} style={{ display: "flex", gap: 10, alignItems: "flex-start" }}>
                  <Avatar name={c.author} size={28} photoUrl={getProfilePhoto ? getProfilePhoto(c.author) : null} />
                  <div style={{ flex: 1, background: T.bgCardHover, borderRadius: 12, padding: "8px 12px", border: `1px solid ${T.border}` }}>
                    <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 3 }}>
                      <span style={{ fontFamily: "Poppins, sans-serif", fontSize: 12, fontWeight: 700, color: T.text }}>{c.author}</span>
                      <span style={{ fontFamily: "Poppins, sans-serif", fontSize: 11, color: T.textMuted }}>{timeAgo(c.timestamp)}</span>
                      {c.edited && <span style={{ fontFamily: "Poppins, sans-serif", fontSize: 10, color: T.textMuted, fontStyle: "italic" }}>· edited</span>}
                      {c.author === currentUserName && onEditComment && editingCommentId !== c.id && (
                        <button onClick={() => { setEditingCommentId(c.id); setEditCommentText(c.text || ""); }} title="Edit comment"
                          style={{ marginLeft: "auto", background: "none", border: "none", color: T.textMuted, fontSize: 12, cursor: "pointer", lineHeight: 1, padding: "0 2px", opacity: 0.5 }}
                          onMouseEnter={e => { e.currentTarget.style.opacity = "1"; e.currentTarget.style.color = T.accent; }}
                          onMouseLeave={e => { e.currentTarget.style.opacity = "0.5"; e.currentTarget.style.color = T.textMuted; }}
                        >✏️</button>
                      )}
                      {(c.author === currentUserName || isAdmin) && onDeleteComment && (
                        <button onClick={() => { if (window.confirm("Delete this comment?")) onDeleteComment(c.id); }} title="Delete comment"
                          style={{ marginLeft: (c.author === currentUserName && onEditComment) ? 0 : "auto", background: "none", border: "none", color: T.textMuted, fontSize: 13, cursor: "pointer", lineHeight: 1, padding: "0 2px", opacity: 0.5 }}
                          onMouseEnter={e => { e.currentTarget.style.opacity = "1"; e.currentTarget.style.color = B.red; }}
                          onMouseLeave={e => { e.currentTarget.style.opacity = "0.5"; e.currentTarget.style.color = T.textMuted; }}
                        >🗑</button>
                      )}
                    </div>
                    {editingCommentId === c.id ? (
                      <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                        <textarea value={editCommentText} onChange={e => setEditCommentText(e.target.value)} autoFocus rows={2}
                          style={{ width: "100%", resize: "vertical", fontFamily: "Poppins, sans-serif", fontSize: 13, padding: "6px 8px", borderRadius: 8, border: `1px solid ${T.accent}`, outline: "none", boxSizing: "border-box" }} />
                        <div style={{ display: "flex", gap: 6, justifyContent: "flex-end" }}>
                          <button onClick={() => { setEditingCommentId(null); setEditCommentText(""); }}
                            style={{ background: "none", border: `1px solid ${T.border}`, color: T.textMuted, fontFamily: "Poppins, sans-serif", fontSize: 11, fontWeight: 600, padding: "4px 10px", borderRadius: 8, cursor: "pointer" }}>Cancel</button>
                          <button onClick={() => { const t = editCommentText.trim(); if (t) { onEditComment(c.id, t); } setEditingCommentId(null); setEditCommentText(""); }}
                            style={{ background: T.accent, border: "none", color: "#fff", fontFamily: "Poppins, sans-serif", fontSize: 11, fontWeight: 700, padding: "4px 12px", borderRadius: 8, cursor: "pointer" }}>Save</button>
                        </div>
                      </div>
                    ) : c.text && <div style={{ fontFamily: "Poppins, sans-serif", fontSize: 13, color: T.text, lineHeight: 1.5, marginBottom: c.attachments?.length ? 8 : 0 }}>{c.text}</div>}
                    {/* Comment attachments */}
                    {c.attachments?.filter(a => a.isImage).length > 0 && (
                      <div style={{ display: "grid", gridTemplateColumns: c.attachments.filter(a => a.isImage).length === 1 ? "1fr" : "1fr 1fr", gap: 4, borderRadius: 8, overflow: "hidden", marginTop: 4 }}>
                        {c.attachments.filter(a => a.isImage).map(img => (
                          <a key={img.id} href={img.dataUrl} target="_blank" rel="noreferrer" style={{ display: "block", cursor: "zoom-in" }}>
                            <img src={img.dataUrl} alt={img.name} style={{ width: "100%", maxHeight: 180, objectFit: "cover", display: "block", borderRadius: 6 }} />
                          </a>
                        ))}
                      </div>
                    )}
                    {c.attachments?.filter(a => !a.isImage).map(f => (
                      <a key={f.id} href={f.dataUrl} download={f.name} style={{ display: "flex", alignItems: "center", gap: 6, marginTop: 6, padding: "5px 10px", background: T.bg, borderRadius: 8, border: `1px solid ${T.border}`, textDecoration: "none" }}>
                        <span style={{ fontSize: 14 }}>{f.type?.includes("pdf") ? "📄" : "📎"}</span>
                        <span style={{ fontFamily: "Poppins, sans-serif", fontSize: 11, color: T.accent, fontWeight: 600, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{f.name}</span>
                        <span style={{ fontFamily: "Poppins, sans-serif", fontSize: 10, color: T.textMuted, marginLeft: "auto" }}>↓</span>
                      </a>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}

          {comments.length === 0 && (
            <div style={{ fontFamily: "Poppins, sans-serif", fontSize: 13, color: T.textMuted, marginBottom: 12, textAlign: "center" }}>
              No comments yet — be the first to say something 🔥
            </div>
          )}

          {/* Attachment previews above input */}
          {commentAttachments.length > 0 && (
            <div style={{ marginBottom: 8, display: "flex", gap: 6, flexWrap: "wrap" }}>
              {commentAttachments.map(a => (
                <div key={a.id} style={{ position: "relative" }}>
                  {a.isImage ? (
                    <img src={a.dataUrl} alt={a.name} style={{ width: 56, height: 56, borderRadius: 8, objectFit: "cover", border: `1.5px solid ${T.border}` }} />
                  ) : (
                    <div style={{ width: 56, height: 56, borderRadius: 8, border: `1.5px solid ${T.border}`, background: T.bgCardHover, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", fontSize: 18 }}>
                      📎
                      <span style={{ fontFamily: "Poppins, sans-serif", fontSize: 8, color: T.textMuted, marginTop: 2, maxWidth: 50, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{a.name}</span>
                    </div>
                  )}
                  <button onClick={() => setCommentAttachments(prev => prev.filter(f => f.id !== a.id))}
                    style={{ position: "absolute", top: -5, right: -5, width: 18, height: 18, borderRadius: "50%", background: B.red, border: "none", color: "#fff", fontSize: 11, cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center", lineHeight: 1 }}>×</button>
                </div>
              ))}
            </div>
          )}

          <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
            <Avatar name={currentUserName} size={28} photoUrl={currentUserPhoto || null} />
            <div style={{ flex: 1, display: "flex", alignItems: "center", background: T.bgCard, border: `1.5px solid ${(commentInput || commentAttachments.length) ? T.accent : T.border}`, borderRadius: 20, transition: "border-color 0.15s", overflow: "hidden", paddingRight: 4, gap: 2 }}>
              {/* Paperclip */}
              <button
                onClick={() => commentFileRef.current?.click()}
                style={{ width: 32, height: 32, flexShrink: 0, background: "none", border: "none", color: T.textMuted, cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 16, marginLeft: 4 }}
                title="Attach file or image"
              >📎</button>
              <input ref={commentFileRef} type="file" multiple accept="image/*,.pdf,.doc,.docx,.txt" onChange={e => handleCommentFileAdd(e.target.files)} style={{ display: "none" }} />
              <input
                value={commentInput}
                onChange={e => setCommentInput(e.target.value)}
                onKeyDown={e => { if (e.key === "Enter") { e.preventDefault(); handleAddComment(); } }}
                placeholder="Leave a comment..."
                style={{ flex: 1, padding: "10px 6px", border: "none", outline: "none", fontFamily: "Poppins, sans-serif", fontSize: 13, color: T.text, background: "transparent" }}
              />
              <button
                onClick={handleAddComment}
                disabled={!commentInput.trim() && commentAttachments.length === 0}
                style={{
                  width: 30, height: 30, borderRadius: "50%", flexShrink: 0,
                  background: (commentInput.trim() || commentAttachments.length) ? T.accent : T.border,
                  border: "none", color: "#fff",
                  cursor: (commentInput.trim() || commentAttachments.length) ? "pointer" : "default",
                  display: "flex", alignItems: "center", justifyContent: "center",
                  transition: "background 0.15s", padding: 0,
                }}
              >
                <svg width="13" height="13" viewBox="0 0 13 13" fill="none">
                  <path d="M6.5 11V2M2 6.5L6.5 2L11 6.5" stroke="white" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/>
                </svg>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function FileAttachmentZone({ attachments, onAdd, onRemove }) {
  const fileRef = useRef(null);
  const [dragging, setDragging] = useState(false);

  const processFiles = (files) => {
    Array.from(files).forEach(file => {
      if (file.size > 10 * 1024 * 1024) return; // 10MB cap per file
      const reader = new FileReader();
      reader.onload = (e) => {
        onAdd({
          id: `f-${Date.now()}-${Math.random()}`,
          name: file.name,
          type: file.type,
          size: file.size,
          dataUrl: e.target.result,
          isImage: file.type.startsWith("image/"),
        });
      };
      reader.readAsDataURL(file);
    });
  };

  const handleDrop = (e) => {
    e.preventDefault();
    setDragging(false);
    processFiles(e.dataTransfer.files);
  };

  const formatSize = (bytes) => {
    if (bytes < 1024) return bytes + " B";
    if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + " KB";
    return (bytes / (1024 * 1024)).toFixed(1) + " MB";
  };

  const images = attachments.filter(a => a.isImage);
  const files = attachments.filter(a => !a.isImage);

  return (
    <div style={{ marginBottom: 14 }}>
      <div style={{ fontFamily: "Poppins, sans-serif", fontSize: 12, fontWeight: 600, color: T.textMuted, marginBottom: 8, textTransform: "uppercase", letterSpacing: "0.05em" }}>
        Attachments <span style={{ fontWeight: 400, textTransform: "none", letterSpacing: 0, color: T.textMuted }}>(optional — screenshots, docs, up to 10 MB each)</span>
      </div>

      <div
        onDragOver={e => { e.preventDefault(); setDragging(true); }}
        onDragLeave={() => setDragging(false)}
        onDrop={handleDrop}
        onClick={() => fileRef.current.click()}
        style={{
          border: `2px dashed ${dragging ? T.accent : T.border}`,
          borderRadius: 12, padding: "16px 20px",
          textAlign: "center", cursor: "pointer",
          background: dragging ? T.accentBg : T.bgCardHover,
          transition: "all 0.15s",
          marginBottom: attachments.length ? 12 : 0,
        }}
      >
        <div style={{ fontSize: 22, marginBottom: 4 }}>📎</div>
        <div style={{ fontFamily: "Poppins, sans-serif", fontSize: 13, color: T.textMuted }}>
          Drop files here or <span style={{ color: T.accent, fontWeight: 700 }}>click to browse</span>
        </div>
        <div style={{ fontFamily: "Poppins, sans-serif", fontSize: 11, color: T.textMuted, marginTop: 2 }}>
          Images, PDFs, docs — anything that tells the story
        </div>
        <input ref={fileRef} type="file" multiple accept="image/*,.pdf,.doc,.docx,.txt,.xlsx,.csv"
          style={{ display: "none" }}
          onChange={e => processFiles(e.target.files)} />
      </div>

      {images.length > 0 && (
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(100px, 1fr))", gap: 8, marginBottom: files.length ? 8 : 0 }}>
          {images.map(img => (
            <div key={img.id} style={{ position: "relative", borderRadius: 10, overflow: "hidden", aspectRatio: "1", border: `1.5px solid ${T.border}` }}>
              <img src={img.dataUrl} alt={img.name} style={{ width: "100%", height: "100%", objectFit: "cover" }} />
              <div style={{ position: "absolute", bottom: 0, left: 0, right: 0, background: "rgba(0,0,0,0.55)", padding: "4px 6px" }}>
                <div style={{ fontFamily: "Poppins, sans-serif", fontSize: 10, color: "#fff", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{img.name}</div>
              </div>
              <button onClick={(e) => { e.stopPropagation(); onRemove(img.id); }}
                style={{ position: "absolute", top: 4, right: 4, width: 20, height: 20, borderRadius: "50%", background: "rgba(0,0,0,0.6)", border: "none", color: "#fff", fontSize: 12, cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center", lineHeight: 1 }}>
                ×
              </button>
            </div>
          ))}
        </div>
      )}

      {files.length > 0 && (
        <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
          {files.map(f => (
            <div key={f.id} style={{ display: "flex", alignItems: "center", gap: 10, padding: "8px 12px", background: T.accentBg, borderRadius: 10, border: `1px solid ${T.border}` }}>
              <span style={{ fontSize: 18 }}>
                {f.type.includes("pdf") ? "📄" : f.type.includes("sheet") || f.name.endsWith(".xlsx") || f.name.endsWith(".csv") ? "📊" : "📝"}
              </span>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontFamily: "Poppins, sans-serif", fontSize: 13, fontWeight: 600, color: T.text, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{f.name}</div>
                <div style={{ fontFamily: "Poppins, sans-serif", fontSize: 11, color: T.textMuted }}>{formatSize(f.size)}</div>
              </div>
              <button onClick={() => onRemove(f.id)} style={{ background: "none", border: "none", color: "#ccc", fontSize: 18, cursor: "pointer", flexShrink: 0 }}>×</button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function NominateModal({ onClose, onSubmit, loggedInUser, eruptions, employees = EMPLOYEES, prefill = null }) {
  const [honoree, setHonoree] = useState(prefill?.honoree || "");
  const [nominator, setNominator] = useState(loggedInUser?.name || "");
  const [value, setValue] = useState(prefill?.value || "");
  const [story, setStory] = useState("");
  const [nomSearch, setNomSearch] = useState("");
  const [step, setStep] = useState(prefill ? 3 : 1); // Jump to story step when editing a revision
  const [generating, setGenerating] = useState(false);
  const [aiStory, setAiStory] = useState("");
  const [storyInput, setStoryInput] = useState(prefill?.story || "");
  const [attachments, setAttachments] = useState([]);

  // Who can be CELEBRATED is a different, broader roster than who can use
  // Victory Volcano (`employees`, still used for the nominator field below)
  // — every active internal staffer plus every active VA, from Internal
  // Data / Main Dashboard's own rosters, not just phd-eligible people.
  // honoreeType: "" | "internal" | "va" — picking one picks which list the
  // second dropdown shows; switching types clears the picked name so a
  // stale selection from the other list can never linger.
  const [honoreeType, setHonoreeType] = useState("");
  const [internalRoster, setInternalRoster] = useState([]);
  const [vaRoster, setVaRoster] = useState([]);
  const [rosterLoading, setRosterLoading] = useState(true);
  useEffect(() => {
    let cancelled = false;
    let token = null;
    try { token = JSON.parse(localStorage.getItem("lava_vv_identity") || "null")?.token || null; } catch {}
    if (!token) { setRosterLoading(false); return; }
    fetch("/api/va-session", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "vvNominationRoster", token }),
    }).then(r => r.json()).then(data => {
      if (cancelled) return;
      if (data && data.ok) { setInternalRoster(data.internal || []); setVaRoster(data.vas || []); }
    }).catch(() => {}).finally(() => { if (!cancelled) setRosterLoading(false); });
    return () => { cancelled = true; };
  }, []);
  // Editing a revision (prefill) already has an honoree name but not which
  // list it came from — once both rosters are in, figure that out so the
  // dropdowns open pre-selected instead of blank.
  useEffect(() => {
    if (!prefill?.honoree || honoreeType) return;
    if (internalRoster.some(p => p.name === prefill.honoree)) setHonoreeType("internal");
    else if (vaRoster.some(p => p.name === prefill.honoree)) setHonoreeType("va");
  }, [prefill, internalRoster, vaRoster, honoreeType]);
  const honoreeOptions = honoreeType === "internal" ? internalRoster : honoreeType === "va" ? vaRoster : [];
  const selectedEmp = honoreeOptions.find(p => p.name === honoree);

  const filteredNom = employees.filter(e =>
    e.name.toLowerCase().includes(nomSearch.toLowerCase())
  ).slice(0, 5);

  const selectedNom = employees.find(e => e.name === nominator);

  // Check if honoree already has a pending/approved nomination this week
  const weekAgo = Date.now() - 7 * 86400000;
  const recentNoms = eruptions ? eruptions.filter(e =>
    e.honoree === honoree &&
    ["pending", "approved"].includes(e.status) &&
    new Date(e.timestamp) > weekAgo
  ) : [];

  // ── Spine Anthropic proxy ─────────────────────────────────────────────────
  // Per spine contract: Anthropic key never reaches the browser.
  // The spine's proxy endpoint handles auth. Set this when the spine proxy is live.
  // See: 00_SPINE_CONTRACT.md — "The brain / Anthropic proxy"
  // SPINE_AI_PROXY_URL / SPINE_AI_READY are module-level constants (top of file)

  const handleGenerateStory = async () => {
    if (!storyInput || !honoree || !value) return;
    if (!SPINE_AI_READY) {
      setAiStory("AI drafter not available yet — the spine's Anthropic proxy isn't live. Write your nomination below.");
      return;
    }
    setGenerating(true);
    try {
      // Routes through spine proxy — no Anthropic key in the browser
      const resp = await fetch(SPINE_AI_PROXY_URL, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          system: `You write Victory Volcano nominations for Lava Automation, a US/Philippines agency. Lava's core values: Collaborative Communication, Relentless Customer Success, Courageous Attitude, High Integrity, Smart and Capable. Brand voice: calm, direct, capable, no fluff, no buzzwords, no em dashes. Write in first person from the nominator. Keep it under 80 words. Make it specific and human. Do not start with "I" — start with the action or the impact.`,
          messages: [{
            role: "user",
            content: `Write a Victory Volcano nomination for ${honoree} (${selectedEmp?.position}, ${selectedEmp?.department}) nominated by ${nominator || "a colleague"} for the core value "${value}". Here is what happened: ${storyInput}`,
          }],
        }),
      });
      const data = await resp.json();
      const text = data.content?.find(c => c.type === "text")?.text || "";
      setAiStory(text.replace(/^"|"$/g, ""));
    } catch (e) {
      setAiStory("Could not reach the AI proxy. Write your nomination below.");
    }
    setGenerating(false);
  };

  const finalStory = aiStory || story;

  const addAttachment = (file) => setAttachments(prev => [...prev, file]);
  const removeAttachment = (id) => setAttachments(prev => prev.filter(a => a.id !== id));

  // Draft autosave (#7) — restore an unsent nomination if the modal was closed accidentally
  useEffect(() => {
    if (prefill) return;
    (async () => {
      try {
        const d = await window.storage.get("nominationDraft");
        if (d?.value) {
          const draft = JSON.parse(d.value);
          if (draft.honoree) setHonoree(draft.honoree);
          if (draft.honoreeType) setHonoreeType(draft.honoreeType);
          if (draft.value) setValue(draft.value);
          if (draft.storyInput) setStoryInput(draft.storyInput);
          if (draft.step) setStep(draft.step);
        }
      } catch {}
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    if (prefill) return;
    const t = setTimeout(() => {
      try {
        if (honoree || value || storyInput) {
          window.storage.set("nominationDraft", JSON.stringify({ honoree, honoreeType, value, storyInput, step }));
        }
      } catch {}
    }, 600);
    return () => clearTimeout(t);
  }, [honoree, honoreeType, value, storyInput, step, prefill]);

  const handleSubmit = () => {
    if (!honoree || !nominator || !value || !finalStory) return;
    try { window.storage.delete("nominationDraft"); } catch {}
    onSubmit({ honoree, nominator, value, story: finalStory, selectedEmp, attachments });
  };

  const inputStyle = {
    width: "100%", padding: "10px 14px",
    border: "1.5px solid #e0d8d0",
    borderRadius: 10, fontFamily: "Poppins, sans-serif",
    fontSize: 14, color: B.black,
    background: "#fff", outline: "none",
    boxSizing: "border-box",
  };

  const dropdownStyle = {
    position: "absolute", top: "100%", left: 0, right: 0,
    background: T.bgCard, border: `1.5px solid ${T.border}`,
    borderRadius: 10, zIndex: 100, maxHeight: 220, overflowY: "auto",
    boxShadow: "0 8px 24px rgba(0,0,0,0.12)",
  };

  return (
    <div style={{
      position: "fixed", inset: 0, background: "rgba(24,24,35,0.7)",
      zIndex: 1000, display: "flex", alignItems: "center", justifyContent: "center",
      padding: 16,
    }}>
      <div style={{
        background: T.bgCard, borderRadius: 20, width: "100%", maxWidth: 560,
        maxHeight: "90vh", overflowY: "auto",
        boxShadow: "0 24px 80px rgba(0,0,0,0.3)",
      }}>
        <div style={{ background: B.dark, borderRadius: "20px 20px 0 0", padding: "20px 24px", display: "flex", alignItems: "center", justifyContent: "space-between" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
            <VolcanoIcon size={28} erupting />
            <div>
              <div style={{ fontFamily: "Poppins, sans-serif", fontWeight: 800, fontSize: 18, color: "#fff", letterSpacing: "-0.01em" }}>
                {prefill ? "Edit & Resubmit Nomination" : "Trigger a Victory Volcano"}
              </div>
              <div style={{ fontFamily: "Poppins, sans-serif", fontSize: 12, color: "#aaa" }}>
                {prefill ? `Revising your nomination for ${prefill.honoree} — update the story and resubmit` : "Celebrate someone who showed up above and beyond"}
              </div>
            </div>
          </div>
          <button onClick={onClose} style={{ background: "none", border: "none", color: "#888", fontSize: 24, cursor: "pointer", lineHeight: 1, padding: 4 }}>×</button>
        </div>

        <div style={{ padding: "24px" }}>
          <div style={{ display: "flex", gap: 8, marginBottom: 24 }}>
            {[1, 2, 3].map(s => (
              <div key={s} style={{ flex: 1, height: 4, borderRadius: 2, background: step >= s ? T.accent : "#e8e0d8" }} />
            ))}
          </div>

          {step === 1 && (
            <div>
              <div style={{ fontFamily: "Poppins, sans-serif", fontWeight: 700, fontSize: 15, color: B.dark, marginBottom: 16 }}>
                Who are you celebrating?
              </div>

              <div style={{ marginBottom: 16, position: "relative" }}>
                <label style={{ fontFamily: "Poppins, sans-serif", fontSize: 12, fontWeight: 600, color: "#777", display: "block", marginBottom: 6, textTransform: "uppercase", letterSpacing: "0.05em" }}>
                  Celebrating
                </label>
                <select
                  style={{ ...inputStyle, marginBottom: 10, cursor: "pointer" }}
                  value={honoreeType}
                  onChange={e => { setHonoreeType(e.target.value); setHonoree(""); }}
                >
                  <option value="" disabled>Select a type...</option>
                  <option value="internal">Internal Team</option>
                  <option value="va">VA</option>
                </select>
                {honoreeType && (
                  <select
                    style={{ ...inputStyle, cursor: "pointer" }}
                    value={honoree}
                    disabled={rosterLoading}
                    onChange={e => setHonoree(e.target.value)}
                  >
                    <option value="" disabled>
                      {rosterLoading ? "Loading…" : honoreeOptions.length ? `Select ${honoreeType === "internal" ? "an internal team member" : "a VA"}...` : "No one active found"}
                    </option>
                    {honoreeOptions.map(p => (
                      <option key={p.name} value={p.name}>{p.name}{p.department ? ` — ${p.department}` : ""}</option>
                    ))}
                  </select>
                )}
                {honoree && selectedEmp && (
                  <div style={{ marginTop: 8, padding: "10px 14px", background: T.accentBg, borderRadius: 10, border: `1px solid ${T.accentBorder}`, display: "flex", alignItems: "center", gap: 10 }}>
                    <Avatar name={honoree} size={36} />
                    <div>
                      <div style={{ fontFamily: "Poppins, sans-serif", fontWeight: 700, fontSize: 14, color: T.text }}>{honoree}</div>
                      <div style={{ fontFamily: "Poppins, sans-serif", fontSize: 12, color: "#999" }}>{[selectedEmp.position, selectedEmp.department].filter(Boolean).join(" · ")}</div>
                    </div>
                    <button onClick={() => setHonoree("")} style={{ marginLeft: "auto", background: "none", border: "none", color: "#ccc", fontSize: 18, cursor: "pointer" }}>×</button>
                  </div>
                )}
                {honoree && recentNoms.length > 0 && (
                  <div style={{ marginTop: 8, padding: "9px 13px", background: "#fff8e7", borderRadius: 10, border: "1px solid #f59e0b44", display: "flex", alignItems: "center", gap: 8 }}>
                    <span style={{ fontSize: 14 }}>💡</span>
                    <span style={{ fontFamily: "Poppins, sans-serif", fontSize: 12, color: "#92400e" }}>
                      <strong>{honoree.split(" ")[0]}</strong> already has {recentNoms.length} nomination{recentNoms.length !== 1 ? "s" : ""} this week. Consider celebrating someone who hasn't been recognised yet.
                    </span>
                  </div>
                )}
              </div>

              <div style={{ marginBottom: 20, position: "relative" }}>
                <label style={{ fontFamily: "Poppins, sans-serif", fontSize: 12, fontWeight: 600, color: "#777", display: "block", marginBottom: 6, textTransform: "uppercase", letterSpacing: "0.05em" }}>
                  Your name (nominator)
                </label>
                <input
                  style={inputStyle} placeholder="Search your name..."
                  value={nominator || nomSearch}
                  onChange={e => { setNomSearch(e.target.value); if (nominator) setNominator(""); }}
                />
                {nomSearch && !nominator && (
                  <div style={dropdownStyle}>
                    {filteredNom.map(emp => (
                      <div key={emp.name} onClick={() => { setNominator(emp.name); setNomSearch(""); }}
                        style={{ padding: "10px 14px", cursor: "pointer", borderBottom: "1px solid #f5f0ea" }}
                        onMouseEnter={e => e.currentTarget.style.background = T.bgCardHover}
                        onMouseLeave={e => e.currentTarget.style.background = ""}
                      >
                        <div style={{ fontFamily: "Poppins, sans-serif", fontSize: 14, fontWeight: 600, color: B.black }}>{emp.name}</div>
                        <div style={{ fontFamily: "Poppins, sans-serif", fontSize: 11, color: "#999" }}>{emp.position}</div>
                      </div>
                    ))}
                  </div>
                )}
                {nominator && (
                  <div style={{ marginTop: 8, display: "flex", alignItems: "center", gap: 8 }}>
                    <span style={{ fontFamily: "Poppins, sans-serif", fontSize: 13, color: B.teal, fontWeight: 600 }}>✓ {nominator}</span>
                    <button onClick={() => { setNominator(""); setNomSearch(""); }} style={{ background: "none", border: "none", color: "#ccc", fontSize: 16, cursor: "pointer" }}>×</button>
                  </div>
                )}
              </div>

              <button
                onClick={() => honoree && nominator && setStep(2)}
                disabled={!honoree || !nominator}
                style={{
                  width: "100%", padding: "13px", borderRadius: 12,
                  background: honoree && nominator ? T.accent : "#e8e0d8",
                  color: honoree && nominator ? "#fff" : "#aaa",
                  border: "none", fontFamily: "Poppins, sans-serif",
                  fontWeight: 700, fontSize: 15, cursor: honoree && nominator ? "pointer" : "default",
                }}
              >
                Next: Pick the core value →
              </button>
            </div>
          )}

          {step === 2 && (
            <div>
              <div style={{ fontFamily: "Poppins, sans-serif", fontWeight: 700, fontSize: 15, color: B.dark, marginBottom: 16 }}>
                Which core value did they live?
              </div>
              <div style={{ display: "flex", flexDirection: "column", gap: 10, marginBottom: 24 }}>
                {CORE_VALUES.map(v => (
                  <button
                    key={v} onClick={() => setValue(v)}
                    style={{
                      padding: "14px 18px", borderRadius: 12, textAlign: "left",
                      border: `2px solid ${value === v ? T.accent : T.border}`,
                      background: value === v ? T.accentBg : T.bgCardHover,
                      cursor: "pointer", transition: "all 0.15s",
                      fontFamily: "Poppins, sans-serif",
                    }}
                  >
                    <div style={{ fontWeight: 700, fontSize: 14, color: value === v ? T.accent : T.text }}>{v}</div>
                  </button>
                ))}
              </div>
              <div style={{ display: "flex", gap: 10 }}>
                <button onClick={() => setStep(1)} style={{ flex: 1, padding: "12px", borderRadius: 12, border: `1.5px solid ${T.border}`, background: T.bgCard, fontFamily: "Poppins, sans-serif", fontWeight: 600, fontSize: 14, cursor: "pointer", color: T.textMuted }}>
                  ← Back
                </button>
                <button
                  onClick={() => value && setStep(3)}
                  disabled={!value}
                  style={{
                    flex: 2, padding: "12px", borderRadius: 12,
                    background: value ? T.accent : "#e8e0d8",
                    color: value ? "#fff" : "#aaa",
                    border: "none", fontFamily: "Poppins, sans-serif",
                    fontWeight: 700, fontSize: 14, cursor: value ? "pointer" : "default",
                  }}
                >
                  Next: Tell the story →
                </button>
              </div>
            </div>
          )}

          {step === 3 && (
            <div>
              <div style={{ fontFamily: "Poppins, sans-serif", fontWeight: 700, fontSize: 15, color: B.dark, marginBottom: 6 }}>
                Tell us what happened
              </div>
              <div style={{ fontFamily: "Poppins, sans-serif", fontSize: 13, color: "#888", marginBottom: 16 }}>
                Give us the context. Our AI will help shape it into a nomination — or write your own.
              </div>

              <textarea
                style={{ ...inputStyle, minHeight: 80, resize: "vertical", marginBottom: 10 }}
                placeholder="What did they do? Be specific — what was the situation, what did they do, what was the result?"
                value={storyInput}
                onChange={e => setStoryInput(e.target.value)}
              />

              <button
                onClick={handleGenerateStory}
                disabled={generating || !storyInput}
                title={!SPINE_AI_READY ? "Spine proxy not configured — set SPINE_AI_PROXY_URL to enable" : ""}
                style={{
                  width: "100%", padding: "11px", borderRadius: 10, marginBottom: 14,
                  background: !SPINE_AI_READY ? "#e8e0d8" : storyInput ? B.teal : "#e8e0d8",
                  color: !SPINE_AI_READY ? "#aaa" : storyInput ? "#fff" : "#aaa",
                  border: "none", fontFamily: "Poppins, sans-serif",
                  fontWeight: 600, fontSize: 13,
                  cursor: (!SPINE_AI_READY || !storyInput) ? "not-allowed" : "pointer",
                  position: "relative",
                }}
              >
                {generating ? "Shaping the story..." : !SPINE_AI_READY ? "✨ AI drafter (proxy pending)" : "✨ Shape it with AI"}
              </button>
              {!SPINE_AI_READY && (
                <div style={{ fontFamily: "Poppins, sans-serif", fontSize: 11, color: "#9c5a00", background: "#fff8e7", borderRadius: 8, padding: "7px 12px", marginBottom: 10, border: "1px solid #f59e0b33" }}>
                  ⚡ AI drafter is gated — awaiting spine Anthropic proxy. Write your nomination below in the meantime.
                </div>
              )}

              {aiStory && (
                <div style={{ padding: "14px 16px", background: T.accentBg, borderRadius: 12, border: `1px solid ${T.accentBorder}`, marginBottom: 12 }}>
                  <div style={{ fontFamily: "Poppins, sans-serif", fontSize: 12, fontWeight: 700, color: T.accent, marginBottom: 8, textTransform: "uppercase", letterSpacing: "0.05em" }}>AI-shaped nomination</div>
                  <p style={{ fontFamily: "Poppins, sans-serif", fontSize: 14, color: T.text, lineHeight: 1.65, margin: 0 }}>{aiStory}</p>
                  <button onClick={() => setAiStory("")} style={{ marginTop: 8, background: "none", border: "none", color: "#ccc", fontSize: 12, cursor: "pointer", fontFamily: "Poppins, sans-serif" }}>Edit manually instead</button>
                </div>
              )}

              {!aiStory && (
                <div style={{ marginBottom: 14 }}>
                  <div style={{ fontFamily: "Poppins, sans-serif", fontSize: 12, fontWeight: 600, color: "#777", marginBottom: 6, textTransform: "uppercase", letterSpacing: "0.05em" }}>Or write it yourself</div>
                  <textarea
                    style={{ ...inputStyle, minHeight: 90, resize: "vertical" }}
                    placeholder="Write the nomination as it should appear on the wall..."
                    value={story}
                    onChange={e => setStory(e.target.value)}
                  />
                </div>
              )}

              <FileAttachmentZone
                attachments={attachments}
                onAdd={addAttachment}
                onRemove={removeAttachment}
              />

              <div style={{ display: "flex", gap: 10 }}>
                <button onClick={() => setStep(2)} style={{ flex: 1, padding: "12px", borderRadius: 12, border: `1.5px solid ${T.border}`, background: T.bgCard, fontFamily: "Poppins, sans-serif", fontWeight: 600, fontSize: 14, cursor: "pointer", color: T.textMuted }}>
                  ← Back
                </button>
                <button
                  onClick={handleSubmit}
                  disabled={!finalStory}
                  style={{
                    flex: 2, padding: "12px", borderRadius: 12,
                    background: finalStory ? T.accent : "#e8e0d8",
                    color: finalStory ? "#fff" : "#aaa",
                    border: "none", fontFamily: "Poppins, sans-serif",
                    fontWeight: 700, fontSize: 15, cursor: finalStory ? "pointer" : "default",
                  }}
                >
                  🌋 Trigger the Volcano
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function StatModal({ type, eruptions, boosted, onClose }) {
  const byBoosts = [...eruptions].sort((a, b) => b.eruptions - a.eruptions);
  const recentActivity = [...eruptions].sort((a, b) => new Date(b.timestamp) - new Date(a.timestamp));

  const leaderboard = byBoosts.map((e, i) => ({ ...e, rank: i + 1 }));

  const valueBreakdown = CORE_VALUES.map(v => ({
    value: v,
    count: eruptions.filter(e => e.value === v).length,
    boosts: eruptions.filter(e => e.value === v).reduce((s, e) => s + e.eruptions, 0),
  })).sort((a, b) => b.count - a.count);

  const deptBreakdown = [...new Set(eruptions.map(e => e.department))].map(d => ({
    dept: d,
    count: eruptions.filter(e => e.department === d).length,
    boosts: eruptions.filter(e => e.department === d).reduce((s, e) => s + e.eruptions, 0),
  })).sort((a, b) => b.count - a.count);

  const maxBoosts = byBoosts[0]?.eruptions || 1;

  const titles = {
    eruptions: "Total Sparks",
    boosts: "Most Boosted",
    top: "Leaderboard",
  };

  const rowStyle = {
    display: "flex", alignItems: "center", gap: 12,
    padding: "12px 0", borderBottom: `1px solid ${T.border}`,
  };

  return (
    <div style={{
      position: "fixed", inset: 0, background: "rgba(24,24,35,0.75)",
      zIndex: 1000, display: "flex", alignItems: "center", justifyContent: "center",
      padding: 16,
    }}>
      <div style={{
        background: T.bgCard, borderRadius: 20, width: "100%", maxWidth: 600,
        maxHeight: "88vh", display: "flex", flexDirection: "column",
        boxShadow: "0 24px 80px rgba(0,0,0,0.3)",
      }}>
        <div style={{ background: B.dark, borderRadius: "20px 20px 0 0", padding: "18px 24px", display: "flex", alignItems: "center", justifyContent: "space-between", flexShrink: 0 }}>
          <div style={{ fontFamily: "Poppins, sans-serif", fontWeight: 800, fontSize: 17, color: "#fff" }}>
            {titles[type]}
          </div>
          <button onClick={onClose} style={{ background: "none", border: "none", color: "#888", fontSize: 24, cursor: "pointer", lineHeight: 1 }}>×</button>
        </div>

        <div style={{ overflowY: "auto", padding: "20px 24px", flex: 1 }}>

          {type === "eruptions" && (
            <div>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr 1fr", gap: 10, marginBottom: 20 }}>
                {[
                  { label: "PH Team",    value: eruptions.filter(e => e.country === "PH" && e.status === "approved").length },
                  { label: "US Team",    value: eruptions.filter(e => e.country === "US" && e.status === "approved").length },
                  { label: "HQ",         value: eruptions.filter(e => e.status === "approved" && EMPLOYEES.find(m => m.name === e.honoree)?.group === "HQ").length },
                  { label: "Client VAs", value: eruptions.filter(e => e.status === "approved" && EMPLOYEES.find(m => m.name === e.honoree)?.group === "Client").length },
                ].map(s => (
                  <div key={s.label} style={{ background: T.bgCardHover, borderRadius: 12, padding: "12px 16px", border: `1px solid ${T.border}` }}>
                    <div style={{ fontFamily: "Poppins, sans-serif", fontSize: 11, color: T.textMuted, textTransform: "uppercase", letterSpacing: "0.05em", marginBottom: 4 }}>{s.label}</div>
                    <div style={{ fontFamily: "Poppins, sans-serif", fontSize: 24, fontWeight: 800, color: T.text }}>{s.value}</div>
                  </div>
                ))}
              </div>

              <div style={{ fontFamily: "Poppins, sans-serif", fontSize: 12, fontWeight: 700, color: T.textMuted, textTransform: "uppercase", letterSpacing: "0.05em", marginBottom: 12 }}>By Core Value</div>
              {valueBreakdown.map(v => (
                <div key={v.value} style={rowStyle}>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontFamily: "Poppins, sans-serif", fontSize: 13, fontWeight: 600, color: T.text, marginBottom: 4 }}>{v.value}</div>
                    <div style={{ height: 6, borderRadius: 3, background: T.border, overflow: "hidden" }}>
                      <div style={{ height: "100%", width: `${eruptions.length ? (v.count / eruptions.length) * 100 : 0}%`, background: T.accent, borderRadius: 3, transition: "width 0.4s" }} />
                    </div>
                  </div>
                  <div style={{ fontFamily: "Poppins, sans-serif", fontSize: 13, fontWeight: 700, color: T.accent, flexShrink: 0 }}>{v.count}</div>
                </div>
              ))}

              <div style={{ fontFamily: "Poppins, sans-serif", fontSize: 12, fontWeight: 700, color: T.textMuted, textTransform: "uppercase", letterSpacing: "0.05em", margin: "20px 0 12px" }}>By Department</div>
              {deptBreakdown.map(d => (
                <div key={d.dept || "unassigned"} style={rowStyle}>
                  <div style={{ fontFamily: "Poppins, sans-serif", fontSize: 13, color: T.textMuted, flex: 1 }}>{d.dept || "Unassigned"}</div>
                  <div style={{ fontFamily: "Poppins, sans-serif", fontSize: 13, fontWeight: 700, color: T.text }}>{d.count} nomination{d.count !== 1 ? "s" : ""}</div>
                </div>
              ))}
            </div>
          )}

          {type === "boosts" && (
            <div>
              <div style={{ fontFamily: "Poppins, sans-serif", fontSize: 12, fontWeight: 700, color: T.textMuted, textTransform: "uppercase", letterSpacing: "0.05em", marginBottom: 16 }}>
                Ranked by team boost count
              </div>
              {byBoosts.map((e, i) => (
                <div key={e.id} style={{ ...rowStyle, alignItems: "flex-start" }}>
                  <div style={{
                    width: 28, height: 28, borderRadius: "50%", flexShrink: 0, marginTop: 2,
                    background: i === 0 ? "#ffb800" : i === 1 ? "#c0c0c0" : i === 2 ? "#cd7f32" : "#f0ece8",
                    display: "flex", alignItems: "center", justifyContent: "center",
                    fontFamily: "Poppins, sans-serif", fontSize: 11, fontWeight: 800,
                    color: i < 3 ? "#fff" : "#aaa",
                  }}>
                    {i + 1}
                  </div>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontFamily: "Poppins, sans-serif", fontSize: 14, fontWeight: 700, color: T.text, marginBottom: 2 }}>{e.honoree}</div>
                    <div style={{ fontFamily: "Poppins, sans-serif", fontSize: 11, color: T.textMuted, marginBottom: 6 }}>{e.position} · {e.department}</div>
                    <div style={{ height: 5, borderRadius: 3, background: T.border, overflow: "hidden" }}>
                      <div style={{ height: "100%", width: `${(e.eruptions / maxBoosts) * 100}%`, background: T.accent, borderRadius: 3 }} />
                    </div>
                  </div>
                  <div style={{ fontFamily: "Poppins, sans-serif", fontSize: 15, fontWeight: 800, color: T.accent, flexShrink: 0 }}>
                    {e.eruptions} 🌋
                  </div>
                </div>
              ))}
            </div>
          )}

          {type === "top" && (
            <div>
              {byBoosts[0] && (
                <div style={{ background: `linear-gradient(135deg, ${B.dark} 0%, #3a2a22 100%)`, borderRadius: 16, padding: "20px 22px", marginBottom: 20, display: "flex", alignItems: "center", gap: 16 }}>
                  <Avatar name={byBoosts[0].honoree} size={56} />
                  <div style={{ flex: 1 }}>
                    <div style={{ fontFamily: "Poppins, sans-serif", fontSize: 11, color: "#ffb800", fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.06em", marginBottom: 4 }}>🏆 Top Eruption</div>
                    <div style={{ fontFamily: "Poppins, sans-serif", fontSize: 18, fontWeight: 800, color: "#fff", marginBottom: 2 }}>{byBoosts[0].honoree}</div>
                    <div style={{ fontFamily: "Poppins, sans-serif", fontSize: 12, color: "#aaa" }}>{byBoosts[0].position} · {byBoosts[0].department}</div>
                  </div>
                  <div style={{ fontFamily: "Poppins, sans-serif", fontSize: 28, fontWeight: 900, color: "#fff" }}>{byBoosts[0].eruptions}<span style={{ fontSize: 12, color: "#aaa", fontWeight: 400, display: "block", textAlign: "right" }}>boosts</span></div>
                </div>
              )}

              <div style={{ fontFamily: "Poppins, sans-serif", fontSize: 12, fontWeight: 700, color: T.textMuted, textTransform: "uppercase", letterSpacing: "0.05em", marginBottom: 12 }}>Full Rankings</div>
              {byBoosts.map((e, i) => (
                <div key={e.id} style={{ ...rowStyle, gap: 10 }}>
                  <div style={{
                    width: 24, height: 24, borderRadius: "50%", flexShrink: 0,
                    background: i === 0 ? "#ffb800" : i === 1 ? "#c0c0c0" : i === 2 ? "#cd7f32" : "transparent",
                    border: i >= 3 ? "1px solid #e8e0d8" : "none",
                    display: "flex", alignItems: "center", justifyContent: "center",
                    fontFamily: "Poppins, sans-serif", fontSize: 10, fontWeight: 800,
                    color: i < 3 ? "#fff" : "#ccc",
                  }}>
                    {i + 1}
                  </div>
                  <Avatar name={e.honoree} size={32} />
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontFamily: "Poppins, sans-serif", fontSize: 13, fontWeight: 700, color: T.text, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{e.honoree}</div>
                    <div style={{ fontFamily: "Poppins, sans-serif", fontSize: 11, color: T.textMuted }}>{e.department}</div>
                  </div>
                  <div style={{ fontFamily: "Poppins, sans-serif", fontSize: 13, fontWeight: 700, color: T.accent, flexShrink: 0 }}>{e.eruptions} 🌋</div>
                </div>
              ))}
            </div>
          )}

        </div>
      </div>
    </div>
  );
}

function NotificationCenter({ notifications, onClose, onMarkAllRead, onMarkRead, onNavigate, onNavigateWinPost, user }) {
  const unread = notifications.filter(n => !n.read).length;

  const typeColors = {
    nomination: { bg: "#fdeaea", color: B.red,    border: "#f5b8b8" },
    boost:      { bg: "#fff3e0", color: "#9c5a00", border: "#ffc966" },
    comment:    { bg: "#e8f4fd", color: "#145365", border: "#a8d4e8" },
    win_post:   { bg: "#e0f2f1", color: B.teal,    border: `${B.teal}44` },
    milestone:  { bg: "#fff8e7", color: "#92400e", border: "#f59e0b44" },
    message:    { bg: "#ede9fe", color: "#6d28d9", border: "#c4b5fd" },
    report:     { bg: "#fdeaea", color: B.red,     border: "#f5b8b8" },
    suggestion: { bg: "#e8f4fd", color: "#145365", border: "#a8d4e8" },
  };

  const typeLabel = {
    nomination: "New nomination",
    boost:      "Eruption",
    comment:    "Comment",
    win_post:   "Win Post",
    milestone:  "Life Milestone",
    message:    "Anonymous message",
    report:     "Anonymous report",
    suggestion: "Suggestion",
  };

  const grouped = notifications.reduce((acc, n) => {
    const day = new Date(n.timestamp).toDateString();
    if (!acc[day]) acc[day] = [];
    acc[day].push(n);
    return acc;
  }, {});

  const dayLabels = (dateStr) => {
    const today = new Date().toDateString();
    const yesterday = new Date(Date.now() - 86400000).toDateString();
    if (dateStr === today) return "Today";
    if (dateStr === yesterday) return "Yesterday";
    return new Date(dateStr).toLocaleDateString("en-US", { month: "short", day: "numeric" });
  };

  const handleClick = (n) => {
    onMarkRead(n.id);
    if (n.winPostId) { onNavigateWinPost?.(n.winPostId); return; }
    if (n.eruptionId) onNavigate(n.eruptionId, n.type === "comment");
  };

  const isClickable = (n) => !!(n.winPostId || n.eruptionId);

  return (
    <div style={{
      position: "fixed", inset: 0, zIndex: 2000,
      display: "flex", justifyContent: "flex-end",
    }}>
      {/* Backdrop */}
      <div onClick={onClose} style={{ position: "absolute", inset: 0, background: "rgba(0,0,0,0.3)" }} />

      {/* Panel */}
      <div style={{
        position: "relative", width: 400, maxWidth: "95vw",
        background: T.bgCard, height: "100vh",
        display: "flex", flexDirection: "column",
        boxShadow: "-8px 0 40px rgba(0,0,0,0.2)",
        zIndex: 1,
      }}>
        {/* Header */}
        <div style={{ background: T.sidebar, padding: "20px 24px", flexShrink: 0 }}>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 4 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
              <span style={{ fontSize: 18 }}>🔔</span>
              <span style={{ fontFamily: "Poppins, sans-serif", fontWeight: 800, fontSize: 16, color: "#fff" }}>
                Notifications
              </span>
              {unread > 0 && (
                <span style={{ background: B.red, color: "#fff", borderRadius: 10, padding: "2px 8px", fontSize: 11, fontWeight: 700, fontFamily: "Poppins, sans-serif" }}>
                  {unread}
                </span>
              )}
            </div>
            <div style={{ display: "flex", gap: 8 }}>
              {unread > 0 && (
                <button onClick={onMarkAllRead} style={{ background: "rgba(255,255,255,0.1)", border: "none", color: "rgba(255,255,255,0.7)", borderRadius: 8, padding: "5px 10px", fontFamily: "Poppins, sans-serif", fontSize: 11, cursor: "pointer", fontWeight: 600 }}>
                  Mark all read
                </button>
              )}
              <button onClick={onClose} style={{ background: "none", border: "none", color: "rgba(255,255,255,0.5)", fontSize: 20, cursor: "pointer", lineHeight: 1 }}>×</button>
            </div>
          </div>
          <div style={{ fontFamily: "Poppins, sans-serif", fontSize: 11, color: "rgba(255,255,255,0.4)" }}>
            Activity across the volcano wall
          </div>
        </div>

        {/* Feed */}
        <div style={{ flex: 1, overflowY: "auto", padding: "8px 0" }}>
          {notifications.length === 0 ? (
            <div style={{ textAlign: "center", padding: "60px 24px" }}>
              <div style={{ fontSize: 40, marginBottom: 12 }}>🌋</div>
              <div style={{ fontFamily: "Poppins, sans-serif", fontSize: 14, color: T.textMuted }}>
                No activity yet — trigger the first volcano!
              </div>
            </div>
          ) : (
            Object.entries(grouped).map(([day, items]) => (
              <div key={day}>
                <div style={{ padding: "12px 24px 6px", fontFamily: "Poppins, sans-serif", fontSize: 10, fontWeight: 700, color: T.textMuted, textTransform: "uppercase", letterSpacing: "0.1em" }}>
                  {dayLabels(day)}
                </div>
                {items.map(n => {
                  const c = typeColors[n.type] || typeColors.nomination;
                  return (
                    <div key={n.id}
                      onClick={() => handleClick(n)}
                      style={{ display: "flex", gap: 12, padding: "14px 24px", borderBottom: `1px solid ${T.border}`, background: n.read ? "transparent" : T.accentBg, cursor: isClickable(n) ? "pointer" : "default", transition: "background 0.15s" }}
                      onMouseEnter={e => e.currentTarget.style.background = T.bgCardHover}
                      onMouseLeave={e => e.currentTarget.style.background = n.read ? "transparent" : T.accentBg}
                    >
                      <div style={{ width: 36, height: 36, borderRadius: 10, flexShrink: 0, background: c.bg, border: `1px solid ${c.border}`, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 16 }}>{n.icon}</div>
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div style={{ fontFamily: "Poppins, sans-serif", fontSize: 13, color: T.text, lineHeight: 1.45, marginBottom: 4 }}>
                          {n.type === "nomination" && <><span style={{ fontWeight: 700 }}>{n.actor}</span> nominated <span style={{ fontWeight: 700, color: c.color }}>{n.honoree}</span></>}
                          {n.type === "boost" && <><span style={{ fontWeight: 700 }}>{n.actor?.split(" ")[0]}</span> erupted on <span style={{ fontWeight: 700, color: c.color }}>{n.honoree}'s</span> nomination</>}
                          {n.type === "comment" && <><span style={{ fontWeight: 700 }}>{n.actor}</span> commented on <span style={{ fontWeight: 700, color: c.color }}>{n.honoree}'s</span> nomination</>}
                          {n.type === "win_post" && <><span style={{ fontWeight: 700 }}>{n.actor}</span> <span style={{ color: T.textMuted }}>shared a win</span>{n.title ? <> · <span style={{ fontWeight: 600, color: c.color }}>{n.title}</span></> : null}</>}
                          {n.type === "milestone" && <><span style={{ fontWeight: 700 }}>{n.actor}</span> <span style={{ color: T.textMuted }}>is celebrating</span>{n.milestoneCategory ? <> · <span style={{ fontWeight: 600, color: c.color }}>{n.mood} {n.milestoneCategory}</span></> : null}{n.subject ? <> <span style={{ color: T.textMuted }}>for</span> <span style={{ fontWeight: 700, color: c.color }}>{n.subject}</span></> : null}</>}
                          {!["nomination","boost","comment","win_post","milestone"].includes(n.type) && <span>{n.text}</span>}
                        </div>
                        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                          <span style={{ fontFamily: "Poppins, sans-serif", fontSize: 10, padding: "2px 8px", borderRadius: 10, background: c.bg, color: c.color, fontWeight: 600, border: `1px solid ${c.border}` }}>{typeLabel[n.type] || "Activity"}</span>
                          <span style={{ fontFamily: "Poppins, sans-serif", fontSize: 11, color: T.textMuted }}>{timeAgo(n.timestamp)}</span>
                          {!n.read && <span style={{ width: 6, height: 6, borderRadius: "50%", background: B.red, flexShrink: 0 }} />}
                          {isClickable(n) && <span style={{ fontFamily: "Poppins, sans-serif", fontSize: 10, color: T.accent, fontWeight: 600, marginLeft: "auto" }}>View →</span>}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            ))
          )}
        </div>

        {/* Footer */}
        <div style={{ padding: "14px 24px", borderTop: `1px solid ${T.border}`, flexShrink: 0 }}>
          <div style={{ fontFamily: "Poppins, sans-serif", fontSize: 11, color: T.textMuted, textAlign: "center" }}>
            Showing last {notifications.length} activities
          </div>
        </div>
      </div>
    </div>
  );
}

function ToastStack({ toasts }) {
  if (!toasts.length) return null;
  const typeColors = {
    nomination: B.red,
    boost: "#9c5a00",
    comment: B.teal,
  };
  return (
    <div style={{ position: "fixed", bottom: 24, right: 24, zIndex: 3000, display: "flex", flexDirection: "column", gap: 8, alignItems: "flex-end" }}>
      {toasts.slice(0, 3).map(t => (
        <div key={t.id} style={{
          display: "flex", alignItems: "center", gap: 10,
          padding: "12px 18px", borderRadius: 12,
          background: T.bgCard, border: `1px solid ${T.border}`,
          boxShadow: "0 8px 24px rgba(0,0,0,0.18)",
          fontFamily: "Poppins, sans-serif",
          animation: "slideIn 0.25s ease",
          maxWidth: 320,
        }}>
          <div style={{ width: 32, height: 32, borderRadius: 8, background: `${typeColors[t.type]}18`, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 15, flexShrink: 0 }}>
            {t.icon}
          </div>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontSize: 12, fontWeight: 700, color: T.text, marginBottom: 1 }}>
              {t.type === "nomination" ? "New Nomination 🔥" : t.type === "boost" ? "Someone Erupted 🌋" : "New Comment 💬"}
            </div>
            <div style={{ fontSize: 11, color: T.textMuted, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{t.text}</div>
          </div>
          <div style={{ width: 4, height: 32, borderRadius: 2, background: typeColors[t.type], flexShrink: 0 }} />
        </div>
      ))}
      <style>{`@keyframes slideIn { from { transform: translateX(100%); opacity: 0; } to { transform: translateX(0); opacity: 1; } }`}</style>
    </div>
  );
}

function ActivityLog({ log, onClose }) {
  const [typeFilter, setTypeFilter] = useState("all");
  const [search, setSearch] = useState("");

  const LOG_TYPES = [
    { key: "all",        label: "All",         icon: "📋" },
    { key: "login",      label: "Logins",      icon: "🔑" },
    { key: "logout",     label: "Logouts",     icon: "🚪" },
    { key: "nomination", label: "Nominations", icon: "🔥" },
    { key: "approve",    label: "Approvals",   icon: "✅" },
    { key: "reject",     label: "Rejections",  icon: "❌" },
    { key: "boost",      label: "Eruptions",   icon: "🌋" },
    { key: "comment",    label: "Comments",    icon: "💬" },
    { key: "delete",     label: "Deletions",   icon: "🗑️" },
    { key: "permission", label: "Permissions", icon: "⚙️" },
  ];

  const typeStyle = {
    login:        { bg: "#e8f4fd", color: "#145365", border: "#a8d4e8" },
    logout:       { bg: "#f5f0ea", color: "#888",    border: "#e0d8d0" },
    nomination:   { bg: "#fdeaea", color: B.red,     border: "#f5b8b8" },
    boost:        { bg: "#fff3e0", color: "#9c5a00", border: "#ffc966" },
    comment:      { bg: "#e8f8f0", color: "#1a6b3c", border: "#94d4b4" },
    approve:      { bg: "#e8f8f0", color: "#15803d", border: "#94d4b4" },
    reject:       { bg: "#fdeaea", color: B.red,     border: "#f5b8b8" },
    delete:       { bg: "#fdeaea", color: B.red,     border: "#f5b8b8" },
    permission:   { bg: "#f0eaff", color: "#7c3aed", border: "#c4a8f0" },
    report:       { bg: "#fdeaea", color: B.red,     border: "#f5b8b8" },
    anon_message: { bg: "#e8f4fd", color: "#145365", border: "#a8d4e8" },
    suggestion:   { bg: "#f0eaff", color: "#7c3aed", border: "#c4a8f0" },
  };

  const filtered = log.filter(e => {
    if (typeFilter !== "all" && e.type !== typeFilter) return false;
    if (search && !e.label.toLowerCase().includes(search.toLowerCase()) && !e.actor?.toLowerCase().includes(search.toLowerCase())) return false;
    return true;
  });

  // Group by date
  const grouped = filtered.reduce((acc, e) => {
    const day = new Date(e.timestamp).toDateString();
    if (!acc[day]) acc[day] = [];
    acc[day].push(e);
    return acc;
  }, {});

  const dayLabel = (d) => {
    const today = new Date().toDateString();
    const yesterday = new Date(Date.now() - 86400000).toDateString();
    if (d === today) return "Today";
    if (d === yesterday) return "Yesterday";
    return new Date(d).toLocaleDateString("en-US", { weekday: "long", month: "short", day: "numeric" });
  };

  const formatTime = (iso) => new Date(iso).toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit", hour12: true });

  const exportCSV = () => {
    const rows = [["Timestamp", "Type", "Actor", "Event", "Detail"]];
    log.forEach(e => rows.push([
      new Date(e.timestamp).toISOString(),
      e.type, e.actor || "", e.label, e.detail || ""
    ]));
    const csv = rows.map(r => r.map(c => `"${String(c).replace(/"/g, '""')}"`).join(",")).join("\n");
    const a = document.createElement("a");
    a.href = "data:text/csv;charset=utf-8," + encodeURIComponent(csv);
    a.download = `victory-volcano-log-${new Date().toISOString().slice(0,10)}.csv`;
    a.click();
  };

  return (
    <div style={{ position: "fixed", inset: 0, zIndex: 2000, display: "flex", justifyContent: "flex-end" }}>
      <div onClick={onClose} style={{ position: "absolute", inset: 0, background: "rgba(0,0,0,0.3)" }} />
      <div style={{
        position: "relative", width: 480, maxWidth: "96vw",
        background: T.bgCard, height: "100vh",
        display: "flex", flexDirection: "column",
        boxShadow: "-8px 0 40px rgba(0,0,0,0.2)", zIndex: 1,
      }}>
        {/* Header */}
        <div style={{ background: T.sidebar, padding: "20px 24px", flexShrink: 0 }}>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 4 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
              <span style={{ fontSize: 18 }}>📋</span>
              <span style={{ fontFamily: "Poppins, sans-serif", fontWeight: 800, fontSize: 16, color: "#fff" }}>Activity Log</span>
              <span style={{ background: "rgba(255,255,255,0.12)", color: "rgba(255,255,255,0.7)", borderRadius: 10, padding: "2px 8px", fontSize: 11, fontWeight: 600, fontFamily: "Poppins, sans-serif" }}>
                {log.length} entries
              </span>
            </div>
            <div style={{ display: "flex", gap: 8 }}>
              <button
                onClick={exportCSV}
                style={{ background: "rgba(255,255,255,0.1)", border: "none", color: "rgba(255,255,255,0.7)", borderRadius: 8, padding: "5px 12px", fontFamily: "Poppins, sans-serif", fontSize: 11, cursor: "pointer", fontWeight: 600 }}
              >
                ↓ Export CSV
              </button>
              <button onClick={onClose} style={{ background: "none", border: "none", color: "rgba(255,255,255,0.5)", fontSize: 20, cursor: "pointer", lineHeight: 1 }}>×</button>
            </div>
          </div>
          <div style={{ fontFamily: "Poppins, sans-serif", fontSize: 11, color: "rgba(255,255,255,0.4)" }}>
            Full audit trail — logins, nominations, eruptions, comments
          </div>
        </div>

        {/* Filters */}
        <div style={{ padding: "12px 16px", borderBottom: `1px solid ${T.border}`, flexShrink: 0 }}>
          <input
            value={search}
            onChange={e => setSearch(e.target.value)}
            placeholder="Search by name or event..."
            style={{
              width: "100%", padding: "8px 14px", borderRadius: 10,
              border: `1.5px solid ${T.border}`, background: T.bg,
              fontFamily: "Poppins, sans-serif", fontSize: 12, color: T.text,
              outline: "none", marginBottom: 10, boxSizing: "border-box",
            }}
          />
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
            {LOG_TYPES.map(lt => (
              <button key={lt.key} onClick={() => setTypeFilter(lt.key)} style={{
                padding: "4px 12px", borderRadius: 16, fontSize: 11, fontWeight: 600,
                fontFamily: "Poppins, sans-serif", cursor: "pointer",
                border: `1.5px solid ${typeFilter === lt.key ? T.accent : T.border}`,
                background: typeFilter === lt.key ? T.accent : "transparent",
                color: typeFilter === lt.key ? "#fff" : T.textMuted,
                transition: "all 0.15s",
              }}>
                {lt.icon} {lt.label}
              </button>
            ))}
          </div>
        </div>

        {/* Log feed */}
        <div style={{ flex: 1, overflowY: "auto", padding: "8px 0" }}>
          {filtered.length === 0 ? (
            <div style={{ textAlign: "center", padding: "60px 24px" }}>
              <div style={{ fontSize: 36, marginBottom: 12 }}>📋</div>
              <div style={{ fontFamily: "Poppins, sans-serif", fontSize: 13, color: T.textMuted }}>
                {log.length === 0 ? "No activity recorded yet." : "No results match your filter."}
              </div>
            </div>
          ) : (
            Object.entries(grouped).map(([day, entries]) => (
              <div key={day}>
                {/* Day header */}
                <div style={{ padding: "12px 24px 6px", display: "flex", alignItems: "center", gap: 10 }}>
                  <div style={{ fontFamily: "Poppins, sans-serif", fontSize: 10, fontWeight: 700, color: T.textMuted, textTransform: "uppercase", letterSpacing: "0.1em" }}>{dayLabel(day)}</div>
                  <div style={{ flex: 1, height: 1, background: T.border }} />
                  <div style={{ fontFamily: "Poppins, sans-serif", fontSize: 10, color: T.textMuted }}>{entries.length} events</div>
                </div>
                {/* Entries */}
                {entries.map((e, i) => {
                  const c = typeStyle[e.type] || typeStyle.logout;
                  return (
                    <div key={e.id} style={{
                      display: "flex", gap: 12, padding: "10px 24px",
                      borderBottom: `1px solid ${T.border}`,
                      background: i % 2 === 0 ? "transparent" : T.bgCardHover,
                      transition: "background 0.1s",
                    }}>
                      {/* Timeline dot + icon */}
                      <div style={{ display: "flex", flexDirection: "column", alignItems: "center", flexShrink: 0, width: 32 }}>
                        <div style={{
                          width: 32, height: 32, borderRadius: 8,
                          background: c.bg, border: `1px solid ${c.border}`,
                          display: "flex", alignItems: "center", justifyContent: "center",
                          fontSize: 14,
                        }}>{e.icon}</div>
                        {i < entries.length - 1 && (
                          <div style={{ width: 1, flex: 1, minHeight: 8, background: T.border, margin: "3px 0" }} />
                        )}
                      </div>

                      {/* Content */}
                      <div style={{ flex: 1, minWidth: 0, paddingTop: 4 }}>
                        <div style={{ fontFamily: "Poppins, sans-serif", fontSize: 13, color: T.text, lineHeight: 1.4, marginBottom: 2 }}>
                          <span style={{ fontWeight: 700 }}>{e.actor}</span>
                          {" "}
                          <span style={{ color: T.textMuted }}>{e.label.replace(e.actor || "", "").trim()}</span>
                        </div>
                        {e.detail && (
                          <div style={{ fontFamily: "Poppins, sans-serif", fontSize: 11, color: T.textMuted, fontStyle: "italic", marginBottom: 4 }}>
                            {e.detail}
                          </div>
                        )}
                        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                          <span style={{ fontFamily: "Poppins, sans-serif", fontSize: 10, padding: "1px 7px", borderRadius: 8, background: c.bg, color: c.color, fontWeight: 600, border: `1px solid ${c.border}` }}>
                            {e.type}
                          </span>
                          <span style={{ fontFamily: "Poppins, sans-serif", fontSize: 10, color: T.textMuted }}>
                            {formatTime(e.timestamp)}
                          </span>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            ))
          )}
        </div>

        {/* Footer */}
        <div style={{ padding: "12px 24px", borderTop: `1px solid ${T.border}`, flexShrink: 0, display: "flex", alignItems: "center", justifyContent: "space-between" }}>
          <div style={{ fontFamily: "Poppins, sans-serif", fontSize: 11, color: T.textMuted }}>
            {filtered.length} of {log.length} entries shown
          </div>
          <div style={{ fontFamily: "Poppins, sans-serif", fontSize: 10, color: T.textMuted }}>
            Session only · resets on refresh
          </div>
        </div>
      </div>
    </div>
  );
}

function CardActionModal({ type, eruption, currentUser, onClose, onSubmit }) {
  const [text, setText] = useState("");
  const [category, setCategory] = useState("");
  const [submitted, setSubmitted] = useState(false);

  const CONFIGS = {
    report: {
      icon: "🚩", color: B.red,
      title: "Report this shoutout",
      subtitle: "Your report is completely anonymous. It will be reviewed by a Super Admin.",
      placeholder: "What feels wrong about this nomination? Be as specific as you can.",
      categories: ["Inaccurate information", "Inappropriate content", "Conflict of interest", "Duplicate nomination", "Other"],
      cta: "Submit report",
      confirmation: "Your report has been submitted anonymously. A Super Admin will review it.",
    },
    message: {
      icon: "💬", color: B.teal,
      title: "Send anonymous message",
      subtitle: "Your message goes directly to the PH Director. Your name will never appear — not even in logs.",
      placeholder: "What's on your mind? You can be open here.",
      categories: ["Team concern", "Workplace issue", "Process feedback", "Personal matter", "Other"],
      cta: "Send message",
      confirmation: "Your message has been sent anonymously to the PH Director.",
    },
    suggest: {
      icon: "💡", color: "#7c3aed",
      title: "Submit a suggestion",
      subtitle: "Your idea goes to leadership. Anonymous or attributed — your choice.",
      placeholder: "What's your vision? What would make Lava better, stronger, or more fun to work at?",
      categories: ["Process improvement", "Culture & recognition", "Tools & technology", "Benefits & perks", "Team building", "Other"],
      cta: "Send suggestion",
      confirmation: "Your suggestion has been submitted. Thank you for investing in making Lava better.",
    },
  };

  const [anonymous, setAnonymous] = useState(true);
  const cfg = CONFIGS[type];
  if (!cfg) return null;

  const handleSubmit = () => {
    if (!text.trim()) return;
    setSubmitted(true);
    onSubmit(type, { text, category, anonymous, eruption: eruption?.id });
  };

  const inputStyle = {
    width: "100%", padding: "11px 14px", borderRadius: 10,
    border: `1.5px solid ${T.border}`, fontFamily: "Poppins, sans-serif",
    fontSize: 13, color: T.text, background: T.bgCard,
    outline: "none", boxSizing: "border-box",
    transition: "border-color 0.15s",
  };

  return (
    <div style={{ position: "fixed", inset: 0, zIndex: 3000, display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }}>
      <div onClick={onClose} style={{ position: "absolute", inset: 0, background: "rgba(0,0,0,0.5)" }} />
      <div style={{
        position: "relative", width: "100%", maxWidth: 480,
        background: T.bgCard, borderRadius: 20,
        boxShadow: "0 24px 80px rgba(0,0,0,0.3)",
        overflow: "hidden",
      }}>
        {/* Top bar */}
        <div style={{ height: 4, background: `linear-gradient(90deg, ${cfg.color}, ${cfg.color}88)` }} />

        <div style={{ padding: "24px 28px" }}>
          {!submitted ? (
            <>
              {/* Header */}
              <div style={{ display: "flex", alignItems: "flex-start", gap: 14, marginBottom: 20 }}>
                <div style={{ width: 44, height: 44, borderRadius: 12, background: `${cfg.color}18`, border: `1px solid ${cfg.color}33`, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 22, flexShrink: 0 }}>
                  {cfg.icon}
                </div>
                <div style={{ flex: 1 }}>
                  <div style={{ fontFamily: "Poppins, sans-serif", fontWeight: 800, fontSize: 17, color: T.text, marginBottom: 4 }}>{cfg.title}</div>
                  <div style={{ fontFamily: "Poppins, sans-serif", fontSize: 12, color: T.textMuted, lineHeight: 1.55 }}>{cfg.subtitle}</div>
                </div>
                <button onClick={onClose} style={{ background: "none", border: "none", color: T.textMuted, fontSize: 22, cursor: "pointer", lineHeight: 1, flexShrink: 0 }}>×</button>
              </div>

              {/* Context chip — for reports only */}
              {type === "report" && eruption && (
                <div style={{ padding: "8px 12px", background: T.bgCardHover, borderRadius: 10, border: `1px solid ${T.border}`, marginBottom: 16, display: "flex", gap: 8, alignItems: "center" }}>
                  <span style={{ fontSize: 14 }}>🔥</span>
                  <div style={{ fontFamily: "Poppins, sans-serif", fontSize: 12, color: T.textMuted }}>
                    Regarding: <span style={{ fontWeight: 700, color: T.text }}>{eruption.honoree}</span>'s nomination by <span style={{ fontWeight: 600 }}>{eruption.nominator}</span>
                  </div>
                </div>
              )}

              {/* Category */}
              <div style={{ marginBottom: 14 }}>
                <label style={{ display: "block", fontFamily: "Poppins, sans-serif", fontSize: 11, fontWeight: 700, color: T.textMuted, textTransform: "uppercase", letterSpacing: "0.06em", marginBottom: 8 }}>Category</label>
                <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                  {cfg.categories.map(c => (
                    <button key={c} onClick={() => setCategory(category === c ? "" : c)} style={{
                      padding: "4px 12px", borderRadius: 16, fontSize: 11, fontWeight: 600,
                      fontFamily: "Poppins, sans-serif", cursor: "pointer",
                      background: category === c ? `${cfg.color}18` : "transparent",
                      color: category === c ? cfg.color : T.textMuted,
                      border: `1.5px solid ${category === c ? cfg.color : T.border}`,
                      transition: "all 0.12s",
                    }}>{c}</button>
                  ))}
                </div>
              </div>

              {/* Message */}
              <div style={{ marginBottom: 16 }}>
                <label style={{ display: "block", fontFamily: "Poppins, sans-serif", fontSize: 11, fontWeight: 700, color: T.textMuted, textTransform: "uppercase", letterSpacing: "0.06em", marginBottom: 6 }}>Your message</label>
                <textarea
                  value={text}
                  onChange={e => setText(e.target.value)}
                  placeholder={cfg.placeholder}
                  rows={4}
                  style={{ ...inputStyle, resize: "vertical", lineHeight: 1.6 }}
                  onFocus={e => e.currentTarget.style.borderColor = cfg.color}
                  onBlur={e => e.currentTarget.style.borderColor = T.border}
                />
                <div style={{ fontFamily: "Poppins, sans-serif", fontSize: 10, color: T.textMuted, textAlign: "right", marginTop: 4 }}>{text.length} characters</div>
              </div>

              {/* Anonymous toggle — suggestions only get the option */}
              {type === "suggest" && (
                <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "10px 14px", background: T.bgCardHover, borderRadius: 10, border: `1px solid ${T.border}`, marginBottom: 16 }}>
                  <button onClick={() => setAnonymous(a => !a)} style={{
                    width: 40, height: 22, borderRadius: 11, border: "none", cursor: "pointer", padding: 2,
                    background: anonymous ? "#94a3b8" : cfg.color,
                    transition: "background 0.2s", position: "relative", flexShrink: 0,
                  }}>
                    <div style={{ width: 18, height: 18, borderRadius: "50%", background: "#fff", position: "absolute", top: 2, left: anonymous ? 2 : 20, transition: "left 0.2s" }} />
                  </button>
                  <div>
                    <div style={{ fontFamily: "Poppins, sans-serif", fontSize: 12, fontWeight: 700, color: T.text }}>
                      {anonymous ? "Send anonymously" : `Send as ${currentUser?.name?.split(" ")[0]}`}
                    </div>
                    <div style={{ fontFamily: "Poppins, sans-serif", fontSize: 10, color: T.textMuted }}>
                      {anonymous ? "Your name won't be attached" : "Leadership will know this came from you"}
                    </div>
                  </div>
                </div>
              )}

              {/* Anonymous lock notice for report + message */}
              {type !== "suggest" && (
                <div style={{ display: "flex", alignItems: "center", gap: 8, padding: "8px 12px", background: `${cfg.color}0e`, borderRadius: 8, marginBottom: 16, border: `1px solid ${cfg.color}22` }}>
                  <span style={{ fontSize: 13 }}>🔒</span>
                  <span style={{ fontFamily: "Poppins, sans-serif", fontSize: 11, color: cfg.color, fontWeight: 600 }}>
                    {type === "report" ? "Reports are always anonymous. Super Admins cannot see who submitted this." : "Messages are always anonymous. PH Directors cannot see who sent this."}
                  </span>
                </div>
              )}

              {/* Submit */}
              <button
                onClick={handleSubmit}
                disabled={!text.trim()}
                style={{
                  width: "100%", padding: "13px", borderRadius: 12, border: "none",
                  background: text.trim() ? cfg.color : T.border,
                  color: "#fff", fontFamily: "Poppins, sans-serif",
                  fontWeight: 800, fontSize: 15, cursor: text.trim() ? "pointer" : "default",
                  transition: "background 0.15s",
                }}
              >
                {cfg.cta}
              </button>
            </>
          ) : (
            /* Confirmation state */
            <div style={{ textAlign: "center", padding: "16px 0 8px" }}>
              <div style={{ fontSize: 48, marginBottom: 16 }}>
                {type === "report" ? "✅" : type === "message" ? "📬" : "🚀"}
              </div>
              <div style={{ fontFamily: "Poppins, sans-serif", fontWeight: 800, fontSize: 18, color: T.text, marginBottom: 10 }}>
                {type === "report" ? "Report submitted" : type === "message" ? "Message delivered" : "Suggestion sent!"}
              </div>
              <div style={{ fontFamily: "Poppins, sans-serif", fontSize: 13, color: T.textMuted, lineHeight: 1.65, marginBottom: 24 }}>
                {cfg.confirmation}
              </div>
              <button onClick={onClose} style={{
                padding: "11px 32px", borderRadius: 12, border: "none",
                background: cfg.color, color: "#fff",
                fontFamily: "Poppins, sans-serif", fontWeight: 700, fontSize: 14, cursor: "pointer",
              }}>
                Close
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function MemberProfile({ name, eruptions, profiles, currentUserName, onClose, onViewProfile, onNavigate, onEditProfile }) {
  const emp = EMPLOYEES.find(e => e.name === name);
  const profile = profiles[name] || {};
  const approved = eruptions.filter(e => e.status === "approved");

  // Nominations received
  const received = approved.filter(e => e.honoree === name);
  // Nominations given
  const given = approved.filter(e => e.nominator === name);
  // Boosted count across all cards
  const totalBoosts = received.reduce((s, e) => s + (e.eruptions || 0), 0);

  // Core value breakdown — how often each value appears in received nominations
  const valueCounts = CORE_VALUES.map(v => ({
    value: v,
    count: received.filter(e => e.value === v).length,
  }));
  const maxCount = Math.max(...valueCounts.map(v => v.count), 1);

  const valueColors = {
    "Collaborative Communication": "#145365",
    "Relentless Customer Success":  B.red,
    "Courageous Attitude":          "#92400e",
    "High Integrity":               "#15803d",
    "Smart and Capable":            "#7c3aed",
  };

  // Top value
  const topValue = valueCounts.sort((a, b) => b.count - a.count)[0];
  const sortedValues = [...valueCounts].sort((a, b) => b.count - a.count);

  const shortValue = (v) => {
    const map = {
      "Collaborative Communication": "Collaborative",
      "Relentless Customer Success":  "Customer Success",
      "Courageous Attitude":          "Courageous",
      "High Integrity":               "Integrity",
      "Smart and Capable":            "Smart & Capable",
    };
    return map[v] || v;
  };

  return (
    <div style={{ position: "fixed", inset: 0, zIndex: 2000, display: "flex", justifyContent: "flex-end" }}>
      <div onClick={onClose} style={{ position: "absolute", inset: 0, background: "rgba(0,0,0,0.4)" }} />
      <div style={{
        position: "relative", width: 460, maxWidth: "96vw",
        background: T.bgCard, height: "100vh",
        display: "flex", flexDirection: "column",
        boxShadow: "-8px 0 40px rgba(0,0,0,0.25)", zIndex: 1,
        overflowY: "auto",
      }}>
        {/* Hero header */}
        <div style={{ background: T.sidebar, padding: "28px 24px 24px", flexShrink: 0, position: "relative", overflow: "hidden" }}>
          <div style={{ position: "absolute", top: -40, right: -40, width: 200, height: 200, borderRadius: "50%", background: "radial-gradient(circle,rgba(231,56,53,0.2) 0%,transparent 70%)", pointerEvents: "none" }} />
          <button onClick={onClose} style={{ position: "absolute", top: 16, right: 16, background: "none", border: "none", color: "rgba(255,255,255,0.5)", fontSize: 22, cursor: "pointer", lineHeight: 1 }}>×</button>
          {currentUserName === name && onEditProfile && (
            <button onClick={onEditProfile} style={{ position: "absolute", top: 16, right: 48, background: "rgba(255,255,255,0.1)", border: "1px solid rgba(255,255,255,0.2)", color: "rgba(255,255,255,0.8)", fontSize: 12, fontFamily: "Poppins, sans-serif", fontWeight: 700, padding: "5px 12px", borderRadius: 20, cursor: "pointer" }}>
              ✏️ Edit profile
            </button>
          )}

          <div style={{ display: "flex", gap: 16, alignItems: "center", marginBottom: 16 }}>
            <div style={{ position: "relative" }}>
              {profile.photo
                ? <img src={profile.photo} alt={name} style={{ width: 68, height: 68, borderRadius: "50%", objectFit: "cover", border: "3px solid rgba(255,255,255,0.2)" }} />
                : <Avatar name={name} size={68} />
              }
              {profile.emoji && <span style={{ position: "absolute", bottom: -2, right: -2, fontSize: 18 }}>{profile.emoji}</span>}
            </div>
            <div>
              <div style={{ fontFamily: "Poppins, sans-serif", fontWeight: 900, fontSize: 20, color: "#fff", lineHeight: 1.1, marginBottom: 4 }}>
                {profile.displayName || name}
              </div>
              {profile.pronouns && <div style={{ fontFamily: "Poppins, sans-serif", fontSize: 11, color: "rgba(255,255,255,0.45)", marginBottom: 4 }}>{profile.pronouns}</div>}
              <div style={{ fontFamily: "Poppins, sans-serif", fontSize: 12, color: "rgba(255,255,255,0.6)" }}>
                {emp?.position || "Team Member"}
              </div>
            </div>
          </div>

          {/* Dept + country tags */}
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginBottom: profile.bio ? 14 : 0 }}>
            {emp?.department && (
              <span style={{ padding: "3px 10px", borderRadius: 10, background: "rgba(255,255,255,0.1)", color: "rgba(255,255,255,0.7)", fontFamily: "Poppins, sans-serif", fontSize: 11, fontWeight: 600 }}>
                {emp.department}
              </span>
            )}
            {emp?.country && (
              <span style={{ padding: "3px 10px", borderRadius: 10, background: "rgba(255,255,255,0.1)", color: "rgba(255,255,255,0.7)", fontFamily: "Poppins, sans-serif", fontSize: 11, fontWeight: 600 }}>
                {emp.country === "PH" ? "🇵🇭 Philippines" : "🇺🇸 United States"}
              </span>
            )}
            {profile.timezone && (
              <span style={{ padding: "3px 10px", borderRadius: 10, background: "rgba(255,255,255,0.1)", color: "rgba(255,255,255,0.7)", fontFamily: "Poppins, sans-serif", fontSize: 11, fontWeight: 600 }}>
                🕐 {profile.timezone}
              </span>
            )}
          </div>

          {/* Bio */}
          {profile.bio && (
            <div style={{ fontFamily: "Poppins, sans-serif", fontSize: 13, color: "rgba(255,255,255,0.55)", lineHeight: 1.65, marginTop: 12, padding: "10px 14px", background: "rgba(255,255,255,0.06)", borderRadius: 10, borderLeft: "3px solid rgba(231,56,53,0.5)" }}>
              {profile.bio}
            </div>
          )}

          {!profile.bio && (
            <div style={{ fontFamily: "Poppins, sans-serif", fontSize: 12, color: "rgba(255,255,255,0.25)", fontStyle: "italic", marginTop: 4 }}>
              No bio yet — they can add one in Profile Settings.
            </div>
          )}
        </div>

        <div style={{ flex: 1, padding: "20px 24px" }}>
          {/* Stats row */}
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 10, marginBottom: 24 }}>
            {[
              { label: "Received",  value: received.length,  icon: "🔥", desc: "nominations" },
              { label: "Given",     value: given.length,     icon: "🤝", desc: "nominations" },
              { label: "Boosts",    value: totalBoosts,      icon: "🌋", desc: "total eruptions" },
            ].map(s => (
              <div key={s.label} style={{ background: T.bgCardHover, borderRadius: 12, padding: "12px 14px", border: `1px solid ${T.border}`, textAlign: "center" }}>
                <div style={{ fontSize: 20, marginBottom: 2 }}>{s.icon}</div>
                <div style={{ fontFamily: "Poppins, sans-serif", fontWeight: 900, fontSize: 22, color: T.text, lineHeight: 1 }}>{s.value}</div>
                <div style={{ fontFamily: "Poppins, sans-serif", fontSize: 10, color: T.textMuted, marginTop: 3 }}>{s.label}</div>
              </div>
            ))}
          </div>

          {/* Core value radar / bar chart */}
          <div style={{ marginBottom: 24 }}>
            <div style={{ fontFamily: "Poppins, sans-serif", fontSize: 11, fontWeight: 700, color: T.textMuted, textTransform: "uppercase", letterSpacing: "0.08em", marginBottom: 14 }}>
              Where {name.split(" ")[0]} Shines
            </div>

            {received.length === 0 ? (
              <div style={{ fontFamily: "Poppins, sans-serif", fontSize: 13, color: T.textMuted, textAlign: "center", padding: "20px 0", fontStyle: "italic" }}>
                No nominations yet — check back soon 🌋
              </div>
            ) : (
              <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                {sortedValues.map(v => {
                  const pct = maxCount > 0 ? (v.count / maxCount) * 100 : 0;
                  const color = valueColors[v.value] || T.accent;
                  const isTop = v.value === topValue.value && v.count > 0;
                  return (
                    <div key={v.value}>
                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 5 }}>
                        <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                          <span style={{ fontFamily: "Poppins, sans-serif", fontSize: 12, fontWeight: isTop ? 700 : 500, color: isTop ? color : T.text }}>
                            {shortValue(v.value)}
                          </span>
                          {isTop && v.count > 0 && (
                            <span style={{ fontSize: 9, padding: "1px 6px", borderRadius: 8, background: `${color}22`, color, fontWeight: 700, fontFamily: "Poppins, sans-serif", border: `1px solid ${color}44` }}>
                              TOP
                            </span>
                          )}
                        </div>
                        <span style={{ fontFamily: "Poppins, sans-serif", fontSize: 11, fontWeight: 700, color: v.count > 0 ? color : T.textMuted }}>
                          {v.count}×
                        </span>
                      </div>
                      {/* Bar */}
                      <div style={{ height: 8, borderRadius: 4, background: T.border, overflow: "hidden" }}>
                        <div style={{
                          height: "100%", width: `${pct}%`,
                          background: pct > 0 ? `linear-gradient(90deg, ${color}, ${color}99)` : "transparent",
                          borderRadius: 4,
                          transition: "width 0.6s ease",
                          boxShadow: pct > 0 ? `0 0 6px ${color}66` : "none",
                        }} />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Nomination history */}
          {received.length > 0 && (
            <div>
              <div style={{ fontFamily: "Poppins, sans-serif", fontSize: 11, fontWeight: 700, color: T.textMuted, textTransform: "uppercase", letterSpacing: "0.08em", marginBottom: 12 }}>
                Victory History ({received.length})
              </div>
              <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                {[...received].sort((a, b) => new Date(b.timestamp) - new Date(a.timestamp)).map(e => (
                  <div
                    key={e.id}
                    onClick={() => { onClose(); onNavigate && onNavigate(e.id, false); }}
                    style={{ background: T.bgCardHover, borderRadius: 12, padding: "12px 14px", border: `1px solid ${T.border}`, borderLeft: `3px solid ${valueColors[e.value] || T.accent}`, cursor: "pointer", transition: "box-shadow 0.15s" }}
                    onMouseEnter={ev => ev.currentTarget.style.boxShadow = `0 4px 16px ${T.accent}22`}
                    onMouseLeave={ev => ev.currentTarget.style.boxShadow = "none"}
                  >
                    <div style={{ display: "flex", justify: "space-between", alignItems: "flex-start", gap: 8, marginBottom: 6 }}>
                      <ValueBadge value={e.value} />
                      <span style={{ fontFamily: "Poppins, sans-serif", fontSize: 10, color: T.textMuted, flexShrink: 0, marginLeft: "auto" }}>{timeAgo(e.timestamp)}</span>
                    </div>
                    <div style={{ fontFamily: "Poppins, sans-serif", fontSize: 12, color: T.text, lineHeight: 1.55, marginBottom: 6 }}>
                      "{e.story.length > 100 ? e.story.slice(0, 100) + "…" : e.story}"
                    </div>
                    <div style={{ fontFamily: "Poppins, sans-serif", fontSize: 11, color: T.textMuted, display: "flex", alignItems: "center", gap: 6 }}>
                      <span>by</span>
                      <span
                        onClick={(ev) => { ev.stopPropagation(); onViewProfile(e.nominator); }}
                        style={{ fontWeight: 700, color: T.accent, cursor: "pointer" }}
                        onMouseEnter={ev => ev.currentTarget.style.opacity = "0.7"}
                        onMouseLeave={ev => ev.currentTarget.style.opacity = "1"}
                      >
                        {e.nominator}
                      </span>
                      <span style={{ marginLeft: "auto", display: "flex", alignItems: "center", gap: 6 }}>
                        <span style={{ fontSize: 10, color: T.accent, fontWeight: 600 }}>View →</span>
                        <span style={{ display: "flex", alignItems: "center", gap: 3 }}>🌋 <span style={{ fontWeight: 700 }}>{e.eruptions}</span></span>
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function ProfileSettings({ user, profile, role, onSave, onSaveTeam, onClose, onLogout, themeName, setThemeName }) {
  const [bio, setBio] = useState(profile.bio || "");
  const [pronouns, setPronouns] = useState(profile.pronouns || "");
  const [timezone, setTimezone] = useState(profile.timezone || "");
  const [emoji, setEmoji] = useState(profile.emoji || "");
  const [displayName, setDisplayName] = useState(profile.displayName || user.name);
  const [photo, setPhoto] = useState(profile.photo || null);
  const [teamCountry, setTeamCountry] = useState(user.country || "");
  const [teamGroup, setTeamGroup] = useState(user.group || "");
  const [saved, setSaved] = useState(false);
  const photoRef = useRef(null);

  const handlePhotoUpload = (e) => {
    const file = e.target.files[0];
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) { alert("Photo must be under 5 MB."); return; }
    const reader = new FileReader();
    reader.onload = (ev) => setPhoto(ev.target.result);
    reader.readAsDataURL(file);
  };

  const EMOJIS = ["🌋","🔥","⚡","💎","🚀","🌟","🎯","🦁","🐉","🌊","🏆","💪","🎨","🧠","✨","🦋","🌺","🎸","🏄","🎭"];
  const TIMEZONES = ["US Eastern (ET)", "US Central (CT)", "US Mountain (MT)", "US Pacific (PT)", "Philippines (PHT)", "UTC"];
  const PRONOUNS_OPTIONS = ["He/Him", "She/Her", "They/Them", "He/They", "She/They", "Prefer not to say"];

  const roleDisplay = {
    super_admin: { label: "Super Admin", color: B.red,     icon: "⭐" },
    admin:       { label: "Admin",       color: "#f59e0b", icon: "🛡️" },
    member:      { label: "Member",      color: B.teal,    icon: "👤" },
  };
  const rd = roleDisplay[role] || roleDisplay.member;

  const handleSave = () => {
    onSave({ bio, pronouns, timezone, emoji, displayName, photo });
    if (onSaveTeam && (teamCountry !== (user.country || "") || teamGroup !== (user.group || ""))) {
      onSaveTeam({ country: teamCountry || null, group: teamGroup || null });
    }
    setSaved(true);
    setTimeout(() => setSaved(false), 2000);
  };

  return (
    <div style={{ position: "fixed", inset: 0, zIndex: 2000, display: "flex", justifyContent: "flex-end" }}>
      <div onClick={onClose} style={{ position: "absolute", inset: 0, background: "rgba(0,0,0,0.35)" }} />
      <div style={{
        position: "relative", width: 440, maxWidth: "96vw",
        background: T.bgCard, height: "100vh",
        display: "flex", flexDirection: "column",
        boxShadow: "-8px 0 40px rgba(0,0,0,0.2)", zIndex: 1,
      }}>
        {/* Header */}
        <div style={{ background: T.sidebar, padding: "20px 24px", flexShrink: 0 }}>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
            <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
              <span style={{ fontSize: 18 }}>👤</span>
              <span style={{ fontFamily: "Poppins, sans-serif", fontWeight: 800, fontSize: 16, color: "#fff" }}>Profile Settings</span>
            </div>
            <button onClick={onClose} style={{ background: "none", border: "none", color: "rgba(255,255,255,0.5)", fontSize: 22, cursor: "pointer" }}>×</button>
          </div>
        </div>

        <div style={{ flex: 1, overflowY: "auto", padding: "24px" }}>
          {/* Photo upload + name block */}
          <div style={{ padding: "20px", background: T.bgCardHover, borderRadius: 14, border: `1px solid ${T.border}`, marginBottom: 24 }}>
            {/* Photo upload */}
            <div style={{ display: "flex", flexDirection: "column", alignItems: "center", marginBottom: 16 }}>
              <div
                onClick={() => photoRef.current?.click()}
                style={{ position: "relative", cursor: "pointer", marginBottom: 10 }}
              >
                {photo ? (
                  <img src={photo} alt="Profile" style={{ width: 80, height: 80, borderRadius: "50%", objectFit: "cover", border: `3px solid ${T.accent}` }} />
                ) : (
                  <div style={{ position: "relative" }}>
                    <Avatar name={user.name} size={80} />
                    <div style={{
                      position: "absolute", inset: 0, borderRadius: "50%",
                      background: "rgba(0,0,0,0.4)", display: "flex", alignItems: "center",
                      justifyContent: "center", opacity: 0, transition: "opacity 0.2s",
                    }}
                      onMouseEnter={e => e.currentTarget.style.opacity = 1}
                      onMouseLeave={e => e.currentTarget.style.opacity = 0}
                    >
                      <span style={{ fontSize: 20 }}>📷</span>
                    </div>
                  </div>
                )}
                {/* Camera badge */}
                <div style={{
                  position: "absolute", bottom: 2, right: 2, width: 24, height: 24,
                  borderRadius: "50%", background: T.accent, border: `2px solid ${T.bgCard}`,
                  display: "flex", alignItems: "center", justifyContent: "center", fontSize: 12,
                }}>📷</div>
                {emoji && <span style={{ position: "absolute", top: -2, right: -2, fontSize: 16 }}>{emoji}</span>}
              </div>
              <input ref={photoRef} type="file" accept="image/*" onChange={handlePhotoUpload} style={{ display: "none" }} />
              <div style={{ display: "flex", gap: 8 }}>
                <button onClick={() => photoRef.current?.click()} style={{
                  padding: "5px 14px", borderRadius: 16, fontSize: 11, fontWeight: 600,
                  fontFamily: "Poppins, sans-serif", cursor: "pointer",
                  background: T.accentBg, color: T.accent,
                  border: `1px solid ${T.accentBorder}`,
                }}>
                  {photo ? "Change photo" : "Upload photo"}
                </button>
                {photo && (
                  <button onClick={() => setPhoto(null)} style={{
                    padding: "5px 14px", borderRadius: 16, fontSize: 11, fontWeight: 600,
                    fontFamily: "Poppins, sans-serif", cursor: "pointer",
                    background: "transparent", color: T.textMuted, border: `1px solid ${T.border}`,
                  }}>Remove</button>
                )}
              </div>
              <div style={{ fontFamily: "Poppins, sans-serif", fontSize: 10, color: T.textMuted, marginTop: 6 }}>
                JPG, PNG or GIF · max 5 MB
              </div>
            </div>

            {/* Name + role row */}
            <div style={{ textAlign: "center" }}>
              <div style={{ fontFamily: "Poppins, sans-serif", fontWeight: 800, fontSize: 16, color: T.text }}>{displayName}</div>
              <div style={{ fontFamily: "Poppins, sans-serif", fontSize: 12, color: T.textMuted, marginTop: 2 }}>{user.position || user.role} · {user.department}</div>
              {pronouns && <div style={{ fontFamily: "Poppins, sans-serif", fontSize: 11, color: T.textMuted, marginTop: 2, fontStyle: "italic" }}>{pronouns}</div>}
              <div style={{ marginTop: 8, display: "inline-flex", alignItems: "center", gap: 4, padding: "3px 12px", borderRadius: 10, background: `${rd.color}18`, border: `1px solid ${rd.color}44` }}>
                <span>{rd.icon}</span>
                <span style={{ fontFamily: "Poppins, sans-serif", fontSize: 10, fontWeight: 700, color: rd.color }}>{rd.label}</span>
              </div>
            </div>
          </div>

          {/* Emoji picker */}
          <div style={{ marginBottom: 20 }}>
            <label style={{ display: "block", fontFamily: "Poppins, sans-serif", fontSize: 11, fontWeight: 700, color: T.textMuted, textTransform: "uppercase", letterSpacing: "0.06em", marginBottom: 8 }}>Profile Emoji</label>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
              {EMOJIS.map(e => (
                <button key={e} onClick={() => setEmoji(emoji === e ? "" : e)} style={{
                  width: 36, height: 36, borderRadius: 8, fontSize: 18, cursor: "pointer",
                  background: emoji === e ? T.accentBg : T.bgCardHover,
                  border: `1.5px solid ${emoji === e ? T.accent : T.border}`,
                  transition: "all 0.15s",
                }}>{e}</button>
              ))}
            </div>
          </div>

          {/* Display name */}
          <div style={{ marginBottom: 16 }}>
            <label style={{ display: "block", fontFamily: "Poppins, sans-serif", fontSize: 11, fontWeight: 700, color: T.textMuted, textTransform: "uppercase", letterSpacing: "0.06em", marginBottom: 6 }}>Display Name</label>
            <input value={displayName} onChange={e => setDisplayName(e.target.value)}
              style={{ width: "100%", padding: "10px 14px", borderRadius: 10, border: `1.5px solid ${T.border}`, fontFamily: "Poppins, sans-serif", fontSize: 14, color: T.text, background: T.bgCard, outline: "none", boxSizing: "border-box" }} />
          </div>

          {/* Pronouns */}
          <div style={{ marginBottom: 16 }}>
            <label style={{ display: "block", fontFamily: "Poppins, sans-serif", fontSize: 11, fontWeight: 700, color: T.textMuted, textTransform: "uppercase", letterSpacing: "0.06em", marginBottom: 6 }}>Pronouns</label>
            <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
              {PRONOUNS_OPTIONS.map(p => (
                <button key={p} onClick={() => setPronouns(pronouns === p ? "" : p)} style={{
                  padding: "5px 12px", borderRadius: 16, fontSize: 12, cursor: "pointer", fontFamily: "Poppins, sans-serif", fontWeight: 600,
                  background: pronouns === p ? T.accent : "transparent",
                  color: pronouns === p ? "#fff" : T.textMuted,
                  border: `1.5px solid ${pronouns === p ? T.accent : T.border}`,
                  transition: "all 0.15s",
                }}>{p}</button>
              ))}
            </div>
          </div>

          {/* Timezone */}
          <div style={{ marginBottom: 16 }}>
            <label style={{ display: "block", fontFamily: "Poppins, sans-serif", fontSize: 11, fontWeight: 700, color: T.textMuted, textTransform: "uppercase", letterSpacing: "0.06em", marginBottom: 6 }}>Timezone</label>
            <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
              {TIMEZONES.map(tz => (
                <button key={tz} onClick={() => setTimezone(timezone === tz ? "" : tz)} style={{
                  padding: "5px 12px", borderRadius: 16, fontSize: 11, cursor: "pointer", fontFamily: "Poppins, sans-serif", fontWeight: 600,
                  background: timezone === tz ? T.accent : "transparent",
                  color: timezone === tz ? "#fff" : T.textMuted,
                  border: `1.5px solid ${timezone === tz ? T.accent : T.border}`,
                  transition: "all 0.15s",
                }}>{tz}</button>
              ))}
            </div>
          </div>

          {/* Team — self-service country + group */}
          <div style={{ marginBottom: 16 }}>
            <label style={{ display: "block", fontFamily: "Poppins, sans-serif", fontSize: 11, fontWeight: 700, color: T.textMuted, textTransform: "uppercase", letterSpacing: "0.06em", marginBottom: 6 }}>My Team</label>
            <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginBottom: 8 }}>
              {[{ v: "PH", l: "🇵🇭 Philippines" }, { v: "US", l: "🇺🇸 United States" }].map(c => (
                <button key={c.v} onClick={() => setTeamCountry(teamCountry === c.v ? "" : c.v)} style={{
                  padding: "5px 12px", borderRadius: 16, fontSize: 11, cursor: "pointer", fontFamily: "Poppins, sans-serif", fontWeight: 600,
                  background: teamCountry === c.v ? T.accent : "transparent", color: teamCountry === c.v ? "#fff" : T.textMuted,
                  border: `1.5px solid ${teamCountry === c.v ? T.accent : T.border}`, transition: "all 0.15s",
                }}>{c.l}</button>
              ))}
            </div>
            <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
              {[{ v: "HQ", l: "🏢 HQ Staff" }, { v: "Client", l: "🤝 VA / Client Team" }].map(g => (
                <button key={g.v} onClick={() => setTeamGroup(teamGroup === g.v ? "" : g.v)} style={{
                  padding: "5px 12px", borderRadius: 16, fontSize: 11, cursor: "pointer", fontFamily: "Poppins, sans-serif", fontWeight: 600,
                  background: teamGroup === g.v ? T.accent : "transparent", color: teamGroup === g.v ? "#fff" : T.textMuted,
                  border: `1.5px solid ${teamGroup === g.v ? T.accent : T.border}`, transition: "all 0.15s",
                }}>{g.l}</button>
              ))}
            </div>
          </div>

          {/* Password change removed in this integration — there's no password to change,
              sign-in is entirely the parent dashboard's Google OAuth. */}

          {/* Bio */}
          <div style={{ marginBottom: 20 }}>
            <label style={{ display: "block", fontFamily: "Poppins, sans-serif", fontSize: 11, fontWeight: 700, color: T.textMuted, textTransform: "uppercase", letterSpacing: "0.06em", marginBottom: 6 }}>
              Bio
            </label>
            <div style={{ fontFamily: "Poppins, sans-serif", fontSize: 11, color: T.textMuted, marginBottom: 8 }}>
              Visible to the whole team. Share your role, what you love about Lava, or anything you'd like people to know.
            </div>
            <textarea value={bio} onChange={e => setBio(e.target.value)} rows={5}
              placeholder="e.g. I'm part of the Customer Success team, based in CDO. I love automation, strong coffee, and helping clients win..."
              style={{ width: "100%", padding: "12px 14px", borderRadius: 10, border: `1.5px solid ${T.border}`, fontFamily: "Poppins, sans-serif", fontSize: 13, color: T.text, background: T.bgCard, outline: "none", resize: "vertical", boxSizing: "border-box", lineHeight: 1.6 }} />
            <div style={{ fontFamily: "Poppins, sans-serif", fontSize: 10, color: T.textMuted, textAlign: "right", marginTop: 4 }}>
              {bio.length} / 300 characters
            </div>
          </div>

          {/* Theme */}
          <div style={{ marginBottom: 24 }}>
            <label style={{ display: "block", fontFamily: "Poppins, sans-serif", fontSize: 11, fontWeight: 700, color: T.textMuted, textTransform: "uppercase", letterSpacing: "0.06em", marginBottom: 8 }}>App Theme</label>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 8 }}>
              {Object.entries(THEMES).map(([key, th]) => (
                <button key={key} onClick={() => setThemeName(key)} style={{
                  padding: "10px 8px", borderRadius: 10, cursor: "pointer",
                  border: `2px solid ${themeName === key ? T.accent : T.border}`,
                  background: themeName === key ? T.accentBg : T.bgCardHover,
                  display: "flex", alignItems: "center", gap: 8, transition: "all 0.15s",
                }}>
                  <div style={{ width: 20, height: 20, borderRadius: 5, background: th.sidebar, flexShrink: 0, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 11 }}>{th.emoji}</div>
                  <span style={{ fontFamily: "Poppins, sans-serif", fontSize: 11, fontWeight: 600, color: T.text }}>{th.name}</span>
                  {themeName === key && <span style={{ marginLeft: "auto", fontSize: 10, color: T.accent }}>✓</span>}
                </button>
              ))}
            </div>
          </div>

          {/* Save */}
          <button onClick={handleSave} style={{
            width: "100%", padding: "13px", borderRadius: 12, border: "none",
            background: saved ? "#15803d" : T.accent, color: "#fff",
            fontFamily: "Poppins, sans-serif", fontWeight: 800, fontSize: 15,
            cursor: "pointer", transition: "background 0.2s", marginBottom: 12,
          }}>
            {saved ? "✓ Saved!" : "Save Profile"}
          </button>

          {/* Logout */}
          <button onClick={onLogout} style={{
            width: "100%", padding: "11px", borderRadius: 12,
            border: `1.5px solid ${T.border}`, background: "transparent",
            color: T.textMuted, fontFamily: "Poppins, sans-serif",
            fontWeight: 600, fontSize: 13, cursor: "pointer",
          }}>
            🚪 Log out
          </button>
        </div>
      </div>
    </div>
  );
}

function PermissionsManager({ currentUser, customRoles, onUpdateRole, onResetRole, onClose, getEffectiveRole }) {
  const [search, setSearch] = useState("");
  const [deptFilter, setDeptFilter] = useState("all");

  const ROLE_OPTIONS = [
    { key: "member",       label: "Member",       icon: "👤", color: B.teal,    desc: "Can nominate, boost, comment" },
    { key: "admin",        label: "Admin",        icon: "🛡️", color: "#f59e0b", desc: "Can approve & reject nominations" },
    { key: "super_admin",  label: "Super Admin",  icon: "⭐", color: B.red,     desc: "Full control including delete & permissions" },
  ];

  const depts = ["all", ...new Set(EMPLOYEES.map(e => e.department))];

  const shown = EMPLOYEES.filter(e => {
    if (e.name === currentUser.name) return false; // can't edit yourself
    if (deptFilter !== "all" && e.department !== deptFilter) return false;
    if (search && !e.name.toLowerCase().includes(search.toLowerCase())) return false;
    return true;
  });

  const hasCustom = (name) => !!customRoles[name];
  const defaultRole = (name) => getRole(name);

  return (
    <div style={{ position: "fixed", inset: 0, zIndex: 2000, display: "flex", justifyContent: "flex-end" }}>
      <div onClick={onClose} style={{ position: "absolute", inset: 0, background: "rgba(0,0,0,0.35)" }} />
      <div style={{
        position: "relative", width: 520, maxWidth: "96vw",
        background: T.bgCard, height: "100vh",
        display: "flex", flexDirection: "column",
        boxShadow: "-8px 0 40px rgba(0,0,0,0.2)", zIndex: 1,
      }}>
        {/* Header */}
        <div style={{ background: T.sidebar, padding: "20px 24px", flexShrink: 0 }}>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 4 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
              <span style={{ fontSize: 18 }}>⚙️</span>
              <span style={{ fontFamily: "Poppins, sans-serif", fontWeight: 800, fontSize: 16, color: "#fff" }}>Manage Permissions</span>
              <span style={{ padding: "2px 8px", borderRadius: 8, background: "rgba(231,56,53,0.2)", color: B.red, fontSize: 10, fontWeight: 700, fontFamily: "Poppins, sans-serif" }}>⭐ Super Admin</span>
            </div>
            <button onClick={onClose} style={{ background: "none", border: "none", color: "rgba(255,255,255,0.5)", fontSize: 22, cursor: "pointer" }}>×</button>
          </div>
          <div style={{ fontFamily: "Poppins, sans-serif", fontSize: 11, color: "rgba(255,255,255,0.4)" }}>
            Adjust access levels for any team member
          </div>
        </div>

        {/* Role legend */}
        <div style={{ padding: "12px 20px", borderBottom: `1px solid ${T.border}`, display: "flex", gap: 10, flexWrap: "wrap", flexShrink: 0, background: T.bgCardHover }}>
          {ROLE_OPTIONS.map(r => (
            <div key={r.key} style={{ display: "flex", alignItems: "center", gap: 6 }}>
              <span style={{ fontSize: 12 }}>{r.icon}</span>
              <div>
                <span style={{ fontFamily: "Poppins, sans-serif", fontSize: 11, fontWeight: 700, color: r.color }}>{r.label}</span>
                <span style={{ fontFamily: "Poppins, sans-serif", fontSize: 10, color: T.textMuted }}> — {r.desc}</span>
              </div>
            </div>
          ))}
        </div>

        {/* Search + dept filter */}
        <div style={{ padding: "12px 16px", borderBottom: `1px solid ${T.border}`, flexShrink: 0 }}>
          <input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search team member..."
            style={{ width: "100%", padding: "9px 14px", borderRadius: 10, border: `1.5px solid ${T.border}`, fontFamily: "Poppins, sans-serif", fontSize: 12, color: T.text, background: T.bg, outline: "none", boxSizing: "border-box", marginBottom: 8 }} />
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
            {depts.slice(0, 8).map(d => (
              <button key={d} onClick={() => setDeptFilter(d)} style={{
                padding: "3px 10px", borderRadius: 14, fontSize: 10, fontFamily: "Poppins, sans-serif", fontWeight: 600, cursor: "pointer",
                background: deptFilter === d ? T.accent : "transparent",
                color: deptFilter === d ? "#fff" : T.textMuted,
                border: `1px solid ${deptFilter === d ? T.accent : T.border}`,
                transition: "all 0.12s",
              }}>{d === "all" ? "All" : d}</button>
            ))}
          </div>
        </div>

        {/* Member list */}
        <div style={{ flex: 1, overflowY: "auto", padding: "8px 0" }}>
          {shown.length === 0 && (
            <div style={{ textAlign: "center", padding: "40px 24px", fontFamily: "Poppins, sans-serif", fontSize: 13, color: T.textMuted }}>No members match</div>
          )}
          {shown.map(emp => {
            const effective = getEffectiveRole(emp.name);
            const isCustom = hasCustom(emp.name);
            const def = defaultRole(emp.name);
            const rd = ROLE_OPTIONS.find(r => r.key === effective) || ROLE_OPTIONS[0];

            return (
              <div key={emp.name} style={{
                display: "flex", gap: 12, alignItems: "center",
                padding: "10px 20px", borderBottom: `1px solid ${T.border}`,
                background: isCustom ? T.accentBg : "transparent",
              }}>
                <Avatar name={emp.name} size={34} />
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontFamily: "Poppins, sans-serif", fontSize: 13, fontWeight: 700, color: T.text, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                    {emp.name}
                    {isCustom && <span style={{ marginLeft: 6, fontSize: 9, color: T.accent, fontWeight: 700, textTransform: "uppercase" }}>custom</span>}
                  </div>
                  <div style={{ fontFamily: "Poppins, sans-serif", fontSize: 10, color: T.textMuted }}>{emp.position} · {emp.department}</div>
                </div>

                {/* Role selector */}
                <div style={{ display: "flex", gap: 4, flexShrink: 0 }}>
                  {ROLE_OPTIONS.map(r => (
                    <button key={r.key} onClick={() => {
                      if (r.key === def && isCustom) { onResetRole(emp.name); }
                      else if (r.key !== effective) { onUpdateRole(emp.name, r.key); }
                    }} title={r.desc} style={{
                      width: 28, height: 28, borderRadius: 6, fontSize: 13, cursor: "pointer",
                      background: effective === r.key ? `${r.color}20` : "transparent",
                      border: `1.5px solid ${effective === r.key ? r.color : T.border}`,
                      transition: "all 0.15s",
                      display: "flex", alignItems: "center", justifyContent: "center",
                    }}>{r.icon}</button>
                  ))}
                  {isCustom && (
                    <button onClick={() => onResetRole(emp.name)} title="Reset to default" style={{
                      width: 28, height: 28, borderRadius: 6, fontSize: 11, cursor: "pointer",
                      background: "transparent", border: `1px solid ${T.border}`, color: T.textMuted,
                    }}>↩</button>
                  )}
                </div>
              </div>
            );
          })}
        </div>

        {/* Footer */}
        <div style={{ padding: "12px 24px", borderTop: `1px solid ${T.border}`, flexShrink: 0 }}>
          <div style={{ fontFamily: "Poppins, sans-serif", fontSize: 11, color: T.textMuted, textAlign: "center" }}>
            {Object.keys(customRoles).length} custom role{Object.keys(customRoles).length !== 1 ? "s" : ""} set · default roles from employee masterlist
          </div>
        </div>
      </div>
    </div>
  );
}

// ─── Celebration Email Preview ───────────────────────────────────────────────
function CelebrationEmailPreview({ eruption, onClose }) {
  const VALUE_COLOR = {
    "Collaborative Communication": "#145365",
    "Relentless Customer Success":  "#e73835",
    "Courageous Attitude":          "#92400e",
    "High Integrity":               "#15803d",
    "Smart and Capable":            "#7c3aed",
  };
  const VALUE_EMOJI = {
    "Collaborative Communication": "🤝",
    "Relentless Customer Success":  "🏆",
    "Courageous Attitude":          "🦁",
    "High Integrity":               "💎",
    "Smart and Capable":            "🧠",
  };
  const accent = VALUE_COLOR[eruption.value] || "#e73835";
  const emoji  = VALUE_EMOJI[eruption.value] || "🔥";

  return (
    <div style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.8)", zIndex: 2000, display: "flex", alignItems: "center", justifyContent: "center", padding: 24 }}
      onClick={e => { if (e.target === e.currentTarget) onClose(); }}
    >
      <div style={{ background: T.bgCard, borderRadius: 20, width: "100%", maxWidth: 620, maxHeight: "90vh", display: "flex", flexDirection: "column", boxShadow: "0 24px 80px rgba(0,0,0,0.4)", overflow: "hidden" }}>

        {/* Modal header */}
        <div style={{ padding: "16px 24px", borderBottom: `1px solid ${T.border}`, display: "flex", alignItems: "center", justifyContent: "space-between", flexShrink: 0 }}>
          <div>
            <div style={{ fontFamily: "Poppins, sans-serif", fontWeight: 800, fontSize: 16, color: T.text }}>📧 Celebration Email Preview</div>
            <div style={{ fontFamily: "Poppins, sans-serif", fontSize: 12, color: T.textMuted, marginTop: 2 }}>
              This is what <strong>{eruption.honoree}</strong> will receive when this nomination is approved
            </div>
          </div>
          <button onClick={onClose} style={{ background: "none", border: "none", color: T.textMuted, fontSize: 22, cursor: "pointer" }}>×</button>
        </div>

        {/* HubSpot trigger note */}
        <div style={{ padding: "10px 24px", background: "#fffbf0", borderBottom: `1px solid #f59e0b33`, display: "flex", alignItems: "center", gap: 10, flexShrink: 0 }}>
          <span style={{ fontSize: 16 }}>⚡</span>
          <div style={{ fontFamily: "Poppins, sans-serif", fontSize: 12, color: "#92400e" }}>
            <strong>Sent automatically by HubSpot</strong> — when approval is recorded, a HubSpot Workflow triggers this email to {eruption.honoree}'s contact record. No manual send needed.
          </div>
        </div>

        {/* Email preview */}
        <div style={{ overflowY: "auto", flex: 1, background: "#f4f5f7" }}>
          {/* Email client chrome */}
          <div style={{ background: "#fff", borderBottom: "1px solid #e5e7eb", padding: "12px 24px" }}>
            <div style={{ fontFamily: "Poppins, sans-serif", fontSize: 12, color: "#6b7280", marginBottom: 4 }}>
              <strong style={{ color: "#111" }}>From:</strong> Victory Volcano &lt;recognition@lavaautomation.com&gt;
            </div>
            <div style={{ fontFamily: "Poppins, sans-serif", fontSize: 12, color: "#6b7280", marginBottom: 4 }}>
              <strong style={{ color: "#111" }}>To:</strong> {eruption.honoree} &lt;{eruption.honoree.toLowerCase().replace(/ /g, ".")}@lavaautomation.com&gt;
            </div>
            <div style={{ fontFamily: "Poppins, sans-serif", fontSize: 12, color: "#6b7280" }}>
              <strong style={{ color: "#111" }}>Subject:</strong> 🌋 {eruption.nominator} just celebrated you on Victory Volcano
            </div>
          </div>

          {/* Email body */}
          <div style={{ padding: "0 24px 32px" }}>
            <div style={{ maxWidth: 540, margin: "0 auto", background: "#fff", borderRadius: "0 0 12px 12px", overflow: "hidden", boxShadow: "0 2px 12px rgba(0,0,0,0.08)" }}>

              {/* Header banner */}
              <div style={{ background: `linear-gradient(135deg, ${accent}, ${accent}cc)`, padding: "32px 32px 28px", textAlign: "center" }}>
                <div style={{ fontSize: 40, marginBottom: 8 }}>🌋</div>
                <div style={{ fontFamily: "Poppins, sans-serif", fontWeight: 900, fontSize: 24, color: "#fff", letterSpacing: "-0.02em", lineHeight: 1.2 }}>
                  You were celebrated!
                </div>
                <div style={{ fontFamily: "Poppins, sans-serif", fontSize: 14, color: "rgba(255,255,255,0.8)", marginTop: 8 }}>
                  Someone saw what you did and made sure everyone knows
                </div>
              </div>

              {/* Body */}
              <div style={{ padding: "28px 32px" }}>
                <div style={{ fontFamily: "Poppins, sans-serif", fontSize: 16, color: "#111", marginBottom: 20, lineHeight: 1.6 }}>
                  Hi <strong>{eruption.honoree.split(" ")[0]}</strong>,
                </div>
                <div style={{ fontFamily: "Poppins, sans-serif", fontSize: 15, color: "#374151", lineHeight: 1.7, marginBottom: 24 }}>
                  <strong>{eruption.nominator}</strong> nominated you on Victory Volcano — Lava Automation's recognition wall — for demonstrating <strong style={{ color: accent }}>{eruption.value}</strong>.
                </div>

                {/* Nomination card */}
                <div style={{ background: "#f9fafb", borderRadius: 12, padding: "20px 22px", border: `2px solid ${accent}22`, borderLeft: `4px solid ${accent}`, marginBottom: 24 }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 12 }}>
                    <span style={{ fontSize: 20 }}>{emoji}</span>
                    <span style={{ fontFamily: "Poppins, sans-serif", fontWeight: 800, fontSize: 12, color: accent, textTransform: "uppercase", letterSpacing: "0.06em" }}>{eruption.value}</span>
                  </div>
                  <div style={{ fontFamily: "Georgia, serif", fontSize: 15, color: "#374151", lineHeight: 1.75, fontStyle: "italic" }}>
                    "{eruption.story}"
                  </div>
                  <div style={{ marginTop: 14, fontFamily: "Poppins, sans-serif", fontSize: 12, color: "#9ca3af" }}>
                    — Nominated by <strong style={{ color: "#6b7280" }}>{eruption.nominator}</strong>
                  </div>
                </div>

                {/* CTA */}
                <div style={{ textAlign: "center", marginBottom: 28 }}>
                  <div style={{ display: "inline-block", padding: "14px 32px", borderRadius: 30, background: accent, color: "#fff", fontFamily: "Poppins, sans-serif", fontWeight: 700, fontSize: 15, cursor: "pointer" }}>
                    🌋 See your nomination on the wall →
                  </div>
                </div>

                <div style={{ fontFamily: "Poppins, sans-serif", fontSize: 14, color: "#6b7280", lineHeight: 1.7, borderTop: "1px solid #f3f4f6", paddingTop: 20 }}>
                  Your teammates can react, comment, and erupt on your nomination. Check the wall to see the response — and feel free to share it.
                </div>
              </div>

              {/* Footer */}
              <div style={{ background: "#f9fafb", padding: "16px 32px", textAlign: "center", borderTop: "1px solid #f3f4f6" }}>
                <div style={{ fontFamily: "Poppins, sans-serif", fontSize: 11, color: "#9ca3af" }}>
                  Victory Volcano · Lava Automation · <span style={{ color: "#d1d5db" }}>Unsubscribe</span>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Footer */}
        <div style={{ padding: "14px 24px", borderTop: `1px solid ${T.border}`, background: T.bgCard, flexShrink: 0, display: "flex", alignItems: "center", justifyContent: "space-between" }}>
          <div style={{ fontFamily: "Poppins, sans-serif", fontSize: 12, color: T.textMuted }}>
            HubSpot Workflow: <strong>Victory Volcano — Celebration Email</strong>
          </div>
          <button onClick={onClose} style={{ padding: "9px 22px", borderRadius: 10, background: accent, color: "#fff", border: "none", fontFamily: "Poppins, sans-serif", fontWeight: 700, fontSize: 13, cursor: "pointer" }}>
            Got it ✓
          </button>
        </div>
      </div>
    </div>
  );
}

// ─── Weekly Digest Builder ───────────────────────────────────────────────────
function WeeklyDigestBuilder({ eruptions, profiles, onClose }) {
  const VALUE_COLOR = {
    "Collaborative Communication": "#145365",
    "Relentless Customer Success":  "#e73835",
    "Courageous Attitude":          "#92400e",
    "High Integrity":               "#15803d",
    "Smart and Capable":            "#7c3aed",
  };
  const [tab, setTab] = useState("preview"); // "preview" | "payload"
  const [sending, setSending] = useState(false);
  const [sendResult, setSendResult] = useState(null); // { ok, pending?, msg }

  const weekAgo = Date.now() - 7 * 86400000;
  const thisWeek = eruptions.filter(e => e.status === "approved" && new Date(e.timestamp) > weekAgo);
  const allApproved = eruptions.filter(e => e.status === "approved");
  const display = thisWeek.length >= 3 ? thisWeek : allApproved.slice(0, 5);
  const topNomination = [...display].sort((a, b) => b.eruptions - a.eruptions)[0];
  const valueCounts = display.reduce((acc, e) => { acc[e.value] = (acc[e.value] || 0) + 1; return acc; }, {});
  const topValue = Object.entries(valueCounts).sort((a, b) => b[1] - a[1])[0]?.[0];

  // HubSpot payload that gets sent to trigger the digest workflow
  const hubspotPayload = {
    workflow_trigger: "weekly_digest",
    send_date: new Date().toISOString(),
    week_of: new Date(weekAgo).toLocaleDateString("en-US", { month: "long", day: "numeric" }) + " – " + new Date().toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" }),
    total_nominations_this_week: display.length,
    top_value_this_week: topValue || "",
    top_nomination_honoree: topNomination?.honoree || "",
    top_nomination_nominator: topNomination?.nominator || "",
    top_nomination_value: topNomination?.value || "",
    top_nomination_story: topNomination?.story?.slice(0, 200) || "",
    top_nomination_eruptions: topNomination?.eruptions || 0,
    spotlight_nominations: display.slice(0, 3).map(e => ({
      id: e.id, honoree: e.honoree, nominator: e.nominator,
      value: e.value, story: e.story.slice(0, 120), eruptions: e.eruptions,
      department: e.department, country: e.country,
    })),
    intranet_url: INTRANET_URL,
  };

  // Real send — posts the digest trigger to HubSpot (same gating as Monthly Recap)
  const sendNow = async () => {
    setSending(true);
    setSendResult(null);
    if (!HUBSPOT_API_KEY) {
      console.info("[HubSpot] Weekly digest payload ready (no API key set):", hubspotPayload);
      setSendResult({ ok: false, pending: true, msg: "HubSpot not connected yet — payload is built and logged to console. Once the API key is set, this triggers the digest workflow." });
      setSending(false);
      return;
    }
    try {
      // Triggers the "Weekly Digest" workflow via a custom behavioral event
      const res = await fetch("https://api.hubapi.com/events/v3/send", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${HUBSPOT_API_KEY}` },
        body: JSON.stringify({ eventName: "victory_volcano_weekly_digest", properties: hubspotPayload }),
      });
      if (!res.ok) throw new Error(`HubSpot API ${res.status}`);
      setSendResult({ ok: true, msg: "✅ Digest trigger sent to HubSpot. The workflow will send within a few minutes." });
    } catch (err) {
      setSendResult({ ok: false, msg: `Failed to reach HubSpot: ${err.message}. Check the API key and network.` });
    }
    setSending(false);
  };

  return (
    <div style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.8)", zIndex: 2000, display: "flex", alignItems: "center", justifyContent: "center", padding: 24 }}
      onClick={e => { if (e.target === e.currentTarget) onClose(); }}
    >
      <div style={{ background: T.bgCard, borderRadius: 20, width: "100%", maxWidth: 700, maxHeight: "92vh", display: "flex", flexDirection: "column", boxShadow: "0 24px 80px rgba(0,0,0,0.4)", overflow: "hidden" }}>

        {/* Header */}
        <div style={{ padding: "16px 24px", borderBottom: `1px solid ${T.border}`, display: "flex", alignItems: "center", justifyContent: "space-between", flexShrink: 0 }}>
          <div>
            <div style={{ fontFamily: "Poppins, sans-serif", fontWeight: 800, fontSize: 16, color: T.text }}>📰 Weekly Digest</div>
            <div style={{ fontFamily: "Poppins, sans-serif", fontSize: 12, color: T.textMuted, marginTop: 2 }}>
              {display.length} nomination{display.length !== 1 ? "s" : ""} from the past 7 days · Sent every Monday to all staff & VAs
            </div>
          </div>
          <button onClick={onClose} style={{ background: "none", border: "none", color: T.textMuted, fontSize: 22, cursor: "pointer" }}>×</button>
        </div>

        {/* HubSpot note */}
        <div style={{ padding: "10px 24px", background: "#fffbf0", borderBottom: `1px solid #f59e0b33`, display: "flex", alignItems: "center", gap: 10, flexShrink: 0 }}>
          <span style={{ fontSize: 16 }}>⚡</span>
          <div style={{ fontFamily: "Poppins, sans-serif", fontSize: 12, color: "#92400e" }}>
            <strong>Automated by HubSpot</strong> — every Monday, HubSpot triggers this digest to your full contact list. "Send now" below manually triggers it outside the schedule.
          </div>
        </div>

        {/* Tab bar */}
        <div style={{ display: "flex", borderBottom: `1px solid ${T.border}`, flexShrink: 0 }}>
          {[{ key: "preview", label: "📧 Email Preview" }, { key: "payload", label: "⚙️ HubSpot Payload" }].map(t => (
            <button key={t.key} onClick={() => setTab(t.key)} style={{ padding: "12px 20px", border: "none", cursor: "pointer", background: "transparent", fontFamily: "Poppins, sans-serif", fontSize: 13, fontWeight: 700, color: tab === t.key ? T.accent : T.textMuted, borderBottom: tab === t.key ? `3px solid ${T.accent}` : "3px solid transparent", transition: "all 0.15s" }}>
              {t.label}
            </button>
          ))}
        </div>

        <div style={{ flex: 1, overflowY: "auto" }}>

          {/* EMAIL PREVIEW TAB */}
          {tab === "preview" && (
            <div style={{ background: "#f4f5f7", padding: "24px" }}>
              <div style={{ maxWidth: 560, margin: "0 auto", background: "#fff", borderRadius: 12, overflow: "hidden", boxShadow: "0 2px 16px rgba(0,0,0,0.1)" }}>

                {/* Header */}
                <div style={{ background: "linear-gradient(135deg, #24242d, #16161e)", padding: "28px 32px", textAlign: "center" }}>
                  <div style={{ fontSize: 32, marginBottom: 8 }}>🌋</div>
                  <div style={{ fontFamily: "Poppins, sans-serif", fontWeight: 900, fontSize: 22, color: "#fff", letterSpacing: "-0.02em" }}>Victory Volcano</div>
                  <div style={{ fontFamily: "Poppins, sans-serif", fontSize: 13, color: "rgba(255,255,255,0.55)", marginTop: 4 }}>Weekly Recognition Digest</div>
                  <div style={{ fontFamily: "Poppins, sans-serif", fontSize: 11, color: "rgba(255,255,255,0.35)", marginTop: 8 }}>
                    {new Date(weekAgo).toLocaleDateString("en-US", { month: "long", day: "numeric" })} – {new Date().toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" })}
                  </div>
                </div>

                {/* Stats bar */}
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", borderBottom: "1px solid #f3f4f6" }}>
                  {[
                    { label: "Nominations", value: display.length },
                    { label: "Top Value", value: topValue ? topValue.split(" ")[0] : "—" },
                    { label: "Total Eruptions", value: display.reduce((s, e) => s + e.eruptions, 0) },
                  ].map((s, i) => (
                    <div key={i} style={{ padding: "16px 12px", textAlign: "center", borderRight: i < 2 ? "1px solid #f3f4f6" : "none" }}>
                      <div style={{ fontFamily: "Poppins, sans-serif", fontWeight: 900, fontSize: 22, color: "#111" }}>{s.value}</div>
                      <div style={{ fontFamily: "Poppins, sans-serif", fontSize: 11, color: "#9ca3af", marginTop: 2 }}>{s.label}</div>
                    </div>
                  ))}
                </div>

                {/* Nominations */}
                <div style={{ padding: "20px 28px" }}>
                  <div style={{ fontFamily: "Poppins, sans-serif", fontWeight: 800, fontSize: 13, color: "#374151", marginBottom: 16, textTransform: "uppercase", letterSpacing: "0.06em" }}>This Week's Highlights</div>
                  {display.slice(0, 3).map((e, i) => {
                    const ac = VALUE_COLOR[e.value] || "#e73835";
                    return (
                      <div key={e.id} style={{ marginBottom: 16, padding: "16px 18px", background: "#f9fafb", borderRadius: 10, borderLeft: `4px solid ${ac}` }}>
                        <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", marginBottom: 8 }}>
                          <div>
                            <div style={{ fontFamily: "Poppins, sans-serif", fontWeight: 800, fontSize: 14, color: "#111" }}>{e.honoree}</div>
                            <div style={{ fontFamily: "Poppins, sans-serif", fontSize: 11, color: "#9ca3af" }}>{e.position} · {e.department}</div>
                          </div>
                          <span style={{ fontFamily: "Poppins, sans-serif", fontSize: 10, fontWeight: 700, padding: "3px 8px", borderRadius: 20, background: `${ac}18`, color: ac, border: `1px solid ${ac}33` }}>{e.value.split(" ")[0]}</span>
                        </div>
                        <div style={{ fontFamily: "Georgia, serif", fontSize: 13, color: "#4b5563", lineHeight: 1.65, fontStyle: "italic", marginBottom: 8 }}>
                          "{e.story.slice(0, 120)}{e.story.length > 120 ? "…" : ""}"
                        </div>
                        <div style={{ fontFamily: "Poppins, sans-serif", fontSize: 11, color: "#9ca3af" }}>
                          Nominated by <strong style={{ color: "#6b7280" }}>{e.nominator}</strong> · 🌋 {e.eruptions}
                        </div>
                      </div>
                    );
                  })}

                  {/* CTA */}
                  <div style={{ textAlign: "center", margin: "24px 0 8px" }}>
                    <div style={{ display: "inline-block", padding: "13px 28px", borderRadius: 30, background: "#24242d", color: "#fff", fontFamily: "Poppins, sans-serif", fontWeight: 700, fontSize: 14, cursor: "pointer" }}>
                      🌋 See the full Volcano Wall →
                    </div>
                  </div>
                  <div style={{ fontFamily: "Poppins, sans-serif", fontSize: 12, color: "#9ca3af", textAlign: "center", lineHeight: 1.6 }}>
                    React, comment, and celebrate your teammates.<br />Every nomination deserves a 🔥.
                  </div>
                </div>

                {/* Footer */}
                <div style={{ background: "#f9fafb", padding: "16px 28px", borderTop: "1px solid #f3f4f6", textAlign: "center" }}>
                  <div style={{ fontFamily: "Poppins, sans-serif", fontSize: 11, color: "#9ca3af" }}>
                    Victory Volcano · Lava Automation · <span style={{ color: "#d1d5db" }}>Unsubscribe</span>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* HUBSPOT PAYLOAD TAB */}
          {tab === "payload" && (
            <div style={{ padding: "24px" }}>
              <div style={{ background: T.bgCardHover, borderRadius: 12, border: `1px solid ${T.border}`, padding: "16px 20px", marginBottom: 16 }}>
                <div style={{ fontFamily: "Poppins, sans-serif", fontWeight: 700, fontSize: 13, color: T.text, marginBottom: 6 }}>What happens in HubSpot</div>
                <div style={{ fontFamily: "Poppins, sans-serif", fontSize: 12, color: T.textMuted, lineHeight: 1.7 }}>
                  This payload is sent to your HubSpot portal to trigger the "Weekly Digest" workflow.
                  The workflow uses the <code style={{ background: T.border, padding: "1px 5px", borderRadius: 4 }}>spotlight_nominations</code> array to populate the email template's dynamic content, and sends to all contacts with <code style={{ background: T.border, padding: "1px 5px", borderRadius: 4 }}>receive_digest = true</code>.
                </div>
              </div>
              <div style={{ background: "#1a1d21", borderRadius: 12, padding: "16px 20px", overflow: "auto" }}>
                <pre style={{ fontFamily: "'Courier New', monospace", fontSize: 12, color: "#e2e8f0", margin: 0, lineHeight: 1.7 }}>
                  {JSON.stringify(hubspotPayload, null, 2)}
                </pre>
              </div>
            </div>
          )}
        </div>

        {/* Send result banner */}
        {sendResult && (
          <div style={{ padding: "10px 24px", background: sendResult.ok ? "#e8f8f0" : sendResult.pending ? "#fff8e7" : "#fdeaea", borderTop: `1px solid ${sendResult.ok ? "#15803d33" : sendResult.pending ? "#f59e0b33" : "#e7383533"}`, display: "flex", alignItems: "center", gap: 10, flexShrink: 0 }}>
            <span style={{ fontSize: 15 }}>{sendResult.ok ? "✅" : sendResult.pending ? "⚡" : "⚠️"}</span>
            <span style={{ fontFamily: "Poppins, sans-serif", fontSize: 12, color: sendResult.ok ? "#15803d" : sendResult.pending ? "#92400e" : "#b91c1c", flex: 1 }}>{sendResult.msg}</span>
            <button onClick={() => setSendResult(null)} style={{ background: "none", border: "none", color: "#999", fontSize: 16, cursor: "pointer" }}>×</button>
          </div>
        )}

        {/* Footer actions */}
        <div style={{ padding: "14px 24px", borderTop: `1px solid ${T.border}`, background: T.bgCard, flexShrink: 0, display: "flex", alignItems: "center", gap: 12 }}>
          <div style={{ flex: 1, fontFamily: "Poppins, sans-serif", fontSize: 12, color: T.textMuted }}>
            Auto-sends every Monday at 9 AM via HubSpot Workflow. Send Now triggers it outside the schedule.
          </div>
          <button onClick={onClose} style={{ padding: "9px 18px", borderRadius: 10, border: `1px solid ${T.border}`, background: "transparent", fontFamily: "Poppins, sans-serif", fontWeight: 600, fontSize: 13, cursor: "pointer", color: T.textMuted }}>
            Close
          </button>
          <button onClick={sendNow} disabled={sending} style={{ padding: "9px 22px", borderRadius: 10, background: sending ? "#888" : T.accent, color: "#fff", border: "none", fontFamily: "Poppins, sans-serif", fontWeight: 700, fontSize: 13, cursor: sending ? "default" : "pointer", transition: "background 0.2s" }}>
            {sending ? "Sending…" : "🚀 Send Now"}
          </button>
        </div>
      </div>
    </div>
  );
}

function SlackPubMatPreview({ eruption, profile, onClose, onApproveWithStyle }) {
  const [showEmailPreview, setShowEmailPreview] = useState(false);
  const VALUE_EMOJI = {
    "Collaborative Communication": "🤝",
    "Relentless Customer Success":  "🏆",
    "Courageous Attitude":          "🦁",
    "High Integrity":               "💎",
    "Smart and Capable":            "🧠",
  };
  const VALUE_COLOR = {
    "Collaborative Communication": "#145365",
    "Relentless Customer Success":  "#e73835",
    "Courageous Attitude":          "#92400e",
    "High Integrity":               "#15803d",
    "Smart and Capable":            "#7c3aed",
  };

  const COLORWAYS = [
    { key: "value",    label: "Core Value",  desc: "Matches the nominated value",  getColor: () => VALUE_COLOR[eruption.value] || "#e73835" },
    { key: "lava",     label: "Lava Red",    desc: "Lava brand red",                color: "#e73835" },
    { key: "midnight", label: "Midnight",    desc: "Deep dark blue",                color: "#1e293b" },
    { key: "gold",     label: "Gold",        desc: "Warm celebration gold",         color: "#b45309" },
    { key: "teal",     label: "Teal",        desc: "Lava teal",                     color: "#145365" },
    { key: "purple",   label: "Purple",      desc: "Rich violet",                   color: "#7c3aed" },
    { key: "rose",     label: "Rose",        desc: "Warm pink",                     color: "#be185d" },
    { key: "forest",   label: "Forest",      desc: "Deep green",                    color: "#15803d" },
    { key: "custom",   label: "Custom",      desc: "Pick your own color",           color: null },
  ];

  const FONTS = [
    { key: "poppins",  label: "Poppins",     family: "Poppins, sans-serif" },
    { key: "serif",    label: "Playfair",    family: "Georgia, 'Times New Roman', serif" },
    { key: "mono",     label: "Mono",        family: "'Courier New', Courier, monospace" },
    { key: "system",   label: "System",      family: "-apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif" },
    { key: "impact",   label: "Impact",      family: "'Arial Black', Impact, sans-serif" },
  ];

  const LAYOUTS = [
    { key: "default",  label: "Standard",    icon: "▤" },
    { key: "centered", label: "Centered",    icon: "▣" },
    { key: "minimal",  label: "Minimal",     icon: "▭" },
    { key: "bold",     label: "Bold",        icon: "▮" },
  ];

  const [colorwayKey, setColorwayKey] = useState("value");
  const [customColor, setCustomColor] = useState("#e73835");
  const [fontKey, setFontKey] = useState("poppins");
  const [layout, setLayout] = useState("default");
  const [showEmoji, setShowEmoji] = useState(true);
  const [showEruptions, setShowEruptions] = useState(true);
  const [showDept, setShowDept] = useState(true);
  const [caption, setCaption] = useState("");
  const [channelTag, setChannelTag] = useState("#victory-volcano");

  // Resolve final accent color
  const accentColor = (() => {
    const cw = COLORWAYS.find(c => c.key === colorwayKey);
    if (!cw) return "#e73835";
    if (colorwayKey === "value") return VALUE_COLOR[eruption.value] || "#e73835";
    if (colorwayKey === "custom") return customColor;
    return cw.color || "#e73835";
  })();

  const font = FONTS.find(f => f.key === fontKey)?.family || "Poppins, sans-serif";
  const emoji = VALUE_EMOJI[eruption.value] || "🔥";
  const flag = eruption.country === "PH" ? "🇵🇭" : "🇺🇸";
  const photo = profile?.photo;

  // Pub mat card — shared between all layouts
  const PubMat = () => {
    const isCentered  = layout === "centered";
    const isMinimal   = layout === "minimal";
    const isBold      = layout === "bold";

    return (
      <div style={{
        fontFamily: font,
        background: "#1a1d21",
        borderRadius: 10,
        overflow: "hidden",
        borderLeft: `5px solid ${accentColor}`,
        boxShadow: "0 4px 24px rgba(0,0,0,0.4)",
      }}>
        {/* Honoree row */}
        <div style={{
          padding: isBold ? "18px 18px 12px" : "14px 16px 10px",
          display: "flex",
          flexDirection: isCentered ? "column" : "row",
          alignItems: isCentered ? "center" : "flex-start",
          gap: 12,
          textAlign: isCentered ? "center" : "left",
          borderBottom: `1px solid rgba(255,255,255,0.07)`,
          background: isBold ? `${accentColor}15` : "transparent",
        }}>
          {/* Photo / initials */}
          {photo ? (
            <img src={photo} alt={eruption.honoree} style={{
              width: isBold ? 68 : 52, height: isBold ? 68 : 52,
              borderRadius: isCentered ? "50%" : 8,
              objectFit: "cover", flexShrink: 0,
              border: `2px solid ${accentColor}66`,
              order: isCentered ? -1 : 1,
            }} />
          ) : (
            <div style={{
              width: isBold ? 68 : 52, height: isBold ? 68 : 52,
              borderRadius: isCentered ? "50%" : 8,
              background: `linear-gradient(135deg, ${accentColor}, ${accentColor}88)`,
              display: "flex", alignItems: "center", justifyContent: "center",
              fontSize: isBold ? 24 : 18, fontWeight: 900, color: "#fff", flexShrink: 0,
              order: isCentered ? -1 : 1,
            }}>
              {eruption.honoree.split(" ").slice(0, 2).map(n => n[0]).join("")}
            </div>
          )}

          <div style={{ flex: 1 }}>
            {/* Name */}
            <div style={{
              fontSize: isBold ? 20 : 16, fontWeight: 900,
              color: "#fff", marginBottom: 3, lineHeight: 1.2,
              letterSpacing: isBold ? "-0.02em" : "normal",
            }}>
              {eruption.honoree} {flag}
            </div>
            {/* Position / dept */}
            {showDept && !isMinimal && (
              <div style={{ fontSize: 11, color: "rgba(255,255,255,0.45)", marginBottom: 8 }}>
                {eruption.position} · {eruption.department}
              </div>
            )}
            {/* Value badge */}
            <div style={{
              display: isCentered ? "inline-flex" : "inline-flex",
              alignItems: "center", gap: 5,
              padding: "3px 10px", borderRadius: 20,
              background: `${accentColor}30`,
              border: `1px solid ${accentColor}66`,
            }}>
              {showEmoji && <span style={{ fontSize: 12 }}>{emoji}</span>}
              <span style={{ fontSize: 10, fontWeight: 800, color: accentColor, letterSpacing: "0.04em", textTransform: "uppercase" }}>
                {eruption.value}
              </span>
            </div>
          </div>
        </div>

        {/* Story */}
        {!isMinimal && (
          <div style={{
            padding: isCentered ? "14px 20px" : "12px 16px",
            fontSize: isBold ? 14 : 13,
            color: "rgba(255,255,255,0.82)",
            lineHeight: 1.7,
            textAlign: isCentered ? "center" : "left",
            fontStyle: "italic",
            borderBottom: `1px solid rgba(255,255,255,0.06)`,
          }}>
            "{eruption.story.length > 160 ? eruption.story.slice(0, 160) + "…" : eruption.story}"
          </div>
        )}

        {/* Caption (optional) */}
        {caption && (
          <div style={{
            padding: "8px 16px",
            fontSize: 12, color: accentColor, fontWeight: 700,
            textAlign: isCentered ? "center" : "left",
            borderBottom: `1px solid rgba(255,255,255,0.06)`,
          }}>
            {caption}
          </div>
        )}

        {/* Context footer */}
        <div style={{
          padding: "8px 16px 12px",
          display: "flex", alignItems: "center",
          justifyContent: isCentered ? "center" : "space-between",
          gap: 12, flexWrap: "wrap",
        }}>
          <span style={{ fontSize: 11, color: "rgba(255,255,255,0.38)" }}>
            Nominated by <strong style={{ color: "rgba(255,255,255,0.6)" }}>{eruption.nominator}</strong>
          </span>
          {showEruptions && (
            <span style={{ fontSize: 11, color: "rgba(255,255,255,0.38)" }}>
              🌋 {eruption.eruptions} eruption{eruption.eruptions !== 1 ? "s" : ""}
            </span>
          )}
        </div>

        {/* CTA buttons */}
        <div style={{ padding: "4px 16px 14px", display: "flex", gap: 8, justifyContent: isCentered ? "center" : "flex-start" }}>
          <div style={{ padding: "6px 14px", borderRadius: 6, background: accentColor, color: "#fff", fontSize: 12, fontWeight: 700 }}>
            🌋 Erupt on this
          </div>
          <div style={{ padding: "6px 14px", borderRadius: 6, background: "rgba(255,255,255,0.1)", color: "rgba(255,255,255,0.7)", fontSize: 12, fontWeight: 600 }}>
            View Volcano Wall
          </div>
        </div>
      </div>
    );
  };

  const Toggle = ({ label, value, onChange }) => (
    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "8px 0", borderBottom: `1px solid ${T.border}` }}>
      <span style={{ fontFamily: "Poppins, sans-serif", fontSize: 12, color: T.text }}>{label}</span>
      <button onClick={() => onChange(!value)} style={{
        width: 36, height: 20, borderRadius: 10, border: "none", cursor: "pointer", padding: 2,
        background: value ? accentColor : T.border, transition: "background 0.2s", position: "relative",
      }}>
        <div style={{ width: 16, height: 16, borderRadius: "50%", background: "#fff", position: "absolute", top: 2, left: value ? 18 : 2, transition: "left 0.2s" }} />
      </button>
    </div>
  );

  const SectionLabel = ({ children }) => (
    <div style={{ fontFamily: "Poppins, sans-serif", fontSize: 10, fontWeight: 700, color: T.textMuted, textTransform: "uppercase", letterSpacing: "0.1em", marginBottom: 10, marginTop: 18 }}>
      {children}
    </div>
  );

  return (
    <div style={{ position: "fixed", inset: 0, zIndex: 4000, display: "flex", alignItems: "stretch", justifyContent: "center" }}>
      <div onClick={onClose} style={{ position: "absolute", inset: 0, background: "rgba(0,0,0,0.65)" }} />

      {/* Panel */}
      <div style={{
        position: "relative", display: "flex", flexDirection: "row",
        width: "100%", maxWidth: 960, margin: "auto",
        background: T.bgCard, borderRadius: 20, overflow: "hidden",
        boxShadow: "0 32px 100px rgba(0,0,0,0.4)", maxHeight: "92vh",
      }}>

        {/* ── Left: Controls ── */}
        <div style={{ width: 300, flexShrink: 0, borderRight: `1px solid ${T.border}`, display: "flex", flexDirection: "column", overflowY: "auto" }}>
          {/* Header */}
          <div style={{ background: T.sidebar, padding: "16px 20px", flexShrink: 0 }}>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
              <div style={{ fontFamily: "Poppins, sans-serif", fontWeight: 800, fontSize: 14, color: "#fff" }}>
                🎨 Customise Pub Mat
              </div>
              <button onClick={onClose} style={{ background: "none", border: "none", color: "rgba(255,255,255,0.5)", fontSize: 20, cursor: "pointer" }}>×</button>
            </div>
            <div style={{ fontFamily: "Poppins, sans-serif", fontSize: 11, color: "rgba(255,255,255,0.4)", marginTop: 2 }}>
              Live preview updates as you edit
            </div>
          </div>

          <div style={{ padding: "8px 20px 24px", flex: 1 }}>

            {/* Colorway */}
            <SectionLabel>Accent Colour</SectionLabel>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 6, marginBottom: 8 }}>
              {COLORWAYS.filter(c => c.key !== "custom").map(cw => {
                const c = cw.key === "value" ? (VALUE_COLOR[eruption.value] || "#e73835") : cw.color;
                const active = colorwayKey === cw.key;
                return (
                  <button key={cw.key} onClick={() => setColorwayKey(cw.key)} title={cw.desc} style={{
                    padding: "7px 6px", borderRadius: 8, cursor: "pointer", border: `2px solid ${active ? c : T.border}`,
                    background: active ? `${c}18` : T.bgCardHover, display: "flex", flexDirection: "column", alignItems: "center", gap: 4,
                    transition: "all 0.15s",
                  }}>
                    <div style={{ width: 18, height: 18, borderRadius: "50%", background: c, flexShrink: 0 }} />
                    <span style={{ fontFamily: "Poppins, sans-serif", fontSize: 9, fontWeight: 700, color: active ? c : T.textMuted }}>{cw.label}</span>
                  </button>
                );
              })}
              {/* Custom */}
              <button onClick={() => setColorwayKey("custom")} title="Pick your own" style={{
                padding: "7px 6px", borderRadius: 8, cursor: "pointer",
                border: `2px solid ${colorwayKey === "custom" ? customColor : T.border}`,
                background: colorwayKey === "custom" ? `${customColor}18` : T.bgCardHover,
                display: "flex", flexDirection: "column", alignItems: "center", gap: 4,
                transition: "all 0.15s",
              }}>
                <div style={{ width: 18, height: 18, borderRadius: "50%", background: `conic-gradient(red,yellow,lime,cyan,blue,magenta,red)`, flexShrink: 0 }} />
                <span style={{ fontFamily: "Poppins, sans-serif", fontSize: 9, fontWeight: 700, color: colorwayKey === "custom" ? customColor : T.textMuted }}>Custom</span>
              </button>
            </div>
            {colorwayKey === "custom" && (
              <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 8 }}>
                <input type="color" value={customColor} onChange={e => setCustomColor(e.target.value)}
                  style={{ width: 36, height: 32, borderRadius: 8, border: `1px solid ${T.border}`, cursor: "pointer", padding: 2, background: "transparent" }} />
                <input value={customColor} onChange={e => setCustomColor(e.target.value)}
                  style={{ flex: 1, padding: "6px 10px", borderRadius: 8, border: `1px solid ${T.border}`, fontFamily: "Poppins, sans-serif", fontSize: 12, color: T.text, background: T.bgCard, outline: "none" }} />
              </div>
            )}

            {/* Font */}
            <SectionLabel>Font</SectionLabel>
            <div style={{ display: "flex", flexDirection: "column", gap: 5, marginBottom: 4 }}>
              {FONTS.map(f => (
                <button key={f.key} onClick={() => setFontKey(f.key)} style={{
                  padding: "8px 12px", borderRadius: 8, cursor: "pointer", textAlign: "left",
                  border: `1.5px solid ${fontKey === f.key ? accentColor : T.border}`,
                  background: fontKey === f.key ? `${accentColor}12` : "transparent",
                  display: "flex", alignItems: "center", gap: 10, transition: "all 0.15s",
                }}>
                  <span style={{ fontFamily: f.family, fontSize: 16, color: fontKey === f.key ? accentColor : T.text, fontWeight: 700, width: 28 }}>Aa</span>
                  <span style={{ fontFamily: "Poppins, sans-serif", fontSize: 12, fontWeight: 600, color: fontKey === f.key ? accentColor : T.textMuted }}>{f.label}</span>
                </button>
              ))}
            </div>

            {/* Layout */}
            <SectionLabel>Layout</SectionLabel>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 6, marginBottom: 4 }}>
              {LAYOUTS.map(l => (
                <button key={l.key} onClick={() => setLayout(l.key)} style={{
                  padding: "8px 10px", borderRadius: 8, cursor: "pointer",
                  border: `1.5px solid ${layout === l.key ? accentColor : T.border}`,
                  background: layout === l.key ? `${accentColor}12` : "transparent",
                  display: "flex", alignItems: "center", gap: 6, transition: "all 0.15s",
                }}>
                  <span style={{ fontSize: 16, color: layout === l.key ? accentColor : T.textMuted }}>{l.icon}</span>
                  <span style={{ fontFamily: "Poppins, sans-serif", fontSize: 11, fontWeight: 600, color: layout === l.key ? accentColor : T.textMuted }}>{l.label}</span>
                </button>
              ))}
            </div>

            {/* Toggles */}
            <SectionLabel>Show / Hide</SectionLabel>
            <Toggle label="Value emoji" value={showEmoji} onChange={setShowEmoji} />
            <Toggle label="Eruption count" value={showEruptions} onChange={setShowEruptions} />
            <Toggle label="Position & department" value={showDept} onChange={setShowDept} />

            {/* Custom caption */}
            <SectionLabel>Custom Caption</SectionLabel>
            <input
              value={caption}
              onChange={e => setCaption(e.target.value)}
              placeholder="e.g. 🔥 This one goes to the wall!"
              style={{ width: "100%", padding: "9px 12px", borderRadius: 8, border: `1.5px solid ${T.border}`, fontFamily: "Poppins, sans-serif", fontSize: 12, color: T.text, background: T.bgCard, outline: "none", boxSizing: "border-box" }}
              onFocus={e => e.target.style.borderColor = accentColor}
              onBlur={e => e.target.style.borderColor = T.border}
            />

            {/* Channel */}
            <SectionLabel>Slack Channel</SectionLabel>
            <input
              value={channelTag}
              onChange={e => setChannelTag(e.target.value)}
              placeholder="#victory-volcano"
              style={{ width: "100%", padding: "9px 12px", borderRadius: 8, border: `1.5px solid ${T.border}`, fontFamily: "Poppins, sans-serif", fontSize: 12, color: T.text, background: T.bgCard, outline: "none", boxSizing: "border-box" }}
              onFocus={e => e.target.style.borderColor = accentColor}
              onBlur={e => e.target.style.borderColor = T.border}
            />
          </div>
        </div>

        {/* ── Right: Preview + Approve ── */}
        <div style={{ flex: 1, display: "flex", flexDirection: "column", background: "#0d0d0f", overflowY: "auto" }}>
          {/* Slack chrome bar */}
          <div style={{ background: "#19171d", padding: "10px 16px", display: "flex", alignItems: "center", gap: 8, flexShrink: 0, borderBottom: "1px solid rgba(255,255,255,0.06)" }}>
            <div style={{ width: 12, height: 12, borderRadius: "50%", background: "#ff5f57" }} />
            <div style={{ width: 12, height: 12, borderRadius: "50%", background: "#febc2e" }} />
            <div style={{ width: 12, height: 12, borderRadius: "50%", background: "#28c840" }} />
            <span style={{ marginLeft: 12, fontSize: 12, color: "rgba(255,255,255,0.4)", fontWeight: 600 }}>
              {channelTag || "#victory-volcano"}
            </span>
          </div>

          {/* Message wrapper */}
          <div style={{ padding: "20px 20px", flex: 1 }}>
            {/* Bot row */}
            <div style={{ display: "flex", gap: 10, alignItems: "flex-start", marginBottom: 10 }}>
              <div style={{ width: 36, height: 36, borderRadius: 8, background: "linear-gradient(135deg,#e73835,#ff6b35)", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 18, flexShrink: 0 }}>🌋</div>
              <div>
                <span style={{ fontSize: 14, fontWeight: 700, color: "#fff", fontFamily: "'Lato', sans-serif" }}>Victory Volcano</span>
                <span style={{ fontSize: 11, color: "rgba(255,255,255,0.35)", marginLeft: 8 }}>APP</span>
                <span style={{ fontSize: 11, color: "rgba(255,255,255,0.35)", marginLeft: 8 }}>just now</span>
                <div style={{ fontSize: 13, color: "rgba(255,255,255,0.72)", marginTop: 4, fontFamily: "'Lato', sans-serif" }}>
                  🌋 <strong style={{ color: "#fff" }}>{eruption.nominator}</strong> nominated <strong style={{ color: "#fff" }}>{eruption.honoree}</strong> for "<em>{eruption.value}</em>"
                </div>
              </div>
            </div>
            {/* Attachment */}
            <div style={{ marginLeft: 46 }}>
              <PubMat />
            </div>
          </div>

          {/* Approve bar */}
          <div style={{ padding: "14px 20px", borderTop: "1px solid rgba(255,255,255,0.08)", flexShrink: 0, background: "#19171d", display: "flex", gap: 10, alignItems: "center" }}>
            <div style={{ flex: 1, fontFamily: "Poppins, sans-serif", fontSize: 11, color: "rgba(255,255,255,0.35)" }}>
              {!photo && "⚠️ No profile photo — initials will show instead."}
              {photo && "✓ Profile photo will appear in the pub mat."}
            </div>
            <button onClick={() => setShowEmailPreview(true)} style={{ padding: "9px 16px", borderRadius: 10, border: "1px solid rgba(255,255,255,0.2)", background: "rgba(255,255,255,0.06)", color: "rgba(255,255,255,0.7)", fontFamily: "Poppins, sans-serif", fontWeight: 600, fontSize: 12, cursor: "pointer", display: "flex", alignItems: "center", gap: 6 }}>
              📧 Preview email
            </button>
            <button onClick={onClose} style={{ padding: "9px 18px", borderRadius: 10, border: "1px solid rgba(255,255,255,0.15)", background: "transparent", color: "rgba(255,255,255,0.55)", fontFamily: "Poppins, sans-serif", fontWeight: 600, fontSize: 13, cursor: "pointer" }}>
              Cancel
            </button>
            <button
              onClick={() => onApproveWithStyle({ accentColor, font, layout, showEmoji, showEruptions, showDept, caption, channelTag })}
              style={{ padding: "10px 22px", borderRadius: 10, border: "none", background: accentColor, color: "#fff", fontFamily: "Poppins, sans-serif", fontWeight: 800, fontSize: 14, cursor: "pointer" }}>
              ✅ Approve & Post to Slack
            </button>
          </div>
        </div>
      </div>
      {showEmailPreview && <CelebrationEmailPreview eruption={eruption} onClose={() => setShowEmailPreview(false)} />}
    </div>
  );
}

function ApprovalQueue({ eruptions, winPosts = [], currentUser, onApprove, onReject, onDelete, onApproveWin, onRejectWin, onDeleteWin, onClose, getEffectiveRole: getER, profiles }) {
  const isSuperAdmin = (getER || getRole)(currentUser?.name) === "super_admin";
  const [tab, setTab] = useState("pending");
  const [rejectId, setRejectId] = useState(null);
  const [rejectNote, setRejectNote] = useState("");
  const [rejectWinId, setRejectWinId] = useState(null);
  const [rejectWinNote, setRejectWinNote] = useState("");
  const [slackPreview, setSlackPreview] = useState(null); // eruption object

  const pending  = eruptions.filter(e => e.status === "pending");
  const approved = eruptions.filter(e => e.status === "approved");
  const rejected = eruptions.filter(e => e.status === "rejected");

  // Win / Milestone posts share the queue. Legacy posts without a status are treated approved.
  const pendingWins  = winPosts.filter(w => w.status === "pending");
  const approvedWins = winPosts.filter(w => (w.status || "approved") === "approved");
  const rejectedWins = winPosts.filter(w => w.status === "rejected" || w.status === "needs_revision");

  const tabs = [
    { key: "pending",  label: "Pending",  count: pending.length + pendingWins.length,  color: "#f59e0b" },
    { key: "approved", label: "Approved", count: approved.length + approvedWins.length, color: "#15803d" },
    { key: "rejected", label: "Rejected", count: rejected.length + rejectedWins.length, color: B.red },
  ];

  const shown = tab === "pending" ? pending : tab === "approved" ? approved : rejected;
  const shownWins = tab === "pending" ? pendingWins : tab === "approved" ? approvedWins : rejectedWins;

  const RoleBadge = () => (
    <span style={{
      padding: "2px 10px", borderRadius: 10, fontSize: 10, fontWeight: 700,
      fontFamily: "Poppins, sans-serif",
      background: isSuperAdmin ? "rgba(231,56,53,0.15)" : "rgba(245,158,11,0.15)",
      color: isSuperAdmin ? B.red : "#f59e0b",
      border: `1px solid ${isSuperAdmin ? "rgba(231,56,53,0.3)" : "rgba(245,158,11,0.3)"}`,
    }}>
      {isSuperAdmin ? "⭐ Super Admin" : "🛡️ Admin"}
    </span>
  );

  return (
    <div style={{ position: "fixed", inset: 0, zIndex: 2000, display: "flex", justifyContent: "flex-end" }}>
      <div onClick={onClose} style={{ position: "absolute", inset: 0, background: "rgba(0,0,0,0.35)" }} />
      <div style={{
        position: "relative", width: 520, maxWidth: "96vw",
        background: T.bgCard, height: "100vh",
        display: "flex", flexDirection: "column",
        boxShadow: "-8px 0 40px rgba(0,0,0,0.2)", zIndex: 1,
      }}>
        {/* Header */}
        <div style={{ background: T.sidebar, padding: "20px 24px", flexShrink: 0 }}>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 8 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
              <span style={{ fontSize: 18 }}>⏳</span>
              <span style={{ fontFamily: "Poppins, sans-serif", fontWeight: 800, fontSize: 16, color: "#fff" }}>Approval Queue</span>
              <RoleBadge />
            </div>
            <button onClick={onClose} style={{ background: "none", border: "none", color: "rgba(255,255,255,0.5)", fontSize: 22, cursor: "pointer", lineHeight: 1 }}>×</button>
          </div>
          <div style={{ fontFamily: "Poppins, sans-serif", fontSize: 11, color: "rgba(255,255,255,0.4)" }}>
            Review nominations & win/milestone posts before they appear on the wall
          </div>
          {/* Tabs */}
          <div style={{ display: "flex", gap: 6, marginTop: 16 }}>
            {tabs.map(t => (
              <button key={t.key} onClick={() => setTab(t.key)} style={{
                padding: "6px 14px", borderRadius: 20, fontSize: 12, fontWeight: 700,
                fontFamily: "Poppins, sans-serif", cursor: "pointer",
                background: tab === t.key ? t.color : "rgba(255,255,255,0.08)",
                color: tab === t.key ? "#fff" : "rgba(255,255,255,0.5)",
                border: "none", display: "flex", alignItems: "center", gap: 6,
                transition: "all 0.15s",
              }}>
                {t.label}
                {t.count > 0 && (
                  <span style={{ background: tab === t.key ? "rgba(255,255,255,0.25)" : t.color, borderRadius: 8, padding: "1px 6px", fontSize: 10 }}>
                    {t.count}
                  </span>
                )}
              </button>
            ))}
          </div>
        </div>

        {/* List */}
        <div style={{ flex: 1, overflowY: "auto", padding: "12px 0" }}>
          {shown.length === 0 && shownWins.length === 0 ? (
            <div style={{ textAlign: "center", padding: "60px 24px" }}>
              <div style={{ fontSize: 36, marginBottom: 12 }}>
                {tab === "pending" ? "🎉" : tab === "approved" ? "✅" : "📭"}
              </div>
              <div style={{ fontFamily: "Poppins, sans-serif", fontSize: 14, color: T.textMuted }}>
                {tab === "pending" ? "Nothing waiting — all clear!" : tab === "approved" ? "Nothing approved yet." : "Nothing rejected."}
              </div>
            </div>
          ) : (
           <>
            {shown.map(e => (
              <div key={e.id} style={{
                margin: "0 16px 12px",
                background: T.bgCardHover, borderRadius: 14,
                border: `1px solid ${T.border}`,
                overflow: "hidden",
              }}>
                {/* Status stripe */}
                <div style={{ height: 3, background: tab === "pending" ? "#f59e0b" : tab === "approved" ? "#15803d" : B.red }} />

                <div style={{ padding: "14px 16px" }}>
                  {/* Nominator → Honoree */}
                  <div style={{ display: "flex", gap: 10, alignItems: "flex-start", marginBottom: 10 }}>
                    <Avatar name={e.nominator} size={38} />
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ fontFamily: "Poppins, sans-serif", fontSize: 13, color: T.text, lineHeight: 1.4 }}>
                        <span style={{ fontWeight: 700 }}>{e.nominator}</span>
                        <span style={{ color: T.textMuted }}> nominated </span>
                        <span style={{ fontWeight: 700, color: T.accent }}>{e.honoree}</span>
                      </div>
                      <div style={{ fontFamily: "Poppins, sans-serif", fontSize: 11, color: T.textMuted, marginTop: 2 }}>
                        {e.position} · {e.department} · {timeAgo(e.timestamp)}
                      </div>
                      <div style={{ marginTop: 6 }}>
                        <ValueBadge value={e.value} />
                      </div>
                    </div>
                    <CountryFlag country={e.country} />
                  </div>

                  {/* Story preview */}
                  <div style={{
                    fontFamily: "Poppins, sans-serif", fontSize: 13, color: T.text,
                    lineHeight: 1.55, padding: "10px 12px",
                    background: T.accentBg, borderRadius: 8,
                    borderLeft: `3px solid ${T.accent}`,
                    marginBottom: 12,
                  }}>
                    "{e.story.length > 140 ? e.story.slice(0, 140) + "…" : e.story}"
                  </div>

                  {/* Status info */}
                  {tab === "approved" && (
                    <div style={{ fontFamily: "Poppins, sans-serif", fontSize: 11, color: "#15803d", marginBottom: 10, display: "flex", alignItems: "center", gap: 6 }}>
                      <span>✅ Approved by <strong>{e.approvedBy}</strong></span>
                    </div>
                  )}
                  {tab === "rejected" && (
                    <div style={{ fontFamily: "Poppins, sans-serif", fontSize: 11, color: B.red, marginBottom: 10 }}>
                      ❌ Rejected by <strong>{e.rejectedBy}</strong>
                      {e.rejectionNote && <span style={{ color: T.textMuted }}> · "{e.rejectionNote}"</span>}
                    </div>
                  )}

                  {/* Reject note input */}
                  {rejectId === e.id && (
                    <div style={{ marginBottom: 10 }}>
                      <input
                        autoFocus
                        value={rejectNote}
                        onChange={ev => setRejectNote(ev.target.value)}
                        placeholder="Reason for rejection (optional)..."
                        style={{
                          width: "100%", padding: "8px 12px", borderRadius: 8,
                          border: `1.5px solid ${B.red}`, fontFamily: "Poppins, sans-serif",
                          fontSize: 12, color: T.text, background: T.bgCard,
                          outline: "none", boxSizing: "border-box",
                        }}
                        onKeyDown={ev => {
                          if (ev.key === "Enter") { onReject(e.id, rejectNote); setRejectId(null); setRejectNote(""); }
                          if (ev.key === "Escape") { setRejectId(null); setRejectNote(""); }
                        }}
                      />
                      <div style={{ display: "flex", gap: 6, marginTop: 6 }}>
                        <button onClick={() => { onReject(e.id, rejectNote); setRejectId(null); setRejectNote(""); }}
                          style={{ flex: 1, padding: "7px", borderRadius: 8, background: B.red, color: "#fff", border: "none", fontFamily: "Poppins, sans-serif", fontSize: 12, fontWeight: 700, cursor: "pointer" }}>
                          Confirm Reject
                        </button>
                        <button onClick={() => { onReject(e.id, rejectNote, true); setRejectId(null); setRejectNote(""); }}
                          style={{ flex: 1, padding: "7px", borderRadius: 8, background: "#f59e0b", color: "#fff", border: "none", fontFamily: "Poppins, sans-serif", fontSize: 12, fontWeight: 700, cursor: "pointer" }}>
                          🔄 Return for Revision
                        </button>
                        <button onClick={() => { setRejectId(null); setRejectNote(""); }}
                          style={{ padding: "7px 14px", borderRadius: 8, background: "transparent", color: T.textMuted, border: `1px solid ${T.border}`, fontFamily: "Poppins, sans-serif", fontSize: 12, cursor: "pointer" }}>
                          Cancel
                        </button>
                      </div>
                    </div>
                  )}

                  {/* Action buttons */}
                  <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                    {tab === "pending" && (
                      <>
                        <button onClick={() => onApprove(e.id)} style={{
                          flex: 1, padding: "8px 14px", borderRadius: 8,
                          background: "#15803d", color: "#fff", border: "none",
                          fontFamily: "Poppins, sans-serif", fontSize: 12, fontWeight: 700,
                          cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center", gap: 6,
                        }}>✅ Approve & Post to Slack</button>
                        <button onClick={() => setRejectId(e.id)} style={{
                          flex: 1, padding: "8px 14px", borderRadius: 8,
                          background: "transparent", color: B.red,
                          border: `1.5px solid ${B.red}`,
                          fontFamily: "Poppins, sans-serif", fontSize: 12, fontWeight: 700,
                          cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center", gap: 6,
                        }}>❌ Reject</button>
                        <button onClick={() => setSlackPreview(e)} title="Preview Slack post" style={{
                          padding: "8px 12px", borderRadius: 8,
                          background: "transparent", color: "#4A154B",
                          border: `1.5px solid #4A154B`,
                          fontFamily: "Poppins, sans-serif", fontSize: 12, fontWeight: 700,
                          cursor: "pointer",
                        }}>💬 Preview</button>
                      </>
                    )}
                    {tab === "rejected" && (
                      <button onClick={() => onApprove(e.id)} style={{
                        padding: "8px 14px", borderRadius: 8,
                        background: "#15803d", color: "#fff", border: "none",
                        fontFamily: "Poppins, sans-serif", fontSize: 12, fontWeight: 700, cursor: "pointer",
                      }}>↩ Approve anyway</button>
                    )}
                    {isSuperAdmin && (
                      <button onClick={() => { if (window.confirm(`Delete this nomination for ${e.honoree}? This cannot be undone.`)) onDelete(e.id); }} style={{
                        padding: "8px 12px", borderRadius: 8,
                        background: "transparent", color: T.textMuted,
                        border: `1px solid ${T.border}`,
                        fontFamily: "Poppins, sans-serif", fontSize: 12, cursor: "pointer",
                      }}>🗑️</button>
                    )}
                  </div>
                </div>
              </div>
            ))}
            {/* Win / Milestone posts awaiting the same review */}
            {shownWins.map(p => {
              const who = p.subject || p.author;
              const kind = p.type === "milestone" ? "milestone" : "win";
              return (
                <div key={p.id} style={{ margin: "0 16px 12px", background: T.bgCardHover, borderRadius: 14, border: `1px solid ${T.border}`, overflow: "hidden" }}>
                  <div style={{ height: 3, background: tab === "pending" ? "#145365" : tab === "approved" ? "#15803d" : B.red }} />
                  <div style={{ padding: "14px 16px" }}>
                    <div style={{ display: "flex", gap: 10, alignItems: "flex-start", marginBottom: 10 }}>
                      <Avatar name={p.author} size={38} photoUrl={profiles?.[p.author]?.photo || null} />
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div style={{ fontFamily: "Poppins, sans-serif", fontSize: 13, color: T.text, lineHeight: 1.4 }}>
                          <span style={{ fontWeight: 700 }}>{p.author}</span>
                          <span style={{ color: T.textMuted }}>{p.subject ? " is celebrating " : ` shared a ${kind}`}</span>
                          {p.subject && <span style={{ fontWeight: 700, color: T.accent }}>{p.subject}</span>}
                        </div>
                        <div style={{ fontFamily: "Poppins, sans-serif", fontSize: 11, color: T.textMuted, marginTop: 2 }}>
                          <span style={{ padding: "1px 8px", borderRadius: 8, background: "rgba(20,83,101,0.12)", color: "#145365", fontWeight: 700, marginRight: 6 }}>{p.mood} {p.type === "milestone" ? (p.milestoneCategory || "Milestone") : "Win"}</span>
                          {timeAgo(p.timestamp)}
                        </div>
                      </div>
                    </div>
                    {p.title && <div style={{ fontFamily: "Poppins, sans-serif", fontSize: 13, fontWeight: 700, color: T.text, marginBottom: 4 }}>{p.title}</div>}
                    {p.text && (
                      <div style={{ fontFamily: "Poppins, sans-serif", fontSize: 13, color: T.text, lineHeight: 1.55, padding: "10px 12px", background: T.accentBg, borderRadius: 8, borderLeft: `3px solid #145365`, marginBottom: 12 }}>
                        "{p.text.length > 200 ? p.text.slice(0, 200) + "…" : p.text}"
                      </div>
                    )}
                    {(p.attachments?.length > 0) && (
                      <div style={{ fontFamily: "Poppins, sans-serif", fontSize: 11, color: T.textMuted, marginBottom: 10 }}>📎 {p.attachments.length} attachment{p.attachments.length !== 1 ? "s" : ""}</div>
                    )}
                    {tab === "approved" && p.approvedBy && (
                      <div style={{ fontFamily: "Poppins, sans-serif", fontSize: 11, color: "#15803d", marginBottom: 10 }}>✅ Approved by <strong>{p.approvedBy}</strong></div>
                    )}
                    {tab === "rejected" && (
                      <div style={{ fontFamily: "Poppins, sans-serif", fontSize: 11, color: B.red, marginBottom: 10 }}>
                        {p.status === "needs_revision" ? "🔄 Returned for revision" : "❌ Rejected"} by <strong>{p.rejectedBy}</strong>
                        {p.rejectionNote && <span style={{ color: T.textMuted }}> · "{p.rejectionNote}"</span>}
                      </div>
                    )}
                    {rejectWinId === p.id && (
                      <div style={{ marginBottom: 10 }}>
                        <input autoFocus value={rejectWinNote} onChange={ev => setRejectWinNote(ev.target.value)} placeholder="Reason for rejection (optional)..."
                          style={{ width: "100%", padding: "8px 12px", borderRadius: 8, border: `1.5px solid ${B.red}`, fontFamily: "Poppins, sans-serif", fontSize: 12, color: T.text, background: T.bgCard, outline: "none", boxSizing: "border-box" }}
                          onKeyDown={ev => { if (ev.key === "Enter") { onRejectWin(p.id, rejectWinNote); setRejectWinId(null); setRejectWinNote(""); } if (ev.key === "Escape") { setRejectWinId(null); setRejectWinNote(""); } }}
                        />
                        <div style={{ display: "flex", gap: 6, marginTop: 6 }}>
                          <button onClick={() => { onRejectWin(p.id, rejectWinNote); setRejectWinId(null); setRejectWinNote(""); }} style={{ flex: 1, padding: "7px", borderRadius: 8, background: B.red, color: "#fff", border: "none", fontFamily: "Poppins, sans-serif", fontSize: 12, fontWeight: 700, cursor: "pointer" }}>Confirm Reject</button>
                          <button onClick={() => { onRejectWin(p.id, rejectWinNote, true); setRejectWinId(null); setRejectWinNote(""); }} style={{ flex: 1, padding: "7px", borderRadius: 8, background: "#f59e0b", color: "#fff", border: "none", fontFamily: "Poppins, sans-serif", fontSize: 12, fontWeight: 700, cursor: "pointer" }}>🔄 Return for Revision</button>
                          <button onClick={() => { setRejectWinId(null); setRejectWinNote(""); }} style={{ padding: "7px 14px", borderRadius: 8, background: "transparent", color: T.textMuted, border: `1px solid ${T.border}`, fontFamily: "Poppins, sans-serif", fontSize: 12, cursor: "pointer" }}>Cancel</button>
                        </div>
                      </div>
                    )}
                    <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                      {tab === "pending" && (
                        <>
                          <button onClick={() => onApproveWin(p.id)} style={{ flex: 1, padding: "8px 14px", borderRadius: 8, background: "#15803d", color: "#fff", border: "none", fontFamily: "Poppins, sans-serif", fontSize: 12, fontWeight: 700, cursor: "pointer" }}>✅ Approve &amp; Post</button>
                          <button onClick={() => setRejectWinId(p.id)} style={{ flex: 1, padding: "8px 14px", borderRadius: 8, background: "transparent", color: B.red, border: `1.5px solid ${B.red}`, fontFamily: "Poppins, sans-serif", fontSize: 12, fontWeight: 700, cursor: "pointer" }}>❌ Reject</button>
                        </>
                      )}
                      {tab === "rejected" && (
                        <button onClick={() => onApproveWin(p.id)} style={{ padding: "8px 14px", borderRadius: 8, background: "#15803d", color: "#fff", border: "none", fontFamily: "Poppins, sans-serif", fontSize: 12, fontWeight: 700, cursor: "pointer" }}>↩ Approve anyway</button>
                      )}
                      {isSuperAdmin && (
                        <button onClick={() => { if (window.confirm(`Delete this ${kind} post by ${p.author}? This cannot be undone.`)) onDeleteWin(p.id); }} style={{ padding: "8px 12px", borderRadius: 8, background: "transparent", color: T.textMuted, border: `1px solid ${T.border}`, fontFamily: "Poppins, sans-serif", fontSize: 12, cursor: "pointer" }}>🗑️</button>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
           </>
          )}
        </div>

        {/* Footer */}
        <div style={{ padding: "12px 24px", borderTop: `1px solid ${T.border}`, flexShrink: 0 }}>
          <div style={{ fontFamily: "Poppins, sans-serif", fontSize: 11, color: T.textMuted, textAlign: "center" }}>
            {pending.length + pendingWins.length} pending · {approved.length + approvedWins.length} approved · {rejected.length + rejectedWins.length} rejected · Approved posts auto-share to Slack 💬
          </div>
        </div>

        {/* Slack pub mat preview modal */}
        {slackPreview && (
          <SlackPubMatPreview
            eruption={slackPreview}
            profile={profiles?.[slackPreview.honoree] || {}}
            onClose={() => setSlackPreview(null)}
            onApproveWithStyle={(style) => {
              onApprove(slackPreview.id, style);
              setSlackPreview(null);
            }}
          />
        )}
      </div>
    </div>
  );
}

function RosterManager({ employees, onClose, onSave }) {
  const [list, setList] = useState(employees.map(e => ({ ...e })));
  const [editId, setEditId] = useState(null);
  const [search, setSearch] = useState("");
  const [form, setForm] = useState({});
  const [adding, setAdding] = useState(false);

  const filtered = list.filter(e =>
    !search || e.name.toLowerCase().includes(search.toLowerCase()) ||
    e.department?.toLowerCase().includes(search.toLowerCase())
  );

  const startEdit = (emp) => { setEditId(emp.name); setForm({ ...emp }); setAdding(false); };
  const startAdd = () => { setAdding(true); setEditId(null); setForm({ name: "", position: "", department: "", country: "PH", group: "Client", email: "", birthday: "", hireDate: "" }); };
  const cancelEdit = () => { setEditId(null); setAdding(false); setForm({}); };

  const saveEdit = () => {
    if (!form.name?.trim()) return;
    if (adding) {
      setList(prev => [...prev, { ...form, id: `emp-${Date.now()}` }]);
    } else {
      setList(prev => prev.map(e => e.name === editId ? { ...form } : e));
    }
    cancelEdit();
  };

  const removeEmp = (name) => {
    if (!window.confirm(`Remove ${name} from the roster?`)) return;
    setList(prev => prev.filter(e => e.name !== name));
  };

  const fieldStyle = { width: "100%", padding: "8px 10px", border: `1.5px solid ${T.border}`, borderRadius: 8, fontFamily: "Poppins, sans-serif", fontSize: 13, color: T.text, background: T.bg, outline: "none", boxSizing: "border-box" };

  return (
    <div style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.75)", zIndex: 2000, display: "flex", alignItems: "center", justifyContent: "center", padding: 24 }}
      onClick={e => { if (e.target === e.currentTarget) onClose(); }}
    >
      <div style={{ background: T.bgCard, borderRadius: 20, width: "100%", maxWidth: 780, maxHeight: "92vh", display: "flex", flexDirection: "column", boxShadow: "0 24px 80px rgba(0,0,0,0.4)" }}>
        {/* Header */}
        <div style={{ padding: "16px 24px", borderBottom: `1px solid ${T.border}`, display: "flex", alignItems: "center", gap: 12, flexShrink: 0 }}>
          <span style={{ fontSize: 20 }}>👥</span>
          <div style={{ flex: 1 }}>
            <div style={{ fontFamily: "Poppins, sans-serif", fontWeight: 800, fontSize: 16, color: T.text }}>Roster Manager</div>
            <div style={{ fontFamily: "Poppins, sans-serif", fontSize: 12, color: T.textMuted }}>{list.length} team members · Changes apply immediately</div>
          </div>
          <button onClick={startAdd} style={{ padding: "8px 16px", borderRadius: 10, background: T.accent, color: "#fff", border: "none", fontFamily: "Poppins, sans-serif", fontWeight: 700, fontSize: 13, cursor: "pointer" }}>+ Add member</button>
          <button onClick={onClose} style={{ background: "none", border: "none", color: T.textMuted, fontSize: 22, cursor: "pointer" }}>×</button>
        </div>

        {/* Note */}
        <div style={{ padding: "10px 24px", background: "#fffbf0", borderBottom: `1px solid #f59e0b33`, flexShrink: 0 }}>
          <span style={{ fontFamily: "Poppins, sans-serif", fontSize: 12, color: "#92400e" }}>
            ⚡ <strong>HubSpot note:</strong> When connected, the roster will sync automatically from HubSpot contacts. Until then, manage it here.
          </span>
        </div>

        {/* Search */}
        <div style={{ padding: "12px 24px", borderBottom: `1px solid ${T.border}`, flexShrink: 0 }}>
          <input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search by name or department…"
            style={{ ...fieldStyle, padding: "9px 12px" }} />
        </div>

        {/* Add form */}
        {adding && (
          <div style={{ padding: "16px 24px", background: T.accentBg, borderBottom: `1px solid ${T.border}`, flexShrink: 0 }}>
            <div style={{ fontFamily: "Poppins, sans-serif", fontWeight: 700, fontSize: 13, color: T.text, marginBottom: 12 }}>New team member</div>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 10, marginBottom: 10 }}>
              <div><label style={{ fontFamily: "Poppins, sans-serif", fontSize: 10, fontWeight: 700, color: T.textMuted, textTransform: "uppercase", letterSpacing: "0.05em", display: "block", marginBottom: 4 }}>Full Name *</label><input value={form.name || ""} onChange={e => setForm(f => ({ ...f, name: e.target.value }))} placeholder="e.g. Maria Santos" style={fieldStyle} /></div>
              <div><label style={{ fontFamily: "Poppins, sans-serif", fontSize: 10, fontWeight: 700, color: T.textMuted, textTransform: "uppercase", letterSpacing: "0.05em", display: "block", marginBottom: 4 }}>Position</label><input value={form.position || ""} onChange={e => setForm(f => ({ ...f, position: e.target.value }))} placeholder="e.g. Executive Assistant" style={fieldStyle} /></div>
              <div><label style={{ fontFamily: "Poppins, sans-serif", fontSize: 10, fontWeight: 700, color: T.textMuted, textTransform: "uppercase", letterSpacing: "0.05em", display: "block", marginBottom: 4 }}>Department</label><input value={form.department || ""} onChange={e => setForm(f => ({ ...f, department: e.target.value }))} placeholder="e.g. Customer Success" style={fieldStyle} /></div>
              <div><label style={{ fontFamily: "Poppins, sans-serif", fontSize: 10, fontWeight: 700, color: T.textMuted, textTransform: "uppercase", letterSpacing: "0.05em", display: "block", marginBottom: 4 }}>Email</label><input value={form.email || ""} onChange={e => setForm(f => ({ ...f, email: e.target.value }))} placeholder="email@lava.com" style={fieldStyle} /></div>
              <div><label style={{ fontFamily: "Poppins, sans-serif", fontSize: 10, fontWeight: 700, color: T.textMuted, textTransform: "uppercase", letterSpacing: "0.05em", display: "block", marginBottom: 4 }}>Birthday (MM-DD)</label><input value={form.birthday || ""} onChange={e => setForm(f => ({ ...f, birthday: e.target.value }))} placeholder="e.g. 06-19" style={fieldStyle} /></div>
              <div><label style={{ fontFamily: "Poppins, sans-serif", fontSize: 10, fontWeight: 700, color: T.textMuted, textTransform: "uppercase", letterSpacing: "0.05em", display: "block", marginBottom: 4 }}>Hire Date (YYYY-MM-DD)</label><input value={form.hireDate || ""} onChange={e => setForm(f => ({ ...f, hireDate: e.target.value }))} placeholder="e.g. 2023-01-15" style={fieldStyle} /></div>
            </div>
            <div style={{ display: "flex", gap: 10, alignItems: "center" }}>
              <div style={{ display: "flex", gap: 8 }}>
                {["PH", "US"].map(c => <button key={c} onClick={() => setForm(f => ({ ...f, country: c }))} style={{ padding: "6px 14px", borderRadius: 8, border: `1.5px solid ${form.country === c ? T.accent : T.border}`, background: form.country === c ? T.accentBg : "transparent", fontFamily: "Poppins, sans-serif", fontSize: 12, fontWeight: 700, color: form.country === c ? T.accent : T.textMuted, cursor: "pointer" }}>{c === "PH" ? "🇵🇭 PH" : "🇺🇸 US"}</button>)}
              </div>
              <div style={{ display: "flex", gap: 8 }}>
                {["HQ", "Client"].map(g => <button key={g} onClick={() => setForm(f => ({ ...f, group: g }))} style={{ padding: "6px 14px", borderRadius: 8, border: `1.5px solid ${form.group === g ? T.accent : T.border}`, background: form.group === g ? T.accentBg : "transparent", fontFamily: "Poppins, sans-serif", fontSize: 12, fontWeight: 700, color: form.group === g ? T.accent : T.textMuted, cursor: "pointer" }}>{g === "HQ" ? "🏢 HQ" : "🤝 VA"}</button>)}
              </div>
              <div style={{ marginLeft: "auto", display: "flex", gap: 8 }}>
                <button onClick={cancelEdit} style={{ padding: "8px 16px", borderRadius: 8, border: `1px solid ${T.border}`, background: "transparent", fontFamily: "Poppins, sans-serif", fontSize: 12, color: T.textMuted, cursor: "pointer" }}>Cancel</button>
                <button onClick={saveEdit} disabled={!form.name?.trim()} style={{ padding: "8px 18px", borderRadius: 8, background: form.name?.trim() ? T.accent : T.border, color: "#fff", border: "none", fontFamily: "Poppins, sans-serif", fontWeight: 700, fontSize: 12, cursor: form.name?.trim() ? "pointer" : "default" }}>Add member</button>
              </div>
            </div>
          </div>
        )}

        {/* List */}
        <div style={{ overflowY: "auto", flex: 1 }}>
          <table style={{ width: "100%", borderCollapse: "collapse" }}>
            <thead>
              <tr style={{ background: T.bgCardHover, borderBottom: `1px solid ${T.border}` }}>
                {["Name", "Position", "Department", "Country", "Type", "Birthday", "Actions"].map(h => (
                  <th key={h} style={{ padding: "10px 14px", fontFamily: "Poppins, sans-serif", fontSize: 11, fontWeight: 700, color: T.textMuted, textTransform: "uppercase", letterSpacing: "0.05em", textAlign: "left" }}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {filtered.map((emp, i) => (
                editId === emp.name ? (
                  <tr key={emp.name} style={{ background: T.accentBg, borderBottom: `1px solid ${T.border}` }}>
                    <td style={{ padding: "8px 14px" }} colSpan={7}>
                      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr 1fr 80px 100px 130px auto", gap: 8, alignItems: "center" }}>
                        <input value={form.name || ""} onChange={e => setForm(f => ({ ...f, name: e.target.value }))} style={fieldStyle} placeholder="Name" />
                        <input value={form.position || ""} onChange={e => setForm(f => ({ ...f, position: e.target.value }))} style={fieldStyle} placeholder="Position" />
                        <input value={form.department || ""} onChange={e => setForm(f => ({ ...f, department: e.target.value }))} style={fieldStyle} placeholder="Department" />
                        <input value={form.email || ""} onChange={e => setForm(f => ({ ...f, email: e.target.value }))} style={fieldStyle} placeholder="Email" />
                        <select value={form.country || "PH"} onChange={e => setForm(f => ({ ...f, country: e.target.value }))} style={{ ...fieldStyle, padding: "8px 6px" }}><option>PH</option><option>US</option></select>
                        <select value={form.group || "Client"} onChange={e => setForm(f => ({ ...f, group: e.target.value }))} style={{ ...fieldStyle, padding: "8px 6px" }}><option value="HQ">HQ</option><option value="Client">VA</option></select>
                        <input value={form.birthday || ""} onChange={e => setForm(f => ({ ...f, birthday: e.target.value }))} style={fieldStyle} placeholder="Birthday MM-DD" title="Birthday as MM-DD (e.g. 06-19)" />
                        <div style={{ display: "flex", gap: 6 }}>
                          <button onClick={saveEdit} style={{ padding: "6px 12px", borderRadius: 7, background: T.accent, color: "#fff", border: "none", fontFamily: "Poppins, sans-serif", fontSize: 11, fontWeight: 700, cursor: "pointer" }}>Save</button>
                          <button onClick={cancelEdit} style={{ padding: "6px 10px", borderRadius: 7, border: `1px solid ${T.border}`, background: "transparent", fontFamily: "Poppins, sans-serif", fontSize: 11, color: T.textMuted, cursor: "pointer" }}>✕</button>
                        </div>
                      </div>
                    </td>
                  </tr>
                ) : (
                  <tr key={emp.name} style={{ borderBottom: `1px solid ${T.border}`, background: i % 2 === 0 ? "transparent" : T.bgCardHover }}
                    onMouseEnter={e => e.currentTarget.style.background = T.bgCardHover}
                    onMouseLeave={e => e.currentTarget.style.background = i % 2 === 0 ? "transparent" : T.bgCardHover}
                  >
                    <td style={{ padding: "10px 14px" }}>
                      <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                        <Avatar name={emp.name} size={28} />
                        <span style={{ fontFamily: "Poppins, sans-serif", fontSize: 13, fontWeight: 700, color: T.text }}>{emp.name}</span>
                      </div>
                    </td>
                    <td style={{ padding: "10px 14px", fontFamily: "Poppins, sans-serif", fontSize: 12, color: T.textMuted }}>{emp.position || "—"}</td>
                    <td style={{ padding: "10px 14px", fontFamily: "Poppins, sans-serif", fontSize: 12, color: T.textMuted }}>{emp.department || "—"}</td>
                    <td style={{ padding: "10px 14px" }}>{emp.country === "PH" || emp.country === "US" ? <span style={{ fontFamily: "Poppins, sans-serif", fontSize: 11, fontWeight: 700, padding: "2px 8px", borderRadius: 10, background: emp.country === "PH" ? "#fff3e0" : "#e8f4fd", color: emp.country === "PH" ? "#9c5a00" : "#145365" }}>{emp.country === "PH" ? "🇵🇭 PH" : "🇺🇸 US"}</span> : <span style={{ color: T.textMuted, fontSize: 12 }}>—</span>}</td>
                    <td style={{ padding: "10px 14px" }}>{emp.group === "HQ" || emp.group === "Client" ? <span style={{ fontFamily: "Poppins, sans-serif", fontSize: 11, fontWeight: 700, padding: "2px 8px", borderRadius: 10, background: emp.group === "HQ" ? "#f0eaff" : "#e8f8f0", color: emp.group === "HQ" ? "#7c3aed" : "#15803d" }}>{emp.group === "HQ" ? "🏢 HQ" : "🤝 VA"}</span> : <span style={{ color: T.textMuted, fontSize: 12 }}>—</span>}</td>
                    <td style={{ padding: "10px 14px", fontFamily: "Poppins, sans-serif", fontSize: 12, color: T.textMuted }}>{emp.birthday || "—"}</td>
                    <td style={{ padding: "10px 14px" }}>
                      <div style={{ display: "flex", gap: 6 }}>
                        <button onClick={() => startEdit(emp)} style={{ padding: "4px 10px", borderRadius: 7, border: `1px solid ${T.border}`, background: "transparent", fontFamily: "Poppins, sans-serif", fontSize: 11, color: T.textMuted, cursor: "pointer" }}>✏️</button>
                        <button onClick={() => removeEmp(emp.name)} style={{ padding: "4px 10px", borderRadius: 7, border: `1px solid ${T.border}`, background: "transparent", fontFamily: "Poppins, sans-serif", fontSize: 11, color: B.red, cursor: "pointer" }}>🗑️</button>
                      </div>
                    </td>
                  </tr>
                )
              ))}
            </tbody>
          </table>
        </div>

        {/* Footer */}
        <div style={{ padding: "14px 24px", borderTop: `1px solid ${T.border}`, display: "flex", gap: 10, justifyContent: "flex-end", flexShrink: 0 }}>
          <button onClick={onClose} style={{ padding: "9px 18px", borderRadius: 10, border: `1px solid ${T.border}`, background: "transparent", fontFamily: "Poppins, sans-serif", fontWeight: 600, fontSize: 13, cursor: "pointer", color: T.textMuted }}>Cancel</button>
          <button onClick={() => { onSave(list); onClose(); }} style={{ padding: "9px 22px", borderRadius: 10, background: T.accent, color: "#fff", border: "none", fontFamily: "Poppins, sans-serif", fontWeight: 700, fontSize: 13, cursor: "pointer" }}>✓ Save roster</button>
        </div>
      </div>
    </div>
  );
}

function ParticipationReport({ eruptions, onClose }) {
  const [range, setRange] = useState("all"); // "week" | "month" | "all"

  const now = Date.now();
  const rangeMs = { week: 7 * 86400000, month: 30 * 86400000, all: Infinity };
  const cutoff = now - rangeMs[range];

  const inRange = eruptions.filter(e => e.status === "approved" && new Date(e.timestamp) > cutoff);

  // By department
  const byDept = {};
  inRange.forEach(e => { byDept[e.department] = (byDept[e.department] || 0) + 1; });
  const deptRows = Object.entries(byDept).sort((a, b) => b[1] - a[1]);

  // By core value
  const byValue = {};
  CORE_VALUES.forEach(v => { byValue[v] = inRange.filter(e => e.value === v).length; });

  // By country
  const ph = inRange.filter(e => e.country === "PH").length;
  const us = inRange.filter(e => e.country === "US").length;

  // HQ vs VA
  const hq = inRange.filter(e => { const emp = EMPLOYEES.find(m => m.name === e.honoree); return emp?.group === "HQ"; }).length;
  const va = inRange.filter(e => { const emp = EMPLOYEES.find(m => m.name === e.honoree); return emp?.group === "Client"; }).length;

  // Top nominators
  const nominatorCounts = {};
  inRange.forEach(e => { nominatorCounts[e.nominator] = (nominatorCounts[e.nominator] || 0) + 1; });
  const topNominators = Object.entries(nominatorCounts).sort((a, b) => b[1] - a[1]).slice(0, 5);

  // Top honorees
  const honoreeCounts = {};
  inRange.forEach(e => { honoreeCounts[e.honoree] = (honoreeCounts[e.honoree] || 0) + 1; });
  const topHonorees = Object.entries(honoreeCounts).sort((a, b) => b[1] - a[1]).slice(0, 5);

  // Approval rate
  const allInRange = eruptions.filter(e => new Date(e.timestamp) > cutoff);
  const approvalRate = allInRange.length ? Math.round((inRange.length / allInRange.length) * 100) : 0;

  const VALUE_COLOR = { "Collaborative Communication": "#145365", "Relentless Customer Success": "#e73835", "Courageous Attitude": "#92400e", "High Integrity": "#15803d", "Smart and Capable": "#7c3aed" };
  const maxDept = deptRows[0]?.[1] || 1;
  const maxValue = Math.max(...Object.values(byValue), 1);

  const StatCard = ({ label, value, sub, color }) => (
    <div style={{ background: T.bgCardHover, borderRadius: 12, padding: "16px 18px", border: `1px solid ${T.border}` }}>
      <div style={{ fontFamily: "Poppins, sans-serif", fontSize: 11, fontWeight: 700, color: T.textMuted, textTransform: "uppercase", letterSpacing: "0.06em", marginBottom: 6 }}>{label}</div>
      <div style={{ fontFamily: "Poppins, sans-serif", fontWeight: 900, fontSize: 28, color: color || T.accent, letterSpacing: "-0.02em" }}>{value}</div>
      {sub && <div style={{ fontFamily: "Poppins, sans-serif", fontSize: 11, color: T.textMuted, marginTop: 4 }}>{sub}</div>}
    </div>
  );

  return (
    <div style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.75)", zIndex: 2000, display: "flex", alignItems: "center", justifyContent: "center", padding: 24 }}
      onClick={e => { if (e.target === e.currentTarget) onClose(); }}
    >
      <div style={{ background: T.bgCard, borderRadius: 20, width: "100%", maxWidth: 820, maxHeight: "92vh", display: "flex", flexDirection: "column", boxShadow: "0 24px 80px rgba(0,0,0,0.4)" }}>
        {/* Header */}
        <div style={{ padding: "16px 24px", borderBottom: `1px solid ${T.border}`, display: "flex", alignItems: "center", gap: 12, flexShrink: 0 }}>
          <span style={{ fontSize: 20 }}>📊</span>
          <div style={{ flex: 1 }}>
            <div style={{ fontFamily: "Poppins, sans-serif", fontWeight: 800, fontSize: 16, color: T.text }}>Participation Report</div>
            <div style={{ fontFamily: "Poppins, sans-serif", fontSize: 12, color: T.textMuted }}>Recognition metrics · SMART Rock tracking</div>
          </div>
          <div style={{ display: "flex", gap: 6 }}>
            {[{ key: "week", label: "7 days" }, { key: "month", label: "30 days" }, { key: "all", label: "All time" }].map(r => (
              <button key={r.key} onClick={() => setRange(r.key)} style={{ padding: "6px 14px", borderRadius: 20, border: `1.5px solid ${range === r.key ? T.accent : T.border}`, background: range === r.key ? T.accentBg : "transparent", fontFamily: "Poppins, sans-serif", fontSize: 12, fontWeight: 700, color: range === r.key ? T.accent : T.textMuted, cursor: "pointer" }}>{r.label}</button>
            ))}
          </div>
          <button onClick={onClose} style={{ background: "none", border: "none", color: T.textMuted, fontSize: 22, cursor: "pointer" }}>×</button>
        </div>

        <div style={{ overflowY: "auto", flex: 1, padding: "20px 24px", display: "flex", flexDirection: "column", gap: 20 }}>

          {/* Top stats */}
          <div style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: 12 }}>
            <StatCard label="Total nominations" value={inRange.length} sub={`Target: 30+${inRange.length >= 30 ? " ✅" : ""}`} color={inRange.length >= 30 ? "#15803d" : T.accent} />
            <StatCard label="Approval rate" value={`${approvalRate}%`} sub={`${allInRange.length} total submitted`} />
            <StatCard label="VA nominations" value={va} sub={`Target: 10+${va >= 10 ? " ✅" : ""}`} color={va >= 10 ? "#15803d" : "#f59e0b"} />
            <StatCard label="PH / US split" value={`${ph} / ${us}`} sub="PH · US nominations" />
          </div>

          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 20 }}>

            {/* By Core Value */}
            <div style={{ background: T.bgCardHover, borderRadius: 14, padding: "18px 20px", border: `1px solid ${T.border}` }}>
              <div style={{ fontFamily: "Poppins, sans-serif", fontWeight: 800, fontSize: 13, color: T.text, marginBottom: 14 }}>By Core Value</div>
              {CORE_VALUES.map(v => (
                <div key={v} style={{ marginBottom: 10 }}>
                  <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 4 }}>
                    <span style={{ fontFamily: "Poppins, sans-serif", fontSize: 12, color: T.text, fontWeight: 600 }}>{v.split(" ").slice(0, 2).join(" ")}</span>
                    <span style={{ fontFamily: "Poppins, sans-serif", fontSize: 12, fontWeight: 800, color: VALUE_COLOR[v] }}>{byValue[v]}</span>
                  </div>
                  <div style={{ height: 6, borderRadius: 3, background: T.border, overflow: "hidden" }}>
                    <div style={{ height: "100%", width: `${(byValue[v] / maxValue) * 100}%`, background: VALUE_COLOR[v], borderRadius: 3, transition: "width 0.4s" }} />
                  </div>
                </div>
              ))}
            </div>

            {/* By Department */}
            <div style={{ background: T.bgCardHover, borderRadius: 14, padding: "18px 20px", border: `1px solid ${T.border}` }}>
              <div style={{ fontFamily: "Poppins, sans-serif", fontWeight: 800, fontSize: 13, color: T.text, marginBottom: 14 }}>By Department</div>
              {deptRows.length === 0 && <div style={{ fontFamily: "Poppins, sans-serif", fontSize: 13, color: T.textMuted }}>No data yet.</div>}
              {deptRows.slice(0, 8).map(([dept, count]) => (
                <div key={dept} style={{ marginBottom: 8 }}>
                  <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 3 }}>
                    <span style={{ fontFamily: "Poppins, sans-serif", fontSize: 12, color: T.text, fontWeight: 600 }}>{dept}</span>
                    <span style={{ fontFamily: "Poppins, sans-serif", fontSize: 12, fontWeight: 800, color: T.accent }}>{count}</span>
                  </div>
                  <div style={{ height: 5, borderRadius: 3, background: T.border, overflow: "hidden" }}>
                    <div style={{ height: "100%", width: `${(count / maxDept) * 100}%`, background: T.accent, borderRadius: 3 }} />
                  </div>
                </div>
              ))}
            </div>

          </div>

          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 20 }}>

            {/* Top Nominators */}
            <div style={{ background: T.bgCardHover, borderRadius: 14, padding: "18px 20px", border: `1px solid ${T.border}` }}>
              <div style={{ fontFamily: "Poppins, sans-serif", fontWeight: 800, fontSize: 13, color: T.text, marginBottom: 14 }}>Top Nominators</div>
              {topNominators.length === 0 && <div style={{ fontFamily: "Poppins, sans-serif", fontSize: 13, color: T.textMuted }}>No data yet.</div>}
              {topNominators.map(([name, count], i) => (
                <div key={name} style={{ display: "flex", alignItems: "center", gap: 10, padding: "8px 0", borderBottom: i < topNominators.length - 1 ? `1px solid ${T.border}` : "none" }}>
                  <span style={{ fontSize: i < 3 ? 16 : 12, width: 20, textAlign: "center", fontFamily: "Poppins, sans-serif", fontWeight: 700, color: T.textMuted }}>{["🥇","🥈","🥉"][i] || i + 1}</span>
                  <Avatar name={name} size={26} />
                  <span style={{ fontFamily: "Poppins, sans-serif", fontSize: 13, fontWeight: 700, color: T.text, flex: 1 }}>{name}</span>
                  <span style={{ fontFamily: "Poppins, sans-serif", fontSize: 12, fontWeight: 800, color: T.accent }}>{count}</span>
                </div>
              ))}
            </div>

            {/* Top Honorees */}
            <div style={{ background: T.bgCardHover, borderRadius: 14, padding: "18px 20px", border: `1px solid ${T.border}` }}>
              <div style={{ fontFamily: "Poppins, sans-serif", fontWeight: 800, fontSize: 13, color: T.text, marginBottom: 14 }}>Most Celebrated</div>
              {topHonorees.length === 0 && <div style={{ fontFamily: "Poppins, sans-serif", fontSize: 13, color: T.textMuted }}>No data yet.</div>}
              {topHonorees.map(([name, count], i) => (
                <div key={name} style={{ display: "flex", alignItems: "center", gap: 10, padding: "8px 0", borderBottom: i < topHonorees.length - 1 ? `1px solid ${T.border}` : "none" }}>
                  <span style={{ fontSize: i < 3 ? 16 : 12, width: 20, textAlign: "center", fontFamily: "Poppins, sans-serif", fontWeight: 700, color: T.textMuted }}>{["🥇","🥈","🥉"][i] || i + 1}</span>
                  <Avatar name={name} size={26} />
                  <span style={{ fontFamily: "Poppins, sans-serif", fontSize: 13, fontWeight: 700, color: T.text, flex: 1 }}>{name}</span>
                  <span style={{ fontFamily: "Poppins, sans-serif", fontSize: 12, fontWeight: 800, color: T.accent }}>{count}</span>
                </div>
              ))}
            </div>

          </div>

          {/* SMART Rock checklist */}
          <div style={{ background: T.bgCardHover, borderRadius: 14, padding: "18px 20px", border: `1px solid ${T.border}` }}>
            <div style={{ fontFamily: "Poppins, sans-serif", fontWeight: 800, fontSize: 13, color: T.text, marginBottom: 14 }}>SMART Rock Checklist</div>
            {[
              { label: "30+ nominations submitted", done: inRange.length >= 30, value: `${inRange.length} / 30` },
              { label: "VA nominations (10+ target)", done: va >= 10, value: `${va} / 10` },
              { label: "PH team participation", done: ph > 0, value: `${ph} PH nominations` },
              { label: "US team participation", done: us > 0, value: `${us} US nominations` },
              { label: "All 5 core values represented", done: Object.values(byValue).every(v => v > 0), value: `${Object.values(byValue).filter(v => v > 0).length} / 5 values used` },
              { label: "Admin queue clearance rate 100%", done: approvalRate === 100, value: `${approvalRate}% approval rate` },
            ].map((item, i) => (
              <div key={i} style={{ display: "flex", alignItems: "center", gap: 12, padding: "10px 0", borderBottom: i < 5 ? `1px solid ${T.border}` : "none" }}>
                <span style={{ fontSize: 18, flexShrink: 0 }}>{item.done ? "✅" : "⏳"}</span>
                <span style={{ fontFamily: "Poppins, sans-serif", fontSize: 13, color: T.text, flex: 1, fontWeight: item.done ? 600 : 400 }}>{item.label}</span>
                <span style={{ fontFamily: "Poppins, sans-serif", fontSize: 12, fontWeight: 700, color: item.done ? "#15803d" : T.textMuted }}>{item.value}</span>
              </div>
            ))}
          </div>

        </div>
      </div>
    </div>
  );
}


// ── Anniversary & Recap components ────────────────────────────────────────────

function AnniversaryEditModal({ anniversary, profile, onSubmit, onClose, onOpenPubmat }) {
  const y = anniversary.years;
  const def = `Today marks ${y} incredible year${y!==1?"s":""} of ${anniversary.name} being part of the Lava family. ${y===1?"What a first year — welcome to the journey.":y<3?"The growth has been real and the impact unmistakable.":y<5?"Consistency, heart, and an unwavering commitment to the team.":y+" years of showing up, leveling up, and lifting those around them."} Thank you for everything you bring to Lava. 🌋`;
  const [story, setStory] = useState(def);
  const [generating, setGenerating] = useState(false);
  const regenerate = async () => {
    if (!SPINE_AI_PROXY_URL) {
      setStory("AI drafter unavailable — spine proxy not configured. Edit the message below.");
      return;
    }
    setGenerating(true);
    try {
      const resp = await fetch(SPINE_AI_PROXY_URL, { method:"POST", headers:{"Content-Type":"application/json"}, body: JSON.stringify({ system:"Write warm work anniversary messages for Lava Automation. No em dashes. Max 3 sentences. End with 🌋", messages:[{role:"user",content:`Write a ${y}-year work anniversary shoutout for ${anniversary.name} at Lava Automation.`}] }) });
      const data = await resp.json();
      const text = data.content?.find(c=>c.type==="text")?.text||"";
      if(text) setStory(text);
    } catch{}
    setGenerating(false);
  };
  return (
    <div style={{position:"fixed",inset:0,zIndex:4000,display:"flex",alignItems:"center",justifyContent:"center",padding:20}}>
      <div onClick={onClose} style={{position:"absolute",inset:0,background:"rgba(0,0,0,0.6)"}}/>
      <div style={{position:"relative",width:"100%",maxWidth:500,background:T.bgCard,borderRadius:20,overflow:"hidden",boxShadow:"0 24px 80px rgba(0,0,0,0.4)"}}>
        <div style={{height:4,background:"linear-gradient(90deg,#db2777,#ec4899)"}}/>
        <div style={{padding:"24px 28px"}}>
          <div style={{display:"flex",alignItems:"center",gap:14,marginBottom:20}}>
            {profile.photo?<img src={profile.photo} alt={anniversary.name} style={{width:52,height:52,borderRadius:"50%",objectFit:"cover",border:"3px solid #db277744",flexShrink:0}}/>:<Avatar name={anniversary.name} size={52}/>}
            <div>
              <div style={{fontFamily:"Poppins,sans-serif",fontWeight:800,fontSize:17,color:T.text,marginBottom:2}}>{anniversary.name}</div>
              <div style={{display:"flex",alignItems:"center",gap:8}}>
                <span style={{fontFamily:"Poppins,sans-serif",fontSize:12,color:"#db2777",fontWeight:700}}>🎂 {y}-Year Anniversary</span>
                <TenureBadge name={anniversary.name} size="sm"/>
              </div>
            </div>
            <button onClick={onClose} style={{marginLeft:"auto",background:"none",border:"none",color:T.textMuted,fontSize:22,cursor:"pointer"}}>×</button>
          </div>
          <div style={{marginBottom:14}}>
            <div style={{display:"flex",alignItems:"center",justifyContent:"space-between",marginBottom:6}}>
              <label style={{fontFamily:"Poppins,sans-serif",fontSize:11,fontWeight:700,color:T.textMuted,textTransform:"uppercase",letterSpacing:"0.06em"}}>Shoutout Message</label>
              <button onClick={regenerate} disabled={generating} style={{padding:"4px 12px",borderRadius:12,border:"none",background:"#db2777",color:"#fff",fontFamily:"Poppins,sans-serif",fontSize:10,fontWeight:700,cursor:"pointer"}}>{generating?"...":"✨ Re-generate"}</button>
            </div>
            <textarea value={story} onChange={e=>setStory(e.target.value)} rows={5} style={{width:"100%",padding:"12px 14px",borderRadius:10,border:`1.5px solid ${T.border}`,fontFamily:"Poppins,sans-serif",fontSize:13,color:T.text,background:T.bgCard,outline:"none",resize:"vertical",boxSizing:"border-box",lineHeight:1.65}}/>
          </div>
          <div style={{display:"flex",gap:8}}>
            <button onClick={()=>onOpenPubmat(story)} style={{flex:1,padding:"11px",borderRadius:12,border:`1.5px solid #db2777`,background:"transparent",color:"#db2777",fontFamily:"Poppins,sans-serif",fontWeight:700,fontSize:13,cursor:"pointer"}}>🎨 Preview Pub Mat</button>
            <button onClick={()=>onSubmit(story)} disabled={!story.trim()} style={{flex:1,padding:"11px",borderRadius:12,border:"none",background:"#db2777",color:"#fff",fontFamily:"Poppins,sans-serif",fontWeight:800,fontSize:13,cursor:"pointer"}}>🌋 Submit Shoutout</button>
          </div>
        </div>
      </div>
    </div>
  );
}

function InlinePubMat({ eruption }) {
  const cfg = eruption.pubmatConfig||{};
  const {colorway="brand",layout="standard",agency="",photo=null}=cfg;
  const years=eruption.anniversaryYears||1;
  const name=eruption.honoree;
  const COLORWAYS={brand:{bg:"#e73835",bg2:"#c02b29",text:"#fff",logo:"#fff"},dark:{bg:"#24242d",bg2:"#0d0f14",text:"#fff",logo:"#e73835"},pink:{bg:"#fce7f3",bg2:"#fbb6ce",text:"#3b1a2e",logo:"#e73835"},mauve:{bg:"#5c0038",bg2:"#3b0025",text:"#fff",logo:"#fce7f3"},teal:{bg:"#145365",bg2:"#0a3345",text:"#fff",logo:"#fff"},white:{bg:"#ffffff",bg2:"#f0ece8",text:"#1B120B",logo:"#e73835"}};
  const ME={1:"🌱",2:"🌿",3:"🔥",4:"💎",5:"⭐",6:"🏆",7:"🥇",8:"🌋",9:"🌟",10:"👑"};
  const cw=COLORWAYS[colorway]||COLORWAYS.brand;
  const badge=ME[Math.min(years,10)]||"🎉";
  const initials=name.split(" ").slice(0,2).map(n=>n[0]).join("").toUpperCase();
  const milestoneLabel=`${years} Year${years!==1?"s":""}`;
  return (
    <div style={{borderRadius:14,overflow:"hidden",margin:"12px 0 4px",boxShadow:"0 4px 20px rgba(0,0,0,0.18)",fontFamily:"Poppins,sans-serif",position:"relative"}}>
      <div style={{position:"absolute",inset:0,backgroundImage:`radial-gradient(${cw.text}18 1px, transparent 1px)`,backgroundSize:"18px 18px",pointerEvents:"none"}}/>
      {layout==="bold"?(
        <div style={{background:cw.bg,position:"relative",zIndex:1,textAlign:"center",padding:"18px 18px 16px"}}>
          <div style={{display:"flex",alignItems:"center",justifyContent:"center",gap:6,marginBottom:10}}><LavaLogoSVG color={cw.logo} size={20}/><span style={{fontFamily:"Arial Black,sans-serif",fontWeight:900,fontSize:12,color:cw.logo,letterSpacing:"0.06em"}}>LAVA</span></div>
          <div style={{fontFamily:"Arial Black,sans-serif",fontSize:56,fontWeight:900,color:"transparent",WebkitTextStroke:`2px ${cw.text}`,opacity:0.1,lineHeight:1,marginBottom:-10}}>{years}</div>
          <div style={{fontFamily:"Arial Black,sans-serif",fontSize:18,color:cw.text,letterSpacing:"0.1em",marginBottom:12}}>YEAR{years!==1?"S":""}</div>
          <div style={{display:"flex",justifyContent:"center",marginBottom:12}}><div style={{width:100,height:100,borderRadius:"50%",border:`4px solid ${cw.text}`,overflow:"hidden",boxShadow:"0 6px 20px rgba(0,0,0,0.3)"}}>{photo?<img src={photo} alt={name} style={{width:"100%",height:"100%",objectFit:"cover"}}/>:<div style={{width:"100%",height:"100%",background:`linear-gradient(135deg,${cw.bg2},${cw.bg})`,display:"flex",alignItems:"center",justifyContent:"center",fontSize:28,fontWeight:900,color:cw.text}}>{initials}</div>}</div></div>
          <div style={{fontFamily:"Arial Black,sans-serif",fontSize:16,color:cw.text,marginBottom:4}}>{name}</div>
          {agency&&<div style={{fontFamily:"Poppins,sans-serif",fontSize:10,color:`${cw.text}88`,marginBottom:6}}>CLIENT · {agency}</div>}
          <div style={{display:"inline-flex",alignItems:"center",gap:5,padding:"3px 10px",borderRadius:16,background:"rgba(0,0,0,0.2)"}}><span>{badge}</span><span style={{fontFamily:"Poppins,sans-serif",fontSize:10,color:cw.text,fontWeight:700}}>{milestoneLabel} with Lava</span></div>
        </div>
      ):layout==="minimal"?(
        <div style={{background:cw.bg,padding:"16px 18px",position:"relative",zIndex:1}}>
          <div style={{display:"flex",alignItems:"center",gap:6,marginBottom:12}}><LavaLogoSVG color={cw.logo} size={18}/><span style={{fontFamily:"Arial Black,sans-serif",fontWeight:900,fontSize:10,color:cw.logo,letterSpacing:"0.06em"}}>LAVA</span></div>
          <div style={{fontFamily:"Arial Black,Impact,sans-serif",fontSize:9,color:cw.text,letterSpacing:"0.2em",opacity:0.6,marginBottom:2}}>CELEBRATING</div>
          <div style={{fontFamily:"Arial Black,Impact,sans-serif",fontSize:20,color:cw.text,lineHeight:1.1,marginBottom:agency?4:10}}>{name}</div>
          {agency&&<div style={{display:"flex",alignItems:"center",gap:5,marginBottom:10}}><span style={{padding:"1px 5px",borderRadius:3,background:`${cw.text}18`,fontSize:8,fontWeight:800,color:cw.text,border:`1px solid ${cw.text}30`,letterSpacing:"0.08em"}}>CLIENT</span><span style={{fontFamily:"Poppins,sans-serif",fontSize:10,color:`${cw.text}88`}}>{agency}</span></div>}
          <div style={{borderRadius:8,overflow:"hidden",marginBottom:10}}>{photo?<img src={photo} alt={name} style={{width:"100%",height:120,objectFit:"cover",display:"block"}}/>:<div style={{width:"100%",height:120,background:`linear-gradient(135deg,${cw.bg2},${cw.bg})`,display:"flex",alignItems:"center",justifyContent:"center",fontSize:32,fontWeight:900,color:cw.text}}>{initials}</div>}</div>
          <div style={{display:"flex",alignItems:"center",justifyContent:"space-between"}}><div><div style={{fontFamily:"Arial Black,sans-serif",fontSize:22,fontWeight:900,color:cw.text,lineHeight:1}}>{years}</div><div style={{fontFamily:"Poppins,sans-serif",fontSize:9,color:`${cw.text}88`,fontWeight:600}}>YR{years!==1?"S":""} WITH LAVA</div></div><div style={{fontSize:24}}>{badge}</div></div>
        </div>
      ):(
        <>
          <div style={{background:cw.bg,padding:"14px 18px 0",position:"relative",zIndex:1}}>
            <div style={{display:"flex",alignItems:"center",justifyContent:"space-between",marginBottom:8}}><div style={{display:"flex",alignItems:"center",gap:6}}><LavaLogoSVG color={cw.logo} size={22}/><span style={{fontFamily:"Arial Black,sans-serif",fontWeight:900,fontSize:12,color:cw.logo,letterSpacing:"0.06em"}}>LAVA</span></div><TenureBadge name={name} size="sm"/></div>
            <div style={{overflow:"hidden",lineHeight:1}}>
              <div style={{fontFamily:"Arial Black,Impact,sans-serif",fontSize:32,fontWeight:900,color:cw.text,letterSpacing:"-0.01em",textShadow:`2px 2px 0 ${cw.bg2}`,lineHeight:1.05}}>ANNIVERSARY</div>
              {[26,20].map((sz,i)=><div key={i} style={{fontFamily:"Arial Black,Impact,sans-serif",fontSize:sz,fontWeight:900,color:"transparent",WebkitTextStroke:`1.5px ${cw.text}`,opacity:0.1+i*0.06,lineHeight:1.05}}>ANNIVERSARY</div>)}
            </div>
            <div style={{display:"flex",justifyContent:"center",padding:"10px 0 0",position:"relative"}}>
              <div style={{background:"#fff",padding:"6px 6px 20px",borderRadius:3,boxShadow:"0 8px 24px rgba(0,0,0,0.35)",transform:"rotate(-1deg)",display:"inline-block"}}>
                {photo?<img src={photo} alt={name} style={{width:140,height:140,objectFit:"cover",display:"block"}}/>:<div style={{width:140,height:140,background:`linear-gradient(135deg,${cw.bg2},${cw.bg})`,display:"flex",alignItems:"center",justifyContent:"center",fontSize:36,fontWeight:900,color:cw.text}}>{initials}</div>}
              </div>
              <span style={{position:"absolute",top:16,left:24,color:cw.text,fontSize:14,opacity:0.7}}>✦</span>
              <span style={{position:"absolute",bottom:12,right:22,color:cw.text,fontSize:16,opacity:0.5}}>★</span>
            </div>
          </div>
          <div style={{background:"rgba(0,0,0,0.85)",padding:"10px 16px 12px",position:"relative",zIndex:1}}>
            <div style={{fontFamily:"Arial Black,Impact,sans-serif",fontSize:17,color:"#fff",marginBottom:3,lineHeight:1.1}}>{name}</div>
            {agency&&<div style={{display:"flex",alignItems:"center",gap:5,marginBottom:4}}><span style={{padding:"1px 5px",borderRadius:3,background:"rgba(255,255,255,0.12)",fontSize:8,fontWeight:700,color:"rgba(255,255,255,0.6)",letterSpacing:"0.06em",textTransform:"uppercase"}}>CLIENT</span><span style={{fontFamily:"Poppins,sans-serif",fontSize:10,color:"rgba(255,255,255,0.5)"}}>{agency}</span></div>}
            <div style={{display:"flex",alignItems:"center",gap:6}}><span>{badge}</span><span style={{fontFamily:"Poppins,sans-serif",fontSize:11,color:"rgba(255,255,255,0.7)",fontWeight:600}}>{milestoneLabel} with Lava</span></div>
          </div>
        </>
      )}
    </div>
  );
}

function AnniversaryPubMat({ name, years, photo, story, onClose, onSendShoutout }) {
  const [colorway, setColorway] = useState("brand");
  const [customStory, setCustomStory] = useState(story||"");
  const [layout, setLayout] = useState("standard");
  const [localPhoto, setLocalPhoto] = useState(photo||null);
  const [agency, setAgency] = useState("");
  const [showEdit] = useState(true);
  const photoUploadRef = useRef(null);
  const COLORWAYS = [{key:"brand",label:"Lava Red",bg:"#e73835"},{key:"dark",label:"Dark",bg:"#24242d"},{key:"pink",label:"Pink",bg:"#fce7f3"},{key:"mauve",label:"Mauve",bg:"#5c0038"},{key:"teal",label:"Teal",bg:"#145365"},{key:"white",label:"White",bg:"#ffffff"}];
  const handlePhotoUpload=(e)=>{const f=e.target.files[0];if(!f)return;const r=new FileReader();r.onload=ev=>setLocalPhoto(ev.target.result);r.readAsDataURL(f);};
  const activePhoto=localPhoto;
  const mockEruption={id:"preview",honoree:name,anniversaryYears:years,isAnniversary:true,pubmatConfig:{colorway,layout,agency,photo:activePhoto,story:customStory}};
  return (
    <div style={{position:"fixed",inset:0,zIndex:4500,display:"flex",alignItems:"center",justifyContent:"center",padding:16}}>
      <div onClick={onClose} style={{position:"absolute",inset:0,background:"rgba(0,0,0,0.8)"}}/>
      <div style={{position:"relative",width:"100%",maxWidth:860,background:T.bgCard,borderRadius:20,overflow:"hidden",boxShadow:"0 32px 100px rgba(0,0,0,0.5)",maxHeight:"95vh",display:"flex",flexDirection:"column",zIndex:1}}>
        <div style={{background:T.sidebar,padding:"12px 20px",display:"flex",alignItems:"center",gap:12,flexShrink:0}}>
          <LavaLogoSVG color="#e73835" size={22}/>
          <span style={{fontFamily:"Poppins,sans-serif",fontWeight:800,fontSize:14,color:"#fff"}}>Anniversary Pub Mat</span>
          <button onClick={onClose} style={{marginLeft:"auto",background:"none",border:"none",color:"rgba(255,255,255,0.5)",fontSize:22,cursor:"pointer"}}>×</button>
        </div>
        <div style={{flex:1,display:"flex",overflow:"hidden"}}>
          <div style={{width:200,flexShrink:0,borderRight:`1px solid ${T.border}`,padding:"14px 12px",overflowY:"auto"}}>
            <div style={{fontFamily:"Poppins,sans-serif",fontSize:9,fontWeight:700,color:T.textMuted,textTransform:"uppercase",letterSpacing:"0.1em",marginBottom:8}}>Colorway</div>
            {COLORWAYS.map(c=>(
              <button key={c.key} onClick={()=>setColorway(c.key)} style={{display:"flex",alignItems:"center",gap:8,padding:"6px 8px",borderRadius:7,cursor:"pointer",width:"100%",marginBottom:5,border:`1.5px solid ${colorway===c.key?c.bg:T.border}`,background:colorway===c.key?`${c.bg}14`:"transparent"}}>
                <div style={{width:20,height:20,borderRadius:5,background:c.bg,flexShrink:0}}/>
                <span style={{fontFamily:"Poppins,sans-serif",fontSize:11,fontWeight:600,color:colorway===c.key?c.bg:T.textMuted}}>{c.label}</span>
              </button>
            ))}
            <div style={{fontFamily:"Poppins,sans-serif",fontSize:9,fontWeight:700,color:T.textMuted,textTransform:"uppercase",letterSpacing:"0.1em",marginBottom:8,marginTop:12}}>Layout</div>
            <div style={{display:"flex",gap:4,marginBottom:14}}>
              {["standard","bold","minimal"].map(l=>(
                <button key={l} onClick={()=>setLayout(l)} style={{flex:1,padding:"5px 3px",borderRadius:6,cursor:"pointer",border:`1.5px solid ${layout===l?T.accent:T.border}`,background:layout===l?T.accentBg:"transparent",fontFamily:"Poppins,sans-serif",fontSize:8,fontWeight:700,color:layout===l?T.accent:T.textMuted}}>{l.charAt(0).toUpperCase()+l.slice(1)}</button>
              ))}
            </div>
            <div style={{fontFamily:"Poppins,sans-serif",fontSize:9,fontWeight:700,color:T.textMuted,textTransform:"uppercase",letterSpacing:"0.1em",marginBottom:6}}>Caption</div>
            <div style={{display:"flex",alignItems:"center",justifyContent:"space-between",marginBottom:4}}>
              <span style={{fontFamily:"Poppins,sans-serif",fontSize:9,color:T.textMuted}}>Story</span>
              <button onClick={async()=>{
                if(!SPINE_AI_PROXY_URL){setCustomStory("AI caption unavailable — spine proxy not configured.");return;}
                try{const r=await fetch(SPINE_AI_PROXY_URL,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({system:"Write warm celebratory work anniversary captions for Lava Automation pub mats. No em dashes. Max 2 sentences. End with emoji.",messages:[{role:"user",content:`Write a ${years}-year work anniversary caption for ${name} at Lava Automation.${agency?` Deployed to ${agency}.`:""}`}]})});const d=await r.json();const t=d.content?.find(c=>c.type==="text")?.text||"";if(t)setCustomStory(t.replace(/^"|"$/g,""));}catch{}}} style={{padding:"2px 8px",borderRadius:6,border:"none",background: SPINE_AI_PROXY_URL?"#e73835":"#aaa",color:"#fff",fontFamily:"Poppins,sans-serif",fontSize:8,fontWeight:700,cursor: SPINE_AI_PROXY_URL?"pointer":"not-allowed"}} title={!SPINE_AI_PROXY_URL?"Spine proxy not configured":""}>✨ AI</button>
            </div>
            <textarea value={customStory} onChange={e=>setCustomStory(e.target.value)} rows={4} placeholder="Click ✨ AI to generate..." style={{width:"100%",padding:"6px 8px",borderRadius:7,border:`1px solid ${T.border}`,fontFamily:"Poppins,sans-serif",fontSize:10,color:T.text,background:T.bgCard,outline:"none",resize:"vertical",boxSizing:"border-box",marginBottom:10}}/>
            <div style={{fontFamily:"Poppins,sans-serif",fontSize:9,fontWeight:700,color:T.textMuted,textTransform:"uppercase",letterSpacing:"0.1em",marginBottom:5}}>Agency <span style={{fontWeight:400,textTransform:"none"}}>· optional</span></div>
            <input value={agency} onChange={e=>setAgency(e.target.value)} placeholder="e.g. Grimes Insurance" style={{width:"100%",padding:"6px 8px",borderRadius:7,border:`1px solid ${T.border}`,fontFamily:"Poppins,sans-serif",fontSize:10,color:T.text,background:T.bgCard,outline:"none",boxSizing:"border-box",marginBottom:10}}/>
            <div style={{fontFamily:"Poppins,sans-serif",fontSize:9,fontWeight:700,color:T.textMuted,textTransform:"uppercase",letterSpacing:"0.1em",marginBottom:6}}>Photo {!localPhoto&&<span style={{color:B.red,fontWeight:900}}>· Missing</span>}</div>
            <div onClick={()=>photoUploadRef.current?.click()} style={{width:"100%",aspectRatio:"1",borderRadius:8,overflow:"hidden",marginBottom:6,border:`2px dashed ${localPhoto?"#15803d":T.border}`,background:T.bgCardHover,display:"flex",alignItems:"center",justifyContent:"center",cursor:"pointer"}}>
              {localPhoto?<img src={localPhoto} alt={name} style={{width:"100%",height:"100%",objectFit:"cover"}}/>:<div style={{textAlign:"center",padding:8}}><div style={{fontSize:20}}>📷</div><div style={{fontFamily:"Poppins,sans-serif",fontSize:9,color:T.textMuted}}>Upload photo</div></div>}
            </div>
            <input ref={photoUploadRef} type="file" accept="image/*" onChange={handlePhotoUpload} style={{display:"none"}}/>
            <div style={{display:"flex",gap:4}}>
              <button onClick={()=>photoUploadRef.current?.click()} style={{flex:1,padding:"5px",borderRadius:6,border:`1px solid ${T.border}`,background:"transparent",color:T.textMuted,fontFamily:"Poppins,sans-serif",fontSize:9,fontWeight:600,cursor:"pointer"}}>{localPhoto?"Change":"Upload"}</button>
              {localPhoto&&<button onClick={()=>setLocalPhoto(null)} style={{padding:"5px 8px",borderRadius:6,border:`1px solid ${T.border}`,background:"transparent",color:B.red,fontFamily:"Poppins,sans-serif",fontSize:9,cursor:"pointer"}}>×</button>}
            </div>
            <button onClick={()=>onSendShoutout({story:customStory,colorway,layout,agency,photo:localPhoto})} style={{width:"100%",padding:"9px",borderRadius:9,border:"none",background:"#e73835",color:"#fff",fontFamily:"Poppins,sans-serif",fontWeight:800,fontSize:12,cursor:"pointer",marginTop:12}}>🌋 Submit Shoutout</button>
          </div>
          <div style={{flex:1,background:"#d8d0c8",display:"flex",alignItems:"center",justifyContent:"center",padding:24,overflowY:"auto"}}>
            <div style={{width:320,flexShrink:0}}>
              <InlinePubMat eruption={mockEruption}/>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

function BirthdayManager({ birthdays, onSave, onClose, onTriggerShoutout, eruptions }) {
  const [entries, setEntries] = useState(birthdays);
  const [search, setSearch] = useState("");
  const [adding, setAdding] = useState(null);
  const [nameQ, setNameQ] = useState("");
  const [nameOpen, setNameOpen] = useState(false);
  const now = new Date();
  const thisMonth = now.getMonth();
  const todayStr = `${String(thisMonth + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
  const MONTH_NAMES = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];
  const nameMatches = EMPLOYEES.filter(e => e.name.toLowerCase().includes(nameQ.toLowerCase())).slice(0, 8);
  const monthOf = (d) => parseInt(d.split("-")[0], 10) - 1;
  const fmtDate = (d) => { const [m, day] = d.split("-"); return `${MONTH_NAMES[parseInt(m,10)-1]} ${parseInt(day,10)}`; };
  const birthdaysThisMonth = entries.filter(b => monthOf(b.date) === thisMonth).sort((a, b) => a.date.localeCompare(b.date));
  const handleAdd = () => {
    if (!adding?.name || !/^\d{2}-\d{2}$/.test(adding?.date || "")) return;
    const updated = [...entries.filter(e => e.name !== adding.name), { name: adding.name, date: adding.date }];
    setEntries(updated); onSave(updated); setAdding(null); setNameQ("");
  };
  const handleRemove = (name) => { const u = entries.filter(e => e.name !== name); setEntries(u); onSave(u); };
  const alreadyShouted = (name) => eruptions.some(e => e.honoree === name && e.isBirthday && new Date(e.timestamp).getMonth() === thisMonth && new Date(e.timestamp).getFullYear() === now.getFullYear());
  const shown = [...entries].filter(e => e.name.toLowerCase().includes(search.toLowerCase())).sort((a, b) => a.date.localeCompare(b.date));
  return (
    <div style={{ position: "fixed", inset: 0, zIndex: 2000, display: "flex", justifyContent: "flex-end" }}>
      <div onClick={onClose} style={{ position: "absolute", inset: 0, background: "rgba(0,0,0,0.35)" }} />
      <div style={{ position: "relative", width: 480, maxWidth: "96vw", background: T.bgCard, height: "100vh", display: "flex", flexDirection: "column", boxShadow: "-8px 0 40px rgba(0,0,0,0.2)", zIndex: 1 }}>
        {/* Header */}
        <div style={{ background: T.sidebar, padding: "20px 24px", flexShrink: 0 }}>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 4 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
              <span style={{ fontSize: 18 }}>🎈</span>
              <span style={{ fontFamily: "Poppins, sans-serif", fontWeight: 800, fontSize: 16, color: "#fff" }}>Birthdays</span>
            </div>
            <button onClick={onClose} style={{ background: "none", border: "none", color: "rgba(255,255,255,0.5)", fontSize: 22, cursor: "pointer", lineHeight: 1 }}>×</button>
          </div>
          <div style={{ fontFamily: "Poppins, sans-serif", fontSize: 12, color: "rgba(255,255,255,0.45)" }}>
            {entries.length} on record · {birthdaysThisMonth.length} this month · Shoutouts go to the approval queue
          </div>
        </div>

        {/* Search + Add */}
        <div style={{ padding: "12px 20px", borderBottom: `1px solid ${T.border}`, flexShrink: 0, display: "flex", gap: 8 }}>
          <input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search birthdays…"
            style={{ flex: 1, padding: "8px 12px", borderRadius: 10, border: `1.5px solid ${T.border}`, fontFamily: "Poppins, sans-serif", fontSize: 12, color: T.text, background: T.bg, outline: "none" }} />
          <button onClick={() => setAdding(a => a ? null : { name: "", date: "" })}
            style={{ padding: "8px 14px", borderRadius: 10, background: adding ? T.border : T.accent, color: adding ? T.textMuted : "#fff", border: "none", fontFamily: "Poppins, sans-serif", fontWeight: 700, fontSize: 12, cursor: "pointer", flexShrink: 0 }}>
            {adding ? "Cancel" : "+ Add"}
          </button>
        </div>

        {/* Add form */}
        {adding && (
          <div style={{ padding: "12px 20px", background: T.accentBg, borderBottom: `1px solid ${T.border}`, flexShrink: 0 }}>
            <div style={{ position: "relative", marginBottom: 8 }}>
              <input value={nameQ} onChange={e => { setNameQ(e.target.value); setNameOpen(true); setAdding(a => ({ ...a, name: "" })); }}
                onFocus={() => setNameOpen(true)} placeholder="Employee name…"
                style={{ width: "100%", padding: "8px 12px", borderRadius: 10, border: `1.5px solid ${adding.name ? "#15803d" : T.border}`, fontFamily: "Poppins, sans-serif", fontSize: 12, color: T.text, background: T.bgCard, outline: "none", boxSizing: "border-box" }} />
              {nameOpen && nameQ && !adding.name && (
                <div style={{ position: "absolute", top: "calc(100% + 4px)", left: 0, right: 0, background: T.bgCard, border: `1px solid ${T.border}`, borderRadius: 10, zIndex: 10, maxHeight: 200, overflowY: "auto", boxShadow: "0 8px 24px rgba(0,0,0,0.15)" }}>
                  {nameMatches.map(e => (
                    <div key={e.name} onClick={() => { setAdding(a => ({ ...a, name: e.name })); setNameQ(e.name); setNameOpen(false); }}
                      style={{ padding: "9px 14px", cursor: "pointer", fontFamily: "Poppins, sans-serif", fontSize: 13, color: T.text, borderBottom: `1px solid ${T.border}` }}
                      onMouseEnter={ev => ev.currentTarget.style.background = T.bgCardHover}
                      onMouseLeave={ev => ev.currentTarget.style.background = "transparent"}>
                      {e.name} <span style={{ fontSize: 11, color: T.textMuted }}>· {e.department}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
            <div style={{ display: "flex", gap: 8 }}>
              <input value={adding.date} onChange={e => setAdding(a => ({ ...a, date: e.target.value }))} placeholder="MM-DD (e.g. 06-19)"
                style={{ flex: 1, padding: "8px 12px", borderRadius: 10, border: `1.5px solid ${/^\d{2}-\d{2}$/.test(adding.date) ? "#15803d" : T.border}`, fontFamily: "Poppins, sans-serif", fontSize: 12, color: T.text, background: T.bgCard, outline: "none" }} />
              <button onClick={handleAdd} disabled={!adding.name || !/^\d{2}-\d{2}$/.test(adding.date)}
                style={{ padding: "8px 18px", borderRadius: 10, background: adding.name && /^\d{2}-\d{2}$/.test(adding.date) ? T.accent : T.border, color: "#fff", border: "none", fontFamily: "Poppins, sans-serif", fontWeight: 700, fontSize: 12, cursor: adding.name && /^\d{2}-\d{2}$/.test(adding.date) ? "pointer" : "default" }}>
                Save
              </button>
            </div>
          </div>
        )}

        <div style={{ flex: 1, overflowY: "auto" }}>
          {/* This month */}
          {birthdaysThisMonth.length > 0 && !search && (
            <div style={{ padding: "14px 20px 6px" }}>
              <div style={{ fontFamily: "Poppins, sans-serif", fontSize: 10, fontWeight: 800, color: "#db2777", textTransform: "uppercase", letterSpacing: "0.1em", marginBottom: 8 }}>🎈 This month</div>
              {birthdaysThisMonth.map(b => {
                const isToday = b.date === todayStr;
                const shouted = alreadyShouted(b.name);
                return (
                  <div key={b.name} style={{ display: "flex", alignItems: "center", gap: 10, padding: "9px 12px", borderRadius: 12, marginBottom: 6, background: isToday ? "#fff0f7" : T.bgCardHover, border: `1.5px solid ${isToday ? "#db277755" : T.border}` }}>
                    <Avatar name={b.name} size={30} />
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ fontFamily: "Poppins, sans-serif", fontWeight: 700, fontSize: 13, color: T.text }}>{b.name} {isToday && "🎂"}</div>
                      <div style={{ fontFamily: "Poppins, sans-serif", fontSize: 11, color: isToday ? "#db2777" : T.textMuted }}>{isToday ? "Today!" : fmtDate(b.date)}</div>
                    </div>
                    <button onClick={() => onTriggerShoutout(b)} disabled={shouted}
                      style={{ padding: "6px 12px", borderRadius: 8, background: shouted ? T.border : "#db2777", color: shouted ? T.textMuted : "#fff", border: "none", fontFamily: "Poppins, sans-serif", fontWeight: 700, fontSize: 11, cursor: shouted ? "default" : "pointer", flexShrink: 0 }}>
                      {shouted ? "✓ Sent" : "🎉 Shoutout"}
                    </button>
                  </div>
                );
              })}
            </div>
          )}

          {/* All birthdays */}
          <div style={{ padding: "10px 20px 20px" }}>
            <div style={{ fontFamily: "Poppins, sans-serif", fontSize: 10, fontWeight: 800, color: T.textMuted, textTransform: "uppercase", letterSpacing: "0.1em", marginBottom: 8 }}>All birthdays</div>
            {shown.length === 0 && <div style={{ fontFamily: "Poppins, sans-serif", fontSize: 12, color: T.textMuted, fontStyle: "italic" }}>No birthdays found.</div>}
            {shown.map(b => (
              <div key={b.name} style={{ display: "flex", alignItems: "center", gap: 10, padding: "8px 4px", borderBottom: `1px solid ${T.border}` }}>
                <Avatar name={b.name} size={26} />
                <div style={{ flex: 1, fontFamily: "Poppins, sans-serif", fontSize: 13, fontWeight: 600, color: T.text, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{b.name}</div>
                <span style={{ fontFamily: "Poppins, sans-serif", fontSize: 12, color: T.textMuted, flexShrink: 0 }}>{fmtDate(b.date)}</span>
                <button onClick={() => handleRemove(b.name)} title="Remove"
                  style={{ background: "none", border: "none", color: T.textMuted, fontSize: 13, cursor: "pointer", padding: "0 4px", opacity: 0.5, flexShrink: 0 }}
                  onMouseEnter={e => { e.currentTarget.style.opacity = "1"; e.currentTarget.style.color = B.red; }}
                  onMouseLeave={e => { e.currentTarget.style.opacity = "0.5"; e.currentTarget.style.color = T.textMuted; }}>🗑</button>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

function AnniversaryManager({ anniversaries, onSave, onClose, onTriggerShoutout, eruptions, profiles }) {
  const [entries, setEntries] = useState(anniversaries);
  const [search, setSearch] = useState("");
  const [adding, setAdding] = useState(null);
  const [nameQ, setNameQ] = useState("");
  const [nameOpen, setNameOpen] = useState(false);
  const [editingShoutout, setEditingShoutout] = useState(null);
  const [pubmatPreview, setPubmatPreview] = useState(null);
  const [importRows, setImportRows] = useState(null); // parsed preview rows, or null
  const [importStatus, setImportStatus] = useState(""); // "", "reading", or error text
  const pdfRef = useRef(null);
  const now = new Date();
  const thisMonth = now.getMonth();
  const thisYear = now.getFullYear();
  const nameMatches = EMPLOYEES.filter(e=>e.name.toLowerCase().includes(nameQ.toLowerCase())).slice(0,8);
  const anniversariesThisMonth = entries.filter(a=>new Date(a.startDate+"T00:00:00").getMonth()===thisMonth);
  const calcYears = (startDate)=>thisYear-new Date(startDate+"T00:00:00").getFullYear();
  const handleAdd=()=>{
    if(!adding?.name||!adding?.startDate)return;
    const years=calcYears(adding.startDate);
    const updated=[...entries.filter(e=>e.name!==adding.name),{name:adding.name,startDate:adding.startDate,years}];
    setEntries(updated);onSave(updated);setAdding(null);setNameQ("");
  };
  const handleRemove=(name)=>{const u=entries.filter(e=>e.name!==name);setEntries(u);onSave(u);};
  const handlePdf=async(e)=>{
    const f=e.target.files?.[0]; if(pdfRef.current) pdfRef.current.value="";
    if(!f)return;
    setImportStatus("reading"); setImportRows(null);
    try{
      const text=await extractPdfText(f);
      const rows=parseAnniversaries(text,EMPLOYEES.map(m=>m.name));
      if(!rows.length){ setImportStatus("Couldn't find any name + date rows in that PDF. Make sure each line has a name and a date."); return; }
      setImportStatus(""); setImportRows(rows.map(r=>({...r,include:true})));
    }catch(err){ setImportStatus("Couldn't read that PDF: "+String(err?.message||err)); }
  };
  const confirmImport=()=>{
    const picked=(importRows||[]).filter(r=>r.include&&r.name&&r.startDate);
    if(!picked.length){ setImportRows(null); return; }
    const byName=new Map(entries.map(e=>[e.name,e]));
    picked.forEach(r=>byName.set(r.name,{name:r.name,startDate:r.startDate,years:calcYears(r.startDate)}));
    const updated=[...byName.values()];
    setEntries(updated); onSave(updated); setImportRows(null); setImportStatus("");
  };
  const alreadyShouted=(name)=>eruptions.some(e=>e.honoree===name&&e.isAnniversary&&new Date(e.timestamp).getMonth()===thisMonth&&new Date(e.timestamp).getFullYear()===thisYear);
  const shown=entries.filter(e=>e.name.toLowerCase().includes(search.toLowerCase()));
  return (
    <div style={{position:"fixed",inset:0,zIndex:2000,display:"flex",justifyContent:"flex-end"}}>
      <div onClick={onClose} style={{position:"absolute",inset:0,background:"rgba(0,0,0,0.35)"}}/>
      <div style={{position:"relative",width:480,maxWidth:"96vw",background:T.bgCard,height:"100vh",display:"flex",flexDirection:"column",boxShadow:"-8px 0 40px rgba(0,0,0,0.2)",zIndex:1}}>
        <div style={{background:T.sidebar,padding:"20px 24px",flexShrink:0}}>
          <div style={{display:"flex",alignItems:"center",justifyContent:"space-between",marginBottom:4}}>
            <div style={{display:"flex",alignItems:"center",gap:10}}>
              <span style={{fontSize:18}}>🎂</span>
              <span style={{fontFamily:"Poppins,sans-serif",fontWeight:800,fontSize:16,color:"#fff"}}>Work Anniversaries</span>
              {anniversariesThisMonth.length>0&&<span style={{background:"#db2777",color:"#fff",borderRadius:10,padding:"2px 8px",fontSize:11,fontWeight:700,fontFamily:"Poppins,sans-serif"}}>{anniversariesThisMonth.length} this month</span>}
            </div>
            <button onClick={onClose} style={{background:"none",border:"none",color:"rgba(255,255,255,0.5)",fontSize:22,cursor:"pointer"}}>×</button>
          </div>
          <div style={{fontFamily:"Poppins,sans-serif",fontSize:11,color:"rgba(255,255,255,0.4)"}}>Add hire dates · auto-generate anniversary shoutouts</div>
        </div>
        {anniversariesThisMonth.length>0&&(
          <div style={{padding:"14px 20px",background:`linear-gradient(90deg,rgba(219,39,119,0.1),transparent)`,borderBottom:`1px solid ${T.border}`,flexShrink:0}}>
            <div style={{fontFamily:"Poppins,sans-serif",fontSize:11,fontWeight:700,color:"#db2777",textTransform:"uppercase",letterSpacing:"0.08em",marginBottom:10}}>🎉 Celebrating this month</div>
            {anniversariesThisMonth.map(a=>{
              const shouted=alreadyShouted(a.name);
              const years=calcYears(a.startDate);
              const emp=EMPLOYEES.find(e=>e.name===a.name);
              return (
                <div key={a.name} style={{display:"flex",alignItems:"center",gap:12,padding:"10px 0",borderBottom:`1px solid ${T.border}`}}>
                  <Avatar name={a.name} size={36} photoUrl={profiles[a.name]?.photo}/>
                  <div style={{flex:1}}>
                    <div style={{fontFamily:"Poppins,sans-serif",fontSize:13,fontWeight:700,color:T.text}}>{a.name}</div>
                    <div style={{fontFamily:"Poppins,sans-serif",fontSize:11,color:T.textMuted}}>{emp?.position} · <strong style={{color:"#db2777"}}>{years} year{years!==1?"s":""} 🎂</strong></div>
                  </div>
                  {shouted?(
                    <span style={{fontSize:11,fontFamily:"Poppins,sans-serif",color:"#15803d",fontWeight:700}}>✓ Sent</span>
                  ):(
                    <div style={{display:"flex",gap:6}}>
                      <button onClick={()=>setEditingShoutout({...a,years})} style={{padding:"6px 12px",borderRadius:16,border:"none",background:"#db2777",color:"#fff",fontFamily:"Poppins,sans-serif",fontSize:11,fontWeight:700,cursor:"pointer"}}>✏️ Edit & Send</button>
                      <button onClick={()=>setPubmatPreview({name:a.name,years,photo:profiles[a.name]?.photo})} style={{padding:"6px 10px",borderRadius:16,border:"1px solid #db2777",background:"transparent",color:"#db2777",fontFamily:"Poppins,sans-serif",fontSize:11,fontWeight:700,cursor:"pointer"}}>🎨</button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
        <div style={{padding:"14px 20px",borderBottom:`1px solid ${T.border}`,flexShrink:0}}>
          <div style={{display:"flex",alignItems:"center",justifyContent:"space-between",marginBottom:10,gap:8}}>
            <span style={{fontFamily:"Poppins,sans-serif",fontSize:11,fontWeight:700,color:T.textMuted,textTransform:"uppercase",letterSpacing:"0.08em"}}>Add / Edit anniversary</span>
            <button onClick={()=>pdfRef.current?.click()} disabled={importStatus==="reading"} title="Bulk-import hire dates from a PDF" style={{display:"flex",alignItems:"center",gap:6,padding:"6px 12px",borderRadius:16,border:`1px solid ${T.accentBorder}`,background:T.accentBg,color:T.accent,fontFamily:"Poppins,sans-serif",fontSize:11,fontWeight:700,cursor:importStatus==="reading"?"default":"pointer",flexShrink:0}}>📄 {importStatus==="reading"?"Reading…":"Import from PDF"}</button>
            <input ref={pdfRef} type="file" accept="application/pdf,.pdf" onChange={handlePdf} style={{display:"none"}}/>
          </div>
          {importStatus&&importStatus!=="reading"&&<div style={{fontFamily:"Poppins,sans-serif",fontSize:11,color:B.red,marginBottom:10}}>{importStatus}</div>}
          {adding!==null?(
            <div style={{display:"flex",flexDirection:"column",gap:8}}>
              <div style={{position:"relative"}}>
                <input value={adding.name||nameQ} onChange={e=>{setNameQ(e.target.value);setAdding(a=>({...a,name:""}));setNameOpen(true);}} placeholder="Search team member..." style={{width:"100%",padding:"9px 14px",borderRadius:10,border:`1.5px solid ${T.border}`,fontFamily:"Poppins,sans-serif",fontSize:13,color:T.text,background:T.bgCard,outline:"none",boxSizing:"border-box"}} onFocus={()=>setNameOpen(true)}/>
                {nameOpen&&!adding.name&&nameQ&&(
                  <div style={{position:"absolute",top:"100%",left:0,right:0,background:T.bgCard,border:`1px solid ${T.border}`,borderRadius:10,zIndex:10,maxHeight:200,overflowY:"auto",boxShadow:"0 8px 24px rgba(0,0,0,0.15)"}}>
                    {nameMatches.map(e=>(
                      <div key={e.name} onClick={()=>{setAdding(a=>({...a,name:e.name}));setNameQ(e.name);setNameOpen(false);}} style={{padding:"9px 14px",cursor:"pointer",fontFamily:"Poppins,sans-serif",fontSize:13,color:T.text,borderBottom:`1px solid ${T.border}`}} onMouseEnter={ev=>ev.currentTarget.style.background=T.bgCardHover} onMouseLeave={ev=>ev.currentTarget.style.background="transparent"}>
                        <div style={{fontWeight:600}}>{e.name}</div><div style={{fontSize:11,color:T.textMuted}}>{e.position}</div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
              <div style={{display:"flex",gap:8,alignItems:"center"}}>
                <div style={{flex:1}}>
                  <label style={{fontFamily:"Poppins,sans-serif",fontSize:10,color:T.textMuted,fontWeight:700,textTransform:"uppercase",display:"block",marginBottom:4}}>Start date</label>
                  <input type="date" value={adding.startDate||""} onChange={e=>setAdding(a=>({...a,startDate:e.target.value}))} style={{width:"100%",padding:"9px 12px",borderRadius:10,border:`1.5px solid ${T.border}`,fontFamily:"Poppins,sans-serif",fontSize:13,color:T.text,background:T.bgCard,outline:"none",boxSizing:"border-box"}}/>
                </div>
                {adding.startDate&&<div style={{padding:"8px 12px",background:T.accentBg,borderRadius:10,border:`1px solid ${T.accentBorder}`,fontFamily:"Poppins,sans-serif",fontSize:12,color:T.accent,fontWeight:700,whiteSpace:"nowrap",marginTop:18}}>{calcYears(adding.startDate)} yr{calcYears(adding.startDate)!==1?"s":""}</div>}
              </div>
              <div style={{display:"flex",gap:8}}>
                <button onClick={handleAdd} disabled={!adding.name||!adding.startDate} style={{flex:1,padding:"9px",borderRadius:10,border:"none",background:adding.name&&adding.startDate?T.accent:T.border,color:"#fff",fontFamily:"Poppins,sans-serif",fontWeight:700,fontSize:13,cursor:adding.name&&adding.startDate?"pointer":"default"}}>Save anniversary</button>
                <button onClick={()=>{setAdding(null);setNameQ("");}} style={{padding:"9px 16px",borderRadius:10,border:`1px solid ${T.border}`,background:"transparent",color:T.textMuted,fontFamily:"Poppins,sans-serif",fontSize:13,cursor:"pointer"}}>Cancel</button>
              </div>
            </div>
          ):(
            <button onClick={()=>setAdding({name:"",startDate:""})} style={{width:"100%",padding:"9px",borderRadius:10,border:`1.5px dashed ${T.border}`,background:"transparent",color:T.textMuted,fontFamily:"Poppins,sans-serif",fontSize:13,cursor:"pointer"}}>+ Add team member anniversary</button>
          )}
        </div>
        <div style={{flex:1,overflowY:"auto"}}>
          <div style={{padding:"12px 20px 8px"}}><input value={search} onChange={e=>setSearch(e.target.value)} placeholder="Search anniversaries..." style={{width:"100%",padding:"8px 14px",borderRadius:10,border:`1px solid ${T.border}`,fontFamily:"Poppins,sans-serif",fontSize:12,color:T.text,background:T.bgCard,outline:"none",boxSizing:"border-box"}}/></div>
          {shown.length===0?<div style={{textAlign:"center",padding:"40px 24px",fontFamily:"Poppins,sans-serif",fontSize:13,color:T.textMuted}}>No anniversaries added yet.</div>:
          [...shown].sort((a,b)=>{const da=new Date(a.startDate+"T00:00:00"),db=new Date(b.startDate+"T00:00:00");const mA=(da.getMonth()-thisMonth+12)%12,mB=(db.getMonth()-thisMonth+12)%12;return mA-mB||da.getDate()-db.getDate();}).map(a=>{
            const years=calcYears(a.startDate);
            const d=new Date(a.startDate+"T00:00:00");
            const isThisMonth=d.getMonth()===thisMonth;
            return (
              <div key={a.name} style={{display:"flex",alignItems:"center",gap:12,padding:"10px 20px",borderBottom:`1px solid ${T.border}`,background:isThisMonth?T.accentBg:"transparent"}}>
                <Avatar name={a.name} size={32} photoUrl={profiles[a.name]?.photo}/>
                <div style={{flex:1,minWidth:0}}>
                  <div style={{fontFamily:"Poppins,sans-serif",fontSize:13,fontWeight:700,color:T.text}}>{a.name}</div>
                  <div style={{fontFamily:"Poppins,sans-serif",fontSize:11,color:T.textMuted}}>{d.toLocaleDateString("en-US",{month:"short",day:"numeric",year:"numeric"})} · {years} yr{years!==1?"s":""}  {isThisMonth&&<span style={{color:"#db2777",fontWeight:700}}>🎂 this month</span>}</div>
                </div>
                <div style={{display:"flex",gap:6}}>
                  <button onClick={()=>{setAdding({name:a.name,startDate:a.startDate});setNameQ(a.name);}} style={{padding:"4px 10px",borderRadius:8,border:`1px solid ${T.border}`,background:"transparent",color:T.textMuted,fontFamily:"Poppins,sans-serif",fontSize:11,cursor:"pointer"}}>Edit</button>
                  <button onClick={()=>handleRemove(a.name)} style={{padding:"4px 10px",borderRadius:8,border:`1px solid ${T.border}`,background:"transparent",color:B.red,fontFamily:"Poppins,sans-serif",fontSize:11,cursor:"pointer"}}>×</button>
                </div>
              </div>
            );
          })}
        </div>
        <div style={{padding:"12px 20px",borderTop:`1px solid ${T.border}`,flexShrink:0}}>
          <div style={{fontFamily:"Poppins,sans-serif",fontSize:11,color:T.textMuted,textAlign:"center"}}>{entries.length} anniversaries tracked · {anniversariesThisMonth.length} celebrate this month</div>
        </div>
        {editingShoutout&&<AnniversaryEditModal anniversary={editingShoutout} profile={profiles[editingShoutout.name]||{}} onSubmit={(story)=>{onTriggerShoutout({...editingShoutout,customStory:story,pubmatConfig:{story,colorway:"brand",layout:"standard",agency:"",photo:profiles[editingShoutout.name]?.photo||null}});setEditingShoutout(null);}} onClose={()=>setEditingShoutout(null)} onOpenPubmat={(story)=>{setPubmatPreview({name:editingShoutout.name,years:editingShoutout.years,photo:profiles[editingShoutout.name]?.photo,story});setEditingShoutout(null);}}/>}
        {pubmatPreview&&<AnniversaryPubMat name={pubmatPreview.name} years={pubmatPreview.years} photo={pubmatPreview.photo} story={pubmatPreview.story} onClose={()=>setPubmatPreview(null)} onSendShoutout={(pubmatConfig)=>{onTriggerShoutout({name:pubmatPreview.name,years:pubmatPreview.years,startDate:"",customStory:pubmatConfig.story,pubmatConfig});setPubmatPreview(null);}}/>}
        {importRows&&(
          <div style={{position:"fixed",inset:0,zIndex:2100,display:"flex",alignItems:"center",justifyContent:"center",padding:16}} onClick={e=>{if(e.target===e.currentTarget)setImportRows(null);}}>
            <div style={{position:"absolute",inset:0,background:"rgba(0,0,0,0.45)"}}/>
            <div style={{position:"relative",width:520,maxWidth:"96vw",maxHeight:"86vh",background:T.bgCard,borderRadius:16,display:"flex",flexDirection:"column",boxShadow:"0 24px 80px rgba(0,0,0,0.35)",zIndex:1}}>
              <div style={{padding:"18px 22px",borderBottom:`1px solid ${T.border}`}}>
                <div style={{fontFamily:"Poppins,sans-serif",fontWeight:800,fontSize:16,color:T.text}}>Review imported anniversaries</div>
                <div style={{fontFamily:"Poppins,sans-serif",fontSize:12,color:T.textMuted,marginTop:3}}>Found {importRows.length} row{importRows.length!==1?"s":""}. Untick anything wrong, fix a date, then confirm. A ⚠️ means the name wasn't found on the roster.</div>
              </div>
              <div style={{flex:1,overflowY:"auto",padding:"8px 12px"}}>
                {importRows.map((r,i)=>(
                  <div key={i} style={{display:"flex",alignItems:"center",gap:10,padding:"8px 10px",borderBottom:`1px solid ${T.border}`,opacity:r.include?1:0.45}}>
                    <input type="checkbox" checked={r.include} onChange={e=>setImportRows(rows=>rows.map((x,j)=>j===i?{...x,include:e.target.checked}:x))} style={{width:16,height:16,cursor:"pointer",flexShrink:0}}/>
                    <div style={{flex:1,minWidth:0}}>
                      <div style={{display:"flex",alignItems:"center",gap:6}}>
                        <span style={{fontFamily:"Poppins,sans-serif",fontWeight:700,fontSize:13,color:T.text,overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap"}}>{r.name}</span>
                        {!r.matched&&<span title="Not found on the roster — will be saved under this name" style={{fontSize:12}}>⚠️</span>}
                      </div>
                    </div>
                    <input type="date" value={r.startDate} onChange={e=>setImportRows(rows=>rows.map((x,j)=>j===i?{...x,startDate:e.target.value}:x))} style={{padding:"6px 8px",borderRadius:8,border:`1px solid ${T.border}`,background:T.bgCard,color:T.text,fontFamily:"Poppins,sans-serif",fontSize:12,flexShrink:0}}/>
                  </div>
                ))}
              </div>
              <div style={{padding:"14px 22px",borderTop:`1px solid ${T.border}`,display:"flex",gap:10,justifyContent:"flex-end"}}>
                <button onClick={()=>setImportRows(null)} style={{padding:"9px 18px",borderRadius:10,border:`1px solid ${T.border}`,background:"transparent",color:T.textMuted,fontFamily:"Poppins,sans-serif",fontWeight:700,fontSize:13,cursor:"pointer"}}>Cancel</button>
                <button onClick={confirmImport} style={{padding:"9px 20px",borderRadius:10,border:"none",background:T.accent,color:"#fff",fontFamily:"Poppins,sans-serif",fontWeight:700,fontSize:13,cursor:"pointer"}}>✓ Import {importRows.filter(r=>r.include).length} anniversar{importRows.filter(r=>r.include).length!==1?"ies":"y"}</button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

function MonthlyRecapPanel({ eruptions, profiles, anniversaries, onClose }) {
  const now = new Date();
  const MONTHS = ["January","February","March","April","May","June","July","August","September","October","November","December"];
  const [month, setMonth] = useState(now.getMonth());
  const [year, setYear] = useState(now.getFullYear());
  const [customTitle, setCustomTitle] = useState("");
  const [customNote, setCustomNote] = useState("");
  const [accentColor, setAccentColor] = useState("#e73835");
  const [generating, setGenerating] = useState(false);
  const [sending, setSending] = useState(false);
  const [sendResult, setSendResult] = useState(null); // { ok, pending?, msg }
  const [aiIntro, setAiIntro] = useState("");
  const [previewMode, setPreviewMode] = useState(false);
  const BLOCK_TYPES = {header:{label:"Header",icon:"🎯",removable:false},intro:{label:"Intro Text",icon:"✍️",removable:true},stats:{label:"Stats Row",icon:"📊",removable:true},top3:{label:"Top 3 Cards",icon:"⭐",removable:true},allNoms:{label:"All Nominations",icon:"🔥",removable:true},anniversaries:{label:"Anniversaries",icon:"🎂",removable:true},leadership:{label:"Leadership Note",icon:"💬",removable:true},footer:{label:"Footer",icon:"👋",removable:false}};
  const [blocks, setBlocks] = useState(["header","intro","stats","top3","allNoms","anniversaries","leadership","footer"]);
  const [dragIdx, setDragIdx] = useState(null);
  const [dragOver, setDragOver] = useState(null);
  const monthEruptions=eruptions.filter(e=>{const d=new Date(e.timestamp);return e.status==="approved"&&d.getMonth()===month&&d.getFullYear()===year;});
  const sorted=[...monthEruptions].sort((a,b)=>b.eruptions-a.eruptions);
  const top3=sorted.slice(0,3);
  const anniversariesThisMonth=anniversaries.filter(a=>new Date(a.startDate+"T00:00:00").getMonth()===month);
  const VALUE_COLOR={"Collaborative Communication":"#145365","Relentless Customer Success":"#e73835","Courageous Attitude":"#92400e","High Integrity":"#15803d","Smart and Capable":"#7c3aed"};
  const handleDragStart=(i)=>setDragIdx(i);
  const handleDragOver=(e,i)=>{e.preventDefault();setDragOver(i);};
  const handleDrop=(i)=>{if(dragIdx===null||dragIdx===i)return;const n=[...blocks];const[m]=n.splice(dragIdx,1);n.splice(i,0,m);setBlocks(n);setDragIdx(null);setDragOver(null);};
  const handleDragEnd=()=>{setDragIdx(null);setDragOver(null);};
  const removeBlock=(key)=>setBlocks(b=>b.filter(x=>x!==key));
  const addBlock=(key)=>{if(!blocks.includes(key))setBlocks(b=>[...b.slice(0,-1),key,b[b.length-1]]);};
  const generateIntro=async()=>{
    if(!SPINE_AI_PROXY_URL){setAiIntro("AI intro unavailable — spine proxy not configured. Write a custom note below.");setGenerating(false);return;}
    setGenerating(true);
    try{const r=await fetch(SPINE_AI_PROXY_URL,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({system:"You write warm, energetic internal newsletter copy for Lava Automation. Brand voice: direct, capable, celebratory, human. No fluff, no em dashes. 2-3 sentences max.",messages:[{role:"user",content:`Write the opening for Lava's ${MONTHS[month]} ${year} Victory Volcano recap. ${monthEruptions.length} nominations, top: ${top3[0]?.honoree||"the team"}, ${anniversariesThisMonth.length} anniversaries.`}]})});const d=await r.json();setAiIntro(d.content?.find(c=>c.type==="text")?.text||"");}catch{}setGenerating(false);
  };
  const buildHTML=async()=>{
    let intro=aiIntro;
    if(!intro && SPINE_AI_PROXY_URL){try{const r=await fetch(SPINE_AI_PROXY_URL,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({system:"Write warm energetic newsletter copy for Lava Automation. No em dashes. 2-3 sentences.",messages:[{role:"user",content:`Opening for Lava's ${MONTHS[month]} ${year} Victory Volcano recap. ${monthEruptions.length} nominations.`}]})});const d=await r.json();intro=d.content?.find(c=>c.type==="text")?.text||"";}catch{}}
    const title=customTitle||`${MONTHS[month]} ${year} — Victory Volcano Recap`;
    const blockHTML=blocks.map(key=>{
      switch(key){
        case"header":return `<div style="background:linear-gradient(135deg,#5c0038 0%,${accentColor} 100%);padding:40px 48px;text-align:center;"><div style="font-size:48px;margin-bottom:12px;">🌋</div><h1 style="color:#fff;font-size:28px;font-weight:900;margin:0 0 8px;font-family:Poppins,sans-serif;">${title}</h1><p style="color:rgba(255,255,255,0.6);font-size:13px;margin:0;font-family:Poppins,sans-serif;">The Lava Automation Team Recognition Digest</p></div>`;
        case"intro":return intro||customNote?`<div style="padding:32px 48px;background:#fff;">${intro?`<p style="font-size:15px;color:#3b1a2e;line-height:1.8;margin:0 0 12px;font-family:Poppins,sans-serif;">${intro}</p>`:""}${customNote?`<p style="font-size:13px;color:#a0638a;font-style:italic;margin:0;font-family:Poppins,sans-serif;">${customNote}</p>`:""}</div>`:"";
        case"stats":return `<div style="padding:20px 48px;background:#fff;"><div style="display:flex;gap:8px;">${[{icon:"🔥",num:monthEruptions.length,label:"Shoutouts"},{icon:"🌋",num:monthEruptions.reduce((s,e)=>s+e.eruptions,0),label:"Eruptions"},{icon:"👥",num:new Set(monthEruptions.map(e=>e.honoree)).size,label:"Celebrated"},{icon:"🎂",num:anniversariesThisMonth.length,label:"Anniversaries"}].map(s=>`<div style="flex:1;text-align:center;padding:14px 8px;background:#fdf4f8;border-radius:12px;"><div style="font-size:20px;">${s.icon}</div><div style="font-family:Poppins,sans-serif;font-weight:900;font-size:24px;color:${accentColor};">${s.num}</div><div style="font-family:Poppins,sans-serif;font-size:10px;color:#a0638a;text-transform:uppercase;letter-spacing:0.08em;">${s.label}</div></div>`).join("")}</div></div>`;
        case"top3":return top3.length===0?"":`<div style="padding:16px 48px 24px;background:#fff;"><div style="font-family:Poppins,sans-serif;font-size:11px;font-weight:800;color:#a0638a;text-transform:uppercase;letter-spacing:0.12em;margin-bottom:16px;">⭐ Top Shoutouts</div>${top3.map((e,i)=>{const ph=profiles[e.honoree]?.photo;const col=VALUE_COLOR[e.value]||accentColor;const ini=e.honoree.split(" ").slice(0,2).map(n=>n[0]).join("");const medals=["🥇","🥈","🥉"];return `<div style="display:flex;align-items:flex-start;gap:14px;padding:14px 0;border-bottom:${i<top3.length-1?"1px solid #f0e8f0":"none"};">${ph?`<img src="${ph}" style="width:48px;height:48px;border-radius:50%;object-fit:cover;" alt="${e.honoree}"/>`:`<div style="width:48px;height:48px;border-radius:50%;background:linear-gradient(135deg,${col},${col}88);display:flex;align-items:center;justify-content:center;font-size:16px;font-weight:900;color:#fff;">${ini}</div>`}<div style="flex:1;"><div style="font-family:Poppins,sans-serif;font-weight:700;font-size:15px;color:#1a1a2e;">${medals[i]} ${e.honoree}</div><div style="font-family:Poppins,sans-serif;font-size:11px;color:#888;margin-bottom:6px;">${e.value}</div><div style="font-family:Poppins,sans-serif;font-size:13px;color:#3b1a2e;line-height:1.7;font-style:italic;">"${e.story.length>160?e.story.slice(0,160)+"…":e.story}"</div></div></div>`;}).join("")}</div>`;
        case"allNoms":return sorted.slice(3).length===0?"":`<div style="padding:12px 48px 20px;background:#fff;"><div style="font-family:Poppins,sans-serif;font-size:11px;font-weight:800;color:#a0638a;text-transform:uppercase;letter-spacing:0.12em;margin-bottom:12px;">🔥 All Shoutouts</div><div style="border:1px solid #fce7f3;border-radius:12px;overflow:hidden;">${sorted.slice(3).map((e,i)=>`<div style="display:flex;align-items:center;gap:12px;padding:10px 16px;border-bottom:${i<sorted.slice(3).length-1?"1px solid #fce7f3":"none"};background:#fff;"><div style="width:32px;height:32px;border-radius:50%;background:linear-gradient(135deg,${VALUE_COLOR[e.value]||accentColor},${VALUE_COLOR[e.value]||accentColor}88);display:flex;align-items:center;justify-content:center;font-size:11px;font-weight:900;color:#fff;">${e.honoree.split(" ").slice(0,2).map(n=>n[0]).join("")}</div><div style="flex:1;font-family:Poppins,sans-serif;font-size:13px;font-weight:600;color:#1a1a2e;">${e.honoree}</div><div style="font-family:Poppins,sans-serif;font-size:11px;color:${VALUE_COLOR[e.value]||accentColor};font-weight:700;">🌋 ${e.eruptions}</div></div>`).join("")}</div></div>`;
        case"anniversaries":return anniversariesThisMonth.length===0?"":`<div style="background:#fff0f7;padding:20px 48px;border-left:4px solid #db2777;"><div style="font-family:Poppins,sans-serif;font-size:11px;font-weight:800;color:#db2777;text-transform:uppercase;letter-spacing:0.12em;margin-bottom:14px;">🎂 Work Anniversaries — ${MONTHS[month]}</div>${anniversariesThisMonth.map(a=>{const yrs=year-new Date(a.startDate+"T00:00:00").getFullYear();const ph=profiles[a.name]?.photo;const ini=a.name.split(" ").slice(0,2).map(n=>n[0]).join("");return `<div style="display:flex;align-items:center;gap:12px;padding:8px 0;border-bottom:1px solid rgba(219,39,119,0.1);">${ph?`<img src="${ph}" style="width:32px;height:32px;border-radius:50%;object-fit:cover;" alt="${a.name}"/>`:`<div style="width:32px;height:32px;border-radius:50%;background:linear-gradient(135deg,#db2777,#ec4899);display:flex;align-items:center;justify-content:center;font-size:11px;font-weight:900;color:#fff;">${ini}</div>`}<div style="flex:1;font-family:Poppins,sans-serif;font-size:13px;font-weight:600;color:#3b1a2e;">${a.name}</div><div style="font-family:Poppins,sans-serif;font-size:12px;color:#db2777;font-weight:700;">${yrs} yr${yrs!==1?"s":""} 🎉</div></div>`;}).join("")}</div>`;
        case"leadership":return customNote?`<div style="padding:20px 48px;background:#fff;"><div style="font-family:Poppins,sans-serif;font-size:11px;font-weight:800;color:#a0638a;text-transform:uppercase;letter-spacing:0.12em;margin-bottom:10px;">💬 From Leadership</div><div style="padding:16px 20px;background:#fdf4f8;border-radius:10px;border-left:3px solid ${accentColor};font-family:Poppins,sans-serif;font-size:14px;color:#3b1a2e;line-height:1.75;font-style:italic;">${customNote}</div></div>`:"";
        case"footer":return `<div style="background:#1a1a2e;padding:32px 48px;text-align:center;"><p style="font-family:Poppins,sans-serif;color:rgba(255,255,255,0.5);font-size:13px;margin:0 0 16px;">Victory Volcano · Lava Automation Internal Recognition</p><a href="${INTRANET_URL}" style="display:inline-block;padding:10px 28px;background:${accentColor};border-radius:24px;color:#fff;text-decoration:none;font-family:Poppins,sans-serif;font-weight:800;font-size:13px;">View Volcano Wall →</a><p style="font-family:Poppins,sans-serif;color:rgba(255,255,255,0.25);font-size:11px;margin:16px 0 0;">Internal use only · Lava Automation 2026</p></div>`;
        default:return "";
      }
    }).join("\n");
    const html=`<!DOCTYPE html>\n<html lang="en">\n<head>\n<meta charset="UTF-8"/>\n<title>${title}</title>\n<style>body{margin:0;padding:20px;background:#f5f0eb;font-family:Poppins,sans-serif;}.wrapper{max-width:640px;margin:0 auto;border-radius:12px;overflow:hidden;box-shadow:0 4px 32px rgba(0,0,0,0.12);}</style>\n</head>\n<body>\n<div class="wrapper">\n${blockHTML}\n</div>\n</body>\n</html>`;
    return { html, title };
  };
  const generateHTML=async()=>{
    setGenerating(true);
    const { html, title }=await buildHTML();
    const blob=new Blob([html],{type:"text/html"});const url=URL.createObjectURL(blob);const a=document.createElement("a");a.href=url;a.download=`lava-volcano-${MONTHS[month].toLowerCase()}-${year}.html`;a.click();URL.revokeObjectURL(url);
    setGenerating(false);
  };
  const sendViaHubSpot=async()=>{
    setSending(true);
    setSendResult(null);
    const { html, title }=await buildHTML();
    // ── HubSpot Marketing Email API payload ─────────────────────────────────
    // Ready for: POST https://api.hubapi.com/marketing/v3/emails
    // Creates a draft marketing email in HubSpot with this HTML as the body.
    // The HubSpot admin reviews it in the email editor and clicks Send —
    // or a Workflow sends it automatically to the "All Staff & VAs" list.
    const hubspotEmailPayload={
      name: `Victory Volcano Recap — ${MONTHS[month]} ${year}`,
      subject: `🌋 ${title}`,
      templateType: "CUSTOM_HTML",
      content: {
        html: html,
        // HubSpot required unsubscribe placeholder — appended if not present
        // {{unsubscribe_link}} is injected by HubSpot at send time
      },
      recipients: {
        listIds: [], // ← set to your "All Staff & VAs" list ID in HubSpot
      },
      settings: {
        replyTo: "recognition@lavaautomation.com",
        fromName: "Victory Volcano",
      },
      metadata: {
        source: "victory_volcano_app",
        recap_month: MONTHS[month],
        recap_year: String(year),
        nominations_count: String(monthEruptions.length),
        anniversaries_count: String(anniversariesThisMonth.length),
      },
    };
    if(!HUBSPOT_API_KEY){
      console.info("[HubSpot] Recap email payload ready (no API key set):", hubspotEmailPayload);
      setSendResult({ ok:false, pending:true, msg:"HubSpot not connected yet — payload is built and logged. Once the API key is set, this button creates the email in HubSpot ready to send." });
      setSending(false);
      return;
    }
    try{
      const res=await fetch("https://api.hubapi.com/marketing/v3/emails",{
        method:"POST",
        headers:{ "Content-Type":"application/json", Authorization:`Bearer ${HUBSPOT_API_KEY}` },
        body: JSON.stringify(hubspotEmailPayload),
      });
      if(!res.ok) throw new Error(`HubSpot API ${res.status}`);
      const data=await res.json();
      setSendResult({ ok:true, msg:`✅ Draft email created in HubSpot (ID: ${data.id||"—"}). Review and send from HubSpot → Marketing → Email.` });
    }catch(err){
      setSendResult({ ok:false, msg:`Failed to reach HubSpot: ${err.message}. Check the API key and network.` });
    }
    setSending(false);
  };
  const unavailableBlocks=Object.keys(BLOCK_TYPES).filter(k=>!blocks.includes(k));
  const renderBlock=(key)=>{
    switch(key){
      case"header":return(<div style={{background:`linear-gradient(135deg,#5c0038 0%,${accentColor} 100%)`,padding:"32px 32px 28px",textAlign:"center",borderRadius:"8px 8px 0 0"}}><div style={{fontSize:36,marginBottom:8}}>🌋</div><div style={{fontFamily:"Poppins,sans-serif",fontWeight:900,fontSize:22,color:"#fff",marginBottom:4}}>{customTitle||`${MONTHS[month]} ${year} — Victory Volcano Recap`}</div><div style={{fontFamily:"Poppins,sans-serif",fontSize:12,color:"rgba(255,255,255,0.6)"}}>The Lava Automation Team Recognition Digest</div></div>);
      case"intro":return(<div style={{padding:"20px 28px",background:"#fff"}}>{aiIntro?<div style={{fontFamily:"Poppins,sans-serif",fontSize:14,color:"#3b1a2e",lineHeight:1.75}}>{aiIntro}</div>:<div style={{display:"flex",flexDirection:"column",gap:8,alignItems:"flex-start"}}><div style={{fontFamily:"Poppins,sans-serif",fontSize:13,color:"#aaa",fontStyle:"italic"}}>AI intro will appear here</div><button onClick={generateIntro} disabled={generating} style={{padding:"6px 16px",borderRadius:16,border:"none",background:accentColor,color:"#fff",fontFamily:"Poppins,sans-serif",fontSize:11,fontWeight:700,cursor:"pointer"}}>{generating?"Generating...":"✨ Generate with AI"}</button></div>}{customNote&&<div style={{marginTop:12,padding:"10px 14px",background:"#fdf4f8",borderRadius:8,fontFamily:"Poppins,sans-serif",fontSize:13,color:"#a0638a",fontStyle:"italic"}}>{customNote}</div>}</div>);
      case"stats":return(<div style={{background:"#fff",padding:"16px 28px"}}><div style={{display:"flex",gap:8}}>{[{icon:"🔥",num:monthEruptions.length,label:"Shoutouts"},{icon:"🌋",num:monthEruptions.reduce((s,e)=>s+e.eruptions,0),label:"Eruptions"},{icon:"👥",num:new Set(monthEruptions.map(e=>e.honoree)).size,label:"Celebrated"},{icon:"🎂",num:anniversariesThisMonth.length,label:"Anniversaries"}].map(s=><div key={s.label} style={{flex:1,textAlign:"center",padding:"12px 8px",background:"#fdf4f8",borderRadius:10}}><div style={{fontSize:18}}>{s.icon}</div><div style={{fontFamily:"Poppins,sans-serif",fontWeight:900,fontSize:22,color:accentColor}}>{s.num}</div><div style={{fontFamily:"Poppins,sans-serif",fontSize:9,color:"#a0638a",textTransform:"uppercase",letterSpacing:"0.08em"}}>{s.label}</div></div>)}</div></div>);
      case"top3":return(<div style={{background:"#fff",padding:"16px 28px"}}><div style={{fontFamily:"Poppins,sans-serif",fontSize:10,fontWeight:800,color:"#a0638a",textTransform:"uppercase",letterSpacing:"0.12em",marginBottom:12}}>⭐ Top Shoutouts</div>{top3.length===0?<div style={{fontFamily:"Poppins,sans-serif",fontSize:12,color:"#ccc",fontStyle:"italic"}}>No nominations for {MONTHS[month]}</div>:top3.map((e,i)=>{const ph=profiles[e.honoree]?.photo;const col=VALUE_COLOR[e.value]||accentColor;const medals=["🥇","🥈","🥉"];return(<div key={e.id} style={{display:"flex",gap:12,alignItems:"flex-start",padding:"12px 0",borderBottom:i<top3.length-1?"1px solid #f0e8f0":"none"}}>{ph?<img src={ph} style={{width:44,height:44,borderRadius:"50%",objectFit:"cover",flexShrink:0}} alt={e.honoree}/>:<div style={{width:44,height:44,borderRadius:"50%",background:`linear-gradient(135deg,${col},${col}88)`,display:"flex",alignItems:"center",justifyContent:"center",fontSize:14,fontWeight:900,color:"#fff",flexShrink:0}}>{e.honoree.split(" ").slice(0,2).map(n=>n[0]).join("")}</div>}<div style={{flex:1,minWidth:0}}><div style={{fontFamily:"Poppins,sans-serif",fontWeight:700,fontSize:13,color:"#1a1a2e"}}>{medals[i]} {e.honoree}</div><div style={{fontFamily:"Poppins,sans-serif",fontSize:10,color:"#888",marginBottom:4}}>{e.value}</div><div style={{fontFamily:"Poppins,sans-serif",fontSize:11,color:"#555",lineHeight:1.5,display:"-webkit-box",WebkitLineClamp:2,WebkitBoxOrient:"vertical",overflow:"hidden"}}>"{e.story}"</div></div><div style={{fontFamily:"Poppins,sans-serif",fontSize:10,color:col,fontWeight:700,flexShrink:0}}>🌋 {e.eruptions}</div></div>);})}</div>);
      case"allNoms":return(<div style={{background:"#fff",padding:"12px 28px 16px"}}><div style={{fontFamily:"Poppins,sans-serif",fontSize:10,fontWeight:800,color:"#a0638a",textTransform:"uppercase",letterSpacing:"0.12em",marginBottom:10}}>🔥 All Shoutouts</div>{sorted.slice(3).length===0?<div style={{fontFamily:"Poppins,sans-serif",fontSize:11,color:"#ccc",fontStyle:"italic"}}>All shown in Top 3</div>:sorted.slice(3).map((e,i)=><div key={e.id} style={{display:"flex",alignItems:"center",gap:10,padding:"6px 0",borderBottom:i<sorted.slice(3).length-1?"1px solid #fce7f3":"none"}}><div style={{width:24,height:24,borderRadius:"50%",background:`linear-gradient(135deg,${VALUE_COLOR[e.value]||accentColor},${VALUE_COLOR[e.value]||accentColor}88)`,display:"flex",alignItems:"center",justifyContent:"center",fontSize:9,fontWeight:900,color:"#fff",flexShrink:0}}>{e.honoree.split(" ").map(n=>n[0]).join("").slice(0,2)}</div><div style={{flex:1,fontFamily:"Poppins,sans-serif",fontSize:11,color:"#1a1a2e",fontWeight:600}}>{e.honoree}</div><div style={{fontFamily:"Poppins,sans-serif",fontSize:10,color:VALUE_COLOR[e.value]||accentColor,fontWeight:700}}>🌋 {e.eruptions}</div></div>)}</div>);
      case"anniversaries":return(<div style={{background:"#fff0f7",padding:"16px 28px",borderLeft:"4px solid #db2777"}}><div style={{fontFamily:"Poppins,sans-serif",fontSize:10,fontWeight:800,color:"#db2777",textTransform:"uppercase",letterSpacing:"0.12em",marginBottom:10}}>🎂 Work Anniversaries</div>{anniversariesThisMonth.length===0?<div style={{fontFamily:"Poppins,sans-serif",fontSize:11,color:"#ccc",fontStyle:"italic"}}>No anniversaries this month</div>:anniversariesThisMonth.slice(0,8).map(a=>{const yrs=year-new Date(a.startDate+"T00:00:00").getFullYear();const ph=profiles[a.name]?.photo;return(<div key={a.name} style={{display:"flex",alignItems:"center",gap:10,padding:"6px 0",borderBottom:"1px solid rgba(219,39,119,0.1)"}}>{ph?<img src={ph} style={{width:28,height:28,borderRadius:"50%",objectFit:"cover",flexShrink:0}} alt={a.name}/>:<div style={{width:28,height:28,borderRadius:"50%",background:"linear-gradient(135deg,#db2777,#ec4899)",display:"flex",alignItems:"center",justifyContent:"center",fontSize:9,fontWeight:900,color:"#fff",flexShrink:0}}>{a.name.split(" ").map(n=>n[0]).join("").slice(0,2)}</div>}<div style={{flex:1,fontFamily:"Poppins,sans-serif",fontSize:11,fontWeight:600,color:"#3b1a2e"}}>{a.name}</div><div style={{fontFamily:"Poppins,sans-serif",fontSize:10,color:"#db2777",fontWeight:700}}>{yrs} yr{yrs!==1?"s":""} 🎉</div></div>);})}{anniversariesThisMonth.length>8&&<div style={{fontFamily:"Poppins,sans-serif",fontSize:10,color:"#db2777",marginTop:8,fontStyle:"italic"}}>+{anniversariesThisMonth.length-8} more</div>}</div>);
      case"leadership":return(<div style={{background:"#fff",padding:"16px 28px"}}><div style={{fontFamily:"Poppins,sans-serif",fontSize:10,fontWeight:800,color:"#a0638a",textTransform:"uppercase",letterSpacing:"0.12em",marginBottom:8}}>💬 From Leadership</div>{customNote?<div style={{fontFamily:"Poppins,sans-serif",fontSize:13,color:"#3b1a2e",lineHeight:1.7,fontStyle:"italic",padding:"12px 16px",background:"#fdf4f8",borderRadius:8,borderLeft:`3px solid ${accentColor}`}}>{customNote}</div>:<div style={{fontFamily:"Poppins,sans-serif",fontSize:12,color:"#ccc",fontStyle:"italic"}}>Add a note in the settings panel</div>}</div>);
      case"footer":return(<div style={{background:"#1a1a2e",padding:"24px 28px",textAlign:"center",borderRadius:"0 0 8px 8px"}}><div style={{fontFamily:"Poppins,sans-serif",fontSize:13,color:"rgba(255,255,255,0.5)",marginBottom:12}}>Victory Volcano · Lava Automation Internal Recognition</div><div style={{display:"inline-block",padding:"8px 24px",background:accentColor,borderRadius:20,fontFamily:"Poppins,sans-serif",fontSize:12,fontWeight:700,color:"#fff"}}>View Volcano Wall →</div><div style={{fontFamily:"Poppins,sans-serif",fontSize:10,color:"rgba(255,255,255,0.3)",marginTop:12}}>Internal use only · Lava Automation 2026</div></div>);
      default:return null;
    }
  };
  return (
    <div style={{position:"fixed",inset:0,zIndex:2000,display:"flex",fontFamily:"Poppins,sans-serif"}}>
      <div onClick={onClose} style={{position:"absolute",inset:0,background:"rgba(0,0,0,0.4)"}}/>
      <div style={{position:"relative",width:"100%",maxWidth:1100,margin:"auto",height:"92vh",background:T.bgCard,borderRadius:20,display:"flex",flexDirection:"column",overflow:"hidden",boxShadow:"0 32px 100px rgba(0,0,0,0.4)",zIndex:1}}>
        <div style={{background:T.sidebar,padding:"14px 24px",display:"flex",alignItems:"center",gap:16,flexShrink:0}}>
          <span style={{fontSize:18}}>📧</span>
          <span style={{fontFamily:"Poppins,sans-serif",fontWeight:800,fontSize:16,color:"#fff"}}>Monthly Recap Builder</span>
          <div style={{display:"flex",gap:8,marginLeft:8}}>
            <select value={month} onChange={e=>setMonth(Number(e.target.value))} style={{padding:"5px 10px",borderRadius:8,border:"none",fontFamily:"Poppins,sans-serif",fontSize:12,background:"rgba(255,255,255,0.12)",color:"#fff",cursor:"pointer"}}>
              {MONTHS.map((m,i)=><option key={m} value={i} style={{background:"#333"}}>{m}</option>)}
            </select>
            <select value={year} onChange={e=>setYear(Number(e.target.value))} style={{padding:"5px 10px",borderRadius:8,border:"none",fontFamily:"Poppins,sans-serif",fontSize:12,background:"rgba(255,255,255,0.12)",color:"#fff",cursor:"pointer"}}>
              {[2024,2025,2026,2027].map(y=><option key={y} value={y} style={{background:"#333"}}>{y}</option>)}
            </select>
          </div>
          <div style={{marginLeft:"auto",display:"flex",gap:8}}>
            <button onClick={()=>setPreviewMode(p=>!p)} style={{padding:"7px 16px",borderRadius:10,border:"1px solid rgba(255,255,255,0.2)",background:previewMode?"rgba(255,255,255,0.2)":"transparent",color:"#fff",fontFamily:"Poppins,sans-serif",fontSize:12,fontWeight:600,cursor:"pointer"}}>{previewMode?"✏️ Edit":"👁 Preview"}</button>
            <button onClick={generateHTML} disabled={generating} style={{padding:"7px 16px",borderRadius:10,border:"1px solid rgba(255,255,255,0.25)",background:"rgba(255,255,255,0.1)",color:"#fff",fontFamily:"Poppins,sans-serif",fontSize:12,fontWeight:700,cursor:"pointer"}}>{generating?"…":"↓ Download"}</button>
            <button onClick={sendViaHubSpot} disabled={sending} title={!HUBSPOT_API_KEY?"HubSpot not connected — click to preview the payload":"Creates a draft email in HubSpot ready to send"} style={{padding:"7px 18px",borderRadius:10,border:"none",background:sending?"#888":B.red,color:"#fff",fontFamily:"Poppins,sans-serif",fontSize:12,fontWeight:800,cursor:sending?"default":"pointer",display:"flex",alignItems:"center",gap:6}}>{sending?"Sending…":"📧 Send via HubSpot"}</button>
            <button onClick={onClose} style={{background:"none",border:"none",color:"rgba(255,255,255,0.5)",fontSize:22,cursor:"pointer",lineHeight:1}}>×</button>
          </div>
        </div>
        {/* Send result banner */}
        {sendResult && (
          <div style={{padding:"10px 24px",background:sendResult.ok?"#e8f8f0":sendResult.pending?"#fff8e7":"#fdeaea",borderBottom:`1px solid ${sendResult.ok?"#15803d33":sendResult.pending?"#f59e0b33":"#e7383533"}`,display:"flex",alignItems:"center",gap:10,flexShrink:0}}>
            <span style={{fontSize:15}}>{sendResult.ok?"✅":sendResult.pending?"⚡":"⚠️"}</span>
            <span style={{fontFamily:"Poppins,sans-serif",fontSize:12,color:sendResult.ok?"#15803d":sendResult.pending?"#92400e":"#b91c1c",flex:1}}>{sendResult.msg}</span>
            <button onClick={()=>setSendResult(null)} style={{background:"none",border:"none",color:"#999",fontSize:16,cursor:"pointer"}}>×</button>
          </div>
        )}
        <div style={{flex:1,display:"flex",overflow:"hidden"}}>
          {!previewMode&&(
            <div style={{width:260,flexShrink:0,borderRight:`1px solid ${T.border}`,overflowY:"auto",padding:"16px"}}>
              <div style={{fontFamily:"Poppins,sans-serif",fontSize:10,fontWeight:700,color:T.textMuted,textTransform:"uppercase",letterSpacing:"0.1em",marginBottom:10}}>Accent Color</div>
              <div style={{display:"flex",gap:6,flexWrap:"wrap",marginBottom:16}}>
                {["#e73835","#db2777","#7c3aed","#145365","#15803d","#b45309","#0f766e","#1d4ed8"].map(c=><button key={c} onClick={()=>setAccentColor(c)} style={{width:28,height:28,borderRadius:"50%",background:c,border:accentColor===c?`3px solid ${T.text}`:"2px solid transparent",cursor:"pointer",transition:"all 0.15s"}}/>)}
                <input type="color" value={accentColor} onChange={e=>setAccentColor(e.target.value)} style={{width:28,height:28,borderRadius:"50%",border:"none",cursor:"pointer",padding:0}}/>
              </div>
              <div style={{fontFamily:"Poppins,sans-serif",fontSize:10,fontWeight:700,color:T.textMuted,textTransform:"uppercase",letterSpacing:"0.1em",marginBottom:6}}>Email Title</div>
              <input value={customTitle} onChange={e=>setCustomTitle(e.target.value)} placeholder={`${MONTHS[month]} ${year} — Recap`} style={{width:"100%",padding:"8px 10px",borderRadius:8,border:`1px solid ${T.border}`,fontFamily:"Poppins,sans-serif",fontSize:12,color:T.text,background:T.bgCard,outline:"none",boxSizing:"border-box",marginBottom:14}}/>
              <div style={{fontFamily:"Poppins,sans-serif",fontSize:10,fontWeight:700,color:T.textMuted,textTransform:"uppercase",letterSpacing:"0.1em",marginBottom:6}}>Leadership Note</div>
              <textarea value={customNote} onChange={e=>setCustomNote(e.target.value)} rows={3} placeholder="Message from Austin or leadership..." style={{width:"100%",padding:"8px 10px",borderRadius:8,border:`1px solid ${T.border}`,fontFamily:"Poppins,sans-serif",fontSize:12,color:T.text,background:T.bgCard,outline:"none",resize:"vertical",boxSizing:"border-box",marginBottom:14}}/>
              <button onClick={generateIntro} disabled={generating} style={{width:"100%",padding:"8px",borderRadius:8,border:"none",background:accentColor,color:"#fff",fontFamily:"Poppins,sans-serif",fontWeight:700,fontSize:12,cursor:"pointer",marginBottom:16}}>{generating?"Generating...":"✨ Generate AI Intro"}</button>
              {aiIntro&&<div style={{background:T.bgCardHover,borderRadius:8,padding:"8px 10px",fontSize:11,color:T.text,lineHeight:1.55,marginBottom:14,border:`1px solid ${T.border}`}}>{aiIntro.slice(0,120)}…<button onClick={()=>setAiIntro("")} style={{background:"none",border:"none",color:T.textMuted,fontSize:11,cursor:"pointer",display:"block",marginTop:4}}>Clear</button></div>}
              {unavailableBlocks.filter(k=>BLOCK_TYPES[k].removable).length>0&&(<><div style={{fontFamily:"Poppins,sans-serif",fontSize:10,fontWeight:700,color:T.textMuted,textTransform:"uppercase",letterSpacing:"0.1em",marginBottom:8}}>Add Blocks</div>{unavailableBlocks.filter(k=>BLOCK_TYPES[k].removable).map(k=><button key={k} onClick={()=>addBlock(k)} style={{display:"flex",alignItems:"center",gap:8,width:"100%",padding:"7px 10px",borderRadius:8,border:`1.5px dashed ${T.border}`,background:"transparent",color:T.textMuted,fontFamily:"Poppins,sans-serif",fontSize:11,cursor:"pointer",marginBottom:6}}><span>{BLOCK_TYPES[k].icon}</span>+ {BLOCK_TYPES[k].label}</button>)}</>)}
            </div>
          )}
          <div style={{flex:1,display:"flex",gap:0,overflow:"hidden"}}>
            {!previewMode&&(
              <div style={{width:200,flexShrink:0,borderRight:`1px solid ${T.border}`,overflowY:"auto",padding:"14px 10px"}}>
                <div style={{fontFamily:"Poppins,sans-serif",fontSize:10,fontWeight:700,color:T.textMuted,textTransform:"uppercase",letterSpacing:"0.1em",marginBottom:10,padding:"0 4px"}}>Drag to reorder</div>
                {blocks.map((key,i)=>(
                  <div key={key} draggable onDragStart={()=>handleDragStart(i)} onDragOver={e=>handleDragOver(e,i)} onDrop={()=>handleDrop(i)} onDragEnd={handleDragEnd} style={{display:"flex",alignItems:"center",gap:8,padding:"8px 10px",borderRadius:8,marginBottom:4,background:dragOver===i?T.accentBg:T.bgCardHover,border:`1.5px solid ${dragOver===i?T.accent:T.border}`,cursor:"grab",transition:"all 0.15s",opacity:dragIdx===i?0.4:1}}>
                    <span style={{fontSize:14,flexShrink:0}}>⣿</span>
                    <span style={{fontSize:13}}>{BLOCK_TYPES[key]?.icon}</span>
                    <span style={{fontFamily:"Poppins,sans-serif",fontSize:11,fontWeight:600,color:T.text,flex:1}}>{BLOCK_TYPES[key]?.label}</span>
                    {BLOCK_TYPES[key]?.removable&&<button onClick={()=>removeBlock(key)} style={{background:"none",border:"none",color:T.textMuted,cursor:"pointer",fontSize:14,lineHeight:1,padding:0,flexShrink:0}}>×</button>}
                  </div>
                ))}
              </div>
            )}
            <div style={{flex:1,overflowY:"auto",background:"#f0ebe5",padding:"24px"}}>
              <div style={{maxWidth:560,margin:"0 auto",borderRadius:12,overflow:"hidden",boxShadow:"0 4px 40px rgba(0,0,0,0.15)"}}>
                {blocks.map(key=><div key={key}>{renderBlock(key)}</div>)}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

// LoginPage / AuthGate / NewPasswordScreen / OnboardingScreen all lived here
// (removed) — this build gets its signed-in identity from the parent app
// (index.html's Google sign-in + Internal Data Security Level for the
// 'phd' branch) via localStorage, not from any login screen of its own.
// See the identity bootstrap in VictoryVolcano() below.

export default function VictoryVolcano() {
  const [eruptions, setEruptions] = useState([]);
  const [loading, setLoading] = useState(true);
  const [showModal, setShowModal] = useState(false);
  const [boosted, setBoosted] = useState(new Set());
  const [filter, setFilter] = useState("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [celebrating, setCelebrating] = useState(false);
  const [celebName, setCelebName] = useState("");
  const [celebMsg, setCelebMsg] = useState(""); // custom submit-banner text (win posts vs nominations)
  const [statModal, setStatModal] = useState(null);
  const [user, setUser] = useState(null);
  // ── Identity ──────────────────────────────────────────────────────────────────
  // No login screen of this app's own — index.html (the LAVA Automation
  // dashboard's login) already gated access via Google sign-in + Internal
  // Data's Security Level for the 'phd' branch before ever redirecting
  // here, and stashed { email, token } in localStorage for this app to
  // read. `identity` is that handoff; `user` (below) is it resolved
  // against the employee roster once that's loaded.
  const [identity, setIdentity] = useState(null); // { email, token } | null
  const [rosterLoaded, setRosterLoaded] = useState(false);
  const [authNotice, setAuthNotice] = useState("");
  const [rosterVersion, setRosterVersion] = useState(0); // bumps to re-render when DB roster loads
  const isAuthed = !!identity;

  useEffect(() => {
    try {
      const raw = localStorage.getItem("lava_vv_identity");
      if (raw) setIdentity(JSON.parse(raw));
    } catch {}
  }, []);

  // Load the roster (registered users) from the database, populate the module-level
  // EMPLOYEES + ROLES that the rest of the app reads, then resolve the signed-in
  // identity's email against it. Runs once an identity is available.
  useEffect(() => {
    if (!isAuthed) return;
    let cancelled = false;
    listEmployees().then(async (rows) => {
      if (cancelled) return;
      const mapped = (rows || []).map((e) => ({
        name: e.name, email: e.email, country: e.country, position: e.position,
        department: e.department, group: e.group, hubspot_contact_id: e.hubspot_contact_id,
        role: e.role, photo_url: e.photo_url,
      }));
      // Overlay the admin-edited roster KV snapshot on top (birthday/hire date/team
      // edits) by email→name, but never let it drop a DB person.
      let merged = mapped;
      try {
        const re = await window.storage.get("rosterEmployees");
        if (re?.value) {
          const kv = JSON.parse(re.value);
          const key = (e) => (e.email || e.name || "").toLowerCase();
          const byKey = new Map(mapped.map((e) => [key(e), e]));
          kv.forEach((k) => {
            const base = byKey.get(key(k));
            if (base) byKey.set(key(k), { ...base, ...k, email: base.email, role: base.role }); // keep DB identity/role
            else byKey.set(key(k), k); // KV-only person (manually added, not yet a DB account)
          });
          merged = [...byKey.values()];
        }
      } catch {}
      if (cancelled) return;
      EMPLOYEES = merged;
      ROLES = Object.fromEntries(merged.filter((e) => e.role && e.role !== "member").map((e) => [e.name, e.role]));
      setRosterEmployees(merged);
      setRosterVersion((v) => v + 1);
      setRosterLoaded(true);
      const e = merged.find((emp) => (emp.email || "").toLowerCase() === identity.email.toLowerCase());
      if (e) {
        setAuthNotice("");
        setUser({ name: e.name, role: e.role || "member", department: e.department, country: e.country,
          group: e.group, position: e.position, email: e.email, photo: e.photo_url || null });
      } else {
        setAuthNotice("You're signed in, but your email isn't linked to an employee record yet. Ask an admin to add you to the roster.");
      }
    }).catch(() => { if (!cancelled) setRosterLoaded(true); });
    return () => { cancelled = true; };
  }, [isAuthed]);

  const [themeName, setThemeName] = useState("default");
  const [pickerOpen, setPickerOpen] = useState(false);
  const [navMenuOpen, setNavMenuOpen] = useState(false);

  // Escape closes the hamburger menu (#5)
  useEffect(() => {
    if (!navMenuOpen) return;
    const onKey = (e) => { if (e.key === "Escape") { setNavMenuOpen(false); setPickerOpen(false); } };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [navMenuOpen]);
  const [notifications, setNotifications] = useState([]);
  const [notifOpen, setNotifOpen] = useState(false);
  const [toasts, setToasts] = useState([]);
  const [activityLog, setActivityLog] = useState([]);
  const [logOpen, setLogOpen] = useState(false);
  const [queueOpen, setQueueOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [permissionsOpen, setPermissionsOpen] = useState(false);
  const [anniversaryOpen, setAnniversaryOpen] = useState(false);
  const [recapOpen, setRecapOpen] = useState(false);
  const [editingCard, setEditingCard] = useState(null);
  const [anniversaries, setAnniversaries] = useState(SEED_ANNIVERSARIES);
  const [birthdayOpen, setBirthdayOpen] = useState(false);
  const [birthdays, setBirthdays] = useState(Object.entries(BIRTHDAYS).map(([name, date]) => ({ name, date })));
  const [lastRecapDate, setLastRecapDate] = useState(null);
  const [customRoles, setCustomRoles] = useState({});   // name → role override
  const [profiles, setProfiles] = useState({
    "Clarise Adalid": { bio: "PH Director at Lava Automation. I bridge the gap between our US and PH teams — making sure nothing gets lost in translation and everyone has what they need to do their best work. CDO-based, coffee-dependent, and always in the middle of something important.", emoji: "👑", pronouns: "She/Her", timezone: "Philippines (PHT)" },
    "Austin Moorhead": { bio: "Visionary & Integrator at Lava. I built this company because I believe great businesses shouldn't be held back by their structure. We exist to remove the ceiling — for our clients and for every person on this team.", emoji: "🌋", pronouns: "He/Him", timezone: "US Eastern (ET)" },
    "Niccole Peeler": { bio: "Customer Success Director. My job is to make sure every client feels like they made the best decision of their business life when they partnered with Lava. I obsess over outcomes, not activity.", emoji: "⭐", pronouns: "She/Her", timezone: "US Eastern (ET)" },
    "Francis Lauro": { bio: "IT Manager based in the Philippines. I keep the systems running so everyone else can focus on what they do best. When something breaks at 2am, I'm the one who answers.", emoji: "⚡", pronouns: "He/Him", timezone: "Philippines (PHT)" },
    "Shanaz Gani": { bio: "EA in the Marketing team, based in PH. I'm the connective tissue between a lot of moving pieces — schedules, decks, campaigns, and the occasional emergency. I thrive in organized chaos.", emoji: "🎯", pronouns: "She/Her", timezone: "Philippines (PHT)" },
    "Ashley Sia": { bio: "SDR Team Leader in Sales. I lead a team of rockstar reps and spend most of my time making sure our outreach is sharp, our pipeline is healthy, and our people are growing.", emoji: "🚀", pronouns: "She/Her", timezone: "Philippines (PHT)" },
    "Isabel Gutib": { bio: "Payroll Manager at Lava. I make sure every peso and dollar lands correctly, on time, every time. Accuracy and trust are everything in this role — I take both seriously.", emoji: "💎", pronouns: "She/Her", timezone: "Philippines (PHT)" },
    "Robert Batucan": { bio: "Programmer in R&D. I build tools that make repetitive work disappear. If something takes more than 30 minutes to do manually, I'm probably already thinking about how to automate it.", emoji: "🧠", pronouns: "He/Him", timezone: "Philippines (PHT)" },
  });
  const [highlightedId, setHighlightedId] = useState(null);
  const [openCommentId, setOpenCommentId] = useState(null);
  const [viewingProfile, setViewingProfile] = useState(null);

  const handleAnniversaryShoutout = async (anniversary) => {
    const emp = EMPLOYEES.find(e => e.name === anniversary.name);
    const years = anniversary.years;
    const defaultStory = `Today marks ${years} incredible year${years !== 1 ? "s" : ""} of ${anniversary.name} being part of the Lava family. ${years === 1 ? "What a first year — welcome to the journey." : years < 3 ? "The growth has been real and the impact unmistakable." : years < 5 ? "Consistency, heart, and an unwavering commitment to the team." : `${years} years of showing up, leveling up, and lifting those around them.`} Thank you for everything you bring to Lava. 🌋`;
    const story = anniversary.customStory || defaultStory;
    const pubmatConfig = anniversary.pubmatConfig || { story, colorway: "brand", layout: "standard", agency: "", photo: profiles[anniversary.name]?.photo || null };
    const newEruption = {
      id: `anniv-${Date.now()}`,
      honoree: anniversary.name, country: emp?.country || "PH",
      department: emp?.department || "Lava Automation", position: emp?.position || "Team Member",
      nominator: "Victory Volcano", value: anniversary.value || "Collaborative Communication", story, pubmatConfig,
      // value defaults to "Collaborative Communication" for tenure milestones.
      // Admins can override per-anniversary via AnniversaryManager → value field.
      attachments: [], comments: [], status: "pending",
      approvedBy: null, rejectedBy: null, rejectionNote: "",
      eruptions: 1, isAnniversary: true, anniversaryYears: years,
      timestamp: new Date().toISOString(),
    };
    const updated = [newEruption, ...eruptions];
    setEruptions(updated);
    await save(updated);
    setQueueOpen(true);
  };
  const handleBirthdayShoutout = async (b) => {
    const emp = EMPLOYEES.find(e => e.name === b.name);
    const story = `Happy birthday, ${b.name.split(" ")[0]}! 🎂 Today we're celebrating you — thank you for the energy, the heart, and the wins you bring to Lava all year long. Enjoy your day!`;
    const newEruption = {
      id: `bday-${Date.now()}`,
      honoree: b.name, country: emp?.country || "PH",
      department: emp?.department || "Lava Automation", position: emp?.position || "Team Member",
      nominator: "Victory Volcano", value: "Collaborative Communication", story,
      attachments: [], comments: [], status: "pending",
      approvedBy: null, rejectedBy: null, rejectionNote: "",
      eruptions: 1, isBirthday: true,
      timestamp: new Date().toISOString(),
    };
    const updated = [newEruption, ...eruptions];
    setEruptions(updated);
    await save(updated);
    setQueueOpen(true);
  };
  const [cardAction, setCardAction] = useState(null);
  const [spotlightIds, setSpotlightIds] = useState(["seed-12", "seed-4", "seed-7"]);
  const [nudgeDismissed, setNudgeDismissed] = useState(false);
  const [winPosts, setWinPosts] = useState([]);
  const [shareWinOpen, setShareWinOpen] = useState(false);
  const [honoreeHighlight, setHonoreeHighlight] = useState(null);
  const [winReactions, setWinReactions] = useState({});
  const [winBoosted, setWinBoosted] = useState(new Set());
  const [digestOpen, setDigestOpen] = useState(false);
  const [rosterOpen, setRosterOpen] = useState(false);
  const [reportOpen, setReportOpen] = useState(false);
  const [rosterEmployees, setRosterEmployees] = useState(EMPLOYEES);
  const [editingNominationId, setEditingNominationId] = useState(null);

  // Track reactions per eruption: { [eruptionId]: { [emoji]: Set<userName> } }
  const [reactions, setReactions] = useState({});

  // Streak: how many consecutive weeks user has nominated
  const getStreak = (name) => {
    const given = eruptions.filter(e => e.nominator === name && e.status === "approved");
    if (!given.length) return 0;
    const weeks = new Set(given.map(e => {
      const d = new Date(e.timestamp);
      const jan1 = new Date(d.getFullYear(), 0, 1);
      return Math.ceil(((d - jan1) / 86400000 + jan1.getDay() + 1) / 7);
    }));
    return weeks.size;
  };

  const handleReact = (eruptionId, emoji) => {
    const eruption = eruptions.find(e => e.id === eruptionId);
    setReactions(prev => {
      const cur = prev[eruptionId] || {};
      const users = new Set(cur[emoji] || []);
      const wasReacted = users.has(user.name);
      if (wasReacted) { users.delete(user.name); } else { users.add(user.name); }
      const next = { ...prev, [eruptionId]: { ...cur, [emoji]: users } };
      persistReactions(next);
      if (!wasReacted && eruption) {
        addNotification({
          type: "boost",
          actor: user.name,
          honoree: eruption.honoree,
          eruptionId,
          text: `${user.name} reacted ${emoji} to ${eruption.honoree}'s nomination`,
          icon: emoji,
        });
      }
      return next;
    });
  };

  const handleNavigate = (eruptionId, openComments = false) => {
    setNotifOpen(false);
    setHighlightedId(eruptionId);
    if (openComments) setOpenCommentId(eruptionId);
    setFilter("all");
    setTimeout(() => {
      const el = document.getElementById(`eruption-${eruptionId}`);
      if (el) el.scrollIntoView({ behavior: "smooth", block: "center" });
    }, 350);
    setTimeout(() => setHighlightedId(null), 3000);
  };

  const handleNavigateWinPost = (winPostId) => {
    setNotifOpen(false);
    setFilter("all");
    setTimeout(() => {
      const el = document.getElementById(`win-post-${winPostId}`);
      if (el) {
        el.scrollIntoView({ behavior: "smooth", block: "center" });
        el.style.outline = `3px solid ${T.accent}`;
        el.style.outlineOffset = "2px";
        setTimeout(() => { el.style.outline = ""; el.style.outlineOffset = ""; }, 2200);
      }
    }, 350);
  };

  // Merged role lookup: custom overrides take precedence
  const getEffectiveRole = (name) => customRoles[name] || getRole(name);
  const canApproveUser   = (name) => { const r = getEffectiveRole(name); return r === "super_admin" || r === "admin"; };

  // Notification visibility: public notifications reach everyone; "leadership" ones
  // (anonymous messages/reports/suggestions) reach only admins/super-admins; an array
  // audience reaches the named people. Keeps confidential messages out of everyone's feed.
  const notifVisibleTo = (n) => {
    if (!n.audience) return true;
    if (n.audience === "leadership") return canApproveUser(user?.name);
    if (Array.isArray(n.audience)) return n.audience.includes(user?.name);
    return true;
  };
  const visibleNotifications = notifications.filter(notifVisibleTo);
  const unreadNotifCount = visibleNotifications.filter(n => !n.read).length;

  const pendingCount = eruptions.filter(e => e.status === "pending").length
    + winPosts.filter(w => w.status === "pending").length;
  const myRevisions = eruptions.filter(e => e.status === "needs_revision" && e.nominator === user?.name);

  // ── HubSpot Integration Config ─────────────────────────────────────────────
  // HUBSPOT_API_KEY / HUBSPOT_PORTAL_ID / INTRANET_URL are module-level (top of file)

  // Slack notifications route through the slack-notify Edge Function (URL from env via
  // lib/config → SLACK_NOTIFY_URL). Empty = gated (no request fired). The optional
  // shared secret lives in the function's secrets, not the browser, so it stays "".
  const EDGE_FUNCTION_URL = SLACK_NOTIFY_URL;
  const NOTIFY_SECRET     = "";

  // Build the HubSpot Custom Object payload for a nomination
  const buildHubSpotNominationPayload = (eruption, approvedBy, pubmatStyle = {}) => ({
    properties: {
      // Spine join keys — IDs, not names
      hs_object_id:              eruption.id,
      nomination_honoree_id:     eruption.honoree_id || eruption.hubspot_contact_id || null,
      nomination_nominator_id:   eruption.nominator_id || null,
      approved_by_id:            getEmployeeByName(approvedBy)?.hubspot_contact_id || null,
      // UI-readable names (display only, not join keys)
      nomination_honoree:        eruption.honoree,
      nomination_nominator:      eruption.nominator,
      nomination_honoree_email:  getEmployeeByName(eruption.honoree)?.email || "",
      nomination_value:          eruption.value,
      nomination_story:          eruption.story,
      nomination_department:     eruption.department,
      nomination_country:        eruption.country,
      nomination_position:       eruption.position,
      nomination_eruptions:      String(eruption.eruptions || 0),
      nomination_status:         "approved",
      nomination_approved_by:    approvedBy,
      nomination_approved_date:  new Date().toISOString(),
      nomination_intranet_url:   `${INTRANET_URL}#eruption-${eruption.id}`,
      // Pubmat style choices
      pubmat_accent_color:       pubmatStyle.accentColor || "",
      pubmat_layout:             pubmatStyle.layout || "default",
      pubmat_caption:            pubmatStyle.caption || "",
      pubmat_slack_channel:      pubmatStyle.channelTag || "#victory-volcano",
      // Email trigger flags
      send_celebration_email:    "true",
      send_digest_include:       "true",
    },
  });

  // Post nomination to HubSpot Custom Object (when API key is set)
  const postToHubSpot = async (eruption, approvedBy, pubmatStyle = {}) => {
    if (!HUBSPOT_API_KEY) {
      console.info("[HubSpot] No API key set — skipping sync. Payload:", buildHubSpotNominationPayload(eruption, approvedBy, pubmatStyle));
      return { skipped: true };
    }
    try {
      const res = await fetch(`https://api.hubapi.com/crm/v3/objects/recognition`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${HUBSPOT_API_KEY}` },
        body: JSON.stringify(buildHubSpotNominationPayload(eruption, approvedBy, pubmatStyle)),
      });
      if (!res.ok) throw new Error(`HubSpot API ${res.status}`);
      return await res.json();
    } catch (err) {
      console.warn("[HubSpot] Sync failed:", err);
    }
  };

  const postToSlack = async (eruption, approvedBy, pubmatStyle = {}) => {
    const honoreeProfile = profiles[eruption.honoree] || {};
    const payload = {
      type: "nomination",
      honoree: eruption.honoree, honoree_position: eruption.position,
      honoree_department: eruption.department, honoree_country: eruption.country,
      honoree_photo_url: honoreeProfile.photo?.startsWith("https://") ? honoreeProfile.photo : undefined,
      nominator: eruption.nominator, value: eruption.value, story: eruption.story,
      eruptions: eruption.eruptions, approved_by: approvedBy, intranet_url: INTRANET_URL,
      pubmat_accent_color: pubmatStyle.accentColor, pubmat_font: pubmatStyle.font,
      pubmat_layout: pubmatStyle.layout, pubmat_caption: pubmatStyle.caption,
      pubmat_channel: pubmatStyle.channelTag,
    };
    // Not wired up in this integration — no Edge Function/Slack webhook available
    // here. Falls through to the raw-fetch path, which already no-ops when
    // EDGE_FUNCTION_URL (SLACK_NOTIFY_URL) is unset.
    if (!EDGE_FUNCTION_URL) return;
    try {
      await fetch(EDGE_FUNCTION_URL, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...(NOTIFY_SECRET ? { "X-Notify-Secret": NOTIFY_SECRET } : {}) },
        body: JSON.stringify(payload),
      });
    } catch (err) { console.warn("Slack notification failed:", err); }
  };

  // Downscales/recompresses an attachment before cross-posting — Victory
  // Volcano's own upload (handleFileAdd) stores files as-is up to 10MB with
  // no compression, which risks tripping Vercel's request-body size limit
  // on the way to /api/va-session. VA Dashboard's own "what's on your
  // mind" composer already compresses client-side before sending for the
  // same reason, so this matches that rather than forwarding the raw file.
  const compressImageForCrossPost = (dataUrl) => new Promise((resolve) => {
    try {
      const img = new window.Image();
      img.onload = () => {
        const maxDim = 900;
        const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
        const canvas = document.createElement("canvas");
        canvas.width = Math.max(1, Math.round(img.width * scale));
        canvas.height = Math.max(1, Math.round(img.height * scale));
        const ctx = canvas.getContext("2d");
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL("image/jpeg", 0.75));
      };
      img.onerror = () => resolve(null);
      img.src = dataUrl;
    } catch { resolve(null); }
  });

  // Cross-posts an approved nomination/win post to VA Dashboard's Home feed
  // (api/va-session.js's vvCrossPost action) so every VA sees the shoutout
  // too, not just people who can open Victory Volcano. Best-effort — a
  // failure here should never block or roll back the approval itself.
  // Returns the new VA Dashboard post's id (or null on failure) so the
  // caller can remember it on the eruption/win post for deleteFromVaDashboard().
  const postToVaDashboard = async (text, photoDataUrl = null) => {
    let token = null;
    try { token = JSON.parse(localStorage.getItem("lava_vv_identity") || "null")?.token || null; } catch {}
    if (!token) return null;
    const photo = photoDataUrl ? await compressImageForCrossPost(photoDataUrl) : null;
    try {
      const r = await fetch("/api/va-session", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "vvCrossPost", token, text, photo }),
      });
      const data = await r.json().catch(() => ({}));
      return (data && data.ok && data.id) ? data.id : null;
    } catch (err) { console.warn("VA Dashboard cross-post failed:", err); return null; }
  };

  // Removes a previously cross-posted copy — called whenever the source
  // nomination/win post is deleted in Victory Volcano. Best-effort, same
  // posture as postToVaDashboard above.
  const deleteFromVaDashboard = async (postId) => {
    if (!postId) return;
    let token = null;
    try { token = JSON.parse(localStorage.getItem("lava_vv_identity") || "null")?.token || null; } catch {}
    if (!token) return;
    try {
      await fetch("/api/va-session", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "vvDeleteCrossPost", token, postId }),
      });
    } catch (err) { console.warn("VA Dashboard cross-post delete failed:", err); }
  };

  const handleApprove = async (id, pubmatStyle = {}) => {
    const eruption = eruptions.find(e => e.id === id);
    const updated = eruptions.map(e => e.id === id
      ? { ...e, status: "approved", approvedBy: user?.name }
      : e
    );
    setEruptions(updated);
    await save(updated);
    addLog({ type: "victory.approve", actor: user?.name, icon: "✅", label: `${user?.name} approved ${eruption?.honoree}'s nomination`, detail: `Nominated by ${eruption?.nominator}` });
    // Announce the nomination now that it's approved and live on the wall.
    addNotification({ type: "nomination", actor: eruption?.nominator, honoree: eruption?.honoree, eruptionId: id, text: `${eruption?.nominator} nominated ${eruption?.honoree} for "${eruption?.value}"`, icon: "🔥" });
    // Post to HubSpot (syncs nomination + triggers celebration email + digest workflows)
    await postToHubSpot(eruption, user?.name, pubmatStyle);
    // Post to Slack directly (until HubSpot workflow takes over)
    await postToSlack(eruption, user?.name, pubmatStyle);
    // Surface it on VA Dashboard's Home feed too, and remember which post
    // that created so handleDelete() can remove it there too.
    const vaDashboardPostId = await postToVaDashboard(`🔥 ${eruption?.nominator} nominated ${eruption?.honoree} for "${eruption?.value}"`, eruption?.attachments?.find(a => a.isImage)?.dataUrl || null);
    if (vaDashboardPostId) {
      setEruptions(prev => { const next = prev.map(e => e.id === id ? { ...e, vaDashboardPostId } : e); save(next); return next; });
    }
  };

  const handleReject = async (id, note = "", returnForRevision = false) => {
    const eruption = eruptions.find(e => e.id === id);
    const newStatus = returnForRevision ? "needs_revision" : "rejected";
    const updated = eruptions.map(e => e.id === id
      ? { ...e, status: newStatus, rejectedBy: user?.name, rejectionNote: note }
      : e
    );
    setEruptions(updated);
    await save(updated);
    addLog({ type: "victory.reject", actor: user?.name, icon: returnForRevision ? "🔄" : "❌", label: `${user?.name} ${returnForRevision ? "returned for revision" : "rejected"} ${eruption?.honoree}'s nomination`, detail: note || "No reason given" });
    // Notify the nominator — #7
    addNotification({
      type: "comment",
      actor: user?.name,
      honoree: eruption?.honoree,
      eruptionId: id,
      text: returnForRevision
        ? `${user?.name} returned your nomination for ${eruption?.honoree} for revision: "${note || "Please strengthen the story"}"`
        : `${user?.name} rejected your nomination for ${eruption?.honoree}${note ? `: "${note}"` : ""}`,
      icon: returnForRevision ? "🔄" : "❌",
    });
  };

  const handleDelete = async (id) => {
    const eruption = eruptions.find(e => e.id === id);
    const updated = eruptions.filter(e => e.id !== id);
    setEruptions(updated);
    await save(updated);
    addLog({ type: "victory.delete", actor: user?.name, icon: "🗑️", label: `${user?.name} deleted ${eruption?.honoree}'s nomination`, detail: "" });
    // Remove the cross-posted copy from VA Dashboard too, if approving this
    // one ever created one.
    if (eruption?.vaDashboardPostId) await deleteFromVaDashboard(eruption.vaDashboardPostId);
  };

  // ── Win / Milestone post moderation (mirror of nomination approve/reject) ──────────
  // Win posts now go through the same approval queue: they stay "pending" until an admin
  // approves, and only then do they appear on the wall + fire the feed/Slack notification.
  const handleApproveWin = async (id) => {
    const post = winPosts.find(w => w.id === id);
    if (!post) return;
    setWinPosts(prev => { const next = prev.map(w => w.id === id ? { ...w, status: "approved", approvedBy: user?.name } : w); persist("winPosts", next); return next; });
    addLog({ type: "win.approve", actor: user?.name, icon: "✅", label: `${user?.name} approved ${post.author}'s ${post.type === "milestone" ? "milestone" : "win"} post`, detail: post.subject || post.title || "" });
    // Announce now that it's live on the wall.
    const winText = post.subject ? `${post.author} is celebrating ${post.subject}'s ${post.type === "milestone" ? post.milestoneCategory : "win"}` : `${post.author} ${post.type === "milestone" ? `shared a milestone: ${post.milestoneCategory}` : "shared a win"}`;
    addNotification({ type: post.type === "milestone" ? "milestone" : "win_post", actor: post.author, subject: post.subject || null, title: (post.type !== "milestone" && post.title) ? post.title : null, milestoneCategory: post.type === "milestone" ? post.milestoneCategory : null, mood: post.mood, winPostId: post.id, eruptionId: null, text: winText, icon: post.mood });
    // Slack notify not wired up in this integration — see postToSlack() above.
    // Surface it on VA Dashboard's Home feed too, and remember which post
    // that created so handleDeleteWin() can remove it there too.
    const vaDashboardPostId = await postToVaDashboard(`${post.mood || "🎉"} ${winText}`, post.attachments?.find(a => a.isImage)?.dataUrl || null);
    if (vaDashboardPostId) {
      setWinPosts(prev => { const next = prev.map(w => w.id === id ? { ...w, vaDashboardPostId } : w); persist("winPosts", next); return next; });
    }
  };

  const handleRejectWin = async (id, note = "", returnForRevision = false) => {
    const post = winPosts.find(w => w.id === id);
    if (!post) return;
    const newStatus = returnForRevision ? "needs_revision" : "rejected";
    setWinPosts(prev => { const next = prev.map(w => w.id === id ? { ...w, status: newStatus, rejectedBy: user?.name, rejectionNote: note } : w); persist("winPosts", next); return next; });
    addLog({ type: "win.reject", actor: user?.name, icon: returnForRevision ? "🔄" : "❌", label: `${user?.name} ${returnForRevision ? "returned for revision" : "rejected"} ${post.author}'s ${post.type === "milestone" ? "milestone" : "win"} post`, detail: note || "No reason given" });
    addNotification({ type: "comment", actor: user?.name, honoree: post.author, eruptionId: null, winPostId: id, text: returnForRevision ? `${user?.name} returned your ${post.type === "milestone" ? "milestone" : "win"} post for revision${note ? `: "${note}"` : ""}` : `${user?.name} rejected your ${post.type === "milestone" ? "milestone" : "win"} post${note ? `: "${note}"` : ""}`, icon: returnForRevision ? "🔄" : "❌" });
  };

  const handleDeleteWin = async (id) => {
    const post = winPosts.find(w => w.id === id);
    setWinPosts(prev => { const next = prev.filter(w => w.id !== id); persist("winPosts", next); return next; });
    addLog({ type: "win.delete", actor: user?.name, icon: "🗑️", label: `${user?.name} deleted ${post?.author}'s ${post?.type === "milestone" ? "milestone" : "win"} post`, detail: "" });
    if (post?.vaDashboardPostId) await deleteFromVaDashboard(post.vaDashboardPostId);
  };

  const addLog = (entry) => {
    const e = { id: `log-${Date.now()}-${Math.random()}`, timestamp: new Date().toISOString(), ...entry };
    setActivityLog(prev => [e, ...prev].slice(0, 200));
  };

  const addNotification = (notif) => {
    const n = { id: `n-${Date.now()}-${Math.random()}`, timestamp: new Date().toISOString(), read: false, ...notif };
    setNotifications(prev => [n, ...prev].slice(0, 50));
    setToasts(prev => [n, ...prev]);
    setTimeout(() => setToasts(prev => prev.filter(t => t.id !== n.id)), 4000);
  };

  // Update module-level T on every render
  T = THEMES[themeName] || THEMES.default;

  // ── Persist helpers ──────────────────────────────────────────────────────
  const persist = async (key, value) => { try { await window.storage.set(key, JSON.stringify(value)); } catch {} };
  // Theme is a per-user preference — keyed by email so one person's choice never changes
  // anyone else's. Falls back to a session-only choice before sign-in.
  const persistTheme = (name) => { if (user?.email) persist("theme:" + user.email, name); };
  const persistReactions = (r) => { const s = {}; Object.entries(r).forEach(([id, em]) => { s[id] = {}; Object.entries(em).forEach(([e, set]) => { s[id][e] = [...set]; }); }); persist("reactions", s); };
  const persistWinReactions = (r) => { const s = {}; Object.entries(r).forEach(([id, em]) => { s[id] = {}; Object.entries(em).forEach(([e, set]) => { s[id][e] = set instanceof Set ? [...set] : set; }); }); persist("winReactions", s); };

  // Real sign-out is the parent dashboard's job (it owns the actual Google
  // session) — this just clears the stashed identity/token so reopening
  // phd.html doesn't silently resume the same session, then sends them
  // back to the dashboard's own login.
  const signOutOfVictoryVolcano = () => {
    try { localStorage.removeItem("lava_vv_identity"); localStorage.removeItem("lava_auth_phd"); } catch {}
    window.location.href = "index.html";
  };

  useEffect(() => {
    async function load() {
      try {
        const stored = await window.storage.get("eruptions");
        if (stored?.value) {
          const parsed = JSON.parse(stored.value);
          const storedIds = new Set(parsed.map(e => e.id));
          const missedSeeds = SEED_ERUPTIONS.filter(s => !storedIds.has(s.id));
          const merged = missedSeeds.length > 0 ? [...parsed, ...missedSeeds] : parsed;
          setEruptions(merged.length > 0 ? merged : SEED_ERUPTIONS);
        } else { setEruptions(SEED_ERUPTIONS); }
      } catch { setEruptions(SEED_ERUPTIONS); }
      try { const b = await window.storage.get("boosted"); if (b?.value) setBoosted(new Set(JSON.parse(b.value))); } catch {}
      try { const wp = await window.storage.get("winPosts"); if (wp?.value) setWinPosts(JSON.parse(wp.value)); } catch {}
      try { const wb = await window.storage.get("winBoosted"); if (wb?.value) setWinBoosted(new Set(JSON.parse(wb.value))); } catch {}
      try { const sp = await window.storage.get("spotlightIds"); if (sp?.value) setSpotlightIds(JSON.parse(sp.value)); } catch {}
      try {
        const rx = await window.storage.get("reactions");
        if (rx?.value) { const raw = JSON.parse(rx.value); const h = {}; Object.entries(raw).forEach(([id, em]) => { h[id] = {}; Object.entries(em).forEach(([e, arr]) => { h[id][e] = new Set(arr); }); }); setReactions(h); }
      } catch {}
      try {
        const wrx = await window.storage.get("winReactions");
        if (wrx?.value) { const raw = JSON.parse(wrx.value); const h = {}; Object.entries(raw).forEach(([id, em]) => { h[id] = {}; Object.entries(em).forEach(([e, arr]) => { h[id][e] = new Set(arr); }); }); setWinReactions(h); }
      } catch {}
      try { const pf = await window.storage.get("profiles"); if (pf?.value) setProfiles(prev => ({ ...prev, ...JSON.parse(pf.value) })); } catch {}
      try { const cr = await window.storage.get("customRoles"); if (cr?.value) setCustomRoles(JSON.parse(cr.value)); } catch {}
      // rosterEmployees is loaded by the identity/roster effect above (which always
      // runs now — there's no separate offline mode) — not reloaded here.
      try { const av = await window.storage.get("anniversaries"); if (av?.value) setAnniversaries(JSON.parse(av.value)); } catch {}
      try { const bd = await window.storage.get("birthdays"); if (bd?.value) setBirthdays(JSON.parse(bd.value)); } catch {}
      try { const nt = await window.storage.get("notifications"); if (nt?.value) setNotifications(JSON.parse(nt.value)); } catch {}
      try { const al = await window.storage.get("activityLog"); if (al?.value) setActivityLog(JSON.parse(al.value)); } catch {}
      setLoading(false);
    }
    // Re-runs after sign-in (isAuthed flips) so data loads from Supabase (app_kv)
    // once RLS grants access; before that it reads localStorage/seed.
    load();
  }, [isAuthed]);

  // Persist notifications whenever they change — decoupled from the add/mark-read call sites
  // so it fires reliably no matter how the state was updated (even nested inside another
  // updater). Skipped while still loading so it never overwrites storage with the empty
  // initial state before load() has run.
  const notifHydrated = useRef(false);
  useEffect(() => {
    if (loading) return;            // wait until the initial load has populated state
    if (!notifHydrated.current) { notifHydrated.current = true; return; } // skip the loaded snapshot
    persist("notifications", notifications);
  }, [notifications, loading]);

  // Persist the activity log the same way — it's the audit trail, so every entry must survive
  // reloads. addLog only updates state; this effect writes it to storage on every change.
  const logHydrated = useRef(false);
  useEffect(() => {
    if (loading) return;
    if (!logHydrated.current) { logHydrated.current = true; return; }
    persist("activityLog", activityLog);
  }, [activityLog, loading]);

  // Per-user theme: load this person's saved theme once we know who they are. Resets to
  // "default" when a different person signs in, so themes never bleed between accounts.
  useEffect(() => {
    if (!user?.email) return;
    let cancelled = false;
    (async () => {
      try {
        const t = await window.storage.get("theme:" + user.email);
        if (!cancelled) setThemeName(t?.value ? JSON.parse(t.value) : "default");
      } catch {}
    })();
    return () => { cancelled = true; };
  }, [user?.email]);

  const save = async (newEruptions) => { try { await window.storage.set("eruptions", JSON.stringify(newEruptions)); } catch {} };

  const handleAddComment = async (eruptionId, comment) => {
    const eruption = eruptions.find(e => e.id === eruptionId);
    const updated = eruptions.map(e =>
      e.id === eruptionId
        ? { ...e, comments: [...(e.comments || []), comment] }
        : e
    );
    setEruptions(updated);
    await save(updated);
    addNotification({
      type: "comment",
      actor: comment.author,
      honoree: eruption?.honoree,
      eruptionId,
      text: `${comment.author} commented on ${eruption?.honoree}'s nomination`,
      icon: "💬",
    });
    addLog({ type: "victory.comment", actor: comment.author, icon: "💬", label: `${comment.author} commented on ${eruption?.honoree}'s nomination`, detail: `"${comment.text.slice(0, 60)}${comment.text.length > 60 ? "…" : ""}"` });
  };

  const handleDeleteEruptionComment = async (eruptionId, commentId) => {
    const eruption = eruptions.find(e => e.id === eruptionId);
    const updated = eruptions.map(e =>
      e.id === eruptionId
        ? { ...e, comments: (e.comments || []).filter(c => c.id !== commentId) }
        : e
    );
    setEruptions(updated);
    await save(updated);
    addLog({ type: "victory.comment_delete", actor: user?.name, icon: "🗑", label: `${user?.name} deleted a comment on ${eruption?.honoree}'s nomination`, detail: "" });
  };

  const handleEditEruptionComment = async (eruptionId, commentId, newText) => {
    const eruption = eruptions.find(e => e.id === eruptionId);
    const updated = eruptions.map(e =>
      e.id === eruptionId
        ? { ...e, comments: (e.comments || []).map(c => c.id === commentId ? { ...c, text: newText, edited: true } : c) }
        : e
    );
    setEruptions(updated);
    await save(updated);
    addLog({ type: "victory.comment_edit", actor: user?.name, icon: "✏️", label: `${user?.name} edited a comment on ${eruption?.honoree}'s nomination`, detail: "" });
  };

  const handleDeleteWinComment = (postId, commentId) => {
    setWinPosts(prev => {
      const next = prev.map(p =>
        p.id === postId
          ? { ...p, comments: (p.comments || []).filter(c => c.id !== commentId) }
          : p
      );
      persist("winPosts", next);
      return next;
    });
    addLog({ type: "victory.comment_delete", actor: user?.name, icon: "🗑", label: `${user?.name} deleted a comment on a win post`, detail: "" });
  };

  const handleEditWinComment = (postId, commentId, newText) => {
    setWinPosts(prev => {
      const next = prev.map(p =>
        p.id === postId
          ? { ...p, comments: (p.comments || []).map(c => c.id === commentId ? { ...c, text: newText, edited: true } : c) }
          : p
      );
      persist("winPosts", next);
      return next;
    });
    addLog({ type: "victory.comment_edit", actor: user?.name, icon: "✏️", label: `${user?.name} edited a comment on a win post`, detail: "" });
  };

  const handleBoost = async (id) => {
    const eruption = eruptions.find(e => e.id === id);
    const updated = eruptions.map(e => e.id === id ? { ...e, eruptions: e.eruptions + 1 } : e);
    setEruptions(updated);
    const newBoosted = new Set([...boosted, id]);
    setBoosted(newBoosted);
    await save(updated);
    try {
      await window.storage.set("boosted", JSON.stringify([...newBoosted]));
    } catch {}
    addNotification({
      type: "boost",
      actor: user?.name,
      honoree: eruption?.honoree,
      eruptionId: id,
      text: `${user?.name?.split(" ")[0]} erupted on ${eruption?.honoree}'s nomination`,
      icon: "🌋",
    });
    addLog({ type: "victory.boost", actor: user?.name, icon: "🌋", label: `${user?.name} erupted on ${eruption?.honoree}'s nomination`, detail: eruption?.value });
  };

  const handleSubmit = async ({ honoree, nominator, value, story, selectedEmp, attachments }) => {
    // Spine join keys — names render in UI, IDs go to the backend
    const honoreeEmp = selectedEmp || getEmployeeByName(honoree);
    const nominatorEmp = getEmployeeByName(nominator);
    const newEruption = {
      id: `e-${Date.now()}`,
      // UI fields (names)
      honoree,
      nominator,
      // Spine join keys — used for all backend writes (activity_log, HubSpot)
      honoree_id: honoreeEmp?.hubspot_contact_id || null,
      nominator_id: nominatorEmp?.hubspot_contact_id || null,
      // Other fields
      country: honoreeEmp?.country || "PH",
      department: honoreeEmp?.department || "",
      position: honoreeEmp?.position || "",
      value,
      story,
      attachments: attachments || [],
      comments: [],
      status: "pending",
      approvedBy: null,
      rejectedBy: null,
      rejectionNote: "",
      eruptions: 1,
      timestamp: new Date().toISOString(),
      boosted: false,
    };
    const updated = [newEruption, ...eruptions];
    setEruptions(updated);
    setShowModal(false);
    setCelebMsg("");
    setCelebName(honoree);
    setCelebrating(true);
    setHonoreeHighlight(honoree);
    setTimeout(() => setCelebrating(false), 3000);    await save(updated);
    // No feed notification here — nominations are pending until an admin approves.
    // The announcement fires in handleApprove (see below) when it actually goes live.
    addLog({ type: "victory.nomination", actor: nominator, icon: "🔥", label: `${nominator} nominated ${honoree}`, detail: `Core value: ${value}` });
  };

  const filtered = filter === "all"
    ? eruptions.filter(e => e.status === "approved")
    : filter === "ph"
      ? eruptions.filter(e => e.country === "PH" && e.status === "approved")
      : filter === "us"
        ? eruptions.filter(e => e.country === "US" && e.status === "approved")
        : filter === "hq"
          ? eruptions.filter(e => {
              const emp = EMPLOYEES.find(m => m.name === e.honoree);
              return e.status === "approved" && emp?.group === "HQ";
            })
          : filter === "client"
            ? eruptions.filter(e => {
                const emp = EMPLOYEES.find(m => m.name === e.honoree);
                return e.status === "approved" && emp?.group === "Client";
              })
            : eruptions.filter(e => e.value === filter && e.status === "approved");

  // Win posts that pass search (#2) and team filters (#6) — used by the feed and empty state
  const _wq = searchQuery.trim().toLowerCase();
  const feedWinPosts = winPosts.filter(p => {
    // Status gate: approved shows to everyone; the author also sees their own pending /
    // needs-revision posts (with a badge). Legacy posts without a status are treated approved.
    const st = p.status || "approved";
    if (st !== "approved" && p.author !== user?.name) return false;
    if (_wq && !(
      p.author?.toLowerCase().includes(_wq) ||
      p.subject?.toLowerCase().includes(_wq) ||
      p.title?.toLowerCase().includes(_wq) ||
      p.text?.toLowerCase().includes(_wq) ||
      p.milestoneCategory?.toLowerCase().includes(_wq)
    )) return false;
    if (filter === "all") return true;
    const who = p.subject || p.author;
    const emp = EMPLOYEES.find(m => m.name === who);
    if (filter === "ph") return emp?.country === "PH";
    if (filter === "us") return emp?.country === "US";
    if (filter === "hq") return emp?.group === "HQ";
    if (filter === "client") return emp?.group === "Client";
    return false; // core value filters — win posts carry no value
  });

  const sorted = [...filtered]
    .filter(e => {
      if (!searchQuery.trim()) return true;
      const q = searchQuery.toLowerCase();
      return (
        e.honoree?.toLowerCase().includes(q) ||
        e.nominator?.toLowerCase().includes(q) ||
        e.story?.toLowerCase().includes(q) ||
        e.value?.toLowerCase().includes(q) ||
        e.department?.toLowerCase().includes(q)
      );
    })
    .sort((a, b) => new Date(b.timestamp) - new Date(a.timestamp));

  const topEruptor = [...eruptions].sort((a, b) => b.eruptions - a.eruptions)[0];
  const totalEruptions = eruptions.reduce((sum, e) => sum + e.eruptions, 0);

  const FullScreen = ({ children }) => (
    <div style={{ minHeight: "100vh", display: "flex", alignItems: "center", justifyContent: "center",
      background: B.cream, fontFamily: "Poppins, sans-serif", color: "#777", fontSize: 15 }}>
      <div style={{ textAlign: "center" }}><div style={{ fontSize: 40, marginBottom: 8 }}>🌋</div>{children}</div>
    </div>
  );

  // No Supabase session/recovery/onboarding flow in this integration — see the
  // identity effects above. Just three states to show instead of the real app:
  // no identity handoff at all (opened outside the dashboard), roster still
  // loading, or an identity that isn't in the roster yet.
  if (!identity) return <FullScreen>This page only loads from inside the LAVA Automation dashboard — please sign in there first.</FullScreen>;
  if (!rosterLoaded) return <FullScreen>Loading…</FullScreen>;
  if (!user) return <FullScreen>{authNotice || "Signing you in…"}</FullScreen>;

  return (
    <div style={{ minHeight: "100vh", background: T.bg, fontFamily: "Poppins, sans-serif", position: "relative" }}>
      {/* Tiled Lava robot logo background — sits behind all content via zIndex: 0 */}
      <div style={{ position: "fixed", inset: 0, zIndex: 0, pointerEvents: "none" }}>
        <svg xmlns="http://www.w3.org/2000/svg" width="100%" height="100%" style={{ position: "absolute", inset: 0 }}>
          <defs>
            {/* Exact trace of LAVA_Icon (1522×1956 ÷38 → 40×51.5 units):
                antenna ball + stem, outline head with diagonal notch right of stem,
                left-edge gap, bottom channel, two dot eyes */}
            <g id="lava-bot-bg">
              {/* Antenna ball */}
              <circle cx="19.7" cy="4.2" r="3.95" fill="currentColor"/>
              {/* Stem — merges into the top edge band */}
              <rect x="18.4" y="7" width="2.5" height="10.9" fill="currentColor"/>
              {/* Piece 1 — big C: left-top edge, top with notch, right edge, bottom-right */}
              <path fill="currentColor" d="
                M 0.2 21.0
                L 0.2 17.5
                Q 0.2 12.0 5.7 12.0
                L 20.9 12.0
                L 20.9 14.6
                L 22.7 12.0
                L 34.2 12.0
                Q 39.8 12.0 39.8 17.5
                L 39.8 45.7
                Q 39.8 51.2 34.3 51.2
                L 21.2 51.2
                L 21.2 45.4
                L 31.0 45.4
                Q 34.0 45.4 34.0 42.4
                L 34.0 20.9
                Q 34.0 17.9 31.0 17.9
                L 9.1 17.9
                Q 6.1 17.9 6.1 20.9
                L 6.1 21.0
                Z"/>
              {/* Piece 2 — bottom-left L: below the left gap, around bottom-left corner to the channel */}
              <path fill="currentColor" d="
                M 0.2 25.2
                L 0.2 45.7
                Q 0.2 51.2 5.7 51.2
                L 17.0 51.2
                L 17.0 45.4
                L 9.1 45.4
                Q 6.1 45.4 6.1 42.4
                L 6.1 25.2
                Z"/>
              {/* Eyes */}
              <circle cx="13.8" cy="31.0" r="3.3" fill="currentColor"/>
              <circle cx="26.5" cy="31.0" r="3.3" fill="currentColor"/>
            </g>
            <pattern id="lava-bg-pattern" x="0" y="0" width="110" height="122" patternUnits="userSpaceOnUse">
              <use href="#lava-bot-bg" transform="translate(9,9) scale(0.85)" color="rgba(231,56,53,0.05)"/>
              <use href="#lava-bot-bg" transform="translate(64,66) scale(0.85)" color="rgba(231,56,53,0.05)"/>
              <use href="#lava-bot-bg" transform="translate(66,7) scale(0.5)" color="rgba(231,56,53,0.035)"/>
              <use href="#lava-bot-bg" transform="translate(8,70) scale(0.5)" color="rgba(231,56,53,0.035)"/>
            </pattern>
          </defs>
          <rect width="100%" height="100%" fill="url(#lava-bg-pattern)"/>
        </svg>
      </div>
      <GlobalStyles />
      {/* All content sits above the SVG background at zIndex: 1 */}
      <div style={{ position: "relative", zIndex: 1 }}>
      {celebrating && <EruptionParticles />}

      <div style={{ background: `linear-gradient(160deg, ${T.sidebar} 0%, ${T.sidebarDark} 100%)`, padding: "0 32px", boxShadow: "0 4px 32px rgba(0,0,0,0.18)" }}>
        <div style={{ padding: "20px 0 18px" }}>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 16 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
              {/* ── Hamburger menu ── */}
              <div style={{ position: "relative" }}>
                <button onClick={() => { setNavMenuOpen(o => !o); setPickerOpen(false); }} aria-label="Menu"
                  style={{ width: 42, height: 42, borderRadius: 12, border: "1.5px solid rgba(255,255,255,0.2)", background: navMenuOpen ? "rgba(255,255,255,0.18)" : "rgba(255,255,255,0.08)", color: "#fff", fontSize: 17, cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center", transition: "all 0.15s", flexShrink: 0 }}>
                  ☰
                </button>
                {navMenuOpen && (
                  <>
                    {/* click-away backdrop */}
                    <div onClick={() => { setNavMenuOpen(false); setPickerOpen(false); }} style={{ position: "fixed", inset: 0, zIndex: 400 }} />
                    <div style={{ position: "absolute", top: 50, left: 0, zIndex: 401, background: "#fff", borderRadius: 14, width: 250, boxShadow: "0 16px 56px rgba(0,0,0,0.35)", padding: 6, maxHeight: "82vh", overflowY: "auto" }}>

                      {/* Profile row */}
                      <div onClick={() => { setProfileOpen(true); setNavMenuOpen(false); }}
                        style={{ display: "flex", alignItems: "center", gap: 10, padding: "10px 10px", borderRadius: 10, cursor: "pointer" }}
                        onMouseEnter={e => e.currentTarget.style.background = "#f5f0ea"}
                        onMouseLeave={e => e.currentTarget.style.background = "transparent"}
                      >
                        <div style={{ position: "relative", flexShrink: 0 }}>
                          <Avatar name={user.name} size={34} photoUrl={profiles[user.name]?.photo || null} />
                          {profiles[user.name]?.emoji && <span style={{ position: "absolute", bottom: -4, right: -4, fontSize: 11 }}>{profiles[user.name].emoji}</span>}
                        </div>
                        <div style={{ flex: 1, minWidth: 0 }}>
                          <div style={{ fontFamily: "Poppins, sans-serif", fontWeight: 700, fontSize: 13, color: B.dark, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                            {user.name} {getEffectiveRole(user.name) === "super_admin" ? "⭐" : getEffectiveRole(user.name) === "admin" ? "🛡️" : ""}
                          </div>
                          <div style={{ fontFamily: "Poppins, sans-serif", fontSize: 10, color: "#999" }}>View profile settings</div>
                        </div>
                      </div>

                      <div style={{ height: 1, background: "#eee7de", margin: "4px 8px" }} />

                      {/* Theme — expandable */}
                      <div onClick={() => setPickerOpen(o => !o)}
                        style={{ display: "flex", alignItems: "center", gap: 10, padding: "9px 10px", borderRadius: 10, cursor: "pointer" }}
                        onMouseEnter={e => e.currentTarget.style.background = "#f5f0ea"}
                        onMouseLeave={e => e.currentTarget.style.background = "transparent"}
                      >
                        <span style={{ fontSize: 15, width: 20, textAlign: "center" }}>{THEMES[themeName].emoji}</span>
                        <span style={{ flex: 1, fontFamily: "Poppins, sans-serif", fontSize: 13, fontWeight: 600, color: B.dark }}>Theme · {THEMES[themeName].name}</span>
                        <span style={{ fontSize: 9, color: "#bbb" }}>{pickerOpen ? "▴" : "▾"}</span>
                      </div>
                      {pickerOpen && (
                        <div style={{ padding: "2px 6px 6px 12px" }}>
                          {Object.entries(THEMES).map(([key, th]) => (
                            <div key={key}
                              onClick={() => { setThemeName(key); setPickerOpen(false); persistTheme(key); }}
                              style={{ display: "flex", alignItems: "center", gap: 9, padding: "6px 8px", borderRadius: 8, cursor: "pointer", background: themeName === key ? "#f5f0ea" : "transparent" }}
                              onMouseEnter={e => e.currentTarget.style.background = "#f5f0ea"}
                              onMouseLeave={e => e.currentTarget.style.background = themeName === key ? "#f5f0ea" : "transparent"}
                            >
                              <div style={{ width: 24, height: 24, borderRadius: 6, background: th.sidebar, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 12, flexShrink: 0 }}>{th.emoji}</div>
                              <div style={{ flex: 1, fontFamily: "Poppins, sans-serif", fontSize: 12, fontWeight: themeName === key ? 700 : 500, color: B.dark }}>{th.name}</div>
                              {themeName === key && <span style={{ fontSize: 11, color: B.red, fontWeight: 700 }}>✓</span>}
                            </div>
                          ))}
                        </div>
                      )}

                      <div style={{ height: 1, background: "#eee7de", margin: "4px 8px" }} />

                      {/* Menu items */}
                      {[
                        { icon: "📋", label: "Activity",      show: true,                                          action: () => setLogOpen(true) },
                        { icon: "🎂", label: "Anniversaries", show: canApproveUser(user?.name),                    action: () => setAnniversaryOpen(true) },
                        { icon: "🎈", label: "Birthdays",     show: canApproveUser(user?.name),                    action: () => setBirthdayOpen(true) },
                        { icon: "📧", label: "Recap",         show: canApproveUser(user?.name),                    action: () => setRecapOpen(true) },
                        { icon: "📰", label: "Digest",        show: canApproveUser(user?.name),                    action: () => setDigestOpen(true) },
                        { icon: "👥", label: "Roster",        show: canApproveUser(user?.name),                    action: () => setRosterOpen(true) },
                        { icon: "📊", label: "Report",        show: canApproveUser(user?.name),                    action: () => setReportOpen(true) },
                        { icon: "⚙️", label: "Permissions",   show: getEffectiveRole(user?.name) === "super_admin", action: () => setPermissionsOpen(true) },
                      ].filter(m => m.show).map(m => (
                        <div key={m.label} onClick={() => { m.action(); setNavMenuOpen(false); setPickerOpen(false); }}
                          style={{ display: "flex", alignItems: "center", gap: 10, padding: "9px 10px", borderRadius: 10, cursor: "pointer" }}
                          onMouseEnter={e => e.currentTarget.style.background = "#f5f0ea"}
                          onMouseLeave={e => e.currentTarget.style.background = "transparent"}
                        >
                          <span style={{ fontSize: 15, width: 20, textAlign: "center" }}>{m.icon}</span>
                          <span style={{ flex: 1, fontFamily: "Poppins, sans-serif", fontSize: 13, fontWeight: 600, color: B.dark }}>{m.label}</span>
                          {m.badge > 0 && (
                            <span style={{ minWidth: 18, height: 18, padding: "0 5px", borderRadius: 10, background: m.badgeColor, color: "#fff", fontFamily: "Poppins, sans-serif", fontSize: 10, fontWeight: 800, display: "flex", alignItems: "center", justifyContent: "center" }}>{m.badge > 9 ? "9+" : m.badge}</span>
                          )}
                        </div>
                      ))}

                      <div style={{ height: 1, background: "#eee7de", margin: "4px 8px" }} />

                      {/* Logout */}
                      <div onClick={() => { addLog({ type: "victory.logout", actor: user.name, icon: "🚪", label: `${user.name} logged out`, detail: "" }); setNavMenuOpen(false); signOutOfVictoryVolcano(); }}
                        style={{ display: "flex", alignItems: "center", gap: 10, padding: "9px 10px", borderRadius: 10, cursor: "pointer" }}
                        onMouseEnter={e => e.currentTarget.style.background = "#fdeaea"}
                        onMouseLeave={e => e.currentTarget.style.background = "transparent"}
                      >
                        <span style={{ fontSize: 15, width: 20, textAlign: "center" }}>⇄</span>
                        <span style={{ flex: 1, fontFamily: "Poppins, sans-serif", fontSize: 13, fontWeight: 600, color: B.red }}>Log out</span>
                      </div>

                    </div>
                  </>
                )}
              </div>

              {/* Andy asked for the old VolcanoIcon SVG here replaced with the
                  short lavaclip.gif animation (public/lavaclip.gif, native
                  400x225) — only this main-header usage, not the other
                  VolcanoIcon call sites (eruption cards, modal header,
                  empty state), which are unrelated and unchanged. */}
              <img src={`${import.meta.env.BASE_URL}lavaclip.gif`} alt="Victory Volcano" style={{ height: 40, width: "auto", borderRadius: 8, flexShrink: 0 }} />
              <div>
                <div style={{ fontSize: 22, fontWeight: 900, color: "#fff", letterSpacing: "-0.02em", lineHeight: 1, fontFamily: "'Monument Extended', Poppins, sans-serif" }}>
                  Victory Volcano
                </div>
                <div style={{ fontSize: 11, color: "rgba(255,255,255,0.4)", marginTop: 3, fontFamily: "Poppins, sans-serif", letterSpacing: "0.04em", textTransform: "uppercase", fontWeight: 600 }}>
                  Lava Automation · Recognition
                </div>
              </div>
            </div>
            <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
              {/* Notifications — on the dashboard header for every account */}
              <div style={{ position: "relative" }}>
                <button onClick={() => setNotifOpen(true)} aria-label="Notifications" title="Notifications"
                  style={{ width: 44, height: 44, borderRadius: "50%", border: "1.5px solid rgba(255,255,255,0.2)", background: "rgba(255,255,255,0.08)", color: "#fff", fontSize: 18, cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0, transition: "background 0.15s" }}
                  onMouseEnter={e => e.currentTarget.style.background = "rgba(255,255,255,0.18)"}
                  onMouseLeave={e => e.currentTarget.style.background = "rgba(255,255,255,0.08)"}
                >🔔</button>
                {unreadNotifCount > 0 && (
                  <span style={{ position: "absolute", top: -4, right: -4, minWidth: 18, height: 18, padding: "0 4px", borderRadius: 10, background: B.red, color: "#fff", fontFamily: "Poppins, sans-serif", fontSize: 10, fontWeight: 800, display: "flex", alignItems: "center", justifyContent: "center", border: `2px solid ${T.sidebar}` }}>{unreadNotifCount > 9 ? "9+" : unreadNotifCount}</span>
                )}
              </div>
              {/* Approval Queue — beside notifications, for admins/super-admins */}
              {canApproveUser(user?.name) && (
                <div style={{ position: "relative" }}>
                  <button onClick={() => setQueueOpen(true)} aria-label="Approval queue" title="Approval queue"
                    style={{ width: 44, height: 44, borderRadius: "50%", border: "1.5px solid rgba(255,255,255,0.2)", background: "rgba(255,255,255,0.08)", color: "#fff", fontSize: 18, cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0, transition: "background 0.15s" }}
                    onMouseEnter={e => e.currentTarget.style.background = "rgba(255,255,255,0.18)"}
                    onMouseLeave={e => e.currentTarget.style.background = "rgba(255,255,255,0.08)"}
                  >⏳</button>
                  {pendingCount > 0 && (
                    <span style={{ position: "absolute", top: -4, right: -4, minWidth: 18, height: 18, padding: "0 4px", borderRadius: 10, background: "#f59e0b", color: "#fff", fontFamily: "Poppins, sans-serif", fontSize: 10, fontWeight: 800, display: "flex", alignItems: "center", justifyContent: "center", border: `2px solid ${T.sidebar}` }}>{pendingCount > 9 ? "9+" : pendingCount}</span>
                  )}
                </div>
              )}
              <button
                onClick={() => setShareWinOpen(true)}
                className="vv-btn-primary"
                style={{ display: "flex", alignItems: "center", gap: 8, padding: "12px 20px", borderRadius: 24, background: "linear-gradient(135deg, #145365, #1e7a8f)", color: "#fff", border: "1px solid rgba(255,255,255,0.15)", cursor: "pointer", fontFamily: "Poppins, sans-serif", fontWeight: 700, fontSize: 13, boxShadow: "0 4px 16px rgba(20,83,101,0.55)" }}
              >
                <span style={{ fontSize: 16 }}>🎯</span>
                Win · Milestone
              </button>

              <button
                onClick={() => setShowModal(true)}
                className="vv-btn-primary"
                style={{ display: "flex", alignItems: "center", gap: 8, padding: "12px 22px", borderRadius: 24, background: `linear-gradient(135deg, ${B.red}, ${B.redLight})`, color: "#fff", border: "none", cursor: "pointer", fontFamily: "Poppins, sans-serif", fontWeight: 800, fontSize: 14, letterSpacing: "0.01em", boxShadow: `0 4px 20px ${B.red}66` }}
              >
                🌋 Trigger a Volcano
              </button>
            </div>
          </div>

          <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 12, marginTop: 20 }}>
            {[
              { key: "eruptions", label: "Total Sparks",  value: eruptions.length, hint: "View all",     icon: "✨" },
              { key: "boosts",    label: "Volcano Boosts", value: totalEruptions,   hint: "Most boosted", icon: "🌋" },
              { key: "top",       label: "Top this week", value: topEruptor ? topEruptor.honoree.split(" ")[0] : "—", hint: "Leaderboard", icon: "🏆" },
            ].map((s, i) => (
              <button key={s.key} onClick={() => setStatModal(s.key)} className="vv-btn-primary"
                style={{ background: `linear-gradient(135deg, rgba(255,255,255,${i === 0 ? "0.14" : i === 1 ? "0.09" : "0.06"}) 0%, rgba(255,255,255,0.02) 100%)`, borderRadius: 14, padding: "14px 18px", border: `1px solid rgba(255,255,255,${i === 0 ? "0.2" : "0.1"})`, textAlign: "left", cursor: "pointer" }}
              >
                <div style={{ display: "flex", alignItems: "center", gap: 6, marginBottom: 6 }}>
                  <span style={{ fontSize: 14 }}>{s.icon}</span>
                  <span style={{ fontSize: 10, color: "rgba(255,255,255,0.6)", textTransform: "uppercase", letterSpacing: "0.08em", fontFamily: "Poppins, sans-serif", fontWeight: 700 }}>{s.label}</span>
                </div>
                <div style={{ fontSize: 26, fontWeight: 900, color: "#fff", marginBottom: 4, fontFamily: "Poppins, sans-serif", letterSpacing: "-0.02em" }}>{s.value}</div>
                <div style={{ fontSize: 10, color: "rgba(255,255,255,0.75)", fontWeight: 700, letterSpacing: "0.06em", fontFamily: "Poppins, sans-serif" }}>{s.hint} →</div>
              </button>
            ))}
          </div>
        </div>
      </div>

      {celebrating && (
        <div style={{ background: "#f59e0b", padding: "14px 32px", textAlign: "center" }}>
          <div style={{ fontFamily: "Poppins, sans-serif", fontWeight: 800, fontSize: 16, color: "#fff" }}>
            {celebMsg || `🔥 Nomination for ${celebName} submitted! An admin will review it shortly.`}
          </div>
        </div>
      )}

      <div style={{ padding: "24px 32px", maxWidth: 1200, margin: "0 auto" }}>
        <div style={{ display: "flex", gap: 24, alignItems: "flex-start" }}>

          {/* ════ LEFT SIDEBAR ════ */}
          <div style={{ width: 300, flexShrink: 0, display: "flex", flexDirection: "column", gap: 16, position: "sticky", top: 24, maxHeight: "calc(100vh - 48px)", overflowY: "auto", paddingBottom: 8, scrollbarWidth: "none" }}>

            {/* Search */}
            <div style={{ position: "relative" }}>
              <span style={{ position: "absolute", left: 12, top: "50%", transform: "translateY(-50%)", fontSize: 14, pointerEvents: "none" }}>🔍</span>
              <input
                value={searchQuery}
                onChange={e => setSearchQuery(e.target.value)}
                placeholder="Search nominations…"
                style={{ width: "100%", padding: "10px 12px 10px 36px", borderRadius: 12, border: `1.5px solid ${searchQuery ? T.accent : T.border}`, background: T.bgCard, fontFamily: "Poppins, sans-serif", fontSize: 13, color: T.text, outline: "none", boxSizing: "border-box", transition: "border-color 0.15s" }}
              />
              {searchQuery && (
                <button onClick={() => setSearchQuery("")} style={{ position: "absolute", right: 10, top: "50%", transform: "translateY(-50%)", background: "none", border: "none", color: T.textMuted, fontSize: 16, cursor: "pointer", lineHeight: 1 }}>×</button>
              )}
            </div>

            {/* Filter panel */}
            <div style={{ background: T.bgCard, borderRadius: 16, border: `1px solid ${T.border}`, padding: "14px 16px", boxShadow: "0 2px 8px rgba(0,0,0,0.04)" }}>
              <div style={{ fontFamily: "Poppins, sans-serif", fontSize: 11, fontWeight: 700, color: T.textMuted, textTransform: "uppercase", letterSpacing: "0.08em", marginBottom: 10 }}>Filter</div>
              <div style={{ display: "flex", flexDirection: "column", gap: 2 }}>
                {[
                  { key: "all",    label: "All Posts",  icon: "🌋" },
                  { key: "ph",     label: "PH Team",    icon: "🇵🇭" },
                  { key: "us",     label: "US Team",    icon: "🇺🇸" },
                  { key: "hq",     label: "HQ Staff",   icon: "🏢" },
                  { key: "client", label: "VAs",        icon: "🤝" },
                ].map(f => {
                  const active = filter === f.key;
                  const teamColors = { ph: "#9c5a00", us: "#145365", hq: "#7c3aed", client: "#15803d" };
                  const teamBgs   = { ph: "#fff3e0", us: "#e8f4fd", hq: "#f0eaff",  client: "#e8f8f0" };
                  const color = active ? (f.key === "all" ? T.accent : teamColors[f.key] || T.accent) : T.textMuted;
                  const bg = active ? (f.key === "all" ? T.accentBg : teamBgs[f.key] || T.accentBg) : "transparent";
                  return (
                    <button key={f.key} onClick={() => setFilter(f.key)} style={{ display: "flex", alignItems: "center", gap: 10, padding: "8px 12px", borderRadius: 10, border: "none", background: bg, color, fontFamily: "Poppins, sans-serif", fontSize: 13, fontWeight: active ? 700 : 500, cursor: "pointer", transition: "all 0.15s", textAlign: "left", width: "100%" }}
                      onMouseEnter={e => { if (!active) e.currentTarget.style.background = T.bgCardHover; }}
                      onMouseLeave={e => { if (!active) e.currentTarget.style.background = "transparent"; }}
                    ><span style={{ fontSize: 16 }}>{f.icon}</span>{f.label}</button>
                  );
                })}
                <div style={{ height: 1, background: T.border, margin: "6px 0" }} />
                <div style={{ fontFamily: "Poppins, sans-serif", fontSize: 11, fontWeight: 700, color: T.textMuted, textTransform: "uppercase", letterSpacing: "0.07em", padding: "2px 0 4px" }}>Core Value</div>
                {CORE_VALUES.map(v => {
                  const active = filter === v;
                  const vc = { "Collaborative Communication": { c:"#145365", bg:"#e8f4fd" }, "Relentless Customer Success": { c:B.red, bg:"#fdeaea" }, "Courageous Attitude": { c:"#92400e", bg:"#fff3e0" }, "High Integrity": { c:"#15803d", bg:"#e8f8f0" }, "Smart and Capable": { c:"#7c3aed", bg:"#f0eaff" } }[v] || { c:T.accent, bg:T.accentBg };
                  const ve = { "Collaborative Communication":"💬","Relentless Customer Success":"🔥","Courageous Attitude":"💪","High Integrity":"🛡️","Smart and Capable":"🧠" }[v] || "⭐";
                  return (
                    <button key={v} onClick={() => setFilter(active ? "all" : v)} style={{ display: "flex", alignItems: "center", gap: 10, padding: "7px 12px", borderRadius: 10, border: "none", background: active ? vc.bg : "transparent", color: active ? vc.c : T.textMuted, fontFamily: "Poppins, sans-serif", fontSize: 12, fontWeight: active ? 700 : 500, cursor: "pointer", transition: "all 0.15s", textAlign: "left", width: "100%" }}
                      onMouseEnter={e => { if (!active) e.currentTarget.style.background = T.bgCardHover; }}
                      onMouseLeave={e => { if (!active) e.currentTarget.style.background = "transparent"; }}
                    ><span>{ve}</span>{v}</button>
                  );
                })}
              </div>
            </div>

            <TodayInLava eruptions={eruptions} winPosts={winPosts} birthdaysList={birthdays} onViewProfile={(name) => setViewingProfile(name)} />
            <WeeklyLeaderboard eruptions={eruptions} onViewProfile={(name) => setViewingProfile(name)} />

            {/* Nominate card — always shown here (used to hide itself for 7
                days after the signed-in user's last nomination, which read
                as "the button is missing" rather than an intentional nudge
                cooldown; dropped that gate so it's a reliable, permanent
                CTA). Still dismissible for the current session via ✕. */}
            {!nudgeDismissed && (
              <div style={{ background: T.bgCard, borderRadius: 16, border: `1px solid ${T.accentBorder}`, padding: "14px 16px" }}>
                <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 10 }}>
                  <div style={{ width: 36, height: 36, borderRadius: 10, background: T.accentBg, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 18, flexShrink: 0 }}>👋</div>
                  <div style={{ flex: 1 }}>
                    <div style={{ fontFamily: "Poppins, sans-serif", fontWeight: 700, fontSize: 13, color: T.text }}>Nominate someone?</div>
                    <div style={{ fontFamily: "Poppins, sans-serif", fontSize: 11, color: T.textMuted }}>It only takes 2 minutes.</div>
                  </div>
                  <button onClick={() => setNudgeDismissed(true)} style={{ background: "none", border: "none", color: T.textMuted, fontSize: 14, cursor: "pointer" }}>✕</button>
                </div>
                <button onClick={() => setShowModal(true)} style={{ width: "100%", padding: "9px", borderRadius: 10, background: T.accent, color: "#fff", border: "none", fontFamily: "Poppins, sans-serif", fontSize: 13, fontWeight: 700, cursor: "pointer" }}>🔥 Nominate</button>
              </div>
            )}
          </div>

          {/* ════ MAIN FEED ════ */}
          <div style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: 16 }}>

            {searchQuery && (
              <div style={{ display: "flex", alignItems: "center", gap: 8, padding: "10px 14px", background: T.bgCard, borderRadius: 12, border: `1px solid ${T.border}` }}>
                <span style={{ fontSize: 13 }}>🔍</span>
                <span style={{ fontFamily: "Poppins, sans-serif", fontSize: 13, color: T.text }}>
                  {(() => { const total = sorted.length + feedWinPosts.length; return (<><strong>{total}</strong> result{total !== 1 ? "s" : ""} for <strong>"{searchQuery}"</strong></>); })()}
                </span>
                <button onClick={() => setSearchQuery("")} style={{ marginLeft: "auto", background: "none", border: "none", color: T.textMuted, fontSize: 12, cursor: "pointer", fontFamily: "Poppins, sans-serif", fontWeight: 600 }}>Clear ×</button>
              </div>
            )}

            {/* Revision needed banners */}
            {myRevisions.map(e => (
              <div key={e.id} style={{ background: "#fff8e7", borderRadius: 14, border: "1.5px solid #f59e0b55", padding: "14px 18px", display: "flex", alignItems: "center", gap: 14 }}>
                <span style={{ fontSize: 22, flexShrink: 0 }}>🔄</span>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontFamily: "Poppins, sans-serif", fontWeight: 700, fontSize: 14, color: "#92400e" }}>Your nomination for {e.honoree} needs revision</div>
                  {e.rejectionNote && <div style={{ fontFamily: "Poppins, sans-serif", fontSize: 12, color: "#9c5a00", marginTop: 2 }}>"{e.rejectionNote}"</div>}
                </div>
                <button onClick={() => setEditingNominationId(e.id)} style={{ padding: "8px 16px", borderRadius: 10, background: "#f59e0b", color: "#fff", border: "none", fontFamily: "Poppins, sans-serif", fontWeight: 700, fontSize: 12, cursor: "pointer", flexShrink: 0 }}>
                  ✏️ Edit &amp; Resubmit
                </button>
              </div>
            ))}

            {/* Spotlight row */}
            {filter === "all" && (() => {
              const spotlights = eruptions.filter(e => spotlightIds.includes(e.id) && e.status === "approved");
              if (!spotlights.length) return null;
              return (
                <div style={{ background: T.bgCard, borderRadius: 16, border: `1px solid ${T.border}`, overflow: "hidden", boxShadow: "0 2px 8px rgba(0,0,0,0.04)" }}>
                  <div style={{ padding: "12px 18px 10px", display: "flex", alignItems: "center", gap: 8, borderBottom: `1px solid ${T.border}` }}>
                    <span style={{ fontSize: 16 }}>⭐</span>
                    <span style={{ fontFamily: "Poppins, sans-serif", fontWeight: 800, fontSize: 13, color: T.text }}>This Week's Spotlights</span>
                    <span style={{ fontFamily: "Poppins, sans-serif", fontSize: 10, color: T.textMuted, padding: "2px 8px", borderRadius: 10, background: T.bgCardHover, border: `1px solid ${T.border}` }}>Picked by admins</span>
                  </div>
                  <div style={{ display: "flex", gap: 0 }}>
                    {spotlights.map((e, i) => (
                      <div key={e.id} onClick={() => handleNavigate(e.id)} style={{ position: "relative", flex: "1 1 0", minWidth: 0, padding: "14px 16px", cursor: "pointer", borderRight: i < spotlights.length - 1 ? `1px solid ${T.border}` : "none", transition: "background 0.15s", display: "flex", flexDirection: "column", background: T.bgCard }} onMouseEnter={ev => ev.currentTarget.style.background = T.bgCardHover} onMouseLeave={ev => ev.currentTarget.style.background = T.bgCard}>
                        {canApproveUser(user?.name) && (
                          <button onClick={(ev) => { ev.stopPropagation(); setSpotlightIds(prev => { const next = prev.filter(id => id !== e.id); persist("spotlightIds", next); return next; }); }}
                            title="Remove from spotlight" aria-label="Remove from spotlight"
                            style={{ position: "absolute", top: 8, right: 8, width: 22, height: 22, borderRadius: "50%", border: `1px solid ${T.border}`, background: T.bgCard, color: T.textMuted, fontSize: 13, lineHeight: 1, cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 2 }}
                            onMouseEnter={b => { b.currentTarget.style.color = B.red; b.currentTarget.style.borderColor = B.red; }}
                            onMouseLeave={b => { b.currentTarget.style.color = T.textMuted; b.currentTarget.style.borderColor = T.border; }}
                          >×</button>
                        )}
                        <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 8 }}>
                          <Avatar name={e.honoree} size={32} photoUrl={profiles[e.honoree]?.photo || null} />
                          <div style={{ minWidth: 0 }}>
                            <div style={{ fontFamily: "Poppins, sans-serif", fontWeight: 700, fontSize: 12, color: T.text, lineHeight: 1.2, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{e.honoree}</div>
                            <div style={{ fontFamily: "Poppins, sans-serif", fontSize: 10, color: T.textMuted }}>{e.department}</div>
                          </div>
                        </div>
                        <div style={{ fontFamily: "Poppins, sans-serif", fontSize: 11, color: T.textMuted, lineHeight: 1.5, display: "-webkit-box", WebkitLineClamp: 3, WebkitBoxOrient: "vertical", overflow: "hidden", flex: 1, marginBottom: 10 }}>"{e.story}"</div>
                        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 6 }}>
                          <ValueBadge value={e.value} />
                          <span style={{ fontFamily: "Poppins, sans-serif", fontSize: 10, color: T.textMuted, flexShrink: 0 }}>🌋 {e.eruptions}</span>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              );
            })()}

            {loading ? (
              <div style={{ textAlign: "center", padding: "60px 0", color: "#aaa", fontFamily: "Poppins, sans-serif" }}>Loading the volcano wall...</div>
            ) : sorted.length === 0 && feedWinPosts.length === 0 ? (
              <div style={{ textAlign: "center", padding: "60px 0" }}>
                <VolcanoIcon size={48} />
                <div style={{ fontFamily: "Poppins, sans-serif", fontSize: 16, color: "#aaa", marginTop: 12 }}>No eruptions yet for this filter.</div>
              </div>
            ) : (
              <>
                {/* Interleaved feed */}
                {(() => {
                  const allItems = [
                    ...sorted.map(e => ({ _type: "eruption", _ts: new Date(e.timestamp).getTime(), data: e })),
                    ...feedWinPosts.map(p => ({ _type: "win", _ts: new Date(p.timestamp).getTime(), data: p })),
                  ].sort((a, b) => b._ts - a._ts);

                  const result = [];
                  allItems.forEach((item, idx) => {
                    if (idx === 3 && filter === "all") result.push({ _type: "crossdept", _ts: 0, data: null });
                    result.push(item);
                  });

                  return result.map(item => {
                    if (item._type === "crossdept") {
                      return <CrossDeptSpotlight key="crossdept" eruptions={eruptions} currentUserDept={user?.department || ""} onNavigate={handleNavigate} onViewProfile={(name) => setViewingProfile(name)} />;
                    }
                    if (item._type === "win") {
                      const p = item.data;
                      return (
                        <WinPostCard key={p.id} post={p}
                          isAdmin={canApproveUser(user?.name)}
                          onDeleteComment={(commentId) => handleDeleteWinComment(p.id, commentId)}
                          onEditComment={(commentId, newText) => handleEditWinComment(p.id, commentId, newText)}
                          currentUserName={user?.name} currentUserPhoto={profiles[user?.name]?.photo || null}
                          getProfilePhoto={(name) => profiles[name]?.photo || null}
                          onViewProfile={(name) => setViewingProfile(name)}
                          onEdit={(updated) => setWinPosts(prev => { const next = prev.map(w => w.id === updated.id ? updated : w); persist("winPosts", next); return next; })}
                          onDelete={handleDeleteWin}
                          onAddComment={(id, comment) => {
                            setWinPosts(prev => { const next = prev.map(w => w.id === id ? { ...w, comments: [...(w.comments || []), comment] } : w); persist("winPosts", next); return next; });
                            const post = winPosts.find(w => w.id === id);
                            if (post) addNotification({ type: "comment", actor: comment.author, honoree: post.subject || post.author, eruptionId: null, winPostId: id, text: `${comment.author} commented on ${post.subject || post.author}'s ${post.type === "milestone" ? "milestone" : "win post"}`, icon: "💬" });
                          }}
                          alreadyBoosted={winBoosted.has(p.id)}
                          onBoost={(id) => {
                            setWinBoosted(prev => { const next = new Set([...prev, id]); persist("winBoosted", [...next]); return next; });
                            setWinPosts(prev => { const next = prev.map(w => w.id === id ? { ...w, eruptions: (w.eruptions || 0) + 1 } : w); persist("winPosts", next); return next; });
                            addNotification({ type: "boost", actor: user.name, honoree: p.subject || p.author, eruptionId: null, winPostId: id, text: `${user.name} erupted on ${p.subject || p.author}'s ${p.type === "milestone" ? "milestone" : "win post"}`, icon: "🌋" });
                          }}
                          reactions={winReactions[p.id] || {}}
                          onReact={(emoji) => {
                            setWinReactions(prev => {
                              const cur = { ...(prev[p.id] || {}) };
                              const users = new Set(cur[emoji] || []);
                              const wasReacted = users.has(user.name);
                              if (wasReacted) users.delete(user.name); else users.add(user.name);
                              const next = { ...prev, [p.id]: { ...cur, [emoji]: users } };
                              persistWinReactions(next);
                              if (!wasReacted) addNotification({ type: "boost", actor: user.name, honoree: p.subject || p.author, eruptionId: null, winPostId: p.id, text: `${user.name} reacted ${emoji} to ${p.subject || p.author}'s ${p.type === "milestone" ? "milestone" : "win post"}`, icon: emoji });
                              return next;
                            });
                          }}
                        />
                      );
                    }
                    const e = item.data;
                    const eReactions = reactions[e.id] || {};
                    const isHot = e.eruptions >= 30 || (Object.values(eReactions).reduce((s, v) => s + v.size, 0) >= 10);
                    return (
                      <EruptionCard key={e.id} eruption={e}
                        onBoost={handleBoost} alreadyBoosted={boosted.has(e.id)}
                        onAddComment={handleAddComment}
                        onDeleteComment={(commentId) => handleDeleteEruptionComment(e.id, commentId)}
                        onEditComment={(commentId, newText) => handleEditEruptionComment(e.id, commentId, newText)}
                        currentUserName={user?.name || "Anonymous"} currentUserPhoto={profiles[user?.name]?.photo || null}
                        getProfilePhoto={(name) => profiles[name]?.photo || null}
                        highlighted={highlightedId === e.id} autoOpenComments={openCommentId === e.id}
                        onCommentOpened={() => setOpenCommentId(null)}
                        onViewProfile={(name) => setViewingProfile(name)}
                        onCardAction={(type, eruption) => setCardAction({ type, eruption })}
                        reactions={eReactions} onReact={(emoji) => handleReact(e.id, emoji)}
                        currentUserName2={user?.name} isHot={isHot}
                        isSpotlight={spotlightIds.includes(e.id)} isAdmin={canApproveUser(user?.name)}
                        isSuperAdmin={getEffectiveRole(user?.name) === "super_admin"}
                        onToggleSpotlight={() => { setSpotlightIds(prev => { const next = prev.includes(e.id) ? prev.filter(id => id !== e.id) : [...prev, e.id]; persist("spotlightIds", next); return next; }); }}
                        onDelete={handleDelete}
                        nominator_streak={getStreak(e.nominator)}
                      />
                    );
                  });
                })()}
              </>
            )}
          </div>

        </div>
      </div>

      {showModal && <NominateModal onClose={() => setShowModal(false)} onSubmit={handleSubmit} loggedInUser={user} eruptions={eruptions} employees={rosterEmployees} />}

      {/* Edit & Resubmit — opens when nominator clicks the revision banner button */}
      {editingNominationId && (() => {
        const revNom = eruptions.find(e => e.id === editingNominationId);
        if (!revNom) return null;
        return (
          <NominateModal
            onClose={() => setEditingNominationId(null)}
            loggedInUser={user}
            eruptions={eruptions}
            employees={rosterEmployees}
            prefill={{ honoree: revNom.honoree, value: revNom.value, story: revNom.story }}
            onSubmit={async ({ honoree, nominator, value, story, selectedEmp, attachments }) => {
              // Update the existing nomination in-place, reset status to pending
              const updated = eruptions.map(e => e.id === editingNominationId
                ? { ...e, honoree, nominator, value, story, attachments: attachments || [], status: "pending", rejectedBy: null, rejectionNote: "", timestamp: new Date().toISOString() }
                : e
              );
              setEruptions(updated);
              await save(updated);
              addLog({ type: "victory.nomination", actor: user.name, icon: "✏️", label: `${user.name} resubmitted nomination for ${honoree}`, detail: `Revised from needs_revision` });
              addNotification({ type: "nomination", actor: user.name, honoree, eruptionId: editingNominationId, text: `${user.name} resubmitted their nomination for ${honoree}`, icon: "🔄" });
              setEditingNominationId(null);
            }}
          />
        );
      })()}
      {shareWinOpen && (
        <ShareWinModal onClose={() => setShareWinOpen(false)} loggedInUser={user}
          onSubmit={({ title, text, mood, author, type, milestoneCategory, subject, attachments: atts }) => {
            // Win/Milestone posts now go through the approval queue: pending until an admin approves.
            const post = { id: `win-${Date.now()}`, title: title || null, text, mood, author, type: type || "win", milestoneCategory: milestoneCategory || null, subject: subject || null, attachments: atts || [], comments: [], eruptions: 0, timestamp: new Date().toISOString(), reactions: [], status: "pending", approvedBy: null, rejectedBy: null, rejectionNote: "" };
            setWinPosts(prev => { const next = [post, ...prev]; persist("winPosts", next); return next; });
            setShareWinOpen(false);
            // Confirmation banner — no feed/Slack notification until an admin approves.
            setCelebMsg(`🎯 Your ${type === "milestone" ? "milestone" : "win"} post was submitted! An admin will review it shortly.`);
            setCelebrating(true);
            setTimeout(() => setCelebrating(false), 3000);
          }}
        />
      )}
      {honoreeHighlight && <HonoreeHighlight name={honoreeHighlight} onClose={() => setHonoreeHighlight(null)} />}
      {digestOpen && <WeeklyDigestBuilder eruptions={eruptions} profiles={profiles} onClose={() => setDigestOpen(false)} />}
      {rosterOpen && <RosterManager employees={rosterEmployees} onClose={() => setRosterOpen(false)} onSave={(updated) => {
        setRosterEmployees(updated); persist("rosterEmployees", updated);
        // Sync any birthday (MM-DD) / hire date set on the roster into the birthday &
        // anniversary lists so shoutouts and "Today in Lava" reflect them.
        setBirthdays(prev => {
          const map = new Map(prev.map(b => [b.name, b]));
          updated.forEach(e => { if (/^\d{2}-\d{2}$/.test(e.birthday || "")) map.set(e.name, { name: e.name, date: e.birthday }); });
          const next = [...map.values()]; persist("birthdays", next); return next;
        });
        setAnniversaries(prev => {
          const map = new Map(prev.map(a => [a.name, a]));
          updated.forEach(e => { if (/^\d{4}-\d{2}-\d{2}$/.test(e.hireDate || "")) map.set(e.name, { name: e.name, startDate: e.hireDate, years: new Date().getFullYear() - new Date(e.hireDate + "T00:00:00").getFullYear() }); });
          const next = [...map.values()]; persist("anniversaries", next); return next;
        });
      }} />}
      {reportOpen && <ParticipationReport eruptions={eruptions} onClose={() => setReportOpen(false)} />}
      {statModal && <StatModal type={statModal} eruptions={eruptions} boosted={boosted} onClose={() => setStatModal(null)} />}
      {notifOpen && (
        <NotificationCenter notifications={visibleNotifications} user={user} onClose={() => setNotifOpen(false)}
          onMarkAllRead={() => setNotifications(prev => prev.map(n => ({ ...n, read: true })))}
          onMarkRead={(id) => setNotifications(prev => prev.map(n => n.id === id ? { ...n, read: true } : n))}
          onNavigate={handleNavigate}
          onNavigateWinPost={handleNavigateWinPost}
        />
      )}
      {logOpen && <ActivityLog log={activityLog} onClose={() => setLogOpen(false)} />}
      {anniversaryOpen && canApproveUser(user?.name) && (
        <AnniversaryManager
          anniversaries={anniversaries}
          onSave={(updated) => { setAnniversaries(updated); persist("anniversaries", updated); }}
          onClose={() => setAnniversaryOpen(false)}
          onTriggerShoutout={handleAnniversaryShoutout}
          eruptions={eruptions}
          profiles={profiles}
        />
      )}
      {birthdayOpen && canApproveUser(user?.name) && (
        <BirthdayManager
          birthdays={birthdays}
          onSave={(updated) => { setBirthdays(updated); persist("birthdays", updated); }}
          onClose={() => setBirthdayOpen(false)}
          onTriggerShoutout={handleBirthdayShoutout}
          eruptions={eruptions}
        />
      )}
      {recapOpen && canApproveUser(user?.name) && (
        <MonthlyRecapPanel
          eruptions={eruptions}
          profiles={profiles}
          anniversaries={anniversaries}
          onClose={() => setRecapOpen(false)}
        />
      )}
      {queueOpen && canApproveUser(user?.name) && (
        <ApprovalQueue
          eruptions={eruptions}
          winPosts={winPosts}
          currentUser={user}
          onApprove={handleApprove}
          onReject={handleReject}
          onDelete={handleDelete}
          onApproveWin={handleApproveWin}
          onRejectWin={handleRejectWin}
          onDeleteWin={handleDeleteWin}
          onClose={() => setQueueOpen(false)}
          getEffectiveRole={getEffectiveRole}
          profiles={profiles}
        />
      )}
      {profileOpen && (
        <ProfileSettings
          user={user}
          profile={profiles[user.name] || {}}
          role={getEffectiveRole(user.name)}
          onSave={(p) => { setProfiles(prev => { const next = { ...prev, [user.name]: { ...(prev[user.name] || {}), ...p } }; persist("profiles", next); return next; }); }}
          onSaveTeam={async ({ country, group }) => {
            // updateMyTeam() is a stub in this integration (resolves null) — self-service
            // team edit isn't wired up for v1 (see data/repositories.ts), so this is
            // currently a graceful no-op left in place for when it is.
            try {
              const updated = await updateMyTeam({ country, group });
              if (updated) {
                setUser(u => ({ ...u, country: updated.country, group: updated.group, position: updated.position }));
                EMPLOYEES = EMPLOYEES.map(e => e.name === updated.name ? { ...e, country: updated.country, group: updated.group, position: updated.position } : e);
                setRosterEmployees(prev => prev.map(e => e.name === updated.name ? { ...e, country: updated.country, group: updated.group, position: updated.position } : e));
                setRosterVersion(v => v + 1);
              }
            } catch (err) { console.error("update team failed", err); }
          }}
          onClose={() => setProfileOpen(false)}
          onLogout={() => { addLog({ type: "victory.logout", actor: user.name, icon: "🚪", label: `${user.name} logged out`, detail: "" }); setProfileOpen(false); signOutOfVictoryVolcano(); }}
          themeName={themeName}
          setThemeName={(name) => { setThemeName(name); persistTheme(name); }}
        />
      )}
      {permissionsOpen && getEffectiveRole(user?.name) === "super_admin" && (
        <PermissionsManager
          currentUser={user}
          customRoles={customRoles}
          onUpdateRole={(name, role) => {
            setCustomRoles(prev => { const next = { ...prev, [name]: role }; persist("customRoles", next); return next; });
            addLog({ type: "victory.permission", actor: user.name, icon: "⚙️", label: `${user.name} changed ${name}'s role to ${role}`, detail: "" });
          }}
          onResetRole={(name) => {
            setCustomRoles(prev => { const next = { ...prev }; delete next[name]; persist("customRoles", next); return next; });
            addLog({ type: "victory.permission", actor: user.name, icon: "⚙️", label: `${user.name} reset ${name}'s role to default`, detail: "" });
          }}
          onClose={() => setPermissionsOpen(false)}
          getEffectiveRole={getEffectiveRole}
        />
      )}
      {cardAction && (
        <CardActionModal
          type={cardAction.type}
          eruption={cardAction.eruption}
          currentUser={user}
          onClose={() => setCardAction(null)}
          onSubmit={(type, payload) => {
            setCardAction(null);
            addLog({ type: type === "report" ? "report" : type === "message" ? "anon_message" : "suggestion", actor: "Anonymous", icon: type === "report" ? "🚩" : type === "message" ? "💬" : "💡", label: type === "report" ? `Anonymous report on ${cardAction.eruption?.honoree}'s nomination` : type === "message" ? "Anonymous message to PH Director" : "New suggestion submitted", detail: payload.text?.slice(0, 80) || "" });
            // Push the full message as a notification — visible only to leadership (there is no
            // separate inbox yet). The sender is never attached, so anonymity is preserved.
            const msgText = payload.text?.trim() || "";
            const cat = payload.category ? ` · ${payload.category}` : "";
            addNotification({
              type: type === "report" ? "report" : type === "message" ? "message" : "suggestion",
              actor: "Anonymous", honoree: "", eruptionId: null, audience: "leadership",
              icon: type === "report" ? "🚩" : type === "message" ? "💬" : "💡",
              text: type === "report"
                ? `Anonymous report on ${cardAction.eruption?.honoree}'s nomination${cat}${msgText ? `: "${msgText}"` : ""}`
                : type === "message"
                  ? `Anonymous message to the PH Director${cat}: "${msgText}"`
                  : `New suggestion${cat}: "${msgText}"`,
            });
          }}
        />
      )}
      {viewingProfile && (
        <MemberProfile
          name={viewingProfile}
          eruptions={eruptions}
          profiles={profiles}
          currentUserName={user?.name}
          onClose={() => setViewingProfile(null)}
          onViewProfile={(name) => setViewingProfile(name)}
          onNavigate={(id, comments) => { setViewingProfile(null); handleNavigate(id, comments); }}
          onEditProfile={() => { setViewingProfile(null); setProfileOpen(true); }}
        />
      )}
      <ToastStack toasts={toasts} />
      </div>{/* end zIndex:1 content wrapper */}
    </div>
  );
}
