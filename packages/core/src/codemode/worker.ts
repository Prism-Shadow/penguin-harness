import { Buffer } from "node:buffer";
import { performance } from "node:perf_hooks";
import { parentPort, workerData } from "node:worker_threads";
import QuickJSReleaseSyncVariant from "@jitl/quickjs-ng-wasmfile-release-sync";
import {
  newQuickJSWASMModuleFromVariant,
  newVariant,
  type QuickJSContext,
  type QuickJSDeferredPromise,
  type QuickJSHandle,
  type QuickJSRuntime,
} from "quickjs-emscripten-core";
import { sliceUtf8ByBytes } from "../security/redactor.js";
import {
  CODEMODE_PROTOCOL_VERSION,
  CONSOLE_CHUNK_MAX_BYTES,
  INT_FLAG_ABORTED,
  INT_FLAG_ACTIVE_JS_TIMEOUT,
  INT_FLAG_NONE,
  INT_FLAG_SLICE_YIELD,
  INT_FLAG_TERMINATE,
  INT_FLAG_WALL_CLOCK_TIMEOUT,
  MAX_CONSOLE_CHARS,
  MAX_CONSOLE_LINES,
  MAX_HEAP_BYTES,
  MAX_RESULT_BYTES,
  MAX_STACK_BYTES,
  MAX_TOOL_ARGS_BYTES,
  MAX_TOOL_CALLS,
  WRAPPER_LINE_OFFSET,
  validateHostToWorkerMessage,
  type CodemodeErrorPayload,
  type CodemodeWorkerData,
  type ExecuteScriptMessage,
  type ToolResultMessage,
  type WorkerToHostMessage,
} from "./protocol.js";

function sendToHost(msg: WorkerToHostMessage): void {
  parentPort?.postMessage(msg);
}

/**
 * Prelude script evaluated in a pristine QuickJS context before any user code.
 * Captures original intrinsics in a closure, freezes built-in prototypes and
 * discovery helpers, and sets up strict inside-VM validation for tool arguments
 * and script return values.
 */
