# 📡 Job Radar for OpenClaw

An OpenClaw skill that watches the Vietnamese tech job market for you. Every morning it checks [techjobs.vn](https://techjobs.vn) for jobs that match your search, drops the ones you've already seen or muted, ranks the rest and sends you a short digest on Telegram. Reply with a number to read a job, or tell it to mute a company or widen the search, and it remembers.

Built for the [DEV OpenClaw Challenge: Round 2](https://dev.to/challenges/openclaw-2026-12-16).

![Job Radar demo: daily digest on Telegram, details for job 2, mute a company, widen the search, next run shows only what's new](docs/job-radar-demo.gif)

Full video (38 s): [docs/job-radar-demo.mp4](docs/job-radar-demo.mp4)

## How it works

```
OpenClaw automation (08:00 daily)
  └─ agent turn with the job-radar skill
       ├─ node radar.mjs scan     → techjobs.vn REST API, dedupe against seen.json, drop mutes, rank
       ├─ agent writes the digest → delivered to your Telegram chat
       └─ node radar.mjs commit   → only now are the jobs marked seen
You reply "2" / "mute Zalo" / "thêm Hà Nội"
  └─ agent runs show / mute / profile set, and answers in the same chat
```

The split is on purpose: the script does what must be exact (API calls, which jobs you've already been sent, your mutes), and the model does what needs judgement (is this a good fit, how to say it in two lines). Jobs are marked seen only after the digest goes out, so a failed run resends instead of losing jobs. State is three small JSON files in `~/.openclaw/job-radar/`, written atomically.

## Setup

Needs Node.js 24+ and OpenClaw.

1. Install OpenClaw and finish onboarding (any model works):
   ```bash
   npx openclaw@latest
   ```
2. Install the skill:
   ```bash
   openclaw skills install git:https://github.com/zohuyhieuzo03/openclaw-job-radar --as job-radar --global
   openclaw skills info job-radar   # should say ✓ Ready
   ```
3. Connect Telegram: create a bot with @BotFather, then
   ```bash
   openclaw channels add --channel telegram --token <bot-token>
   ```
   Message your bot once and approve the pairing: `openclaw pairing list telegram`, then `openclaw pairing approve telegram <CODE>`.
4. Tell the bot what you're looking for, starting with `$job-radar` so it uses the skill rather than its own notes, e.g. `$job-radar Mình tìm việc backend Golang, senior hoặc mid, ở HCM hoặc remote trong VN. Skill chính: Golang, PostgreSQL, Kubernetes.` It saves your profile.
5. Schedule the morning digest (your Telegram chat id is in `openclaw logs --follow`, or ask the bot `/whoami`):
   ```bash
   openclaw automations create "0 8 * * *" \
     '$job-radar Run the daily digest. Write it in Vietnamese.' \
     --name "Job Radar" --tz "Asia/Ho_Chi_Minh" \
     --session isolated --announce --channel telegram --to "<your-chat-id>"
   ```
   Try it now with `openclaw automations run <job-id> --wait`. Replies like `2` or `mute Zalo` work in the same chat.

Tested with OpenClaw 2026.12.13 and Claude Sonnet 5.5 (through the Claude Code CLI login).

## Script commands

`node scripts/radar.mjs <command>`: `profile`, `profile set '<json>'`, `scan`, `commit`, `show <n>`, `digest`, `mute|unmute company|word <value>`. Set `JOB_RADAR_HOME` to keep state somewhere else, and `TECHJOBS_API_KEY` (optional) for signed-in limits.

## Tests

```bash
npm test
```

## Disclosure

I built and run techjobs.vn, the job index this skill reads from; its public API needs no key. The skill, script and tests in this repo were written for this challenge, with help from an AI coding assistant.

MIT licensed.
