// The devices every review round covers. A score under 8 on any of them fails the round.
// WebKit can't be downloaded in the cloud sandbox, so "iphone" is Chromium with iPhone
// size, pixel ratio and touch; real Safari is checked on a physical iPhone at each phase gate.
export const DEVICES = [
  { id: "iphone", label: "iPhone 15 (Safari size)", viewport: { width: 393, height: 852 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true,
    userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1" },
  { id: "android", label: "Android phone, 360 px (Chrome)", viewport: { width: 360, height: 780 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true,
    userAgent: "Mozilla/5.0 (Linux; Android 14; SM-A146B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36" },
  { id: "tablet", label: "Tablet, 768 px", viewport: { width: 768, height: 1024 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true },
  { id: "desktop", label: "Desktop, 1440 px", viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1, isMobile: false, hasTouch: false },
];
export const THEMES = ["light", "dark"];