const PRELUDE_SOURCE = String.raw`
(function () {
  "use strict";

  const _Object = Object;
  const _Array = Array;
  const _Number = Number;
  const _String = String;
  const _Boolean = Boolean;
  const _Error = Error;
  const _TypeError = TypeError;
  const _Promise = Promise;
  const _PromiseReject = _Promise.reject.bind(_Promise);
  const _Proxy = Proxy;
  const _WeakSet = WeakSet;
  const _Map = Map;
  const _JSON = JSON;
  const _Math = Math;

  const _getPrototypeOf = _Object.getPrototypeOf;
  const _ObjectPrototype = _Object.prototype;
  const _ArrayPrototype = _Array.prototype;
  const _keys = _Object.keys;
  const _freeze = _Object.freeze;
  const _create = _Object.create;
  const _defineProperty = _Object.defineProperty;
  const _hasOwn = _Object.hasOwn;
  const _getOwnPropertyNames = _Object.getOwnPropertyNames;
  const _getOwnPropertySymbols = _Object.getOwnPropertySymbols;
  const _getOwnPropertyDescriptor = _Object.getOwnPropertyDescriptor;
  const _isArray = _Array.isArray;
  const _isFinite = _Number.isFinite;
  const _stringify = _JSON.stringify;
  const _parse = _JSON.parse;
  const _min = _Math.min;
  const _max = _Math.max;
  const _floor = _Math.floor;

  function utf8ByteLength(str) {
    let bytes = 0;
    const len = str.length;
    for (let i = 0; i < len; i++) {
      const code = str.charCodeAt(i);
      if (code < 0x80) {
        bytes += 1;
      } else if (code < 0x800) {
        bytes += 2;
      } else if (code >= 0xd800 && code <= 0xdbff) {
        if (i + 1 < len) {
          const next = str.charCodeAt(i + 1);
          if (next >= 0xdc00 && next <= 0xdfff) {
            bytes += 4;
            i++;
            continue;
          }
        }
        return -1; // lone high surrogate
      } else if (code >= 0xdc00 && code <= 0xdfff) {
        return -1; // lone low surrogate
      } else {
        bytes += 3;
      }
    }
    return bytes;
  }

  function validateJsonTree(val, allowTopUndefined, maxBytes) {
    if (val === undefined) {
      if (allowTopUndefined) {
        return { ok: true, json: "null" };
      }
      return {
        ok: false,
        code: "invalid_result",
        message: "Result cannot be undefined",
      };
    }

    const activeAncestors = new _WeakSet();
    let totalBytes = 0;

    function visit(node, path) {
      if (node === null) {
        totalBytes += 4;
        if (totalBytes > maxBytes) {
          return {
            ok: false,
            code: "result_too_large",
            message: "Serialized result exceeds hard byte limit",
          };
        }
        return null;
      }
      const t = typeof node;
      if (t === "boolean") {
        totalBytes += node ? 4 : 5;
        if (totalBytes > maxBytes) {
          return {
            ok: false,
            code: "result_too_large",
            message: "Serialized result exceeds hard byte limit",
          };
        }
        return null;
      }
      if (t === "number") {
        if (!_isFinite(node)) {
          return {
            ok: false,
            code: "invalid_result",
            message: "Non-finite number (" + _String(node) + ") at " + path + " cannot be losslessly represented as JSON",
          };
        }
        const s = _stringify(node);
        totalBytes += s.length;
        if (totalBytes > maxBytes) {
          return {
            ok: false,
            code: "result_too_large",
            message: "Serialized result exceeds hard byte limit",
          };
        }
        return null;
      }
      if (t === "string") {
        const b = utf8ByteLength(node);
        if (b < 0) {
          return {
            ok: false,
            code: "invalid_result",
            message: "Invalid unpaired UTF-16 surrogate in string at " + path,
          };
        }
        totalBytes += b + 2;
        if (totalBytes > maxBytes) {
          return {
            ok: false,
            code: "result_too_large",
            message: "Serialized result exceeds hard byte limit",
          };
        }
        return null;
      }
      if (t === "undefined" || t === "function" || t === "symbol" || t === "bigint") {
        return {
          ok: false,
          code: "invalid_result",
          message: "Unsupported type '" + t + "' at " + path + " cannot be represented as JSON",
        };
      }
      if (t !== "object") {
        return {
          ok: false,
          code: "invalid_result",
          message: "Unsupported value at " + path,
        };
      }

      if (activeAncestors.has(node)) {
        return {
          ok: false,
          code: "invalid_result",
          message: "Circular reference detected at " + path,
        };
      }

      if (_getOwnPropertySymbols(node).length > 0) {
        return {
          ok: false,
          code: "invalid_result",
          message: "Symbol-keyed properties at " + path + " cannot be represented as JSON",
        };
      }

      if (_isArray(node)) {
        if (_getPrototypeOf(node) !== _ArrayPrototype) {
          return {
            ok: false,
            code: "invalid_result",
            message: "Subclassed or non-standard Array at " + path + " is not allowed",
          };
        }
        const ownKeys = _keys(node);
        const ownNames = _getOwnPropertyNames(node);
        if (ownKeys.length !== node.length || ownNames.length !== node.length + 1) {
          return {
            ok: false,
            code: "invalid_result",
            message: "Sparse array or extra array properties at " + path + " cannot be losslessly represented as JSON",
          };
        }
        activeAncestors.add(node);
        totalBytes += 2;
        if (totalBytes > maxBytes) {
          activeAncestors.delete(node);
          return {
            ok: false,
            code: "result_too_large",
            message: "Serialized result exceeds hard byte limit",
          };
        }
        for (let i = 0; i < node.length; i++) {
          if (!_hasOwn(node, i)) {
            activeAncestors.delete(node);
            return {
              ok: false,
              code: "invalid_result",
              message: "Sparse array hole at " + path + "[" + i + "]",
            };
          }
          const desc = _getOwnPropertyDescriptor(node, i);
          if (!desc || !("value" in desc)) {
            activeAncestors.delete(node);
            return {
              ok: false,
              code: "invalid_result",
              message: "Accessor property at " + path + "[" + i + "] cannot be losslessly represented as JSON",
            };
          }
          if (i > 0) totalBytes += 1;
          const err = visit(desc.value, path + "[" + i + "]");
          if (err) {
            activeAncestors.delete(node);
            return err;
          }
        }
        activeAncestors.delete(node);
        return null;
      }

      const proto = _getPrototypeOf(node);
      if (proto !== _ObjectPrototype && proto !== null) {
        return {
          ok: false,
          code: "invalid_result",
          message: "Non-plain object at " + path + " cannot be losslessly represented as JSON",
        };
      }

      const keys = _keys(node);
      const ownNames = _getOwnPropertyNames(node);
      if (ownNames.length !== keys.length) {
        return {
          ok: false,
          code: "invalid_result",
          message: "Non-enumerable properties at " + path + " cannot be losslessly represented as JSON",
        };
      }

      activeAncestors.add(node);
      totalBytes += 2;
      if (totalBytes > maxBytes) {
        activeAncestors.delete(node);
        return {
          ok: false,
          code: "result_too_large",
          message: "Serialized result exceeds hard byte limit",
        };
      }

      for (let i = 0; i < keys.length; i++) {
        const k = keys[i];
        const keyBytes = utf8ByteLength(k);
        if (keyBytes < 0) {
          activeAncestors.delete(node);
          return {
            ok: false,
            code: "invalid_result",
            message: "Invalid UTF-16 key at " + path,
          };
        }
        totalBytes += keyBytes + 3 + (i > 0 ? 1 : 0);
        if (totalBytes > maxBytes) {
          activeAncestors.delete(node);
          return {
            ok: false,
            code: "result_too_large",
            message: "Serialized result exceeds hard byte limit",
          };
        }
        const desc = _getOwnPropertyDescriptor(node, k);
        if (!desc || !("value" in desc)) {
          activeAncestors.delete(node);
          return {
            ok: false,
            code: "invalid_result",
            message: "Accessor property '" + k + "' at " + path + " cannot be losslessly represented as JSON",
          };
        }
        const v = desc.value;
        if (v === undefined) {
          activeAncestors.delete(node);
          return {
            ok: false,
            code: "invalid_result",
            message: "Object property '" + k + "' at " + path + " is undefined",
          };
        }
        const err = visit(v, path + "." + k);
        if (err) {
          activeAncestors.delete(node);
          return err;
        }
      }

      activeAncestors.delete(node);
      return null;
    }

    const err = visit(val, "$");
    if (err) return err;

    const json = _stringify(val);
    if (typeof json !== "string") {
      return {
        ok: false,
        code: "invalid_result",
        message: "Value could not be serialized to JSON",
      };
    }
    const exactBytes = utf8ByteLength(json);
    if (exactBytes < 0) {
      return {
        ok: false,
        code: "invalid_result",
        message: "Result contains unpaired UTF-16 surrogate",
      };
    }
    if (exactBytes > maxBytes) {
      return {
        ok: false,
        code: "result_too_large",
        message: "Serialized result (" + exactBytes + " bytes) exceeds hard limit of " + maxBytes + " bytes",
      };
    }
    return { ok: true, json };
  }

  function validateToolArgs(args, maxBytes) {
    if (args === undefined) {
      return { ok: true, json: "{}" };
    }
    if (args === null || typeof args !== "object" || _isArray(args)) {
      return {
        ok: false,
        code: "invalid_arguments",
        message: "Tool arguments must be a plain object or undefined",
      };
    }
    const proto = _getPrototypeOf(args);
    if (proto !== _ObjectPrototype && proto !== null) {
      return {
        ok: false,
        code: "invalid_arguments",
        message: "Tool arguments must be a plain JSON object",
      };
    }
    const checked = validateJsonTree(args, false, maxBytes);
    if (!checked.ok) {
      return {
        ok: false,
        code: "invalid_arguments",
        message:
          checked.code === "result_too_large"
            ? "Tool arguments exceed maximum size of " + maxBytes + " bytes"
            : checked.message,
      };
    }
    return checked;
  }

  function levenshtein(a, b) {
    const m = a.length;
    const n = b.length;
    if (m === 0) return n;
    if (n === 0) return m;
    const dp = new _Array(n + 1);
    for (let j = 0; j <= n; j++) dp[j] = j;
    for (let i = 1; i <= m; i++) {
      let prev = dp[0];
      dp[0] = i;
      for (let j = 1; j <= n; j++) {
        const temp = dp[j];
        const cost = a.charCodeAt(i - 1) === b.charCodeAt(j - 1) ? 0 : 1;
        dp[j] = _min(dp[j] + 1, _min(dp[j - 1] + 1, prev + cost));
        prev = temp;
      }
    }
    return dp[n];
  }

  function formatConsoleArg(val) {
    if (typeof val === "string") return val;
    if (val === undefined) return "undefined";
    if (val === null) return "null";
    if (typeof val === "number" || typeof val === "boolean" || typeof val === "bigint" || typeof val === "symbol") {
      return _String(val);
    }
    if (val instanceof _Error) {
      return val.name + ": " + val.message;
    }
    try {
      return _stringify(val);
    } catch {
      return "[Object]";
    }
  }

  return function initSandbox(hostDispatchTool, hostLogConsole, catalogJson, inputJson, globalsJson, maxArgsBytes, maxResultBytes) {
    const rawCatalog = _parse(catalogJson);
    const catalogByName = new _Map();
    const allToolsList = [];
    const toolNames = [];

    for (let i = 0; i < rawCatalog.length; i++) {
      const entry = rawCatalog[i];
      const name = _String(entry.name);
      const description = _String(entry.description || "");
      const namespace = _String(entry.namespace || "builtin");
      const fullEntry = _freeze({
        name,
        namespace,
        description,
        guidance: entry.guidance !== undefined ? _String(entry.guidance) : "",
        declaration: entry.declaration !== undefined ? _String(entry.declaration) : "",
        truncated: Boolean(entry.declarationTruncated),
      });
      catalogByName.set(name, fullEntry);
      toolNames.push(name);
      allToolsList.push(
        _freeze({
          name,
          description,
          namespace,
        }),
      );
    }
    _freeze(allToolsList);

    const toolsMap = _create(null);
    for (let i = 0; i < toolNames.length; i++) {
      const toolName = toolNames[i];
      const fn = function (args) {
        const validated = validateToolArgs(args, maxArgsBytes);
        if (!validated.ok) {
          const err = new _Error(validated.message);
          err.code = validated.code;
          return _PromiseReject(err);
        }
        return hostDispatchTool(toolName, validated.json);
      };
      _defineProperty(fn, "name", { value: toolName, configurable: false, writable: false });
      _freeze(fn);
      toolsMap[toolName] = fn;
    }
    _freeze(toolsMap);

    function formatUnknownToolMessage(propStr) {
      const scored = [];
      for (let i = 0; i < toolNames.length; i++) {
        const candidate = toolNames[i];
        scored.push({
          name: candidate,
          dist: levenshtein(propStr.toLowerCase(), candidate.toLowerCase()),
        });
      }
      scored.sort((a, b) =>
        a.dist !== b.dist ? a.dist - b.dist : a.name < b.name ? -1 : a.name > b.name ? 1 : 0,
      );
      const top3 = scored.slice(0, 3).map((s) => s.name);
      const suggestionText = top3.length > 0 ? " Did you mean: " + top3.join(", ") + "?" : "";
      return (
        "Unknown tool '" +
        propStr +
        "'." +
        suggestionText +
        " Inspect ALL_TOOLS, searchTools(query), or describeTool(name) to discover available tools."
      );
    }

    const toolsProxy = new _Proxy(toolsMap, {
      get(target, prop) {
        if (typeof prop === "symbol" || prop === "then" || prop === "toJSON") {
          return undefined;
        }
        if (_hasOwn(target, prop)) {
          return target[prop];
        }
        const propStr = _String(prop);
        const err = new _TypeError(formatUnknownToolMessage(propStr));
        err.code = "tool_not_found";
        throw err;
      },
      set() {
        throw new _TypeError("tools object is frozen and read-only");
      },
      deleteProperty() {
        throw new _TypeError("tools object is frozen and read-only");
      },
      defineProperty() {
        throw new _TypeError("tools object is frozen and read-only");
      },
    });

    function searchTools(query, limit) {
      const q = query === undefined || query === null ? "" : _String(query).trim().toLowerCase();
      const rawLimit = limit === undefined || limit === null ? 20 : _Number(limit);
      const maxResults = _isFinite(rawLimit) ? _max(0, _min(200, _floor(rawLimit))) : 20;
      if (maxResults === 0) {
        return _freeze([]);
      }
      const tokens = q ? q.split(/\s+/).filter(Boolean) : [];
      const matches = [];
      for (let i = 0; i < allToolsList.length; i++) {
        const item = allToolsList[i];
        if (!q) {
          matches.push({ item, score: 0 });
          continue;
        }
        const nameLower = item.name.toLowerCase();
        const descLower = item.description.toLowerCase();
        const nsLower = item.namespace.toLowerCase();
        const fullEntry = catalogByName.get(item.name);
        const guidanceLower = fullEntry && fullEntry.guidance ? fullEntry.guidance.toLowerCase() : "";
        let score = 0;
        if (nameLower === q) score += 200;
        else if (nameLower.startsWith(q)) score += 100;
        else if (nameLower.includes(q)) score += 60;

        for (let t = 0; t < tokens.length; t++) {
          const token = tokens[t];
          if (nameLower === token) score += 80;
          else if (nameLower.startsWith(token)) score += 40;
          else if (nameLower.includes(token)) score += 25;

          if (nsLower === token || nsLower === "mcp:" + token) score += 20;
          else if (nsLower.includes(token)) score += 10;

          if (descLower.includes(token)) score += 8;
          if (guidanceLower.includes(token)) score += 5;
        }
        if (score > 0) {
          matches.push({ item, score });
        }
      }
      matches.sort((a, b) => {
        if (b.score !== a.score) return b.score - a.score;
        return a.item.name < b.item.name ? -1 : a.item.name > b.item.name ? 1 : 0;
      });
      const out = [];
      const count = _min(matches.length, maxResults);
      for (let i = 0; i < count; i++) {
        out.push(matches[i].item);
      }
      return _freeze(out);
    }
    _freeze(searchTools);

    function describeTool(name) {
      const key = _String(name);
      const found = catalogByName.get(key);
      if (!found) {
        const err = new _Error(formatUnknownToolMessage(key));
        err.code = "tool_not_found";
        throw err;
      }
      return found;
    }
    _freeze(describeTool);

    function makeLogger(level) {
      const fn = function (...args) {
        const parts = [];
        for (let i = 0; i < args.length; i++) {
          parts.push(formatConsoleArg(args[i]));
        }
        hostLogConsole(level, parts.join(" "));
      };
      return _freeze(fn);
    }

    const consoleObj = _freeze({
      log: makeLogger("log"),
      info: makeLogger("info"),
      warn: makeLogger("warn"),
      error: makeLogger("error"),
      debug: makeLogger("debug"),
    });

    function deepFreeze(obj) {
      if (obj === null || typeof obj !== "object") return obj;
      _freeze(obj);
      const keys = _keys(obj);
      for (let i = 0; i < keys.length; i++) {
        deepFreeze(obj[keys[i]]);
      }
      return obj;
    }

    const parsedInput = inputJson ? deepFreeze(_parse(inputJson)) : _freeze({});
    if (globalsJson) {
      const parsedGlobals = _parse(globalsJson);
      const gKeys = _keys(parsedGlobals);
      for (let i = 0; i < gKeys.length; i++) {
        const gk = gKeys[i];
        _defineProperty(globalThis, gk, {
          value: deepFreeze(parsedGlobals[gk]),
          writable: false,
          configurable: false,
          enumerable: true,
        });
      }
    }

    _defineProperty(globalThis, "tools", {
      value: toolsProxy,
      writable: false,
      configurable: false,
      enumerable: true,
    });
    _defineProperty(globalThis, "ALL_TOOLS", {
      value: allToolsList,
      writable: false,
      configurable: false,
      enumerable: true,
    });
    _defineProperty(globalThis, "searchTools", {
      value: searchTools,
      writable: false,
      configurable: false,
      enumerable: true,
    });
    _defineProperty(globalThis, "describeTool", {
      value: describeTool,
      writable: false,
      configurable: false,
      enumerable: true,
    });
    _defineProperty(globalThis, "input", {
      value: parsedInput,
      writable: false,
      configurable: false,
      enumerable: true,
    });
    _defineProperty(globalThis, "console", {
      value: consoleObj,
      writable: false,
      configurable: false,
      enumerable: true,
    });

    _freeze(_JSON);
    _freeze(_ObjectPrototype);
    _freeze(_ArrayPrototype);
    _freeze(_Error.prototype);

    return _freeze({
      validateResult(val) {
        return validateJsonTree(val, true, maxResultBytes);
      },
      parseToolResult(jsonStr) {
        return _parse(jsonStr);
      },
      createToolError(code, message) {
        const err = new _Error(message);
        err.code = code;
        return err;
      },
      extractError(err) {
        if (err && typeof err === "object") {
          const name = typeof err.name === "string" && err.name ? err.name : "Error";
          const message = typeof err.message === "string" ? err.message : _String(err);
          const code = typeof err.code === "string" && err.code ? err.code : "script_error";
          const stack = typeof err.stack === "string" ? err.stack : "";
          return _stringify({ name, message, code, stack });
        }
        return _stringify({
          name: "Error",
          message: _String(err),
          code: "script_error",
          stack: "",
        });
      },
    });
  };
})();
`;

