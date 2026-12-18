"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { api } from "../../lib/api";
import { useApp } from "../providers";

const VISUALIZER_API = process.env.NEXT_PUBLIC_VISUALIZER_API_URL || "http://localhost:8001";

function makeTileTexture(product) {
  return new Promise((resolve, reject) => {
    const canvas = document.createElement("canvas");
    canvas.width = 512;
    canvas.height = 512;
    const ctx = canvas.getContext("2d");
    const color = product?.color || "#b8b8b8";
    const pattern = String(product?.pattern || "plain").toLowerCase();
    ctx.fillStyle = color;
    ctx.fillRect(0, 0, 512, 512);
    const light = "rgba(255,255,255,.22)";
    const dark = "rgba(0,0,0,.16)";

    if (pattern === "marble") {
      ctx.strokeStyle = light;
      ctx.lineWidth = 5;
      for (let i = 0; i < 7; i++) {
        ctx.beginPath();
        ctx.moveTo(-40, i * 100 + 30);
        ctx.bezierCurveTo(130, i * 100 - 50, 270, i * 100 + 100, 560, i * 100 - 25);
        ctx.stroke();
      }
    } else if (pattern === "plank") {
      ctx.strokeStyle = dark;
      ctx.lineWidth = 5;
      for (let x = 0; x <= 512; x += 128) {
        ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, 512); ctx.stroke();
      }
      for (let y = 128; y < 512; y += 128) {
        ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(512, y); ctx.stroke();
      }
      ctx.strokeStyle = light;
      for (let y = 20; y < 512; y += 42) {
        ctx.beginPath(); ctx.moveTo(8, y); ctx.bezierCurveTo(150, y - 8, 320, y + 8, 504, y - 3); ctx.stroke();
      }
    } else if (pattern === "hex") {
      ctx.strokeStyle = dark; ctx.lineWidth = 5;
      const r = 42;
      for (let y = -r; y < 560; y += r * 1.75) {
        for (let x = -r; x < 560; x += r * 2) {
          const cx = x + ((Math.round(y / (r * 1.75)) % 2) ? r : 0);
          ctx.beginPath();
          for (let i = 0; i < 6; i++) {
            const a = Math.PI / 3 * i;
            const px = cx + r * Math.cos(a), py = y + r * Math.sin(a);
            if (!i) ctx.moveTo(px, py); else ctx.lineTo(px, py);
          }
          ctx.closePath(); ctx.stroke();
        }
      }
    } else if (pattern === "checker") {
      ctx.fillStyle = light;
      for (let y = 0; y < 512; y += 128) for (let x = 0; x < 512; x += 128) if ((x / 128 + y / 128) % 2 === 0) ctx.fillRect(x, y, 128, 128);
    } else if (pattern === "speck") {
      for (let i = 0; i < 950; i++) {
        ctx.fillStyle = i % 2 ? light : dark;
        const x = Math.random() * 512, y = Math.random() * 512;
        ctx.beginPath(); ctx.arc(x, y, 1 + Math.random() * 2, 0, Math.PI * 2); ctx.fill();
      }
    } else if (pattern === "floral") {
      ctx.strokeStyle = light; ctx.lineWidth = 4;
      for (let y = 64; y < 512; y += 128) for (let x = 64; x < 512; x += 128) {
        for (let i = 0; i < 8; i++) {
          const a = Math.PI * 2 * i / 8;
          ctx.beginPath(); ctx.ellipse(x + Math.cos(a) * 19, y + Math.sin(a) * 19, 12, 22, a, 0, Math.PI * 2); ctx.stroke();
        }
        ctx.beginPath(); ctx.arc(x, y, 7, 0, Math.PI * 2); ctx.stroke();
      }
    }

    // A subtle ceramic edge and surface highlight; grout is produced by the tiling renderer.
    ctx.strokeStyle = "rgba(0,0,0,.10)"; ctx.lineWidth = 3; ctx.strokeRect(2, 2, 508, 508);
    canvas.toBlob((blob) => blob ? resolve(blob) : reject(new Error("Could not prepare tile texture.")), "image/png");
  });
}

