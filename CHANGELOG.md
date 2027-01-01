## 0.27.0 (2027-01-01)

### 🚀 Features

- sign in to Google for one run and hand a child a secret on descriptor 3 ([#424](https://github.com/kedrzu/nzyme/pull/424))
- ⚠️  **gmail-cli:** move to nodemailer 11, and update dependencies for the 2026-12-28 run ([#429](https://github.com/kedrzu/nzyme/pull/429))
- **oxlint:** add the endpoint-name rule ([#428](https://github.com/kedrzu/nzyme/pull/428))
- **spotify-cli:** control playback, edit playlists and save to the library ([#435](https://github.com/kedrzu/nzyme/pull/435))

### 🩹 Fixes

- keep a merge in progress when setup runs ([#431](https://github.com/kedrzu/nzyme/pull/431))
- **github-cli:** match only pull requests from the same repository ([#425](https://github.com/kedrzu/nzyme/pull/425))
- **pen:** recognise components with variants ([#430](https://github.com/kedrzu/nzyme/pull/430))
- ⚠️  **pulumi:** refuse to deploy a stack after a denied update without a refresh ([#427](https://github.com/kedrzu/nzyme/pull/427))
- ⚠️  **trace:** report a build that records no sources as no-source-content, not stale-build ([#421](https://github.com/kedrzu/nzyme/pull/421))
- **trace:** record a test whose pages ran no script or were left before their scripts ran ([#423](https://github.com/kedrzu/nzyme/pull/423))
- ⚠️  **vue-forms:** write an empty string when a post code input is emptied ([#433](https://github.com/kedrzu/nzyme/pull/433))
- **vue-utils:** keep a storage entry from another tab that this tab cannot read ([#432](https://github.com/kedrzu/nzyme/pull/432))

### ⚠️  Breaking Changes

- **vue-forms:** write an empty string when a post code input is emptied  ([#433](https://github.com/kedrzu/nzyme/pull/433))
- **gmail-cli:** move to nodemailer 11, and update dependencies for the 2026-12-28 run  ([#429](https://github.com/kedrzu/nzyme/pull/429))
- **pulumi:** refuse to deploy a stack after a denied update without a refresh  ([#427](https://github.com/kedrzu/nzyme/pull/427))
- **trace:** report a build that records no sources as no-source-content, not stale-build  ([#421](https://github.com/kedrzu/nzyme/pull/421))

### ❤️ Thank You

- Michał Kędrzyński

## 0.26.0 (2026-12-21)

### 🚀 Features

- ⚠️  update dependencies, with majors of published ranges ([#417](https://github.com/kedrzu/nzyme/pull/417))

### 🩹 Fixes

- **assistant:** count ledger defer --days in calendar days ([#419](https://github.com/kedrzu/nzyme/pull/419))

### ⚠️  Breaking Changes

- update dependencies, with majors of published ranges  ([#417](https://github.com/kedrzu/nzyme/pull/417))

### ❤️ Thank You

- Michał Kędrzyński

## 0.25.0 (2026-12-21)

### 🚀 Features

- ⚠️  **assistant:** do a list of actions with a deferred ledger item on its day ([#420](https://github.com/kedrzu/nzyme/pull/420))

### 🩹 Fixes

- **pulumi:** skip stacks with no deployed outputs in output ([#414](https://github.com/kedrzu/nzyme/pull/414))
- **pulumi:** colour the preview output like deploy, refresh and destroy ([#422](https://github.com/kedrzu/nzyme/pull/422))

### ⚠️  Breaking Changes

- **assistant:** do a list of actions with a deferred ledger item on its day  ([#420](https://github.com/kedrzu/nzyme/pull/420))
  `defineLedgerCommands` takes `deferralHandlers`, a list with one handler per source, instead of `deferralHandler`. `defineLedgerDeferralHandler` takes `source` instead of `covers`, and `actions` as `{ description, argument? }`. `choose` is now the optional `showPlan(item, actions)`, `decide` answers `act`, `review` or `gone`, and `perform(deferral)` does the whole list. `LedgerDeferrals.defer` requires `actions`, and `finish` takes `done`, `review` or `gone`. `ledger deferred` and `ledger expire` print one more column, the actions.

### ❤️ Thank You

- Michał Kędrzyński

## 0.24.1 (2026-12-21)

### 🚀 Features

- **assistant:** put ledger items off until a day ([#418](https://github.com/kedrzu/nzyme/pull/418))
- **i18n-compiler:** turn orphan fixing off for a translation file with $fixOrphans ([#413](https://github.com/kedrzu/nzyme/pull/413))

### 🩹 Fixes

- **github-cli:** wait for every required check before merging ([#415](https://github.com/kedrzu/nzyme/pull/415))
- **pulumi:** make destroy --preview --force preview instead of destroying ([#412](https://github.com/kedrzu/nzyme/pull/412))

### ❤️ Thank You

- Michał Kędrzyński

## 0.24.0 (2026-12-17)

### 🚀 Features

- **assistant,gmail-cli:** skip Gmail mail by a hook, as filtered, and refilter new items ([#405](https://github.com/kedrzu/nzyme/pull/405))
- ⚠️  **gmail-cli:** let filters move mail to the Trash ([#404](https://github.com/kedrzu/nzyme/pull/404))

### ⚠️  Breaking Changes

- **gmail-cli:** let filters move mail to the Trash  ([#404](https://github.com/kedrzu/nzyme/pull/404))

### ❤️ Thank You

- Michał Kędrzyński

## 0.23.0 (2026-12-15)

### 🚀 Features

- support vite 8 alongside vite 7 ([#408](https://github.com/kedrzu/nzyme/pull/408))
- **gcal-cli:** google calendar commands for agents ([#403](https://github.com/kedrzu/nzyme/pull/403))
- **gcal-cli:** secondary calendars, all-day events, locations, search and a write journal ([#411](https://github.com/kedrzu/nzyme/pull/411))
- **linear-docs:** sync Linear documents with a local Markdown folder ([#402](https://github.com/kedrzu/nzyme/pull/402))
- ⚠️  **rollup-utils,tsconfig:** remove vueLibConfig and typescript-vue-plugin, update dependencies for the 2026-12-14 run ([#396](https://github.com/kedrzu/nzyme/pull/396))
- **typography:** add remarkMinHeadingDepth remark plugin ([#400](https://github.com/kedrzu/nzyme/pull/400))

### 🩹 Fixes

- ⚠️  **aws:** replace s3-sync-client with an in-house S3 sync ([#401](https://github.com/kedrzu/nzyme/pull/401))
- **gcal-cli:** run from source without generated translation files ([#409](https://github.com/kedrzu/nzyme/pull/409))
- **nuxt-tools:** restore the nuxt ^4.4.8 peer range and compile against nuxt 4.4 and 4.7 alike ([#407](https://github.com/kedrzu/nzyme/pull/407))
- **nuxt-tools,vite-img,pulumi:** compile against nuxt 4.7 and rollup 4.71 ([#406](https://github.com/kedrzu/nzyme/pull/406))
- **openapi:** let fetch set the multipart content type, boundary included ([#397](https://github.com/kedrzu/nzyme/pull/397))

### ⚠️  Breaking Changes

- **aws:** replace s3-sync-client with an in-house S3 sync  ([#401](https://github.com/kedrzu/nzyme/pull/401))
- **rollup-utils,tsconfig:** remove vueLibConfig and typescript-vue-plugin, update dependencies for the 2026-12-14 run  ([#396](https://github.com/kedrzu/nzyme/pull/396))

### ❤️ Thank You

- Michał Kędrzyński

## 0.22.2 (2026-12-14)

### 🚀 Features

- **assistant:** leave chats out of the WhatsApp ledger source's all mode ([#399](https://github.com/kedrzu/nzyme/pull/399))
- **utils:** add getTrustedClientIp for the client address behind a load balancer ([#392](https://github.com/kedrzu/nzyme/pull/392))

### 🩹 Fixes

- **gmail-cli:** show the newest reply in search, keep inline answers and Gmail forwards ([#398](https://github.com/kedrzu/nzyme/pull/398))

### ❤️ Thank You

- Michał Kędrzyński

## 0.22.1 (2026-12-14)

### 🚀 Features

- **openapi-cli,todoist-cli:** add Todoist for agents over API v1, without deletes ([#391](https://github.com/kedrzu/nzyme/pull/391))

### ❤️ Thank You

- Michał Kędrzyński

## 0.22.0 (2026-12-14)

### 🚀 Features

- ⚠️  **assistant,cli-core,fireflies-cli,gmail-cli,utils:** add @nzyme/assistant with the ledger shared by assistants, and define the Gmail and Fireflies clients as services ([#394](https://github.com/kedrzu/nzyme/pull/394))

### ⚠️  Breaking Changes

- **assistant,cli-core,fireflies-cli,gmail-cli,utils:** add @nzyme/assistant with the ledger shared by assistants, and define the Gmail and Fireflies clients as services  ([#394](https://github.com/kedrzu/nzyme/pull/394))

### ❤️ Thank You

- Michał Kędrzyński

## 0.21.0 (2026-12-12)

### 🚀 Features

- ⚠️  **cli-core,linear,node-utils,slack-cli:** sign agent writes with a product-supplied line naming the agent and model, and drop waiting for Slack replies ([#385](https://github.com/kedrzu/nzyme/pull/385))
- **fireflies-cli:** add Fireflies meeting commands for agents ([#386](https://github.com/kedrzu/nzyme/pull/386))
- **gmail-cli:** add opt-in filter commands that only add and remove labels ([#388](https://github.com/kedrzu/nzyme/pull/388))
- ⚠️  **slack-cli:** list and download the files attached to messages ([#393](https://github.com/kedrzu/nzyme/pull/393))
- ⚠️  **vite-img:** cache in the main checkout of the git clone by default ([#384](https://github.com/kedrzu/nzyme/pull/384))
- ⚠️  **vue-forms:** make useYearInput a typed four-digit field only ([#387](https://github.com/kedrzu/nzyme/pull/387))
- **whatsapp-cli:** read WhatsApp chats, messages and attachments from the macOS app, on Node for npx ([#395](https://github.com/kedrzu/nzyme/pull/395))

### ⚠️  Breaking Changes

- **slack-cli:** list and download the files attached to messages  ([#393](https://github.com/kedrzu/nzyme/pull/393))
- **vue-forms:** make useYearInput a typed four-digit field only  ([#387](https://github.com/kedrzu/nzyme/pull/387))
- **cli-core,linear,node-utils,slack-cli:** sign agent writes with a product-supplied line naming the agent and model, and drop waiting for Slack replies  ([#385](https://github.com/kedrzu/nzyme/pull/385))
- **vite-img:** cache in the main checkout of the git clone by default  ([#384](https://github.com/kedrzu/nzyme/pull/384))

### ❤️ Thank You

- Michał Kędrzyński

## 0.20.0 (2026-12-09)

### 🚀 Features

- ⚠️  **cli:** replace depcheck with knip for unused dependencies ([#367](https://github.com/kedrzu/nzyme/pull/367))
- **cli-core:** add prompt helpers on @inquirer/prompts and drop enquirer ([#377](https://github.com/kedrzu/nzyme/pull/377))
- **gmail-cli:** add a standalone gmail binary configured by .gmail-cli.json ([#383](https://github.com/kedrzu/nzyme/pull/383))
- **linear:** sign in to Linear through OAuth instead of a personal API key ([#340](https://github.com/kedrzu/nzyme/pull/340))
- **linear:** use the OAuth sign-in in the task commands and survive a concurrent token refresh ([#342](https://github.com/kedrzu/nzyme/pull/342))
- **linear:** lead task PR titles with the task and give every stack node the full title ([#360](https://github.com/kedrzu/nzyme/pull/360))
- **linear:** refuse a branch and pull request for an issue outside the configured teams ([#361](https://github.com/kedrzu/nzyme/pull/361))
- ⚠️  **logging:** remove logging-ui and the websocket logger transport ([#353](https://github.com/kedrzu/nzyme/pull/353))
- ⚠️  **logging:** flat scalar log payloads and lint rules for payloads and messages ([#351](https://github.com/kedrzu/nzyme/pull/351))
- **outline:** sync an Outline workspace with a local Markdown folder from Claude Code hooks ([#321](https://github.com/kedrzu/nzyme/pull/321))
- **outline:** create and share collections from the cli ([#339](https://github.com/kedrzu/nzyme/pull/339))
- ⚠️  **project-utils:** signal only the checkout's own port listeners ([#350](https://github.com/kedrzu/nzyme/pull/350))
- **pulumi:** add --diff to preview to show each resource's property changes ([#347](https://github.com/kedrzu/nzyme/pull/347))
- **pulumi:** hide disabled stacks with no deployed resources from list ([#348](https://github.com/kedrzu/nzyme/pull/348))
- **rollup-utils:** chain upstream source maps with upstreamSourcemapsPlugin ([#352](https://github.com/kedrzu/nzyme/pull/352))
- ⚠️  **typography:** sanitize text without spaces instead of guessing it is an ID ([#379](https://github.com/kedrzu/nzyme/pull/379))
- **vite-img:** add an image import plugin with blurred inline thumbnails and a Picture component ([#376](https://github.com/kedrzu/nzyme/pull/376))
- **vite-img:** add a Nuxt module, per-format quality and aspect crops ([#381](https://github.com/kedrzu/nzyme/pull/381))
- **vue:** add MarkdownRenderer for mdast trees ([#355](https://github.com/kedrzu/nzyme/pull/355))
- **vue-forms:** add useYearInput, a native year picker on touch and a typed year elsewhere ([#365](https://github.com/kedrzu/nzyme/pull/365))

### 🩹 Fixes

- **eslint:** let no-module-state accept fixtures from playwright/test ([#373](https://github.com/kedrzu/nzyme/pull/373))
- **github-cli:** fast-forward a base branch held by another worktree inside that worktree ([#364](https://github.com/kedrzu/nzyme/pull/364))
- **lastfm-cli:** pace requests from their real start, and update packages 2026-12-07 ([#369](https://github.com/kedrzu/nzyme/pull/369))
- **linear:** lead task PR titles with the tracker's current ID, not the branch's ([#363](https://github.com/kedrzu/nzyme/pull/363))
- ⚠️  **outline:** treat a user's e-mail as optional, as Outline hides it ([#341](https://github.com/kedrzu/nzyme/pull/341))
- **typography:** leave URLs, e-mails and codes untouched in any text ([#380](https://github.com/kedrzu/nzyme/pull/380))
- **vite-img:** keep the shared image cache out of .git ([#382](https://github.com/kedrzu/nzyme/pull/382))
- **vue:** reject markdown paths that normalise to a protocol-relative URL ([#357](https://github.com/kedrzu/nzyme/pull/357))
- **vue-forms:** focus moving between the inputs of one field no longer blurs it ([#344](https://github.com/kedrzu/nzyme/pull/344))
- **vue-forms:** keep a trailing space from ending a US ZIP code in a dangling hyphen ([#358](https://github.com/kedrzu/nzyme/pull/358))
- **vue-utils:** keep a stale load from overwriting a newer one in useDataSource ([#356](https://github.com/kedrzu/nzyme/pull/356))

### ⚠️  Breaking Changes

- **typography:** sanitize text without spaces instead of guessing it is an ID  ([#379](https://github.com/kedrzu/nzyme/pull/379))
- **cli:** replace depcheck with knip for unused dependencies  ([#367](https://github.com/kedrzu/nzyme/pull/367))
- **logging:** flat scalar log payloads and lint rules for payloads and messages  ([#351](https://github.com/kedrzu/nzyme/pull/351))
- **logging:** remove logging-ui and the websocket logger transport  ([#353](https://github.com/kedrzu/nzyme/pull/353))
- **project-utils:** signal only the checkout's own port listeners  ([#350](https://github.com/kedrzu/nzyme/pull/350))
- **outline:** treat a user's e-mail as optional, as Outline hides it  ([#341](https://github.com/kedrzu/nzyme/pull/341))

### ❤️ Thank You

- Michał Kędrzyński

## 0.19.0 (2026-11-23)

### 🚀 Features

- ⚠️  add the slack agent commands and take one secret store in google-auth ([#337](https://github.com/kedrzu/nzyme/pull/337))
- **logging:** print cli log data as indented, highlighted yaml ([#338](https://github.com/kedrzu/nzyme/pull/338))
- **vite-svg-vue:** add a Vite plugin compiling SVG files to static Vue components ([#335](https://github.com/kedrzu/nzyme/pull/335))

### ⚠️  Breaking Changes

- add the slack agent commands and take one secret store in google-auth  ([#337](https://github.com/kedrzu/nzyme/pull/337))

### ❤️ Thank You

- Michał Kędrzyński

## 0.18.0 (2026-11-23)

### 🚀 Features

- ⚠️  select tests by recorded execution — affected suites, a trace probe and no-module-state ([#304](https://github.com/kedrzu/nzyme/pull/304))
- ⚠️  **cli:** remove the scheduled submodule bump and bump submodules in every task pr ([#324](https://github.com/kedrzu/nzyme/pull/324))
- **lastfm-cli:** add a typed Last.fm client and music-discovery commands ([#334](https://github.com/kedrzu/nzyme/pull/334))
- **spotify-cli:** Spotify Web API client, PKCE sign-in and agent commands ([#336](https://github.com/kedrzu/nzyme/pull/336))
- **ticketmaster-cli:** add a Ticketmaster Discovery API client and concert-finding commands ([#333](https://github.com/kedrzu/nzyme/pull/333))

### 🩹 Fixes

- cut a versioned task branch when the plain one already exists in git ([#323](https://github.com/kedrzu/nzyme/pull/323))
- **gmail-cli:** name the CLI flags in label rule errors ([#327](https://github.com/kedrzu/nzyme/pull/327))

### ⚠️  Breaking Changes

- **cli:** remove the scheduled submodule bump and bump submodules in every task pr  ([#324](https://github.com/kedrzu/nzyme/pull/324))
- select tests by recorded execution — affected suites, a trace probe and no-module-state  ([#304](https://github.com/kedrzu/nzyme/pull/304))

### ❤️ Thank You

- Michał Kędrzyński

## 0.17.1 (2026-11-20)

### 🚀 Features

- Gmail and Google Drive CLIs for agents ([#318](https://github.com/kedrzu/nzyme/pull/318))
- **secrets:** add loadSecretsConfig and resolveOptionalSecret ([#322](https://github.com/kedrzu/nzyme/pull/322))

### 🩹 Fixes

- **config:** load the config document without a log line ([#320](https://github.com/kedrzu/nzyme/pull/320))

### ❤️ Thank You

- Michał Kędrzyński

## 0.17.0 (2026-11-20)

### 🚀 Features

- **aws:** let a parameter store write its SecureStrings with a chosen KMS key ([#307](https://github.com/kedrzu/nzyme/pull/307))
- **secrets:** add a keychain secret store ([#312](https://github.com/kedrzu/nzyme/pull/312))
- ⚠️  **secrets:** declare secrets with defineSecret and register commands in a product CLI ([#314](https://github.com/kedrzu/nzyme/pull/314))

### 🩹 Fixes

- **cli-core:** report usage errors on stderr and print the given version ([#317](https://github.com/kedrzu/nzyme/pull/317))

### ⚠️  Breaking Changes

- **secrets:** declare secrets with defineSecret and register commands in a product CLI  ([#314](https://github.com/kedrzu/nzyme/pull/314))
  the `nzyme` binary no longer loads modules listed under `nzyme.plugins`, `NzymePlugin` is removed from `@nzyme/cli-core`, and `@nzyme/pen/plugin.js` is gone. Define a product CLI on `@nzyme/cli-core` `execute` and register `definePenCommands()` and `defineSecretsCommands({ provider })` there.

### ❤️ Thank You

- Michał Kędrzyński

## 0.16.0 (2026-11-18)

### 🚀 Features

- ⚠️  declare dependency ranges and framework peers ([#249](https://github.com/kedrzu/nzyme/pull/249))
- add the architecture, ui, drizzle and api-clients skills to the nzyme plugin ([#252](https://github.com/kedrzu/nzyme/pull/252))
- add opt-in practice plugins for ui, drizzle and api clients ([#281](https://github.com/kedrzu/nzyme/pull/281))
- shared OpenAPI agent-CLI core and a Discord CLI on it ([#302](https://github.com/kedrzu/nzyme/pull/302))
- **bitwarden:** let a store keep its own token with keychainSuffix ([#271](https://github.com/kedrzu/nzyme/pull/271))
- **cli:** load commands from plugins a repo lists in package.json ([#257](https://github.com/kedrzu/nzyme/pull/257))
- ⚠️  **cli:** add `nzyme git affected`, a file-level import graph and gitignore negations ([#289](https://github.com/kedrzu/nzyme/pull/289))
- ⚠️  **cli-core:** split the CLI framework out of @nzyme/cli ([#256](https://github.com/kedrzu/nzyme/pull/256))
- **dom-utils:** add canScrollHorizontally ([#275](https://github.com/kedrzu/nzyme/pull/275))
- ⚠️  **eslint:** check package.json and Markdown with ESLint presets ([#248](https://github.com/kedrzu/nzyme/pull/248))
- **github-cli:** link submodule PRs from the main PR description ([#220](https://github.com/kedrzu/nzyme/pull/220))
- **github-cli:** refresh a submodule's chain of pull requests from the bottom up ([#242](https://github.com/kedrzu/nzyme/pull/242))
- **linear:** linear query and linear schema commands ([#298](https://github.com/kedrzu/nzyme/pull/298))
- ⚠️  **logging:** CLI startup is quiet unless LOGGING=true ([#297](https://github.com/kedrzu/nzyme/pull/297))
- **oxlint:** report aria attributes passed to components in stories ([#282](https://github.com/kedrzu/nzyme/pull/282))
- **pen:** merge, check, diff and render .pen files, and the design practice ([#291](https://github.com/kedrzu/nzyme/pull/291))
- ⚠️  **pulumi:** rework RotatedSecret into a rotated key set ([#232](https://github.com/kedrzu/nzyme/pull/232))
- **rollup-utils:** add a host option to devServerStart ([#245](https://github.com/kedrzu/nzyme/pull/245))
- **secrets:** load secrets from Bitwarden into env variables ([#258](https://github.com/kedrzu/nzyme/pull/258))
- ⚠️  **secrets:** config document from ordered sources; secret stores read by prefix; Parameter Store store ([#285](https://github.com/kedrzu/nzyme/pull/285))
- **stealth-browser:** a stealth Chrome for AI agents over CDP ([#305](https://github.com/kedrzu/nzyme/pull/305))
- **vue:** carousel focus and keyboard, showItem, start alignment, and pointer-event swipes ([#228](https://github.com/kedrzu/nzyme/pull/228))
- ⚠️  **vue,vue-forms:** rewrite Collapse, Reveal, Carousel and Form as single-file components ([#279](https://github.com/kedrzu/nzyme/pull/279))
- **vue-forms:** make checkbox and radio accessible, honour busy on buttons, drop input tooltips ([#222](https://github.com/kedrzu/nzyme/pull/222))
- **vue-forms:** expose the radio group's field, report its focus and keep readonly groups reachable ([#226](https://github.com/kedrzu/nzyme/pull/226))
- **vue-ioc:** name useLogger after the current component by default ([#239](https://github.com/kedrzu/nzyme/pull/239))
- **vue-utils:** let storageRef use a given storage ([#255](https://github.com/kedrzu/nzyme/pull/255))

### 🩹 Fixes

- decode base64 lambda rpc bodies and bracket line-final urls in slack markdown ([#217](https://github.com/kedrzu/nzyme/pull/217))
- report form field changes once and correct polish and czech plurals ([#227](https://github.com/kedrzu/nzyme/pull/227))
- stop modal Back handling from skipping or undoing screens ([#229](https://github.com/kedrzu/nzyme/pull/229))
- Response bodies and cookies on Lambda; checkbox attributes; injectLazy per container ([#207](https://github.com/kedrzu/nzyme/pull/207))
- ⚠️  CLI logs go to stderr, so a command's stdout carries only its output ([#296](https://github.com/kedrzu/nzyme/pull/296))
- **aws:** retry unprocessed DynamoDB batch items instead of dropping them ([#241](https://github.com/kedrzu/nzyme/pull/241))
- **aws:** read a parameter store with a named profile from that profile alone ([#303](https://github.com/kedrzu/nzyme/pull/303))
- **github-cli:** merge a stacked submodule pull request through merge-async ([#246](https://github.com/kedrzu/nzyme/pull/246))
- **github-cli:** take every landing submodule stack node out of draft before merging ([#288](https://github.com/kedrzu/nzyme/pull/288))
- **github-cli:** refuse to push a pinned gitlink the submodule's remote does not have ([#300](https://github.com/kedrzu/nzyme/pull/300))
- **openapi:** omit undefined header values instead of sending them as "undefined" ([#244](https://github.com/kedrzu/nzyme/pull/244))
- **openapi:** accept query on operations whose query parameters are all optional ([#294](https://github.com/kedrzu/nzyme/pull/294))
- **pulumi:** minify with @rollup/plugin-terser so compiling never forks processes ([#235](https://github.com/kedrzu/nzyme/pull/235))
- ⚠️  **pulumi:** give every stack workspace its own workDir ([#274](https://github.com/kedrzu/nzyme/pull/274))
- ⚠️  **rpc:** answer unhandled failures generically unless debugging ([#269](https://github.com/kedrzu/nzyme/pull/269))
- **utils:** call every listener when one unsubscribes during emit ([#295](https://github.com/kedrzu/nzyme/pull/295))
- **vue:** settle a modal's promise when Escape closes it ([#251](https://github.com/kedrzu/nzyme/pull/251))
- **vue-forms:** forward fallthrough attributes to the select of useSelectInput ([#301](https://github.com/kedrzu/nzyme/pull/301))
- **vue-utils:** keep vFocus from taking back focus moved during its delay ([#243](https://github.com/kedrzu/nzyme/pull/243))

### ⚠️  Breaking Changes

- **logging:** CLI startup is quiet unless LOGGING=true  ([#297](https://github.com/kedrzu/nzyme/pull/297))
- CLI logs go to stderr, so a command's stdout carries only its output  ([#296](https://github.com/kedrzu/nzyme/pull/296))
- **secrets:** config document from ordered sources; secret stores read by prefix; Parameter Store store  ([#285](https://github.com/kedrzu/nzyme/pull/285))
- **cli:** add `nzyme git affected`, a file-level import graph and gitignore negations  ([#289](https://github.com/kedrzu/nzyme/pull/289))
- **vue,vue-forms:** rewrite Collapse, Reveal, Carousel and Form as single-file components  ([#279](https://github.com/kedrzu/nzyme/pull/279))
- **pulumi:** give every stack workspace its own workDir  ([#274](https://github.com/kedrzu/nzyme/pull/274))
- **rpc:** answer unhandled failures generically unless debugging  ([#269](https://github.com/kedrzu/nzyme/pull/269))
- **cli-core:** split the CLI framework out of @nzyme/cli  ([#256](https://github.com/kedrzu/nzyme/pull/256))
- **eslint:** check package.json and Markdown with ESLint presets  ([#248](https://github.com/kedrzu/nzyme/pull/248))
- declare dependency ranges and framework peers  ([#249](https://github.com/kedrzu/nzyme/pull/249))
- **pulumi:** rework RotatedSecret into a rotated key set  ([#232](https://github.com/kedrzu/nzyme/pull/232))

### ❤️ Thank You

- Michał Kędrzyński

## 0.15.1 (2026-10-14)

### 🚀 Features

- let consumer-bump authenticate as a GitHub App ([#218](https://github.com/kedrzu/nzyme/pull/218))

### 🩹 Fixes

- **github-cli:** keep submodules on their pin when a PR does not land on the trunk ([#215](https://github.com/kedrzu/nzyme/pull/215))
- **github-cli:** read the stack merge result from its details payload ([#216](https://github.com/kedrzu/nzyme/pull/216))
- **i18n-compiler:** declare @nzyme/typography as a runtime dependency ([#221](https://github.com/kedrzu/nzyme/pull/221))

### ❤️ Thank You

- Michał Kędrzyński

## 0.15.0 (2026-10-09)

### 🚀 Features

- improvements and docs ([d7c71336](https://github.com/kedrzu/nzyme/commit/d7c71336))
- working on api ([81002837](https://github.com/kedrzu/nzyme/commit/81002837))
- multiple improvements and docs ([1e3ff014](https://github.com/kedrzu/nzyme/commit/1e3ff014))
- working on logger and markdown streamer ([de09d1c2](https://github.com/kedrzu/nzyme/commit/de09d1c2))
- improvements and package updates ([37c32504](https://github.com/kedrzu/nzyme/commit/37c32504))
- improved nuxt-tools and rollup-utils ([e3f15e98](https://github.com/kedrzu/nzyme/commit/e3f15e98))
- pulumi and rollup improvements ([665775a7](https://github.com/kedrzu/nzyme/commit/665775a7))
- improvements in building apis ([a2608d72](https://github.com/kedrzu/nzyme/commit/a2608d72))
- small improvements ([9cfdff74](https://github.com/kedrzu/nzyme/commit/9cfdff74))
- features for aws and pulumi ([0d250241](https://github.com/kedrzu/nzyme/commit/0d250241))
- updated packages and minor improvements ([28d29963](https://github.com/kedrzu/nzyme/commit/28d29963))
- improvements ([a2b36835](https://github.com/kedrzu/nzyme/commit/a2b36835))
- tidying up vue packages ([622efc51](https://github.com/kedrzu/nzyme/commit/622efc51))
- multiple fixes and improvements ([d92d26bc](https://github.com/kedrzu/nzyme/commit/d92d26bc))
- removed cjs ([90489e04](https://github.com/kedrzu/nzyme/commit/90489e04))
- improvements to the CLI and rollup utils ([4e6372f0](https://github.com/kedrzu/nzyme/commit/4e6372f0))
- rewritten api to rpc package ([4f89779a](https://github.com/kedrzu/nzyme/commit/4f89779a))
- update dependencies ([95e36cbe](https://github.com/kedrzu/nzyme/commit/95e36cbe))
- rpc and utils improvements ([0f88164b](https://github.com/kedrzu/nzyme/commit/0f88164b))
- small fix ([913e4cd9](https://github.com/kedrzu/nzyme/commit/913e4cd9))
- minor improvements ([7054a591](https://github.com/kedrzu/nzyme/commit/7054a591))
- improve pulumi commands ([323443a9](https://github.com/kedrzu/nzyme/commit/323443a9))
- improved depcheck and cleaned up ([a77b46d8](https://github.com/kedrzu/nzyme/commit/a77b46d8))
- small fixes ([d398bff5](https://github.com/kedrzu/nzyme/commit/d398bff5))
- multiple improvements to i18n and vue packages ([bc348b2d](https://github.com/kedrzu/nzyme/commit/bc348b2d))
- package update ([928e106e](https://github.com/kedrzu/nzyme/commit/928e106e))
- update dependencies ([2dacabc8](https://github.com/kedrzu/nzyme/commit/2dacabc8))
- improve logging and added sticky element hook ([ad0fb426](https://github.com/kedrzu/nzyme/commit/ad0fb426))
- small updates ([1323cdc5](https://github.com/kedrzu/nzyme/commit/1323cdc5))
- improvements to utils and i18n ([88e10a87](https://github.com/kedrzu/nzyme/commit/88e10a87))
- added utils to vue-utils, types and utils ([5bd24f9a](https://github.com/kedrzu/nzyme/commit/5bd24f9a))
- improve form validation and linear commands ([b16dd0c3](https://github.com/kedrzu/nzyme/commit/b16dd0c3))
- add vOnMounted directive ([8965258b](https://github.com/kedrzu/nzyme/commit/8965258b))
- improve deepEquals ([fdfb1e1c](https://github.com/kedrzu/nzyme/commit/fdfb1e1c))
- add sentry-cli package ([3375bbba](https://github.com/kedrzu/nzyme/commit/3375bbba))
- modal improvements ([b3c2cff6](https://github.com/kedrzu/nzyme/commit/b3c2cff6))
- add openapi package ([aa946c5d](https://github.com/kedrzu/nzyme/commit/aa946c5d))
- multiple improvements ([8e6fd0ca](https://github.com/kedrzu/nzyme/commit/8e6fd0ca))
- removed default prefixes for linear and sentry cli ([d8fbe364](https://github.com/kedrzu/nzyme/commit/d8fbe364))
- better branch selection for sentry-cli and linear-cli ([e956ea0a](https://github.com/kedrzu/nzyme/commit/e956ea0a))
- minor improvements to money and sticky element ([2563fa00](https://github.com/kedrzu/nzyme/commit/2563fa00))
- add getBrowserLanguage and getCookie setCookie ([d5ad5daf](https://github.com/kedrzu/nzyme/commit/d5ad5daf))
- add input and keydown events to useTextInput ([613b28b8](https://github.com/kedrzu/nzyme/commit/613b28b8))
- multiple improvements ([97caba88](https://github.com/kedrzu/nzyme/commit/97caba88))
- optimize watcher usage in commands ([e24d7f94](https://github.com/kedrzu/nzyme/commit/e24d7f94))
- added german translations ([dc668aa9](https://github.com/kedrzu/nzyme/commit/dc668aa9))
- multiple improvements ([#36](https://github.com/kedrzu/nzyme/pull/36))
- better tools for git flow ([d23cf527](https://github.com/kedrzu/nzyme/commit/d23cf527))
- improved tools for gitflow ([781250d5](https://github.com/kedrzu/nzyme/commit/781250d5))
- update submodules ([5484b498](https://github.com/kedrzu/nzyme/commit/5484b498))
- improve submodule handling in linear and sentry cli [SIG-162] ([#38](https://github.com/kedrzu/nzyme/pull/38))
- improve linear, sentry cli, and vue-forms [SIG-152] ([#40](https://github.com/kedrzu/nzyme/pull/40))
- improving file watcher [SIG-91] ([#41](https://github.com/kedrzu/nzyme/pull/41))
- move isFileIgnored from cli to project-utils ([8513ffba](https://github.com/kedrzu/nzyme/commit/8513ffba))
- improvements in github cli and pulumi [SIG-241] ([#44](https://github.com/kedrzu/nzyme/pull/44))
- submodule changes for [SIG-78] ([#43](https://github.com/kedrzu/nzyme/pull/43))
- add sync with PR base branch after checkout ([82b1cadd](https://github.com/kedrzu/nzyme/commit/82b1cadd))
- submodule changes for nzyme [SIG-86] ([#45](https://github.com/kedrzu/nzyme/pull/45))
- improved gitflow clis ([2ca50a0f](https://github.com/kedrzu/nzyme/commit/2ca50a0f))
- multiple fixes and improvements [SIG-250] ([#51](https://github.com/kedrzu/nzyme/pull/51))
- improved markdown parsing, openapi, TransitionList and Carousel [SIG-254] ([#54](https://github.com/kedrzu/nzyme/pull/54))
- multiple improvements [SIG-256] ([#55](https://github.com/kedrzu/nzyme/pull/55))
- update packages [SIG-260] ([#57](https://github.com/kedrzu/nzyme/pull/57))
- improvements in vue and pulumi cli [SIG-261] ([#59](https://github.com/kedrzu/nzyme/pull/59))
- multiple fixes and improvements [SIG-262] ([#60](https://github.com/kedrzu/nzyme/pull/60))
- mutliple improvements [SIG-279] ([#67](https://github.com/kedrzu/nzyme/pull/67))
- improvements in vue-forms and vue-utils [SIG-280] ([4d0126a8](https://github.com/kedrzu/nzyme/commit/4d0126a8))
- multiple improvements [SIG-294] ([#75](https://github.com/kedrzu/nzyme/pull/75))
- useMaskedInput, useDataSource and getObjectEntries [SIG-300] ([#80](https://github.com/kedrzu/nzyme/pull/80))
- rewrite barrel exports [SIG-307] ([#82](https://github.com/kedrzu/nzyme/pull/82))
- migrate to bun [SIG-308] ([#83](https://github.com/kedrzu/nzyme/pull/83))
- improved cli for bun ([37031c20](https://github.com/kedrzu/nzyme/commit/37031c20))
- improving logging ui and task cli [SIG-310] ([#87](https://github.com/kedrzu/nzyme/pull/87))
- update packages [SIG-315] ([#89](https://github.com/kedrzu/nzyme/pull/89))
- minor changes and fixes [SIG-317] ([#90](https://github.com/kedrzu/nzyme/pull/90))
- migrate from sury to zod/mini [SIG-321] ([#91](https://github.com/kedrzu/nzyme/pull/91))
- migrating tests to bun and improving for ai agents testing [SIG-324] ([#92](https://github.com/kedrzu/nzyme/pull/92))
- rewrite the rpc modue [SIG-327] ([#94](https://github.com/kedrzu/nzyme/pull/94))
- improve linear task handling [SIG-325] ([#93](https://github.com/kedrzu/nzyme/pull/93))
- added cli flags stringify utility [SIG-323] ([#100](https://github.com/kedrzu/nzyme/pull/100))
- optional port in devServerRuntime [SIG-350] ([#114](https://github.com/kedrzu/nzyme/pull/114))
- RpcError deriving from HttpError [SIG-162] ([#151](https://github.com/kedrzu/nzyme/pull/151))
- documenting utils for agentic indexing [SIG-211] ([#154](https://github.com/kedrzu/nzyme/pull/154))
- migrate linting from ESLint to oxlint ([#167](https://github.com/kedrzu/nzyme/pull/167))
- shared validation rules with a node visitor and vue-forms useRules ([#186](https://github.com/kedrzu/nzyme/pull/186))
- **api:** added new API core package ([a1389647](https://github.com/kedrzu/nzyme/commit/a1389647))
- **aws:** add delay to sqs send message batch ([3c8e7b72](https://github.com/kedrzu/nzyme/commit/3c8e7b72))
- **aws:** add getHeader and getSingleValue cloudfront functions ([9aee1af7](https://github.com/kedrzu/nzyme/commit/9aee1af7))
- **aws:** added contentType option to uploadFilesToS3Bucket ([6e6d2c47](https://github.com/kedrzu/nzyme/commit/6e6d2c47))
- **aws:** emptyS3Bucket support for versioned buckets [SIG-55] ([#132](https://github.com/kedrzu/nzyme/pull/132))
- **cli:** make command container public ([9260d8af](https://github.com/kedrzu/nzyme/commit/9260d8af))
- **cli:** improved cli logging ([830abb72](https://github.com/kedrzu/nzyme/commit/830abb72))
- **cli:** monorepo command improvements ([27a63c60](https://github.com/kedrzu/nzyme/commit/27a63c60))
- **cli:** add cleanup method to Command class ([8d672e41](https://github.com/kedrzu/nzyme/commit/8d672e41))
- **cli:** added file ignored check ([e1189994](https://github.com/kedrzu/nzyme/commit/e1189994))
- **cli:** do not write file for null updates [SIG-283] ([#68](https://github.com/kedrzu/nzyme/pull/68))
- **cli:** removed build command ([3571a08b](https://github.com/kedrzu/nzyme/commit/3571a08b))
- **cli:** added format-markdown command ([c3ba9c21](https://github.com/kedrzu/nzyme/commit/c3ba9c21))
- **cli:** add quiet-run and index commands ([#196](https://github.com/kedrzu/nzyme/pull/196))
- **cli:** submodule bump for product-owned nzyme pins ([#198](https://github.com/kedrzu/nzyme/pull/198))
- **dom-utils:** add getOs helper ([c5794bf3](https://github.com/kedrzu/nzyme/commit/c5794bf3))
- **dom-utils:** added downloadFile helper [SIG-299] ([#77](https://github.com/kedrzu/nzyme/pull/77))
- **eslint:** remove eslint prettier config [SIG-30] ([#130](https://github.com/kedrzu/nzyme/pull/130))
- **fetch-utils:** added getResponseFileName util ([c922e3c1](https://github.com/kedrzu/nzyme/commit/c922e3c1))
- **github:** support stacked PRs in cli ([#165](https://github.com/kedrzu/nzyme/pull/165))
- **github:** stop deriving submodule branches from the task ([#180](https://github.com/kedrzu/nzyme/pull/180))
- **github-cli:** change branch selection order ([fbade8d3](https://github.com/kedrzu/nzyme/commit/fbade8d3))
- **github-cli:** improving detection of merged submodule PRs [SIG-232] ([#42](https://github.com/kedrzu/nzyme/pull/42))
- **github-cli:** added merge conflict errors display [SIG-330] ([#98](https://github.com/kedrzu/nzyme/pull/98))
- **github-cli:** improved conflict resolution on task refresh [SIG-344] ([#111](https://github.com/kedrzu/nzyme/pull/111))
- **i18n:** added localisation mechanism ([b94e9485](https://github.com/kedrzu/nzyme/commit/b94e9485))
- **i18n:** improved translation generation ([676a3a19](https://github.com/kedrzu/nzyme/commit/676a3a19))
- **i18n:** add pluralization ([abd5459c](https://github.com/kedrzu/nzyme/commit/abd5459c))
- **i18n:** add support for non-breaking hyphen ([7aa829df](https://github.com/kedrzu/nzyme/commit/7aa829df))
- **i18n:** added country codes to i18n package ([b2d71045](https://github.com/kedrzu/nzyme/commit/b2d71045))
- **i18n:** support german pluralization ([4c03d4b6](https://github.com/kedrzu/nzyme/commit/4c03d4b6))
- **i18n:** adding comment to translation files ([3dc9ae2c](https://github.com/kedrzu/nzyme/commit/3dc9ae2c))
- **i18n:** support for reserved words in translation keys ([dc135396](https://github.com/kedrzu/nzyme/commit/dc135396))
- **ioc:** add utils for dependency management ([7a8b7eef](https://github.com/kedrzu/nzyme/commit/7a8b7eef))
- **ioc:** add defineEnvVariable ([51ff6d52](https://github.com/kedrzu/nzyme/commit/51ff6d52))
- **ioc:** improve env variable definition ([81543ddc](https://github.com/kedrzu/nzyme/commit/81543ddc))
- **ioc:** add default value to env variable ([826cca96](https://github.com/kedrzu/nzyme/commit/826cca96))
- **ioc:** remove ID from context provider ([0a5c5757](https://github.com/kedrzu/nzyme/commit/0a5c5757))
- **ioc:** added ioc-testing package [SIG-276] ([#65](https://github.com/kedrzu/nzyme/pull/65))
- **linear:** add linear cli ([c60d163e](https://github.com/kedrzu/nzyme/commit/c60d163e))
- **linear:** add base branch option ([935625dc](https://github.com/kedrzu/nzyme/commit/935625dc))
- **linear:** improve task start command ([462bc982](https://github.com/kedrzu/nzyme/commit/462bc982))
- **linear:** add task pr command ([2f844fa6](https://github.com/kedrzu/nzyme/commit/2f844fa6))
- **linear:** improve task assignment and branch selection ([bb85e2f6](https://github.com/kedrzu/nzyme/commit/bb85e2f6))
- **linear:** add project name to PR title ([c0ce00ba](https://github.com/kedrzu/nzyme/commit/c0ce00ba))
- **linear:** add utils for checking out existing branches and syncing base branches ([b566257a](https://github.com/kedrzu/nzyme/commit/b566257a))
- **linear:** implement linear commands ([f2f3d9c7](https://github.com/kedrzu/nzyme/commit/f2f3d9c7))
- **linear:** implement new linear commands ([25dbbfcf](https://github.com/kedrzu/nzyme/commit/25dbbfcf))
- **linear:** add new command ([ca533005](https://github.com/kedrzu/nzyme/commit/ca533005))
- **linear:** add task list command ([25a2f268](https://github.com/kedrzu/nzyme/commit/25a2f268))
- **linear:** handle terminal state when switching to task ([b5c1d2b5](https://github.com/kedrzu/nzyme/commit/b5c1d2b5))
- **linear:** added todo tasks to task list ([ca6e83c9](https://github.com/kedrzu/nzyme/commit/ca6e83c9))
- **linear:** better task list display ([8a94ad27](https://github.com/kedrzu/nzyme/commit/8a94ad27))
- **linear:** added unassigned option to task list command ([6b74327a](https://github.com/kedrzu/nzyme/commit/6b74327a))
- **linear:** improved command events [SIG-176] ([#49](https://github.com/kedrzu/nzyme/pull/49))
- **linear:** merge submodules on task refresh [SIG-289] ([#72](https://github.com/kedrzu/nzyme/pull/72))
- **linear:** merge command [SIG-131] ([#146](https://github.com/kedrzu/nzyme/pull/146))
- **linear:** improve task merge cli command [SIG-130] ([#149](https://github.com/kedrzu/nzyme/pull/149))
- **linear:** automatically branch task from main [SIG-209] ([#153](https://github.com/kedrzu/nzyme/pull/153))
- **linear:** Add onTaskSwitched hook to Linear task commands [SIG-288] ([#156](https://github.com/kedrzu/nzyme/pull/156))
- **linear:** let `bun task` run unattended on a delegated issue ([#174](https://github.com/kedrzu/nzyme/pull/174))
- **linear:** download linear gql schema ([db6c260f](https://github.com/kedrzu/nzyme/commit/db6c260f))
- **logging:** turned back to simple logger ([73f5d7ab](https://github.com/kedrzu/nzyme/commit/73f5d7ab))
- **logging:** add logger to application error ([98fa58bc](https://github.com/kedrzu/nzyme/commit/98fa58bc))
- **logging:** simplified logging ([eb9efb04](https://github.com/kedrzu/nzyme/commit/eb9efb04))
- **logging:** better coloring of error and warnings ([4ebc6d9b](https://github.com/kedrzu/nzyme/commit/4ebc6d9b))
- **logging:** improve pretty logging [SIG-247] ([#47](https://github.com/kedrzu/nzyme/pull/47))
- **logging:** new logging-ui log viewer [SIG-273] ([#62](https://github.com/kedrzu/nzyme/pull/62))
- **logging:** improvements in the logging ui [SIG-266] ([#64](https://github.com/kedrzu/nzyme/pull/64))
- **logging:** docker setup for logging-ui [SIG-278] ([#66](https://github.com/kedrzu/nzyme/pull/66))
- **money:** improved money library ([67b586c7](https://github.com/kedrzu/nzyme/commit/67b586c7))
- **money:** add money math functions ([13c76b1e](https://github.com/kedrzu/nzyme/commit/13c76b1e))
- **money:** added money normalization and parsing ([739358da](https://github.com/kedrzu/nzyme/commit/739358da))
- **oxlint:** report calls whose @__NO_SIDE_EFFECTS__ result is unused ([#183](https://github.com/kedrzu/nzyme/pull/183))
- **project-utils:** add getEnvFilePath and readEnvVariables ([c1c3e542](https://github.com/kedrzu/nzyme/commit/c1c3e542))
- **project-utils:** isPortListening, killPortListeners helpers ([3bd700d6](https://github.com/kedrzu/nzyme/commit/3bd700d6))
- **pulumi:** improve pulumi configuration ([dced96cf](https://github.com/kedrzu/nzyme/commit/dced96cf))
- **pulumi:** added deploy and destroy handlers ([ea40b076](https://github.com/kedrzu/nzyme/commit/ea40b076))
- **pulumi:** improvements to pulumi cli ([de76dfbb](https://github.com/kedrzu/nzyme/commit/de76dfbb))
- **pulumi:** more stack configuration ([512106fc](https://github.com/kedrzu/nzyme/commit/512106fc))
- **pulumi:** improved stack reference ([721d842c](https://github.com/kedrzu/nzyme/commit/721d842c))
- **pulumi:** improve pulumi commands ([dcf132ac](https://github.com/kedrzu/nzyme/commit/dcf132ac))
- **pulumi:** improve destroy command ([dd767e5a](https://github.com/kedrzu/nzyme/commit/dd767e5a))
- **pulumi:** added auto pulumi install ([e3b53448](https://github.com/kedrzu/nzyme/commit/e3b53448))
- **pulumi:** add rotating secret ([ace1871e](https://github.com/kedrzu/nzyme/commit/ace1871e))
- **pulumi:** added skip flag ([0acc379a](https://github.com/kedrzu/nzyme/commit/0acc379a))
- **pulumi:** add createCloudfrontDnsRecords function ([b1cfe8df](https://github.com/kedrzu/nzyme/commit/b1cfe8df))
- **pulumi:** added filterPulumiInput helper [SIG-231] ([#46](https://github.com/kedrzu/nzyme/pull/46))
- **pulumi:** skipping resources on deploy ([6a19a9b8](https://github.com/kedrzu/nzyme/commit/6a19a9b8))
- **pulumi:** optional bundle stats for func compile ([955e041b](https://github.com/kedrzu/nzyme/commit/955e041b))
- **pulumi:** GeneratedValue custom resource [SIG-251] ([#52](https://github.com/kedrzu/nzyme/pull/52))
- **pulumi:** deploy first stack with no concurrency ([41535a69](https://github.com/kedrzu/nzyme/commit/41535a69))
- **pulumi:** customizable pulumi home dir [SIG-333] ([#99](https://github.com/kedrzu/nzyme/pull/99))
- **pulumi:** added failed stack errors to pulumi cli afterDeploy [SIG-28] ([#129](https://github.com/kedrzu/nzyme/pull/129))
- **pulumi:** improved stack architecture for multi region deployments [SIG-128] ([#147](https://github.com/kedrzu/nzyme/pull/147))
- **pulumi:** compile CloudFront Functions against an explicit cloudfront-js-2.0 runtime model ([#171](https://github.com/kedrzu/nzyme/pull/171))
- ⚠️  **pulumi:** add an `outputs` stack hook and make `output` run only it ([#185](https://github.com/kedrzu/nzyme/pull/185))
- **rollup-utils:** skip dev server reload when the bundle output is unchanged ([#182](https://github.com/kedrzu/nzyme/pull/182))
- **rpc:** add rpc package ([9ad5efcd](https://github.com/kedrzu/nzyme/commit/9ad5efcd))
- **rpc:** pass request to endpoint handler ([09bcd5c3](https://github.com/kedrzu/nzyme/commit/09bcd5c3))
- **rpc:** improved rpc client config ([739bbe78](https://github.com/kedrzu/nzyme/commit/739bbe78))
- **rpc:** beforeRequest handler in router [SIG-125] ([#142](https://github.com/kedrzu/nzyme/pull/142))
- **schema:** add schema package ([043f0735](https://github.com/kedrzu/nzyme/commit/043f0735))
- **slack:** added slackMarkdown helper ([#178](https://github.com/kedrzu/nzyme/pull/178))
- **slack:** add a collapsible container block ([#206](https://github.com/kedrzu/nzyme/pull/206))
- **types:** added PartialNever ([7478cdc3](https://github.com/kedrzu/nzyme/commit/7478cdc3))
- **types:** export JsonValue ([6b700fd4](https://github.com/kedrzu/nzyme/commit/6b700fd4))
- **typography:** improve md parsing and added stringify ([29bce8c2](https://github.com/kedrzu/nzyme/commit/29bce8c2))
- **typography:** extract sanitizeText helper ([5da77822](https://github.com/kedrzu/nzyme/commit/5da77822))
- **utils:** iso duration utils ([94b8d154](https://github.com/kedrzu/nzyme/commit/94b8d154))
- **utils:** improved createAsyncQueue ([c7da2b78](https://github.com/kedrzu/nzyme/commit/c7da2b78))
- **utils:** improved event emitter ([85ff7f7e](https://github.com/kedrzu/nzyme/commit/85ff7f7e))
- **utils:** add getLastItemOrThrow ([03f14aaa](https://github.com/kedrzu/nzyme/commit/03f14aaa))
- **utils:** improved async cache ([b9c0bfe1](https://github.com/kedrzu/nzyme/commit/b9c0bfe1))
- **utils:** implemented createSingleRunner ([baf5908b](https://github.com/kedrzu/nzyme/commit/baf5908b))
- **utils:** improved waitFor [SIG-268] ([#63](https://github.com/kedrzu/nzyme/pull/63))
- **utils:** change exponential backoff default max retries to infinity ([08b36582](https://github.com/kedrzu/nzyme/commit/08b36582))
- **utils:** added lru cache [SIG-365] ([#120](https://github.com/kedrzu/nzyme/pull/120))
- **utils:** added reset to a single runner [SIG-362] ([#122](https://github.com/kedrzu/nzyme/pull/122))
- **utils:** added createSemaphore helper [SIG-72] ([#150](https://github.com/kedrzu/nzyme/pull/150))
- **utils:** improved withTimeout and waitUntil [SIG-89] ([#163](https://github.com/kedrzu/nzyme/pull/163))
- **validation:** added ioc container to validation context ([5a71b111](https://github.com/kedrzu/nzyme/commit/5a71b111))
- **vue:** add proxy component ([ee9bdf13](https://github.com/kedrzu/nzyme/commit/ee9bdf13))
- **vue:** add proxy component ([6481c4e3](https://github.com/kedrzu/nzyme/commit/6481c4e3))
- **vue:** multiple improvements ([3708d4a4](https://github.com/kedrzu/nzyme/commit/3708d4a4))
- **vue:** add ProxyAsync component ([94096df0](https://github.com/kedrzu/nzyme/commit/94096df0))
- **vue:** fix carousel styles ([cdb0b610](https://github.com/kedrzu/nzyme/commit/cdb0b610))
- **vue:** improved useEmit, useSwipeHorizontal and useButton ([ac603b21](https://github.com/kedrzu/nzyme/commit/ac603b21))
- **vue:** minor fixes and improvements ([ff917ff9](https://github.com/kedrzu/nzyme/commit/ff917ff9))
- **vue:** added duration prop to Reveal [SIG-351] ([#115](https://github.com/kedrzu/nzyme/pull/115))
- **vue-forms:** rewritten validation system ([748c39e3](https://github.com/kedrzu/nzyme/commit/748c39e3))
- **vue-forms:** implement form components ([225cb735](https://github.com/kedrzu/nzyme/commit/225cb735))
- **vue-forms:** add requiredCustom validator ([c337c85e](https://github.com/kedrzu/nzyme/commit/c337c85e))
- **vue-forms:** added masked input and iproved date input ([5efecbef](https://github.com/kedrzu/nzyme/commit/5efecbef))
- **vue-forms:** improved validators and components ([8fda20ca](https://github.com/kedrzu/nzyme/commit/8fda20ca))
- **vue-forms:** improve form validation ([dda2a314](https://github.com/kedrzu/nzyme/commit/dda2a314))
- **vue-forms:** improved forms behavior ([41ba8ce4](https://github.com/kedrzu/nzyme/commit/41ba8ce4))
- **vue-forms:** add inert attribute to form ([e9a96030](https://github.com/kedrzu/nzyme/commit/e9a96030))
- **vue-forms:** added post code input component ([1378ee32](https://github.com/kedrzu/nzyme/commit/1378ee32))
- **vue-forms:** add submit trigger prop to Form component ([5e25ce5f](https://github.com/kedrzu/nzyme/commit/5e25ce5f))
- **vue-forms:** add lazy option to required validator ([f10e1fed](https://github.com/kedrzu/nzyme/commit/f10e1fed))
- **vue-forms:** improving field and radio typing [PATIENT-APP-1J] ([#39](https://github.com/kedrzu/nzyme/pull/39))
- **vue-forms:** better async validator [SIG-245] ([#48](https://github.com/kedrzu/nzyme/pull/48))
- **vue-forms:** useFormFIeldArray [SIG-286] ([#71](https://github.com/kedrzu/nzyme/pull/71))
- **vue-forms:** returning input ref from text input and textarea  [SIG-341] ([#108](https://github.com/kedrzu/nzyme/pull/108))
- **vue-forms:** extracted form bahavior functions to separate files [SIG-343] ([#110](https://github.com/kedrzu/nzyme/pull/110))
- **vue-forms:** a11y fixes [SIG-363] ([#119](https://github.com/kedrzu/nzyme/pull/119))
- **vue-ioc:** add useLogger composable ([38d43209](https://github.com/kedrzu/nzyme/commit/38d43209))
- **vue-utils:** useDataSource: run onLoad in effect scope ([c792998d](https://github.com/kedrzu/nzyme/commit/c792998d))
- **vue-utils:** add vOnClick directive ([e83f5667](https://github.com/kedrzu/nzyme/commit/e83f5667))
- **vue-utils:** improve useSwipeHorizontal ([37d12511](https://github.com/kedrzu/nzyme/commit/37d12511))
- **vue-utils:** improved onHistoryBack ([ba3a3b62](https://github.com/kedrzu/nzyme/commit/ba3a3b62))
- **vue-utils:** add useSmsOtp ([fdef5ed6](https://github.com/kedrzu/nzyme/commit/fdef5ed6))
- **vue-utils:** added loading context ([09b97e32](https://github.com/kedrzu/nzyme/commit/09b97e32))
- **vue-utils:** added useBrowserTabStatus hook ([e701ffd4](https://github.com/kedrzu/nzyme/commit/e701ffd4))
- **vue-utils:** improvements to useIntersectionObserver ([3d8f11d9](https://github.com/kedrzu/nzyme/commit/3d8f11d9))
- **vue-utils:** add navigateToUrl function ([6f1f20b5](https://github.com/kedrzu/nzyme/commit/6f1f20b5))
- **vue-utils:** improved loading context ([1f8d4f2b](https://github.com/kedrzu/nzyme/commit/1f8d4f2b))
- **zchema:** improved schema definition ([155442e1](https://github.com/kedrzu/nzyme/commit/155442e1))
- **zchema:** added context ([4df4351a](https://github.com/kedrzu/nzyme/commit/4df4351a))

### 🩹 Fixes

- ignore abort error ([1f902d64](https://github.com/kedrzu/nzyme/commit/1f902d64))
- renamed "cancelled" to "canceled" ([fedefa2b](https://github.com/kedrzu/nzyme/commit/fedefa2b))
- small vue improvements ([e86a8701](https://github.com/kedrzu/nzyme/commit/e86a8701))
- fixed chokidar watching issues ([5ff6402d](https://github.com/kedrzu/nzyme/commit/5ff6402d))
- fix file watching in cli commands ([fc6ec929](https://github.com/kedrzu/nzyme/commit/fc6ec929))
- improved file linting [SIG-291] ([#74](https://github.com/kedrzu/nzyme/pull/74))
- revert nuxt version update [SIG-296] ([#78](https://github.com/kedrzu/nzyme/pull/78))
- package update and formatting [SIG-267] ([#79](https://github.com/kedrzu/nzyme/pull/79))
- package.json fixes after migrating to bun ([2042bdfa](https://github.com/kedrzu/nzyme/commit/2042bdfa))
- lint [SIG-267] ([#86](https://github.com/kedrzu/nzyme/pull/86))
- fixing localise and added createClientMock to rpc [SIG-309] ([#85](https://github.com/kedrzu/nzyme/pull/85))
- compilation fix ([3caae706](https://github.com/kedrzu/nzyme/commit/3caae706))
- fixing initial build ([4d271a9a](https://github.com/kedrzu/nzyme/commit/4d271a9a))
- update pulumi [SIG-313] ([#96](https://github.com/kedrzu/nzyme/pull/96))
- bun compatibility [SIG-335] ([#101](https://github.com/kedrzu/nzyme/pull/101))
- fixing eslint issues [SIG-337] ([#104](https://github.com/kedrzu/nzyme/pull/104))
- fix lint [SIG-340] ([#106](https://github.com/kedrzu/nzyme/pull/106))
- build [SIG-354] ([#117](https://github.com/kedrzu/nzyme/pull/117))
- lint [SIG-366] ([#121](https://github.com/kedrzu/nzyme/pull/121))
- eslint build ([fa63b595](https://github.com/kedrzu/nzyme/commit/fa63b595))
- markdown formatting strips links [SIG-432] ([#170](https://github.com/kedrzu/nzyme/pull/170))
- **api:** fix tests ([21fee415](https://github.com/kedrzu/nzyme/commit/21fee415))
- **aws:** s3 client param in emptyS3Bucket helper [SIG-32] ([#140](https://github.com/kedrzu/nzyme/pull/140))
- **aws:** multi-name certificates, and spell CloudFront's multiValue correctly ([#179](https://github.com/kedrzu/nzyme/pull/179))
- **build:** generate translations during setup [SIG-230] ([3f1bb20b](https://github.com/kedrzu/nzyme/commit/3f1bb20b))
- **ci:** make the bun workflow actually pass standalone [SIG-230] ([3bce909c](https://github.com/kedrzu/nzyme/commit/3bce909c))
- **ci:** pin the Bun version instead of tracking latest [SIG-230] ([90d5c22c](https://github.com/kedrzu/nzyme/commit/90d5c22c))
- **cli:** format-markdown stops introducing \*, \&, \<, \@ escape noise ([f747560a](https://github.com/kedrzu/nzyme/commit/f747560a))
- **cli:** fixed markdown formatter ([892baff3](https://github.com/kedrzu/nzyme/commit/892baff3))
- **cli:** skip symlinks met while format-markdown walks a directory ([#192](https://github.com/kedrzu/nzyme/pull/192))
- **eslint:** fixed rules for import sorting ([c0839a41](https://github.com/kedrzu/nzyme/commit/c0839a41))
- **github:** fix checks on merge ([#166](https://github.com/kedrzu/nzyme/pull/166))
- **github:** gate every stack node's checks together and name the failing run ([#191](https://github.com/kedrzu/nzyme/pull/191))
- **github-cli:** fixed checkout local branch ([bc0a10cf](https://github.com/kedrzu/nzyme/commit/bc0a10cf))
- **github-cli:** fix handle ready preparation ([d4ee9145](https://github.com/kedrzu/nzyme/commit/d4ee9145))
- **github-cli:** small improvement ([328650b3](https://github.com/kedrzu/nzyme/commit/328650b3))
- **github-cli:** checking out existing submodule branch ([9613d0f8](https://github.com/kedrzu/nzyme/commit/9613d0f8))
- **github-cli:** never merge into or push a stack node the sync did not start on ([#194](https://github.com/kedrzu/nzyme/pull/194))
- **github-cli:** resolve a submodule pin on a base branch to base ([#203](https://github.com/kedrzu/nzyme/pull/203))
- **i18n:** fix i18n compiler ([6a40f66e](https://github.com/kedrzu/nzyme/commit/6a40f66e))
- **i18n:** small fixes ([448494f9](https://github.com/kedrzu/nzyme/commit/448494f9))
- **i18n:** implicit circular dependency between compiler and i18n package ([33146186](https://github.com/kedrzu/nzyme/commit/33146186))
- **i18n:** fix formatting issue [SIG-29] ([#131](https://github.com/kedrzu/nzyme/pull/131))
- **ioc:** fix getAllDeps ([41bc068f](https://github.com/kedrzu/nzyme/commit/41bc068f))
- **ioc:** fixed ContextProvider ([1e0ab918](https://github.com/kedrzu/nzyme/commit/1e0ab918))
- **ioc:** fix container resolve ([7559b17e](https://github.com/kedrzu/nzyme/commit/7559b17e))
- **linear:** fix cli commands ordering ([6650aa9a](https://github.com/kedrzu/nzyme/commit/6650aa9a))
- **linear:** fix command paths ([390ca695](https://github.com/kedrzu/nzyme/commit/390ca695))
- **linear:** fix task id extraction ([0eaab118](https://github.com/kedrzu/nzyme/commit/0eaab118))
- **linear:** fix command name ([7e0f8e78](https://github.com/kedrzu/nzyme/commit/7e0f8e78))
- **linear:** fix displaying files to commit ([3ddcd8b5](https://github.com/kedrzu/nzyme/commit/3ddcd8b5))
- **linear:** fix project selection ([fd7e3f57](https://github.com/kedrzu/nzyme/commit/fd7e3f57))
- **linear:** sort projects alphabetically ([8d23b9c9](https://github.com/kedrzu/nzyme/commit/8d23b9c9))
- **linear:** Fixed changing status to started on switching to task [SIG-61] ([#134](https://github.com/kedrzu/nzyme/pull/134))
- **linear:** task status to in progress when swtiching [SIG-67] ([#136](https://github.com/kedrzu/nzyme/pull/136))
- **linear:** fix refreshing submodules [SIG-129] ([#143](https://github.com/kedrzu/nzyme/pull/143))
- **linear:** unify task switch merge pipeline with task refresh ([#161](https://github.com/kedrzu/nzyme/pull/161))
- **logging:** small improvement ([5ad88d08](https://github.com/kedrzu/nzyme/commit/5ad88d08))
- **logging:** better logging to cli [SIG-82] ([#50](https://github.com/kedrzu/nzyme/pull/50))
- **logging-ui:** fix horizontal scrolling of errors [SIG-284] ([#70](https://github.com/kedrzu/nzyme/pull/70))
- **logging-ui:** use toJsonString [SIG-53] ([#133](https://github.com/kedrzu/nzyme/pull/133))
- **nuxt-tools:** fixed typing issues ([09e8366c](https://github.com/kedrzu/nzyme/commit/09e8366c))
- **openapi:** fixing tests ([964e0bc9](https://github.com/kedrzu/nzyme/commit/964e0bc9))
- **openapi:** fixed header type ([4ecdf8aa](https://github.com/kedrzu/nzyme/commit/4ecdf8aa))
- **project-utils:** loadEnvVariables not display messages ([e15e0b49](https://github.com/kedrzu/nzyme/commit/e15e0b49))
- **pulumi:** throw error when no stacks are provided ([d7822d9b](https://github.com/kedrzu/nzyme/commit/d7822d9b))
- **pulumi:** improve types ([9bb7ecce](https://github.com/kedrzu/nzyme/commit/9bb7ecce))
- **pulumi:** small types fix ([894154be](https://github.com/kedrzu/nzyme/commit/894154be))
- **pulumi:** fix logging pulumi operations ([f8865c8e](https://github.com/kedrzu/nzyme/commit/f8865c8e))
- **pulumi:** fix hanging deployments [SIG-334] ([#103](https://github.com/kedrzu/nzyme/pull/103))
- **pulumi:** better logging of deployed stacks [SIG-338] ([#105](https://github.com/kedrzu/nzyme/pull/105))
- **pulumi:** fixed GeneratedValue provider change issue [SIG-73] ([#139](https://github.com/kedrzu/nzyme/pull/139))
- **pulumi:** Stop swallowing AWS credential errors in listRemoteStacks ([#169](https://github.com/kedrzu/nzyme/pull/169))
- **pulumi:** return the validated certificate ARN, not the pending one ([#173](https://github.com/kedrzu/nzyme/pull/173))
- **pulumi:** drop the Babel 7 import-attributes syntax plugin ([#190](https://github.com/kedrzu/nzyme/pull/190))
- **rollup-utils:** automatically restart dev server on error ([d0cd17a6](https://github.com/kedrzu/nzyme/commit/d0cd17a6))
- **rollup-utils:** fix issue that Rollup does not watch files ([4ba2a4c0](https://github.com/kedrzu/nzyme/commit/4ba2a4c0))
- **rollup-utils:** resolve conditions-only package exports as the root entry ([#181](https://github.com/kedrzu/nzyme/pull/181))
- **rpc:** take last x-forwarded-for entry (ALB-appended real client IP) ([#141](https://github.com/kedrzu/nzyme/pull/141))
- **rpc:** Drop the RPC client's console.error of the request payload ([#164](https://github.com/kedrzu/nzyme/pull/164))
- **sentry-cli:** fixed issue id extraction and branch prefix handling ([318c8c4c](https://github.com/kedrzu/nzyme/commit/318c8c4c))
- **sentry-cli:** fixed issue id extraction and branch prefix handling ([d3ff144e](https://github.com/kedrzu/nzyme/commit/d3ff144e))
- **vue:** carousel fix ([d2b4f291](https://github.com/kedrzu/nzyme/commit/d2b4f291))
- **vue:** useScrollLock should lock window scroll ([a6061a2c](https://github.com/kedrzu/nzyme/commit/a6061a2c))
- **vue:** loading context auto loads after 50ms without async activity [SIG-371] ([#123](https://github.com/kedrzu/nzyme/pull/123))
- **vue:** create LazyHydrate async boundary on SSR as well ([7fde6220](https://github.com/kedrzu/nzyme/commit/7fde6220))
- **vue-forms:** required validator ([8b8ea43b](https://github.com/kedrzu/nzyme/commit/8b8ea43b))
- **vue-forms:** fixed checkbox event handling ([f643698e](https://github.com/kedrzu/nzyme/commit/f643698e))
- **vue-forms:** fixed usePasswordInput ([02b2252f](https://github.com/kedrzu/nzyme/commit/02b2252f))
- **vue-forms:** fix requiredValidator ([ebe3667a](https://github.com/kedrzu/nzyme/commit/ebe3667a))
- **vue-forms:** fixed phone input init ([5d830432](https://github.com/kedrzu/nzyme/commit/5d830432))
- **vue-forms:** let external and hash Button links navigate natively ([#187](https://github.com/kedrzu/nzyme/pull/187))
- **vue-utils:** fix v-focus directive ([a6a4f0c7](https://github.com/kedrzu/nzyme/commit/a6a4f0c7))
- **vue-utils:** onMountedScope ([14340f30](https://github.com/kedrzu/nzyme/commit/14340f30))
- **vue-utils:** improved useSmsOtp ([f47b3734](https://github.com/kedrzu/nzyme/commit/f47b3734))
- **zchema:** fixed objectUnion schema and some validations ([b3439075](https://github.com/kedrzu/nzyme/commit/b3439075))

### ⚠️  Breaking Changes

- **pulumi:** add an `outputs` stack hook and make `output` run only it  ([#185](https://github.com/kedrzu/nzyme/pull/185))

### ❤️ Thank You

- Michał Kędrzyński

## 0.14.0 (2025-04-10)

### 🚀 Features

- **cli:** add Command class ([f9ba018](https://github.com/kedrzu/nzyme/commit/f9ba018))

### 🩹 Fixes

- **cli:** fix command container init ([97deb54](https://github.com/kedrzu/nzyme/commit/97deb54))
- **cli:** fix build command path ([254abe9](https://github.com/kedrzu/nzyme/commit/254abe9))

### ❤️ Thank You

- Michał Kędrzyński

## 0.13.0 (2025-04-10)

### 🚀 Features

- **cli:** add pulumi commands ([2b4ee0d](https://github.com/kedrzu/nzyme/commit/2b4ee0d))
- **eslint:** add common config ([8fc02a1](https://github.com/kedrzu/nzyme/commit/8fc02a1))
- **pulumi:** add preview command ([f7066d3](https://github.com/kedrzu/nzyme/commit/f7066d3))

### 🩹 Fixes

- small fixes in cli and logging ([c54966c](https://github.com/kedrzu/nzyme/commit/c54966c))
- **cli:** fixes in cli ([e7ee94b](https://github.com/kedrzu/nzyme/commit/e7ee94b))

### ❤️ Thank You

- Michał Kędrzyński

## 0.12.1 (2025-04-08)

### 🩹 Fixes

- **cli:** fix tsconfig.cjs.tsbuildinfo ([f654e9e](https://github.com/kedrzu/nzyme/commit/f654e9e))

### ❤️ Thank You

- Michał Kędrzyński

## 0.12.0 (2025-04-08)

### 🚀 Features

- improving monorepo building ([dca6d7e](https://github.com/kedrzu/nzyme/commit/dca6d7e))

### 🩹 Fixes

- improved monorepo build ([9974ec2](https://github.com/kedrzu/nzyme/commit/9974ec2))

### ❤️ Thank You

- Michał Kędrzyński

## 0.11.0 (2025-04-05)

### 🚀 Features

- add logging package to release ([d286a4f](https://github.com/kedrzu/nzyme/commit/d286a4f))
- **pulumi:** add stack management commands ([a42aeb3](https://github.com/kedrzu/nzyme/commit/a42aeb3))

### ❤️ Thank You

- Michał Kędrzyński

## 0.10.0 (2025-04-03)

### 🚀 Features

- **apis:** heremaps geocoding endpoint ([10dc498](https://github.com/kedrzu/nzyme/commit/10dc498))
- **aws:** added cloudfront helpers ([b04360e](https://github.com/kedrzu/nzyme/commit/b04360e))
- **eslint:** react linting ([8c3e7cf](https://github.com/kedrzu/nzyme/commit/8c3e7cf))

### 🩹 Fixes

- **eslint:** package.json linting ([d60a1d8](https://github.com/kedrzu/nzyme/commit/d60a1d8))
- **eslint:** fix jsdoc ([8f02260](https://github.com/kedrzu/nzyme/commit/8f02260))

### ❤️ Thank You

- Michał Kędrzyński

## 0.9.0 (2025-03-28)

### 🚀 Features

- pulumi improvements ([fb5970a](https://github.com/kedrzu/nzyme/commit/fb5970a))
- changes in apis and utils ([2fe1711](https://github.com/kedrzu/nzyme/commit/2fe1711))
- add formatLength util ([38ed03d](https://github.com/kedrzu/nzyme/commit/38ed03d))
- **apis:** added several APIs ([30e174e](https://github.com/kedrzu/nzyme/commit/30e174e))
- **aws:** add aws package ([fde0ec3](https://github.com/kedrzu/nzyme/commit/fde0ec3))
- **dom-utils:** improvements ([5d3ce37](https://github.com/kedrzu/nzyme/commit/5d3ce37))

### 🩹 Fixes

- **eslint:** fix project config ([01d0611](https://github.com/kedrzu/nzyme/commit/01d0611))
- **pulumi:** fix pulumi state directory ([bec60ee](https://github.com/kedrzu/nzyme/commit/bec60ee))
- **pulumi:** better AWS config handling ([7dca4db](https://github.com/kedrzu/nzyme/commit/7dca4db))
- **utils:** asArray returns empty array if input is null ([972efa4](https://github.com/kedrzu/nzyme/commit/972efa4))

### ❤️ Thank You

- Michał Kędrzyński

## 0.8.0 (2025-03-12)

### 🚀 Features

- **eslint:** migrated to flat config file format ([3c32b34](https://github.com/kedrzu/nzyme/commit/3c32b34))

### 🩹 Fixes

- update dependencies ([b4b9ed9](https://github.com/kedrzu/nzyme/commit/b4b9ed9))

### ❤️ Thank You

- Michał Kędrzyński

## 0.7.0 (2025-03-03)

### 🚀 Features

- **ioc:** exposed resolveDeps function ([c3fb1a6](https://github.com/kedrzu/nzyme/commit/c3fb1a6))
- **zchema:** add record schema ([4253434](https://github.com/kedrzu/nzyme/commit/4253434))
- **zchema:** lazy schema ([8a97d18](https://github.com/kedrzu/nzyme/commit/8a97d18))

### 🩹 Fixes

- **zchema:** lazy resolve schemas before using ([3d98f09](https://github.com/kedrzu/nzyme/commit/3d98f09))

### ❤️ Thank You

- Michał Kędrzyński

## 0.6.2 (2025-02-24)

### 🩹 Fixes

- cjs build improvements ([87bf334](https://github.com/kedrzu/nzyme/commit/87bf334))

### ❤️ Thank You

- Michał Kędrzyński

## 0.6.1 (2025-02-21)

### 🩹 Fixes

- **tsconfig:** fixed dist files ([0f2351a](https://github.com/kedrzu/nzyme/commit/0f2351a))

### ❤️ Thank You

- Michał Kędrzyński

## 0.6.0 (2025-02-21)

### 🚀 Features

- cjs support for most of packages ([72b525c](https://github.com/kedrzu/nzyme/commit/72b525c))

### ❤️ Thank You

- Michał Kędrzyński

## 0.5.0 (2025-01-22)

### 🚀 Features

- add markdown package ([11fa4ca](https://github.com/kedrzu/nzyme/commit/11fa4ca))
- package updates and cleanup ([ba8ebb1](https://github.com/kedrzu/nzyme/commit/ba8ebb1))
- **zchema:** add tuple schema and fromJsonSchema ([b8211cb](https://github.com/kedrzu/nzyme/commit/b8211cb))

### 🩹 Fixes

- **cli:** switched from pastel to oclif ([e8585ab](https://github.com/kedrzu/nzyme/commit/e8585ab))

### ❤️ Thank You

- Michał Kędrzyński

## 0.4.1 (2025-01-14)

### 🩹 Fixes

- updates dependencies ([8d4d2ce](https://github.com/kedrzu/nzyme/commit/8d4d2ce))

### ❤️ Thank You

- Michał Kędrzyński

## 0.4.0 (2025-01-13)

### 🚀 Features

- **zchema:** added InferOr type ([051bd1a](https://github.com/kedrzu/nzyme/commit/051bd1a))

### ❤️ Thank You

- Michał Kędrzyński

## 0.3.0 (2025-01-07)

### 🚀 Features

- added types & utils libraries ([8561674](https://github.com/kedrzu/nzyme/commit/8561674))
- scaffolded eslint project ([5e5242e](https://github.com/kedrzu/nzyme/commit/5e5242e))
- basic helpers for eslint ([8c649bb](https://github.com/kedrzu/nzyme/commit/8c649bb))
- added eslint config ([46e331c](https://github.com/kedrzu/nzyme/commit/46e331c))
- added types and ioc project ([674c465](https://github.com/kedrzu/nzyme/commit/674c465))
- added modal helpers ([26c2a4a](https://github.com/kedrzu/nzyme/commit/26c2a4a))
- modal and transitions ([63f6607](https://github.com/kedrzu/nzyme/commit/63f6607))
- added onHistoryBack composable ([c90923b](https://github.com/kedrzu/nzyme/commit/c90923b))
- added window event hooks ([2377f4e](https://github.com/kedrzu/nzyme/commit/2377f4e))
- added Defined type ([e79cbe5](https://github.com/kedrzu/nzyme/commit/e79cbe5))
- added useEmitAsync composable ([5c758b6](https://github.com/kedrzu/nzyme/commit/5c758b6))
- vue 3 version bump ([033530e](https://github.com/kedrzu/nzyme/commit/033530e))
- added LazyHydrate component ([c4fc7d6](https://github.com/kedrzu/nzyme/commit/c4fc7d6))
- added cli project ([84a47f2](https://github.com/kedrzu/nzyme/commit/84a47f2))
- use @nzyme/vue from sources by default ([bfa3180](https://github.com/kedrzu/nzyme/commit/bfa3180))
- added i18n, validation and schema packages ([644f6f5](https://github.com/kedrzu/nzyme/commit/644f6f5))
- added eslint config ([34a01ad](https://github.com/kedrzu/nzyme/commit/34a01ad))
- extracted primitives and their validations to separate package ([6db522d](https://github.com/kedrzu/nzyme/commit/6db522d))
- unified eventEmitter ([0be7160](https://github.com/kedrzu/nzyme/commit/0be7160))
- local storage utils ([c3d5e69](https://github.com/kedrzu/nzyme/commit/c3d5e69))
- eslint configuration ([f3f29d8](https://github.com/kedrzu/nzyme/commit/f3f29d8))
- removed schema package ([65575ff](https://github.com/kedrzu/nzyme/commit/65575ff))
- added some small improvements ([d70aba9](https://github.com/kedrzu/nzyme/commit/d70aba9))
- added historyStateRef ([351c345](https://github.com/kedrzu/nzyme/commit/351c345))
- added few helpers ([d86803d](https://github.com/kedrzu/nzyme/commit/d86803d))
- changes mostly in aws-cdk ([8f6605f](https://github.com/kedrzu/nzyme/commit/8f6605f))
- enabled verbatimModuleSyntax ([9514cd5](https://github.com/kedrzu/nzyme/commit/9514cd5))
- improved tests ([f695acd](https://github.com/kedrzu/nzyme/commit/f695acd))
- build scripts ([85aee11](https://github.com/kedrzu/nzyme/commit/85aee11))
- better support for turbopack ([5fbb9ed](https://github.com/kedrzu/nzyme/commit/5fbb9ed))
- added pure function annotations ([119e390](https://github.com/kedrzu/nzyme/commit/119e390))
- better tree shaking ([c55060b](https://github.com/kedrzu/nzyme/commit/c55060b))
- add typography package ([c9620d0](https://github.com/kedrzu/nzyme/commit/c9620d0))
- switched to vitest almost completely ([007d866](https://github.com/kedrzu/nzyme/commit/007d866))
- added multiple new packages ([98b7fbd](https://github.com/kedrzu/nzyme/commit/98b7fbd))
- added multiple packages ([3388293](https://github.com/kedrzu/nzyme/commit/3388293))
- moved some functions from vue to vue-utils ([d80495e](https://github.com/kedrzu/nzyme/commit/d80495e))
- improvements in modal and event handling ([c340e3b](https://github.com/kedrzu/nzyme/commit/c340e3b))
- typing improvements ([136ae0f](https://github.com/kedrzu/nzyme/commit/136ae0f))
- moved vue-ioc to a separate package ([e5887b8](https://github.com/kedrzu/nzyme/commit/e5887b8))
- various improvements ([bbdddbe](https://github.com/kedrzu/nzyme/commit/bbdddbe))
- vitest matchers ([ff3515d](https://github.com/kedrzu/nzyme/commit/ff3515d))
- **aws-cdk:** added tools to deploy to AWS ([661dfde](https://github.com/kedrzu/nzyme/commit/661dfde))
- **aws-cdk:** filtering stacks on deployment ([3766f62](https://github.com/kedrzu/nzyme/commit/3766f62))
- **aws-cdk:** pass description to stack ([6955f98](https://github.com/kedrzu/nzyme/commit/6955f98))
- **aws-cdk:** building lambda functions ([ee257d5](https://github.com/kedrzu/nzyme/commit/ee257d5))
- **aws-cdk:** passing additional props to lambda function ([dfe5b1a](https://github.com/kedrzu/nzyme/commit/dfe5b1a))
- **aws-cdk:** lambda minification made optional ([15291eb](https://github.com/kedrzu/nzyme/commit/15291eb))
- **aws-cdk:** passing define to lambda function ([4d05fc6](https://github.com/kedrzu/nzyme/commit/4d05fc6))
- **aws-cdk:** foolprof deployment ([36b040f](https://github.com/kedrzu/nzyme/commit/36b040f))
- **aws-cdk:** improved aws deployment ([66f62ec](https://github.com/kedrzu/nzyme/commit/66f62ec))
- **cdk:** retrieving stack outputs ([bd6801c](https://github.com/kedrzu/nzyme/commit/bd6801c))
- **cdk:** ability to import resources ([e330b30](https://github.com/kedrzu/nzyme/commit/e330b30))
- **cdk:** recursive deployment ([0592762](https://github.com/kedrzu/nzyme/commit/0592762))
- **cdk:** async waiting for deploy events ([4be5a5f](https://github.com/kedrzu/nzyme/commit/4be5a5f))
- **cli:** allowing for composite cli packages ([a5d1a99](https://github.com/kedrzu/nzyme/commit/a5d1a99))
- **cli:** added cli package ([0278d93](https://github.com/kedrzu/nzyme/commit/0278d93))
- **devtools:** tools for compiling and running dev servers ([21b907d](https://github.com/kedrzu/nzyme/commit/21b907d))
- **dom:** added scrollToTopElement helper ([c52558e](https://github.com/kedrzu/nzyme/commit/c52558e))
- **dom:** added loadScript helper ([2a499ce](https://github.com/kedrzu/nzyme/commit/2a499ce))
- **dom:** added loadStyles helper ([9633881](https://github.com/kedrzu/nzyme/commit/9633881))
- **dom:** moved to barebone ([9a104c5](https://github.com/kedrzu/nzyme/commit/9a104c5))
- **eslint:** added monorepo eslint config ([2ce16be](https://github.com/kedrzu/nzyme/commit/2ce16be))
- **eslint:** added eslint config for type imports ([23f0c8e](https://github.com/kedrzu/nzyme/commit/23f0c8e))
- **eslint:** disabled one component per file ([990e0b6](https://github.com/kedrzu/nzyme/commit/990e0b6))
- **esm:** added helpers for esm libraries ([27f44c4](https://github.com/kedrzu/nzyme/commit/27f44c4))
- **esm:** added alias for firname and filename ([1cc9202](https://github.com/kedrzu/nzyme/commit/1cc9202))
- **ioc:** resolving multiple injectables ([91b6349](https://github.com/kedrzu/nzyme/commit/91b6349))
- **ioc:** small improvements and tests ([c504c7f](https://github.com/kedrzu/nzyme/commit/c504c7f))
- **ioc:** rewritten IoC package to use implicit deps ([4bfeee8](https://github.com/kedrzu/nzyme/commit/4bfeee8))
- **ioc:** added container Module ([2c672f0](https://github.com/kedrzu/nzyme/commit/2c672f0))
- **ioc:** added useServiceLazy ([1e755e4](https://github.com/kedrzu/nzyme/commit/1e755e4))
- **ioc:** added Command ([7a867b7](https://github.com/kedrzu/nzyme/commit/7a867b7))
- **ioc:** added CommandResult type ([e5ef387](https://github.com/kedrzu/nzyme/commit/e5ef387))
- **ioc:** child ioc container ([aab6603](https://github.com/kedrzu/nzyme/commit/aab6603))
- **ioc:** resolving child scope from nested container ([86038ac](https://github.com/kedrzu/nzyme/commit/86038ac))
- **ioc:** rebuilt injectables and services ([28a53b0](https://github.com/kedrzu/nzyme/commit/28a53b0))
- **ioc:** added better type inference for services ([0c34de4](https://github.com/kedrzu/nzyme/commit/0c34de4))
- **ioc:** changes in ioc ([902e852](https://github.com/kedrzu/nzyme/commit/902e852))
- **ioc:** add constValue and defineEnvVariable helpers ([6cacecf](https://github.com/kedrzu/nzyme/commit/6cacecf))
- **jest:** expect.toEqualPartially matcher ([2864b4c](https://github.com/kedrzu/nzyme/commit/2864b4c))
- **jest:** better typing for jest config ([541ebba](https://github.com/kedrzu/nzyme/commit/541ebba))
- **jest:** utils for jest ([9cdaa00](https://github.com/kedrzu/nzyme/commit/9cdaa00))
- **logging:** added logging package ([a6d3b2f](https://github.com/kedrzu/nzyme/commit/a6d3b2f))
- **logging:** minor changes in console logger ([90234fa](https://github.com/kedrzu/nzyme/commit/90234fa))
- **logging:** added context method ([091764a](https://github.com/kedrzu/nzyme/commit/091764a))
- **logging:** added Exception class ([ff0bc7d](https://github.com/kedrzu/nzyme/commit/ff0bc7d))
- **logging:** extended Exception class ([b4c4d67](https://github.com/kedrzu/nzyme/commit/b4c4d67))
- **money:** lib for money calculations ([55b769e](https://github.com/kedrzu/nzyme/commit/55b769e))
- **money:** small improvements ([e57690e](https://github.com/kedrzu/nzyme/commit/e57690e))
- **money:** add grouping to money formatting ([2c09139](https://github.com/kedrzu/nzyme/commit/2c09139))
- **money:** better money formatting ([d08eb3f](https://github.com/kedrzu/nzyme/commit/d08eb3f))
- **money:** added money helpers ([4587479](https://github.com/kedrzu/nzyme/commit/4587479))
- **project-utils:** changes in script generator ([c10b38d](https://github.com/kedrzu/nzyme/commit/c10b38d))
- **rollup-utils:** added rollup utils ([a14bbd8](https://github.com/kedrzu/nzyme/commit/a14bbd8))
- **rollup-utils:** default rollup config for a dev server ([c05932d](https://github.com/kedrzu/nzyme/commit/c05932d))
- **rollup-utils:** middlware mode for dev server ([a643725](https://github.com/kedrzu/nzyme/commit/a643725))
- **schema:** add basic union schema ([af2bc9b](https://github.com/kedrzu/nzyme/commit/af2bc9b))
- **slack:** added slack utils lib ([9049133](https://github.com/kedrzu/nzyme/commit/9049133))
- **types:** added FunctionParams type ([94e531a](https://github.com/kedrzu/nzyme/commit/94e531a))
- **types:** added Date ISO string types ([40428ae](https://github.com/kedrzu/nzyme/commit/40428ae))
- **types:** added Fn type ([b5e19ae](https://github.com/kedrzu/nzyme/commit/b5e19ae))
- **types:** added literal helpers ([0cbb3f1](https://github.com/kedrzu/nzyme/commit/0cbb3f1))
- **types:** added OmitProps type ([83a3784](https://github.com/kedrzu/nzyme/commit/83a3784))
- **types:** PickProps type ([67fd157](https://github.com/kedrzu/nzyme/commit/67fd157))
- **utils:** added arrayToMap ([57c46bc](https://github.com/kedrzu/nzyme/commit/57c46bc))
- **utils:** added isDigit utility ([e6d074c](https://github.com/kedrzu/nzyme/commit/e6d074c))
- **utils:** added timeout util ([40eb270](https://github.com/kedrzu/nzyme/commit/40eb270))
- **utils:** extended event emitter ([7476890](https://github.com/kedrzu/nzyme/commit/7476890))
- **utils:** added removeUndefinedProps ([d59c04a](https://github.com/kedrzu/nzyme/commit/d59c04a))
- **utils:** added message parameter to assert ([9161310](https://github.com/kedrzu/nzyme/commit/9161310))
- **utils:** configurable localStorageRef ([6bbc529](https://github.com/kedrzu/nzyme/commit/6bbc529))
- **utils:** added createMemo helper ([452b2be](https://github.com/kedrzu/nzyme/commit/452b2be))
- **utils:** additional options for localStorageRef ([8880c3c](https://github.com/kedrzu/nzyme/commit/8880c3c))
- **utils:** added createCache helper ([1753cf6](https://github.com/kedrzu/nzyme/commit/1753cf6))
- **utils:** added forEachParalell helper ([b883261](https://github.com/kedrzu/nzyme/commit/b883261))
- **utils:** added utils for parsing domains and stringifying queries ([98a7de5](https://github.com/kedrzu/nzyme/commit/98a7de5))
- **utils:** added util to parse query ([61598bc](https://github.com/kedrzu/nzyme/commit/61598bc))
- **utils:** added waitForever helper ([bff9483](https://github.com/kedrzu/nzyme/commit/bff9483))
- **utils:** breaking paralell for each ([409440e](https://github.com/kedrzu/nzyme/commit/409440e))
- **utils:** better typing for useEmitAsync ([d768fb2](https://github.com/kedrzu/nzyme/commit/d768fb2))
- **utils:** added getSingleItem helper ([3b550e1](https://github.com/kedrzu/nzyme/commit/3b550e1))
- **utils:** added countWhere helper ([9809a50](https://github.com/kedrzu/nzyme/commit/9809a50))
- **utils:** added single event emitter ([a8890cb](https://github.com/kedrzu/nzyme/commit/a8890cb))
- **utils:** added debounceAsyncFunction ([e00e1bc](https://github.com/kedrzu/nzyme/commit/e00e1bc))
- **utils:** added getClassName helper ([16fe171](https://github.com/kedrzu/nzyme/commit/16fe171))
- **utils:** added groupBy ([a7a1ac8](https://github.com/kedrzu/nzyme/commit/a7a1ac8))
- **utils:** added async queue helper ([37c40de](https://github.com/kedrzu/nzyme/commit/37c40de))
- **utils:** added shuffleArray helper ([cbdc202](https://github.com/kedrzu/nzyme/commit/cbdc202))
- **utils:** added equalIgnoreCase helper ([cd9fbc1](https://github.com/kedrzu/nzyme/commit/cd9fbc1))
- **utils:** clear method for memo ([de50a7d](https://github.com/kedrzu/nzyme/commit/de50a7d))
- **utils:** improved types for asArray util ([5a6a6c9](https://github.com/kedrzu/nzyme/commit/5a6a6c9))
- **utils:** index parameter for forEachParalell ([9423f36](https://github.com/kedrzu/nzyme/commit/9423f36))
- **utils:** added createParalellRunner ([da77580](https://github.com/kedrzu/nzyme/commit/da77580))
- **utils:** added defineEnum ([84920bf](https://github.com/kedrzu/nzyme/commit/84920bf))
- **utils:** added mapToObject func ([4c39c56](https://github.com/kedrzu/nzyme/commit/4c39c56))
- **utils:** fix event emitter types ([75b8d70](https://github.com/kedrzu/nzyme/commit/75b8d70))
- **utils:** createMemoAsync ([f5a4dd5](https://github.com/kedrzu/nzyme/commit/f5a4dd5))
- **utils:** concatIterable ([10356e2](https://github.com/kedrzu/nzyme/commit/10356e2))
- **utils:** arrayRemoveWhere ([b7fdca8](https://github.com/kedrzu/nzyme/commit/b7fdca8))
- **utils:** arrayRemoveFirst ([4ee0006](https://github.com/kedrzu/nzyme/commit/4ee0006))
- **utils:** arrayTakeWhile ([dcb86b8](https://github.com/kedrzu/nzyme/commit/dcb86b8))
- **utils:** added trackObjectChanges ([187f4c1](https://github.com/kedrzu/nzyme/commit/187f4c1))
- **utils:** added assertTruthy ([b110a0e](https://github.com/kedrzu/nzyme/commit/b110a0e))
- **utils:** mapToMap utility ([55c5101](https://github.com/kedrzu/nzyme/commit/55c5101))
- **utils:** parseBigint helper ([4a8878b](https://github.com/kedrzu/nzyme/commit/4a8878b))
- **utils:** createNamedFunction ([8cb8226](https://github.com/kedrzu/nzyme/commit/8cb8226))
- **utils:** added getMailToUrl ([47fb6f4](https://github.com/kedrzu/nzyme/commit/47fb6f4))
- **utils:** event emitter improvements ([6d498dc](https://github.com/kedrzu/nzyme/commit/6d498dc))
- **utils:** createStopwatch ([6e8f442](https://github.com/kedrzu/nzyme/commit/6e8f442))
- **utils:** add toCamelCase and toPascalCase ([e652527](https://github.com/kedrzu/nzyme/commit/e652527))
- **validation:** made all validation async ([291b9a7](https://github.com/kedrzu/nzyme/commit/291b9a7))
- **validation:** extended validation exception type ([994a0e9](https://github.com/kedrzu/nzyme/commit/994a0e9))
- **vue:** added support for modals ([50a8bb1](https://github.com/kedrzu/nzyme/commit/50a8bb1))
- **vue:** added Collapse component ([e20913f](https://github.com/kedrzu/nzyme/commit/e20913f))
- **vue:** added Reveal component ([6a0cbcf](https://github.com/kedrzu/nzyme/commit/6a0cbcf))
- **vue:** added useEventBus ([030b30a](https://github.com/kedrzu/nzyme/commit/030b30a))
- **vue:** added onMountedSafe hook to fix vue core issue ([cf9a81f](https://github.com/kedrzu/nzyme/commit/cf9a81f))
- **vue:** add support for virtualHistory in modal ([74bd891](https://github.com/kedrzu/nzyme/commit/74bd891))
- **vue:** added provide/inject context ([d9c2f65](https://github.com/kedrzu/nzyme/commit/d9c2f65))
- **vue:** added refAsync helper ([09e516b](https://github.com/kedrzu/nzyme/commit/09e516b))
- **vue:** added vMounted directive ([9118f4f](https://github.com/kedrzu/nzyme/commit/9118f4f))
- **vue:** added constRef helper ([0d27ab9](https://github.com/kedrzu/nzyme/commit/0d27ab9))
- **vue:** added support for session storage in storageRef ([0b8179b](https://github.com/kedrzu/nzyme/commit/0b8179b))
- **vue:** changes in storageRef ([c52f9a7](https://github.com/kedrzu/nzyme/commit/c52f9a7))
- **vue:** improved storageRef function ([500d970](https://github.com/kedrzu/nzyme/commit/500d970))
- **vue:** better useEmitAsync ([53a2e9a](https://github.com/kedrzu/nzyme/commit/53a2e9a))
- **vue:** added promiseRef ([c63f4da](https://github.com/kedrzu/nzyme/commit/c63f4da))
- **vue:** added vUid directive ([4cbe554](https://github.com/kedrzu/nzyme/commit/4cbe554))
- **vue:** added useScrollLock ([6669f7f](https://github.com/kedrzu/nzyme/commit/6669f7f))
- **vue:** added useIntersectionObserver ([f87fc31](https://github.com/kedrzu/nzyme/commit/f87fc31))
- **vue:** modal improvements and some dom helpers ([25ab9eb](https://github.com/kedrzu/nzyme/commit/25ab9eb))
- **vue:** added defineVModel helper ([ca1f4de](https://github.com/kedrzu/nzyme/commit/ca1f4de))
- **vue:** call useService in a detached effect scope ([8d895af](https://github.com/kedrzu/nzyme/commit/8d895af))
- **vue:** improvements in Collapse component ([43ce767](https://github.com/kedrzu/nzyme/commit/43ce767))
- **vue:** improved promiseRef ([8f3a97d](https://github.com/kedrzu/nzyme/commit/8f3a97d))
- **vue:** changed how cancelling modal works ([c692242](https://github.com/kedrzu/nzyme/commit/c692242))
- **vue:** optional fade in collapse component ([7394e7a](https://github.com/kedrzu/nzyme/commit/7394e7a))
- **vue:** added defineProp helper ([d4a1a30](https://github.com/kedrzu/nzyme/commit/d4a1a30))
- **vue:** added useProps helper ([c2cbc4d](https://github.com/kedrzu/nzyme/commit/c2cbc4d))
- **vue:** added v-autofocus directive ([0359cee](https://github.com/kedrzu/nzyme/commit/0359cee))
- **vue:** defining slots in defineComponent function ([7dc036a](https://github.com/kedrzu/nzyme/commit/7dc036a))
- **vue:** added onMountedInScope helper ([4693210](https://github.com/kedrzu/nzyme/commit/4693210))
- **vue:** added useSwipeHorizonal mixin ([abf3264](https://github.com/kedrzu/nzyme/commit/abf3264))
- **vue:** added useElementClass mixin ([a2a6cf3](https://github.com/kedrzu/nzyme/commit/a2a6cf3))
- **vue:** added debounced saving to storageRef ([4a9b00d](https://github.com/kedrzu/nzyme/commit/4a9b00d))
- **vue:** changes in useDataSource ([0f7c8ce](https://github.com/kedrzu/nzyme/commit/0f7c8ce))
- **vue:** improvements in useDataSource ([3d7a3aa](https://github.com/kedrzu/nzyme/commit/3d7a3aa))
- **vue:** added possibility to modify data source value ([22038a6](https://github.com/kedrzu/nzyme/commit/22038a6))
- **vue:** added v-visible directive ([3dbbb77](https://github.com/kedrzu/nzyme/commit/3dbbb77))
- **vue:** default value for data source ([b3f8e20](https://github.com/kedrzu/nzyme/commit/b3f8e20))
- **vue:** lazy behavior in useDataSource ([04e4b5b](https://github.com/kedrzu/nzyme/commit/04e4b5b))
- **vue:** vScrollIntoView and useDataSource fixes ([2a1670e](https://github.com/kedrzu/nzyme/commit/2a1670e))
- **vue:** clearing storageRef and invalidating data source ([5d45b76](https://github.com/kedrzu/nzyme/commit/5d45b76))
- **vue:** added ModalContext ([8cf2c40](https://github.com/kedrzu/nzyme/commit/8cf2c40))
- **vue:** rewritten containter as plain object instead of class ([ee03407](https://github.com/kedrzu/nzyme/commit/ee03407))
- **vue:** cancel error handling ([35a4627](https://github.com/kedrzu/nzyme/commit/35a4627))
- **zchema:** schema library ([5b973e8](https://github.com/kedrzu/nzyme/commit/5b973e8))
- **zchema:** added some utils ([27c3f77](https://github.com/kedrzu/nzyme/commit/27c3f77))
- **zchema:** multiple improvements ([e3e50c1](https://github.com/kedrzu/nzyme/commit/e3e50c1))
- **zchema:** rewritten schemas to a simpler form ([38e8db3](https://github.com/kedrzu/nzyme/commit/38e8db3))
- **zchema:** added reflection capabilities ([2e6d9fc](https://github.com/kedrzu/nzyme/commit/2e6d9fc))
- **zchema:** added name to schemas ([c791697](https://github.com/kedrzu/nzyme/commit/c791697))
- **zchema:** typing improvements ([a3c0854](https://github.com/kedrzu/nzyme/commit/a3c0854))
- **zchema:** typing improvements ([066c908](https://github.com/kedrzu/nzyme/commit/066c908))
- **zchema:** add nonNullish ([b2c726b](https://github.com/kedrzu/nzyme/commit/b2c726b))

### 🩹 Fixes

- compilation fixes ([615dfce](https://github.com/kedrzu/nzyme/commit/615dfce))
- fixed compilation from sources ([13e6450](https://github.com/kedrzu/nzyme/commit/13e6450))
- fixed error in ioc/package.json ([4876081](https://github.com/kedrzu/nzyme/commit/4876081))
- changed typings to be working with source code ([6fdff4c](https://github.com/kedrzu/nzyme/commit/6fdff4c))
- fixed compilation errors in vite ([e230745](https://github.com/kedrzu/nzyme/commit/e230745))
- allow to run useModal in non-component context ([d89edf8](https://github.com/kedrzu/nzyme/commit/d89edf8))
- fixed tsc build ([22c346c](https://github.com/kedrzu/nzyme/commit/22c346c))
- fixed animation on Reveal ([7d9802d](https://github.com/kedrzu/nzyme/commit/7d9802d))
- removed unnecesary console logs ([14138a3](https://github.com/kedrzu/nzyme/commit/14138a3))
- fixed typings ([045c48d](https://github.com/kedrzu/nzyme/commit/045c48d))
- small fixes and adjustments ([48a2cf4](https://github.com/kedrzu/nzyme/commit/48a2cf4))
- fixing up builds on newer yarn ([aa962df](https://github.com/kedrzu/nzyme/commit/aa962df))
- removed baseUrl from tsconfig ([e5447e0](https://github.com/kedrzu/nzyme/commit/e5447e0))
- revert eslint version ([f05f68a](https://github.com/kedrzu/nzyme/commit/f05f68a))
- minor fixes ([bd0eebc](https://github.com/kedrzu/nzyme/commit/bd0eebc))
- fixed npmignore ([7277b2b](https://github.com/kedrzu/nzyme/commit/7277b2b))
- publish config ([9ef5ec0](https://github.com/kedrzu/nzyme/commit/9ef5ec0))
- **aws-cdk:** fixed validation for output names ([bd46282](https://github.com/kedrzu/nzyme/commit/bd46282))
- **aws-cdk:** fixed export name ([242077c](https://github.com/kedrzu/nzyme/commit/242077c))
- **aws-cdk:** small fix in logging ([e3dc1bb](https://github.com/kedrzu/nzyme/commit/e3dc1bb))
- **aws-cdk:** fixed deploying lambda edge stack ([1a58daf](https://github.com/kedrzu/nzyme/commit/1a58daf))
- **aws-cdk:** fix type casting ([3fb61e5](https://github.com/kedrzu/nzyme/commit/3fb61e5))
- **aws-cdk:** fixed typing ([743da6a](https://github.com/kedrzu/nzyme/commit/743da6a))
- **cli:** handling tsconfig comments ([211c627](https://github.com/kedrzu/nzyme/commit/211c627))
- **cli:** fixed monorepo prettier ([db56638](https://github.com/kedrzu/nzyme/commit/db56638))
- **cli:** fixed monorepo command ([286f8a6](https://github.com/kedrzu/nzyme/commit/286f8a6))
- **cli:** better monorepo support ([193155d](https://github.com/kedrzu/nzyme/commit/193155d))
- **depcheck:** fixed wildcards in package version ([63f0f0d](https://github.com/kedrzu/nzyme/commit/63f0f0d))
- **dom:** ssr fallback for local storage utils ([388d0e2](https://github.com/kedrzu/nzyme/commit/388d0e2))
- **dom:** small typing improvement in virtualHistory ([eb532ef](https://github.com/kedrzu/nzyme/commit/eb532ef))
- **eslint:** fixes in eslint configuration ([7fa2a5a](https://github.com/kedrzu/nzyme/commit/7fa2a5a))
- **eslint:** added exclusion for unused args ([3a83367](https://github.com/kedrzu/nzyme/commit/3a83367))
- **eslint:** changed eslint rule for monorepo ([5b49b67](https://github.com/kedrzu/nzyme/commit/5b49b67))
- **eslint:** fix jsdoc ([987878a](https://github.com/kedrzu/nzyme/commit/987878a))
- **eslint:** fix publish config ([116df58](https://github.com/kedrzu/nzyme/commit/116df58))
- **eslint:** fix typescript config ([32dcb8f](https://github.com/kedrzu/nzyme/commit/32dcb8f))
- **esm:** fixes in esm utils ([6b1bfa2](https://github.com/kedrzu/nzyme/commit/6b1bfa2))
- **ioc:** fixed order of function typings ([03740cf](https://github.com/kedrzu/nzyme/commit/03740cf))
- **ioc:** passing scope to factory ([89e1714](https://github.com/kedrzu/nzyme/commit/89e1714))
- **ioc:** resolving injectable in a child container ([8a92c62](https://github.com/kedrzu/nzyme/commit/8a92c62))
- **logging:** fixed compilation error ([feab157](https://github.com/kedrzu/nzyme/commit/feab157))
- **logging:** small fix to PrettyLogger ([7f13f13](https://github.com/kedrzu/nzyme/commit/7f13f13))
- **project-utils:** loadEnvVariables ([eec004a](https://github.com/kedrzu/nzyme/commit/eec004a))
- **schema:** typing fixes ([a2f3ad8](https://github.com/kedrzu/nzyme/commit/a2f3ad8))
- **tests:** fixed running unit tests ([bce78c5](https://github.com/kedrzu/nzyme/commit/bce78c5))
- **types:** better type guards ([f36fe52](https://github.com/kedrzu/nzyme/commit/f36fe52))
- **utils:** fix compilation error ([4cb5700](https://github.com/kedrzu/nzyme/commit/4cb5700))
- **utils:** fixed typing for splitIntoChunks ([79248cd](https://github.com/kedrzu/nzyme/commit/79248cd))
- **utils:** fixed breaking paralell for each ([2887c07](https://github.com/kedrzu/nzyme/commit/2887c07))
- **utils:** small change in event emitter typing ([95cd7f5](https://github.com/kedrzu/nzyme/commit/95cd7f5))
- **utils:** fixed typing in promiseAll ([b831e19](https://github.com/kedrzu/nzyme/commit/b831e19))
- **utils:** fixes in createParalellRunner ([8e09d1f](https://github.com/kedrzu/nzyme/commit/8e09d1f))
- **utils:** noop typing ([b2ff2b5](https://github.com/kedrzu/nzyme/commit/b2ff2b5))
- **vitest:** fixed custom matcher typing ([e7fa5da](https://github.com/kedrzu/nzyme/commit/e7fa5da))
- **vue:** optimized Collapse rendering on client ([16dfe82](https://github.com/kedrzu/nzyme/commit/16dfe82))
- **vue:** fixed v-show directive locally for Collapse component ([6ff2dea](https://github.com/kedrzu/nzyme/commit/6ff2dea))
- **vue:** fixed Reveal to work with newer vue ([f38b011](https://github.com/kedrzu/nzyme/commit/f38b011))
- **vue:** fixed plugin typing ([86cea05](https://github.com/kedrzu/nzyme/commit/86cea05))
- **vue:** minor fixes in collapse element ([72ecbd2](https://github.com/kedrzu/nzyme/commit/72ecbd2))
- **vue:** disabled eslint rule ([473b4c1](https://github.com/kedrzu/nzyme/commit/473b4c1))
- **vue:** fixed JSX typing a little ([8a200fc](https://github.com/kedrzu/nzyme/commit/8a200fc))
- **vue:** transition group typings ([5ee4646](https://github.com/kedrzu/nzyme/commit/5ee4646))
- **vue:** fixed transition group props ([788650a](https://github.com/kedrzu/nzyme/commit/788650a))
- **vue:** fixed event validation in Collapse ([76b1489](https://github.com/kedrzu/nzyme/commit/76b1489))
- **vue:** fixed event validation for Collapse ([bb9ea80](https://github.com/kedrzu/nzyme/commit/bb9ea80))
- **vue:** fixed promiseRef initialization ([71fbe11](https://github.com/kedrzu/nzyme/commit/71fbe11))
- **vue:** minor fixes in modal and transition ([0fcc697](https://github.com/kedrzu/nzyme/commit/0fcc697))
- **vue:** removed unnecessary code ([01d5b32](https://github.com/kedrzu/nzyme/commit/01d5b32))
- **vue:** better transition control for modals ([bbaa369](https://github.com/kedrzu/nzyme/commit/bbaa369))
- **vue:** small fix in promiseRef ([af290c6](https://github.com/kedrzu/nzyme/commit/af290c6))
- **vue:** closing modal with escape key ([0ec2b1d](https://github.com/kedrzu/nzyme/commit/0ec2b1d))
- **vue:** fixed Slots type ([b3ecc69](https://github.com/kedrzu/nzyme/commit/b3ecc69))
- **vue:** small typing improvement ([9e28b03](https://github.com/kedrzu/nzyme/commit/9e28b03))
- **vue:** fixed height calculation in Collapse ([67db861](https://github.com/kedrzu/nzyme/commit/67db861))
- **vue:** fixed Collapse styling ([9bcbdb2](https://github.com/kedrzu/nzyme/commit/9bcbdb2))
- **vue:** fixed modal types ([c2d14e2](https://github.com/kedrzu/nzyme/commit/c2d14e2))
- **vue:** fixes in storageRef typing ([324903f](https://github.com/kedrzu/nzyme/commit/324903f))
- **vue:** fixed calculating height in Collapse ([40ab4b0](https://github.com/kedrzu/nzyme/commit/40ab4b0))
- **vue:** fixes in defineProp and useIntersectionObserver ([629ae1a](https://github.com/kedrzu/nzyme/commit/629ae1a))
- **vue:** by default do not close modals on unmount ([ac5aac3](https://github.com/kedrzu/nzyme/commit/ac5aac3))
- **vue:** fixed slots typing ([a3ae8d0](https://github.com/kedrzu/nzyme/commit/a3ae8d0))
- **vue:** fixed useDataSource get() ([1f646c5](https://github.com/kedrzu/nzyme/commit/1f646c5))
- **vue:** fix useDataSource ([c9a5fe6](https://github.com/kedrzu/nzyme/commit/c9a5fe6))
- **vue:** fixed default value in useDataSource ([e4361ae](https://github.com/kedrzu/nzyme/commit/e4361ae))
- **vue:** lazy behavior in data source fix ([178432f](https://github.com/kedrzu/nzyme/commit/178432f))
- **vue:** collapse sizing fix ([6a64cc2](https://github.com/kedrzu/nzyme/commit/6a64cc2))
- **zchema:** fixed typing ([b3e1495](https://github.com/kedrzu/nzyme/commit/b3e1495))
- **zchema:** small fixes and improvements ([341de1e](https://github.com/kedrzu/nzyme/commit/341de1e))
- **zchema:** fixed multiple validators ([996753e](https://github.com/kedrzu/nzyme/commit/996753e))

### ❤️ Thank You

- Michał Kędrzyński
- Michał Kędrzyński
