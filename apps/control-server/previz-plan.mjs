import { createHash } from "node:crypto";
import { profiles } from "../../packages/providers/src/video-routes.mjs";

// Rasio yang didukung renderer lokal.
const renderRatios = ["16:9", "9:16", "4:3", "3:4", "1:1", "21:9", "48:9"];
const models = [...profiles];
export function previzTargets() {
  return models
    .filter(
      (m) =>
        ["hubmodel", "888api"].includes(m.provider) &&
        m.maxDuration >= 1 &&
        m.maxVideos > 0 &&
        m.modes.includes("reference"),
    )
    .map((m) => ({
      id: m.id,
      label: m.label,
      provider: m.provider,
      ratios: m.ratioOptions.filter((r) => renderRatios.includes(r)),
      minSeconds: m.minDuration,
      maxSeconds: m.maxDuration,
      maxVideoReferences: m.maxVideos,
      resolutions: m.resolutions,
      referenceSeconds: ["seedance", "sora"].includes(m.family) ? 15 : null,
    }));
}
const invalid = (code) => Object.assign(new Error(code), { code, status: 422 });
export function planPreviz(input) {
  const {
    story,
    model,
    ratio,
    seconds,
    mode = "auto",
    requirements = "",
    manualClips,
  } = input ?? {};
  if (
    !["auto", "manual"].includes(mode) ||
    typeof requirements !== "string" ||
    requirements.length > 2000
  )
    throw invalid("PREVIZ_OPTIONS");
  if (typeof story !== "string" || !story.trim() || story.length > 24000)
    throw invalid("PREVIZ_STORY");
  const target = previzTargets().find((m) => m.id === model);
  if (!target || !target.ratios.includes(ratio)) throw invalid("PREVIZ_TARGET");
  if (!Number.isSafeInteger(seconds) || seconds < 1 || seconds > 3600)
    throw invalid("PREVIZ_DURATION");
  const max = Math.min(target.maxSeconds, target.referenceSeconds ?? Infinity);
  const count = Math.ceil(seconds / max);
  if (count * target.minSeconds > seconds)
    throw invalid("PREVIZ_DURATION_UNREPRESENTABLE");
  const base = Math.floor(seconds / count),
    extra = seconds % count;
  let durations;
  if (mode === "manual") {
    if (
      !Array.isArray(manualClips) ||
      !manualClips.length ||
      manualClips.length > Math.floor(seconds / target.minSeconds)
    )
      throw invalid("PREVIZ_MANUAL");
    durations = manualClips.map((c) => {
      if (
        !Number.isInteger(c?.seconds) ||
        c.seconds < target.minSeconds ||
        c.seconds > max ||
        typeof (c.direction ?? "") !== "string" ||
        (c.direction ?? "").length > 400
      )
        throw invalid("PREVIZ_MANUAL");
      return c.seconds;
    });
    if (durations.reduce((sum, duration) => sum + duration, 0) !== seconds)
      throw invalid("PREVIZ_MANUAL");
  } else {
    durations = Array.from(
      { length: count },
      (_, i) => base + Number(i < extra),
    );
  }
  const beats = story
    .trim()
    .split(/\n+|(?<=[.!?])\s+(?=[\p{Lu}\p{N}])/u)
    .map((text) => text.trim())
    .filter(Boolean);
  // Keep sentences intact. A long beat shared by adjacent clips is a continuation.
  const weights = beats.map((b) => b.split(/\s+/u).length);
  const total = weights.reduce((sum, w) => sum + w, 0);
  let offset = 0;
  const shots = beats.map((text, i) => {
    const start = offset;
    offset += weights[i];
    return {
      id: "SH" + String(i + 1).padStart(3, "0"),
      text,
      start,
      end: offset,
    };
  });
  let cursor = 0,
    shotIndex = 0;
  const fps = 24;
  const clips = durations.map((duration, index) => {
    const start = cursor;
    cursor += duration;
    while (
      shotIndex < shots.length - 1 &&
      shots[shotIndex].end * seconds <= start * total
    )
      shotIndex++;
    const shotIds = [];
    for (
      let i = shotIndex;
      i < shots.length && shots[i].start * seconds < cursor * total;
      i++
    )
      shotIds.push(shots[i].id);
    return {
      id: "CL" + String(index + 1).padStart(3, "0"),
      order: index + 1,
      direction:
        mode === "manual" ? (manualClips[index].direction ?? "").trim() : "",
      startFrame: start * fps,
      endFrameExclusive: cursor * fps,
      startSeconds: start,
      endSeconds: cursor,
      durationSeconds: duration,
      shotIds,
      continuesPrevious:
        index > 0 && shots[shotIndex].start * seconds < start * total,
      status: "planned",
    };
  });
  return {
    schema: "dramasaku.previz.plan.v1",
    storyHash: createHash("sha256").update(story.trim()).digest("hex"),
    mode,
    requirements: requirements.trim(),
    target,
    ratio,
    fps,
    durationSeconds: seconds,
    shots: shots.map(({ id, text }) => ({ id, text })),
    clips,
  };
}
