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
