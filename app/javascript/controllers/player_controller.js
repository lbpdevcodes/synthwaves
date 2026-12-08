import { Controller } from "@hotwired/stimulus"
import { AudioGraph, EQ_BANDS, EQ_PRESETS } from "helpers/audio_graph"

export default class extends Controller {
  static targets = ["progress", "title", "artist", "artwork", "playIcon", "pauseIcon", "currentTime", "duration", "volume", "progressBar", "liveIndicator", "prevButton", "nextButton", "repeatOff", "repeatAll", "repeatOne", "shuffleIcon", "speedControl", "speedDisplay", "crossfadeMenu", "crossfadeButton", "eqMenu", "eqButton", "eqToggle"]
  static values = { playHistoryUrl: String }

  connect() {
    // Append <audio> to <html> (outside <body>) so Turbo's body
    // replacement never detaches it — same pattern as youtube_player_controller.
    this.audio = this._ensureAudio()
    this._ensurePreloadAudio()

    // Only initialize state once
    if (!this.audio._playerInitialized) {
      this.audio._playerInitialized = true
      this.youtubeActive = false
      this.youtubePlaying = false
      this.currentIsLive = false
      this.repeatMode = "off"
      this.shuffleEnabled = false
      this.youtubeCurrentTime = 0
      this.youtubeDuration = 0
      this.hasScrobbled = false
    }

    this.playTrackHandler = (e) => this.playTrack(e.detail)
    this.playYouTubeHandler = (e) => this.playYouTube(e.detail)
    this.youtubeStateHandler = (e) => this.onYouTubeState(e.detail)
    this.youtubeTimeHandler = (e) => this.onYouTubeTime(e.detail)
    this.youtubeStoppedHandler = () => this.onYouTubeStopped()
    this.repeatChangedHandler = (e) => this.onRepeatChanged(e.detail)
    this.shuffleChangedHandler = (e) => this.onShuffleChanged(e.detail)
    this.nextTrackInfoHandler = (e) => this._onNextTrackInfo(e.detail)
    this.seekForwardHandler = () => this.seekForward()
    this.seekBackwardHandler = () => this.seekBackward()
    this.volumeUpHandler = () => this.volumeUp()
    this.volumeDownHandler = () => this.volumeDown()
    this.toggleMuteHandler = () => this.toggleMute()

    document.addEventListener("player:play", this.playTrackHandler)
    document.addEventListener("player:playYouTube", this.playYouTubeHandler)
    document.addEventListener("youtube:stateChange", this.youtubeStateHandler)
    document.addEventListener("youtube:timeUpdate", this.youtubeTimeHandler)
    document.addEventListener("youtube:stopped", this.youtubeStoppedHandler)
    this.castStateHandler = (e) => this.onCastStateChanged(e.detail)
    this.airplayStateHandler = (e) => this.onAirplayStateChanged(e.detail)
    document.addEventListener("queue:repeatChanged", this.repeatChangedHandler)
    document.addEventListener("queue:shuffleChanged", this.shuffleChangedHandler)
    document.addEventListener("cast:stateChanged", this.castStateHandler)
    document.addEventListener("airplay:stateChanged", this.airplayStateHandler)
    document.addEventListener("queue:nextTrackInfo", this.nextTrackInfoHandler)
    document.addEventListener("player:seekForward", this.seekForwardHandler)
    document.addEventListener("player:seekBackward", this.seekBackwardHandler)
    document.addEventListener("player:volumeUp", this.volumeUpHandler)
    document.addEventListener("player:volumeDown", this.volumeDownHandler)
    document.addEventListener("player:toggleMute", this.toggleMuteHandler)

    if ("mediaSession" in navigator) {
      navigator.mediaSession.setActionHandler("play", () => this.toggle())
      navigator.mediaSession.setActionHandler("pause", () => this.toggle())
      navigator.mediaSession.setActionHandler("previoustrack", () => this.previous())
      navigator.mediaSession.setActionHandler("nexttrack", () => this.next())
    }

    // Reflect saved crossfade state on the button
    const savedCrossfade = parseInt(localStorage.getItem("crossfadeDuration") || "0")
    if (savedCrossfade > 0 && this.hasCrossfadeButtonTarget) {
      this.crossfadeButtonTarget.classList.replace("text-muted", "text-primary-strong")
    }

    // Close crossfade menu on outside click
    this._closeCrossfadeOnOutsideClick = (e) => {
      if (this.hasCrossfadeMenuTarget && !this.crossfadeMenuTarget.classList.contains("hidden") &&
          !this.crossfadeMenuTarget.contains(e.target) &&
          !(this.hasCrossfadeButtonTarget && this.crossfadeButtonTarget.contains(e.target))) {
        this.crossfadeMenuTarget.classList.add("hidden")
      }
    }
    document.addEventListener("click", this._closeCrossfadeOnOutsideClick)

    // Close EQ menu on outside click
    this._closeEqOnOutsideClick = (e) => {
      if (this.hasEqMenuTarget && !this.eqMenuTarget.classList.contains("hidden") &&
          !this.eqMenuTarget.contains(e.target) &&
          !(this.hasEqButtonTarget && this.eqButtonTarget.contains(e.target))) {
        this.eqMenuTarget.classList.add("hidden")
      }
    }
    document.addEventListener("click", this._closeEqOnOutsideClick)

    // AudioContext needs a user gesture to start — resume on any interaction
    this._resumeGraphHandler = () => this.graph?.resume()
    document.addEventListener("click", this._resumeGraphHandler)
    document.addEventListener("keydown", this._resumeGraphHandler)

    this._initEq()
    this.restoreSession()
  }

