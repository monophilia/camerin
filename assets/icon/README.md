# アプリアイコン

## アプリのアイコン

`AppIcon.icon` が Camerin のアプリアイコン。Icon Composer の `.icon` で、Icon Composer で開いて編集する。

形は候補 A（ラフに忠実）。水色の丸い体、白い縦長の目、右下に続く濃い青の楕円 2 つ。

## アプリへの反映

`AppIcon.icon` を編集したら、リポジトリのルートで `pnpm icons` を流し、`src-tauri/icons/` を作り直す（`manuals/03.scripts.md`）。

```bash
pnpm icons
```

- `.app` のアイコンと、`pnpm tauri dev` の時の Dock のアイコンは、どちらも `src-tauri/icons/icon.icns`
- `.app` に入れるのは `icon.icns` だけ（`manuals/04.mainte.md` の既知の限界）

## 候補

`candidates/` に、ほかの候補の `.icon` が 2 つある。

- `b-talk.icon`: 喋る。体そのものを吹き出しにし、青い地に白い体、尖った尾、青い目と口
- `c-window.icon`: 窓辺。夜の部屋の、明かりのついた窓からキャラクターが顔を出す

`candidates/preview/` に、ictool で書き出した見え方（Default / Dark / TintedLight / TintedDark / ClearLight / ClearDark の 1024px と、Default / Dark の 16pt・16pt@2x）と、オーナーのラフ `sketch-20261215.png` がある。`AppIcon.icon` の書き出しは `a-sketch-*.png` という名前で置いてある。`candidates/preview/index.html` をブラウザで開くと並べて見られる。

## 確認用 PNG の書き出し

`.icon` を編集したら、リポジトリのルートで `preview/` を書き出し直す。

```bash
ICTOOL="/Applications/Xcode.app/Contents/Applications/Icon Composer.app/Contents/Executables/ictool"
DIR=assets/icon/candidates
export_preview() {
  for r in Default Dark TintedLight TintedDark ClearLight ClearDark; do
    "$ICTOOL" "$1" --export-image --output-file "$DIR/preview/$2-$r.png" \
      --platform macOS --rendition $r --width 1024 --height 1024 --scale 1
  done
  for r in Default Dark; do
    "$ICTOOL" "$1" --export-image --output-file "$DIR/preview/$2-$r-16pt@2x.png" \
      --platform macOS --rendition $r --width 16 --height 16 --scale 2
    "$ICTOOL" "$1" --export-image --output-file "$DIR/preview/$2-$r-16pt.png" \
      --platform macOS --rendition $r --width 16 --height 16 --scale 1
  done
}
export_preview assets/icon/AppIcon.icon a-sketch
export_preview $DIR/b-talk.icon b-talk
export_preview $DIR/c-window.icon c-window
```

## コンパイルの確認

`.icon` から `.icns` と `Assets.car` を作れるかは、アセットカタログ用の `ictool` で確かめる。`<出力先>` は空のフォルダにする。

```bash
/Applications/Xcode.app/Contents/Developer/usr/bin/ictool --compile <出力先> \
  --platform macosx --minimum-deployment-target 26.0 --app-icon AppIcon \
  --output-partial-info-plist <出力先>/partial.plist --warnings --errors --notices \
  assets/icon/AppIcon.icon
```
