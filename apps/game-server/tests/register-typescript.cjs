// The Node 22 test runner loads TS modules in memory; tsc separately checks their types.
const fs = require("node:fs");
const ts = require("typescript");

require.extensions[".ts"] = (module, filename) => {
	const { outputText } = ts.transpileModule(fs.readFileSync(filename, "utf8"), {
		fileName: filename,
		compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
	});
	module._compile(outputText, filename);
};
