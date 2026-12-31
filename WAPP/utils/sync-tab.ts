export function syncTabBar(
  page: WechatMiniprogram.Page.Instance<WechatMiniprogram.IAnyObject, WechatMiniprogram.IAnyObject>,
  value: string,
) {
  const getTabBar = page.getTabBar as
    undefined | (() => WechatMiniprogram.Component.TrivialInstance | undefined);
  const bar = typeof getTabBar === "function" ? getTabBar.call(page) : undefined;
  if (!bar || (bar.data as { value?: string }).value === value) return;
  bar.setData({ value });
}
