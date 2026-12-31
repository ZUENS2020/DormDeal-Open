export type NavChrome = {
  statusBarHeight: number;
  headerHeight: number;
  navPadRight: number;
  navBarHeight: number;
};

export type NavWindowInfo = {
  statusBarHeight?: number;
  windowWidth?: number;
};

export type NavMenuButton = {
  top?: number;
  height?: number;
  left?: number;
  width?: number;
};

const FALLBACK: NavChrome = {
  statusBarHeight: 20,
  headerHeight: 32,
  navPadRight: 96,
  navBarHeight: 52,
};

export function measureNavChrome(windowInfo: NavWindowInfo, menu: NavMenuButton | null): NavChrome {
  const statusBarHeight = windowInfo.statusBarHeight || FALLBACK.statusBarHeight;
  const windowWidth = windowInfo.windowWidth || 375;
  if (!menu || !menu.height || !menu.top) return { ...FALLBACK, statusBarHeight, navBarHeight: statusBarHeight + FALLBACK.headerHeight };
  const gap = Math.max(menu.top - statusBarHeight, 4);
  const headerHeight = menu.height + gap * 2;
  const navPadRight = Math.max(windowWidth - (menu.left || windowWidth) + gap, 88);
  return {
    statusBarHeight,
    headerHeight,
    navPadRight,
    navBarHeight: statusBarHeight + headerHeight,
  };
}

function readWindowInfo(): NavWindowInfo {
  try {
    if (typeof wx !== "undefined" && typeof wx.getWindowInfo === "function") {
      return wx.getWindowInfo();
    }
    if (typeof wx !== "undefined" && typeof wx.getSystemInfoSync === "function") {
      return wx.getSystemInfoSync();
    }
  } catch {
    // Keep the compact fallback rather than throwing during page init.
  }
  return FALLBACK;
}

function readMenuButton(): NavMenuButton | null {
  try {
    if (typeof wx !== "undefined" && typeof wx.getMenuButtonBoundingClientRect === "function") {
      return wx.getMenuButtonBoundingClientRect();
    }
  } catch {
    return null;
  }
  return null;
}

export function readNavChrome(): NavChrome {
  return measureNavChrome(readWindowInfo(), readMenuButton());
}

export function backAction(pageCount: number): "back" | "home" {
  return pageCount > 1 ? "back" : "home";
}
