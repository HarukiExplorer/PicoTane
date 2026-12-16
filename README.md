# PicoTane

アイデアをひとこと入力するだけで、AIがゲームを開発。ブラウザで試遊し、レビューを経てみんなに公開できるゲーム制作プラットフォームです。

[![Platform CI](https://github.com/HarukiExplorer/PicoTane/actions/workflows/verify.yml/badge.svg)](https://github.com/HarukiExplorer/PicoTane/actions/workflows/verify.yml)
[![Game library CI](https://github.com/HarukiExplorer/PicoTane-Games/actions/workflows/verify.yml/badge.svg)](https://github.com/HarukiExplorer/PicoTane-Games/actions/workflows/verify.yml)

![PicoTaneのホーム画面](docs/home.webp)

## ローカルで遊ぶ

Node.js 24.14 以降、Git 2.38 以降、Chrome または Chromium ベースのブラウザを使います。CI は Node.js 24 で確認します。

```sh
git clone https://github.com/HarukiExplorer/PicoTane.git
cd PicoTane
npm ci --ignore-scripts
npm run dev
```

[http://127.0.0.1:5173/](http://127.0.0.1:5173/) を開きます。初回は [PicoTane-Games](https://github.com/HarukiExplorer/PicoTane-Games) の `main` を専用のローカルGitに取り込みます。本体直下に `PicoTane-Games` のクローンがある場合、そのローカルの `main` を初期データに使います。

**標準の起動にはAPIキーが不要です。** アイデアに合うテンプレートを使って試作し、作品の作成・修正・承認・公開までをこのPCだけで確認できます。外部AIの利用やGitHubへの書き込みはありません。

### 3分で試す

1. 「宇宙飛行士が星を集めるゲーム」と入力し、「ゲームをつくる」を押します。
2. 試遊版で「プレイする」を押します。リンクをコピーして、同じPCの別ブラウザで開くと、編集権限を渡さずに試せます。
3. 「もっとゆっくりにして、背景を青く」と入力し、「修正して試遊」を押します。版のメニューで変更前のコミットと比べられます。
4. 最新版で「承認して公開」を選ぶとローカルの `main` にマージされ、ゲーム広場に作品が並びます。
5. 作成したブラウザの「マイゲーム」で制作履歴を確認できます。

試作時の名前を変えるには、右上のアイコンからプロフィールを編集します。テンプレートはジャンル、難易度、一部の色、かぎかっこで指定したタイトルに対応します。

## 起動モード

| コマンド                | URLのポート | 制作方法                         | 保存先             |
| ----------------------- | ----------- | -------------------------------- | ------------------ |
| `npm run dev`           | 5173        | テンプレート                     | 専用ローカルGit    |
| `npm run dev:ai`        | 5175        | OpenAI API                       | 専用ローカルGit    |
| `npm run dev:github`    | 5174        | GitHub Actionsでテンプレート試作 | 公開リポジトリのPR |
| `npm run dev:github-ai` | 5174        | GitHub ActionsでAIが実装         | 公開リポジトリのPR |

### AIを使う

- **手元で実行する場合** は `.env.example` を `.env.local` にコピーし、`OPENAI_API_KEY` を設定して `npm run dev:ai` を使います。
- **Actionsで実行する場合** はゲーム側の [Actions Secrets](https://github.com/HarukiExplorer/PicoTane-Games/settings/secrets/actions) に `OPENAI_API_KEY` を設定し、本体で `npm run dev:github-ai` を使います。
- 標準モデルは [GPT-5.4 mini](https://developers.openai.com/api/docs/models/gpt-5.4-mini) です。`OPENAI_MODEL` で [Responses APIの構造化出力](https://developers.openai.com/api/docs/guides/structured-outputs?api-mode=responses) に対応するモデルに変更できます。AIモードでは入力と修正元のコードをモデルへ送信し、API利用料金が発生する場合があります。失敗した場合は理由を表示し、再試行できます。

### GitHubに接続する

GitHub CLI の `gh auth login` で、対象リポジトリのワークフローを実行できるアカウントにログインします。代わりに `.env.local` の `GAMES_DISPATCH_TOKEN` へ、ゲームリポジトリだけを対象にしたFine-grained tokenを設定できます。必要な権限は Actions の読み書き、Contents と Pull requests の読み取りです。

```sh
npm run github:check
npm run dev:github
```

`github:check` はテンプレート制作と試遊テストを実際のActionsで実行します。ブランチやPRの作成、AIの利用は行いません。実行履歴はGitHubに残ります。

**GitHubモードで画面から制作を確定すると公開PRが作られます。** 入力はActionsに送信され、作者名、プログラム、ゲーム情報、表紙は公開されます。個人情報や機密情報は入力しないでください。GitHubで承認と必須CIがそろい、`main` に入った作品が公開対象です。連携先や権限の詳細は [Actions連携](docs/github.md) を参照してください。

## リポジトリの分担

| 場所                                                               | 管理するもの                                                     |
| ------------------------------------------------------------------ | ---------------------------------------------------------------- |
| [PicoTane](https://github.com/HarukiExplorer/PicoTane)             | Web UI、API、生成処理、試遊環境、テスト、Cloudflare Workers設定  |
| [PicoTane-Games](https://github.com/HarukiExplorer/PicoTane-Games) | 作品、開発ブランチ、生成ワークフローの起動、PR、レビュー、公開版 |

本体のCIはフォーマット、型、ビルド、単体テスト、ブラウザ操作を検査します。両リポジトリとも `main` の強制更新・削除を禁止し、PRと `verify` を必須にしています。ゲームの変更には [コード所有者](https://github.com/HarukiExplorer/PicoTane-Games/blob/main/.github/CODEOWNERS) の承認も必要です。Dependabotで依存関係を毎週確認します。

## テスト

```sh
npm run verify
npm run format:check
```

テストでは `.tmp/` に別のGitを作成します。通常の起動で作った作品は変更しません。GitHub連携のブラウザテストでは、GitHubの応答をローカルで再現し、送信の取り消し、PR作成と更新、旧版の試遊、マージ後の一覧反映を確認します。実際のPRや外部AIは使いません。

自動試遊でブラウザが見つからない場合は `npx playwright install chromium` を実行するか、`PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH` にインストール済みの実行ファイルを指定します。

ゲーム一式を検証するには、あらかじめ `PicoTane-Games` を本体直下にクローンし、`npm run games:check` を実行します。

## 保存場所と公開範囲

- ローカルの開発ブランチと承認履歴は `.local/offline/library.git` にあります。`git --git-dir=.local/offline/library.git log --oneline --graph --all` で確認できます。
- 制作依頼は `.local/`、編集用の鍵と作品の一覧、お気に入り、自己ベストはブラウザに保存します。制作したブラウザのサイトデータを消すと、編集権限や履歴は復元できません。
- ローカルサーバーはループバック専用です。URLのホストやポートが変わるとブラウザの保存領域も変わります。
- ゲームは専用のWeb Worker内で動作します。詳細は [ゲームAPI](docs/game-api.md) を参照してください。
- Cloudflare向けの設定は [wrangler.jsonc](wrangler.jsonc) にあります。初期設定はプレイ専用です。`npm run build` の後に `npm run deploy:check` でデプロイせずにバンドルを確認できます。GitHubのマージでCloudflareへのデプロイは実行されません。

[背景の制作記録](docs/artwork.md) · [表紙の制作記録](https://github.com/HarukiExplorer/PicoTane-Games/blob/main/ARTWORK.md)