  disconnect() {
    document.removeEventListener("click", this._closeCrossfadeOnOutsideClick)
    document.removeEventListener("click", this._closeEqOnOutsideClick)
    document.removeEventListener("click", this._resumeGraphHandler)
    document.removeEventListener("keydown", this._resumeGraphHandler)
    this.stopPositionSave()
    document.removeEventListener("player:play", this.playTrackHandler)
    document.removeEventListener("player:playYouTube", this.playYouTubeHandler)
    document.removeEventListener("youtube:stateChange", this.youtubeStateHandler)
    document.removeEventListener("youtube:timeUpdate", this.youtubeTimeHandler)
    document.removeEventListener("youtube:stopped", this.youtubeStoppedHandler)
    document.removeEventListener("queue:repeatChanged", this.repeatChangedHandler)
    document.removeEventListener("queue:shuffleChanged", this.shuffleChangedHandler)
    document.removeEventListener("cast:stateChanged", this.castStateHandler)
    document.removeEventListener("airplay:stateChanged", this.airplayStateHandler)
    document.removeEventListener("queue:nextTrackInfo", this.nextTrackInfoHandler)
    document.removeEventListener("player:seekForward", this.seekForwardHandler)
    document.removeEventListener("player:seekBackward", this.seekBackwardHandler)
    document.removeEventListener("player:volumeUp", this.volumeUpHandler)
    document.removeEventListener("player:volumeDown", this.volumeDownHandler)
    document.removeEventListener("player:toggleMute", this.toggleMuteHandler)
  }

  // Persistent audio element — lives on <html> so Turbo never detaches it

  _ensureAudio() {
    let audio = document.getElementById("persistent-audio")
    if (!audio) {
      audio = document.createElement("audio")
      audio.id = "persistent-audio"
      audio.preload = "auto"
      audio.setAttribute("x-webkit-airplay", "allow")
      document.documentElement.appendChild(audio)
    }
    this._attachAudioListeners(audio)
    return audio
  }

  _ensurePreloadAudio() {
    let audio = document.getElementById("persistent-audio-preload")
    if (!audio) {
      audio = document.createElement("audio")
      audio.id = "persistent-audio-preload"
      audio.preload = "auto"
      audio.setAttribute("x-webkit-airplay", "allow")
      document.documentElement.appendChild(audio)
    }
    this._attachAudioListeners(audio)
    return audio
  }

  // Listeners attach once per element at creation. The two elements are
  // recycled by _swapAudioElements() — attaching at creation (instead of
  // after each swap) prevents duplicate-handler accumulation and keeps the
  // error handler present on whichever element is active.
  _attachAudioListeners(audio) {
    if (audio._listenersAttached) return
    audio._listenersAttached = true

    audio.addEventListener("timeupdate", () => this.onTimeUpdate())
    audio.addEventListener("ended", () => this.onEnded())
    audio.addEventListener("loadedmetadata", () => this.onLoadedMetadata())
    audio.addEventListener("play", () => {
      this.updatePlayPauseIcon()
      this.startPositionSave()
    })
    audio.addEventListener("error", () => {
      console.warn("Audio error:", audio.error?.message, audio.error?.code)
    })
    audio.addEventListener("pause", () => {
      this.updatePlayPauseIcon()
      this.stopPositionSave()
    })
  }

  get crossfadeDuration() {
    return parseInt(localStorage.getItem("crossfadeDuration") || "0")
  }

  // Session restore

  restoreSession() {
    const savedVolume = localStorage.getItem("playerVolume")
    if (savedVolume !== null) {
      this.audio.volume = parseFloat(savedVolume)
      this.volumeTarget.value = savedVolume
    }

    this.repeatMode = localStorage.getItem("playerRepeatMode") || "off"
    this.updateRepeatIcon()

    this.shuffleEnabled = localStorage.getItem("playerShuffle") === "true"
    this.updateShuffleIcon()

    // Don't interrupt active playback on reconnect
    if (!this.audio.paused || this.youtubeActive) return

    const savedTrack = localStorage.getItem("playerCurrentTrack")
    if (!savedTrack) return

    try {
      const track = JSON.parse(savedTrack)
      this.currentTrackId = track.trackId
      this.currentCoverUrl = track.coverUrl || null
      this.currentGainDb = track.gainDb || 0
      this._applyEffectiveVolume()
      this.titleTarget.textContent = track.title || "Not playing"
      this.artistTarget.textContent = track.artist || ""
      this.currentIsLive = track.isLive || false
      this._updateArtwork(track.coverUrl)

      if (this.currentIsLive) {
        this.showLiveMode()
      } else {
        this.showNormalMode()
      }

      const savedTime = parseFloat(localStorage.getItem("playerCurrentTime") || "0")

      if (track.youtubeVideoId) {
        this.youtubeActive = true
        this._currentYouTubeVideoId = track.youtubeVideoId
        if (savedTime > 0 && !track.isLive) {
          this.currentTimeTarget.textContent = this.formatTime(savedTime)
        }
      } else if (track.streamUrl) {
        this.audio.src = this._playbackUrl(track.streamUrl)
        this.audio.dataset.appStreamUrl = track.streamUrl
        if (savedTime > 0) {
          this.audio.addEventListener("loadedmetadata", () => {
            this.audio.currentTime = savedTime
          }, { once: true })
          this.currentTimeTarget.textContent = this.formatTime(savedTime)
        }
      }

      this.dispatchNowPlaying({ trackId: track.trackId, title: track.title, artist: track.artist, coverUrl: track.coverUrl, youtubeVideoId: track.youtubeVideoId })

      if ("mediaSession" in navigator && track.title) {
        const metadata = { title: track.title, artist: track.isLive ? "Live" : (track.artist || "") }
        if (track.coverUrl) metadata.artwork = [{ src: track.coverUrl }]
        navigator.mediaSession.metadata = new MediaMetadata(metadata)
      }
    } catch (e) {
      // Ignore invalid saved data
    }
  }

