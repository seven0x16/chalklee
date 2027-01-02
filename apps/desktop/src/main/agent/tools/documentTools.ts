import { automaticTags, filterBlockTags, TagOptions } from "./automaticTags";
import { parseOutputPageSelection, type PaperVersion } from "../../../shared/document/output";
import { partProgress } from "./conversionPlan";
import { isConvertibleKind, isHtmlKind, isMarkdownKind } from "../../../shared/document/kinds";
import { SKILLS_FOLDER, isSkillsFolder } from "../../../shared/skills";
import type { ImageContent } from "@earendil-works/pi-ai";
import { Type, type TSchema } from "typebox";
import { schemaText } from "./schemaText";
import { CHALKLEE_BOX_LABEL_MAX_LENGTH, CHALKLEE_COVER_FIELD_MAX_LENGTH, CHALKLEE_TOC_TITLE_MAX_LENGTH, CHALKLEE_TITLE_SOURCE_PATTERN, CHALKLEE_CITATION_MAX_LENGTH, CHALKLEE_NOTE_MAX_LENGTH, CHALKLEE_QUESTION_TITLE_MAX_LENGTH } from "@chalklee/format";
import type { WorkspaceDirectoryNode, WorkspaceNode } from "../../../shared/contracts";
import type { AgentContentPosition } from "../../../shared/agent/documentEditing";
import type { AssistantUiContext } from "../../../shared/agent/assistant";
import { assistantContextLines } from "../../../shared/agent/contextLines";
import { AGENT_DESIGN_GUIDE, agentDesignInternalSelectors, type AgentDesignPatch } from "../../../shared/agent/design";
import { CHALKLEE_WATERMARK_MAX_LENGTH } from "../../../shared/document/paperMarks";
import { AGENT_OPTION_LAYOUTS } from "../../../shared/agent/editing";
import { AGENT_CONTENT_FORMAT, AGENT_DIFFICULTY } from "../content";
import {
  ANSWER_GUIDE, COLLECT_DEDUPE, COLLECT_FILL, TAG_CHOICE, HTML_PAGE_GUIDE, LAYOUT_GUIDE, NEW_QUESTION_APPROACHES, NEW_QUESTION_CHECKS, NEW_QUESTION_FIGURES, NEW_QUESTION_READ,
  PAPER_ELEMENTS_GUIDE, REWRITE_GUIDE, SLIDES_GUIDE
} from "../guides";
import { QUESTION_DIFFICULTY_GUIDE } from "../../../shared/questionBank/search";
import { KNOWLEDGE_EXCLUDED, KNOWLEDGE_GROUPING, KNOWLEDGE_KINDS, KNOWLEDGE_NAMING } from "../../../shared/questionBank/knowledgeMarks";
import { QUESTION_TYPE_MAX_LENGTH } from "../../../shared/questionBank/questionTypes";
import { HTML_PAGE_MAX_CHARS, HTML_PAGE_MAX_STEPS } from "../../workspace/htmlPages";
import { isWorkspaceSkill } from "../../workspace/skills";
import { MOST_OCR_PAGES } from "../../conversion/sourceOcr";
import {
  BOTH, MCP, PathParam, RevisionParam, WITH_PLUGINS, defineTool, displayName, documentRef, output, pictureSources, relative, requireApp, requireExternal, strict, written,
  type ChalkLeeTool, type ToolHost
} from "./toolKit";
import { CHALKLEE_ANSWER_BRACKET_PLACES } from "../../../shared/document/answerBracket";
import { CHALKLEE_DECORATION_PRESETS } from "../../../shared/document/decorationPresets";
import { CHALKLEE_HEADING_PRESETS, chalkLeeHeadingLevelPresets } from "../../../shared/document/headingPresets";
import { CHALKLEE_SOLUTION_PRESETS } from "../../../shared/document/solutionPresets";
import { picturesSideBySide } from "../images";
import { comparePages, describePage, type PageMeasure } from "../../../shared/document/pageMeasure";

/** What an AI is told of an EE document, the one kind in the workspace no one in the app can read. */


const TitleText = (maxLength: number, description?: string) => Type.Union([
  Type.String({ maxLength }), Type.String({ pattern: CHALKLEE_TITLE_SOURCE_PATTERN })
], { description });
const NUMBER_START = Type.Optional(Type.Union([Type.Integer({ minimum: 1 }), Type.Null()], { description: "从这道题起重新编号，1 是从 1 开始；null 改回接着前面的题编号；省略时不变" }));

const Revision = Type.String({ pattern: "^sha256:[a-f0-9]{64}$" });
/** Enough source for any page an agent writes, without flooding a turn with an oversized one. */
const HTML_PREVIEW_CHARS = 200_000;
/** ChalkLee AI's tool results stop at 24,000 characters once encoded, so its longer pages and notes are read in parts. */
const ASSISTANT_SOURCE_CHARS = 18_000;
/** What ChalkLee AI's prompt says about laying out a paper, returned to an external agent with the styles it reads first. */
const EXTERNAL_LAYOUT_HOW_TO = [`排版：${LAYOUT_GUIDE}`, SLIDES_GUIDE, PAPER_ELEMENTS_GUIDE];

/** One part of a page's or note's source, at most `limit` characters as JSON, ending on a line so a later edit can quote it exactly. */
function sourcePart(source: string, offset: number, limit: number) {
  if (offset > source.length) throw new Error(`sourceOffset 超出原文长度（${source.length}）。`);
  let end = offset, used = 0;
  while (end < source.length && used < limit) {
    const code = source.charCodeAt(end++);
    used += code === 34 || code === 92 || code === 9 || code === 10 || code === 13 ? 2 : code < 32 ? 6 : 1;
  }
  if (end < source.length) {
    const line = source.lastIndexOf("\n", end - 1);
    if (line >= offset) end = line + 1;
    else if (end - offset > 1 && source.charCodeAt(end - 1) >= 0xd800 && source.charCodeAt(end - 1) <= 0xdbff) end--;
  }
  return {
    part: source.slice(offset, end),
    paging: {
      ...(offset || end < source.length ? { length: source.length, sourceOffset: offset } : {}),
      ...(end < source.length ? { truncated: true, nextSourceOffset: end } : {})
    }
  };
}
const Color = Type.String({ pattern: "^#[0-9A-Fa-f]{6}$" });
/** The line between columns. */
const ColumnRule = Type.Object({
  style: Type.Union([Type.Literal("solid"), Type.Literal("dashed"), Type.Literal("dotted")], { description: "solid 实线、dashed 虚线、dotted 点线" }),
  widthPt: Type.Optional(Type.Number({ exclusiveMinimum: 0, maximum: 6, description: "默认 0.5pt" })),
  color: Type.Optional(Color)
}, strict);
const OptionLayout = Type.Union(AGENT_OPTION_LAYOUTS.map(layout => Type.Literal(layout)), { description: "选项排列：auto 自动、inline 行内、one-column 一行一项、two-column 一行两项、four-column 一行四项" });
const Spacing = Type.Object({ top: Type.Number({ minimum: 0 }), right: Type.Number({ minimum: 0 }), bottom: Type.Number({ minimum: 0 }), left: Type.Number({ minimum: 0 }) }, strict);
const Frame = Type.Object({
  label: Type.String({ maxLength: 120, description: "默认标题，如“注意”；套用模板时按它对应框" }),
  design: Type.Optional(Type.Union(["line", "ribbon", "fold", "dashed", "rail", "double", "band"].map(value => Type.Literal(value)), { description: "造型：line 素线、ribbon 书签、fold 折角、dashed 信笺、band 题头、double 双线" })),
  labelPosition: Type.Optional(Type.Union(["top-left", "top-center", "left"].map(value => Type.Literal(value)))),
  labelStyle: Type.Optional(Type.Union([Type.Literal("plain"), Type.Literal("filled")], { description: "filled 为色块标题，plain 为文字标题" })),
  accentColor: Type.Optional(Color),
  numbered: Type.Optional(Type.Boolean({ description: "true：这种框按标题单独编号（方法1、方法2），标题写“方法”即可；false：老师关掉了单独编号。题目的题号由它的种类定，不用框编" })),
  numberStyle: Type.Optional(Type.Union(["arabic", "chinese", "sub"].map(value => Type.Literal(value)), { description: "单独编号的写法：arabic 方法1（默认）；chinese 题型一；sub 变式1-1，接着前一个单独编号的框编" })),
  numberBrackets: Type.Optional(Type.Boolean({ description: "true：单独编号的标题和编号印在【】里，如【例1】" }))
}, strict);
const ParagraphLook = Type.Object(Object.fromEntries(Object.entries({
  fontFamilies: Type.Array(Type.String({ minLength: 1, maxLength: 80 }), { minItems: 1, maxItems: 8 }),
  fontSizePt: Type.Number({ minimum: 5, maximum: 72 }),
  fontWeight: Type.Union([Type.Literal("normal"), Type.Literal("bold")]),
  italic: Type.Boolean(), underline: Type.Boolean(), color: Color,
  textAlign: Type.Union([Type.Literal("left"), Type.Literal("center"), Type.Literal("right"), Type.Literal("justify")]),
  lineHeight: Type.Number({ minimum: .8, maximum: 4 }),
  spaceBeforePt: Type.Number({ minimum: 0, maximum: 144 }), spaceAfterPt: Type.Number({ minimum: 0, maximum: 144 }),
  firstLineIndentPt: Type.Number({ minimum: -144, maximum: 144 }),
  indentLeftPt: Type.Number({ minimum: 0, maximum: 144 }), indentRightPt: Type.Number({ minimum: 0, maximum: 144 }),
  firstLineIndentChars: Type.Number({ minimum: -20, maximum: 20, description: "首行缩进几个字符，首行缩进 2 字符写 2，负数为悬挂缩进；随字号变，缩进都优先这样写" }),
  indentLeftChars: Type.Number({ minimum: 0, maximum: 20, description: "左缩进几个字符" }), indentRightChars: Type.Number({ minimum: 0, maximum: 20, description: "右缩进几个字符" }),
  background: Color,
  border: Type.Object({ style: Type.Union(["solid", "dashed", "dotted", "none"].map(value => Type.Literal(value))), widthPt: Type.Number({ minimum: 0, maximum: 12 }), color: Color }, strict),
  borderSides: Type.Array(Type.Union(["top", "right", "bottom", "left"].map(value => Type.Literal(value))), { minItems: 1, maxItems: 4, description: "border 画在哪几边，如只画下边线写 [\"bottom\"]；不写为四边" }),
  borderRadiusPt: Type.Number({ minimum: 0, maximum: 144 }),
  paddingPt: Type.Object({ top: Type.Number({ minimum: 0 }), right: Type.Number({ minimum: 0 }), bottom: Type.Number({ minimum: 0 }), left: Type.Number({ minimum: 0 }) }, strict),
  fitWords: Type.Boolean({ description: "有底色或边框时：true 只有文字那么宽，按 textAlign 居左、居中或居右；默认与正文同宽" }),
  pageBreakBefore: Type.Boolean(), keepWithNext: Type.Boolean(),
  number: Type.Object(Object.fromEntries(Object.entries({
    fontFamilies: Type.Array(Type.String({ minLength: 1, maxLength: 80 }), { minItems: 1, maxItems: 8 }), fontSizePt: Type.Number({ minimum: 5, maximum: 72 }),
    fontWeight: Type.Union([Type.Literal("normal"), Type.Literal("bold")]), italic: Type.Boolean(), underline: Type.Boolean(), color: Color
  }).map(([key, schema]) => [key, Type.Optional(Type.Union([schema, Type.Null()]))])), { ...strict, description: "只用于 h1–h6：标题编号（“第一讲”“一、”或自动编号）与标题文字不同的字体、字号、颜色等；没写的不变，null 与标题文字一样" }),
  css: Type.String({ maxLength: 4000, description: "上面字段说不了的装饰，写 CSS 声明（不带选择器）" })
}).map(([key, schema]) => [key, Type.Optional(Type.Union([schema, Type.Null()]))])), strict);
/** How the words of a block, a question or one paragraph are written. */
const BlockText = { fontFamilies: ParagraphLook.properties.fontFamilies, fontSizePt: ParagraphLook.properties.fontSizePt, fontWeight: ParagraphLook.properties.fontWeight, italic: ParagraphLook.properties.italic,
  underline: ParagraphLook.properties.underline, color: ParagraphLook.properties.color, lineHeight: ParagraphLook.properties.lineHeight };
const TableDrawing = {
  headerFill: Type.Optional(Type.Union([Color, Type.Null()], { description: "表头底色 #RRGGBB，任何样子都可以加，深色上自动印白字；null 按样子自己的" })),
  lineWidthPt: Type.Optional(Type.Union([Type.Number({ minimum: .25, maximum: 6 }), Type.Null()], { description: "普通线的粗细，磅，默认 0.75；三线表、外框的粗线按比例一起变" })),
  cellPaddingPt: Type.Optional(Type.Union([Type.Number({ minimum: 0, maximum: 24 }), Type.Null()], { description: "格内文字上下的留白，磅，默认 3.75；左右再多 1.5" })),
  outline: Type.Optional(Type.Union([Type.Boolean(), Type.Null()], { description: "false：不画外框，只留格子之间的线（grid、header 可用）" })),
  headerWords: Type.Optional(Type.Union([Type.Object({ fontFamilies: ParagraphLook.properties.fontFamilies, fontSizePt: ParagraphLook.properties.fontSizePt, fontWeight: ParagraphLook.properties.fontWeight, color: ParagraphLook.properties.color }, strict), Type.Null()],
    { description: "表头文字的字体、字号、粗细和颜色；没写的不变，某项 null 去掉，整个 null 恢复" })),
  cellAlign: Type.Optional(Type.Union([Type.Literal("header"), Type.Literal("all"), Type.Null()], { description: "格内文字居中：header 只表头、all 全部；自己设了对齐的段落不变；null 靠左" }))
};
const SolutionLabel = Type.String({ minLength: 1, maxLength: 8, pattern: "^[^\\u0000-\\u001f<>\"\\\\]+$" });
const NUMBER_LOOKS = ["filled", "duo", "slash", "pill", "outline"];
const BoxStyle = Type.Object({
  backgroundColor: Type.Optional(Color),
  border: Type.Optional(Type.Object({ style: Type.Union(["solid", "dashed", "dotted", "none"].map(value => Type.Literal(value))), widthPt: Type.Number({ minimum: 0, maximum: 6 }), color: Color }, strict)),
  borderRadiusPt: Type.Optional(Type.Number({ minimum: 0, maximum: 24 })),
  paddingPt: Type.Optional(Spacing),
  textFlush: Type.Optional(Type.Literal(true, { description: "框里的文字与正文左右对齐，边线和底色按 paddingPt 伸到正文外" })),
  spaceBeforePt: Type.Optional(Type.Number({ minimum: 0 })), spaceAfterPt: Type.Optional(Type.Number({ minimum: 0 })),
  breakInside: Type.Optional(Type.Union([Type.Literal("auto"), Type.Literal("avoid")], { description: "avoid：框尽量不跨页（如例题）" })),
  frame: Type.Optional(Frame),
  name: Type.Optional(Type.String({ minLength: 1, maxLength: 40, description: "老师看到的样式名，如“方格纸”“课堂小提示”" })),
  text: Type.Optional(Type.Object({
    fontFamilies: Type.Optional(Type.Array(Type.String({ minLength: 1, maxLength: 80 }), { minItems: 1, maxItems: 8 })), fontSizePt: Type.Optional(Type.Number({ minimum: 5, maximum: 72 })),
    fontWeight: Type.Optional(Type.Union([Type.Literal("normal"), Type.Literal("bold")])), italic: Type.Optional(Type.Boolean()), underline: Type.Optional(Type.Boolean()), color: Type.Optional(Color),
    lineHeight: Type.Optional(Type.Number({ minimum: .8, maximum: 4 })),
    textAlign: Type.Optional(Type.Union([Type.Literal("left"), Type.Literal("center"), Type.Literal("right"), Type.Literal("justify")])),
    spaceBeforePt: Type.Optional(Type.Number({ minimum: 0, maximum: 144 })), spaceAfterPt: Type.Optional(Type.Number({ minimum: 0, maximum: 144 })),
    firstLineIndentChars: Type.Optional(Type.Number({ minimum: -20, maximum: 20 })), indentLeftChars: Type.Optional(Type.Number({ minimum: 0, maximum: 20 })), indentRightChars: Type.Optional(Type.Number({ minimum: 0, maximum: 20 }))
  }, { ...strict, description: "框里文字和段落的样子，不写的跟正文一样；缩进以字符计，首行缩进 2 字符写 firstLineIndentChars: 2" })),
  appliesTo: Type.Optional(Type.Array(Type.String({ minLength: 1, maxLength: 20 }), { maxItems: 40, description: "适用于：套用模板或新加种类时，名称含其中一个词的种类用它，如 [\"方法\",\"技巧\"]；改模板时用" })),
  css: Type.Optional(Type.String({ maxLength: 20000, description: "只作用于这个样式的框的装饰 CSS：每个选择器以 [data-chalklee-box] 开头，可接 > [data-chalklee-frame-label]（标题）、> [data-chalklee-frame-decoration]（覆盖整个框的装饰层，可用 ::before、::after）或框里的内容；这种框里题目的答案解析要与全文不同时，在 [data-chalklee-box] 上设 --design-solution-* 变量；规则同文档 CSS，见 document_style_read 的 guide.boxStyle" }))
}, strict);
const RunningLineStyle = Type.Object({
  fontSizePt: Type.Optional(Type.Number({ minimum: 6, maximum: 24 })), color: Type.Optional(Color),
  fontWeight: Type.Optional(Type.Union([Type.Literal("normal"), Type.Literal("bold")])),
  letterSpacingEm: Type.Optional(Type.Number({ minimum: 0, maximum: 1, description: "字距，单位 em" })),
  fontFamilies: Type.Optional(Type.Array(Type.String({ minLength: 1, maxLength: 80 }), { minItems: 1, maxItems: 8, description: "这一行自己的字体，不写用页眉页脚共同的字体" })),
  gapPt: Type.Optional(Type.Number({ minimum: 0, maximum: 60, description: "与正文的距离，默认随页边距取 4–12" })),
  rule: Type.Optional(Type.Object({
    style: Type.Optional(Type.Union(["solid", "dashed", "dotted", "double"].map(value => Type.Literal(value)), { description: "默认 solid；double 为两条细线" })),
    widthPt: Type.Optional(Type.Number({ minimum: .25, maximum: 3, description: "默认 0.5；double 时为每条线的粗细" })), color: Type.Optional(Color),
    bothSides: Type.Optional(Type.Boolean({ description: "文字上下各一条线" }))
  }, strict)),
  pageNumber: Type.Optional(Type.Object({
    look: Type.Union(["circle", "ring", "square", "pill", "halo", "oval"].map(value => Type.Literal(value)), { description: "circle 实心圆、ring 圆圈、square 实心方块、pill 横向胶囊、halo 实心圆外套一圈断开的细环、oval 实心椭圆，数字居中，实心的数字默认白色" }),
    color: Type.Optional(Color),
    textColor: Type.Optional(Color), textWeight: Type.Optional(Type.Union([Type.Literal("normal"), Type.Literal("bold")], { description: "数字的粗细，默认 bold" }))
  }, { ...strict, description: "{page} 印成页码章；不写为普通数字" }))
}, strict);
const RunningText = Type.Object({
  left: Type.Optional(Type.String({ maxLength: 200 })), center: Type.Optional(Type.String({ maxLength: 200 })), right: Type.Optional(Type.String({ maxLength: 200 })),
  outer: Type.Optional(Type.String({ maxLength: 200, description: "写在外侧页边里（右页边；奇偶页不同时双数页在左页边），居中，离纸边至少 10 毫米，如书的页码" }))
}, strict);
const RunningLine = Type.Object({
  left: Type.Optional(Type.String({ maxLength: 200 })), center: Type.Optional(Type.String({ maxLength: 200 })), right: Type.Optional(Type.String({ maxLength: 200 })),
  outer: Type.Optional(Type.String({ maxLength: 200, description: "写在外侧页边里（右页边；奇偶页不同时双数页在左页边），居中，离纸边至少 10 毫米，如书的页码" })),
  rule: Type.Optional(Type.Boolean({ description: "页眉下方或页脚上方的细线；写了 style 时以 style.rule 为准" })),
  style: Type.Optional(Type.Union([RunningLineStyle, Type.String({ minLength: 1, maxLength: 20, description: "也可以是预设名称，如“双线”“上下线”，见 guide.paperElements" })],
    { description: "这一行的外观：字号、颜色、字重、字距和横线，不改文字；没写的项沿用 headerFooter 的共用设置" }))
}, strict);
const Version = Type.Optional(Type.Union([Type.Literal("student"), Type.Literal("teacher")], {
  description: "仅用于 ChalkLee。排试卷、练习默认用 student（学生版，隐藏答案、解析和备注，保留作答留白）。老师指定教师版、要讲评或检查答案解析时用 teacher。排版、预览和打开传同一个版本。"
}));

