import { createHash } from "node:crypto";
import { IMAGE_STUDIO_PROMPT_MAX, countImagePromptChars } from "../../workflow/src/image.mjs";
export const IMAGE_MODELS = Object.freeze([
  {
    id: "gpt-image-2",
    label: "GPT Image 2",
    sizes: [
      "1024x1024",
      "1536x864",
      "864x1536",
      "1280x960",
      "960x1280",
      "1536x1024",
      "1024x1536",
      "1680x720",
    ],
    ratios: Object.freeze({
      "1:1": ["1024x1024"],
      "16:9": ["1536x864"],
      "9:16": ["864x1536"],
      "4:3": ["1280x960"],
      "3:4": ["960x1280"],
      "3:2": ["1536x1024"],
      "2:3": ["1024x1536"],
      "21:9": ["1680x720"],
    }),
    maxReferences: 10,
    maxReferenceBytes: 20 * 1024 * 1024,
    sourceUrls: [
      "https://huatianli.cc/docs/",
    ],
  },
]);
const bad = (code) => {
  throw Object.assign(Error(code), { code, status: 422 });
};
export function compileImageRequest(input, resolve = () => null, modelSpecs = IMAGE_MODELS) {
  if (
    !input ||
    typeof input !== "object" ||
    Array.isArray(input) ||
    Object.keys(input).some(
      (k) => !["model", "prompt", "size", "references"].includes(k),
    )
  )
    bad("IMAGE_INPUT_INVALID");
  const model = modelSpecs.find((m) => m.id === input.model);
  if (!model) bad("IMAGE_MODEL_UNSUPPORTED");
  const rawPrompt = input.prompt;
  const prompt = typeof rawPrompt === "string" ? rawPrompt.trim() : null;
  const limit = model.maxPromptChars ?? 4000;
  if (
    typeof prompt !== "string" ||
    !prompt ||
    /[\x00-\x08\x0b\x0e-\x1f]/.test(prompt)
  )
    bad("IMAGE_PROMPT_INVALID");
  if (countImagePromptChars(rawPrompt) > Math.min(limit, IMAGE_STUDIO_PROMPT_MAX))
    bad(model.maxPromptChars ? "IMAGE_PROMPT_TOO_LONG" : "IMAGE_PROMPT_INVALID");
  const size = input.size || model.sizes[0];
  if (!model.sizes.includes(size)) bad("IMAGE_SIZE_UNSUPPORTED");
  const references = input.references || [];
  if (
    !Array.isArray(references) ||
    references.length > model.maxReferences ||
    new Set(references).size !== references.length
  )
    bad("IMAGE_REFERENCE_LIMIT");
  const files = references.map((id) => {
    if (!/^[a-f0-9]{24}$/.test(id)) bad("IMAGE_REFERENCE_MISSING");
    const f = resolve(id);
    if (
      !f ||
      f.kind !== "image" ||
      !["image/png", "image/jpeg", "image/webp"].includes(f.mime)
    )
      bad("IMAGE_REFERENCE_MISSING");
    return f;
  });
  if (files.reduce((n, f) => n + f.bytes, 0) > model.maxReferenceBytes)
    bad("IMAGE_REFERENCES_MAX_20MB");
  const allowed = new Set(files.map((f, i) => "@Image " + (i + 1)));
  const imageTagRe =
    /(?<![\w@])@(image|img|pic|picture|gambar|foto|video|vid|clip|audio|aud|sound|suara)(?:[ \t_-]|#)*(\d+)(?!\w)/gi;
  const imageKindAlias = new Set(["image", "img", "pic", "picture", "gambar", "foto"]);
  if (prompt.includes("[referensi terlepas]") || prompt.includes("[missing-reference:"))
    bad("IMAGE_REFERENCE_TAG_UNBOUND");
  for (const tag of prompt.matchAll(imageTagRe)) {
    const num = Number(tag[2]);
    if (
      !imageKindAlias.has(tag[1].toLowerCase()) ||
      !Number.isInteger(num) ||
      !allowed.has("@Image " + num)
    )
      bad("IMAGE_REFERENCE_TAG_UNBOUND");
  }
  const normalizedPrompt = prompt.replace(imageTagRe, (full, rawKind, rawNum) => {
    const num = Number(rawNum);
    if (!imageKindAlias.has(rawKind.toLowerCase()) || !Number.isInteger(num) || num < 1)
      return full;
    return "@Image " + num;
  });
  const normalized = {
    model: model.id,
    prompt: normalizedPrompt,
    size,
    references: [...references],
  };
  const requestHash = createHash("sha256")
    .update(
      JSON.stringify({
        ...normalized,
        files: files.map((f) => ({ id: f.id, sha256: f.sha256 })),
      }),
    )
    .digest("hex");
  return {
    input: normalized,
    files,
    requestHash,
    endpoint:
      "https://huatianli.cc/v1/images/" +
      (files.length ? "edits" : "generations"),
    mode: files.length ? "reference" : "text_to_image",
    count: 1,
  };
}
export async function imageRequestBody(plan, readAsset) {
  if (!plan.files.length)
    return {
      body: JSON.stringify({
        model: plan.input.model,
        prompt: plan.input.prompt,
        size: plan.input.size,
        n: 1,
        response_format: "b64_json",
      }),
      headers: { "content-type": "application/json" },
    };
  const form = new FormData();
  for (const [key, value] of Object.entries({
    model: plan.input.model,
    prompt: plan.input.prompt,
    n: "1",
    size: plan.input.size,
    response_format: "b64_json",
  }))
    form.append(key, value);
  for (let i = 0; i < plan.files.length; i++) {
    const f = plan.files[i],
      { bytes, asset } = await readAsset(f.id);
    if (asset.sha256 !== f.sha256) bad("IMAGE_REFERENCE_CHANGED");
    form.append(
      "image",
      new Blob([bytes], { type: f.mime }),
      "reference-" +
        (i + 1) +
        { "image/png": ".png", "image/jpeg": ".jpg", "image/webp": ".webp" }[
          f.mime
        ],
    );
  }
  return { body: form, headers: {} };
}
