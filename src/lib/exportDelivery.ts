export type MobilePlatform = "ios" | "android";

export interface InAppBrowser {
  name: string;
  platform: MobilePlatform;
}

export interface DeviceInfo {
  platform: MobilePlatform | null;
  inAppBrowser: InAppBrowser | null;
}

const IN_APP_BROWSERS: readonly { name: string; pattern: RegExp }[] = [
  { name: "Threads", pattern: /Barcelona|Threads/i },
  { name: "Instagram", pattern: /Instagram/i },
  { name: "Messenger", pattern: /FBAN\/Messenger|MessengerForiOS/i },
  { name: "Facebook", pattern: /FBAN|FBAV|FB_IAB/i },
  { name: "TikTok", pattern: /BytedanceWebview|musical_ly|TikTok/i },
  { name: "Snapchat", pattern: /Snapchat/i },
  { name: "LinkedIn", pattern: /LinkedInApp/i },
  { name: "WhatsApp", pattern: /WhatsApp/i },
];

export function detectDeviceInfo(): DeviceInfo {
  if (typeof navigator === "undefined") return { platform: null, inAppBrowser: null };

  const userAgent = navigator.userAgent;
  let platform: MobilePlatform | null = null;
  if (/Android/i.test(userAgent)) {
    platform = "android";
  } else if (/iPhone|iPad|iPod/i.test(userAgent)) {
    platform = "ios";
  } else if (/Macintosh/i.test(userAgent) && navigator.maxTouchPoints > 1) {
    // iPadOS reports a desktop Macintosh user agent but still has touch input.
    platform = "ios";
  }
  if (!platform) return { platform: null, inAppBrowser: null };

  const inAppBrowser = IN_APP_BROWSERS.find(({ pattern }) => pattern.test(userAgent));
  return {
    platform,
    inAppBrowser: inAppBrowser ? { name: inAppBrowser.name, platform } : null,
  };
}

export function browserLabelForPlatform(platform: MobilePlatform): string {
  return platform === "ios" ? "Safari" : "Chrome";
}

export function libraryLabelForPlatform(platform: MobilePlatform): string {
  return platform === "ios" ? "Photos" : "your gallery";
}

export function buildExternalBrowserUrl(url: string, browser: InAppBrowser): string {
  if (browser.platform === "ios") {
    if (browser.name === "Instagram") {
      // Instagram blocks x-safari in its iOS webview; its own extbrowser host hands off to Safari.
      return `instagram://extbrowser/?url=${encodeURIComponent(url)}`;
    }
    if (browser.name === "Threads") {
      return `barcelona://extbrowser/?url=${encodeURIComponent(url)}`;
    }
    return `x-safari-${url}`;
  }

  const parsed = new URL(url);
  const hostAndPath = `${parsed.host}${parsed.pathname}${parsed.search}${parsed.hash}`;
  const scheme = parsed.protocol.replace(":", "");
  return (
    `intent://${hostAndPath}#Intent;scheme=${scheme};package=com.android.chrome;` +
    `S.browser_fallback_url=${encodeURIComponent(url)};end`
  );
}

function canShareFiles(file: File): boolean {
  if (typeof navigator === "undefined") return false;
  const canShare = navigator.canShare;
  const share = navigator.share;
  if (typeof canShare !== "function" || typeof share !== "function") return false;
  try {
    return canShare.call(navigator, { files: [file] });
  } catch {
    return false;
  }
}

export function canShareVideoFile(file: File): boolean {
  return canShareFiles(file);
}

export type ShareVideoOutcome = "shared" | "cancelled" | "unsupported";

export async function shareVideoFile(file: File, title: string): Promise<ShareVideoOutcome> {
  if (!canShareFiles(file)) return "unsupported";

  const share = navigator.share;
  if (typeof share !== "function") return "unsupported";
  try {
    await share.call(navigator, { files: [file], title });
    return "shared";
  } catch (error) {
    if (error instanceof Error && error.name === "AbortError") return "cancelled";
    throw error;
  }
}

export async function copyTextToClipboard(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fall through to the legacy copy path when clipboard permissions are blocked.
  }

  const textarea = document.createElement("textarea");
  textarea.value = text;
  textarea.setAttribute("readonly", "");
  textarea.style.position = "fixed";
  textarea.style.opacity = "0";
  document.body.appendChild(textarea);
  textarea.select();
  try {
    return document.execCommand("copy");
  } catch {
    return false;
  } finally {
    textarea.remove();
  }
}
