Component({
  options: { virtualHost: true, styleIsolation: "apply-shared" },
  properties: {
    variant: { type: String, value: "primary" },
    disabled: { type: Boolean, value: false },
    loading: { type: Boolean, value: false },
  },
  methods: {
    onTap() {
      if (this.data.disabled || this.data.loading) return;
      this.triggerEvent("tap");
    },
  },
});