/** Keep the file and local access fragment intact when opening the same paper in a browser. */
function versionedPreview(url: string | undefined, version?: PaperVersion) {
  if (!url || !version || !URL.canParse(url)) return {};
  const link = new URL(url);
  link.searchParams.set("version", version);
  return { previewUrl: link.href };
}

const StyleUpdate = Type.Object({
  path: PathParam, expectedRevision: RevisionParam, version: Version,
  design: Type.Optional(Type.Union([Type.Object({ name: Type.Optional(Type.String({ maxLength: 180 })), css: Type.String({ maxLength: 100_000 }) }, strict), Type.Null()])),
  cssEdits: Type.Optional(Type.Array(Type.Object({ find: Type.String({ minLength: 1, maxLength: 20_000 }), replace: Type.String({ maxLength: 20_000 }) }, strict), { minItems: 1, maxItems: 30 })),
  appendCss: Type.Optional(Type.String({ minLength: 1, maxLength: 20_000 })),
  body: Type.Optional(Type.Object({
    chineseFont: Type.Optional(Type.Union([Type.String({ minLength: 1, maxLength: 80 }), Type.Null()], { description: "正文中文字体（宋体、楷体、仿宋、黑体、微软雅黑、霞鹜文楷、思源粗黑或本机字体，null 恢复默认）" })),
    latinFont: Type.Optional(Type.Union([Type.String({ minLength: 1, maxLength: 80 }), Type.Null()], { description: "正文英文字体，也管数字（Times New Roman、Computer Modern 或本机字体，“与中文字体相同”，null 恢复默认）" })),
    fontSizePt: Type.Optional(Type.Number({ minimum: 5, maximum: 72, description: "正文字号（pt）：小五 9、五号 10.5、小四 12、四号 14、三号 16" })),
    lineHeight: Type.Optional(Type.Number({ minimum: .8, maximum: 4, description: "正文行距倍数，默认约 1.49；按国标 GB 40070-2021 初高中小四用 1.75、小学三四年级四号用 1.85、小学一二年级三号用 1.9" })),
    paragraphSpaceAfterPt: Type.Optional(Type.Number({ minimum: 0, maximum: 72, description: "正文段后间距（pt），0 为无" })),
    color: Type.Optional(Color)
  }, strict)),
  page: Type.Optional(Type.Object({
    size: Type.Optional(Type.Union(["A4", "A3", "B4", "B5", "8开", "16开", "大16开", "Letter", "slide", "custom"].map(value => Type.Literal(value)), { description: "custom 配 widthPt、heightPt；slide 为 16:9 课件，配 orientation:\"landscape\"，960×540pt" })),
    orientation: Type.Optional(Type.Union([Type.Literal("portrait"), Type.Literal("landscape")])),
    widthPt: Type.Optional(Type.Number({ minimum: 144, maximum: 14400 })), heightPt: Type.Optional(Type.Number({ minimum: 144, maximum: 14400 })),
    columnCount: Type.Optional(Type.Integer({ minimum: 1, maximum: 12 })), columnGapPt: Type.Optional(Type.Number({ minimum: 0 })),
    columnRule: Type.Optional(Type.Union([ColumnRule, Type.Null()], { description: "整份分栏时栏间的分隔线；null 不要" })),
    titleAcrossColumns: Type.Optional(Type.Boolean({ description: "整份分栏时大标题（连同下面的副标题、姓名班级行）横跨各栏，内容在它下面分栏；false 排在左栏里。从一栏改成多栏时默认 true" })),
    printBackground: Type.Optional(Type.Boolean()),
    differentOddEven: Type.Optional(Type.Boolean({ description: "奇偶页不同，双面印刷装订成书时用：双数页（书的左手页）是单数页左右对调——marginsPt.left 是装订一侧（内侧）、right 是外侧；页眉页脚左右对调，页码始终在外侧，headerFooter.evenHeader、evenFooter 可另写双数页的文字；false 关闭" })),
    marginsPt: Type.Optional(Type.Object({
      top: Type.Optional(Type.Number({ minimum: 0, maximum: 360 })), right: Type.Optional(Type.Number({ minimum: 0, maximum: 360 })),
      bottom: Type.Optional(Type.Number({ minimum: 0, maximum: 360 })), left: Type.Optional(Type.Number({ minimum: 0, maximum: 360 }))
    }, strict)),
    // Models often write a margin straight on the page; it means the same as marginsPt.
    ...Object.fromEntries(["top", "right", "bottom", "left"].map(side => [side, Type.Optional(Type.Number({ minimum: 0, maximum: 360, description: `同 marginsPt.${side}` }))]))
  }, strict)),
  metadata: Type.Optional(Type.Object({
    year: Type.Optional(Type.Union([Type.Integer({ minimum: 1990, maximum: 2100 }), Type.Null()])),
    grade: Type.Optional(Type.Union([Type.Integer({ minimum: 1, maximum: 12 }), Type.Null()])),
    region: Type.Optional(Type.Union([Type.String({ maxLength: 32 }), Type.Null()], { description: "省份或省份/城市，如浙江、浙江/杭州、上海，null 恢复自动识别" })),
    subject: Type.Optional(Type.Union([Type.String({ maxLength: 20 }), Type.Null()])),
    note: Type.Optional(Type.Union([Type.String({ maxLength: CHALKLEE_NOTE_MAX_LENGTH }), Type.Null()])),
    citation: Type.Optional(Type.Union([Type.String({ maxLength: CHALKLEE_CITATION_MAX_LENGTH + 2 }), Type.Null()]))
  }, strict)),
  hideCitations: Type.Optional(Type.Boolean({ description: "true：不显示、不打印、不导出题号后的出处（保留在题目上）；false：恢复显示" })),
  citationStyle: Type.Optional(Type.Union([Type.Object({
    look: Type.Optional(Type.Union(["paren", "bracket", "small", "tag", "outline"].map(value => Type.Literal(value)), { description: "paren 括号（2018 蛟川二模）（默认）；bracket 方括号【2018 蛟川二模】；small 括号里的小一号灰字；tag 标签：字印在它颜色的浅色小块上；outline 描边：细线圆角框" })),
    color: Type.Optional(Type.String({ pattern: "^#[0-9a-fA-F]{6}$", description: "颜色 #RRGGBB；不写时括号跟正文同色，小字灰色，标签和描边用模板主色" }))
  }, strict), Type.Null()], { description: "题号后出处的样子（没写的不变），null 恢复圆括号" })),
  answerBracket: Type.Optional(Type.Union(CHALKLEE_ANSWER_BRACKET_PLACES.map(({ id }) => Type.Literal(id)), { description: "选择题、判断题的作答括号印在哪里，全文一起变，题干文字不改：stem 题干里原来的地方（默认）；right 题干末行靠右；beforeNumber 题号前，写作“（　　）1.”，题干没写括号的选择题、判断题也印上，用横线代替括号的中文题除外。句子中间的括号不动" })),
  answerBracketWidth: Type.Optional(Type.Union([Type.Number({ minimum: 1, maximum: 8 }), Type.Null()], { description: "作答括号里留几个字宽（老师说“括号宽一点”“窄一点”“统一括号宽度”），全文一起变，题干文字不改；null 按题干里各自的空格，题号前为 2" })),
  answersInStem: Type.Optional(Type.Union([Type.Object({ color: Type.Optional(Type.Union([Color, Type.Null()])), fontWeight: Type.Optional(Type.Union([Type.Literal("normal"), Type.Literal("bold")])) }, strict), Type.Null()], { description: "教师版答案填进题中（老师说“答案写在括号里”“红色答案”“教师用书那样”）：选择题、判断题的字母印进作答括号，填空题的答案印在横线上，默认红色，题下的【答案】就不再印，解析照常；学生版和答案放在文档末尾时不显示。只填得进的才填：括号里是字母或√×，横线数与答案份数对得上，其余照常印在题下。题干文字不改。fontWeight 写 normal 时不加粗（默认加粗）。{} 打开，null 关闭" })),
  subquestionSolutions: Type.Optional(Type.Union([Type.Literal("each"), Type.Literal("together")], { description: "题组里各小题的答案解析印在哪里，全文一起变（老师说“解析放到每个小题下面”用 each）：together 一起排在大题末尾（默认）；each 紧跟在各小题下面，小题并排时也在自己那一栏" })),
  solutionLabels: Type.Optional(Type.Union([Type.Object({ answer: Type.Optional(Type.Union([SolutionLabel, Type.Null()])), analysis: Type.Optional(Type.Union([SolutionLabel, Type.Null()])),
    place: Type.Optional(Type.Union([Type.Literal("number"), Type.Literal("close"), Type.Literal("words")], { description: "标签的位置：number 在题号下方，文字与题干对齐；close 在题号下方，文字紧跟标签（如“解：由题意…”）；words 与题干对齐（默认）" })),
    words: Type.Optional(Type.Union([Type.Object({ fontFamilies: ParagraphLook.properties.fontFamilies, fontSizePt: ParagraphLook.properties.fontSizePt, fontWeight: ParagraphLook.properties.fontWeight, italic: ParagraphLook.properties.italic, color: ParagraphLook.properties.color }, strict), Type.Null()],
      { description: "标签的字体、字号、粗细和颜色（老师说“【解析】用红色、不加粗”），盖过 solutionLook 的；没写的不变，某项 null 去掉，整个 null 恢复" })) }, strict), Type.Null()],
    { description: "答案、解析前印的标签文字，全文一起变（老师说“解析改成解：”写 {analysis:\"解：\"}）；没写的不变，null 恢复“答案”“解析”。样子用 solutionLook，不要用 CSS 的 content 另画标签" })),
  answerSpaceStyle: Type.Optional(Type.Union([Type.Literal("lines"), Type.Literal("blank"), Type.Null()], { description: "学生版和不印答案解析时，解答题下自动留出的留白画成 lines 横线或 blank 空白，全文一起变；null 照文档里多数留白，没有时语文、英语、历史、地理、政治用横线，其他学科空白" })),
  answerSpaceAmount: Type.Optional(Type.Union([Type.Literal("less"), Type.Literal("normal"), Type.Literal("more")], { description: "自动留白多少（老师说“留白太多”“作答区太多”“行数太多”“卷子页数太多”用 less，“不够写”用 more）：less 少、normal 适中（默认）、more 多，全文一起变；题目自己的留白不变，只改某几道题用 question_update 的 roomCm。改完用 document_preview 看学生版页数" })),
  tableStyle: Type.Optional(Type.Union([Type.Object({
    look: Type.Optional(Type.Union(["grid", "threeLine", "header", "stripes", "frame", "document"].map(value => Type.Literal(value)), { description: "document 换回文档自己的 CSS 画的样子（designedLooks 里有 tables 时）；grid 网格：处处细线（默认）；threeLine 三线表：上下粗线、表头下细线，没有竖线；header 表头：表头印在浅色底上、字加粗；stripes 斑马：只有横线，隔行浅底；frame 外框：粗外框、细内线" })),
    color: Type.Optional(Type.String({ pattern: "^#[0-9a-fA-F]{6}$", description: "颜色 #RRGGBB；不写时网格、三线、外框为近黑色，表头和斑马用模板主色" })),
    header: Type.Optional(Type.Union(["row", "column", "both", "none"].map(value => Type.Literal(value)), { description: "表头在哪：row 首行（默认）、column 首列、both 首行和首列、none 没有；网格和外框不区分表头" })),
    filled: Type.Optional(Type.Boolean({ description: "true：表头和斑马的表头改成颜色本身作底、白字" })),
    ruled: Type.Optional(Type.Boolean({ description: "true：三线表的各行之间加细线" })),
    ...TableDrawing
  }, strict), Type.Null()], { description: "全文表格的样子（没写的不变），单独设过样子的表格和不画线的表格不受影响；null 恢复细线网格" })),
  pictureAlign: Type.Optional(Type.Union(["left", "center", "right"].map(value => Type.Literal(value)), { description: "全文图片放在哪（老师说“图片都居中”）：单独成行的图片和图片行都居左、居中或居右，以后插入的图片也这样；文字绕排、并排、拖动过位置的和选项、表格里的图不变。只改几张用 content_update 的 {pictures:[ids], align}" })),
  tableAlign: Type.Optional(Type.Union(["left", "center", "right"].map(value => Type.Literal(value)), { description: "全文表格放在哪（老师说“表格都居中”）：比正文窄的表格居左、居中或居右，以后插入的表格也这样，不画线的表格不变；占满整行的表格看不出变化。只改一张用 content_update 的 {id:表格id, align}" })),
  showDifficulty: Type.Optional(Type.Boolean({ description: "true：在题号后印题目难度，易一颗★到难五颗★；false：不印（默认）" })),
  difficultyStyle: Type.Optional(Type.Union([Type.Object({
    look: Type.Optional(Type.Union(["stars", "rated", "dots", "meter", "words", "tag"].map(value => Type.Literal(value)), { description: "stars 星号 ★★★（默认）；rated 五星 ★★★☆☆；dots 圆点 ●●●○○；meter 色条：五格填到它的难度；words 文字〔中档〕；tag 标签：同样的字印在小色块上" })),
    color: Type.Optional(Type.String({ pattern: "^#[0-9a-fA-F]{6}$", description: "一种颜色 #RRGGBB，取代按难度着色；不写时星号、圆点、色条、文字跟正文同色，标签用模板主色" })),
    colorBy: Type.Optional(Type.Literal("level", { description: "level：按难度着色，易蓝、较易绿、中档金、较难橙、难红，取代 color" }))
  }, strict), Type.Null()], { description: "印出难度的样子（没写的不变），null 恢复黑色星号；要印出来还需 showDifficulty:true" })),
  boxStyles: Type.Optional(Type.Record(Type.String({ pattern: "^[A-Za-z0-9._-]{1,80}$" }), Type.Union([BoxStyle,
    Type.String({ minLength: 1, maxLength: 40, description: "也可以是预设框样式的名称（如“方格纸”“便签”，见 guide.boxStyle）" }),
    Type.Null()]), { description: "按名称新增或替换框样式，null 删除未使用的样式；再用 content_update 的 {id:框id, style} 给框换上。例题、变式训练等给一道题加框也用框" })),
  questionStyles: Type.Optional(Type.Record(Type.String({ pattern: "^[A-Za-z0-9._-]{1,80}$" }), Type.Union([Type.Object({
    gapPt: Type.Optional(Type.Number({ minimum: 0 })),
    spaceBeforePt: Type.Optional(Type.Number({ minimum: 0 })), spaceAfterPt: Type.Optional(Type.Number({ minimum: 0 })),
    breakInside: Type.Optional(Type.Union([Type.Literal("auto"), Type.Literal("avoid")])),
    breakBefore: Type.Optional(Type.Union([Type.Literal("auto"), Type.Literal("page")], { description: "page：用这个样式的每道题另起一页（课件一页一题）" })) }, strict), Type.Null()]),
    { description: "按名称新增或替换题目样式（只管题内间距、题前题后的空白和换页），再用 question_update 的 styleRef 给需要的题使用；null 删除未使用的样式" })),
  boxStyleRef: Type.Optional(Type.Union([Type.String(), Type.Null()], { description: "没有指定样式的框使用的样式名" })),
  paragraphStyles: Type.Optional(Type.Record(Type.String({ pattern: "^(body|h[1-6]|role\\.[A-Za-z0-9_-]{1,40}|q\\.(stem|option|answer|analysis)|q\\.[0-9]{1,2}(\\.(stem|option|answer|analysis))?)$" }),
    Type.Union([Type.Object({ ...ParagraphLook.properties, name: Type.Optional(Type.Union([Type.String({ maxLength: 20 }), Type.Null()], { description: "只用于 role.*：改这种段落的名字，如把“说明”改叫“提示”，null 恢复" })) }, strict), Type.Null()]), { description: "每种段落的样子，与排版面板相同，见 guide.paragraphStyles：body 正文、h1 大标题、role.subtitle 副标题、h2–h6 标题 1～标题 5、role.note 说明等、q.stem/q.option/q.answer/q.analysis 普通题的题干选项答案解析、q.2 例题整道题的文字、q.2.answer 例题的答案……普通题单独设过（已有 q.1 开头的键）时写 q.1、q.1.stem，别的种类不受影响；字段给 null 去掉，整项 null 恢复默认" })),
  classes: Type.Optional(Type.Record(Type.String({ pattern: "^([1-9]|1[0-9]|20)$" }), Type.Union([Type.Object({
    look: Type.Optional(Type.String({ minLength: 1, maxLength: 20, description: "整套换成模板的某类样式：题号、外框、文字、答案解析一起换，名字和前缀不变。写 document_style_read 的 template.classes 中的名称，如“三类”；同时写的其他字段在它之上再改" })),
    solutionLook: Type.Optional(Type.Union([Type.String({ minLength: 1, maxLength: 20 }), Type.Null()], { description: "这种题自己的答案解析样式，名称同 solutionLook；null 跟随全文" })),
    optionLayout: Type.Optional(OptionLayout),
    name: Type.Optional(Type.String({ minLength: 1, maxLength: 20, description: "给这一种改名，如“练习”改叫“跟踪训练”" })),
    remove: Type.Optional(Type.Literal(true, { description: "删除这一种，它的题变回普通题；只在老师要求时用" })),
    appliesTo: Type.Optional(Type.Array(Type.String({ minLength: 1, maxLength: 20 }), { maxItems: 40, description: "适用于：改模板时写，题的种类名含其中一个词就用这一类样式" })),
    label: Type.Optional(Type.Union([Type.String({ maxLength: 8 }), Type.Null()], { description: "题号前缀，如“例”“变式”“练习”，\"\" 不印前缀" })),
    numberStyle: Type.Optional(Type.Union(["plain", "dot", "comma", "paren", "circle", "chinese", "sub"].map(value => Type.Literal(value)).concat([Type.Null() as never]), { description: "数字写法：plain 1、dot 1.、comma 1、、paren (1)、circle ①、chinese 一、sub 1-1（接着前面最近一道别种题的号数，如变式1-1）" })),
    brackets: Type.Optional(Type.Union([Type.Boolean(), Type.Null()], { description: "用【】括起，如【例1】" })),
    numberLook: Type.Optional(Type.Union([...NUMBER_LOOKS, "document"].map(value => Type.Literal(value)).concat([Type.Null() as never]), { description: "题号画成一块：filled 色块、duo 双色（前缀在底色上、数字在白底上）、slash 斜标（前缀和数字各一种颜色）、pill 胶囊、outline 描边；null 是文字；document 换回本文档原来自己设计的题号（见 designedLooks）。画成一块时不加【】" })),
    color: Type.Optional(Type.Union([Color, Type.Null()], { description: "数字的颜色" })),
    labelColor: Type.Optional(Type.Union([Color, Type.Null()], { description: "前缀的颜色" })),
    numberWords: Type.Optional(Type.Union([Type.Object({ fontFamilies: ParagraphLook.properties.fontFamilies, fontSizePt: ParagraphLook.properties.fontSizePt, fontWeight: ParagraphLook.properties.fontWeight, italic: ParagraphLook.properties.italic }, strict), Type.Null()],
      { description: "题号的字体、字号、粗细、斜体；没写的不变，null 恢复。颜色用 color、labelColor" })),
    solutionFill: Type.Optional(Type.Union([Color, Type.Null()], { description: "这种题的答案和解析铺的底色；null 按答案解析样式" })),
    solutionSpacePt: Type.Optional(Type.Union([Type.Number({ minimum: 0, maximum: 72 }), Type.Null()], { description: "这种题的答案解析与题目隔开多少磅，0 紧跟在题目下一行；null 按默认" })),
    groundScope: Type.Optional(Type.Union([Type.Literal("asked"), Type.Null()], { description: "这种题的底色（paragraphStyles 的 q.N 的 background）铺在哪：asked 只铺题干和选项，答案解析不铺；null 整道题" })),
    spaceBeforePt: Type.Optional(Type.Union([Type.Number({ minimum: 0, maximum: 144 }), Type.Null()], { description: "题间距：每道题前留出的空，单位磅；普通题的是全卷的，别的种类不写时跟它；null 回到默认" })),
    frame: Type.Optional(Type.Union([BoxStyle, Type.String({ minLength: 1, maxLength: 80, description: "boxStyles 中已有的样式名，或预设框样式的名称（见 guide.boxStyle）" }), Type.Null()], { description: "这种题每道题的外框；题号照常在题干前，框的标题处只印题目的小标题（question_update 的 title）；null 不画框" }))
  }, strict), Type.Null()]), { description: "每种题目的题号和外框，键是 document_style_read 的 classes 中的数字（\"1\" 普通题、\"2\" 通常是例题，看 name）。null 去掉这种题自己的设置。一道题是哪一种用 question_update 的 category" })),
  headerFooter: Type.Optional(Type.Union([Type.Object({
    header: Type.Optional(RunningLine), footer: Type.Optional(RunningLine),
    differentFirstPage: Type.Optional(Type.Boolean({ description: "首页（如封面）不显示页眉页脚" })),
    evenHeader: Type.Optional(RunningText), evenFooter: Type.Optional(RunningText),
    fontFamilies: Type.Optional(Type.Array(Type.String({ minLength: 1 }), { minItems: 1, maxItems: 6 })),
    fontSizePt: Type.Optional(Type.Number({ minimum: 6, maximum: 24 })), color: Type.Optional(Color), ruleColor: Type.Optional(Color)
  }, strict), Type.Null()], { description: "完整替换页眉页脚；文字中 {page}、{pages}、{title} 自动替换为页码、总页数、文档标题，{chapter}、{section} 为这一页所在的大标题（h1）和标题 1（h2）；null 恢复页脚居中“第 N 页／共 M 页”，{} 不显示" })),
  headingNumbering: Type.Optional(Type.Union([Type.Object({
    style: Type.Union([Type.Literal("decimal"), Type.Literal("chinese")], { description: "decimal：1、1.1、1.1.1；chinese：一、（一）、1." }),
    fromLevel: Type.Optional(Type.Union([Type.Literal(1), Type.Literal(2), Type.Literal(3)], { description: "从哪一级开始编号，写 h 的级数：默认 2，即从标题 1（h2）开始，大标题（h1）是文档名不编号" }))
  }, strict), Type.Null()], { description: "标题自动编号，null 关闭；标题大多手写了编号时，手写的自动去掉" })),
  strongStyle: Type.Optional(Type.Union([Type.Object({
    fontFamilies: ParagraphLook.properties.fontFamilies, color: ParagraphLook.properties.color, background: ParagraphLook.properties.background,
    fontWeight: Type.Optional(Type.Union([Type.Literal("normal"), Type.Null()], { description: "normal 不加粗，只靠字体和颜色区分" }))
  }, strict), Type.Null()], { description: "正文和题目里加粗的字（重点词）统一的样子，如楷体、粉色、浅底；没写的不变，null 恢复为只加粗。标题和表头不受影响" })),
  mathFont: Type.Optional(Type.Union([Type.Literal("text"), Type.Literal("own")], { description: "公式里的字母和数字：text 与正文的英文字体相同，own 用公式自己的字体（默认）" })),
  mathLine: Type.Optional(Type.Union([Type.Literal("text"), Type.Literal("own")], { description: "带公式的行有多高（老师说“有公式的行比别的行宽”“行距不一样”）：text 与没有公式的行一样高，分式除外；own 公式上下稍留空（默认）" })),
  questionNumbering: Type.Optional(Type.Union([Type.Object({
    style: Type.Optional(Type.Union(["dot", "comma", "paren", "circle", "plain"].map(value => Type.Literal(value)), { description: "大题号写法：dot 1.（默认）、comma 1、、paren (1)、circle ①、plain 只写数字（配 frame）" })),
    subLook: Type.Optional(Type.Union([
      ...["text", "disc", "rounded", "outline", "document"].map(value => Type.Literal(value)),
      Type.String({ pattern: "^本文档( [1-9][0-9]?)?$" })
    ], { description: "小题号样式，text 文字、disc 圆形、rounded 圆角方框、outline 描边。document 或 designedLooks.subNumbers 中的名称恢复文档设计。只改变题号，不改小题外框" })),
    subStyle: Type.Optional(Type.Union(["paren", "dot", "circle"].map(value => Type.Literal(value)), { description: "题组中的小题号：paren (1)（默认）、dot 1.、circle ①" })),
    fontWeight: Type.Optional(Type.Union([Type.Literal("normal"), Type.Literal("bold")], { description: "默认 bold" })),
    color: Type.Optional(Color),
    frame: Type.Optional(Type.Boolean({ description: "数字放在细框里" })),
    slotPt: Type.Optional(Type.Union([Type.Number({ minimum: 12, maximum: 90 }), Type.Null()], { description: "题号栏的宽度，磅：题干、选项、答案都从它右边起排，画成一块的题号占满它；不写不变，null 按题号写法自动" })),
    subIndent: Type.Optional(Type.Boolean({ description: "true：小题从大题题干的左边起排；false 从题号栏起（默认）" })),
    subFontWeight: Type.Optional(Type.Union([Type.Literal("normal"), Type.Literal("bold")], { description: "小题号 (1) 的粗细，没写时与题号相同" })),
    subColor: Type.Optional(Type.Union([Color, Type.Null()], { description: "小题号的颜色，没写时与所在大题的题号相同；null 恢复" })),
    subFrame: Type.Optional(Type.Union([Type.Literal("none"), Type.Literal("line"), Type.Literal("tint"), Type.Null()], { description: "小题外观，none 无框、line 线框、tint 浅底，null 跟随模板" })),
    subGapPt: Type.Optional(Type.Union([Type.Number({ minimum: 0, maximum: 72 }), Type.Null()], { description: "小题各行之间的间距，单位磅，null 跟随模板" }))
  }, strict), Type.String({ minLength: 1, maxLength: 20, description: "也可以是预设名称，如“常规”“圆圈”，见 guide.questionNumbering" }), Type.Null()], { description: "全卷题号的写法和样子，null 恢复标准（加粗的“1.”，小题“(1)”）" })),
  cover: Type.Optional(Type.Union([Type.Object({
    title: Type.Optional(TitleText(CHALKLEE_COVER_FIELD_MAX_LENGTH.title, "标题，省略时用文档标题，\"\" 不显示")),
    subtitle: Type.Optional(TitleText(CHALKLEE_COVER_FIELD_MAX_LENGTH.subtitle)),
    subject: Type.Optional(Type.String({ maxLength: 40, description: "学科年级，如“高二数学”" })),
    author: Type.Optional(Type.String({ maxLength: 40, description: "学校或教师" })),
    date: Type.Optional(Type.String({ maxLength: 40 })),
    style: Type.Optional(Type.Union([Type.Object({
      align: Type.Optional(Type.Union([Type.Literal("center"), Type.Literal("left")])),
      titleTop: Type.Optional(Type.Number({ minimum: .08, maximum: .8, description: "标题在页面高度的位置，默认 0.34" })),
      titleSizePt: Type.Optional(Type.Number({ minimum: 12, maximum: 72 })),
      titleWeight: Type.Optional(Type.Union([Type.Literal("normal"), Type.Literal("bold")])),
      titleColor: Type.Optional(Color), color: Type.Optional(Color),
      fontFamilies: Type.Optional(Type.Array(Type.String({ minLength: 1 }), { minItems: 1, maxItems: 6 })),
      svg: Type.Optional(Type.String({ minLength: 4, maxLength: 60_000, description: "铺满整张纸、在文字下方的底图；规则同 pageDecorations 的 svg" }))
    }, strict), Type.String({ minLength: 1, maxLength: 20, description: "也可以是预设名称，如“细框”“深色”，见 guide.cover" })], { description: "封面的外观，不改文字" }))
  }, strict), Type.Null()], { description: "封面，完整替换；{} 为标准样子，null 去掉。封面单独占第一页，不显示页眉页脚，正文页码从 1 起算" })),
  tableOfContents: Type.Optional(Type.Union([Type.Object({
    levels: Type.Optional(Type.Union([Type.Literal(1), Type.Literal(2), Type.Literal(3)], { description: "列出的标题级数，从列出的最高一级算起，默认 2" })),
    title: Type.Optional(TitleText(CHALKLEE_TOC_TITLE_MAX_LENGTH, "默认“目录”，\"\" 不显示")),
    style: Type.Optional(Type.Union([Type.Object({
      leader: Type.Optional(Type.Union([Type.Literal("dots"), Type.Literal("line"), Type.Literal("none")], { description: "条目到页码之间：dots 点线（默认）、line 细线、none 无" })),
      titleAlign: Type.Optional(Type.Union([Type.Literal("center"), Type.Literal("left")])),
      firstLevelBold: Type.Optional(Type.Boolean()),
      titleLook: Type.Optional(Type.Union([Type.Literal("plain"), Type.Literal("blocks"), Type.Literal("stack")], { description: "blocks：标题每个字一个 accentColor 方块（第二个小而浅），后接 CONTENTS；stack：同样的方块放大近一倍、叠放" })),
      titleOnEveryPage: Type.Optional(Type.Boolean({ description: "目录有几页时每页都印标题" })),
      firstLevelLook: Type.Optional(Type.Union([Type.Literal("plain"), Type.Literal("box")], { description: "一级条目：box 虚线浅底框" })),
      color: Type.Optional(Color), accentColor: Type.Optional(Color), firstLevelColor: Type.Optional(Color),
      fontFamilies: Type.Optional(Type.Array(Type.String({ minLength: 1 }), { minItems: 1, maxItems: 6 })),
      firstLevelFontFamilies: Type.Optional(Type.Array(Type.String({ minLength: 1 }), { minItems: 1, maxItems: 6 })),
      fontSizePt: Type.Optional(Type.Number({ minimum: 8, maximum: 18, description: "各级条目统一的字号，默认逐级 12、11、10.5" })),
      rowHeightPt: Type.Optional(Type.Number({ minimum: 13, maximum: 40, description: "每条的行高，默认 24" })),
      groupSpacePt: Type.Optional(Type.Number({ minimum: 0, maximum: 40, description: "每个一级条目上方多留的空，默认 0" })),
      indent: Type.Optional(Type.Boolean({ description: "下级条目缩进，默认 true" })),
      sideMarginPt: Type.Optional(Type.Number({ minimum: 20, maximum: 160, description: "目录页左右页边距，默认与正文相同" })),
      svg: Type.Optional(Type.String({ minLength: 4, maxLength: 60_000, description: "铺满整张目录页的底图，要求与封面的 svg 相同" }))
    }, strict), Type.String({ minLength: 1, maxLength: 20, description: "也可以是预设名称，如“细线”“蓝色”，见 guide.tableOfContents" })], { description: "目录的外观" }))
  }, strict), Type.Null()], { description: "目录，完整替换；{} 为标准样子，null 去掉。排在封面之后、正文之前，按标题自动生成并带页码" })),
  hidePageDecorations: Type.Optional(Type.Boolean({ description: "true 隐藏全部页面装饰并保留设置，false 恢复显示。水印和密封线不受影响" })),
  pageDecorations: Type.Optional(Type.Union([Type.Array(Type.Object({
    place: Type.Union([Type.Literal("left"), Type.Literal("right"), Type.Literal("content"), Type.Literal("page")], { description: "left/right 为左右页边（卷头、装订线、侧栏），content 为正文区域下方（水印、正文外框），page 为整张纸（连页眉页脚处一起，画在它们下方）" }),
    pages: Type.Optional(Type.Union(["all", "first", "rest", "odd", "even"].map(value => Type.Literal(value)), { description: "默认 all；rest 为首页以外；odd 只在单数页（书的右手页），even 只在双数页（左手页）" })),
    name: Type.Optional(Type.String({ minLength: 1, maxLength: 8, description: "老师在“装饰”里看到的名字，说它是什么，如“页码圆圈”“页眉色带”" })),
    evenSvg: Type.Optional(Type.String({ minLength: 4, maxLength: 60_000, description: "奇偶页不同的书，双数页画的那一面，要求与 svg 相同；svg 就是单数页的。左右两面属于同一个装饰，写在一起，不要分成两个" })),
    svg: Type.String({ minLength: 4, maxLength: 60_000, description: "铺满该区域的完整 SVG（viewBox 用区域大小 pt，或用百分比布局）；每页替换 {title} 文档标题、{page} 页码、{pages} 总页数、{chapter} 这一页所在的大标题、{section} 所在的标题 1，可画页码圆章、写着章名的页眉色带" })
  }, strict), { maxItems: 12 }), Type.Null()], { description: "页面装饰（画在纸张上的卷头、侧栏、花边、底纹等），完整替换你画的装饰，null 删除它们；密封线、水印和“装饰”里的图案、图片不在其中，原样保留" })),
  sealLine: Type.Optional(Type.Union([Type.Boolean(), Type.Object({
    look: Type.Optional(Type.Union(["standard", "notice", "dashed", "solid", "binding"].map(value => Type.Literal(value)), { description: "standard 点线上写“密封线”，notice 写“密封线内不要答题”，dashed 虚线，solid 实线，binding 写“装订线”" })),
    fields: Type.Optional(Type.Array(Type.String({ minLength: 1, maxLength: 6 }), { maxItems: 8, description: "线外让学生填的项目，按顺序，如 [\"学校\",\"班级\",\"姓名\",\"考号\"]；[] 只画线" })),
    color: Type.Optional(Type.String({ pattern: "^#[0-9a-fA-F]{6}$", description: "#RRGGBB" })),
    pages: Type.Optional(Type.Union(["first", "odd", "all"].map(value => Type.Literal(value)), { description: "first 第一页（默认），odd 单数页（双面打印时每张纸的正面），all 每页；都从封面、目录之后算起" }))
  }, strict)], { description: "左页边的密封线：true 加上标准的，false 去掉，或写明样子加上或修改（没写的保持不变）；自动留出左页边" })),
  watermark: Type.Optional(Type.Union([Type.String({ maxLength: CHALKLEE_WATERMARK_MAX_LENGTH, description: "正文下方的浅色文字水印，如学校名；\"\" 去掉（图片水印也去掉）" }), Type.Object({
    text: Type.Optional(Type.String({ minLength: 1, maxLength: CHALKLEE_WATERMARK_MAX_LENGTH, description: "水印文字；写了就是文字水印，原来的图片水印换成文字" })),
    x: Type.Optional(Type.Number({ minimum: -2, maximum: 3, description: "中心的横向位置，按正文区域宽度算：0 正文左边、.5 居中、1 正文右边；小于 0 或大于 1 进入页边，最远到纸边" })),
    y: Type.Optional(Type.Number({ minimum: -2, maximum: 3, description: "中心的纵向位置，按正文区域高度算：0 正文上边、.5 居中、1 正文下边；小于 0 进入页眉处、大于 1 进入页脚处，最远到纸边" })),
    size: Type.Optional(Type.Number({ minimum: .05, maximum: 1.6, description: "文字为铺满正文的大小的倍数（.2–1.6，默认 1）；图片为占正文宽度的比例（.05–1，默认 .5）" })),
    angle: Type.Optional(Type.Number({ minimum: -90, maximum: 90, description: "旋转角度，0 水平，负数向右上倾斜（文字默认 -32）" })),
    opacity: Type.Optional(Type.Number({ minimum: .03, maximum: .6, description: "深浅：.08 很浅、.13 浅（文字默认）、.2 适中、.3 深" })),
    color: Type.Optional(Type.String({ pattern: "^#[0-9a-fA-F]{6}$", description: "文字颜色 #RRGGBB" })),
    pages: Type.Optional(Type.Union([Type.Literal("all"), Type.Literal("first")], { description: "all 每页（默认），first 只在第一页（封面、目录之后）" })),
    tile: Type.Optional(Type.Boolean({ description: "true 平铺：同一水印按行重复铺满整张纸（沿角度成行、相邻行错开半格），x、y 只决定整片的位置；false 单个（默认）。切换时大小回到该排列的默认（平铺文字 .3、图片 .15）" })),
    gap: Type.Optional(Type.Number({ minimum: .02, maximum: .4, description: "平铺时相邻水印间的空隙，按正文区域宽度算：.05 密集、.12 适中（默认）、.22 稀疏" }))
  }, strict)], { description: "正文下方的水印：写文字加上或换成文字水印，或写对象调整位置、大小、角度、深浅、颜色、页面、平铺（没写的不变）；图片水印由老师在排版的“水印”里选图片" })),
  palette: Type.Optional(Type.Union([Type.String({ minLength: 1, maxLength: 20 }), Type.Null()], { description: "整套外观换一种颜色，版面不变：document_style_read 的 palettes 中的名称，或 #RRGGBB 自选，要两种颜色写 #RRGGBB-#RRGGBB（前主色、后辅色）；null 恢复模板原色。老师说“换成绿色”“颜色和上次一样”时用它，不要逐处改 CSS 里的颜色" })),
  headingLook: Type.Optional(Type.Union([Type.String({ minLength: 1, maxLength: 20, description: "各级标题一起换，如“胶囊”" }),
    Type.Record(Type.String({ pattern: "^h[1-6]$" }), Type.Union([Type.String({ minLength: 1, maxLength: 20 }), Type.Object({
      look: Type.Optional(Type.String({ minLength: 1, maxLength: 20 })), color: Type.Optional(Type.Union([Color, Type.Null()], { description: "这一级单独的颜色，null 跟随配色" }))
    }, strict)]), { description: "只换某几级，如 {\"h2\":\"双线\",\"h3\":{\"look\":\"彩色\",\"color\":\"#1565c0\"}}；h1 大标题、h2 标题 1、h3 标题 2" })],
    { description: `标题换成一种内置样式，与排版面板里挑的相同。全部一起：${CHALKLEE_HEADING_PRESETS.map(preset => preset.name).join("、")}。单独一级：${[1, 2, 3, 4].map(level => `h${level} ${chalkLeeHeadingLevelPresets(level).map(look => look.name).join("、")}`).join("；")}；h5、h6 同 h4，没有楷书和圆润。有合适的先用它，没有再按 guide.headings 自己写` })),
  solutionLook: Type.Optional(Type.String({ minLength: 1, maxLength: 20, description: `全文答案和解析换成一种内置样式：${CHALKLEE_SOLUTION_PRESETS.map(preset => preset.name).join("、")}。某一种题单独换写 classes 的 solutionLook` })),
  optionLayout: Type.Optional(OptionLayout),
  kinds: Type.Optional(Type.Record(Type.String({ minLength: 1, maxLength: 20 }), Type.String({ minLength: 1, maxLength: 80 }), { description: "知识和正文的每一种（知识要点、方法、学习目标……）整种换样式，如 {\"方法\":\"注意\"}：键是 document_style_read 的 kinds 中的名称，值是 boxStyles 的样式名或标题、或预设框样式名；单独改过样子的那几块不变。只改一块用 content_update 的 {id, style}" })),
  decorations: Type.Optional(Type.Record(Type.String({ minLength: 1, maxLength: 20 }), Type.Union([Type.Boolean(), Type.Object({
    opacity: Type.Optional(Type.Number({ minimum: .03, maximum: 1, description: "深浅" })), color: Type.Optional(Type.String({ pattern: "^#[0-9a-fA-F]{6}$", description: "换主色，深浅各处一起变；图片没有" })),
    pages: Type.Optional(Type.Union(["all", "first", "rest", "odd", "even"].map(value => Type.Literal(value)), { description: "all 每页，first 只在第一页，rest 除第一页，odd 单数页，even 双数页" })),
    even: Type.Optional(Type.Union(["same", "across", "mirror"].map(value => Type.Literal(value)), { description: "奇偶页不同时在双数页：same 位置不变，across 换到另一侧（只用于图片），mirror 左右翻转" })),
    x: Type.Optional(Type.Number({ minimum: -2, maximum: 3 })), y: Type.Optional(Type.Number({ minimum: -2, maximum: 3 })), size: Type.Optional(Type.Number({ minimum: .02, maximum: 2, description: "图片占正文宽度的比例；x、y、size 只用于图片" }))
  }, strict)]), { description: `排版“装饰”里的图案，如 {"角线":true,"点阵":{"opacity":0.5,"pages":"first"},"图片1":false}：true 加上，false 去掉，对象加上并调整。内置的有${CHALKLEE_DECORATION_PRESETS.map(preset => preset.name).join("、")}，画在同一处的会互相替换（如色带换掉页眉色块、星星换掉花角，页眉色块和方格栏可以同时有）；图片1、图片2 是老师贴的图片（见 document_style_read 的 decorations），可以移动、缩放、调深浅和去掉，新图片由老师在“装饰”里选；用 pageDecorations 画过的也在里面，按名字换颜色、调深浅、改出现的页或去掉。老师说“加点装饰”先从这里挑，要自己画才用 pageDecorations` })),
  saveLayoutAs: Type.Optional(Type.String({ minLength: 1, maxLength: 40, description: "把修改后的这份文档的外观保存为老师的模板（老师说的“模板”“版式”都指它），所有工作区可用，以后用 layout:{name} 套用；同名覆盖，不能用内置模板的名字" })),
  layout: Type.Optional(Type.Union([
    Type.Object({ name: Type.String({ minLength: 1, description: "模板名称，见 document_style_read 的 layouts" }) }, strict),
    Type.Object({ from: Type.String({ minLength: 1, description: "另一份 ChalkLee 的工作区相对路径，套用它的模板" }) }, strict)
  ], { description: "整体套用模板（CSS、框样式、页眉页脚、标题编号、题号样式和纸张），框按标题对应同名样式；先于本次其他修改执行" }))
}, strict);
/**
 * Fields of document_style_update whose full form is most of its length, with what each is for. Models read how to
 * write one from document_style_read when they need it, as most conversations never do.
 */
