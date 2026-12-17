# PicoTane の音の生成と再生

ゲームのアイデアに「夕暮れの空を飛ぶゲーム。ゆったりしたベルのBGMと、星を拾うと音が上がる効果音」と書くと、AIがゲームの動きと音を一緒に設計します。試遊画面のスライダーのアイコンから「音量調整」を開くと、プレイ前に「BGMを試聴」や各効果音を選べます。

## アイデアから公開まで

1. **作曲**　ローカルのAIモードとGitHub Actionsは、既定で [GPT-6.3 Astra](https://developers.openai.com/api/docs/models/gpt-6.3-astra) を使います。[生成処理](../scripts/develop.ts)が1回の[構造化出力](https://developers.openai.com/api/docs/guides/structured-outputs)でゲームの関数、紹介文、楽譜、効果音を受け取ります。音の指定と楽譜の分だけトークンを使います。音声用のAPIキーは不要です。
2. **検査**　[形式の検査](../shared/audio.ts)を通った楽譜を[共通のシンセサイザー](../shared/synth.ts)で波形に変換します。波形の検査とブラウザでの試遊が成功したら、楽譜を含む `game.json`、`game.js`、`cover.webp` の3ファイルを保存します。
3. **試聴と試遊**　試遊URLのコミットから楽譜を読みます。試聴にはゲームのコードが不要です。「プレイする」を押すと、その版のコードを取得し、プレイ開始に合わせて曲が始まります。
4. **修正と公開**　「音楽はそのまま、取得音だけ短く」などと依頼できます。修正時には対象コミットのタイトル、コード、楽譜をモデルに渡します。差分と試遊で意図どおりか確認してください。GitHubでは同じPRに修正を追加し、試遊リンク、BGMのテンポ、効果音の数を更新します。必須チェックとコード所有者の承認を経てマージされた作品が一覧に載ります。過去の試遊URLはその版の楽譜を使い続けます。

`npm run dev` のテンプレートモードでは、`BGM` や `効果音` という指定に応じて[サンプルの楽譜](../scripts/audio-plan.ts)を使います。「チップ」「フルート」「ゆっくり」「BGMなし」などを試せます。自由な作曲には `npm run dev:ai` または `npm run dev:github-ai` を使います。鍵と提出先は[モード一覧](../README.md#choose-a-mode)で確認できます。

## 曲調と空間オーディオを選ぶ

[ローカルの試聴画面](http://127.0.0.1:5173/#sound)またはホームのヘッドホンボタンから「サウンドを試す」を開きます。曲を選ぶとBGMが流れ、効果音を自由に重ねられます。「アイデアに追加」は入力欄に希望を書き足します。この段階ではAIへの依頼もGitHubへの提出もありません。AIモードでは選択した曲調を参考に新しく作曲します。

| 曲調           | 音の特徴                               | 取得時の音           |
| -------------- | -------------------------------------- | -------------------- |
| アンビエント   | 打楽器を省いた長い和音とガラスの響き   | きらめきが周囲を旋回 |
| シンセウェーブ | 脈打つ低音とシンセの分散和音           | レーザーが横切る     |
| ボサノバ       | 裏拍のギターと木琴                     | 木琴が上昇           |
| オーケストラ   | 弦を重ねた和音と低い打楽器             | ガラス音が上昇       |
| 8ビット        | 短い矩形波と速い分散和音               | 電子音が横切る       |
| アクア         | エレクトリックピアノと水滴のような伴奏 | 泡が上昇             |

[6つの楽譜](../shared/scores.ts)にはそれぞれ8個の異なる効果音があります。曲は左右で伴奏と反響を分け、キックと低音は中央に置きます。曲調を切り替えると楽器、旋律、コード、テンポ、打楽器と効果音が入れ替わります。ゲーム中に同じ操作を繰り返すときは、発音ごとに再生速度を数%変えます。

ヘッドホンで「ジャンプ」を選ぶと、左後方から頭上を抜けて右側へ移る音を試せます。「空間オーディオ」をオフにすると、効果音は残響なしで中央から鳴ります。BGMのステレオは維持します。新しい効果音は [Web Audio の HRTF](https://developer.mozilla.org/en-US/docs/Web/API/PannerNode/panningModel) で音源の方向と距離を表し、[畳み込み](https://developer.mozilla.org/en-US/docs/Web/API/ConvolverNode)で部屋の初期反射と余韻を加えます。[音源の軌跡](../shared/spatial.ts)は本体が決めます。出力は2チャンネルで、Dolby Atmosの符号化や機器の頭部追跡には対応していません。方向の感じ方はヘッドホンや個人によって異なります。

楽譜がない既存作品では「音量調整」の「サウンドアレンジ」から一時的に曲調を選べます。従来の発音をイベントに対応付けて、選んだBGMと効果音を再生します。「作品の音（標準）」を選択するか、画面を開き直すと元に戻ります。作品のファイルや承認履歴は変わりません。

## 楽譜の形式

次の例を `game.json` の `audio` に入れると、2小節の曲と5つの効果音になります。

```json
{
  "version": 2,
  "bgm": {
    "style": "aquatic",
    "bpm": 108,
    "voice": "keys",
    "chords": "Dm C",
    "melody": "D5 - F5 A5 . F5 E5 - C5 E5 G5 - A5 . G5 E5",
    "beat": "k.h.s.h.k.h.s.h."
  },
  "sfx": [
    { "name": "collect", "voice": "bubble", "notes": "D5 F5 A5", "stepMs": 75, "motion": "rise" },
    { "name": "jump", "voice": "whoosh", "notes": "D4", "stepMs": 145, "motion": "pass" },
    { "name": "hit", "voice": "impact", "notes": "D3", "stepMs": 64, "motion": "approach" },
    { "name": "win", "voice": "shimmer", "notes": "D5 F5 A5 D6", "stepMs": 120, "motion": "orbit" },
    { "name": "lose", "voice": "rumble", "notes": "A2 D2", "stepMs": 135, "motion": "recede" }
  ]
}
```

| 項目             | 規則                                                                                                                                                                                                                    |
| ---------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `version`        | 新しい楽譜は整数の `2`。従来の `1` は `style` と `motion` を含まないモノラル形式で引き続き再生できます。楽譜のない作品は `audio` を省略できます。                                                                       |
| `bgm`            | 4拍子で最大8小節、最長30秒。BGMを付けない場合は `null`。                                                                                                                                                                |
| `style`          | `ambient`、`synthwave`、`bossa`、`orchestral`、`arcade`、`aquatic` から選びます。                                                                                                                                       |
| `bpm` と `voice` | テンポは64〜180の整数。主旋律は `bell`、`pluck`、`flute`、`chip`、`keys`、`glass`、`strings`、`marimba`、`saw`、`square` の10種類です。                                                                                 |
| `chords`         | 1〜8個。1コードが1小節です。大文字のA〜Gに、必要に応じてシャープ `#` またはフラット `b` と短調の `m` を付けます。                                                                                                       |
| `melody`         | 1〜64個。1個が8分音符です。音名とオクターブ2〜6を組み合わせます。例は `C4`、`F#5`、`Bb3`。休符は `.`、前の音を伸ばすときは `-` です。                                                                                   |
| `beat`           | 1小節を16分割した16文字を繰り返します。`k` がキック、`s` がスネア、`h` がハイハット、`.` が休符です。                                                                                                                   |
| `sfx`            | 0〜8種類。名前は重複不可。主旋律の10音色に加え、`noise`、`bubble`、`impact`、`whoosh`、`laser`、`shimmer`、`spring`、`rumble`、`click` を使えます。音名 `notes` は1〜6個、発音間隔 `stepMs` は30〜150ミリ秒の整数です。 |
| `motion`         | `focus` は発生位置、`sweep` は横切り、`rise` は上昇、`fall` は下降、`orbit` は旋回、`approach` は接近、`pass` は頭上通過、`recede` は遠ざかる動きです。                                                                 |

コードと音符は半角スペース1つで区切ります。コード数と主旋律に必要な小節数のうち長い方がループの長さです。短いパートは繰り返し、最後の小節からはみ出す余韻は先頭に重ねます。無音の作品には `{"version":2,"bgm":null,"sfx":[]}` を指定し、ゲーム側でも発音を省きます。

### ゲームから鳴らす

```js
if (collected) {
  api.score(++points)
  api.sfx('collect', item.x, item.y)
}
if (points >= goal) api.end(true)
```

`api.sfx` は `action`、`jump`、`collect`、`hit`、`shoot`、`bounce` のうち、楽譜に定義した名前を使います。動作が起きた瞬間に1回呼びます。任意の座標はゲーム画面の横0〜960、縦0〜540です。省略すると既定の軌跡になります。終了時はプレイヤーが `api.end(true)` で `win`、`api.end(false)` で `lose` を再生します。従来の `api.sound(660, 0.08)` も使えます。[ゲームAPI](game-api.md)に描画と入力の例があります。

## 再生と負荷の制御

- プレイヤーは利用者の操作後に Web Audio を準備します。音の合成専用の [Worker](../src/sound.worker.ts) が24 kHzのステレオBGMと効果音の原音を一度作り、同じ画面での試聴、プレイ、再スタートに再利用します。合成に外部の音源や通信は不要です。
- [ゲーム用Worker](../public/runner.html) は別のサンドボックス内で動きます。プレイヤーに届く音の指示は許可された名前と画面上の座標、または従来の周波数と長さです。ゲームからオーディオの接続やURLを指定することはできません。
- [ミキサー](../src/audio.ts) はBGMと効果音の音量を別々に保存します。初期値は55%と90%です。ゲームからは1フレーム最大4件、同時に最大4音を受け付けます。連続発音の枠は毎秒16件ずつ回復します。
- BGMは [AudioBufferSourceNode のループ](https://developer.mozilla.org/en-US/docs/Web/API/AudioBufferSourceNode/loop)を使います。一時停止では [AudioContext を停止](https://developer.mozilla.org/en-US/docs/Web/API/AudioContext/suspend)して再開位置を保ちます。終了時はループを止め、画面を離れると再生資源を解放します。

## 検証方法

```sh
npm run audio:preview
npm run audio:preview -- path/to/game.json
npm run verify
```

1行目はサンプル用、2行目はローカルの作品用です。v2の効果音はオフラインのChromiumで同じ空間音響処理を通してから書き出します。ゲームのコードは実行しません。出力先は `.tmp/audio/` です。`bgm.wav` はループ本体、各効果音は名前別のWAV、`preview.wav` は効果音を順に重ねた試聴用ミックスです。`effects.wav` は2秒ごとに効果音を切り替え、サンプル実行時の `styles.wav` は上の表の順に6秒ずつBGMを再生します。ゲームリポジトリには楽譜だけを含めます。

- [波形検査](../scripts/audio-check.ts)は有限値、長さ、音量を確認します。各音のピークは0.4以下、実効値は0.001以上、効果音の原音は最長1.2秒、BGMの先頭と末尾のサンプル値の差は0.15以下です。
- [自動試遊](../scripts/playtest.ts)では実際に通った操作で未定義の効果音を検出すると提出を止めます。試遊で通らない分岐、音楽の雰囲気、繰り返しの聴き心地、操作音のタイミングは公開前に人が確かめます。
- `npm run github:check` は実際のActionsで音付きテンプレートを検査し、提出をスキップします。AI呼び出しとゲームPRの作成はありません。
- `game.json` はUTF-8で最大4 KiBです。許可する項目と値は [PicoTane](../shared/audio.ts) と [PicoTane-Games](https://github.com/HarukiExplorer/PicoTane-Games/blob/main/.github/audio.ts) で同じです。互換性を保つ拡張時は、先にゲーム側の受け入れ検査を更新し、本体の生成処理を更新します。両方をチェックアウトしている場合は `git diff --no-index shared/audio.ts PicoTane-Games/.github/audio.ts` で照合できます。
