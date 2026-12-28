/**
 * The game's own Cloud Functions codebase ("game" in firebase.json): trading, ground drops and the home page's live badge
 * and videos. Kept apart from
 * functions/ (site: contact, payments) so a deploy here never needs that codebase's payment secrets.
 */
export { tradeApi, groundSweep } from "./trade.js";
export { channelApi } from "./channel.js";
