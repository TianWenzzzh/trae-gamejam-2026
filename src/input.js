/**
 * input.js — 统一输入层（键盘 + 鼠标 / 触屏），游戏逻辑只通过本模块读取输入
 *
 * P1 腿：←/→ 或 A/D 移动，空格 / ↑ / W 跳跃（支持触屏虚拟按键与左半屏）
 * P2 手：鼠标 / 触屏右半屏瞄准 + 点击抓握
 * 坐标换算：画布逻辑尺寸固定 960×540，屏幕坐标除以缩放比（rect.width / 960）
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

export function createInput(canvas, width, height) {
  const keys = new Set();
  const virtual = { left: false, right: false, jump: false };
  // 触屏左半屏（腿）：每个手指的方向
  const touchLegs = new Map(); // pointerId -> "left" | "right"
  const touchHands = new Set(); // 右半屏手指（瞄准 + 点击抓握）
  let touchMode = false;
  // 初始手位放在角色右前方，避免开局手臂就拉满
  const pointer = { x: width * 0.27, y: height * 0.72, inside: false, down: false };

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
    touchLegs.clear();
    touchHands.clear();
  });

  /** 屏幕坐标 → 画布逻辑坐标：除以缩放比（rect.width / width） */
  function toLogical(event) {
    const rect = canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return { x: pointer.x, y: pointer.y };
    const scaleX = rect.width / width;
    const scaleY = rect.height / height;
    return {
      x: (event.clientX - rect.left) / scaleX,
      y: (event.clientY - rect.top) / scaleY,
    };
  }

  function setPointer(point) {
    pointer.x = Math.max(0, Math.min(width, point.x));
    pointer.y = Math.max(0, Math.min(height, point.y));
    pointer.inside = true;
  }

  canvas.addEventListener("pointermove", (event) => {
    if (event.pointerType === "touch" && touchLegs.has(event.pointerId)) return;
    setPointer(toLogical(event));
  });

  canvas.addEventListener("pointerdown", (event) => {
    event.preventDefault();
    const point = toLogical(event);
    if (event.pointerType === "touch") {
      touchMode = true;
      if (point.x < width / 2) {
        // 左半屏 = 腿：左四分之一向左，右四分之一向右
        touchLegs.set(event.pointerId, point.x < width / 4 ? "left" : "right");
        canvas.setPointerCapture?.(event.pointerId);
        return;
      }
      touchHands.add(event.pointerId);
    }
    setPointer(point);
    pointer.down = true;
    clickQueued = true;
    canvas.setPointerCapture?.(event.pointerId);
  });

  function releasePointer(event) {
    if (event && event.pointerType === "touch") {
      touchLegs.delete(event.pointerId);
      touchHands.delete(event.pointerId);
      return;
    }
    pointer.down = false;
  }
  canvas.addEventListener("pointerup", releasePointer);
  canvas.addEventListener("pointercancel", releasePointer);
  canvas.addEventListener("pointerleave", () => {
    pointer.inside = false;
  });
  canvas.addEventListener("contextmenu", (event) => event.preventDefault());

  /** 把触屏虚拟按键绑定到 P1 的移动 / 跳跃 */
  function bindButton(el, name) {
    if (!el) return;
    const press = (event) => {
      event.preventDefault();
      touchMode = true;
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
    isTouchMode() {
      return touchMode;
    },
    left: () => keys.has("left") || virtual.left || Array.from(touchLegs.values()).includes("left"),
    right: () => keys.has("right") || virtual.right || Array.from(touchLegs.values()).includes("right"),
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
