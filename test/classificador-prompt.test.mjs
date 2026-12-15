import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { CLASSIFICADOR_INSTRUCTIONS, CLASSIFICADOR_VECTOR_STORE, CLASSIFICADOR_MODEL, EXTRACTION_MODEL, classificationSettings } from "../app/lib/classificador-prompt.ts";

test("as duas modalidades usam instruções v1 e pesquisa normativa obrigatória", () => {
  const settings = classificationSettings();
  assert.equal(settings.model, CLASSIFICADOR_MODEL);
  assert.equal(settings.tool_choice, "required");
  assert.deepEqual(settings.tools, [{type:"file_search",vector_store_ids:[CLASSIFICADOR_VECTOR_STORE],max_num_results:20}]);
  assert.ok(!("prompt" in settings));
  assert.match(CLASSIFICADOR_INSTRUCTIONS, /HIERARQUIA DAS FONTES/);
  assert.match(CLASSIFICADOR_INSTRUCTIONS, /Fontes efetivamente consultadas/);
  for (const path of ["app/api/classificar/route.ts","app/api/lote/classificar/route.ts"]) {
    const source = readFileSync(new URL("../"+path,import.meta.url),"utf8");
    assert.match(source,/\.\.\.classificationSettings\(\)/);
    assert.match(source,/content: CLASSIFICADOR_INSTRUCTIONS \+/);
    assert.doesNotMatch(source,/prompt:\s*\{\s*id:/);
    assert.match(source,/json_schema/);
  }
});
test("as chamadas auxiliares não usam o modelo desativado", () => {
  assert.equal(EXTRACTION_MODEL,"gpt-6.1-terra");
  for (const path of ["app/api/classificar/route.ts","app/api/catalogo/preparar/route.ts"]) {
    const source = readFileSync(new URL("../"+path,import.meta.url),"utf8");
    assert.match(source,/model: EXTRACTION_MODEL/);
    assert.doesNotMatch(source,/gpt-5-mini/);
  }
});
