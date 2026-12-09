import { Controller } from "@hotwired/stimulus"

export default class extends Controller {
  static targets = ["form", "input"]

  connect() {
    this.timeout = null
    this.abortController = null

    if (this.hasInputTarget && this.inputTarget.value) {
      this.inputTarget.focus()
      const len = this.inputTarget.value.length
      this.inputTarget.setSelectionRange(len, len)
    }

    this.boundAttachAbort = this.attachAbortSignal.bind(this)
    this.boundClearLoading = this.clearLoading.bind(this)
    this.boundFrameLoaded = this.frameLoaded.bind(this)

    this.formTarget.addEventListener("turbo:before-fetch-request", this.boundAttachAbort)
    this.formTarget.addEventListener("turbo:fetch-request-error", this.boundClearLoading)
    // turbo:frame-load bubbles up from the frame, so it never reaches a form beside the frame
    // (CollectionLayout, Search). Listen on the document and pick out the form's own frame.
    document.addEventListener("turbo:frame-load", this.boundFrameLoaded)
  }

  disconnect() {
    clearTimeout(this.timeout)
    this.abortController?.abort()
    this.formTarget.removeEventListener("turbo:before-fetch-request", this.boundAttachAbort)
    this.formTarget.removeEventListener("turbo:fetch-request-error", this.boundClearLoading)
    document.removeEventListener("turbo:frame-load", this.boundFrameLoaded)
  }

  submit() {
    clearTimeout(this.timeout)
    this.timeout = setTimeout(() => {
      this.abortController?.abort()
      this.abortController = new AbortController()
      if (this.hasInputTarget) {
        this.inputTarget.style.opacity = "0.6"
      }
      this.formTarget.requestSubmit()
    }, 500)
  }

  attachAbortSignal(event) {
    if (this.abortController) {
      event.detail.fetchOptions.signal = this.abortController.signal
    }
  }

  frameLoaded(event) {
    if (event.target === this.resultsFrame) this.clearLoading()
  }

  // The frame the form loads: the one it names in data-turbo-frame, or the one around it.
  get resultsFrame() {
    const id = this.formTarget.dataset.turboFrame
    return id ? document.getElementById(id) : this.formTarget.closest("turbo-frame")
  }

  clearLoading() {
    if (this.hasInputTarget) {
      this.inputTarget.style.opacity = "1"
    }
  }
}
