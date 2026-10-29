import assert from "node:assert/strict";
import WebSocket from "ws";
import validator from "../../src/protocol/generated/validator.cjs";

export async function connectClient(baseUrl, query, headers = {}, path = "/ws") {
  const socket = new WebSocket(`${baseUrl.replace(/^http/, "ws")}${path}${query ? `?${query}` : ""}`, { headers });
  const queue = [];
  const waiters = [];
  let failure;
  const fail = (error) => {
    failure = error;
    for (const waiter of waiters.splice(0)) { clearTimeout(waiter.timer); waiter.reject(error); }
  };
  const closed = new Promise((resolve) => socket.once("close", (code) => {
    resolve(code); fail(new Error(`WebSocket closed: ${code}`));
  }));
  socket.on("error", () => fail(new Error("WebSocket connection error")));
  socket.on("message", (raw) => {
    try {
      const value = JSON.parse(raw.toString());
      assert.equal(validator.validateMessage(value), true, "Server emitted a message outside the current schema");
      const index = waiters.findIndex(({ matches }) => matches(value));
      if (index < 0) queue.push(value);
      else { const [waiter] = waiters.splice(index, 1); clearTimeout(waiter.timer); waiter.resolve(value); }
    } catch { fail(new Error("Invalid server message")); socket.terminate(); }
  });
  try {
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("Upgrade timeout")), 5_000);
      socket.once("open", () => { clearTimeout(timer); resolve(); });
      socket.once("error", () => { clearTimeout(timer); reject(new Error("WebSocket connection error")); });
      socket.once("unexpected-response", (_, response) => {
        clearTimeout(timer); response.resume(); reject(new Error(`Upgrade rejected: ${response.statusCode}`));
      });
    });
  } catch (error) { socket.terminate(); throw error; }
  return {
    socket, queue, closed,
    /** `type` is a message type or a predicate (e.g. matching a requestId). */
    wait(type, timeoutMs = 5_000) {
      const matches = typeof type === "function" ? type : (value) => value.type === type;
      const index = queue.findIndex(matches);
      if (index >= 0) return Promise.resolve(queue.splice(index, 1)[0]);
      if (failure) return Promise.reject(failure);
      return new Promise((resolve, reject) => {
        const waiter = { matches, resolve, reject, timer: setTimeout(() => {
          waiters.splice(waiters.indexOf(waiter), 1); reject(new Error(`Timed out: ${typeof type === "function" ? "predicate" : type}`));
        }, timeoutMs) };
        waiters.push(waiter);
      });
    },
  };
}
