// packages/protocol/schemas から TypeScript の型と受信検証コードを生成する。
//
//   npm run generate --workspace @machikane26/ts-contracts   … src/generated を書き換える
//   npm run check    --workspace @machikane26/ts-contracts   … 生成物が Schema と一致しているかだけ確かめる
//
// Schema は「Envelope 1つ + type ごとの if/then で payload を切り替える」形なので、
// 汎用の型生成ツールでは type と payload の対応が失われる。ここでは
//   1. 各 Schema の $defs を TypeScript 型に変換し、
//   2. allOf の if/then から「message type → payload 型」の対応表を作り、
//   3. 受信検証は Ajv の standalone 出力（実行時に eval しない検証関数）にする。

import { readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const Ajv2020 = require("ajv/dist/2020").default;
const standaloneCode = require("ajv/dist/standalone").default;

const here = dirname(fileURLToPath(import.meta.url));
const schemaDir = resolve(here, "../../protocol/schemas");
const outDir = resolve(here, "../src/generated");
const checkOnly = process.argv.includes("--check");

const ENTRY_FILE = "websocket-message";

const load = (name) =>
  JSON.parse(readFileSync(join(schemaDir, `${name}.schema.json`), "utf8"));

const entry = load(ENTRY_FILE);
const FEATURE_FILES = entry.oneOf.map(({ $ref }) => {
  const match = /^\.\/([a-z-]+)\.schema\.json$/.exec($ref);
  if (!match) throw new Error(`未対応のSchema入口: ${$ref}`);
  return match[1];
});
const schemas = Object.fromEntries(
  ["common", ...FEATURE_FILES, ENTRY_FILE].map((name) => [name, load(name)]),
);

// ---------- 型名の決定 ----------

const pascal = (text) =>
  text
    .split(/[^A-Za-z0-9]+/)
    .filter(Boolean)
    .map((part) => part[0].toUpperCase() + part.slice(1))
    .join("");

/** "<file>#<def>" → 型名。別ファイルで同名の def は、ファイル名を前に付けて区別する。 */
const typeNames = new Map();
{
  const counts = new Map();
  for (const [file, schema] of Object.entries(schemas)) {
    for (const def of Object.keys(schema.$defs ?? {})) {
      counts.set(def, (counts.get(def) ?? 0) + 1);
    }
  }
  for (const [file, schema] of Object.entries(schemas)) {
    for (const def of Object.keys(schema.$defs ?? {})) {
      // 各機能 Schema の messageType は、下で全 message type の union にまとめる
      if (def === "messageType") continue;
      const clash = counts.get(def) > 1 && file !== "common";
      typeNames.set(`${file}#${def}`, pascal(clash ? `${file}-${def}` : def));
    }
  }
}

function resolveRef(ref, currentFile) {
  const match = /^(?:\.\/([a-z-]+)\.schema\.json)?#\/\$defs\/(\w+)$/.exec(ref);
  if (!match) throw new Error(`未対応の $ref: ${ref}（${currentFile}）`);
  const file = match[1] ?? currentFile;
  const name = typeNames.get(`${file}#${match[2]}`);
  if (!name) throw new Error(`$ref の参照先がない: ${ref}（${currentFile}）`);
  return name;
}

// ---------- Schema → TypeScript ----------

const literal = (value) => JSON.stringify(value);

function toTs(node, file, indent = "") {
  if (node === true || node === undefined) return "unknown";
  if (node === false) return "never";
  if (node.$ref) return resolveRef(node.$ref, file);
  if ("const" in node) return literal(node.const);
  if (node.enum) return node.enum.map(literal).join(" | ");
  if (node.oneOf || node.anyOf || node.allOf) {
    const { oneOf, anyOf, allOf, ...base } = node;
    const parts = [];
    // Composition also constrains sibling properties, e.g. an object with at least one setting.
    if (base.type || base.properties || base.required) parts.push(toTs(base, file, indent));
    if (oneOf || anyOf) {
      const alternatives = (oneOf ?? anyOf).map((child) => toTs(child, file, indent));
      parts.push([...new Set(alternatives)].join(" | "));
    }
    if (allOf) parts.push(...allOf.map((child) => toTs(child, file, indent)));
    return parts.length === 1 ? parts[0] : parts.map((part) => `(${part})`).join(" & ");
  }

  const types = Array.isArray(node.type) ? node.type : [node.type ?? (node.properties || node.required ? "object" : undefined)];
  return types
    .map((type) => {
      switch (type) {
        case "string":
          return "string";
        case "integer":
        case "number":
          return "number";
        case "boolean":
          return "boolean";
        case "null":
          return "null";
        case "array":
          return `Array<${toTs(node.items, file, indent)}>`;
        case "object":
          return objectToTs(node, file, indent);
        default:
          throw new Error(`未対応の type: ${JSON.stringify(node)}（${file}）`);
      }
    })
    .join(" | ");
}

function objectToTs(node, file, indent) {
  const properties = Object.entries({
    ...Object.fromEntries((node.required ?? []).map((key) => [key, true])),
    ...node.properties,
  });
  if (properties.length === 0) {
    return node.additionalProperties === false || node.maxProperties === 0
      ? "Record<string, never>"
      : "Record<string, unknown>";
  }
  const required = new Set(node.required ?? []);
  const inner = `${indent}  `;
  const lines = properties.map(([key, child]) => {
    const doc = child.description ? `${inner}/** ${child.description} */\n` : "";
    const optional = required.has(key) ? "" : "?";
    return `${doc}${inner}${key}${optional}: ${toTs(child, file, inner)};`;
  });
  return `{\n${lines.join("\n")}\n${indent}}`;
}

// ---------- message type → payload 型 ----------

/** allOf の if/then から、type ごとの payload 型を集める */
function collectMessages(file) {
  const schema = schemas[file];
  const all = schema.$defs.messageType.enum;
  const payloadOf = new Map();
  for (const rule of schema.allOf ?? []) {
    const cond = rule.if?.properties?.type;
    const payload = rule.then?.properties?.payload;
    if (!cond || !payload) continue;
    const typesInRule = cond.const !== undefined ? [cond.const] : cond.enum;
    for (const type of typesInRule) {
      if (payloadOf.has(type)) {
        throw new Error(`${type} の payload が複数定義されている（${file}）`);
      }
      payloadOf.set(type, toTs(payload, file));
    }
  }
  for (const type of all) {
    if (!payloadOf.has(type)) {
      throw new Error(`${type} の payload 定義が見つからない（${file}）`);
    }
  }
  return all.map((type) => ({ type, payload: payloadOf.get(type) }));
}

// ---------- 出力 ----------

const HEADER = `// このファイルは自動生成。直接編集しない。
// 元: packages/protocol/schemas/*.schema.json
// 再生成: npm run generate --workspace @machikane26/ts-contracts
`;

function buildTypes() {
  const out = [HEADER, "/* eslint-disable */", ""];

  for (const [file, schema] of Object.entries(schemas)) {
    const defs = Object.entries(schema.$defs ?? {}).filter(([def]) => def !== "messageType");
    if (defs.length === 0) continue;
    out.push(`// ---------- ${file}.schema.json ----------`, "");
    for (const [def, node] of defs) {
      if (node.description) out.push(`/** ${node.description} */`);
      out.push(`export type ${typeNames.get(`${file}#${def}`)} = ${toTs(node, file)};`, "");
    }
  }

  const messages = FEATURE_FILES.flatMap(collectMessages);
  const protocolVersion = schemas.connection.properties.protocolVersion.const;

  out.push("// ---------- message type と payload の対応 ----------", "");
  out.push(`export const PROTOCOL_VERSION = ${literal(protocolVersion)};`, "");
  out.push(
    `export const MESSAGE_TYPES = [\n${messages.map((m) => `  ${literal(m.type)},`).join("\n")}\n] as const;`,
    "",
  );
  out.push("export type MessageType = (typeof MESSAGE_TYPES)[number];", "");
  out.push("export interface PayloadByType {");
  for (const message of messages) {
    out.push(`  ${message.type}: ${message.payload.replace(/\n/g, "\n  ")};`);
  }
  out.push("}", "");
  return out.join("\n");
}

function buildValidator() {
  const ajv = new Ajv2020({
    strict: true,
    // if/then の中で「この field を持たないこと」を not.required で表しているため
    strictRequired: false,
    allErrors: false,
    code: { source: true, esm: true },
  });
  // Generator/routing metadata annotates schemas without changing wire validation.
  ajv.addKeyword({ keyword: "x-transport", schemaType: "string", valid: true });
  ajv.addKeyword({ keyword: "x-client-message-types", schemaType: "array", valid: true });
  // standalone 出力に埋め込めるよう、format は正規表現で定義する（ajv-formats は実行時 require が残る）
  ajv.addFormat("uuid", /^(?:urn:uuid:)?[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i);
  ajv.addFormat(
    "date-time",
    /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/i,
  );
  for (const [name, schema] of Object.entries(schemas)) {
    if (name !== ENTRY_FILE) ajv.addSchema(schema);
  }
  const validate = ajv.compile(schemas[ENTRY_FILE]);
  const code = standaloneCode(ajv, validate).replace(
    'require("ajv/dist/runtime/ucs2length").default',
    // minLength / maxLength 用。ajv の補助モジュールと同じくコードポイント数を数える
    "(text) => Array.from(text).length",
  );
  if (/require\(/.test(code)) {
    throw new Error("検証コードに実行時の require が残っている。ブラウザで動かないので生成を見直すこと。");
  }
  return `${HEADER}/* eslint-disable */\n// @ts-nocheck\n${code}\n`;
}

const outputs = {
  "types.ts": buildTypes(),
  "validate-message.js": buildValidator(),
  "validate-message.d.ts": `${HEADER}
export interface ValidationError {
  instancePath: string;
  schemaPath: string;
  keyword: string;
  message?: string;
}

/** websocket-message.schema.json による検証。失敗時は validate.errors に理由が入る。 */
declare const validate: ((data: unknown) => boolean) & {
  errors?: ValidationError[] | null;
};
export default validate;
`,
};

let stale = [];
if (!checkOnly) mkdirSync(outDir, { recursive: true });
for (const [name, content] of Object.entries(outputs)) {
  const path = join(outDir, name);
  if (checkOnly) {
    // Windows で checkout すると改行が CRLF になるので、比較は LF にそろえてから行う
    const current = existsSync(path)
      ? readFileSync(path, "utf8").replace(/\r\n/g, "\n")
      : null;
    if (current !== content) stale.push(name);
  } else {
    writeFileSync(path, content);
  }
}

if (checkOnly && stale.length > 0) {
  console.error(
    `生成物が Schema と一致しません: ${stale.join(", ")}\nnpm run generate --workspace @machikane26/ts-contracts を実行してください。`,
  );
  process.exit(1);
}
console.log(checkOnly ? "生成物は最新です。" : `生成しました: ${Object.keys(outputs).join(", ")}`);