interface ActiveExecutionSession {
  runId: string;
  runtime: QuickJSRuntime;
  vm: QuickJSContext;
  helpersHandle: QuickJSHandle;
  mainPromiseHandle: QuickJSHandle;
  interruptView: Int32Array;
  pendingCalls: Map<number, QuickJSDeferredPromise>;
  bufferedResults: ToolResultMessage[];
  inActiveSlice: boolean;
  nextCallSeq: number;
  activeJsMs: number;
  consoleChars: number;
  consoleLines: number;
  consoleTruncated: boolean;
  consoleBuffer: string[];
  consoleBufferBytes: number;
  settled: boolean;
  dispose(): void;
}

let currentSession: ActiveExecutionSession | null = null;

function flushConsoleBuffer(session: ActiveExecutionSession): void {
  if (session.consoleBuffer.length === 0) return;
  const joined = session.consoleBuffer.join("\n");
  session.consoleBuffer.length = 0;
  session.consoleBufferBytes = 0;

  let remaining = joined;
  while (remaining.length > 0) {
    const chunk = sliceUtf8ByBytes(remaining, CONSOLE_CHUNK_MAX_BYTES);
    if (chunk.length === 0) break;
    remaining = remaining.slice(chunk.length);
    sendToHost({
      type: "console_chunk",
      runId: session.runId,
      chunk,
      truncated: session.consoleTruncated,
    });
  }
}