  // Position persistence

  savePosition() {
    if (this.currentIsLive) return

    let currentTime = 0
    if (this.youtubeActive) {
      currentTime = this.youtubeCurrentTime || 0
    } else {
      currentTime = this.audio.currentTime || 0
    }

    localStorage.setItem("playerCurrentTime", currentTime.toString())
  }

  startPositionSave() {
    this.stopPositionSave()
    this._positionInterval = setInterval(() => this.savePosition(), 5000)
  }

  stopPositionSave() {
    if (this._positionInterval) {
      clearInterval(this._positionInterval)
      this._positionInterval = null
    }
  }

  saveCurrentTrack(track) {
    localStorage.setItem("playerCurrentTrack", JSON.stringify(track))
    localStorage.setItem("playerCurrentTime", "0")
  }

  // Cast state

  onCastStateChanged({ active }) {
    this.castActive = active
    if (!active) {
      // Resume local playback when cast disconnects
    }
  }

  onAirplayStateChanged({ active }) {
    const wasActive = this.airplayActive
    this.airplayActive = active

    // With the EQ graph routed, the element is already playing a same-origin
    // (proxied) URL the AirPlay device can reach, and the device receives the
    // element's flat feed — the EQ colors only the local graph output. Silence
    // the local graph while AirPlay is active so the two don't double up.
    if (this.graph?.isConnected(this.audio)) {
      if (active) {
        this._setOutputVolume(this.audio, 0)
      } else if (wasActive) {
        this._applyEffectiveVolume()
      }
      return
    }

    // AirPlay just became active mid-playback — swap to direct URL
    if (active && !wasActive && !this.audio.paused && this._resolvedDirectUrl) {
      const currentTime = this.audio.currentTime
      this.audio.src = this._resolvedDirectUrl
      this.audio.currentTime = currentTime
      this.audio.play()
    }
  }

  // Playback

  playTrack({ trackId, title, artist, streamUrl, isLive, coverUrl, isPodcast, youtubeVideoId, gainDb }) {
    if (this.youtubeActive) {
      document.dispatchEvent(new CustomEvent("youtube:stop"))
      this.youtubeActive = false
      this.youtubePlaying = false
    }

    this.currentIsLive = isLive || false
    this.currentIsPodcast = isPodcast || false
    this.currentTrackId = trackId
    this.currentCoverUrl = coverUrl || null
    this.currentGainDb = gainDb || 0
    this._currentYouTubeVideoId = null
    this.titleTarget.textContent = title
    this.artistTarget.textContent = isLive ? "Live" : artist
    this._updateArtwork(coverUrl)

    if (this.currentIsLive) {
      this.showLiveMode()
    } else {
      this.showNormalMode()
    }

    this.saveCurrentTrack({ trackId, title, artist, streamUrl, isLive: isLive || false, coverUrl: coverUrl || null, isPodcast: isPodcast || false, youtubeVideoId: youtubeVideoId || null, gainDb: this.currentGainDb })
    this.dispatchNowPlaying({ trackId, title, artist, coverUrl, youtubeVideoId })
    this._applyPlaybackRate()

    // If crossfade already started playback, skip audio source reset
    if (this._crossfadeJustCompleted) {
      this._crossfadeJustCompleted = false
      this.updatePlayPauseIcon()
    } else if (this.castActive) {
      document.dispatchEvent(new CustomEvent("cast:loadMedia", {
        detail: { streamUrl, title, artist }
      }))
      document.dispatchEvent(new CustomEvent("player:sourceChanged", {
        detail: { streamUrl }
      }))
    } else if (this.airplayActive) {
      // AirPlay is already active — must resolve first so Apple TV gets the direct URL
      this._resolveAndPlayForAirplay(streamUrl)
    } else if (this._canSwapToPreloaded(streamUrl)) {
      // Next track is already buffered on the preload element — start instantly
      this._swapToPreloaded()
    } else {
      // Fast path: play immediately via the app URL, resolve in background for AirPlay
      this._resolveAndPlay(streamUrl)
    }

    this._applyEffectiveVolume()
    this.startPositionSave()

    if ("mediaSession" in navigator) {
      const metadata = { title, artist: isLive ? "Live" : artist }
      if (coverUrl) metadata.artwork = [{ src: coverUrl }]
      navigator.mediaSession.metadata = new MediaMetadata(metadata)
    }

    this.hasScrobbled = false
  }

