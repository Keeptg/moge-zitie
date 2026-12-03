#!/usr/bin/env bash
# 生成 moge-zitie 的 .deb 安装包（Debian / Ubuntu / UOS / Deepin 等）
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
PKG="moge-zitie"
ARCH="all"
VERSION="$(node -e "process.stdout.write(require(process.argv[1]).version)" "$ROOT/package.json")"
MAINTAINER="Moge Zitie Packagers <moge-zitie@example.com>"

DIST="$ROOT/dist"
STAGE="$(mktemp -d /tmp/moge-zitie-build.XXXXXXXX)"
trap 'rm -rf "$STAGE"' EXIT
OUT="$DIST/${PKG}_${VERSION}_${ARCH}.deb"

echo "==> 版本：$VERSION"
mkdir -p "$STAGE/DEBIAN" \
  "$STAGE/opt/$PKG" \
  "$STAGE/usr/bin" \
  "$STAGE/usr/share/applications" \
  "$STAGE/usr/share/icons/hicolor/scalable/apps" \
  "$STAGE/usr/share/icons/hicolor/256x256/apps" \
  "$STAGE/usr/share/doc/$PKG"

echo "==> 复制程序文件"
cp -a "$ROOT/server.mjs" "$ROOT/package.json" "$ROOT/README.md" "$ROOT/LICENSE" \
  "$ROOT/lib" "$ROOT/public" "$ROOT/docs" "$STAGE/opt/$PKG/"

install -m 755 "$ROOT/packaging/moge-zitie.launcher" "$STAGE/usr/bin/$PKG"
install -m 644 "$ROOT/packaging/moge-zitie.desktop" "$STAGE/usr/share/applications/$PKG.desktop"
install -m 644 "$ROOT/packaging/moge-zitie.svg" "$STAGE/usr/share/icons/hicolor/scalable/apps/$PKG.svg"
install -m 644 "$ROOT/packaging/moge-zitie.png" "$STAGE/usr/share/icons/hicolor/256x256/apps/$PKG.png"
install -m 644 "$ROOT/README.md" "$STAGE/usr/share/doc/$PKG/README.md"
install -m 644 "$ROOT/LICENSE" "$STAGE/usr/share/doc/$PKG/copyright"
cp -a "$ROOT/docs" "$STAGE/usr/share/doc/$PKG/docs"
gzip -9nc "$ROOT/packaging/changelog" > "$STAGE/usr/share/doc/$PKG/changelog.Debian.gz"

install -m 755 "$ROOT/packaging/postinst" "$STAGE/DEBIAN/postinst"
install -m 755 "$ROOT/packaging/postrm" "$STAGE/DEBIAN/postrm"

INSTALLED_SIZE="$(du -sk --exclude=DEBIAN "$STAGE" | cut -f1)"

cat > "$STAGE/DEBIAN/control" <<EOF
Package: $PKG
Version: $VERSION
Section: education
Priority: optional
Architecture: $ARCH
Depends: nodejs (>= 18)
Recommends: xdg-utils
Installed-Size: $INSTALLED_SIZE
Maintainer: $MAINTAINER
Description: local-font Chinese copybook generator
 墨格字帖是一款调用本机字体库的字帖生成器，支持回字格、米字格、
 田字格、横线、方格等练习纸，可整篇描红、描红+临写或整篇临写，
 并打印 A4 字帖或导出 PNG 长图。
 .
 程序会扫描系统字体目录，也支持上传字体文件、添加自定义字体目录；
 生成的版面可在浏览器中打印为矢量 PDF。
EOF

echo "==> 生成 md5sums"
(
  cd "$STAGE"
  find . -type f ! -path './DEBIAN/*' -print0 | sort -z | xargs -0 md5sum | sed 's/^\.\///' > DEBIAN/md5sums
)

echo "==> 规范权限"
find "$STAGE" -type d -exec chmod 755 {} +
find "$STAGE" -type f -exec chmod 644 {} +
chmod 755 "$STAGE/usr/bin/$PKG" "$STAGE/DEBIAN/postinst" "$STAGE/DEBIAN/postrm"
chmod 644 "$STAGE/DEBIAN/control" "$STAGE/DEBIAN/md5sums"

echo "==> 打包"
mkdir -p "$DIST"
rm -f "$OUT"
dpkg-deb --root-owner-group --build "$STAGE" "$OUT" >/dev/null

( cd "$DIST" && sha256sum "$(basename "$OUT")" > SHA256SUMS )

echo "==> 完成：$OUT"
ls -lh "$OUT"
dpkg-deb -I "$OUT" | sed -n '1,30p'
