import { Controller } from "@hotwired/stimulus"

export default class extends Controller {
  static values = { pageKey: String }
  static targets = ["container", "gridBtn", "listBtn"]

  connect() {
    this.applyMode(this.currentMode)
  }

  containerTargetConnected() {
    this.applyMode(this.currentMode)
  }

  setGrid() {
    this.saveAndApply("grid")
  }

  setList() {
    this.saveAndApply("list")
  }

  get storageKey() {
    return `viewMode:${this.pageKeyValue}`
  }

  get currentMode() {
    const saved = localStorage.getItem(this.storageKey)
    if (saved) return saved

    return window.matchMedia("(min-width: 768px)").matches ? "grid" : "list"
  }

  saveAndApply(mode) {
    localStorage.setItem(this.storageKey, mode)
    this.applyMode(mode)
  }

  applyMode(mode) {
    if (this.hasContainerTarget) {
      this.containerTarget.dataset.viewMode = mode
    }

    if (this.hasGridBtnTarget && this.hasListBtnTarget) {
      this.gridBtnTarget.classList.toggle("bg-raised", mode === "grid")
      this.gridBtnTarget.classList.toggle("text-primary-strong", mode === "grid")
      this.gridBtnTarget.classList.toggle("text-muted", mode !== "grid")

      this.listBtnTarget.classList.toggle("bg-raised", mode === "list")
      this.listBtnTarget.classList.toggle("text-primary-strong", mode === "list")
      this.listBtnTarget.classList.toggle("text-muted", mode !== "list")
    }
  }
}
