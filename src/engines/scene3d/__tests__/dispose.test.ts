import { describe, expect, it, vi } from 'vitest';
import { disposeObject3D, disposeSceneResources, type DisposableObject } from '../dispose';

describe('Scene3D disposal helpers', () => {
  it('recursively disposes geometries, materials, arrays, and textures', () => {
    const texDispose = vi.fn();
    const normalDispose = vi.fn();
    const matDisposeA = vi.fn();
    const matDisposeB = vi.fn();
    const geoDispose = vi.fn();
    const childGeoDispose = vi.fn();
    const childMatDispose = vi.fn();

    const child: DisposableObject = {
      geometry: { dispose: childGeoDispose },
      material: {
        dispose: childMatDispose,
        normalMap: { dispose: normalDispose },
      },
    };

    const root: DisposableObject = {
      geometry: { dispose: geoDispose },
      material: [
        { dispose: matDisposeA, map: { dispose: texDispose } },
        { dispose: matDisposeB },
      ],
      children: [child],
    };

    disposeObject3D(root);

    expect(geoDispose).toHaveBeenCalledTimes(1);
    expect(matDisposeA).toHaveBeenCalledTimes(1);
    expect(matDisposeB).toHaveBeenCalledTimes(1);
    expect(texDispose).toHaveBeenCalledTimes(1);
    expect(childGeoDispose).toHaveBeenCalledTimes(1);
    expect(childMatDispose).toHaveBeenCalledTimes(1);
    expect(normalDispose).toHaveBeenCalledTimes(1);
  });

  it('disposes scene, controls, renderer, forces context loss, and removes canvas node', () => {
    const controlsDispose = vi.fn();
    const rendererDispose = vi.fn();
    const forceContextLoss = vi.fn();
    const remove = vi.fn();
    const geoDispose = vi.fn();
    const matDispose = vi.fn();

    const scene: DisposableObject = {
      children: [
        {
          geometry: { dispose: geoDispose },
          material: { dispose: matDispose },
        },
      ],
    };

    const renderer = {
      dispose: rendererDispose,
      forceContextLoss,
      domElement: {
        remove,
      },
    };

    disposeSceneResources(renderer, scene, { dispose: controlsDispose });

    expect(geoDispose).toHaveBeenCalledTimes(1);
    expect(matDispose).toHaveBeenCalledTimes(1);
    expect(controlsDispose).toHaveBeenCalledTimes(1);
    expect(rendererDispose).toHaveBeenCalledTimes(1);
    expect(forceContextLoss).toHaveBeenCalledTimes(1);
    expect(remove).toHaveBeenCalledTimes(1);
  });
});
