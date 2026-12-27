export interface DisposableTexture {
  dispose: () => void;
}

export interface DisposableMaterial {
  dispose: () => void;
  [key: string]: unknown;
}

export interface DisposableObject {
  geometry?: { dispose: () => void };
  material?: DisposableMaterial | DisposableMaterial[];
  children?: DisposableObject[];
  /** Optional resource disposer (e.g. THREE.InstancedMesh.dispose() for instance buffers). */
  dispose?: () => void;
}

export interface DisposableControls {
  dispose: () => void;
}

export interface DisposableRenderer {
  dispose: () => void;
  forceContextLoss?: () => void;
  renderLists?: { dispose?: () => void };
  domElement?: {
    remove?: () => void;
  };
}

const TEXTURE_KEYS = [
  'map',
  'alphaMap',
  'aoMap',
  'bumpMap',
  'clearcoatNormalMap',
  'displacementMap',
  'emissiveMap',
  'envMap',
  'gradientMap',
  'lightMap',
  'metalnessMap',
  'normalMap',
  'roughnessMap',
  'specularMap',
] as const;

function isDisposable(value: unknown): value is DisposableTexture {
  return (
    typeof value === 'object' &&
    value !== null &&
    'dispose' in value &&
    typeof (value as { dispose: unknown }).dispose === 'function'
  );
}

export function disposeMaterial(material: DisposableMaterial): void {
  for (const key of TEXTURE_KEYS) {
    const candidate = material[key];
    if (isDisposable(candidate)) {
      candidate.dispose();
    }
  }
  material.dispose();
}

export function disposeObject3D(root: DisposableObject): void {
  const visited = new Set<DisposableObject>();

  function traverse(node: DisposableObject): void {
    if (visited.has(node)) return;
    visited.add(node);

    if (node.children) {
      for (const child of node.children) {
        traverse(child);
      }
    }

    if (node.geometry && typeof node.geometry.dispose === 'function') {
      node.geometry.dispose();
    }

    if (node.material) {
      if (Array.isArray(node.material)) {
        for (const mat of node.material) {
          disposeMaterial(mat);
        }
      } else {
        disposeMaterial(node.material);
      }
    }

    if (typeof node.dispose === 'function') {
      node.dispose();
    }
  }

  traverse(root);
}

export function disposeSceneResources(
  renderer: DisposableRenderer,
  scene: DisposableObject,
  controls?: DisposableControls | null,
): void {
  disposeObject3D(scene);

  if (controls && typeof controls.dispose === 'function') {
    controls.dispose();
  }

  if (renderer.renderLists && typeof renderer.renderLists.dispose === 'function') {
    renderer.renderLists.dispose();
  }

  renderer.dispose();

  if (typeof renderer.forceContextLoss === 'function') {
    renderer.forceContextLoss();
  }

  const dom = renderer.domElement;
  if (dom && typeof dom.remove === 'function') {
    dom.remove();
  }
}
