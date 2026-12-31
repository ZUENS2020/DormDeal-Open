import { readNavChrome } from "../../utils/nav-chrome";

Component({
  options: { virtualHost: true, styleIsolation: "apply-shared" },
  data: readNavChrome(),
  lifetimes: {
    attached() {
      this.setData(readNavChrome());
    },
  },
});
