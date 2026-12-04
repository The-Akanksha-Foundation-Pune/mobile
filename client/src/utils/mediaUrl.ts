import { Platform } from "react-native";
import { API_BASE_URL } from "../config/constants";

function isNgrokHost(hostname: string): boolean {
  return /\.ngrok(-free)?\.(app|dev|io)$/.test(hostname);
}

/**
 * Web dev only: ngrok's free plan answers browser requests with a "You are about to visit"
 * page, and an <img> can't send the header that skips it. When the web app itself is served
 * over plain http (localhost or a LAN address), load media straight from the backend on that
 * machine instead. EXPO_PUBLIC_WEB_MEDIA_BASE_URL overrides the default <page host>:4000.
 */
function webDevMediaOrigin(): string | null {
  if (!__DEV__ || Platform.OS !== "web" || typeof window === "undefined") return null;
  const override = process.env.EXPO_PUBLIC_WEB_MEDIA_BASE_URL;
  if (override) return override.replace(/\/$/, "");
  const { protocol, hostname } = window.location;
  if (protocol !== "http:") return null; // an https page can't load http images
  return `http://${hostname}:4000`;
}

function bypassNgrokOnWeb(url: string): string {
  try {
    const parsed = new URL(url);
    if (!isNgrokHost(parsed.hostname)) return url;
    const origin = webDevMediaOrigin();
    return origin ? `${origin}${parsed.pathname}${parsed.search}` : url;
  } catch {
    return url;
  }
}

function isLoopbackHost(hostname: string): boolean {
  return hostname === "127.0.0.1" || hostname === "localhost";
}

function isPrivateLanHost(hostname: string): boolean {
  if (!hostname) return false;
  if (isLoopbackHost(hostname)) return true;

  const parts = hostname.split(".").map((part) => Number(part));
  if (parts.length !== 4 || parts.some((n) => Number.isNaN(n))) {
    return false;
  }

  const [a, b] = parts;
  if (a === 10) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  return false;
}

function publicApiOrigin(): string {
  try {
    return new URL(API_BASE_URL).origin;
  } catch {
    return API_BASE_URL.replace(/\/$/, "");
  }
}

/** Rewrite loopback/LAN media URLs so HTTPS web builds load files from the configured API host. */
export function resolveEventMediaUrl(mediaUrl: string): string {
  return bypassNgrokOnWeb(resolveMediaOrigin(mediaUrl));
}

function resolveMediaOrigin(mediaUrl: string): string {
  if (!mediaUrl) {
    return mediaUrl;
  }

  const origin = publicApiOrigin();

  if (mediaUrl.startsWith("/media/")) {
    return `${origin}${mediaUrl}`;
  }

  try {
    const parsed = new URL(mediaUrl);
    if (!isPrivateLanHost(parsed.hostname)) {
      return mediaUrl;
    }
    return `${origin}${parsed.pathname}${parsed.search}`;
  } catch (_error) {
    return mediaUrl;
  }
}
