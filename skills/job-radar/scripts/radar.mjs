#!/usr/bin/env node
// Job Radar: the deterministic half of the job-radar OpenClaw skill.
// It talks to the public techjobs.vn REST API, remembers which jobs you have
// already seen, and keeps your search profile and mutes on disk. The agent
// does the judging and the writing; this script never sends anything anywhere.
//
// State lives in $JOB_RADAR_HOME (default ~/.openclaw/job-radar):
//   profile.json  what to look for and what to skip
//   seen.json     job ids already sent to you, with the date
//   digest.json   the last numbered digest, so "show 2" knows which job 2 is

import { readFile, writeFile, mkdir, rename } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const API = process.env.TECHJOBS_API_BASE || "https://techjobs.vn/api/v1";
const HOME = process.env.JOB_RADAR_HOME || join(homedir(), ".openclaw", "job-radar");
const SEEN_TTL_DAYS = 60;
const CITIES = ["hcm", "hanoi", "remote", "da-nang", "hai-phong", "binh-duong", "bac-ninh", "remote-vn", "remote-global"];
const SENIORITIES = ["intern", "junior", "mid", "senior", "lead"];

export const DEFAULT_PROFILE = {
  queries: ["backend"],
  skills: [],
  cities: ["hcm"],
  seniority: [],
  posted_within_days: 3,
  max_per_digest: 8,
  mute_companies: [],
  mute_words: [],
};

// ---------- pure helpers (tested) ----------

