import { useEffect, useState } from "react";
import { api, type AssetMeta, type DisplayStatus } from "../../lib/api";
import { base64ToFrame } from "../../lib/frame";
import type { LoadedEditorProject } from "./PixelEditor";

interface Props {
  refreshKey: number;
  onStatus: (s: DisplayStatus) => void;
  onError: (msg: string | null) => void;
  onLoadToEditor: (project: LoadedEditorProject) => void;
}

export function LibraryPanel({ refreshKey, onStatus, onError, onLoadToEditor }: Props) {
  const [assets, setAssets] = useState<AssetMeta[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = async () => {
    setLoading(true);
    try {
      const res = await api.library.list();
      setAssets(res.assets);
    } catch (e) {
      onError(e instanceof Error ? e.message : "Could not load library");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, [refreshKey]);

  const handlePush = async (id: string) => {
    setBusyId(id);
    onError(null);
    try {
      onStatus(await api.library.push(id));
    } catch (e) {
      onError(e instanceof Error ? e.message : "Failed to push asset");
    } finally {
      setBusyId(null);
    }
  };

  const handleEdit = async (id: string) => {
    setBusyId(id);
    onError(null);
    try {
      const res = await api.library.frames(id);
      onLoadToEditor({
        name: res.asset.name,
        frames: res.frames_b64.map(base64ToFrame),
        frameMs: res.frame_ms,
        nonce: Date.now(),
      });
    } catch (e) {
      onError(e instanceof Error ? e.message : "Could not open asset in editor");
    } finally {
      setBusyId(null);
    }
  };

  const handleDelete = async (id: string) => {
    setBusyId(id);
    onError(null);
    try {
      await api.library.remove(id);
      setAssets((curr) => curr.filter((a) => a.id !== id));
    } catch (e) {
      onError(e instanceof Error ? e.message : "Could not delete asset");
    } finally {
      setBusyId(null);
    }
  };

  if (loading) {
    return <p className="card-sub">Loading local library…</p>;
  }

  if (assets.length === 0) {
    return (
      <div className="dropzone" style={{ cursor: "default" }}>
        <div>Your local library is empty.</div>
        <div className="card-sub">Save an artwork from Pixel Editor or Image &amp; GIF Lab to keep it here for one-click access.</div>
      </div>
    );
  }

  return (
    <div className="library-grid">
      {assets.map((a) => (
        <article key={a.id} className="asset-card">
          <div className="asset-thumb-wrap">
            <img src={`/api/v1/library/${a.id}/file`} alt={a.name} className="asset-thumb" />
            <span className="asset-badge">{a.kind === "animation" ? `GIF · ${a.frame_count}f` : "PNG"}</span>
          </div>
          <div className="asset-name" title={a.name}>
            {a.name}
          </div>
          <div className="card-sub">{(a.size_bytes / 1024).toFixed(1)} KB</div>
          <div className="row" style={{ marginTop: 8 }}>
            <button
              className="btn btn-primary"
              style={{ flex: 1, padding: "6px 8px" }}
              disabled={busyId !== null}
              onClick={() => void handlePush(a.id)}
            >
              Push
            </button>
            <button
              className="btn btn-ghost"
              style={{ padding: "6px 8px" }}
              disabled={busyId !== null}
              onClick={() => void handleEdit(a.id)}
            >
              Edit
            </button>
            <button
              className="btn btn-danger"
              style={{ padding: "6px 8px" }}
              disabled={busyId !== null}
              onClick={() => void handleDelete(a.id)}
            >
              ×
            </button>
          </div>
        </article>
      ))}
    </div>
  );
}
