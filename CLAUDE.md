# Vinyl Periphery

A web app that finds albums connected to one you like through shared credits:
session musicians, producers, engineers, designers. It searches Discogs for the
album, reads everyone credited on it, fetches each person's discography, and
ranks albums by how many of those people worked on them.

## Layout

- `api/`: Vercel Functions, one file per endpoint. Each re-exports a handler
  from `backend/handlers/`.
- `backend/handlers/`: the request handlers, written against the subset of
  `req`/`res` that both Express and Vercel's Node runtime provide
  (`req.query`, `req.body`, `res.status().json()`, `res.setHeader()`). Tests
  use `node:test` next to each handler.
  - `search.js`: `GET /api/search` proxies the first Discogs search with the
    app's key and secret.
  - `health.js`: `GET /api/health`.
  - `art.js`: `GET /api/art?key=master:N` (or `release:N`) reads a cover
    from the Discogs master or release with the app's key: `{ key, thumb,
    image }`, nulls for none. The key's 60 a minute are shared with
    `/api/search` and every user, so it answers 429 without calling
    Discogs when the last seen `X-Discogs-Ratelimit-Remaining` is under
    `ART_RESERVE` (20; per instance, best effort) and passes Discogs's 429
    on. The CDN caches answers (30 days for a cover, a day for none).
  - `discogs.js`: `GET /api/discogs?path=/releases/N&…` signs the
    browser's Discogs reads with the app's key (Discogs has refused
    unauthenticated calls since 1 December 2025). Only the paths the app
    reads pass (`ROUTES`: releases, masters and their versions, artists
    and their discographies) with their paging parameters; anything else
    is a 400, so it's no open proxy for the key. The CDN caches answers
    (a day, stale for a week), so a release or discography someone has
    read costs Discogs nothing; Discogs's 429 is passed on with its
    Retry-After. The client calls it through `discogsFetch`
    (`frontend/src/api/discogs.ts`), which waits out up to 3 429s.
  - `event.js`: `POST /api/event` validates analytics events and forwards
    them to the Google Sheet. See `docs/analytics.md`. The client sends
    nothing from a browser with the `vp_no_track` cookie, set and cleared
    at `/no-track` (`NoTrackPage`, not linked), for the owner's own visits.
  - `og.js`: `POST /api/og` renders a square share image (1080x1080)
    (`@vercel/og`) from a JSON payload body (`backend/og/payload.js`, 32 KB
    at most; built by `buildPayload` in `frontend/src/lib/share.ts`): a
    map, laid out by the client,
    a list of top results, swimlanes (`lanes`) or a transit map
    (`transit`), all of the same chosen albums. Every image's caption is
    one short sentence on what it shows (`imageCaption`: "The 12 albums
    sharing the most people with Unmap, with some roles hidden."); filters,
    likes and hides aren't named, only whether some roles are off. For one
    search, the map and the list draw its top results as filtered and
    sorted on the page; the map groups people around the circle by role category
    (`frontend/src/lib/albumMap.ts`). The share sheet can take albums out
    or add any result; adding a hidden one switches its people on in the
    filters (`frontend/src/lib/shareSelection.ts`). Two toggles: album
    covers (off: titles and artists only) and, on that map, lines from
    each person to their albums. Names and dots there come first: covers
    move off them (`MAP_DOT_CLEAR`), and the dots are drawn last, over
    everything. For a stack, the map is of album
    overlap, not people (`frontend/src/lib/stackMap.ts`): the stack's
    albums on a ring (a regular polygon with sides one step long, the
    start at the top), and results placed by what they link
    (`placeResults`): at the weighted mean angle of their stack albums
    (weights: people shared), outside the ring beyond the one album they
    link, or inside, nearer the middle the more they link. `relaxGraph`
    then pushes covers apart (stack albums fixed) and keeps every line at
    least `MIN_LINK` long. Covers scale with the ring (the smallest scale
    whose result covers clear `COVER_FLOOR`, 64px at 1080, once fitted:
    `fitToCanvas`), and the sheet offers no more results than fit above
    that floor (`stackMapCapacity`, "Up to N for this stack"). Lines run
    edge to edge from results to the stack albums they link, muted and
    thicker for more people shared (`w`); none between the stack's own
    albums. A stack's images are titled with the stack's name (payload
    `st`; the eyebrow still names the picture, "Transit map", and there's
    no subtitle unless written); the centre album keeps its own title.
    Appearance also edits the image's subtitle (payload `sub`; a search's
    defaults to its artist) and caption (`d`), each cleared to leave it
    off, with "Use the default" (`ShareDraft.text`, `ImageText`). A
    stack's sheet draws the Results tab's filtered results in
    that tab's order (likes first if switched) and takes albums out or
    adds them. Typing "no
    boilerplate" in the sheet's album search unlocks a switch that drops
    the header and site so the graph fills the image (`nb`).
    Never calls the Discogs API; only cover images (Cover Art Archive, and
    `i.discogs.com` for `d:<path>` art, rebuilt on that host only), with
    initials when they don't load. Fonts are
    vendored in `backend/og/fonts` (SIL OFL).
    The sheet's controls edit a draft (`ShareDraft`); nothing is made on
    open: the image is made on Make image (after covers, up to
    `COVER_WAIT_MS`), then on Regenerate, or when Show picks another
    layout once there is one. Controls come in one order for every layout
    and page, as numbered steps: 1 Picture (Show), 2 Albums (one count for
    every layout, `ShareDraft.count`, 4 to 24: the map draws up to 24,
    the others the top 12 of them, `LAYOUT_MOST`; and a "From this page" box
    with the page's own sort, `PageSort`, and filter switches), 3 People
    (one count for People and Transit, `ShareDraft.people`, 3 to 12; a
    note on who the map and list draw), 4 Appearance (how it's drawn), 5
    Fine-tune (the albums in the image). Step 4 is titled Appearance. "Reset image settings" puts the
    draft back to its defaults, keeping the picture and the page's own
    settings (`share_reset`). A stack's image keeps
    its Results tab's order (`pageOrder`), liked albums first if switched. The preview is that image's blob, which is also the file
    shared or downloaded, with no link. While the draft's payload differs
    from the image's (`draftChange`: covers found since, or anything
    else), the preview dims and the action is Regenerate. While making or
    sharing, the action button shows a sweep and a running bar
    (`ButtonBusy`). Drafts and the
    last image are kept per search or stack in memory while the page is
    open (`src/lib/shareDrafts.ts`). The sheet also has the page's filter
    switches (`src/lib/filterToggles.ts`: one list per mode, used by the
    filter panels too) and, for a stack, its albums (one switched off
    leaves the ring, `stackMembersOn`). They change the page's own filter
    state, not a copy, so the image is always of the page. The sheet opens
    from "Create visual" on results and stack pages (`ShareButton`);
    pictures are offered in the order People, Transit, Map, Results. Old `/s?…&to=…` links (from when
    shares carried one) redirect client-side to `to` (`legacyShareTarget`).
- `backend/server.js`: Express server that mounts the same handlers, for
  local development (and Heroku until the move to Vercel is finished). In
  production mode it also serves `frontend/dist`.
- `vercel.json`: build settings, the SPA fallback to `index.html`, and asset
  caching.
- `frontend/`: React 18, TypeScript, Vite, Tailwind 3, shadcn/ui (Radix),
  TanStack Query.
  - `src/api/`: Discogs calls and the search pipeline (as mutations).
    A main artist's page lists every member the band has ever had, so
    members count only when the album's credits name them (they're marked
    as band, `member` source, with their credited roles); only an album
    with no credits on any release read gets them all as "Band Member", a
    fallback (`addBandMembers`). Older saved searches are cleaned the same
    way as they load (`withoutUncreditedMembers` in `migrateSearch`).
    `releaseCredits.ts` reads what each person did on a result album, fetched
    when its row is first opened (`useReleaseCredits`), queued 2.5s apart,
    and kept in localStorage by `src/services/creditsCache.ts`. When the
    credits don't name someone, the row falls back to how their own
    discography lists the album (`EnrichedRelease.contributions`; older
    searches have `appearances`, the first entry only). A master row reads
    the versions its people are listed on (`versionTargets`).
  - Album art: `src/api/musicbrainz.ts` maps Discogs URLs to MusicBrainz
    ids in batches (about 1 request a second), `src/api/coverArt.ts` queues
    them with rows on screen first, `src/services/coverCache.ts` keeps the
    mappings (misses too) in their own IndexedDB database, and
    `useCoverArt` gives rows Cover Art Archive URLs as they resolve.
    Covers still missing (a MusicBrainz miss, or an archive image that
    failed to load: `AlbumCover` reports it) can be fetched from Discogs,
    only when the user presses "Find N missing covers" (`FindCovers`,
    `useFindCovers`: share sheet and both Results lists). `src/api/
    discogsArt.ts` asks `/api/art` one key every 1.5s and stops on a 429,
    with no retry. Answers are stored on the cover entry (`discogs`,
    misses rechecked after 30 days); rows prefer the archive, then the
    Discogs thumb, and share images use the full-size one (`large`).
  - `src/contexts/cache/`: search results, filter state, persistence. Every
    search goes into the library (IndexedDB, `src/services/db.ts`) as it
    finishes and stays until deleted; filter changes are written as they
    settle. There's no session store or Save button. (`savedSearchIds`
    lists every search; the name is older than this.)
  - `src/lib/lineage.ts`: how each search was reached (`SearchCache.lineage`),
    kept as history only: stacks no longer come from it (they did before
    DB v4; `stacksFromLineage` turned those into records once). Every
    search goes into the flat list of albums, whatever it was started
    from. "Search from this album" is in the open row's footer and every
    row's "⋯" menu (`AlbumMark`); a one-time tip in the first row opened
    says what it does (`useTip`, `src/services/tips.ts`, `searchFromNote`).
    An album already searched shows "Open your search" instead, and "Add
    to stacks…" (its Stacks drawer) on a search's results, or "Add to this
    stack" on a stack's Results tab when it isn't in it.
  - `src/lib/transformers/`: role and name cleanup, with Jest tests.
    `roleCategories.ts` puts roles under the headings of Discogs's credits
    list, which the Roles filter groups by (Vocals, Instruments, Featuring &
    Presenting, Conducting & Leading, Writing & Arrangement, Production,
    Remix, DJ Mix, Technical, Visual, Acting, Literary & Spoken,
    Management, Other). Every Discogs role is listed by name in
    `discogsRoles.ts`; other spellings fall back to their endings, plurals
    and common words.
  - `src/lib/releases.ts`: discography items to results. Each result has a
    `type` and a `key` (`"master:N"` / `"release:N"`); `SearchCache.releases`
    is keyed by `key`. Searches stored before keys existed are migrated as
    they load (`migrateSearch`). Artist names lose Discogs's
    disambiguation numbers ("Squid (29)" is "Squid", `withoutArtistNumber`)
    as discographies are read; older searches and stacks are cleaned as
    they load (`withoutArtistNumbers`, `withoutMemberNumbers`).
  - Likes and hides: each result row ends in one slot (`AlbumMark`): "⋯",
    a filled heart when liked or a crossed-out eye when hidden; it always
    opens the row's menu (Search from this album, Like or Unlike, Hide or
    Show again). A hidden
    album isn't liked. A like belongs to the album (its
    result key), so it shows in every search; kept in localStorage by
    `src/services/likes.ts` (`useLikes`). Liked albums fill in the share
    map. Hides are kept the same way (per album, in
    `src/services/hidden.ts`, `useHidden`): hidden albums leave the
    results unless "Show hidden albums" (`filterState.showHidden`) is on,
    and never go into a share image.
  - `src/lib/roleGroups.ts`: five coarse role groups (band, session and
    guests, production, engineering and mastering, art and design, plus
    other) on top of the Discogs headings, for the visuals. "Band" is the
    main artist and members (`Contributor.sources`), not a role string.
    `primaryGroup` picks band > production > engineering > session > art.
    `Contributor.discography` records how much of each person's
    discography was read (`capped`: the page cap cut their oldest items).
    The visuals' plan is `features/new-visuals.md`.
  - Swimlanes and transit maps are share images only, beside the map
    and the list: the share sheet's Show offers Map, Results, People and
    Transit for a search, and Map, People and Transit for a stack. Every
    layout draws the same albums: the page's filters, then the sheet's
    one count and edits (`planShare`; a stack caps every layout at what
    its map can draw). No covers on either.
    - People (`src/lib/swimlanes.ts`, `lanes` payload): a lane per person
      who counts and links one of the page's results (all of them, as
      filtered there: the album count doesn't apply), the top
      `ShareDraft.people` by albums plus those added and less those taken
      out by hand (`chooseLanes`, `pickIds`, `ShareDraft.peoplePicks`); a
      mark per year for every album they worked on, between the sheet's
      From and To years when set (`withinYears`, `ShareDraft.years`),
      1px taller per album that year (`LANE_TICK_PER_ALBUM`) up to most of
      the row, marks closer than `LANE_TICK_GAP` drawn as one with their
      counts summed (`laneMarks`); no key. Its sheet steps are Picture,
      Years, People (count, then who's drawn with Remove and a search to
      add anyone: `PeopleControls`) and Appearance: no page filters box and
      no album fine-tune. The searched album's year (or every stack
      album's) is each person's own mark drawn red, labelled once above the
      lanes; no line across them. Lanes sort by
      primary group, then first year; undated items are counted, not
      drawn; lanes the page cap cut short are dashed before their first
      year.
    - Transit (`src/lib/transitMap.ts`, `transit` payload): the searched
      album (or the stack's albums, those switched on) and the albums
      chosen are stations (`searchTransit`, `stackTransit`); the people who
      count on two or more are lines (as many as the sheet's People
      count, 3 to 12, picked by hand like the People image's with the same
      `PeoplePicker`: `transitPeople`; only those drawn are named, so the
      image lists no one left out), each running through its
      stations in its own year order. No time axis: stations go where the
      lines read best, found by a seeded simulated annealing on a grid
      (`SCORE`): no turn over 90° anywhere; bends at 45°, right angles
      only where a station splits many ways; lines like running straight,
      less the longer they have; lines splitting at a station (or joining
      from different stations) go clearly different ways; never over a
      station a line skips, few crossings or touches, no legs along other
      legs, stations apart, compact, a mild overall flow. Legs are
      straight or one run and one diagonal; lines sharing a leg run side
      by side (`bundleOrder`): a line joining a bundle keeps the side it
      came from, a line starting there goes outside, on the side it later
      leaves by, and no pair swaps along a stretch they share. Legs
      between different stations that still share track (the score makes
      it rare, the grid can't always avoid it) are drawn as one bundle
      there, each on the side it turns off to (`trackSlots`), so no line
      hides another. The searched or stacked albums are ringed in
      red. `shareTransitMap` searches both flows roughly, refines the one
      that scores better, and draws it at the grid size that fits the
      square best with no labels colliding. Labels sit beside the
      stations only when that fits at full size with no line through
      them; otherwise stations are numbered (in time order) and their
      titles listed in a column beside the map (`legend`, payload `sl`),
      in whichever flow draws bigger there. The sheet's "Station titles
      in a legend" switch overrides that (`ShareView.legend`; unset,
      whichever fits). Layouts are cached by input.
      Line colours are `LINE_COLOURS` in `render.js`: twelve, apart in every pair, never red;
      past six lines the legend under the map has three columns (`legendColumns`).
  - `src/lib/filters.ts`: chip state, "must include" (`filterState.required`,
    optional because older saved searches lack it), active filter count.
    "Only liked albums" is `filterState.likedOnly` (also optional). A new
    search (and Reset) has every contributor on but only the musicians'
    roles (Vocals, Instruments, Featuring, Conducting) and Other
    (`defaultRoleStates` in `lib/results.ts`); results start
    sorted Most shared, then Popular (`useResultsSort`).
  - `src/components/ui/`: shadcn primitives. Edit sparingly.
  - Artists (`LibraryArtist`, `libraryArtists` in `src/lib/stacks.ts`,
    `useLibraryArtists`) are derived, not stored: every search grouped by
    main artist (`artistKeyOf`: "artist:squid", Discogs numbers, case and
    spacing ignored), so a new search joins its artist as it finishes.
    The library's tabs are Albums, Artists, Stacks. An artist's page
    (`/library/artist/:artist`, `ArtistPage` in `StackPage.tsx`) is a
    stack starting from the artist (`artistStack`): the same Albums and
    Results tabs, every album at step 0. Which of their albums count is
    the page's stack filters' `albums` (stored under the artist's id;
    `pruneStackFilters` keeps `artist:` ids), switched from the header
    (`ArtistAlbumToggles`) or the filters' Albums group. A stack can start
    from an artist (`StackMember.kind: "artist"`, `targetKey` its id,
    only as the first member for now): `libraryStack` puts all its albums
    first (`StackArtist`), `stepsFromStart`/`strandedBy` take them all as
    step 0 (`startCount`), `holds` counts any album of theirs
    (`holdsByArtist`: no Remove in the drawer), and the stack page shows
    them as one `ArtistCard` with its own album switches (the stack's
    filters). New stack on an artist's page seeds the stack's filters
    from the artist's (`StackEditor.initialFilters`).
  - An album's Stacks button carries a "+" badge when it's in no stack
    but could join one (`stackBadge`, `StackBadgeIcon`: library cards and
    the results header).
  - Stacks are records of their own (`src/lib/stackRecords.ts`, IndexedDB
    `stacks`, DB v4): a name and its albums (`StackMember`: search id,
    album key, title, artist, art), the first being the start. An album
    can be in any number of stacks; a member resolves to its search by
    album key, so a repeat run stays in. Every album added must link to
    one already in (`canJoin`: one has the other among its results).
    Taking one out that strands others (`strandedBy`: no link back to
    the start) asks first (`useStackRemoval`); they stay, under "Not
    linked to the start". Deleting a stack (its page, with Undo) never
    deletes its albums; albums are deleted from their own results page,
    or several at once with Select on the library's Albums tab (cards
    become check boxes; a bar at the bottom has Select all, Cancel and
    Delete, then a toast with Undo: `src/lib/librarySelection.ts`,
    `deleteSearches`, `restoreSearches`). A deleted album stays in its
    stacks ghosted, with Search to run it again. The library has three tabs, Albums (first, the default),
    Artists and Stacks (New stack) (`LibraryPage`). `StackEditor` makes and edits a stack: name, albums
    in order with Remove, and the library to add from, albums that don't
    link yet greyed out with a note. An album's Stacks drawer
    (`StackDrawer`: results page header, library and stack cards) lists
    every stack with Remove, Add, or why it can't (`stackOptionsFor`), and
    New stack with this album. `src/lib/stacks.ts` resolves records
    against the library (`libraryStacks`, `useLibraryStacks`) and lays a
    stack out (`stackLayout`: steps from the start by credit links,
    `UNLINKED` apart, parents for each card's link line, `linkLineText`).
  - A stack's Results tab reads its searches as one album:
    `src/lib/metaAlbum.ts` (takes any set of searches: credits, people
    deduped with their albums, results merged less the members; the share
    map's `stackResults` is built on it). `src/lib/stackFilters.ts` filters
    it by credit, with member albums as a filter too (off, or required in "must include"),
    and scores links (member albums linking a result with someone who
    counts) and shared; default sort links, then shared, then Popular. Each
    row's count follows the primary sort: people shared under Most shared,
    links otherwise. "Match each album's own filters" sets the stack's
    filters from its albums' (`filtersFromMembers`), with a line saying so.
    Filters are stored per stack id in IndexedDB (`stack-filters`, DB v3,
    `useStackFilters`), start with every chip on, and go with the stack.
    Share draws the filtered results.
  - Routes (React Router): `/` home, `/library`,
    `/library/stack/:stackId` (Albums tab; `?view=results` for Results),
    `/library/artist/:artist` (the same tabs), and
    `/results?artist=…&album=…`, plus `&master=N` or `&release=N` when the
    Discogs album is known. A results page's back link goes where it was
    opened from (a stack or the library); otherwise to its stack when it's
    in exactly one, or the library (`useResultsBack`). Every page below the top
    level has its back link in one place per width (`usePageBack`): the
    header's chevron on phones, `PageBack` above the title from md. Results
    and stack pages share their top (`PageHero`) and its actions, labelled
    and outlined at every width (`pageAction`), in a row under the title on
    phones. A results URL names the album, not a cached
    search, so it works on any device: without the search cached, the page
    offers to run it. Each search has a `target` (`src/lib/searchTarget.ts`):
    the first search result's master, or the clicked row's master or
    release. Searches started from a row skip `/api/search`
    (`src/api/searchTarget.ts`). Old `/results/:searchId` links redirect. Route helpers
    live in `src/lib/routes.ts`.
- `docs/redesign/`: the current UI redesign. Read `DESIGN.md` before any UI
  work.
- `docs/user-flows.md`: every user flow (entry, steps, events, friction),
  how stacks form, and ranked recommendations. Update it with any change to
  a flow.
- `features/`: proposals for features not built yet, one Markdown file each.

## Commands

From `frontend/`:

- `npm run dev`: Vite on 5173, proxies `/api` to localhost:5000
- `npm run lint`, `npx tsc -b`, `npm test`, `npm run build`

From the repo root:

- `npm run server`: backend with nodemon (needs `CONSUMER_KEY` and
  `CONSUMER_SECRET` in `.env`)
- `npm test`: backend handler tests (`node --test`)

Hosting: moving from Heroku to Vercel. See `docs/deploy.md`. Until the DNS
switch both run from `main`, so keep `backend/server.js` and
`heroku-postbuild` working.

## Rules

- Branch from `develop`, PR into `develop`. `main` is release.
- UI work follows `docs/redesign/DESIGN.md` and `docs/redesign/tokens.md`.
  Use the token names (`bg-surface`, `text-muted-foreground`, `border-strong`,
  `font-display`). No hex values or arbitrary colours in components.
- The legacy theme names (`text-text-primary`, `bg-bg-primary`,
  `primary-main`, `font-primary`, `font-secondary`) are gone; don't bring
  them back.
- Nothing smaller than 12px. Touch targets at least 44px.
- Check every UI change at 390px and 1440px wide.
- Keep domain logic (filtering, scoring, Discogs parsing) out of components so
  it can be tested on its own.
- The redesign does not change data fetching, scoring or the cache shape.
  Note any data gap in the PR instead.
- New user-facing actions worth measuring get a `track()` call
  (`src/lib/analytics.ts`). Add the event name to both allowlists and to the
  table in `docs/analytics.md`.
- Discogs refuses unauthenticated requests. Every Discogs call goes
  through the backend with the app's key (`/api/search`, `/api/art`,
  `/api/discogs`), whose 60 a minute are shared by every user. Do not call
  `api.discogs.com` from the browser, and do not add Discogs calls from
  components.
- Discogs's terms ask for "Data provided by Discogs" with a link: it's in
  the footer; keep it.

## Known issues (not fixed yet)

- Contributor discographies are read 500 items a page, newest first
  (`discographyUrl`: `sort=year&sort_order=desc`), up to
  `MAX_DISCOGRAPHY_PAGES` (4, so 2,000 items) per person. The search reads
  everyone's first page, then the further pages those announced
  (`listContributorReleases`), so the progress counts calls and its time
  left settles after the first pass. The few people
  past the cap lose their oldest credits (`discographies_capped` on
  `search_completed` counts them). Discogs's default order grouped items
  by role first, which cost the latest Appearance credits instead.
- In `/artists/{id}/releases`, release-type items carry no `master_id`
  (none of 32 sampled from Keltner and Albini): they are releases with no
  master (compilations, promos, singles; confirmed for 2429544, whose own
  release record has no `master_id`, unlike releases that belong to one).
  Albums with versions come as one master item, so duplicate versions are
  rare. A release folds into a master only when the master's
  `main_release` is that release.
- An item's `main_release` is the release where that person has that role,
  not the master's main release: the same master can appear several times
  with different ones (In Utero: Producer 465796, Remix 4943830). Results
  keep every entry per person (`EnrichedRelease.contributions`, each with
  its version), and an opened master row reads credits from those versions,
  up to `MAX_CREDIT_VERSIONS` (3). The result's own `mainRelease` is still
  the first contributor's.
- The app's key's 60 requests a minute are shared by every user. Each
  browser keeps to 24 a minute (`REQUEST_DELAY_MS`) and the CDN caches
  answers, but a few people searching at once will hit 429s and slow
  down. Per-user Discogs sign-in (OAuth) would give each their own 60.
