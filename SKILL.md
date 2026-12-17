---
name: job-radar
description: Watch techjobs.vn for new tech jobs in Vietnam that fit the user's search, send a short ranked digest, and remember what they already saw, muted or want more of. Use whenever the user talks about their own job search - tells you what roles, skills, cities or level they are looking for (save it with this skill, not in memory files), asks whether there are new jobs, replies to a digest with a number or 'mute X' - and for the daily job digest automation.
user-invocable: true
metadata: { "openclaw": { "emoji": "📡", "homepage": "https://github.com/zohuyhieuzo03/openclaw-job-radar", "requires": { "bins": ["node"] } } }
---

# Job Radar

You keep an eye on the job market for the user so they don't have to refresh job boards over the holidays. The data comes from techjobs.vn, which indexes open tech jobs from Vietnamese companies' own career pages every hour. A small script does the fetching and remembering; you do the judging and the writing.

## The script

Run it with `node`, from this skill's folder: `scripts/radar.mjs` (after `openclaw skills install ... --global`: `~/.openclaw/skills/job-radar/scripts/radar.mjs`). Every command prints JSON. If the JSON has an `error`, tell the user that sentence and stop; don't guess results.

| Command | What it does |
|---|---|
| `profile` | Show the saved search profile |
| `profile set '<json>'` | Change fields of the profile, e.g. `{"queries":["golang","backend"],"cities":["hcm","remote-vn"]}` |
| `scan` | Fetch jobs posted in the last `posted_within_days` days, drop ones already sent or muted, rank them, number them 1..N and save that as the current digest. Doesn't mark anything as seen |
| `commit` | Mark the current digest's jobs as seen. Run it only after the digest has been sent |
| `show <n>` | Full details of job `n` from the current digest |
| `digest` | The current digest again |
| `mute company <name>` / `mute word <text>` | Never show this company, or titles containing this text, again (`unmute` undoes it) |

Profile fields: `queries` (search phrases), `skills` (used for ranking), `cities` (any of hcm, hanoi, da-nang, hai-phong, binh-duong, bac-ninh, remote, remote-vn, remote-global), `seniority` (any of intern, junior, mid, senior, lead; empty means any), `posted_within_days` (1–30), `max_per_digest` (1–30), `mute_companies`, `mute_words`.

## First run: set up the profile

If `profile` still shows the default (`queries: ["backend"]`, no skills), ask the user, in one message, what roles they look for, their main skills, which cities or remote, and their level. Save the answer with `profile set`. Don't invent values they didn't give.

## The daily digest

When the automation fires, or the user asks "có job mới không?" / "any new jobs?":

1. Run `scan`.
2. If `picked` is empty, send one line saying nothing new matched today, with how many jobs were checked (`found`), then run `commit` and stop.
3. Otherwise write the digest. For each job, in `n` order, one or two lines:
   - `n. Title — Company (city, seniority)` and the techjobs.vn `url`.
   - Why it fits, in a few words, from `skills_matched`, the seniority and the title. Say plainly when a job is a weaker match. Mention salary only when the job has one, and "có người refer" when `referral_available` is true.
4. End with `more_waiting` if it isn't 0, and one line on what they can reply: a number for details, "mute <company>", or a change to the search.
5. Write in the language the user writes to you in (Vietnamese if unsure). Keep it short enough to read on a phone. Never make up a salary, a company detail or a job that isn't in the JSON.
6. After the digest is sent, run `commit`.

## Replies to a digest

- A number ("2", "job 2", "xem số 2"): run `show 2` and summarise the job: what the role does, must-have skills, level, salary if any, how long it has been posted, the link. Point out a skill from the profile that is missing from the job, if any.
- "mute Zalo", "đừng gửi job của X nữa": run `mute company X` and confirm in one line. "Bỏ mấy job intern": `mute word intern`.
- "Thêm Hà Nội", "tìm cả devops", "chỉ senior thôi": read `profile`, change only what they asked with `profile set`, confirm the new search in one line. The next `scan` uses it.

## Limits

- Read-only on techjobs.vn: you never apply, message a company or ask for a referral on the user's behalf. Point them to the link instead.
- Without a `TECHJOBS_API_KEY` the API returns up to 10 jobs per page and 3 pages per search, which is plenty for a daily digest.
