import { useCallback, useRef, useState } from "react";
import {
  Upload,
  ExternalLink,
  Info,
  Copy,
  Check,
  X,
  ShieldCheck,
  FileBox,
  ChevronUp,
  ChevronDown,
} from "lucide-react";

interface ModEntry {
  id: string;
  file: File;
  filename: string;
  modId: string;
  siteName: string;
  siteUrl: string;
  version: string;
  gameVersion: string;
  author: string;
  description: string;
  sha1: string;
  sha256: string;
  md5: string;
  fileSize: string;
  uploadDate: string;
  status: "verified" | "warning" | "unknown";
}

type SortKey = "filename" | "modId" | "siteName" | "status";

const MODRINTH_API_BASE = "https://api.modrinth.com/v2";

const LOCAL_FALLBACK_MODS: Record<
  string,
  {
    siteName: string;
    siteUrl: string;
    author: string;
    description: string;
    status: ModEntry["status"];
  }
> = {
  optifine: {
    siteName: "OptiFine HD Ultra",
    siteUrl: "https://optifine.net/downloads",
    author: "sp614x",
    description: "Оптимизационный мод для Minecraft с поддержкой HD-текстур и расширенных настроек графики.",
    status: "verified",
  },
  sodium: {
    siteName: "Sodium",
    siteUrl: "https://modrinth.com/mod/sodium",
    author: "CaffeineMC",
    description: "Современный рендер-движок и клиентская оптимизация производительности.",
    status: "verified",
  },
  iris: {
    siteName: "Iris Shaders",
    siteUrl: "https://modrinth.com/mod/iris",
    author: "Iris Team",
    description: "Мод шейдеров для Minecraft с совместимостью популярных шейдерпаков.",
    status: "verified",
  },
  "fabric-api": {
    siteName: "Fabric API",
    siteUrl: "https://modrinth.com/mod/fabric-api",
    author: "FabricMC",
    description: "Базовая API-библиотека, необходимая для многих модов Fabric.",
    status: "verified",
  },
};

interface ModrinthVersionFile {
  hashes: {
    sha1?: string;
    sha512?: string;
  };
  url: string;
  filename: string;
  primary: boolean;
}

interface ModrinthVersion {
  id: string;
  project_id?: string;
  mod_id?: string;
  author_id: string;
  version_number: string;
  name: string;
  game_versions: string[];
  loaders: string[];
  files: ModrinthVersionFile[];
  date_published: string;
}

interface ModrinthProject {
  id: string;
  slug: string;
  title: string;
  description: string;
}

interface ModrinthUser {
  id: string;
  username: string;
  name: string | null;
}

interface FileAnalysis {
  id: string;
  file: File;
  filename: string;
  modIdGuess: string;
  versionGuess: string;
  gameVersionGuess: string;
  fileSize: string;
  uploadDate: string;
  sha1: string;
  sha256: string;
  md5: string;
}

