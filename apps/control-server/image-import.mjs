/** Local raster decoding only. No provider, remote URL, shell or arbitrary decoder input. */
import { mkdtemp, writeFile, readFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
const exec = promisify(execFile),
  bad = (code) => Object.assign(Error(code), { code, status: 422 });
export async function importImage(bytes, name, { execImpl = exec, normalizeWebp = false } = {}) {
  if (
    !Buffer.isBuffer(bytes) ||
    bytes.length < 12 ||
    bytes.length > 20 * 1024 * 1024
  )
    throw bad("IMAGE_IMPORT_MAX_20MB");
  const png = bytes
      .subarray(0, 8)
      .equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])),
    jpg = bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255,
    webp =
      bytes.toString("ascii", 0, 4) === "RIFF" &&
      bytes.toString("ascii", 8, 12) === "WEBP";
  const gif = /^GIF8[79]a/.test(bytes.toString("ascii", 0, 6)),
    bmp = bytes.toString("ascii", 0, 2) === "BM",
    tiff = ["49492a00", "4d4d002a", "49492b00", "4d4d002b"].includes(
      bytes.subarray(0, 4).toString("hex"),
    );
  const brands =
    bytes.toString("ascii", 4, 8) === "ftyp" &&
    /avif|avis|heic|heix|hevc|hevx|mif1|msf1/.test(
      bytes.toString("ascii", 8, Math.min(bytes.length, 48)),
    );
  if (!png && !jpg && !webp && !gif && !bmp && !tiff && !brands)
    throw bad("IMAGE_FORMAT_UNSUPPORTED");
  const folder = await mkdtemp(join(tmpdir(), "dramasaku-image-"));
  try {
    const source = join(folder, "input.bin");
    await writeFile(source, bytes, { mode: 0o600 });
    const { stdout } = await execImpl(
      "ffprobe",
      [
        "-v",
        "error",
        "-protocol_whitelist",
        "file,pipe",
        "-show_streams",
        "-of",
        "json",
        source,
      ],
      { timeout: 12000, maxBuffer: 200000 },
    );
    const stream = JSON.parse(stdout).streams?.find(
      (s) => s.codec_type === "video",
    );
    if (
      !stream ||
      !(stream.width > 0 && stream.height > 0) ||
      stream.width * stream.height > 40_000_000
    )
      throw bad("IMAGE_DIMENSIONS_INVALID");
    if ((png || jpg || (webp && !normalizeWebp)) && bytes.length <= 10 * 1024 * 1024)
      return { bytes, name, converted: false };
    const output = join(folder, "reference.png");
    await execImpl(
      "ffmpeg",
      [
        "-v",
        "error",
        "-nostdin",
        "-y",
        "-protocol_whitelist",
        "file,pipe",
        "-i",
        source,
        "-map",
        "0:v:0",
        "-frames:v",
        "1",
        "-threads",
        "1",
        output,
      ],
      { timeout: 20000, maxBuffer: 200000 },
    );
    const result = await readFile(output);
    if (result.length > 10 * 1024 * 1024)
      throw bad("IMAGE_NORMALIZED_MAX_10MB");
    return {
      bytes: result,
      name: name.replace(/\.[^.]+$/, "").slice(0, 110) + ".png",
      converted: true,
    };
  } catch (e) {
    if (e.status) throw e;
    throw bad("IMAGE_DECODE_FAILED_CHECK_FFMPEG");
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
}
