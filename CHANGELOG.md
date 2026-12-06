# Changelog

## master (pre-release)

### Added

- authentication on the API: the GraphQL API and /jobs board now require
  a JWT token. login on the web UI at /login with the `APP_PASSWORD`
  password from your `.env` (default `bobarr`, please change it).
- database schema is now managed by migrations instead of synchronize.
  existing installs are detected and updated automatically.
- manual search season pack (https://github.com/iam4x/bobarr/pull/172)
- block torrent results whose release name contains configured keywords via the
  `blocked_torrent_keywords` setting (ex: `ai upscaled, ai enhanced`)
- documentation screenshots are generated from a running instance with
  `yarn screenshots` (Playwright), the README gallery lives in `docs/screenshots`

### Added

- added FlareSolverr for solving CloudFare on certains trackers within jackett (https://github.com/iam4x/bobarr/issues/165)
- update jobs ui
- update nodejs to v14
- track downloaded files path in database (https://github.com/iam4x/bobarr/issues/96)
- `reorganizeTVShow(tvShowId)` and `reorganizeLibrary` GraphQL mutations:
  re-run the organize job for every season/episode/movie that still has a
  torrent, so entries created by older organize behaviour (e.g. symlinks) can
  be repaired without re-downloading. Exposed as a "Library repair" button in
  Settings > Actions (web UI).

### Fixes

- posters no longer disappear when TMDB cannot be reached. the image proxy
  retries with an IPv4 keep-alive agent (Node's Happy Eyeballs aborted each
  address family after ~250ms, so cold connects kept timing out), writes cache
  files atomically, and serves a transparent placeholder instead of a 500 when
  the image host is down. the web client no longer requests an extension-less
  `/image-cache?i=w220_and_h330_face` when a library row has no `posterPath`.
- cache `/movie/popular` + `/tv/popular` with the same 7 day / 90 day stale
  shadow copy as the rest of the TMDB calls, so the search page keeps showing
  Popular Movies and Popular TV Shows during a TMDB outage.
- TMDB HTTP client uses an IPv4 keep-alive agent so a single dropped SYN no
  longer turns into a `TMDBUnavailableError` + 30s open circuit.
- winston: stringify log metadata defensively (circular request/error objects
  used to crash the logger and hide the real exception).
- organize: hardlink downloaded files into the library and fall back to
  copying when the download and library folders are on different filesystems.
  symbolic links are no longer used because their target was a container-only
  path (`/downloads/...`) that media servers like Jellyfin could not resolve.
- sonarr/radarr compatibility: only report `hasFile`/`isAvailable` once the
  file has been organized (PROCESSED), instead of while the torrent is merely
  downloaded, so the client no longer advertises files that are not in the
  library yet.
- update strategy for scannig library
- handle multi part episodes when downloading a season pack
- wrap organize library jobs into transactions (better error handling if something fails)
- ensure torrent still exists in refresh torrent job (https://github.com/iam4x/bobarr/issues/153)

## [v1.0.0-beta.3] - 2020-12-14

### Fixes

- fix install script, make `./mediora-server.sh` an executable
- fix start script by printing all api logs

## [v1.0.0-beta.2] - 2020-12-14

### Added

- display downloaded torrent informations in movie details card (https://github.com/iam4x/bobarr/pull/146)
- choose the origanize file strategy between symlink, move or copy (https://github.com/iam4x/bobarr/issues/130)
- upload own .torrent or paste magnet link (https://github.com/iam4x/bobarr/issues/123)
- env variable to change movies/tvshows folder name (https://github.com/iam4x/bobarr/issues/116)
- calendar based on your actual library (https://github.com/iam4x/bobarr/issues/75)
- clear redis cache action in settings
- pushed images on docker hub with arm support (https://github.com/iam4x/bobarr/issues/163 and https://github.com/iam4x/bobarr/issues/41)
- add install and start script (https://github.com/iam4x/bobarr/issues/4)

### Fixes

- sort movies and tvshows by recently added
- handle multiple files with same extensions, like a sample of the movie downloaded
- cache requests to tmdb api (perf)
- fix discover download tvshow fails (https://github.com/iam4x/bobarr/issues/104)
- enable firewall in vpn container, this will prevent download starts before vpn is connected (https://github.com/iam4x/bobarr/issues/132)
- disable ipv6 in vpn container (https://github.com/iam4x/bobarr/issues/133)

## [v1.0.0-beta.1] - 2020-05-20

### Added

- download movies / tv shows
- search movies / tv shows with keywords
- search movies / tv shows with filters (year, genre, score...)
- recommendations based on what you have in your library
- scan your library to automatically track what you manually download
- auto-download missing movies / tv shows periodically
- auto-download new tv shows episodes
- support multi languages torrent trackers
