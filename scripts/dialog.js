/** the small dialogs are still V1 windows (under their V13 address); V13 draws those in the light theme – ours stay dark */
export class Dialog extends foundry.appv1.api.Dialog {
  constructor(data, options = {}) {
    super(data, {...options, classes: [...(options.classes ?? ["dialog"]), "themed", "theme-dark", "nca-dialog"]});
  }
}