function appendConsoleLine(session: ActiveExecutionSession, level: string, text: string): void {
  if (session.consoleTruncated) return;
  if (session.consoleLines >= MAX_CONSOLE_LINES) {
    session.consoleTruncated = true;
    return;
  }
  const formatted = level === "log" ? text : `[${level}] ${text}`;
  const remainingChars = MAX_CONSOLE_CHARS - session.consoleChars;
  if (remainingChars <= 0) {
    session.consoleTruncated = true;
    return;
  }
  session.consoleLines += 1;
  let lineToStore = formatted;
  if (formatted.length > remainingChars) {
    lineToStore = formatted.slice(0, remainingChars);
    session.consoleTruncated = true;
  }
  session.consoleChars += lineToStore.length;
  const lineBytes = Buffer.byteLength(lineToStore, "utf8");
  if (
    session.consoleBufferBytes + lineBytes + 1 > CONSOLE_CHUNK_MAX_BYTES &&
    session.consoleBuffer.length > 0
  ) {
    flushConsoleBuffer(session);
  }
  session.consoleBuffer.push(lineToStore);
  session.consoleBufferBytes += lineBytes + 1;
}

function mapInterruptFlagToError(flag: number): CodemodeErrorPayload {
  switch (flag) {
    case INT_FLAG_ACTIVE_JS_TIMEOUT:
      return {
        code: "active_js_timeout",
        message: "Script exceeded 30s active JavaScript execution budget",
      };
    case INT_FLAG_WALL_CLOCK_TIMEOUT:
      return {
        code: "wall_clock_timeout",
        message: "Script exceeded 300s wall-clock execution budget",
      };
    case INT_FLAG_ABORTED:
    case INT_FLAG_TERMINATE:
      return {
        code: "aborted",
        message: "Script execution was aborted",
      };
    default:
      return {
        code: "script_error",
        message: "Script execution was interrupted",
      };
  }
}