const Keyed = Type.Record(Type.String(), Type.Unknown()), LooseObject = Type.Union([Keyed, Type.Null()]);
const StyleParts = {
  headingLook: [Type.Union([Type.String(), Keyed]), "标题换成一种内置样式：写名称各级一起换，或写 {\"h2\":名称} 只换一级"],
  decorations: [Keyed, "排版“装饰”里的内置图案（角线、页框、星星等）和老师贴的图片：加上、去掉、调深浅"],
  classes: [LooseObject, "每种题目的题号前缀、写法、颜色、题间距和外框，键是 document_style_read 的 classes 中的数字"],
  paragraphStyles: [LooseObject, "每种段落的字体、字号、颜色、对齐、行距、缩进、底色和边框：body 正文、h1 大标题、h2–h6 标题 1～标题 5、role.* 说明、引文等、q.* 题目各部分"],
  boxStyles: [LooseObject, "按名称新增或替换框样式，也可写预设名称（如“方格纸”），null 删除"],
  questionStyles: [LooseObject, "按名称新增或替换题目样式：题内间距、题前题后空白和换页"],
  headerFooter: [LooseObject, "完整替换页眉页脚的文字和外观；null 恢复标准，{} 不显示"],
  headingNumbering: [LooseObject, "标题自动编号，null 关闭"],
  questionNumbering: [Type.Union([Keyed, Type.String(), Type.Null()]), "全卷题号的写法和样子，也可写预设名称，null 恢复标准"],
  cover: [LooseObject, "封面，完整替换；{} 为标准样子，null 去掉"],
  tableOfContents: [LooseObject, "目录，完整替换；{} 为标准样子，null 去掉"],
  pageDecorations: [Type.Union([Type.Array(Keyed), Type.Null()]), "你画的页面装饰（卷头、侧栏、花边、底纹）的 SVG，完整替换，null 删除"],
  sealLine: [Type.Union([Type.Boolean(), Keyed]), "密封线：true 加上标准的，false 去掉，或写明样子、填写项目、颜色和页面"],
  watermark: [Type.Union([Type.String(), Keyed]), "水印：文字，\"\" 去掉；或写明位置、大小、角度、深浅、颜色、页面和平铺"],
  kinds: [Keyed, "知识和正文的每一种（方法、学习目标等）整种换样式"],
  citationStyle: [LooseObject, "题号后出处的样子和颜色，null 恢复圆括号"],
  tableStyle: [LooseObject, "全文表格的样子（网格、三线表、表头、斑马、外框）、颜色、表头位置和底色、线的粗细，null 恢复细线网格"],
  difficultyStyle: [LooseObject, "印出难度的样子和颜色，null 恢复黑色星号"]
} satisfies Partial<Record<keyof typeof StyleUpdate.properties, [TSchema, string]>>;
type StylePart = keyof typeof StyleParts;
const STYLE_PARTS = Object.keys(StyleParts) as StylePart[];
/** Where the design guide goes by another name than the field. */
const STYLE_PART_GUIDES: Partial<Record<StylePart, string>> = { headingLook: "headings", decorations: "pageDecorations", kinds: "boxStyle", boxStyles: "boxStyle", headerFooter: "paperElements", headingNumbering: "headings" };
const StyleUpdateBrief = Type.Object({
  ...StyleUpdate.properties,
  ...Object.fromEntries(STYLE_PARTS.map(part => [part, Type.Optional({ ...StyleParts[part][0], description: `${StyleParts[part][1]}。写法见 parts` })]))
}, strict);
const Blocks = (minItems: number) => Type.Array(Type.Record(Type.String(), Type.Unknown()), { minItems, maxItems: 200 });
const Region = Type.Array(Type.Union([Type.String({ maxLength: 100_000 }), Type.Record(Type.String(), Type.Unknown())]), { maxItems: 200 });
const Position = {
  after: Type.Optional(Type.String({ description: "放在该 id 的块或题目之后" })),
  before: Type.Optional(Type.String({ description: "放在该 id 的块或题目之前" })),
  at: Type.Optional(Type.Union([Type.Literal("start"), Type.Literal("end")], { description: "放在文首或文末；未指定 after/before 时默认文末" }))
};

