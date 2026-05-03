import * as THREE from "three";

const LOOK_SENS = 0.0024;
const MOVE_SPEED = 9;
const UPWARD_G = 16;
const CRATE_HALF = 0.28;
const ROOM_HALF = 7;
const CEILING_Y = 5.2;
const PLAYER_R = 0.35;
const DOOR_GAP = 5;
/** Salon I: generous radius so center aisle always wins over “nearest locked door” */
const SALON1_ENTER_R_SQ = 13 * 13;
/** Feedback only — nearest sealed wing */
const LOCKED_DOOR_R_SQ = 6 * 6;
/** Ignore Esc right after loading exhibit (maps next to E on some keyboards) */
const ROOM_ESC_GRACE_MS = 550;

export type MuseumOpts = {
  onReadyForPointerLock?: () => void;
  showWinBanner?: (text: string) => void;
  setHud?: (html: string) => void;
};

type Phase = "idle" | "hub" | "room_upward";

export class MuseumApp {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera: THREE.PerspectiveCamera;

  private phase: Phase = "idle";
  private readonly hubRoot = new THREE.Group();
  private readonly roomRoot = new THREE.Group();
  private readonly opts: MuseumOpts;

  private playerPos = new THREE.Vector3(0, 1.55, 14);
  private playerVel = new THREE.Vector3();
  private yaw = 0;
  private pitch = 0;

  private readonly doorHints: { pos: THREE.Vector3; exhibit: "salon1" | "locked" }[] = [];
  private readonly keys = new Set<string>();

  /* Room 1 — inverse “gravity” on crate */
  private cratePos = new THREE.Vector3(0, CRATE_HALF + 0.02, 0);
  private crateVel = new THREE.Vector3();
  private crateMesh!: THREE.Mesh;
  private goalMesh!: THREE.Mesh;

  private tmpV = new THREE.Vector3();
  private lookT = new THREE.Vector3();
  private wonRoom1 = false;
  private roomEscReadyAt = 0;