  playYouTube({ trackId, title, artist, youtubeVideoId, isLive, coverUrl }) {
    this.audio.pause()
    this.audio.removeAttribute("src")

    this.youtubeActive = true
    this.currentIsLive = isLive || false
    this.currentTrackId = trackId
    this.currentCoverUrl = coverUrl || null
    this._currentYouTubeVideoId = youtubeVideoId
    this.youtubeCurrentTime = 0
    this.youtubeDuration = 0
    this.titleTarget.textContent = title
    this.artistTarget.textContent = artist
    this._updateArtwork(coverUrl)

    if (this.currentIsLive) {
      this.showLiveMode()
    } else {
      this.showNormalMode()
    }

    document.dispatchEvent(new CustomEvent("youtube:play", {
      detail: { videoId: youtubeVideoId, isLive: this.currentIsLive }
    }))

    this.saveCurrentTrack({ trackId, title, artist, youtubeVideoId, isLive: isLive || false, coverUrl: coverUrl || null })
    this.startPositionSave()
    this.dispatchNowPlaying({ trackId, title, artist, coverUrl, youtubeVideoId })

    if ("mediaSession" in navigator) {
      const metadata = { title, artist: isLive ? "Live" : artist }
      if (coverUrl) metadata.artwork = [{ src: coverUrl }]
      navigator.mediaSession.metadata = new MediaMetadata(metadata)
    }

    this.hasScrobbled = false
  }

  toggle() {
    if (this.castActive) {
      document.dispatchEvent(new CustomEvent("cast:toggle"))
    } else if (this.youtubeActive) {
      document.dispatchEvent(new CustomEvent("youtube:toggle"))
    } else {
      if (this.audio.paused) {
        this.audio.play()
      } else {
        this.audio.pause()
      }
    }
  }

  previous() {
    document.dispatchEvent(new CustomEvent("queue:previous"))
  }

  next() {
    document.dispatchEvent(new CustomEvent("queue:next"))
  }

  seek(event) {
    if (this.youtubeActive) return
    const rect = event.currentTarget.getBoundingClientRect()
    const percent = (event.clientX - rect.left) / rect.width
    this.audio.currentTime = percent * this.audio.duration
  }

  seekForward() {
    if (this.youtubeActive || this.currentIsLive) return
    this.audio.currentTime = Math.min(this.audio.currentTime + 5, this.audio.duration || Infinity)
  }

  seekBackward() {
    if (this.youtubeActive || this.currentIsLive) return
    this.audio.currentTime = Math.max(this.audio.currentTime - 5, 0)
  }

  setVolume() {
    this._applyEffectiveVolume()
    localStorage.setItem("playerVolume", this.volumeTarget.value)
  }

  volumeUp() {
    const newVol = Math.min(this._userVolume() + 0.05, 1)
    this.volumeTarget.value = newVol
    this._applyEffectiveVolume()
    localStorage.setItem("playerVolume", newVol.toString())
  }

  volumeDown() {
    const newVol = Math.max(this._userVolume() - 0.05, 0)
    this.volumeTarget.value = newVol
    this._applyEffectiveVolume()
    localStorage.setItem("playerVolume", newVol.toString())
  }

  // Loudness normalization: the slider is the user's volume; the output
  // gets slider × track gain. Without the EQ graph, gain is attenuate-only
  // (element volume caps at 1.0). With the graph, the per-element gain node
  // applies the full ±gain.
  _applyEffectiveVolume() {
    const value = this._muted ? 0 : this._userVolume() * this._gainFactor()
    this._setOutputVolume(this.audio, value)
  }

  _userVolume() {
    return parseFloat(this.volumeTarget.value)
  }

  _gainFactor() {
    return this._gainFactorFor(this.currentGainDb)
  }

  _gainFactorFor(gainDb) {
    const db = gainDb || 0
    if (this.eqEnabled) return Math.pow(10, Math.max(Math.min(db, 12), -60) / 20)
    return Math.pow(10, Math.min(db, 0) / 20)
  }

  // Once an element is routed through the Web Audio graph, its own volume
  // and muted properties no longer affect what you hear — output must be
  // driven through the graph's gain node for that element.
  _setOutputVolume(element, value) {
    if (this.graph?.isConnected(element)) {
      this.graph.setElementGain(element, value)
    } else {
      element.volume = value
    }
  }

  _outputVolume(element) {
    if (this.graph?.isConnected(element)) return this.graph.elementGain(element)
    return element.volume
  }

  toggleMute() {
    if (this.graph?.isConnected(this.audio)) {
      this._muted = !this._muted
      this._applyEffectiveVolume()
    } else {
      this.audio.muted = !this.audio.muted
    }
  }

  // Repeat

  cycleRepeat() {
    document.dispatchEvent(new CustomEvent("queue:cycleRepeat"))
  }

  onRepeatChanged({ mode }) {
    this.repeatMode = mode
    this.updateRepeatIcon()
  }

