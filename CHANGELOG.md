# Changelog

## [2.6.3](https://github.com/askau2003/wrapped-police/compare/v2.6.2...v2.6.3) (2026-12-30)


### Bug Fixes

* **deps:** bump discord.js from 14.28.1 to 14.29.0 in the npm group ([#11](https://github.com/askau2003/wrapped-police/issues/11)) ([d421aaa](https://github.com/askau2003/wrapped-police/commit/d421aaad93400d38129d97c37ea288b3c584225a))

## [2.6.2](https://github.com/askau2003/wrapped-police/compare/v2.6.1...v2.6.2) (2026-12-30)


### Bug Fixes

* **idle:** ignore short background noise when judging silence ([23bd415](https://github.com/askau2003/wrapped-police/commit/23bd415421b5ecdeba9505afe2c1ebb997d842f0))

## [2.6.1](https://github.com/askau2003/wrapped-police/compare/v2.6.0...v2.6.1) (2026-12-26)


### Bug Fixes

* **idle:** stay in the current channel on a tie ([559f20d](https://github.com/askau2003/wrapped-police/commit/559f20d0b95f4668d3038676be728a7b0d2323d8))

## [2.6.0](https://github.com/askau2003/wrapped-police/compare/v2.5.0...v2.6.0) (2026-12-26)


### Features

* sort admin tables and rank stats by farmed time ([b9dc69a](https://github.com/askau2003/wrapped-police/commit/b9dc69a2b6546b7d7df7cafc69d099fab3a1ecdf))

## [2.5.0](https://github.com/askau2003/wrapped-police/compare/v2.4.0...v2.5.0) (2026-12-25)


### Features

* **admin:** remember dashboard logins for 30 days ([99e0758](https://github.com/askau2003/wrapped-police/commit/99e075830f7b717229c9ffe66c5d5d645080b51c))

## [2.4.0](https://github.com/askau2003/wrapped-police/compare/v2.3.0...v2.4.0) (2026-12-23)


### Features

* add admin dashboard ([607ffc0](https://github.com/askau2003/wrapped-police/commit/607ffc02538a048b37bff0d7fc5dbdd488df287b))

## [2.3.0](https://github.com/askau2003/wrapped-police/compare/v2.2.0...v2.3.0) (2026-12-17)


### Features

* load .env in npm start and add test suite ([44971d9](https://github.com/askau2003/wrapped-police/commit/44971d9acd3cd215a7c1c02dfa6c71a4f653eda5))


### Bug Fixes

* **deps:** bump better-sqlite3 from 12.11.1 to 13.2.0 ([#4](https://github.com/askau2003/wrapped-police/issues/4)) ([b013c75](https://github.com/askau2003/wrapped-police/commit/b013c75c3b4567dba805e87a419783fc43976ea3))

## [2.2.0](https://github.com/askau2003/wrapped-police/compare/v2.1.0...v2.2.0) (2026-12-16)


### Features

* **commands:** add /timefarm pause and resume ([b78a63d](https://github.com/askau2003/wrapped-police/commit/b78a63dfbb9dfc3a7110dc27268eb7ce80423e21))

## [2.1.0](https://github.com/askau2003/wrapped-police/compare/v2.0.0...v2.1.0) (2026-12-16)


### Features

* **config:** default IDLE_MS and GRACE_MS to 15 minutes ([6fa0cbe](https://github.com/askau2003/wrapped-police/commit/6fa0cbea0641b82abe726eb1afd84268eaf37495))

## 2.0.0 (2026-12-16)

First tagged release. It covers everything since the original bot.

### ⚠ BREAKING CHANGES

* **timefarm:** `/timefarm statistik` is now `/timefarm stats`, and its options `bruger`, `rolle` and `periode` are now `user`, `role` and `period`.
* **timefarm:** `/timefarm` is split into the `stats` and `live` subcommands.
* **config:** `IDLE_MS` and `GRACE_MS` default to 10 minutes, so members are no longer disconnected instantly. Set `GRACE_MS=0` to keep the old behaviour.
* **commands:** `/dashboard` is renamed to `/timefarm`.
* `ACTION` is removed. The bot only disconnects members and never kicks them from the server.

### Features

* Disconnect members who self-mute or self-deafen, with exemptions, a grace period and `DRY_RUN`.
* Disconnect members who stay silent for `IDLE_MS`.
* Log voice time, mute/deafen intervals, silence and disconnects to SQLite.
* **timefarm:** *Most wanted* leaderboard, per-member rap sheet and period filter.
* **timefarm:** *Most real time* leaderboard with each member's share of real time.
* **timefarm:** rap sheet shows real and farmed time with their shares.
* **timefarm:** `/timefarm live` board with an `m:ss` countdown to each disconnect.
* **timefarm:** the bot is now in English.

### Bug Fixes

* **timefarm:** count the full silent stretch as farmed time.
* **timefarm:** cap farmed time at voice time.
