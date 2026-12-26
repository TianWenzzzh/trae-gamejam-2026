/**
 * climb-input.js — 手感原型的独立输入层（不修改 src/input.js）
 *
 * P1 键盘：←/→ 或 A/D 移动，空格 / ↑ / W 跳跃（支持触屏虚拟按键）
 * P2 鼠标 / 触屏：pointer 瞄准 + 点击抓握
 */

const GAME_KEYS = new Set([
  "ArrowLeft",
  "ArrowRight",
  "ArrowUp",
  "ArrowDown",
  "KeyA",
  "KeyD",
  "KeyW",
  "KeyS",
  "Space",
]);

export function createClimbInput(canvas, width, height) {
  const keys = new Set();
  const virtual = { left: false, right: false, jump: false };
  // 初始手位放在角色右前方，避免开局手臂就拉满
  const pointer = { x: width * 0.27, y: height * 0.72, inside: false, down: false, touch: false };

  let jumpQueued = false;
  let clickQueued = false;
  let confirmQueued = false;
  let restartQueued = false;
  let muteQueued = false;

  window.addEventListener("keydown", (event) => {
    const code = event.code;
    if (GAME_KEYS.has(code)) event.preventDefault();
    if (code === "ArrowLeft" || code === "KeyA") {
      keys.add("left");
    } else if (code === "ArrowRight" || code === "KeyD") {
      keys.add("right");
    } else if (code === "Space" || code === "ArrowUp" || code === "KeyW") {
      keys.add("jump");
      if (!event.repeat) {
        jumpQueued = true;
        confirmQueued = true;
      }
    } else if (code === "Enter" && !event.repeat) {
      confirmQueued = true;
    } else if (code === "KeyR" && !event.repeat) {
      restartQueued = true;
    } else if (code === "KeyM" && !event.repeat) {
      muteQueued = true;
    }
  });

  window.addEventListener("keyup", (event) => {
    const code = event.code;
    if (code === "ArrowLeft" || code === "KeyA") keys.delete("left");
    else if (code === "ArrowRight" || code === "KeyD") keys.delete("right");
    else if (code === "Space" || code === "ArrowUp" || code === "KeyW") keys.delete("jump");
  });

  window.addEventListener("blur", () => {
    keys.clear();
    pointer.down = false;
    virtual.left = false;
    virtual.right = false;
    virtual.jump = false;
  });

  function toLogical(event) {
    const rect = canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return { x: pointer.x, y: pointer.y };
    return {
      x: ((event.clientX - rect.left) / rect.width) * width,
      y: ((event.clientY - rect.top) / rect.height) * height,
    };
  }

  function movePointer(event) {
    if (event.pointerType) pointer.touch = event.pointerType === "touch";
    const point = toLogical(event);
    pointer.x = Math.max(0, Math.min(width, point.x));
    pointer.y = Math.max(0, Math.min(height, point.y));
    pointer.inside = true;
  }

  canvas.addEventListener("pointermove", movePointer);

  canvas.addEventListener("pointerdown", (event) => {
    event.preventDefault();
    movePointer(event);
    pointer.down = true;
    clickQueued = true;
    canvas.setPointerCapture?.(event.pointerId);
  });

  const releasePointer = () => {
    pointer.down = false;
  };
  canvas.addEventListener("pointerup", releasePointer);
  canvas.addEventListener("pointercancel", releasePointer);
  canvas.addEventListener("pointerleave", () => {
    pointer.inside = false;
  });

  /** 把触屏虚拟按键绑定到 P1 的移动 / 跳跃 */
  function bindButton(el, name) {
    if (!el) return;
    const press = (event) => {
      event.preventDefault();
      virtual[name] = true;
      if (name === "jump") {
        jumpQueued = true;
        confirmQueued = true;
      }
      el.classList.add("is-down");
      el.setPointerCapture?.(event.pointerId);
    };
    const release = (event) => {
      event.preventDefault();
      virtual[name] = false;
      el.classList.remove("is-down");
    };
    el.addEventListener("pointerdown", press);
    el.addEventListener("pointerup", release);
    el.addEventListener("pointercancel", release);
    el.addEventListener("lostpointercapture", release);
    el.addEventListener("contextmenu", (event) => event.preventDefault());
  }

  return {
    pointer,
    bindButton,
    left: () => keys.has("left") || virtual.left,
    right: () => keys.has("right") || virtual.right,
    jumpHeld: () => keys.has("jump") || virtual.jump,
    consumeJump() {
      const value = jumpQueued;
      jumpQueued = false;
      return value;
    },
    consumeClick() {
      const value = clickQueued;
      clickQueued = false;
      return value;
    },
    consumeConfirm() {
      const value = confirmQueued;
      confirmQueued = false;
      return value;
    },
    consumeRestart() {
      const value = restartQueued;
      restartQueued = false;
      return value;
    },
    consumeMute() {
      const value = muteQueued;
      muteQueued = false;
      return value;
    },
    flushJump() {
      jumpQueued = false;
    },
    flushAll() {
      jumpQueued = false;
      clickQueued = false;
      confirmQueued = false;
      restartQueued = false;
    },
  };
}
