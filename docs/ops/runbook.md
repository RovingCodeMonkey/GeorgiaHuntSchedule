# Runbook: the live site

What to do with the production server, step by step. How it is built is in the
[AWS deployment plan](../plans/2026-12-aws-deployment.md); the AWS side and GitHub's settings are in
[`infra/terraform/README.md`](../../infra/terraform/README.md).

| What happened                                       | Go to                                                       |
| --------------------------------------------------- | ----------------------------------------------------------- |
| There is no server yet                              | [First deploy](#first-deploy)                               |
| The uptime check says the site is down              | [The site is down](#the-site-is-down)                       |
| A release made something worse                      | [Back to an earlier release](#back-to-an-earlier-release)   |
| Data was deleted or changed by mistake              | [Back to an earlier moment](#back-to-an-earlier-moment)     |
| A deploy says that a migration damaged the database | [A damaged database](#a-migration-damaged-the-database)     |
| The server is lost, broken or out of date           | [Rebuild](#rebuild-the-server)                              |
| The weekly restore test failed                      | [The copy in S3](#the-weekly-restore-test-failed)           |
| A pull request "seed files from the live site" came | [Seed files](#the-weekly-seed-file-pull-request)            |
| GitHub says that the package audit failed           | [Package updates](../../README.md#package-updates)          |
| A key or secret leaked                              | [Change a key](#change-a-key-or-secret)                     |
| The key to the trip photos leaked                   | [The other S3 keys](#the-email-source-file-and-photo-keys)  |
| People should get trip news on their phones         | [Notifications on phones](#notifications-on-phones)         |
| Turn AI assistants or asking nearby groups on, off  | [Feature switches](#feature-switches)                       |
| The phone with the authenticator app is lost        | [Lost phone](#the-phone-with-the-authenticator-app-is-lost) |
| How many people visit, and what do they use?        | [Visit counts](#visit-counts)                               |
| Amazon says that emails bounce, or are spam         | [Too many emails bounce](#too-many-emails-bounce)           |
| Someone reports a wrong date                        | [The contact address](#the-contact-address)                 |
| Someone wants their data, or their account gone     | [Requests about an account](#requests-about-an-account)     |
| An account belongs to a child under 13              | [A child's account](#a-childs-account)                      |

The commands are for a Unix shell; on Windows, use Git Bash. The examples use the address `huntgeorgia.rovingcodemonkey.io`.

## Getting onto the server

```bash
ssh -i ~/.ssh/ga-hunts-owner ubuntu@huntgeorgia.rovingcodemonkey.io
sudo -iu deploy
cd /opt/ga-hunts
```

- **The first time, and after every rebuild,** the server has a new host key. After a rebuild, forget the old one first with
  `ssh-keygen -R huntgeorgia.rovingcodemonkey.io`. Before answering "yes", compare the key SSH shows with the one AWS has, on your
  own computer:

  ```bash
  aws lightsail get-instance-access-details --instance-name ga-hunts --protocol ssh --region us-east-1 \
    --query 'accessDetails.hostKeys[].[algorithm,fingerprintSHA256]' --output text
  ```

- After five failed sign-ins your address is shut out for an hour.

Useful there:

| To see or do                                    | Command                                                                               |
| ----------------------------------------------- | ------------------------------------------------------------------------------------- |
| What runs, and is it healthy                    | `docker compose ps`                                                                   |
| The app's last messages                         | `docker compose logs --tail 100 app` (or `litestream`, `caddy`, `stats`)              |
| Which release runs                              | `cat .release`                                                                        |
| The last deploy, and a failed release's own log | `cat deploy.log`, `cat failed-release.log`                                            |
| Room on the disk, and memory                    | `df -h /`, `free -m`                                                                  |
| A command of the app                            | `docker compose exec app node dist/cli/<name>.js` ([list](../../README.md#deploying)) |

**Never `docker compose down -v`:** it deletes the database. Never start a second server beside the first: two that copy to the same
place in S3 ruin the copy.

## First deploy

About an hour, plus a day or so of waiting for DNS and for Amazon's answer about email.

1. **Make [the contact address](#the-contact-address) receive mail** (its steps 1 to 4, about ten minutes and an hour's wait): Amazon writes to it
   in the next part. Then do ["The first time"](../../infra/terraform/README.md#the-first-time): AWS, DNS, email, keys, and GitHub's secrets and variables.
   Among them are the trip photos' bucket and keys (`TRIP_PHOTOS_…`): without them photos are kept on the server's disk, and
   a rebuild loses them. Wait until SES has given production access. Before that, emails only reach addresses you verified there, so nobody could
   confirm a new account. To start sooner, set the variable `SIGNUP_MODE` to `invite`; blank or `open` lets anyone sign up.
2. Every merge into `main` already publishes an image. On GitHub, open the package `georgiahuntschedule` and make it **public**, so
   the server can fetch it without a password. It holds only public code and data.
3. Set the repository variable `REQUIRE_EXISTING_DB` to `false`, for this one start: there is no database yet.
4. **Actions, Rebuild environment, Run workflow.** Type `rebuild`, and leave the rest blank. It can take 20 minutes.
5. Open `https://huntgeorgia.rovingcodemonkey.io`, and try a search.
6. **Delete the variable `REQUIRE_EXISTING_DB`,** and set `DEPLOY_ENABLED` to `true`: from now on every merge deploys. Then open the
   run from step 4 again and re-run its job "deploy / Deploy", so that the server gets the change too. On the server,
   `grep REQUIRE_EXISTING_DB .env` must say `REQUIRE_EXISTING_DB=''`. If it still says `false`, look again after the next merge.
   Otherwise a failed restore could one day become an empty site.
7. **Invite yourself,** on the server:

   ```bash
   docker compose exec app node dist/cli/invite.js --email you@example.org --name "Your Name" --role admin
   ```

   It prints a link that works once, and emails it. Choose a password, then set up the authenticator app from your account page: the
   admin area opens only after that. Keep the backup codes somewhere other than the phone. Nobody else can let you back in.

8. **Actions, restore test, Run workflow.** It must pass.
9. Turn on the [uptime check](#uptime-check).
10. Turn on the [visit counts](#turn-on-the-visit-counts), and tell [Google and Bing](#google-and-bing) about the site.
11. Turn on the [weekly seed-file pull request](#the-weekly-seed-file-pull-request).
12. Turn on [notifications on phones](#notifications-on-phones).
13. **Show [the contact address](#the-contact-address) on the site** (its steps 5 and 6). The site must not open to the public without it.

Before the site opens to the public, practise each of these once on the real server: going [back to an earlier
moment](#back-to-an-earlier-moment) (and `undo`), a [rebuild](#rebuild-the-server), and going [back to an earlier
release](#back-to-an-earlier-release). The whole list is the [launch checklist](launch-checklist.md).

## Uptime check

Something outside AWS asks the site every few minutes whether it is well, and emails you when it isn't. Without it, a dead site is
noticed by its visitors, or on Monday by the restore test. It must be on before the public launch.

[UptimeRobot](https://uptimerobot.com)'s free plan is enough (checked in December 2026: 50 monitors, every 5 minutes, email). Any
service that can look for a word in the answer will do.

1. Sign up with an email address you read on your phone, and **not one at the site's own domain**.
2. New monitor, type **Keyword**:
   - URL: `https://huntgeorgia.rovingcodemonkey.io/health`
   - Keyword: `"status":"ok"`, with the quotes. Alert when it **does not exist**.
   - Every 5 minutes, and email switched on.
3. **Try it:** on the server, `docker compose stop app`. When the email has come, `docker compose start app`, and wait for the one
   that says the site is back.

`/health` says `ok` only when the app can read its database and still looks for people overdue on their trips, so this one check covers
DNS, the certificate, Caddy, the app, the database and those late notices (not whether their emails arrive). It says nothing about the copy in S3, which the weekly restore test checks.

An alert is expected during a rebuild. A deploy (about 5 seconds) and the restart after a security update (1 or 2 PM in Georgia, a
minute or two) are usually too short to cause one.

## The site is down

1. Open the site yourself, on mobile data too. If it answers, look again in five minutes.
2. **Did a deploy or a rebuild just run?** Look at Actions on GitHub, and read the last lines of the failed run.
3. **Get onto the server.** If SSH doesn't answer, look at the server in the
   [Lightsail console](https://lightsail.aws.amazon.com), and reboot it there. If that doesn't help within five minutes,
   [rebuild](#rebuild-the-server) with "The old server is broken" ticked.
4. `docker compose ps -a`, then:
   - **Something is stopped** (and no restore was cut off, see [below](#back-to-an-earlier-moment)): `docker compose up -d --no-deps litestream app caddy stats`.
   - **The app keeps restarting:** `docker compose logs --tail 100 app` says why. If a release caused it, go
     [back to the one before](#back-to-an-earlier-release).
   - **The app is healthy, and the site still doesn't answer:** `docker compose logs --tail 50 caddy`. Usually the certificate or DNS.
   - **The disk is full** (`df -h /`): `docker image prune -a` removes images that nothing uses.
5. Not clear after a quarter of an hour? [Rebuild](#rebuild-the-server). The database comes back from S3 as it was at most a few
   seconds before the end.

## Back to an earlier release

A release that doesn't start is taken back by itself. This is for one that runs, but badly.

1. Actions, **release**, open the run of the last good commit, and re-run its job "deploy / Deploy". GitHub allows that for 30 days.
   For anything older, [rebuild](#rebuild-the-server) with that commit's full id as the tag.

   **One release back is always safe. Further back only if no release in between changed the database** (nothing new in
   `API/drizzle/sqlite/`): the older code may need a column that is gone. Otherwise fix forward.

2. The next merge deploys the newest code again, so merge a fix next. If something else has to be merged first, set
   `DEPLOY_ENABLED` to `false`, and back to `true` with the fix: while it is off, the weekly restore test doesn't run either.
3. A later rebuild with a blank tag also brings the newest release back. Until the fix is in, give the tag.

The database stays as it is.

## Back to an earlier moment

For data that was deleted or overwritten by mistake. **Everything written since that moment disappears from the site, for everyone:**
accounts, marks, trips, staff edits. For one lost record it is usually better to enter it again.

1. **Find the moment.** The audit log in the admin area says when staff changed something. Take a time a minute before the mistake,
   in the last 7 days.
2. On the server, with the time as below: `-04:00` is Georgia's summer time, `-05:00` its winter time.

   ```bash
   ./restore.sh 2027-07-04T11:30:00-04:00
   ```

   It fetches that database and checks it while the site runs, and says how many accounts and hunts are in it. Then the site is down
   for about 15 seconds. If it stops before "changing over", nothing has changed.

3. **Look at the site.** To get back what you had:

   ```bash
   ./restore.sh undo
   ```

   Was it the wrong moment? `undo` first, then try another one: `undo` knows only what the very last restore replaced.

4. Run the restore test (Actions, restore test), to see that the copy in S3 goes on.

Good to know:

- What you get can be up to 30 seconds older than the time you gave, and is never newer.
- The moments before going back can still be reached afterwards. The last half minute before it may only be in `undo`, which holds
  the replaced database until the next restore or rebuild.
- An account that was deleted since that moment is back. Delete it again.
- The visit counts are a database of their own, and stay as they are.
- A lost connection doesn't stop it once it is "changing over"; `cat restore.log` shows how it went. **If the server itself stopped
  meanwhile,** `./restore.sh continue` finishes the job and starts the site. Don't start the app by hand before that.
- **Older than 7 days:** only the copies from before a migration are left, for 90 days:
  `aws s3 ls s3://ga-hunts-db/snapshots/` on your own computer lists them, and `./restore.sh pre-<…>.db` puts one back.

## A migration damaged the database

The deploy failed, and says `a migration of <tag> damaged the database`. The release before still runs, on the damaged database, and
the server refuses every deploy.

1. On the server, `cat .blocked` names the copy from just before the migration. Put it back:

   ```bash
   ./restore.sh pre-<tag>-<time>.db
   ```

   What was written since the deploy is lost, so don't wait.

2. **Fix the migration first,** in a pull request: as long as it is on `main`, the next deploy would run it again. An applied migration
   is normally never edited; this one is the exception, because no database has kept it.
3. Then `rm .blocked`, and merge the fix.

## Rebuild the server

A new server, with the database from S3. Also the way to get a new Docker, a new Ubuntu, or a changed `infra/terraform/box`. The site
is down for about ten minutes. The address stays the same.

**Actions, Rebuild environment, Run workflow:**

- type `rebuild`;
- leave the tag blank for the newest release, or give a commit's full id;
- tick **"The old server is broken"** only if it is. The workflow then goes on when it can't stop the old server first, and changes
  that weren't in S3 yet are lost (normally the last second or so).

Then look at the site, and run the restore test.

If it fails:

- **"the last changes did not reach S3":** the old server runs again. Look at `docker compose logs --tail 50 litestream` there. The key
  may be wrong, or S3 has a problem.
- **While Terraform replaces the server:** the old one is started again if it still exists. But its firewall may be shut already, and
  then the site stays down: run the rebuild again with "The old server is broken" ticked.
- **"Error acquiring the state lock":** a cancelled run left its lock. When no rebuild is running, on your own computer in
  `infra/terraform/box`: `terraform init`, then `terraform force-unlock <the ID from the message>`.
- **In the job "deploy / Deploy":** the server exists. Re-run that job alone.

## The weekly restore test failed

Every Monday GitHub restores the copy from S3 and starts the app on it. GitHub emails you when that fails. It means that a lost server
might not come back, so look the same day. The site itself is fine meanwhile.

- **"the copy is … minutes old":** on the server, `docker compose logs --tail 50 litestream`, then
  `docker compose restart litestream`. A refused key: [change it](#change-a-key-or-secret).
- **"found damage" or "broken rows":** is the live database damaged too? This should say `ok` and `[]`:

  ```bash
  docker compose exec app node -e "
    const db = new (require('better-sqlite3'))('/data/hunts.db', { readonly: true });
    console.log(db.pragma('integrity_check', { simple: true }), db.pragma('foreign_key_check'))"
  ```

  - **It does:** only the copy is bad. Make Litestream start again with a full one:

    ```bash
    docker compose stop litestream
    docker compose exec app rm -r /data/.hunts.db-litestream
    docker compose start litestream
    ```

  - **It doesn't:** go [back to a moment](#back-to-an-earlier-moment) before the damage. `restore.sh` checks what it fetches, so try
    earlier ones until it accepts one.

- **It didn't run at all:** GitHub turns schedules off after 60 days without a commit. Actions, restore test, Enable workflow.

Run the test again after any repair.

## The weekly seed-file pull request

When staff apply data on the live site, or change a place alias, the site saves the matching seed file in S3. Every Tuesday GitHub
compares those files with `API/seed/` and opens a pull request when any differ, so that a new copy of the site starts with the same
data. It never merges anything.

**Turn it on once,** at the first deploy:

1. The variables `SOURCE_ARCHIVE_BUCKET` and `SEED_SYNC_ROLE_ARN` and the two `SOURCES_…` secrets are set
   ([what GitHub needs](../../infra/terraform/README.md#what-github-needs)). Without the two variables the workflow does nothing. Set
   them before staff import anything: files saved earlier stay on the server's disk, and a rebuild loses them.
2. On GitHub: Settings, Actions, General, at the bottom: tick **Allow GitHub Actions to create and approve pull requests**.
3. **Check the first run by hand.** Apply something on the admin area's Data sources page. `aws s3 ls s3://ga-hunts-sources/seeds/` on
   your own computer should list its file. Then Actions, seed sync, Run workflow: it opens a pull request, or says "Everything is in
   git already".

**When one comes:**

1. Press **Approve workflows to run** in its merge box. GitHub holds back the checks of pull requests that a workflow made.
2. Look at the changed files. They should be what staff applied since the last one, and nothing else.
3. **"Look closely at …"** in its text means that somebody changed that file in git after the site saved its own. Merging may undo
   that change. To keep the one in git, close the pull request, and apply it on the Data sources page, where it waits for review.
4. Merge it. The site already has this data, so nothing changes there.

A closed pull request comes back the next week, as long as the files differ. While one is open, no second one is made.

**Something is missing?** `docker compose logs app | grep 'seed file not saved'` on the server says why S3 refused a file. The site
tries again every night. A refused key: [change it](#change-a-key-or-secret).

## The phone with the authenticator app is lost

First try one of the backup codes. Without them, on the server:

```bash
docker compose exec app node dist/cli/reset-mfa.js --email you@example.org
```

It removes the app and the codes from that account and signs it out everywhere. The next sign-in sets up the app again.

## Visit counts

[GoatCounter](https://www.goatcounter.com) runs on the server beside the site, at `https://stats.huntgeorgia.rovingcodemonkey.io`. No
other company gets the numbers. It sets no cookies, and keeps the page, the site someone came from, the browser and the country. The
site works the same without it, and a deploy only warns when it isn't running.

### Turn on the visit counts

The counter starts with the first deploy, but the site's pages send it nothing until step 3.

1. **The address:** `stats.` needs its DNS record, which `infra/terraform/base` makes. If you applied `base` before the record was
   added there, run `terraform init` and `terraform apply -var domain_name=huntgeorgia.rovingcodemonkey.io` in it once more. The
   plan must only add.
2. **Your password,** on the server. It asks for one, of 8 characters or more:

   ```bash
   read -rsp 'New password: ' NEW
   docker compose exec stats goatcounter db update user -find 1 -password "$NEW"
   unset NEW
   ```

   Then sign in at `https://stats.huntgeorgia.rovingcodemonkey.io` as `owner@stats.huntgeorgia.rovingcodemonkey.io`. That is only a name: no
   mail goes there, so a forgotten password is set again in this way.

3. **Set the repository variable** `STATS_URL` to `https://stats.huntgeorgia.rovingcodemonkey.io` **just before you merge something**, so
   that it goes out with a new release. Re-running the last deploy isn't enough: a browser that has been on the site before keeps its
   copy of the page, with the security header from then, until a new release replaces it. That header blocks the counter, so only new
   visitors would be counted.
4. **Leave yourself out:** sign in to the site, open the menu at the top right, and turn on "Don't count this device". Do that in every
   browser you use.
5. Open the site in a private window. The visit is in the numbers within a minute.

To stop counting, delete `STATS_URL` and re-run the deploy.

### Read the numbers

- **Pages** are addresses such as `/hunt/georgia`. **Features** are names such as "Animal: Deer" or "Sort: Distance": type "Sort:" into
  the filter box to see one kind.
- A feature is counted when someone picks it, once per visit. What the site starts with, a remembered search and a shared link aren't.
- **Not counted:** visits without a signal, browsers that ask sites not to track them (Global Privacy Control), people with a blocker,
  and search engines. So the real number is higher.
- **Links you post:** end them with `?utm_source=` and one of `gon` (the Georgia Outdoor News forum), `facebook`, `reddit`, `friends` or
  `flyer`. They are listed among the referrers, by that word. Any other word isn't counted (`LINK_SOURCES` in `Web/src/stats/track.ts`).

### Google and Bing

Once the site is live. Both are free, and need an account of yours.

1. In [Google Search Console](https://search.google.com/search-console), add a property of the type **Domain**:
   `huntgeorgia.rovingcodemonkey.io`. It gives a TXT value that starts with `google-site-verification=`.
2. Put that value in `infra/terraform/base/variables.tf`, as the default of `google_site_verification` (a pull request; it isn't
   secret). After the merge, `terraform apply` in `base` as above: the plan adds one record.
3. Press Verify, a few minutes later. Under Sitemaps, submit `https://huntgeorgia.rovingcodemonkey.io/sitemap.xml`.
4. With URL Inspection, look at five pages: the search, the harvest results and three areas.
5. In [Bing Webmaster Tools](https://www.bing.com/webmasters), choose to import from Google Search Console.

### Once a month

| Question                      | Where                                               | If it is poor                                       |
| ----------------------------- | --------------------------------------------------- | --------------------------------------------------- |
| Are the pages listed?         | Search Console, Pages                               | Check the sitemap, then the reasons Google gives    |
| What do people search for?    | Search Console, Performance                         | Often shown, rarely opened: rewrite that title      |
| Which features get used?      | Visit counts, filtered by "Sort:", "Rut:" and so on | Hardly used: make it easier to find, or simplify it |
| Which areas and animals lead? | Visit counts, pages                                 | Improve those first                                 |
| Where do people come from?    | Visit counts, referrers                             | Post again where it worked                          |
| Do people ask by county?      | Search Console, queries with "county"               | Regular demand: plan county pages                   |

Use the first full month as the baseline. While it is mostly friends, small numbers prove little: ask them too.

## Notifications on phones

People on a trip can have its news on their phones and computers: check-ins, and "Are you back?". Google, Apple, Mozilla and Microsoft
deliver them, free and without an account. They ask only that every message is signed with a key of the site's own. Until the three
settings below are set, the site offers no notifications, and emails go out as before.

### Turn on notifications

Once, after the first deploy, on your own computer:

1. Make the two keys. They belong together, so take both from the same run:

   ```bash
   npx web-push@4.0.0 generate-vapid-keys
   ```

   Keep the private one as you keep the other secrets. Never commit either, and don't paste them into an issue or a chat.

2. On GitHub, in the `production` environment:

   | Name                | Kind       | Value                                                                                                                    |
   | ------------------- | ---------- | ------------------------------------------------------------------------------------------------------------------------ |
   | `VAPID_PUBLIC_KEY`  | Variable   | The public key. Every visitor's browser may see it                                                                       |
   | `VAPID_PRIVATE_KEY` | **Secret** | The private key                                                                                                          |
   | `VAPID_SUBJECT`     | Variable   | `mailto:huntgeorgia@rovingcodemonkey.io`: whom those companies write to when something is wrong with the site's messages |

3. Re-run the deploy ([how](#change-a-key-or-secret)). With only one or two of the three, or keys that don't belong together, the new
   release doesn't start and the deploy goes back to the last one. `docker compose logs app` says which.
4. On your phone, sign in, open **Account and security**, and under **Notifications** choose **Turn on**, then **Send a test**. On an
   iPhone the site must be on the Home Screen first; the page shows how.

To stop them, delete the three and re-run the deploy. The phones stay listed, and work again when the same keys are back.

## Feature switches

Two features have a switch of their own, a **repository variable** on GitHub. After changing one, [re-run the deploy](#change-a-key-or-secret).

| Variable      | Blank means | What it does                                                                                        |
| ------------- | ----------- | --------------------------------------------------------------------------------------------------- |
| `ASSISTANTS`  | off         | `on` opens `/mcp`, where hunters link Claude or ChatGPT to their account, and shows the links to it |
| `NEARBY_ASKS` | on          | `off` is the emergency stop for "Ask other groups" about someone overdue                            |

- **Before `ASSISTANTS=on`:** run the live tunnel test in Claude and ChatGPT
  ([how](../architecture/local-development.md#testing-ai-assistants-through-a-tunnel)).
- **With `NEARBY_ASKS=off`,** no new request goes out, by hand or by itself. Requests already sent stay open and can still be answered.

## The contact address

Visitors write to `huntgeorgia@rovingcodemonkey.io`: about a wrong date, their account, or their data. Amazon's alarms and the companies
that deliver notifications use it too. The site shows no address until the setting `CONTACT_EMAIL` is set, so set it only once mail
arrives.

1. `rovingcodemonkey.io` is at Namecheap, which forwards mail for free
   ([Namecheap's steps](https://www.namecheap.com/support/knowledgebase/article.aspx/308/2214/how-to-set-up-free-email-forwarding/)).
   First check that the domain doesn't receive mail somewhere already: turning forwarding on replaces that service's settings. If it does,
   add the address there instead, and go on with step 4.
2. Domain List, **Manage**, **Advanced DNS**, Mail Settings: choose **Email Forwarding** and save. Leave the SPF record that Namecheap adds.
3. On the **Domain** tab, Redirect Email, **Add Forwarder**: alias `huntgeorgia`, forwarded to your own inbox.
4. An hour later, send a message to the address from a **different** address than the one it forwards to. It must arrive. Look in the
   spam folder too.
5. On GitHub, in the `production` environment, set the variable `CONTACT_EMAIL` to `huntgeorgia@rovingcodemonkey.io`, and re-run the deploy
   ([how](#change-a-key-or-secret)).
6. Open the site's `/about` page: the address is there, and "Report a problem" is at the end of every area's page.

Forwarding only receives. Your reply goes out from your own address, and shows it.

To use another address later, change the variable and re-run the deploy. `alarm_email` in `infra/terraform/base/variables.tf` and
`VAPID_SUBJECT` name the address too.

### Requests about an account

The privacy page says that people may ask what the site holds about them, and have it corrected or deleted.

- **Is it really them?** Answer only to the email address of the account. Anyone can write that they are somebody else.
- **Delete:** they can do it themselves on their account page. Or in the admin area: **Users**, the account's menu, **Delete…**. Their
  marks, free days, friends, settings, trip messages and linked AI assistants go at once, and the change history says "deleted user"
  from then on. Database backups keep the old data for up to 120 days more.
- **Their trip photos** are deleted within a few minutes, and can't be brought back: that bucket keeps no old versions.
- **What we hold:** most of it is on their own pages: My hunts, the calendar, Friends, Trips and the account page.

### A child's account

The site doesn't ask for an age. If you **learn** that an account belongs to a child under 13, US law (COPPA) applies to it:

1. Delete the account, as above, unless a parent agrees to it. Don't leave it for later.
2. If the parent wants the child to keep it, first read the
   [FTC's questions and answers](https://www.ftc.gov/business-guidance/resources/complying-coppa-frequently-asked-questions) on how a parent's
   consent must be checked. A simple "yes" by email may not be enough. Until you are sure, delete it.

## Too many emails bounce

Amazon stops a site's email when too much of it bounces or is reported as spam, and then nobody can confirm an account, reset a password or
hear that someone is overdue. An alarm named after bounces or complaints comes to the contact address before that: at 2% bounced, or 0.05%
reported. Amazon asks for less than 2% and 0.1%.

1. In the Amazon SES console (`us-east-1`), open **Reputation metrics**, and see whether it is still rising. While few emails go out, a
   single bounce can pass 2%: one alarm in the first weeks proves little.
2. **Many new accounts with made-up addresses?** Look at the newest accounts in the admin area, **Users**. If someone is signing up by the
   dozen, set the variable `SIGNUP_MODE` to `invite` and re-run the deploy ([how](#change-a-key-or-secret)), until it stops.
3. **Reported as spam?** Usually invites or trip emails to people who don't know the sender. Look at who sends them, and close an account that
   writes to strangers.
4. Addresses that bounced or complained are on SES's **suppression list**, and get nothing more. If a real person says that no email
   arrives, look for their address there and remove it.
5. If Amazon has put the account "under review" or paused it, answer its message in the AWS console: what happened, and what you changed.

## Change a key or secret

GitHub's `production` environment holds them, and every deploy writes them to the server. **Never change `.env` on the server by
hand:** the next deploy overwrites it. After changing one, re-run the job "deploy / Deploy" of the newest **release** run.

### The database copy's key (Litestream)

1. **Can step 4 be done?** GitHub re-runs a job for 30 days only. If the newest release run is older, merge something first.
2. On your own computer, in `infra/terraform/base`. Read the plan before saying yes: it must replace one access key and touch nothing
   else.

   ```bash
   terraform init
   terraform apply -var domain_name=huntgeorgia.rovingcodemonkey.io -replace='aws_iam_access_key.server["litestream"]'
   terraform output -json server_env   # prints secrets
   ```

   From here until step 4, nothing is copied to S3. Nothing is lost either, as long as the server lives.

3. Put `LITESTREAM_ACCESS_KEY_ID` and `LITESTREAM_SECRET_ACCESS_KEY` into the `production` environment.
4. Re-run the deploy. It starts Litestream again with the new key. If it can't be re-run after all: put the same two values into
   `/opt/ga-hunts/.env` by hand, then `docker compose up -d --no-deps litestream`. Don't rebuild before that, because the old server
   couldn't copy its last changes.
5. `docker compose logs --tail 20 litestream` shows no errors. An hour later, run the restore test.

### The email, source file and photo keys

The same steps, with another name in `-replace='aws_iam_access_key.server[…]'` and other secrets:

| Key          | Name in the brackets | Secrets to change                                            |
| ------------ | -------------------- | ------------------------------------------------------------ |
| Email        | `["mail"]`           | `SMTP_URL`                                                   |
| Source files | `["app"]`            | `SOURCES_ACCESS_KEY_ID`, `SOURCES_SECRET_ACCESS_KEY`         |
| Trip photos  | `["trip_photos"]`    | `TRIP_PHOTOS_ACCESS_KEY_ID`, `TRIP_PHOTOS_SECRET_ACCESS_KEY` |

### `BETTER_AUTH_SECRET`

**Don't replace it.** Everyone's authenticator app is stored encrypted with it, yours included. Add the new one beside it:

1. `openssl rand -base64 32`.
2. Set the secret `BETTER_AUTH_SECRETS` to `2:<the new one>`, and leave `BETTER_AUTH_SECRET` as it is. The next time, put `3:<newer>,`
   in front.
3. Re-run the deploy. Everyone may have to sign in once more.

### The keys for notifications

**Don't replace them without a reason:** every phone is tied to the public key it was turned on with. If the private one leaked, make a new
pair, [set all of it](#turn-on-notifications) and re-run the deploy. A phone gets nothing until its owner next opens the site there, which
moves it to the new key by itself. Emails about someone overdue go out all the while.

### The deploy key, or your own SSH key

Make a new pair ([step 7](../../infra/terraform/README.md#the-first-time)), change `DEPLOY_SSH_KEY` and `DEPLOY_PUBLIC_KEY` (or
`OWNER_PUBLIC_KEY`) on GitHub, then [rebuild](#rebuild-the-server). With a new `DEPLOY_SSH_KEY` the workflow can't get into the old
server to stop it, so first stop it yourself (`docker compose stop app stats`, then `docker compose stop litestream`), and tick "The old
server is broken".
