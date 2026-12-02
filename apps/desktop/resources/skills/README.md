# 可选组件：本地重绘（image-redraw）

「本地重绘」用本机的 LaTeX 引擎把插图重画成高清图。它**不是**默认依赖：没有这一套，
工具栏的「AI 重绘」照常可用，只是「本地重绘」会提示缺什么、并把目录打开给你。

## 两个目录，作用不同

| 目录 | 放什么 | 效果 |
|---|---|---|
| `bin/` | `tectonic.exe`（Windows）或 `tectonic`（macOS / Linux） | 编译图形 |
| `cache/` | 一份**预热过的** Tectonic 缓存（里面应有 `bundles/data/`） | 不必联网下载宏包 |

`cache/` 是让「放好就不用联网」生效的关键。ctex 及其字体有几十 MB，第一次编译要么联网下载，
要么从一台已经编译过的机器上把缓存目录整个拷过来：

```
Windows   %LOCALAPPDATA%\Tectonic
macOS     ~/Library/Caches/Tectonic
Linux     ~/.cache/Tectonic
```

把那个目录的内容放进本目录的 `cache/`，`bundles/data/` 就能看到。

## 放在哪里

按优先级从高到低：

1. `redraw-engine.json`（在应用数据目录里）写死的路径，字段：`tectonic`、`cache`、`bundle`、`offline`。
2. 应用数据目录下的 `tex/bin/tectonic.exe` 与 `tex/cache` —— 「本地重绘」提示里点开的那个文件夹。
3. 本目录（`resources/skills/image-redraw/`）：开发时是 `apps/desktop/resources/skills/image-redraw/`，
   打包后是安装目录下的 `resources/skills/image-redraw/`。把整套组件放在这里会随安装包分发，
   注意这会让安装包大 50 MB 左右。
4. 环境变量 `TECTONIC`、`CHALKLEE_TECTONIC`、`TECTONIC_CACHE_DIR`，最后才是 PATH 上的 `tectonic`。

## 请不要提交二进制

`bin/tectonic.exe` 有 50 MB 左右，不进版本库。要用安装包自带的方式分发时，在打包机上临时放进来即可。