  updateRepeatIcon() {
    if (this.hasRepeatOffTarget) {
      this.repeatOffTarget.classList.toggle("hidden", this.repeatMode !== "off")
    }
    if (this.hasRepeatAllTarget) {
      this.repeatAllTarget.classList.toggle("hidden", this.repeatMode !== "all")
    }
    if (this.hasRepeatOneTarget) {
      this.repeatOneTarget.classList.toggle("hidden", this.repeatMode !== "one")
    }
  }

  // Shuffle

  toggleShuffle() {
    document.dispatchEvent(new CustomEvent("queue:toggleShuffle"))
  }

  onShuffleChanged({ enabled }) {
    this.shuffleEnabled = enabled
    this.updateShuffleIcon()
  }

  updateShuffleIcon() {
    if (this.hasShuffleIconTarget) {
      if (this.shuffleEnabled) {
        this.shuffleIconTarget.classList.remove("text-muted")
        this.shuffleIconTarget.classList.add("text-primary-strong")
      } else {
        this.shuffleIconTarget.classList.remove("text-primary-strong")
        this.shuffleIconTarget.classList.add("text-muted")
      }
    }
  }

  // Queue panel

  toggleQueue() {
    document.dispatchEvent(new CustomEvent("queue-panel:toggle"))
  }

  // Visualizer panel

  toggleVisualizer() {
    document.dispatchEvent(new CustomEvent("visualizer-panel:toggle"))
  }

  toggleFullscreen() {
    document.dispatchEvent(new CustomEvent("fullscreen-now-playing:toggle"))
  }

  // Now playing

  dispatchNowPlaying({ trackId, title, artist, coverUrl, youtubeVideoId }) {
    document.dispatchEvent(new CustomEvent("player:nowPlaying", {
      detail: { trackId, title, artist, coverUrl, youtubeVideoId }
    }))
  }

  _updateArtwork(coverUrl) {
    if (!this.hasArtworkTarget) return
    if (coverUrl) {
      this.artworkTarget.innerHTML = `<img src="${coverUrl}" class="w-10 h-10 rounded object-cover" alt="">`
    } else {
      this.artworkTarget.innerHTML = '<svg class="w-5 h-5 text-muted" fill="currentColor" viewBox="0 0 20 20"><path d="M18 3a1 1 0 00-1.196-.98l-10 2A1 1 0 006 5v9.114A4.369 4.369 0 005 14c-1.657 0-3 .895-3 2s1.343 2 3 2 3-.895 3-2V7.82l8-1.6v5.894A4.37 4.37 0 0015 12c-1.657 0-3 .895-3 2s1.343 2 3 2 3-.895 3-2V3z"/></svg>'
    }
  }

  // Local audio events

  onTimeUpdate() {
    if (this.youtubeActive || this.currentIsLive) return
    if (this.audio.duration) {
      const percent = (this.audio.currentTime / this.audio.duration) * 100
      this.progressTarget.style.width = `${percent}%`
      this.currentTimeTarget.textContent = this.formatTime(this.audio.currentTime)

      // Scrobble: record play after min(50% of duration, 4 minutes)
      if (!this.hasScrobbled && this.currentTrackId) {
        const threshold = Math.min(this.audio.duration * 0.5, 240)
        if (this.audio.currentTime >= threshold) {
          this.hasScrobbled = true
          this.recordPlay(this.currentTrackId)
        }
      }

      // Crossfade trigger: start crossfade when remaining time <= crossfade duration
      const remaining = this.audio.duration - this.audio.currentTime
      const cfDuration = this.crossfadeDuration
      if (cfDuration > 0 && remaining <= cfDuration && remaining > 0.5 && !this._crossfading) {
        this._startCrossfade()
      }
    }
  }

  onLoadedMetadata() {
    if (this.youtubeActive || this.currentIsLive) return
    if (!isFinite(this.audio.duration)) {
      this.currentIsLive = true
      this.showLiveMode()
      return
    }
    this.durationTarget.textContent = this.formatTime(this.audio.duration)
  }

  onEnded() {
    if (this._crossfading) return // Crossfade already handling transition
    if (this.repeatMode === "one") {
      this.audio.currentTime = 0
      this.audio.play()
      return
    }
    if (this._canGaplessSwap()) {
      this._gaplessAdvance()
      return
    }
    document.dispatchEvent(new CustomEvent("queue:next"))
  }

  // Gapless: the next track is already buffered on the preload element —
  // swap to it instantly instead of paying network+decode startup on the
  // main element after a queue roundtrip.
  _canGaplessSwap() {
    if (this.crossfadeDuration > 0) return false // crossfade path handles it
    if (!this._pendingPreload || this._pendingPreload.youtubeVideoId) return false
    if (this.castActive || this.airplayActive) return false

    return this._canSwapToPreloaded(this._pendingPreload.streamUrl)
  }

  _gaplessAdvance() {
    this._swapToPreloaded()

    // Queue advances to match reality; playTrack sees the flag and skips
    // the source reset (same flow as a completed crossfade).
    this._crossfadeJustCompleted = true
    document.dispatchEvent(new CustomEvent("queue:next"))
  }

  _canSwapToPreloaded(streamUrl) {
    const preload = document.getElementById("persistent-audio-preload")
    if (!preload || !preload.src) return false
    if (preload.dataset.appStreamUrl !== streamUrl) return false

    return preload.readyState >= 3 // HAVE_FUTURE_DATA
  }

