import { createPlazaStore } from "../../stores/plaza";

Page({
  onShow() {
    createPlazaStore(wx).write("want");
    wx.switchTab({ url: "/pages/home/index" });
  },
});
