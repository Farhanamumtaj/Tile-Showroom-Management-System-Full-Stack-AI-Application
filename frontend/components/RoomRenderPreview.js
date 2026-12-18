'use client';

export default function RoomRenderPreview({ imageData, tile }) {
  if (!imageData) return null;
  return (
    <div className="calc" style={{ marginTop: 12 }}>
      <strong>Your room visualisation</strong>
      <p className="muted sm">{tile?.name || "Selected tile"} applied to the detected floor using perspective-aware tile mapping.</p>
      <img
        src={imageData}
        alt={`Room visualisation with ${tile?.name || "selected tile"}`}
        style={{ width: "100%", height: "auto", borderRadius: 12, display: "block", marginTop: 8 }}
      />
      <p className="muted sm">The original room photo is retained; the floor is segmented and the tile texture is perspective-mapped with approximate lighting and shadows. This is a 2D photo preview, not a full 3D reconstruction.</p>
    </div>
  );
}
