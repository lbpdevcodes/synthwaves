import { Controller } from "@hotwired/stimulus"
import { buildTrackFromElement } from "helpers/track_builder"

// Plays the song rows on the page: Play from the first, Shuffle from a
// random one with the player's shuffle turned on.
export default class extends Controller {
  playAll() {
    this.play(() => 0, false)
  }

  shufflePlay() {
    this.play((count) => Math.floor(Math.random() * count), true)
  }

  play(pickStart, shuffle) {
    const tracks = this.collectTracks()
    if (tracks.length === 0) return

    document.dispatchEvent(new CustomEvent("queue:playAll", {
      detail: { tracks, startIndex: pickStart(tracks.length), shuffle }
    }))
  }

  collectTracks() {
    const rows = this.element.querySelectorAll("[data-controller~='song-row']")
    return Array.from(rows).map(el => buildTrackFromElement(el))
  }
}
