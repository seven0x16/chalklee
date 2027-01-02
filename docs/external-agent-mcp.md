# 外部 AI 应用连接（MCP）

WorkBuddy、豆包工作、千问办公、Codex、Antigravity、Claude Code、Cursor 等支持 MCP 的 AI 应用可以连接 ChalkLee，用它们自己的模型查找、修改、组卷和转换资料文件夹里的文档。

- AI 应用默认操作主窗口的资料文件夹，也可以[指定一个已配对的远程工作区](remote-access.md#远程工作区的-ai)。ChalkLee 没有打开时，AI 应用用到它会自动打开；ChalkLee 重新打开后，AI 应用不用重新连接（通过 HTTP 连接的除外）。
- AI 应用可以直接修改资料文件夹里的 Markdown 和网页，ChalkLee 中已打开的会自动更新；已转换为 ChalkLee 的 Markdown 和其他原稿一样不再修改，改转换出的 ChalkLee 文档；ChalkLee 文档的修改，以及移动、改名、复制、删除文件，都由 ChalkLee 完成，这样已打开的文档不会丢失修改，原稿跟着文档走，删除的文件进废纸篓。
- AI 应用使用自己的模型，读不到 ChalkLee 设置里保存的 API Key。
- 修改与老师在 ChalkLee 里手动操作的效果相同：保留版本、可以撤销，不覆盖已有文件。

## 在 AI 应用中添加 ChalkLee

1. 打开 ChalkLee 的设置，进入“外部 AI 连接”。
2. 打开“允许外部 AI 应用连接”，状态显示为“运行中”。
3. 在“在外部 AI 应用中添加 ChalkLee”下选择你的应用，按页面上的步骤复制配置。列表里没有的应用选“其他”，里面有通用的 JSON 配置、逐项填写的命令和参数，以及 HTTP 连接方式。
4. 在 AI 应用里新建对话，直接说要做的事并带上“ChalkLee”，例如“用 ChalkLee 从题库里挑 5 道题组成一份随堂练习”或“用 ChalkLee 把《期中练习》的第 3 题改成选择题”。

配置中的路径指向当前安装的 ChalkLee，移动或重新安装应用后需要重新复制。连接不上时，请确认 ChalkLee 能正常打开、外部连接已开启，并使用最新复制的配置。可以先添加连接器，再在 ChalkLee 中打开资料文件夹；实际使用文档工具前需要打开资料文件夹。

## 使用远程工作区

本机连接配置保持不变。在远程窗口开启后，用 `workspace_list` 确认当前工作区和选中的内容。返回 `remote: true` 时，`root` 是远程电脑上的路径。文档读写都用 ChalkLee 工具，传工作区相对路径。打开文档、查看选区和操作选题篮都在这个远程窗口中进行。远程访问端口不提供 MCP，也不返回主机的编辑器登录链接。

`conversion_open` 把原稿和可用的底稿传到本机临时文件夹。用返回的本机路径阅读和编辑，再把文件夹、`plan.json` 或 `.chalklee` 文件的本机路径交给 `conversion_deliver`，由远程电脑检查并保存。切换工作区或关闭远程窗口时清理临时文件，请先交付。原稿、底稿和交付文件分别限 100 MB。导入本机文档用 `document_import`。管理插件、修改主机设置和直接读取主机工作区外的文件不在远程连接的权限内。

## 连接方式

### stdio

设置中复制的配置用 ChalkLee 自身的可执行文件运行桥接程序，不需要另外安装 Node.js：

```json
{
  "mcpServers": {
    "chalklee": {
      "command": "<ChalkLee 可执行文件>",
      "args": ["<应用资源目录中的 mcp-bridge.mjs>"],
      "env": { "ELECTRON_RUN_AS_NODE": "1" }
    }
  }
}
```

桥接程序从应用数据目录中的 `agent-connection.json` 读取服务地址和凭据，只把 MCP 消息写入 stdout。ChalkLee 每次启动都会更换地址和凭据，桥接在每次请求前重新读取连接文件，ChalkLee 重启后自动连上新的服务；只有请求确定没有送达（连接被拒绝或凭据已失效）时才重发一次。桥接把 ChalkLee 提供的工具清单和连接说明保存在同一目录的 `mcp-catalog.json` 中，ChalkLee 没有运行时先向 AI 应用提供这份清单，调用工具时由安装版在后台打开 ChalkLee 并等待它就绪；ChalkLee 提供的工具变化时通知 AI 应用重新获取。从源码运行或使用其他数据目录时不会自动打开应用。应用数据目录的默认位置：

| 系统 | 目录 |
| --- | --- |
| macOS | `~/Library/Application Support/ChalkLee/` |
| Windows | `%APPDATA%/ChalkLee/` |
| Linux | `$XDG_CONFIG_HOME/ChalkLee/`，未设置时为 `~/.config/ChalkLee/` |

安装版桥接程序是应用资源目录中的独立文件，不依赖 ASAR 文件系统或外部 Node 模块。已有的应用内 `mcp-bridge.js` 配置仍保留兼容入口。使用默认数据目录时无需指定连接文件。Windows 上 AI 应用没有传入 `APPDATA` 时，桥接按用户文件夹找到默认目录。

使用其他数据目录时，`args` 中附上 `"--connection"` 和连接文件的完整路径。Windows 上的路径含空格、单引号等符号时，设置页会把该路径编码为以 `base64url:` 开头的单个参数，复制时保留整个参数即可。桥接仍接受原有的完整路径。

有的 Windows AI 应用把命令和参数拼成一行运行，不加引号，路径中的空格或括号会把命令截断。因此 ChalkLee 安装在带空格或符号的文件夹（如 `C:\Program Files`）时，生成的命令和参数改用不带空格的写法：优先用文件夹的短文件名（如 `C:\PROGRA~1\ChalkLee`）；所在磁盘没有短文件名时，在 `%LOCALAPPDATA%\ChalkLee\App` 建一个指向安装文件夹的目录联接，用它的路径。两种都不可用时，设置页提示把 ChalkLee 重新安装到不带空格的文件夹。

桥接直接连接 ChalkLee 的本机回环地址，不经过系统或 AI 应用的 HTTP 代理。使用设置中生成的完整配置，无需自行填写凭据。

如果客户端只提示连接关闭，可在 ChalkLee 的“设置 → 关于 → 问题记录”打开日志文件夹，查看 `chalklee.log` 中的本地服务状态及 `mcp-bridge.log` 中的桥接初始化状态。

### Streamable HTTP

支持 Streamable HTTP 的客户端可以直接连接本机的 `/mcp` 端点，默认地址为 `http://127.0.0.1:5274/mcp`，请求头带 `Authorization: Bearer <token>`。实际地址和 token 以连接文件为准，token 在 ChalkLee 每次启动时更换。`CHALKLEE_MCP_PORT` 可以指定端口。服务只监听本机 IPv4 回环地址。

### 从源码运行时

在仓库根目录安装依赖、构建并启动应用：

```sh
npm ci
npm run build
npm start
```

在应用中打开一个资料文件夹，再生成指向当前仓库的连接配置，把输出合并到客户端已有的配置中：

```sh
npm run mcp:config
```

```json
{
  "mcpServers": {
    "chalklee": {
      "command": "/absolute/path/to/node",
      "args": ["/absolute/path/to/chalklee/apps/desktop/out/main/mcp-bridge.js"]
    }
  }
}
```

使用自定义数据目录时，执行 `npm run mcp:config -- --connection /absolute/path/agent-connection.json`。

## 工具一览

客户端通过 `tools/list` 获取当前版本的工具名称、描述、参数 JSON Schema 和操作标记。下表按用途列出主要工具，完整参数以服务返回为准。

| 用途 | 工具 |
| --- | --- |
| 查看目录、查找文件、新建文件夹 | `workspace_list`、`workspace_search`、`workspace_create_folder` |
| 导入、新建与打开文档 | `document_import`、`document_create`、`document_show` |
| 文档结构与题目读取 | `document_outline`、`document_questions` |
| 修改题目与其他内容 | `question_update`、`content_insert`、`content_update`、`content_move`、`content_delete` |
| 搜题、选题篮与组卷 | `question_search`、`question_basket`、`question_insert` |
| 题库标签整理 | `question_tags` |
| 移动、改名、复制、移到废纸篓，整理目录与撤销整理 | `file_move`、`file_copy`、`file_trash`、`file_organize` |
| 合并几份 PDF 或 ChalkLee，把一份拆成几份 | `file_merge`、`file_split` |
| 版本历史 | `document_versions` |
| 转换任务与“不需要转换”标记 | `conversion_tasks` |
| 转换要求：读取、保存，按要求整理文档 | `conversion_requirements` |
| 重画模糊的题图，核对后采用 | `figure_redraw` |
| 插件 | `plugins` |
| 排版、页面预览和 PDF／Word／EE 导出 | `document_style_read`、`document_style_update`、`document_preview`、`document_export` |
| 转换原稿，用 ChalkLee 设置的文字识别读扫描页 | `conversion_guide`、`conversion_open`、`conversion_deliver`、`document_ocr` |

文档工具的 `path` 是相对于当前资料文件夹的路径；`document_import.sourcePath` 指定要复制导入的本机文件。查看、编辑和导出不需要建立转换会话。

工具定义位于 [`agent/tools/`](../apps/desktop/src/main/agent/tools/)，由[工具目录](../apps/desktop/src/main/agent/tools/catalog.ts)按 `surfaces` 发布给 ChalkLee AI 或 MCP，两边使用同一份定义。

## 读取与修改

修改前先读取文档结构，用稳定的节点 ID 定位题目或内容。接口返回 `revision` 时，把它作为后续写入的 `expectedRevision`；遇到版本冲突时重新读取，不要用旧结果覆盖新内容。

`question_update`、`content_insert` 和 `document_create` 写入的答案和解析带 `origin: "ai"`，显示为“答案（AI）”“解析（AI）”，老师核对后去掉；照老师给出或原稿印的答案填写、挪动时加 `given: true`，不标。

`question_update` 的 `attrs.note` 是老师写在整道题或题组下方的备注，纯文字，`null` 删除；小题不能单独加。`document_questions` 的 `attrs` 和 `question_search` 的结果带着备注。

`question_update` 的 `attrs.roomCm` 是题目下方的留白，单位为厘米，选择题、小题也可以设。它是总高度，含已有的作答横线，写了字的行不会删；`0` 不留，`null` 恢复自动。学生版和不印答案时显示，答案印在题后的教师版不留。

`question_search` 的 `region` 按考试地区筛选题目。如 `浙江` 包括各市，`浙江/杭州` 只看杭州，直辖市写 `北京` 等。返回的 `facets.regions` 给出省份题数，指定省份时还列出城市题数。`question_update` 的 `attrs.region` 和 `document_style_update` 的 `metadata.region` 使用相同写法，传 `null` 恢复自动识别。小题的地区在题组上设。

`question_update` 的 `attrs.citation` 是整道题或题组的出处，如“2018 蛟川二模”，不带括号，印在题号后面写作“1.（2018 蛟川二模）”，`null` 删除；小题没有出处。`document_style_update` 的 `metadata.citation` 是整份文档的题目出处，不印在本文档的题上，题目经 `question_insert` 或合并复制到别的文档、自己又没有出处时带上它；`hideCitations: true` 保留出处但不显示、不打印、不导出。转换时题干开头印着的“（2018 蛟川二模）”会自动改为出处。`showDifficulty: true` 在题号后、出处前印题目难度，易一颗★到难五颗★，写作“1.★★★（2018 蛟川二模）”，默认不印。`answerBracket` 是选择题和判断题的作答括号印在哪里：`stem` 题干后（默认）、`right` 靠右、`beforeNumber` 题号前，整份文档一种，只改印出的位置，不要为此改题干；`answerBracketWidth` 是括号里留几个字宽（1–8），`null` 按题干里各自的空格，题号前为 2。`answerSpaceStyle` 是学生版和不印答案解析时解答题下自动留出的留白画横线（`lines`）还是空白（`blank`），`null` 照文档里多数留白；`answerSpaceAmount` 是自动留白多少：`less`、`normal`（默认）、`more`，老师嫌作答区太多、卷子页数太多时用 `less`，改完用 `document_preview` 看学生版的页数。

`question_insert` 插入独立的题目副本，不改变来源文档。用 `replace` 换掉题库中仅有的一份原题时，窗口会请老师选择直接替换或先将原题存进“收录题目”。取消后不替换，请勿自动重试。

`content_insert`、`content_update` 和 `question_update` 中的图片可以写成 `{"type": "image", "path": "本机图片的绝对路径"}`（PNG 或 JPG），也可以用 `path` 加 `page` 裁取资料文件夹中 PDF 原稿的某一页。

### Markdown

- `document_create({name, markdown})` 新建 `.md`，重名不覆盖。
- `document_preview({path})` 返回全文和 `revision`，包括已打开的编辑器中尚未保存的内容。
- `html_update({path, revision, edits: [{find, replace}]})` 逐处替换，或用 `markdown` 提供完整的新原文。版本不匹配时拒绝写入；写入前保留版本，已打开的编辑器中可以撤销。`html_update` 同样用于修改 HTML 网页。
- Markdown 不参加文件夹的批量转换。需要转换成 ChalkLee 时，用 `conversion_open` 指名该文件。

### 转换要求

老师在设置的“ChalkLee AI”→“转换原稿”或“外部 AI 连接”中填写的“转换要求”（两边共用同一份），用于整理转换得到的文档，多是平时让 AI 把文档转成 LaTeX 时用的提示词。ChalkLee 自己转换时在交付前按要求整理；外部客户端转换完成后，`conversion_deliver` 的结果会提示调用 `conversion_requirements({path})`。

ChalkLee 设置了转换模型时，由它读要求并完成整理；没有时，工具返回 `guide`、`paragraphs`、`unanswered` 和 `revision`，客户端按说明给出 `plan`、`edits` 和 `answers`，带上 `expectedRevision` 再调用一次。程序逐处检查原文的修改，只接受改写法（标点、空格、公式边界和等价的公式命令）以及按要求删去括号中的内容或整段，汉字、字母、数字和公式内容变了的修改不采用。老师要求时，也设置纸张、正文字号、行距和选项排列，并给原稿没有答案的题补答案和解析：补的部分带 `origin: "ai"`，显示为“答案（AI）”，原稿已有的答案不动。整理前的文档保留为版本。做不到的要求在 `notDone` 中说明原因。不传 `path` 时读取转换要求，`requirements` 保存新的转换要求并替换原有的。

### 重画要求

老师在设置的“ChalkLee AI”→“重画题图”或“外部 AI 连接”中填写的“重画要求”（两边共用同一份），说明希望重画的题图和原图有哪些不同，如只用黑色、字母用斜体。`figure_redraw` 带 `imageId` 查看一张图时，在 `requirements` 中返回，没有填写时不返回；与 `rules` 不一致时以它为准，没有提到的仍照原图。

ChalkLee 会统一重画图的线条粗细和文字大小，整体改 TikZ 里的线宽和字号没有用。老师对这两项有要求时，提交新画的 `tikz` 时一起传 `style`，`lines`、`text` 是相对平常的倍数（0.5 到 2）。修改已有的重画图（带 `said`）时沿用原来的粗细和大小，不传 `style`。

### 技能

资料文件夹根目录“技能”文件夹中的 Markdown 是老师教会的做法，一个技能一个 `.md`，也识别 `技能/<名称>/SKILL.md`。开头 YAML 的 `description` 写它的用途，没有时取正文第一行。其他位置的 SKILL.md 不算技能。

客户端初始化时，服务说明（`instructions`）附带当时的技能名称、路径和用途，不含正文；之后新增或修改的技能以 `workspace_list` 为准，技能条目带 `skill`（用途）。照技能做事前用 `document_preview` 读取全文；保存技能用 `document_create({directory: "技能", name, markdown})`，文件夹不存在时自动创建。

### 用户正在看的内容

`workspace_list` 对外部客户端另返回 `root`（资料文件夹的完整路径）和 `inView`：用户此刻在 ChalkLee 窗口中打开的文档、选中的题目、光标所在或选中的段落和框、勾选的题和题库条件，写法与 ChalkLee AI 随每条消息收到的相同。用户说“这份”“这道题”“选中的题”时，重新调用一次读取最新内容（传 `depth: 1` 即可）；窗口没有打开这个资料文件夹时不返回 `inView`。

### 需要用户确认的操作

文件操作、版本历史、选题篮、题库标签、转换任务和插件由 ChalkLee 窗口执行，与老师手动操作相同：先保存未保存的修改，同步已打开的标签和路径，不覆盖同名文件，不操作资料文件夹根目录和应用内部文件。窗口不可用时，在修改前拒绝操作。请不要用外部命令直接移动、复制或删除资料文件夹中的文件，那样会丢掉已打开文档中未保存的修改，删除也无法撤销。

ChalkLee AI 在应用内用确认卡片询问的操作，对 MCP 标为 `destructive`，由客户端在对话中征得用户同意：

- `file_trash` 移到系统废纸篓；`document_versions` 的 `restore` 恢复前先把当前内容保存为版本；`plugins` 的 `remove` 删除插件但保留它的数据。执行前先向用户说明。
- 整理目录先调用 `file_organize` 并设置 `preview: true`，把方案交给用户确认后再执行；结果中的 `organizeId` 可通过 `file_organize({undo: organizeId})` 撤销。
- 标签改名或合并先调用 `question_tags({action: "edit", preview: true, ...})`，确认后再执行；结果中的 `tagEditId` 可通过 `question_tags({action: "undo", undo: tagEditId})` 撤销。
- `plugins` 的 `install` 由用户在 ChalkLee 的确认框中批准，客户端不能代为批准。
- `conversion_tasks` 可以查看和停止 ChalkLee 自己的转换、标记“不需要转换”的原稿。继续转换和校对会使用应用设置中的模型额度，只能由老师在界面上操作；外部客户端自己转换时用 `conversion_open`。`delete` 删除停止、中断、失败或未完成的转换，要传 `paths`：这次转换新建的未完成文档移到系统废纸篓，原稿回到没转换过的状态，执行前先向用户说明。

## 排版与导出

### 样式

`document_style_read` 返回当前的排版数据、可套用的模板名称和版本，对外部客户端另返回 `howTo`（排版、课件和纸张元素的做法，与 ChalkLee AI 的系统提示相同）；`ownStyleItems` 列出这份文档自己改过的纸张、正文和题目样式项，其余跟随应用的[标准样式](chalklee-format.md#标准样式)。`document_style_update` 可以修改：

| 字段 | 内容 |
| --- | --- |
| `appearance.design` | 文档自己的 CSS，只作用于文档内容，规则见[文档 CSS](chalklee-format.md#文档-css) |
| `page` | 纸张和页边距；`page.top` 等同 `page.marginsPt.top`。课件用 `{size: "slide", orientation: "landscape"}` 换成 16:9，见[课件](chalklee-format.md#课件) |
| `boxStyles`、`boxStyleRef` | 框样式，可以带 `name` 和装饰用的 `css`，见[框](chalklee-format.md#框)；值也可以写预设名，如“方格纸” |
| `headerFooter` | 页眉页脚，页眉、页脚可各带 `style`，也可以写预设名，如“双线” |
| `cover` | 封面：`{}` 为标准样子，`null` 去掉；`style` 可以写预设名，如“深色” |
| `tableOfContents` | 目录：`{}` 为标准样子，`null` 去掉；`style` 可以写预设名，如“细线” |
| `hidePageDecorations` | 设为 `true` 隐藏全部页面装饰并保留配置，`false` 恢复显示。水印和密封线各自独立控制 |
| `pageDecorations` | 页面装饰，如左页边的卷头、四角的花边、正文下方的底纹；写入时只替换外部 AI 画的这些，密封线、水印和老师在“装饰”中贴的图片原样保留 |
| `headingNumbering` | 标题编号 |
| `questionNumbering` | 全卷题号的写法和样子，也可以写预设名，如“圆圈” |
| `metadata` | 文档属性中的年份 `year`、年级 `grade`、地区 `region` 和备注 `note`；年份、年级和地区写 `null` 恢复自动识别，备注写 `null` 删除。`workspace_search` 也按备注找文档 |
| `layout` | `{name}` 套用内置或用户保存的模板，`{from}` 套用另一份 ChalkLee 的模板；知识、带框的正文和各种题目按种类的名称对应模板中的样式，名称和题号前缀不变；模板没有给样子的框和说明、引文等保留文档自己的样子；模板画了样子的标题按模板显示 |
| `palette` | 整套外观换一种颜色，版面不变：`document_style_read` 返回的 `palettes` 中的名称，或 `#RRGGBB`；`null` 恢复模板原色。换模板时保留 |
| `sealLine`、`watermark` | 左页边的密封线：`true` 加上标准的，`false` 去掉，或写 `{look, fields, color, pages}` 加上或修改（没写的不变）。`look` 为 `standard`、`notice`（“密封线内不要答题”）、`dashed`、`solid`、`binding`（“装订线”），`fields` 为线外的填写项（最多 8 项），`pages` 为 `first`（默认）、`odd` 或 `all`，从封面、目录之后算起。正文下方的水印：写文字（最多 20 字）加上或换成文字水印，空字符串去掉；或写 `{text, x, y, size, angle, opacity, color, pages}` 调整（没写的不变）：`x`、`y` 为中心的位置，按正文区域算（0–1 在正文内，超出则进入页边、页眉和页脚处，最远到纸边），`size` 对文字是铺满正文的倍数、对图片是占正文宽度的比例，`angle` 为旋转角度，`opacity` 为深浅，`pages` 为 `all` 或 `first`（封面、目录之后的第一页）。图片水印由老师在排版的“水印”里选择。两者属于文档，换模板时保留 |

CSS 选择器只用[稳定标记](chalklee-format.md#稳定标记)。新写入的 CSS 用到 `.chalklee-` 开头的内部类名时，结果中的 `selectorWarning` 会提醒改写。给题目样式设 `breakBefore: "page"` 可以让每道题另起一页。

### 知识、题目种类和图形

- **表格宽度** 用 `content_update` 的 `{id: 表格id, widthPt: null}` 恢复占满整行。指定宽度时用磅数，窄表用 `align` 设置为 `left`、`center` 或 `right`。各列比例保持不变。题目里的表格可从 `document_questions` 的 `includeContent: true` 结果中取得 id。题干或材料开头的表格自动避开题号，后续表格可左右顶格。
- **图片对齐**：`content_update` 的 `{pictures: "all", align: "left" | "center" | "right"}` 把单独成行的图片统一居左、居中或居右；文字绕排、并排、拖动过位置的和选项、表格中的图片不变。`pictures` 写图片 id 的数组时只改这几张。对齐记在图片上，优先于文档 CSS，不需要用 CSS 对齐图片。
- **段落用途**：`content_update` 的 `{id, role}` 标明段落或标题的用途，供 CSS 按 `[data-role]` 设计样式。
- **知识和带框的正文**：知识要点、方法、注意、易错提醒等知识是一个带 `kind` 的框，能在题库的“知识”中搜到；学习目标、说明同样可以有框，但属于正文，不进题库。`content_insert` 插入 `{"type": "box", "kind": "方法", "label?": "…", "body": […]}`；`content_update` 用 `{wrap: [ids], kind?, label?, style?}` 把正文中相连的段落、公式、表格或图片原样设为一块，用 `{id, kind?, label?, style?}` 改种类、印出的名称或样子，用 `{id, unwrap: true}` 变回正文并保留内容。`label` 省略时印种类的名称，`""` 不印；样子省略时跟着文档里同种类的，文档还没有这一种时按模板配。标题和题目留在外面，框不能嵌套。框样式设 `frame.numbered: true` 时，同一标题的框编为“方法1”“方法2”。
- **题目的种类**：用 `question_update` 的 `attrs.category` 写种类的名称，如“例题”“练习”“变式”“跟踪训练”，文档里没有的按这个名称新增，`null` 或“普通题”是普通题。普通题以外的种类各自编号，例题默认印“例1”、练习印“练习1”；每一种的题号前缀、样子和外框由文档的样式表定，不要把一道题单独放进框。`document_outline` 给出普通题以外的题的 `category`。
- **按节重新编号**：某一节的题号要从 1 重新编时，只在这一节的第一道题上写 `attrs.number: {mode: "auto", start: 1}`，后面的题自动接着编，直到下一道带 `start` 的题；增删、移动题目后仍从这一节的第一道题编起。`start: null` 改回接着前面的题编号，省略时不变。普通题和每一种题目（例1、练习1）各自重新编。小题不能写 `start`。
- **一道题的范围**：几道题共用一段材料（如上海卷大题下的情境材料和接着编号的第 7～11 题）却被分成了单独的题时，`content_update` 用 `{merge: [材料和题目的 ids]}` 把正文中相连的材料和后面的题合成一道题：材料成为题组的材料，小题保留原来的题号（题组 `number` 为 `continue`）。用 `{id: 题组id, split: true}` 拆开这样的题组，材料留在原处，小题变回单独的题，题号不变。带 (1)(2) 小问的题和共用选项的题组不能再并进别的题，也不能拆开。
- **图形**：封面、标题横幅、知识结构图、示意图和分步动画讲解用 `content_insert` 插入 `{"type": "graphic", "svg": "<svg viewBox=…>…</svg>", "printSvg?": "…", "widthPercent?": 60, "caption?": "…"}`，也可以写进 `stem`、`answer`、`analysis`、`material`、框的 `body` 等数组，或用 `question_update` 放进题目的解析。SVG 自带的动画在屏幕上播放，打印、PDF 和 Word 使用 `printSvg`，规则见[文档结构](chalklee-format.md#文档结构)。
- **分页**：需要另起一页时，用 `content_insert` 插入 `{"type": "pageBreak"}`。

### 预览检查

给学生印的试卷和练习默认按学生版排版。对同一份 ChalkLee，给 `document_style_update`、`document_preview` 和 `document_show` 传入相同的 `version`。使用 `"student"` 检查题目分页和作答留白，使用 `"teacher"` 检查答案、解析及备注。排版工具返回的 `version` 可以直接传给后两步。外部调用单独指定版本，普通打开和原稿转换保持原有行为。切换版本只影响查看方式，答案和解析仍在文档里。

用 `document_preview` 检查修改后的实际页面，需要检查卷面结构时可以请求 `html: true`；返回的 HTML 只用于检查，不能代替 `.chalklee` 中的文档树。照着参考排版时传 `compareWith`（PDF 原稿的一页 `{path, page}`，或工作区中的 PNG、JPG 图片 `{path}`），每张截图左边是参考、右边是文档的页面，两者同样高度，便于逐处对照；参考是 PDF 时另返回 `measured`，每页的 `differences` 列出与参考的差别（字号、字体、颜色、左边位置、与上一行的距离、色块和线条，单位磅），`sameText` 是两页对得上的文字处数，两页文字不同时改为并列两边各种文字的样子（`reference`、`page`）。`measure: true` 直接量出 PDF 原稿或 ChalkLee 每页的尺寸 `measured`：各种文字的字号、字体、颜色、行距（`styles`），每一行的基线和左右位置（`lines`），色块、线条和图片（`shapes`），从页面左上角算起；扫描页和图片没有文字层，量不出。除所选页面的截图外，结果中的 `layout` 覆盖全部页面：

| 字段 | 内容 |
| --- | --- |
| `used` | 每页正文的占用比例（0～1） |
| `split` | 从一页延续到下一页的题目和框，`fitsOnPage` 表示一页放得下 |
| `strandedHeadings` | 落在页底、与下文分开的标题 |
| `tooWide` | 超出正文宽度的图片和表格 |
| `unmatchedCss` | 文档 CSS 中在卷面上一个元素也没选中的选择器 |

追加文档中已有的同一段 CSS 会被拒绝。

### 导出

`document_export` 把 PDF、Word 或 EE 文档保存到文档所在的文件夹，重名不覆盖。题目备注默认不导出，`notes: true` 时带上。

- `format` 默认为 `pdf`，传入 `docx` 导出 Word 文档，传入 `wsd` 导出 EE 文档。只有 PDF 支持 `pages`。
- 导出 EE 学生版时，将 `answers` 和 `analysis` 都设为 `false`。文件中不写入答案、解析、备注或仅用于这些内容的图片。
- `answers` 和 `analysis` 控制是否导出答案与解析；`solutionPlacement` 默认为 `after-question`，放在每道题后，传入 `end` 时在卷末另页汇总，保留大题标题、题号和小题号。
- 导出设置不改变文档和编辑区的显示状态。

Word 保留结构化内容、基础文字格式、图片、表格、常见公式、页面设置、框（带边框的单元格）、页眉页脚和标题编号，不转换自定义 CSS、框的 `frame.design` 装饰和图片环绕，分页由 Word 自行决定；无法转换的公式保留原 LaTeX。

EE 文档按 2.08 格式写入题号、选项、常用公式、图片、表格、分栏和基本页眉页脚。复杂图形保存为图片，暂不支持的公式保留为 LaTeX 文本。分页由 EE 决定。

## 转换原稿

外部 AI 应用用自己的工具和模型转换 PDF、DOC、DOCX、EE、LaTeX 和 Markdown，整个过程不调用 ChalkLee 设置中的模型。开始前先调用 `conversion_guide()`，读取与当前应用版本匹配的转换说明（也可以读取资源 `chalklee://authoring`）；每个指南版本只需读取一次。文档格式和 Schema 通过 `conversion_guide({ part: "document" })`、`conversion_guide({ part: "schema" })` 读取，也可参考 [ChalkLee 文档格式](chalklee-format.md)。

```text
conversion_guide → conversion_open({ path })
  → 对照原稿修改返回的底稿：有 start.plan 时改 plan.json，否则改 start.folder；或直接读取 source 自己做整份文档（文件夹或工作区外的 .chalklee）
  ⇄ conversion_deliver({ sessionId, document, preview: true }) 查看真实页面、分页与要处理的问题
  → conversion_deliver({ sessionId, document }) → 返回 tagging → conversion_deliver({ ..., tags })
```

- **建立会话**：先用 `conversion_open({ path })` 建立会话，返回 `sessionId`、原稿在磁盘上的绝对路径 `source`、页数或部分数等。建立后 ChalkLee 中显示“外部 AI 正在转换”，用户可以随时停止；两次调用之间写代码的时间较长，15 分钟内没有调用也不算中断（连接断开仍立即提示）。原稿旁已有这份原稿的 ChalkLee 时返回 `convertsInto`，交付的结果写回那一份。
- **底稿**：原稿的文字能直接读取时（Word、LaTeX、Markdown 和有文字层的 PDF），`conversion_open` 另返回 `start`：ChalkLee 按规则转换（与界面上的“按规则转换”相同，含老师设置的题号标记，不调用模型）整理出的文档，写成文件夹 `start.folder`（`document.json` 每段一行，图片在 `assets/`）。扫描页在用户为外部 AI 选用了文字识别时先用它识别（每次建立会话最多识别约 45 秒，识别过的页按原稿内容缓存，`document_ocr` 再读不再调用识别服务），识别出的页列在 `ocrPages`，也按规则整理进底稿；没来得及识别的页整页保留成图片。`start` 还列出整页保留成图片的页 `imagePages`、截成图片的公式和表格 `formulaPictures`、`tablePictures`，以及程序没把握的地方 `unsure`（带所在题目的 `nodeId`）。推荐外部 AI 对照原稿修改它后交付，能力强的应用也可以不用。没有底稿时（如整份扫描件而没有选用文字识别）返回 `startNote`。
- **按结构交付**：每页都读出了文字时（扫描页经文字识别），底稿文件夹里另有 `plan.json` 和 `source.txt`，路径在 `start.plan`、`start.source`。`source.txt` 是 ChalkLee AI 转换时模型看到的同一份原稿清单，每段一行，标着段落编号和按规则整理的结果；`plan.json` 用同样的写法只写结构，引用清单中的段落，按规则整理对的题用 `{"rules":"R2~R11"}` 这样的简写，读错的字写在 `corrections` 中。原样交付就是底稿；外部 AI 只改分错的结构和读错的字，`conversion_deliver` 的 `document` 传 `plan.json` 的路径，ChalkLee 用 ChalkLee AI 转换的同一套代码组装、修补和检查，没收下的片段按规则整理并在 `problems` 中说明原因。写法见 `conversion_guide({ part: "plan" })`。有整页保留成图片的页时不提供。
- **底稿放在哪里**：默认写在系统临时目录，7 天后清理。应用只能读写自己的任务文件夹时，`conversion_open` 传 `startIn`（本机文件夹的绝对路径），底稿新建在其中，不覆盖已有文件夹；在工作区中时文件夹名以“.”开头，不出现在目录中，完整交付后删除。
- **从原稿裁图**：PDF 原稿交文件夹时，`document.json` 中的图片可以写 `{"type":"image","page":5,"crop":[x,y,宽,高]}`（整页 0–1000，可加 `alt`、`widthPt`），ChalkLee 按转换自己裁图的做法从原稿页面裁出：裁框贴合图形边缘、避开旁边的文字，宽高按原稿上的大小，保存时按打印分辨率从 PDF 重画。`preview: true` 的结果中 `cuts` 列出每张实际裁的范围。
- **没把握处**：底稿中规则没把握的题，正式交付时仍与底稿一模一样的，在 `unsure`（带 `chk_` id）中返回，和检查发现的问题一起退回一次，见下面的“完成交付”。
- **自己读原稿、做好整份文档**：外部 AI 也可以直接从 `source` 路径读取原稿，渲染、OCR、解析文档、切题、裁图或重画题图（SVG `graphic`）、用代码核对都由自己决定，不需要经过 ChalkLee 读取原稿（没有本地解析工具时也可用通用工具 `document_preview` 查看原稿页面）。结果放在工作区外（如临时目录），可以是文件夹或 `.chalklee`。
- **交文件夹**：`document` 可以是含 `document.json`（与 `.chalklee` 中的写法相同）和 `assets/` 的文件夹，ChalkLee 把它打包成 `.chalklee` 后照常检查：清单、图片长度和摘要由程序生成；没有 `manifest.json` 时图片文件名去掉扩展名就是 `assetId`（留有 `manifest.json` 时按其中的对应关系），只收文档引用的图片；没写 `id` 的节点自动补上，缺 `schemaVersion`、`appearance`、日期或标题时按默认值补。
- **用 ChalkLee 的文字识别读扫描页**：用户在 ChalkLee 设置的“外部 AI 连接”中为外部 AI 选用文字识别服务（没选过时沿用 ChalkLee AI 转换所用的服务，那边不用 OCR 时用已添加的第一个），PDF 原稿的 `conversion_open` 另返回 `ocr`（服务名称）。`document_ocr({ path, pages })` 用这个服务识别 PDF 页面，每次 1–5 页，省略 `pages` 时识别前 3 页；每页返回 `markdown`（公式写成 `$...$`，`[[figure_N]]` 标出题图位置）和 `figures`（题图范围 `crop`，按整页 0–1000 计的 `[x, y, 宽, 高]`），识别失败的页返回 `error`。识别过的页按原稿内容和识别服务缓存在本机，再次识别同一页不会调用识别服务。识别结果不经核对，仍要对照原稿页面检查。没有可用的文字识别服务或选了“不用 OCR”时返回说明。
- **预览检查**：交付前用 `conversion_deliver({ sessionId, document, preview: true })` 查看文档在 ChalkLee 中的真实页面，返回截图、总页数、`audit`、全部页面的分页报告 `layout`，以及交付时的检查会问到的地方 `problems`；格式有误时报出与正式交付相同的原因。预览和交付的都是程序修补后的文档，修补改动了文档时另返回 `settledNote`。`html: true` 另返回实际卷面 HTML，便于写文档 CSS。
- **完成交付**：`conversion_deliver({ sessionId, document })` 先像 ChalkLee AI 转换时一样修补文档（合并解析版中重复的题、把题干开头印着的题号写成题号、把各小问的答案解析放到小问下、读出分值等），再检查格式、图片引用和真实排版，格式有误或排版显示不出来时返回原因。然后按原稿文字层（DOC、DOCX、EE、LaTeX、Markdown 按原文段落）核对文字是否都在文档中，并检查题号顺序和题目结构（像是几题共用材料却不在题组里的正文、说到图却没有图的题、没有对应小题的空、显示不出来的公式等）。发现的问题带 `chk_` 开头的 ID 在 `problems` 中返回，和 `unsure` 一起只退回一次：改好再交，或确实不用改的（页眉页脚、水印、印在图里的字、原稿就是这样印的等）在 `keep` 中写 ID 和原因；再交时没有处理的，连同写明的原因，逐处列在文档顶部供用户核对。通过后，文档有题目时先返回 `tagging`，用题目自己的 ID 标好题型、难度和标签（只从 `tagging` 给出的标签中选，对不上的题不打），带 `tags` 再调用一次；都不标传 `tags: { tags: {} }`。没认出学段学科时 `tagging.course` 为 `null`，按题目内容从 `tagging.courses` 中选一个写在 `tags.course`。
- **保存与定位**：结果保存在原稿所在的文件夹；原稿已有转换出的 ChalkLee 时写回那一份，用户改过的内容保留，否则新建，重名时生成副本；原稿来源由 ChalkLee 写入，完整结果在目录中代替原稿。`provenance.anchors` 中 `sourceId` 为 `"original"` 的锚点保留，可用于对比原稿时按段落定位。
- **待核对与草稿**：扫描件没有文字层，公式和数字是否正确也不在核对之列，仍由 AI 自己对照原稿。没把握的地方写进 `checks`（`nodeId`、`question` 或 `page`，加 `reason`），用户在文档顶部逐处核对，交付后 `document_questions` 的 `toCheck` 也带着这些说明。`draft: true` 保存未完成的结果，原稿照常显示；之后在同一会话交完整的文档，写进同一份文档。
- **交付后**：结果是工作区里的普通 ChalkLee，可以用文档工具继续查看和修改；再交一份整份文档时，按校对规则更新同一份文档，保留用户改过的题。

### 中断与接手

stdio 桥接每 15 秒上报一次心跳。断连、45 秒没有收到心跳，或 15 分钟没有转换调用且没有正在执行的转换工具时，任务显示为等待继续；后续的转换调用会接着已有会话继续。收到客户端的取消通知时，已经开始的保存仍会完整结束。

中断后接手时，先读 `conversion_guide`；若之前已改过底稿或生成了未完成的文档（或已通过 `draft: true` 交付），可沿用同一 `sessionId`（或用 `conversion_tasks({ action: "list" })` 查找未停止、未交付的会话）调用 `conversion_deliver` 交付，否则直接调用 `conversion_open` 重新开始。用户已停止的会话不能继续写入。

工具定义见 [`conversionSessionTools.ts`](../apps/desktop/src/main/agent/tools/conversionSessionTools.ts)。

## 返回结果与文档链接

工具通常返回 JSON 文字，预览和原稿读取还会返回图片。`document_show` 等工具返回的 `previewUrl` 可用于在浏览器中打开文档（传 `browser: true` 只返回链接不切换桌面窗口，省略 `path` 打开完整工作区），其中包含本机访问凭据，只供本机客户端使用，不能作为公开的分享链接。

浏览器中可以查看原稿、编辑 ChalkLee，并通过“在 ChalkLee 中打开”回到桌面应用。浏览器和桌面使用同一份文件的版本与保存检查，不支持多人同时编辑。浏览器中能做的事与[远程访问](remote-access.md#在浏览器中能做什么)相同。
