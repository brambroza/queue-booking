# Marketing screenshots

Captures the real product UI (portal, LIFF, signage) for the landing page, use-case
pages and blog. Output goes to `public/images/product/*.webp`.

## Setup

Add these to `.env.local` (gitignored):

```
SCREENSHOT_BASE_URL=http://localhost:3000
SCREENSHOT_EMAIL=
SCREENSHOT_PASSWORD=
SCREENSHOT_SHOP_KEY=
```

Use a demo shop account. Every customer name visible in that shop must be fictional,
because the portal screenshots show the shop's real rows.

Install the browser once:

```bash
npx playwright install chromium
```

## Run

```bash
npm run dev                          # in another terminal, if the base URL is localhost
npm run screenshots                  # all shots
npm run screenshots -- liff-services # one or more by name
```

Requires Node 22.18+ (the script is TypeScript run by Node's type stripping).

## What the script does and does not do

- Logs in through the real `/login` form, once, and reuses the session.
- Forces light mode, Thai locale and Bangkok time.
- **Blocks every non-GET request to `/api`.** It never creates, moves, calls or cancels
  a booking. Blocked requests are printed as `blocked POST /api/...`.
- LIFF pages run outside LINE with a stubbed `window.liff`. `POST /me` upserts a LINE
  user, so it is answered from a fixture instead of reaching the server. The customer
  name and the queue on the "my queue" shot therefore come from the fixture in
  `capture.mts`; services, resources and slots come from the demo shop.
- LINE chat, Flex messages and bank apps are not web pages of this app and cannot be
  captured here. Those images need a manual capture from a phone.

## Adding a shot

Add an entry to `SHOTS` in `shots.mts`. `clickTexts` and `clickSelectors` may only
walk through UI navigation (tabs, option cards, "next", an edit icon); never a
button that saves.

Per-shot options beyond the basics:

- `business` — serve this sample catalog even without `--business`, so a LIFF shot
  has services and slots when the demo shop has none. `dir` still decides the folder.
- `patch` — functions `(body, { today, shopKey }) => body` applied to a read
  endpoint's response after `routes` and the sample catalog. Use it for dates
  relative to today (booking windows, release countdowns). `{shopKey}` in the path
  is replaced at run time.
- `scrollMargin` — pixels kept above `scrollToText`.
- `fixedDate` — pretend the capture day is this Bangkok date (`YYYY-MM-DD`): the page's
  clock and the sample data (`ctx.today`) both use it, so a document's screens share one
  date on every run. Combine with `fixedTime` for the hour.

## Blog: booking window (`window-*`)

Four shots for the events-and-courses blog post, written to
`public/images/product/booking-window/`: the branch form with an event date range,
the LIFF calendar limited to those days, the calendar capped one week ahead, and
the waiting-room countdown. They use the `workshop` sample business and dates
relative to the capture day, so re-run them when the dates in the images get old.

```bash
npm run screenshots -- window-portal-branch-form window-liff-event-days window-liff-advance-1w window-liff-waiting-room
```

## Blog: signage scenes (`scene-*`)

Nine shots for the illustrated signage post, written to
`public/images/product/signage-scenes/`: the real `/display` page on sample feeds
(`shots-signage-scenes.mts`). The per-shot option
`fixedTime` freezes the browser clock at 18:30 Bangkok time, so the boards read the
same on every run.

```bash
npm run screenshots -- scene-cover scene-lane-before scene-lane-after scene-timeline scene-route scene-floor scene-invite scene-flap scene-timeline-portrait
```

## Blog: pet grooming, car care, sheet signage (`pet-*`, `carcare-*`, `sheet-*`)

Seven shots for the 2026-11-06 blog posts (`shots-blog-services.mts`), written to
`public/images/product/pet-grooming/`, `car-care/` and `sheet-signage/`. Display
shots use sample feeds (clock fixed at 18:30, like `scene-*`); LIFF shots use the
`pet` and `car-care` sample catalogs. No portal login needed.

```bash
npm run screenshots -- pet-display-lane pet-liff-services pet-liff-slots carcare-display-timeline carcare-liff-services sheet-display-board sheet-display-flap
```

## Shop's own order guide (`sog-*`)

Eight LIFF screens for `docs/guides/shop-order-guide.html` (built into a PNG by
`docs/guides/build-shop-order-guide.sh`): a customer books a table, orders ahead,
checks in, orders at the table and asks for the bill. Unlike the other sets these
show the REAL shop named by `SCREENSHOT_SHOP_KEY` (theme, logo, services, menu
photos); the customer, the queue and the orders are fixtures and every write is
answered by the script. They are written to `docs/guides/images/shop-order-guide/`,
not `public/`, because they carry one shop's menu. No portal login needed.

```bash
SCREENSHOT_SHOP_KEY=SHOP-XXXXXX npm run screenshots -- sog-liff-service sog-liff-time sog-liff-success sog-liff-queue sog-liff-preorder-menu sog-liff-checkin sog-liff-onsite-menu sog-liff-bill
```

The poster now shows the "order and pay right after booking" flow, which adds
`sog-liff-book-order`, `sog-liff-book-pay`, `sog-liff-book-slip`,
`sog-liff-onsite-paid` and `sog-liff-bill-paid`. Both shop switches are set in
the `/meta` fixture only, and the QR is a sample that pays nobody.


For another shop, change the two dishes (`DISH_A`, `DISH_B`) in
`shots-shop-order-guide.mts` to names from its menu, and the shop name, logo and
step text in the HTML. The story assumes the shop has pre-order on and takes
payment at the counter.

## Shop's own package guide (`pkg-*`)

Six LIFF screens for `docs/guides/package-booking-guide.html` (built into a PNG by
`docs/guides/build-package-booking-guide.sh`): a customer who holds a prepaid hour
package books two rounds on a court, pays with the package and sees the hours left.
Like `sog-*` they show the REAL shop named by `SCREENSHOT_SHOP_KEY` (service, courts,
photos); the customer, the package, the queues and every write are fixtures, and every
slot is shown as free. Written to `docs/guides/images/package-booking-guide/`. No
portal login needed.

```bash
SCREENSHOT_SHOP_KEY=SHOP-XXXXXX npm run screenshots -- pkg-liff-before pkg-liff-court pkg-liff-time pkg-liff-pay pkg-liff-success pkg-liff-after
./docs/guides/build-package-booking-guide.sh
```

For another shop, change the court, rounds and package in `shots-package-guide.mts`
and the shop name and step text in the HTML.

## Before using a new image

Open it and check: no real names or phone numbers, no loading state, light mode,
Kanit font rendered.

## Setup-guide screenshots (`guide-*`)

The shots named `guide-*` feed `docs/guides/line-setup-guide.html` (built into
`public/docs/line-setup-guide.pdf` by `docs/guides/build.sh`, which is also the file
attached to the "setup guide" onboarding email). They write to
`public/images/product/guide/` and use three per-shot options:

- `dir` — sub-folder under `public/images/product/`.
- `routes` — JSON served for read endpoints, so a page shows a state the demo shop is
  not in (the dashboard checklist at 3 of 5). Writes stay blocked.
- `showBaseUrlAs` — text swap of `SCREENSHOT_BASE_URL` for the public origin, so webhook
  and LIFF URLs captured from localhost read as `https://queuebooking.com`.

LINE OA Manager / Developers Console screens cannot be captured here; the list of
hand-made captures the guide expects is in `docs/guides/line-screenshots-needed.md`.

```bash
npm run screenshots -- guide-dashboard-checklist guide-branches guide-services guide-working-hours guide-line-settings guide-line-setup
./docs/guides/build.sh
```

## Payment guide (`pay-*`)

Eight shots for `docs/guides/payment-booking-guide.html` (built into
`public/docs/payment-booking-guide.pdf` by `docs/guides/build-payment-guide.sh`),
written to `public/images/product/payment-guide/`. Defined in `shots-payment.mts`
with the `badminton` sample and fictional payee details. Two more per-shot options:

- `writes` — answers for write requests the shot walks past (here "ยืนยันจองคิว"
  and `payment/status`), so the "รอชำระเงิน" screen can be captured. The request
  is answered by the script and never reaches the server; other writes stay blocked.
- `me` — body for LIFF `POST /me` (a queue waiting for payment or slip review).
- `delayMs` — wait before the capture (the booking toast covers the header).

```bash
npm run screenshots -- pay-portal-settings pay-portal-services pay-liff-pick-slot pay-liff-awaiting-payment pay-liff-my-queue-unpaid pay-liff-slip-review pay-portal-slip-inbox pay-portal-slip-review
./docs/guides/build-payment-guide.sh
```

## Restaurant booking flow (`rf-*`)

Ten shots for `docs/guides/restaurant-booking-flow.html`, the proposal document that
walks a restaurant owner through one customer booking a table (built into
`public/docs/restaurant-booking-flow.pdf` by `docs/guides/build-restaurant-flow.sh`),
written to `public/images/product/restaurant-flow/`. Defined in
`shots-restaurant-flow.mts` with the `restaurant` sample and a fixed story day
(Friday 4 Dec 2026, queue A012 at โต๊ะ 3), so no portal login is needed. The queue
screen is answered from a sample feed, like `scene-*`.

The LINE cards and the rich menu of the same story are not web pages; they are drawn
with the app's own builders by `docs/guides/restaurant-flow-line.mjs`.

```bash
npm run screenshots -- rf-liff-service rf-liff-table rf-liff-date rf-liff-time rf-liff-success rf-liff-my-queue rf-liff-checked-in rf-liff-called rf-liff-order rf-signage-tv
node docs/guides/restaurant-flow-line.mjs
./docs/guides/build-restaurant-flow.sh
```

## Cancellation policy guide (`cp-*`)

Five LIFF screens for `docs/guides/cancel-policy-guide.html` (built into a PNG by
`docs/guides/build-cancel-policy-guide.sh`): the terms above the confirm button, the
paid queue with its cancel button, the credit on the member page, the next booking
paid with credit, and the success screen. Sample business `badminton`; the policy,
the payee, the credit and the booking are fixtures. The three portal images of the
same guide (settings card, staff cancel dialog, customer credit dialog) are captured
by `docs/guides/capture-cancel-policy-portal.mjs` from the dev-only page
`/dev-preview/cancel-policy` (real components, API answered by the script), so no
portal login is needed.

```bash
npm run screenshots -- cp-liff-summary cp-liff-queue cp-liff-credit cp-liff-use-credit cp-liff-success
node docs/guides/capture-cancel-policy-portal.mjs http://localhost:3000
./docs/guides/build-cancel-policy-guide.sh
```
