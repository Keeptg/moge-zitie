#!/usr/bin/env bash
# 构建墨格字帖的独立桌面版（Electron）安装包 moge-zitie-desktop_<版本>_amd64.deb
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
PKG="moge-zitie-desktop"
ARCH="amd64"
VERSION="$(node -e "process.stdout.write(require(process.argv[1]).version)" "$ROOT/package.json")"
MAINTAINER="Keeptg <lifei15@outlook.com>"
DIST="$ROOT/dist"
STAGE="$(mktemp -d /tmp/moge-zitie-desktop-build.XXXXXXXX)"
trap 'rm -rf "$STAGE"' EXIT
OUT="$DIST/${PKG}_${VERSION}_${ARCH}.deb"

ELECTRON_ZIP="${ELECTRON_ZIP:-}"
if [ -z "$ELECTRON_ZIP" ]; then
  ELECTRON_ZIP="$(ls -1 "$HOME"/.cache/electron/*/electron-v45.2.2-linux-x64.zip 2>/dev/null | head -1 || true)"
fi
if [ -z "$ELECTRON_ZIP" ]; then
  ELECTRON_ZIP="$(ls -1t "$HOME"/.cache/electron/*/electron-v*-linux-x64.zip 2>/dev/null | head -1 || true)"
fi
if [ -z "$ELECTRON_ZIP" ] || [ ! -f "$ELECTRON_ZIP" ]; then
  echo "找不到 Electron 运行时 zip。请先设置 ELECTRON_ZIP=/path/to/electron-v45.2.2-linux-x64.zip" >&2
  echo "（可运行 npm install electron@45.2.2 触发缓存，或从 https://github.com/electron/electron/releases 下载）" >&2
  exit 1
fi

echo "==> 版本：$VERSION"
echo "==> Electron 运行时：$ELECTRON_ZIP"
mkdir -p "$STAGE/DEBIAN" \
  "$STAGE/opt/$PKG" \
  "$STAGE/opt/$PKG/electron" \
  "$STAGE/usr/bin" \
  "$STAGE/usr/share/applications" \
  "$STAGE/usr/share/icons/hicolor/scalable/apps" \
  "$STAGE/usr/share/icons/hicolor/256x256/apps" \
  "$STAGE/usr/share/doc/$PKG"

echo "==> 复制程序文件"
cp -a "$ROOT/server.mjs" "$ROOT/package.json" "$ROOT/README.md" "$ROOT/LICENSE" \
  "$ROOT/lib" "$ROOT/public" "$ROOT/desktop" "$ROOT/docs" "$STAGE/opt/$PKG/"
cp -a "$ROOT/packaging/moge-zitie.png" "$STAGE/opt/$PKG/desktop/icon.png"

echo "==> 解压 Electron 运行时（约 260 MB）"
unzip -q "$ELECTRON_ZIP" -d "$STAGE/opt/$PKG/electron"

install -m 755 "$ROOT/packaging/moge-zitie-desktop.launcher" "$STAGE/usr/bin/$PKG"
install -m 644 "$ROOT/packaging/moge-zitie-desktop.desktop" "$STAGE/usr/share/applications/$PKG.desktop"
install -m 644 "$ROOT/packaging/moge-zitie.svg" "$STAGE/usr/share/icons/hicolor/scalable/apps/$PKG.svg"
install -m 644 "$ROOT/packaging/moge-zitie.png" "$STAGE/usr/share/icons/hicolor/256x256/apps/$PKG.png"
install -m 644 "$ROOT/README.md" "$STAGE/usr/share/doc/$PKG/README.md"
install -m 644 "$ROOT/LICENSE" "$STAGE/usr/share/doc/$PKG/copyright"
cp -a "$ROOT/docs" "$STAGE/usr/share/doc/$PKG/docs"
gzip -9nc "$ROOT/packaging/changelog" > "$STAGE/usr/share/doc/$PKG/changelog.Debian.gz"

install -m 755 "$ROOT/packaging/postinst" "$STAGE/DEBIAN/postinst"
install -m 755 "$ROOT/packaging/postrm" "$STAGE/DEBIAN/postrm"

echo "==> 计算运行时依赖"
LIBS="$(ldd "$STAGE/opt/$PKG/electron/electron" | awk '$2 == "=>" {print $3}' | sort -u)"
DEPS=""
for lib in $LIBS; do
  real="$(readlink -f "$lib" 2>/dev/null || true)"
  if [ -z "$real" ]; then
    continue
  fi
  name="$(dpkg -S "$real" 2>/dev/null | head -1 | cut -d: -f1 || true)"
  if [ -n "$name" ]; then
    case ",$DEPS," in
      *",$name,"*) ;;
      *) DEPS="${DEPS:+${DEPS},}${name}" ;;
    esac
  fi
done
echo "==> 依赖：$DEPS"

INSTALLED_SIZE="$(du -sk --exclude=DEBIAN "$STAGE" | cut -f1)"

cat > "$STAGE/DEBIAN/control" <<EOF
Package: $PKG
Version: $VERSION
Section: education
Priority: optional
Architecture: $ARCH
Depends: $DEPS
Recommends: xdg-utils
Installed-Size: $INSTALLED_SIZE
Maintainer: $MAINTAINER
Description: standalone desktop Chinese copybook generator
 墨格字帖桌面版：调用本机字体库生成 A4 字帖的独立桌面应用（Electron，
 不依赖浏览器）。支持回字格、米字格、田字格、横线、方格，描红与临写，
 A4 矢量 PDF 导出与 PNG 长图导出。
 .
 安装后从应用菜单打开「墨格字帖（桌面版）」，或运行 moge-zitie-desktop。
 用户数据保存在 ~/.local/share/moge-zitie/。
EOF

echo "==> 规范权限"
find "$STAGE" -type d -exec chmod 755 {} +
find "$STAGE" -type f -exec chmod 644 {} +
chmod 755 "$STAGE/opt/$PKG/electron/electron" \
  "$STAGE/opt/$PKG/electron/chrome-sandbox" \
  "$STAGE/opt/$PKG/electron/chrome_crashpad_handler" \
  "$STAGE/opt/$PKG/electron/libffmpeg.so" \
  "$STAGE/opt/$PKG/electron/libvk_swiftshader.so" \
  "$STAGE/opt/$PKG/electron/libvulkan.so.1" \
  "$STAGE/opt/$PKG/electron/chrome-sandbox" 2>/dev/null || true
chmod 4755 "$STAGE/opt/$PKG/electron/chrome-sandbox" 2>/dev/null || true
chmod 755 "$STAGE/usr/bin/$PKG" "$STAGE/DEBIAN/postinst" "$STAGE/DEBIAN/postrm"
chmod 644 "$STAGE/DEBIAN/control"

echo "==> 生成 md5sums"
(
  cd "$STAGE"
  find . -type f ! -path './DEBIAN/*' -print0 | sort -z | xargs -0 md5sum | sed 's/^\.\///' > DEBIAN/md5sums
)
chmod 644 "$STAGE/DEBIAN/md5sums"

echo "==> 打包（约 100+ MB，请稍候）"
mkdir -p "$DIST"
rm -f "$OUT"
dpkg-deb --root-owner-group -Zxz --build "$STAGE" "$OUT" >/dev/null
( cd "$DIST" && sha256sum "$(basename "$OUT")" > SHA256SUMS.desktop )

echo "==> 完成：$OUT"
ls -lh "$OUT"
dpkg-deb -f "$OUT" Package Version Architecture Installed-Size Maintainer
