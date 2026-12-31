# 墨格字帖 · 本地字体字帖生成器

调用**你本机字体库**的字帖生成器：选一种喜欢的字体，输入要练的字，选好格子，直接打印 A4 字帖。
纯本地运行，零第三方依赖（只需要 Node.js），不联网、不上传任何文字或字体。

除常规的描红、临写外，内置 **「书稿稿纸」模板**：导入一整本 TXT 文字稿，自动按原稿页码排成 24×24 格的手写稿式字帖，可直接导出整本 A4 矢量 PDF。

项目地址：<https://github.com/Keeptg/moge-zitie>

![主界面](docs/screenshot.png)

## 功能

| 模块 | 说明 |
| --- | --- |
| 本地字体库 | 自动扫描系统已安装字体，支持上传 `.ttf / .otf / .ttc` 文件、添加任意字体文件夹，`.ttc` 字体集会按款拆开分别列出；可按中文筛选、搜索、收藏 |
| 四种格子 | **回字格**、**米字格**、**田字格**、**横线**，另附空白方格；可调每行字数、每页行数、字号占格；**外框线 / 格子线 / 辅助线**（田字交叉、米字斜线、回字内框）的颜色与粗细可分别调节 |
| 自定义内容 | 输入汉字、词语、诗词、课文；标点与空格自动忽略，换行会另起一行 |
| 练习方式 | 整篇描红 / 描红 + 临写 / 整篇临写；每字重复格数、其中描红格数可调；描红支持实心红字、空心描红、淡红描摹 |
| 临写参照 | 临写模式下可在空白格中显示浅色小字参照（横线模式为淡灰整字），参照字大小、颜色可调，也可关闭 |
| 排版 | 逐格连续或每字一行；标题、姓名 / 日期栏、页脚页码均可选 |
| 输出 | 浏览器打印 → 矢量 PDF；一键导出所有页的高清长图 PNG（页数多时自动拆成多张，避免超大画布） |
| 书稿稿纸 | **整本书文字稿 → 原稿字帖**：导入 TXT，识别 `【第N页】`；每页 24×24 条格，标题居中、段落缩进；标点独立占格，汉字用硬笔楷书、数字标点用楷体 |
| 细节 | A4 精确排版（210 × 297 mm）、设置自动保存、字形上下左右微调、方案 JSON 备份与恢复 |

![横线模式](docs/screenshot-line.png)

整篇临写时，空白格会显示浅灰小字参照（可调大小 / 颜色，也可关闭）：

![临写参照](docs/screenshot-copy.png)

打印效果（矢量 PDF，A4）：

![打印样例](docs/sample-print.png)

## 书稿稿纸：把整本文字稿排成原稿字帖

右侧顶部的模板切到 **「书稿稿纸」**，点 **「导入文字稿」** 选 UTF-8 的 `.txt`。项目会：

- 识别 `【第1页】`…`【第98页】` 这类原稿页码标记，并按标记分页；首个标记前的转写说明、空行不排入成书，正文原字与原标点不改写。
- 每页固定 **24 列 × 24 行**独立方格条带，行间留白；大标题居中、正文尽量保留段首缩进两格；页脚直接印原稿页码。
- 一个汉字或标点各占一格。行首的数字序号（如 `1.`、`2.`）允许数字和点合占一格；`（1）` 的括号、数字仍各占一格，分数、百分号、普通句读也独立占格。
- 汉字自动选用随项目附带的开源硬笔楷书 **猫啃硬笔楷书**（SIL OFL 1.1）；数字、字母和标点自动选用本机标准 **楷体**（Windows 的「楷体」/ `simkai.ttf`）。也可以继续在左侧字体库更换汉字字体。
- 每页仍排成 24 行：当全角标点占格后空间不够，排版会先取消个别段落的段首缩进，再由低到高择优接排短条目或正文，尽量保住标题独占一行；不会丢字，也不增加页数。

![书稿稿纸工作台](docs/manuscript-editor.png)

整本书的转换也可以直接走命令行（用本机 Chrome / Edge 写出 A4 矢量 PDF）：

