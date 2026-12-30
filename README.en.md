[Español](README.md) | **English**

# 🧹 CleanCave

**Fair splitting and rotation of household chores for couples.**

CleanCave automatically distributes the household chores every week, rotating who does what so the load stays even. If someone does not finish their share, the pending chores carry over to the next week **without rotating**: whoever did not deliver pays the consequence.

## Features

- **Automatic weekly rotation**: the app generates the chore list every Sunday. Each chore goes to whoever has gone longest without doing it.
- **Carry-over of pending chores**: unfinished chores go to the same person the following week, marked as "Overdue".
- **Chore swaps**: offer one of your chores in exchange for one of your partner's, with a message and confirmation.
- **Push notifications**: when the whole week is completed and when a swap is received or answered. Via OneSignal.
- **Statistics with charts**: overall completion, member-versus-member, most and least completed chores.
- **History**: browse previous weeks with details of completed and pending chores, swaps and manual entries.
- **Profile with photo**: change your password, save a recovery email, upload an avatar.
- **Password recovery**: by email with a temporary link.
- **Installable PWA**: works as an app on your phone (Android / iOS).
- **Responsive**: mobile-first design with a top bar and scrollable tabs.

## Stack

| Layer | Technology |
|------|-----------|
| Backend | Node.js + Express |
| Frontend | Vanilla HTML + CSS + JS (no frameworks) |
| Data | JSON file (`db/data.json`) |
| Sessions | express-session |
| Push notifications | OneSignal |
| Email | nodemailer (SMTP) |
| Hosting | Fly.io |
| CI/CD | GitHub Actions |

## Requirements

- Node.js 18 or newer

## Local install and usage

```bash
cd cleancave
npm install
npm run seed    # creates the "Cueva" household with Delfina, Martín and 23 chores
npm start       # http://localhost:3000
```

Users: `delfina` / `martin`, password `cambiar123` for both.

### Tests

```bash
npm test        # 88+ tests with > 90% coverage
```

## Deploying to Fly.io

```bash
fly launch --no-deploy
fly volumes create cleancave_data --region iad --size 1
fly secrets set SESSION_SECRET=<uuid>
fly secrets set ONESIGNAL_APP_ID=<your-app-id>
fly secrets set ONESIGNAL_API_KEY=<your-api-key>
fly secrets set APP_URL=https://your-app.fly.dev
fly deploy
```

## Email configuration

Copy `.env.example` to `.env` and fill in the SMTP credentials. Without them, recovery links are printed to the server console.

## Project structure

```
cleancave/
├── server.js                 # Express server (API + static)
├── db/
│   ├── jsondb.js             # JSON file persistence
│   ├── frequencies.js        # Frequency settings
│   ├── rotation.js           # Splitting and rotation algorithm
│   ├── stats.js              # Statistics calculation
│   ├── push.js               # OneSignal integration
│   ├── mailer.js             # Email sending
│   └── seed.js               # Initial data
├── public/
│   ├── index.html            # SPA frontend
│   ├── style.css             # Mobile-first styles
│   ├── app.js                # Frontend logic
│   ├── manifest.json         # PWA manifest
│   ├── sw.js                 # Service Worker (caching + push)
│   ├── OneSignalSDKWorker.js # OneSignal service worker
│   └── reset-password.html   # Password reset page
├── __tests__/                # Tests (Jest + Supertest)
├── scripts/
│   ├── start.sh              # Entrypoint for Docker/Fly.io
│   └── generate-icons.js     # PWA icon generation
├── Dockerfile                # Docker image for Fly.io
└── fly.toml                  # Fly.io configuration
```

## License

Private use.