/** Margins written as page.top and the like join marginsPt. */
function chalkLeeAgentPagePatch(page: Record<string, unknown>): AgentDesignPatch["page"] {
  const { top, right, bottom, left, marginsPt, ...rest } = page;
  const sides = Object.fromEntries(Object.entries({ top, right, bottom, left }).filter(([, value]) => typeof value === "number"));
  return { ...rest, ...(marginsPt || Object.keys(sides).length ? { marginsPt: { ...(marginsPt as object), ...sides } } : {}) } as AgentDesignPatch["page"];
}

/** One page of a reference a preview is laid beside: a page of a PDF, an image file, or a picture sent in the conversation. */
const ReferencePage = Type.Union([
  Type.Object({ path: Type.String({ minLength: 1 }), page: Type.Optional(Type.Integer({ minimum: 1, description: "PDF 的第几页，从 1 开始" })) }, strict),
  Type.Object({ attachment: Type.Integer({ minimum: 1, description: "对话中附带的第几张图片" }) }, strict)
]);
type ReferencePageArgs = { path?: string; page?: number; attachment?: number };
const referenceName = (reference: ReferencePageArgs) => reference.attachment !== undefined ? `附带图片 ${reference.attachment}`
  : reference.page !== undefined || !/\.(png|jpe?g)$/i.test(reference.path ?? "") ? `${reference.path} 第 ${reference.page ?? 1} 页` : reference.path!;

/** A page's sizes; one with no words of its own is a scan, which has none to read. */
const measuredPage = (measure: PageMeasure) => measure.pieces.length ? describePage(measure) : "这一页是扫描图，量不出尺寸，请看截图";
/** A page's own sizes, or how it differs from the reference beside it. */
function measuredBeside({ page, measure }: { page: number; measure?: PageMeasure }, reference?: { measure?: PageMeasure }) {
  if (!measure) return { page };
  if (!reference) return { page, ...describePage(measure) };
  return reference.measure?.pieces.length ? { page, ...comparePages(reference.measure, measure) } : { page, note: "参考是图片，量不出尺寸，请对照截图" };
}

const dataImage = (dataUrl: string): ImageContent[] => {
  const match = dataUrl.match(/^data:(image\/[\w.+-]+);base64,(.+)$/);
  return match ? [{ type: "image", mimeType: match[1], data: match[2] }] : [];
};

function position(args: { after?: string; before?: string; at?: "start" | "end" }): AgentContentPosition {
  if (args.after) return { after: args.after };
  if (args.before) return { before: args.before };
  return { at: args.at ?? "end" };
}

/** What the teacher has in front of them in the window, in the words ChalkLee AI receives it in; null without a window on this workspace. */
async function teacherView(host: ToolHost): Promise<string | null> {
  const context = await host.app?.ui<AssistantUiContext | null>({ action: "context" }).catch(() => null);
  if (!context || context.workspaceRoot !== host.root) return null;
  return assistantContextLines(context, file => relative(host.root, file)).join("\n");
}

