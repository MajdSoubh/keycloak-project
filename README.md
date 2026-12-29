# Keycloak + React SPA — Authorization Code Flow with PKCE (S256)

A complete, A-to-Z training guide that takes this repository from its **current state** to a finished, working project:

- **Keycloak 26.8.4** (Docker Compose + PostgreSQL 17) as the Identity Provider
- **Realm** `training`
- **Public client** `react-spa`
- **Test user** `developer1`
- **React 19 + Vite** SPA using the official **`keycloak-js`** library
- **OAuth 2.0 / OpenID Connect Authorization Code Flow with PKCE (S256)**
- **5-minute Access Token** with automatic renewal via Refresh Token (`keycloak.updateToken(30)`)
- A small **backend API** that validates Access Tokens (JWKS, issuer, audience, expiry)
- All **10 required test cases** plus security checks

> Everything in this guide targets **local development** (HTTP on `localhost`). Section 13 lists what must change for production (HTTPS, Keycloak `start` mode, exact redirect URIs, etc.).

> **New to Keycloak?** Start with [Section 1.1](#11-keycloak-oauth--oidc-in-plain-english) for a plain-English overview of how the pieces fit together, and use [Section 1.2](#12-glossary-of-terms) as a dictionary whenever a term is unfamiliar.

---

## Table of Contents

1. [Target Architecture & Stack](#1-target-architecture--stack)
   - [1.1 Keycloak, OAuth & OIDC in plain English](#11-keycloak-oauth--oidc-in-plain-english)
   - [1.2 Glossary of terms](#12-glossary-of-terms)
2. [Current State of the Repository](#2-current-state-of-the-repository)
3. [Prerequisites](#3-prerequisites)
4. [Overview Checklist](#4-overview-checklist)
5. [Step 1 — Start Keycloak with Docker](#5-step-1--start-keycloak-with-docker)
6. [Step 2 — Configure Keycloak](#6-step-2--configure-keycloak)
7. [Step 3 — Prepare the React Project](#7-step-3--prepare-the-react-project)
8. [Step 4 — Implement the React SPA](#8-step-4--implement-the-react-spa)
9. [Step 5 — Create the Backend API](#9-step-5--create-the-backend-api)
10. [Step 6 — Run Everything End to End](#10-step-6--run-everything-end-to-end)
11. [Step 7 — Required Test Cases (1–10)](#11-step-7--required-test-cases-110)
12. [Step 8 — Security Verification](#12-step-8--security-verification)
13. [Step 9 — Production Notes, Cleanup & Reset](#13-step-9--production-notes-cleanup--reset)
14. [Troubleshooting](#14-troubleshooting)
15. [Appendix — Final Structure, Cheat Sheet & Requirement Mapping](#15-appendix--final-structure-cheat-sheet--requirement-mapping)

---

## 1. Target Architecture & Stack

```text
                        ┌──────────────────────────────────────────────┐
                        │  Browser  http://localhost:5173              │
                        │                                              │
                        │  React 19 SPA + keycloak-js 26               │
                        │  - Authorization Code + PKCE (S256)          │
                        │  - Access/Refresh tokens kept IN MEMORY only │
                        └───────┬──────────────────────────┬───────────┘
                                │                          │
       1) redirect to login     │                          │  3) GET /api/protected
          (code_challenge,      │                          │     Authorization: Bearer <access token>
           state, nonce)        ▼                          ▼
   ┌─────────────────────────────────────┐      ┌─────────────────────────────────────┐
   │  Keycloak 26.8.4  :8080             │      │  Backend API  :3001                 │
   │  (Docker, start-dev)                │◄─────┤  Express 5 + jose                   │
   │  Realm: training                    │ JWKS │  - verifies RS256 signature         │
   │  Client: react-spa (public)         │      │  - checks issuer, audience, exp     │
   │  User: developer1                   │      │  - returns 200 or 401               │
   │  Access Token lifespan: 5 minutes   │      └─────────────────────────────────────┘
   └──────────────┬──────────────────────┘
                  │  stores realms/clients/users
                  ▼
   ┌─────────────────────────────────────┐
   │  PostgreSQL 17  (Docker volume)     │
   └─────────────────────────────────────┘

   2) browser posts credentials ONLY to Keycloak; Keycloak redirects back with ?code=...
      React exchanges code + code_verifier (NO client secret) at Keycloak's token endpoint.
   4) React calls keycloak.updateToken(30) before API calls and every 5 s:
      when <= 30 s remain, keycloak-js uses the Refresh Token to get a new Access Token.
```

| Component | Value used in this project |
|---|---|
| Identity Provider | Keycloak `26.8.4` (`quay.io/keycloak/keycloak:26.8.4`) |
| Keycloak deployment | Docker Compose (`compose.yml` at project root) |
| Database | PostgreSQL `17` (Docker volume) |
| Frontend | React `19.3.1`, Vite `8.4.x`, `keycloak-js` `26.2.x` |
| Backend | Node.js, Express `5.x`, `jose` `6.x` |
| Protocol / Flow | OpenID Connect / OAuth 2.0 Authorization Code Flow + PKCE **S256** |
| Client | `react-spa`, **Public** client (no secret), Standard Flow only |
| Realm | `training` |
| Test user | `developer1` |
| Access Token lifespan | 5 minutes (300 seconds) |
| App URL | `http://localhost:5173` |
| Keycloak URL | `http://localhost:8080` |
| Backend URL | `http://127.0.0.1:3001` (called through Vite proxy `/api`) |

### 1.1 Keycloak, OAuth & OIDC in plain English

If this is your first time using Keycloak, here is the mental model behind the whole project:

- **Keycloak is the Identity Provider (IdP).** It is a separate server whose job is to ask users for their username and password, verify them, and issue **tokens**. Your React app and backend never store or check passwords themselves.
- **Authentication vs authorization.** *Authentication* answers **"Who are you?"** (login). *Authorization* answers **"What are you allowed to do?"** (roles/permissions). This training focuses on authentication and on the backend verifying that a token is valid and intended for it.
- **OAuth 2.0 vs OpenID Connect (OIDC).** OAuth 2.0 is a framework that lets an application obtain limited access to a resource by using tokens. OpenID Connect is a thin identity layer on top of OAuth 2.0 that standardizes user login (it adds an **ID token** and a standard discovery document). Keycloak supports both; our client type is **OpenID Connect**.
- **The four actors in this project:**
  1. **Browser / React SPA** — the *public client* (`react-spa`) that asks Keycloak to log the user in.
  2. **Keycloak** — the *Identity Provider* and *authorization server* that authenticates the user and issues tokens.
  3. **Backend API** — the *resource server* that receives requests with an Access Token and verifies it before answering.
  4. **PostgreSQL** — Keycloak's database where realms, clients, and users are stored.

**What happens during a login, in plain words:**

1. The user clicks **Login** in the React app.
2. The browser is redirected to Keycloak, which shows its own login page. **The user's password is typed only on Keycloak's page**, never in React.
3. After a successful login, Keycloak redirects back to the React app with a short-lived, one-time **authorization code** in the URL.
4. The React app sends that code plus a PKCE **code verifier** to Keycloak. Keycloak checks it and returns an **Access Token**, a **Refresh Token**, and an **ID token**.
5. `keycloak-js` keeps these tokens **in memory** (not in `localStorage`). To call the backend, the app sends `Authorization: Bearer <access token>`.
6. The backend does **not** trust the React app. It verifies the token's cryptographic signature using Keycloak's public keys (**JWKS**) and checks the **issuer**, **audience**, and **expiry** before returning data.
7. The Access Token is short-lived (5 minutes). When 30 seconds or fewer remain, the app uses the Refresh Token at Keycloak's token endpoint to get a new Access Token **without asking the user for their password again**.
8. When the user clicks **Logout**, Keycloak ends its **SSO session** (the server-side login session) and redirects back to the app.

**Why PKCE if there is no client secret?** A React SPA runs in the browser, so anything shipped to it is visible to the user. A client secret would therefore not be secret. **PKCE** solves this by having the browser create a random verifier, send only its hash (the challenge) when starting login, and prove possession of the original verifier when exchanging the code. A stolen authorization code is then useless without the verifier.

> Keep this section open while working through the steps — it is referenced in the explanations below.

### 1.2 Glossary of terms

#### Keycloak concepts

| Term | What it means | In this project |
|---|---|---|
| **Keycloak** | Open-source Identity and Access Management server (an Identity Provider). It handles login pages, user storage, sessions, and token issuance. | Runs in Docker at `http://localhost:8080`. |
| **Identity Provider (IdP)** | A service that authenticates users and issues tokens about their identity. | Keycloak. |
| **Realm** | An isolated workspace/tenant inside Keycloak. Each realm has its own users, clients, roles, and settings. Realms do not share users or tokens. | `master` (built-in admin realm) and `training` (our application realm). |
| **`master` realm** | The built-in Keycloak realm used to administer the server. The initial `admin` account lives here. | Only used to log in to the Admin Console and call the Admin REST API. Do not put application clients/users here. |
| **Client** | An application registered in a realm that is allowed to ask Keycloak for logins/tokens. | `react-spa` (our React frontend). |
| **Client ID** | The public identifier of a client; it is not a secret. | `react-spa`. |
| **Client scope** | A reusable bundle of mappers/claims that can be attached to clients. Every client also gets a dedicated scope. | `react-spa-dedicated` holds our audience mapper. |
| **Mapper** | A rule that adds, removes, or transforms claims in tokens. | `react-spa-audience` adds `react-spa` to the Access Token's `aud` claim. |
| **User** | An account stored in a realm that can authenticate. | `developer1` (test user) and `admin` (in `master`). |
| **Admin Console** | Keycloak's web UI for configuration, at `/admin`. It is for administrators, **not** the login page end users see. | `http://localhost:8080/admin`. |
| **SSO session** | The login session Keycloak keeps after a user authenticates, linked to a browser cookie. It lets the user log in again without retyping a password until the session ends. | Controlled by **SSO Session Idle** and **SSO Session Max**. |
| **SSO Session Idle** | Inactivity timeout: how long an SSO session can sit unused before Keycloak ends it. | Default `30 minutes`; temporarily shortened in Test 7. |
| **SSO Session Max** | Absolute maximum lifetime of an SSO session, regardless of activity. | Default `10 hours`. |
| **Access Token Lifespan** | How long an Access Token stays valid after it is issued. | `5 minutes` (`300 seconds`). |

#### OAuth 2.0, OIDC, and token terms

| Term | What it means | In this project |
|---|---|---|
| **OAuth 2.0** | A standard/framework that lets an app get limited access to a service on behalf of a user by using tokens, without sharing the user's password with the app. | The foundation of the login flow. |
| **OpenID Connect (OIDC)** | An identity layer on top of OAuth 2.0 that standardizes login and adds the ID token and discovery document. | Client type is OpenID Connect. |
| **Authorization Code Flow** | The recommended OAuth flow: the browser gets a one-time code, which the app exchanges for tokens. Keycloak calls this **Standard flow**. | Enabled on `react-spa`. |
| **Implicit Flow** | An older flow that returns tokens directly in the browser URL fragment. It is insecure/deprecated because tokens leak easily. | Disabled. |
| **Direct Access Grants** | Also called the password grant: the app collects the user's username/password and sends them straight to the token endpoint. | Disabled: the React app must never handle passwords. |
| **Service account roles** | A way for a client to log in as itself (machine-to-machine, client-credentials grant) instead of as a user. | Disabled: not needed for this app. |
| **PKCE** | *Proof Key for Code Exchange*. An extension that binds the authorization code to the browser that started the login, protecting public clients that have no secret. | Required, with method `S256`. |
| **`code_verifier`** | A random secret string generated by the app before login and kept locally until the code is exchanged. | Generated by `keycloak-js`. |
| **`code_challenge`** | The SHA-256 hash of the verifier, sent in the login request. Keycloak compares it when the code is exchanged. | Base64URL(SHA-256(verifier)). |
| **`S256`** | The PKCE method that sends a SHA-256 hash of the verifier as the challenge. `plain` would send the verifier itself, which is weaker. | Only `S256` is accepted. |
| **Access Token** | A short-lived token (here a JWT) presented to APIs to prove the user is authenticated. Sent as `Authorization: Bearer <token>`. | 5-minute lifetime; validated by the backend. |
| **Refresh Token** | A longer-lived credential used **only** at Keycloak's token endpoint to obtain a new Access Token without re-entering a password. | Used by `updateToken(30)`; never displayed, logged, or stored. |
| **ID Token** | A JWT containing identity information about the user, intended for the client app (not for calling APIs). | Issued during login; validated by `keycloak-js`. |
| **JWT** | *JSON Web Token*: three Base64URL parts (`header.payload.signature`). The payload is readable by anyone — it is signed for integrity, **not encrypted**. | The Access Token is a JWT; never put secrets in it. |
| **Claims** | The fields inside a JWT payload, such as `iss`, `aud`, `sub`, `exp`. | Displayed on the Dashboard and Token Information pages. |
| **Bearer token** | A token where possession is enough to use it ("the bearer may use it"). This is why tokens must be short-lived and sent only over trusted channels. | The backend expects `Authorization: Bearer <access token>`. |
| **`iss` (issuer)** | Claim identifying which Keycloak realm issued the token. | Must be `http://localhost:8080/realms/training`. |
| **`aud` (audience)** | Claim naming the intended recipient(s) of the token. | Must include `react-spa` for our backend to accept it. |
| **`sub` (subject)** | Claim holding the unique user ID (UUID) in Keycloak. | Shown in Dashboard as "User ID". |
| **`azp`** | *Authorized party*: the client that requested the token. | `react-spa`. |
| **`iat`, `exp`, `nbf`** | JWT claims in Unix timestamp seconds: issued at, expires at, not valid before. | `exp - iat = 300` for a 5-minute token. |
| **`preferred_username`, `email`** | User claims added to the token describing the account. | Displayed on the Dashboard. |
| **JWKS** | *JSON Web Key Set*: an endpoint exposing Keycloak's public keys so services can verify token signatures and handle key rotation. | `.../realms/training/protocol/openid-connect/certs`. |
| **RS256 / signature verification** | Keycloak signs tokens with a private key; the backend verifies the signature with the matching public key from JWKS. | Implemented by `jose` in `backend/server.js`. |
| **`kid`** | *Key ID* in the JWT header identifying which public key in the JWKS was used for signing. | Selected automatically by `jose`. |
| **Redirect URI** | A URL Keycloak is allowed to send the browser back to after login. Restricting it prevents codes from being redirected to attacker sites. | `http://localhost:5173/*`. |
| **Post logout redirect URI** | A URL Keycloak is allowed to send the browser to after logout. | `http://localhost:5173/*`. |
| **Web origin / CORS** | Browser security rule: JavaScript from one origin (scheme + host + port) can only call another origin's API if that server allows it via CORS headers. **Web origins** in Keycloak allow the SPA to call the token endpoint. | `http://localhost:5173` (never `*`). |
| **Scope** | A requested permission such as `openid`; scopes also determine which claims are added to tokens. | Login requests `scope=openid`. |
| **Single Sign-On (SSO)** | One login session that can be reused across clients in the same realm without re-entering credentials. | After reloading the SPA, clicking Login returns immediately because the Keycloak SSO session still exists. |
| **Session revocation** | Removing an SSO session in Keycloak so the Refresh Token stops working. | Used in Test 7 via Users → Sessions → Sign out. |
| **`invalid_grant`** | Keycloak's OAuth error when a code or Refresh Token is invalid/expired/revoked. | Causes the SPA to show the Login page. |

#### Frontend, backend, and tooling terms

| Term | What it means | In this project |
|---|---|---|
| **SPA** | *Single Page Application*: a web app whose UI runs in the browser (React) and updates without full page reloads. | React 19 + Vite. |
| **`keycloak-js`** | The official Keycloak JavaScript adapter. It handles redirects, PKCE, callback parsing, in-memory tokens, and renewal. | Installed in `frontend/`. |
| **`updateToken(minValidity)`** | `keycloak-js` method that checks the Access Token and refreshes it if fewer than `minValidity` seconds remain. Resolves `false` if still fresh, `true` if refreshed, rejects if renewal fails. | Called as `updateToken(30)`. |
| **`timeSkew`** | The offset (in seconds) between the browser clock and Keycloak's time, measured from the token. | Used to keep the countdown accurate. |
| **Single-flight** | A pattern where concurrent callers share one in-progress promise instead of starting duplicate work. | Prevents several simultaneous token refreshes. |
| **`StrictMode`** | A React development wrapper that runs effects twice to reveal bugs. | Reason `keycloak.init()` is cached in a promise. |
| **Local Storage / Session Storage** | Browser storage areas that persist data beyond a page reload/tab. | No tokens are stored here (only a temporary `kc-callback-*` entry while a login redirect is in progress). |
| **Vite** | Frontend dev server and build tool for modern JavaScript apps. | Runs the app on `http://localhost:5173`. |
| **Dev proxy** | A dev-server rule that forwards requests from one origin (e.g. `/api/*` on `:5173`) to another server (backend on `:3001`) so the browser sees a same-origin request and no CORS is needed. | `proxy['/api']` in `vite.config.js`. |
| **`strictPort`** | Vite option that fails instead of switching to another port when the configured port is busy. | Ensures the app always uses `5173`, matching Keycloak's redirect URI. |
| **Express** | Minimal web framework for Node.js used to build HTTP APIs. | Backend server. |
| **`jose`** | JavaScript library for JSON Web Tokens/keys, used to fetch JWKS and verify JWTs. | Backend token validation. |
| **Node.js / npm** | JavaScript runtime / package manager. `npm install` reads `package.json` and creates the lockfile and `node_modules/`. | Runs Vite and the backend. |
| **`.env`** | File of `KEY=value` environment variables. Docker Compose reads the root `.env`; Vite reads `frontend/.env` and exposes only `VITE_*` variables to browser code. | Root `.env` = local secrets; `frontend/.env` = public Keycloak settings. |
| **Docker image vs container** | An image is a read-only template (e.g. `postgres:17`); a container is a running instance of that image. | Two containers: PostgreSQL and Keycloak. |
| **Docker Compose** | Tool that defines and runs multiple containers together from `compose.yml`. | `docker compose up -d` / `down`. |
| **Docker volume** | Persistent storage managed by Docker that survives container removal. | `postgres_data` stores all Keycloak realms/users; `docker compose down -v` deletes it. |
| **Port mapping** | `host:container` mapping that exposes a container's port to your machine. | `127.0.0.1:8080:8080` exposes Keycloak only on localhost. |
| **`start-dev`** | Keycloak's development mode: HTTP is allowed and stricter production checks are disabled. | Used by `compose.yml` for local training only. |
| **HTTP 200 / 400 / 401** | `200 OK` success; `400 Bad Request` malformed/invalid OAuth request (e.g. `invalid_grant`); `401 Unauthorized` missing/invalid token. | Expected responses in tests. |
| **`curl.exe` / `Invoke-WebRequest`** | Command-line tools for making HTTP requests from PowerShell scripts. | Used to verify endpoints and test backend validation. |

---

## 2. Current State of the Repository

This is what actually exists in the repository **before** you start (verified on 2026-12-29):

```text
KeyCloak-Auth-System/
├── .env                      # local secrets (keep out of Git): POSTGRES_PASSWORD=admin, KC_ADMIN_PASSWORD=admin
├── .env.example              # committed template showing which variables .env needs
├── .gitignore                # keeps the local .env out of Git
├── compose.yml               # postgres:17 + quay.io/keycloak/keycloak:26.8.4 (command: start-dev)
├── README.md                 # this guide
├── backend/                  # EMPTY — no backend exists yet
└── frontend/
    ├── .gitignore            # ignores node_modules/, dist/, build/, logs
    ├── package.json          # ONLY keycloak-js ^26.2.5 — no react, react-dom, vite, scripts, or app files yet
    ├── package-lock.json     # locks only keycloak-js
    └── node_modules/         # only keycloak-js is installed
```

### What already works

- **Keycloak + PostgreSQL are defined and were already running** via Docker Compose:
  - Containers: `keycloak-auth-system-postgres-1` (healthy) and `keycloak-auth-system-keycloak-1` (`Up`).
  - Volume: `keycloak-auth-system_postgres_data`.
  - Keycloak admin account: `admin` / `admin` (from `.env` → `KC_ADMIN_PASSWORD`).
  - Keycloak is published on **`127.0.0.1:8080`** only (local machine).
  - Only the `master` realm exists — **there is no `training` realm yet**.
- **`frontend/` is only a minimal npm package so far:** `keycloak-js@^26.2.5` is already listed in `frontend/package.json` and installed. There is **no React/Vite app yet** — `react`, `react-dom`, `vite`, `@vitejs/plugin-react`, npm scripts, `index.html`, `src/`, and `vite.config.js` are all missing. Step 3 installs the missing dependencies and creates the Vite config; Step 4 creates the HTML and React source files.

### What is missing or must be fixed

| # | Item | Current state | Action needed | Where |
|---|---|---|---|---|
| 1 | Realm `training` | Does not exist (only `master`) | Create realm | [Step 2.1](#61-create-the-realm-training) |
| 2 | Access Token lifespan 5 min | Realm does not exist | Verify/set `5 minutes` | [Step 2.2](#62-set-the-access-token-lifespan-to-5-minutes) |
| 3 | Client `react-spa` | Does not exist | Create public client, Standard Flow, PKCE S256, redirect URIs | [Step 2.3](#63-create-the-client-react-spa) |
| 4 | Audience mapper | Does not exist | Add `react-spa` to access-token `aud` | [Step 2.5](#65-add-an-audience-mapper-so-the-backend-can-verify-aud) |
| 5 | Test user `developer1` | Does not exist | Create user + non-temporary password | [Step 2.6](#66-create-the-test-user-developer1) |
| 6 | React + Vite dependencies | Not installed — `frontend/package.json` contains only `keycloak-js` | Install `react`, `react-dom`, `vite`, `@vitejs/plugin-react` and add npm scripts | [Step 3.1](#71-install-react-vite-and-keycloak-js-inside-the-app) |
| 7 | `keycloak-js` dependency | Already installed (`^26.2.5`) | Keep it; Step 3.1 re-checks it | [Step 3.1](#71-install-react-vite-and-keycloak-js-inside-the-app) |
| 8 | Frontend config | No `frontend/.env`; no `vite.config.js` | Create `.env`; create Vite config with port `5173` and `/api` proxy | [Step 3.2](#72-create-frontendenv) / [Step 3.3](#73-create-frontendviteconfigjs) |
| 9 | React app files and auth code | No `index.html`, `src/`, or React app exists | Create entry files and implement login, dashboard, token info, logout, renewal | [Step 4](#8-step-4--implement-the-react-spa) |
| 10 | Backend | `backend/` is empty | Create token-validating API | [Step 5](#9-step-5--create-the-backend-api) |
| 11 | Tests | Never run | Run 10 required test cases | [Step 7](#11-step-7--required-test-cases-110) |

> If you have already completed some of these steps, simply skip them — each step ends with a verification you can run.

---

## 3. Prerequisites

| Tool | Version used here | Check command |
|---|---|---|
| Docker Engine / Docker Desktop | 29.10.2 | `docker --version` |
| Docker Compose (v2 plugin) | v5.8.1 | `docker compose version` |
| Node.js | v26.14.0 (any modern LTS ≥ 20.19 works with Vite 8) | `node --version` |
| npm | 11.21.3 | `npm --version` |
| Browser | Chrome/Edge/Firefox with DevTools | — |
| `curl.exe` | Built into Windows 10/11 | `curl.exe --version` |

- Docker Desktop must be **running**.
- Ports **8080** (Keycloak), **5173** (Vite), **3001** (backend) must be free. PostgreSQL is not published to the host.
- All PowerShell commands below assume your terminal is at the project root:
  `D:\Test Project\KeyCloak-Auth-System`
- Security note: `.env`, `admin / admin`, and `developer1 / Developer1!` are **local training values only**. Never reuse them in real environments.

---

## 4. Overview Checklist

Work through the steps in this order. Each one is explained in detail in the linked section.

- [ ] **Step 1** — Start Keycloak + PostgreSQL with Docker and log in to the admin console
- [ ] **Step 2.1** — Create realm `training`
- [ ] **Step 2.2** — Confirm Access Token Lifespan = 5 minutes
- [ ] **Step 2.3** — Create client `react-spa` (public, Standard Flow, PKCE S256, redirect URIs, Web Origins)
- [ ] **Step 2.5** — Add audience mapper (`react-spa` in `aud`)
- [ ] **Step 2.6** — Create test user `developer1` with a non-temporary password
- [ ] **Step 3** — Install React, Vite, and `keycloak-js` dependencies in `frontend/`, add npm scripts, create `.env`, create `vite.config.js`
- [ ] **Step 4** — Create the React entry files, auth modules, and pages, run `npm run dev`, log in
- [ ] **Step 5** — Create the backend API, run it on port 3001, call `/api/protected` from the app
- [ ] **Step 6** — Run all three processes together and verify the happy path
- [ ] **Step 7** — Execute all 10 required test cases
- [ ] **Step 8** — Perform the security verification (no tokens in storage/logs/URLs)

### 4.1 Suggested commit messages

Use [Conventional Commits](https://www.conventionalcommits.org/): `<type>(<scope>): <short imperative summary>`. Commit **after** each step passes its verification, so every commit is a working checkpoint.

- Steps that only start existing containers, use the Keycloak Admin Console (Steps 1–2), or run checks (Steps 6–8) do not change repository files, so they normally have nothing to commit; optional messages are given for exported configuration, notes, or added tests.
- Never commit the root `.env` (it holds local DB/admin passwords), `node_modules/`, or `dist/`. Stage explicit files or add them to `.gitignore`. If `.env` was already committed/tracked earlier, run `git rm --cached .env` to stop tracking it while keeping the local file; `.env.example` is the safe file to commit. `frontend/.env` is safe to commit because it contains only public `VITE_*` configuration.
- Steps 3–5 also list smaller per-subsection commits if you want finer-grained history.

| After | Suggested commit message |
|---|---|
| Step 1 *(only if adding/changing the Docker setup)* | `chore(docker): add Keycloak 26.8.4 and PostgreSQL 17 compose stack` |
| Step 2 *(optional: exported realm file)* | `chore(keycloak): add training realm configuration export` |
| Step 3 | `chore(frontend): scaffold React Vite app and Keycloak configuration` |
| Step 4 | `feat(frontend): implement Keycloak-authenticated React SPA` |
| Step 5 | `feat(backend): add Express API validating Keycloak access tokens` |
| Step 6 | — no repository changes (end-to-end verification) |
| Step 7 | — no repository changes (manual test cases) |
| Step 8 | — no repository changes (security verification) |
| Step 9 *(optional docs/cleanup)* | `docs: document production hardening and reset procedure` |

---

## 5. Step 1 — Start Keycloak with Docker

### 5.1 Review the existing configuration

**What Step 1 does (plain English):** it starts two Docker containers — the PostgreSQL database and the Keycloak server — and checks that Keycloak is reachable. You are not installing Keycloak on Windows; Docker downloads the official image and runs it for you. At the end you log in to Keycloak's **Admin Console**, which is where Step 2 configures the realm, client, and test user.

`compose.yml` (already in the repository):

```yaml
services:
  postgres:
    image: postgres:17
    environment:
      POSTGRES_DB: keycloak
      POSTGRES_USER: keycloak
      POSTGRES_PASSWORD: ${POSTGRES_PASSWORD}
    volumes:
      - postgres_data:/var/lib/postgresql/data
    healthcheck:
      test: ["CMD-SHELL", "pg_isready -U keycloak -d keycloak"]
      interval: 5s
      timeout: 5s
      retries: 10
    restart: unless-stopped

  keycloak:
    image: quay.io/keycloak/keycloak:26.8.4
    command: start-dev
    environment:
      KC_DB: postgres
      KC_DB_URL: jdbc:postgresql://postgres:5432/keycloak
      KC_DB_USERNAME: keycloak
      KC_DB_PASSWORD: ${POSTGRES_PASSWORD}
      KC_BOOTSTRAP_ADMIN_USERNAME: admin
      KC_BOOTSTRAP_ADMIN_PASSWORD: ${KC_ADMIN_PASSWORD}
    ports:
      - "127.0.0.1:8080:8080"
    depends_on:
      postgres:
        condition: service_healthy
    restart: unless-stopped

volumes:
  postgres_data:
```

**What is Docker, in plain English?** Docker runs each program (PostgreSQL and Keycloak) in its own isolated **container** built from an **image** (a read-only template). Docker Compose starts both containers, puts them on a private network so they can find each other by service name (`postgres`, `keycloak`), and stores PostgreSQL's files in a **volume** so data survives container restarts. You do not need to install PostgreSQL or Keycloak directly on Windows.

**What is `.env`?** A local file of `KEY=value` variables that Docker Compose reads and substitutes into `compose.yml` wherever `${VARIABLE}` appears. The root `.env` should stay out of Git (it is listed in `.gitignore`; `.env.example` is the committed template without real secrets):

```dotenv
POSTGRES_PASSWORD=admin
KC_ADMIN_PASSWORD=admin
```

> These are local training values only. In a real deployment, use strong, unique passwords stored in a secret manager.

What each part does:

| Setting / term | Meaning |
|---|---|
| `services:` | The list of containers Compose manages: `postgres` and `keycloak`. |
| `image: postgres:17` | Docker downloads and runs this exact PostgreSQL version. |
| `POSTGRES_DB`, `POSTGRES_USER`, `POSTGRES_PASSWORD` | On **first creation** of the database, PostgreSQL creates database `keycloak`, user `keycloak`, and this password. |
| `postgres:17` + `keycloak` DB | Keycloak stores realms, clients, users, and sessions in PostgreSQL (not in memory). |
| `volumes: postgres_data:/var/lib/postgresql/data` + top-level `volumes:` | A named Docker volume mounted into the database container. It keeps data when containers are removed, until you explicitly delete the volume. |
| `healthcheck` + `depends_on: condition: service_healthy` | Compose checks that PostgreSQL is ready (`pg_isready`); Keycloak waits until that check passes before starting. |
| `command: start-dev` | Keycloak development mode: HTTP is allowed and production-only requirements are relaxed. Suitable for local training only (production uses `start`). |
| `KC_DB`, `KC_DB_URL`, `KC_DB_USERNAME`, `KC_DB_PASSWORD` | Tell Keycloak how to connect to PostgreSQL on the internal Docker network (`postgres:5432`, database `keycloak`, user `keycloak`). |
| `KC_BOOTSTRAP_ADMIN_USERNAME` / `KC_BOOTSTRAP_ADMIN_PASSWORD` | Creates the initial `admin` account in the `master` realm the first time Keycloak starts against an empty database. Later changes to `.env` do **not** retroactively change that existing password. |
| `ports: "127.0.0.1:8080:8080"` | **Port mapping** `host-IP:host-port:container-port`. The browser reaches Keycloak at `http://localhost:8080`, but only from this machine (`127.0.0.1`). PostgreSQL has no `ports:` entry, so it is only reachable inside Docker. |
| `restart: unless-stopped` | Docker restarts the container automatically after crashes/reboots unless you manually stopped it. |
| `${POSTGRES_PASSWORD}`, `${KC_ADMIN_PASSWORD}` | Placeholder syntax: Compose substitutes values from the root `.env` before creating the containers. |

> **Important — `POSTGRES_PASSWORD` only applies when the volume is first created.** If you change it in `.env` later, PostgreSQL keeps the password it was initialized with while Keycloak tries the new one, causing `password authentication failed` in the logs and a restart loop. Either keep the current value (`admin` for this training) or wipe the volume and start fresh: `docker compose down -v` then `docker compose up -d`. **`down -v` deletes all realms, clients, and users**, so you must redo Step 2 afterward. Similarly, `KC_ADMIN_PASSWORD` is only used to bootstrap the admin account on an empty database.

### 5.2 Start the containers

```powershell
# from the project root
docker compose up -d
```

`up` creates and starts the containers; `-d` means **detached** (run in the background, returning your terminal). Keycloak can take 30–60 seconds to finish starting the first time because it initializes its database schema.

Expected output: both `keycloak-auth-system-postgres-1` and `keycloak-auth-system-keycloak-1` are `Started` / `Running`.

### 5.3 Verify Keycloak is ready

```powershell
docker compose ps
```

Expected: `postgres` shows `Up ... (healthy)`, `keycloak` shows `Up ...`.

```powershell
# Keycloak answers when its OIDC discovery document is available (expect StatusCode 200)
Invoke-WebRequest http://localhost:8080/realms/master/.well-known/openid-configuration | Select-Object StatusCode
```

**What is that URL?** It is Keycloak's **OIDC discovery document** for the built-in `master` realm. It is a JSON document that tells clients where the authorization, token, logout, and JWKS endpoints are. Receiving `StatusCode 200` means Keycloak finished starting and is serving requests. If you get a connection error, Keycloak is still starting, restarting, or failed to start — check `docker compose ps` and the logs. (A crashed Keycloak usually closes the connection immediately, which PowerShell reports as "The underlying connection was closed".)

Watch startup logs (optional; press `Ctrl+C` to stop following logs — this does **not** stop Keycloak):

```powershell
docker compose logs -f keycloak
```

Wait for the log line `Running the server in development mode` and `Listening on: http://0.0.0.0:8080`.

### 5.4 Open the Keycloak Administration Console

1. Open **<http://localhost:8080/admin>** in your browser (the welcome page at `http://localhost:8080` also links to **Administration Console**).
2. Log in with:
   - Username: `admin`
   - Password: `admin` (value of `KC_ADMIN_PASSWORD` in `.env`)
3. You land in the **`master`** realm. The realm selector in the top-left corner currently lists only `master`.

**What is the Admin Console?** It is the administration UI of Keycloak, used to create realms, clients, users, and mappers. It is separate from the login page that end users see: administrators log in to `/admin` in the `master` realm; the test user `developer1` will later log in to the `training` realm through the React app.

If the page does not open, see the reset/authentication note in [Section 5.1](#51-review-the-existing-configuration) and the "Keycloak container restarts repeatedly" rows in [Section 14](#14-troubleshooting).

### 5.5 Daily Docker commands

| Task | Command |
|---|---|
| Start (detached) | `docker compose up -d` |
| Stop containers, keep data | `docker compose stop` |
| Start stopped containers again | `docker compose start` |
| Remove containers + network, **keep** database volume | `docker compose down` |
| Remove containers **and delete all Keycloak data** | `docker compose down -v` |
| Status | `docker compose ps` |
| Follow Keycloak logs | `docker compose logs -f keycloak` |

> Because of `restart: unless-stopped`, the containers also come back automatically after a machine reboot (as long as they were not stopped manually).

**Key differences to remember:**

- `stop` / `start` pause and resume the **same** containers; the containers and database volume remain.
- `down` removes the containers and network but **keeps the database volume** — your realms and users are still there after the next `up`.
- `down -v` also removes the **volume**, permanently deleting every realm, client, user, and session stored in Keycloak. Use it only when you want a completely clean database (and then redo Step 2).

### 5.6 Suggested commit message

Step 1 only starts the containers that are already defined in `compose.yml`, so it changes no repository files and there is nothing to commit. If you are committing the Docker setup for the first time (or changed `compose.yml`), use:

```text
chore(docker): add Keycloak 26.8.4 and PostgreSQL 17 compose stack
```

Do not stage the root `.env`; keep it local and listed in `.gitignore`.

---

## 6. Step 2 — Configure Keycloak

All of the following is done in the **Administration Console** (`http://localhost:8080/admin`), inside the `training` realm. UI labels are given as they appear in Keycloak 26; minor wording differences between 26.x patch releases are noted where relevant.

**What Step 2 does (plain English):** you create an isolated workspace (**realm**) for this app, register the React app as a **client**, choose how long tokens live, enable the secure login flow (**Authorization Code + PKCE**), add a claim (`aud`) that the backend will check, and create one test **user** who can log in.

How the pieces nest inside Keycloak:

```text
Keycloak server (http://localhost:8080)
├── master realm                    ← admin account and Admin Console administration
└── training realm                  ← created in 6.1 (isolated from master)
    ├── Realm settings → Tokens     ← 6.2 Access Token Lifespan = 5 minutes
    ├── Client: react-spa           ← 6.3 the React SPA's registration
    │   ├── Capability config       ← public client, Standard flow only, PKCE S256
    │   ├── Login settings          ← redirect URIs and Web origins for :5173
    │   └── Client scopes → react-spa-dedicated → Mapper
    │                                 ← 6.5 audience mapper adds "react-spa" to aud
    └── User: developer1            ← 6.6 test account with a non-temporary password
```

If any of these words are new, refer back to the [glossary](#12-glossary-of-terms).

### 6.1 Create the realm `training`

**What is a realm?** A realm is a completely separate tenant/workspace inside Keycloak. It has its own clients, users, sessions, token settings, and signing keys. Logging in to one realm says nothing about another. Keycloak ships with a `master` realm used to administer the server; we create `training` so our application configuration stays separate from `master`. Do **not** create the `react-spa` client or `developer1` user in `master`.

1. Make sure you are logged in to the admin console.
2. Top-left realm selector → **Create realm**.
3. Fill in:
   - **Realm name:** `training`
   - **Enabled:** On
4. Click **Create**.

You are now inside the `training` realm (the top-left selector shows `training`). Every remaining configuration step in this section is done in this realm, **not** in `master`.

**Verify:** The realm selector lists `training`, and *Realm settings* shows the name `training`.

### 6.2 Set the Access Token Lifespan to 5 minutes

1. Left menu → **Realm settings** → **Tokens** tab (token lifetimes section).
2. Set **Access Token Lifespan** to `5` `Minutes` (equivalent to `300` seconds).
3. Leave **SSO Session Idle** (`30 minutes`) and **SSO Session Max** (`10 hours`) at their defaults for now — they control how long the Keycloak session / Refresh Token stays valid. You will temporarily shorten them or revoke sessions in Test 7.
4. Click **Save**.

Why this matters: every Access Token issued for this realm contains `iat` (issued at) and `exp` (expiry), and `exp - iat` must be ≈ **300 seconds**. The SPA uses `exp` to show the countdown and to decide when to renew.

**What the token settings mean:**

- **Access Token Lifespan** — how long an **Access Token** remains valid before the backend or client must stop trusting it. A short lifetime (5 minutes) limits the damage if a token leaks.
- **SSO Session Idle** — how long Keycloak keeps the user's login session alive without activity. If the user is inactive longer than this, the session ends and the Refresh Token no longer works.
- **SSO Session Max** — the absolute maximum lifetime of the login session, no matter how active the user is.
- **Refresh Token** — a credential Keycloak gives the app alongside the Access Token. The app uses it at Keycloak's token endpoint to get a new Access Token without making the user type their password again. The Refresh Token is only as valid as the SSO session behind it; if the session ends or is revoked, refresh fails with `invalid_grant` (Test 7).
- **Seconds vs minutes** — entering `5` with the unit **Minutes** gives `300` seconds. Entering `5` while the unit is seconds would make tokens expire in 5 seconds (see Troubleshooting).

**Verify:** Realm settings → Tokens shows `Access Token Lifespan: 5 minutes`.

### 6.3 Create the client `react-spa`

**What is a client?** A client is an application registered in the realm so Keycloak knows it is allowed to start logins and receive tokens. Our client is the React SPA itself, named `react-spa`. The backend API is **not** registered as a client because it never asks Keycloak to log anyone in — it only verifies tokens that Keycloak already issued.

1. Left menu → **Clients** → **Create client**.
2. **General settings** step:
   - **Client type:** `OpenID Connect`
   - **Client ID:** `react-spa`
   - **Name:** `React SPA Training` (optional)
   - Click **Next**.
3. **Capability config** step — configure exactly (labels as shown in Keycloak 26.8.4):
   - **Client authentication:** `Off`  ← public client, no client secret
   - **Authorization:** `Off`
   - **Standard flow:** ✅ On
   - **Direct access grants:** ❌ Off
   - **Implicit flow:** ❌ Off
   - **Service account roles:** ❌ Off
   - Leave the other grant switches (*Standard Token Exchange*, *JWT Authorization Grant*, *OAuth 2.0 Device Authorization Grant*, *OIDC CIBA Grant*) **Off**
   - **Require PKCE:** ✅ **On**  ← a **PKCE Method** dropdown appears once this is enabled
   - **PKCE Method:** `S256`  ← make sure it is **S256**, not `plain`
   - Click **Next**.
4. **Login settings** step:
   - **Root URL:** `http://localhost:5173`
   - **Home URL:** `http://localhost:5173/`
   - **Valid redirect URIs:** `http://localhost:5173/*`
   - **Valid post logout redirect URIs:** `http://localhost:5173/*`
   - **Web origins:** `http://localhost:5173`
   - Click **Save**.
5. If you missed **Require PKCE** in the wizard, open **Clients → react-spa → Settings → Capability config**, switch **Require PKCE** On, set **PKCE Method** to `S256`, and click **Save**.

> **Version note:** In older Keycloak versions this was a single dropdown called *Proof Key for Code Exchange Code Challenge Method*. In Keycloak 26.8.4 it is the **Require PKCE** switch plus the **PKCE Method** dropdown. Both write the same client attribute: `pkce.code.challenge.method = S256`.

Final client configuration:

| Setting | Screen label (Keycloak 26.8.4) | Stored setting / value |
|---|---|---|
| Client ID | Client ID | `react-spa` |
| Public client | Client authentication = **Off** | `publicClient: true` |
| Standard flow | Standard flow = **On** | `standardFlowEnabled: true` (`response_type=code`) |
| Implicit flow | Implicit flow = **Off** | `implicitFlowEnabled: false` |
| Direct access grants | Direct access grants = **Off** | `directAccessGrantsEnabled: false` |
| Service account roles | Service account roles = **Off** | `serviceAccountsEnabled: false` |
| PKCE | Require PKCE = **On**, PKCE Method = **S256** | `pkce.code.challenge.method: S256` |
| Valid redirect URIs | `http://localhost:5173/*` | `redirectUris` |
| Valid post logout redirect URIs | `http://localhost:5173/*` | `post.logout.redirect.uris` |
| Web origins | `http://localhost:5173` | `webOrigins` |

What each client setting means and why we use it:

- **Client type `OpenID Connect`:** register an OIDC/OAuth client (standard login with ID token, discovery, etc.).
- **Client authentication Off (public client):** a *confidential* client runs on a server and can keep a client secret. A React SPA runs in the browser, where anything shipped is visible to the user, so a "secret" would not be secret. With authentication Off it is a **public client** with no secret; security comes from PKCE instead.
- **Authorization Off:** Keycloak's fine-grained authorization policies (permissions/resources) are not needed for this training; leave them disabled.
- **Standard flow On:** enables the **Authorization Code flow** (`response_type=code`). The browser receives only a one-time code and `keycloak-js` exchanges it for tokens. This is the recommended flow.
- **Implicit flow Off:** the legacy implicit flow returned tokens directly in the URL fragment, where they can leak through history/logs; it is deprecated and must stay off.
- **Direct access grants Off:** this is the *password grant*, where an app collects the username/password itself and posts them to Keycloak. We disable it so the React app never handles passwords — users type them only on Keycloak's login page.
- **Service account roles Off:** used for machine-to-machine (client-credentials) access where an app authenticates as itself; not needed here.
- **Other grant switches Off** (*Standard Token Exchange*, *JWT Authorization Grant*, *Device Authorization Grant*, *OIDC CIBA*): advanced flows not used in this training.
- **Require PKCE On + PKCE Method `S256`:** PKCE (*Proof Key for Code Exchange*) protects the code exchange for public clients. The SPA creates a random `code_verifier`, sends `code_challenge = BASE64URL(SHA-256(code_verifier))` when starting login, and later sends the original verifier when exchanging the code. Keycloak hashes it and checks it matches. A stolen authorization code is useless without the verifier. `S256` means the challenge is a SHA-256 hash; `plain` (sending the verifier itself) is weaker and not used.
- **Root URL / Home URL:** base URL hints Keycloak uses when displaying or constructing client links. Set both to the SPA origin (`http://localhost:5173` / `http://localhost:5173/`).
- **Valid redirect URIs `http://localhost:5173/*`:** the allow-list of URLs Keycloak may redirect the browser to after login (where it delivers the authorization code). Only URLs under the Vite dev server are allowed. The wildcard path covers `/` and any sub-path. In production, use exact HTTPS URLs with no wildcards.
- **Valid post logout redirect URIs `http://localhost:5173/*`:** the allow-list of URLs Keycloak may redirect to after ending the session (`post_logout_redirect_uri`), so clicking Logout returns to the React app.
- **Web origins `http://localhost:5173`:** tells Keycloak to allow browser requests from the SPA origin by sending CORS headers. The browser calls the token endpoint at `http://localhost:8080` from JavaScript running at `http://localhost:5173`; those are different origins, so CORS permission is required. Never use `*` in real environments.

> **Port matters!** The redirect URI is tied to port `5173`. In Step 3 you will set `strictPort: true` in Vite so it fails loudly instead of silently moving to `5174`, which would produce Keycloak's `Invalid parameter: redirect_uri` error.

**Verify:**

```powershell
# Optional: confirm the client configuration through the Admin REST API
$token = (Invoke-RestMethod -Method Post `
  -Uri "http://localhost:8080/realms/master/protocol/openid-connect/token" `
  -ContentType "application/x-www-form-urlencoded" `
  -Body @{ client_id = 'admin-cli'; username = 'admin'; password = 'admin'; grant_type = 'password' }).access_token

$headers = @{ Authorization = "Bearer $token" }
(Invoke-RestMethod "http://localhost:8080/admin/realms/training/clients?clientId=react-spa" -Headers $headers) |
  Select-Object clientId, publicClient, standardFlowEnabled, implicitFlowEnabled,
                directAccessGrantsEnabled, redirectUris, webOrigins, attributes | Format-List
```

Expected highlights: `clientId: react-spa`, `publicClient: True`, `standardFlowEnabled: True`, `implicitFlowEnabled: False`, `directAccessGrantsEnabled: False`, `redirectUris: {http://localhost:5173/*}`, `webOrigins: {http://localhost:5173}`, and `attributes` contains `pkce.code.challenge.method: S256`.

### 6.4 Confirm PKCE is really `S256`

The **Require PKCE** switch + **PKCE Method** dropdown from 6.3 set this client attribute:

```text
pkce.code.challenge.method = S256
```

The REST check above shows this in `attributes`. With `Require PKCE` On and `PKCE Method = S256`, Keycloak rejects authorization requests for this client that have no PKCE challenge or use the `plain` method. The React app also explicitly passes `pkceMethod: 'S256'` to `keycloak-js`, so both sides agree.

**In plain English:** PKCE prevents an attacker who somehow steals the one-time authorization code from using it, because they would also need the random `code_verifier` that only the browser that started the login holds. In this training you can see the verifier/challenge in the browser's Network tab during Test 2 and Test 5.

### 6.5 Add an audience mapper so the backend can verify `aud`

**What are a client scope, a mapper, and `aud`?** A **client scope** is a reusable set of token customizations attached to a client; Keycloak automatically creates `react-spa-dedicated` for this client. A **mapper** is a rule inside a scope that adds or changes a claim in tokens. The **`aud` (audience)** claim says which service(s) the token is intended for. The backend checks `aud` so a token issued for some other client cannot be replayed against this API.

By default a Keycloak access token for this client has an `aud` (audience) claim that typically equals `account` and **does not include `react-spa`**. To allow the backend to verify `audience = react-spa`, add an Audience mapper:

1. **Clients → react-spa → Client scopes** tab.
2. Click the dedicated scope **`react-spa-dedicated`** in the list.
3. Open the **Mappers** tab → **Add mapper** → **By configuration**.
4. Choose **Audience**.
5. Fill in:
   - **Name:** `react-spa-audience`
   - **Included Client Audience:** `react-spa`
   - **Included Custom Audience:** *(leave empty)*
   - **Add to ID token:** Off
   - **Add to access token:** **On**
   - **Add to lightweight access token:** Off
6. Click **Save**.

Effect: access tokens now include `aud: ["react-spa", ...]`, and the backend can reject any token that was not issued for `react-spa`.

**Verify:** After logging in (Step 4), the backend's `/api/protected` response shows `"aud"` containing `"react-spa"`. If you skip this step, the backend returns `401 {"error":"invalid_token","reason":"ERR_JWT_CLAIM_VALIDATION_FAILED"}`.

### 6.6 Create the test user `developer1`

**What is a user here?** A user is an account stored in the `training` realm that Keycloak can authenticate. The **Details** tab holds profile fields (username, email, enabled flag); the **Credentials** tab holds passwords and password-reset settings. Two options are especially important for beginners:

- **Temporary password:** if On, Keycloak forces the user to choose a new password at first login (an *Update Password* required action). We set it **Off** so `Developer1!` works immediately for tests.
- **Required user actions:** actions Keycloak forces the user to complete at next login (for example *Update Password* or *Verify Email*). This list should be empty for the test user; otherwise login will be interrupted by an extra form.

1. Left menu → **Users** → **Add user** (the dialog is titled **Create user**).
2. Fill in:
   - **Username:** `developer1`
   - **Email:** `developer1@example.com`
   - **First name:** `Developer` (optional)
   - **Last name:** `One` (optional)
   - **Email verified:** On
   - **Enabled:** On
3. Click **Create**.
4. Open the user → **Credentials** tab → **Set password** (labeled **Reset password** if the user already has a password):
   - **Password:** `Developer1!`
   - **Password confirmation:** `Developer1!`
   - **Temporary:** **Off**  ← important: the user must not be forced to change the password at first login
5. Click **Save** (confirm the dialog if shown).
6. On the **Details** tab, confirm **Required user actions** is empty. If any action (e.g. *Update Password*) is listed, remove it.

> These are training credentials. Do not reuse them anywhere real.

**Verify:** Users list shows `developer1`, enabled, with email `developer1@example.com`.

### 6.7 Keycloak configuration checklist

- [ ] Realm `training` exists and is selected in the admin console
- [ ] Realm settings → Tokens → **Access Token Lifespan = 5 minutes**
- [ ] Client `react-spa` exists in realm `training`
- [ ] Client authentication **Off** (public client)
- [ ] Standard flow **On**
- [ ] Implicit flow **Off**
- [ ] Direct access grants **Off**
- [ ] Service account roles **Off**
- [ ] Require PKCE **On** with PKCE Method **S256** (`pkce.code.challenge.method = S256`)
- [ ] Valid redirect URIs: `http://localhost:5173/*`
- [ ] Valid post logout redirect URIs: `http://localhost:5173/*`
- [ ] Web origins: `http://localhost:5173`
- [ ] Mapper `react-spa-audience` (Audience → `react-spa`, Add to access token On) in `react-spa-dedicated`
- [ ] User `developer1` exists, enabled, email verified, password `Developer1!` set as **non-temporary**

### 6.8 Suggested commit message

The realm, client, mapper, and user are stored in Keycloak's PostgreSQL volume, not in the repository, so there is nothing to commit after the Admin Console steps. Note that `docker compose down -v` deletes this configuration and requires repeating Step 2.

If you export the realm configuration (for example with the Admin REST API or `kc.sh export`), commit the exported file with:

```text
chore(keycloak): add training realm configuration export
```

---

## 7. Step 3 — Prepare the React Project

**Starting point:** `frontend/` is currently just a minimal npm package. Its `package.json` lists only `keycloak-js@^26.2.5`; there is no React, `react-dom`, Vite, npm scripts, `index.html`, `src/`, or `vite.config.js` yet. Step 3 installs the missing React + Vite packages, adds the npm scripts needed by the rest of the guide, creates `frontend/.env`, and creates `frontend/vite.config.js`. Step 4 then creates the HTML and React source files.

All frontend files live directly inside `frontend/` (a single frontend folder). Run all frontend commands from `frontend/`.

**What Step 3 does (plain English):** you turn the minimal `frontend/` package into a runnable Vite + React project with Keycloak's official browser library (`keycloak-js`), tell it which Keycloak server/realm/client to use via `frontend/.env`, and configure the Vite dev server to always run on port `5173` and forward `/api` calls to the backend.

### 7.1 Install React, Vite and keycloak-js inside the app

**What do these packages do?**

- **`react` and `react-dom`:** React is the UI library used to build the pages and components; `react-dom` renders React components into the browser's HTML page. Neither is installed yet — `frontend/package.json` currently contains only `keycloak-js`.
- **`vite`:** the development server and production build tool. It serves the app at `http://localhost:5173` while you edit and bundles it for `npm run build`.
- **`@vitejs/plugin-react`:** Vite plugin that compiles JSX (the HTML-like syntax used in `.jsx` files) and enables React Fast Refresh.
- **`keycloak-js`:** the **official Keycloak JavaScript adapter**. It is already installed at `^26.2.5`, and the first command below keeps it in sync while installing React. Without it, you would have to hand-code redirects, PKCE generation, callback parsing, token storage, and refresh requests. With it, the app calls methods like `keycloak.login()`, `keycloak.logout()`, and `keycloak.updateToken(30)`.

Run these commands from the project root to install the dependencies and add the npm scripts (`dev`, `build`, `preview`):

```powershell
cd .\frontend
npm install react@^19.3.1 react-dom@^19.3.1 keycloak-js@^26.2.5
npm install -D vite@^8.4.6 @vitejs/plugin-react@^6.4.0
npm pkg set private=true --json
npm pkg set type=module
npm pkg set scripts.dev="vite" scripts.build="vite build" scripts.preview="vite preview"
cd ..
```

`frontend/package.json` should now look like this (order may differ):

```json
{
  "private": true,
  "type": "module",
  "scripts": {
    "dev": "vite",
    "build": "vite build",
    "preview": "vite preview"
  },
  "dependencies": {
    "keycloak-js": "^26.2.5",
    "react": "^19.3.1",
    "react-dom": "^19.3.1"
  },
  "devDependencies": {
    "@vitejs/plugin-react": "^6.4.0",
    "vite": "^8.4.6"
  }
}
```

Verify:

```powershell
Select-String -Path .\frontend\package.json -Pattern 'keycloak-js','react-dom','vite'
Test-Path .\frontend\node_modules\keycloak-js, .\frontend\node_modules\react, .\frontend\node_modules\vite
```

Expected: `keycloak-js`, `react-dom`, and `vite` appear in `package.json`, and the `Test-Path` output shows `True` for all three packages. `package-lock.json` and `node_modules/` are updated automatically by `npm install`.

Why `keycloak-js`:

- Implements Authorization Code Flow with PKCE (`pkceMethod: 'S256'`), callback parsing, `state`/`nonce` validation.
- Keeps tokens **in memory** on the `Keycloak` instance — no `localStorage`/`sessionStorage` token persistence.
- Provides `updateToken(minValidity)` which renews the Access Token through the Refresh Token only when needed, queues concurrent refreshes internally, and tracks clock skew.
- Provides `login()`, `logout()` and expiry/refresh callbacks.

### 7.2 Create `frontend/.env`

Create a new file `frontend/.env` (next to `frontend/package.json`) with:

```dotenv
VITE_KEYCLOAK_URL=http://localhost:8080
VITE_KEYCLOAK_REALM=training
VITE_KEYCLOAK_CLIENT_ID=react-spa
```

What the three variables mean:

| Variable | What it tells the app | Value here |
|---|---|---|
| `VITE_KEYCLOAK_URL` | Base URL of the Keycloak server (where the login page and token endpoint live). | `http://localhost:8080` |
| `VITE_KEYCLOAK_REALM` | Which realm to authenticate against. | `training` |
| `VITE_KEYCLOAK_CLIENT_ID` | Which registered client this app is in Keycloak. | `react-spa` |

Notes:

- Vite loads `.env` from the **frontend project root** (`frontend/`) and only exposes variables prefixed with `VITE_` to browser code (`import.meta.env.VITE_*`). Any variable without the `VITE_` prefix is not visible in React.
- These three values are **public configuration**, not secrets — no client secret exists for this public client. Anyone can read them in the browser bundle, so never put a real secret in a `VITE_*` variable.
- The code in Step 4 also has the same values as fallbacks, so the app still works if this file is missing.
- After changing `.env`, **restart `npm run dev`** (Vite reads `.env` at startup).

> Do not confuse this with the repository-root `.env`, which belongs to Docker Compose (`POSTGRES_PASSWORD`, `KC_ADMIN_PASSWORD`) and should stay out of Git (it is listed in `.gitignore`).

### 7.3 Create `frontend/vite.config.js`

**What is Vite and what does this config change?** Vite is the development server that serves the React app at `http://localhost:5173` and rebuilds it as you edit. By default it picks any free port and has no API proxy. There is no `vite.config.js` in `frontend/` yet; create one with the content below. This config makes two things predictable:

- The app always listens on `5173` so it matches the **redirect URIs** registered in Keycloak (`http://localhost:5173/*`).
- Requests to `/api/*` from the browser are forwarded to the backend at `http://127.0.0.1:3001`.

Create `frontend/vite.config.js` with:

```js
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    strictPort: true, // fail instead of silently switching to 5174 (redirect URIs depend on 5173)
    proxy: {
      // Calls to /api/* are forwarded to the backend, so the browser sees same-origin requests.
      '/api': {
        target: 'http://127.0.0.1:3001',
        changeOrigin: false,
      },
    },
  },
})
```

Why:

- **`port: 5173` + `strictPort: true`:** the Keycloak redirect URI is `http://localhost:5173/*`. If 5173 is busy, Vite now stops with an error instead of using 5174 (which Keycloak would reject).
- **`proxy['/api']`:** the React app calls `fetch('/api/protected')` on its own origin (`http://localhost:5173/api/protected`); Vite forwards it to the backend at `http://127.0.0.1:3001`, including the `Authorization` header. Because the browser only ever talks to `localhost:5173`, this is a same-origin request and the backend needs no CORS middleware.
- `127.0.0.1` is used for the backend target so it matches the backend's bind address on Windows (no IPv6 `::1` vs IPv4 surprises).

### 7.4 Suggested commit messages

Single commit after all of Step 3:

```text
chore(frontend): scaffold React Vite app and Keycloak configuration
```

Or commit after each subsection for smaller history:

```text
# 7.1
build(frontend): add React, Vite, and keycloak-js dependencies

# 7.2
chore(frontend): add Keycloak environment configuration

# 7.3
chore(frontend): create Vite config with fixed port and /api proxy
```

`frontend/.env` contains only public configuration (`VITE_*`), so it is safe to commit. Do not commit `frontend/node_modules` or `frontend/dist` (already ignored by `frontend/.gitignore`).

---

## 8. Step 4 — Implement the React SPA

### 8.0 How the app is put together

**Authentication state machine** (in `src/auth/AuthProvider.jsx`):

```text
                 initKeycloak()
   ┌──────────┐  ─────────────► ┌───────────────────┐  init resolves true   ┌───────────────┐
   │ loading  │                 │  callback ?code=  │ ────────────────────► │ authenticated │
   │(checking │                 │  processed here   │                       │  Layout+tabs  │
   │ session) │                 └───────────────────┘                       └───────┬───────┘
   └──────────┘                          │ init resolves false                   │ refresh fails
                                         ▼                                        │ (updateToken
                                 ┌───────────────────┐   click Login            │  rejects)
                                 │  unauthenticated  │ ──────────────► Keycloak │
                                 │  LoginPage shown  │ ◄──────────────┐         │
                                 └───────────────────┘                │         ▼
                                           ▲                          │  back to unauthenticated
                                           └──────────────────────────┴─────────┘
```

**Files created in this step:** there are no `index.html`, `src/`, or React files in `frontend/` yet — every file in this table is new.

| File | Purpose |
|---|---|
| `src/auth/keycloak.js` | Single `Keycloak` instance, one-time init, login/logout, single-flight `ensureFreshToken()` using `updateToken(30)` |
| `src/auth/tokens.js` | Token helpers: remaining seconds (with clock skew), duration/time formatting |
| `src/auth/context.js` | React context + `useAuth()` hook |
| `src/auth/AuthProvider.jsx` | Auth state, background renewal every 5 s, session-loss handling, login/logout actions |
| `src/hooks/useNow.js` | Re-renders once per second for the live countdown |
| `src/components/LoginPage.jsx` | Application name + Login button + security notice |
| `src/components/Layout.jsx` | Top bar with tabs (Dashboard, Token Information, Protected API) and Logout button |
| `src/components/Dashboard.jsx` | `preferred_username`, `sub`, `email`, auth status, `exp` |
| `src/components/TokenInfo.jsx` | Access Token, token type, `iat`, `exp`, remaining time, whether a Refresh Token is available |
| `src/components/ProtectedApi.jsx` | Renews if needed, then calls backend `GET /api/protected` with `Authorization: Bearer …` |
| `src/App.jsx` | Chooses Login page / loading / authenticated layout with tabs |
| `src/App.css`, `src/index.css` | Simple styling for the app |
| `index.html` | Single HTML page Vite serves, with the `<div id="root">` mount point |
| `src/main.jsx` | React entry point that renders `<App />` into `#root` |

All new folders (`src/`, `src/auth/`, `src/components/`, `src/hooks/`) are created automatically when you create the files.

**What Step 4 does (plain English):** it creates the React app from scratch and makes it a small single-page app that can (1) send the user to Keycloak to log in, (2) keep the login state and tokens in memory, (3) show user/token information, (4) automatically renew the Access Token before it expires, and (5) call the backend with the token. `keycloak-js` does the OAuth/OIDC protocol work; the files below organize it cleanly into React modules.

**Key `keycloak-js` properties and methods used in this step:**

| Name | What it means |
|---|---|
| `new Keycloak({ url, realm, clientId })` | Creates the adapter object configured with your Keycloak URL, realm, and client ID. |
| `keycloak.init({ flow, pkceMethod, ... })` | Checks the current URL for a login callback; if there is an authorization code, exchanges it for tokens. Resolves `true` if the user is authenticated, `false` otherwise. |
| `keycloak.login()` | Redirects the browser to Keycloak's login page. |
| `keycloak.logout()` | Redirects to Keycloak's end-session endpoint, ending the SSO session, then back to the app. |
| `keycloak.updateToken(30)` | Renews the Access Token if 30 seconds or fewer remain; resolves `false` when no renewal was needed, `true` when refreshed, rejects on failure. |
| `keycloak.authenticated` | `true` when the user is logged in. |
| `keycloak.token` | The raw Access Token JWT string (in memory only). |
| `keycloak.tokenParsed` | The decoded Access Token payload (claims such as `sub`, `exp`, `preferred_username`). |
| `keycloak.refreshToken` | The Refresh Token string (in memory only; never displayed). |
| `keycloak.idToken` | The ID token JWT (in memory only). |
| `keycloak.timeSkew` | Seconds between the browser clock and Keycloak time, used to correct expiry countdowns. |
| `keycloak.onTokenExpired` | Callback invoked if the token actually reaches expiry (a safety net behind the scheduled renewal). |

**React terms used below (briefly):** a **component** is a function that returns UI (JSX); **props** are inputs passed to a component; **state** (`useState`) is data that changes over time and causes a re-render; an **effect** (`useEffect`) runs side effects such as starting a timer or initializing Keycloak; **context** (`createContext`/`useContext`) shares values like auth status with any component without passing props through every level.

### 8.1 `frontend/src/auth/keycloak.js`

Think of this file as the **single bridge between React and Keycloak**: it creates one `Keycloak` instance, initializes it once, and exports small functions the rest of the app calls.

This module owns the **only** `Keycloak` instance. Key points:

- `init()` may only be called once per instance, so the promise is cached — safe under React 19 `StrictMode` (effects run twice in development).
- `pkceMethod: 'S256'` + `flow: 'standard'`.
- No `onLoad` option: the app shows its own Login page first instead of forcing a redirect (required by Test 1). Clicking **Login** calls `keycloak.login()`.
- `checkLoginIframe: false`: avoids hidden iframe/third-party-cookie problems in local development. Session loss is detected when a token renewal fails.
- `enableLogging: false`: nothing from Keycloak is written to the console.
- `ensureFreshToken()` is a **single-flight** wrapper around `keycloak.updateToken(30)`: concurrent callers share one promise, so the 5-second timer and a button click can never start parallel refreshes.

```js
import Keycloak from 'keycloak-js'

// Always use a trailing slash so the value matches the configured redirect URI
// http://localhost:5173/* exactly.
export const APP_URL = `${window.location.origin}/`

// Renew the access token when this many seconds or fewer remain.
export const MIN_VALIDITY_SECONDS = 30

const keycloak = new Keycloak({
  url: import.meta.env.VITE_KEYCLOAK_URL || 'http://localhost:8080',
  realm: import.meta.env.VITE_KEYCLOAK_REALM || 'training',
  clientId: import.meta.env.VITE_KEYCLOAK_CLIENT_ID || 'react-spa',
})

let initPromise = null
let refreshPromise = null

/**
 * Initializes the single Keycloak instance exactly once.
 * React StrictMode runs effects twice in development, so the promise is cached
 * (keycloak-js throws if init() is called twice on the same instance).
 */
export function initKeycloak() {
  if (!initPromise) {
    initPromise = keycloak.init({
      flow: 'standard', // OAuth 2.0 Authorization Code flow
      pkceMethod: 'S256', // PKCE with S256
      // Do not rely on a hidden iframe to poll the Keycloak session (blocked by
      // modern browsers' third-party cookie rules and noisy in local dev).
      checkLoginIframe: false,
      // Never write Keycloak internals (including tokens) to the browser console.
      enableLogging: false,
    })
  }
  return initPromise
}

/** Redirects the browser to the Keycloak login page. */
export function login() {
  return keycloak.login({ redirectUri: APP_URL })
}

/** Ends the Keycloak SSO session and returns to the application. */
export function logout() {
  return keycloak.logout({ redirectUri: APP_URL })
}

/**
 * Checks the access token before it is used and renews it with the refresh
 * token when 30 seconds or fewer remain.
 *
 * - keycloak.updateToken(30) resolves `false` when the token is still valid for
 *   more than 30 seconds, and `true` after a successful refresh.
 * - It rejects when the refresh token is missing, expired, revoked, or the
 *   request fails - the caller must then treat the user as unauthenticated.
 * - Concurrent callers share one in-flight refresh, so a burst of API calls
 *   (or the background timer + a click) never triggers parallel refreshes.
 */
export function ensureFreshToken(minValidity = MIN_VALIDITY_SECONDS) {
  if (!keycloak.authenticated) {
    return Promise.reject(new Error('Not authenticated'))
  }

  if (!refreshPromise) {
    refreshPromise = keycloak.updateToken(minValidity).finally(() => {
      refreshPromise = null
    })
  }

  return refreshPromise
}

export default keycloak
```

### 8.2 `frontend/src/auth/tokens.js`

**What this file is for:** JWT timestamps (`iat`, `exp`) are Unix times in **seconds**, while JavaScript uses **milliseconds**. These small helper functions convert and format times, and calculate how many seconds remain before expiry. Keeping them separate makes the display components simpler and easier to reason about.

`secondsUntilExpiry()` uses `keycloak.timeSkew` (seconds between the browser clock and Keycloak's `iat`), so a slightly wrong local clock does not break the countdown.

```js
/**
 * Seconds until the token expires, corrected with Keycloak's measured clock
 * skew (keycloak.timeSkew = local time - token iat, in seconds).
 */
export function secondsUntilExpiry(parsedToken, timeSkew = 0, nowMs = Date.now()) {
  if (!parsedToken || typeof parsedToken.exp !== 'number') {
    return 0
  }
  return parsedToken.exp - Math.floor(nowMs / 1000) + (timeSkew ?? 0)
}

export function formatDuration(totalSeconds) {
  const safe = Math.max(0, Math.floor(totalSeconds))
  const minutes = Math.floor(safe / 60)
  const seconds = safe % 60
  return `${minutes}m ${String(seconds).padStart(2, '0')}s`
}

export function formatUnixTime(unixSeconds) {
  if (typeof unixSeconds !== 'number') {
    return '-'
  }
  return `${new Date(unixSeconds * 1000).toLocaleTimeString()} (epoch ${unixSeconds})`
}
```

### 8.3 `frontend/src/auth/context.js`

**What is React context?** The login status, notices, and login/logout functions are needed by many components (Login page, Dashboard, Layout, Protected API button). Instead of passing them as props at every level, `AuthContext` stores them in one shared place. `useAuth()` is the hook any component calls to read login status or trigger login/logout; the error message guards against using it outside `<AuthProvider>`.

```js
import { createContext, useContext } from 'react'

export const AuthContext = createContext(null)

export function useAuth() {
  const context = useContext(AuthContext)
  if (!context) {
    throw new Error('useAuth must be used inside <AuthProvider>')
  }
  return context
}
```

### 8.4 `frontend/src/auth/AuthProvider.jsx`

This is where the session lifecycle lives. It keeps two pieces of React state: `status` (`loading` while checking for an existing session, `authenticated`, or `unauthenticated`) and `notice` (a message such as "Your session has expired…" shown on the Login page). It wraps the whole app and provides those values through context.

1. **Init:** calls `initKeycloak()` once. If the page was loaded as the OAuth callback (`?code=…` or fragment), `init()` exchanges the code for tokens and resolves `true`.
2. **Background renewal:** every 5 seconds while authenticated, calls `refreshAccessToken()` → `ensureFreshToken(30)` → `keycloak.updateToken(30)`. That call is free (no network) while more than 30 seconds remain, and performs the refresh when 30 seconds or fewer remain.
3. **Renewal failure:** if `updateToken` rejects (Refresh Token expired/revoked → Keycloak returns `400 invalid_grant`, or the request fails), the provider marks the user **unauthenticated** and shows the Login page with a notice. The Refresh Token failure itself is never logged.
4. **`onTokenExpired` safety net:** if a token ever reaches its exact `exp` (for example the browser throttled timers in a background tab), keycloak-js calls `onTokenExpired`, which triggers the same refresh.
5. **Login / Logout:** thin wrappers that redirect to Keycloak.

```jsx
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import keycloak, { ensureFreshToken, initKeycloak, login, logout } from './keycloak'
import { AuthContext } from './context'

const SESSION_LOST_MESSAGE =
  'Your session has expired or could not be renewed. Please log in again.'

export function AuthProvider({ children }) {
  // 'loading' | 'authenticated' | 'unauthenticated'
  const [status, setStatus] = useState('loading')
  const [notice, setNotice] = useState('')

  const handleSessionLost = useCallback(() => {
    setNotice(SESSION_LOST_MESSAGE)
    setStatus('unauthenticated')
  }, [])

  // Callbacks registered on the Keycloak instance always reach the latest handler.
  const sessionLostRef = useRef(handleSessionLost)
  useEffect(() => {
    sessionLostRef.current = handleSessionLost
  }, [handleSessionLost])

  /**
   * Renews the access token if 30 seconds or fewer remain.
   * Returns true when the session is (still) usable, false when it was lost.
   */
  const refreshAccessToken = useCallback(async () => {
    try {
      await ensureFreshToken(30)
      return true
    } catch {
      // Deliberately do not log the error: security requirement - no token
      // values or token responses in console/application logs.
      sessionLostRef.current()
      return false
    }
  }, [])

  // 1) Initialize Keycloak once on startup (also handles the redirect callback).
  useEffect(() => {
    let cancelled = false

    keycloak.onTokenExpired = () => {
      // Safety net. Normally the periodic check below renews the token about
      // 30 seconds before it expires, so this should rarely run.
      void refreshAccessToken()
    }

    initKeycloak()
      .then((authenticated) => {
        if (cancelled) return
        setStatus(authenticated ? 'authenticated' : 'unauthenticated')
      })
      .catch(() => {
        if (cancelled) return
        setNotice('Sign-in failed or Keycloak is unreachable. Please try again.')
        setStatus('unauthenticated')
      })

    return () => {
      cancelled = true
    }
  }, [refreshAccessToken])

  // 2) While authenticated, check every 5 seconds. updateToken(30) only talks
  //    to Keycloak once the access token has 30 seconds or fewer remaining.
  useEffect(() => {
    if (status !== 'authenticated') {
      return undefined
    }
    const timer = window.setInterval(() => {
      void refreshAccessToken()
    }, 5000)
    return () => window.clearInterval(timer)
  }, [status, refreshAccessToken])

  const signIn = useCallback(() => {
    setNotice('')
    login().catch(() => {
      setNotice('Unable to reach Keycloak. Is the Docker container running?')
    })
  }, [])

  const signOut = useCallback(() => {
    // On success the browser navigates to Keycloak and then back to APP_URL,
    // which discards all in-memory tokens.
    logout().catch(() => {
      setNotice('Logout could not reach Keycloak. Reload the page to clear the local session.')
      setStatus('unauthenticated')
    })
  }, [])

  const value = useMemo(
    () => ({ status, notice, signIn, signOut, refreshAccessToken }),
    [status, notice, signIn, signOut, refreshAccessToken],
  )

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}
```

### 8.5 `frontend/src/hooks/useNow.js`

**Why this exists:** the token countdown should decrease every second on screen. `useNow(1000)` returns the current timestamp and updates it once per second, causing components that use it to re-render with the new remaining time. Without it, the countdown would freeze until something else re-rendered the page.

```js
import { useEffect, useState } from 'react'

/** Returns the current timestamp in milliseconds, refreshed on an interval. */
export function useNow(intervalMs = 1000) {
  const [now, setNow] = useState(() => Date.now())

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), intervalMs)
    return () => window.clearInterval(timer)
  }, [intervalMs])

  return now
}
```

### 8.6 `frontend/src/components/LoginPage.jsx`

Shown whenever the app is unauthenticated (status `unauthenticated`). It contains **no password field** — credentials are only ever entered on Keycloak's login page. Clicking **Login** calls `signIn()` from `useAuth()`, which redirects to Keycloak; if a session-expired notice exists, it is displayed above the button.

```jsx
import { useAuth } from '../auth/context'

export default function LoginPage() {
  const { notice, signIn } = useAuth()

  return (
    <main className="login-page">
      <section className="card login-card">
        <h1>Keycloak React SPA</h1>
        <p>Sign in with your Keycloak account to continue.</p>

        {notice && (
          <p className="notice" role="alert">
            {notice}
          </p>
        )}

        <button type="button" className="primary" onClick={signIn}>
          Login
        </button>

        <p className="hint">
          You will be redirected to Keycloak. Your password is only ever entered on the Keycloak
          login page, never in this application.
        </p>
      </section>
    </main>
  )
}
```

### 8.7 `frontend/src/components/Layout.jsx`

The authenticated "shell": a top bar with the three page tabs (**Dashboard**, **Token Information**, **Protected API**) and the **Logout** button. `App.jsx` controls which tab is active; clicking Logout calls `signOut()` from context, which redirects to Keycloak's end-session endpoint and then back to the app's Login page.

```jsx
import { useAuth } from '../auth/context'

const TABS = [
  { id: 'dashboard', label: 'Dashboard' },
  { id: 'token', label: 'Token Information' },
  { id: 'api', label: 'Protected API' },
]

export default function Layout({ page, onNavigate, children }) {
  const { signOut } = useAuth()

  return (
    <div className="app-shell">
      <header className="topbar">
        <strong className="brand">Keycloak React SPA</strong>

        <nav aria-label="Main navigation">
          {TABS.map((tab) => (
            <button
              key={tab.id}
              type="button"
              className={page === tab.id ? 'nav-button active' : 'nav-button'}
              aria-current={page === tab.id ? 'page' : undefined}
              onClick={() => onNavigate(tab.id)}
            >
              {tab.label}
            </button>
          ))}
        </nav>

        <button type="button" className="logout-button" onClick={signOut}>
          Logout
        </button>
      </header>

      <main className="content">{children}</main>
    </div>
  )
}
```

### 8.8 `frontend/src/components/Dashboard.jsx`

Shows the required user information from the Access Token claims: `preferred_username` (username), `sub` (unique user ID), `email`, the authentication state, and `exp` (the exact time the Access Token expires, plus a live countdown). These values come from `keycloak.tokenParsed`, which is the decoded payload of the Access Token — they are not fetched from a separate user database.

```jsx
import keycloak from '../auth/keycloak'
import { formatDuration, formatUnixTime, secondsUntilExpiry } from '../auth/tokens'
import { useNow } from '../hooks/useNow'

export default function Dashboard() {
  const now = useNow(1000) // re-render every second so the remaining time stays live
  const claims = keycloak.tokenParsed ?? {}
  const remaining = Math.max(0, secondsUntilExpiry(claims, keycloak.timeSkew, now))

  return (
    <section className="card">
      <h1>Dashboard</h1>
      <p className="muted">You are signed in. These values come from the Access Token.</p>

      <dl className="facts">
        <dt>Username (preferred_username)</dt>
        <dd>{claims.preferred_username ?? '-'}</dd>

        <dt>User ID (sub)</dt>
        <dd>
          <code>{claims.sub ?? '-'}</code>
        </dd>

        <dt>Email (email)</dt>
        <dd>{claims.email ?? '-'}</dd>

        <dt>Authentication status</dt>
        <dd>{keycloak.authenticated ? 'Authenticated' : 'Not authenticated'}</dd>

        <dt>Access Token expiry (exp)</dt>
        <dd>
          {formatUnixTime(claims.exp)} <span className="muted">({formatDuration(remaining)} left)</span>
        </dd>
      </dl>
    </section>
  )
}
```

### 8.9 `frontend/src/components/TokenInfo.jsx`

**What you are looking at:** the raw Access Token is a JWT string (`header.payload.signature`). The page displays it so a trainee can inspect the token's claims during the tests. It is **never** logged to the console. The page also displays the token type (`Bearer`), issued/expiry times, the token lifetime (`exp - iat`), the live remaining time, and whether a Refresh Token exists (**Yes/No only** — the Refresh Token's actual value is never shown).

Shows everything required by section 5.C of the training document:

- Access Token (the raw JWT, so trainees can inspect it)
- Token Type (`Bearer`)
- Issue time (`iat`) and expiration time (`exp`), plus lifetime `exp - iat`
- Live remaining time until expiration
- Whether a Refresh Token is available — **only Yes/No, never the value**

```jsx
import keycloak from '../auth/keycloak'
import { formatDuration, formatUnixTime, secondsUntilExpiry } from '../auth/tokens'
import { useNow } from '../hooks/useNow'

// OAuth 2.0 token_type returned by Keycloak's token endpoint.
const TOKEN_TYPE = 'Bearer'

export default function TokenInfo() {
  const now = useNow(1000)
  const claims = keycloak.tokenParsed ?? {}
  const remaining = Math.max(0, secondsUntilExpiry(claims, keycloak.timeSkew, now))
  const hasRefreshToken = Boolean(keycloak.refreshToken)
  const lifetimeSeconds =
    typeof claims.exp === 'number' && typeof claims.iat === 'number'
      ? claims.exp - claims.iat
      : null

  return (
    <section className="card">
      <h1>Token Information</h1>

      <dl className="facts">
        <dt>Access Token</dt>
        <dd>
          <code className="token-value">{keycloak.token ?? '-'}</code>
        </dd>

        <dt>Token Type</dt>
        <dd>{TOKEN_TYPE}</dd>

        <dt>Issued at (iat)</dt>
        <dd>{formatUnixTime(claims.iat)}</dd>

        <dt>Expires at (exp)</dt>
        <dd>{formatUnixTime(claims.exp)}</dd>

        <dt>Lifetime (exp - iat)</dt>
        <dd>{lifetimeSeconds === null ? '-' : `${lifetimeSeconds} seconds`}</dd>

        <dt>Remaining time</dt>
        <dd>
          {formatDuration(remaining)} <span className="muted">({remaining} seconds)</span>
        </dd>

        <dt>Refresh Token available</dt>
        <dd>{hasRefreshToken ? 'Yes' : 'No'}</dd>
      </dl>

      <p className="hint">
        The Refresh Token value is never displayed, logged, or stored by this app. The Access Token
        is kept in memory only and is renewed automatically when 30 seconds or fewer remain, and
        before every API call.
      </p>
    </section>
  )
}
```

> The Access Token is rendered because the training document requires showing token information. It is **never** written to the console or logs. The Refresh Token is **never** rendered, logged, or persisted.

### 8.10 `frontend/src/components/ProtectedApi.jsx`

**What this page demonstrates:** how a frontend should call a protected API. Before sending a request, it asks the auth provider to refresh the token if needed (`refreshAccessToken()` → `updateToken(30)`), then sends the current Access Token in the `Authorization: Bearer <token>` HTTP header to `/api/protected`. The Vite proxy forwards that request to the backend, which validates the token and returns JSON.

Demonstrates the required API-call pattern:

1. Call `refreshAccessToken()` **before** the request → runs `updateToken(30)`; if 30 seconds or fewer remain, the Access Token is renewed first. An expired token is never sent.
2. Read `keycloak.token` **after** the renewal and send it as `Authorization: Bearer <token>`.
3. If renewal fails, the user is treated as unauthenticated (the provider switches to the Login page) and no request is sent.

```jsx
import { useState } from 'react'
import keycloak from '../auth/keycloak'
import { secondsUntilExpiry } from '../auth/tokens'
import { useAuth } from '../auth/context'
import { useNow } from '../hooks/useNow'

export default function ProtectedApi() {
  const { refreshAccessToken } = useAuth()
  const [loading, setLoading] = useState(false)
  const [result, setResult] = useState(null)
  const [error, setError] = useState('')
  const now = useNow(1000)
  const remaining = Math.max(0, secondsUntilExpiry(keycloak.tokenParsed, keycloak.timeSkew, now))

  async function callProtectedApi() {
    setLoading(true)
    setError('')
    setResult(null)

    // 1) Check validity before calling the API: renews if <= 30 seconds remain.
    //    Never send an expired or almost-expired Access Token.
    const fresh = await refreshAccessToken()
    if (!fresh) {
      // Session lost: AuthProvider switches to the login page.
      return
    }

    try {
      // 2) Send the (possibly just renewed) Access Token as a Bearer token.
      const response = await fetch('/api/protected', {
        headers: { Authorization: `Bearer ${keycloak.token}` },
      })
      const body = await response.json().catch(() => ({}))

      if (!response.ok) {
        setError(
          `Backend responded with ${response.status}: ${body.reason ?? body.error ?? 'request failed'}`,
        )
        return
      }

      setResult(body)
    } catch {
      setError('Could not reach the backend. Is it running on port 3001?')
    } finally {
      setLoading(false)
    }
  }

  return (
    <section className="card">
      <h1>Protected API</h1>
      <p>
        Calls <code>GET /api/protected</code> on the backend. The backend verifies the Access Token
        signature, issuer, audience, and expiry before answering.
      </p>
      <p className="muted">
        Access Token remaining: <strong>{remaining}s</strong> - if it is 30 seconds or less, it is
        renewed before the request is sent.
      </p>

      <button type="button" className="primary" onClick={callProtectedApi} disabled={loading}>
        {loading ? 'Calling...' : 'Call protected API'}
      </button>

      {error && (
        <p className="notice" role="alert">
          {error}
        </p>
      )}

      {result && (
        <>
          <h2>Backend response</h2>
          <pre className="result">{JSON.stringify(result, null, 2)}</pre>
        </>
      )}
    </section>
  )
}
```

### 8.11 `frontend/src/App.jsx`

**What this file does:** it is the root component and the "switchboard": it wraps everything in `<AuthProvider>`, shows "Checking session..." while status is `loading`, shows `<LoginPage>` when unauthenticated, and shows the authenticated `<Layout>` with one of the three pages when logged in.

Create `frontend/src/App.jsx` with:

```jsx
import { useState } from 'react'
import { AuthProvider } from './auth/AuthProvider'
import { useAuth } from './auth/context'
import LoginPage from './components/LoginPage'
import Layout from './components/Layout'
import Dashboard from './components/Dashboard'
import TokenInfo from './components/TokenInfo'
import ProtectedApi from './components/ProtectedApi'
import './App.css'

function AuthenticatedApp() {
  const [page, setPage] = useState('dashboard') // 'dashboard' | 'token' | 'api'

  return (
    <Layout page={page} onNavigate={setPage}>
      {page === 'dashboard' && <Dashboard />}
      {page === 'token' && <TokenInfo />}
      {page === 'api' && <ProtectedApi />}
    </Layout>
  )
}

function AppRoutes() {
  const { status } = useAuth()

  if (status === 'loading') {
    return <p className="loading">Checking session...</p>
  }
  if (status === 'unauthenticated') {
    return <LoginPage />
  }
  return <AuthenticatedApp />
}

export default function App() {
  return (
    <AuthProvider>
      <AppRoutes />
    </AuthProvider>
  )
}
```

### 8.12 Create `frontend/src/index.css`

**What this file does:** global base styles (font, page background, button cursor) that apply to the whole app. Create it with:

```css
:root {
  font-family: system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif;
  color: #1f2937;
  background-color: #f3f4f6;
  line-height: 1.5;
  -webkit-font-smoothing: antialiased;
}

* {
  box-sizing: border-box;
}

body {
  margin: 0;
  min-height: 100vh;
}

button {
  font: inherit;
  cursor: pointer;
}
```

### 8.13 Create `frontend/src/App.css`

**What this file does:** component styles for the login card, top bar/tabs, cards, notices, token display, and API result box. These are purely cosmetic; the authentication behavior comes from the JavaScript files above. Create it with:

```css
.loading {
  padding: 2rem;
  text-align: center;
  color: #6b7280;
}

/* Login page */
.login-page {
  min-height: 100vh;
  display: grid;
  place-items: center;
  padding: 1.5rem;
}

.login-card {
  width: 100%;
  max-width: 26rem;
  text-align: center;
}

.login-card h1 {
  margin-top: 0;
}

/* Authenticated layout */
.app-shell {
  min-height: 100vh;
  display: flex;
  flex-direction: column;
}

.topbar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.75rem 1rem;
  padding: 0.75rem 1.5rem;
  background: #111827;
  color: #f9fafb;
}

.brand {
  font-size: 1.05rem;
}

.topbar nav {
  display: flex;
  flex-wrap: wrap;
  gap: 0.25rem;
  margin-left: auto;
}

.topbar .nav-button,
.topbar .logout-button {
  border: 1px solid transparent;
  border-radius: 0.375rem;
  padding: 0.4rem 0.75rem;
  background: transparent;
  color: #e5e7eb;
}

.topbar .nav-button:hover,
.topbar .logout-button:hover {
  background: #1f2937;
}

.topbar .nav-button.active {
  background: #2563eb;
  color: #ffffff;
}

.topbar .logout-button {
  border-color: #4b5563;
}

.content {
  width: 100%;
  max-width: 60rem;
  margin: 0 auto;
  padding: 1.5rem;
}

/* Cards and content */
.card {
  background: #ffffff;
  border: 1px solid #e5e7eb;
  border-radius: 0.75rem;
  padding: 1.5rem;
  box-shadow: 0 1px 2px rgba(0, 0, 0, 0.04);
}

.card h1 {
  margin-top: 0;
  font-size: 1.5rem;
}

.card h2 {
  font-size: 1.1rem;
  margin-bottom: 0.5rem;
}

.facts {
  display: grid;
  grid-template-columns: minmax(12rem, 16rem) 1fr;
  gap: 0.6rem 1rem;
  margin: 1.25rem 0;
}

.facts dt {
  color: #4b5563;
  font-weight: 600;
}

.facts dd {
  margin: 0;
  min-width: 0;
}

.muted {
  color: #6b7280;
}

.hint {
  margin: 1rem 0 0;
  padding: 0.75rem 0.9rem;
  border-radius: 0.5rem;
  background: #f9fafb;
  border: 1px solid #e5e7eb;
  color: #4b5563;
  font-size: 0.9rem;
}

.notice {
  margin: 1rem 0;
  padding: 0.75rem 0.9rem;
  border-radius: 0.5rem;
  background: #fef2f2;
  border: 1px solid #fecaca;
  color: #991b1b;
}

button.primary {
  border: none;
  border-radius: 0.5rem;
  padding: 0.65rem 1.25rem;
  background: #2563eb;
  color: #ffffff;
  font-weight: 600;
}

button.primary:hover:not(:disabled) {
  background: #1d4ed8;
}

button.primary:disabled {
  opacity: 0.6;
  cursor: default;
}

.token-value {
  display: block;
  padding: 0.6rem;
  border-radius: 0.375rem;
  background: #f3f4f6;
  font-size: 0.8rem;
  line-height: 1.4;
  word-break: break-all;
}

.result {
  margin: 0;
  padding: 1rem;
  border-radius: 0.5rem;
  background: #111827;
  color: #e5e7eb;
  font-size: 0.85rem;
  overflow-x: auto;
}

@media (max-width: 640px) {
  .facts {
    grid-template-columns: 1fr;
    gap: 0.15rem;
  }

  .facts dd {
    margin-bottom: 0.6rem;
  }

  .topbar nav {
    margin-left: 0;
  }
}
```

### 8.14 Create `frontend/index.html` and `frontend/src/main.jsx`

**What these files do:** `index.html` is the single HTML page Vite serves; it contains the `<div id="root">` mount point and the `<title>` shown in the browser tab. `src/main.jsx` is the JavaScript entry point that renders `<App />` into that `root` element. Neither file exists yet.

Create `frontend/src/main.jsx`:

```jsx
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.jsx'

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
```

Create `frontend/index.html`:

```html
<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>Keycloak React SPA</title>
  </head>
  <body>
    <div id="root"></div>
    <script type="module" src="/src/main.jsx"></script>
  </body>
</html>
```

### 8.15 Run the frontend and log in for the first time

Open a terminal (Terminal A):

```powershell
cd .\frontend
npm run dev
```

Expected output includes `Local: http://localhost:5173/`. Keep this terminal running.

Then in the browser:

1. Open **<http://localhost:5173>**. You should see the **Keycloak React SPA** login page with a **Login** button. The URL must stay `http://localhost:5173/` — no automatic redirect to Keycloak yet.
2. Click **Login**. The browser navigates to Keycloak, e.g.:
   `http://localhost:8080/realms/training/protocol/openid-connect/auth?client_id=react-spa&redirect_uri=http%3A%2F%2Flocalhost%3A5173%2F&state=…&response_mode=fragment&response_type=code&scope=openid&nonce=…&code_challenge=…&code_challenge_method=S256`
3. Log in on the Keycloak page with `developer1` / `Developer1!`.
4. Keycloak redirects back to `http://localhost:5173/`. After a brief "Checking session...", the **Dashboard** appears showing `developer1`, your user ID (`sub`), `developer1@example.com`, **Authenticated**, and an expiry about 5 minutes ahead.
5. Open **Token Information**: verify Access Token, `Bearer`, `iat`, `exp`, `Lifetime = 300 seconds`, live countdown, and `Refresh Token available: Yes`.
6. Press **F5** (reload). Because tokens are kept in memory only, you return to the Login page. Click **Login** again — Keycloak still has its SSO session, so you are sent straight back without typing a password. This is expected and proves no tokens are persisted in the browser.

**Troubleshooting this first login:** see [Section 14](#14-troubleshooting) (`Invalid parameter: redirect_uri`, CORS errors, "stuck at Checking session...").

### 8.16 What happens during login (Authorization Code Flow + PKCE S256)

| # | Where | What happens |
|---|---|---|
| 1 | React | User clicks **Login** → `keycloak.login({ redirectUri: 'http://localhost:5173/' })`. |
| 2 | keycloak-js | Creates random `state`, `nonce`, and `code_verifier`; computes `code_challenge = BASE64URL(SHA-256(code_verifier))`. Stores `{ state, nonce, code_verifier, redirectUri }` temporarily in `localStorage` under `kc-callback-<state>` (this is OAuth callback state, **not** tokens). |
| 3 | Browser | Navigates to Keycloak's authorization endpoint with `client_id=react-spa`, `redirect_uri=http://localhost:5173/`, `response_type=code`, `scope=openid`, `state`, `nonce`, `code_challenge`, `code_challenge_method=S256` (and `response_mode=fragment`, the keycloak-js default). **No client secret is sent** — none exists. |
| 4 | Keycloak | Shows the login form. Credentials are entered **only** here. On success Keycloak creates an SSO session cookie for realm `training` and redirects back with `code` + `state`. |
| 5 | keycloak-js | Verifies `state` against the stored callback state, deletes the `kc-callback-<state>` entry, then `POST`s to `/realms/training/protocol/openid-connect/token` with `grant_type=authorization_code`, `code`, `redirect_uri`, `client_id=react-spa`, and the `code_verifier`. |
| 6 | Keycloak | Hashes the received `code_verifier` and compares it with the `code_challenge` from step 3. Returns `access_token`, `refresh_token`, `id_token`. keycloak-js validates the ID token `nonce` and cleans the URL. |
| 7 | keycloak-js | Stores the tokens **in memory** (`keycloak.token`, `keycloak.refreshToken`, `keycloak.idToken`). `init()` resolves `true` → `AuthProvider` sets status `authenticated` → Dashboard. |
| 8 | React (later) | Every 5 s and before every API call, `ensureFreshToken(30)` calls `keycloak.updateToken(30)`. If 30 s or fewer remain, keycloak-js `POST`s `grant_type=refresh_token` with `refresh_token` + `client_id=react-spa` (no secret) and replaces the in-memory tokens with the response. If that fails, tokens are discarded and the user is treated as unauthenticated. |

### 8.17 How renewal, expiry and concurrency are handled

| Requirement (training doc §7) | Where it is implemented |
|---|---|
| Use official `keycloak-js` | `src/auth/keycloak.js` |
| Check Access Token validity before calling an API | `ProtectedApi.jsx`: `await refreshAccessToken()` before `fetch` |
| Renew if it will expire within 30 seconds (`updateToken(30)`) | `ensureFreshToken(30)` → `keycloak.updateToken(30)`; also called every 5 s by the timer in `AuthProvider` |
| Use the new token in subsequent requests | `fetch` reads `keycloak.token` **after** the refresh resolves |
| Handle renewal failures | `updateToken` rejection → `refreshAccessToken()` returns `false` → `handleSessionLost()` shows the Login page |
| Never send an expired Access Token | Renewal happens before every request; if renewal fails no request is sent |
| Avoid uncontrolled concurrent refreshes | `refreshPromise` single-flight wrapper in `keycloak.js` (all callers share one promise); keycloak-js also queues concurrent `updateToken` calls internally |

Additional details worth knowing:

- **`updateToken(30)` when nothing is needed** resolves `false` immediately without any network call. Only when `exp - now + timeSkew <= 30` does it contact Keycloak, which is why calling it every 5 seconds is cheap.
- **Background tabs:** browsers throttle `setInterval` in background tabs, so the timer may not fire exactly at 4:30. The pre-API check in `ProtectedApi.jsx` renews on demand when the user comes back and makes a request, and `keycloak.onTokenExpired` is a further safety net. You can also see this in Test 5.
- **Clock skew:** keycloak-js measures the offset between the browser clock and the token's `iat` (`keycloak.timeSkew`) and uses it in `isTokenExpired`/`updateToken`; the UI helpers apply the same offset for the countdown.
- **Session-loss behavior:** the training document says "redirect the user to the login page" / "redirect them to the login process". This implementation shows the SPA's Login page with the message *"Your session has expired or could not be renewed. Please log in again."* Clicking **Login** sends the user to Keycloak. (If you prefer an automatic redirect, call `login()` inside `handleSessionLost`; the explicit Login page avoids redirect loops when Keycloak is unreachable.)
- **Never logged:** `refreshAccessToken` catches the error and ignores it; `enableLogging: false`; no `console.log` of tokens anywhere. The backend logs no tokens either.

### 8.18 Suggested commit messages

Single commit after all of Step 4:

```text
feat(frontend): implement Keycloak-authenticated React SPA
```

Or split along the subsections (each commit groups files that work together):

```text
# 8.1
feat(auth): add Keycloak client with Authorization Code + PKCE S256

# 8.2–8.4
feat(auth): add token helpers and AuthProvider with auto-renewal

# 8.5–8.8
feat(ui): add login page, layout, and dashboard

# 8.9–8.10
feat(ui): add token information and protected API views

# 8.11
feat(ui): wire authentication flow into App

# 8.12–8.13
style(frontend): add application styles

# 8.14
chore(frontend): add HTML entry point and React bootstrap
```

Do not commit `frontend/node_modules` or `frontend/dist`.

---

## 9. Step 5 — Create the Backend API

The training document requires that **backend services validate Access Tokens rather than trusting the React app** (Test 10: an expired Access Token must be rejected by a backend service). The `backend/` folder is currently empty. You will create a minimal Express API that verifies Keycloak-issued JWTs.

**What Step 5 does (plain English):** the backend is a separate Node.js server that exposes two URLs — `/health` (a simple uptime check) and `/api/protected` (a protected endpoint). When someone calls `/api/protected`, the backend reads the `Authorization: Bearer <access token>` header, downloads Keycloak's public signing keys from the **JWKS** endpoint, verifies the JWT signature, and checks the **issuer**, **audience**, and **expiry** itself. Only if all checks pass does it return `200` with JSON data; otherwise it returns `401 Unauthorized` with an error code. The backend never trusts anything the React UI says.

**Why a separate backend?** The React app runs on the user's machine, where the user can inspect and modify it. Any security decision made only in React can be bypassed with `curl.exe`. Token validation must happen on a server the user does not control.

### 9.1 `backend/package.json`

Create `backend/package.json`:

```json
{
  "name": "keycloak-training-backend",
  "private": true,
  "version": "1.0.0",
  "type": "module",
  "scripts": {
    "start": "node server.js",
    "dev": "node --watch server.js"
  },
  "dependencies": {
    "express": "^5.1.0",
    "jose": "^6.1.0"
  }
}
```

What this file means:

- `"private": true` — prevents accidental publishing to npm (this is an application, not a reusable package).
- `"type": "module"` — lets `server.js` use modern `import ... from ...` syntax instead of `require()`.
- `scripts.start` — runs `node server.js` once; `scripts.dev` uses Node's `--watch` flag to restart automatically when files change.
- `express` — minimal HTTP server/framework for routes like `app.get('/api/protected', ...)`.
- `jose` — standards-compliant JWT/JWK library: fetches and caches Keycloak's public keys and verifies the token signature and claims.

### 9.2 `backend/server.js`

**What this file does, section by section:**

1. Reads optional environment variables (`PORT`, `KEYCLOAK_URL`, `KEYCLOAK_REALM`, `KEYCLOAK_CLIENT_ID`) with defaults, so the same code can be reconfigured without editing it.
2. Builds the expected **issuer** (`http://localhost:8080/realms/training`) and creates a remote **JWKS** key set that caches Keycloak's public keys and refreshes them automatically when Keycloak rotates keys.
3. `GET /health` returns `{"status":"ok"}` for a quick liveness check.
4. `GET /api/protected` must find a `Bearer` token in the `Authorization` header; then it calls `jwtVerify(token, JWKS, { issuer, audience, clockTolerance: 0 })`.
5. On success, it returns a small JSON summary (user name/email/sub and token metadata such as `iat`, `exp`, `azp`, `aud`).
6. On failure, it returns `401` with a stable error code such as `missing_bearer_token`, `ERR_JWT_EXPIRED`, or `ERR_JWT_CLAIM_VALIDATION_FAILED` — never the token itself.
7. `app.listen(PORT, '127.0.0.1', ...)` binds the API only to localhost port `3001`.

Create `backend/server.js`:

```js
import express from 'express'
import { createRemoteJWKSet, jwtVerify } from 'jose'

const PORT = Number(process.env.PORT ?? 3001)
const KEYCLOAK_URL = process.env.KEYCLOAK_URL ?? 'http://localhost:8080'
const REALM = process.env.KEYCLOAK_REALM ?? 'training'
const CLIENT_ID = process.env.KEYCLOAK_CLIENT_ID ?? 'react-spa'

// The issuer must exactly match the "iss" claim inside tokens. Since the SPA uses
// http://localhost:8080, the backend must use the same hostname (not 127.0.0.1).
const ISSUER = `${KEYCLOAK_URL}/realms/${REALM}`

// Public keys are fetched from Keycloak's JWKS endpoint and cached/rotated automatically.
const JWKS = createRemoteJWKSet(new URL(`${ISSUER}/protocol/openid-connect/certs`))

const app = express()
app.disable('x-powered-by')

app.get('/health', (_req, res) => {
  res.json({ status: 'ok' })
})

app.get('/api/protected', async (req, res) => {
  const header = req.get('authorization') ?? ''
  const [scheme, token] = header.split(' ')

  if (scheme?.toLowerCase() !== 'bearer' || !token) {
    return res.status(401).json({ error: 'missing_bearer_token' })
  }

  try {
    // Verifies signature (via JWKS), issuer, audience, exp and nbf.
    // clockTolerance: 0 means an expired token is rejected immediately.
    const { payload } = await jwtVerify(token, JWKS, {
      issuer: ISSUER,
      audience: CLIENT_ID,
      clockTolerance: 0,
    })

    return res.json({
      message: 'Access token is valid',
      user: {
        sub: payload.sub,
        preferred_username: payload.preferred_username,
        email: payload.email,
      },
      token: {
        iat: payload.iat,
        exp: payload.exp,
        azp: payload.azp,
        aud: payload.aud,
      },
    })
  } catch (error) {
    // Return only the verification error code - never the token or full error details.
    const reason = error?.code ?? 'invalid_token'
    return res.status(401).json({ error: 'invalid_token', reason })
  }
})

app.listen(PORT, '127.0.0.1', () => {
  console.log(`Backend listening on http://127.0.0.1:${PORT}`)
  console.log(`Validating tokens from issuer ${ISSUER} with audience ${CLIENT_ID}`)
})
```

### 9.3 How the backend validation works

**What is the backend checking?** A JWT has three parts: a header (algorithm and key ID), a payload (claims such as `iss`, `aud`, `exp`, user info), and a signature. The backend reads the header to pick the right public key from Keycloak's JWKS, verifies the signature, then validates the claims. Because the payload is only Base64URL-encoded, anyone can read it — the signature is what prevents tampering.

| Check | What it protects against |
|---|---|
| `Authorization: Bearer <token>` present | Anonymous calls |
| Signature verified with Keycloak's public keys (`…/protocol/openid-connect/certs`) | Forged or tampered tokens |
| `issuer` must equal `http://localhost:8080/realms/training` | Tokens from another realm or Keycloak |
| `audience` must include `react-spa` (via the mapper from Step 2.5) | Tokens issued for a different client |
| `exp` / `nbf` with `clockTolerance: 0` | Expired or not-yet-valid tokens |
| `key` selected by `kid` from JWKS | Key rotation (keys are cached and refreshed automatically) |

The backend never trusts any check done in React. A caller can send requests with `curl` and no React at all, so the API verifies the JWT itself on every request. Errors return only stable codes such as `ERR_JWT_EXPIRED`, `ERR_JWT_CLAIM_VALIDATION_FAILED`, `ERR_JWS_SIGNATURE_VERIFICATION_FAILED` — never the token.

Optional overrides (environment variables, defaults shown):

| Variable | Default |
|---|---|
| `PORT` | `3001` |
| `KEYCLOAK_URL` | `http://localhost:8080` |
| `KEYCLOAK_REALM` | `training` |
| `KEYCLOAK_CLIENT_ID` | `react-spa` |

> **Hostname consistency:** the `iss` claim is created from the URL the browser used to reach Keycloak. Keep `http://localhost:8080` in `VITE_KEYCLOAK_URL` **and** in the backend's `KEYCLOAK_URL`. If you switch one to `127.0.0.1`, switch the other too, otherwise issuer validation fails.

### 9.4 Install and start the backend

Open a second terminal (Terminal B):

```powershell
cd .\backend
npm install
npm run dev
```

Expected console output:

```text
Backend listening on http://127.0.0.1:3001
Validating tokens from issuer http://localhost:8080/realms/training with audience react-spa
```

(`npm run dev` uses `node --watch`, so edits restart the server automatically. Use `npm start` for a plain run.)

### 9.5 Quick checks with `curl.exe`

In a third terminal (Terminal C):

```powershell
# Health check -> 200 {"status":"ok"}
curl.exe -i http://127.0.0.1:3001/health

# No token -> 401 {"error":"missing_bearer_token"}
curl.exe -i http://127.0.0.1:3001/api/protected
```

**What to expect:** `-i` tells `curl.exe` to print the HTTP status line and response headers as well as the body. `/health` should print `HTTP/1.1 200 OK` with `{"status":"ok"}`. Calling `/api/protected` without a token should print `HTTP/1.1 401 Unauthorized` with `{"error":"missing_bearer_token"}` — `401` means authentication is missing or invalid.

Note for Windows PowerShell: use `curl.exe` (not `curl`, which can be an alias of `Invoke-WebRequest`).

### 9.6 How the React app reaches the backend

```text
React  fetch('/api/protected', { Authorization: 'Bearer <access token>' })
  └─► Vite dev server http://localhost:5173  (proxy rule '/api')
        └─► http://127.0.0.1:3001/api/protected
              └─► validates JWT with Keycloak JWKS, returns JSON
```

Because the browser only talks to `http://localhost:5173`, there is no cross-origin request from the browser to the backend, so the backend needs no CORS middleware.

### 9.7 Suggested commit message

Single commit after 9.4 has installed the dependencies:

```text
feat(backend): add Express API validating Keycloak access tokens
```

Or split into dependency and server commits (run `npm install` first so the lockfile exists):

```text
# 9.1 + package-lock.json
build(backend): add Express and jose dependencies

# 9.2
feat(backend): add JWT-protected API using Keycloak JWKS
```

Ensure `backend/node_modules/` is ignored (for example add `node_modules/` to `backend/.gitignore`, or stage `backend/package.json`, `backend/package-lock.json`, and `backend/server.js` explicitly) so dependencies are never committed.

**A note on `npm install`:** it reads `backend/package.json`, downloads `express`, `jose`, and their dependencies into `backend/node_modules/`, and writes `backend/package-lock.json` recording exact versions. `node_modules/` should never be committed; `package.json` and `package-lock.json` should be.

**A note on `npm run dev`:** it executes `node --watch server.js`, so editing `server.js` restarts the backend automatically. `npm start` runs it once without watching. Keep this terminal open while testing.

---

## 10. Step 6 — Run Everything End to End

**What Step 6 does (plain English):** with Keycloak configured, the React app written, and the backend created, you now run all three processes at the same time and walk through a complete login → dashboard → protected API call. This checks that the pieces actually talk to each other (correct ports, realm, client ID, redirect URI, audience, and proxy) before you start the more detailed test cases in Step 7.

At this point you should have three long-running pieces:

| What | Where it runs | Start command |
|---|---|---|
| Keycloak + PostgreSQL | Docker, `http://localhost:8080` | `docker compose up -d` (project root) |
| Backend API | Terminal B, `http://127.0.0.1:3001` | `cd backend; npm run dev` |
| React SPA | Terminal A, `http://localhost:5173` | `cd frontend; npm run dev` |

### 10.1 Happy-path verification

1. Open a fresh browser window at **<http://localhost:5173>**.
2. Click **Login** → log in as `developer1` / `Developer1!`.
3. **Dashboard** shows `developer1`, a UUID for `sub`, `developer1@example.com`, `Authenticated`, and an `exp` about 5 minutes ahead.
4. **Token Information** shows the access token, `Bearer`, `iat`, `exp`, `Lifetime (exp - iat) = 300 seconds`, a live remaining countdown, and `Refresh Token available: Yes`.
5. **Protected API → Call protected API** returns HTTP 200 JSON similar to:

   ```json
   {
     "message": "Access token is valid",
     "user": {
       "sub": "2f0c…",
       "preferred_username": "developer1",
       "email": "developer1@example.com"
     },
     "token": {
       "iat": 1798484378,
       "exp": 1798484678,
       "azp": "react-spa",
       "aud": ["react-spa", "account"]
     }
   }
   ```

   `"aud"` containing `"react-spa"` proves the audience mapper from Step 2.5 is working. `"exp - iat"` is `300`.

If step 5 fails, check the [Troubleshooting](#14-troubleshooting) table (backend not running, audience mapper missing, issuer mismatch).

### 10.2 What "working" looks like under the hood

**How to read the Network tab:** it lists every HTTP request the browser makes. A *document* request is a page navigation (the redirect to Keycloak's login page); an *XHR*/*fetch* request is made by JavaScript in the background (the token exchange, token renewal, and API call). Checking the request payloads lets you see that PKCE is used and that no client secret is sent.

- Browser Network tab after clicking Login shows:
  - `GET /realms/training/protocol/openid-connect/auth?...code_challenge_method=S256...` (document request)
  - `POST /realms/training/protocol/openid-connect/token` (XHR/fetch) — body contains `grant_type=authorization_code` and `code_verifier`; **no `client_secret`**
  - `GET /api/protected` on `localhost:5173` with `Authorization: Bearer …` (forwarded by Vite to `:3001`)
- After about 4 minutes 30 seconds the same Network tab shows a `POST …/token` with `grant_type=refresh_token` — the automatic renewal.

### 10.3 Suggested commit message

Step 6 only runs the three processes and verifies the happy path; it changes no repository files, so there is nothing to commit. If you add an automated end-to-end test or helper script, use:

```text
test(e2e): add end-to-end check for Keycloak login and protected API
```

---

## 11. Step 7 — Required Test Cases (1–10)

**What Step 7 does (plain English):** these are manual acceptance tests for the whole authentication lifecycle. You watch the app, the browser Network/Application tabs, Keycloak's admin console, and the backend while logging in, waiting for renewal, revoking the session, logging out, and sending an expired token. Each test states the action and the expected result, so you can confirm the system really behaves as described.

### 11.1 Summary table

| # | Test case | Expected result | Detailed steps |
|---|---|---|---|
| 1 | Open the application without logging in | Login page is displayed | [Test 1](#test-1--open-the-application-without-logging-in) |
| 2 | Login with valid credentials | User is redirected to the application (Dashboard) | [Test 2](#test-2--login-with-valid-credentials) |
| 3 | Login with invalid credentials | Authentication is rejected on Keycloak | [Test 3](#test-3--login-with-invalid-credentials) |
| 4 | Inspect the Access Token | `exp` is approximately 5 minutes after `iat` (`exp - iat = 300`) | [Test 4](#test-4--inspect-the-access-token) |
| 5 | Use the application after 4 minutes 30 seconds | Token is renewed when necessary (refresh request, new `iat`/`exp`) | [Test 5](#test-5--token-renewal-after-4-minutes-30-seconds) |
| 6 | Successfully renew Access Token | User session continues without a password prompt | [Test 6](#test-6--user-session-continues-after-renewal) |
| 7 | Keycloak session expires / Refresh Token invalid | User is required to log in again | [Test 7](#test-7--session-expires-or-refresh-token-becomes-invalid) |
| 8 | Click Logout | User session is terminated and browser returns to the app | [Test 8](#test-8--logout) |
| 9 | Open the application after Logout | User is not considered authenticated | [Test 9](#test-9--open-the-application-after-logout) |
| 10 | Attempt to use an expired Access Token | Backend service rejects it with `401` | [Test 10](#test-10--backend-rejects-an-expired-access-token) |

**What the 10 tests prove, in plain English:**

| Tests | What they verify |
|---|---|
| Tests 1–3 | **Login gate:** an unauthenticated visitor sees the Login page; valid Keycloak credentials log in; wrong credentials are rejected by Keycloak and never create a session. |
| Test 4 | **Token contents and lifetime:** the Access Token contains the expected user claims and expires 300 seconds after it is issued. |
| Tests 5–6 | **Automatic renewal:** shortly before expiry, the Refresh Token is used to get a new Access Token without asking for the password again; the user stays logged in. |
| Test 7 | **Renewal failure:** if the Keycloak session is revoked or expires, the next refresh fails and the app returns to the Login page with a notice. |
| Tests 8–9 | **Logout:** clicking Logout ends the Keycloak session and returns to the app in an unauthenticated state, including after reload. |
| Test 10 | **Backend as the real security boundary:** even with a copied token, an expired token is rejected by the backend itself (not just hidden by the React UI). |

**Test setup:** Keycloak, backend (Terminal B) and frontend (Terminal A) are all running. Use a fresh browser window or Incognito window, keep DevTools open (F12), and have the Keycloak admin console available in another tab (`http://localhost:8080/admin`, `admin` / `admin`, realm `training`).

Useful DevTools filters:

- **Network tab**, filter `token` → token endpoint calls (`authorization_code` exchange and `refresh_token` renewals).
- **Network tab**, filter `protected` → calls to the backend.
- **Application tab → Local Storage / Session Storage** → `http://localhost:5173` → check that no tokens are stored.
- **Console tab** → must not contain any token strings.

---

### Test 1 — Open the application without logging in

| Step | Action | Expected result |
|---|---|---|
| 1 | Make sure you are logged out (if needed, click **Logout** in the app first). | — |
| 2 | Open a new browser window and go to `http://localhost:5173`. | The **Keycloak React SPA** login page appears with an application title and a **Login** button. |
| 3 | Observe the address bar and Network tab. | URL stays `http://localhost:5173/`; there is **no automatic redirect** to Keycloak and no `/token` request. |
| 4 | Open DevTools → Application → Local Storage / Session Storage. | No access token, refresh token, or ID token entries exist. |

**Expected result:** ✅ Login page is displayed; the user is unauthenticated.

---

### Test 2 — Login with valid credentials

| Step | Action | Expected result |
|---|---|---|
| 1 | On the login page, click **Login**. | Browser redirects to `http://localhost:8080/realms/training/protocol/openid-connect/auth?...`. The Keycloak login form for realm `training` is shown. |
| 2 | In the address bar, confirm the request parameters include `client_id=react-spa`, `response_type=code`, `code_challenge=…`, `code_challenge_method=S256`, `state=…`. | No `client_secret`; no password field in the React app. |
| 3 | Enter Username `developer1`, Password `Developer1!`, click **Sign In**. | Keycloak redirects back to `http://localhost:5173/`, briefly shows "Checking session...", then displays the **Dashboard**. |
| 4 | Check Dashboard values. | Username `developer1` (`preferred_username`), User ID a UUID (`sub`), Email `developer1@example.com`, Authentication status **Authenticated**, Access Token expiry `exp` ~5 minutes ahead. |
| 5 | Check the address bar. | `http://localhost:5173/` — the `code`/`state` parameters were removed by keycloak-js. |

**Expected result:** ✅ User is redirected to the application and sees the Dashboard.

---

### Test 3 — Login with invalid credentials

| Step | Action | Expected result |
|---|---|---|
| 1 | Log out first if you are logged in (otherwise Keycloak's SSO session will skip the login form). | You are on the app's Login page. |
| 2 | Click **Login**, then on the Keycloak page enter `developer1` with a wrong password (e.g. `WrongPassword!`) and submit. | Keycloak shows **"Invalid username or password."** and stays on the Keycloak login page. |
| 3 | Observe the browser. | You are **not** redirected back to the React app; the app remains unauthenticated; no `/token` request succeeds; no tokens are created. |
| 4 | Optional: retry with a non-existent username `nobody`. | Same rejection message. |

**Expected result:** ✅ Authentication is rejected; no session is created.

---

### Test 4 — Inspect the Access Token

| Step | Action | Expected result |
|---|---|---|
| 1 | Log in as `developer1` and open the **Token Information** tab. | Access Token, Token Type, `iat`, `exp`, Lifetime, Remaining time and "Refresh Token available: Yes" are shown. |
| 2 | `Lifetime (exp - iat)` | **300 seconds** (5 minutes). |
| 3 | Compare `Issued at (iat)` and `Expires at (exp)`. | `exp` is 5 minutes after `iat` (allowing for the few seconds between opening the page and reading). The **Remaining time** counts down every second from about `5m 00s`. |
| 4 | Optional: decode the token locally (never paste real tokens into online tools). In PowerShell: | |

```powershell
$token = 'PASTE_ACCESS_TOKEN_FROM_THE_TOKEN_INFORMATION_PAGE'
$payload = $token.Split('.')[1].Replace('-', '+').Replace('_', '/')
while ($payload.Length % 4) { $payload += '=' }
$claims = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($payload)) | ConvertFrom-Json
$claims | Select-Object preferred_username, email, sub, iat, exp, @{ n = 'expMinusIatSeconds'; e = { $_.exp - $_.iat } }, aud, azp | Format-List
```

Expected: `expMinusIatSeconds : 300`, `preferred_username : developer1`, `azp : react-spa`, `aud` includes `react-spa`.

**Expected result:** ✅ `exp` is approximately 5 minutes after `iat`.

---

### Test 5 — Token renewal after 4 minutes 30 seconds

This is the most important test. You can observe automatic renewal in the background **and/or** trigger it via an API call.

| Step | Action | Expected result |
|---|---|---|
| 1 | Log out, then log in fresh as `developer1`. Open DevTools → **Network** tab, filter `token`, clear the log. Go to the **Token Information** tab. | `iat` is "now", `exp` is +5 min, Remaining ≈ 5:00. |
| 2 | Leave the tab open (keep it visible/foreground; background tabs throttle timers). Watch Remaining count down. | No `token` request happens while more than 30 seconds remain — even though the app checks every 5 seconds. |
| 3 | When Remaining reaches about **30 seconds** (roughly 4 minutes 30 seconds after `iat`), watch the Network tab and the page. | A `POST http://localhost:8080/realms/training/protocol/openid-connect/token` appears (type `xhr`/`fetch`). In its **Payload/Form Data**: `grant_type=refresh_token`, `client_id=react-spa`, `refresh_token=…`, **no `client_secret`**. Response is `200`. The page's `iat`/`exp` jump forward ~5 minutes and Remaining resets to about `5m 00s`. No redirect to Keycloak occurs. |
| 4 | Alternative trigger via API: at remaining ≤ 30 s, open **Protected API → Call protected API**. | Renewal (`refresh_token`) happens **before** `GET /api/protected`; the API call then succeeds with `200` and the backend response shows the new `iat`/`exp`. (If you click earlier, while > 30 s remain, no renewal is needed and the still-valid token is used.) |
| 5 | Optional faster repetition (do this only as an extra drill): Realm settings → Tokens → set **Access Token Lifespan** to `1 minute` → Save. Log in again; renewal then occurs about 30 seconds after login. **Restore `5 minutes` afterwards.** | Renewal occurs ~`1m 00s - 30s = 30s` after issue. |

> Tip: timers may be slightly delayed by browser scheduling and the 5-second check interval, so renewal normally appears when Remaining is between ~25 and 30 seconds — i.e. around 4:30 after issue.

**Expected result:** ✅ When 30 seconds or fewer remain, the app calls `keycloak.updateToken(30)`, obtains a new Access Token using the Refresh Token, and updates the UI.

---

### Test 6 — User session continues after renewal

| Step | Action | Expected result |
|---|---|---|
| 1 | Continue immediately after Test 5 without logging in again. | You remain on the authenticated Dashboard/Token Information page; **no password prompt** appeared. |
| 2 | Open **Protected API → Call protected API**. | Request succeeds with `200`; the response `token.exp` equals the new expiry shown on the Token Information page. |
| 3 | Switch tabs (Dashboard ↔ Token Information) and check the Dashboard. | Still authenticated; Dashboard shows the refreshed `exp`. |

**Expected result:** ✅ The session continues seamlessly using the renewed Access Token, without re-entering credentials.

---

### Test 7 — Session expires or Refresh Token becomes invalid

The goal is to prove that when renewal is no longer possible, the app treats the user as unauthenticated.

**Option A — Recommended: revoke the session in Keycloak (no config change)**

| Step | Action | Expected result |
|---|---|---|
| 1 | Log in fresh in the app and note the time (or the `exp` in Token Information). | Authenticated, Remaining ≈ 5:00. |
| 2 | In another tab, open the admin console → realm `training` → **Users → developer1 → Sessions** tab → click **Sign out** on the listed session (or **Logout all sessions**). | The user session is removed from Keycloak. |
| 3 | Return to the app. Wait for the next renewal attempt. With a 5-minute token this happens automatically at ~4 minutes 30 seconds after the token was issued (the background check fires within ~5 s after Remaining reaches 30 s). Alternatively, click **Call protected API** once Remaining is 30 s or less to force the renewal immediately. | The refresh `POST …/token` returns `400` with `invalid_grant` ("Token is not active" / "Session not active"). keycloak-js discards the tokens and rejects. The app switches to the **Login page** with the notice: *"Your session has expired or could not be renewed. Please log in again."* |
| 4 | Click **Login**. | Keycloak asks for username and password again (the SSO session is gone). |

**Option B — Faster: temporarily shorten the Access Token Lifespan**

1. Realm settings → Tokens → **Access Token Lifespan = `1 minute`** → Save.
2. Log in fresh, then revoke the session as in Option A (step 2).
3. Within about **25–35 seconds** the background renewal fails with `400 invalid_grant` and the app shows the Login page with the notice.
4. Restore **Access Token Lifespan = `5 minutes`** afterwards.

**Option C — Let the SSO session idle out**

1. Temporarily set Realm settings → Tokens → **SSO Session Idle** to `1 minute` (or `2 minutes`) and keep Access Token Lifespan at `5 minutes`.
2. Log in fresh and do nothing for several minutes. When the idle timeout passes, the Keycloak session and its Refresh Token become invalid; at the next renewal attempt (~4:30) the refresh fails and the app shows the Login page + notice.
3. Restore **SSO Session Idle = `30 minutes`**.

> **Why doesn't the app log out the instant you revoke the session?** Access Tokens are stateless JWTs: the backend accepts them until `exp` even if the Keycloak session is gone (until the backend's JWKS changes or introspection is used). The app therefore detects the lost session at the **next renewal attempt**. The pre-API check never lets the UI use a token past its validity window.

**Expected result:** ✅ Renewal failure is detected, the user is treated as unauthenticated, the Login page is shown, and logging in again requires credentials.

---

### Test 8 — Logout

| Step | Action | Expected result |
|---|---|---|
| 1 | Log in (fresh), then click **Logout** in the app's top bar. | Browser navigates to `http://localhost:8080/realms/training/protocol/openid-connect/logout?...` (end-session endpoint with `post_logout_redirect_uri=http%3A%2F%2Flocalhost%3A5173%2F` and `id_token_hint`). |
| 2 | Observe the browser. | Keycloak ends the SSO session and redirects back to `http://localhost:5173/`, which now shows the **Login page**. |
| 3 | Check the admin console → Users → developer1 → Sessions. | No active session for `developer1` remains. |
| 4 | Optional: in DevTools → Network, look at the `logout` request. | It is the OIDC end-session request; no refresh token appears in the URL. |

**Expected result:** ✅ Keycloak session terminated and the user is returned to the React application (login page).

---

### Test 9 — Open the application after Logout

| Step | Action | Expected result |
|---|---|---|
| 1 | Immediately after Test 8, observe the page. | Login page is shown; no Dashboard. |
| 2 | Reload `http://localhost:5173` or open it in a new tab. | Login page is still shown; no tokens are requested; user is not authenticated. |
| 3 | Check DevTools → Application → Local Storage / Session Storage. | No access/refresh/ID tokens stored. |
| 4 | Click **Login**. | Keycloak shows the username/password form again (SSO session was terminated), not an automatic redirect back. |
| 5 | Close the tab and reopen `http://localhost:5173`. | Login page is displayed. |

**Expected result:** ✅ After Logout the user is not considered authenticated.

---

### Test 10 — Backend rejects an expired Access Token

This test bypasses React and calls the backend directly with an expired token, proving the backend is the real security boundary.

| Step | Action | Expected result |
|---|---|---|
| 1 | Log in as `developer1`, open **Token Information**, and copy the full **Access Token** value. (Or DevTools → Network → `protected` request → Request Headers → copy the part after `Bearer `.) | You have a token string starting with `eyJ…`. |
| 2 | Note its **Expires at (exp)** time on the Token Information page. Wait until that time has passed (at least 5 minutes after `iat`). **Do not** log out or refresh in the app (the app itself will renew its own copy at ~4:30 — that is fine; your copied string still expires at its original `exp`). | — |
| 3 | In PowerShell, call the backend directly with the expired token: | |

```powershell
$expired = 'PASTE_COPIED_ACCESS_TOKEN_HERE'
curl.exe -i http://127.0.0.1:3001/api/protected -H "Authorization: Bearer $expired"
```

Expected response:

```http
HTTP/1.1 401 Unauthorized
Content-Type: application/json; charset=utf-8
...
{"error":"invalid_token","reason":"ERR_JWT_EXPIRED"}
```

Additional checks:

```powershell
# No token -> 401 {"error":"missing_bearer_token"}
curl.exe -i http://127.0.0.1:3001/api/protected

# Tampered token (change the last few characters of any valid token) -> 401 signature failure
$tampered = 'PASTE_ACCESS_TOKEN_WITH_LAST_CHARS_CHANGED'
curl.exe -i http://127.0.0.1:3001/api/protected -H "Authorization: Bearer $tampered"
# Expected: {"error":"invalid_token","reason":"ERR_JWS_SIGNATURE_VERIFICATION_FAILED"}
```

*Faster alternative for this test:* temporarily set **Access Token Lifespan** to `1 minute`, log in, copy the token, wait ~70 seconds, run the `curl.exe` command (expect `ERR_JWT_EXPIRED`), then restore `5 minutes`.

| Step | Action | Expected result |
|---|---|---|
| 4 | Meanwhile, click **Protected API → Call protected API** in the app. | The app renews its token before the request (if within 30 s) and gets `200` — the app itself never sends an expired token. The manually copied old token is rejected. |

**Expected result:** ✅ The backend rejects expired (and tampered / missing) Access Tokens with `401`.

### 11.2 Suggested commit message

Running the 10 test cases manually does not change repository files, so there is nothing to commit. If you automate or record the results, use:

```text
# if you add automated tests
test(auth): add coverage for the 10 token lifecycle scenarios

# if you only document the results
docs: record manual test results for the 10 required scenarios
```

---

## 12. Step 8 — Security Verification

**What Step 8 does (plain English):** the tests in Step 7 show that login works. This step checks that it works **securely**: PKCE is actually used, no client secret exists in the browser, tokens are not persisted in browser storage or leaked in URLs/console/logs, the Refresh Token is never displayed, and the backend rejects bad tokens. Most of these checks are done in the browser's **DevTools** (F12): the **Network** tab shows requests and form data, the **Application** tab shows Local/Session Storage, and the **Console** tab shows JavaScript logs, which should contain no JWTs.

Run these checks after the functional tests pass.

### 12.1 Browser-side checks

| # | Check | How | Expected |
|---|---|---|---|
| 1 | Authorization request uses PKCE S256 | DevTools → Network → `auth?…` request → Params | `response_type=code`, `client_id=react-spa`, `code_challenge=…`, `code_challenge_method=S256`, `state`, `nonce`. No `client_secret`. No `response_type=token`. |
| 2 | Token exchange uses the code verifier, no secret | Network → `token` POST → Payload | `grant_type=authorization_code`, `code`, `redirect_uri`, `code_verifier`, `client_id=react-spa`; **no `client_secret`**. |
| 3 | Refresh uses the refresh token, no secret | Network → `token` POST at renewal → Payload | `grant_type=refresh_token`, `refresh_token`, `client_id=react-spa`; **no `client_secret`**. |
| 4 | No tokens in Web Storage | Application → Local Storage and Session Storage → `http://localhost:5173` | No entry contains an access/refresh/ID token (`eyJ…`). |
| 5 | No tokens in the URL | Address bar after returning from Keycloak | URL is `http://localhost:5173/`; `code`, `state`, tokens are gone. |
| 6 | No tokens in the console | Console tab, also after a renewal and after Logout | No JWT strings, no "token" dumps. (`enableLogging: false`; app code logs nothing.) |
| 7 | Refresh Token never shown | Token Information page, page source, Network responses rendered in UI | Only "Refresh Token available: Yes/No" is displayed. |
| 8 | No password field in React | Login page | Only a **Login** button that redirects to Keycloak. |
| 9 | Logout ends Keycloak session | Test 8; admin console → Users → developer1 → Sessions | Session gone; post-logout redirect returns to the app's Login page. |

> **About `kc-callback-…` in Local Storage:** during a login redirect, `keycloak-js` temporarily writes one `kc-callback-<state>` entry containing the OAuth `state`, `nonce`, PKCE `code_verifier`, and redirect URI (not tokens). It is deleted automatically when Keycloak redirects back and the callback is processed. If you abandon a login halfway, it expires after 1 hour. Access, Refresh, and ID tokens are **never** written to `localStorage` or `sessionStorage` by this app.

### 12.2 Backend and configuration checks

| # | Check | How | Expected |
|---|---|---|---|
| 10 | Backend rejects missing/expired/tampered tokens | Test 10 `curl.exe` calls | `401` with `missing_bearer_token`, `ERR_JWT_EXPIRED`, `ERR_JWS_SIGNATURE_VERIFICATION_FAILED` |
| 11 | Backend requires the correct audience | Remove the audience mapper temporarily → call API | `401` `ERR_JWT_CLAIM_VALIDATION_FAILED`; restore mapper afterwards |
| 12 | Implicit flow disabled | Admin console → Clients → react-spa → Settings, or REST check in Step 2.3 | `implicitFlowEnabled: False`, `standardFlowEnabled: True`, `publicClient: True`, `directAccessGrantsEnabled: False` |
| 13 | PKCE S256 enforced by Keycloak | Admin console → react-spa → Advanced/Capability config, or REST `attributes["pkce.code.challenge.method"]` | `S256` |
| 14 | Redirect URIs are narrow | Admin console → react-spa → Settings | Only `http://localhost:5173/*` for redirect and post-logout redirect; Web origins `http://localhost:5173` (no `*`, no unrelated origins) |
| 15 | No client secret exists | Clients → react-spa → Credentials tab | No secret is used; client authentication is Off. Nothing secret is in the frontend bundle or `.env`. |
| 16 | Backend logs contain no tokens | Terminal B output | Only the two startup lines; error responses include only error codes. |
| 17 | Access Token lifespan = 5 min | Test 4 | `exp - iat = 300` |

### 12.3 How each training security requirement is satisfied

| Requirement (training doc §8) | Where it is satisfied |
|---|---|
| Authorization Code Flow with PKCE S256 | Client config (Standard Flow On, PKCE `S256`) + `keycloak.init({ flow: 'standard', pkceMethod: 'S256' })` |
| Do not use Implicit Flow | Implicit Flow Off in Keycloak; app never requests `response_type=token` |
| Never include a Client Secret in React | Public client; frontend contains only URL/realm/clientId; verified in Network payloads |
| Do not store Tokens in Local Storage | Tokens live only in the `keycloak-js` instance in memory; verified in Test 9 / Section 12.1 |
| Use the official Keycloak JavaScript library | `keycloak-js` (`package.json`), `src/auth/keycloak.js` |
| Never log Access/Refresh Tokens | `enableLogging: false`, no `console.*` of tokens, refresh errors caught without logging, backend returns only error codes |
| Precisely configured Redirect URIs | `http://localhost:5173/*` only; Vite `strictPort: true`; `APP_URL` uses a trailing slash |
| Backend validates Access Tokens | `backend/server.js` verifies signature via JWKS, issuer, audience, `exp`/`nbf` on every `/api/protected` call |
| Refresh Token not displayed or stored | Token Information shows Yes/No only; tokens are never persisted by the app |
| HTTPS outside local development | See Section 13.1 |

### 12.4 Suggested commit message

Security verification itself changes no repository files, so there is nothing to commit. If you add a reusable checklist or script, use:

```text
test(security): add checks for PKCE, token storage, and backend validation
```

---

## 13. Step 9 — Production Notes, Cleanup & Reset

**What Step 9 is about:** the training setup intentionally uses HTTP on `localhost`, development mode, and simple passwords so you can focus on the login flow. This section explains what would change in a real deployment, how to stop the processes safely, and how to reset everything (including the all-important difference between `docker compose down` and `docker compose down -v`).

### 13.1 Beyond local development (what would change in production)

This training project is intentionally local and HTTP. For a real deployment:

1. **HTTPS everywhere:** serve the SPA, backend, and Keycloak over HTTPS. Cookies/session and tokens must never travel over plain HTTP outside localhost.
2. **Keycloak production mode:** use `command: start` (not `start-dev`), set `KC_HOSTNAME` to the public HTTPS URL, enable TLS (or terminate at a trusted reverse proxy), and use real secrets from a secret manager instead of `.env` placeholders.
3. **Redirect URIs and Web origins:** replace `http://localhost:5173/*` with the exact production origin(s) (e.g. `https://app.example.com/*` or exact callback paths) over HTTPS; remove localhost entries. No `*` web origin.
4. **Frontend hosting:** `npm run build` produces static files in `frontend/dist`; serve them over HTTPS and configure your web server to proxy `/api` to the backend (the Vite dev proxy only exists during `npm run dev`).
5. **Backend hardening:** restrict CORS to the exact SPA origin if it is on a different origin than the API, add request logging **without** Authorization headers/tokens, rate limiting, and keep `clockTolerance` small.
6. **Token lifetime policy:** keep Access Tokens short (5 minutes is reasonable); tune SSO Session Idle/Max and refresh token settings (e.g. refresh token rotation) to your risk model. For immediate revocation, add token introspection or very short lifetimes.
7. **Secrets hygiene:** exclude `node_modules/`, `dist/`, and the root `.env` (DB/admin passwords) in `.gitignore` before committing. `frontend/.env` contains only public `VITE_*` configuration and is safe to commit.

### 13.2 Stop the project

| Process | How to stop |
|---|---|
| Frontend dev server (Terminal A) | `Ctrl+C` |
| Backend dev server (Terminal B) | `Ctrl+C` |
| Keycloak + PostgreSQL | `docker compose stop` (keeps data) or `docker compose down` (removes containers, keeps the database volume) |

### 13.3 Reset to a clean state

| Goal | Action |
|---|---|
| Keep realm/client/user, just restart | `docker compose stop` then `docker compose start` |
| Full Keycloak reset (delete realm `training`, client, user, all data) | `docker compose down -v` then `docker compose up -d` → redo **Step 2** |
| Fresh login in the browser | Click **Logout** in the app (ends the SSO session). If needed, clear cookies/site data for `localhost`. |
| Fresh frontend install | Delete `frontend/node_modules` and run `npm install` in `frontend/` |
| Fresh backend install | Delete `backend/node_modules` and run `npm install` in `backend/` |

### 13.4 Suggested commit message

Stopping and resetting the project (13.2–13.3) does not change tracked files, so there is nothing to commit — `docker compose down -v` only deletes the local database volume. If you add production notes or apply the production hardening described in 13.1, commit those changes as:

```text
docs: document production hardening and reset procedure
```

If you apply configuration changes rather than docs, use:

```text
chore(config): prepare Keycloak and Vite settings for production
```

---

## 14. Troubleshooting

| Symptom | Likely cause | Fix |
|---|---|---|
| Keycloak login shows **"Invalid parameter: redirect_uri"** | Vite is running on another port (e.g. 5174) or URI mismatch | Ensure `strictPort: true` and port `5173` in `vite.config.js`; free port 5173; check the client's Valid redirect URIs contain `http://localhost:5173/*` (and the login URL's `redirect_uri` is `http://localhost:5173/`). |
| **"Client not found"** / **"Invalid client"** | Wrong `clientId` or wrong realm | `.env` must say realm `training`, client `react-spa`; client must exist in realm `training` (not `master`). Restart Vite after changing `.env`. |
| Login page shows **"We are sorry... Invalid username or password"** even with the right password | User not created in `training` realm, wrong password, or disabled | Re-check `developer1` / `Developer1!` in realm `training`; user Enabled; reset password as **non-temporary**. |
| User is forced to set a new password at first login | Password was saved as Temporary | Users → developer1 → Credentials → Set password with **Temporary: Off**; ensure no required actions remain. |
| Keycloak redirects back with **"Invalid parameter: code_challenge_method"** / PKCE error | Client expects S256 but the app did not send PKCE | Ensure `pkceMethod: 'S256'` in `src/auth/keycloak.js` (default in keycloak-js 26, but keep it explicit). |
| Browser console: CORS error on `POST /realms/training/protocol/openid-connect/token` (no `Access-Control-Allow-Origin`) | Web origins missing the SPA origin | Clients → react-spa → Settings → **Web origins** = `http://localhost:5173` → Save. |
| **`A 'Keycloak' instance can only be initialized once`** | `keycloak.init()` called more than once (e.g. calling it directly instead of `initKeycloak()`) | Always use `initKeycloak()` from `src/auth/keycloak.js`; never call `keycloak.init()` elsewhere. |
| Page stuck on **"Checking session..."** or bounces back to Login after Keycloak login | Token exchange failed: CORS/Web origins, wrong realm/client, Keycloak not reachable, or callback state lost | Open DevTools → Network → `token` request: check status/response (`invalid_grant`, CORS). Verify Step 2 client settings and `.env`; restart Vite after `.env` changes; confirm `docker compose ps`. |
| After login, the app returns to the Login page with a notice | Refresh failed, or session was revoked/expired before init | Log in again; check Keycloak is reachable; check the browser clock is roughly correct. |
| Backend returns **`401 {"error":"invalid_token","reason":"ERR_JWT_CLAIM_VALIDATION_FAILED"}`** | Audience mapper missing, or issuer mismatch | Complete Step 2.5 (Audience mapper `react-spa` added to access token). Ensure Keycloak is opened as `http://localhost:8080` in both frontend and backend (not a mix of `localhost`/`127.0.0.1`). |
| Backend returns **`ERR_JWKS_NO_MATCHING_KEY`** or fetch error | Backend cannot reach Keycloak JWKS / wrong `KEYCLOAK_URL` | Verify `http://localhost:8080/realms/training/protocol/openid-connect/certs` returns JSON; confirm realm name; keep backend `KEYCLOAK_URL=http://localhost:8080`. |
| Backend returns **`401 missing_bearer_token`** | Request sent without `Authorization` (or clicked API while backend not running) | Use the app's **Protected API** page or `curl.exe -H "Authorization: Bearer <token>"`. Confirm backend is running on `127.0.0.1:3001` and Vite proxy target matches. |
| **Protected API** page says *Could not reach the backend* | Backend not started | Terminal B: `cd backend; npm run dev` (expect "Backend listening on http://127.0.0.1:3001"). |
| **Dashboard Email shows `-`** | `email` not present in access token | Check the access token via the PowerShell decode; in Keycloak ensure the `email` client scope is assigned (Clients → react-spa → Client scopes) and its mapper adds the email claim to the access token. |
| Token is not renewed at ~4:30 | Tab was in background (timers throttled), or access token lifespan was not saved as 5 minutes | Bring the tab to the foreground; check Network `token` at ≤30 s remaining; click **Call protected API** at ≤30 s (renews before request); verify Realm settings → Tokens → Access Token Lifespan = 5 minutes. |
| App shows *"Your session has expired…"* immediately after login | Access Token lifespan saved in seconds instead of minutes (e.g. `5` meaning 5 seconds), or the user session was revoked | Set Access Token Lifespan to `5` **Minutes**; check the system clock; log in again. |
| **`Port 5173 is already in use`** (strictPort) | Another Vite instance is running | Stop the other dev server, or find its PID with `Get-NetTCPConnection -LocalPort 5173 -State Listen` (column `OwningProcess`) and stop it with `Stop-Process -Id <pid>`. |
| `docker compose up -d` fails: port 8080 already allocated | Another service uses 8080 | Stop that service (or the old Keycloak container): `docker ps`, `docker compose down`, then `docker compose up -d`. |
| Keycloak container restarts repeatedly; logs show `password authentication failed for user "keycloak"` or "connection was closed unexpectedly" | `POSTGRES_PASSWORD` in `.env` was changed after the volume was initialized; PostgreSQL kept the old password | Restore the password the volume was created with (currently `admin`), or reset with `docker compose down -v` and `docker compose up -d` (then redo Step 2). Verify with `docker compose ps` and `docker compose logs --tail=50 keycloak`. |
| Keycloak container exits / admin login fails | Containers not started yet, or admin password does not match the one created at first start | `docker compose ps`; `docker compose logs keycloak`; admin password is `KC_ADMIN_PASSWORD` from `.env` (`admin`) when the database was first initialized. Changing `.env` later does not update the existing admin password; reset the volume only if you can lose all Keycloak data. |
| `npm run dev` in `frontend` fails (`Missing script: "dev"`) or Vite is not found | Step 3.1 was not completed (`frontend/package.json` still contains only `keycloak-js`, with no React/Vite dependencies or scripts), or you are in the wrong folder | Complete Step 3.1 from `frontend/` to install React/Vite and add the `dev`/`build`/`preview` scripts, then run `cd frontend; npm run dev`. |
| PowerShell `curl` behaves oddly / shows HTML | `curl` is an alias for `Invoke-WebRequest` | Use `curl.exe` explicitly. |

---

## 15. Appendix — Final Structure, Cheat Sheet & Requirement Mapping

### 15.1 Final project structure

```text
KeyCloak-Auth-System/
├── .env                         # Docker Compose secrets for local dev (Postgres + Keycloak admin)
├── compose.yml                  # postgres:17 + keycloak 26.8.4 (already existed)
├── README.md                    # this guide
├── backend/
│   ├── package.json             # express, jose; scripts: start, dev
│   ├── package-lock.json        # created by npm install
│   ├── node_modules/
│   └── server.js                # GET /health, GET /api/protected (JWT validation)
└── frontend/
    ├── .env                     # VITE_KEYCLOAK_URL / REALM / CLIENT_ID
    ├── .gitignore
    ├── index.html               # <title>Keycloak React SPA</title>, #root mount point
    ├── package.json             # react, react-dom, keycloak-js, vite, @vitejs/plugin-react; scripts: dev, build, preview
    ├── package-lock.json
    ├── vite.config.js           # port 5173, strictPort, /api proxy -> 127.0.0.1:3001
    └── src/
        ├── App.css
        ├── App.jsx              # loading / LoginPage / authenticated tabs
        ├── index.css
        ├── main.jsx             # React entry point (createRoot + <App />)
        ├── auth/
        │   ├── AuthProvider.jsx # auth state, 5 s renewal timer, session-loss handling
        │   ├── context.js       # AuthContext + useAuth()
        │   ├── keycloak.js      # single Keycloak instance, init, login, logout, updateToken(30)
        │   └── tokens.js        # countdown/time formatting helpers
        ├── components/
        │   ├── Dashboard.jsx    # preferred_username, sub, email, auth status, exp
        │   ├── Layout.jsx       # top bar: tabs + Logout
        │   ├── LoginPage.jsx    # app name + Login button (no password inputs)
        │   ├── ProtectedApi.jsx # refresh-if-needed, then call backend with Bearer token
        │   └── TokenInfo.jsx    # token type, iat, exp, remaining, refresh available Yes/No
        └── hooks/
            └── useNow.js        # 1-second tick for live countdowns
```

### 15.2 Command cheat sheet

| Action | Command (from project root unless noted) |
|---|---|
| Start Keycloak + PostgreSQL | `docker compose up -d` |
| Check containers | `docker compose ps` |
| Keycloak logs | `docker compose logs -f keycloak` |
| Install backend deps | `cd backend; npm install` |
| Run backend (watch mode) | `cd backend; npm run dev` |
| Install frontend deps | `cd frontend; npm install` |
| Run frontend | `cd frontend; npm run dev` |
| Build frontend (optional) | `cd frontend; npm run build` |
| Check backend health | `curl.exe -i http://127.0.0.1:3001/health` |
| Call backend without token | `curl.exe -i http://127.0.0.1:3001/api/protected` |
| Call backend with token | `curl.exe -i http://127.0.0.1:3001/api/protected -H "Authorization: Bearer <token>"` |
| Stop everything | `Ctrl+C` in both dev terminals; `docker compose stop` |
| Reset all Keycloak data | `docker compose down -v` then `docker compose up -d` |

**URLs and credentials (local training only):**

| Item | Value |
|---|---|
| React app | `http://localhost:5173` |
| Keycloak admin console | `http://localhost:8080/admin` |
| Keycloak realm issuer | `http://localhost:8080/realms/training` |
| OIDC discovery | `http://localhost:8080/realms/training/.well-known/openid-configuration` |
| JWKS | `http://localhost:8080/realms/training/protocol/openid-connect/certs` |
| Backend health | `http://127.0.0.1:3001/health` |
| Keycloak admin | `admin` / `admin` (from `.env`) |
| Test user | `developer1` / `Developer1!` |
| Realm / Client ID | `training` / `react-spa` |

### 15.3 Training requirement → implementation map

| Training document section | Where it is covered |
|---|---|
| §2 Technical requirements (Keycloak, Docker, React, Vite, OIDC, Auth Code, PKCE S256, public client, 5-min token, refresh enabled, realm `training`, client `react-spa`) | Sections 1, 5, 6, 7, 8 |
| §3 Keycloak configuration (1–11) | Step 2: 6.1 realm, 6.2 token lifespan, 6.3 client + PKCE + flow flags + URIs/Web Origins, 6.6 user `developer1` |
| §3 Client configuration table | 6.3 + REST verification snippet |
| §4 Access Token 5 minutes | 6.2, verified in Test 4 |
| §4 Refresh token received, used before expiry, no password re-entry, redirect on failure, never displayed/stored | 8.1 (`ensureFreshToken`), 8.4 (timer + failure handling), 8.9 (Yes/No only), Tests 5–7, Section 12 |
| §5.A Login page (app name, Login button, redirect, no passwords in React) | 8.6 `LoginPage.jsx` |
| §5.B Dashboard (`preferred_username`, `sub`, `email`, auth status, `exp`) | 8.8 `Dashboard.jsx` |
| §5.C Token info (Access Token, type, issue, expiry, remaining, refresh availability only) | 8.9 `TokenInfo.jsx` |
| §5.D Logout (button, Keycloak session termination, redirect back) | 8.7 `Layout.jsx` → 8.1 `logout()` → `post_logout_redirect_uri`; Test 8 |
| §6 Token lifecycle testing scenario | 8.17 explanation + Tests 1–10 |
| §7 Renewal implementation requirements (official lib, check before API, `updateToken(30)`, new token used, failure handling, no expired token, no uncontrolled concurrency) | 8.1, 8.4, 8.10, 8.17 |
| §8 Security requirements | Section 12 + 13.1 |
| §9 Required test cases (1–10) | Section 11 |

### 15.4 Definition of done

- [ ] Keycloak and PostgreSQL run via `docker compose up -d`; admin console reachable
- [ ] Realm `training`, client `react-spa` (public, Standard Flow, PKCE S256, no implicit, no direct grants), audience mapper, and user `developer1` configured
- [ ] Frontend app lives directly in `frontend/` with React and Vite installed, npm scripts added, `keycloak-js` present, `.env` created, and `vite.config.js` created
- [ ] React SPA: login page, dashboard, token information page, logout, automatic renewal (`updateToken(30)`), failure handling — implemented as in Step 4
- [ ] Backend running on port 3001, validating access tokens against Keycloak JWKS, issuer, audience, expiry
- [ ] All 10 required test cases pass with the expected results
- [ ] Security verification (Section 12) passes: no tokens in localStorage/sessionStorage/console/logs, no refresh token displayed, no client secret in the browser
- [ ] You can explain the full lifecycle: Authorization Code + PKCE → tokens → 5-minute access token → `updateToken(30)` at ≤30 s remaining → refresh token → failure → login page → logout via Keycloak end-session

---

*End of README.*







