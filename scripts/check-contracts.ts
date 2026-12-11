import Ajv2020 from "ajv/dist/2020";
import addFormats from "ajv-formats";
import { readFileSync } from "node:fs";
import contractSchema from "../schemas/lab.contract.schema.json";
import valuesSchema from "../schemas/lab.values.schema.json";
import projectSchema from "../schemas/lab.project.schema.json";

const manifest = JSON.parse(readFileSync("lab.contract.json", "utf8")) as unknown;
const ajv = new Ajv2020({ allErrors: true, strict: true });
addFormats(ajv);
const validate = ajv.compile(contractSchema);
ajv.compile(valuesSchema);
ajv.compile(projectSchema);

if (!validate(manifest)) {
  console.error("lab.contract.json does not match schemas/lab.contract.schema.json:");
  for (const error of validate.errors ?? []) console.error(`- ${error.instancePath || "/"} ${error.message ?? "is invalid"}`);
  process.exitCode = 1;
} else {
  const provided = (manifest as { provides: unknown[] }).provides;
  console.log(`lab.contract.json valid (${provided.length} provided capabilities)`);
}
