# PicoTane

Describe a game, let AI build it, and play it in your browser. Each game has its own Git branch, so you can try a new version, compare it with an earlier one, and share a playtest link before publishing.

[![Platform CI](https://github.com/HarukiExplorer/PicoTane/actions/workflows/verify.yml/badge.svg)](https://github.com/HarukiExplorer/PicoTane/actions/workflows/verify.yml)
[![Game library CI](https://github.com/HarukiExplorer/PicoTane-Games/actions/workflows/verify.yml/badge.svg)](https://github.com/HarukiExplorer/PicoTane-Games/actions/workflows/verify.yml)

![PicoTane home page with the game idea editor and a gallery of playable games](docs/home.webp)

## Quick start

**You can try the full workflow locally without an API key.** The default mode picks a template that matches your idea. You can create, revise, approve, and publish games on your computer without calling an AI service or writing to GitHub.

You'll need Node.js 24.14 or later, Git 2.38 or later, and Chrome or another Chromium-based browser. CI runs on Node.js 24.

```sh
git clone https://github.com/HarukiExplorer/PicoTane.git
cd PicoTane
npm ci --ignore-scripts
npm run dev
```

Open [PicoTane on port 5173](http://127.0.0.1:5173/). On first launch, PicoTane creates a separate local Git repository and imports `main` from [PicoTane-Games](https://github.com/HarukiExplorer/PicoTane-Games). If you already have a clone at `./PicoTane-Games`, PicoTane uses its local `main` branch instead.

### Make your first game

The interface is in Japanese. The steps below include the labels you'll see on screen.

1. Enter `An astronaut collects stars in space. Call it "Star Hunt".` and select **Create game** (`ゲームをつくる`).
2. Select **Play** (`プレイする`). To try the game without edit access, select **Copy playtest link** (`試遊リンクをコピー`) and open the link in another browser on the same computer.
3. Enter `Make it slower and change the colors to blue.` and select **Revise and playtest** (`修正して試遊`), then **Start revision** (`修正を開始`). Use the version menu to compare the two commits.
4. Return to the latest version. Select **Approve and publish** (`承認して公開`), then **Publish locally** (`ローカルで公開する`). PicoTane merges the game into your local `main` branch and adds it to the gallery.
5. To see the project history, open **My games** (`マイゲーム`) in the same browser you used to create the game.

Use the profile icon in the upper right to change your display name before creating a game. Templates recognize genre, difficulty, and a few color preferences. Put a title in double quotes to name your game.

### Add music and sound effects

Open [the local sound sampler](http://127.0.0.1:5173/#sound) or select the headphones next to the idea field. Compare six stereo arrangements and eight effects per arrangement. Try **Jump** (`ジャンプ`) on headphones and toggle **Spatial audio** (`空間オーディオ`) to hear the difference. You can add the selected style to your idea without submitting a build.

Try `A jelly puzzle with bell music and sound effects` or `ゼリーをつなぐパズル。ベルのBGMと効果音をつけて`. Open **Audio settings** (`音量調整`, the sliders under the game) before pressing Play. Select **Preview music** (`BGMを試聴`) or an effect to hear it. Music and effects have separate volume controls.

Templates use a score that matches the selected style or game. In AI mode, the same model response contains the game's code, original score and named effects. Revisions include the previous score. This uses additional text tokens in the existing request, with no separate audio service or key. The browser synthesizes sound locally from the optional `audio` field in `game.json`. Old games can still use `api.sound`. For a game without a score, select an optional arrangement under `サウンドアレンジ` to try music and new effects during the current session. Reopening the game restores its original audio.

Run `npm run audio:preview` to export the example loop, effects and a short mix to `.tmp/audio/`. `styles.wav` switches styles every six seconds and `effects.wav` plays one spatial cue every two seconds. Rendering spatial effects uses Chromium offline. Pass a local game file with `npm run audio:preview -- path/to/game.json` to render that game's score without running its JavaScript. See the [audio format, playback and checks](docs/audio.md) (in Japanese).

## Choose a mode

| Command                 | Port | How the game is built            | Where changes go     |
| ----------------------- | ---- | -------------------------------- | -------------------- |
| `npm run dev`           | 5173 | Local templates                  | Local Git repository |
| `npm run dev:ai`        | 5175 | OpenAI API from the local server | Local Git repository |
| `npm run dev:github`    | 5174 | Templates in GitHub Actions      | Public pull request  |
| `npm run dev:github-ai` | 5174 | OpenAI API from GitHub Actions   | Public pull request  |

Both GitHub modes use port 5174. Stop the current server before switching between them.

### Use AI

- To build a game **locally**, copy [`.env.example`](.env.example) to `.env.local`, set `OPENAI_API_KEY`, and run `npm run dev:ai`.
- To build a game **in GitHub Actions**, [connect to GitHub](#connect-to-github), add `OPENAI_API_KEY` to the [Actions secrets for PicoTane-Games](https://github.com/HarukiExplorer/PicoTane-Games/settings/secrets/actions), and run `npm run dev:github-ai` from the platform repository.

PicoTane uses [GPT-6.3 Astra](https://developers.openai.com/api/docs/models/gpt-6.3-astra) (`gpt-6.3-astra`) for new AI games and revisions. Leave `OPENAI_MODEL` unset or blank to use this default. To select another model that supports [Structured Outputs in the Responses API](https://developers.openai.com/api/docs/guides/structured-outputs?api-mode=responses), set `OPENAI_MODEL` in `.env.local` for local AI or in the [PicoTane-Games Actions variables](https://github.com/HarukiExplorer/PicoTane-Games/settings/variables/actions) for GitHub builds.

AI mode sends your prompt and, for revisions, the previous title, source code and score to the model. API charges may apply, including on retries. Check the model and token counts in the Actions run summary. If generation fails, PicoTane lets you retry explicitly. It never switches models or substitutes a template automatically.

### Connect to GitHub

Run `gh auth login` with a GitHub account that can run workflows in `PicoTane-Games`. Alternatively, set `GAMES_DISPATCH_TOKEN` in `.env.local` to a fine-grained personal access token scoped to that repository. Grant read and write access to **Actions** and read access to **Contents** and **Pull requests**.

```sh
npm run github:check
npm run dev:github
```

`npm run github:check` builds a template game with music and effects, validates the audio and playtests the game in a browser on GitHub Actions. The run appears in the Actions history. It uses no AI and creates no branch or pull request. `npm run dev:github` starts [PicoTane on port 5174](http://127.0.0.1:5174/).

**Confirming a submission in either GitHub mode creates or updates a public pull request.** GitHub Actions receives your prompt. Your display name, game code, metadata, and cover image are public. Keep personal information and secrets out of your prompt.

Each pull request includes a playtest link pinned to a specific commit. Once the code owner approves the game and the required checks pass, merging the pull request into `main` makes the game available in the gallery. See the [GitHub Actions integration guide](docs/github.md) (in Japanese) for details.

### Find and save playtests

Open the [Playtest room](http://127.0.0.1:5174/previews) (`試遊室`) in either GitHub mode. **Under review** (`レビュー中`) shows open, non-draft game pull requests from PicoTane-Games, newest updates first. Select a cover to open that exact commit. You can try a game in another browser without the creator's editing key. The game program loads only after you press Play.

Select **Save this version** (`この版を保存`) on a preview to bookmark its project ID and commit in this browser. Reopen it from **Saved versions** (`保存した版`), even after the creator submits edits. Bookmarks need access to the original repository. Local mode shows only your saved local previews in the room and never lists other people's local projects. Removing a bookmark leaves the game intact. New playtest high scores are separate for each commit and do not affect the public game's score or recently played order.

## Repositories and review

| Repository                                                         | Contents                                                                                         |
| ------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------ |
| [PicoTane](https://github.com/HarukiExplorer/PicoTane)             | Web app, API, game generator, browser player, tests, and Cloudflare Workers configuration        |
| [PicoTane-Games](https://github.com/HarukiExplorer/PicoTane-Games) | Games, development branches, generation workflow, pull requests, reviews, and published versions |

Both repositories block force pushes and deletion of `main`. Changes require a pull request and a passing `verify` check. Changes under `games/` also require approval from the [code owner](https://github.com/HarukiExplorer/PicoTane-Games/blob/main/.github/CODEOWNERS). Dependabot checks for updates weekly.

## Run the tests

```sh
npm run verify
npm run format:check
```

These commands check types, build the app, run unit and browser tests, and check formatting. The browser tests use a separate Git repository under `.tmp/` to keep your local games intact. They simulate GitHub responses to test cancellation, pull request creation and updates, earlier previews, and gallery updates after a merge. They never open a real pull request or call an external AI service.

If Playwright cannot find a browser, run `npx playwright install chromium` or set `PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH` to the path of an installed browser executable.

To playtest the full library, clone the games repository into the platform directory if you haven't already, then run `npm run games:check`.

```sh
git clone https://github.com/HarukiExplorer/PicoTane-Games.git
npm run games:check
```

## Storage and access

- PicoTane stores local game branches and review history in `.local/offline/library.git`. Inspect them with `git --git-dir=.local/offline/library.git log --oneline --graph --all`.
- The local server saves build requests under `.local/`. Your browser stores your editing key, project list, favorites, and high scores. If you clear site data, PicoTane cannot restore your editing key or project list.
- The development server listens only on the loopback interface. Changing the host or port switches to a separate browser storage area.
- Each game runs in a dedicated Web Worker inside a sandboxed frame. See the [game API](docs/game-api.md) (in Japanese).

## Cloudflare

The default [Workers configuration](wrangler.jsonc) allows visitors to play published games only. Run `npm run build` followed by `npm run deploy:check` to check the bundle without deploying it. Merging a pull request does not trigger a Cloudflare deployment.

[Background artwork](docs/artwork.md) · [Game cover artwork](https://github.com/HarukiExplorer/PicoTane-Games/blob/main/ARTWORK.md)
