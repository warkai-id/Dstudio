import { sizes, framings, angles } from "./index.mjs";
const bad = () => {
  throw Object.assign(Error("IMAGE_DIRECTION_INVALID"), {
    code: "IMAGE_DIRECTION_INVALID",
    status: 422,
  });
};
export function normalizeImageSpec(value = {}) {
  if (
    !value ||
    Array.isArray(value) ||
    typeof value !== "object" ||
    Object.keys(value).some(
      (k) => !["size", "framing", "angle", "references", "grade"].includes(k),
    )
  )
    bad();
  // Daftar grade dihapus (keputusan Mas 2 Des 2026): kunci "grade" dari
  // draf lama tetap diterima tapi diabaikan — tidak masuk spec, tidak ada
  // tidak ada baris grading di prompt terstruktur.
  const spec = {
    size: value.size ?? "Medium",
    framing: value.framing ?? "Single",
    angle: value.angle ?? "Eye level",
    references: value.references ?? [],
  };
  if (
    !sizes.includes(spec.size) ||
    !framings.includes(spec.framing) ||
    !angles.includes(spec.angle) ||
    !Array.isArray(spec.references) ||
    spec.references.length > 10 ||
    spec.references.some(
      (id) => typeof id !== "string" || !/^[a-f0-9]{24}$/.test(id),
    ) ||
    new Set(spec.references).size !== spec.references.length
  )
    bad();
  return { ...spec, references: [...spec.references] };
}
export const IMAGE_STUDIO_PROMPT_MAX = 20000;
export const countImagePromptChars = text => [...text].length;
export function compileImagePrompt(brief, spec, resolve = () => null, options = {}) {
  spec = normalizeImageSpec(spec);
  const { limit = IMAGE_STUDIO_PROMPT_MAX, privateRoute = false } = options;
  const tooLong = () => { throw Object.assign(Error("IMAGE_PROMPT_TOO_LONG"), {
    code: "IMAGE_PROMPT_TOO_LONG", status: 422,
  }); };
  if (typeof brief !== "string" || !brief.trim()) bad();
  if (countImagePromptChars(brief) > limit) {
    if (!privateRoute) bad();
    tooLong();
  }
  const refs = spec.references.map((id, i) => {
    const a = resolve(id);
    if (!a || a.kind !== "image")
      throw Object.assign(Error("IMAGE_REFERENCE_MISSING"), {
        code: "IMAGE_REFERENCE_MISSING",
        status: 422,
      });
    return "@Image " + (i + 1) + (privateRoute ? "" : " = " + a.name);
  });
  const prompt = [
    "STILL IMAGE · " +
      spec.size +
      "; framing " +
      spec.framing +
      "; angle " +
      spec.angle +
      ". Compose a single still frame, not a camera-movement sequence.",
    refs.length
      ? "REFERENCE ORDER: " +
        refs.join("; ") +
        ". Use only attached references for the subjects or details named in the brief. Preserve their approved identity, materials and spatial relationships."
      : "",
    "VISUAL BRIEF: " + brief.trim(),
  ]
    .filter(Boolean)
    .join("\n\n");
  if (countImagePromptChars(prompt) > limit) {
    // Keep the user's complete brief and attached files. Only optional
    // Studio-generated prose yields to the destination's prompt budget.
    if (privateRoute) return brief;
    tooLong();
  }
  return prompt;
}