function extractVmError(
  session: ActiveExecutionSession,
  errHandle: QuickJSHandle,
): CodemodeErrorPayload & { stack?: string } {
  const intFlag = Atomics.load(session.interruptView, 0);
  if (intFlag !== INT_FLAG_NONE && intFlag !== INT_FLAG_SLICE_YIELD) {
    return mapInterruptFlagToError(intFlag);
  }

  const { vm, helpersHandle } = session;
  const extractFn = vm.getProp(helpersHandle, "extractError");
  const extractedRes = vm.callFunction(extractFn, vm.undefined, errHandle);
  extractFn.dispose();

  if (extractedRes.error) {
    extractedRes.error.dispose();
    return {
      code: "script_error",
      message: "Uncaught error in sandbox script",
    };
  }

  const jsonStr = vm.getString(extractedRes.value);
  extractedRes.value.dispose();

  try {
    const parsed = JSON.parse(jsonStr) as {
      name: string;
      message: string;
      code: string;
      stack: string;
    };
    const fullMessage =
      parsed.name && parsed.name !== "Error" && !parsed.message.startsWith(parsed.name)
        ? `${parsed.name}: ${parsed.message}`
        : parsed.message || parsed.name || "Script error";
    return {
      code: parsed.code || "script_error",
      message: fullMessage,
      stack: parsed.stack || undefined,
    };
  } catch {
    return {
      code: "script_error",
      message: jsonStr || "Script error",
    };
  }
}

function drainMicrotasks(session: ActiveExecutionSession): CodemodeErrorPayload | null {
  while (session.runtime.hasPendingJob()) {
    const intFlag = Atomics.load(session.interruptView, 0);
    if (intFlag !== INT_FLAG_NONE && intFlag !== INT_FLAG_SLICE_YIELD) {
      return mapInterruptFlagToError(intFlag);
    }
    const jobRes = session.runtime.executePendingJobs();
    if (jobRes.error) {
      const payload = extractVmError(session, jobRes.error);
      jobRes.error.dispose();
      return payload;
    }
  }
  return null;
}