function toHex(buffer: ArrayBuffer): string {
  return Array.from(new Uint8Array(buffer), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

function md5FromArrayBuffer(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  const originalLength = bytes.length;

  const withPaddingLength = ((originalLength + 9 + 63) >> 6) << 6;
  const padded = new Uint8Array(withPaddingLength);
  padded.set(bytes);
  padded[originalLength] = 0x80;

  const bitLength = originalLength * 8;
  const dataView = new DataView(padded.buffer);
  dataView.setUint32(withPaddingLength - 8, bitLength >>> 0, true);
  dataView.setUint32(withPaddingLength - 4, Math.floor(bitLength / 0x100000000), true);

  let a0 = 0x67452301;
  let b0 = 0xefcdab89;
  let c0 = 0x98badcfe;
  let d0 = 0x10325476;

  const s = [
    7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22,
    5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20,
    4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23,
    6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21,
  ];

  const k = Array.from({ length: 64 }, (_, index) => Math.floor(Math.abs(Math.sin(index + 1)) * 0x100000000) >>> 0);

  const leftRotate = (value: number, amount: number): number => ((value << amount) | (value >>> (32 - amount))) >>> 0;

  for (let chunkOffset = 0; chunkOffset < padded.length; chunkOffset += 64) {
    const m = new Uint32Array(16);

    for (let i = 0; i < 16; i += 1) {
      m[i] = dataView.getUint32(chunkOffset + i * 4, true);
    }

    let a = a0;
    let b = b0;
    let c = c0;
    let d = d0;

    for (let i = 0; i < 64; i += 1) {
      let f: number;
      let g: number;

      if (i < 16) {
        f = (b & c) | (~b & d);
        g = i;
      } else if (i < 32) {
        f = (d & b) | (~d & c);
        g = (5 * i + 1) % 16;
      } else if (i < 48) {
        f = b ^ c ^ d;
        g = (3 * i + 5) % 16;
      } else {
        f = c ^ (b | ~d);
        g = (7 * i) % 16;
      }

      const temp = d;
      d = c;
      c = b;
      b = (b + leftRotate((a + f + k[i] + m[g]) >>> 0, s[i])) >>> 0;
      a = temp;
    }

    a0 = (a0 + a) >>> 0;
    b0 = (b0 + b) >>> 0;
    c0 = (c0 + c) >>> 0;
    d0 = (d0 + d) >>> 0;
  }

  const digest = new Uint8Array(16);
  const outView = new DataView(digest.buffer);
  outView.setUint32(0, a0, true);
  outView.setUint32(4, b0, true);
  outView.setUint32(8, c0, true);
  outView.setUint32(12, d0, true);

  return Array.from(digest, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

function formatFileSize(bytes: number): string {
  if (bytes < 1024) {
    return `${bytes} B`;
  }

  const units = ["KB", "MB", "GB"];
  let value = bytes / 1024;
  let unitIndex = 0;

  while (value >= 1024 && unitIndex < units.length - 1) {
    value /= 1024;
    unitIndex += 1;
  }

  return `${value.toFixed(value >= 100 ? 0 : value >= 10 ? 1 : 2)} ${units[unitIndex]}`;
}

function extractBaseName(fileName: string): string {
  return fileName.replace(/\.[^.]+$/, "");
}

function extractVersion(fileName: string): string {
  const versionMatch = fileName.match(/(?:^|[_\-+])v?(\d+(?:\.\d+)+(?:[a-z0-9._+-]*)?)/i);
  return versionMatch?.[1] ?? "Не указана";
}

function extractGameVersion(fileName: string): string {
  const gameVersionMatch = fileName.match(/(?:mc|minecraft|for|\+)(\d+\.\d+(?:\.\d+)?)/i);
  return gameVersionMatch?.[1] ?? "Неизвестно";
}

function deriveModId(fileName: string): string {
  const base = extractBaseName(fileName);
  const tokens = base.split(/[\s._+-]+/).filter(Boolean);

  const idTokens: string[] = [];
  for (const token of tokens) {
    if (/^v?\d/i.test(token) || /^mc\d/i.test(token) || /^forge$/i.test(token) || /^fabric$/i.test(token)) {
      break;
    }

    idTokens.push(token);
  }

  const candidate = (idTokens.length > 0 ? idTokens : tokens)
    .join("-")
    .replace(/[^a-z0-9-]+/gi, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "")
    .toLowerCase();

  return candidate || "unknown-mod";
}

function createFallbackSiteData(modId: string): Pick<ModEntry, "siteName" | "siteUrl" | "author" | "description" | "status"> {
  const known = LOCAL_FALLBACK_MODS[modId];

  if (known) {
    return known;
  }

  return {
    siteName: "Не найдено в базе",
    siteUrl: "",
    author: "Неизвестно",
    description: "Для этого файла не найдено однозначного соответствия в локальной базе. Проверьте источник вручную.",
    status: "warning",
  };
}

function chunk<T>(items: T[], size: number): T[][] {
  if (items.length === 0) {
    return [];
  }

  const result: T[][] = [];
  for (let index = 0; index < items.length; index += size) {
    result.push(items.slice(index, index + size));
  }
  return result;
}

async function fetchModrinthVersionsBySha1(sha1Hashes: string[]): Promise<Map<string, ModrinthVersion>> {
  if (sha1Hashes.length === 0) {
    return new Map();
  }

  const response = await fetch(`${MODRINTH_API_BASE}/version_files`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      hashes: sha1Hashes,
      algorithm: "sha1",
    }),
  });

  if (!response.ok) {
    throw new Error(`Modrinth version lookup failed: ${response.status}`);
  }

  const payload = (await response.json()) as Record<string, ModrinthVersion>;
  const versionMap = new Map<string, ModrinthVersion>();

  for (const [hash, version] of Object.entries(payload)) {
    versionMap.set(hash.toLowerCase(), version);
  }

  return versionMap;
}

async function fetchModrinthProjectsByIds(projectIds: string[]): Promise<Map<string, ModrinthProject>> {
  const projectMap = new Map<string, ModrinthProject>();

  for (const projectIdChunk of chunk(projectIds, 80)) {
    const idsParam = encodeURIComponent(JSON.stringify(projectIdChunk));
    const response = await fetch(`${MODRINTH_API_BASE}/projects?ids=${idsParam}`);
    if (!response.ok) {
      continue;
    }

    const projects = (await response.json()) as ModrinthProject[];
    for (const project of projects) {
      projectMap.set(project.id, project);
    }
  }

  return projectMap;
}

async function fetchModrinthUsersByIds(userIds: string[]): Promise<Map<string, ModrinthUser>> {
  const userMap = new Map<string, ModrinthUser>();

  for (const userIdChunk of chunk(userIds, 80)) {
    const idsParam = encodeURIComponent(JSON.stringify(userIdChunk));
    const response = await fetch(`${MODRINTH_API_BASE}/users?ids=${idsParam}`);
    if (!response.ok) {
      continue;
    }

    const users = (await response.json()) as ModrinthUser[];
    for (const user of users) {
      userMap.set(user.id, user);
    }
  }

  return userMap;
}

async function analyzeFile(file: File, index: number): Promise<FileAnalysis> {
  const buffer = await file.arrayBuffer();
  const [sha1Buffer, sha256Buffer] = await Promise.all([
    crypto.subtle.digest("SHA-1", buffer),
    crypto.subtle.digest("SHA-256", buffer),
  ]);

  const sha1 = toHex(sha1Buffer);
  const sha256 = toHex(sha256Buffer);
  const md5 = md5FromArrayBuffer(buffer);

  const filename = file.name;
  return {
    id: `${Date.now()}-${index}-${filename}`,
    file,
    filename,
    modIdGuess: deriveModId(filename),
    versionGuess: extractVersion(filename),
    gameVersionGuess: extractGameVersion(filename),
    fileSize: formatFileSize(file.size),
    uploadDate: new Date().toLocaleDateString("ru-RU"),
    sha1,
    sha256,
    md5,
  };
}

function buildModEntryFromAnalysis(
  analysis: FileAnalysis,
  versionMap: Map<string, ModrinthVersion>,
  projectMap: Map<string, ModrinthProject>,
  userMap: Map<string, ModrinthUser>,
  modrinthLookupUnavailable: boolean,
): ModEntry {
  const matchedVersion = versionMap.get(analysis.sha1);

  if (matchedVersion) {
    const projectId = matchedVersion.project_id ?? matchedVersion.mod_id ?? "";
    const project = projectMap.get(projectId);
    const author = userMap.get(matchedVersion.author_id);

    const modId = project?.slug ?? analysis.modIdGuess;
    const siteName = project?.title ?? matchedVersion.name ?? "Modrinth";
    const siteUrl = project?.slug
      ? `https://modrinth.com/mod/${project.slug}/version/${matchedVersion.id}`
      : projectId
        ? `https://modrinth.com/mod/${projectId}`
        : "";
    const version = matchedVersion.version_number || analysis.versionGuess;
    const gameVersion = matchedVersion.game_versions?.[0] ?? analysis.gameVersionGuess;
    const loaderLine = matchedVersion.loaders?.length ? `Загрузчики: ${matchedVersion.loaders.join(", ")}` : "";
    const description = project?.description?.trim() || loaderLine || "Файл найден в Modrinth по хэшу.";
    const publishedDate = matchedVersion.date_published
      ? new Date(matchedVersion.date_published).toLocaleDateString("ru-RU")
      : analysis.uploadDate;

    return {
      id: analysis.id,
      file: analysis.file,
      filename: analysis.filename,
      modId,
      siteName,
      siteUrl,
      version,
      gameVersion,
      author: author?.name || author?.username || "Modrinth",
      description,
      sha1: analysis.sha1,
      sha256: analysis.sha256,
      md5: analysis.md5,
      fileSize: analysis.fileSize,
      uploadDate: publishedDate,
      status: "verified",
    };
  }

  const fallback = createFallbackSiteData(analysis.modIdGuess);
  const fallbackDescription = modrinthLookupUnavailable
    ? "Не удалось получить ответ от Modrinth API. Проверьте интернет и повторите попытку."
    : fallback.description;

  return {
    id: analysis.id,
    file: analysis.file,
    filename: analysis.filename,
    modId: analysis.modIdGuess,
    siteName: fallback.siteName,
    siteUrl: fallback.siteUrl,
    version: analysis.versionGuess,
    gameVersion: analysis.gameVersionGuess,
    author: fallback.author,
    description: fallbackDescription,
    sha1: analysis.sha1,
    sha256: analysis.sha256,
    md5: analysis.md5,
    fileSize: analysis.fileSize,
    uploadDate: analysis.uploadDate,
    status: fallback.status,
  };
}

async function buildModEntries(files: File[]): Promise<ModEntry[]> {
  const analyses: FileAnalysis[] = [];
  for (const [index, file] of files.entries()) {
    analyses.push(await analyzeFile(file, index));
  }

  let modrinthLookupUnavailable = false;
  let versionMap = new Map<string, ModrinthVersion>();
  let projectMap = new Map<string, ModrinthProject>();
  let userMap = new Map<string, ModrinthUser>();

  try {
    const sha1Hashes = analyses.map((analysis) => analysis.sha1);
    versionMap = await fetchModrinthVersionsBySha1(sha1Hashes);

    const uniqueProjectIds = [...new Set(
      [...versionMap.values()]
        .map((version) => version.project_id ?? version.mod_id ?? "")
        .filter((value) => value.length > 0),
    )];
    const uniqueUserIds = [...new Set(
      [...versionMap.values()]
        .map((version) => version.author_id)
        .filter((value) => value.length > 0),
    )];

    [projectMap, userMap] = await Promise.all([
      fetchModrinthProjectsByIds(uniqueProjectIds),
      fetchModrinthUsersByIds(uniqueUserIds),
    ]);
  } catch {
    modrinthLookupUnavailable = true;
  }

  return analyses.map((analysis) =>
    buildModEntryFromAnalysis(analysis, versionMap, projectMap, userMap, modrinthLookupUnavailable),
  );
}

async function openExternalLink(url: string): Promise<void> {
  if (!url) {
    return;
  }

  const openInBrowser = (window as Window & {
    electronAPI?: { openExternal?: (target: string) => Promise<void> | void };
    __TAURI__?: { shell?: { open?: (target: string) => Promise<void> | void } };
  });

  if (openInBrowser.electronAPI?.openExternal) {
    await openInBrowser.electronAPI.openExternal(url);
    return;
  }

  if (openInBrowser.__TAURI__?.shell?.open) {
    await openInBrowser.__TAURI__.shell.open(url);
    return;
  }

  window.open(url, "_blank", "noopener,noreferrer");
}

function CopyButton({ value }: { value: string }) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    await navigator.clipboard.writeText(value);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1600);
  };

  return (
    <button
      type="button"
      onClick={handleCopy}
      className="hash-copy-button"
      title="Скопировать"
      aria-label={copied ? "Скопировано" : "Скопировать"}
    >
      {copied ? (
        <>
          <Check size={13} className="text-emerald-400" />
          <span className="text-emerald-400 text-[11px]">Скопировано</span>
        </>
      ) : (
        <>
          <Copy size={13} />
          <span className="text-[11px]">Копировать</span>
        </>
      )}
    </button>
  );
}

