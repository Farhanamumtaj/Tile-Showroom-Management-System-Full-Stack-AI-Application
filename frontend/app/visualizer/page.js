"use client";

import dynamic from "next/dynamic";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api } from "../../lib/api";
import { useApp } from "../providers";

const VisualizerCanvas = dynamic(() => import("../../components/visualizer/VisualizerCanvas"), { ssr: false, loading: () => <div className="studio-loading">Loading 3D editor…</div> });
const AI_URL = process.env.NEXT_PUBLIC_VISUALIZER_API_URL || "http://localhost:8001";
const MAX_IMAGE = 2 * 1024 * 1024;

function fileToBase64(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(",")[1]);
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

function downloadJson(name, data) {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a"); anchor.href = url; anchor.download = name; anchor.click();
  URL.revokeObjectURL(url);
}

export default function UniversalVisualizerPage() {
  const { token, user } = useApp();
  const [roomFile, setRoomFile] = useState(null);
  const [roomUrl, setRoomUrl] = useState("");
  const [objects, setObjects] = useState([]);
  const [selectedId, setSelectedId] = useState(null);
  const [mode, setMode] = useState("translate");
  const [analysis, setAnalysis] = useState(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [removeBg, setRemoveBg] = useState(true);
  const urls = useRef([]);
  const selected = useMemo(() => objects.find((item) => item.id === selectedId), [objects, selectedId]);

  useEffect(() => () => urls.current.forEach((url) => URL.revokeObjectURL(url)), []);
  const makeUrl = useCallback((file) => { const url = URL.createObjectURL(file); urls.current.push(url); return url; }, []);

  function validateImage(file) {
    if (!file || !["image/jpeg", "image/png", "image/webp"].includes(file.type)) throw new Error("Choose a JPG, PNG or WebP image.");
    if (file.size > MAX_IMAGE) throw new Error("For AI analysis, each image must be 2 MB or smaller.");
  }

  function chooseRoom(file) {
    setError(""); setMessage("");
    try { validateImage(file); setRoomFile(file); setRoomUrl(makeUrl(file)); setAnalysis(null); }
    catch (e) { setError(e.message); }
  }

  async function addImageObject(file) {
    setError(""); setMessage("");
    try {
      validateImage(file);
      let finalFile = file;
      if (removeBg) {
        setBusy(true); setMessage("Removing the object's background with AI…");
        const form = new FormData(); form.append("image", file);
        const response = await fetch(`${AI_URL}/api/remove-background`, { method: "POST", body: form });
        if (response.ok) finalFile = new File([await response.blob()], `${file.name.replace(/\.[^.]+$/, "")}-cutout.png`, { type: "image/png" });
        else { const data = await response.json().catch(() => ({})); throw new Error(data.detail || "Background removal failed. Turn off AI background removal and add the original image."); }
      }
      const item = { id: crypto.randomUUID(), name: file.name, kind: "image", url: makeUrl(finalFile), originalName: file.name, position: [0, -0.55, 0.25], rotation: 0, scale: 1, scaleY: 1, transformScale: [1, 1, 1] };
      setObjects((prev) => [...prev, item]); setSelectedId(item.id); setAnalysis(null); setMessage("Object added. Drag its handles to move, rotate or resize it.");
    } catch (e) { setError(e.message); }
    finally { setBusy(false); }
  }

  function addModel(file) {
    setError("");
    if (!file || !/\.(glb|gltf)$/i.test(file.name)) { setError("Choose a .glb or .gltf 3D model."); return; }
    if (file.size > 25 * 1024 * 1024) { setError("3D models must be 25 MB or smaller."); return; }
    const id = crypto.randomUUID();
    const item = { id, name: file.name, kind: "model", url: makeUrl(file), position: [0, -0.5, 0.5], rotation: 0, scale: 0.8 };
    setObjects((prev) => [...prev, item]); setSelectedId(id); setMessage("3D model added. Use the transform controls to position it.");
  }

  async function analyzeScene() {
    setError(""); setMessage("");
    if (!token) { setError("Sign in to use AI scene analysis."); return; }
    if (!roomFile || !objects.length) { setError("Upload a room photo and at least one object first."); return; }
    const active = objects.find((item) => item.id === selectedId) || objects[0];
    const sourceObject = active.kind === "image" ? active.url : null;
    if (!sourceObject) { setError("AI recognition currently analyses uploaded object photos. GLB models can still be positioned manually."); return; }
    setBusy(true); setMessage("AI is identifying the room and selected object…");
    try {
      const roomBase64 = await fileToBase64(roomFile);
      const objectResponse = await fetch(sourceObject); const objectBlob = await objectResponse.blob();
      const objectFile = new File([objectBlob], active.originalName || active.name, { type: objectBlob.type || "image/png" });
      const objectBase64 = await fileToBase64(objectFile);
      const result = await api("/api/visualization/analyze-scene", { method: "POST", token, body: { roomImageBase64: roomBase64, roomMimeType: roomFile.type, objectImageBase64: objectBase64, objectMimeType: objectFile.type } });
      setAnalysis(result); setMessage("AI analysis complete. Placement is a suggestion; adjust it in the editor.");
    } catch (e) { setError(e.message); setMessage(""); }
    finally { setBusy(false); }
  }

  function updateSelected(patch) { setObjects((prev) => prev.map((item) => item.id === selectedId ? { ...item, ...patch } : item)); }
  function updateObjectTransform(id, patch) { setObjects((prev) => prev.map((item) => item.id === id ? { ...item, ...patch } : item)); }
  function removeSelected() { setObjects((prev) => prev.filter((item) => item.id !== selectedId)); setSelectedId(null); }
  function resetSelected() { if (selected) updateSelected({ position: [0, -0.55, 0.25], rotation: 0, scale: 1, scaleY: 1, transformScale: [1, 1, 1] }); }

  function saveScene() {
    downloadJson("suman-visualizer-scene.json", { version: 1, createdAt: new Date().toISOString(), room: roomFile?.name || null, objects: objects.map(({ id, name, kind, position, rotation, scale, scaleY, transformScale }) => ({ id, name, kind, position, rotation, scale, scaleY, transformScale })) });
    setMessage("Scene layout exported as JSON. Keep the original image/model files to recreate it.");
  }

  return <main className="wrap sec studio-page">
    <p className="muted">SUMAN TRADING COMPANY · 3D DESIGN STUDIO</p>
    <div className="studio-heading"><div><h1>AI Room & Object Visualizer</h1><p className="lead">Upload a room and your furniture, TV, decor or product. Arrange it in an interactive 3D workspace.</p></div><span className="studio-pill">Hybrid 2D + 3D</span></div>
    {!token && <p className="studio-alert">Sign in to enable AI recognition. The local 3D editor can still be explored.</p>}
    <div className="studio-layout">
      <aside className="studio-sidebar">
        <section className="studio-panel"><h2>1. Environment</h2><label className="studio-upload"><span>＋ Upload room / environment</span><small>JPG, PNG, WebP · up to 2 MB</small><input type="file" accept="image/jpeg,image/png,image/webp" onChange={(e) => chooseRoom(e.target.files?.[0])}/></label>{roomFile && <p className="studio-file">{roomFile.name}</p>}</section>
        <section className="studio-panel"><h2>2. Add objects</h2><label className="studio-upload"><span>＋ Upload object image</span><small>Furniture, TV, table, decor, product</small><input type="file" accept="image/jpeg,image/png,image/webp" disabled={busy} onChange={(e) => addImageObject(e.target.files?.[0])}/></label><label className="studio-check"><input type="checkbox" checked={removeBg} onChange={(e) => setRemoveBg(e.target.checked)}/> Remove image background with AI</label><label className="studio-upload studio-upload-secondary"><span>＋ Upload 3D model (.glb / .gltf)</span><small>Use an existing 3D asset</small><input type="file" accept=".glb,.gltf,model/gltf-binary,model/gltf+json" onChange={(e) => addModel(e.target.files?.[0])}/></label></section>
        <section className="studio-panel"><div className="studio-panel-title"><h2>3. Object library</h2><span>{objects.length}</span></div>{objects.length === 0 ? <p className="muted sm">Your uploaded objects will appear here.</p> : <div className="studio-object-list">{objects.map((item) => <button key={item.id} className={`studio-object ${selectedId === item.id ? "active" : ""}`} onClick={() => setSelectedId(item.id)}><span>{item.kind === "model" ? "◇" : "▧"}</span><span>{item.name}</span><small>{selectedId === item.id ? "Selected" : "Select"}</small></button>)}</div>}</section>
        <section className="studio-panel"><h2>4. AI recognition</h2><p className="muted sm">AI describes the room and the selected object, then suggests a suitable placement.</p><button className="btn studio-full" disabled={busy || !token || !roomFile || !objects.length} onClick={analyzeScene}>{busy ? "Processing…" : "Analyze room & object"}</button>{analysis && <div className="studio-analysis"><strong>{analysis.object?.label || "Object"}</strong><p>{analysis.object?.description}</p><small>Room: {analysis.room?.description}</small><small>Suggested placement: {analysis.placement?.suggestion}</small></div>}</section>
      </aside>
      <section className="studio-workspace"><div className="studio-toolbar"><div className="studio-tool-modes"><button className={mode === "translate" ? "active" : ""} onClick={() => setMode("translate")}>Move</button><button className={mode === "rotate" ? "active" : ""} onClick={() => setMode("rotate")}>Rotate</button><button className={mode === "scale" ? "active" : ""} onClick={() => setMode("scale")}>Resize</button></div><div className="studio-tool-actions"><button onClick={resetSelected} disabled={!selected}>Reset</button><button onClick={removeSelected} disabled={!selected}>Delete</button><button onClick={saveScene} disabled={!roomFile || !objects.length}>Export layout</button></div></div>
        <VisualizerCanvas roomUrl={roomUrl} objects={objects} selectedId={selectedId} mode={mode} onSelect={setSelectedId} onClear={() => setSelectedId(null)} onTransform={updateObjectTransform}/>
        <div className="studio-status">{error ? <span className="studio-error">{error}</span> : message || (roomUrl ? "Room loaded. Add an object to begin arranging your space." : "Upload a room photo to start your scene.")}</div>
        <div className="studio-note"><strong>Editing note:</strong> Uploaded photos are 2D cutouts placed on a 3D canvas. True 3D rotation and depth are available for GLB/GLTF models. AI image-to-3D generation is a separate service and is not silently simulated.</div>
      </section>
    </div>
  </main>;
}