function finishSessionWithError(
  session: ActiveExecutionSession,
  error: CodemodeErrorPayload & { stack?: string },
): void {
  if (session.settled) return;
  session.settled = true;
  flushConsoleBuffer(session);
  const detachedCallSeqs =
    session.pendingCalls.size > 0 ? Array.from(session.pendingCalls.keys()) : undefined;
  const consoleTruncated = session.consoleTruncated;
  const activeJsMs = session.activeJsMs;
  const runId = session.runId;
  session.dispose();
  if (currentSession === session) {
    currentSession = null;
  }
  sendToHost({
    type: "script_result",
    runId,
    ok: false,
    error,
    detachedCallSeqs,
    activeJsMs,
    consoleTruncated,
  });
}

function finishSessionWithSuccess(session: ActiveExecutionSession, resultJson: string): void {
  if (session.settled) return;
  session.settled = true;
  flushConsoleBuffer(session);
  const detachedCallSeqs =
    session.pendingCalls.size > 0 ? Array.from(session.pendingCalls.keys()) : undefined;
  const consoleTruncated = session.consoleTruncated;
  const activeJsMs = session.activeJsMs;
  const runId = session.runId;
  session.dispose();
  if (currentSession === session) {
    currentSession = null;
  }
  sendToHost({
    type: "script_result",
    runId,
    ok: true,
    resultJson,
    detachedCallSeqs,
    activeJsMs,
    consoleTruncated,
  });
}

function inspectMainPromiseAfterDrain(session: ActiveExecutionSession): void {
  if (session.settled) return;

  const intFlag = Atomics.load(session.interruptView, 0);
  if (intFlag !== INT_FLAG_NONE && intFlag !== INT_FLAG_SLICE_YIELD) {
    finishSessionWithError(session, mapInterruptFlagToError(intFlag));
    return;
  }

  const { vm, helpersHandle, mainPromiseHandle } = session;
  const state = vm.getPromiseState(mainPromiseHandle);

  if (state.type === "fulfilled") {
    const valHandle = state.value;
    const validateFn = vm.getProp(helpersHandle, "validateResult");
    const validatedRes = vm.callFunction(validateFn, vm.undefined, valHandle);
    validateFn.dispose();
    valHandle.dispose();

    if (validatedRes.error) {
      const errPayload = extractVmError(session, validatedRes.error);
      validatedRes.error.dispose();
      finishSessionWithError(session, errPayload);
      return;
    }

    const resObj = validatedRes.value;
    const okHandle = vm.getProp(resObj, "ok");
    const isOk = vm.dump(okHandle) === true;
    okHandle.dispose();

    if (isOk) {
      const jsonHandle = vm.getProp(resObj, "json");
      const jsonStr = vm.getString(jsonHandle);
      jsonHandle.dispose();
      resObj.dispose();
      finishSessionWithSuccess(session, jsonStr);
      return;
    }

    const codeHandle = vm.getProp(resObj, "code");
    const msgHandle = vm.getProp(resObj, "message");
    const code = vm.getString(codeHandle);
    const message = vm.getString(msgHandle);
    codeHandle.dispose();
    msgHandle.dispose();
    resObj.dispose();

    finishSessionWithError(session, { code, message });
    return;
  }

  if (state.type === "rejected") {
    const errHandle = state.error;
    const errPayload = extractVmError(session, errHandle);
    errHandle.dispose();
    finishSessionWithError(session, errPayload);
    return;
  }

  // state.type === "pending"
  if (session.pendingCalls.size === 0 && session.bufferedResults.length === 0) {
    finishSessionWithError(session, {
      code: "stalled_promise",
      message:
        "Script is awaiting a Promise that can never settle (no pending tool calls or timers)",
    });
    return;
  }

  // Park and yield active slice back to host
  session.inActiveSlice = false;
  flushConsoleBuffer(session);
  sendToHost({
    type: "yield_slice",
    runId: session.runId,
    pendingCalls: session.pendingCalls.size,
    activeJsMs: session.activeJsMs,
  });
}

function applyBufferedResultsAndDrain(session: ActiveExecutionSession): void {
  if (session.settled) return;
  session.inActiveSlice = true;
  const sliceStart = performance.now();

  const { vm, helpersHandle } = session;
  const queued = session.bufferedResults.splice(0, session.bufferedResults.length);

  for (const item of queued) {
    const deferred = session.pendingCalls.get(item.callSeq);
    if (!deferred) {
      continue;
    }
    session.pendingCalls.delete(item.callSeq);

    if (item.ok && item.resultJson !== undefined) {
      const parseFn = vm.getProp(helpersHandle, "parseToolResult");
      const strHandle = vm.newString(item.resultJson);
      const parsedRes = vm.callFunction(parseFn, vm.undefined, strHandle);
      strHandle.dispose();
      parseFn.dispose();

      if (parsedRes.error) {
        deferred.reject(parsedRes.error);
        parsedRes.error.dispose();
      } else {
        deferred.resolve(parsedRes.value);
        parsedRes.value.dispose();
      }
    } else {
      const errCode = item.error?.code ?? "tool_execution_error";
      const errMsg = item.error?.message ?? "Tool call failed";
      const createErrFn = vm.getProp(helpersHandle, "createToolError");
      const codeHandle = vm.newString(errCode);
      const msgHandle = vm.newString(errMsg);
      const errRes = vm.callFunction(createErrFn, vm.undefined, codeHandle, msgHandle);
      codeHandle.dispose();
      msgHandle.dispose();
      createErrFn.dispose();

      if (errRes.error) {
        deferred.reject(errRes.error);
        errRes.error.dispose();
      } else {
        deferred.reject(errRes.value);
        errRes.value.dispose();
      }
    }
  }

  const drainError = drainMicrotasks(session);
  session.activeJsMs += Math.max(0, performance.now() - sliceStart);

  if (drainError) {
    finishSessionWithError(session, drainError);
    return;
  }

  inspectMainPromiseAfterDrain(session);
}

