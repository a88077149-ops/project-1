# FindIt AI — AI-Powered Lost & Found Platform

**Tagline:** *"Lost Something? AI Helps You Find It."*

FindIt AI is a full-stack intelligent Lost & Found platform that connects lost-item owners with finders using Computer Vision, semantic NLP matching, geolocation intelligence, privacy-first ownership verification, and a 7-agent orchestration workflow.

## Architecture & Key Capabilities

### 1. Weighted AI Matching Engine
- **Computer Vision (`backend/src/ai/visionService.ts`):** Uses `sharp` to extract 64-bit difference perceptual hashes (`dHash`), 48-dimensional color-spatial feature histograms, and dominant color palettes. Automatically enriches tags via OpenAI Vision (`gpt-4o-mini`) when `OPENAI_API_KEY` is configured.
- **NLP & Semantic Similarity (`backend/src/ai/nlpService.ts`):** Builds 128-dimensional semantic embeddings combining domain synonym concept clusters (e.g., *earbuds ↔ airpods*, *smartphone ↔ iphone*, *wallet ↔ purse*) and signed n-gram feature hashing.
- **Location & Time Intelligence (`backend/src/ai/geoTimeService.ts`):** Computes Haversine distance (`km`), temporal plausibility decay, and safe civic pickup point suggestions around geographic midpoints.
- **Weighted Scoring (`backend/src/ai/matchingEngine.ts`):** Combines image similarity, semantic description similarity, category/brand/model alignment, location proximity, and time alignment into transparent confidence bands (`90–100% Very strong`, `75–89% Strong`, `50–74% Possible`, `<50% Low-priority`).

### 2. Autonomous 7-Agent Orchestration (`backend/src/agents/orchestrator.ts`)
1. `LostItemAnalysisAgent` — Extracts attributes, CV features, embeddings, and AI descriptions.
2. `FoundItemAnalysisAgent` — Analyzes found submissions while isolating encrypted private clues.
3. `MatchingAgent` — Automatically runs on every new/updated submission against open inventory.
4. `OwnershipVerificationAgent` — Generates hidden-trait questions without leaking finder clues and evaluates claimant answers with admin escalation for uncertain cases (`40–64%`).
5. `NotificationAgent` — Dispatches real-time WebSocket, In-App, Email (SMTP), and SMS (Twilio) notifications.
6. `RecoveryCoordinationAgent` — Tracks the 8-stage recovery lifecycle, safe public pickup points, QR handover tokens, and anonymous encrypted chat.
7. `FraudDetectionAgent` — Flags duplicate perceptual image hashes, duplicate report text, spam links, and rapid claim bursts.

### 3. Security & Privacy
- AES-256-GCM encryption at rest for serial numbers, phone numbers, private clues, and chat messages (`backend/src/utils/crypto.ts`).
- `bcryptjs` password hashing, JWT authentication, RBAC (`owner`, `finder`, `admin`), Helmet headers, Zod input validation, and Express rate limiting.
- Privacy consent capture and GDPR-style account deletion (`DELETE /api/auth/me`).

### 4. Frontend Features
- React + TypeScript + Tailwind CSS + Framer Motion + Leaflet (OpenStreetMap).
- Multilingual UI (**English**, **Telugu**, **Hindi**), Dark/Light mode, Voice-based dictation (`Web Speech API`), QR recovery passes, and PWA support (`manifest.webmanifest` + `sw.js`).

## Quick Local Run

```bash
# 1. Install dependencies
npm install
npm --prefix backend install
npm --prefix frontend install

# 2. Configure environment (optional: defaults work out of the box with local SQLite + local CV/NLP)
cp .env.example backend/.env

# 3. Start backend (http://localhost:4000) & frontend (http://localhost:5173)
npm run dev
```

## Automated Tests

```bash
npm test
```