```bash
node scripts/build-book.mjs "C:/路径/整本书文字稿.txt" --out "C:/路径/整本书字帖.pdf"

# 也可以加 --html 保留一份带内嵌字体的离线预览
node scripts/build-book.mjs "C:/路径/整本书文字稿.txt" --out "整本书字帖.pdf" --html "整本书字帖.html"
```

命令会打印「原稿 N 页 → 成书 M 页」与总字数。需要系统已装 Chrome 或 Edge（用环境变量 `CHROME_PATH` 指定）以及用于数字、标点的楷体字体；非 Windows 系统或自动没找到时，用 `--kai-font "路径/楷体.ttf"` 明确指定。运行测试：`npm test`。

## 快速开始

网页版 / 源码运行需要 [Node.js](https://nodejs.org/) 18 或更高版本；独立桌面版自带 Electron 运行时，不需要另外安装 Node.js。

### 方式一：安装独立桌面版（推荐，独立窗口，不打开浏览器）

从 [Releases](https://github.com/Keeptg/moge-zitie/releases/latest) 下载 `moge-zitie-desktop_<版本>_amd64.deb`，或使用本地构建的包：

```bash
sudo apt install ./dist/moge-zitie-desktop_1.1.2_amd64.deb
```

安装后在应用菜单打开「墨格字帖（桌面版）」，或在终端运行：

```bash
moge-zitie-desktop
```

- 独立桌面窗口运行，不再依赖浏览器；安装包约 **91 MB**，安装后约占用 **280 MB**（内置 Electron 运行时）。
- 界面里的「导出 PDF」按钮会直接保存 A4 矢量 PDF；菜单「文件 → 打印…」可以调出系统打印对话框。
- 数据目录与网页版共用：`~/.local/share/moge-zitie/`。
- 卸载：`sudo apt remove moge-zitie-desktop`。

### 方式二：安装网页版 .deb（轻量，约 840 KB）

从 Releases 下载 `moge-zitie_<版本>_all.deb`，然后：

```bash
sudo apt install ./moge-zitie_1.1.2_all.deb
```

如果已经克隆了源码，也可以直接安装本地构建的包：`sudo apt install ./dist/moge-zitie_1.1.2_all.deb`。

安装后在应用菜单打开「墨格字帖」，或在终端运行：

```bash
moge-zitie
```

- 依赖 `nodejs (>= 18)`：系统已安装 nodejs 时 apt 会自动处理；用 nvm 管理 Node 时启动器也会自动寻找，必要时可用 `MOGE_NODE=/path/to/node moge-zitie` 指定。
- 数据目录：`~/.local/share/moge-zitie/`（字体缓存、上传字体、自定义字体目录），卸载软件不会删除它，想重置直接删掉即可。
- 卸载：`sudo apt remove moge-zitie`。

### 方式三：源码运行

Linux / macOS：

```bash
git clone https://github.com/Keeptg/moge-zitie.git
cd moge-zitie
./start.sh
```

Windows：双击 `start.bat`（或在命令行运行 `node server.mjs --open`）。

手动启动：

```bash
node server.mjs            # 启动服务
node server.mjs --open     # 启动并自动打开浏览器
node server.mjs --port 9000
```

然后访问 <http://127.0.0.1:8787/>。服务只监听本机回环地址，不会暴露到局域网。
默认端口被占用时会自动依次尝试后面的端口，启动日志里会打印实际地址。

## 字体从哪里来

软件按平台扫描这些目录（递归查找 `.ttf / .otf / .ttc / .otc`）：

| 平台 | 默认目录 |
| --- | --- |
| Linux | `/usr/share/fonts`、`/usr/local/share/fonts`、`~/.fonts`、`~/.local/share/fonts`、`~/字体` |
| macOS | `/System/Library/Fonts`、`/Library/Fonts`、`~/Library/Fonts` |
| Windows | `%WINDIR%\Fonts`、`%LOCALAPPDATA%\Microsoft\Windows\Fonts` |

另外三种补充方式：

1. **上传字体**：把字体文件拖进「上传字体」，文件会复制到数据目录的 `custom-fonts/` 并自动入库（源码运行时数据目录就是项目目录，deb 安装后是 `~/.local/share/moge-zitie/`）；
2. **添加字体文件夹**：输入本机任意字体目录的绝对路径，路径记录在数据目录的 `font-dirs.json`；
3. **直接放入**：把字体文件放进 `custom-fonts/`，重启服务或点「重新扫描」。

字体名称取字体文件里的 name 表（中文名优先），字体集（.ttc）会按内部字面拆成多条记录，例如
「AR PL UKai CN / HK / TW」会分别出现，避免只能用到第一款。

> 项目附带的开源字体为 **猫啃硬笔楷书 0.10**（`custom-fonts/MaokenYingBiKaiShuJ-Regular.ttf`，SIL Open Font License 1.1，许可证见同目录 `MaokenYingBiKaiShuJ-OFL.txt`，来源 <https://github.com/maoken-fonts/MaokenYingBiKaiShuJ>）。其余系统字体、自行上传字体的版权归各自作者所有，请只使用你有权使用的字体。

## 打印设置（重要）

点击「打印 / PDF」后，在系统打印窗口里这样设置才能和预览一致：

- 纸张：**A4**
- 缩放：**100%**（不要选「适合页面」）
- 页边距：**无**
- 勾选 **背景图形 / 打印背景颜色**（格子线是矢量线条，一般不需要，但部分浏览器会过滤彩色）

在 Chrome / Edge 里选择「另存为 PDF」即可得到矢量 PDF，放大不失真。

## 自行打包 .deb

在 Debian / Ubuntu 上（需要 `dpkg-deb`，系统自带）：

网页版（轻量，依赖系统 Node.js）：

```bash
bash packaging/build-deb.sh      # 或 npm run build:deb
```

独立桌面版（Electron，自包含）：

```bash
bash packaging/build-desktop-deb.sh
```

桌面版构建需要一个 Electron Linux x64 运行时 zip：脚本会优先使用
`~/.cache/electron/` 下的缓存（例如 `npm install electron@45.2.2` 会自动下载），
也可以用 `ELECTRON_ZIP=/path/to/electron-v45.2.2-linux-x64.zip` 指定。
产物：`dist/moge-zitie_<版本>_all.deb` / `dist/moge-zitie-desktop_<版本>_amd64.deb` 及各自的 `SHA256SUMS`。
版本号来自 `package.json`，维护者信息在 `packaging/build-*.sh` 里修改。

## 目录结构

```text
Free-zt/
├── server.mjs            本地 HTTP 服务：静态页面 + 字体 API + 上传/目录管理
├── lib/
│   ├── fontIndex.mjs     字体扫描、缓存、字体集拆解、按 id 提供字体
│   └── ttf.mjs           TTF/OTF/TTC 解析：name 表、cmap 中文字形探测、单字面抽取
├── public/
│   ├── index.html        界面结构
│   ├── styles.css        界面与打印样式
│   ├── layout.js         A4 排版引擎：格子几何、分页、描临分组
│   ├── render.js         SVG 预览渲染 + Canvas 导图渲染
│   ├── manuscript.js     书稿解析、24×24 条格排版、数字序号合格、混排字体、整书分页
│   ├── fonts.js          浏览器端字体加载、缓存与逐条懒加载
│   └── app.js            状态、交互、持久化、导出
├── scripts/build-book.mjs 命令行：TXT → A4 矢量 PDF（调用本机 Chrome / Edge）
├── tests/manuscript.test.mjs 书稿排版、渲染与分页测试（node --test）
├── custom-fonts/         随项目附带猫啃硬笔楷书（OFL）及用户上传字体
├── font-dirs.json        自定义字体目录（自动生成）
├── desktop/              Electron 桌面版主进程与 preload
├── packaging/            deb 打包：启动器、桌面项、图标、构建脚本
├── dist/                 打包产物（.deb、SHA256SUMS）
└── docs/                 截图
```

## 实现要点

- **A4 精确排版**：页面 SVG 用毫米坐标系（`viewBox="0 0 210 297"`，宽高 210mm × 297mm），
  打印用 `@page { size: A4; margin: 0 }`，所以屏幕预览、PDF、打印三者尺寸一致。
- **矢量输出**：格子线是 `<line>`，字是 `<text>`，打印即矢量；导出 PNG 时用同一套几何数据走
  Canvas 渲染（300 dpi，多页拼成一张长图）。
- **字体按需加载**：字体库有上千条时不会一次性载入，列表项进入可视区域才加载，LRU 回收；
  选中的字体常驻，避免被回收。
- **字体集处理**：`.ttc` 里的每个字面在服务端被抽成独立 SFNT 再返回浏览器，所以能分别选用
  「UKai CN」「UKai TW」等不同字面。
- **零依赖**：服务端只用 Node 内置模块，浏览器端是原生 JS + SVG，没有构建步骤。
- **本地安全**：服务只监听 127.0.0.1，并校验 Host / Origin，拒绝跨站页面调用本地接口；
  导入的方案文件会对颜色等字段做白名单校验，避免把外部内容注入页面。

## 小技巧

- 想练一整首诗：把「每字重复」调成 1，选择「整篇描红」或「整篇临写」，一页排完自动分页。
- 描红 + 临写：每字重复 5 格、描红 2 格 → 先描 2 个再自己写 3 个。
- 想让字帖「外框粗、内线细」：在「格子」里分别设置外框线、格子线、辅助线的颜色与粗细即可，三种线互不影响。
- 整篇临写时怕孩子没参照：勾选「临写格显示参照字」，空白格左上角会出现浅灰小字；横线模式则显示淡灰整字，可当描摹底稿。
- 某个字体看起来偏上或偏下：用「页面 → 横向微调 / 纵向微调」按百分比调整，设置会记住。
- 分享配置：右侧「保存方案」导出 JSON，另一台电脑「载入方案」即可复现同款字帖；字体本身需要对方也安装。
- 打印前可用「导出图片」先看一眼整体效果，或发给手机对照练习。

## 常见问题

**字体列表是空的？**
说明页面没连上本地服务。请通过 `start.sh` / `node server.mjs` 启动，用 `http://127.0.0.1:8787/` 打开，
不要直接双击 `index.html`（`file://` 下无法加载模块与字体接口）。

**某些字显示成方框？**
该字体不含这个字的字形，换一款中文字体（列表里带「中文」标记的），或在字体库搜索「楷 / 宋 / 黑」。

**上传后找不到新字体？**
上传成功会自动重扫；若放进 `custom-fonts/`，点字体库右上角的「↻」重新扫描。
个别损坏或特殊格式的字体可能无法解析，会被跳过。

**想移除上传过的字体？**
上传的字体都保存在项目内的 `custom-fonts/` 文件夹里，删掉对应文件后点「↻」重新扫描即可。

**想改端口 / 局域网访问？**
`node server.mjs --port 9000`。如需局域网共享（例如教室里多台电脑用同一套字体），
把 `server.listen` 的 `127.0.0.1` 改成 `0.0.0.0`，并自行评估安全风险。

## 与现成开源项目的比较

做这个软件前对比过几个相关项目，它们都很好，但和「调用本机字体库 + 指定四种格子」这个需求有差距：

- [niyongsheng/CopyCraft](https://github.com/niyongsheng/CopyCraft)（MIT）：界面与字帖类型最丰富，
  自带回宫格 / 横线格，但字体是固定的 14 款系统字体列表，不能导入自己的字体文件；桌面端导出有试用次数限制。
- [dhjz/zitie](https://github.com/dhjz/zitie)（MIT）：纯前端离线，格子、笔顺、拼音很全，
  但使用内置的 6 款中文字体，没有接入本地字体库。
- [njhongguan/chinese-calligraphy-generator](https://github.com/njhongguan/chinese-calligraphy-generator)：米 / 田 / 方格，字体依赖系统已安装字体，无回字格与横线。
- [aidevjoe/Chinese-Copybook-Generator](https://github.com/aidevjoe/Chinese-Copybook-Generator)（MIT）：
  Flutter 应用，支持导入字体，但格子只有标准 / 田 / 米，需要 Flutter 环境构建。

所以本项目专门补齐：**系统字体库自动接入 + 任意字体文件上传 + 回字格/米字格/田字格/横线 + A4 打印**。

## 许可

本项目代码以 [MIT](LICENSE) 协议开源。字体文件、系统字体版权归各自作者，使用时请遵守对应授权。
