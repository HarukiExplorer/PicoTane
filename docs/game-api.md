# PicoTane ゲームAPI

各作品は [PicoTane-Games](https://github.com/HarukiExplorer/PicoTane-Games) の `games/<id>/` に保存します。

| ファイル     | 内容                                                                              |
| ------------ | --------------------------------------------------------------------------------- |
| `game.json`  | タイトル、ジャンル、紹介、操作、作者、作成日時、任意の楽譜と効果音。合計4 KiB以下 |
| `game.js`    | 48 KiB以下の単一の関数。モジュールの読み込みや外部通信は不要です                  |
| `cover.webp` | 192 KiB以下の表紙。生成した作品では試遊時の画像を使用します                       |

```js
function createGame({ ctx, width, height, input, score, sound, end }) {
  let points = 0
  return function tick(dt) {
    ctx.fillStyle = '#181831'
    ctx.fillRect(0, 0, width, height)
    ctx.fillStyle = '#bbff68'
    ctx.fillRect(input.x - 12, input.y - 12, 24, 24)
    if (input.tap || input.pressed.Space) {
      score(++points)
      sound(660, 0.08)
      if (points === 10) end(true)
    }
  }
}
```

描画領域は960×540です。`ctx` は OffscreenCanvas の 2D コンテキストで、毎フレーム画面全体を描き直します。`dt` は前フレームからの秒数で最大0.05秒です。ゲームループの起動、一時停止、再スタート、音量管理はプラットフォームが担当します。

- `input.x` と `input.y` はゲーム内座標です。`input.down` は押下中、`input.tap` は押した瞬間だけ有効です。
- `input.keys.ArrowLeft` は押している間、`input.pressed.ArrowLeft` は押した最初のフレームだけ有効です。キー名は KeyboardEvent.code に従います。PとEscは一時停止用です。
- `score(点数)` は現在の得点を更新します。`sound(周波数, 秒数)` は短い効果音を鳴らします。
- `sfx('collect')` や `sfx('collect', x, y)` で `game.json` の `audio.sfx` に登録した効果音を1回鳴らします。得点が変わる瞬間などに呼びます。座標は省略できます。渡す場合は画面上の発生位置を指定します。横0〜960、縦0〜540の範囲に収めて空間音響に使います。
- `end(true)` はクリア、`end(false)` はゲーム終了です。BGMが止まり、登録済みの `win` または `lose` が鳴ります。この2つはプレイヤーが担当します。

BGMはプレイ開始時に自動でループします。曲や効果音の指定方法と音だけを確認する手順は[音の生成と再生](audio.md)を参照してください。

公開版と試遊版は同じランナーを使います。プログラムは別オリジン扱いの sandbox iframe 内の専用 Web Worker に渡されます。DOM、親画面の保存領域、外部画像、ネットワークには依存できません。応答しないWorkerは終了します。ゲームは信頼できないコードとして扱い、サーバーやCIのNodeプロセスで直接実行しないでください。
