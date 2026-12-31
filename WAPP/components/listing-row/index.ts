import { ICONS } from "../../design/icons";
import { asPriceText } from "../../services/listing-map";

Component({
  options: { virtualHost: true, styleIsolation: "apply-shared" },
  properties: {
    cardId: { type: String, value: "" },
    title: { type: String, value: "" },
    price: { type: null, value: "" },
    originalPrice: { type: null, value: "" },
    category: { type: String, value: "" },
    campus: { type: String, value: "" },
    location: { type: String, value: "" },
    hint: { type: String, value: "" },
    condition: { type: String, value: "" },
    description: { type: String, value: "" },
    image: { type: String, value: "" },
    badge: { type: String, value: "" },
    tone: { type: String, value: "books" },
    layout: { type: String, value: "row" },
    /** When true, drop outer border so parent can wrap as a card. */
    embedded: { type: Boolean, value: false },
    tags: { type: Array, value: [] },
    reasons: { type: Array, value: [] },
    hideable: { type: Boolean, value: false },
    hiding: { type: Boolean, value: false },
  },
  data: { icons: ICONS, displayPrice: "" },
  lifetimes: {
    attached() {
      this.syncPrice(this.data.price);
    },
  },
  observers: {
    price(value: unknown) {
      this.syncPrice(value);
    },
  },
  methods: {
    syncPrice(value: unknown) {
      const text = asPriceText(value);
      if (text !== this.data.displayPrice) this.setData({ displayPrice: text });
    },
    onOpen() {
      const id = this.data.cardId;
      if (!id) return;
      this.triggerEvent("open", { id });
    },
    onHide() {
      const id = this.data.cardId;
      if (!id || this.data.hiding) return;
      this.triggerEvent("hide", { id });
    },
  },
});
