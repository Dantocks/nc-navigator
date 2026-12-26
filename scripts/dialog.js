/** the small dialogs are still V1 windows (under their V13 address); V13 draws those in the light theme – ours stay dark */
export class Dialog extends foundry.appv1.api.Dialog {
  constructor(data, options = {}) {
    super(data, {...options, classes: [...(options.classes ?? ["dialog"]), "themed", "theme-dark", "nca-dialog"]});
  }
  /** a double click or Enter while the window fades out must not save a second time */
  submit(button, event) {
    if (this.submitted) return;
    this.submitted = true;
    try { return super.submit(button, event); } catch (e) { this.submitted = false; throw e; }
  }
}
