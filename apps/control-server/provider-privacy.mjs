/**
 * Provider Privacy Sanitizer for Commercial Multi-User Mode (role === 'user').
 * - Strips ALL upstream provider names (hubmodel, 888api), technical model IDs,
 *   upstream hosts, CNY costs/rates, providerTaskId, resultHost, and submitDiagnostics
 *   from User-facing responses & error codes.
 * - Admin (role === 'admin') continues receiving full technical metadata (with secrets masked).
 */
const USER_ERROR_MAP = Object.freeze({
 HUBMODEL_WALLET_UNVERIFIED: 'MODEL_TEMPORARILY_UNAVAILABLE',
 HUBMODEL_CATALOG_CHECK_REQUIRED: 'MODEL_TEMPORARILY_UNAVAILABLE',
 HUBMODEL_PRICING_CONTRACT_PENDING: 'MODEL_PRICING_UNAVAILABLE',
 HUBMODEL_MEDIA_HOSTS_UNCONFIGURED: 'SERVICE_CONFIGURATION_PENDING',
 HUBMODEL_CONTRACT_UNVERIFIED: 'MODEL_TEMPORARILY_UNAVAILABLE',
 API888_BUDGET_REQUIRED: 'BUDGET_INSUFFICIENT',
 API888_MEDIA_HOSTS_UNCONFIGURED: 'SERVICE_CONFIGURATION_PENDING',
 PILOT_BUDGET_REQUIRED: 'BUDGET_INSUFFICIENT',
 PILOT_NOT_ARMED: 'MODEL_TEMPORARILY_UNAVAILABLE',
 PILOT_PREVIOUS_RECEIPT_PENDING: 'SERVICE_BUSY_RETRY_LATER',
 VIDEO_NO_ACTIVE_KEY: 'MODEL_TEMPORARILY_UNAVAILABLE',
 VIDEO_CATALOG_CHECK_REQUIRED: 'MODEL_TEMPORARILY_UNAVAILABLE',
 VIDEO_ROUTE_DISABLED: 'MODEL_TEMPORARILY_UNAVAILABLE',
 VIDEO_PROVIDER_FAILED: 'GENERATION_FAILED',
 VIDEO_NOT_CREATED: 'GENERATION_NOT_CREATED',
 IMAGE_PROVIDER_REJECTED: 'GENERATION_REJECTED',
 IMAGE_BUDGET_REQUIRED: 'BUDGET_INSUFFICIENT',
 IMAGE_ACCOUNT_RATE_UNVERIFIED: 'MODEL_TEMPORARILY_UNAVAILABLE',
 STAGING_PAID_DISABLED: 'SERVICE_UNAVAILABLE',
});

export function sanitizeErrorCodeForUser(code) {
 if (typeof code !== 'string' || !code) return 'REQUEST_FAILED';
 if (USER_ERROR_MAP[code]) return USER_ERROR_MAP[code];
 if (/hubmodel|888api|huatianli|pilot|cny|yuan/i.test(code)) return 'SERVICE_UNAVAILABLE';
 return code;
}