const norm = (s) => String(s ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();

export function validateProfile(p) {
  const errors = [];
  const out = { ...DEFAULT_PROFILE, ...p };
  for (const k of ["queries", "skills", "cities", "seniority", "mute_companies", "mute_words"]) {
    if (!Array.isArray(out[k])) errors.push(`${k} must be a list`);
    else out[k] = [...new Set(out[k].map((x) => String(x).trim()).filter(Boolean))];
  }
  if (!errors.length) {
    if (!out.queries.length) errors.push("queries needs at least one search phrase");
    const badCity = out.cities.filter((c) => !CITIES.includes(c));
    if (badCity.length) errors.push(`unknown city ${badCity.join(", ")}; use one of ${CITIES.join(", ")}`);
    const badSen = out.seniority.filter((s) => !SENIORITIES.includes(s));
    if (badSen.length) errors.push(`unknown seniority ${badSen.join(", ")}; use any of ${SENIORITIES.join(", ")}`);
    out.skills = out.skills.map(norm);
  }
  for (const k of ["posted_within_days", "max_per_digest"]) {
    const n = Number(out[k]);
    if (!Number.isInteger(n) || n < 1 || n > 30) errors.push(`${k} must be a whole number from 1 to 30`);
    else out[k] = n;
  }
  return { profile: out, errors };
}

export function mergeJobs(lists) {
  const byId = new Map();
  for (const list of lists) for (const j of list) if (j && j.id != null && !byId.has(j.id)) byId.set(j.id, j);
  return [...byId.values()];
}

export function isMuted(job, profile) {
  const company = norm(job.company);
  const slug = norm(job.company_slug);
  if (profile.mute_companies.some((m) => { const x = norm(m); return x && (x === slug || x === company); })) return "company";
  const title = norm(job.title);
  if (profile.mute_words.some((w) => { const x = norm(w); return x && title.includes(x); })) return "word";
  return null;
}

export function scoreJob(job, profile) {
  const jobSkills = (job.skills || []).map(norm);
  const matched = profile.skills.filter((s) => jobSkills.includes(s));
  let score = matched.length * 2;
  if (profile.seniority.length && job.seniority) score += profile.seniority.includes(job.seniority) ? 3 : -3;
  if (job.salary) score += 1;
  if (job.referral_available) score += 1;
  return { score, skills_matched: matched };
}

export function pickNew(jobs, profile, seen, now = Date.now()) {
  const fresh = [];
  const skipped = { seen: 0, muted_company: 0, muted_word: 0 };
  for (const job of jobs) {
    if (seen[job.id]) { skipped.seen++; continue; }
    const m = isMuted(job, profile);
    if (m) { skipped[`muted_${m}`]++; continue; }
    fresh.push({ ...job, ...scoreJob(job, profile) });
  }
  fresh.sort((a, b) => b.score - a.score || Date.parse(b.posted_at || 0) - Date.parse(a.posted_at || 0));
  const picked = fresh.slice(0, profile.max_per_digest).map((j, i) => ({ n: i + 1, ...j }));
  return { picked, more_waiting: Math.max(0, fresh.length - picked.length), skipped, checked_at: new Date(now).toISOString() };
}

export function pruneSeen(seen, now = Date.now()) {
  const cutoff = now - SEEN_TTL_DAYS * 86400e3;
  return Object.fromEntries(Object.entries(seen).filter(([, d]) => Date.parse(d) >= cutoff));
}

// ---------- io ----------

async function readJson(name, fallback) {
  try { return JSON.parse(await readFile(join(HOME, name), "utf8")); } catch (e) { if (e.code === "ENOENT") return fallback; throw e; }
}
async function writeJson(name, data) {
  await mkdir(HOME, { recursive: true });
  const tmp = join(HOME, `.${name}.tmp`);
  await writeFile(tmp, JSON.stringify(data, null, 2) + "\n");
  await rename(tmp, join(HOME, name)); // atomic: a crash never leaves half a file
}

async function api(path, params = {}) {
  const url = new URL(API + path);
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== "") url.searchParams.set(k, v);
  const headers = { "user-agent": "openclaw-job-radar/0.1", accept: "application/json" };
  if (process.env.TECHJOBS_API_KEY) headers.authorization = `Bearer ${process.env.TECHJOBS_API_KEY}`;
  for (let attempt = 1; ; attempt++) {
    let res;
    try {
      res = await fetch(url, { headers, signal: AbortSignal.timeout(20000) });
    } catch (e) {
      if (attempt < 3) { await sleep(1500 * attempt); continue; }
      throw new Error(`could not reach techjobs.vn (${e.cause?.code || e.message}) for ${url.pathname}`);
    }
    const body = await res.json().catch(() => ({}));
    if (res.ok) return body;
    if ((res.status === 429 || res.status >= 500) && attempt < 3) { await sleep(1500 * attempt); continue; }
    throw new Error(`techjobs.vn ${res.status}: ${body.error || res.statusText} (${url.pathname}${url.search})`);
  }
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function loadProfile() {
  const { profile, errors } = validateProfile(await readJson("profile.json", DEFAULT_PROFILE));
  if (errors.length) throw new Error(`profile.json: ${errors.join("; ")}`);
  return profile;
}

async function fetchAll(profile) {
  const lists = [];
  const cities = profile.cities.length ? profile.cities : [undefined];
  for (const q of profile.queries) for (const city of cities) {
    for (let page = 1; page <= 3; page++) {
      const r = await api("/jobs", {
        q, city, page, limit: 10, response_format: "detailed",
        seniority: profile.seniority.join(","),
        posted_within_days: profile.posted_within_days,
      });
      lists.push(r.jobs || []);
      if ((r.jobs || []).length < 10) break;
      await sleep(300);
    }
    await sleep(300);
  }
  return mergeJobs(lists);
}

// ---------- commands ----------

const commands = {
  async profile(args) {
    if (args[0] === "set") {
      let patch;
      try { patch = JSON.parse(args.slice(1).join(" ")); } catch { throw new Error('profile set needs JSON, e.g. profile set {"queries":["golang"],"cities":["hcm"]}'); }
      const current = await readJson("profile.json", DEFAULT_PROFILE);
      const { profile, errors } = validateProfile({ ...current, ...patch });
      if (errors.length) throw new Error(errors.join("; "));
      await writeJson("profile.json", profile);
      return { saved: profile };
    }
    return { profile: await loadProfile(), home: HOME };
  },

  async mute([kind, ...rest]) { return toggleMute(kind, rest.join(" "), true); },
  async unmute([kind, ...rest]) { return toggleMute(kind, rest.join(" "), false); },

  // Find new jobs and number them. Does NOT mark them seen: run `commit`
  // after the digest has been delivered, so a failed run resends next time.
  async scan() {
    const profile = await loadProfile();
    const seen = await readJson("seen.json", {});
    const jobs = await fetchAll(profile);
    const result = pickNew(jobs, profile, seen);
    await writeJson("digest.json", { ...result, committed: false });
    return { found: jobs.length, ...result };
  },

  async commit() {
    const digest = await readJson("digest.json", null);
    if (!digest) throw new Error("nothing to commit: run scan first");
    if (digest.committed) return { already_committed: true, jobs: digest.picked.length };
    const seen = pruneSeen(await readJson("seen.json", {}));
    const today = new Date().toISOString();
    for (const j of digest.picked) seen[j.id] = today;
    await writeJson("seen.json", seen);
    await writeJson("digest.json", { ...digest, committed: true });
    return { marked_seen: digest.picked.length, seen_total: Object.keys(seen).length };
  },

  async show([n]) {
    const digest = await readJson("digest.json", null);
    const item = digest?.picked.find((j) => String(j.n) === String(n));
    if (!item) throw new Error(`no job ${n} in the last digest (it has ${digest?.picked.length ?? 0})`);
    const detail = await api(`/jobs/${item.id}`);
    return { n: item.n, ...detail };
  },

  async digest() {
    return (await readJson("digest.json", null)) ?? { picked: [], note: "no digest yet: run scan" };
  },
};

async function toggleMute(kind, value, on) {
  const key = { company: "mute_companies", word: "mute_words" }[kind];
  if (!key || !value) throw new Error(`usage: ${on ? "mute" : "unmute"} company <name or slug> | ${on ? "mute" : "unmute"} word <text>`);
  const profile = await loadProfile();
  const list = profile[key].filter((x) => norm(x) !== norm(value));
  if (on) list.push(value);
  await writeJson("profile.json", { ...profile, [key]: list });
  return { [key]: list };
}

async function main() {
  const [cmd, ...args] = process.argv.slice(2);
  if (!commands[cmd]) {
    console.error("usage: radar.mjs profile [set <json>] | scan | commit | show <n> | digest | mute|unmute company|word <value>");
    process.exit(2);
  }
  try {
    console.log(JSON.stringify(await commands[cmd](args), null, 2));
  } catch (e) {
    console.log(JSON.stringify({ error: e.message }));
    process.exit(1);
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] || "").href) main();
