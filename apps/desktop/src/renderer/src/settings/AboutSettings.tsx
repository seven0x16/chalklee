import { useState } from "react";
import { AlertCircle, Check, Copy, Download, ExternalLink, FileText, FolderOpen, LoaderCircle, Play, RefreshCw, RotateCcw } from "lucide-react";
import type { AboutInfo, AppUpdateState } from "../../../shared/settings/app";
import { SettingsGroup, SettingsRow, settingsErrorMessage, useCopy } from "./settingsControls";

export function aboutSummary(info: AboutInfo): string {
  return [`${info.name} ${info.version}`, `Electron ${info.electron}`, `Chromium ${info.chrome}`, `Node.js ${info.node}`, `${info.os} (${info.arch})`].join("\n");
}

function formatPublishedDate(iso: string | undefined): string | undefined {
  if (!iso) return undefined;
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return undefined;
  return `${date.getFullYear()}年${date.getMonth() + 1}月${date.getDate()}日`;
}

function formatAssetSize(bytes: number | undefined): string | undefined {
  if (!bytes || bytes <= 0) return undefined;
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  if (bytes >= 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${bytes} B`;
}

/** Strips light Markdown punctuation from GitHub release notes so they read cleanly as plain text. */
function formatReleaseNotes(notes: string): string {
  return notes
    .replace(/^#{1,6}\s+/gm, "")
    .replace(/\*\*(.+?)\*\*/g, "$1")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/^\s*[-*]\s+/gm, "• ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export function AboutSettings({ info, loadError, logoSrc, update, onUpdate, tips }: {
  /** The first-run tips: on from where they were skipped, or from the start. */
  tips?: { label: "开始" | "继续" | "重新开始"; onStart(): void };
  info: AboutInfo | null;
  loadError?: string;
  logoSrc: string;
  update?: AppUpdateState | null;
  onUpdate?(state: AppUpdateState): void;
}) {
  const [error, setError] = useState("");
  const [licenseError, setLicenseError] = useState("");
  const [logsError, setLogsError] = useState("");
  const [updateActionError, setUpdateActionError] = useState("");
  const [copied, copy] = useCopy();

  const checking = update?.status === "checking";
  const release = update?.status === "available" ? update.release : undefined;
  const publishedDate = formatPublishedDate(release?.publishedAt);
  const assetSize = formatAssetSize(release?.assetSize);
  const notes = release?.notes ? formatReleaseNotes(release.notes) : undefined;
  const dismissed = Boolean(release && update?.dismissedVersion === release.version);

  const versionDescription = checking
    ? "正在检查更新…"
    : update?.status === "up-to-date"
      ? "已是最新版本"
      : release
        ? `发现新版本 ${release.version}`
        : undefined;

  const checkUpdate = () => {
    if (checking) return;
    setUpdateActionError("");
    window.chalkLee.checkAppUpdate()
      .then(state => onUpdate?.(state))
      .catch(cause => setUpdateActionError(settingsErrorMessage(cause)));
  };

  const openProject = () => {
    setUpdateActionError("");
    window.chalkLee.openProjectHome().catch(cause => setUpdateActionError(settingsErrorMessage(cause)));
  };

  const openDownload = (target: "installer" | "release") => {
    setUpdateActionError("");
    window.chalkLee.openAppUpdateDownload(target).catch(cause => setUpdateActionError(settingsErrorMessage(cause)));
  };

  const dismiss = () => {
    if (!release) return;
    setUpdateActionError("");
    window.chalkLee.dismissAppUpdate(release.version)
      .then(state => onUpdate?.(state))
      .catch(cause => setUpdateActionError(settingsErrorMessage(cause)));
  };

  return <>
    <header className="settings-about-hero">
      <img src={logoSrc} alt="ChalkLee" />
    </header>
    {!info ? loadError
      ? <p className="settings-load-error" role="alert"><AlertCircle size={15} aria-hidden="true" />{loadError}</p>
      : <p className="settings-loading"><LoaderCircle size={15} className="settings-spin" aria-hidden="true" />正在读取…</p>
    : <>
      <SettingsGroup>
        <SettingsRow id="about-version" label="版本" description={versionDescription} error={update?.status === "error" ? update.error : updateActionError || undefined}>
          <div className="settings-about-version-control">
            <span className="settings-value">{info.version}</span>
            <button type="button" className="settings-secondary" disabled={checking} onClick={checkUpdate}>
              {checking ? <LoaderCircle size={13} className="settings-spin" aria-hidden="true" /> : <RefreshCw size={13} aria-hidden="true" />}
              {checking ? "正在检查…" : "检查更新"}
            </button>
            <button type="button" className="settings-secondary" onClick={openProject}>
              <ExternalLink size={13} aria-hidden="true" />项目地址
            </button>
          </div>
        </SettingsRow>
        {release ? <div className="settings-update-panel" data-setting-id="about-update-release">
          <div className="settings-update-header">
            <strong className="settings-update-title">新版本 {release.version}</strong>
            {publishedDate ? <span className="settings-update-meta">发布于 {publishedDate}</span> : null}
          </div>
          {notes ? <div className="settings-update-notes">{notes}</div> : null}
          {release.assetName ? <p className="settings-update-asset">安装包：{release.assetName}{assetSize ? `（${assetSize}）` : ""}</p> : null}
          <div className="settings-update-actions">
            <button type="button" className="settings-primary" onClick={() => openDownload("installer")}>
              {release.downloadUrl ? <Download size={13} aria-hidden="true" /> : <ExternalLink size={13} aria-hidden="true" />}
              {release.downloadUrl ? "下载安装包" : "前往下载"}
            </button>
            {release.downloadUrl ? <button type="button" className="settings-secondary" onClick={() => openDownload("release")}>
              <ExternalLink size={13} aria-hidden="true" />打开发布页
            </button> : null}
            {!dismissed ? <button type="button" className="settings-text-button" onClick={dismiss}>暂不提醒</button> : null}
          </div>
        </div> : null}
        <SettingsRow id="about-runtime" label="运行环境" description={`${info.os}（${info.arch}）`}>
          <span className="settings-value settings-runtime">
            <span>Electron {info.electron}</span><span>Chromium {info.chrome.split(".")[0]}</span><span>Node.js {info.node}</span>
          </span>
        </SettingsRow>
        <SettingsRow id="about-data" label="数据目录" description={<span className="settings-path" title={info.dataDirectory}>{info.dataDirectory}</span>}
          error={error || undefined}>
          <button type="button" className="settings-secondary" onClick={() => { setError(""); window.chalkLee.revealAppData().catch(cause => setError(settingsErrorMessage(cause))); }}>
            <FolderOpen size={13} aria-hidden="true" />打开
          </button>
        </SettingsRow>
      </SettingsGroup>
      <SettingsGroup>
        {tips ? <SettingsRow id="about-tips" label="新手引导" description={tips.label === "继续" ? "从上次跳过的地方接着走。" : "跟着提示走一遍转换、改题、导出和选题。"}>
          <button type="button" className="settings-secondary" onClick={tips.onStart}>
            {tips.label === "重新开始" ? <RotateCcw size={13} aria-hidden="true" /> : <Play size={13} aria-hidden="true" />}{tips.label}
          </button>
        </SettingsRow> : null}
        <SettingsRow id="about-copy" label="复制版本信息" description="反馈问题时附上，方便定位原因。">
          <button type="button" className="settings-secondary" onClick={() => { setError(""); copy("about", aboutSummary(info)).catch(cause => setError(settingsErrorMessage(cause))); }}>
            {copied ? <Check size={13} aria-hidden="true" /> : <Copy size={13} aria-hidden="true" />}{copied ? "已复制" : "复制"}
          </button>
        </SettingsRow>
        <SettingsRow id="about-logs" label="问题记录" description="反馈问题时与版本信息一起发送。" error={logsError || undefined}>
          <button type="button" className="settings-secondary" onClick={() => { setLogsError(""); window.chalkLee.revealLogs().catch(cause => setLogsError(settingsErrorMessage(cause))); }}>
            <FolderOpen size={13} aria-hidden="true" />打开
          </button>
        </SettingsRow>
        <SettingsRow id="about-license" label="许可证" description="© 2026 seven0x16，采用 GNU AGPL 3.0 开源协议"
          error={licenseError || undefined}>
          <button type="button" className="settings-secondary" onClick={() => { setLicenseError(""); window.chalkLee.openLicense().catch(cause => setLicenseError(settingsErrorMessage(cause))); }}>
            <FileText size={13} aria-hidden="true" />查看
          </button>
        </SettingsRow>
      </SettingsGroup>
    </>}
  </>;
}