export function sanitizeVideoCatalogForUser(catalog, core) {
 const models = (catalog?.models || []).map((m) => {
  const pub = core.ensurePublicModel({ studio: 'video', provider: m.provider || 'hubmodel', technicalModelId: m.id });
  return {
   id: pub.publicId,
   publicId: pub.publicId,
   label: pub.publicLabel,
   modes: m.modes,
   minDuration: m.minDuration,
   maxDuration: m.maxDuration,
   durationStep: m.durationStep ?? 1,
   resolutions: m.resolutions,
   ratioOptions: m.ratioOptions,
   maxImages: m.maxImages,
   maxVideos: m.maxVideos,
   maxAudios: m.maxAudios,
   maxTotalReferences: m.maxTotalReferences ?? null,
   minReferenceClipSeconds: m.minReferenceClipSeconds ?? null,
   maxReferenceClipSeconds: m.maxReferenceClipSeconds ?? null,
   maxReferenceVideoTotalSeconds: m.maxReferenceVideoTotalSeconds ?? null,
   maxReferenceAudioTotalSeconds: m.maxReferenceAudioTotalSeconds ?? null,
   maxReferenceMediaCombinedSeconds: m.maxReferenceMediaCombinedSeconds ?? null,
   audioRequiresImage: Boolean(m.audioRequiresImage),
   frameOnly: Boolean(m.frameOnly),
   minDurationWithMediaOrManyImages: m.minDurationWithMediaOrManyImages ?? null,
   referenceAudioFormats: m.referenceAudioFormats ?? ['audio/mpeg'],
   promptMaxChars: m.promptMaxChars ?? 15000,
   ...(m.estimatePerSecondIdr != null ? { estimatePerSecondIdr: m.estimatePerSecondIdr } : {}),
   ...(m.estimatePerSecondIdrExact != null ? { estimatePerSecondIdrExact: m.estimatePerSecondIdrExact } : {}),
   ...(m.estimatePerSecondIdrByResolution ? { estimatePerSecondIdrByResolution: m.estimatePerSecondIdrByResolution } : {}),
   ...(m.estimatePerSecondIdrExactByResolution ? { estimatePerSecondIdrExactByResolution: m.estimatePerSecondIdrExactByResolution } : {}),
   ...(m.estimateFlatIdr != null ? { estimateFlatIdr: m.estimateFlatIdr } : {}),
   includesReferenceVideoDurationInCost: m.id === 'HappyWan-720p',
  };
 });
 return {
  modes: catalog?.modes || [],
  aspectRatioPresets: catalog?.aspectRatioPresets || [],
  models,
 };
}

export function sanitizeVideoJobForUser(job, core) {
 const pub = core.ensurePublicModel({ studio: 'video', provider: job.provider || 'hubmodel', technicalModelId: job.model });
 return {
  id: job.id,
  model: pub.publicId,
  modelLabel: pub.publicLabel,
  mode: job.mode || null,
  status: job.status,
  stageLabel: job.stageLabel || job.status,
  progress: job.progress ?? null,
  downloadActive: Boolean(job.downloadActive),
  inputSummary: job.inputSummary || null,
  mediaDuration: job.mediaDuration ?? null,
  assetId: job.assetId || null,
  errorCode: job.errorCode ? sanitizeErrorCodeForUser(job.errorCode) : null,
  createdAt: job.createdAt,
  updatedAt: job.updatedAt,
  expiresAt: job.expiresAt || null,
 };
}

export function sanitizeVideoStatusForUser(state, core) {
 const mapModelId = (techId, providerHint = null) => {
  const resolved = core.resolveModelInput('video', techId);
  if (resolved?.publicId) return resolved.publicId;
  return core.ensurePublicModel({ studio: 'video', provider: providerHint || 'hubmodel', technicalModelId: techId }).publicId;
 };

 const availableModels = [];
 const catalogModels = [];
 const blockReasonByModel = {};
 const budgetByModel = {};

 for (const [prov, ids] of Object.entries(state.catalogModelsByProvider || {})) {
  for (const techId of ids || []) {
   const pubId = mapModelId(techId, prov);
   if (!catalogModels.includes(pubId)) catalogModels.push(pubId);
   const isAvail = (state.availableModels || []).includes(techId);
   if (isAvail && !availableModels.includes(pubId)) availableModels.push(pubId);
   const rawReason = state.paidBlockReasonByProvider?.[prov] ?? null;
   blockReasonByModel[pubId] = rawReason ? sanitizeErrorCodeForUser(rawReason) : null;
   const provBudget = state.budgetByProvider?.[prov];
   budgetByModel[pubId] = {
    configured: Boolean(provBudget?.configured),
    availableIdr: provBudget?.remainingIdr ?? 0,
   };
  }
 }

 return {
  enabled: Boolean(state.enabled),
  configured: Boolean(state.configured),
  occupied: state.occupied ?? 0,
  maxOpenJobs: state.maxOpenJobs ?? 8,
  availableModels,
  catalogModels,
  blockReasonByModel,
  budgetByModel,
  paidBlockReason: state.paidBlockReason ? sanitizeErrorCodeForUser(state.paidBlockReason) : null,
  jobs: (state.jobs || []).map((j) => sanitizeVideoJobForUser(j, core)),
 };
}

