# Bridge Break relay

Lets players register, withdraw and find partners without a GitHub token of
their own. A Cloudflare Worker holds one token, posts only the handful of
commands players use (built from checked fields, never passed through as
typed), and signs each with a tag only the player's own browser can produce.
It also serves the tournament list through a 15-second cache, so players
share one allowance of requests instead of each network spending its own.

The site checks for the relay when it loads. If the relay does not answer,
everything works as it did before there was one.

## Setting it up

### 1. A token for the relay

GitHub → Settings → Developer settings → Personal access tokens →
**Fine-grained tokens** → Generate new token.

- Name: `Bridge Break relay`
- Expiration: the longest offered. Note the date: the relay stops posting when it expires.
- Repository access: **Only select repositories** → `ixm7/BTO`
- Permissions → Repository permissions → **Issues: Read and write**

Generate it and copy it.

### 2. The Worker

Cloudflare dashboard → **Workers & Pages** → Create → Create Worker.

1. Name it `bridge-break-relay` and Deploy the starter.
2. **Edit code**, replace everything with the contents of `worker.js`, Deploy.
3. **Settings → Variables and Secrets**, add four, then Deploy:

   | Name | Type | Value |
   |---|---|---|
   | `GITHUB_TOKEN` | Secret | the token from step 1 |
   | `REPO` | Text | `ixm7/BTO` — same capitals as the site uses |
   | `LOCK_SECRET` | Secret | any long random text, 32 characters or more. Never change it: tournament passwords and the creators list depend on it |
   | `ALLOWED_ORIGINS` | Text | `https://www.bridgebreak.org,https://bridgebreak.org` |

4. **Settings → Domains & Routes** → Add → Custom domain → `api.bridgebreak.org`.
   Cloudflare adds the DNS record itself. The cache only works on a custom
   domain, not on the `workers.dev` address.

### 3. Check

`https://api.bridgebreak.org/` should answer `{"ok":true,"repo":"ixm7/BTO"}`.
Reload the site: a player with no token now gets a **Register** button
instead of a link to the tournament's page.

## How trust works

Each browser makes a private key once and keeps it. The relay derives the
player's public tag from it (`sha256("bridgebreak:" + key)`, first 20 hex
digits) and signs every comment with that tag. The app believes a tag only on
a comment posted by the relay's own account, so nobody can speak for another
player — but a player is tied to the browser they registered from.

## Tournament creators

A player can create tournaments without a GitHub account once the owner has
added their Creator Code: their email address and six digits of their choice,
written `name@example.com/482915` (sent and kept as `name@example.com||482915`). The owner keeps the list under Settings →
Tournament Creator → Tournament Creators.

- The list is an issue labelled `bb-creators`, encrypted with a key made from
  `LOCK_SECRET`. Do not close it or remove its label. If `LOCK_SECRET` is
  changed, close that issue and add the codes again.
- To open the list the owner's browser sends the owner's own GitHub token
  here; the relay asks GitHub whose it is, and does not keep it.
- Tournaments are posted from the relay's account and say in `by` which
  player's key created them. Only that key can stop, change or delete them.
- Each creator may have 20 waiting to be played. Eight different wrong codes for one
  address in an hour and the relay stops listening for that address.

## Repeating tournaments

There is only ever one time of a repeating tournament still to come. Once it
has started, the first visitor asks the relay for the next; the relay checks
GitHub itself (it repeats, it has started, the series was not stopped, the
next is not there yet) and puts it up. If nobody entered, the same page is
moved to its next time; otherwise a copy is made. No schedule to set up.

Anybody who can make tournaments can repeat one daily or weekly. Repeating
every 15 or 30 minutes, or every 1 to 4 hours, is for the repository's owner alone.

Copies belong to the account of the relay's token, and say in `by` who the
director is. A director who cannot change such a page stops it by commenting
`/stop-repeating` on it, which the site does for them.

Free plan: 100,000 requests a day.
