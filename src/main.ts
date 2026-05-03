import "./style.css";
import * as THREE from "three";
import { MuseumApp } from "./MuseumApp";

const root = document.querySelector<HTMLDivElement>("#app");
if (!root) throw new Error("#app missing");

function webgl2(): boolean {
  try {
    const c = document.createElement("canvas");
    return !!c.getContext("webgl2");
  } catch {
    return false;
  }
}

if (!webgl2()) {
  root.innerHTML =
    '<div style="padding:2rem;font-family:system-ui;color:#ccc;">WebGL 2 required. Enable GPU and reload.</div>';
} else {
  const mini = document.createElement("div");
  mini.className = "hud-mini";
  mini.innerHTML =
    "<kbd>WASD</kbd> move · <kbd>mouse</kbd> look · <kbd>E</kbd> at the <strong>center gold door</strong> · <kbd>Esc</kbd> leave exhibit";

  const banner = document.createElement("div");
  banner.className = "win-banner";
  banner.id = "win-banner";

  const overlay = document.createElement("div");
  overlay.className = "overlay";
  overlay.id = "splash";
  overlay.innerHTML = `
    <div class="panel">
      <p class="tagline">Interactive exhibit</p>
      <h1>Museum of Broken Physics</h1>
      <p>Each gallery demonstrates one impossible law. The hub opens five wings — one is ready now; the rest ship as updates.</p>
      <p><strong>Salon I — Wrong Way Down:</strong> loose objects do not fall — they <em>rise</em>. Guide the crate into the ceiling vault.</p>
      <button type="button" class="btn-start" id="btn-enter">Enter museum</button>
    </div>
  `;

  root.appendChild(overlay);
  root.appendChild(mini);
  root.appendChild(banner);

  const game = new MuseumApp(root, {
    onReadyForPointerLock: () => {
      overlay.classList.add("hidden");
    },
    setHud: (html: string) => {
      mini.innerHTML = html;
    },
    showWinBanner: (text: string) => {
      banner.textContent = text;
      banner.classList.add("visible");
      window.setTimeout(() => banner.classList.remove("visible"), 4200);
    },
  });

  document.getElementById("btn-enter")!.addEventListener("click", () => {
    overlay.classList.add("hidden");
    game.requestBegin();
  });

  const blockWhenPlaying = (e: KeyboardEvent) => {
    if (document.pointerLockElement === game.renderer.domElement) {
      if (["Space", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "KeyW", "KeyA", "KeyS", "KeyD"].includes(e.code)) {
        e.preventDefault();
      }
    }
  };
  window.addEventListener("keydown", blockWhenPlaying);

  let last = performance.now();
  function frame(now: number): void {
    requestAnimationFrame(frame);
    const dt = Math.min(0.05, Math.max(0, (now - last) / 1000));
    last = now;
    game.tick(dt);
    game.render();
  }
  requestAnimationFrame(frame);

  window.addEventListener("resize", () => {
    game.resize(window.innerWidth, window.innerHeight);
  });
}