/** Flat entries with workspace-relative paths, which models and scripts reuse directly. */
function listing(root: string, node: WorkspaceDirectoryNode, depth: number, limit = 400) {
  const entries: Array<Record<string, unknown>> = [];
  let truncated = false;
  const visit = (children: WorkspaceNode[], level: number) => {
    for (const child of children) {
      if (entries.length >= limit) { truncated = true; return; }
      if (child.kind === "directory") {
        const expand = level + 1 < depth;
        entries.push({ path: `${relative(root, child.path)}/`, kind: "directory", ...(!expand && child.children.length ? { items: child.children.length } : {}) });
        if (expand) visit(child.children, level + 1);
      } else {
        entries.push({
          path: relative(root, child.path), kind: child.extension, kb: Math.max(1, Math.round(child.size / 1024)), modified: new Date(child.modifiedAt).toLocaleDateString("zh-CN"),
          ...(child.convertedTo?.length ? { convertedTo: child.convertedTo.map(file => relative(root, file)) } : {}),
          ...(child.earlierConversions?.length ? { earlierConversions: child.earlierConversions.map(file => relative(root, file)) } : {}),
          ...(child.partConversion ? { partlyConverted: partProgress(root, child) } : {}),
          ...(child.noConversion ? { noConversion: true } : {}),
          ...(child.skill ? { skill: child.skill.description || "未写用途" } : {})
        });
      }
    }
  };
  visit(node.children, 0);
  return { entries, truncated };
}

