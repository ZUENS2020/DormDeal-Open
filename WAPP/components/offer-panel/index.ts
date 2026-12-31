Component({
  options: { styleIsolation: "apply-shared" },
  properties: {
    status: { type: String, value: "待确认" },
    tone: { type: String, value: "attention" },
    price: { type: String, value: "" },
    countdown: { type: String, value: "" },
  },
});
