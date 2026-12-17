# WebアプリとGitHub Actionsの連携

ブラウザにはリポジトリのトークンを渡しません。Web APIは外向きのGitHub API呼び出しだけで依頼の送信と結果の取得を行います。ローカルPCを外部に公開したり、コールバック用のトンネルを開いたりする必要はありません。

```mermaid
sequenceDiagram
    actor Author as 制作者
    participant Web as PicoTane API
    participant Job as GitHub Actions
    participant Games as PicoTane-Games
    actor Reviewer as レビュアー
    Author->>Web: アイデアと作者情報
    Web->>Job: workflow_dispatch (main, 依頼ID)
    Job-->>Web: 実行ID
    Job->>Job: 実装・形式検査・ブラウザで試遊
    Job->>Games: games/作品IDにコミット
    Job->>Games: 試遊リンク付きPRを作成または更新
    Web->>Job: 実行IDで進捗を照会
    Web->>Games: PRとコミットを照合
    Web-->>Author: SHA固定の試遊URL
    Reviewer->>Web: 同じコミットを試遊
    Reviewer->>Games: レビューと承認
    Games->>Games: 必須チェック後にmainへマージ
    Web->>Games: mainのカタログを再取得
```

## 連携の境界

- [generate.yml](https://github.com/HarukiExplorer/PicoTane-Games/blob/main/.github/workflows/generate.yml) はゲーム側の `main` で実行します。ブラウザが送るのはアイデア、作者、作品IDです。API側で実行先、ワークフロー、ブランチ、生成方式を決定します。
- Web側は [workflow_dispatchの応答](https://docs.github.com/en/rest/actions/workflows#create-a-workflow-dispatch-event) に含まれる実行IDを保存します。`2026-03-10` のGitHub REST APIを使用し、実行ID、ワークフローのパス、イベント、`main`、依頼IDを確認します。GitHubがキュー投入直後に仮の実行名 `Make a game` を返した場合は、依頼IDを照合できるまで次の確認を待ちます。
- `develop` ジョブは読み取り専用です。本体の `main` を取得し、AIまたはテンプレートで単一のゲーム関数とメタデータを生成します。ヘッドレスブラウザで起動と入力を確認し、描画から表紙を作成します。モデルのキーは生成ステップにだけ渡します。
- `submit` ジョブは別のランナーで、生成時と同じ本体のコミットを使用します。3ファイルを再検査してGitのオブジェクトAPIで保存します。生成コードをこのジョブで実行しません。既存ブランチの強制更新はしません。
- `/preview/<作品ID>/<コミットSHA>` はゲーム側の対象PRに属するコミットだけを読み込みます。修正は同じPRに追加し、過去の試遊URLも利用できます。古いコミットへの承認は新しいコミットには引き継ぎません。
- ゲーム広場は `main` のコミットからメタデータを取得します。一覧のキャッシュ期間は最大60秒です。試遊版と公開版は同じサンドボックスで動きます。作品がマージされてもプラットフォームの再ビルドは不要です。

## 権限と運用

| 設定場所                    | 設定項目                                 | 用途                                                   |
| --------------------------- | ---------------------------------------- | ------------------------------------------------------ |
| ローカルの本体              | GitHub CLI または `GAMES_DISPATCH_TOKEN` | 依頼の送信、実行・PR・公開版の読み取り                 |
| ゲーム側のActions Secrets   | `OPENAI_API_KEY`                         | AIモードのみ                                           |
| ゲーム側のActions Variables | `OPENAI_MODEL`                           | 新規・修正ともに既定は `gpt-6.3-astra`。変更時のみ指定 |
| ゲーム側のActions Variables | `PICOTANE_URL`                           | 将来の公開先。未設定時は `http://127.0.0.1:5174`       |
| ゲーム側のActions           | 標準の `GITHUB_TOKEN`                    | ジョブ中のブランチとPR作成、検証ワークフローの起動     |

GitHub Actionsのデフォルト権限は読み取りです。ゲーム用リポジトリの [Actions設定](https://github.com/HarukiExplorer/PicoTane-Games/settings/actions) で、GitHub ActionsによるPRの作成を許可します。GitHubの設定上は作成と承認が同じスイッチですが、このワークフローはレビューを投稿しません。ゲームには人間のコード所有者の承認が必要です。

`GITHUB_TOKEN` によるPRの作成では、通常の [pull_requestトリガー](https://docs.github.com/en/actions/how-tos/write-workflows/choose-when-workflows-run/trigger-a-workflow) が承認待ちになる場合があります。提出時に `verify.yml` をゲームブランチに対して明示的に実行します。PRの検査が別途実行許可を求めた場合は、対象がゲームの3ファイルだけであることと検査コードを確認してから、GitHubで「Approve workflows to run」を選びます。この操作はCIの実行を許可するだけです。ゲームの承認は別に行います。

自動マージは、コード所有者レビュー、古い承認の取り消し、必須チェックの設定とPRの最新コミットを確認した上でGitHubに依頼します。`reviewDecision` が `null` でも、GitHubでマージがブロックされ、所有者に `asCodeOwner` のレビュー依頼が出ていることを確認できれば、承認後の自動マージを予約できます。設定を確認できなかったときはPRを残します。GitHubのChecksとレビュー状態を確認して手動でマージできます。

## 連携を確認する

- `npm run verify` でWebアプリとPR作成処理を通して検査します。GitHubのAPIと配信ファイルへのリクエストはテスト内で処理します。テスト用のゲームを公開する必要はありません。
- `npm run github:check` はWebアプリと同じ依頼送信・実行照合処理で、実際のゲーム用Actionsを起動します。BGMと効果音を含むテンプレートの制作、[音の検査](audio.md)と試遊が成功し、提出ジョブがスキップされたことを確認します。標準出力のリンクからログを開けます。
- 修正を保存した直後にPRが旧コミットを返す場合は、同じPRを読み直します。最新のコミット、リポジトリ、ブランチが一致しなければ処理を止めます。
- 制作と試遊が完了し、提出だけが失敗した場合は、元の成果物が有効な間、作成したブラウザで「保存だけを再試行」を選べます。サーバーが依頼ID、実行ID、各ジョブの結果、成果物を再確認し、[GitHubのジョブ再実行API](https://docs.github.com/en/rest/actions/workflow-runs#re-run-a-job-from-a-workflow-run)で `submit` だけを再実行します。同じ依頼IDのコミットは再利用します。AIの再呼び出しはありません。
- 管理者がGitHub Actionsで `submit` を再実行した場合も、元の画面で「制作状況を再確認」を選ぶと同じ実行の結果を取得できます。生成からの再試行には追加の料金が発生する場合があります。

## 運用上の制約

- アイデアをパスやシェルコマンドに展開しません。Actionsの入力は公開情報として扱い、秘密情報を含めないでください。依頼者のブラウザ用の編集キーはGitHubへ送りません。
- AI生成や修正を行うと、APIが返したモデルIDと入力・出力トークン数をActionsの実行概要と `Develop` ログに記録します。キャッシュ分は入力の内数です。未完了の応答でも利用量が返れば記録します。料金を見積もる際は、初回と各修正の実行を合算し、[使用モデルの料金](https://developers.openai.com/api/docs/pricing)を適用してください。
- 外部AIが失敗した場合は試作テンプレートに切り替えずに失敗とします。実際の請求額はモデル提供元で確認してください。
- 試作版のゲームはプレイヤーのDOMに直接読み込まず、サンドボックス内で実行します。自動テストは内容の適切さや面白さを保証しないため、公開前に人間が試遊します。
- GitHubの処理時間、API制限、Actionsのキューによって待ち時間は変わります。アプリで実行ページとPRを開けます。
- 公開環境の生成機能は初期状態でオフです。実運用ではアクセス制限や利用上限を確認し、必要に応じてBot対策や費用上限を加えてください。
