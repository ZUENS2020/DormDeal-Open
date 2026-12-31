import { network, session } from "./services/runtime";
import { CLOUDBASE_ENV_ID } from "./services/env";

App({
  onLaunch() {
    wx.cloud.init({ env: CLOUDBASE_ENV_ID, traceUser: true });
    network.start();
    void session.refresh();
  },
  onShow() {
    void network.refresh();
  },
});
