/**
 * Live2D Cubism overlay scaffold (PixiJS 7 + pixi-live2d-display).
 *
 * Proprietary runtime note:
 * Live2D Cubism Core (`live2dcubismcore.min.js`) is free to download from
 * https://www.live2d.com/en/sdk/download/web/ but cannot be redistributed
 * in a public MIT repository. Place `live2dcubismcore.min.js` in
 * `public/vendor/live2d/live2dcubismcore.min.js` to enable live rendering.
 */

const SDK_PATH = "./vendor/live2d/live2dcubismcore.min.js";

let pixiApp = null;
let currentModel = null;
let layerCanvas = null;

export function hasCubismCore() {
  return Boolean(globalThis.Live2DCubismCore);
}

export async function ensureCubismCore() {
  if (hasCubismCore()) return true;
  return new Promise((resolve) => {
    const script = document.createElement("script");
    script.src = SDK_PATH;
    script.onload = () => resolve(hasCubismCore());
    script.onerror = () => resolve(false);
    document.head.appendChild(script);
  });
}

export async function loadLive2DModel(modelUrl, options = {}) {
  const ready = await ensureCubismCore();
  if (!ready) {
    throw new Error(
      "Missing Live2D Cubism Core SDK. Download live2dcubismcore.min.js and place it in public/vendor/live2d/.",
    );
  }

  const PIXI = await import("pixi.js");
  const { Live2DModel } = await import("pixi-live2d-display/cubism4");
  Live2DModel.registerTicker(PIXI.Ticker);

  if (!layerCanvas) {
    layerCanvas = document.createElement("canvas");
    layerCanvas.id = "live2d-overlay-canvas";
    layerCanvas.style.cssText =
      "position:fixed;inset:0;width:100vw;height:100vh;pointer-events:none;z-index:20;";
    document.body.appendChild(layerCanvas);
  }

  if (!pixiApp) {
    pixiApp = new PIXI.Application({
      view: layerCanvas,
      resizeTo: window,
      backgroundAlpha: 0,
      antialias: true,
    });
  }

  if (currentModel) {
    pixiApp.stage.removeChild(currentModel);
    currentModel.destroy();
    currentModel = null;
  }

  const model = await Live2DModel.from(modelUrl);
  model.anchor.set(0.5, 1);
  model.scale.set(options.scale ?? 0.35);
  model.x = window.innerWidth * 0.5;
  model.y = window.innerHeight;

  // Interactive reactions matching AIRI-style tap / gaze behavior
  model.on("hit", (hitAreas) => {
    if (hitAreas.includes("Head") || hitAreas.includes("head")) {
      model.expression?.();
    } else {
      model.motion?.("TapBody");
    }
  });

  pixiApp.stage.addChild(model);
  currentModel = model;
  layerCanvas.style.visibility = "visible";

  return model;
}

export function setLive2DVisibility(visible) {
  if (layerCanvas) {
    layerCanvas.style.visibility = visible ? "visible" : "hidden";
  }
}

export function unloadLive2DModel() {
  if (pixiApp && currentModel) {
    pixiApp.stage.removeChild(currentModel);
    currentModel.destroy();
    currentModel = null;
  }
  if (layerCanvas) {
    layerCanvas.style.visibility = "hidden";
  }
}
