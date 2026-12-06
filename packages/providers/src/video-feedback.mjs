export function feedbackCode(data, status) {
  const err =
    data?.data?.data?.error ?? data?.data?.error ?? data?.error ?? data;
  const hint = [
    err?.code,
    err?.message,
    err?.detail,
    data?.fail_reason,
    data?.failure_reason,
    data?.data?.fail_reason,
    typeof err === "string" ? err : "",
  ].join(" ");
  if (/content.?policy|moderation|内容审核|违规/i.test(hint))
    return "VIDEO_CONTENT_POLICY";
  if (
    /(reference|素材|参考).*(unreachable|fetch failed|下载失败|无法访问)/i.test(
      hint,
    )
  )
    return "VIDEO_REFERENCE_UNAVAILABLE";
  if (/balance|insufficient.credit|余额不足/i.test(hint) || status === 402)
    return "VIDEO_BALANCE";
  if (
    /(audio|音频).*(duration|length|exceed|limit|30|时长|超长|超过)/i.test(hint) ||
    (/(duration|length|时长)/i.test(hint) && /(audio|音频)/i.test(hint))
  )
    return "VIDEO_REFERENCE_AUDIO_DURATION";
  if (
    /reference[ _-]*(image|picture)|参考[图片图像]+|参考素材.{0,8}(图片|图像)/i.test(hint) &&
    /dimension|width|height|pixel|aspect.?ratio|宽高|像素|分辨率|尺寸/i.test(hint)
  )
    return "VIDEO_REFERENCE_IMAGE_DIMENSIONS";
  if (/duration|时长/i.test(hint) && /reference|参考/i.test(hint))
    return "VIDEO_REFERENCE_DURATION";
  if (
    /(render|generation|task|job|model|provider|生成|渲染|任务).*(timeout|timed.?out|deadline|超时)/i.test(
      hint,
    ) ||
    /(timeout|timed.?out|超时)/i.test(hint)
  )
    return "VIDEO_PROVIDER_RENDER_TIMEOUT";
  if (status === 401 || status === 403) return "VIDEO_ACCESS";
  if (status === 429) return "VIDEO_RATE_LIMIT";
  if (
    /(prompt|提示词).*(too.?long|length|limit|exceed|8000|超过|过长|长度)/i.test(
      hint,
    ) ||
    /(exceed|limit|max).*(8000|prompt|提示词)/i.test(hint)
  )
    return "VIDEO_PROMPT_TOO_LONG";
  if (
    /invalid.?parameter|invalid.request|参数/i.test(hint) ||
    status === 400 ||
    status === 422
  )
    return "VIDEO_INVALID_PARAMETER";
  return "VIDEO_PROVIDER_FAILED";
}
export function providerProgress(value) {
  if (
    typeof value !== "number" &&
    !(typeof value === "string" && /^\d{1,3}(?:\.\d+)?%?$/.test(value))
  )
    return null;
  const n = Number(String(value).replace("%", ""));
  return Number.isFinite(n) && n >= 0 && n <= 100 ? Math.round(n) : null;
}

export function retryDelay(headers) {
  const v = headers?.get("retry-after");
  if (!v) return 0;
  const ms = /^\d+$/.test(v) ? Number(v) * 1000 : Date.parse(v) - Date.now();
  return Number.isFinite(ms) ? Math.max(0, ms) : 0;
}