async function handleExecuteScript(
  msg: ExecuteScriptMessage,
  defaultWasmModule: WebAssembly.Module,
  defaultInterruptBuffer: SharedArrayBuffer,
): Promise<void> {
  if (currentSession && !currentSession.settled) {
    currentSession.dispose();
    currentSession = null;
  }

  const interruptBuffer = msg.interruptBuffer ?? defaultInterruptBuffer;
  const interruptView = new Int32Array(interruptBuffer);
  Atomics.store(interruptView, 0, INT_FLAG_NONE);

  const sliceStart = performance.now();

  // Instantiate a brand-new WebAssembly.Instance & linear memory from the precompiled Module
  const emscriptenModule: NonNullable<Parameters<typeof newVariant>[1]["emscriptenModule"]> & {
    print(): void;
    printErr(): void;
  } = { print: () => {}, printErr: () => {} };
  const variant = newVariant(QuickJSReleaseSyncVariant, {
    wasmModule: defaultWasmModule,
    emscriptenModule,
  });
  const qjs = await newQuickJSWASMModuleFromVariant(variant);
  const runtime = qjs.newRuntime();
  runtime.setMemoryLimit(MAX_HEAP_BYTES);
  runtime.setMaxStackSize(MAX_STACK_BYTES);
  runtime.setInterruptHandler(() => {
    const flag = Atomics.load(interruptView, 0);
    return flag !== INT_FLAG_NONE;
  });

  const vm = runtime.newContext();
  const pendingCalls = new Map<number, QuickJSDeferredPromise>();
  const bufferedResults: ToolResultMessage[] = [];

  let helpersHandle: QuickJSHandle | null = null;
  let mainPromiseHandle: QuickJSHandle | null = null;
  let hostDispatchHandle: QuickJSHandle | null = null;
  let hostConsoleHandle: QuickJSHandle | null = null;

  const session: ActiveExecutionSession = {
    runId: msg.runId,
    runtime,
    vm,
    get helpersHandle() {
      return helpersHandle!;
    },
    get mainPromiseHandle() {
      return mainPromiseHandle!;
    },
    interruptView,
    pendingCalls,
    bufferedResults,
    inActiveSlice: true,
    nextCallSeq: 0,
    activeJsMs: 0,
    consoleChars: 0,
    consoleLines: 0,
    consoleTruncated: false,
    consoleBuffer: [],
    consoleBufferBytes: 0,
    settled: false,
    dispose() {
      for (const deferred of pendingCalls.values()) {
        try {
          deferred.dispose();
        } catch {
          // ignore if already settled
        }
      }
      pendingCalls.clear();
      bufferedResults.length = 0;
      try {
        mainPromiseHandle?.dispose();
        mainPromiseHandle = null;
      } catch {
        // ignore
      }
      try {
        helpersHandle?.dispose();
        helpersHandle = null;
      } catch {
        // ignore
      }
      try {
        hostDispatchHandle?.dispose();
        hostDispatchHandle = null;
      } catch {
        // ignore
      }
      try {
        hostConsoleHandle?.dispose();
        hostConsoleHandle = null;
      } catch {
        // ignore
      }
      try {
        vm.dispose();
      } catch {
        // ignore
      }
      try {
        runtime.dispose();
      } catch {
        // ignore
      }
    },
  };

  currentSession = session;

  try {
    hostDispatchHandle = vm.newFunction("__hostDispatchTool", (toolNameHandle, argsJsonHandle) => {
      const toolName = vm.getString(toolNameHandle);
      const argsJson = vm.getString(argsJsonHandle);
      const callSeq = ++session.nextCallSeq;
      const deferred = vm.newPromise();

      if (callSeq > MAX_TOOL_CALLS) {
        const createErrFn = vm.getProp(helpersHandle!, "createToolError");
        const codeH = vm.newString("tool_limit_exceeded");
        const msgH = vm.newString(`Exceeded maximum of ${MAX_TOOL_CALLS} tool calls per execution`);
        const errRes = vm.callFunction(createErrFn, vm.undefined, codeH, msgH);
        codeH.dispose();
        msgH.dispose();
        createErrFn.dispose();
        if (errRes.error) {
          deferred.reject(errRes.error);
          errRes.error.dispose();
        } else {
          deferred.reject(errRes.value);
          errRes.value.dispose();
        }
        return deferred.handle;
      }

      pendingCalls.set(callSeq, deferred);
      sendToHost({
        type: "tool_call",
        runId: session.runId,
        callSeq,
        toolName,
        argsJson,
      });
      return deferred.handle;
    });

    hostConsoleHandle = vm.newFunction("__hostLogConsole", (levelHandle, textHandle) => {
      const level = vm.getString(levelHandle);
      const text = vm.getString(textHandle);
      appendConsoleLine(session, level, text);
    });

    const preludeEval = vm.evalCode(PRELUDE_SOURCE, "<prelude>");
    if (preludeEval.error) {
      const errMsg = vm.dump(preludeEval.error);
      preludeEval.error.dispose();
      finishSessionWithError(session, {
        code: "sandbox_fault",
        message: `Prelude evaluation failed: ${String(errMsg?.message ?? errMsg)}`,
      });
      return;
    }

    const initFn = preludeEval.value;
    const catalogStrHandle = vm.newString(JSON.stringify(msg.catalog));
    const inputStrHandle = vm.newString(msg.inputJson || "{}");
    const globalsStrHandle = vm.newString(msg.globalsJson || "");
    const maxArgsHandle = vm.newNumber(MAX_TOOL_ARGS_BYTES);
    const maxResHandle = vm.newNumber(MAX_RESULT_BYTES);

    const initRes = vm.callFunction(
      initFn,
      vm.undefined,
      hostDispatchHandle,
      hostConsoleHandle,
      catalogStrHandle,
      inputStrHandle,
      globalsStrHandle,
      maxArgsHandle,
      maxResHandle,
    );

    catalogStrHandle.dispose();
    inputStrHandle.dispose();
    globalsStrHandle.dispose();
    maxArgsHandle.dispose();
    maxResHandle.dispose();
    initFn.dispose();

    if (initRes.error) {
      const errMsg = vm.dump(initRes.error);
      initRes.error.dispose();
      finishSessionWithError(session, {
        code: "sandbox_fault",
        message: `Prelude initialization failed: ${String(errMsg?.message ?? errMsg)}`,
      });
      return;
    }

    helpersHandle = initRes.value;

    // Wrap user script in a strict-mode async IIFE on line 2 so line numbers map with offset 1
    const wrappedCode = `(async function __penguin_codemode_entry__() { "use strict";\n${msg.code}\n})();`;
    const evalRes = vm.evalCode(wrappedCode, "<codemode>");
    if (evalRes.error) {
      session.activeJsMs += Math.max(0, performance.now() - sliceStart);
      const errPayload = extractVmError(session, evalRes.error);
      evalRes.error.dispose();
      finishSessionWithError(session, errPayload);
      return;
    }

    mainPromiseHandle = evalRes.value;

    const drainError = drainMicrotasks(session);
    session.activeJsMs += Math.max(0, performance.now() - sliceStart);

    if (drainError) {
      finishSessionWithError(session, drainError);
      return;
    }

    inspectMainPromiseAfterDrain(session);
  } catch (err) {
    session.activeJsMs += Math.max(0, performance.now() - sliceStart);
    finishSessionWithError(session, {
      code: "sandbox_fault",
      message: err instanceof Error ? err.message : String(err),
    });
  }
}

