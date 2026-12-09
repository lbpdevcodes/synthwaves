import { Controller } from "@hotwired/stimulus"

// Keeps an element's own scroll position across Turbo visits, which redraw it
// from the top: the sidebar's list of playlists stays where the user left it.
export default class extends Controller {
  static values = { key: String }

  connect() {
    const saved = sessionStorage.getItem(this.storageKey)
    if (saved) this.element.scrollTop = Number(saved)
  }

  save() {
    sessionStorage.setItem(this.storageKey, String(this.element.scrollTop))
  }

  get storageKey() {
    return `scrollMemory:${this.keyValue}`
  }
}