export function sanitizeImageStatusForUser(status, core) {
 const idrPerCny = Number(status?.idrPerCny) || 2742;
 const specs = (status?.modelSpecs || []).map((m) => {
  const pub = core.ensurePublicModel({ studio: 'image', provider: 'image_private', technicalModelId: m.id });
  const tariffIdr = m.tariff
   ? Object.fromEntries(Object.entries(m.tariff).map(([sz, microsList]) => [
    sz,
    microsList.map((micros) => Math.round((micros * idrPerCny) / 1e6)),
   ]))
   : null;
  return {
   id: pub.publicId,
   publicId: pub.publicId,
   label: pub.publicLabel,
   ratios: m.ratios,
   sizes: m.sizes,
   maxReferences: m.maxReferences,
   maxReferenceBytes: m.maxReferenceBytes,
   maxSingleReferenceBytes: m.maxSingleReferenceBytes,
   maxPromptChars: m.maxPromptChars,
   ...(tariffIdr ? { tariffIdr } : {}),
  };
 });
 const priceCards = specs.map((s) => {
  const allPrices = s.tariffIdr ? Object.values(s.tariffIdr).flat() : [];
  return {
   id: s.id,
   idr: allPrices.length ? Math.min(...allPrices) : null,
   from: true,
  };
 });
 return {
  liveAvailable: Boolean(status?.liveAvailable),
  configured: Boolean(status?.configured),
  paidCalls: Boolean(status?.paidCalls),
  models: specs.map((s) => s.id),
  modelSpecs: specs,
  catalogPriceCards: priceCards,
  reason: status?.reason ? sanitizeErrorCodeForUser(status.reason) : '',
 };
}

export function sanitizeImageJobForUser(job, core) {
 const pub = job.model ? core.ensurePublicModel({ studio: 'image', provider: 'image_private', technicalModelId: job.model }) : null;
 return {
  id: job.id,
  state: job.state,
  assetId: job.assetId || null,
  model: pub ? pub.publicId : null,
  modelLabel: pub ? pub.publicLabel : null,
  errorCode: job.errorCode ? sanitizeErrorCodeForUser(job.errorCode) : null,
  updatedAt: job.updatedAt,
 };
}

export function sanitizeVideoPreviewForUser(preview, core) {
 const pub = core.ensurePublicModel({ studio: 'video', provider: preview.provider || 'hubmodel', technicalModelId: preview.model });
 return {
  quoteId: preview.quoteId,
  model: pub.publicId,
  modelLabel: pub.publicLabel,
  mode: preview.mode,
  requestHash: preview.requestHash,
  rateVersion: preview.rateVersion,
  amountIdr: preview.estimate ?? preview.quote ?? null,
  quote: preview.estimate ?? preview.quote ?? null,
  estimate: preview.estimate ?? preview.quote ?? null,
  referenceVideoSeconds: preview.referenceVideoSeconds ?? 0,
  budgetSufficient: Boolean(preview.budgetSufficient),
  expiresAt: preview.expiresAt,
 };
}

export function sanitizeImageQuoteForUser(quote, core, technicalModelId) {
 const pub = core.ensurePublicModel({ studio: 'image', provider: 'image_private', technicalModelId });
 return {
  quoteId: quote.quoteId,
  model: pub.publicId,
  modelLabel: pub.publicLabel,
  requestHash: quote.requestHash,
  rateVersion: quote.rateVersion,
  amountIdr: quote.idr,
  idr: quote.idr,
  budgetSufficient: Boolean(quote.budgetSufficient),
  expiresAt: quote.expiresAt,
 };
}
