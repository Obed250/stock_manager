export const SLOW_LOAD_MS = 4500;
export const STALL_LOAD_MS = 12000;

export function deriveConnectionState({
  online = true,
  isLoading = false,
  elapsedMs = 0,
  hasError = false
} = {}) {
  if (!online) return "offline";
  if (hasError) return "error";
  if (isLoading && elapsedMs >= SLOW_LOAD_MS) return "slow";
  if (isLoading) return "syncing";
  return "live";
}

export function getConnectionFeedback(
  status,
  { hasCachedData = false, phase = "sync", stalled = false } = {}
) {
  switch (status) {
    case "offline":
      return {
        status: "offline",
        pillLabel: "Offline",
        pillTone: "offline",
        loaderTitle: "You're Offline",
        loaderMessage:
          "No internet connection detected. Reconnect to load your store data, then tap Retry.",
        bannerTitle: "No internet connection",
        bannerMessage: hasCachedData
          ? "Showing your last saved store data. We'll sync automatically when you're back online."
          : "You're currently offline. Connect to the internet to load and save store data.",
        showRetry: true
      };
    case "slow":
      return {
        status: "slow",
        pillLabel: "Slow",
        pillTone: "slow",
        loaderTitle: stalled ? "Connection Very Slow" : "Taking Longer Than Usual",
        loaderMessage: stalled
          ? "Your internet connection appears very slow or unstable. You can keep waiting or tap Retry."
          : "Still loading your store — your internet connection seems slow right now.",
        bannerTitle: "Slow internet connection",
        bannerMessage: hasCachedData
          ? "Your connection looks slow — still syncing the latest updates in the background."
          : "Loading is taking longer than usual. Your internet connection may be slow.",
        showRetry: true
      };
    case "error":
      return {
        status: "error",
        pillLabel: "Issue",
        pillTone: "offline",
        loaderTitle: "Unable to Connect",
        loaderMessage:
          "We couldn't reach the server right now. Check your internet connection and tap Retry.",
        bannerTitle: "Connection problem",
        bannerMessage:
          "Having trouble syncing with the server. Check your connection or tap Retry.",
        showRetry: true
      };
    case "syncing":
      return {
        status: "syncing",
        pillLabel: "Syncing…",
        pillTone: "syncing",
        loaderTitle: "Stock Manager",
        loaderMessage:
          phase === "auth"
            ? "Restoring your session…"
            : "Syncing your store inventory & ledger…",
        bannerTitle: "",
        bannerMessage: "",
        showRetry: false
      };
    default:
      return {
        status: "live",
        pillLabel: "Live",
        pillTone: "live",
        loaderTitle: "Stock Manager",
        loaderMessage: "Ready",
        bannerTitle: "",
        bannerMessage: "",
        showRetry: false
      };
  }
}