function StatusBadge({ status }: { status: ModEntry["status"] }) {
  if (status === "verified") {
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-semibold tracking-wide bg-emerald-500/15 text-emerald-400 border border-emerald-500/25">
        <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 inline-block" />
        Верифицирован
      </span>
    );
  }

  if (status === "warning") {
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-semibold tracking-wide bg-amber-500/15 text-amber-400 border border-amber-500/25">
        <span className="w-1.5 h-1.5 rounded-full bg-amber-400 inline-block" />
        Проверить вручную
      </span>
    );
  }

  return (
    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-semibold tracking-wide bg-secondary text-muted-foreground border border-border">
      <span className="w-1.5 h-1.5 rounded-full bg-muted-foreground inline-block" />
      Анализ...
    </span>
  );
}

function ModModal({ mod, onClose }: { mod: ModEntry; onClose: () => void }) {
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      style={{ background: "rgba(0,0,0,0.72)" }}
      onClick={(event) => {
        if (event.target === event.currentTarget) {
          onClose();
        }
      }}
    >
      <div className="relative w-full max-w-lg rounded-xl border border-border shadow-2xl overflow-hidden" style={{ background: "#13151c" }}>
        <div className="flex items-start justify-between px-6 pt-5 pb-4 border-b border-border">
          <div>
            <div className="flex items-center gap-2 mb-1">
              <FileBox size={16} className="text-primary" />
              <span className="text-xs text-muted-foreground font-mono">{mod.modId}</span>
              <StatusBadge status={mod.status} />
            </div>
            <h2 className="text-base font-semibold text-foreground leading-tight">{mod.siteName}</h2>
            <p className="text-xs text-muted-foreground mt-0.5 font-mono">{mod.filename}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-muted-foreground hover:text-foreground hover:bg-white/10 transition-colors mt-0.5"
            title="Закрыть"
          >
            <X size={16} />
          </button>
        </div>

        <div className="px-6 py-5 space-y-5">
          <div className="grid grid-cols-2 gap-3">
            {[
              { label: "Автор", value: mod.author },
              { label: "Версия", value: mod.version },
              { label: "Версия игры", value: mod.gameVersion },
              { label: "Размер файла", value: mod.fileSize },
              { label: "Дата проверки", value: mod.uploadDate },
            ].map(({ label, value }) => (
              <div key={label} className="rounded-lg p-3" style={{ background: "#1a1d27" }}>
                <p className="text-[10px] font-semibold uppercase tracking-widest text-muted-foreground mb-1">{label}</p>
                <p className="text-sm font-medium text-foreground">{value}</p>
              </div>
            ))}
          </div>

          <div>
            <p className="text-[10px] font-semibold uppercase tracking-widest text-muted-foreground mb-2">Описание</p>
            <p className="text-sm text-muted-foreground leading-relaxed">{mod.description}</p>
          </div>

          <div>
            <p className="text-[10px] font-semibold uppercase tracking-widest text-muted-foreground mb-2">Контрольные суммы</p>
            <div className="space-y-2">
              {[
                { label: "SHA1", value: mod.sha1 },
                { label: "SHA256", value: mod.sha256 },
                { label: "MD5", value: mod.md5 },
              ].map(({ label, value }) => (
                <div key={label} className="rounded-lg border border-border px-3 py-2.5" style={{ background: "#0d0f14" }}>
                  <div className="flex items-center justify-between gap-2 mb-1">
                    <span className="text-[10px] font-bold tracking-widest text-primary uppercase">{label}</span>
                    <CopyButton value={value} />
                  </div>
                  <p className="text-xs text-foreground break-all leading-relaxed select-all" style={{ fontFamily: "'JetBrains Mono', monospace" }}>
                    {value}
                  </p>
                </div>
              ))}
            </div>
          </div>
        </div>

        {mod.siteUrl && (
          <div className="px-6 pb-5">
            <button
              type="button"
              onClick={() => {
                void openExternalLink(mod.siteUrl);
              }}
              className="flex items-center justify-center gap-2 w-full py-2.5 rounded-lg text-sm font-semibold transition-colors"
              style={{ background: "#7c3aed", color: "#fff" }}
              onMouseEnter={(event) => {
                event.currentTarget.style.background = "#6d28d9";
              }}
              onMouseLeave={(event) => {
                event.currentTarget.style.background = "#7c3aed";
              }}
            >
              <ExternalLink size={14} />
              Перейти на сайт
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

function Dropzone({ onFiles, loading }: { onFiles: (files: File[]) => void; loading: boolean }) {
  const [dragging, setDragging] = useState(false);
  const dragCounter = useRef(0);
  const inputRef = useRef<HTMLInputElement>(null);

  const consumeFiles = useCallback(
    (files: File[]) => {
      const jarFiles = files.filter((file) => file.name.toLowerCase().endsWith(".jar"));
      if (jarFiles.length > 0) {
        onFiles(jarFiles);
      }
    },
    [onFiles],
  );

  const handleDragEnter = (event: React.DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    dragCounter.current += 1;
    setDragging(true);
  };

  const handleDragLeave = (event: React.DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    dragCounter.current = Math.max(0, dragCounter.current - 1);

    if (dragCounter.current === 0) {
      setDragging(false);
    }
  };

  const handleDrop = (event: React.DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    dragCounter.current = 0;
    setDragging(false);
    consumeFiles(Array.from(event.dataTransfer.files));
  };

  const handleChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    consumeFiles(Array.from(event.target.files ?? []));
    event.target.value = "";
  };

  return (
    <div className="flex flex-col items-center justify-center min-h-screen bg-background px-4">
      <div className="flex items-center gap-2.5 mb-12">
        <div className="w-8 h-8 rounded-lg flex items-center justify-center" style={{ background: "#7c3aed" }}>
          <ShieldCheck size={16} className="text-white" />
        </div>
        <span className="text-base font-semibold text-foreground tracking-tight">ModVerify</span>
        <span className="text-[10px] font-bold px-1.5 py-0.5 rounded tracking-widest uppercase" style={{ background: "#1e2130", color: "#7c3aed" }}>
          Beta
        </span>
      </div>

      <div
        role="button"
        tabIndex={0}
        onClick={() => {
          inputRef.current?.click();
        }}
        onKeyDown={(event) => {
          if (event.key === "Enter" || event.key === " ") {
            event.preventDefault();
            inputRef.current?.click();
          }
        }}
        onDragEnter={handleDragEnter}
        onDragOver={(event) => {
          event.preventDefault();
          setDragging(true);
        }}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
        className={`dropzone-root ${dragging ? "dropzone-root--active" : ""} ${loading ? "dropzone-root--loading" : ""}`.trim()}
      >
        <div className="flex flex-col items-center gap-4 text-center pointer-events-none">
          <div className="dropzone-icon-wrap">
            <Upload size={28} className="dropzone-icon" />
          </div>

          <div>
            <p className="text-lg font-semibold text-foreground mb-1.5">Перетащите моды сюда...</p>
            <p className="text-sm text-muted-foreground">...или нажмите для выбора файлов на компьютере</p>
          </div>

          <div className="flex items-center gap-2 mt-2 px-4 py-2 rounded-lg text-xs text-muted-foreground" style={{ background: "#1a1d27" }}>
            <FileBox size={12} className="text-primary" />
            Поддерживаемые форматы:
            <span style={{ fontFamily: "'JetBrains Mono', monospace" }} className="text-foreground">
              .jar
            </span>
          </div>

          {loading && <p className="text-xs text-primary">Обрабатываем новую партию файлов...</p>}
        </div>
      </div>

      <input ref={inputRef} type="file" accept=".jar" multiple className="hidden" onChange={handleChange} />

      <p className="text-xs text-muted-foreground mt-8 text-center max-w-sm">
        Файлы анализируются локально. Ни один мод не передаётся на сторонние серверы без вашего ведома.
      </p>
    </div>
  );
}

function ModTable({
  mods,
  onDetails,
  onReset,
}: {
  mods: ModEntry[];
  onDetails: (mod: ModEntry) => void;
  onReset: () => void;
}) {
  const [sort, setSort] = useState<{ key: SortKey; dir: "asc" | "desc" }>({
    key: "filename",
    dir: "asc",
  });

  const sorted = [...mods].sort((left, right) => {
    const factor = sort.dir === "asc" ? 1 : -1;
    return left[sort.key].localeCompare(right[sort.key], "ru") * factor;
  });

  const toggle = (key: SortKey) => {
    setSort((current) => {
      if (current.key === key) {
        return { key, dir: current.dir === "asc" ? "desc" : "asc" };
      }

      return { key, dir: "asc" };
    });
  };

  const SortIcon = ({ col }: { col: SortKey }) => {
    if (sort.key !== col) {
      return <ChevronUp size={12} className="opacity-20" />;
    }

    return sort.dir === "asc" ? <ChevronUp size={12} /> : <ChevronDown size={12} />;
  };

  const verified = mods.filter((mod) => mod.status === "verified").length;
  const warnings = mods.filter((mod) => mod.status === "warning").length;

  return (
    <div className="flex flex-col min-h-screen bg-background">
      <header className="flex items-center justify-between px-6 py-3 border-b border-border" style={{ background: "#0d0f14" }}>
        <div className="flex items-center gap-3">
          <div className="w-7 h-7 rounded-lg flex items-center justify-center" style={{ background: "#7c3aed" }}>
            <ShieldCheck size={14} className="text-white" />
          </div>
          <span className="text-sm font-semibold text-foreground">ModVerify</span>
          <div className="h-4 w-px bg-border" />
          <span className="text-xs text-muted-foreground">{mods.length} модов загружено</span>
        </div>

        <div className="flex items-center gap-4">
          <div className="flex items-center gap-1.5 text-xs text-emerald-400">
            <span className="w-2 h-2 rounded-full bg-emerald-400 inline-block" />
            {verified} верифицировано
          </div>
          {warnings > 0 && (
            <div className="flex items-center gap-1.5 text-xs text-amber-400">
              <span className="w-2 h-2 rounded-full bg-amber-400 inline-block" />
              {warnings} требуют проверки
            </div>
          )}
          <button
            type="button"
            onClick={onReset}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium text-muted-foreground border border-border hover:text-foreground hover:border-white/20 transition-colors"
          >
            <Upload size={11} />
            Загрузить ещё
          </button>
        </div>
      </header>

      <div className="flex-1 overflow-auto px-6 py-6">
        <div className="rounded-xl border border-border overflow-hidden" style={{ background: "#13151c" }}>
          <div className="grid text-[10px] font-bold tracking-widest uppercase text-muted-foreground px-4 py-3 border-b border-border" style={{ gridTemplateColumns: "2fr 1fr 2fr 1fr auto" }}>
            {(
              [
                ["filename", "Имя файла"],
                ["modId", "Mod ID"],
                ["siteName", "Название (сайт)"],
                ["status", "Статус"],
              ] as [SortKey, string][]
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => {
                  toggle(key);
                }}
                className="flex items-center gap-1 hover:text-foreground transition-colors text-left"
              >
                {label}
                <SortIcon col={key} />
              </button>
            ))}
            <span>Действия</span>
          </div>

          <div className="divide-y divide-border">
            {sorted.map((mod) => (
              <div
                key={mod.id}
                className="mods-table-row grid items-center px-4 transition-colors"
                style={{
                  gridTemplateColumns: "2fr 1fr 2fr 1fr auto",
                  minHeight: "60px",
                }}
              >
                <div className="py-3 pr-4">
                  <p className="text-sm font-medium text-foreground truncate" style={{ fontFamily: "'JetBrains Mono', monospace", fontSize: "12px" }} title={mod.filename}>
                    {mod.filename}
                  </p>
                </div>

                <div className="py-3 pr-4">
                  <span className="mod-id-chip text-xs px-2 py-0.5 rounded">{mod.modId}</span>
                </div>

                <div className="py-3 pr-4">
                  <p className="text-sm text-foreground font-medium truncate">{mod.siteName}</p>
                  <p className="text-xs text-muted-foreground mt-0.5">v{mod.version} · {mod.gameVersion}</p>
                </div>

                <div className="py-3 pr-4">
                  <StatusBadge status={mod.status} />
                </div>

                <div className="py-3 flex items-center gap-2">
                  <button
                    type="button"
                    className="row-link-button"
                    onClick={() => {
                      if (mod.siteUrl) {
                        void openExternalLink(mod.siteUrl);
                      }
                    }}
                    disabled={!mod.siteUrl}
                    title={mod.siteUrl ? "Открыть страницу мода" : "Ссылка не найдена"}
                  >
                    <ExternalLink size={13} />
                    Перейти на сайт
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      onDetails(mod);
                    }}
                    className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold border border-border text-muted-foreground hover:text-foreground hover:border-white/20 transition-colors"
                  >
                    <Info size={12} />
                    Подробнее
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

export default function App() {
  const [mods, setMods] = useState<ModEntry[] | null>(null);
  const [selected, setSelected] = useState<ModEntry | null>(null);
  const [isProcessing, setIsProcessing] = useState(false);

  const handleFiles = useCallback(async (files: File[]) => {
    // Важное требование: при новой партии файлов старый список всегда полностью сбрасывается.
    setSelected(null);
    setMods([]);
    setIsProcessing(true);

    try {
      const nextEntries = await buildModEntries(files);
      setMods(nextEntries);
    } finally {
      setIsProcessing(false);
    }
  }, []);

  if (mods === null || isProcessing) {
    return <Dropzone onFiles={handleFiles} loading={isProcessing} />;
  }

  return (
    <>
      <ModTable mods={mods} onDetails={setSelected} onReset={() => setMods(null)} />
      {selected && <ModModal mod={selected} onClose={() => setSelected(null)} />}
    </>
  );
}