  _swapToPreloaded() {
    const preload = this._ensurePreloadAudio()
    const oldAudio = this.audio

    oldAudio.pause()
    oldAudio.removeAttribute("src")
    this._swapAudioElements()

    // Carry playback state across the swap
    this.audio.volume = oldAudio.volume
    this.audio.muted = oldAudio.muted
    this.audio.playbackRate = oldAudio.playbackRate

    this.audio.play()
    document.dispatchEvent(new CustomEvent("player:sourceChanged", {
      detail: { streamUrl: preload.dataset.appStreamUrl || preload.src }
    }))
  }

  // YouTube events

  onYouTubeState({ state }) {
    if (!this.youtubeActive) return

    if (state === "playing") {
      this.youtubePlaying = true
      this.playIconTarget.classList.add("hidden")
      this.pauseIconTarget.classList.remove("hidden")
      this.startPositionSave()
    } else if (state === "paused") {
      this.youtubePlaying = false
      this.playIconTarget.classList.remove("hidden")
      this.pauseIconTarget.classList.add("hidden")
      this.stopPositionSave()
    } else if (state === "ended") {
      this.youtubePlaying = false
      this.stopPositionSave()
      if (this.repeatMode === "one" && this._currentYouTubeVideoId) {
        document.dispatchEvent(new CustomEvent("youtube:play", {
          detail: { videoId: this._currentYouTubeVideoId, isLive: false }
        }))
        return
      }
      document.dispatchEvent(new CustomEvent("queue:next"))
    }
  }

  onYouTubeTime({ currentTime, duration }) {
    if (!this.youtubeActive || this.currentIsLive) return

    this.youtubeCurrentTime = currentTime
    this.youtubeDuration = duration

    if (duration > 0) {
      const percent = (currentTime / duration) * 100
      this.progressTarget.style.width = `${percent}%`
      this.currentTimeTarget.textContent = this.formatTime(currentTime)
      this.durationTarget.textContent = this.formatTime(duration)

      // Scrobble: record play after min(50% of duration, 4 minutes)
      if (!this.hasScrobbled && this.currentTrackId) {
        const threshold = Math.min(duration * 0.5, 240)
        if (currentTime >= threshold) {
          this.hasScrobbled = true
          this.recordPlay(this.currentTrackId)
        }
      }
    }
  }

  onYouTubeStopped() {
    this.youtubeActive = false
    this.youtubePlaying = false
    this.stopPositionSave()
    this.showNormalMode()
    this.updatePlayPauseIcon()
  }

  // UI modes

  showLiveMode() {
    if (this.hasProgressBarTarget) {
      this.progressBarTarget.classList.add("hidden")
    }
    if (this.hasLiveIndicatorTarget) {
      this.liveIndicatorTarget.classList.remove("hidden")
    }
    this.currentTimeTarget.textContent = ""
    this.durationTarget.textContent = ""
    this.progressTarget.style.width = "0%"
  }

  showNormalMode() {
    if (this.hasProgressBarTarget) {
      this.progressBarTarget.classList.remove("hidden")
    }
    if (this.hasLiveIndicatorTarget) {
      this.liveIndicatorTarget.classList.add("hidden")
    }
  }

  updatePlayPauseIcon() {
    if (this.youtubeActive) return

    if (this.audio.paused) {
      this.playIconTarget.classList.remove("hidden")
      this.pauseIconTarget.classList.add("hidden")
    } else {
      this.playIconTarget.classList.add("hidden")
      this.pauseIconTarget.classList.remove("hidden")
    }
  }

  _resolveAndPlay(streamUrl) {
    // Play immediately via the app URL — the browser follows the 302 redirect
    // at the network level, which is faster than a JS fetch roundtrip
    this._resolvedDirectUrl = null
    this.audio.src = this._playbackUrl(streamUrl)
    this.audio.dataset.appStreamUrl = streamUrl
    this.audio.play()
    document.dispatchEvent(new CustomEvent("player:sourceChanged", {
      detail: { streamUrl }
    }))

    // Background resolve for AirPlay — if AirPlay activates mid-song,
    // onAirplayStateChanged will swap to the direct URL
    this._backgroundResolve(streamUrl)
  }

  async _resolveAndPlayForAirplay(streamUrl) {
    let resolvedUrl = streamUrl
    try {
      const separator = streamUrl.includes("?") ? "&" : "?"
      const response = await fetch(`${streamUrl}${separator}resolve=1`, {
        headers: { "Accept": "application/json" }
      })
      if (response.ok) {
        const data = await response.json()
        if (data.url) resolvedUrl = data.url
      }
    } catch (e) {
      // Fall back to original stream URL
    }
    this._resolvedDirectUrl = resolvedUrl
    this.audio.src = resolvedUrl
    this.audio.dataset.appStreamUrl = streamUrl
    this.audio.play()
    document.dispatchEvent(new CustomEvent("player:sourceChanged", {
      detail: { streamUrl }
    }))
  }

  async _backgroundResolve(streamUrl) {
    try {
      const separator = streamUrl.includes("?") ? "&" : "?"
      const response = await fetch(`${streamUrl}${separator}resolve=1`, {
        headers: { "Accept": "application/json" }
      })
      if (response.ok) {
        const data = await response.json()
        if (data.url) {
          this._resolvedDirectUrl = data.url
          // If AirPlay became active while we were resolving, swap now
          if (this.airplayActive && !this.audio.paused) {
            const currentTime = this.audio.currentTime
            this.audio.src = this._resolvedDirectUrl
            this.audio.currentTime = currentTime
            this.audio.play()
          }
        }
      }
    } catch (e) {
      // Non-critical — AirPlay will use the app URL which still works via redirect
    }
  }

