import * as THREE from 'three';

/**
 * A three.js renderer drawing into an expo-gl context. three.js expects a
 * <canvas>; this stand-in carries the size and the context, which is all it
 * reads. After each `renderer.render(...)`, call `gl.endFrameEXP()` to show
 * the frame.
 */
export function createRenderer(gl, { clear = 0x000000, alpha = 0 } = {}) {
  const width = gl.drawingBufferWidth;
  const height = gl.drawingBufferHeight;
  const canvas = {
    width,
    height,
    style: {},
    clientWidth: width,
    clientHeight: height,
    addEventListener: () => {},
    removeEventListener: () => {},
    getContext: () => gl,
  };
  // expo-gl knows only these two pixelStorei settings and logs a line for
  // every other one three.js sets (defaults we don't need) on each upload.
  if (!gl.__quietPixelStore) {
    const store = gl.pixelStorei.bind(gl);
    try {
      gl.pixelStorei = (pname, value) => {
        if (pname === gl.UNPACK_FLIP_Y_WEBGL || pname === gl.UNPACK_ALIGNMENT) store(pname, value);
      };
      gl.__quietPixelStore = true;
    } catch {
      // Read-only: the log lines are harmless.
    }
  }
  const renderer = new THREE.WebGLRenderer({ canvas, context: gl, alpha: true, antialias: false });
  renderer.setPixelRatio(1);
  renderer.setSize(width, height, false);
  renderer.setClearColor(clear, alpha);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.NeutralToneMapping;
  renderer.toneMappingExposure = 1.0;
  return { renderer, width, height };
}

/** Free a scene's geometry, materials and textures. */
export function disposeScene(scene) {
  scene.traverse((obj) => {
    obj.geometry?.dispose?.();
    const mats = Array.isArray(obj.material) ? obj.material : obj.material ? [obj.material] : [];
    mats.forEach((m) => {
      Object.values(m).forEach((v) => { if (v && v.isTexture) v.dispose(); });
      m.dispose();
    });
  });
}
