export const MATH_VERSION = "0.1.0";

export { erfc, normCdf, normInv, normPdf } from "./normal.js";
export { bvnCdf } from "./bvn.js";
export {
  boundedCeilings,
  callCeiling,
  computeAlpha,
  computeGreeks,
  impliedAlpha,
  priceCall,
  priceOption,
  pricePut,
  putCeiling,
} from "./pricing.js";
export type { BoundedCeilings, BvnGreeks, OptionSide } from "./pricing.js";
export {
  computeBvnJumpRiskPremium,
  computeEndpointPoolReserve,
  computeFundingTrilemmaCurve,
  computeGaussianSkewMark,
  computeLiquidationPrice,
  computeMaxLeverage,
  DEFAULT_BASE_MAX_LEVERAGE,
  DEFAULT_CUTOFF_SECS,
  DEFAULT_FUNDING_K_BPS_HR,
  DEFAULT_JUMP_HORIZON_SECS,
  DEFAULT_MAINT_MARGIN_RATE,
  DEFAULT_MAX_FUNDING_BPS_HR,
  DEFAULT_RAMP_SECS,
  DEFAULT_SKEW_KAPPA_Z,
  perpUnleveredUnitCost,
} from "./perps.js";
export type {
  FundingTrilemmaPoint,
  GaussianSkewMarkQuote,
  MaxLeverageBreakdown,
  PerpSide,
} from "./perps.js";