  recordPlay(trackId) {
    if (this.playHistoryUrlValue && trackId) {
      fetch(this.playHistoryUrlValue, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-CSRF-Token": document.querySelector('meta[name="csrf-token"]').content
        },
        body: JSON.stringify({ track_id: trackId })
      })
    }
  }

  // Preload and crossfade

  _onNextTrackInfo({ track }) {
    if (!track || track.youtubeVideoId) {
      this._pendingPreload = null
      return
    }
    this._pendingPreload = track
    // Preload next track for gapless/crossfade
    const preload = this._ensurePreloadAudio()
    const preloadUrl = this._playbackUrl(track.streamUrl)
    preload.dataset.appStreamUrl = track.streamUrl
    if (preload.src !== preloadUrl && !preload.src.endsWith(preloadUrl)) {
      preload.src = preloadUrl
      preload.load()
    }
  }

  _startCrossfade() {
    if (!this._pendingPreload || this._pendingPreload.youtubeVideoId) return
    if (this.repeatMode === "one") return

    this._crossfading = true
    const preload = this._ensurePreloadAudio()
    const cfDuration = this.crossfadeDuration * 1000 // ms
    const oldAudio = this.audio
    const oldStartVolume = this._outputVolume(oldAudio)
    const newTargetVolume = this._userVolume() * this._gainFactorFor(this._pendingPreload.gainDb)

    this._setOutputVolume(preload, 0)
    preload.play()

    const startTime = performance.now()
    const fade = () => {
      const elapsed = performance.now() - startTime
      const progress = Math.min(elapsed / cfDuration, 1)
      this._setOutputVolume(oldAudio, oldStartVolume * (1 - progress))
      this._setOutputVolume(preload, newTargetVolume * progress)
      if (progress < 1) {
        requestAnimationFrame(fade)
      } else {
        // Swap complete
        oldAudio.pause()
        oldAudio.removeAttribute("src")
        this._setOutputVolume(oldAudio, oldStartVolume)

        this._swapAudioElements()

        this._crossfading = false

        document.dispatchEvent(new CustomEvent("player:sourceChanged", {
          detail: { streamUrl: preload.dataset.appStreamUrl || preload.src }
        }))
        // Trigger queue advance (without playing since we already started)
        this._crossfadeJustCompleted = true
        document.dispatchEvent(new CustomEvent("queue:next"))
      }
    }
    requestAnimationFrame(fade)
  }

  // The preload element becomes the player and vice versa. IDs swap because
  // other controllers (airplay, fullscreen, sleep timer) look up the active
  // element as #persistent-audio. Listeners were attached at creation, so
  // nothing needs re-binding here.
  _swapAudioElements() {
    const oldAudio = this.audio
    const preload = this._ensurePreloadAudio()

    oldAudio.id = "persistent-audio-preload"
    preload.id = "persistent-audio"
    this.audio = preload
  }

  toggleCrossfadeMenu() {
    if (!this.hasCrossfadeMenuTarget) return
    const isHidden = this.crossfadeMenuTarget.classList.toggle("hidden")
    if (!isHidden) this._highlightActiveCrossfade()
  }

  setCrossfade(event) {
    const duration = parseInt(event.currentTarget.dataset.duration)
    localStorage.setItem("crossfadeDuration", duration.toString())
    if (this.hasCrossfadeMenuTarget) this.crossfadeMenuTarget.classList.add("hidden")
    if (this.hasCrossfadeButtonTarget) {
      this.crossfadeButtonTarget.classList.toggle("text-primary-strong", duration > 0)
      this.crossfadeButtonTarget.classList.toggle("text-muted", duration === 0)
    }
    this._highlightActiveCrossfade()
  }

  _highlightActiveCrossfade() {
    if (!this.hasCrossfadeMenuTarget) return
    const current = parseInt(localStorage.getItem("crossfadeDuration") || "0")
    this.crossfadeMenuTarget.querySelectorAll("[data-duration]").forEach(btn => {
      const active = parseInt(btn.dataset.duration) === current
      btn.classList.toggle("text-primary-strong", active)
      btn.classList.toggle("text-muted", !active)
    })
  }

  // Equalizer
  //
  // Enabling routes both recycled <audio> elements through a Web Audio
  // graph (audio_graph.js). Routed elements must play same-origin URLs,
  // so while EQ is on, playback uses the ?proxy=1 stream URL (the same
  // trick the visualizer uses) — no S3 bucket CORS dependency.

  _initEq() {
    this.eqEnabled = localStorage.getItem("eqEnabled") === "true"
    try {
      this.eqBands = JSON.parse(localStorage.getItem("eqBands") || "{}")
    } catch {
      this.eqBands = {}
    }

    if (this.eqEnabled) {
      this._ensureGraph()
      this._applyEqBands()
    }

    this._syncEqControls()
  }

  _ensureGraph() {
    if (this.graph) return
    this.graph = new AudioGraph()
    for (const element of [this.audio, this._ensurePreloadAudio()]) {
      element.crossOrigin = "anonymous"
      this.graph.connect(element)
    }
  }

  // Same-origin stream URL while the graph is routed; the app URL otherwise
  _playbackUrl(streamUrl) {
    if (!this.eqEnabled || !streamUrl) return streamUrl
    const separator = streamUrl.includes("?") ? "&" : "?"
    return `${streamUrl}${separator}proxy=1`
  }

  toggleEqMenu() {
    if (!this.hasEqMenuTarget) return
    this.eqMenuTarget.classList.toggle("hidden")
  }

  toggleEqEnabled() {
    this.eqEnabled = !this.eqEnabled
    localStorage.setItem("eqEnabled", this.eqEnabled.toString())

    if (this.eqEnabled) {
      this._ensureGraph()
      this._rerouteCurrentThroughProxy()
      this._applyEqBands()
    } else {
      this._setEqTransparent()
    }

    this._applyEffectiveVolume()
    this._syncEqControls()
  }

  setEqBand(event) {
    const band = event.currentTarget.dataset.band
    const db = parseFloat(event.currentTarget.value)

    this.eqBands[band] = db
    localStorage.setItem("eqBands", JSON.stringify(this.eqBands))

    if (this.eqEnabled) this.graph?.setBandGain(band, db)
    this._updateEqBandLabel(band, db)
  }

  applyEqPreset(event) {
    const preset = EQ_PRESETS[event.currentTarget.dataset.preset]
    if (!preset) return

    this.eqBands = { ...preset }
    localStorage.setItem("eqBands", JSON.stringify(this.eqBands))

    if (this.eqEnabled) this._applyEqBands()
    this._syncEqControls()
  }

  _applyEqBands() {
    if (!this.graph) return
    for (const { key } of EQ_BANDS) {
      this.graph.setBandGain(key, this.eqBands[key] || 0)
    }
  }

  // EQ off at runtime = transparent graph: saved bands are kept for the
  // next time, but the filters pass audio through uncolored.
  _setEqTransparent() {
    if (!this.graph) return
    for (const { key } of EQ_BANDS) {
      this.graph.setBandGain(key, 0)
    }
  }

  // Enabling mid-playback: the current track was loaded without CORS, which
  // would render the graph silent — reload it through the proxy at the same
  // position.
  _rerouteCurrentThroughProxy() {
    const appUrl = this.audio.dataset.appStreamUrl
    if (!appUrl || appUrl.includes("proxy=1") || !this.audio.src) return

    const position = this.audio.currentTime
    const wasPlaying = !this.audio.paused

    this.audio.src = this._playbackUrl(appUrl)
    this.audio.addEventListener("loadedmetadata", () => {
      this.audio.currentTime = position
    }, { once: true })
    if (wasPlaying) this.audio.play()
  }

  _syncEqControls() {
    if (this.hasEqToggleTarget) {
      this.eqToggleTarget.textContent = this.eqEnabled ? "On" : "Off"
      this.eqToggleTarget.classList.toggle("text-primary-strong", this.eqEnabled)
      this.eqToggleTarget.classList.toggle("text-muted", !this.eqEnabled)
    }
    if (this.hasEqButtonTarget) {
      this.eqButtonTarget.classList.toggle("text-primary-strong", this.eqEnabled)
      this.eqButtonTarget.classList.toggle("text-muted", !this.eqEnabled)
    }
    if (this.hasEqMenuTarget) {
      for (const { key } of EQ_BANDS) {
        const slider = this.eqMenuTarget.querySelector(`[data-band="${key}"]`)
        const db = this.eqBands[key] || 0
        if (slider) slider.value = db
        this._updateEqBandLabel(key, db)
      }
    }
  }

  _updateEqBandLabel(band, db) {
    const label = this.eqMenuTarget?.querySelector(`[data-band-value="${band}"]`)
    if (label) label.textContent = db > 0 ? `+${db}` : `${db}`
  }

  // Playback speed (podcasts)

  setSpeed(event) {
    const rate = parseFloat(event.currentTarget.dataset.rate)
    this.audio.playbackRate = rate
    localStorage.setItem("podcastPlaybackRate", rate.toString())
    if (this.hasSpeedDisplayTarget) {
      this.speedDisplayTarget.textContent = `${rate}x`
    }
  }

  _applyPlaybackRate() {
    if (this.currentIsPodcast) {
      const rate = parseFloat(localStorage.getItem("podcastPlaybackRate") || "1")
      this.audio.playbackRate = rate
      this._showSpeedControl(true, rate)
    } else {
      this.audio.playbackRate = 1.0
      this._showSpeedControl(false, 1.0)
    }
  }

  _showSpeedControl(show, rate) {
    if (this.hasSpeedControlTarget) {
      this.speedControlTarget.classList.toggle("hidden", !show)
    }
    if (this.hasSpeedDisplayTarget) {
      this.speedDisplayTarget.textContent = `${rate}x`
    }
  }

  formatTime(seconds) {
    if (!seconds || isNaN(seconds) || !isFinite(seconds)) return "0:00"
    const mins = Math.floor(seconds / 60)
    const secs = Math.floor(seconds % 60)
    return `${mins}:${secs.toString().padStart(2, "0")}`
  }
}
