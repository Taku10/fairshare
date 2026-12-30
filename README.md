# FairShare

FairShare is a full-stack household coordination app for managing chores, shared expenses, events, members, and chat in one place.

> **Release status** — [v0.3.0](https://github.com/Taku10/fair-share/releases/tag/v0.3.0) is a prerelease. The [v0.4.0 household interface](docs/releases/v0.4.0.md) is under review. Verify [migration and rollout](docs/releases/v0.3.0.md) for each deployment before admitting unrelated households.

Household documents temporarily remain in MongoDB's `rooms` collection. Existing production data must be backed up and migrated before it is accessible through the household-scoped APIs. Legacy chat `roomId` records remain compatible until a later cleanup.

## Repository layout

- `client/` — React + Vite frontend with Firebase Authentication
- `server/` — Express + MongoDB API with Firebase Admin auth verification and Socket.IO chat
- `docs/` — Additional project documentation

## Core features

- Email/password auth with Firebase
- Household creation and joining via invite code
- One-off, daily and weekly chores with due dates and assignments
- Shared expenses with split previews, personal balances and payer-confirmed settlement
- Member profiles, invitations, household settings and ownership transfer
- Upcoming events, monthly calendar, chore deadlines and unpaid bills
- Real-time household chat via Socket.IO

## Tech stack

- Frontend: React 19, Vite, Axios, Firebase Web SDK
- Backend: Node.js, Express 5, Mongoose, Firebase Admin SDK, Socket.IO
- CI/CD: GitHub Actions for validation, Firebase Hosting, and multi-architecture GHCR image builds

## Prerequisites

- Node.js 20+
- npm 10+
- MongoDB instance
- Firebase project:
  - Web app config for frontend auth
  - Service account/admin credentials for backend token verification

## Quick start

### 1) Clone and install

```bash
# from repository root
cd client && npm ci
cd ../server && npm ci
```

### 2) Configure environment

Create:

- `client/.env`
- `server/.env`

See:

- [Development guide](docs/DEVELOPMENT.md) for full setup details
- [API reference](docs/API.md) for endpoint details
- [Architecture](docs/ARCHITECTURE.md) for application and deployment boundaries
- [v0.3.0 release notes](docs/releases/v0.3.0.md) for isolation tests and rollout requirements
- [v0.2.0 release notes](docs/releases/v0.2.0.md) for included changes and known limitations
- [v0.1.0 release notes](docs/releases/v0.1.0.md) for the initial preview

Note: local auth bypass (`ALLOW_DEV_AUTH=true`) is only honored when `NODE_ENV` is `development` or `test`.

### 3) Run locally

```bash
# terminal 1
cd server
npm run dev

# terminal 2
cd client
npm run dev
```

Default local URLs:

- Frontend: `http://localhost:5173`
- API: `http://localhost:5000/api`

## Scripts

### Client (`client/package.json`)

- `npm run dev` — start Vite dev server
- `npm run lint` — run ESLint
- `npm run build` — production build
- `npm run preview` — preview production build locally

### Server (`server/package.json`)

- `npm run start` — start Express server
- `npm run dev` — start server with nodemon
- `npm run seed` — run seed script

## Validation

Current CI validates:

- Client lint (`npm run lint`)
- Client build (`npm run build`)
- Server dependency installation (`npm ci`) and entrypoint presence

For local parity, run the same commands in each package directory.

## Deployment

GitHub Actions provides two delivery paths:

- `.github/workflows/ci.yml` validates every push and pull request, and deploys the client to Firebase Hosting from `main` or `develop`.
- `.github/workflows/build-images.yaml` builds AMD64 and ARM64 client/server images on pushes to `main`, then publishes commit-SHA tags to GHCR.

K3s manifests and environment promotion are maintained in the separate [k3s-platform repository](https://github.com/Taku10/k3s-platform).
