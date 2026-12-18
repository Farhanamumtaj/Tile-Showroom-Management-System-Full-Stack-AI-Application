"use client";

import { Canvas, useLoader } from "@react-three/fiber";
import { OrbitControls, TransformControls, useGLTF } from "@react-three/drei";
import { Suspense, useMemo } from "react";
import { TextureLoader, SRGBColorSpace, DoubleSide } from "three";

function RoomPlane({ url }) {
  const texture = useLoader(TextureLoader, url);
  const dimensions = useMemo(() => {
    const image = texture.image;
    if (!image?.width || !image?.height) return [10, 5.625];
    const aspect = image.width / image.height;
    return aspect >= 16 / 9 ? [10, 10 / aspect] : [5.625 * aspect, 5.625];
  }, [texture]);
  return <mesh position={[0, 0, -1]}>
    <planeGeometry args={dimensions} />
    <meshBasicMaterial map={texture} toneMapped={false} />
  </mesh>;
}

function ImageAsset({ item, selected, mode, onSelect, onTransform }) {
  const texture = useLoader(TextureLoader, item.url);
  texture.colorSpace = SRGBColorSpace;
  const aspect = texture.image?.width && texture.image?.height ? texture.image.width / texture.image.height : 1;
  const width = 1.9 * item.scale;
  const height = (width / aspect) * item.scaleY;
  const mesh = <mesh position={item.position} rotation={[0, 0, item.rotation]} scale={item.transformScale || [1, 1, 1]} onClick={(e) => { e.stopPropagation(); onSelect(item.id); }}>
    <planeGeometry args={[width, height]} />
    <meshBasicMaterial map={texture} transparent alphaTest={0.02} side={DoubleSide} depthWrite={false} />
  </mesh>;
  return selected ? <TransformControls mode={mode} showZ={false} onMouseUp={(event) => { const target = event.target?.object; if (target) onTransform(item.id, { position: target.position.toArray(), rotation: target.rotation.z, transformScale: target.scale.toArray() }); }}>{mesh}</TransformControls> : mesh;
}

function ModelAsset({ item, selected, mode, onSelect, onTransform }) {
  const { scene } = useGLTF(item.url);
  const clone = useMemo(() => scene.clone(true), [scene]);
  const model = <primitive object={clone} position={item.position} rotation={[0, 0, item.rotation]} scale={item.scale} onClick={(e) => { e.stopPropagation(); onSelect(item.id); }} />;
  return selected ? <TransformControls mode={mode} onMouseUp={(event) => { const target = event.target?.object; if (target) onTransform(item.id, { position: target.position.toArray(), rotation: target.rotation.z, scale: target.scale.x }); }}>{model}</TransformControls> : model;
}

function SceneContents({ roomUrl, objects, selectedId, mode, onSelect, onClear, onTransform }) {
  return <>
    {roomUrl && <RoomPlane url={roomUrl} />}
    {objects.map((item) => item.kind === "model"
      ? <Suspense key={item.id} fallback={null}><ModelAsset item={item} selected={selectedId === item.id} mode={mode} onSelect={onSelect} onTransform={onTransform} /></Suspense>
      : <ImageAsset key={item.id} item={item} selected={selectedId === item.id} mode={mode} onSelect={onSelect} onTransform={onTransform} />)}
    <mesh position={[0, 0, -2]} onClick={onClear}><planeGeometry args={[30, 20]} /><meshBasicMaterial transparent opacity={0} depthWrite={false} /></mesh>
    <ambientLight intensity={1.2} />
  </>;
}

export default function VisualizerCanvas({ roomUrl, objects, selectedId, mode, onSelect, onClear, onTransform }) {
  return <div className="studio-canvas">
    <Canvas orthographic camera={{ position: [0, 0, 12], left: -5.5, right: 5.5, top: 3.1, bottom: -3.1, zoom: 1, near: 0.1, far: 100 }} gl={{ preserveDrawingBuffer: true }}>
      <color attach="background" args={["#202522"]} />
      <Suspense fallback={null}>
        <SceneContents roomUrl={roomUrl} objects={objects} selectedId={selectedId} mode={mode} onSelect={onSelect} onClear={onClear} onTransform={onTransform} />
      </Suspense>
      <OrbitControls makeDefault enableRotate={false} enablePan enableZoom minZoom={0.6} maxZoom={2.4} />
    </Canvas>
    <div className="studio-canvas-hint">Select an object to transform it · Scroll to zoom · Drag empty space to pan</div>
  </div>;
}
