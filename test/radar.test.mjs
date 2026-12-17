import { test } from "node:test";
import assert from "node:assert/strict";
import { validateProfile, mergeJobs, isMuted, scoreJob, pickNew, pruneSeen } from "../skills/job-radar/scripts/radar.mjs";

const profile = validateProfile({
  queries: ["golang"], skills: ["Golang", "Kubernetes"], cities: ["hcm"], seniority: ["senior"],
  mute_companies: ["Zalo"], mute_words: ["intern"], max_per_digest: 2,
}).profile;

const job = (id, extra = {}) => ({ id, title: `Job ${id}`, company: "Acme", company_slug: "acme", posted_at: "2026-12-16T00:00:00Z", ...extra });

test("validateProfile rejects unknown cities and empty queries", () => {
  assert.match(validateProfile({ cities: ["saigon"] }).errors.join(), /unknown city saigon/);
  assert.match(validateProfile({ queries: [] }).errors.join(), /at least one/);
  assert.deepEqual(validateProfile({}).errors, []);
});

test("mergeJobs keeps the first copy of each id", () => {
  assert.deepEqual(mergeJobs([[job(1), job(2)], [job(2, { title: "dup" }), job(3)]]).map((j) => j.id), [1, 2, 3]);
});

test("isMuted matches company name or slug and title words, ignoring accents and case", () => {
  assert.equal(isMuted(job(1, { company: "ZALO", company_slug: "zalo" }), profile), "company");
  assert.equal(isMuted(job(2, { title: "Backend INTERN" }), profile), "word");
  assert.equal(isMuted(job(3), profile), null);
});

test("scoreJob rewards matching skills and seniority", () => {
  const good = scoreJob(job(1, { skills: ["golang", "kubernetes"], seniority: "senior" }), profile);
  const bad = scoreJob(job(2, { skills: ["php"], seniority: "junior" }), profile);
  assert.deepEqual(good.skills_matched, ["golang", "kubernetes"]);
  assert.ok(good.score > bad.score);
});

test("pickNew skips seen and muted jobs, ranks, numbers and caps the digest", () => {
  const jobs = [
    job(1, { skills: ["golang"] }),
    job(2, { skills: ["golang", "kubernetes"], seniority: "senior" }),
    job(3, { company: "Zalo" }),
    job(4),
    job(5, { skills: ["golang"] }),
  ];
  const r = pickNew(jobs, profile, { 5: "2026-12-16T00:00:00Z" });
  assert.deepEqual(r.picked.map((j) => [j.n, j.id]), [[1, 2], [2, 1]]);
  assert.equal(r.more_waiting, 1);
  assert.deepEqual(r.skipped, { seen: 1, muted_company: 1, muted_word: 0 });
});

test("pruneSeen forgets ids older than 60 days", () => {
  const now = Date.parse("2026-12-17T00:00:00Z");
  assert.deepEqual(Object.keys(pruneSeen({ 1: "2026-12-01T00:00:00Z", 2: "2026-09-01T00:00:00Z" }, now)), ["1"]);
});
