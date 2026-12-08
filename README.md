# TripSplit

**Plan the route. Split the bill. Stay friends.**

TripSplit is a collaborative trip planner for groups. Everyone in the group plans a multi-stop route together, picks how to travel between stops, and logs shared expenses as the trip goes on. At the end, the app shows a full cost analysis and a settlement plan with the fewest possible payments. People who join late or leave early pay only for their part of the trip.

Built for the **GDG IIT Patna × Hack2Skill PromptWars** TripSplit challenge.

- **Live app:** https://tripsplit-bc77f7.web.app
- **Try it in one click:** open the live app and press **Open the Rajasthan demo**. It builds the sample scenario from the problem statement, with you as the trip admin.

| Landing | Summary after closing the trip |
| --- | --- |
| ![Landing page](docs/screenshots/landing.png) | ![Summary with charts and settlement](docs/screenshots/summary.png) |

| Route on a phone | Quick expense entry | Why do I owe this? | Dark mode |
| --- | --- | --- | --- |
| ![Route timeline](docs/screenshots/mobile-route.png) | ![Expense sheet with late joiner](docs/screenshots/mobile-expense.png) | ![Balance explanation](docs/screenshots/mobile-why.png) | ![Expenses in dark mode](docs/screenshots/mobile-expenses-dark.png) |

---

## Chosen vertical

**TripSplit: collaborative group trip planner with multi-stop routes and smart expense settlement** (GDG IIT Patna × Hack2Skill problem statement). The persona is a group of friends on a real trip: several stops, mixed travel modes, people who join late or leave early, and one person who usually ends up doing the maths. TripSplit is the assistant that plans the route with them and works out who owes whom, fairly and automatically.

## Approach and logic

- **Context-aware decisions, not a form.** The app reasons from the trip's context: who was on the trip at an expense's date decides who is charged; the stop you are at right now becomes the default stop for a new expense; legs much shorter than the usual time for their travel mode are flagged; a similar amount added recently is flagged as a possible duplicate.
- **Money is deterministic code.** All splitting, balances and settlement live in a pure TypeScript engine (`src/domain`) with integer paise, exact rounding and a provably minimal settlement. It is covered by unit and property-based tests. Gemini is only used for suggestions (things to do at a stop, reading a receipt photo, a trip recap) and never touches money.
- **Real-time and conflict-safe by design.** Every stop and expense is its own Firestore document, route order uses fractional keys, and edits carry a version number enforced by security rules, so simultaneous edits never silently overwrite each other.
- **Mobile first, usable offline**, because trip members use phones on patchy networks.

## How the solution works

1. Someone creates a trip (name, origin, destination, dates, currency) and shares the link, code or QR. Friends join with just a name; the server records their join time.
2. The group builds the route together: add stops anywhere, reorder, pick a travel mode for each leg. Everyone sees changes live.
3. As the trip goes on, anyone adds expenses in a few taps. The app proposes the right people for the expense date and shows each person's share before saving.
4. Balances update instantly for everyone, with a plain-language explanation of every person's balance.
5. The admin closes the trip. Everyone sees totals, per-person spend, category and day-wise charts, paid vs consumed, and the shortest list of payments to settle up, with UPI links.

## Assumptions

- An expense's **date and time** decides who shares it. A member is on the trip from their join time (inclusive) until their leave time (exclusive).
- "Split among everyone" means everyone on the trip **at the expense date**, worked out at calculation time; an admin can still include someone explicitly.
- If nobody selected was on the trip at the expense date, the payer carries the cost (so nothing is charged unfairly), and the form warns about it.
- Each trip has one base currency. Foreign-currency expenses are converted at a rate frozen when the expense is saved.
- When an equal split leaves extra paise, they go to different people per expense (seeded by the expense id), so the totals always match exactly.
- A trip needs at least one admin. Closing a trip makes the route and expenses read-only; settlement payments can still be recorded.
- Guest accounts live on one device until linked to Google.
- AI suggestions are optional. If Gemini is unavailable or slow, the app shows a fallback and every core feature keeps working.

## Contents