export const DOCUMENT_TOOLS: ChalkLeeTool[] = [
  defineTool({
    name: "workspace_list", label: "查看目录", surfaces: BOTH, kind: "read",
    description: "列出工作区或子目录中的文件夹、PDF、DOC、DOCX、EE、LaTeX、Markdown、HTML 网页和 ChalkLee（可编辑的试卷/讲义），含大小、修改日期，以及 PDF/DOC/DOCX/EE/LaTeX 原稿和 Markdown 已转换出的 ChalkLee（convertedTo），要改内容就改这份 ChalkLee，不改原稿（Markdown 转换后也算原稿，在目录中随 ChalkLee 隐藏）；原稿转换后又被改过时，列出改动前转换出的 ChalkLee（earlierConversions），批量转换同样视为已转换；老师标为不需要转换的原稿（如只用来阅读的课本）带 noConversion，批量转换跳过，不要建议转换；根目录“技能”文件夹中的技能带 skill（它的用途）。路径相对于 ChalkLee 当前工作区。",
    notes: {
      mcp: "root 是 ChalkLee 工作区的完整路径，结果中的路径都相对于它，不要接到你自己的任务目录上。inView 是老师此刻在 ChalkLee 窗口中看的：当前文档、选中的题目、光标所在或选中的段落和框、勾选的题、题库条件；老师说“这份”“这道题”“这里”“选中的题”“这些题”时按它确定，每次重新调用取最新的（只看这个时传 depth:1），没有 inView 时问老师指的是哪份、哪道。"
    },
    parameters: Type.Object({
      directory: Type.Optional(Type.String({ description: "子目录，省略为工作区根目录" })),
      depth: Type.Optional(Type.Integer({ minimum: 1, maximum: 6, default: 3, description: "展开层数" }))
    }, strict),
    execute: async ({ directory, depth }, host) => {
      const snapshot = await host.documents.list(directory ?? ".");
      // An agent whose own folder is (or holds) the workspace needs the full path to tell the two are one. ChalkLee AI gets
      // what the teacher has open with each message; an external agent asks for it here.
      const inView = host.surface === "mcp" ? await teacherView(host) : null;
      return output({
        ...(host.surface === "mcp" ? { root: host.root, ...(inView ? { inView } : {}) } : {}),
        directory: relative(host.root, snapshot.root.path), documents: snapshot.fileCount, ...listing(host.root, snapshot.root, depth ?? 3)
      });
    }
  }),
  defineTool({
    name: "workspace_search", label: "查找文件", surfaces: BOTH, kind: "read",
    description: "按文件或文件夹名称、ChalkLee 文档的备注搜索工作区，空格隔开的几个词须全部找到，可按文档类型筛选；按备注找到时返回 note。",
    notes: { assistant: "查找题目内容用 question_search。", mcp: "不会建立转换会话。" },
    parameters: Type.Object({
      query: Type.String({ minLength: 1, maxLength: 300 }), directory: Type.Optional(Type.String()),
      kind: Type.Optional(Type.Union([Type.Literal("pdf"), Type.Literal("docx"), Type.Literal("doc"), Type.Literal("wsd"), Type.Literal("tex"), Type.Literal("md"), Type.Literal("markdown"), Type.Literal("html"), Type.Literal("chalklee")])),
      limit: Type.Optional(Type.Integer({ minimum: 1, maximum: 200, default: 60 }))
    }, strict),
    execute: async ({ query, directory, kind, limit }, host) => {
      const found = await host.documents.search(query, directory ?? ".", kind, limit ?? 60);
      return output({ total: found.total, truncated: found.truncated, matches: found.matches.map(match => ({
        path: relative(host.root, match.path), kind: match.kind, ...(match.size !== undefined ? { kb: Math.max(1, Math.round(match.size / 1024)) } : {}),
        ...(match.modifiedAt ? { modified: new Date(match.modifiedAt).toLocaleString("zh-CN") } : {}),
        ...(match.note ? { note: match.note } : {})
      })) });
    }
  }),
  defineTool({
    name: "workspace_create_folder", label: "新建文件夹", surfaces: BOTH, kind: "write",
    description: "在工作区新建文件夹，重名不覆盖。",
    parameters: Type.Object({ directory: Type.Optional(Type.String({ default: ".", description: "上级文件夹，默认工作区根目录" })), name: Type.String({ minLength: 1, maxLength: 180 }) }, strict),
    execute: async ({ directory, name }, host) => output({ created: relative(host.root, (await host.documents.createFolder(directory ?? ".", name)).path) })
  }),
  defineTool({
    name: "document_create", label: "新建文档", surfaces: WITH_PLUGINS, kind: "write",
    description: `新建与界面相同的 ChalkLee 试卷或讲义，可用 blocks 同时写入初始内容；重名不覆盖。传 markdown 时新建可直接编辑的 .md 笔记。传 html 时改为新建 .html 网页（可交互的演示、模拟实验、小练习等），在 ChalkLee 中直接运行。blocks 格式与 content_insert 相同。`,
    notes: { assistant: "新建后在 ChalkLee 中打开。", mcp: `返回文件信息和浏览器编辑 URL。${HTML_PAGE_GUIDE}` },
    parameters: Type.Object({
      directory: Type.Optional(Type.String({ default: ".", description: "所在文件夹，默认工作区根目录" })),
      name: Type.String({ minLength: 1, maxLength: 180, description: "文件名，不含扩展名" }), blocks: Type.Optional(Blocks(0)), ...TagOptions,
      markdown: Type.Optional(Type.String({ maxLength: 10_000_000, description: "Markdown 原文，与 html、blocks 互斥" })),
      html: Type.Optional(Type.String({ minLength: 1, maxLength: HTML_PAGE_MAX_CHARS, description: "完整的 HTML 源码；提供时新建 .html 网页而不是 ChalkLee，不能与 blocks 同时使用" }))
    }, strict),
    execute: async ({ directory, name, blocks, html, markdown, course, teacherTags }, host) => {
      if (markdown !== undefined && (html !== undefined || blocks !== undefined)) throw new Error("markdown、html 和 blocks 只能选一种。");
      if (html !== undefined && blocks?.length) throw new Error("html 与 blocks 只能二选一：网页用 html，ChalkLee 用 blocks。");
      // The first skill brings its folder with it.
      if (markdown !== undefined && isSkillsFolder(directory)) await host.documents.info(SKILLS_FOLDER).catch(() => host.documents.createFolder(".", SKILLS_FOLDER));
      const filter = blocks && !teacherTags ? await filterBlockTags(host, blocks, course, undefined, name) : undefined;
      const created = markdown !== undefined ? await host.documents.createPage(directory ?? ".", name, markdown, true) : html !== undefined ? await host.documents.createPage(directory ?? ".", name, html) : await host.documents.createDocument(directory ?? ".", name, blocks, pictureSources(host));
      await filter?.placed();
      if (host.app) await host.app.ui({ action: "open", path: created.path }).catch(() => undefined);
      return output({ created: relative(host.root, created.path), ...("revision" in created ? { revision: created.revision } : {}),
        ...(host.surface === "mcp" && "previewUrl" in created ? { previewUrl: created.previewUrl } : {}) }, { documents: [documentRef(created.path)] });
    }
  }),
  defineTool({
    name: "document_outline", label: "阅读文档结构", surfaces: BOTH, kind: "read",
    description: "读取 ChalkLee 的结构：标题、纸张设置和全部标题/段落/题目（含 id、题号、题型 questionType、种类 category（例题、练习等，普通题不写）、分值、难度、标签、已写的答案解析与开头文字）；带框的内容（box）带种类 kind（知识要点、方法、注意等是知识，说明、学习目标是正文）和印出的名称 label。插入、修改、删除、移动内容前用它确定位置。转换得到的文档还返回原稿位置（original）和每道题关联的转换提醒数（toCheck，详情用 document_questions 读取；界面上不再标出待核对的题）。已打开的文档读取编辑器中的最新内容（含未保存修改）。",
    notes: { assistant: "PDF/DOC/DOCX/EE/LaTeX 原稿用 document_preview 查看内容，需要编辑时用 conversion_start 转换。Markdown 用 document_preview 读取全文和 revision，再用 html_update 修改。", mcp: "PDF/DOC/DOCX/EE/LaTeX 原稿用 document_preview 查看内容；Markdown 用它读取全文和 revision，再用 html_update 修改。" },
    parameters: Type.Object({ path: PathParam }, strict),
    execute: async ({ path: candidate }, host) => {
      const info = await host.documents.info(candidate);
      if (info.kind !== "chalklee") return output({ path: relative(host.root, info.path), kind: info.kind, note: isHtmlKind(info.kind)
        ? "这是 HTML 网页，没有 ChalkLee 结构。用 document_preview 查看截图，加 html:true 读取源码，用 html_update 修改。"
        : "这是只读原稿，不能直接编辑。用 document_preview 查看原稿内容；需要编辑时先转换为 ChalkLee。" }, { documents: [documentRef(info.path)] });
      const outline = await host.documents.readOutline(info.path);
      return output({ ...outline, path: relative(host.root, outline.path), ...(outline.original ? { original: relative(host.root, outline.original) } : {}) }, { documents: [documentRef(info.path)] });
    }
  }),
  defineTool({
    name: "document_questions", label: "读取题目", surfaces: WITH_PLUGINS, kind: "read",
    description: "读取 ChalkLee 的题目列表和 revision：稳定 id、显示题号、parentId、章节、属性和正文摘要（公式为 $LaTeX$）。题号可能重复，修改必须用 id。query 搜索本文档题目的正文、题号和标签，questionIds 指定题目；includeContent:true 返回原生区域内容，修改含图片、表格或格式的区域时用它原样保留。images:true 同时返回这些题目中的图片（题图、图片选项等，小题连同题组材料中的图），每题的 images 写明第几张图在题干、哪个选项或答案中；题目带图时用它看清图再解题，一次最多 12 张，其余用 questionIds 分批读取。带 fromPicture:true 的题是从图片识别来的，老师说识别错了、要对照原图时，用 questionIds 传其中一道并加 original:true：同一张图识别出的题连同正文和识别前的原图一起返回（长图从上到下切成几张，originals 写明第几张图是哪些题的原图），逐题逐字对照后用 question_update 只改不一致的区域，改答案、解析时加 given:true。转换得到的文档中，有疑点的题目带 toCheck（转换时记录的待核对说明，含原稿页码），可用 document_preview 查看 original 原稿对应页核对后用 question_update 修正。已打开的文档读取编辑器中的内容（含未保存修改），否则读磁盘。",
    notes: {
      mcp: `无需转换会话或转换指南。出相似题、变式题时：${NEW_QUESTION_READ}${NEW_QUESTION_APPROACHES}${NEW_QUESTION_CHECKS}${NEW_QUESTION_FIGURES}，插入后用 document_preview 看这一页核对；照片、实物图等画不准的才出不依赖图的题。老师没说放到哪里时，先在对话中给出供老师挑选，不要默认插在原题后（老师出相似题多是为了充实题库或布置作业），选定后用 content_insert 的 collect:true 存进题库，或插到老师说的文档。`
    },
    parameters: Type.Object({
      path: PathParam, questionIds: Type.Optional(Type.Array(Type.String({ minLength: 1 }), { minItems: 1, maxItems: 100 })),
      query: Type.Optional(Type.String({ minLength: 1, maxLength: 300 })), includeContent: Type.Optional(Type.Boolean({ default: false })),
      images: Type.Optional(Type.Boolean({ default: false })), original: Type.Optional(Type.Boolean({ default: false, description: "返回识别前的原图" })),
      limit: Type.Optional(Type.Integer({ minimum: 1, maximum: 200, default: 50 })), offset: Type.Optional(Type.Integer({ minimum: 0, default: 0 }))
    }, strict),
    execute: async ({ path: candidate, ...options }, host) => {
      const { pictures, ...read } = await host.documents.readQuestions(candidate, { ...options, limit: options.limit ?? 50 });
      return output({ ...read, path: relative(host.root, read.path), ...(read.original ? { original: relative(host.root, read.original) } : {}) }, { documents: [documentRef(read.path)] },
        pictures?.flatMap(dataImage));
    }
  }),
  defineTool({
    name: "question_update", label: "修改题目", surfaces: BOTH, kind: "destructive",
    description: '修改已有 ChalkLee 题目的内容或属性并保存，每批 1–30 道题，失败不写入。先用 document_questions 取得题目 id，传入当时的 expectedRevision 可防止覆盖期间的其他修改。patch 只替换提供的整个区域，未提供的保留：stem 是题干（题组为共享材料）、options:[{label:"A",content:["选项"]}]、answer:["B"]、analysis:["解析 $x^2$"]；字符串按换行生成段落，$...$ 是可编辑行内公式，单行 $$...$$ 是独立公式，<b>粗体</b>、<i>斜体</i>、<u>下划线</u>、<wave>波浪线</wave>、<dot>加点的字</dot>（不能写其他 HTML 标签），连续下划线 ____ 为填空。区域也可放 document_questions(includeContent:true) 返回的原生块以保留图文和格式，或图片 {"type":"image","attachment":1,"crop":[x,y,宽,高]}（对话中附带的图片）、{"type":"image","path":"原稿.pdf","page":2,"crop":[…]}（工作区 PDF 原稿的页面），crop 按原图 0–1000 计算，或自己画的图形 {"type":"graphic","svg":"<svg viewBox=…>…</svg>"}（写法同 content_insert）；[] 清除选项、答案或解析，stem:[] 留空题干。attrs 支持 score、difficulty（easy/fairly-easy/medium/hard/very-hard）、typeName（老师看到的题型名称，如“实验探究题”“单词拼写”，选择题写明“单选题”或“多选题”，null 时改回按所在大题标题和题目结构自动确定）、tags、number（{mode:"auto"}/{mode:"none"}/{mode:"fixed",label:"3"}；题组还可以 {mode:"continue"}：题组本身不编号，小题接着全卷编号，如阅读的小题 33–36；老师要某一节的题号重新编时，只在这一节第一道题上写 {mode:"auto",start:1}，后面的题自动接着编，不要逐题写 fixed），score/difficulty 为 null 时清除；note 是老师写在整道题下方的备注（纯文字），只在老师要求时写；citation 是整道题的出处，如“2018 蛟川二模”，印在题号后面写作“1.（2018 蛟川二模）”，不要再写进题干。写入的 answer、analysis 在文档中标为“答案（AI）”“解析（AI）”，老师在题目旁点“核对无误”后去掉；内容是老师给出、原稿印的或原样搬来的时加 given:true，不标。optionLayout 设置选项排列，look 只改这一道题的样子（外框、题号、文字、题前的空）。题组与小题用各自的 id。已打开的文档实时更新并可撤销；版本冲突或多个编辑器内容不同会拒绝修改。',
    notes: { mcp: `写答案与解析时，${ANSWER_GUIDE}${REWRITE_GUIDE}` },
    parameters: Type.Object({
      path: PathParam, expectedRevision: RevisionParam, ...TagOptions,
      edits: Type.Array(Type.Object({ questionId: Type.String({ minLength: 1 }), patch: Type.Object({
        stem: Type.Optional(Region), answer: Type.Optional(Region), analysis: Type.Optional(Region),
        options: Type.Optional(Type.Array(Type.Object({ label: Type.String({ minLength: 1, maxLength: 80 }), content: Region }, strict), { maxItems: 30 })),
        optionLayout: Type.Optional(OptionLayout),
        subquestionColumns: Type.Optional(Type.Integer({ minimum: 1, maximum: 4, description: "小题排列：每行几个小题，等宽对齐（老师说“小题分两栏”“水平均分”“(1)(2) 一行、(3)(4) 一行”用 2）。题干中连着写的 (1)(2)… 会先拆成小题；一栏放不下时自动减少" })),
        subquestionsBesideStem: Type.Optional(Type.Boolean({ description: "小题并排时第一行小题是否接在题干后面（老师说“计算：和 (1)(2) 放在同一行”用 true，“题干单独一行”用 false）。题干是一句短话才行；原来就写在一行的，拆开后默认同行" })),
        look: Type.Optional(Type.Union([Type.Object({
          style: Type.Optional(Type.String({ minLength: 1, maxLength: 20, description: "像模板的某类样式那样，如“三类”（document_style_read 的 template.classes）" })),
          frame: Type.Optional(Type.Union([Type.String({ minLength: 1, maxLength: 80 }), Type.Literal(false), Type.Null()], { description: "外框：boxStyles 的样式名或预设框样式名，false 不要框" })),
          numberLook: Type.Optional(Type.Union([...["none", ...NUMBER_LOOKS].map(value => Type.Literal(value)), Type.Null()], { description: "题号的样子，同 classes 的 numberLook；none 只是文字" })),
          color: Type.Optional(Type.Union([Color, Type.Null()], { description: "题号数字的颜色" })), labelColor: Type.Optional(Type.Union([Color, Type.Null()], { description: "题号前缀的颜色" })),
          brackets: Type.Optional(Type.Union([Type.Boolean(), Type.Null()])),
          spaceBeforePt: Type.Optional(Type.Union([Type.Number({ minimum: 0, maximum: 144 }), Type.Null()], { description: "题前的空，单位磅" })),
          text: Type.Optional(Type.Union([Type.Object(BlockText, strict), Type.Null()], { description: "整道题的文字" }))
        }, strict), Type.Null()], { description: "只改这一道题的样子，同种的其他题不变；没写的不变，字段写 null 跟随同种，整项写 null 恢复成同种的样子。老师说的是某一种题（“例题都……”）时改 document_style_update 的 classes" })),
        given: Type.Optional(Type.Boolean({ description: "answer、analysis 是老师给出、原稿印的或原样搬来的，不是你写的；省略时标为“答案（AI）”" })),
        attrs: Type.Optional(Type.Object({
          score: Type.Optional(Type.Union([Type.Number({ minimum: 0 }), Type.Null()])),
          difficulty: Type.Optional(Type.Union([AGENT_DIFFICULTY, Type.Null()], { description: QUESTION_DIFFICULTY_GUIDE })),
          typeName: Type.Optional(Type.Union([Type.String({ minLength: 1, maxLength: QUESTION_TYPE_MAX_LENGTH }), Type.Null()])),
          tags: Type.Optional(Type.Array(Type.String({ minLength: 1, maxLength: 200 }), { maxItems: 100, description: `自动补充时原标签保留，teacherTags:true 时整组替换。${TAG_CHOICE}` })),
          number: Type.Optional(Type.Union([
            Type.Object({ mode: Type.Literal("auto"), start: NUMBER_START }, strict), Type.Object({ mode: Type.Literal("none"), start: NUMBER_START }, strict),
            Type.Object({ mode: Type.Literal("fixed"), label: Type.String({ minLength: 1, maxLength: 80 }), start: NUMBER_START }, strict),
            Type.Object({ mode: Type.Literal("continue"), start: NUMBER_START }, strict)
          ])),
          styleRef: Type.Optional(Type.Union([Type.String({ minLength: 1 }), Type.Null()], { description: "题目样式名（questionStyles 中的，管题内间距和换页，如课件一页一题）；null 恢复文档默认样式。题目的外框和题号由 category（种类）定，不要把一道题单独放进框" })),
          note: Type.Optional(Type.Union([Type.String({ maxLength: CHALKLEE_NOTE_MAX_LENGTH }), Type.Null()], { description: "老师给整道题（或题组）写的备注，纯文字，显示在题目下方，如“3 班错得多，讲评时多讲符号”；只在老师要求时写，null 或空字符串删除；小题不能单独加" })),
          roomCm: Type.Optional(Type.Union([Type.Number({ minimum: 0, maximum: 50 }), Type.Null()], { description: "题目下方的留白，厘米（老师说“选择题后面留点演算的地方”“这题多留几行”“这题不用留”），是总高度，含已有的作答横线，写了字的行不会删；0 不留，null 恢复自动。选择题也可以留。学生版和不印答案时显示，答案印在题后的教师版不留；全卷题目之间统一疏密用 document_style_update 的题间距" })),
          category: Type.Optional(Type.Union([Type.String({ minLength: 1, maxLength: 20 }), Type.Null()], { description: "题目的种类，写名称：例题、练习、变式、典例、跟踪训练等，文档里没有的按这个名称新增（例题、练习改过名的，仍是原来那一种）；null 或“普通题”是普通题，按全卷编号，其他种类各自编号（例1、练习1），手动题号随之取消，要保留就同时写 number。题号前缀和外框由文档里这一种题定，换模板时按名称对应；同一种题用同一个名称；小题跟着所在的大题，不单独设" })),
          region: Type.Optional(Type.Union([Type.String({ maxLength: 32 }), Type.Null()], { description: "整道题或题组的地区，如浙江、浙江/杭州、上海，null 恢复自动识别" })),
          citation: Type.Optional(Type.Union([Type.String({ maxLength: CHALKLEE_CITATION_MAX_LENGTH + 2 }), Type.Null()], { description: "整道题（或题组）的出处，如“2018 蛟川二模”，不带括号，印在题号后面；题干开头写着的出处挪到这里时，同时从 stem 中删掉；null 或空字符串删除；小题没有出处" })),
          title: Type.Optional(Type.Union([TitleText(CHALKLEE_QUESTION_TITLE_MAX_LENGTH + 10), Type.Null()], { description: "这道题自己的小标题，如“整体代入求值”，印在这种题的外框上，例题、练习等跟在题号后面（例1　整体代入求值），这种题没有外框时不显示；null 或空字符串删除；小题没有" }))
        }, strict))
      }, strict) }, strict), { minItems: 1, maxItems: 30 })
    }, strict),
    execute: async ({ path: candidate, expectedRevision, edits, course, teacherTags }, host) => {
      const filter = !teacherTags && edits.some(edit => edit.patch.attrs?.tags) ? await automaticTags(host, course, candidate) : undefined;
      if (filter) for (const { questionId, patch } of edits) {
        if (patch.attrs?.tags) patch.attrs.tags = filter.select(patch.attrs.tags, questionId);
      }
      const updated = await host.documents.updateQuestions(candidate, expectedRevision ?? filter?.revision, edits as never, pictureSources(host));
      await filter?.placed();
      return output(written(host, updated), { documents: [documentRef(updated.path, edits[0]?.questionId)] });
    }
  }),
  defineTool({
    name: "content_insert", label: "插入内容", surfaces: BOTH, kind: "write",
    description: `在 ChalkLee 中插入新的标题、段落、表格、图片、题目或题组并保存；已打开的文档实时更新且可撤销。位置用 document_outline 返回的 id。向已有题组插入小题或补充题干（questionMaterial）时，用该题组里小题或补充题干的 id 作 after/before。老师要把题“存到题库”“收起来”又没指定文档时，传 collect:true 代替 path 和位置：追加到工作区“收录题目”文件夹的当月文档末尾（没有时新建文件夹和文档）。blocks 格式：${AGENT_CONTENT_FORMAT}`,
    notes: { mcp: `存到题库时，${COLLECT_FILL}${COLLECT_DEDUPE}` },
    parameters: Type.Object({
      path: Type.Optional(PathParam),
      collect: Type.Optional(Type.Boolean({ description: "存到题库：追加到“收录题目/YYYY年M月.chalklee”末尾，不传 path 与位置" })),
      blocks: Blocks(1), ...Position, ...TagOptions, expectedRevision: RevisionParam
    }, strict),
    execute: async ({ path: named, collect, blocks, expectedRevision, course, teacherTags, ...where }, host) => {
      if (collect && (named || where.after || where.before || expectedRevision)) throw new Error("collect 追加到收录题目当月文档末尾，不要同时传 path、位置或 expectedRevision。");
      if (!collect && !named) throw new Error("请传 path 指定文档；存到题库时传 collect:true。");
      const candidate = collect ? await host.documents.collectionDocument() : named!;
      const filter = !teacherTags ? await filterBlockTags(host, blocks, course, collect ? undefined : candidate) : undefined;
      const updated = await host.documents.insertContent(candidate, blocks, collect ? { at: "end" } : position(where), expectedRevision ?? filter?.revision, pictureSources(host));
      await filter?.placed();
      return output(written(host, updated, { insertedIds: updated.insertedIds }), { documents: [documentRef(updated.path, updated.insertedIds[0])] });
    }
  }),
  defineTool({
    name: "content_update", label: "修改内容", surfaces: BOTH, kind: "write",
    description: `修改 ChalkLee 中题目以外的内容并保存，如试卷标题、注意事项、说明段落、表格；题目的题干、选项、答案、属性用 question_update，插入新内容用 content_insert。每项 edit 二选一：{id, block} 用一个新的标题/段落/表格整块替换该块（保留原有对齐与间距；含图片的块不能整块替换），block 格式同 content_insert；{id?, find, replace} 把文字 find 全部替换为 replace，不改动公式和原有格式，id 可以是任意块或题目，省略 id 时作用于全文（如统一改年份、学校名）；replace 可写 <b>粗体</b>、<i>斜体</i>、<u>下划线</u>、<wave>波浪线</wave>、<dot>加点的字</dot>，如 find:"not"、replace:"<b>not</b>" 把这个词加粗；讲解里要学生填的词写 replace:"<blank>定义域</blank>" 挖成空，教师版横线上印出这个词，学生版空着。知识和带框的正文：{wrap:[ids], kind?, label?, style?} 把正文中相连的段落、公式、表格或图片原样设为一块，kind 写种类：知识要点、方法、注意、易错提醒等是知识，能在题库中搜到，学习目标、说明是正文，不进题库，没有的种类按名称新增；label 是印出的名称，不写就印种类的名称，\"\" 不印；样子跟着文档里这一种的，文档还没有的按模板配，一般不写 style。{id:框id, kind?, label?, style?} 改种类、名称或只这一块的样子（label、style 写 null 恢复默认），{id:框id, unwrap:true} 变回正文、内容留在原位；{id:框id, beside:"right"} 文字绕排，这一块放在后面文字的右边（或 left），如列表旁一张“定义域优先”的提示卡，一般放在要并排的那几段之前，null 改回独占一行；两个框并排（两张卡片一行）时前一个写 beside:"left"、紧接着的下一个写 beside:"right"，各占半栏；正文和不分栏的框里的图形同样用 {id:图形id, beside}，如讲解旁或方法框里步骤旁的函数图象，宽度用图形的 widthPercent。一道题的范围：{merge:[ids]} 把正文中相连的材料（段落、图片、表格、公式）和后面的几道题合成一道题（题组，小题保留原来的题号），用于几道题共用一段材料却被分成了单独的题，如上海卷大题下的情境材料和接着编号的第 7～11 题；{id:题组id, split:true} 拆开小题接着全卷编号的题组：材料留在原处，小题变回单独的题，题号不变。分栏：{columns:{count:2, rule?:{style:"dashed"}}, from, to?} 把正文中从 from 到 to 的段落和题目排成两栏（单栏讲解后接双栏练习），中间的标题留在外面横跨整页，每段各成一块“分栏”，跨页时每页排满、最后一页左右齐平；{id:框id, columns} 只给这一块分栏，columns:null 改回一栏（“分栏”块的内容回到正文）。整份文档分栏用 document_style_update 的 page.columnCount。表格：{id:表格id, tableStyle:{look?, color?, header?}} 单独改这张表格的样子，null 改回全文的样子；{id:表格id, borderless:true} 不画线，只用来对齐几列；{id:表格id, widthPt:null} 让表格左右顶格，题干或材料开头自动避开题号，题目内的表格也用这个写法；指定宽度用 widthPt（磅），窄表用 align 居左、居中或居右。不要用 CSS 移动表格或设置表宽。图片：{pictures:"all", align:"center"} 把单独成行的图片都居左、居中或居右，文字绕排、并排、拖动过位置的和选项、表格里的不变（要以后插入的图片也这样，用 document_style_update 的 pictureAlign）；pictures 写图片 id 的数组时只改这几张。{pictures:[ids], place, align?} 像老师拖动那样摆图，图仍属于原来的题：place 写 line（单独一行）、text（在文字旁绕排）、options（放到选项右边或左边）、{blockId?,offsetPt?,insetPt?}（相对本题或题内某段内容摆放）、previous（往上放到上一题旁边）、row（相连几道题的图排成一行）。{pictures, background:"clear"} 去掉图片的白底，让框的底色和水印透出来（老师说“图片透明背景”“去白底”），"white" 垫回白底，"all" 包括选项和表格里的图。老师之后能拖动或用图片上的按钮再调，不要写 CSS 来对齐、摆放图片或去白底。标题和段落：{id, look:{fontSizePt?, color?, textAlign?, spaceBeforePt?……}} 只改这一段的格式，null 恢复。用途：{id:段落或标题id, role:"subtitle"} 标明副标题、作者日期（byline）、导语（lead）、重点句（key）等用途，供 CSS 按 [data-role] 设计样式，null 清除。找出讲解设为知识：{knowledge:[{start, end?, title?, points?}]} 把这份文档中能单独复用的讲解（${KNOWLEDGE_KINDS}）设为“知识要点”，卷面上加浅底，老师在题库的“知识”中搜到后插进别的讲义再配题；标题和题目留在外面，原来的框和已有的知识块保留。每条从 start 到 end 是正文顶层相连的几块（document_outline 中没有 depth 的标题、段落、框、表格、图片），不含题目，start 是标题、段落或不含题目的框，有标题的从标题开始；${KNOWLEDGE_GROUPING}。不算知识：${KNOWLEDGE_EXCLUDED}。title 写这条知识讲什么（不超过 20 字），${KNOWLEDGE_NAMING}；points 写 1 到 3 个标签，先用这份文档题目已有的标签，其次题库标签树里的（question_tags 的 list），以便和题目的标签对上；都对不上时写 []。${TAG_CHOICE}id 来自 document_outline。已打开的文档实时更新且可撤销。`,
    parameters: Type.Object({
      path: PathParam, expectedRevision: RevisionParam, ...TagOptions,
      edits: Type.Array(Type.Union([
        Type.Object({ id: Type.String({ minLength: 1 }), block: Type.Record(Type.String(), Type.Unknown()) }, strict),
        Type.Object({ id: Type.Optional(Type.String({ minLength: 1 })), find: Type.String({ minLength: 1, maxLength: 2000 }), replace: Type.String({ maxLength: 2000 }) }, strict),
        Type.Object({ wrap: Type.Array(Type.String({ minLength: 1 }), { minItems: 1, maxItems: 100, description: "正文中前后相连的段落、公式、表格、图片或图形的 id，设为同一块，原有内容和格式不变；标题和题目不要放进来" }),
          kind: Type.Optional(Type.String({ minLength: 1, maxLength: 20, description: "种类：知识要点、方法、注意、学习目标、说明等" })),
          label: Type.Optional(TitleText(CHALKLEE_BOX_LABEL_MAX_LENGTH, "印出的名称，省略时印种类的名称，\"\" 不印")), style: Type.Optional(Type.String({ description: "框样式名" })) }, strict),
        Type.Object({ pictures: Type.Union([Type.Literal("all"), Type.Array(Type.String({ minLength: 1 }), { minItems: 1, maxItems: 200 })], { description: "\"all\" 为所有单独成行的图片，或图片 id 的数组（figure_redraw 列出的、document_questions 的 includeContent 里的）" }),
          align: Type.Optional(Type.Union([Type.Literal("left"), Type.Literal("center"), Type.Literal("right")])),
          background: Type.Optional(Type.Union([Type.Literal("clear"), Type.Literal("white")], { description: "clear 去掉白底变透明，white 垫上白底" })),
          place: Type.Optional(Type.Union([...["line", "text", "options", "previous", "row"].map(value => Type.Literal(value)),
            Type.Object({
              blockId: Type.Optional(Type.String({ minLength: 1, description: "任意一页的段落、题目、选项组、小题、答案或解析的 id。省略时从本题或正文图片原处算起" })),
              offsetPt: Type.Optional(Type.Number({ description: "向下多少磅，负数向上。可移到其他页，整张图留在一页版心内，仍归原题" })),
              insetPt: Type.Optional(Type.Number({ minimum: 0, description: "距 align 指定的版心一侧多少磅" }))
            }, strict)], { description: "放到哪里，pictures 写 id：line 单独一行；text 在所在段落的文字旁绕排；options 放在选项旁边，往下可排到答案和下面几道题旁边；previous 往上放到上一题旁边，从上一题的顶端排起；row 把前后相连的 2～4 道题的图（每题一张）排成一行。text、options、previous 用 align 写 left 或 right，默认 right" })) }, strict),
        Type.Object({ merge: Type.Array(Type.String({ minLength: 1 }), { minItems: 2, maxItems: 100, description: "正文中前后相连的材料和题目的 id（材料在前，以题目结尾），合成一道题；只有一段材料加一道题组时，材料并入该题组的材料" }) }, strict),
        Type.Object({ id: Type.String({ minLength: 1, description: "正文标题的 id" }), inContents: Type.Boolean({ description: "false 不列入目录，它下面的小标题也不列；true 重新列入" }) }, strict),
        Type.Object({ id: Type.String({ minLength: 1, description: "题组的 id" }), split: Type.Literal(true, { description: "拆开题组：材料留在原处，小题变回单独的题" }) }, strict),
        Type.Object({ id: Type.String({ minLength: 1, description: "框、段落、标题、图形或表格的 id" }), kind: Type.Optional(Type.String({ minLength: 1, maxLength: 20, description: "改成哪一种" })), label: Type.Optional(Type.Union([TitleText(CHALKLEE_BOX_LABEL_MAX_LENGTH), Type.Null()])),
          style: Type.Optional(Type.Union([Type.String(), Type.Null()], { description: "只给这一块换样式，同种的其他块不变：boxStyles 的样式名或标题、或预设框样式名；null 恢复成同种的样子。整种一起换用 document_style_update 的 kinds" })), unwrap: Type.Optional(Type.Boolean({ description: "变回正文，内容留在原位" })),
          beside: Type.Optional(Type.Union([Type.Literal("left"), Type.Literal("right"), Type.Null()], { description: "文字绕排：这一块放在后面文字的左边或右边，后面的段落绕着它排，如列表旁的一张提示卡；null 改回独占一行" })),
          widthPt: Type.Optional(Type.Union([Type.Number({ minimum: 36, maximum: 600 }), Type.Null()], { description: "表格宽度（磅），null 恢复占满整行，保留各列比例。框绕排时是框宽，不写按内容定宽，最宽半栏" })),
          role: Type.Optional(Type.Union([Type.String({ pattern: "^[a-z][a-z0-9-]{0,31}$" }), Type.Null()], { description: "段落或标题的用途，如 subtitle、byline、lead、key；null 清除" })),
          look: Type.Optional(Type.Union([Type.Object({
            ...BlockText, textAlign: ParagraphLook.properties.textAlign, spaceBeforePt: ParagraphLook.properties.spaceBeforePt, spaceAfterPt: ParagraphLook.properties.spaceAfterPt,
            firstLineIndentChars: ParagraphLook.properties.firstLineIndentChars, indentLeftChars: ParagraphLook.properties.indentLeftChars, indentRightChars: ParagraphLook.properties.indentRightChars,
            firstLineIndentPt: ParagraphLook.properties.firstLineIndentPt, indentLeftPt: ParagraphLook.properties.indentLeftPt, indentRightPt: ParagraphLook.properties.indentRightPt
          }, strict), Type.Null()], { description: "只改这一个标题或段落的文字和段落格式，同类的其他段不变；没写的不变，字段写 null 或整项写 null 跟随同类。同类一起改用 document_style_update 的 paragraphStyles" })),
          tableStyle: Type.Optional(Type.Union([Type.Object({
            look: Type.Optional(Type.Union(["grid", "threeLine", "header", "stripes", "frame"].map(value => Type.Literal(value)))),
            color: Type.Optional(Type.String({ pattern: "^#[0-9a-fA-F]{6}$" })),
            header: Type.Optional(Type.Union(["row", "column", "both", "none"].map(value => Type.Literal(value)))),
            filled: Type.Optional(Type.Boolean()),
            ruled: Type.Optional(Type.Boolean()),
            ...TableDrawing
          }, strict), Type.Null()], { description: "只改这一张表格的样子，写法同 document_style_update 的 tableStyle（没写的不变）；null 改回全文的样子。改全部表格用 document_style_update" })),
          borderless: Type.Optional(Type.Boolean({ description: "只用于表格：true 不画线，用来把几项对齐排成几列（如 ①②③④ 两两一行）；false 画回表格线" })),
          align: Type.Optional(Type.Union(["left", "center", "right"].map(value => Type.Literal(value)), { description: "只用于表格：比正文窄的这张表格居左、居中或居右。全部表格用 document_style_update 的 tableAlign" })) }, strict),
        Type.Object({ columns: Type.Union([Type.Object({
            count: Type.Integer({ minimum: 2, maximum: 4, description: "栏数" }),
            gapPt: Type.Optional(Type.Number({ minimum: 0, maximum: 144, description: "栏间距，默认 18pt" })),
            rule: Type.Optional(Type.Union([ColumnRule, Type.Null()]))
          }, strict), Type.Null()], { description: "分几栏；null 改回一栏" }),
          id: Type.Optional(Type.String({ minLength: 1, description: "框的 id：只改这一块（如一块知识要点排成两栏）；分栏块写 null 时内容回到正文" })),
          from: Type.Optional(Type.String({ minLength: 1, description: "正文最外层要分栏的第一块的 id；其中已经分栏的会合成一块" })),
          to: Type.Optional(Type.String({ minLength: 1, description: "最后一块的 id，省略时只有 from 这一块" })) }, strict),
        Type.Object({ knowledge: Type.Array(Type.Object({
          start: Type.String({ minLength: 1, description: "这条知识第一块的 id：正文顶层的标题、段落或不含题目的框" }),
          end: Type.Optional(Type.String({ minLength: 1, description: "最后一块的 id，省略时只有 start 这一块" })),
          title: Type.Optional(Type.String({ minLength: 1, maxLength: 40, description: "这条知识讲什么；标题已点明具体内容时省略" })),
          points: Type.Optional(Type.Array(Type.String({ minLength: 1, maxLength: 20 }), { maxItems: 3, description: "标签，先用题目和标签树里已有的" }))
        }, strict), { minItems: 1, maxItems: 200, description: "要设为知识的讲解，各成一块" }) }, strict)
      ]), { minItems: 1, maxItems: 100 })
    }, strict),
    execute: async ({ path: candidate, edits, expectedRevision, course, teacherTags }, host) => {
      const items = edits.flatMap(edit => "knowledge" in edit ? edit.knowledge : []);
      const filter = !teacherTags && items.some(item => item.points?.length) ? await automaticTags(host, course, candidate) : undefined;
      if (filter) for (const item of items) if (item.points) item.points = filter.select(item.points, undefined, true);
      const updated = await host.documents.updateContent(candidate, edits as never, expectedRevision ?? filter?.revision, pictureSources(host));
      await filter?.placed();
      const first = edits.map(edit => "id" in edit && edit.id ? edit.id : "from" in edit ? edit.from : "wrap" in edit ? edit.wrap[0] : "merge" in edit ? edit.merge[0] : "pictures" in edit ? edit.pictures === "all" ? undefined : edit.pictures[0] : "knowledge" in edit ? edit.knowledge[0]?.start : undefined).find(Boolean);
      return output(written(host, updated, { replaced: updated.replaced }), { documents: [documentRef(updated.path, first)] });
    }
  }),
  defineTool({
    name: "content_delete", label: "删除内容", surfaces: BOTH, kind: "destructive",
    description: "按 id 从 ChalkLee 删除题目、题组、小题、标题、段落、框或图片并保存（figure_redraw 给的图片 id 也可以：只有图片的一行整行删除，文字中或题目里的图片只删这张图）。只删除老师要求删除或明显多余的内容（重复的标题、转换残留的空段落等），拿不准的不删，改为保留或放进框；只想改文字时用 content_update。删除和其他修改一样可在已打开的文档中撤销，修改前的文档也会保存为版本。完成后告诉老师删了什么。",
    notes: { mcp: "删除前请先征得用户同意。" },
    parameters: Type.Object({ path: PathParam, ids: Type.Array(Type.String(), { minItems: 1, maxItems: 200 }), expectedRevision: RevisionParam }, strict),
    execute: async ({ path: candidate, ids, expectedRevision }, host) => {
      const updated = await host.documents.removeContent(candidate, ids, expectedRevision);
      const names = updated.removedItems.map(item => item.label);
      const summary = `删除了 ${names.slice(0, 3).join("、")}${names.length > 3 ? ` 等 ${names.length} 项` : ""}，可撤销`;
      return output(written(host, updated, { removed: updated.removedItems }), { documents: [documentRef(updated.path)], summary });
    }
  }),
  defineTool({
    name: "content_move", label: "调整顺序", surfaces: BOTH, kind: "write",
    description: "按 id 把题目、标题或段落移到新位置并保存，用于调整题序或把题目归到某个大题标题下；只有图片的一行也可以用其中图片的 id 移动。多个 id 保持原有先后顺序。",
    parameters: Type.Object({ path: PathParam, ids: Type.Array(Type.String(), { minItems: 1, maxItems: 200 }), ...Position, expectedRevision: RevisionParam }, strict),
    execute: async ({ path: candidate, ids, expectedRevision, ...where }, host) => {
      const updated = await host.documents.moveContent(candidate, ids, position(where), expectedRevision);
      return output(written(host, updated, { moved: ids.length }), { documents: [documentRef(updated.path, ids[0])] });
    }
  }),
  defineTool({
    name: "document_style_read", label: "读取排版样式", surfaces: BOTH, kind: "read",
    description: "调整 ChalkLee 的排版或文档属性前先读取：返回当前完整 CSS、纸张参数（pt）、框样式与默认框样式、页眉页脚、标题编号、可套用的模板名称、文档属性中的年份和年级（null 表示未设置，按试卷标题等自动识别）、ownStyleItems（这份文档自己改过的纸张、正文和题目样式项，其余跟随应用标准样式）、revision、稳定的卷面选择器和设计约定。已打开的文档读取编辑器中的内容（含未保存修改），否则读磁盘。",
    notes: { mcp: "无需转换会话。返回的 howTo 是排版、课件和纸张元素的做法，动手前先读。" },
    parameters: Type.Object({
      path: PathParam,
      parts: Type.Optional(Type.Array(Type.Union(STYLE_PARTS.map(part => Type.Literal(part))), { minItems: 1, maxItems: STYLE_PARTS.length, description: "只读 document_style_update 中这几项：now 现在的值、write 写法、guide 做法" }))
    }, strict),
    execute: async ({ path: candidate, parts }, host) => {
      const style = await host.documents.readStyle(candidate);
      if (parts) {
        const now = style as unknown as Record<string, unknown>, guide = style.guide as unknown as Record<string, unknown>;
        return output({
          path: relative(host.root, style.path), revision: style.revision,
          parts: Object.fromEntries((parts as StylePart[]).map(part => [part, {
            now: now[part] ?? null, write: schemaText(StyleUpdate.properties[part]), ...(guide[STYLE_PART_GUIDES[part] ?? part] ? { guide: guide[STYLE_PART_GUIDES[part] ?? part] } : {})
          }]))
        }, { documents: [documentRef(style.path)] });
      }
      // ChalkLee AI has these in its system prompt; an external agent reads them where it starts laying out a paper.
      return output({ ...style, path: relative(host.root, style.path), ...(host.surface === "mcp" ? { howTo: EXTERNAL_LAYOUT_HOW_TO } : {}) }, { documents: [documentRef(style.path)] });
    }
  }),
  defineTool({
    name: "document_style_update", label: "调整排版", surfaces: BOTH, kind: "write",
    description: `修改 ChalkLee 的视觉样式、正文（字体、字号、行距、段后）、纸张设置、框样式、页眉页脚、封面、目录、页面装饰（卷头、密封线、水印）、标题编号、题号样式或文档属性中的年份、年级、地区和学科，或整体套用模板、换配色，并保存。metadata:{year,grade} 设置年份（如 2025）和年级（1–12，7 为初一、9 为初三、12 为高三），题库按它筛选，null 恢复自动识别；metadata.subject 设置学科（语文、数学、英语、物理、化学、生物学、历史、地理、道德与法治、思想政治、科学），题目的题型按学科和年级的学段列出，null 恢复自动识别；metadata.note 写文档属性中的备注（如哪所学校、什么时候考的、考得怎样），整段替换，null 删除，搜文件和搜题都能按备注找到；metadata.citation 是这份文档的题目出处（如“2018 蛟川二模”），不印在本文档的题上，题目插入或合并到别的文档时带上，null 恢复自动识别（从文件名和文档标题识别）；hideCitations:true 让卷面、打印和导出都不显示题号后的出处，false 恢复显示；showDifficulty:true 在题号后印难度（易一颗★到难五颗★，印在出处前），false 不印（默认）。先 document_style_read 并传入 expectedRevision。要改说明中写着“写法见 parts”的项，先用 document_style_read 的 parts 读这几项的写法。调整整篇正文的字体、字号、行距和段后用 body（见 guide.body，会随模板保存并导出到 Word，不要写成 CSS :root）；面板上有的一律写成设置，老师才看得到、改得了（见 guide.settingsFirst），CSS 只画设置里没有的图形和装饰。CSS 的小改动用 cssEdits:[{find,replace}] 替换当前 CSS 中唯一出现的片段，或用 appendCss 在末尾追加规则（后写的覆盖前面的）；整体重新设计才用 design:{name?,css} 完整替换，design:null 恢复应用默认样式；page 只合并提供的纸张参数（pt），未提供的保留。能按名称挑的先挑：标题 headingLook、答案解析 solutionLook、装饰 decorations、每种知识 kinds、每种题 classes 的 look，没有合适的再写 paragraphStyles、tableStyle 等设置，设置说不了的图形才写 CSS。选项排列全文用 optionLayout，某一种题写在 classes 里，一道题用 question_update。只改一道题、一块知识、一个标题的样子分别用 question_update 的 look 和 content_update 的 style、look。CSS 自动限制在当前卷面；正文、题目、素材和编辑能力保持不变。已打开时实时同步且可撤销，失败不写入。随后用返回的 version 调用 document_preview 检查分页，完成后用同一 version 调用 document_show。约束：${AGENT_DESIGN_GUIDE.constraints}`,
    parameters: StyleUpdate, brief: StyleUpdateBrief,
    execute: async ({ path: candidate, expectedRevision, page: pageInput, layout, saveLayoutAs, version, ...changes }, host) => {
      const page = pageInput && chalkLeeAgentPagePatch(pageInput as Record<string, unknown>), { design, cssEdits, appendCss } = changes;
      const patch = Object.fromEntries(Object.entries({ ...changes, page }).filter(([, value]) => value !== undefined)) as AgentDesignPatch;
      const updated = layout || saveLayoutAs
        ? await host.documents.updateStyle(candidate, expectedRevision, patch, layout, saveLayoutAs)
        : await host.documents.updateStyle(candidate, expectedRevision, patch);
      const savedLayout = "savedLayout" in updated ? updated.savedLayout : undefined;
      const fields = Object.keys(patch).filter(key => key !== "metadata");
      const solutionsOnly = !layout && fields.every(key => ["answersInStem", "subquestionSolutions", "solutionLabels", "solutionLook"].includes(key));
      const target = (layout || fields.length) && "hasQuestions" in updated && updated.hasQuestions
        ? version ?? host.layouts?.get(updated.path)?.version ?? (solutionsOnly ? "teacher" : "student") : undefined;
      if (target) host.layouts?.set(updated.path, { version: target, shown: false });
      // Only what this change wrote: earlier CSS was warned about when it was written.
      const internal = agentDesignInternalSelectors([design?.css, appendCss, ...(cssEdits ?? []).map(edit => edit.replace)].filter(Boolean).join("\n"));
      const selectorWarning = internal.length ? `已保存。${internal.join("、")} 是应用内部的类名，升级后可能失效；请改用 document_style_read 的 guide.selectors 中的选择器（如 [data-chalklee-question]、[data-chalklee-option-label]）。` : undefined;
      const result = written(host, updated, { ...(savedLayout ? { savedLayout } : {}), ...(selectorWarning ? { selectorWarning } : {}) });
      return output(target ? { ...result, version: target, ...versionedPreview(result.previewUrl, target) } : result,
        { documents: [documentRef(updated.path)], ...(savedLayout ? { summary: `已保存为“${savedLayout}”，以后可以直接说用这个样式` } : {}) });
    }
  }),
  defineTool({
    name: "document_preview", label: "查看页面", surfaces: BOTH, kind: "read", long: true,
    description: "查看文档页面，每次最多 3 页，页码从 1 开始，省略 pages 查看前 3 页。ChalkLee：用真实编辑器和打印链路渲染，返回页面截图、真实总页数、核对 audit 和全部页面的分页报告 layout（used 为每页正文用了多少，0～1；split 为从一页延续到下一页的题目和框，fitsOnPage 表示一页放得下；strandedHeadings 为落在页底、与下文分开的标题；tooWide 为超出正文宽度的图片和表格）；unmatchedCss 列出文档 CSS 中在卷面上一个元素也没选中的选择器，改了样式页面却没变时先看它，按 html:true 返回的实际结构换写法。用于检查排版、分页和题目是否完整；包含已打开编辑器中未保存的修改，不写文件；html:true 另外返回所看几页的实际卷面 HTML，便于选择 CSS 目标（不用于替换内容）；可传 expectedRevision 保证预览的版本；照着参考排版时传 compareWith，每张截图左边是参考、右边是这份文档的页面，同样高度并排；参考是 PDF 时另返回 measured，列出两页差几磅（differences），照着逐项改；“技能”文件夹中的 ChalkLee 另返回全文 text。PDF 原稿：返回页面截图和页面文字（扫描件没有文字时看截图），用于判断是哪份试卷、核对转换结果。DOC、DOCX 原稿：返回正文文字（不分页，最多 8000 字）。Markdown：返回原文和 revision，含未保存内容，用 html_update 修改；原文较长时分段返回，读法同网页源码。HTML 网页：在 1280×800 的屏幕上运行后截图，pages 指第几屏（默认第 1 屏），返回总屏数 screenCount、页面报错 errors（脚本错误、加载失败的图片和脚本）和 revision（html_update 修改时传入）；html:true 另外返回源码，修改前用它读取；源码较长时分段返回，有 nextSourceOffset 就把它作为 sourceOffset 再调用一次读下一段（这时只读源码，不截图），要改的地方读到为止；steps 在截图前依次点击（click 写选择器或按钮文字，clickAt 写坐标）、填写、按键、等待，用于检查点击后的效果，某步做不到时停在那里并写入 errors。",
    notes: { mcp: "无需本地命令、浏览器调试或转换会话。" },
    parameters: Type.Object({
      path: PathParam, version: Version, expectedRevision: Type.Optional(Revision), pages: Type.Optional(Type.Array(Type.Integer({ minimum: 1 }), { minItems: 1, maxItems: 3 })),
      html: Type.Optional(Type.Boolean({ default: false })),
      compareWith: Type.Optional(Type.Array(ReferencePage, { minItems: 1, maxItems: 3, description: "只用于 ChalkLee：与页面并排的参考，{path, page} 是 PDF 原稿的一页，{path} 是工作区中的 PNG、JPG 图片，{attachment} 是对话中附带的图片；按顺序与 pages 一一对应，参考比页面少时，其余页面都与最后一项并排" })),
      measure: Type.Optional(Type.Boolean({ description: "PDF 原稿和 ChalkLee：量出每页的尺寸 measured：各种文字的字号、字体、颜色、行距，每一行的基线和左右位置，色块、线条、图片的位置和颜色；单位磅，从页面左上角算起。照一份 PDF 排版前先量它，直接按读数设置，不要估" })),
      sourceOffset: Type.Optional(Type.Integer({ minimum: 0, description: "HTML 网页和 Markdown：从原文的这个位置继续读，取上次返回的 nextSourceOffset" })),
      steps: Type.Optional(Type.Array(Type.Union([
        Type.Object({ click: Type.String({ minLength: 1, maxLength: 300, description: "CSS 选择器，或按钮、链接等控件上的文字" }) }, strict),
        Type.Object({ clickAt: Type.Object({ x: Type.Number({ minimum: 0, maximum: 1280 }), y: Type.Number({ minimum: 0, maximum: 800 }) }, strict) }, strict),
        Type.Object({ fill: Type.String({ minLength: 1, maxLength: 300, description: "输入框的 CSS 选择器、name、id、placeholder 或标签文字" }), value: Type.String({ maxLength: 2000 }) }, strict),
        Type.Object({ press: Type.String({ minLength: 1, maxLength: 20, description: "按键，如 Enter、Space、ArrowRight 或单个字符" }) }, strict),
        Type.Object({ wait: Type.Integer({ minimum: 0, maximum: 5000, description: "等待毫秒数" }) }, strict)
      ]), { minItems: 1, maxItems: HTML_PAGE_MAX_STEPS }))
    }, strict),
    execute: async ({ path: candidate, pages, expectedRevision, html, compareWith, measure, sourceOffset, steps, version }, host, signal) => {
      const info = await host.documents.info(candidate);
      if (compareWith && (isHtmlKind(info.kind) || isConvertibleKind(info.kind))) throw new Error("compareWith 只用于 ChalkLee 文档：把这份文档的页面和参考并排。");
      if (isHtmlKind(info.kind)) {
        if (sourceOffset && steps) throw new Error("sourceOffset 只读源码，不能和 steps 同时使用。");
        // Later parts of the source need no new screenshots.
        const page = sourceOffset ? { ...await host.documents.readPage(info.path), shots: null } : await host.documents.previewPage(info.path, pages, steps);
        signal?.throwIfAborted();
        const shots = page.shots;
        return output({
          path: relative(host.root, page.path), kind: info.kind, revision: page.revision,
          ...(shots ? { title: shots.title, viewport: shots.viewport, screenCount: shots.screenCount, screens: shots.images.map(image => image.screen), errors: shots.errors,
            ...(shots.loadProblem ? { loadProblem: shots.loadProblem } : {}) } : sourceOffset ? {} : { note: "当前环境无法渲染网页，只返回源码。" }),
          ...(html || sourceOffset || !shots ? (({ part, paging }) => ({ html: part, ...paging }))(sourcePart(page.html, sourceOffset ?? 0, host.surface === "mcp" ? HTML_PREVIEW_CHARS : ASSISTANT_SOURCE_CHARS)) : {})
        }, { documents: [documentRef(page.path)] }, (shots?.images ?? []).flatMap(image => dataImage(image.dataUrl)));
      }
      if (steps) throw new Error("steps 只用于 HTML 网页。");
      if (sourceOffset && !isMarkdownKind(info.kind)) throw new Error("sourceOffset 只用于 HTML 网页和 Markdown。");
      if (isConvertibleKind(info.kind)) {
        const source = await host.documents.previewSource(info.path, pages, signal, measure === true);
        signal?.throwIfAborted();
        const shots = ("images" in source ? source.images : undefined) ?? [];
        return output({
          path: relative(host.root, source.path), kind: source.kind,
          ...("pageCount" in source ? { pageCount: source.pageCount, pages: shots.map(shot => ({ page: shot.page, text: shot.text || "（本页没有文字层，可能是扫描件，请看截图）", ...(shot.measure ? { measured: measuredPage(shot.measure) } : {}) })) } : {}),
          ...("text" in source ? { paragraphs: source.paragraphs, ...(isMarkdownKind(source.kind)
            ? (({ part, paging }) => ({ text: part, truncated: false, ...paging }))(sourcePart(source.text ?? "", sourceOffset ?? 0, host.surface === "mcp" ? Number.POSITIVE_INFINITY : ASSISTANT_SOURCE_CHARS))
            : { text: source.text, truncated: source.truncated }) } : {}),
          ...("revision" in source ? { revision: source.revision } : {})
        }, { documents: [documentRef(source.path)] }, shots.flatMap(shot => dataImage(shot.dataUrl)));
      }
      const target = version ?? host.layouts?.get(info.path)?.version;
      const preview = await host.documents.previewDocument(candidate, pages, expectedRevision, signal, measure === true || !!compareWith, target) as unknown as {
        path: string; revision: string; pageCount: number; audit?: unknown; layout?: unknown; unmatchedCss?: string[]; renderedHtml?: string; htmlTruncated?: boolean; previewUrl?: string; images?: Array<{ page: number; dataUrl: string; measure?: PageMeasure }>;
      };
      signal?.throwIfAborted();
      // A skill is read through, so its words come whole rather than only as pictures of its pages.
      const skill = await isWorkspaceSkill(host.root, preview.path) ? await host.documents.readText(preview.path) : null;
      const shown = preview.images ?? [];
      // The reference read once for all the pages beside it.
      const references = compareWith ? await Promise.all(compareWith.map(reference => host.documents.referencePicture(reference, pictureSources(host), signal))) : [];
      signal?.throwIfAborted();
      const besides = (index: number) => Math.min(index, references.length - 1);
      const images = shown.flatMap((image, index) => dataImage(references.length ? picturesSideBySide(references[besides(index)].dataUrl, image.dataUrl) : image.dataUrl));
      return output({
        path: relative(host.root, preview.path), revision: preview.revision, ...(target ? { version: target } : {}), pageCount: preview.pageCount, pages: shown.map(image => image.page), audit: preview.audit,
        ...(compareWith ? { compared: shown.map((image, index) => `第 ${image.page} 页（右）对照 ${referenceName(compareWith[besides(index)])}（左）`) } : {}),
        ...(compareWith || measure ? { measured: shown.map((image, index) => measuredBeside(image, compareWith && references[besides(index)])) } : {}),
        ...(skill ? { text: skill.text, ...(skill.truncated ? { textTruncated: true } : {}) } : {}),
        ...(preview.layout ? { layout: preview.layout } : {}), ...(preview.unmatchedCss?.length ? { unmatchedCss: preview.unmatchedCss } : {}),
        ...(html ? { renderedHtml: preview.renderedHtml, htmlTruncated: preview.htmlTruncated } : {}), ...(host.surface === "mcp" && preview.previewUrl ? { previewUrl: preview.previewUrl, ...versionedPreview(preview.previewUrl, target) } : {})
      }, { documents: [documentRef(preview.path)] }, images);
    }
  }),
  defineTool({
    name: "document_ocr", label: "文字识别", surfaces: MCP, kind: "read", long: true,
    description: `用老师在 ChalkLee 中设置的文字识别（OCR）识别 PDF 原稿的页面，适合扫描件等没有文字层的页面。每次 1–${MOST_OCR_PAGES} 页，页码从 1 开始，省略 pages 识别前 3 页。每页返回 markdown（公式写成 $...$，表格为 Markdown 或 HTML，[[figure_N]] 是题图所在位置）和 figures（题图在这一页的范围 crop，按整页 0–1000 计的 [x,y,宽,高]，可直接用于 {"type":"image","path":"原稿.pdf","page":页码,"crop":[…]}）；识别失败的页返回 error。识别结果未经核对，公式、数字和题图范围要对照原稿检查。识别过的页保存在本机，再识别同一页不再调用识别服务。老师没有设置文字识别时返回说明，这时看 document_preview 的页面截图。`,
    parameters: Type.Object({
      path: PathParam,
      pages: Type.Optional(Type.Array(Type.Integer({ minimum: 1 }), { minItems: 1, maxItems: MOST_OCR_PAGES, description: "PDF 页码，按 PDF 的页数算" }))
    }, strict),
    execute: async ({ path: candidate, pages }, host, signal) => {
      const result = await host.documents.recognizeSource(candidate, pages, signal);
      signal?.throwIfAborted();
      return output({ path: relative(host.root, result.path), service: result.service, ...(result.note ? { note: result.note } : {}), pageCount: result.pageCount, pages: result.pages }, { documents: [documentRef(result.path)] });
    }
  }),
  defineTool({
    name: "html_update", label: "修改网页或笔记", surfaces: BOTH, kind: "write",
    description: "修改工作区中的 HTML 网页或 Markdown 文档；已转换为 ChalkLee 的 Markdown（workspace_list 中带 convertedTo）改转换出的 ChalkLee。先用 document_preview 读取全文和 revision（HTML 加 html:true，返回 nextSourceOffset 时继续读到要改的地方；没读完全文时只用 edits，不要整篇替换）；Markdown 用 markdown 传完整原文或 edits 逐处替换，已打开的笔记保留未保存内容并可撤销。小改动用 edits 逐处替换（find 按源码原样复制且只出现一次），大改动用 html 传入完整新源码，二者选一。网页已被其他人修改时拒绝写入，需重新读取。已打开的网页会自动刷新。改完用 document_preview 看效果和 errors；返回的新 revision 可直接用于下一次修改。",
    notes: { assistant: "老师的一次请求中改过的网页和笔记可用回复下方的“撤销这次修改”恢复。" },
    parameters: Type.Object({
      path: PathParam, revision: Type.String({ pattern: "^[a-f0-9]{16}$", description: "document_preview 返回的 revision" }),
      html: Type.Optional(Type.String({ minLength: 1, maxLength: HTML_PAGE_MAX_CHARS })),
      markdown: Type.Optional(Type.String({ maxLength: 10_000_000, description: "完整的 Markdown 原文；小改动用 edits" })),
      edits: Type.Optional(Type.Array(Type.Object({ find: Type.String({ minLength: 1, maxLength: 100_000 }), replace: Type.String({ maxLength: HTML_PAGE_MAX_CHARS }) }, strict), { minItems: 1, maxItems: 30 }))
    }, strict),
    execute: async ({ path: candidate, revision, html, markdown, edits }, host) => {
      if (html !== undefined && markdown !== undefined) throw new Error("html 与 markdown 只能提供一种。");
      const saved = await host.documents.updatePage(candidate, revision, { html: markdown ?? html, edits });
      return output({ path: relative(host.root, saved.path), revision: saved.revision, size: saved.size }, { documents: [documentRef(saved.path)] });
    }
  }),
  defineTool({
    name: "document_export", label: "导出文档", surfaces: BOTH, kind: "write", long: true,
    description: `把 ChalkLee 导出为 PDF、Word（format:docx）或 EE（format:wsd），默认 PDF，与工具栏使用相同的导出方式。保存在该文档所在文件夹，不覆盖已有文件。answers、analysis 控制是否保留答案和解析：学生版两者都设为 false，教师版保留默认 true。solutionPlacement 选 after-question 放在题后，或选 end 在卷末另页汇总，保留题号；默认放在题后。answerSpace 控制是否留出题目下方的留白（空白和空的作答横线），不填时与卷面相同：题后印着答案或解析时不留，学生版或答案解析放在卷末时留出；留出留白且题后不带答案解析时，解答题、计算题等要写过程的题在文档中没有留白的，导出时自动留出空白，不改文档。notes 控制是否带上老师写在题目下方的备注，默认不带，老师要求时设为 true；学生版不要带。aiMarks 设为 false 时，AI 写、老师还没核对的答案和解析只写“答案”“解析”，不写“答案（AI）”，老师要把文档给别人、不要 AI 标记时用；文档中的标记不变。未指定 name 时自动命名，如“期中（学生版）.docx”。包含已打开编辑器中未保存的修改。Word 保留内容和基础排版，自定义 CSS 不直接转为 Word 样式。EE 重新分页，复杂图形输出为图片，未支持的公式保留 LaTeX 文本。`,
    parameters: Type.Object({
      path: PathParam, answers: Type.Optional(Type.Boolean({ default: true })), analysis: Type.Optional(Type.Boolean({ default: true })),
      format: Type.Optional(Type.Union([
        Type.Literal("pdf"), Type.Literal("docx"), Type.Literal("wsd")
      ], { default: "pdf" })),
      solutionPlacement: Type.Optional(Type.Union([Type.Literal("after-question"), Type.Literal("end")], { default: "after-question", description: "答案与解析放在每道题后，或在试卷末尾另页汇总" })),
      answerSpace: Type.Optional(Type.Boolean({ description: "留出题目下方的留白；不填时题后有答案或解析就不留" })),
      notes: Type.Optional(Type.Boolean({ default: false, description: "带上题目备注" })),
      aiMarks: Type.Optional(Type.Boolean({ default: true, description: "AI 写、还没核对的答案解析标为“答案（AI）”" })),
      pages: Type.Optional(Type.String({ minLength: 1, maxLength: 180, description: "仅导出 PDF 时有效：要导出的页码或范围，如 \"1-3\"、\"1-3, 5\"；省略则导出全部页" })),
      name: Type.Optional(Type.String({ minLength: 1, maxLength: 180, description: "导出文件名，不含扩展名" }))
    }, strict),
    execute: async ({ path: candidate, answers, analysis, answerSpace, notes, aiMarks, pages, name, format, solutionPlacement }, host) => {
      const label = { pdf: "PDF", docx: "Word", wsd: "EE" }[format ?? "pdf"];
      let selectedPages: number[] | undefined;
      if (pages !== undefined) {
        if (format && format !== "pdf") throw new Error(`${label} 由打开它的软件自行分页，不能按页导出。按页导出请选 PDF。`);
        const parsed = parseOutputPageSelection(pages);
        if (!parsed.ok) throw new Error(parsed.error);
        selectedPages = parsed.pages;
      }
      const exported = await host.documents.exportDocument(candidate, { answers: answers ?? true, analysis: analysis ?? true, answerSpace, notes: notes ?? false, aiMarks, pages: selectedPages, name, format, solutionPlacement });
      return output({ exported: relative(host.root, exported.path), from: relative(host.root, exported.source), kb: Math.max(1, Math.round(exported.bytes / 1024)) },
        { documents: [documentRef(exported.path)], summary: `已导出 ${label}` });
    }
  }),
  defineTool({
    name: "document_show", label: "打开文档", surfaces: WITH_PLUGINS, kind: "read",
    description: "在 ChalkLee 中间区域打开文档给用户看；传 questionId 时定位并选中该题，传 page 时跳到 PDF 页码。排版完成后用与 document_preview 相同的 version 打开文档，省略时普通打开。修改文档本身不需要先打开。",
    notes: { mcp: "ChalkLee 窗口打开时直接在应用中打开并同时返回浏览器地址 previewUrl；窗口未开或传 browser:true 时返回浏览器地址（不传 path 且 browser:true 打开完整工作区）。" },
    parameters: Type.Object({
      path: Type.Optional(PathParam), version: Version,
      questionId: Type.Optional(Type.String()),
      page: Type.Optional(Type.Integer({ minimum: 1 })),
      browser: Type.Optional(Type.Boolean({ description: "仅返回可在浏览器中打开的 URL，不切换桌面窗口" }))
    }, strict),
    execute: async ({ path: candidate, questionId, page, browser, version }, host) => {
      if (browser) {
        if (!host.external) throw new Error("browser 仅用于外部 AI 应用获取浏览器地址。");
        const link = await host.external.service.editorUrl(candidate);
        return output({ ...link, ...versionedPreview(link.previewUrl, candidate ? version : undefined) });
      }
      if (!candidate) throw new Error("请提供要打开的文档路径 path。");
      const { path: file, kind } = await host.documents.info(candidate);
      const layout = host.layouts?.get(file);
      const target = kind === "chalklee" ? version ?? layout?.version : undefined;
      const choice = target ? { version: target } : {};
      const preview = host.external ? await host.external.service.editorUrl(candidate) : undefined;
      const result = { opened: relative(host.root, file), ...choice, ...preview, ...versionedPreview(preview?.previewUrl, target) };
      if (!host.app && preview) return output({ ...result, note: "ChalkLee 桌面窗口未打开，可用 previewUrl 在浏览器中打开。" });
      await requireApp(host).ui({ action: "open", path: file, questionId, page, ...choice });
      if (layout && target) host.layouts?.set(file, { version: target, shown: true });
      return output({ ...result, questionId }, { documents: [documentRef(file, questionId)] });
    }
  }),
  defineTool({
    name: "document_import", label: "导入文档", surfaces: MCP, kind: "write", openWorld: true,
    description: "将本地 PDF、DOC、DOCX、EE、LaTeX、Markdown、HTML 或 ChalkLee 复制导入当前工作区，保留源文件，重名创建导入副本。导入不会自动转换。",
    parameters: Type.Object({ sourcePath: Type.String({ minLength: 1 }), directory: Type.Optional(Type.String({ default: "." })), name: Type.Optional(Type.String()) }, strict),
    execute: async ({ sourcePath, directory, name }, host) => output(await host.documents.importDocument(sourcePath, directory ?? ".", name))
  })
];
