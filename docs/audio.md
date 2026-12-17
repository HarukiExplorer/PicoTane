# PicoTane の音の生成と再生

ゲームのアイデアに「夕暮れの空を飛ぶゲーム。ゆったりしたベルのBGMと、星を拾うと音が上がる効果音」と書くと、AIがゲームの動きと音を一緒に設計します。試遊画面のスライダーのアイコンから「音量調整」を開くと、プレイ前に「BGMを試聴」や各効果音を選べます。

## アイデアから公開まで

1. **作曲**　ローカルのAIモードとGitHub Actionsは、既定で [GPT-6.3 Astra](https://developers.openai.com/api/docs/models/gpt-6.3-astra) を使います。[生成処理](../scripts/develop.ts)が1回の[構造化出力](https://developers.openai.com/api/docs/guides/structured-outputs)でゲームの関数、紹介文、楽譜、効果音を受け取ります。音の指定と楽譜の分だけトークンを使います。音声用のAPIキーは不要です。
2. **検査**　[形式の検査](../shared/audio.ts)を通った楽譜を[共通のシンセサイザー](../shared/synth.ts)で波形に変換します。波形の検査とブラウザでの試遊が成功したら、楽譜を含む `game.json`、`game.js`、`cover.webp` の3ファイルを保存します。
3. **試聴と試遊**　試遊URLのコミットから楽譜を読みます。試聴にはゲームのコードが不要です。「プレイする」を押すと、その版のコードを取得し、プレイ開始に合わせて曲が始まります。
4. **修正と公開**　「音楽はそのまま、取得音だけ短く」などと依頼できます。修正時には対象コミットのタイトル、コード、楽譜をモデルに渡します。差分と試遊で意図どおりか確認してください。GitHubでは同じPRに修正を追加し、試遊リンク、BGMのテンポ、効果音の数を更新します。必須チェックとコード所有者の承認を経てマージされた作品が一覧に載ります。過去の試遊URLはその版の楽譜を使い続けます。

`npm run dev` のテンプレートモードでは、`BGM` や `効果音` という指定に応じて[サンプルの楽譜](../scripts/audio-plan.ts)を使います。「チップ」「フルート」「ゆっくり」「BGMなし」などを試せます。自由な作曲には `npm run dev:ai` または `npm run dev:github-ai` を使います。鍵と提出先は[モード一覧](../README.md#choose-a-mode)で確認できます。

## 楽譜の形式

次の例を `game.json` の `audio` に入れると、2小節の曲と4つの効果音になります。

```json
{
  "version": 1,
  "bgm": {
    "bpm": 108,
    "voice": "bell",
    "chords": "Dm C",
    "melody": "D5 - F5 A5 . F5 E5 - C5 E5 G5 - A5 . G5 E5",
    "beat": "k.h.s.h.k.h.s.h."
  },
  "sfx": [
    { "name": "collect", "voice": "bell", "notes": "D5 F5 A5", "stepMs": 55 },
    { "name": "hit", "voice": "noise", "notes": "D3 A2", "stepMs": 64 },
    { "name": "win", "voice": "pluck", "notes": "D5 F5 A5 D6", "stepMs": 110 },
    { "name": "lose", "voice": "flute", "notes": "A4 F4 E4 D4", "stepMs": 145 }
  ]
}
```

| 項目             | 規則                                                                                                                                        |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| `version`        | 整数の `1`。楽譜がない既存の作品では `audio` 全体を省略できます。                                                                           |
| `bgm`            | 4拍子で最大8小節、最長30秒。BGMを付けない場合は `null`。                                                                                    |
| `bpm` と `voice` | テンポは64〜180の整数。主旋律は `bell`、`pluck`、`flute`、`chip` から選びます。                                                             |
| `chords`         | 1〜8個。1コードが1小節です。大文字のA〜Gに、必要に応じてシャープ `#` またはフラット `b` と短調の `m` を付けます。                           |
| `melody`         | 1〜64個。1個が8分音符です。音名とオクターブ2〜6を組み合わせます。例は `C4`、`F#5`、`Bb3`。休符は `.`、前の音を伸ばすときは `-` です。       |
| `beat`           | 1小節を16分割した16文字を繰り返します。`k` がキック、`s` がスネア、`h` がハイハット、`.` が休符です。                                       |
| `sfx`            | 0〜8種類。名前は重複不可。音色は主旋律の4種類に `noise` を加えた5種類。音名 `notes` は1〜6個、発音間隔 `stepMs` は30〜150ミリ秒の整数です。 |

コードと音符は半角スペース1つで区切ります。コード数と主旋律に必要な小節数のうち長い方がループの長さです。短いパートは繰り返します。伴奏、ベース、ドラムを重ね、最後の小節からはみ出す余韻は先頭に重ねます。無音の作品には `{"version":1,"bgm":null,"sfx":[]}` を指定し、ゲーム側でも発音を省きます。

### ゲームから鳴らす

```js
if (collected) {
  api.score(++points)
  api.sfx('collect')
}
if (points >= goal) api.end(true)
```

`api.sfx` は `action`、`jump`、`collect`、`hit`、`shoot`、`bounce` のうち、楽譜に定義した名前を使います。動作が起きた瞬間に1回呼びます。終了時はプレイヤーが `api.end(true)` で `win`、`api.end(false)` で `lose` を再生します。従来の `api.sound(660, 0.08)` も使えます。[ゲームAPI](game-api.md)に描画と入力の例があります。

## 再生と負荷の制御

- プレイヤーは利用者の操作後に Web Audio を準備します。音の合成専用の [Worker](../src/sound.worker.ts) が24 kHz、モノラルの波形を一度作り、同じ画面での試聴、プレイ、再スタートに再利用します。合成に外部の音源や通信は不要です。
- [ゲーム用Worker](../public/runner.html) は別のサンドボックス内で動きます。プレイヤーに届く音の指示は短い名前または数値の組だけです。ゲームからオーディオの接続やURLを指定することはできません。
- [ミキサー](../src/audio.ts) はBGMと効果音の音量を別々に保存します。初期値は55%と90%です。ゲームからは1フレーム最大4件、同時に最大4音を受け付けます。連続発音の枠は毎秒16件ずつ回復します。
- BGMは [AudioBufferSourceNode のループ](https://developer.mozilla.org/en-US/docs/Web/API/AudioBufferSourceNode/loop)を使います。一時停止では [AudioContext を停止](https://developer.mozilla.org/en-US/docs/Web/API/AudioContext/suspend)して再開位置を保ちます。終了時はループを止め、画面を離れると再生資源を解放します。

## 検証方法

```sh
npm run audio:preview
npm run audio:preview -- path/to/game.json
npm run verify
```

1行目はサンプル用、2行目はローカルの作品用です。出力先は `.tmp/audio/` です。`bgm.wav` はループ本体、各効果音は名前別のWAV、`preview.wav` は効果音を順に重ねた試聴用ミックスです。生成されたファイルは端末内で確認できます。ゲームリポジトリには楽譜だけを含めます。

- [波形検査](../scripts/audio-check.ts)は有限値、長さ、音量を確認します。各音のピークは0.4以下、実効値は0.001以上、効果音は最長1.2秒、BGMの先頭と末尾のサンプル値の差は0.15以下です。
- [自動試遊](../scripts/playtest.ts)では実際に通った操作で未定義の効果音を検出すると提出を止めます。試遊で通らない分岐、音楽の雰囲気、繰り返しの聴き心地、操作音のタイミングは公開前に人が確かめます。
- `npm run github:check` は実際のActionsで音付きテンプレートを検査し、提出をスキップします。AI呼び出しとゲームPRの作成はありません。
- `game.json` はUTF-8で最大4 KiBです。許可する項目と値は [PicoTane](../shared/audio.ts) と [PicoTane-Games](https://github.com/HarukiExplorer/PicoTane-Games/blob/main/.github/audio.ts) で同じです。互換性を保つ拡張時は、先にゲーム側の受け入れ検査を更新し、本体の生成処理を更新します。両方をチェックアウトしている場合は `git diff --no-index shared/audio.ts PicoTane-Games/.github/audio.ts` で照合できます。