- [Chosen vertical](#chosen-vertical)
- [Approach and logic](#approach-and-logic)
- [How the solution works](#how-the-solution-works)
- [Assumptions](#assumptions)
- [Features](#features)
- [How the late-joiner rule works](#how-the-late-joiner-rule-works)
- [How settlement works](#how-settlement-works)
- [Edge cases from the problem statement](#edge-cases-from-the-problem-statement)
- [Tech stack](#tech-stack)
- [Architecture](#architecture)
- [Setup](#setup)
- [Environment variables](#environment-variables)
- [Testing](#testing)
- [Security](#security)
- [Extra features](#extra-features-beyond-section-4)
- [Open-source libraries used](#open-source-libraries-used)

---

## Features

### Trip and group management (4.1)
- Create a trip with name, origin, destination, dates and base currency. Origin and destination become the first and last stops.
- Invite by **shareable link**, **6-letter join code** or **QR code**. The native share sheet opens on phones.
- People can join at any time. The **server records the join time**, so nobody can backdate or post-date it.
- Mark anyone as **left from a given date and time**. Members can mark themselves; admins can mark anyone and adjust join times.
- Two roles: **Trip admin** (settings, roles, join/leave dates, close or reopen, remove people) and **Member**. Admins can promote others.
- Everyone sees the same data, **live**. Every screen listens to Firestore in real time, so a change on one phone appears on the others in about a second, no refresh needed.

### Route planning with multiple stops (4.2)
- Origin, destination and **any number of stops in between**.
- Add a stop **at any position** ("Stop here" between any two stops), edit, delete, and reorder with **drag and drop** or the up and down buttons (keyboard accessible).
- **Six travel modes** for every leg: car/cab, bus, train, flight, bike/two-wheeler, walking. Each leg can use a different mode.
- Each stop has planned arrival and departure time, **stay duration** (worked out automatically), and notes.
- Timeline shows the route like a transit map, with each leg in its travel mode's colour, plus distance and estimated travel time.

### Expense tracking (4.3)
- Title, amount, category (stay, food, transport, activities, shopping, other), date and time, who paid, and who it is split among.
- Split types: **equal** and **exact amounts** (required), plus **percentages** and **shares** (for example 2 shares for a couple).
- **Late-joiner and early-leaver rule** (see below). The admin can explicitly include someone in an earlier expense.
- **Pre-booked or fixed costs** (hotel, cab, rental, tickets) can be entered before the trip with the list of people who must pay.
- **Rounding**: shares always add up exactly to the total, to the paisa.
- Amount first: the quickest path is *amount, title, Add* (three taps). The payer defaults to you and the people default to everyone on the trip at that date.

### Live balances (4.4)
- Your balance at the top in plain words: "You get back ₹6,623" or "You owe ₹300".
- Every person's running net balance with a diverging bar.
- **Time slider** to see balances at the end of any day of the trip.
- **"Why?"** on every person: a line-by-line explanation of how their balance adds up, including which expenses they were not charged for and why.

### End-of-trip analysis and settlement (4.5)
When an admin closes the trip, the route and expenses become read-only and everyone sees:
- Total trip cost, average per person, per day, and a **per-person table** (paid, share, settled, balance).
- **Category breakdown** (donut chart) and **who spent on what** per person.
- **Day-wise spending trend** (stacked bar chart by category).
- **Paid vs consumed** for every person (grouped bar chart).
- **Running balances over the trip** (line chart).
- **Settlement plan**: who pays whom and how much, using the **proven minimum number of payments**.

### Frontend and experience (4.6)
- Own design system: colour tokens, two typefaces (Bricolage Grotesque and Instrument Sans), consistent spacing and radii. Light and dark themes.
- **Mobile first**: bottom tab bar, bottom sheets, a floating "Add expense" button, large touch targets. Desktop gets a wider two-column layout.
- Loading skeletons, empty states that tell you what to do next, clear error messages, an offline banner, and undo for deletes.

---

## How the late-joiner rule works

Every member has a `joinedAt` time and an optional `leftAt` time. A member is **on the trip at time *t*** when:

```
joinedAt ≤ t  and  (leftAt is empty  or  t < leftAt)
```

For each expense, the people who share it are worked out from the expense **date**, not from the moment it was typed in:

1. Start with the chosen people. If the expense is split with **everyone**, that means every member.
2. Drop anyone who was **not on the trip at the expense date**: they had not joined yet, or they had already left.
3. Add back anyone the **admin explicitly included** for this expense (the override in requirement 4.3.3). Only admins can do this; the security rules enforce it.
4. Split the amount among the people who remain.

Because the rule runs **when balances are calculated**, it also stays correct when things change later. If Karan is marked as leaving on Day 5, a hotel night on Day 6 that was entered before the trip stops being charged to him straight away.

**Example (problem statement section 9).** Neha joins on Day 4. The Day 2 dinner (₹2,400, "split among all") is shared by Aman, Riya and Karan only: ₹800 each. The Day 4 scooter rental (₹1,200) is shared by all four: ₹300 each. Neha's balance is −₹300, and her "Why?" screen lists the dinner and the hotel as *Not charged: joined after this expense*.

The expense form shows this before you save: people who were not on the trip at the chosen date are greyed out with "Joined Day 4", and an admin can tap them to include them.

## How settlement works

All money is stored as **integers in the smallest currency unit** (paise for INR). There is no floating-point maths anywhere in the money code.

**1. Shares that always add up.** Each expense is split with the **largest-remainder method**. Everyone first gets the rounded-down share. The few leftover paise go one each to the people with the largest remainders. For an equal split, ties are broken in an order seeded by the expense id, so the extra paisa does not land on the same person every time. Example: ₹100.00 among 3 people is ₹33.34 + ₹33.33 + ₹33.33.

**2. Net balances.** For each person: `paid − consumed + settlements sent − settlements received`. The payer's own share is subtracted from what they paid, so nobody ever owes themselves. The balances of the whole group always add up to exactly zero (this is checked by property-based tests).

**3. Fewest payments.** Only net balances matter, so **circular debts cancel out** before any payment is planned (A owes B, B owes C, C owes A: nobody pays anybody).

If the people who still owe or are owed can be split into *k* groups that each add up to zero, each group can be settled with (group size − 1) payments. That gives `n − k` payments in total, and the minimum comes from making *k* as large as possible. TripSplit finds the largest *k* exactly with a **dynamic programme over subsets** of people, then settles each group greedily (largest debtor pays largest creditor). This is exact for up to 16 people with a non-zero balance and runs in milliseconds. For bigger groups it falls back to the greedy method, which needs at most *n − 1* payments.

Example: balances `+11, +8, −8, −6, −5` need 4 payments with plain greedy matching (largest debtor pays largest creditor) but only **3** with TripSplit, because it sees that `+8, −8` and `+11, −6, −5` each add up to zero.

**4. Deterministic.** The same inputs always give the same plan. All of this lives in [`src/domain/money`](src/domain/money), which has no Firebase or React imports. Gemini is **never** used for any money calculation.

## Edge cases from the problem statement

| Scenario | What TripSplit does | Where it is tested |
| --- | --- | --- |
| Person joins mid-trip | Not charged for expenses dated before their join time, unless an admin includes them | `money.test.ts`, e2e test |
| Person leaves early | Not charged for expenses dated at or after their leave time, even ones entered earlier | `money.test.ts` |
| Split among some people | Only those people's balances change | `money.test.ts` |
| Payer is part of the split | Their own share is netted out | `money.test.ts` |
| Amounts that don't divide evenly | Largest-remainder rounding, totals match to the paisa | property test over random amounts |
| Circular debts A→B→C→A | Cancelled out; no payments | `money.test.ts` |
| Two people editing at the same time | Each stop and expense is its own document. Edits carry a version number; a stale save is rejected by the security rules and the app asks you to reopen | e2e test, rules test |
| New stop between two stops | Fractional order keys: one write, same order for everyone, even with simultaneous inserts | `route.test.ts`, e2e test |
| Travel mode changed | Saved on the leg and shown live to everyone | e2e test |

## Tech stack

| Layer | Choice | Why |
| --- | --- | --- |
| Frontend | React 19, TypeScript (strict), Vite | Fast, typed, small bundles with route-level code splitting |
| Styling | Tailwind CSS v4 with custom design tokens | One design system for light and dark |
| Database | **Cloud Firestore** | Real-time listeners, offline cache, security rules |
| Auth | **Firebase Authentication** (guest with a name, Google sign-in, guest-to-Google upgrade) | Join from a link in seconds |
| Hosting | **Firebase Hosting** | Global CDN, SPA rewrites, security headers |
| AI | **Gemini through Firebase AI Logic** | No API key in the browser; App Check protects the quota |
| Maps | Leaflet + OpenStreetMap tiles, Nominatim geocoding | No key needed, so the map never breaks |
| Charts | Recharts | Accessible SVG charts |
| Tests | Vitest + fast-check, Firestore rules unit tests, Playwright | Engine, rules and full user flows |
| CI | GitHub Actions | Lint, typecheck, unit, rules, build, e2e on every push |

## Architecture

```mermaid
flowchart LR
  subgraph Browser
    UI[React screens<br/>route, expenses, balances, people, summary]
    Hooks[Live data hooks<br/>onSnapshot listeners]
    Domain[Domain engine<br/>pure TypeScript<br/>split, eligibility, ledger, settle, route]
    UI --> Hooks
    UI --> Domain
  end
  Hooks <-->|real-time sync, offline cache| FS[(Cloud Firestore<br/>+ security rules)]
  UI -->|guest or Google| Auth[Firebase Auth]
  UI -->|suggestions only| AI[Gemini via<br/>Firebase AI Logic]
  UI -->|tiles, geocoding, FX| Ext[OpenStreetMap, Frankfurter]
```

```
src/
  domain/        Pure logic, no framework imports. Fully unit-tested.
    money/       allocate, eligibility, split, balances, settle, analytics, currency
    route/       ordering, legs, distances, timeline checks
  services/      Firebase setup, Firestore reads/writes, auth, AI, external APIs, demo seed
  hooks/         useAuth, useTripData (real-time listeners), presence
  features/      route, expenses, balances, members, summary, activity
  components/    design-system primitives (Button, Sheet, Chip, Avatar, ...)
  pages/         Home, New trip, Join, Trip
firestore.rules  Security rules (members-only access, admin-only actions, validation, versioned edits)
tests/
  rules/         Security rules tests against the emulator
  e2e/           Two-browser Playwright tests
```

**Firestore data model**

```
trips/{tripId}                 name, dates, baseCurrency, joinCode, status, memberIds[], adminIds[], budget
  members/{uid}                name, role, joinedAt, leftAt, upiId
  stops/{stopId}               name, order (fractional key), arriveAt, departAt, notes, modeToNext, lat, lng, version
  expenses/{expenseId}         title, amount (int), category, date, paidBy, splitType, participantMode,
                               participants[], weights{}, explicitIncludes[], isFixed, stopId, version
  payments/{id}                from, to, amount (int), method
  activity/{id}, comments/{id}, presence/{uid}
joinCodes/{code}               tripId, tripName
```

## Setup

Requirements: Node.js 20 or newer, Java 21 or newer (for the Firebase emulators).

```bash
git clone https://github.com/Nightwings24/tripsplit.git
cd tripsplit
npm install
```

### Run locally with the Firebase emulators (no Firebase account needed)

```bash
# terminal 1: Auth and Firestore emulators with the project's security rules
npm run emulators

# terminal 2: the app, connected to the emulators
echo "VITE_USE_EMULATORS=true" > .env.local
npm run dev
```

Open http://localhost:5173 and press **Open the Rajasthan demo**. AI suggestions are switched off in emulator mode; everything else works.

### Run against your own Firebase project

1. Create a project in the [Firebase console](https://console.firebase.google.com/).
2. **Build > Firestore Database**: create a database.
3. **Build > Authentication**: enable **Anonymous** and **Google** sign-in.
4. **Build > AI Logic**: get started with the **Gemini Developer API** (optional, for AI suggestions).
5. **Project settings > Your apps**: add a web app and copy its config into `.env.local` (see below).
6. Deploy the rules and the app:

```bash
npx firebase login
npx firebase use --add          # pick your project
npm run deploy                  # builds, then deploys hosting and Firestore rules
```

## Environment variables

Copy `.env.example` to `.env.local` and fill it in. No secret keys are needed: the Firebase web config only identifies the project, and access is controlled by the security rules and App Check.

| Variable | Required | Purpose |
| --- | --- | --- |
| `VITE_FIREBASE_API_KEY` | yes | Firebase web app config |
| `VITE_FIREBASE_AUTH_DOMAIN` | yes | Firebase web app config |
| `VITE_FIREBASE_PROJECT_ID` | yes | Firebase web app config |
| `VITE_FIREBASE_STORAGE_BUCKET` | no | Firebase web app config |
| `VITE_FIREBASE_MESSAGING_SENDER_ID` | no | Firebase web app config |
| `VITE_FIREBASE_APP_ID` | yes | Firebase web app config |
| `VITE_RECAPTCHA_ENTERPRISE_SITE_KEY` | no | Turns on App Check with Google Cloud Fraud Defense (reCAPTCHA Enterprise) to protect the Gemini quota |
| `VITE_RECAPTCHA_SITE_KEY` | no | Alternative: App Check with classic reCAPTCHA v3 |
| `VITE_GEMINI_MODEL` | no | Gemini model for suggestions (default `gemini-3.5-flash-lite`) |
| `VITE_USE_EMULATORS` | no | `true` to use local emulators |

## Testing

```bash
npm test                # 53 unit and property tests for the money engine and route logic
npm run test:coverage   # same, with coverage (about 99% of src/domain)
npm run test:rules      # 13 security-rules tests in the Firestore emulator
npm run test:e2e        # Playwright: two users in two browsers, against the emulators
npm run lint && npm run typecheck
```

The end-to-end tests play the problem statement's scenario with two real users:

1. Aman creates a trip that started five days ago and adds a Day 2 dinner.
2. Riya joins through the invite link. She is not charged for the dinner, but she is for an expense added after she joined.
3. Riya inserts a stop between two others and changes a travel mode. Aman's screen updates live.
4. Aman closes the trip. Both see the same one-payment settlement.
5. A second test opens the same expense in two browsers. The second save is rejected, so the first person's change is not lost.

## Security

- **Members only**: a trip and everything inside it can be read only by its members.
- **Joining needs the code**: the join is a single batch that creates your member record carrying the trip's current join code. The rules check the code and set the join time to the server clock.
- **Admin-only actions**: trip settings, roles, join-time changes, removing people, closing or reopening the trip, and charging someone outside their dates.
- **Validation**: amounts must be positive integers, categories and travel modes must be known values, and `createdBy` must be the signed-in user.
- **No lost updates**: every edit to a stop or expense must raise its `version` by exactly one, so a save based on an old copy is rejected.
- **Closed trips are read-only** (except recording settlement payments).
- **No secrets in the repo**: `.env*` files are git-ignored; only `.env.example` is committed. Gemini is called through Firebase AI Logic, so no Gemini key ever reaches the browser.
- **Hosting headers**: `X-Content-Type-Options`, `Referrer-Policy`, `X-Frame-Options` and `Permissions-Policy`.
- **CSV export** neutralises spreadsheet formula injection.
- AI prompts treat place names as data, and AI output is length-limited and shown as text only.

## Extra features beyond section 4

Every feature below works on the live site.

1. **One-click Rajasthan demo** that recreates the problem statement's scenario, including a stop added mid-route, a late joiner (Neha, Day 4) and an early leaver (Karan, Day 6).
2. **Provably minimal settlement** using an exact subset algorithm, with a greedy fallback for very large groups.
3. **"Why?" balance explanations** for every person, line by line.
4. **Balance time slider** to see everyone's balance at the end of any day.
5. **Real-time presence**: see who else is viewing the trip right now, and get a live notice when someone changes something.
6. **Record settlement payments** with **UPI deep links and QR codes** (members add their UPI ID), plus undo.
7. **Interactive route map** with legs coloured by travel mode, distances and travel-time estimates. Stops are located automatically.
8. **Travel-time sanity check**: warns when a planned leg is much shorter than the usual time for that mode, or when times overlap.
9. **Gemini stop guide**: places to see, local food and tips for each stop, with Google Maps links. Saved on the stop so the whole group sees it without new AI calls.
10. **Gemini receipt scan**: take a photo of a bill to fill in the title, amount, category and date. You confirm before saving; the split is always calculated by code.
11. **Gemini trip recap**: a short, shareable story of the trip written from the app's own numbers.
12. **Multi-currency expenses**: pay in any of 15 currencies; today's exchange rate is fetched (Frankfurter, ECB data) and frozen on the expense. You can type your own rate.
13. **Percent and shares splits** on top of equal and exact.
14. **Group budget** with a progress bar and an over-budget warning.
15. **Possible duplicate warning** when a similar amount was added in the last few hours.
16. **Comments** on expenses.
17. **Activity feed** of every change by anyone.
18. **Undo delete** for expenses.
19. **People without an account**: admins can add friends who are not using the app, with their own join time.
20. **Guest sign-in with just a name**, upgradable to Google sign-in later without losing trips.
21. **Exports**: CSV of all expenses with each person's share, print or save as PDF, and share the settlement to WhatsApp or any app.
22. **Spend per stop** shown on the route.
23. **Offline support**: the app shell is cached by a service worker and Firestore keeps trip data on the device; changes sync when the connection returns.
24. **Installable PWA** with app icons.
25. **Dark mode** that follows the system setting, with a toggle.
26. **Accessibility**: semantic landmarks, labelled controls, keyboard reordering, visible focus, reduced-motion support, and screen-reader text for charts.

## Open-source libraries used

Declared as required by the rules. Project scaffolded with `npm create vite` (React + TypeScript template); all application code was written during the event.

React, React Router, Firebase JS SDK, Tailwind CSS, Recharts, Leaflet and React Leaflet, dnd-kit, fractional-indexing, lucide-react, sonner, qrcode.react, clsx, tailwind-merge. Development: Vite, TypeScript, Vitest, fast-check, Playwright, @firebase/rules-unit-testing, firebase-tools, oxlint. Map data © OpenStreetMap contributors. Exchange rates from the Frankfurter API.

## License

MIT