function bootWorker(): void {
  if (!parentPort) {
    return;
  }
  const data = workerData as Partial<CodemodeWorkerData> | undefined;
  if (
    !data ||
    typeof data.protocolVersion !== "number" ||
    data.protocolVersion !== CODEMODE_PROTOCOL_VERSION
  ) {
    sendToHost({
      type: "protocol_error",
      code: "protocol_version_mismatch",
      message: `Worker protocolVersion mismatch: expected ${CODEMODE_PROTOCOL_VERSION}, got ${String(data?.protocolVersion)}`,
    });
    return;
  }

  const WasmModuleCtor = (
    globalThis as unknown as {
      WebAssembly: { Module: abstract new (...args: never[]) => WebAssembly.Module };
    }
  ).WebAssembly.Module;
  if (
    !(data.wasmModule instanceof WasmModuleCtor) ||
    !(data.interruptBuffer instanceof SharedArrayBuffer)
  ) {
    sendToHost({
      type: "protocol_error",
      code: "sandbox_fault",
      message: "Worker missing compiled WebAssembly.Module or SharedArrayBuffer",
    });
    return;
  }

  const wasmModule = data.wasmModule;
  const defaultInterruptBuffer = data.interruptBuffer;
  const workerId = typeof data.workerId === "number" ? data.workerId : 0;

  parentPort.on("message", (raw: unknown) => {
    const validated = validateHostToWorkerMessage(raw, currentSession?.runId);
    if (!validated.ok) {
      sendToHost({
        type: "protocol_error",
        runId: currentSession?.runId,
        code: "sandbox_fault",
        message: validated.reason,
      });
      return;
    }

    const msg = validated.message;
    switch (msg.type) {
      case "execute_script": {
        void handleExecuteScript(msg, wasmModule, defaultInterruptBuffer);
        break;
      }
      case "tool_result": {
        if (!currentSession || currentSession.settled) return;
        // Buffer tool_result while parked; only settle when resume_slice arrives
        currentSession.bufferedResults.push(msg);
        if (currentSession.inActiveSlice) {
          applyBufferedResultsAndDrain(currentSession);
        }
        break;
      }
      case "resume_slice": {
        if (!currentSession || currentSession.settled) return;
        applyBufferedResultsAndDrain(currentSession);
        break;
      }
      case "cancel_execution": {
        if (!currentSession || currentSession.settled) return;
        finishSessionWithError(
          currentSession,
          msg.reason ?? {
            code: "aborted",
            message: "Script execution was cancelled",
          },
        );
        break;
      }
    }
  });

  sendToHost({
    type: "worker_ready",
    workerId,
    protocolVersion: CODEMODE_PROTOCOL_VERSION,
  });
}

export { WRAPPER_LINE_OFFSET };

bootWorker();
