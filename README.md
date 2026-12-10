# Phase 2 experiment platform

Two ways to run it:

- **Reviewer prototype:** open `dist/Phase 2 Experiment Platform.html` in any browser. No internet or setup needed. It has the grey reviewer bar and simulated console data, and keeps everything in the browser.
- **Live study (6 Dec):** `npm run build`, then `npm start`. The participant page at http://localhost:4824 needs an invitation link. The console is at http://localhost:4824/console and the reviewer page at http://localhost:4824/review. Data goes to `~/.phase2-data` (outside iCloud). Add yourself as a console user first: `npm run users -- add <name> researcher`.

| Command | What it does |
|---|---|
| `npm run build` | Builds the reviewer page, `dist/participant.html` and `dist/console.html`. Lists the placeholders still in use |
| `npm start` | The study server (study, console, voice) on this computer |
| `npm test` | Code tests, voice-server tests and live-server tests |
| `node tools/predict-sim.mjs [recovery] [reps]` | Prediction check: 300 simulated people under two theories with planted effects, and whether a stand-in pooled model finds them |
| `node tools/tag.mjs <name>` | Freezes a build: copies `dist/` and writes checksums of every source file to `releases/<name>/` |
| `npm run check` | Builds, then a headless browser takes a whole session as a participant: resume, offline, payment, phone size, console, reviewer page |
| `npm run users -- add <name> <role>` | Console users: assistant, researcher or supervisor |
| `deploy/aws/release.sh <bucket>` | Tests, builds and uploads a release to AWS (Niall's own sign-in). See `Hosting on AWS.md` |
| `deploy/aws/pull.sh <folder> <bucket>` | Downloads the latest backup and raw export for analysis, checks every checksum, writes a manifest (Niall's own sign-in) |

- `settings.json`: every number and switch (pay, quotas, agreement, next phase card, splits, look, pilot, speech engine, `payRule`)
- `content/evidence.json`: the evidence texts. `content/study-text.json`: consent, ethics reference, contact, payment form (placeholders, swap here)
- `engine/`: random assignment, pay, design matrix, wording, export, simulation
- `ui/`: screens. `ui/participant.js` and `ui/admin.js` start the live pages; `ui/main.js` starts the reviewer page
- `server/`: `store.mjs` (the only file that touches the database), `study-api.mjs` (participants), `admin-api.mjs` (console), `server.mjs`
- `Production gap list.md`: what Phase 1 found. `Hosting on AWS.md` and `deploy/aws/`: the AWS Cape Town setup, for Niall to run

## Where the data live, and who can reach them (11 Dec)

Study data are held on a hosted platform in a South African data region (AWS Cape Town, `af-south-1`) and backed up to encrypted storage in the same region. A copy for analysis goes to an encrypted drive held by the researcher. Access is restricted to the researcher and the supervisor and is logged. Nothing is summarised by condition or analysed before the stopping rule is met.

| Where | What | Who can reach it |
|---|---|---|
| Server disk (encrypted EBS, Cape Town) | `study.db` (answers, keyed by session code); `identity/people.db` (names and emails, only with email sign-in); `payments/payments.db` (bank details until paid) | The study server itself. Niall through Session Manager (logged by AWS); no SSH |
| Console | One session's answers; the raw export | Superadmins (the principal investigator and the PhD researcher) at any time, every open and download in the audit log. Other roles only once collection closes. Summaries that compare conditions: nobody until collection closes. Payment details: the research assistant only |
| S3 bucket, Cape Town (versioned, KMS-encrypted, no public access) | `backups/` study.db nightly; `exports/` the raw export made from the same copy; `identity-backups/` people.db under its own key. Each with a `.sha256` file. Payment details are never backed up | The server may only add files. Niall's own AWS sign-in reads them; access to people.db backups needs its separate key |
| Researcher's encrypted drive | What `deploy/aws/pull.sh` downloads: the latest study.db backup and raw export, checked, with `MANIFEST.txt`. Session codes only, never people.db | Niall |

The raw export never holds a name, email or payment detail: `study.db` holds none of them (tested after a full session).

All profiles, pay rates and people are placeholders. Phase 1 has not been done.
Font: Montserrat (SIL Open Font License), the closest free match to the GSB logo. The logo itself is used as supplied; UCT permission is still needed. Set `"look": "plain"` to drop it.

## Pilot candidate, 6 Dec 2026 (tag `pilot-candidate-2026-12-06`)

This is the build to pilot. Change nothing after the tag without a new version: `node tools/tag.mjs <new-name>` makes the next one. The tag's snapshot and checksums are in `releases/pilot-candidate-2026-12-06/`. `node tools/tag.mjs --verify pilot-candidate-2026-12-06` lists any source file changed since.

How a session runs now:

1. Consent, screening, the criteria questions, "What you will see" (with the tutorial video), two practice turns, and "How you are paid".
2. **Each round starts with an agreement** (`bankMode: "agreement"`). One line per pay term: readiness (nothing, some or a lot), money spent (costs you) and, in the rewarded arm only, the expert panel score (locked, opened at the end). Tap a line for its rand rate. Below the agreement, one plain question per line ("How much does a more ready technology add to your pay this round?" Nothing, Some, A lot; "What does money spent do to your pay?"; "Can the expert panel’s score change your pay?"), then sign. A wrong answer shows that line’s exact amount. Changed 7 Dec from "tick what this line says"; the stored answers are the same indexes, so the export is unchanged. Attempts and rate taps are logged.
3. **Every choice screen** has the terms strip above the board (no rand, no totals), the two profiles, and the portfolio shelf beside them. One budget for both technologies per turn, tight (R500k) or ample (R2m).
4. **Lock in.** The chosen technology is stamped "Advanced" and moves into the next slot on the shelf; the other is marked "Not taken forward". The same motion either side; the end state only with reduced motion.
5. **The next phase card** opens by itself, for the technology advanced: up to three of six next steps (`content/next-steps.json`, one per criterion, shuffled once per person) on every turn; the target readiness level and "with this cost and budget, will it get there?" on turns 4, 8, 12 and 16 (`nextPhaseDetailEvery: 4`). Ratings and ticks appear on every turn, or one turn in four in the pilot's rating split. All optional, unpaid, with no feedback.
6. **Round end:** the full shelf and "You took N technologies forward. Round N of M done." Nothing else (`agreementReview: "end"`).
7. After the last paid turn: the recovery task (2a), the importance ranking, the exit module ("Looking back", advanced technologies only, `exit.passedOver: false`), the profile questions.
8. **Your performance review:** one row per term (what was achieved, a band below / meets / exceeds, the rand earned), the expert panel report opened last on a button in the rewarded arm, then fixed pay, performance pay and total. Coins appear only here.

Pilot splits, by matched pair, in seeded blocks of two pairs: rating frequency (`ratingSplit: "pilot"`) and visual form, radar or number-and-bar (`vizSplit: "pilot"`), crossed so all four combinations occur equally.

Pay: `hsvPerPoint` 540 (Part B, 6 Dec); recalibrated. Study 2b has its own 24-pair design (four sets of six, three tight and three ample per set).

Console additions (6 Dec): Timing (median per page type, per turn by presentation, per card item, ranking and exit, projected totals), Pilot report (pilot sessions only; counts with every figure, cells under five left out), and in Decision paths the next phase panel, matched-pair view and `pair_agreement`, and for Study 2b each practitioner's follow rates beside the Group A unrewarded range.

**Retired 6 Dec** (kept in the code; the participant build refuses them): the bank modes (`bankMode` "round", "choice", "off"), per-profile budget (`budgetScope: "profile"`), the stripped build (the lean version, `pilot.split`), `toolsBefore`, `toolsOnOpen`, `payPerProfile`, `trCue`, `moneyAttr`, `instrumentTest`, `pilot.money`, `pilot.tools`. Sections below dated before 6 Dec describe them as history.

Wording (6 Dec): evidence texts from the case wording review (labels Done, Under way, Missing; the 3 Dec file kept as `content/evidence.2026-12-03.json`); new readiness levels, criterion descriptions, kind descriptions with one shared closing sentence, next steps; and on "What you will see": "A higher score means more of this work is done and has been checked by someone outside the team."

## Raw data for superadmins, summaries locked, nightly raw export and pull.sh, version `pilot-candidate-2026-12-11a`

Niall's 11 Dec addendum (Parts G and H, agreed with Mikael: decisions 17 and 9). It replaces the 10 Dec outcome-lock rule.

- **Raw data (Part G).** A superadmin may open any session's Answers page and download the full raw export at any time, pilot or main. Every open, download and export goes in the audit log (who, when, which session or file). The per-session "lift the lock" button is gone: there is nothing left to lift.
- **What the lock hides now** (`outcomeLock`). Only summaries that compare conditions, for every role, superadmin included, while main collection is open: the Pilot report's outcome panels (rating frequency, carry-over, visual form, shelf variety, arm strength, risk by arm), decision-path summaries and matched-pair comparisons. Data quality stays: progress, timing, agreement attempts, and a new attention-check panel (share passed, over everyone, never split by condition).
- **Other roles** cannot open main-study answers or download the raw export while the lock is on (refused and logged); the codebook stays open. Pilot sessions stay open to them.
- **When the lock is on:** main collection is open, that is at least one main-study session exists and collection has not been closed. Before main fieldwork starts, the pilot report shows every panel.
- **Nightly raw export (Part H).** `deploy/aws/backup.sh` now also makes the raw export (`server/export-all.mjs`) from the same study.db copy and sends it to `exports/`. Every file sent gets a `.sha256` beside it. study.db and people.db backups are confirmed as before: people.db under its own KMS key, payment details never. `phase2.yaml` lets the server add to `exports/` and expires it with the other backups.
- **`deploy/aws/pull.sh <folder> <bucket>`.** For Niall, on his own computer and sign-in: downloads the latest backup and raw export, checks both against their checksums and every file inside the export, then writes `MANIFEST.txt` (date, file names, checksums). On any mismatch it stops, keeps nothing and writes no manifest. It reminds you the folder must be on an encrypted drive.
- **README:** "Where the data live, and who can reach them", above.

Tests: 72 code, 10 server, 21 live, 31 identity (superadmin raw access in main, logged; other roles refused; summaries hidden for every role; lock off after closing), 4 pull (manifest written; checksum mismatch outside or inside the export stops with no manifest), 42 of 42 browser checks.

## Risk item, email sign-in, People and Answers pages, results page, version `pilot-candidate-2026-12-10l`

From Niall's 10 Dec specification. No change to `engine/design.js`, assignment or pay. Each new behaviour has a setting in `settings.json`; the shipped settings keep invitation links (`auth: "link"`) until the ethics amendment for identified participation is approved.

- **Risk item** (`riskItem: true`). One question at the end of the profile page: "How willing are you, in general, to take risks?" 0 to 10, or Prefer not to say. Optional. Exported as `risk_general` (blank if skipped or declined) and `risk_ms` (time to answer). The pilot report shows it by stratum and arm (cells under five left out). Never used in assignment, pay or any score. Wording in `content/study-text.json`, with a note to check it against the published source.
- **Identity store** (`identity/people.db`, beside `study.db`, folder 0700). People, sign-in codes (stored as keyed hashes), exclusions, and the only link between a person and a session code. `study.db` holds no name, email or organisation (tested after a full session). `destroy-link` (`npm run identity -- destroy-link`) ends the link after `identity.retentionDate`: it asks you to type DESTROY, is logged, and cannot be undone.
- **Sign-in by emailed code** (`auth: "otp"`). The invitation link carries a token, never the address. A code works once, for 10 minutes. Five wrong codes lock the address for 15 minutes; at most three codes per address in 15 minutes; the answer is the same whether or not the address is known. Participants then continue where they stopped. "My details" can be changed until a place is taken, then is read-only.
- **Superadmin.** Exactly the two addresses in `PHASE2_SUPERADMINS`, signed in by emailed code (no password route). Only a superadmin can import or edit people, send email, see who a session belongs to, or lift the outcome lock. Every console POST now carries a page token (CSRF).
- **Email** (`server/mail.mjs`). Amazon SES (region and sender from the environment, credentials from the server's role) or a log file for testing. Texts in `content/email-text.json` (placeholders): invitation, reminder, sign-in code, completion, debrief. A failed send marks the person "bounced".
- **People page.** Upload .csv or .xlsx (template provided), checked row by row before anything is saved; separate exclusion-list upload; search and filters; add by hand; edit names and notes (email only before the first sign-in); group change before a place, or a logged correction after one (`stratum_corrected`; arm and plan never change); invite, remind (3 days apart, at most 2, never after completion), revoke and withdraw, one or many; open places by group; close collection; send the debrief.
- **Answers page.** One session at a time by code, every answer in order, CSV and JSON. Identity hidden; "Show who this is" is superadmin-only, needs a reason and is logged by person number only.
- **Outcome lock** (`outcomeLock`: main on, pilot off). While collection is open, main-study choices, ratings and pay are hidden on the Answers page and in every export, for every role. Progress, timing, attention checks and quality flags stay visible. A superadmin lifts it for one session with a reason, or for all by closing collection. The Payments page still shows amounts owed, as people must be paid.
- **Your decisions page** after the end review: how often the person went with the more ready, the stronger-on-value and the cheaper technology, their own ranking beside it, and the display they preferred. No arm name, nobody else's results, nothing on what the study tests.
- **Closing page.** Thanks, payment timing (placeholder), contacts, a request not to discuss the study, and "You will be invited to the launch of the UHIRL Toolkit for technology transfer professionals." With email sign-in, an unticked box "Yes, email me the invitation" (saved in `people.db` as `launch_optin`). The explanation of the study and the group comparison are emailed only after collection closes (`debriefRelease: "after_close"`).
- **Server.** On the live server every page needs HTTPS, the server refuses to start half set up (email sign-in without a mail transport, SES without region or sender, a sign-in mode the page was not built with), and `people.db` is backed up nightly under its own KMS key. `deploy/aws/phase2.yaml` gains `MailFrom`, `SesRegion`, `Superadmins`, `PeopleRetentionDays`, the people key and a send-only SES permission. Steps for Niall: `Hosting on AWS.md`, "Email sign-in, when it is switched on".
- **Fixed in passing:** the console asked the server who was signed in over and over when nobody was, which cleared what was typed into the sign-in form.

Tests: 72 code, 10 server, 21 live, 28 identity (new: sign-in, import, groups, study.db free of names, lock, debrief timing, risk, destroy-link, CSRF), 42 of 42 browser checks. Method text rows A17, A18, C6, C7, D3, D4 in `PhD/Phase 2 method text changes.md`.

## Cost line names what is spent, version `pilot-candidate-2026-12-10k`

Niall's comment: "money spent on what?" The cost term now says what the money is spent on: the technologies the participant advances.
- **Agreement:** "The cost of each technology you advance lowers your pay."
- **Check question 2:** "What does the cost of a technology you advance do to your pay?"
- **Strip above each choice:** "Cost to advance ↓ lowers pay".
- **Pay page and end review:** "The cost of what you advance" and "Cost of what you advanced".
- **Reviewer tour:** "cost of what is advanced".

The stored answers (`costs you` / `nothing` / `pays you`) and the pay rule are unchanged.

Tests: 72 code, 10 server, 21 live, 41 of 41 browser checks.

## Twelve comments from Niall's review, version `pilot-candidate-2026-12-10j`

Niall's artifact comments, 9 Dec, done together:
- **Expert panel explained.** The round check and the agreement now add: "The expert panel is a group of independent specialists. After the study, they give each technology you took forward a score out of 10." It is neutral: it says who scores and when, not what they score (`PANEL_DEF` in `engine/terms.js`). Both arms see it on the round check.
- **Agreement question 3** now reads "Does the expert panel’s score affect your pay?", with answers "Yes, it can raise or lower it" and "No". Question 2, "What does spending money do to your pay?", was already reworded in 10g. Stored answers are unchanged.
- **Looking back:** "These questions do not affect your pay." now reads "…your reward." This changes that line only.
- **Score three pieces of evidence (recovery page):**
  - A clearer opening line.
  - Each criterion's one-line meaning under its name.
  - Done, Under way and Missing each on its own line, with a rule between them.
  - The example on "What you will see" uses the same layout.
- **Profile:**
  - "Main field of your first degree" gains "Other (add it below)" and an optional text box, which exports as `pa_ug_other` (80 characters at most, kept only when Other is chosen).
  - Postgraduate qualifications are now tick-all-that-apply (`pa_pg`), so a doctorate and an MBA can both be recorded.
  - Profile row A7 in the method text changes is updated to match.
- **Portfolio:** each tile has a number, and the names of the technologies taken forward are listed under the tiles, newest first; the list scrolls when long. The plain-tile version keeps numbers only, as designed.
- **Ticks set from scores:** after Lock in on a turn where people read the evidence, the tick goes to the higher-scored technology once both have a score; equal scores give no tick. A tick set by hand is never moved. Ticks set this way are logged and stored apart (`autoPicks`), so hand ticks can still be analysed alone.
- **First scoring note:** the first time the 1–10 scores appear, a note above the card explains how to score, using only the evidence on the card. "Got it" closes it for good.
- **Not changed, asked in the thread:** "6 out of 10, make sure this is consistent".
- **Tests:** 72 code, 10 server and 21 live server tests, and 41 of 41 browser checks; one browser check now looks for "reward". Each change was also checked in a browser.

## Technology name in the card head fixed, version `pilot-candidate-2026-12-10i`

Niall's artifact comment, 9 Dec ("please fix this", on "Small-molecule medicine").
- **The bug:** long names such as "Small-molecule medicine" wrapped onto two lines, pushed "Profile A" onto two lines, and ran into the drawing. The second line also sat under the hidden "Advanced" stamp, so hovering or clicking it did nothing: the explanation never appeared.
- **The fix:**
  - The stamp and "Not taken forward" overlays no longer catch the pointer.
  - "Profile A" and the technology name each stay on one line. In narrower columns the name is a little smaller, and in the narrowest columns (1100 px, or with the after-choice card open) the small ⓘ circle is hidden; the dotted underline still marks it as tappable.
- **Checked:** all eight technology names fit and can be clicked at 1100, 1280 and 1440 px, and the explanation opens on hover and on click. Tests: 72 code, 10 server and 21 live server tests, and 41 of 41 browser checks.

## Agreement check made clearer, version `pilot-candidate-2026-12-10h`

Niall's artifact comment, 9 Dec. The questions under the agreement:
- The heading "Check you have it right" now reads "Quick check before you sign", with one line under it: "Answer from your agreement above. You can look back at it."
- **Wrong answers:** the message "One answer does not match your agreement. Look at the agreement again: the exact amount is now shown under that line." now reads "One answer doesn’t match your agreement. Look at that line again: the exact amount now shows under it." When more than one answer is wrong, it says "Some answers… those lines… under each."
- The questions (reworded in 10g), answers, logging and button are unchanged.
- Tests: 72 code, 10 server and 21 live server tests, and 41 of 41 browser checks. In a browser, the blank, one-wrong, two-wrong and all-right cases each gave the right message or moved on.

## Agreement wording made easier, version `pilot-candidate-2026-12-10g`

Niall's artifact comment, 9 Dec: easier to read.

| Was | Now |
|---|---|
| This holds for your next 16 paid choices. | These terms hold for your next 16 paid choices. |
| A more ready technology adds a lot of pay. (some pay; nothing to your pay this round) | A more ready technology earns you a lot extra. (some extra; nothing extra this round) |
| Money spent lowers your pay. | Spending money lowers your pay. |
| …your pay. You see it at the end. | …your pay. You only see it at the end. (the lock now stays on the same line) |
| Tap a line to see the exact amount. The same pictures sit above every choice, as a reminder. | Tap a line for the exact amount. The same pictures appear above every choice. |
| How much does a more ready technology add to your pay this round? | How much extra does a more ready technology earn you this round? |
| What does money spent do to your pay? | What does spending money do to your pay? |

- The answer options, stored codes and rand rates are unchanged.
- The hover text on the strip chips uses the new sentences.
- The manipulation check after each round is unchanged, so it still measures the same thing.
- Tests: 72 code, 10 server and 21 live server tests, and 41 of 41 browser checks.

## "How you are paid" in short lines, version `pilot-candidate-2026-12-10f`

Niall's artifact comment, 9 Dec: easier to read, without adding words. The page is now six short bulleted lines, each led in bold, about 79 words (was about 110 in five paragraphs).
- The meaning is unchanged: R250 (or the student amount) for finishing; a bonus of about the same on average that choices raise or lower; an agreement before each round; earnings shown once, at the end; every round counts (or one part is drawn and paid three times); unpaid reading checks that cannot be told apart; and unpaid questions at the end.
- "Nothing is added up on screen while you choose" now reads "No running total is shown while you choose."
- The check question and its answers are unchanged.
- Tests: 72 code, 10 server and 21 live server tests, and 41 of 41 browser checks.

## Icon cues on the agreement and the strip, version `pilot-candidate-2026-12-10e`

Niall's artifact comment, 9 Dec: the icons should be cues that make the terms easy to understand.
- **One picture per pay term**, used both in the agreement and in the strip above every choice (`TERM_ICON` in `ui/board.js`): steps for readiness, coins for money spent, two people for the expert panel. The agreement adds a line: "The same pictures sit above every choice, as a reminder."
- **The strip now says what each term does.** Each chip shows a picture, the term's name, an arrow for which way it moves pay, and the effect in the agreement's own words:
  - "More ready ↑ adds a lot" (or "adds some"; "adds nothing" gets a flat line)
  - "Money spent ↓ lowers pay"
  - Rewarded arm only: "Panel score ↕ up or down", with a lock and "at the end"
  
  Up arrows are blue and down arrows orange, the same colours as the review table. Hovering a chip shows the full agreement sentence. The old chips read "Ready: a lot", "Spend: costs" and "Panel".
- **Unchanged:** still no rand amounts or totals on the strip, and the unrewarded arm still has no panel chip. Within an arm, only the readiness word changes between rounds.
- **Video:** the tutorial video still shows the old chips until it is rendered again.
- **Tests:** 72 code, 10 server and 21 live server tests, and 41 of 41 browser checks. The strip test now checks the new wording. In a browser, the strip fits at the smallest supported width (1100 px) in both arms.

## "Performance metrics or KPIs" on the measured page, version `pilot-candidate-2026-12-10d`

Niall's artifact comment, 9 Dec. On "How your own work is measured":
- "How many measures does it carry?" now reads "How many performance metrics or KPIs does it carry?"
- "Who sets how much each measure counts?" now reads "Who sets how much each metric or KPI counts?"

The answers and codes (`r2`, `r3`) are unchanged; the codebook wording matches. Tests: 72 code, 10 server and 21 live server tests, and 41 of 41 browser checks.

## Metrics questions worded for each group, version `pilot-candidate-2026-12-10c`

Niall's artifact comment, 9 Dec ("make it dynamic"). Criteria question 2, question 3 and the "How your own work is measured" page now use each group's own words (`METRICS()` in `ui/study.js`). The stored answers (`c2`, `c3`, `r1` to `r3`) are the same in every group.

| Group | Question 2 | Question 3 | Measured page |
|---|---|---|---|
| Technology transfer staff (A, Study 2b) | "What performance metrics (KPIs) are you or your office measured or rewarded on? For example, the targets in your performance contract or in your office’s annual plan." | "…your performance contract…" | as before |
| Managers (B) | "What performance metrics (KPIs) does your employer reward you for? For example, the targets in your performance contract." | "…your performance contract…" | as before |
| Students (C) | As managers, plus "If you are not working at present, answer for your most recent job." | "…a performance contract…" | "Answer for your current job or, if you are not working at present, your most recent one." |

Tests: 72 code, 10 server and 21 live server tests, and 41 of 41 browser checks. All four groups' wording was checked in a browser.

## Criteria questions and a fuller profile, version `pilot-candidate-2026-12-10b`

Niall's artifact comments, 9 Dec.
- **Criteria question 2** was "Which of these things does your own institution reward you for?" It now reads: "What performance metrics does your institution or employer reward you for? For example, the targets in your performance contract." The stored answer is still `c2`.
- **Profile, everyone:**
  - "Main field of your first degree" (`pa_ug`) and "Highest postgraduate qualification you have completed" (`pa_pg`: MBA or management master's, science/engineering/health master's, other master's, two kinds of doctorate) replace the highest qualification and its field (`pa_qual`, `pa_field`).
- **Profile, technology transfer staff (Stratum A and Study 2b):**
  - "Your level" (`pt_level`) replaces the role title (`pt_role`).
  - **Role focus, ranked:** main, second and third focus (`pt_focus1` to `pt_focus3`). Each is one click from the same seven areas: IP and patents; licensing and commercial deals; start-ups and spin-outs; contracts, legal and compliance; industry partnerships and business development; research support and funding; running the office. The second and third allow "None", and the three must differ. This replaces the tick list of activities (`pt_work`).
  - Added: years in the current office (`pt_here`) and where they worked before technology transfer (`pt_before`, tick any).
- **Office:**
  - Added: how it is set up, a unit or a company (`po_struct`), and licences and start-ups a year (`po_deals`).
  - `po_struct` joins type, age and size in the rare-mix check (fewer than five people flagged).
- **Length:** 23 one-click profile questions for Stratum A and 2b (was 17), 9 for B and C (was 9). The timing guess for the page went from 100 to 130 seconds.
- **Tests:** 72 code, 10 server and 21 live server tests, and 41 of 41 browser checks. The Stratum A page and the different-focus check were also checked in a browser.

## Criteria question 3 in plain words, version `pilot-candidate-2026-12-10`

- **"How you would judge a new health technology", question 3** (Niall's comment, 9 Dec), was: "If your institution rewarded you for anything on your list, which would you give the most weight?" It now reads: "Now imagine your performance contract rewarded you for the things in your first answer. Which of them would you give the most weight when deciding, and why?"
- It still measures what the participant would weight if rewarded (C2). The stored answer is still `c3`, so the export is unchanged.
- **Tests:** 72 code, 10 server and 21 live server tests, and 41 of 41 browser checks.

## No minimum video time, version `pilot-candidate-2026-12-08`

- **"What you will see":** Continue works at once (Niall, 8 Dec). Before, it waited until 20 seconds of the tutorial video had played (risk S21). How much was watched is still logged, as the event `video seen`.
- **Tutorial voice-over:** re-recorded with the ElevenLabs voice Victoria (`media/manifest.json`), and the video re-filmed from the current screens.
- **Phase 2 review fixes:**
  - "How you chose" on the review page labels each round with that person's own reward level.
  - "Your mission" no longer mentions a bank.
  - The welcome page takes the study length from `content/study-text.json`.
  - Consent text gives the average bonus, says it is the same in both groups, and, for students, gives their bonus and says taking part has no bearing on any course, mark or assessment.
- **Public review copy:** the source and the reviewer page are on GitHub, https://github.com/niallnaidoo/phd-phase2-platform. The page is at https://niallnaidoo.github.io/phd-phase2-platform/ (simulated data only; the live study still needs the server). `tools/publish-github.sh` updates it.
- **Tests:** 72 code, 10 server and 21 live server tests, and 41 of 41 browser checks.

## Plain end-of-round check, version `pilot-candidate-2026-12-06e`

- The check after each round (the manipulation check) now reads: "A quick question about that round. Answer from what you remember. Your answers do not change your pay." Then "In that round, how much did a more ready technology add to your pay?" (Nothing, Some, A lot) and, in Study 2a, "In that round, could an expert panel’s score raise or lower your pay?" (Yes, No). It uses the agreement's words, shows nothing to copy, and is not marked. The answers, their order and the stored values (`m`, `n`) are unchanged; only "Not at all" became "Nothing".
- The supervisor note on that page says what it is for and, in Study 2a, which answer is right in that arm.

## Plain agreement and tutorial wording, version `pilot-candidate-2026-12-06d`

- **Agreement page.** The terms are shown once, as sentences in one box ("A more ready technology adds **a lot** of pay." "Money spent **lowers** your pay." In the rewarded arm: "The expert panel’s score **can raise or lower** your pay. You see it at the end."). Below it, "Check you have it right": one plain question per line, with button answers. A wrong answer highlights that question and shows the exact amount under its line. The stored answers are the same indexes as before, so `agreement_attempts` and the export are unchanged.
- **Radio buttons** are drawn by the page (white with a ring, a dot only when chosen), so no browser shows them looking already filled.
- **Tutorial script** in plainer words (`engine/content.js`, `TUTORIAL`); the radar is no longer named, since half of people see bars. Re-filmed.
- **Voice.** `npm run narrate` now uses the ElevenLabs voice called Victoria in your account (found by name; `ELEVENLABS_VOICE_NAME` or `ELEVENLABS_VOICE_ID` change it), with steadier delivery settings and the lines either side passed in so the voice flows between scenes. With no key saved it still falls back to the temporary Mac voice.

## Fix, version `pilot-candidate-2026-12-06c` (participant and reviewer pages)

- The comparison board was a fixed 590 px tall. On turns with the full Next phase card (three questions), the card needs about 250 px, so the board needed 716 px and the bottom rows (cost, Next phase, Your final decision) were cut off. The board now keeps 590 px as its smallest height and grows when the card is open (`ui/app.css`, `.board` `min-height`). Nothing else changed; no data or wording changed.

## Supervisor tours (version `pilot-candidate-2026-12-06b`, reviewer page only)

The reviewer page now opens on **Start here**, written for supervisors who are not technical. It explains in three steps how to look around, offers one card per arm (Study 2a rewarded, Study 2a unrewarded, Study 2b; for 2a, pick the group to take part as), and has a table of what changes between the arms.

Starting a card opens the study with a blue guide strip in place of the grey bar: who you are taking part as, where you are (part, page, page number), a short note on what to look at on that page in that arm, and plain buttons (Back, Skip this page, Skip the rest of this round, Go to a part, Start again, Other participants). "Researcher controls" brings the grey bar back. Opening "Take the study" from the menu still gives the grey bar as before.

Code: `ui/tour.js` (strip, notes, Start here, its own styles) and a reviewer-only block in `ui/study.js`. The participant and console pages are byte-identical to `pilot-candidate-2026-12-06`; the build refuses a participant page that holds tour code. Also fixed: the reviewer page now declares UTF-8, so rand amounts no longer show as "R100â€¯000" when the file is opened directly.

## Design: the final research proposal (23 Nov 2026)

The compliance check of 5 Dec (`../Phase 2 compliance check.md`) lines the platform up with the final proposal, which replaced Submission 9.

- Study 2a: three rounds (0, 45, 90%) of 16 paid turns, 8 scored and 8 narrative, in random order; Strata A, B and C (quotas 60, 140, 100); reward arm randomised within stratum.
- Study 2b: two rounds (0, 90%) of 12, unrewarded arm; ends with face-validity and usability items on the UHIRL (`viewsPage`). The instrument test is off.
- Scored and narrative presentation (`textTurns`) and the reward arm (`hsvArm`) are core factors. Keep them on.
- Pay (placeholders): A and B R250 + about R250; students R125 + about R125 at half rates (D1); practitioners R500 + about R250. The random draw applies to B and C only (`drawStrata`).
- Ticks and 1 to 10 numbers on the reflect card after Lock in, on every turn since 6 Dec (D2). Cost in rand and as a share of each project's budget (D3 reversed 6 Dec). The pilot runs the main design (D5). oTree is dropped (Niall, 6 Dec): it cannot do what this study needs, and the thesis now says a researcher-built web platform on AWS Cape Town.

### Earlier: Submission 9 base, extensions as switches (5 Dec, superseded)

- Study 2a: four rounds (0, 30, 60, 90%) of 12 paid turns; groups B (managers) and C (MBA, EMBA, diploma students).
- Study 2b: two rounds (0, 90%) of 8, then the instrument test (`instrumentTest`): two cases, current practice or the UHIRL score sheet at random, a decision and written criteria per case. Console > Exports gives a blind coding file.
- Extensions, each a switch in settings.json: `textTurns`, `hsvArm`, `trCue`, `payPerProfile`, `mirror`, `toolsBefore`, `toolsOnOpen`, `moneyAttr` (cash bonus per profile, removed 5 Dec: keep off), `budgetVaries` (each project its own budget). All off gives Submission 9 as approved. See `../Phase 2 design review.md`.
- Study 2b length (design review item 4): the "views on the score sheet" page is off (`viewsPage`); text turns and the reflect card stay so practitioners still give 1 to 10 ratings. About 34 to 37 minutes on current guesses.
- Tools (design review item 3, reversed later on 5 Dec): ticks and 1 to 10 numbers show while choosing, in the main study and the pilot (`toolsBefore`, `toolsOnOpen`). In text turns a row's tick and numbers appear once it is read. The reflect card still opens after Lock in on one turn in four (`reflectEvery: 4`).
- Main study or pilot (`phase`, design review item 2): the main study keeps the screen the same at every reward level, so the readiness pay cue and pay on the buttons are off and "How you chose" shows only at the end. In the pilot they are on (`pilot.money`). The reviewer bar's Phase switch shows either.

## How a turn worked on 5 Dec (superseded by the pilot candidate above)

Steps 1 to 4 describe the pilot. In the main study the pay cue, pay on the buttons and "How you chose" between rounds are off; ticks and numbers while choosing stay on. The reflect card opens on one turn in four.

1. While choosing, the person can tick the stronger side on each row and give 1 to 10 numbers (`toolsBefore`, on). Clicking the kind of technology opens a short description of it. The readiness row shows what readiness pays in this round.
   In text turns, a row's tick and 1 to 10 numbers pop up once that row is opened (`toolsOnOpen`). The cost row also shows the cost as a share of that project's own budget (`budgetVaries`).
   On paid turns, the Advance buttons say which profile pays the person more, and by how much; the readiness, bonus and cost parts show on hover (`payPerProfile`). The sealed expert rating is never shown.
   At each break and at the end, "How you chose" shows, round by round, how often the person went with higher readiness against the five other criteria (`mirror`).
2. They press **Lock in**. Only this is paid.
3. A reflect card opens: next steps, and ticks and numbers can still change. All optional, saved on that turn, with what was there at Lock in. `reflectEvery` sets how often (1 = every turn).
4. Each turn drops one coin into the round tray, the same whatever was chosen. What the round earned lands in the bank at the break. A careful chooser always adds money; a careless one can lose a little in a round, mostly the 90% round (F1, 6 Dec). Nobody ends below the fixed amount.

## Reviewer switches (the grey bar)

Study, arm, pay rule, voice, **Version** (full or lean), **Look** (GSB or plain) and Go to. (The Bank switch was removed on 6 Dec with the bank modes.) None of these appear to participants.

## Voice

`npm start`, then open http://localhost:4824.

- Default: Whisper runs on this computer (`/opt/anaconda3/bin/whisper`, model `base.en`). No voice leaves it. The audio is deleted as soon as the text is made.
- ElevenLabs is kept as a switch: set `speech.engine` to `elevenlabs` in settings.json, or `PHASE2_SPEECH=elevenlabs`. The key goes in the Mac keychain: `security add-generic-password -U -a "$USER" -s phase2-elevenlabs -w`. Use it only with a zero-retention account (`ELEVENLABS_ZERO_RETENTION=1`).

In the emailed file, voice shows a marked example.

## Voice-over and video

`npm run narrate` remakes the voice-over and films the tutorial again from the real screens. It uses ElevenLabs if a key is saved, otherwise a temporary Mac voice (nothing leaves the computer). Set `ELEVENLABS_VOICE_ID` to pick a voice. Needs ffmpeg and the headless browser in `~/Library/Caches/ms-playwright`.
The temporary Mac voice is for the prototype only. Replace it before real use.

`node tools/make-risks.mjs` remakes the risks PDF.

## Pay (5 Dec)

The cash bonus to the person is removed everywhere (`moneyAttr: false`). Readiness, expert-rating and cost rates are 360, 180 and 27 (cents per level, per rating point, per R10 000). Since 6 Dec, starting amounts are balanced for careful choosing (next section), so typical pay is the method's figure: R500 for Strata A and B, R250 for students, R750 for practitioners.

### Pay balanced on real choosing (6 Dec, formula check F1)

Each round's starting amount is the round's share of the performance amount less what a careful chooser is expected to earn in it, so expected pay is equal across rounds and arms, as the method states (Submission 4, s3.5.3). Before, it was balanced for choosing at random, which paid careful choosers about R380 instead of R250, more in the 90% round and more in the rewarded arm.

- `node tools/calibrate.mjs` writes `expected` and the rating centres (`reward.hsvFrom`, one per round) into settings.json. Until the pilot it uses simulated careful choosers; after it, `node tools/calibrate.mjs --choices pilot.json`. Rerun after any change to rates, levels or the design (a test checks it is current).
- Starting amounts, A and B: 0% R160, 45% R114, 90% R59 (students half). The bank shows the same in both arms.
- In the rewarded arm the rating pays above the round's centre (5.3, 5.3, 5.2) and takes below it, shown on the round screen. This evens out the arms.
- Careful choosers earn about R250 of performance pay in every round and arm; careless ones about R90 to R120, and can lose money in a round. Nobody ends below the fixed amount.
- See `../Phase 2 formula alignment.md`.

### Budget share and next phase back on (6 Dec)

Niall: change the method text, not the platform, when they differ, so no information is lost. The text changes are in `../Phase 2 method text changes.md`.
- `budgetVaries: true`: each project has its own budget, and the cost row shows cost in rand and as a share of that budget (reverses D3).
- `reflectEvery: 1`: the after-Lock-in card (next phase, ticks, 1 to 10 numbers) opens on every turn. This adds about 9 minutes to 2a and 4.5 to 2b.

## Participant and office profile (5 Dec)

One page, "About you and your office", after all the choices and before earnings, so it cannot prime them. Questions and options live in `engine/content.js` (`PROFILE`).

- Everyone (5): age, gender, highest qualification, its field, years in paid work.
- Technology transfer staff, Stratum A and Study 2b (12 more): role, years in technology transfer, the work they do (IP, licensing, spin-outs, contracts, investment, regulatory, value assessment, reporting; tick all), professional registrations, health technologies worked on in three years and their kinds; office type, age, size, disclosures a year, health share, and access to health economics or HTA expertise.
- Managers and students, Strata B and C (4 more): sector, level, health experience, contact with technology transfer.
- One click each, in bands, with "Prefer not to say" or "Not sure"; tick lists are optional. About 1.5 minutes.
- No names of people, offices or institutions. Console > Exports gives one row per person (join on `code`), an at-a-glance summary of technology transfer staff and offices, and a codebook. Office mixes (type, age, size) shared by fewer than five people are flagged `office_rare`, to be reported by type only.

## Next phase opens by itself (6 Dec)

After Lock in, the next-phase list opens by itself for both profiles, on every turn (`ui/study.js`, `actions.confirm`). It stays optional. The log records it as "panel opened after lock-in: Next phase (opens by itself)". Budget share of the next milestone shows on every turn (`budgetVaries`).

Own 1 to 10 scores stay after Lock in (D2, reconfirmed by Niall 6 Dec). On narrative turns the scale now sits on every closed row of the after-Lock-in card, with a small "Read" link to reopen the evidence, so nobody has to reopen a row to score it (`ui/board.js`, `value`). While choosing, nothing changed.

## Pay rule strip on paid turns (6 Dec)

Above the board on every paid turn (not practice): "Your pay rule this round", in words and bars with no figures. Readiness: "pays you more" or "no extra pay this round", bar and word nothing / some / a lot by the round's weight. Cost: "Money spent costs you". Rewarded arm only: "Expert panel score: a high score adds, a low score takes", opened at the end. Bar length is how much a line can move pay in one turn across the profiles' range, against the largest line in the study. Tapping a line shows its exact rate; the log records "pay rule read". Exact rates stay on the round introduction. Switch: `contractCard` in settings.json. Code: `contractHTML` in `ui/study.js`. The tutorial video does not show the strip yet.

## Decision paths (6 Dec, exploratory)

How each person's choices moved and what they said they would do next. Descriptive only, run after the confirmatory contrasts; no significance tests. Logic in `engine/paths.js` (pure), views in `ui/paths-view.js`.
- Exports (live console, researcher and supervisor): `paths.csv`, one row per locked-in choice (went_with per criterion, traded_away, largest_sacrifice, next_steps, next_step_hits_sacrifice, turn_in_round, half); `paths-by-round.csv`, one row per person and round (follow rates by criterion, split by presentation and half, acknowledged_rate). Meanings in codebook.csv.
- Console tab "Decision paths" (live and reviewer): group panel (follow rate by reward level and arm), drift (first against second half), sacrifice (largest sacrifice and whether the next step comes back to it), and a person view of every turn. Person views are logged in the audit log.
- Rules: finished sessions only; pilot data at any time, main-study data only when `fieldworkClosed` is true in settings.json; any group cell with fewer than five people is left out; the research assistant cannot see any of it.
- Next steps map one to one to criteria (readiness and the five value criteria); cost and budget have no step. next_step_hits_sacrifice is blank, not 0, when no step was picked.
- largest_sacrifice compares gaps after dividing each by that criterion's range across all profiles. half = first or second presentation of the round, so within a person it goes with presentation.
- The reviewer console shows 60 simulated people (20 for 2b) with invented next steps.

## Ratings kept, carry-over measured (6 Dec)

- Ratings and ticks stay on the after-Lock-in card only. Next steps are on that card every turn. The participant build fails if `toolsBefore`, `toolsOnOpen` or `pilot.tools` is on (`tools/guard.mjs`).
- `ratingSplit` (settings: off, pilot, main; default pilot). Each matched pair is assigned by chance to **every** turn or **one turn in four** (turns 4, 8, 12, 16 of a round; in 2b, with rounds of 12, turns 4, 8, 12). Next steps stay every turn. Shuffled, seeded blocks of two pairs, so the two groups never differ by more than one pair in any stratum and arm. Practice always shows the full card. Grey bar: Ratings (by pair, every, 1 in 4).
- Ranking page after the last paid choice and the recovery task, before earnings: "Rank these by how much they mattered to your decisions." Readiness, the five criteria, cost, and budget when budgets vary. Starting order shuffled and logged; buttons only (keyboard friendly); a complete ranking is needed to go on, and the server will not finish a session without one. Wording in `content/study-text.json` (`ranking`).
- Export: per person `rating_freq`, `rank_<criterion>`, `rank_order_shown`; per turn `rating_shown` and `half` (1 or 2 within round and presentation). In the codebook.
- Console: session length by rating frequency (overview, and Timing in the reviewer console); decision paths show the mean stated rank beside each criterion's follow rate, and the stated ranking in the person view.
- Tests: split balance over 10 000 people, pairs share a frequency, quarter turns, build guard, export columns, finish refused without a ranking, and browser checks for controls before and after Lock in and for the ranking page.


## Exit module: "Looking back at your decisions" (6 Dec)

- Unpaid and exploratory. Order: last paid choice, recovery task (2a), importance ranking, **exit module**, Study 2b face-validity items, profile, earnings. The first page says the questions do not affect pay. No feedback on answers.
- Settings: `exitModule` (on), `exit.cases` (2a: 3, 2b: 2), `exit.passedOver` (off; when on, one technology the person did not advance, with "What would have made you take this one forward?").
- Cases (`engine/exit.js` `pickCases`, same rule on the page and the server; the server keeps its own picks with the session): A highest average of the five value scores among advanced technologies, B lowest, C (2a) readiness 5 or 6 with the lowest average, else highest readiness then lowest average. Ties to the earliest turn; never the same technology twice. On-screen scores only, never the sealed rating.
- Each case page: timed "Which area is weakest?" (any area tied for lowest counts), the baseline decision (take forward, hold, stop), then two scenarios one at a time (continue, hold, stop). Buttons move the keyboard focus to the next question.
- Forms (`ui/forms.js`): radar (the person's own axis order), numbers and bars, maturity ladder; one ink colour, 0 to 10 in all three. A seeded Latin square over pairs puts every form in every case slot equally often; 2b uses two columns of the same rows.
- Scenarios: `content/exit-scenarios.json`, one per criterion (readiness, the five areas, cost), placeholders until Phase 1. A seeded rotation deals two per case, never the same one twice to a person, all seven equally often.
- Preference page: case A in all three forms, shuffled and logged; "Which would you want in your office?" and "Why?" (typed or spoken).
- Export: `exit.csv` (one row per person, case and scenario); in people.csv `viz_preference`, `viz_reason`, `viz_order_shown`, `exit_ms` (and the passed-over columns). All in the codebook.
- Console (Decision paths tab; pilot data, or after fieldwork closes): stop and hold rates by scenario criterion, reading accuracy and median time by form, preference counts beside accuracy; cells under five people left out.
- Server: exit answers before every turn and the recovery task are refused (409).

## Budget as context: one per pair, two levels (6 Dec)

- Settings: `budgetVaries` (on), `levels.budget` [500 000, 2 000 000] (placeholders), `budgetScope` "pair" ("profile" is the old behaviour), `budgetLabels` {500 000: tight, 2 000 000: ample}, for the export only.
- Design (`engine/design.js`): budget is no longer an attribute column and plays no part in the efficiency score. After the design is built, `dealBudgets` gives each paid pair one budget: four tight and four ample in each set of eight, three and three in the first six (the pairs Study 2b uses), swapped within those groups to balance budget level against readiness, cost and the five value criteria (each pair's difference, its size and its mean). Checks and practice use `budget`. The build prints the counts and the largest correlation, and fails if it reaches 0.15.
- Screen: the cost row still shows rand and "N% of the budget" for each technology; the budget figure shows once, under the cost row's name.
- Pay: unchanged, rand cost only. The design changed, so `tools/calibrate.mjs` was rerun and `expected` and `reward.hsvFrom` updated.
- Export: `budget`, `budget_level` and `cost_pct_budget` per technology per turn in analysis.csv; `budget` and `budget_level` in paths.csv; `follow_<criterion>_tight` and `_ample` in paths-by-round.csv. Budget share is no longer a path key, since with one budget per pair it repeats cost.
- Console: the decision-path group panel has an All / Tight / Ample toggle.