  constructor(
    private readonly mount: HTMLElement,
    opts: MuseumOpts,
  ) {
    this.opts = opts;

    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: "high-performance" });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.setClearColor(0x0a0814, 1);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.mount.appendChild(this.renderer.domElement);

    this.camera = new THREE.PerspectiveCamera(72, 1, 0.08, 220);

    this.scene.fog = new THREE.Fog(0x140c22, 24, 96);
    this.scene.add(new THREE.AmbientLight(0xb8a8e8, 0.35));
    const spot = new THREE.PointLight(0xffddaa, 1.1, 80);
    spot.position.set(0, 14, 6);
    this.scene.add(spot);

    this.hubRoot.visible = true;
    this.roomRoot.visible = false;
    this.scene.add(this.hubRoot);
    this.scene.add(this.roomRoot);

    this.buildHub();
    this.buildRoomUpward();

    this.resize(window.innerWidth, window.innerHeight);

    window.addEventListener("keydown", (e) => {
      this.keys.add(e.code);
      /* Hub or idle: E enters Salon I — don’t require pointer lock first (lock can lag / fail on some browsers) */
      if (e.code === "KeyE" && !e.repeat && (this.phase === "hub" || this.phase === "idle")) {
        e.preventDefault();
        if (this.phase === "idle") this.enterHubFromMenu();
        this.tryEnterSalonOrHint();
      }
    });
    window.addEventListener("keyup", (e) => this.keys.delete(e.code));

    this.renderer.domElement.addEventListener("click", () => {
      if (this.phase === "idle") return;
      void this.renderer.domElement.requestPointerLock();
    });

    document.addEventListener("mousemove", (e) => {
      if (this.phase === "idle" || document.pointerLockElement !== this.renderer.domElement) return;
      this.yaw -= e.movementX * LOOK_SENS;
      this.pitch -= e.movementY * LOOK_SENS;
      this.pitch = Math.max(-1.25, Math.min(1.25, this.pitch));
    });

    document.addEventListener("pointerlockchange", () => {
      if (document.pointerLockElement === this.renderer.domElement && this.phase !== "room_upward") {
        this.opts.onReadyForPointerLock?.();
      }
    });
  }

  /** Call from title button so you can move & press E even if pointer lock is slow */
  enterHubFromMenu(): void {
    if (this.phase === "idle") {
      this.phase = "hub";
      this.setHint(
        "<kbd>WASD</kbd> toward the <strong>middle gold door</strong>, then <kbd>E</kbd> (works from far away)",
      );
    }
  }

  requestBegin(): void {
    this.enterHubFromMenu();
    void this.renderer.domElement.requestPointerLock();
  }

  private setHint(html: string): void {
    this.opts.setHud?.(html);
  }

  /** Salon I always checked first with a wide radius so side doors don’t steal E */
  private tryEnterSalonOrHint(): void {
    if (this.phase !== "hub") return;

    for (const d of this.doorHints) {
      if (d.exhibit !== "salon1") continue;
      const dx = this.playerPos.x - d.pos.x;
      const dz = this.playerPos.z - d.pos.z;
      if (dx * dx + dz * dz <= SALON1_ENTER_R_SQ) {
        this.enterRoomUpward();
        return;
      }
    }

    let best: (typeof this.doorHints)[0] | null = null;
    let bestSq = LOCKED_DOOR_R_SQ;
    for (const d of this.doorHints) {
      if (d.exhibit === "salon1") continue;
      const dx = this.playerPos.x - d.pos.x;
      const dz = this.playerPos.z - d.pos.z;
      const s = dx * dx + dz * dz;
      if (s < bestSq) {
        bestSq = s;
        best = d;
      }
    }
    if (best) {
      this.setHint('<span style="opacity:0.85">That wing is sealed. Use the <strong>middle gold door</strong> + <kbd>E</kbd>.</span>');
      return;
    }
    this.setHint(
      '<span style="opacity:0.85">Walk toward the <strong>far wall</strong> (middle gold frame) — press <kbd>E</kbd> again when closer.</span>',
    );
  }

  private buildHub(): void {
    const floor = new THREE.Mesh(
      new THREE.PlaneGeometry(56, 48),
      new THREE.MeshStandardMaterial({ color: 0x1e1828, metalness: 0.1, roughness: 0.88 }),
    );
    floor.rotation.x = -Math.PI / 2;
    this.hubRoot.add(floor);

    const wallMat = new THREE.MeshStandardMaterial({ color: 0x262032, roughness: 0.9 });
    const north = new THREE.Mesh(new THREE.BoxGeometry(52, 10, 1.2), wallMat);
    north.position.set(0, 5, -22);
    this.hubRoot.add(north);

    /* Center door (main aisle) = Salon I — most players walk straight from spawn */
    const titles = [
      "Salon II — (locked)",
      "Salon III — (locked)",
      "Salon I — Wrong Way Down",
      "Salon IV — (locked)",
      "Salon V — (locked)",
    ];
    const exhibit: ("salon1" | "locked")[] = ["locked", "locked", "salon1", "locked", "locked"];

    for (let i = 0; i < 5; i++) {
      const x = (i - 2) * DOOR_GAP;
      const isOpen = exhibit[i] === "salon1";
      const frame = new THREE.Mesh(
        new THREE.BoxGeometry(3.2, 5.2, 0.35),
        new THREE.MeshStandardMaterial({
          color: isOpen ? 0x4a3c18 : 0x22202a,
          emissive: isOpen ? 0xc9a24d : 0x110811,
          emissiveIntensity: isOpen ? 0.25 : 0.06,
          metalness: 0.2,
          roughness: 0.75,
        }),
      );
      frame.position.set(x, 2.6, -21.2);
      this.hubRoot.add(frame);

      const p = new THREE.Vector3(x, 1.55, -19.1);
      this.doorHints.push({ pos: p, exhibit: exhibit[i]! });

      const plaque = this.makeTextPlane(titles[i]!, 0.55);
      plaque.position.set(x, 4.3, -20.65);
      this.hubRoot.add(plaque);
    }

    const ceil = new THREE.Mesh(
      new THREE.PlaneGeometry(56, 48),
      new THREE.MeshStandardMaterial({ color: 0x100818, side: THREE.DoubleSide }),
    );
    ceil.rotation.x = Math.PI / 2;
    ceil.position.y = 10;
    this.hubRoot.add(ceil);
  }

  private makeTextPlane(text: string, scale: number): THREE.Mesh {
    const c = document.createElement("canvas");
    c.width = 1024;
    c.height = 128;
    const g = c.getContext("2d")!;
    g.fillStyle = "#1a1528";
    g.fillRect(0, 0, c.width, c.height);
    g.strokeStyle = "rgba(201,162,77,0.4)";
    g.strokeRect(4, 4, c.width - 8, c.height - 8);
    g.fillStyle = "#e8dcc8";
    g.font = 'italic 44px "Georgia", serif';
    g.fillText(text, 28, 82);
    const tex = new THREE.CanvasTexture(c);
    const mesh = new THREE.Mesh(
      new THREE.PlaneGeometry(6 * scale, 0.75 * scale),
      new THREE.MeshBasicMaterial({ map: tex, transparent: true }),
    );
    return mesh;
  }

  private buildRoomUpward(): void {
    const floor = new THREE.Mesh(
      new THREE.PlaneGeometry(ROOM_HALF * 2, ROOM_HALF * 2),
      new THREE.MeshStandardMaterial({ color: 0x1a2230, roughness: 0.82 }),
    );
    floor.rotation.x = -Math.PI / 2;
    this.roomRoot.add(floor);

    const wall = new THREE.MeshStandardMaterial({ color: 0x242838, roughness: 0.86 });
    const h = CEILING_Y * 0.5;
    const wz = ROOM_HALF * 2;
    const wx = ROOM_HALF * 2;
    const t = 0.45;
    const northWall = new THREE.Mesh(new THREE.BoxGeometry(wx, CEILING_Y, t), wall);
    northWall.position.set(0, h, -ROOM_HALF);
    this.roomRoot.add(northWall);
    const southWall = new THREE.Mesh(new THREE.BoxGeometry(wx, CEILING_Y, t), wall);
    southWall.position.set(0, h, ROOM_HALF);
    this.roomRoot.add(southWall);
    const westWall = new THREE.Mesh(new THREE.BoxGeometry(t, CEILING_Y, wz), wall);
    westWall.position.set(-ROOM_HALF, h, 0);
    this.roomRoot.add(westWall);
    const eastWall = new THREE.Mesh(new THREE.BoxGeometry(t, CEILING_Y, wz), wall);
    eastWall.position.set(ROOM_HALF, h, 0);
    this.roomRoot.add(eastWall);

    const ceil = new THREE.Mesh(
      new THREE.PlaneGeometry(ROOM_HALF * 2, ROOM_HALF * 2),
      new THREE.MeshStandardMaterial({ color: 0x141c28, side: THREE.DoubleSide }),
    );
    ceil.rotation.x = Math.PI / 2;
    ceil.position.y = CEILING_Y;
    this.roomRoot.add(ceil);

    this.goalMesh = new THREE.Mesh(
      new THREE.BoxGeometry(3.6, 0.22, 3.6),
      new THREE.MeshStandardMaterial({
        color: 0x44ffaa,
        emissive: 0x22cc88,
        emissiveIntensity: 0.55,
        transparent: true,
        opacity: 0.75,
      }),
    );
    this.goalMesh.position.set(0, CEILING_Y - 0.15, 0);
    this.roomRoot.add(this.goalMesh);

    this.crateMesh = new THREE.Mesh(
      new THREE.BoxGeometry(CRATE_HALF * 2, CRATE_HALF * 2, CRATE_HALF * 2),
      new THREE.MeshStandardMaterial({ color: 0xa87848, roughness: 0.65, metalness: 0.15 }),
    );
    this.resetCrate();
    this.roomRoot.add(this.crateMesh);

    this.roomRoot.add(new THREE.AmbientLight(0x6a7898, 0.45));
    const pl = new THREE.PointLight(0xaaccff, 0.9, 40, 1.8);
    pl.position.set(0, CEILING_Y * 0.6, 0);
    this.roomRoot.add(pl);
  }

  private resetCrate(): void {
    this.cratePos.set(0, CRATE_HALF + 0.02, 0);
    this.crateVel.set(0, 0, 0);
    this.crateMesh.position.copy(this.cratePos);
  }

  resize(w: number, h: number): void {
    const W = Math.max(1, w);
    const H = Math.max(1, h);
    this.camera.aspect = W / H;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(W, H);
  }

  tick(dt: number): void {
    if (this.phase === "idle") {
      this.syncCamera();
      return;
    }

    if (
      this.keys.has("Escape") &&
      this.phase === "room_upward" &&
      performance.now() >= this.roomEscReadyAt
    ) {
      this.exitRoom();
      this.syncCamera();
      return;
    }

    if (this.phase === "hub") {
      this.tickHub(dt);
    } else if (this.phase === "room_upward") {
      this.tickRoomUpward(dt);
    }

    this.syncCamera();
  }

  private tickHub(dt: number): void {
    const forward = new THREE.Vector3(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
    const right = new THREE.Vector3(Math.cos(this.yaw), 0, -Math.sin(this.yaw));
    let wish = new THREE.Vector3();
    if (this.keys.has("KeyW")) wish.add(forward);
    if (this.keys.has("KeyS")) wish.sub(forward);
    if (this.keys.has("KeyD")) wish.add(right);
    if (this.keys.has("KeyA")) wish.sub(right);
    if (wish.lengthSq() > 1e-8) wish.normalize().multiplyScalar(MOVE_SPEED);

    this.playerVel.x = wish.x;
    this.playerVel.z = wish.z;
    this.playerPos.x += this.playerVel.x * dt;
    this.playerPos.z += this.playerVel.z * dt;
    this.playerPos.x = THREE.MathUtils.clamp(this.playerPos.x, -24, 24);
    this.playerPos.z = THREE.MathUtils.clamp(this.playerPos.z, -22, 22);
  }

  private enterRoomUpward(): void {
    this.phase = "room_upward";
    this.wonRoom1 = false;
    this.roomEscReadyAt = performance.now() + ROOM_ESC_GRACE_MS;
    this.hubRoot.visible = false;
    this.roomRoot.visible = true;
    this.playerPos.set(0, 1.55, ROOM_HALF - 1.2);
    /* Look toward room center and crate (roughly -Z from this spawn). */
    this.yaw = 0;
    this.pitch = 0;
    this.resetCrate();
    this.setHint(
      '<strong>Law broken:</strong> the crate <em>falls upward</em>. Touch it into the green ceiling vault. <kbd>Esc</kbd> lobby.',
    );
  }

  private exitRoom(): void {
    this.wonRoom1 = false;
    this.phase = "hub";
    this.roomRoot.visible = false;
    this.hubRoot.visible = true;
    this.playerPos.set(0, 1.55, 14);
    this.yaw = 0;
    this.pitch = 0;
    this.wonRoom1 = false;
    this.setHint("<kbd>WASD</kbd> · <strong>center gold door</strong> + <kbd>E</kbd> to re-enter Salon I");
  }

  private tickRoomUpward(dt: number): void {
    if (this.wonRoom1) return;

    const forward = new THREE.Vector3(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
    const right = new THREE.Vector3(Math.cos(this.yaw), 0, -Math.sin(this.yaw));
    let wish = new THREE.Vector3();
    if (this.keys.has("KeyW")) wish.add(forward);
    if (this.keys.has("KeyS")) wish.sub(forward);
    if (this.keys.has("KeyD")) wish.add(right);
    if (this.keys.has("KeyA")) wish.sub(right);
    if (wish.lengthSq() > 1e-8) wish.normalize().multiplyScalar(MOVE_SPEED);

    this.playerVel.x = wish.x;
    this.playerVel.z = wish.z;
    this.playerPos.x += this.playerVel.x * dt;
    this.playerPos.z += this.playerVel.z * dt;

    const lim = ROOM_HALF - PLAYER_R - 0.2;
    this.playerPos.x = THREE.MathUtils.clamp(this.playerPos.x, -lim, lim);
    this.playerPos.z = THREE.MathUtils.clamp(this.playerPos.z, -lim, lim);

    /* Crate “inverse gravity” */
    this.crateVel.y += UPWARD_G * dt;
    this.cratePos.addScaledVector(this.crateVel, dt);

    if (this.cratePos.y - CRATE_HALF < 0.02) {
      this.cratePos.y = CRATE_HALF + 0.02;
      this.crateVel.y *= -0.35;
    }
    if (this.cratePos.y + CRATE_HALF > CEILING_Y - 0.2) {
      this.cratePos.y = CEILING_Y - 0.2 - CRATE_HALF;
      this.crateVel.y *= -0.42;
    }

    const hx = ROOM_HALF - CRATE_HALF - 0.05;
    const hz = ROOM_HALF - CRATE_HALF - 0.05;
    if (Math.abs(this.cratePos.x) > hx) {
      this.cratePos.x = Math.sign(this.cratePos.x) * hx;
      this.crateVel.x *= -0.4;
    }
    if (Math.abs(this.cratePos.z) > hz) {
      this.cratePos.z = Math.sign(this.cratePos.z) * hz;
      this.crateVel.z *= -0.4;
    }

    /* Player bump crate (XZ) */
    const px = this.playerPos.x;
    const pz = this.playerPos.z;
    const cx = this.cratePos.x;
    const cz = this.cratePos.z;
    const rdx = px - cx;
    const rdz = pz - cz;
    const dist = Math.hypot(rdx, rdz);
    const minD = PLAYER_R + CRATE_HALF + 0.02;
    if (dist > 1e-6 && dist < minD) {
      const nx = rdx / dist;
      const nz = rdz / dist;
      const push = minD - dist;
      this.playerPos.x -= nx * push * 0.35;
      this.playerPos.z -= nz * push * 0.35;
      this.cratePos.x += nx * push * 0.65;
      this.cratePos.z += nz * push * 0.65;
      this.crateVel.x += nx * 3.5 * dt;
      this.crateVel.z += nz * 3.5 * dt;
    }

    this.crateMesh.position.copy(this.cratePos);

    /* Win: crate overlaps green ceiling vault */
    const g = this.goalMesh.position;
    const inXZ =
      Math.abs(this.cratePos.x - g.x) < 1.65 && Math.abs(this.cratePos.z - g.z) < 1.65;
    const crateTop = this.cratePos.y + CRATE_HALF;
    const inYBand = crateTop > CEILING_Y - 0.5 && this.cratePos.y > 2.2;
    if (inXZ && inYBand && performance.now() >= this.roomEscReadyAt) {
      this.wonRoom1 = true;
      this.opts.showWinBanner?.("Salon I — law temporarily restored. Returning to lobby…");
      window.setTimeout(() => this.exitRoom(), 750);
    }
  }

  private syncCamera(): void {
    const eye = this.playerPos;
    const cosP = Math.cos(this.pitch);
    const sinP = Math.sin(this.pitch);
    const dir = this.tmpV;
    dir.set(-Math.sin(this.yaw) * cosP, sinP, -Math.cos(this.yaw) * cosP).normalize();
    this.camera.position.copy(eye);
    this.lookT.copy(eye).addScaledVector(dir, 10);
    this.camera.lookAt(this.lookT);
  }

  render(): void {
    this.renderer.render(this.scene, this.camera);
  }
}
