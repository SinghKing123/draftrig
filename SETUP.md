# Putting Draftrig online

Written for someone doing this for the first time. Every step says what it costs
and whether it can be undone.

The app works with **none** of this done. It runs locally, and projects save in
the browser. Accounts and cloud sync are additive. Do these steps when you want
them, not before.

---

## 1. Run it on your machine

```bash
npm install
npm run dev
```

Open <http://localhost:5173>. The landing page is at `/`, the editor at `/app`.

**Cost:** nothing.

---

## 2. Put it on the internet, free

Draftrig is a static site, so hosting is free. Two accounts, both free, and
about fifteen minutes.

**GitHub** holds the code. **Cloudflare Pages** watches GitHub, and every time
you push it rebuilds the site and publishes it. You never upload anything by
hand. Cloudflare also sells domains at cost, so the same account covers step 4.

### 2a. Put the code on GitHub

Make an account at [github.com](https://github.com) if you have not. Then, in
this folder:

```bash
gh auth login                      # opens a browser, once
gh repo create draftrig --private --source=. --remote=origin --push
```

A **private** repo is the right default. Nothing here is secret — `.env` is
ignored and never committed — but there is no reason to publish an unfinished
product, and you can flip it to public later in one click.

Without the `gh` command, do the same thing by hand: create an empty repo on
github.com (no README, no .gitignore — this folder already has both), then:

```bash
git remote add origin https://github.com/YOUR-USERNAME/draftrig.git
git push -u origin main
```

### 2b. Connect Cloudflare Pages

1. Make an account at [dash.cloudflare.com](https://dash.cloudflare.com).
2. **Compute (Workers & Pages) → Create → Pages → Connect to Git**, authorise
   GitHub, and pick the repo.
3. Cloudflare asks for build settings. They are:

   | Field | Value |
   |---|---|
   | Framework preset | `Vite` (or None — the two below are what matter) |
   | Build command | `npm run build` |
   | Build output directory | `dist` |

4. **Save and Deploy.**

The first build takes two or three minutes. You get a URL like
`draftrig-x7y.pages.dev`, and from then on every push to `main` redeploys.
Pushes to any *other* branch get their own preview URL, which is the safe way
to try something without touching the live site.

The build log will show a run of `EBADENGINE` warnings from the Supabase
packages, which ask for Node 22. They are warnings, not errors, and the build is
pinned to the version it is actually tested on. Ignore them.

**Cost:** free. Cloudflare Pages has no bandwidth limit on static files, and
500 builds a month — you will not come close.

### What the repo already does for the host

Four files matter here, all of them already in place:

| File | Why |
|---|---|
| `wrangler.jsonc` | Tells `wrangler deploy` what to upload. Without it wrangler detects Vite, tries to configure the project itself, and refuses below Vite 6. `not_found_handling` is also what serves the app for *every* path, so refreshing on `/app/some-id` works — that path exists inside the app, not on disk. |
| `public/_headers` | Caches fingerprinted assets forever and `index.html` never, so a deploy is visible immediately and repeat visits are instant. |
| `.nvmrc` | Pins Node 20 for the build. Cloudflare's default is older and the build fails on it. |
| `package-lock.json` | Cloudflare runs `npm ci`, which installs exactly this and fails if it disagrees with `package.json`. Commit it whenever you add a dependency. |
| `worker/index.ts` | Everything under `/api`: Drafter's model proxy, credits and billing (steps 3d and 5). `run_worker_first` in `wrangler.jsonc` sends `/api/*` here before the static files, so the route is not swallowed by the catch-all above. |

`vercel.json` and `netlify.toml` are still there and still correct. They cost
nothing and mean you are not locked in.

**If you ever move to Cloudflare Pages**, add `public/_redirects` back with the
single line `/*  /index.html  200`. Pages needs it to serve the app on paths
that are not files; Workers does the same job through `not_found_handling` and
actively rejects that rule, because it strips `.html` and `/index` from URLs
and so reads the rule as redirecting to itself forever.

---

## 3. Turn on accounts

This is what makes sign-in and cloud-saved projects work.

### 3a. Create the database

1. Go to [supabase.com](https://supabase.com) and create a project. Pick a
   region near your users. Save the database password somewhere safe.
2. Open **SQL Editor → New query**, paste the whole of `supabase/schema.sql`,
   and run it.

That creates two tables. The important part is the row-level security policies:
they are enforced by the database itself, so no bug in the app can leak one
user's projects to another. That is worth understanding, it is the difference
between "we check permissions in code" and "the database refuses".

### 3b. Let people sign in with Google

1. In Supabase: **Authentication → Providers → Google**, and switch it on. Leave
   the page open, you need the **Callback URL** it shows you.
2. In [Google Cloud Console](https://console.cloud.google.com): create a
   project, then **APIs & Services → Credentials → Create Credentials → OAuth
   client ID**, type **Web application**.
   - **Authorised JavaScript origins:** your site URL, and `http://localhost:5173`
   - **Authorised redirect URIs:** the callback URL Supabase showed you
3. Copy the Client ID and Client Secret back into Supabase, and save.
4. In Supabase **Authentication → URL Configuration**, set **Site URL** to your
   deployed address, and add `http://localhost:5173/**` under redirect URLs so
   sign-in works while you develop.

### 3c. Give the app the keys

In Supabase, **Project Settings → API**, copy the **Project URL** and the
**anon public** key.

Locally, create `.env.local`:

```
VITE_SUPABASE_URL=https://yourproject.supabase.co
VITE_SUPABASE_ANON_KEY=eyJ...
```

On Cloudflare: **your Pages project → Settings → Variables and secrets → Add**,
both under **Production** (and **Preview** too, if you want branch previews to
have working accounts). Then **Deployments → Retry deployment**, because
variables starting `VITE_` are baked in at build time — an existing build will
not pick them up.

The anon key is *meant* to be public. It ships in the browser bundle by design.
Row-level security is what protects the data. Never put the **service role** key
anywhere near the front end; that one bypasses every policy.

**Cost:** free. Supabase's free tier covers 50,000 monthly active users.

### 3d. Turn on Drafter, the build assistant

Drafter is the chat on the dashboard and the panel on the right of the editor.
You describe a build and it searches the catalogue, places the parts, runs the
wires, reads the netlist back and simulates it.

It runs on Claude. Skip this section and nothing breaks: the chat follows a
prepared tour and the rest of the editor is unaffected.

**How use is limited.** Every reply from the model costs credits, and each
account has an allowance: 40 a day on Free, 3,000 a month on Draftrig Pro.

- The count lives in your Supabase database. A browser can read its own
  count and change nothing.
- Before the model is called, the server sets credits aside for the reply.
  Afterwards it charges what the reply really cost. Two requests sent at the
  same moment cannot both spend the same last credit.
- A reply is never longer than the credits left can pay for.
- One account can have two replies in progress at once, no more.
- There is a total for everyone: 20,000 credits a day (about $80 on the
  default model). When it is reached Drafter stops until the next day. Change
  it in the `drafter_settings` table.
- Every charge is a row in `drafter_ledger`, with the model and token counts,
  so you can see exactly where credits went.

**On your machine**

1. Get a key at [console.anthropic.com](https://console.anthropic.com).
2. Open `.env` yourself and add it, **without** a `VITE_` prefix (that prefix
   would publish it in the site's code):

   ```
   ANTHROPIC_API_KEY=your key here
   ```
3. Restart `npm run dev`.
4. Check it: `curl localhost:5173/api/drafter` answers `{"configured":true,...}`.

On localhost, with no database set up, credits are counted in memory so you can
try it. Add `DRAFTER_DEV_PLAN=pro` to `.env` to see the Pro side.

**On the deployed site**

1. In Supabase, open **SQL Editor**, paste the whole of `supabase/schema.sql`
   and run it. It is safe to run again; it adds the tables that count credits.
2. Give the Worker the key and three database values. Two are the ones the
   site is built with (`VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY`). The
   third is the `service_role` key from Supabase's **Project Settings → API**:
   it is what lets the server, and only the server, write the count. It can
   write anything in the database, so it goes into this command and nowhere
   else. Each command asks you to paste the value; it is never written to a
   file:

   ```
   npx wrangler secret put ANTHROPIC_API_KEY
   npx wrangler secret put SUPABASE_URL
   npx wrangler secret put SUPABASE_ANON_KEY
   npx wrangler secret put SUPABASE_SERVICE_ROLE_KEY
   ```

If the model key is set and any database value is missing, Drafter stays
switched off on the deployed site. That is deliberate: nothing would be
counting.

**What it costs you.** One credit is about a thousand tokens of input, with
output weighted five times, which is how Claude is priced. On the default
model, Claude Opus 5.5, a credit costs you roughly $0.004:

| Plan | Allowance | Most one account can cost you |
| --- | --- | --- |
| Free | 40 credits a day | about $0.16 a day |
| Pro | 3,000 credits a month | about $12 a month |

Set `ANTHROPIC_MODEL` to `claude-sonnet-5-5` and both figures halve. To change
an allowance, edit the row in the `drafter_plans` table in Supabase; it applies
at once. Set a monthly spend limit in the Anthropic console as well, so the
worst case is a paused feature and not a bill.

---

## 4. Point a domain at it

Every registrar sells the identical product. A `.com` costs Verisign's wholesale
fee plus ICANN's $0.18, and the difference between registrars is only how much
markup they add on top. Ignore every upsell they offer.

| Registrar  | Year one | Every year after |
| ---------- | -------- | ---------------- |
| Cloudflare | $10.44   | $10.44           |
| Porkbun    | ~$11     | ~$11             |
| Namecheap  | ~$10     | ~$15             |
| GoDaddy    | ~$1 to $5 | ~$22            |

Cloudflare sells at cost and never raises the price at renewal, which is why it
is the one to use. GoDaddy's first year is the cheapest and its renewal is the
most expensive, which is the whole business model.

Because the site is already on Cloudflare, buying the domain there makes this
step almost nothing:

1. In the Cloudflare dashboard: **Domain Registration → Register Domain**, and
   buy `draftrig.com`. Leave **WHOIS privacy** on — it is free and keeps your
   home address out of a public database.
2. **Compute (Workers & Pages) → your project → Custom domains → Set up a
   domain.** Type the domain. Cloudflare owns the DNS already, so it adds the
   record itself; there is nothing to copy and paste.
3. If you bought the domain somewhere else, Cloudflare shows you two
   nameservers to enter at that registrar instead. That takes a few hours to
   take effect and is the only slow part of any of this.
4. Update Supabase's **Site URL** and Google's **Authorised origins** to the new
   address, or sign-in will break the moment you stop using the .pages.dev URL.

HTTPS is issued automatically and renews itself. You never touch a certificate.

**Cost:** about $10.44/year, forever.

---

## 5. Draftrig Pro, the paid plan

The code for a paid plan is in place and switched off until you give it a
Stripe account. Until then the plans dialog says "Coming soon".

1. Make an account at [stripe.com](https://stripe.com). Start in **test mode**.
2. When Stripe asks how to manage tax, fraud and disputes, choose **Let us
   handle it** (Managed Payments). Stripe becomes the seller of record: it
   charges and files sales tax and VAT everywhere, screens for fraud and
   answers disputes, for an extra 3.5% per payment. The checkout code expects
   this. To sell without it, set the secret `STRIPE_MANAGED_PAYMENTS` to `off`.
3. **Product catalogue → Add product**: "Draftrig Pro", a recurring monthly
   price in USD. Give the product a **tax code** marked "Eligible for Managed
   Payments"; "Software as a service (SaaS) - personal use" fits. Without one
   the checkout will not open. A heavy user can cost you $12 a month and
   Stripe keeps about 6.4% plus 30 cents, so price it at $19 or more. Copy
   the price's id; it starts with `price_`.
4. **Developers → Webhooks → Add endpoint**, with the address
   `https://draftrig.com/api/billing/webhook` and these three events:
   `checkout.session.completed`, `customer.subscription.updated`,
   `customer.subscription.deleted`. Stripe then shows a signing secret.
5. **Developers → API keys → Create restricted key**, allowing only Checkout
   Sessions (write), Customer portal (write), Subscriptions (read) and
   Customers (read). Use this as `STRIPE_SECRET_KEY`. If it ever leaks it
   cannot move money. (If checkout answers with a permissions error, Stripe
   names the missing permission; add that one.)
6. Set the three secrets. Either paste each into Cloudflare's dashboard
   (**Workers & Pages → the project → Settings → Variables and Secrets →
   Add → Secret**), which keeps them off your computer entirely, or use the
   commands, which ask you to paste the value:

   ```
   npx wrangler secret put STRIPE_SECRET_KEY
   npx wrangler secret put STRIPE_WEBHOOK_SECRET
   npx wrangler secret put STRIPE_PRICE_ID
   ```

How it works: Upgrade sends a signed-in person to Stripe's checkout. When they
pay, Stripe calls the webhook, the Worker checks Stripe's signature and writes
their row in the `subscriptions` table, and their allowance becomes Pro's.
Cancelling or a failed payment puts them back on Free. Nobody can write that
table from a browser.

Test it with Stripe's test card before switching Stripe to live mode. This part
has not been run against a real Stripe account yet; see the note in the tests.

---

## Where things live

| Path | What it is |
|---|---|
| `src/brand.ts` | Product name and copy. Renaming is a change to this file only. |
| `src/routes/` | Landing page, sign-in, auth callback, project library |
| `src/app/App.tsx` | The editor, loaded as a separate chunk |
| `src/auth/` | Supabase client and session handling |
| `src/cloud/projects.ts` | Save and load, cloud or browser |
| `supabase/schema.sql` | Database tables and security policies |
| `tools/` | Screenshot and regression harness |

## A note on the build

The landing page is about 24 kB gzipped. The 3D engine, solver and part catalog
are in separate chunks that only download when someone opens the editor. Keep it
that way. If you find yourself importing `@/parts` or anything from `@/scene`
into a marketing route, you have just put a 3D engine on your front page.
