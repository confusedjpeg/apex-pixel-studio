import { useState } from "react";
import { api, type DiscoveredDevice, type DisplayStatus } from "../lib/api";

interface DevicePanelProps {
  status: DisplayStatus | null;
  onStatus: (s: DisplayStatus) => void;
  onError: (msg: string | null) => void;
}

export function DevicePanel({ status, onStatus, onError }: DevicePanelProps) {
  const [devices, setDevices] = useState<DiscoveredDevice[]>([]);
  const [scanning, setScanning] = useState(false);
  const [busyAddress, setBusyAddress] = useState<string | null>(null);
  const [manualAddress, setManualAddress] = useState("");

  const handleScan = async () => {
    setScanning(true);
    onError(null);
    try {
      const res = await api.scan(5);
      setDevices(res.devices);
      if (res.devices.length === 0) {
        onError("No IDM-* panels found nearby. Power on the display and close the phone app first.");
      }
    } catch (e) {
      onError(e instanceof Error ? e.message : "Bluetooth scan failed");
    } finally {
      setScanning(false);
    }
  };

  const handleConnect = async (address: string) => {
    const trimmed = address.trim();
    if (!trimmed) return;
    setBusyAddress(trimmed);
    onError(null);
    try {
      onStatus(await api.connect(trimmed));
    } catch (e) {
      onError(e instanceof Error ? e.message : "Could not connect");
    } finally {
      setBusyAddress(null);
    }
  };

  const handleDisconnect = async () => {
    setBusyAddress("__disconnect");
    onError(null);
    try {
      onStatus(await api.disconnect());
    } catch (e) {
      onError(e instanceof Error ? e.message : "Disconnect failed");
    } finally {
      setBusyAddress(null);
    }
  };

  const conn = status?.connection ?? "disconnected";

  return (
    <section className="card">
      <div className="card-head">
        <div>
          <h2 className="card-title">Bluetooth Link</h2>
          <p className="card-sub">iDotMatrix BLE (`IDM-*`)</p>
        </div>
        <span className={`pill pill-${conn}`}>{conn}</span>
      </div>

      <div className="row">
        <button className="btn btn-primary" onClick={handleScan} disabled={scanning}>
          {scanning ? "Scanning (5s)…" : "Scan Nearby"}
        </button>
        {conn !== "connected" && status?.last_address && (
          <button
            className="btn btn-accent"
            disabled={busyAddress !== null}
            onClick={() => void handleConnect(status.last_address!)}
          >
            Reconnect Last
          </button>
        )}
        {conn === "connected" && (
          <button className="btn btn-ghost" onClick={handleDisconnect} disabled={busyAddress !== null}>
            Disconnect
          </button>
        )}
      </div>

      {status?.address && conn === "connected" && (
        <div className="kv-strip">
          <span>Active device</span>
          <code>{status.address}</code>
        </div>
      )}

      {devices.length > 0 && (
        <ul className="device-list">
          {devices.map((d) => {
            const active = conn === "connected" && status?.address === d.address;
            return (
              <li key={d.address} className="device-item">
                <div>
                  <div className="device-name">{d.name}</div>
                  <div className="device-meta">
                    <code>{d.address}</code>
                    {d.rssi !== null && <span> · {d.rssi} dBm</span>}
                  </div>
                </div>
                <button
                  className={active ? "btn btn-ghost" : "btn btn-accent"}
                  disabled={active || busyAddress !== null}
                  onClick={() => handleConnect(d.address)}
                >
                  {active ? "Linked" : busyAddress === d.address ? "Linking…" : "Connect"}
                </button>
              </li>
            );
          })}
        </ul>
      )}

      <form
        className="row manual-row"
        onSubmit={(e) => {
          e.preventDefault();
          void handleConnect(manualAddress);
        }}
      >
        <input
          className="input"
          placeholder="Manual MAC (e.g. AA:BB:CC:DD:EE:FF)"
          value={manualAddress}
          onChange={(e) => setManualAddress(e.target.value)}
        />
        <button className="btn btn-ghost" type="submit" disabled={!manualAddress.trim() || busyAddress !== null}>
          Link
        </button>
      </form>
    </section>
  );
}
