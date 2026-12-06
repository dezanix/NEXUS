<div align="center">

# NEXUS

### Enterprise Project Management & Real-Time Collaboration Platform

# 🚀 Developed by **Mahedi Hasan Fahim**

[![React](https://img.shields.io/badge/React-19-61DAFB?style=for-the-badge&logo=react&logoColor=black)](https://react.dev/)
[![TypeScript](https://img.shields.io/badge/TypeScript-Strict-3178C6?style=for-the-badge&logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![Vite](https://img.shields.io/badge/Vite-8-646CFF?style=for-the-badge&logo=vite&logoColor=white)](https://vitejs.dev/)
[![Firebase](https://img.shields.io/badge/Firebase-Auth%20%26%20Firestore-FFCA28?style=for-the-badge&logo=firebase&logoColor=black)](https://firebase.google.com/)
[![Three.js](https://img.shields.io/badge/Three.js-3D%20Auth-000000?style=for-the-badge&logo=three.js&logoColor=white)](https://threejs.org/)
[![Socket.IO](https://img.shields.io/badge/Socket.IO-Real--Time-010101?style=for-the-badge&logo=socket.io&logoColor=white)](https://socket.io/)

</div>

---

> ## 👨‍💻 **Developed by Mahedi Hasan Fahim**
> Designed, architected, and engineered as a full-stack collaborative project management workspace with real-time Kanban execution, analytics, role-based access control, interactive Guest Sandbox testing, and cinematic 3D authentication.

---

## ✨ Key Features

- **Cinematic 3D Login & Authentication (`ThreeAuthCanvas` + `AuthView`)**
  - Interactive Three.js WebGL backdrop with cursor parallax, dynamic lighting, GLSL atmospheric shaders, and automatic graceful fallback (`StaticArchitecturalFallback`) when WebGL is unavailable or reduced motion is preferred.
  - Supports **Email/Password Sign In**, **Sign Up** with live password strength validation, **Forgot Password** reset flow, and **Google Authentication**.
- **Full Interactive Guest Sandbox Mode (Non-Read-Only)**
  - Visitors can explore and test the entire platform before signing in via **Test as Guest**, which generates a unique session ID (`guest_xxxxxxxx`) and unlocks full owner-level workspace interactions in an isolated browser-session sandbox.
- **Real-Time Kanban Boards & Task Drawer**
  - Drag-and-drop task cards and columns (`@dnd-kit`), WIP limits, subtasks, comments, file attachments, task dependencies, custom labels, priority filters, and optimistic concurrency version checks (`version`).
  - Live presence indicators and collaborative cursors powered by **Socket.IO**.
- **Unlimited Multi-Person Workspace Invitations**
  - Invite one teammate or paste unlimited email addresses at once via **Quick / Multi-Add** chips or **Bulk Paste** (supports commas, semicolons, spaces, newlines, and `"Name <email>"` formats).
  - Generates shareable invite links with one-click **Copy All Links**, notifies existing accounts via privacy-preserving hashed lookups, and commits invitations in chunked Firestore batches with no recipient cap.
- **Analytics, Timeline & Team Activity Feed**
  - Interactive **Recharts** visualizations (velocity area charts, workflow stage donut, priority cross-filtering, team productivity/load) with dark/light theme support.
  - Calendar timeline view, 7-day activity momentum feed with user avatars, contributor stats, and CSV activity export.
- **5-Tier Role-Based Access Control (RBAC) & Tenant Isolation**
  - Enforces `OWNER`, `ADMIN`, `MANAGER`, `MEMBER`, and `VIEWER` permissions consistently across the React UI, Express API endpoints, Socket.IO rooms, and `firestore.rules`.
- **Notifications, Command Palette & Live Profile Sync**
  - Click unread notifications to mark them as read, navigate rapidly via the Command Palette, customize Dark/Light/System themes and accessibility preferences, and sync display name or avatar updates live across workspace members.

---

## 🛠️ Tech Stack

| Layer | Technologies |
| --- | --- |
| **Frontend** | React 19, TypeScript, Vite 8, Tailwind CSS v4, Motion (`motion/react`), GSAP, Lucide Icons |
| **3D & Charts** | Three.js (`three`, `RoomEnvironment`, custom GLSL shaders), Recharts |
| **Drag & Drop** | `@dnd-kit/core`, `@dnd-kit/sortable`, `@dnd-kit/utilities` |
| **Backend & Real-Time** | Express (`server.ts`), Socket.IO, Zod |
| **Auth & Database** | Firebase Authentication, Cloud Firestore (`firestore.rules`), Argon2id + SQLite session store |
| **Validation & Testing** | Node Test Runner (`tsx tests/regression.test.ts`), ESLint (`@firebase/eslint-plugin-security-rules`) |

---

## 📁 Project Structure

```text
├── server.ts                  # Express server, API routes, Socket.IO real-time sync & Vite middleware
├── firestore.rules            # Hardened Firestore RBAC & tenant isolation security rules
├── firebase-blueprint.json    # Firestore data schema & collection blueprint
├── tests/
│   └── regression.test.ts     # Comprehensive 27-test regression & security test suite
└── src/
    ├── App.tsx                # Root app routing & auth/guest gates
    ├── main.tsx               # App entry point
    ├── context/               # Global state, auth, theme & guest sandbox synchronization
    ├── hooks/                 # Workspace data streams, actor profile resolution
    ├── types/                 # TypeScript domain models
    ├── lib/                   # Firebase SDK wrapper, RBAC matrix, guest sandbox engine, parsers
    └── components/
        ├── activity/          # Team Activity Feed & momentum analytics
        ├── admin/             # Platform administration view
        ├── analytics/         # Interactive workspace analytics dashboards
        ├── auth/              # 3D Three.js login scene, onboarding & auth forms
        ├── calendar/          # Timeline / schedule view
        ├── dashboard/         # Workspace overview & customizable widgets
        ├── kanban/            # Drag-and-drop Kanban boards & Task Drawer
        ├── layout/            # AppShell, sidebar, command palette & navigation
        ├── motion/            # Reusable motion primitives & error states
        ├── notifications/     # Notification center with click-to-read state
        ├── projects/          # Project management & filtering
        ├── settings/          # Profile, appearance, accessibility & guest session controls
        ├── ui/                # Shared UI primitives & confirmation dialogs
        └── workspace/         # Team roster, unlimited batch invites & workspace management
```

---

## 🚀 Getting Started

### 1. Clone the repository

```bash
git clone <your-github-repo-url>
cd <repo-folder>
```

### 2. Install dependencies

```bash
npm install
```

### 3. Configure environment & Firebase

Copy `.env.example` to `.env` and fill in your environment values if needed:

```bash
cp .env.example .env
```

Ensure `firebase-applet-config.json` points to your Firebase project and Firestore database, and deploy `firestore.rules` to your Firebase project if using your own backend instance.

### 4. Run in development mode

Starts the Express + Socket.IO + Vite server on port `3000`:

```bash
npm run dev
```

Open `http://localhost:3000` in your browser. You can sign in with Firebase Authentication or click **Test as Guest** for instant interactive sandbox access.

---

## 📜 Available Scripts

| Command | Description |
| --- | --- |
| `npm run dev` | Runs the full-stack development server (`tsx server.ts`) on port `3000` |
| `npm run build` | Builds the production frontend bundle (`vite build`) |
| `npm start` | Starts the production Node server (`NODE_ENV=production tsx server.ts`) |
| `npm run lint` | Runs TypeScript type checking (`tsc --noEmit`) |
| `npm test` | Executes the full regression test suite (`tsx tests/regression.test.ts`) |
| `npx eslint firestore.rules` | Lints Firestore security rules with `@firebase/eslint-plugin-security-rules` |

---

## 🧪 Verification & Testing

Run the TypeScript compiler check, production build, and regression suite:

```bash
npm run lint
npm run build
npm test
```

---

<div align="center">

## 👑 **Developed by Mahedi Hasan Fahim**

If you find this project useful, feel free to star the repository on GitHub!

</div>
