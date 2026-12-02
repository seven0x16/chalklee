import { useEffect, useRef, useState } from "react";
import { FolderOpen, ScanSearch } from "lucide-react";
import type { RedrawEngineCheck, RedrawEngineStatus } from "../../../shared/contracts";
import { SettingsGroup, SettingsRow, settingsErrorMessage } from "./settingsControls";

/**
 * The optional LaTeX engine that draws a figure again on this machine. Its self-check compiles a sample figure with
 * no model involved: the one thing that tells a teacher their setup works before a redraw needs it.
 */
export function RedrawEngineSettings() {
  const [status, setStatus] = useState<RedrawEngineStatus | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [check, setCheck] = useState<RedrawEngineCheck | null>(null);
  const [checking, setChecking] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [problem, setProblem] = useState<string | null>(null);
  const alive = useRef(true);

  useEffect(() => {
    alive.current = true;
    reload();
    return () => { alive.current = false; };
  }, []);

  function reload() {
    window.chalkLee.redrawEngine()
      .then(value => { if (alive.current) { setStatus(value); setLoadError(null); } })
      .catch(error => { if (alive.current) setLoadError(settingsErrorMessage(error)); });
  }

  // A first check downloads a whole TeX installation; a counter is the difference between "working" and "hung".
  useEffect(() => {
    if (!checking) return;
    const startedAt = Date.now();
    const timer = window.setInterval(() => setElapsed(Math.round((Date.now() - startedAt) / 1000)), 500);
    return () => window.clearInterval(timer);
  }, [checking]);

  const runCheck = async () => {
    if (checking) return;
    setChecking(true); setCheck(null); setProblem(null); setElapsed(0);
    try {
      const result = await window.chalkLee.checkRedrawEngine();
      if (!alive.current) return;
      setCheck(result);
      // The sample may have just warmed the cache, or the teacher may have dropped the engine in since the last read.
      reload();
    } catch (error) {
      if (alive.current) setProblem(settingsErrorMessage(error));
    } finally {
      if (alive.current) setChecking(false);
    }
  };

  const openFolder = async () => {
    setProblem(null);
    try {
      await window.chalkLee.openRedrawTexFolder();
      reload();
    } catch (error) {
      setProblem(settingsErrorMessage(error));
    }
  };

  const engineValue = !status ? "" : status.installed ? (status.version ? `tectonic ${status.version}` : "已找到") : "未安装";
  const engineNote = !status ? undefined
    : status.installed
      ? (status.cacheWarm ? "TeX 宏包已经在这台电脑上，重绘不必联网。" : "TeX 宏包还没下载好，第一次重绘会联网下载。")
      : "没有找到 tectonic；把可执行文件放进下面的目录，再点一次自检。";

  return <SettingsGroup title="本地重绘（LaTeX 引擎）"
    footnote="本地重绘分两步：模型把这张图读成 TikZ 代码，再由这台电脑编译成清晰的图。自检只做编译这一步，不调用模型，所以不产生费用；模型仍需在「ChalkLee AI」里配置好。">
    {loadError ? <SettingsRow id="redraw-engine-state" label="引擎" error={loadError} /> : null}
    {!loadError ? <SettingsRow id="redraw-engine-state" label="引擎" description={engineNote}>
      <span className="settings-value">{engineValue}</span>
    </SettingsRow> : null}
    {!loadError ? <SettingsRow id="redraw-engine-model" label="模型服务" description={status?.modelReady ? undefined : status?.modelNotice}>
      <span className="settings-value">{status ? (status.modelReady ? "已配置" : "未配置") : ""}</span>
    </SettingsRow> : null}
    {!loadError ? <SettingsRow id="redraw-engine-check" label="自检"
      description={checking
        ? `正在编译示例图，已用 ${elapsed} 秒。第一次要下载宏包和中文字体，可能要几分钟。`
        : check?.ok ? <span className="settings-check-ok">{check.message}</span>
          : "编译一张示例图（中文标注、数学符号、箭头和曲线），确认缺不缺宏包。"}
      error={problem ?? (check && !check.ok ? check.message : undefined)}>
      <button type="button" className="settings-secondary" disabled={checking} onClick={() => void runCheck()}>
        <ScanSearch size={14} aria-hidden="true" />{checking ? "正在自检…" : "开始自检"}
      </button>
    </SettingsRow> : null}
    {!loadError ? <SettingsRow id="redraw-engine-folder" label="引擎目录" description={<span className="settings-path">{status?.folder ?? ""}</span>}>
      <button type="button" className="settings-secondary" onClick={() => void openFolder()}>
        <FolderOpen size={14} aria-hidden="true" />打开目录
      </button>
    </SettingsRow> : null}
  </SettingsGroup>;
}
