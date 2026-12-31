import { ICONS } from "../../design/icons";
import { backAction, readNavChrome } from "../../utils/nav-chrome";

Component({
  options: { styleIsolation: "apply-shared" },
  data: {
    icons: ICONS,
    ...readNavChrome(),
  },
  lifetimes: {
    attached() {
      this.setData(readNavChrome());
    },
  },
  methods: {
    onBack() {
      if (backAction(getCurrentPages().length) === "back") {
        wx.navigateBack();
        return;
      }
      wx.switchTab({ url: "/pages/home/index" });
    },
  },
});