async function readError(response) {
  try {
    const data = await response.json();
    return data.detail || data.error || "Visualisation request failed.";
  } catch {
    return "Visualisation service is unavailable. Check that the Python service is running.";
  }
}

export default function VisualiseRoom() {
  const { token } = useApp();
  const [products, setProducts] = useState([]);
  const [productId, setProductId] = useState("");
  const [roomFile, setRoomFile] = useState(null);
  const [roomUrl, setRoomUrl] = useState("");
  const [mask, setMask] = useState("");
  const [resultUrl, setResultUrl] = useState("");
  const [pattern, setPattern] = useState("grid");
  const [tileScale, setTileScale] = useState(1);
  const [busy, setBusy] = useState(false);
  const [stage, setStage] = useState("");
  const [error, setError] = useState("");
  const [serviceReady, setServiceReady] = useState(false);
  const objectUrls = useRef([]);

  const selected = useMemo(() => products.find((p) => p.id === productId), [products, productId]);

  useEffect(() => {
    api("/api/products").then((items) => {
      const tiles = items.filter((p) => !p.productType || p.productType === "TILE");
      setProducts(tiles);
      const requested = new URLSearchParams(window.location.search).get("product");
      if (tiles[0]) setProductId(tiles.some((p) => p.id === requested) ? requested : tiles[0].id);
    }).catch((e) => setError(e.message));
    fetch(`${VISUALIZER_API}/api/health`).then((r) => r.ok ? r.json() : null).then((d) => setServiceReady(Boolean(d?.model_loaded))).catch(() => setServiceReady(false));
  }, []);

  useEffect(() => () => {
    objectUrls.current.forEach((url) => URL.revokeObjectURL(url));
  }, []);

  function chooseRoom(file) {
    setError(""); setMask(""); setResultUrl("");
    if (!file) return;
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type) || file.size > 8 * 1024 * 1024) {
      setError("Choose a JPG, PNG or WebP room photo smaller than 8 MB."); return;
    }
    if (roomUrl) URL.revokeObjectURL(roomUrl);
    setRoomFile(file);
    const nextUrl = URL.createObjectURL(file);
    objectUrls.current.push(nextUrl);
    setRoomUrl(nextUrl);
  }

  async function detectFloor() {
    setError(""); setMask(""); setResultUrl("");
    if (!token) { setError("Please sign in before using room visualisation."); return; }
    if (!roomFile) { setError("Upload a room photo first."); return; }
    setBusy(true); setStage("Detecting the floor with SegFormer AI…");
    try {
      const form = new FormData(); form.append("room_image", roomFile);
      const response = await fetch(`${VISUALIZER_API}/api/segment`, { method: "POST", body: form });
      if (!response.ok) throw new Error(await readError(response));
      const data = await response.json();
      setMask(data.mask);
      setStage("Floor detected. You can now generate the tile preview.");
    } catch (e) { setError(e.message); setStage(""); }
    finally { setBusy(false); }
  }

  async function generatePreview() {
    setError(""); setResultUrl("");
    if (!token) { setError("Please sign in before using room visualisation."); return; }
    if (!roomFile || !mask || !selected) { setError("Upload a room photo and detect the floor first."); return; }
    setBusy(true); setStage("Applying the selected tile, perspective and lighting…");
    try {
      const tileBlob = await makeTileTexture(selected);
      const form = new FormData();
      form.append("room_image", roomFile);
      form.append("tile_image", tileBlob, `${selected.id}-tile.png`);
      form.append("mask", mask);
      form.append("pattern", pattern);
      form.append("tile_scale", String(tileScale));
      const response = await fetch(`${VISUALIZER_API}/api/apply`, { method: "POST", body: form });
      if (!response.ok) throw new Error(await readError(response));
      const blob = await response.blob();
      const nextUrl = URL.createObjectURL(blob);
      objectUrls.current.push(nextUrl);
      setResultUrl(nextUrl);
      setStage("Your tile preview is ready.");
    } catch (e) { setError(e.message); setStage(""); }
    finally { setBusy(false); }
  }

  return (
    <main className="wrap sec">
      <p className="muted">PRODUCT COLLECTION · AI ROOM VISUALISATION</p>
      <h1>Preview showroom tiles in your room</h1>
      <p className="lead">Upload your room photo, let AI identify the floor, then preview a tile pattern from the Suman Trading catalogue.</p>
      <section className="card" style={{ padding: 20 }}>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(220px,1fr))", gap: 18 }}>
          <label>Choose showroom tile
            <select className="search" value={productId} onChange={(e) => { setProductId(e.target.value); setResultUrl(""); }}>
              {products.map((p) => <option key={p.id} value={p.id}>{p.name} — {p.finish}</option>)}
            </select>
          </label>
          <label>Upload room photo
            <input className="search" type="file" accept="image/jpeg,image/png,image/webp" disabled={busy} onChange={(e) => chooseRoom(e.target.files?.[0])} />
            <small className="muted">JPG, PNG or WebP · maximum 8 MB</small>
          </label>
          <label>Tile layout
            <select className="search" value={pattern} onChange={(e) => { setPattern(e.target.value); setResultUrl(""); }}>
              <option value="grid">Straight / grid</option><option value="brick">Brick / offset</option>
            </select>
          </label>
          <label>Tile size
            <input className="search" type="range" min="0.5" max="2" step="0.1" value={tileScale} onChange={(e) => { setTileScale(Number(e.target.value)); setResultUrl(""); }} />
            <small className="muted">{tileScale.toFixed(1)}× preview scale</small>
          </label>
        </div>
        {selected && <p className="muted sm" style={{ marginTop: 12 }}>Selected: <strong>{selected.name}</strong> · {selected.w} × {selected.h} mm · {selected.finish}. The preview texture is generated from the catalogue colour and pattern; add a real product texture image for an exact product-finish preview.</p>}
        <div style={{ display: "flex", flexWrap: "wrap", gap: 10, marginTop: 16 }}>
          <button className="btn" type="button" disabled={busy || !roomFile || !token || !serviceReady} onClick={detectFloor}>1. Detect floor</button>
          <button className="btn" type="button" disabled={busy || !mask || !token || !selected} onClick={generatePreview}>2. Generate tile preview</button>
        </div>
        {!serviceReady && <p className="muted sm" style={{ marginTop: 12 }}>The AI visualisation service is not ready. Start the Python service on port 8001 and wait for the SegFormer model to load.</p>}
        {busy && <p className="muted" role="status" style={{ marginTop: 12 }}>{stage}</p>}
        {stage && !busy && <p className="muted sm" style={{ marginTop: 12 }}>{stage}</p>}
        {error && <p className="err" role="alert">{error}</p>}
      </section>
      {roomUrl && <section style={{ marginTop: 22 }}>
        <h2>Room photo</h2>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(280px,1fr))", gap: 16 }}>
          <div className="card" style={{ padding: 12 }}><p className="muted sm">Original room</p><img src={roomUrl} alt="Customer uploaded room" style={{ width: "100%", display: "block", borderRadius: 10 }} /></div>
          {resultUrl && <div className="card" style={{ padding: 12 }}><p className="muted sm">Tile preview · {selected?.name}</p><img src={resultUrl} alt="Room with selected showroom tile preview" style={{ width: "100%", display: "block", borderRadius: 10 }} /><a className="btn line sm" href={resultUrl} download="suman-tile-room-preview.png" style={{ display: "inline-block", marginTop: 12 }}>Download preview</a></div>}
        </div>
      </section>}
      <p className="muted sm" style={{ marginTop: 18 }}>This is a 2D perspective-correct photo visualisation, not a complete 3D room reconstruction or AR/VR scene. AI segmentation can make mistakes; use a photo with the floor clearly visible. Uploaded images are processed by your local Python service in this setup.</p>
    </main>
  );
}
