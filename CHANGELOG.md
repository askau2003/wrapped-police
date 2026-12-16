# Changelog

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
