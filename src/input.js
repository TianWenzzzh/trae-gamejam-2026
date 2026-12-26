/**
 * input.js — 统一输入层：键盘（WASD / 方向键）+ 鼠标 / 触屏 + 动作键（空格 / 回车 / 点击）
 * 游戏逻辑只通过 axis() / pointer / consumeAction() 读取输入，不直接绑事件。
 */

const KEY_AXIS = {
  KeyW: [0, -1],
  ArrowUp: [0, -1],
  KeyS: [0, 1],
  ArrowDown: [0, 1],
  KeyA: [-1, 0],
  ArrowLeft: [-1, 0],
  KeyD: [1, 0],
  ArrowRight: [1, 0],
};

export function createInput(canvas, width, height) {
  const keys = new Set();
  const pointer = { x: width / 2, y: height / 2, active: false };
  let actionQueued = false;

  window.addEventListener("keydown", (event) => {
    if (event.code in KEY_AXIS) {
      keys.add(event.code);
      event.preventDefault();
    }
    if (event.code === "Space" || event.code === "Enter") {
      actionQueued = true;
      event.preventDefault();
    }
  });

  window.addEventListener("keyup", (event) => {
    keys.delete(event.code);
  });

  window.addEventListener("blur", () => keys.clear());

  function toLogical(event) {
    const rect = canvas.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) {
      return { x: pointer.x, y: pointer.y };
    }
    return {
      x: ((event.clientX - rect.left) / rect.width) * width,
      y: ((event.clientY - rect.top) / rect.height) * height,
    };
  }

  canvas.addEventListener("pointerdown", (event) => {
    const point = toLogical(event);
    pointer.x = point.x;
    pointer.y = point.y;
    pointer.active = true;
    actionQueued = true;
    canvas.setPointerCapture?.(event.pointerId);
  });

  canvas.addEventListener("pointermove", (event) => {
    const point = toLogical(event);
    pointer.x = point.x;
    pointer.y = point.y;
  });

  function releasePointer() {
    pointer.active = false;
  }
  canvas.addEventListener("pointerup", releasePointer);
  canvas.addEventListener("pointercancel", releasePointer);

  return {
    pointer,
    /** 键盘方向向量（已归一化；无输入时为 0, 0） */
    axis() {
      let x = 0;
      let y = 0;
      for (const code of keys) {
        x += KEY_AXIS[code][0];
        y += KEY_AXIS[code][1];
      }
      const length = Math.hypot(x, y);
      return length > 0 ? { x: x / length, y: y / length } : { x: 0, y: 0 };
    },
    /** 读取一次「动作键」事件（空格 / 回车 / 点击 / 触摸），消费后清空 */
    consumeAction() {
      const queued = actionQueued;
      actionQueued = false;
      return queued;
    },
  };
}
