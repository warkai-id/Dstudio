# Dramasaku Studio — Video release checkpoint

Verified 2026-12-10. The staging deployment and its release branch point to
`ed2e6e65bef7f153e758fc2fff255718eaef3f20`. The staging service is healthy.
This checkpoint is documentation only and is not a deployment commit.

## Available in Studio Video

| Model | Output | Published app rate | Studio prompt limit |
|---|---|---|---|
| Seedance 720p JM | 720p, 4–30 seconds | CNY 0.33 per second | 15,000 characters |
| HappyWan-720p | 720p, 2–45 seconds | CNY 0.28 per second | 15,000 characters |

Both routes were ready in authenticated staging and showed a price before
generation. Cost confirmation remains required. No new paid job was sent
during the checkpoint review. The previous JM pilot returned an MP4; the
previous 45-second HappyWan pilot failed and was refunded.

Route 3 and Full Reference S are visible in the catalogue but not ready to
generate. HT remains unavailable in the current catalogue. Keep existing route
preferences unchanged. Track pending jobs by their original task ID; never
resubmit automatically when status is unknown.

## Held separately: Studio Image

The existing Image page is available, but it has no active generation model.
Do not bundle the pending Image implementation with the Video deployment.
Resume Image only after its runtime setting is approved and enabled by the
deployment owner, then verify model, price and route on staging.
